'use strict';

const {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  powerMonitor,
  session,
  shell,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomInt } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { FolioError, openStore } = require('./storage.cjs');
const { validUrl } = require('./validation.cjs');

const appId = 'app.folio.knowledge';
const isMac = process.platform === 'darwin';
const base = (process.platform === 'win32' && process.env.LOCALAPPDATA) || app.getPath('appData');
const testFolder = process.env.FOLIO_TEST_DIR || app.commandLine.getSwitchValue('user-data-dir');
const folder = testFolder ? path.resolve(testFolder) : path.join(base, appId);
const home = pathToFileURL(path.join(__dirname, 'index.html')).href;
const filters = [{ name: 'Encrypted Folio backup', extensions: ['folio'] }];
const IDLE_MS = 5 * 60 * 1000;

app.setName('Folio');
if (process.platform === 'win32') app.setAppUserModelId(appId);
fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
app.setPath('userData', folder);

let win, store, draft, copied, clipboardTimer, idleTimer, lockTimer;
let locking = false,
  busy = false,
  generation = 0;

function clearCopied() {
  clearTimeout(clipboardTimer);
  const value = copied;
  copied = null;
  if (value) {
    try {
      if (clipboard.readText() === value) clipboard.clear();
    } catch {
      /* The clipboard may be unavailable during OS lock or shutdown. */
    }
  }
}

function activity() {
  if (!store || store.status() !== 'open' || locking) return;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(requestLock, IDLE_MS);
}
function endSession() {
  generation++;
  clearTimeout(idleTimer);
  clearTimeout(lockTimer);
  clearCopied();
  try {
    store?.close();
  } catch {
    dialog.showErrorBox(
      'Folio backup',
      'Could not refresh the encrypted recovery copy. Check the Backups folder and free space.'
    );
  }
}
function finishLock(snapshot) {
  if (!locking) return;
  try {
    if (snapshot) draft = store.sealDraft(snapshot);
  } finally {
    endSession();
    locking = false;
    if (win && !win.isDestroyed()) setImmediate(() => win?.webContents.reloadIgnoringCache());
  }
}
function requestLock() {
  if (!win || locking || !store) return;
  if (store.status() !== 'open') {
    // A suspended unlock attempt cannot open a vault after the OS session locks.
    if (busy) {
      endSession();
      win.webContents.reloadIgnoringCache();
    }
    return;
  }
  locking = true;
  clearCopied();
  // All other vault IPC is now denied. Allow one short handoff of unsaved edits.
  lockTimer = setTimeout(() => finishLock(null), 600);
  win.webContents.send('folio:will-lock');
}

function handle(name, failure, action, { publicCall = false, exclusive = false } = {}) {
  ipcMain.handle('folio:' + name, async (event, ...args) => {
    const contents = win?.webContents;
    if (
      !contents ||
      event.sender !== contents ||
      event.senderFrame !== contents.mainFrame ||
      event.senderFrame.url.split('#')[0] !== home
    )
      return { error: 'This request did not come from Folio.' };
    if (locking && name !== 'finishLock') return { error: 'Folio is locking.' };
    if (!publicCall && store.status() !== 'open') return { error: 'Unlock Folio first.' };
    if (busy && (exclusive || name === 'save')) return { error: 'Finish the current operation first.' };
    if (exclusive) busy = true;
    try {
      return { value: await action(...args) };
    } catch (error) {
      return { error: error instanceof FolioError ? error.message : failure };
    } finally {
      if (exclusive) busy = false;
    }
  });
}

const publicCall = { publicCall: true };
const exclusive = { exclusive: true };
handle(
  'status',
  'Could not check this library.',
  () => {
    const status = store.status();
    if (testFolder)
      fs.writeFileSync(path.join(folder, '.folio-version'), require('./package.json').version);
    return status;
  },
  publicCall
);
for (const method of ['setup', 'unlock']) {
  handle(
    method,
    'Could not open this library. Check the data folder and available disk space.',
    async (password) => {
      const result = await store[method](password);
      activity();
      return result;
    },
    { publicCall: true, exclusive: true }
  );
}
handle('load', 'Could not read this library.', () => store.load());
handle('save', 'Could not save. Check free space and data folder permissions.', (state, secretUpdate) =>
  store.save(state, { secretUpdate })
);
handle('lock', 'Could not lock Folio.', requestLock);
handle('finishLock', 'Could not keep this unsaved draft.', finishLock);
handle('takeDraft', 'Could not restore this unsaved draft.', () => {
  const sealed = draft;
  draft = null;
  return sealed ? store.openDraft(sealed) : null;
});
handle('activity', 'Could not update activity.', activity);
handle(
  'changePassword',
  'Could not update the password. Check the Backups folder and available disk space.',
  async (previous, next) => {
    await store.changePassword(previous, next);
    clearCopied();
    activity();
  },
  exclusive
);
handle('reveal', 'Could not read the credential.', (id) => store.reveal(id));
handle('copyCredential', 'Could not copy this field.', (id, field) => {
  let text;
  if (field === 'password') text = store.reveal(id);
  if (field === 'username')
    text = store
      .load()
      ?.items.find((i) => i.id === id && i.type === 'credential' && !i.deletedAt)?.username;
  if (!text) throw new FolioError('There is nothing to copy.');
  clearCopied();
  clipboard.writeText(text);
  copied = text;
  clipboardTimer = setTimeout(clearCopied, 30000);
});
handle('generatePassword', 'Could not generate a password.', () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*-_=+?';
  let value;
  do {
    value = Array.from({ length: 24 }, () => alphabet[randomInt(alphabet.length)]).join('');
  } while (!/[A-Z]/.test(value) || !/[a-z]/.test(value) || !/\d/.test(value) || !/\W/.test(value));
  return value;
});
handle(
  'showFolder',
  'Could not open the data folder.',
  async () => {
    if (await shell.openPath(folder)) throw new FolioError('Could not open the data folder.');
  },
  publicCall
);
handle('openURL', 'Could not open this link in the default browser.', async (value) => {
  if (
    typeof value !== 'string' ||
    !/^https?:\/\/[^/]/i.test(value) ||
    /[\x00-\x20\\]/.test(value) ||
    !validUrl(value)
  )
    throw new FolioError('Use an HTTP or HTTPS web address without embedded credentials.');
  await shell.openExternal(new URL(value).href);
});

handle(
  'exportBackup',
  'Could not export. Choose a writable folder and try again.',
  async () => {
    const token = generation;
    const result = await dialog.showSaveDialog(win, {
      title: 'Export encrypted Folio backup',
      defaultPath: path.join(
        app.getPath('documents'),
        'Folio-' + new Date().toISOString().slice(0, 10) + '.folio'
      ),
      filters,
    });
    if (result.canceled || token !== generation || locking) return false;
    store.exportBackup(result.filePath);
    return true;
  },
  exclusive
);

handle(
  'importBackup',
  'Could not restore. Check the file and available disk space.',
  async (password) => {
    const token = generation;
    const result = await dialog.showOpenDialog(win, {
      title: 'Import Folio backup',
      filters: [...filters, { name: 'Legacy Folio 1.0 JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (result.canceled || token !== generation || locking) return null;
    const data = await store.readBackup(result.filePaths[0], password);
    if (token !== generation || locking) return null;
    const confirmation = await dialog.showMessageBox(win, {
      type: 'warning',
      message: 'Replace your library with this backup?',
      detail: `This file contains ${data.state.collections.length} collections and ${data.state.items.length} items, including trash. Folio will first save an encrypted recovery copy, then encrypt the imported library with your current master password.`,
      buttons: ['Cancel', 'Replace library'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (confirmation.response !== 1 || token !== generation || locking) return null;
    store.save(data.state, { importing: true, secrets: data.secrets });
    clearCopied();
    return data.state;
  },
  exclusive
);

function createWindow() {
  store = openStore(folder);
  win = new BrowserWindow({
    title: 'Folio',
    width: 1280,
    height: 850,
    minWidth: 800,
    minHeight: 560,
    show: false,
    backgroundColor: '#f6f8fc',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('will-prevent-unload', (event) => {
    if (!store || store.status() !== 'open' || locking) return event.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: 'Discard your unsaved changes?',
      buttons: ['Keep editing', 'Discard changes'],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice === 1) event.preventDefault();
  });
  win.webContents.on('render-process-gone', () => {
    endSession();
    locking = false;
    if (win && !win.isDestroyed()) win.reload();
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    win = null;
    endSession();
    locking = false;
    store = null;
    draft = null;
  });
  win.loadURL(home);
}

function focusOrCreate() {
  if (!app.isReady()) return;
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.focus();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', focusOrCreate);
  app.on('window-all-closed', () => {
    if (!isMac) app.quit();
  });
  app.whenReady().then(() => {
    const local = session.defaultSession;
    local.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    local.setPermissionCheckHandler(() => false);
    local.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: !/^(file|data|blob):/.test(details.url) });
    });
    Menu.setApplicationMenu(
      isMac
        ? Menu.buildFromTemplate([
            { role: 'appMenu' },
            { role: 'editMenu' },
            {
              label: 'View',
              submenu: [
                { role: 'resetZoom' },
                { role: 'zoomIn' },
                { role: 'zoomOut' },
                { role: 'togglefullscreen' },
              ],
            },
            { role: 'windowMenu' },
          ])
        : null
    );
    powerMonitor.on('suspend', requestLock);
    powerMonitor.on('lock-screen', requestLock);
    createWindow();
    app.on('activate', focusOrCreate);
  });
}

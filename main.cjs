'use strict';

const {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  powerMonitor,
  protocol,
  session,
  shell,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomInt } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { FolioError, openStore } = require('./storage.cjs');
const { validUrl, DOCUMENT_TYPES } = require('./validation.cjs');
const { runUpdate, cleanDownloads } = require('./updater.cjs');
const { installWindows, installMac } = require('./installer.cjs');
const version = require('./package.json').version;

const appId = 'app.folio.knowledge';
const isMac = process.platform === 'darwin';
const base = (process.platform === 'win32' && process.env.LOCALAPPDATA) || app.getPath('appData');
const testFolder = process.env.FOLIO_TEST_DIR || app.commandLine.getSwitchValue('user-data-dir');
const folder = testFolder ? path.resolve(testFolder) : path.join(base, appId);
const updates = path.join(folder, 'Updates');
const home = pathToFileURL(path.join(__dirname, 'index.html')).href;
const filters = [{ name: 'Encrypted Folio backup', extensions: ['folio'] }];
const IDLE_MS = 5 * 60 * 1000;

app.setName('Folio');
protocol.registerSchemesAsPrivileged([
  { scheme: 'folio-preview', privileges: { standard: true, secure: true } },
]);
if (process.platform === 'win32') app.setAppUserModelId(appId);
fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
app.setPath('userData', folder);

let win, store, draft, copied, clipboardTimer, idleTimer, lockTimer;
let updateController;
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
  updateController?.abort();
  closePreview();
  generation++;
  clearTimeout(idleTimer);
  clearTimeout(lockTimer);
  clearCopied();
  try {
    store?.close(!!draft);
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
  updateController?.abort();
  closePreview();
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
    if (testFolder) fs.writeFileSync(path.join(folder, '.folio-version'), version);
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
handle('version', 'Could not read the Folio version.', () => version, publicCall);
handle(
  'save',
  'Could not save. Check free space and data folder permissions.',
  (state, secretUpdate) => {
    store.save(state, { secretUpdate });
    closePreview();
  }
);
handle('lock', 'Could not lock Folio.', requestLock);
handle('finishLock', 'Could not keep this unsaved draft.', finishLock);
handle('takeDraft', 'Could not restore this unsaved draft.', () => {
  const sealed = draft;
  draft = null;
  return sealed ? store.openDraft(sealed) : null;
});
handle('activity', 'Could not update activity.', activity);
handle('cancelUpdate', 'Could not cancel the update.', () => updateController?.abort());
handle(
  'checkForUpdates',
  'Unable to complete the update.',
  async () => {
    const controller = new AbortController();
    updateController = controller;
    const owner = win;
    const progress = (status) => {
      if (owner === win && !controller.signal.aborted && !owner.isDestroyed())
        owner.webContents.send('folio:update-progress', status);
    };
    async function install(file, nextVersion, signal) {
      signal.throwIfAborted();
      if (!isMac) return installWindows(file, process.execPath, signal);
      const result = await installMac(file, nextVersion, process.execPath, signal, {
        relaunch: (execPath) => app.relaunch({ execPath, args: [] }),
        trash: (previous) => shell.trashItem(previous),
      });
      if (result === 'manual' && !signal.aborted) shell.showItemInFolder(file);
      return result;
    }
    try {
      const result = await runUpdate({
        installed: version,
        root: updates,
        signal: controller.signal,
        progress,
        install: app.isPackaged && !testFolder ? install : null,
      });
      if (result.status === 'windows' || result.status === 'mac') {
        // Normal window shutdown refreshes the encrypted recovery copy and clears the key.
        closePreview();
        clearCopied();
        app.quit();
      }
      return result;
    } finally {
      updateController = null;
    }
  },
  exclusive
);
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
  'pickAttachments',
  'Could not read the selected files. Check permissions and try again.',
  async (keep) => {
    const token = generation;
    const result = await dialog.showOpenDialog(win, {
      title: 'Attach files to Folio',
      buttonLabel: 'Attach',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Documents, images, configurations and backups', extensions: DOCUMENT_TYPES }],
    });
    if (result.canceled || generation !== token || locking) return [];
    return store.stageAttachments(result.filePaths, keep);
  },
  exclusive
);
handle('discardAttachments', 'Could not discard pending attachments.', () => store.discardAttachments());
handle('previewAttachment', 'Could not preview this file.', async (itemId, fileId) => {
  const file = store.attachment(itemId, fileId);
  const ext = path.extname(file.name).slice(1).toLowerCase();
  if (ext === 'pdf') {
    if (!file.bytes.subarray(0, 1024).includes('%PDF-'))
      throw new FolioError('This file does not appear to be a PDF.');
    await showPDF(file);
    return { separateWindow: true };
  }
  if (['txt', 'md', 'csv', 'tsv', 'log', 'json', 'xml'].includes(ext)) {
    const limit = 256 * 1024;
    return { text: file.bytes.toString('utf8', 0, limit), truncated: file.size > limit };
  }
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'].includes(ext)) {
    return { bytes: file.bytes, type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext) };
  }
  throw new FolioError('Save a copy to view this type of file.');
});
handle(
  'saveAttachment',
  'Could not save the file. Choose a writable location and try again.',
  async (itemId, fileId) => {
    const token = generation;
    const { name } = store.attachment(itemId, fileId, true);
    const result = await dialog.showSaveDialog(win, {
      title: 'Save an unencrypted copy',
      buttonLabel: 'Save unencrypted copy',
      defaultPath: path.join(app.getPath('documents'), name),
      filters: [{ name: 'Original format', extensions: [path.extname(name).slice(1)] }],
    });
    if (result.canceled || token !== generation || locking) return false;
    store.exportAttachment(itemId, fileId, result.filePath);
    return true;
  },
  exclusive
);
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
    closePreview();
    store.save(data.state, { importing: true, secrets: data.secrets, files: data.files });
    clearCopied();
    return data.state;
  },
  exclusive
);

// PDFium runs in a separate, sandboxed window. The temporary session has
// no Folio preload, disk cache, network access or file:// access.
let pdfSession, preview;
const pdfURL = 'folio-preview://local/document.pdf';
function closePreview() {
  if (preview && !preview.isDestroyed()) preview.destroy();
}
async function showPDF(file) {
  closePreview();
  if (!pdfSession) {
    pdfSession = session.fromPartition('folio-preview', { cache: false });
    pdfSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    pdfSession.setPermissionCheckHandler(() => false);
    pdfSession.on('will-download', (event) => event.preventDefault());
    pdfSession.webRequest.onBeforeRequest(({ url }, callback) => {
      const local =
        url.split('#')[0] === pdfURL ||
        url.startsWith('chrome-extension://') ||
        url.startsWith('chrome://resources/');
      callback({ cancel: !local });
    });
  }
  const viewer = new BrowserWindow({
    parent: win,
    title: file.name + ' — Folio',
    width: 940,
    height: 860,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      session: pdfSession,
      plugins: true,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false,
      disableDialogs: true,
      spellcheck: false,
    },
  });
  preview = viewer;
  viewer.once('closed', () => {
    file.bytes.fill(0);
    pdfSession.protocol.unhandle('folio-preview');
    preview = null;
  });
  pdfSession.protocol.handle('folio-preview', (request) => {
    if (locking || request.url.split('#')[0] !== pdfURL || store?.status() !== 'open')
      return new Response(null, { status: 403 });
    return new Response(file.bytes, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(file.size),
        'Content-Disposition': 'inline',
        'Cache-Control': 'no-store',
        'Content-Security-Policy':
          "default-src 'none'; object-src 'self'; frame-src 'self' chrome-extension:",
      },
    });
  });
  viewer.on('page-title-updated', (event) => event.preventDefault());
  viewer.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  viewer.webContents.on('will-navigate', (event) => event.preventDefault());
  viewer.webContents.on('before-mouse-event', activity);
  viewer.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    activity();
    const key = input.key.toLowerCase();
    const command = input.control || input.meta;
    if (key === 'escape' || (command && key === 'w')) {
      event.preventDefault();
      viewer.close();
    } else if (command && key === 'l' && input.shift) {
      event.preventDefault();
      requestLock();
    } else if (command && ['s', 'p'].includes(key)) event.preventDefault();
  });
  try {
    await viewer.loadURL(pdfURL + '#toolbar=0');
    if (!viewer.isDestroyed() && !locking) viewer.show();
  } catch (error) {
    if (viewer.isDestroyed()) return;
    viewer.destroy();
    throw error;
  }
}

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
    cleanDownloads(updates);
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

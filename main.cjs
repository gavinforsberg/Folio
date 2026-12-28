'use strict';

const { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { FolioError, openStore, readBackup } = require('./storage.cjs');

const appId = 'app.folio.knowledge';
const isMac = process.platform === 'darwin';
const base = (process.platform === 'win32' && process.env.LOCALAPPDATA) || app.getPath('appData');
const testFolder = process.env.FOLIO_TEST_DIR || app.commandLine.getSwitchValue('user-data-dir');
const folder = testFolder ? path.resolve(testFolder) : path.join(base, appId);
const home = pathToFileURL(path.join(__dirname, 'index.html')).href;
const filters = [{ name: 'Folio backup', extensions: ['json'] }];

app.setName('Folio');
if (process.platform === 'win32') app.setAppUserModelId(appId);
fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
app.setPath('userData', folder);

let win;
let store;
let importing = false;

function handle(name, failure, action) {
  ipcMain.handle('folio:' + name, async (event, ...args) => {
    const contents = win?.webContents;
    if (
      !contents ||
      event.sender !== contents ||
      event.senderFrame !== contents.mainFrame ||
      event.senderFrame.url.split('#')[0] !== home
    ) {
      return { error: 'This request did not come from Folio.' };
    }
    try {
      return { value: await action(...args) };
    } catch (error) {
      return { error: error instanceof FolioError ? error.message : failure };
    }
  });
}

handle('load', 'Could not open your library. Check the data folder and try again.', () => {
  store ??= openStore(folder);
  return store.load();
});

handle('save', 'Could not save the library. Check free space and data folder permissions.', (state) => {
  if (importing) throw new FolioError('Finish importing your backup before saving.');
  store.save(state);
});

handle('showFolder', 'Could not open the data folder.', async () => {
  if (await shell.openPath(folder)) throw new FolioError('Could not open the data folder.');
});

handle('openURL', 'Could not open this link in the default browser.', async (value) => {
  const invalid = new FolioError('Use an HTTP or HTTPS web address without embedded credentials.');
  if (
    typeof value !== 'string' ||
    value.length > 4096 ||
    !/^https?:\/\/[^/]/i.test(value) ||
    /[\x00-\x20\\]/.test(value) ||
    !URL.canParse(value)
  )
    throw invalid;
  const url = new URL(value);
  if (!url.hostname || url.username || url.password) throw invalid;
  await shell.openExternal(url.href);
});

handle(
  'exportBackup',
  'Could not write the backup. Choose a writable folder and try again.',
  async () => {
    const result = await dialog.showSaveDialog(win, {
      title: 'Export Folio backup',
      defaultPath: path.join(
        app.getPath('documents'),
        'Folio-' + new Date().toISOString().slice(0, 10) + '.json'
      ),
      filters,
    });
    if (result.canceled) return false;
    store.exportBackup(result.filePath);
    return true;
  }
);

handle(
  'importBackup',
  'Could not restore this backup. Check the file and available disk space.',
  async () => {
    if (importing) throw new FolioError('Finish the current import first.');
    importing = true;
    const owner = win;
    try {
      const result = await dialog.showOpenDialog(owner, {
        title: 'Import Folio backup',
        filters,
        properties: ['openFile'],
      });
      if (result.canceled || win !== owner) return null;
      const state = readBackup(result.filePaths[0]);
      const confirmation = await dialog.showMessageBox(owner, {
        type: 'warning',
        message: 'Replace your library with this backup?',
        detail: `This backup contains ${state.collections.length} collections and ${state.items.length} items, including trash. Folio will first make a recovery copy of your saved library in the Backups folder.`,
        buttons: ['Cancel', 'Replace library'],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (confirmation.response !== 1 || win !== owner) return null;
      store.save(state, { importing: true });
      return state;
    } finally {
      importing = false;
    }
  }
);

function createWindow() {
  win = new BrowserWindow({
    title: 'Folio',
    width: 1280,
    height: 850,
    minWidth: 800,
    minHeight: 560,
    show: false,
    backgroundColor: '#ffffff',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: 'Discard your unsaved changes?',
      buttons: ['Keep editing', 'Discard changes'],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice === 1) event.preventDefault();
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    win = null;
    try {
      store?.close();
    } catch {
      dialog.showErrorBox(
        'Folio backup',
        'Could not refresh the daily backup. Check the Backups folder and free space.'
      );
    }
    store = null;
  });
  win.loadURL(home);
}

function focusOrCreate() {
  if (!app.isReady()) return;
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.focus();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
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
    createWindow();
    app.on('activate', focusOrCreate);
  });
}

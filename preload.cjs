'use strict';
const { contextBridge, ipcRenderer } = require('electron');

async function call(method, ...args) {
  const reply = await ipcRenderer.invoke('folio:' + method, ...args);
  if (reply.error) throw new Error(reply.error);
  return reply.value;
}

contextBridge.exposeInMainWorld('folio', {
  status: () => call('status'),
  version: () => call('version'),
  checkForUpdates: () => call('checkForUpdates'),
  cancelUpdate: () => call('cancelUpdate'),
  onUpdateProgress: (callback) => {
    ipcRenderer.on('folio:update-progress', (_event, progress) => callback(progress));
  },
  setup: (password) => call('setup', password),
  unlock: (password) => call('unlock', password),
  lock: () => call('lock'),
  onLock: (callback) => {
    ipcRenderer.on('folio:will-lock', () => callback());
  },
  finishLock: (snapshot) => call('finishLock', snapshot),
  takeDraft: () => call('takeDraft'),
  activity: () => call('activity'),
  changePassword: (previous, next) => call('changePassword', previous, next),
  load: () => call('load'),
  save: (state, secretUpdate) => call('save', state, secretUpdate),
  pickAttachments: (keep) => call('pickAttachments', keep),
  discardAttachments: () => call('discardAttachments'),
  previewAttachment: (itemId, fileId) => call('previewAttachment', itemId, fileId),
  saveAttachment: (itemId, fileId) => call('saveAttachment', itemId, fileId),
  generatePassword: () => call('generatePassword'),
  copyCredential: (id, field) => call('copyCredential', id, field),
  reveal: (id) => call('reveal', id),
  exportBackup: () => call('exportBackup'),
  importBackup: (password) => call('importBackup', password),
  showFolder: () => call('showFolder'),
  openURL: (url) => call('openURL', url),
});

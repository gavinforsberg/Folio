'use strict';

const { contextBridge, ipcRenderer } = require('electron');

async function call(method, ...args) {
  const reply = await ipcRenderer.invoke('folio:' + method, ...args);
  if (reply.error) throw new Error(reply.error);
  return reply.value;
}

contextBridge.exposeInMainWorld('folio', {
  load: () => call('load'),
  save: (state) => call('save', state),
  exportBackup: () => call('exportBackup'),
  importBackup: () => call('importBackup'),
  showFolder: () => call('showFolder'),
  openURL: (url) => call('openURL', url),
});

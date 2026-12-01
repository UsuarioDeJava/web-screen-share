// Ponte da tela de novidades (pages/changelog.html).
const { contextBridge, ipcRenderer } = require('electron');
ipcRenderer.on('desktop:visual-mode', (_event, mode) => {
  const value = ['normal', 'economy', 'auto'].includes(mode) ? mode : 'normal';
  document.documentElement.toggleAttribute('data-wss-economy', value === 'economy');
});
contextBridge.exposeInMainWorld('wssNews', {
  data: () => ipcRenderer.invoke('changelog:data'),
  all: () => ipcRenderer.invoke('changelog:all'),
  close: () => ipcRenderer.invoke('changelog:close'),
  open: (href) => ipcRenderer.invoke('changelog:open', String(href || '')),
  idea: (idea, credit) => ipcRenderer.invoke('changelog:idea', { idea: String(idea || ''), credit: String(credit || '') }),
  onMode: (callback) => ipcRenderer.on('changelog:mode', (_event, mode) => callback(mode)),
});

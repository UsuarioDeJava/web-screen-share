// Ponte da janela de início: recebe o estado.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('wssSplash', {
  onState: (callback) => { ipcRenderer.on('splash:state', (_event, state) => callback(state)); },
});

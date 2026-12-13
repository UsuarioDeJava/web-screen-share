// Ponte do aviso dos clipes por cima do jogo (clip-toast.js).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clipToast', {
  onState: (callback) => ipcRenderer.on('clip-toast:state', (_event, value) => callback(value)),
});

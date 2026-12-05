// Ponte da janela de início: recebe o estado e o tema da sala; avisa quando pode aparecer.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('wssSplash', {
  onState: (callback) => { ipcRenderer.on('splash:state', (_event, state) => callback(state)); },
  theme: () => ipcRenderer.invoke('splash:theme'),
  ready: () => ipcRenderer.send('splash:ready'),
});

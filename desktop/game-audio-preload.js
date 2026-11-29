// Janela escondida do som da captura de jogo (pages/game-audio.html).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('gameAudio', {
  onStart: (fn) => ipcRenderer.on('game-audio:start', (_e, info) => fn(info)),
  onPcm: (fn) => ipcRenderer.on('game-audio:pcm', (_e, pcm) => fn(pcm)),
  ready: () => ipcRenderer.send('game-audio:ready'),
  packets: (list) => ipcRenderer.send('game-audio:packets', list),
  failed: (error) => ipcRenderer.send('game-audio:error', String(error).slice(0, 300)),
});

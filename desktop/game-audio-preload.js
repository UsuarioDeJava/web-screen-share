// Janela escondida do som da captura de jogo (pages/game-audio.html).
const { contextBridge, ipcRenderer } = require('electron');
// A língua do app (Configurações › Aparência), para a tradução da página (shared/i18n.js).
try { contextBridge.exposeInMainWorld('wssLang', ipcRenderer.sendSync('i18n:lang')); } catch { /* sem a língua: a página escolhe */ }
contextBridge.exposeInMainWorld('gameAudio', {
  onStart: (fn) => ipcRenderer.on('game-audio:start', (_e, info) => fn(info)),
  onPcm: (fn) => ipcRenderer.on('game-audio:pcm', (_e, pcm) => fn(pcm)),
  ready: () => ipcRenderer.send('game-audio:ready'),
  packets: (list) => ipcRenderer.send('game-audio:packets', list),
  failed: (error) => ipcRenderer.send('game-audio:error', String(error).slice(0, 300)),
});

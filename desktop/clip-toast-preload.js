// Ponte do aviso dos clipes por cima do jogo (clip-toast.js).
const { contextBridge, ipcRenderer } = require('electron');
// A língua do app (Configurações › Aparência), para a tradução da página (shared/i18n.js).
try { contextBridge.exposeInMainWorld('wssLang', ipcRenderer.sendSync('i18n:lang')); } catch { /* sem a língua: a página escolhe */ }

contextBridge.exposeInMainWorld('clipToast', {
  onState: (callback) => ipcRenderer.on('clip-toast:state', (_event, value) => callback(value)),
});

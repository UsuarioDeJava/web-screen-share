// Ponte da janela de início: recebe o estado e o tema da sala; avisa quando pode aparecer.
const { contextBridge, ipcRenderer } = require('electron');
// A língua do app (Configurações › Aparência), para a tradução da página (shared/i18n.js).
try { contextBridge.exposeInMainWorld('wssLang', ipcRenderer.sendSync('i18n:lang')); } catch { /* sem a língua: a página escolhe */ }

contextBridge.exposeInMainWorld('wssSplash', {
  onState: (callback) => { ipcRenderer.on('splash:state', (_event, state) => callback(state)); },
  theme: () => ipcRenderer.invoke('splash:theme'),
  ready: () => ipcRenderer.send('splash:ready'),
});

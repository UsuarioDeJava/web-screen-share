// A janela da administração (/admin) não recebe a ponte da sala (preload.js): só a língua do app.
// Aberta sem window.opener, ela não tem de quem copiar.
const { contextBridge, ipcRenderer } = require('electron');
try { contextBridge.exposeInMainWorld('wssLang', ipcRenderer.sendSync('i18n:lang')); } catch { /* sem a língua: a página escolhe */ }

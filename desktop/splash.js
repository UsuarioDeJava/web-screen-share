// Janela de início (como a do Discord): aparece antes do app, procura atualização e, com as
// automáticas ligadas, baixa e instala antes de abrir (updates.startup). Também mostra
// quando o app acabou de ser atualizado. onSkip: o "Abrir agora" (aparece se demorar).
const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');

function createSplash({ icon, pages, version, onSkip = () => {} }) {
  const win = new BrowserWindow({
    width: 300,
    height: 330,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    center: true,
    backgroundColor: '#07080d',
    icon,
    title: 'Web Screen Share',
    webPreferences: { preload: path.join(__dirname, 'splash-preload.js'), contextIsolation: true, sandbox: true },
  });
  let last = null;
  win.loadFile(path.join(pages, 'splash.html'), { query: { version } });
  win.once('ready-to-show', () => { if (!win.isDestroyed()) win.show(); });
  win.webContents.on('did-finish-load', () => { if (last && !win.isDestroyed()) win.webContents.send('splash:state', last); });
  const skip = (event) => { if (!win.isDestroyed() && event.sender === win.webContents) onSkip(); };
  ipcMain.on('splash:skip', skip);
  win.on('closed', () => ipcMain.removeListener('splash:skip', skip));
  return {
    win,
    set(state) {
      last = state;
      if (!win.isDestroyed() && !win.webContents.isLoading()) win.webContents.send('splash:state', state);
    },
    close() { if (!win.isDestroyed()) win.destroy(); },
  };
}

module.exports = { createSplash };

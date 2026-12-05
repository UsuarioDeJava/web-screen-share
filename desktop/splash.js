// Janela de início: aparece enquanto o app abre e mostra quando ele acabou de ser atualizado.
// Não espera atualização (ela baixa com o app aberto, updates.js). Abre com o tema da sala
// guardado (theme: { css, base } ou null) e só aparece depois de aplicar ele.
const { BrowserWindow, ipcMain } = require('electron');
const path = require('path');

function createSplash({ icon, pages, version, theme = null }) {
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
  const show = () => { if (!win.isDestroyed() && !win.isVisible()) win.show(); };
  const fromSplash = (event) => !win.isDestroyed() && event.sender === win.webContents;
  ipcMain.handle('splash:theme', (event) => (fromSplash(event) && theme && theme.css ? theme : null));
  const onReady = (event) => { if (fromSplash(event)) show(); };
  ipcMain.on('splash:ready', onReady);
  win.on('closed', () => { ipcMain.removeHandler('splash:theme'); ipcMain.removeListener('splash:ready', onReady); });
  win.loadFile(path.join(pages, 'splash.html'), { query: { version } });
  // A página avisa quando o tema já está aplicado; se demorar, aparece assim mesmo.
  win.once('ready-to-show', () => setTimeout(show, 400));
  win.webContents.on('did-finish-load', () => { if (last && !win.isDestroyed()) win.webContents.send('splash:state', last); });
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

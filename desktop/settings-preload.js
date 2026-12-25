const { contextBridge, ipcRenderer } = require('electron');
// A língua do app (Configurações › Aparência), para a tradução da página (shared/i18n.js).
try { contextBridge.exposeInMainWorld('wssLang', ipcRenderer.sendSync('i18n:lang')); } catch { /* sem a língua: a página escolhe */ }
ipcRenderer.on('desktop:visual-mode', (_event, mode) => {
  const value = ['normal', 'economy', 'auto'].includes(mode) ? mode : 'normal';
  const root = document.documentElement;
  if (root && root.getAttribute('data-wss-visual-mode') !== value) {
    root.setAttribute('data-wss-visual-mode', value);
    root.toggleAttribute('data-wss-economy', value === 'economy');
  }
});
contextBridge.exposeInMainWorld('desktopSettings', {
  readGamepadProfiles: () => ipcRenderer.invoke('settings:gamepad-profiles'),
  onGamepadProfiles: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('desktop:gamepad-profiles', listener);
    return () => ipcRenderer.removeListener('desktop:gamepad-profiles', listener);
  },
  drivers: () => ipcRenderer.invoke('settings:drivers'),
  driverAction: (action) => ipcRenderer.invoke('settings:driver-action', String(action || '')),
  saveGamepadProfile: (value) => ipcRenderer.invoke('settings:gamepad-profile-save', value),
  read: () => ipcRenderer.invoke('settings:read'),
  readShortcuts: () => ipcRenderer.invoke('settings:shortcuts-read'),
  shortcutAction: (action) => ipcRenderer.invoke('settings:shortcuts-action', action),
  onShortcuts: (callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on('settings:shortcuts', listener);
    return () => ipcRenderer.removeListener('settings:shortcuts', listener);
  },
  save: (value) => ipcRenderer.invoke('settings:save', value),
  restart: () => ipcRenderer.invoke('settings:restart'),
  clearLog: () => ipcRenderer.invoke('settings:clear-log'),
  subscribeLog: (value) => ipcRenderer.invoke('settings:log-subscribe', value),
  exportLog: () => ipcRenderer.invoke('settings:export-log'),
  saveFrameTemplate: () => ipcRenderer.invoke('settings:frame-template'),
  checkUpdate: () => ipcRenderer.invoke('settings:check-update'),
  openChangelog: () => ipcRenderer.invoke('settings:changelog'),
  setAutoUpdate: (value) => ipcRenderer.invoke('settings:auto-update', value === true),
  setCloseToTray: (value) => ipcRenderer.invoke('settings:close-to-tray', value === true),
  appOption: (value) => ipcRenderer.invoke('settings:app-option', value),
  language: () => ipcRenderer.invoke('settings:language'),
  setLanguage: (value) => ipcRenderer.invoke('settings:language-set', value),
  captureDir: (value) => ipcRenderer.invoke('settings:capture-dir', value),
  imageDir: (value) => ipcRenderer.invoke('settings:image-dir', value),
  gamesAction: (value) => ipcRenderer.invoke('settings:games', value),
  mobilePairing: () => ipcRenderer.invoke('settings:mobile-pairing'),
  mobileDevices: () => ipcRenderer.invoke('settings:mobile-devices'),
  mobileRemove: (id) => ipcRenderer.invoke('settings:mobile-remove', String(id || '')),
  onMobileChanged: (callback) => { ipcRenderer.on('settings:mobile-changed', () => callback()); },
  onAppOptions: (callback) => { ipcRenderer.on('settings:app-options', (_event, value) => callback(value)); },
  onGames: (callback) => { ipcRenderer.on('settings:games', (_event, value) => callback(value)); },
  readRoom: (section) => ipcRenderer.invoke('settings:room-read', section),
  roomAction: (value) => ipcRenderer.invoke('settings:room-action', value),
  wallpaperStore: (value) => ipcRenderer.invoke('settings:wallpaper-store', value),
  close: () => ipcRenderer.invoke('settings:close'),
  copyText: (text) => ipcRenderer.invoke('settings:copy', String(text ?? '')),
  onSection: (callback) => { ipcRenderer.on('settings:section', (_event, value) => callback(value)); },
  // O mouse dos outros (shared/here.js): ouve a sala e devolve por onde mandar.
  here: (listen) => { ipcRenderer.on('settings:here', (_event, msg) => listen(msg)); return (msg) => ipcRenderer.send('settings:here', msg); },
  onLog: (callback) => { ipcRenderer.on('settings:log', (_event, data) => callback(data)); },
});

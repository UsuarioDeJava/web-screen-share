// Ícone na bandeja do Windows: com "Fechar minimiza na bandeja", o X só esconde a janela e
// o app continua aqui (a chamada de voz não cai). Clique abre; o menu tem Abrir e Sair.
require('./shared/i18n'); // __ e __n (textos traduzidos)
const { Tray, Menu, nativeImage } = require('electron');

function createTrayIcon({ icon, onOpen, onQuit }) {
  let tray = null;
  const menu = () => Menu.buildFromTemplate([
    { label: __('Abrir'), click: () => onOpen() },
    { type: 'separator' },
    { label: __('Sair'), click: () => onQuit() },
  ]);
  return {
    // O menu de novo, na língua atual.
    refresh() { if (tray) tray.setContextMenu(menu()); },
    // Mostra o ícone (se ainda não está). false: o sistema não deixou criar.
    show() {
      if (tray) return true;
      try {
        const image = nativeImage.createFromPath(icon);
        tray = new Tray(image.isEmpty() ? image : image.resize({ width: 32, height: 32, quality: 'best' }));
        tray.setToolTip('Web Screen Share');
        tray.setContextMenu(menu());
        tray.on('click', () => onOpen());
        tray.on('double-click', () => onOpen());
        return true;
      } catch (err) {
        console.error('Bandeja:', err && err.message);
        tray = null;
        return false;
      }
    },
    hide() {
      if (!tray) return;
      tray.destroy();
      tray = null;
    },
    get active() { return Boolean(tray); },
  };
}

module.exports = { createTrayIcon };

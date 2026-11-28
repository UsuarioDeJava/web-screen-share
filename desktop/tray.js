// Ícone na bandeja do Windows: com "Fechar minimiza na bandeja", o X só esconde a janela e
// o app continua aqui (a chamada de voz não cai). Clique abre; o menu tem Abrir e Sair.
const { Tray, Menu, nativeImage } = require('electron');

function createTrayIcon({ icon, onOpen, onQuit }) {
  let tray = null;
  return {
    // Mostra o ícone (se ainda não está). false: o sistema não deixou criar.
    show() {
      if (tray) return true;
      try {
        const image = nativeImage.createFromPath(icon);
        tray = new Tray(image.isEmpty() ? image : image.resize({ width: 32, height: 32, quality: 'best' }));
        tray.setToolTip('Web Screen Share');
        tray.setContextMenu(Menu.buildFromTemplate([
          { label: 'Abrir', click: () => onOpen() },
          { type: 'separator' },
          { label: 'Sair', click: () => onQuit() },
        ]));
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

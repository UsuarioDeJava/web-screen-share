// O aviso dos clipes por cima do jogo: com o app atrás (o atalho apertado no jogo), uma
// janelinha no canto de cima da tela onde está o mouse diz "Salvando clipe…" e depois se
// salvou ou o erro, como os avisos de gravação das placas de vídeo. Não pega o foco nem o
// mouse e fica fora da captura (quem assiste não vê). Com a sala na frente, o aviso é o dela.
//
//   createClipToast({ BrowserWindow, screen, pages, preload }) -> { show({ state, text }), hide() }
//   state: 'saving' | 'saved' | 'error' | 'done' (some na hora)
const path = require('node:path');

const WIDTH = 380;
const HEIGHT = 84;
const MARGIN = 18;
const HIDE_AFTER = { saving: 60000, saved: 3500, error: 6000 };

function createClipToast({ BrowserWindow, screen, pages, preload }) {
  let win = null;
  let ready = null;
  let timer = null;

  function create() {
    win = new BrowserWindow({
      width: WIDTH, height: HEIGHT, show: false, transparent: true, backgroundColor: '#00000000', frame: false,
      resizable: false, movable: false, focusable: false, skipTaskbar: true, hasShadow: false, fullscreenable: false,
      alwaysOnTop: true, title: 'Clipes — Web Screen Share',
      webPreferences: { preload, contextIsolation: true, sandbox: true, backgroundThrottling: false },
    });
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setContentProtection(true);
    win.on('closed', () => { win = null; ready = null; });
    ready = new Promise((resolve) => win.webContents.once('did-finish-load', resolve));
    win.loadFile(path.join(pages, 'clip-toast.html'));
  }

  function place() {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const area = display.workArea;
    win.setBounds({ x: Math.round(area.x + area.width - WIDTH - MARGIN), y: Math.round(area.y + MARGIN), width: WIDTH, height: HEIGHT });
  }

  function hide() {
    clearTimeout(timer);
    timer = null;
    if (win && !win.isDestroyed()) {
      win.webContents.send('clip-toast:state', null);
      win.hide();
    }
  }

  async function show(value) {
    const state = value && ['saving', 'saved', 'error'].includes(value.state) ? value.state : null;
    if (!state) { hide(); return; }
    const text = String(value.text || '').slice(0, 200);
    if (!win || win.isDestroyed()) create();
    const self = win;
    await ready;
    if (self !== win || self.isDestroyed()) return;
    place();
    self.webContents.send('clip-toast:state', { state, text });
    if (!self.isVisible()) self.showInactive();
    clearTimeout(timer);
    timer = setTimeout(hide, HIDE_AFTER[state]);
  }

  return { show, hide, get window() { return win; } };
}

module.exports = { createClipToast };

// O aviso dos clipes por cima do jogo: com o app atrás (o atalho apertado no jogo), uma
// janelinha no canto de cima da tela onde está o mouse diz "Salvando clipe…" e depois se
// salvou ou o erro, como os avisos de gravação das placas de vídeo. Não pega o foco nem o
// mouse e fica fora da captura (quem assiste não vê). Com a sala na frente, o aviso é o dela.
//
//   createClipToast({ BrowserWindow, screen, pages, preload }) -> { show({ state, text, progress }), hide() }
//   state: 'saving' | 'saved' | 'error' | 'done' (some na hora); progress: 0 a 100, ao salvar;
//   at: o canto, 'top-right' (o de sempre), 'top-left', 'bottom-right' ou 'bottom-left'
require('./shared/i18n'); // __ e __n (textos traduzidos)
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
      alwaysOnTop: true, title: __('Clipes — Web Screen Share'),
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

  function place(at) {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const area = display.workArea;
    const left = at === 'top-left' || at === 'bottom-left', bottom = at === 'bottom-left' || at === 'bottom-right';
    win.setBounds({ x: Math.round(left ? area.x + MARGIN : area.x + area.width - WIDTH - MARGIN),
      y: Math.round(bottom ? area.y + area.height - HEIGHT - MARGIN : area.y + MARGIN), width: WIDTH, height: HEIGHT });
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
    const progress = state === 'saving' && Number.isFinite(value.progress) ? Math.max(0, Math.min(100, value.progress)) : null;
    if (!win || win.isDestroyed()) create();
    const self = win;
    await ready;
    if (self !== win || self.isDestroyed()) return;
    self.webContents.send('clip-toast:state', { state, text, progress });
    // A tela do mouse na hora que aparece; depois fica nela até sumir.
    if (!self.isVisible()) { place(value.at); self.showInactive(); }
    clearTimeout(timer);
    timer = setTimeout(hide, HIDE_AFTER[state]);
  }

  return { show, hide, get window() { return win; } };
}

module.exports = { createClipToast };

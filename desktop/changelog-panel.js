require('./shared/i18n'); // __ e __n (textos traduzidos)
const { WebContentsView, ipcMain, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const changelog = require('./changelog');

// Novidades: um popup por cima da sala (como as Configurações), com tudo o que mudou desde a
// versão que a pessoa usava. Abre sozinho na primeira vez que ela entra na sala depois de
// atualizar, e pelo "Ver novidades" das Configurações. Também leva a sugestão de ideia pro
// GitHub (abre a issue preenchida no navegador; a pessoa confirma com a conta dela).
// getData(mode): { mode, current, from, versions, total }; onClose(mode): ao fechar.
function createChangelogPanel({ getParent, getInset = () => 0, getZoom = () => 1, getData, theme = null, onClose = () => {}, visualMode = () => 'normal' }) {
  let view = null;
  let parent = null;
  let mode = 'update';
  const url = pathToFileURL(path.join(__dirname, 'pages', 'changelog.html')).href;
  const contents = () => (view && !view.webContents.isDestroyed() ? view.webContents : null);
  const parentAlive = () => Boolean(parent) && !parent.isDestroyed();
  const allowed = (event) => {
    const wc = contents();
    return Boolean(wc) && event.sender === wc && event.senderFrame === wc.mainFrame && event.senderFrame.url === url;
  };
  // O tamanho do popup (automático pela tela, ou o escolhido): vale assim que a página entra.
  function resize() {
    const wc = contents();
    if (wc && wc.getURL() === url && wc.getZoomFactor() !== getZoom()) wc.setZoomFactor(getZoom());
  }
  function layout() {
    if (!view || !parentAlive()) return;
    const [width, height] = parent.getContentSize();
    const top = Math.max(0, Math.min(Math.round(getInset() || 0), height));
    view.setBounds({ x: 0, y: top, width, height: height - top });
    resize();
  }
  const parentEvents = { resize: layout, 'enter-full-screen': layout, 'leave-full-screen': layout };

  function close() {
    if (!view) return;
    const closing = view;
    const closedMode = mode;
    view = null;
    if (parentAlive()) {
      for (const [name, handler] of Object.entries(parentEvents)) parent.off(name, handler);
      parent.contentView.removeChildView(closing);
      if (parent.isFocused()) parent.webContents.focus();
    }
    parent = null;
    if (!closing.webContents.isDestroyed()) closing.webContents.close();
    onClose(closedMode);
  }

  for (const [channel, handler] of Object.entries({
    'changelog:data': async () => ({ ...getData(mode), theme: theme ? await theme().catch(() => null) : null }),
    'changelog:all': () => getData('all'),
    'changelog:close': () => { setImmediate(close); return { ok: true }; },
    // Só links https (o GitHub do projeto, os PRs citados): abrem no navegador.
    'changelog:open': (href) => {
      if (typeof href !== 'string' || !/^https:\/\/[^\s]+$/.test(href) || href.length > 2000) return { ok: false };
      shell.openExternal(href);
      return { ok: true };
    },
    'changelog:idea': (value) => {
      const idea = String(value?.idea || '').trim();
      if (idea.length < 3) return { ok: false, error: __('Escreva a ideia primeiro.') };
      shell.openExternal(changelog.ideaUrl({ idea, credit: value?.credit, version: getData(mode).current }));
      return { ok: true };
    },
  })) {
    ipcMain.handle(channel, (event, value) => {
      if (!allowed(event)) throw new Error(__('Não permitido.'));
      return handler(value);
    });
  }

  return {
    // which: 'update' (o que mudou desde a versão de antes) ou 'all' (tudo).
    open(which = 'update') {
      mode = which === 'all' ? 'all' : 'update';
      const current = contents();
      if (current && parentAlive()) { current.send('changelog:mode', mode); current.focus(); return; }
      parent = getParent();
      if (!parentAlive()) { parent = null; return; }
      view = new WebContentsView({
        webPreferences: { preload: path.join(__dirname, 'changelog-preload.js'), contextIsolation: true, sandbox: true, spellcheck: true },
      });
      view.setBackgroundColor('#00000000');
      const wc = view.webContents;
      wc.setWindowOpenHandler(() => ({ action: 'deny' }));
      wc.on('will-navigate', (event) => event.preventDefault());
      wc.on('before-input-event', (event, input) => {
        if (input.type === 'keyDown' && (input.key === 'F12' || ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i'))) { wc.toggleDevTools(); event.preventDefault(); }
      });
      wc.on('did-navigate', resize);
      wc.on('render-process-gone', () => { if (contents() === wc) close(); });
      wc.once('destroyed', () => { if (view && view.webContents === wc) close(); });
      wc.once('did-finish-load', () => {
        if (contents() !== wc) return;
        wc.send('desktop:visual-mode', visualMode());
        wc.focus();
      });
      for (const [name, handler] of Object.entries(parentEvents)) parent.on(name, handler);
      layout();
      parent.contentView.addChildView(view);
      if (parent.isMinimized()) parent.restore();
      parent.focus();
      wc.loadURL(url);
    },
    close,
    layout,
    isOpen: () => Boolean(contents()),
  };
}

module.exports = { createChangelogPanel };

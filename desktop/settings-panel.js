require('./shared/i18n'); // __ e __n (textos traduzidos)
const { WebContentsView, ipcMain, dialog, clipboard } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// As configurações abrem como um popup dentro da janela principal, não numa janela a
// mais: uma camada transparente do tamanho da janela, com o painel no meio (a página
// desenha o fundo escurecido e o cartão). Fecha no X, no Esc, clicando fora ou no Ctrl+,;
// minimiza, muda de tamanho e fecha junto com a janela. `getInset` é a altura da barra de
// título própria (janela sem bordas), que continua de fora pra minimizar e fechar.
function createSettingsPanel({ onHere = () => {}, getParent, getInset = () => 0, getZoom = () => 1, stepZoom = () => {}, getState, readGamepadProfiles, saveGamepadProfile, drivers = async () => ({}), driverAction = async () => { throw new Error(__('Indisponível.')); }, save, restart, checkUpdate, setAutoUpdate, setCloseToTray = () => ({ on: false }), setAppOption = () => { throw new Error(__('Indisponível.')); }, language = () => ({ choice: 'auto' }), setLanguage = () => ({ ok: false }), captureDirAction = async () => { throw new Error(__('Indisponível.')); }, imageDirAction = async () => { throw new Error(__('Indisponível.')); }, gamesAction = () => { throw new Error(__('Indisponível.')); }, wallpaperStore = () => { throw new Error(__('Indisponível.')); }, mobile = null, openChangelog = () => ({ ok: false }), room, activity, getShortcuts, shortcutAction }) {
  let view = null;
  let parent = null;
  let timer = null;
  let following = false;
  let cursor = null;
  const url = pathToFileURL(path.join(__dirname, 'pages', 'settings.html')).href;
  const contents = () => (view && !view.webContents.isDestroyed() ? view.webContents : null);
  const parentAlive = () => Boolean(parent) && !parent.isDestroyed();
  function allowed(event) {
    const wc = contents();
    return Boolean(wc) && event.sender === wc && event.senderFrame === wc.mainFrame && event.senderFrame.url === url;
  }
  const showing = () => Boolean(contents()) && parentAlive() && parent.isVisible() && !parent.isMinimized();
  function queue() {
    if (!following || timer || !showing()) return;
    timer = setTimeout(() => {
      timer = null;
      if (following && showing()) {
        const packet = activity.changes(cursor);
        cursor = { epoch: packet.epoch, lastId: packet.lastId };
        contents().send('settings:log', packet);
      }
    }, 250);
  }
  activity.subscribe(queue);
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
  const parentEvents = { resize: layout, 'enter-full-screen': layout, 'leave-full-screen': layout, restore: queue, show: queue };

  function close() {
    if (!view) return;
    const closing = view;
    view = null;
    room.cancel(); clearTimeout(timer); timer = null; following = false; cursor = null;
    if (parentAlive()) {
      for (const [name, handler] of Object.entries(parentEvents)) parent.off(name, handler);
      parent.contentView.removeChildView(closing);
      if (parent.isFocused()) parent.webContents.focus();
    }
    parent = null;
    if (!closing.webContents.isDestroyed()) closing.webContents.close();
    onHere({ t: 'views', list: [] }); // fechou: o mouse volta a ser o da sala
  }

  // Com o foco no popup, os atalhos da janela principal não chegam: os que fazem sentido
  // aqui são tratados aqui (o Esc fica com a página, pra fechar com a animação).
  function shortcut(event, input) {
    if (input.type !== 'keyDown') return;
    const key = input.key.toLowerCase();
    const ctrl = input.control || input.meta;
    if (ctrl && (key === ',' || input.code === 'Comma')) close();
    else if (ctrl && ['=', '+', '-', '0'].includes(key)) stepZoom(key === '0' ? 0 : key === '-' ? -1 : 1);
    else if (key === 'f12' || (ctrl && input.shift && key === 'i')) contents()?.toggleDevTools();
    else return;
    event.preventDefault();
  }

  for (const [channel, handler] of Object.entries({
    'settings:read': getState,
    'settings:shortcuts-read': getShortcuts,
    'settings:shortcuts-action': shortcutAction,
    'settings:gamepad-profiles': readGamepadProfiles,
    'settings:gamepad-profile-save': saveGamepadProfile,
    'settings:drivers': () => drivers(),
    'settings:driver-action': (action) => driverAction(String(action || '')),
    'settings:log-subscribe': (value) => {
      following = value?.live === true;
      clearTimeout(timer); timer = null;
      if (!following) return null;
      const packet = activity.changes(value.cursor);
      cursor = { epoch: packet.epoch, lastId: packet.lastId };
      return packet;
    },
    'settings:save': save,
    'settings:restart': restart,
    'settings:clear-log': () => { activity.clear(); return { ok: true }; },
    'settings:check-update': checkUpdate,
    'settings:auto-update': (value) => setAutoUpdate(value === true),
    'settings:close-to-tray': (value) => setCloseToTray(value === true),
    'settings:app-option': (value) => setAppOption(value),
    'settings:language': () => language(),
    'settings:language-set': (value) => setLanguage(value),
    'settings:capture-dir': (value) => captureDirAction(value),
    'settings:image-dir': (value) => imageDirAction(value),
    'settings:games': (value) => gamesAction(value),
    'settings:wallpaper-store': (value) => wallpaperStore(value),
    'settings:changelog': () => openChangelog(),
    'settings:mobile-pairing': () => mobile.pairing(),
    'settings:mobile-devices': () => mobile.devices(),
    'settings:mobile-remove': (id) => mobile.remove(id),
    'settings:room-read': (section) => room.read(section),
    'settings:room-action': (value) => room.action(value),
    'settings:export-log': async () => {
      const result = await dialog.showSaveDialog(parentAlive() ? parent : undefined, {
        title: __('Exportar log de atividade'),
        defaultPath: `web-screen-share-log-${new Date().toISOString().replace(/[:.]/g, '-')}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (result.canceled || !result.filePath) return { saved: false };
      await fs.writeFile(result.filePath, JSON.stringify({ exportedAt: new Date().toISOString(), ...activity.exported() }, null, 2), 'utf8');
      return { saved: true };
    },
    // Molde da moldura personalizada (desktop/shared/frames/molde.png).
    'settings:frame-template': async () => {
      const result = await dialog.showSaveDialog(parentAlive() ? parent : undefined, {
        title: __('Salvar molde da moldura'),
        defaultPath: 'molde-moldura.png',
        filters: [{ name: 'PNG', extensions: ['png'] }],
      });
      if (result.canceled || !result.filePath) return { saved: false };
      await fs.writeFile(result.filePath, await fs.readFile(path.join(__dirname, 'shared', 'frames', 'molde.png')));
      return { saved: true };
    },
    'settings:close': () => { setImmediate(close); return { ok: true }; },
    // Copiar (endereço e token do OBS, resultado do teste...): a página é um arquivo
    // local, sem permissão pra área de transferência do navegador; o app copia.
    'settings:copy': (text) => { clipboard.writeText(String(text ?? '').slice(0, 1000000)); return { ok: true }; },
  })) {
    ipcMain.handle(channel, (event, value) => {
      // Uma notificação de aba oculta pode já estar em trânsito ao fechar o popup.
      if (channel === 'settings:log-subscribe' && value?.live === false && !contents()) return null;
      if (!allowed(event)) throw new Error(__('Não permitido.'));
      return handler(value);
    });
  }

  // O mouse pelo app (shared/here.js): da página para a sala e da sala para a página.
  ipcMain.on('settings:here', (event, msg) => { if (allowed(event) && msg && typeof msg === 'object') onHere(msg); });

  return {
    here(msg) { contents()?.send('settings:here', msg); },
    open(section = 'profile') {
      const current = contents();
      if (current && parentAlive()) {
        if (parent.isMinimized()) parent.restore();
        parent.show(); parent.focus(); current.focus();
        current.send('settings:section', section);
        return;
      }
      close();
      parent = getParent();
      if (!parentAlive()) { parent = null; return; }
      view = new WebContentsView({
        webPreferences: { preload: path.join(__dirname, 'settings-preload.js'), contextIsolation: true, sandbox: true, spellcheck: false },
      });
      view.setBackgroundColor('#00000000');
      const wc = view.webContents;
      wc.setWindowOpenHandler(() => ({ action: 'deny' }));
      wc.on('will-navigate', (event) => event.preventDefault());
      wc.on('before-input-event', shortcut);
      wc.on('did-navigate', resize);
      wc.on('render-process-gone', () => { if (contents() === wc) close(); });
      wc.once('destroyed', () => { if (view && view.webContents === wc) close(); });
      wc.once('did-finish-load', () => {
        if (contents() !== wc) return;
        wc.send('settings:section', section);
        wc.send('desktop:visual-mode', getState().preferences.visualMode);
        wc.focus();
        queue();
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
    // A língua do app mudou: a página carrega de novo, na mesma aba.
    reload(section) {
      const wc = contents();
      if (!wc) return;
      wc.once('did-finish-load', () => { if (contents() === wc) { wc.send('settings:section', section); wc.send('desktop:visual-mode', getState().preferences.visualMode); } });
      wc.reload();
    },
    gamepadProfilesChanged(value) { if (contents()) contents().send('desktop:gamepad-profiles', value); },
    // Celular pareado, removido, conectado ou desconectado: o card "Conectar celular" atualiza.
    mobileChanged() { if (contents()) contents().send('settings:mobile-changed'); },
    visualModeChanged(value) { if (contents()) contents().send('desktop:visual-mode', value); },
    appOptionsChanged(value) { if (contents()) contents().send('settings:app-options', value); },
    shortcutsChanged(value) { if (contents()) contents().send('settings:shortcuts', value); },
    gamesChanged(value) { if (contents()) contents().send('settings:games', value); },
  };
}

module.exports = { createSettingsPanel };

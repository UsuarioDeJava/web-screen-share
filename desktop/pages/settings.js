const api = window.desktopSettings;
const $ = (id) => document.getElementById(id);
let snapshot = { rows: [], omitted: 0, enabled: true, limit: 2000 };
let paused = false;
let initialized = false;
let pendingRestart = false;
let dirty = false;
let savedForm, runtime, saving=false;
const preferenceFields=['server','fullscreen','hardware','overlay','visual-mode','capture-quality','browser-capture','logging','log-limit'];
function formValues(){
  return Object.fromEntries(preferenceFields.map(id=>[id,$(id).type==='checkbox'?$(id).checked:$(id).value]));
}
function needsRestart(values){
  let origin;
  try {origin=new URL(values.server.includes('://')?values.server:'https://'+values.server).origin;} catch {origin=values.server;}
  return origin!==runtime.activeServer || values.fullscreen!==runtime.active.fullscreen || values.hardware!==runtime.active.hardwareAcceleration;
}
// Uma barra só, embaixo, para o que precisa de Salvar (aparece em qualquer aba).
function updateSaveActions(){
  if(!savedForm)return;
  const values=formValues(), changed=preferenceFields.filter(id=>values[id]!==savedForm[id]);
  dirty=changed.length>0;
  const restart=needsRestart(values);
  $('save-bar').hidden=!dirty;
  $('app-save').disabled=$('save-undo').disabled=saving;
  $('app-save').textContent=restart?__('Salvar e reiniciar'):__('Salvar');
  $('save-bar-text').textContent=restart?__('Salvar reinicia o app e encerra a transmissão atual.'):__('Há alterações não salvas.');
  updateRestartButton();
}
function undoChanges(){
  if(!savedForm)return;
  for(const id of preferenceFields){ if($(id).type==='checkbox')$(id).checked=savedForm[id]; else $(id).value=savedForm[id]; }
  updateSaveActions();
}
// No navegador (settings-web.js), as abas só do app vêm escondidas e saem da navegação.
const tabs = ['profile', 'activity', 'appearance', 'voice', 'notifications', 'stream', 'watch', 'control', 'clips', 'shortcuts', 'settings', 'connection', 'log', 'experimental']
  .filter((name) => !document.getElementById(`tab-${name}`).hidden);
// As que leem a sala ao abrir (perfil, cores, atalhos, clipes...).
const ROOM_TABS = new Set(['profile', 'activity', 'appearance', 'voice', 'notifications', 'stream', 'watch', 'control', 'clips', 'shortcuts', 'settings', 'experimental']);
let activeTab = 'profile';
let diagnosticTimer;
let diagnosticsRunning = false;
let diagnosticRead = null;
let diagnosticGeneration = 0;
let roomState = { available: false };
const categories = { people: __('Pessoas'), stream: __('Transmissões'), connection: __('Conexões'), error: __('Erros'), system: __('Aplicativo') };
const directions = { in: __('Recebido'), out: __('Enviado'), local: __('Local') };
const levels = { info: __('Info'), warn: __('Aviso'), error: __('Erro') };
function status(message, error = false) { $('status').textContent = message; $('status').classList.toggle('error', error); }
function updateRestartButton() { $('restart').hidden = dirty || !(pendingRestart || roomState.experiments?.pendingReload); }

const logNodes = new Map();
function renderLog(reset = false) {
  const query = $('search').value.trim().toLocaleLowerCase(WssI18n.locale());
  const rows = snapshot.rows.filter((row) => (!$('category').value || row.category === $('category').value)
    && (!$('level').value || row.level === $('level').value)
    && (!$('direction').value || row.direction === $('direction').value)
    && (!query || row.message.toLocaleLowerCase(WssI18n.locale()).includes(query)));
  const fragment = document.createDocumentFragment();
  const visibleIds = new Set(rows.map((row) => row.id));
  if (reset) { logNodes.clear(); $('log-rows').replaceChildren(); }
  for (const [id, node] of logNodes) if (!visibleIds.has(id)) { node.remove(); logNodes.delete(id); }
  for (const row of rows) {
    if (logNodes.has(row.id)) continue;
    const tr = document.createElement('tr');
    tr.dataset.level = row.level;
    for (const value of [new Date(row.at).toLocaleTimeString(WssI18n.times(), WssI18n.clock() === '12' ? undefined : { hour12: false }), directions[row.direction], categories[row.category], levels[row.level], row.message]) {
      const td = document.createElement('td'); td.textContent = value; tr.append(td);
    }
    fragment.append(tr);
    logNodes.set(row.id, tr);
  }
  $('log-rows').append(fragment);
  $('log-empty').hidden = rows.length > 0;
  $('log-count').textContent = snapshot.rows.length;
  $('log-status').textContent = [
    `${paused ? `${__('Visualização pausada.')} ` : ''}${snapshot.enabled ? __('Registro ativo') : __('Registro desativado')}`,
    __('{shown} exibidos de {total}', { shown: rows.length, total: snapshot.rows.length }),
    __('limite {limit}', { limit: snapshot.limit }),
    snapshot.omitted ? __n(snapshot.omitted, '{n} evento omitido por excesso de frequência', '{n} eventos omitidos por excesso de frequência') : null,
  ].filter(Boolean).join(' · ');
  if ($('follow').checked && !paused) $('log-wrap').scrollTop = $('log-wrap').scrollHeight;
}

// Copiar: no app quem copia é o próprio app (a página não tem a permissão do navegador).
const copyText = (text) => (typeof api.copyText === 'function' ? api.copyText(text) : navigator.clipboard.writeText(text));

// Lista à esquerda (como no Discord). Janela estreita: só os ícones, e o nome vai para o
// balão do tema.
const navCompact = window.matchMedia('(max-width: 760px)');
function markCompactNav() {
  for (const name of tabs) {
    const button = $(`tab-${name}`);
    const label = button.querySelector('.nav-label')?.textContent || '';
    if (navCompact.matches) { button.dataset.tip = label; button.setAttribute('data-tip-always', ''); }
    else { delete button.dataset.tip; button.removeAttribute('data-tip-always'); }
  }
}
navCompact.addEventListener('change', markCompactNav);
markCompactNav();

// A lista à esquerda: o destaque desliza até a aba escolhida.
window.WssMotion?.glide(document.querySelector('nav[role=tablist]'), { vertical: true, kind: 'pill' });
function selectTab(name, focus = false) {
  name = ({ fx: 'profile', pointer: 'profile', obs: 'stream', overlay: 'stream' })[name] || name;
  if (!tabs.includes(name)) name = 'profile';
  activeTab = name;
  diagnosticGeneration++;
  clearTimeout(diagnosticTimer);
  for (const id of tabs) {
    const active = id === name;
    $(`tab-${id}`).setAttribute('aria-selected', active);
    $(`tab-${id}`).tabIndex = active ? 0 : -1;
    $(`panel-${id}`).hidden = !active;
  }
  $(`tab-${name}`).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('settings-hint').textContent = $(`tab-${name}`).querySelector('.nav-label').textContent;
  document.querySelector('main').scrollTop = 0;
  if (name === 'log') renderLog();
  if (ROOM_TABS.has(name)) refreshRoom();
  if (name === 'shortcuts') api.readShortcuts().then(renderShortcuts).catch(error => status(error.message, true));
  if (name === 'activity') readGameDetails();
  if (name === 'stream') { refreshObs(); if (!api.web) refreshOverlay(); }
  if (name === 'connection') { refreshMobile(); pollDiagnostics(); }
  if (name === 'log' && !reportBusy) reportAction({type:'report-preview'});
  updateLogSubscription();
  if (focus) $(`tab-${name}`).focus();
}
for (const name of tabs) {
  $(`tab-${name}`).addEventListener('click', () => selectTab(name));
  $(`tab-${name}`).addEventListener('keydown', (event) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      const step = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1;
      event.preventDefault(); selectTab(event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1] : tabs[(tabs.indexOf(name) + step + tabs.length) % tabs.length], true);
    }
  });
}

function acceptLog(value) {
  if (!value) return;
  if (value.epoch < snapshot.epoch || (value.epoch === snapshot.epoch && value.lastId < snapshot.lastId)) return;
  const rows = value.reset ? value.rows : [...snapshot.rows, ...value.rows.filter((row) => row.id > (snapshot.lastId ?? 0))].filter((row) => row.id >= value.firstId).slice(-value.limit);
  snapshot = { ...value, rows };
  $('log-count').textContent = snapshot.total;
  if (activeTab === 'log') renderLog(value.reset);
}
let subscriptionGeneration = 0;
async function updateLogSubscription() {
  const generation = ++subscriptionGeneration;
  const live = activeTab === 'log' && !paused && !document.hidden;
  try {
    const packet = await api.subscribeLog({ live, cursor: { epoch: snapshot.epoch, lastId: snapshot.lastId } });
    if (live && generation === subscriptionGeneration) acceptLog(packet);
  } catch (error) { status(error.message, true); }
}
api.onLog((value) => {
  if (paused) return;
  acceptLog(value);
});

async function load() {
  const value = await api.read();
  if (value.web) {
    // No navegador não há preferências do app: só a versão do servidor no topo.
    $('version').textContent = value.version ? __('Servidor {version}', { version: value.version }) : '';
    $('version').hidden = !value.version;
    initialized = true;
    return;
  }
  renderShortcuts(value.shortcuts);
  runtime=value;
  if (!driversLoaded) { driversLoaded = true; refreshDrivers(); }
  if (!initialized || !dirty) {
    $('server').value = value.server || '';
    $('fullscreen').value = value.preferences.fullscreen;
    $('hardware').checked = value.preferences.hardwareAcceleration;
    $('overlay').checked = value.preferences.overlay;
    $('visual-mode').value = value.preferences.visualMode || 'normal';
    $('capture-quality').value = value.preferences.captureQuality || '1080p60';
    $('browser-capture').checked = value.preferences.browserCapture === true;
    $('logging').checked = value.preferences.logging;
    $('log-limit').value = value.preferences.logLimit;
    savedForm=formValues();
  }
  // Captura nativa (tela, janela e jogo pela placa): só no app do Windows.
  $('capture-card').hidden = $('browser-capture-card').hidden = !value.nativeCapture;
  // Os modos "sem bordas" e "vídeo ampliado na janela" só existem no Windows.
  const windows = /^win32/.test(value.environment.platform);
  for (const option of $('fullscreen').options) option.hidden = option.disabled = !windows && option.value !== 'native';
  pendingRestart = value.restartRequired;
  updateSaveActions();
  $('version').textContent = __('App {app}', { app: value.environment.app });
  // Só a versão instalada se atualiza sozinha (a portátil e o código-fonte só avisam).
  if (value.update) {
    $('auto-update').checked = value.update.mode === 'install' && value.update.auto;
    $('auto-update').disabled = value.update.mode !== 'install';
    $('auto-update').closest('.switch').title = value.update.mode === 'install' ? '' : __('Só na versão instalada');
  }
  if (value.tray) {
    $('tray-card').hidden = !value.tray.supported;
    $('close-to-tray').checked = value.tray.on;
  }
  if (value.app) renderAppOptions(value.app);
  if (value.captureDirs) renderCaptureDirs(value.captureDirs);
  if (value.imageFolders) renderImageFolders(value.imageFolders);
  if (value.games) renderGames(value.games);
  $('environment').textContent = [
    `Electron ${value.environment.electron} · Chromium ${value.environment.chrome}`,
    value.environment.platform,
    value.active.hardwareAcceleration ? __('Modo ativo: {mode} · aceleração habilitada', { mode: value.active.fullscreen }) : __('Modo ativo: {mode} · aceleração desabilitada', { mode: value.active.fullscreen }),
    __('Servidor ativo: {server}', { server: value.activeServer || __('não configurado') }),
    ...value.environment.displays,
  ].join('\n');
  snapshot = value.log;
  $('log-count').textContent = snapshot.total;
  if (activeTab === 'log') renderLog(true);
  initialized = true;
}
// ---------- atalhos: cada linha mostra a tecla; clicar grava a próxima ----------
let keyLayout = null;
navigator.keyboard?.getLayoutMap?.().then((map) => { keyLayout = map; renderRoomKeys(); if (lastShortcuts) renderShortcuts(lastShortcuts, true); }).catch(() => {});
const keyText = (binding, fallback = '') => (binding ? WssKeys.label(binding, keyLayout) : fallback);
let recording = null; // { button, stop }
function stopRecording() { if (recording) recording.stop(); }
// Uma linha: o nome, a tecla (botão que grava) e tirar a tecla. mouse: aceita os botões do mouse.
function keyRow({ id, label, binding, note = '', error = false, mouse = false, onSet, editable = true, text = '' }) {
  const row = document.createElement('div'); row.className = 'key-row'; row.dataset.keyId = id;
  const name = document.createElement('span'); name.className = 'key-name'; name.textContent = label;
  if (note) { const small = document.createElement('small'); small.className = error ? 'key-note error' : 'key-note'; small.textContent = note; name.append(small); }
  const key = document.createElement('button'); key.type = 'button'; key.className = 'key-bind'; key.disabled = !editable;
  key.textContent = keyText(binding, text) || __('Nenhuma'); key.classList.toggle('is-empty', !binding && !text);
  row.append(name, key);
  if (!editable) return row;
  const clear = document.createElement('button'); clear.type = 'button'; clear.className = 'key-clear'; clear.hidden = !binding;
  clear.dataset.tip = __('Remover'); clear.setAttribute('aria-label', __('Remover a tecla de {label}', { label }));
  clear.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  clear.addEventListener('click', () => onSet(null));
  row.append(clear);
  key.addEventListener('click', () => {
    if (recording?.button === key) { stopRecording(); return; }
    stopRecording();
    key.classList.add('is-recording'); key.textContent = mouse ? __('Aperte uma tecla ou um botão do mouse…') : __('Aperte a combinação…');
    const done = (value) => { stop(); if (value !== undefined) onSet(value); };
    const onKey = (e) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) { done(undefined); return; }
      const value = WssKeys.fromEvent(e);
      if (value) done(value);
    };
    const onMouse = (e) => {
      const value = mouse ? WssKeys.fromMouse(e) : null;
      if (!value) return;
      e.preventDefault(); e.stopPropagation(); done(value);
    };
    const onBlur = () => done(undefined);
    function stop() {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onMouse, true);
      window.removeEventListener('auxclick', onMouse, true);
      window.removeEventListener('blur', onBlur);
      key.classList.remove('is-recording'); key.textContent = keyText(binding, text) || __('Nenhuma');
      if (recording?.button === key) recording = null;
    }
    recording = { button: key, stop };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onMouse, true);
    window.addEventListener('auxclick', onMouse, true);
    window.addEventListener('blur', onBlur);
  });
  return row;
}

// Os da sala (ficam neste navegador ou app): a sala valida e guarda.
function renderRoomKeys() {
  const keys = roomState.keys || [];
  $('room-keys').replaceChildren(...keys.map((k) => keyRow({ id: k.id, label: k.label, binding: k.binding, mouse: k.id === 'ptt',
    note: k.id === 'ptt' && k.binding ? __('O microfone só abre com a tecla apertada.') : '',
    onSet: (binding) => roomKeyAction({ type: 'key-set', id: k.id, binding }) })));
  $('room-keys-reset').disabled = !roomState.available || !keys.some((k) => k.binding !== k.def);
}
async function roomKeyAction(command) {
  $('room-keys-status').textContent = ''; $('room-keys-status').classList.remove('error');
  try {
    const res = await api.roomAction(command);
    if (res && res.keys) { roomState.keys = res.keys; renderRoomKeys(); }
  } catch (error) {
    $('room-keys-status').textContent = cleanError(error); $('room-keys-status').classList.add('error');
  }
}
$('room-keys-reset').addEventListener('click', () => roomKeyAction({ type: 'keys-reset' }));

let shortcutRevision = -1;
let lastShortcuts = null;
const GLOBAL_NOTES = { share: __('Com transmissão com marcações'), control: __('Durante o controle remoto'), voice: __('Com você na voz'), draw: __('Durante o desenho') };
function renderShortcuts(value, force = false) {
  if (!value || !Number.isFinite(value.revision) || (!force && value.revision < shortcutRevision)) return;
  shortcutRevision = value.revision;
  lastShortcuts = value;
  let conflicts = 0;
  const rows = [];
  for (const entry of value.entries || []) {
    const problem = ['unavailable', 'release-failed'].includes(entry.status);
    if (problem) conflicts++;
    const note = entry.status === 'unavailable' ? __('Outro programa já usa essa tecla. Escolha outra.')
      : entry.status === 'release-failed' ? __('Não foi possível liberar. Tente registrar novamente.')
        : entry.context === 'share' && !value.overlaySupported ? __('Marcações indisponíveis nesta plataforma')
          : GLOBAL_NOTES[entry.context] || '';
    rows.push(keyRow({ id: entry.id, label: entry.label, binding: entry.editable ? entry.binding : null, text: entry.editable ? '' : WssI18n.keys(entry.keys),
      editable: entry.editable, note, error: problem,
      onSet: async (binding) => {
        try { renderShortcuts(await api.shortcutAction({ type: 'set', id: entry.id, binding }), true); status(''); }
        catch (error) { $('shortcut-status').textContent = cleanError(error); $('shortcut-status').classList.add('error'); }
      } }));
  }
  $('global-shortcuts').replaceChildren(...rows);
  $('shortcut-status').classList.remove('error');
  $('shortcut-status').textContent = conflicts ? __n(conflicts, 'Um atalho precisa de atenção.', '{n} atalhos precisam de atenção.') : '';
  $('global-keys-reset').disabled = !(value.entries || []).some((e) => e.editable && e.binding !== e.def);
  $('shortcut-draw').disabled = !value.drawAvailable;
  $('shortcut-draw').textContent = value.drawing ? __('Encerrar desenho') : __('Ativar desenho');
  $('shortcut-revoke').disabled = !value.controlling;
}
api.onShortcuts(renderShortcuts);
$('global-keys-reset').addEventListener('click', async () => {
  try { renderShortcuts(await api.shortcutAction({ type: 'reset' }), true); }
  catch (error) { status(cleanError(error), true); }
});
for (const [id, action] of [['shortcut-retry', 'retry'], ['shortcut-draw', 'draw-toggle'], ['shortcut-revoke', 'revoke']]) {
  $(id).addEventListener('click', async () => {
    $(id).disabled = true;
    try { renderShortcuts(await api.shortcutAction(action)); }
    catch (error) { status(error.message, true); }
    finally {
      if (id === 'shortcut-retry') $(id).disabled = false;
      else try { renderShortcuts(await api.readShortcuts()); } catch {}
    }
  });
}
for(const id of preferenceFields) $(id).addEventListener('input',updateSaveActions);
$('settings-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if(!dirty || saving)return;
  saving=true;updateSaveActions();
  try {
    const result = await api.save({ server: $('server').value, preferences: {
      fullscreen: $('fullscreen').value, hardwareAcceleration: $('hardware').checked,
      overlay: $('overlay').checked, logging: $('logging').checked, logLimit: Number($('log-limit').value),
      visualMode: $('visual-mode').value,
      captureQuality: $('capture-quality').value, browserCapture: $('browser-capture').checked,
    } });
    if (!result.ok) throw new Error(result.error);
    dirty = false;
    await load();
    if(pendingRestart) await api.restart();
    else status(__('Configurações salvas e aplicadas.'));
  } catch (error) { status(error.message, true); } finally {saving=false;updateSaveActions();}
});
$('save-undo').addEventListener('click', undoChanges);
$('restart').addEventListener('click', async () => {
  try { await api.restart(); } catch (error) { status(error.message, true); }
});
// Drivers (app no Windows): como estão o do gamepad e o do monitor virtual, com instalar,
// reinstalar e desligar a tela virtual que ficou ligada. Uma ação por vez.
let driversLoaded = false, driversBusy = false;
const DRIVER_WORKING = {
  'gamepad-install': __('Baixando e instalando o driver do gamepad. Confirme o aviso do Windows, se aparecer.'),
  'gamepad-repair': __('Reinstalando o driver do gamepad. Confirme o aviso do Windows, se aparecer.'),
  'virtual-install': __('Instalando o monitor virtual. Confirme o aviso do Windows.'),
  'virtual-repair': __('Reinstalando o monitor virtual. Confirme o aviso do Windows.'),
  'virtual-off': __('Desligando o monitor virtual…'),
};
function gamepadDriverState(g) {
  if (g.driver === 'missing') return { tone: 'off', text: __('Não instalado'), actions: ['gamepad-install'] };
  if (g.driver === 'stopped') return { tone: 'bad', text: __('Instalado, mas parado: reinicie o PC ou reinstale'), actions: ['gamepad-repair'] };
  if (g.driver === 'unknown') return { tone: 'warn', text: __('Não foi possível verificar'), actions: ['gamepad-install', 'gamepad-repair'] };
  if (g.dll !== 'ok') return { tone: 'warn', text: __('Falta a ViGEmClient.dll'), actions: ['gamepad-install'] };
  if (g.loaded?.attempted && !g.loaded.available) return { tone: 'warn', text: __('Instalado: reinicie o app para usar'), actions: ['gamepad-repair'], restart: true };
  return { tone: 'ok', text: __('Pronto'), actions: ['gamepad-repair'] };
}
function virtualDriverState(v) {
  if (v.ok === false) return { tone: 'warn', text: __('Não foi possível verificar'), actions: ['virtual-repair'] };
  if (!v.installed) return { tone: 'off', text: __('Não instalado'), actions: ['virtual-install'] };
  if (v.problem) return { tone: 'bad', text: __('Erro no Windows, código {problem}', { problem: v.problem }), actions: ['virtual-repair'] };
  if (v.started === false || !v.ready) return { tone: 'bad', text: __('Instalado, mas não ligou: reinicie o PC ou reinstale'), actions: ['virtual-repair'] };
  if (v.streaming) return { tone: 'ok', text: __('Em uso na transmissão'), actions: [] };
  if (v.attached) return { tone: 'warn', text: __('Ligado em {width}×{height}, sem transmissão', { width: v.width, height: v.height }), actions: ['virtual-off', 'virtual-repair'] };
  return { tone: 'ok', text: __('Pronto'), actions: ['virtual-repair'] };
}
// Cada driver no seu cartão: o do gamepad em Controle remoto, o monitor virtual em Transmitir.
const driverCard = (name) => $(`drivers-${name}-card`);
const driverStatus = (name, text) => { driverCard(name).querySelector('.drivers-status').textContent = text; };
function renderDrivers(status) {
  const rows = { gamepad: status?.gamepad ? gamepadDriverState(status.gamepad) : null, virtual: status?.virtual ? virtualDriverState(status.virtual) : null };
  for (const [name, row] of Object.entries(rows)) {
    const line = $(`driver-${name}`);
    driverCard(name).hidden = !row;
    line.hidden = !row;
    if (!row) continue;
    const state = line.querySelector('.driver-state');
    state.textContent = row.text; state.dataset.tone = row.tone;
    for (const button of line.querySelectorAll('[data-driver-action]')) button.hidden = !row.actions.includes(button.dataset.driverAction);
  }
  // Onde fica a DLL do gamepad (pra quem quiser conferir), passando o mouse no nome.
  $('driver-gamepad').querySelector('.driver-info').title = status?.gamepad?.dllPath ? `DLL: ${status.gamepad.dllPath}` : '';
  if (rows.gamepad?.restart) driverCard('gamepad').querySelector('[data-drivers-restart]').hidden = false;
  setDriversBusy(driversBusy);
}
function setDriversBusy(busy) {
  driversBusy = busy;
  for (const card of document.querySelectorAll('.drivers-card')) {
    for (const button of card.querySelectorAll('button')) button.disabled = busy && !button.hasAttribute('data-drivers-restart');
    card.setAttribute('aria-busy', String(busy));
  }
}
async function refreshDrivers() {
  if (!api.drivers) return;
  for (const state of document.querySelectorAll('.drivers-card .driver-state')) { state.textContent = __('Verificando…'); state.dataset.tone = 'wait'; }
  setDriversBusy(true);
  try { const status = await api.drivers(); setDriversBusy(false); renderDrivers(status); }
  catch (error) { setDriversBusy(false); for (const name of ['gamepad', 'virtual']) driverStatus(name, __('Não foi possível verificar o driver: {error}', { error: error.message })); }
}
for (const card of document.querySelectorAll('.drivers-card')) {
  const name = card.dataset.driverCard;
  card.querySelector('[data-drivers-check]').addEventListener('click', () => { driverStatus(name, ''); refreshDrivers(); });
  card.querySelector('[data-drivers-restart]').addEventListener('click', async () => {
    try { await api.restart(); } catch (error) { driverStatus(name, error.message); }
  });
}
for (const button of document.querySelectorAll('[data-driver-action]')) {
  button.addEventListener('click', async () => {
    if (driversBusy) return;
    const action = button.dataset.driverAction;
    const name = button.closest('.drivers-card').dataset.driverCard;
    driverStatus(name, DRIVER_WORKING[action] || '');
    setDriversBusy(true);
    // O botão vira a barra enquanto instala (sem saber quanto falta).
    const bar = window.WssMotion?.progress(button);
    bar?.set(null);
    try {
      const result = await api.driverAction(action);
      bar?.done(true);
      driverStatus(name, result.message || 'Pronto.');
      setDriversBusy(false);
      renderDrivers(result.status);
      if (result.restartRequired && !result.rebootRequired) driverCard(name).querySelector('[data-drivers-restart]').hidden = false;
    } catch (error) {
      bar?.done(false);
      setDriversBusy(false);
      driverStatus(name, String(error.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      refreshDrivers();
    }
  });
}
for (const id of ['search', 'category', 'level', 'direction']) $(id).addEventListener('input', () => renderLog(true));
$('pause').addEventListener('click', async () => {
  paused = !paused;
  $('pause').textContent = paused ? __('Retomar visualização') : __('Pausar visualização');
  $('pause').setAttribute('aria-pressed', paused);
  await updateLogSubscription();
  renderLog();
});
$('clear').addEventListener('click', async () => { await api.clearLog(); snapshot = (await api.read()).log; renderLog(); });
$('export').addEventListener('click', async () => {
  try { const result = await api.exportLog(); if (result.saved) status(__('Log exportado.')); }
  catch (error) { status(error.message, true); }
});
$('open-changelog').addEventListener('click', () => api.openChangelog?.());
$('check-update').addEventListener('click', async () => {
  const button = $('check-update'); button.disabled = true; $('update-status').textContent = __('Verificando…');
  try { const value = await api.checkUpdate(); $('update-status').textContent = value.message; }
  catch (error) { $('update-status').textContent = error.message; }
  finally { button.disabled = false; }
});
// Conectar celular (WSS Mobile): QR novo a cada vez que a aba abre (o código vale 10 min e
// é de uso único), o IP e a lista dos pareados, com quem está conectado agora.
let mobileTimer = null;
function renderMobileDevices(list) {
  const ul = $('mobile-devices');
  ul.replaceChildren(...(Array.isArray(list) ? list : []).map((device) => {
    const li = document.createElement('li');
    const name = document.createElement('span'); name.textContent = device.connected ? __('{name} · conectado', { name: device.name }) : device.name;
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn'; remove.textContent = __('Remover');
    remove.setAttribute('aria-label', __('Remover o celular {name}', { name: device.name }));
    remove.addEventListener('click', async () => { remove.disabled = true; renderMobileDevices(await api.mobileRemove(device.id).catch(() => list)); });
    li.append(name, remove);
    return li;
  }));
  ul.hidden = !ul.children.length;
}
async function refreshMobile() {
  if (!api.mobilePairing) return;
  clearTimeout(mobileTimer);
  try {
    const value = await api.mobilePairing();
    $('mobile-qr').src = value.qr; $('mobile-qr').hidden = !value.inRoom;
    $('mobile-ip').textContent = value.ips[0] || __('sem rede');
    $('mobile-status').textContent = value.inRoom ? '' : __('Entre na sala para parear.');
    renderMobileDevices(value.devices);
  } catch (error) { $('mobile-status').textContent = error.message; }
  mobileTimer = setTimeout(() => { if (activeTab === 'connection' && !document.hidden) refreshMobile(); }, 9 * 60 * 1000);
}
api.onMobileChanged?.(async () => {
  if (activeTab !== 'connection' || document.hidden || !api.mobileDevices) return;
  const before = $('mobile-devices').children.length;
  const list = await api.mobileDevices().catch(() => []);
  if (list.length > before) refreshMobile(); // pareou: o código do QR já foi usado
  else renderMobileDevices(list);
});
// Atualizações automáticas: salva na hora (não entra no "Salvar" do formulário).
$('auto-update').addEventListener('change', async () => {
  const input = $('auto-update'); input.disabled = true;
  try { const value = await api.setAutoUpdate(input.checked); input.checked = value.auto; if (value.error) $('update-status').textContent = value.error; }
  catch (error) { $('update-status').textContent = error.message; input.checked = !input.checked; }
  finally { input.disabled = runtime?.update?.mode !== 'install'; }
});
// Fechar minimiza na bandeja: salva na hora.
$('close-to-tray').addEventListener('change', async () => {
  const input = $('close-to-tray'); input.disabled = true;
  try { const value = await api.setCloseToTray(input.checked); input.checked = value.on; $('tray-status').textContent = value.error || ''; }
  catch (error) { $('tray-status').textContent = error.message; input.checked = !input.checked; }
  finally { input.disabled = false; }
});
// Um tamanho fora da lista (Ctrl + e Ctrl - na sala) entra nela enquanto vale.
function renderSize(select, size) {
  const value = String(size);
  if (![...select.options].some((o) => o.value === value)) {
    for (const extra of select.querySelectorAll('[data-extra]')) extra.remove();
    const option = new Option(`${Math.round(size * 100)}%`, value); option.dataset.extra = '';
    const after = [...select.options].find((o) => Number(o.value) > size);
    select.insertBefore(option, after || null);
  }
  select.value = value;
}
function renderAppOptions(state) {
  runtime = { ...runtime, app: state };
  renderSize($('ui-zoom'), state.zoom);
  renderSize($('panel-zoom'), state.panelZoom);
  $('login-options').hidden = !state.login;
  if (state.login) {
    $('open-at-login').checked = state.login.on;
    $('start-hidden').checked = state.login.hidden;
    $('start-hidden').disabled = !state.login.on;
  }
}
async function appOption(key, value) {
  $('startup-status').textContent = '';
  try { renderAppOptions(await api.appOption({ key, value })); }
  catch (error) { $('startup-status').textContent = cleanError(error); if (runtime?.app) renderAppOptions(runtime.app); }
}
$('ui-zoom').addEventListener('change', () => appOption('zoom', Number($('ui-zoom').value)));
$('panel-zoom').addEventListener('change', () => { const { value } = $('panel-zoom'); appOption('panelZoom', value === 'auto' ? value : Number(value)); });
api.onAppOptions?.(renderAppOptions);

// Idioma do app (e da sala): Automático segue o sistema (no navegador, a língua dele).
// Trocar recarrega as janelas na língua nova.
(function languageCard() {
  const select = $('language');
  if (!select || !api.language) { $('language-card').hidden = true; return; }
  select.replaceChildren(new Option(__('Automático'), 'auto'), ...window.WssI18n.languages().map((l) => {
    const option = new Option(l.name, l.id);
    option.lang = l.id;
    return option;
  }));
  api.language().then((value) => { select.value = value && value.choice ? value.choice : 'auto'; }).catch(() => {});
  select.addEventListener('change', async () => {
    $('language-status').textContent = '';
    try {
      const res = await api.setLanguage(select.value);
      if (!res || !res.ok) $('language-status').textContent = (res && res.error) || __('Não foi possível salvar.');
    } catch (error) { $('language-status').textContent = error.message; }
  });
})();
$('open-at-login').addEventListener('change', () => appOption('openAtLogin', $('open-at-login').checked));
$('start-hidden').addEventListener('change', () => appOption('startHidden', $('start-hidden').checked));
let roomReadGeneration = 0;
async function refreshRoom() {
  const request = ++roomReadGeneration;
  let value;
  try { value = await api.readRoom(); }
  catch (error) { value = { available: false, reason: error.message }; }
  if (request !== roomReadGeneration) return;
  roomState = value;
  for (const node of document.querySelectorAll('.room-unavailable')) {
    node.hidden = roomState.available;
    node.textContent = roomState.reason || __('Entre na sala para acessar estas configurações.');
  }
  for (const node of document.querySelectorAll('.room-control')) node.disabled = !roomState.available;
  renderExperiments();
  renderFx();
  if (!roomState.available) return;
  $('profile-name').textContent = roomState.name;
  // Conta (servidor com contas): o nome vira o editor do nick; a senha e, com administração, o
  // botão do /admin no cartão Conta.
  $('account-card').hidden = !roomState.account;
  $('edit-nick').disabled = !roomState.account;
  if (roomState.account) $('account-admin').hidden = !roomState.account.admin;
  pickerFrom(roomState.markColor || '#4d8dff');
  const fill = roomState.color || (roomState.legacyHue !== null && roomState.legacyHue !== undefined ? `hsl(${roomState.legacyHue} 45% 42%)` : roomState.autoFill) || '#5363ae';
  $('profile-initial').style.backgroundColor = fill;
  // Sem foto, só o lápis na cor da pessoa: clicar já abre a escolha do arquivo.
  $('profile-avatar').style.setProperty('--pen', roomState.color ? inkFor(roomState.color) : '#fff');
  $('profile-avatar').classList.toggle('is-empty', !roomState.photo);
  $('profile-avatar').setAttribute('aria-label', roomState.photo ? __('Sua foto de perfil') : __('Escolher foto'));
  if (roomState.photo) $('profile-avatar').setAttribute('aria-haspopup', 'menu'); else { $('profile-avatar').removeAttribute('aria-haspopup'); closePhotoMenu(); }
  $('profile-initial').hidden = Boolean(roomState.photo);
  $('profile-photo').hidden = !roomState.photo;
  if (roomState.photo) $('profile-photo').src = roomState.photo;
  else $('profile-photo').removeAttribute('src');
  $('edit-photo').hidden = !window.WssImageEditor;
  renderLook(fill);
  $('show-cursors').checked = roomState.showCursors;
  $('room-sounds').checked = roomState.sounds;
  renderMics(roomState.mics, roomState.mic);
  $('now-playing-place').value = roomState.nowPlayingPlace || 'top';
  renderThemes(roomState.themes);
  loadWallpapers();
  $('show-cursors').disabled = !roomState.controlsAvailable;
  renderColor();
  const keys = document.createDocumentFragment();
  for (const shortcut of roomState.shortcuts || []) {
    const dt = document.createElement('dt'); dt.textContent = WssI18n.keys(shortcut.keys);
    const dd = document.createElement('dd'); dd.textContent = shortcut.action;
    keys.append(dt, dd);
  }
  $('room-shortcuts').replaceChildren(keys);
  renderRoomKeys();
  renderNotify();
  renderVoicePtt(); renderCameraChoice(); renderCaptureOptions(); renderWatch(); renderMouseDefault(); renderStartup();
  renderPrefs(); renderSounds();
  // As cores da foto, a lista de microfones e a de câmeras, quando a sala ainda não tinha na hora.
  if (roomState.extrasPending || (roomState.camera && !roomState.camera.options.length)) {
    api.readRoom('extras').then((extra) => {
      if (request !== roomReadGeneration || !extra) return;
      if (Array.isArray(extra.photoColors)) roomState.photoColors = extra.photoColors;
      if (Array.isArray(extra.mics)) roomState.mics = extra.mics;
      if (Array.isArray(extra.outputs)) { roomState.outputs = extra.outputs; renderPrefs(); }
      if (extra.camera) roomState.camera = extra.camera;
      renderMics(roomState.mics, roomState.mic);
      renderCameraChoice();
      renderColor();
    }).catch(() => {});
  }
}
// Notificações do Windows (só no app): ficam na sala, como os atalhos.
// ---------- o que já existia sem lugar nas Configurações ----------
// Uma ação da sala que devolve um pedaço do estado: guarda, redesenha e mostra o erro no status.
async function roomSet(command, key, render, statusId) {
  if (statusId) $(statusId).textContent = '';
  try {
    const res = await api.roomAction(command);
    if (res && key in res) roomState[key] = res[key];
  } catch (error) { if (statusId) $(statusId).textContent = cleanError(error); else status(cleanError(error), true); }
  render();
}
// Voz e vídeo: a mesma tecla de "Apertar para falar" dos Atalhos.
function renderVoicePtt() {
  const k = (roomState.keys || []).find((key) => key.id === 'ptt');
  $('voice-ptt').replaceChildren(...(k ? [keyRow({ id: 'voice-ptt', label: __('Tecla'), binding: k.binding, mouse: true,
    note: k.binding ? __('O microfone só abre com a tecla apertada.') : __('Sem tecla, o microfone fica aberto e a sala detecta quando você fala.'),
    onSet: (binding) => roomSet({ type: 'key-set', id: 'ptt', binding }, 'keys', () => { renderVoicePtt(); renderRoomKeys(); }, 'voice-ptt-status') })] : []));
}
function renderCameraChoice() {
  const cam = roomState.camera;
  $('camera-card').hidden = !cam;
  if (!cam) return;
  $('camera-device').replaceChildren(...cam.options.map((o) => new Option(o.label, o.value)));
  $('camera-device').value = cam.value;
  $('camera-device').disabled = !roomState.available || cam.on || !cam.options.length;
  $('camera-status').textContent = cam.on ? __('Desligue a câmera para trocar.') : '';
}
$('camera-device').addEventListener('change', () => roomSet({ type: 'camera-set', value: $('camera-device').value }, 'camera', renderCameraChoice, 'camera-status'));
// Transmitir › Captura: as opções do botão Transmissão do topo.
function renderCaptureOptions() {
  const c = roomState.capture;
  $('capture-options-card').hidden = !c;
  if (!c) return;
  const fill = (id, list, value) => { $(id).replaceChildren(...list.map((o) => new Option(o.label, o.value))); $(id).value = value; };
  fill('capture-profile-s', c.profiles, c.profile);
  fill('capture-priority-s', c.priorities, c.priority);
  fill('capture-codec-s', c.codecs, c.codec);
  if (document.activeElement !== $('capture-upload-s')) $('capture-upload-s').value = String(c.uploadMbps ?? 0);
  $('capture-adaptive-s').checked = Boolean(c.adaptive);
  $('capture-preview-s').checked = Boolean(c.preview);
  $('capture-profile-s').disabled = $('capture-codec-s').disabled = !roomState.available || c.sharing;
}
const captureSet = (options) => roomSet({ type: 'capture-set', options }, 'capture', renderCaptureOptions, 'capture-status-s');
$('capture-profile-s').addEventListener('change', () => captureSet({ profile: $('capture-profile-s').value }));
$('capture-priority-s').addEventListener('change', () => captureSet({ priority: $('capture-priority-s').value }));
$('capture-codec-s').addEventListener('change', () => captureSet({ codec: $('capture-codec-s').value }));
$('capture-upload-s').addEventListener('change', () => captureSet({ uploadMbps: Math.max(0, Math.min(1000, Number($('capture-upload-s').value) || 0)) }));
$('capture-adaptive-s').addEventListener('change', () => captureSet({ adaptive: $('capture-adaptive-s').checked }));
$('capture-preview-s').addEventListener('change', () => captureSet({ preview: $('capture-preview-s').checked }));
// Assistir: o seu ponteiro nas transmissões sem escolha própria.
function renderWatch() { $('share-cursor').checked = roomState.shareCursor !== false; }
$('share-cursor').addEventListener('change', () => roomSet({ type: 'cursor', field: 'share', enabled: $('share-cursor').checked }, 'shareCursor', renderWatch));
// Controle remoto: o mouse padrão.
function renderMouseDefault() {
  const m = roomState.mouseDefault || { mode: 'auto', sens: 1 };
  $('mouse-mode').value = m.mode;
  if (document.activeElement !== $('mouse-sens')) $('mouse-sens').value = String(m.sens);
  $('mouse-sens-value').textContent = `${Number($('mouse-sens').value).toFixed(2).replace('.', ',')}×`;
}
$('mouse-mode').addEventListener('change', () => roomSet({ type: 'mouse-default-set', mode: $('mouse-mode').value }, 'mouseDefault', renderMouseDefault));
$('mouse-sens').addEventListener('input', () => { $('mouse-sens-value').textContent = `${Number($('mouse-sens').value).toFixed(2).replace('.', ',')}×`; });
$('mouse-sens').addEventListener('change', () => roomSet({ type: 'mouse-default-set', sens: Number($('mouse-sens').value) }, 'mouseDefault', renderMouseDefault));
// Aplicativo › Ao abrir.
function renderStartup() {
  $('auto-join').checked = roomState.autoJoin === true;
  $('auto-join').disabled = typeof roomState.autoJoin !== 'boolean';
}
$('auto-join').addEventListener('change', () => roomSet({ type: 'auto-join-set', on: $('auto-join').checked }, 'autoJoin', renderStartup));
// Atividade: os programas marcados no seletor e os que o app reconheceu sozinho como jogo (vêm do
// app). O nome e o ícone de cada um saem do .exe, quando a aba abre.
let gamesNow = null;
let gameDetails = {};
let gameDetailsBusy = false;
const GAME_SIGN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 8h11a4 4 0 0 1 3.9 4.9l-.9 3.9a2.5 2.5 0 0 1-4.3 1.1L14.5 16h-5l-1.7 1.9a2.5 2.5 0 0 1-4.3-1.1l-.9-3.9A4 4 0 0 1 6.5 8Z"/><path d="M8 11v3M6.5 12.5h3M15.5 12h.01M17.5 13.5h.01"/></svg>';
function gameRow({ path, name, file, icon, game, seen }) {
  const li = document.createElement('li'); li.className = 'game-row';
  const sign = document.createElement('span'); sign.className = 'game-icon';
  if (icon) { const img = document.createElement('img'); img.alt = ''; img.src = icon; img.addEventListener('error', () => { sign.innerHTML = GAME_SIGN; }, { once: true }); sign.append(img); } else sign.innerHTML = GAME_SIGN;
  // O caminho inteiro no balão: dois programas com o mesmo nome se separam por ele.
  const text = document.createElement('div'); text.className = 'game-text'; text.dataset.tip = path; text.dataset.tipAlways = '';
  const b = document.createElement('b'); b.textContent = name;
  const small = document.createElement('span'); small.textContent = file;
  text.append(b, small);
  const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'btn'; toggle.textContent = game ? __('Não é jogo') : __('É jogo');
  toggle.addEventListener('click', () => gamesAction({ op: 'set', path, game: !game }));
  const forget = document.createElement('button'); forget.type = 'button'; forget.className = 'btn'; forget.textContent = __('Esquecer');
  forget.addEventListener('click', () => gamesAction({ op: 'forget', path }));
  const actions = document.createElement('div'); actions.className = 'game-actions'; actions.append(toggle);
  if (!seen) actions.append(forget);
  li.append(sign, text, actions);
  return li;
}
function renderGames(games) {
  if (games) gamesNow = games;
  if (!gamesNow) return;
  const row = (path, game, seen = false) => {
    const file = path.split(/[\\/]/).pop();
    return { path, file, game, seen, name: gameDetails[path]?.name || file.replace(/\.exe$/i, ''), icon: gameDetails[path]?.icon || null };
  };
  const byName = (a, b) => a.name.localeCompare(b.name, WssI18n.locale(), { numeric: true, sensitivity: 'base' }) || a.path.localeCompare(b.path);
  const yes = [...(gamesNow.seen || []).map((path) => row(path, true, true)), ...gamesNow.yes.map((path) => row(path, true))].sort(byName);
  const no = gamesNow.no.map((path) => row(path, false)).sort(byName);
  const total = yes.length + no.length;
  $('games-search').hidden = total <= 8;
  const words = total > 8 ? $('games-search').value.trim().toLocaleLowerCase(WssI18n.locale()) : '';
  const found = (list) => (words ? list.filter((g) => `${g.name} ${g.file}`.toLocaleLowerCase(WssI18n.locale()).includes(words)) : list);
  const shown = found(yes), others = found(no);
  $('games-list').replaceChildren(...shown.map(gameRow));
  $('games-not-list').replaceChildren(...others.map(gameRow));
  $('games-not').hidden = !others.length;
  $('games-empty').hidden = total > 0;
  $('games-none').hidden = !words || shown.length + others.length > 0;
  if (activeTab === 'activity') readGameDetails();
}
// Só busca de novo se apareceu um programa que ainda não veio, ou se o app avisou uma mudança.
async function readGameDetails(again = false) {
  if (gameDetailsBusy || !gamesNow || !api.gamesAction) return;
  const wanted = [...gamesNow.yes, ...gamesNow.no, ...(gamesNow.seen || [])];
  if (!again && wanted.every((path) => Object.hasOwn(gameDetails, path))) return;
  gameDetailsBusy = true;
  const found = await api.gamesAction({ op: 'details' }).catch(() => ({})); // sem eles, fica o nome do arquivo
  gameDetails = { ...Object.fromEntries(wanted.map((path) => [path, {}])), ...found };
  gameDetailsBusy = false;
  renderGames();
}
$('games-search').addEventListener('input', () => renderGames());
api.onGames?.((games) => { renderGames(games); if (activeTab === 'activity') readGameDetails(true); else gameDetails = {}; });
async function gamesAction(value) {
  $('games-status').textContent = '';
  try { renderGames(await api.gamesAction(value)); } catch (error) { $('games-status').textContent = cleanError(error); }
}

// Clipes: duração e qualidade ficam na sala (valem também no navegador); as pastas, no app.
const CLIP_RATES = { alta: 10, media: 6, baixa: 3 };
function renderClips() {
  const clips = roomState.clips;
  $('clip-settings-card').hidden = !clips || typeof clips !== 'object';
  if (!clips || typeof clips !== 'object') return;
  $('clip-seconds').value = String(clips.seconds);
  // Pelo servidor, o clipe sai na qualidade original e a memória é a do servidor.
  for (const node of [$('clip-quality'), document.querySelector('label[for="clip-quality"]'), $('clip-memory')]) node.hidden = Boolean(clips.server);
  if (clips.server) return;
  $('clip-quality').value = clips.quality;
  const mb = Math.round(((CLIP_RATES[clips.quality] || 6) + 0.128) * clips.seconds / 8 * 1.1);
  $('clip-memory').textContent = __('Cada transmissão gravando usa até {mb} MB de memória.', { mb });
}
async function clipSettingsAction(change) {
  try {
    const res = await api.roomAction({ type: 'clip-settings-set', ...change });
    if (res && res.clips) roomState.clips = res.clips;
  } catch (error) { status(cleanError(error), true); }
  renderClips();
}
$('clip-seconds').addEventListener('change', () => clipSettingsAction({ seconds: Number($('clip-seconds').value) }));
$('clip-quality').addEventListener('change', () => clipSettingsAction({ quality: $('clip-quality').value }));
// A pasta é obrigatória para salvar (e é a Galeria que a sala vê).
function renderCaptureDirs(dirs) {
  for (const kind of ['clip', 'print']) {
    const dir = dirs?.[kind] || null;
    $(`${kind}-dir`).textContent = dir || (kind === 'clip' ? __('Escolha uma pasta para salvar os clipes.') : __('Escolha uma pasta para salvar os prints.'));
    $(`${kind}-dir`).classList.toggle('is-empty', !dir);
  }
}
for (const kind of ['clip', 'print']) {
  $(`${kind}-dir-choose`).addEventListener('click', async () => {
    $('dir-status').textContent = '';
    try { renderCaptureDirs(await api.captureDir({ kind, op: 'choose' })); }
    catch (error) { $('dir-status').textContent = cleanError(error); }
  });
}
// Configurações › Clipes e prints › Imagens: as pastas do "Salvar em" (Downloads sempre).
function renderImageFolders(list) {
  if (!Array.isArray(list)) return;
  $('image-folders-card').hidden = false;
  $('image-folders').replaceChildren(...list.map((f) => {
    const row = document.createElement('div');
    row.className = 'folder-row';
    const text = document.createElement('div');
    text.className = 'folder-text';
    const name = document.createElement('b');
    name.textContent = f.name;
    const where = document.createElement('span');
    where.className = 'folder-path';
    where.textContent = f.path;
    text.append(name, where);
    row.append(text);
    if (!f.fixed) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn';
      remove.textContent = __('Remover');
      remove.setAttribute('aria-label', __('Remover {name}', { name: f.name }));
      remove.addEventListener('click', async () => {
        $('image-folders-status').textContent = '';
        try { renderImageFolders(await api.imageDir({ op: 'remove', id: f.id })); } catch (error) { $('image-folders-status').textContent = cleanError(error); }
      });
      const actions = document.createElement('div');
      actions.className = 'actions';
      actions.append(remove);
      row.append(actions);
    }
    return row;
  }));
}
$('image-folder-add').addEventListener('click', async () => {
  $('image-folders-status').textContent = '';
  try { renderImageFolders(await api.imageDir({ op: 'add' })); } catch (error) { $('image-folders-status').textContent = cleanError(error); }
});
function renderPresence() {
  renderClips();
  $('presence-card').hidden = typeof roomState.presence !== 'boolean';
  $('presence-on').checked = roomState.presence !== false;
}
$('presence-on').addEventListener('change', async () => {
  try {
    const res = await api.roomAction({ type: 'presence-set', on: $('presence-on').checked });
    if (res && typeof res.presence === 'boolean') { roomState.presence = res.presence; renderPresence(); }
  } catch (error) { status(cleanError(error), true); renderPresence(); }
});
function renderNotify() {
  renderPresence();
  const prefs = roomState.notify;
  $('notify-card').hidden = !prefs;
  if (!prefs) return;
  $('notify-mentions').checked = prefs.mentions !== false;
  $('notify-live').checked = prefs.live !== false;
  $('notify-preview').checked = prefs.preview !== false;
  $('notify-messages').checked = prefs.messages === true;
  $('notify-flash').checked = prefs.flash !== false;
  // Servidor antigo: só menções e transmissões (e, mais antigo, sem a prévia do chat). No
  // navegador, só os avisos dentro da sala.
  for (const id of ['notify-messages', 'notify-flash']) $(id).closest('.switch').hidden = !('messages' in prefs);
  $('notify-preview').closest('.switch').hidden = !('preview' in prefs);
}
for (const [id, key] of [['notify-mentions', 'mentions'], ['notify-live', 'live'], ['notify-preview', 'preview'], ['notify-messages', 'messages'], ['notify-flash', 'flash']]) {
  $(id).addEventListener('change', async () => {
    try {
      const res = await api.roomAction({ type: 'notify-set', key, on: $(id).checked });
      if (res && res.notify) { roomState.notify = res.notify; renderNotify(); }
    } catch (error) { status(cleanError(error), true); renderNotify(); }
  });
}


function accountMessage(id, text, ok = false) {
  $(id).textContent = text;
  $(id).classList.toggle('is-bad', Boolean(text) && !ok);
  $(id).classList.toggle('is-ok', Boolean(text) && ok);
}
// O nick, no próprio nome: clicar troca o nome pelo campo; Enter salva e Esc desiste. Nick
// repetido: o aviso vermelho vem do servidor, na hora de salvar.
function editNick(on) {
  $('nick-form').hidden = !on;
  $('edit-nick').hidden = on;
  accountMessage('account-nick-msg', '');
  if (!on) return;
  $('account-nick').value = roomState.account.nick;
  $('account-nick').focus();
  $('account-nick').select();
}
const nickTyped = () => $('account-nick').value.replace(/\s+/g, ' ').trim();
$('edit-nick').addEventListener('click', () => editNick(true));
$('nick-cancel').addEventListener('click', () => { editNick(false); $('edit-nick').focus(); });
$('nick-form').addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault(); event.stopPropagation(); // Esc fecharia as Configurações
  editNick(false);
  $('edit-nick').focus();
});
// Clicou fora sem ter mudado nada: volta a ser só o nome.
$('nick-form').addEventListener('focusout', (event) => {
  if (!$('nick-form').contains(event.relatedTarget) && document.hasFocus() && nickTyped() === roomState.account?.nick) editNick(false);
});
$('account-nick').addEventListener('input', () => accountMessage('account-nick-msg', ''));
$('nick-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const nick = nickTyped();
  if (!nick) return accountMessage('account-nick-msg', __('Digite um nick.'));
  if (nick === roomState.account.nick) return editNick(false);
  $('nick-save').disabled = true;
  try {
    const res = await api.roomAction({ type: 'account-nick', nick });
    roomState.account.nick = res && res.nick ? res.nick : nick;
    $('profile-name').textContent = roomState.account.nick;
    editNick(false);
    setTimeout(refreshRoom, 1500); // a sala entra de novo com o nick novo
  } catch (error) { accountMessage('account-nick-msg', error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  $('nick-save').disabled = false;
});
$('account-pass-save').addEventListener('click', async () => {
  const next = $('account-pass-new').value;
  if (next.length < 6) return accountMessage('account-pass-msg', __('A senha nova precisa de pelo menos 6 caracteres.'));
  if (next !== $('account-pass-new2').value) return accountMessage('account-pass-msg', __('As duas senhas novas não estão iguais.'));
  $('account-pass-save').disabled = true;
  try {
    await api.roomAction({ type: 'account-password', current: $('account-pass-current').value, next });
    for (const id of ['account-pass-current', 'account-pass-new', 'account-pass-new2']) $(id).value = '';
    accountMessage('account-pass-msg', __('Senha trocada. As outras sessões da sua conta foram desconectadas.'), true);
  } catch (error) { accountMessage('account-pass-msg', error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  $('account-pass-save').disabled = false;
});
// A administração é a página /admin (no app, abre numa janela própria).
$('account-admin').addEventListener('click', async () => {
  try {
    await api.roomAction({ type: 'admin-open' });
    if (typeof api.close === 'function') api.close();
  } catch (error) { status(error.message, true); }
});

async function roomAction(command) {
  try {
    await api.roomAction(command);
    await refreshRoom();
    status(__('Configuração da sala aplicada.'));
  } catch (error) { status(error.message, true); }
}
$('show-cursors').addEventListener('change', () => roomAction({ type: 'cursor', field: 'show', enabled: $('show-cursors').checked }));
// Sons da sala: ligados, o volume e cada som (os pares, como entrar e sair, num botão só).
const SOUND_GROUPS = [
  { label: __('Alguém entra ou sai da sala'), events: ['join', 'leave'] },
  { label: __('Alguém entra ou sai da voz'), events: ['voiceJoin', 'voiceLeave'] },
  { label: __('Chega mensagem no chat'), events: ['message'] },
  { label: __('Alguém me marca'), events: ['mention'] },
  { label: __('Alguém começa a transmitir'), events: ['live'] },
  { label: __('Ligo ou desligo o microfone'), events: ['mute', 'unmute'] },
  { label: __('Alguém aponta na tela'), events: ['ping'] },
];
const percent = (value) => `${Math.round(value * 100)}%`;
function renderSounds() {
  const prefs = roomState.soundPrefs;
  $('sound-details').hidden = !prefs;
  if (!prefs) return;
  $('sound-details').classList.toggle('is-off', !prefs.enabled);
  if (document.activeElement !== $('sound-volume')) $('sound-volume').value = String(Math.round(prefs.volume * 100));
  $('sound-volume-value').textContent = percent(Number($('sound-volume').value) / 100);
  $('sound-volume').disabled = !roomState.available || !prefs.enabled;
  const off = new Set(prefs.off || []);
  $('sound-events').replaceChildren(...SOUND_GROUPS.map((group) => {
    const label = document.createElement('label'); label.className = 'switch';
    const input = document.createElement('input');
    Object.assign(input, { type: 'checkbox', className: 'room-control', checked: group.events.some((name) => !off.has(name)), disabled: !roomState.available || !prefs.enabled });
    input.setAttribute('role', 'switch');
    input.addEventListener('change', () => soundsSet({ events: Object.fromEntries(group.events.map((name) => [name, input.checked])) }));
    const track = document.createElement('span'); track.className = 'switch-track'; track.setAttribute('aria-hidden', 'true');
    label.append(input, track, group.label);
    return label;
  }));
}
function soundsSet(change) {
  // Servidor antigo (sem sounds-set): só liga e desliga, como antes.
  if (!roomState.soundPrefs) return roomAction({ type: 'sounds', enabled: $('room-sounds').checked });
  return roomSet({ type: 'sounds-set', change }, 'soundPrefs', () => { roomState.sounds = roomState.soundPrefs?.enabled ?? roomState.sounds; $('room-sounds').checked = roomState.sounds; renderSounds(); }, 'sounds-status');
}
$('room-sounds').addEventListener('change', () => soundsSet({ enabled: $('room-sounds').checked }));
$('sound-volume').addEventListener('input', () => { $('sound-volume-value').textContent = percent(Number($('sound-volume').value) / 100); });
$('sound-volume').addEventListener('change', () => soundsSet({ volume: Number($('sound-volume').value) / 100 }));

// Opções da sala (voz, assistir, controle, chat, prints): um objeto só na sala (prefs-set).
// Servidor antigo sem elas: os campos somem.
const PREF_FIELDS = [
  ['pref-echo', 'echo', 'check', 'voice-prefs-status'], ['pref-noise', 'noise', 'check', 'voice-prefs-status'], ['pref-agc', 'agc', 'check', 'voice-prefs-status'],
  ['audio-output', 'output', 'text', 'voice-prefs-status'], ['pref-camera', 'camera', 'text', 'camera-status'],
  ['pref-auto-watch', 'autoWatch', 'check', 'watch-prefs-status'], ['pref-start-muted', 'startMuted', 'check', 'watch-prefs-status'], ['pref-watch-quality', 'watchQuality', 'text', 'watch-prefs-status'],
  ['pref-system-keys', 'systemKeys', 'check', 'control-prefs-status'], ['pref-gamepad-limit', 'gamepadLimit', 'number', 'control-prefs-status'],
  ['pref-chat-text', 'chatText', 'text', 'chat-prefs-status'], ['pref-chat-images', 'chatImages', 'text', 'chat-prefs-status'], ['pref-chat-gifs', 'chatGifs', 'text', 'chat-prefs-status'],
  ['pref-print-format', 'printFormat', 'text', 'capture-prefs-status'], ['pref-save-notify', 'saveNotify', 'check', 'capture-prefs-status'], ['pref-clip-game-folder', 'clipGameFolder', 'check', 'dir-status'],
  ['pref-clip-voice', 'clipVoice', 'check', 'clip-prefs-status'], ['pref-voice-in-clips', 'voiceInClips', 'check', 'voice-prefs-status'],
  ['pref-voice-on-switch', 'voiceOnSwitch', 'check', 'voice-prefs-status'], ['pref-controls-at', 'controlsAt', 'text', 'controls-prefs-status'],
  ['pref-clock', 'clock', 'text', 'interface-prefs-status'], ['pref-fs-hide', 'fsHide', 'number', 'interface-prefs-status'], ['pref-festive', 'festive', 'check', 'interface-prefs-status'], ['pref-festival', 'festival', 'text', 'interface-prefs-status'],
  ['pref-chat-peek', 'chatPeek', 'number', 'chat-prefs-status'], ['pref-chat-leave', 'chatLeave', 'number', 'chat-prefs-status'], ['pref-spelling', 'spelling', 'check', 'chat-prefs-status'],
  ['pref-mic-volume', 'micVolume', 'range', 'voice-prefs-status'], ['pref-voice-volume', 'voiceVolume', 'range', 'voice-prefs-status'],
  ['pref-output-streams', 'outputStreams', 'text', 'voice-prefs-status'], ['pref-output-sounds', 'outputSounds', 'text', 'voice-prefs-status'], ['pref-camera-fps', 'cameraFps', 'number', 'camera-status'],
  ['pref-dnd', 'dnd', 'text', 'dnd-status'], ['pref-notice-at', 'noticeAt', 'text', 'notice-prefs-status'], ['pref-notice-time', 'noticeTime', 'text', 'notice-prefs-status'],
  ['pref-watch-volume', 'watchVolume', 'range', 'watch-prefs-status'], ['pref-remember-volume', 'rememberVolume', 'check', 'watch-prefs-status'], ['pref-auto-youtube', 'autoYoutube', 'check', 'watch-prefs-status'],
  ['pref-mouse-share', 'mouseShare', 'check', 'mouse-prefs-status'], ['pref-mouse-see', 'mouseSee', 'check', 'mouse-prefs-status'],
  ['pref-clip-toast', 'clipToast', 'text', 'clip-prefs-status'], ['pref-jpg-quality', 'jpgQuality', 'number', 'capture-prefs-status'],
  ['pref-file-name', 'fileName', 'text', 'files-prefs-status'], ['pref-clip-space', 'clipSpace', 'number', 'files-prefs-status'],
];
const paintRange = (id) => { $(`${id}-value`).textContent = `${$(id).value}%`; };
function renderPrefs() {
  const prefs = roomState.prefs;
  for (const id of ['pref-auto-watch', 'pref-system-keys', 'pref-gamepad-limit', 'pref-chat-text', 'pref-print-format']) $(id).closest('.card').hidden = !prefs;
  for (const node of [$('voice-filters'), $('pref-camera'), document.querySelector('label[for="pref-camera"]')]) node.hidden = !prefs;
  if (!api.web) $('save-notify-field').hidden = $('clip-game-folder-field').hidden = !prefs || !('clipGameFolder' in prefs);
  // A voz nos clipes: só com uma sala que já sabe gravar a voz.
  $('clip-voice-field').hidden = !prefs || !('clipVoice' in prefs);
  $('voice-in-clips-field').hidden = !prefs || !('voiceInClips' in prefs);
  $('voice-switch-field').hidden = !prefs || !('voiceOnSwitch' in prefs);
  $('controls-card').hidden = !prefs || !('controlsAt' in prefs);
  $('audio-output-field').hidden = !prefs || !Array.isArray(roomState.outputs);
  // As opções que a sala deste servidor ainda não conhece não aparecem.
  for (const node of document.querySelectorAll('[data-pref]')) node.hidden = !prefs || !(node.dataset.pref in prefs) || (api.web && node.hasAttribute('data-app-only'));
  if (!prefs?.festival) $('festival-field').hidden = true;
  $('interface-card').hidden = api.web && (!prefs || !('clock' in prefs));
  if (!prefs) return;
  WssI18n.clock(prefs.clock);
  if (Array.isArray(roomState.outputs)) {
    const list = roomState.outputs;
    $('audio-output').replaceChildren(new Option(__('Padrão do sistema'), ''), ...list.map((o) => new Option(o.label, o.id)));
    // A saída escolhida desconectada continua na lista até voltar.
    if (prefs.output && !list.some((o) => o.id === prefs.output)) $('audio-output').append(new Option(__('Dispositivo desconectado'), prefs.output));
    for (const [id, value] of [['pref-output-streams', prefs.outputStreams], ['pref-output-sounds', prefs.outputSounds]]) {
      $(id).replaceChildren(new Option(__('A mesma da voz'), 'same'), new Option(__('Padrão do sistema'), ''), ...list.map((o) => new Option(o.label, o.id)));
      if (value && value !== 'same' && !list.some((o) => o.id === value)) $(id).append(new Option(__('Dispositivo desconectado'), value));
    }
  }
  if (Array.isArray(roomState.qualities)) $('pref-watch-quality').replaceChildren(...roomState.qualities.map((q) => new Option(q.label, q.id)));
  for (const [id, key, kind] of PREF_FIELDS) {
    if (!(key in prefs)) continue;
    if (kind === 'check') $(id).checked = prefs[key] === true;
    else if (kind !== 'range' || document.activeElement !== $(id) || !$(id).matches(':active')) $(id).value = String(prefs[key]);
    if (kind === 'range') paintRange(id);
  }
  $('jpg-quality-field').hidden = prefs.printFormat !== 'jpg';
  $('clip-space-note').hidden = !prefs.clipSpace;
  renderEmojis();
}
// Reações: clicar num emoji abre os outros embaixo; o escolhido entra no lugar dele. Um que já está
// na mesma lista troca de lugar.
const EMOJI_ROWS = { reactEmojis: ['emoji-stream', WssEmoji.STREAM], chatEmojis: ['emoji-chat', WssEmoji.CHAT] };
let emojiAt = null; // { key, i }: qual está sendo trocado
function renderEmojis() {
  const prefs = roomState.prefs;
  if (!prefs?.reactEmojis) return;
  for (const [key, [id]] of Object.entries(EMOJI_ROWS)) {
    $(id).replaceChildren(...prefs[key].map((emoji, i) => {
      const on = emojiAt?.key === key && emojiAt.i === i;
      const b = document.createElement('button');
      Object.assign(b, { type: 'button', className: 'emoji-btn', textContent: emoji, disabled: !roomState.available });
      b.setAttribute('aria-label', __('Trocar {emoji}', { emoji }));
      b.setAttribute('aria-expanded', String(on));
      b.addEventListener('click', () => { emojiAt = on ? null : { key, i }; renderEmojis(); });
      return b;
    }));
  }
  const pick = $('emoji-pick');
  pick.hidden = !emojiAt;
  if (emojiAt) $(EMOJI_ROWS[emojiAt.key][0]).after(pick);
  $('emoji-reset').hidden = Object.entries(EMOJI_ROWS).every(([key, [, base]]) => prefs[key].join() === base.join());
}
function setEmoji(raw) {
  const emoji = WssEmoji.clean(raw);
  if (!emojiAt) return;
  if (!emoji) { $('emoji-status').textContent = __('Use um emoji.'); return; }
  const { key, i } = emojiAt, list = [...roomState.prefs[key]], other = list.indexOf(emoji);
  if (other >= 0) list[other] = list[i];
  list[i] = emoji;
  emojiAt = null;
  $('emoji-other').value = '';
  prefsSet({ [key]: list }, 'emoji-status').then(() => $(EMOJI_ROWS[key][0]).children[i]?.focus());
}
$('emoji-all').append(...WssEmoji.ALL.map((emoji) => {
  const b = document.createElement('button');
  Object.assign(b, { type: 'button', className: 'emoji-btn', textContent: emoji });
  b.addEventListener('click', () => setEmoji(emoji));
  return b;
}));
$('emoji-other').addEventListener('input', () => { if (WssEmoji.clean($('emoji-other').value)) setEmoji($('emoji-other').value); });
$('emoji-other').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); setEmoji($('emoji-other').value); } });
$('emoji-reset').addEventListener('click', () => { emojiAt = null; prefsSet({ reactEmojis: [...WssEmoji.STREAM], chatEmojis: [...WssEmoji.CHAT] }, 'emoji-status'); });
const prefsSet = (change, statusId) => roomSet({ type: 'prefs-set', prefs: change }, 'prefs', renderPrefs, statusId);
for (const [id, key, kind, statusId] of PREF_FIELDS) {
  if (kind === 'range') $(id).addEventListener('input', () => paintRange(id));
  $(id).addEventListener('change', () => prefsSet({ [key]: kind === 'check' ? $(id).checked : kind === 'number' || kind === 'range' ? Number($(id).value) : $(id).value }, statusId));
}
// Na aba Aparência, o código Konami mostra a escolha do evento festivo; de novo, esconde e volta às
// datas. Com o foco no botão da aba, as setas passam por outras abas e voltam para ela.
const KONAMI = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'b', 'a'];
let konami = [];
document.addEventListener('keydown', (event) => {
  if (event.repeat || ['Shift', 'CapsLock'].includes(event.key)) return;
  if (event.ctrlKey || event.altKey || event.metaKey || event.target.closest?.('select, textarea, [contenteditable], input:not([type="checkbox"], [type="radio"])')) { konami = []; return; }
  konami = [...konami, { key: event.key.toLowerCase(), tab: activeTab }].slice(-KONAMI.length);
  if (activeTab !== 'appearance' || konami[0].tab !== 'appearance' || konami.length < KONAMI.length || !konami.every(({ key }, i) => key === KONAMI[i])) return;
  konami = [];
  if (!roomState.available || !('festival' in (roomState.prefs || {}))) return;
  event.preventDefault();
  const show = !roomState.prefs.festival;
  prefsSet({ festival: show ? 'auto' : '' }, 'interface-prefs-status').then(() => {
    const field = $('festival-field');
    if (!show || field.hidden) return;
    field.classList.remove('is-found'); void field.offsetWidth; field.classList.add('is-found');
    field.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    $('pref-festival').focus({ preventScroll: true });
  });
}, true);
// Microfone da voz: quem lista e troca é a sala (vale ao entrar na voz; na voz, troca na hora).
function renderMics(list, current) {
  if (!Array.isArray(list)) return;
  const select = $('mic-device');
  select.replaceChildren(new Option(__('Padrão do sistema'), ''), ...list.map((m) => new Option(m.label, m.id)));
  select.value = list.some((m) => m.id === current) ? current : '';
}
// Sem os nomes (o navegador ainda não liberou o microfone): pede ao abrir a lista.
let micsAsked = false;
async function askMics() {
  if (micsAsked || !roomState.available || (roomState.mics || []).some((m) => !(m.unnamed || /^Microfone \d+$/.test(m.label)))) return;
  micsAsked = true;
  try {
    const res = await api.roomAction({ type: 'mic-list' });
    if (res && Array.isArray(res.mics)) { roomState.mics = res.mics; renderMics(res.mics, res.mic); }
  } catch { micsAsked = false; }
}
$('mic-device').addEventListener('pointerdown', askMics);
$('mic-device').addEventListener('focus', askMics);
$('mic-device').addEventListener('change', () => roomAction({ type: 'mic', deviceId: $('mic-device').value }));
$('now-playing-place').addEventListener('change', () => roomAction({ type: 'now-playing-place', place: $('now-playing-place').value }));

// ---------- Tema ----------
// Os temas ficam na sala (este navegador/app). Esta janela segue o tema ativo inteiro
// (shared/theme-tokens.js).
const THEME_DEFAULT = { bg: '#07080d', panel: '#161927', text: '#eef0f8', accent: '#5b6cff', accent2: '#2fc2ff' };
const cleanError = (error) => String(error && error.message || error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const applyTheme = (css, base) => { if (window.WssThemeTokens) window.WssThemeTokens.apply(css, base); };
function themeStatus(text, error = false) {
  $('theme-status').textContent = text;
  $('theme-status').classList.toggle('error', error);
}
function themeSample(colors) {
  const c = { ...THEME_DEFAULT, ...Object.fromEntries(Object.entries(colors || {}).filter(([, v]) => v)) };
  const sample = document.createElement('span');
  sample.className = 'theme-sample';
  sample.setAttribute('aria-hidden', 'true');
  sample.style.background = c.bg;
  const side = document.createElement('span');
  side.className = 'theme-sample-side';
  side.style.background = c.panel;
  const body = document.createElement('span');
  body.className = 'theme-sample-body';
  const line = document.createElement('span');
  line.className = 'theme-sample-line';
  line.style.background = c.text;
  const bar = document.createElement('span');
  bar.className = 'theme-sample-bar';
  bar.style.background = `linear-gradient(90deg, ${c.accent}, ${c.accent2})`;
  body.append(line, bar);
  sample.append(side, body);
  return sample;
}
function renderThemes(data) {
  const list = $('theme-list');
  if (!data) { list.replaceChildren(); applyTheme(''); return; }
  applyTheme(data.css || '', data.base);
  const options = [{ id: null, name: __('Padrão'), colors: null }, ...(data.themes || [])];
  list.replaceChildren(...options.map((theme) => {
    const item = document.createElement('div');
    item.className = 'theme-item';
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'theme-option room-control';
    pick.setAttribute('role', 'radio');
    pick.setAttribute('aria-checked', String((data.active || null) === theme.id));
    const name = document.createElement('span');
    name.className = 'theme-name';
    name.textContent = theme.name;
    pick.append(themeSample(theme.colors), name);
    if (theme.author) {
      const by = document.createElement('span');
      by.className = 'theme-author';
      by.textContent = theme.author;
      pick.append(by);
    }
    pick.addEventListener('click', () => themeAction({ type: 'theme-use', id: theme.id }));
    item.append(pick);
    if (theme.id && !theme.builtin) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'theme-remove room-control';
      del.dataset.tip = __('Remover tema');
      del.setAttribute('aria-label', __('Remover o tema {name}', { name: theme.name }));
      del.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
      del.addEventListener('click', () => themeAction({ type: 'theme-remove', id: theme.id }));
      item.append(del);
    }
    return item;
  }));
  for (const node of list.querySelectorAll('.room-control')) node.disabled = !roomState.available;
}
async function themeAction(command) {
  try {
    const res = await api.roomAction(command);
    if (res && res.themes) { roomState.themes = res.themes; renderThemes(res.themes); }
    return res;
  } catch (error) { themeStatus(cleanError(error), true); return null; }
}
// Wallpaper (só no app): a sala lê a pasta e mostra o escolhido atrás dela; aqui, escolher,
// abrir a pasta e Personalizar (fecha as Configurações para ver o wallpaper mudando).
function wallpaperStatus(text, error = false) {
  $('wallpaper-status').textContent = text;
  $('wallpaper-status').classList.toggle('error', error);
}
function wallpaperThumb(w) {
  const thumb = document.createElement('span');
  thumb.className = 'wallpaper-thumb';
  if (!w.id) {
    thumb.classList.add('wallpaper-thumb-none');
    thumb.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/></svg>';
  } else if (w.preview) {
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.src = w.preview;
    thumb.append(img);
  } else if (w.video) {
    // Sem prévia: um quadro do próprio vídeo.
    const video = document.createElement('video');
    video.muted = true;
    video.preload = 'metadata';
    video.src = `${w.video}#t=1`;
    thumb.append(video);
  }
  return thumb;
}
let wallpaperData = null; // a lista da sala: o escolhido e o que tem na pasta
function renderWallpapers(data) {
  wallpaperData = data || null;
  if (storeData) renderStore();
  const list = $('wallpaper-list');
  if (!data) { list.replaceChildren(); return; }
  const options = [{ id: null, title: __('Nenhum'), supported: true }, ...(data.items || [])];
  list.replaceChildren(...options.map((w) => {
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'wallpaper-option';
    pick.setAttribute('role', 'radio');
    pick.setAttribute('aria-checked', String((data.chosen || null) === w.id));
    pick.disabled = !w.supported;
    const name = document.createElement('span');
    name.className = 'wallpaper-name';
    name.textContent = w.title;
    pick.append(wallpaperThumb(w), name);
    if (w.reason) {
      const why = document.createElement('span');
      why.className = 'wallpaper-why';
      why.textContent = w.reason;
      pick.append(why);
    }
    pick.addEventListener('click', () => wallpaperAction({ type: 'wallpaper-use', id: w.id }));
    return pick;
  }));
  $('wallpaper-customize').disabled = !data.running;
  if (!data.items || !data.items.length) wallpaperStatus(__('A pasta está vazia.'));
  else if (!$('wallpaper-status').classList.contains('error')) wallpaperStatus('');
}
async function wallpaperAction(command) {
  try {
    const res = await api.roomAction(command);
    if (res && res.wallpapers) { wallpaperStatus(''); renderWallpapers(res.wallpapers); }
    return res;
  } catch (error) { wallpaperStatus(cleanError(error), true); return null; }
}
function loadWallpapers() {
  const card = $('wallpaper-card');
  card.hidden = api.web || !roomState.available || !roomState.wallpaper;
  if (!card.hidden) wallpaperAction({ type: 'wallpaper-list' });
  $('wallpaper-store-card').hidden = card.hidden || typeof api.wallpaperStore !== 'function';
  if (!$('wallpaper-store-card').hidden && !storeData && !storeLoading) loadStore();
}
$('wallpaper-folder').addEventListener('click', () => wallpaperAction({ type: 'wallpaper-folder' }));
$('wallpaper-customize').addEventListener('click', async () => {
  const res = await wallpaperAction({ type: 'wallpaper-customize' });
  if (res && typeof api.close === 'function') api.close();
});
// Voltou da pasta (colocou ou tirou um wallpaper): a lista de novo.
window.addEventListener('focus', () => { if (!$('wallpaper-card').hidden) loadWallpapers(); });

// Baixar wallpapers (só no app): as fontes do GitHub (o app lê e baixa, wallpaper-store.js).
// Baixar já põe o wallpaper para rodar; atualizar e remover só nos que o app baixou.
let storeData = null; // { items, errors, sources }
let storeLoading = false;
const storeBusy = new Set(); // "fonte|pasta" baixando
const STORE_REASON = { scene: __('Cena: não roda aqui'), application: __('Aplicativo: não roda aqui') };
function storeStatus(text, error = false) {
  $('wallpaper-store-status').textContent = text;
  $('wallpaper-store-status').classList.toggle('error', error);
}
const sourceErrors = (data) => (data.errors || []).map((e) => `${e.source}: ${e.error}`).join(' ');
async function loadStore(force = false) {
  storeLoading = true;
  if (!storeData) storeStatus(__('Carregando a lista…'));
  try {
    storeData = await api.wallpaperStore({ type: 'list', force });
    storeStatus(sourceErrors(storeData), Boolean(storeData.errors && storeData.errors.length));
  } catch (error) { storeStatus(cleanError(error), true); }
  storeLoading = false;
  renderStore();
}
function storeButton(text, primary, run, disabled = false) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn${primary ? ' btn-primary' : ''}`;
  b.textContent = text;
  b.disabled = disabled;
  b.addEventListener('click', run);
  return b;
}
function storeTile(w, manySources) {
  const tile = document.createElement('div');
  const key = `${w.source}|${w.dir}`;
  const current = Boolean(w.installed && wallpaperData && wallpaperData.chosen === w.id);
  tile.className = `wallpaper-option wallpaper-store-item${current ? ' is-current' : ''}`;
  const name = document.createElement('span');
  name.className = 'wallpaper-name';
  name.textContent = w.title;
  tile.append(wallpaperThumb({ id: w.id || w.dir, preview: w.preview }), name);
  const why = !w.supported ? STORE_REASON[w.type] || __('Formato não suportado') : w.taken ? __('Já existe uma pasta com esse nome') : manySources ? w.sourceLabel : '';
  if (why) {
    const note = document.createElement('span');
    note.className = 'wallpaper-why';
    note.textContent = why;
    tile.append(note);
  }
  if (!w.supported || w.taken) return tile;
  const actions = document.createElement('div');
  actions.className = 'wallpaper-store-actions';
  if (storeBusy.has(key) || w.installing) actions.append(storeButton(__('Baixando…'), false, () => {}, true));
  else if (!w.installed) actions.append(storeButton(__('Baixar'), true, () => storeInstall(w, true)));
  else {
    actions.append(storeButton(current ? __('Em uso') : __('Usar'), false, () => wallpaperAction({ type: 'wallpaper-use', id: w.id }), current));
    if (w.update) actions.append(storeButton(__('Atualizar'), true, () => storeInstall(w, false)));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'wallpaper-store-remove';
    del.setAttribute('aria-label', __('Remover'));
    del.dataset.tip = __('Remover');
    del.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>';
    del.addEventListener('click', () => storeRemove(w));
    actions.append(del);
  }
  tile.append(actions);
  return tile;
}
function renderStore() {
  const data = storeData || { items: [], sources: [] };
  const many = (data.sources || []).length > 1;
  $('wallpaper-store-list').replaceChildren(...(data.items || []).map((w) => storeTile(w, many)));
  if (storeData && !(data.items || []).length && !(data.errors || []).length) storeStatus(__('Nenhum wallpaper nas fontes.'));
  $('wallpaper-sources').replaceChildren(...(data.sources || []).map((src) => {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = src.label;
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'wallpaper-store-remove';
    del.setAttribute('aria-label', __('Remover {label}', { label: src.label }));
    del.dataset.tip = __('Remover');
    del.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    del.addEventListener('click', async () => {
      try { await api.wallpaperStore({ type: 'remove-source', key: src.key }); await loadStore(); } catch (error) { storeStatus(cleanError(error), true); }
    });
    li.append(label, del);
    return li;
  }));
}
async function storeInstall(w, use) {
  const key = `${w.source}|${w.dir}`;
  storeBusy.add(key);
  storeStatus('');
  renderStore();
  try {
    const res = await api.wallpaperStore({ type: 'install', source: w.source, dir: w.dir });
    if (use && res && res.id) await wallpaperAction({ type: 'wallpaper-use', id: res.id });
    else await wallpaperAction({ type: 'wallpaper-list' });
  } catch (error) { storeStatus(cleanError(error), true); }
  storeBusy.delete(key);
  await loadStore();
}
async function storeRemove(w) {
  try {
    await api.wallpaperStore({ type: 'remove', id: w.id });
    if (wallpaperData && wallpaperData.chosen === w.id) await wallpaperAction({ type: 'wallpaper-use', id: null });
    else await wallpaperAction({ type: 'wallpaper-list' });
    await loadStore();
  } catch (error) { storeStatus(cleanError(error), true); }
}
$('wallpaper-source-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const input = $('wallpaper-source-link');
  if (!input.value.trim()) return;
  try {
    await api.wallpaperStore({ type: 'add-source', link: input.value });
    input.value = '';
    await loadStore();
  } catch (error) { storeStatus(cleanError(error), true); }
});
$('theme-import').addEventListener('click', () => { $('theme-file').value = ''; $('theme-file').click(); });
$('theme-file').addEventListener('change', async () => {
  const file = $('theme-file').files && $('theme-file').files[0];
  if (!file) return;
  if (!/\.css$/i.test(file.name) && file.type !== 'text/css') { themeStatus(__('Escolha um arquivo .css.'), true); return; }
  if (file.size > 512 * 1024) { themeStatus(__('O tema pode ter até 512 KB.'), true); return; }
  themeStatus('');
  const css = await file.text();
  const res = await themeAction({ type: 'theme-add', name: file.name, css });
  const added = res && res.themes && res.themes.themes.find((t) => t.id === res.themes.added);
  if (added) themeStatus(__('Tema {name} aplicado.', { name: added.name }));
});
function renderExperiments() {
  const experiments = roomState.available ? roomState.experiments || null : null;
  updateRestartButton();
  let unsupported = false;
  for (const key of ['binaryFast', 'smallFastQueue', 'expireFastPackets', 'responsiveVideo', 'shortVideoBuffer', 'recoverDelayedVideo', 'relaySelection', 'gpuBudget']) {
    const input = $(`experiment-${key}`);
    input.disabled = !experiments || !Object.hasOwn(experiments.saved || {}, key);
    unsupported ||= input.disabled;
    input.checked = experiments?.saved?.[key] === true;
  }
  $('experimental-status').textContent = !experiments
    ? __('Entre na sala ou atualize o servidor para configurar estes experimentos.')
    : experiments.pendingReload ? __('Alterações salvas. Reinicie o app para aplicar.')
      : unsupported ? __('Atualize o servidor para disponibilizar todas as opções experimentais.') : __('As opções salvas estão em uso nesta sessão.');
}
for (const key of ['binaryFast', 'smallFastQueue', 'expireFastPackets', 'responsiveVideo', 'shortVideoBuffer', 'recoverDelayedVideo', 'relaySelection', 'gpuBudget']) {
  $(`experiment-${key}`).addEventListener('change', async () => {
    const input = $(`experiment-${key}`);
    input.disabled = true;
    try {
      await api.roomAction({ type: 'experiment', key, enabled: input.checked });
      await refreshRoom();
      status(__('Experimento salvo. Reinicie o app para aplicar.'));
    } catch (error) { await refreshRoom(); status(error.message, true); }
  });
}
// A foto é o botão: sem foto, clicar escolhe o arquivo; com foto, abre o menu dela.
function closePhotoMenu() {
  $('photo-menu').hidden = true;
  $('profile-avatar').setAttribute('aria-expanded', 'false');
}
$('profile-avatar').addEventListener('click', (event) => {
  if (!roomState.photo) return $('profile-file').click();
  if (!$('photo-menu').hidden) return closePhotoMenu();
  $('photo-menu').hidden = false;
  $('profile-avatar').setAttribute('aria-expanded', 'true');
  if (event.detail === 0) $('choose-photo').focus(); // pelo teclado
});
document.addEventListener('pointerdown', (event) => { if (!event.target.closest('#photo-menu, #profile-avatar')) closePhotoMenu(); }, true);
window.addEventListener('blur', closePhotoMenu);
document.addEventListener('keydown', (event) => {
  if ($('photo-menu').hidden) return;
  const items = [...$('photo-menu').children].filter((node) => !node.hidden);
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePhotoMenu(); $('profile-avatar').focus(); }
  else if (event.key === 'Tab') closePhotoMenu();
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const at = items.indexOf(document.activeElement), step = event.key === 'ArrowDown' ? 1 : -1;
    items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length].focus();
  }
}, true);
$('photo-menu').addEventListener('click', closePhotoMenu);
$('choose-photo').addEventListener('click', () => $('profile-file').click());
$('remove-photo').addEventListener('click', () => roomAction({ type: 'photo-remove' }));
// Foto: escolher abre o editor (recortar, girar, ajustar); Editar foto abre a de agora (só
// manda de novo se mudou). Sem o editor, vai como veio.
const fileFromBase64 = (data, mime, name) => new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type: mime });
async function usePhoto(file, existing = false) {
  let photo = file;
  if (window.WssImageEditor) {
    let edited;
    try { edited = await window.WssImageEditor.edit(file, { kind: 'photo' }); } catch (error) { return status(error.message, true); }
    if (!edited || (existing && !edited.changed)) return;
    if (edited.blob) photo = new File([edited.blob], 'foto', { type: edited.blob.type });
  }
  if (photo.size > 5 * 1024 * 1024) return status(__('A foto deve ter até 5 MB.'), true);
  $('profile-avatar').disabled = true; status(__('Enviando foto…'));
  try {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error(__('Não foi possível ler a foto.'))); reader.readAsDataURL(photo);
    });
    await roomAction({ type: 'photo', data, mime: photo.type, name: photo.name });
  } catch (error) { status(error.message, true); }
  finally { $('profile-avatar').disabled = !roomState.available; }
}
$('profile-file').addEventListener('change', (event) => {
  const file = event.target.files[0]; event.target.value = '';
  if (file) usePhoto(file);
});
$('edit-photo').addEventListener('click', async () => {
  try {
    const res = await api.roomAction({ type: 'image-get', which: 'photo' });
    await usePhoto(fileFromBase64(res.data, res.mime, 'imagem'), true);
  } catch (error) { status(error.message, true); }
});

// Estilo do nick e moldura da foto: cada opção mostra como fica (o nome no estilo, a sua
// foto com a moldura). A personalizada usa uma imagem no formato do molde.
const Look = window.WssProfileLook;
const festiveFrames = new Set(Look.FRAMES.filter((item) => item.festive).map((item) => item.id));
let customFrameOpen = false;
function lookOption(group, item) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `look-option ${group}-option room-control`;
  button.setAttribute('role', 'radio');
  button.dataset.value = item.id;
  const sample = document.createElement('span');
  if (group === 'nick') {
    sample.dataset.nickStyle = item.id;
    sample.textContent = item.label;
  } else {
    sample.className = 'frame-sample';
    button.setAttribute('aria-label', item.label);
    button.dataset.tip = item.label;
    button.setAttribute('data-tip-always', '');
  }
  button.append(sample);
  return button;
}
// Grupo de opções: setas, Home e End andam e escolhem, como num grupo de rádio.
function lookGroup(container, pick) {
  container.addEventListener('click', (event) => {
    const option = event.target.closest('[role="radio"]');
    if (option && !option.disabled) pick(option.dataset.value);
  });
  container.addEventListener('keydown', (event) => {
    const moves = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: 'first', End: 'last' };
    if (!(event.key in moves)) return;
    const options = [...container.querySelectorAll('[role="radio"]')].filter((node) => !node.hidden && !node.disabled);
    const at = options.indexOf(document.activeElement);
    if (at < 0) return;
    event.preventDefault();
    const move = moves[event.key];
    const next = options[move === 'first' ? 0 : move === 'last' ? options.length - 1 : (at + move + options.length) % options.length];
    next.focus();
    pick(next.dataset.value);
  });
}
function checkOption(container, value) {
  for (const option of container.querySelectorAll('[role="radio"]')) {
    const on = option.dataset.value === value;
    option.setAttribute('aria-checked', String(on));
    option.tabIndex = on ? 0 : -1;
  }
}
// A moldura num elemento: a cor do perfil e, na personalizada, a imagem.
function paintFrame(node, frame, color, image) {
  const custom = frame === 'custom' && image;
  node.dataset.photoFrame = frame === 'custom' && !image ? 'none' : frame;
  node.style.setProperty('--frame-color', color);
  if (custom) node.style.setProperty('--frame-img', `url("${image}")`);
  else node.style.removeProperty('--frame-img');
}
function renderLook(fill) {
  const look = Look.normalize(roomState.look);
  const supported = Boolean(roomState.look);
  const frameColor = roomState.markColor || '#5363ae';
  const nickColor = roomState.nickColor || frameColor;
  const image = roomState.frameImages ? roomState.frameImage || null : null;
  const name = $('profile-name');
  name.dataset.nickStyle = look.nick;
  name.style.setProperty('--nick-color', nickColor);
  paintFrame($('profile-avatar'), look.frame, frameColor, image);
  for (const option of $('nick-styles').children) {
    option.disabled = !supported;
    option.firstChild.style.setProperty('--nick-color', nickColor);
  }
  checkOption($('nick-styles'), look.nick);
  const initial = [...(roomState.name || '?')][0] || '?';
  for (const option of $('photo-frames').children) {
    const id = option.dataset.value;
    // As das datas festivas só na data (ou a que está em uso).
    option.hidden = (id === 'custom' && !roomState.frameImages) || (festiveFrames.has(id) && id !== look.frame && id !== roomState.festiveFrame);
    option.disabled = !supported;
    const sample = option.firstChild;
    paintFrame(sample, id, frameColor, image);
    sample.classList.toggle('is-add', id === 'custom' && !image);
    sample.style.backgroundColor = fill;
    sample.style.color = roomState.color ? inkFor(roomState.color) : '#fff';
    sample.style.backgroundImage = roomState.photo ? `url("${roomState.photo}")` : '';
    sample.textContent = roomState.photo || (id === 'custom' && !image) ? '' : initial;
  }
  checkOption($('photo-frames'), look.frame);
  $('frame-custom').hidden = !roomState.frameImages || (look.frame !== 'custom' && !customFrameOpen);
  $('remove-frame').disabled = !image;
}
async function saveLook(change) {
  const look = { ...Look.normalize(roomState.look), ...change };
  roomState = { ...roomState, look };
  renderLook($('profile-initial').style.backgroundColor);
  await roomAction({ type: 'profile-look', look });
}
for (const item of Look.NICK_STYLES) $('nick-styles').append(lookOption('nick', item));
for (const item of Look.FRAMES) $('photo-frames').append(lookOption('frame', item));
checkOption($('nick-styles'), 'normal');
checkOption($('photo-frames'), 'none');
lookGroup($('nick-styles'), (nick) => saveLook({ nick }));
lookGroup($('photo-frames'), (frame) => {
  customFrameOpen = frame === 'custom';
  // Sem imagem ainda: abre a escolha; a moldura muda quando a imagem chegar.
  if (frame === 'custom' && !roomState.frameImage) {
    renderLook($('profile-initial').style.backgroundColor);
    return;
  }
  saveLook({ frame });
});
$('choose-frame').addEventListener('click', () => $('frame-file').click());
$('frame-file').addEventListener('change', async (event) => {
  const file = event.target.files[0]; event.target.value = '';
  if (!file) return;
  if (file.size > 10 * 1024 * 1024) return status(__('A imagem deve ter até 10 MB.'), true);
  $('choose-frame').disabled = true; status(__('Enviando moldura…'));
  try {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error(__('Não foi possível ler a imagem.'))); reader.readAsDataURL(file);
    });
    const mime = file.type || { png: 'image/png', webp: 'image/webp', gif: 'image/gif' }[file.name.split('.').pop().toLowerCase()] || '';
    await api.roomAction({ type: 'frame-image', data, mime, name: file.name });
    await api.roomAction({ type: 'profile-look', look: { ...Look.normalize(roomState.look), frame: 'custom' } });
    await refreshRoom();
    status(__('Moldura aplicada.'));
  } catch (error) { status(error.message, true); }
  finally { $('choose-frame').disabled = !roomState.available; }
});
$('remove-frame').addEventListener('click', async () => {
  $('remove-frame').disabled = true;
  try {
    await api.roomAction({ type: 'frame-image-remove' });
    const look = Look.normalize(roomState.look);
    if (look.frame === 'custom') await api.roomAction({ type: 'profile-look', look: { ...look, frame: 'none' } });
    customFrameOpen = false;
    await refreshRoom();
    status(__('Moldura removida.'));
  } catch (error) { await refreshRoom(); status(error.message, true); }
});
$('frame-template').addEventListener('click', async () => {
  try { const result = await api.saveFrameTemplate(); if (result?.saved) status(__('Molde salvo.')); }
  catch (error) { status(error.message, true); }
});
let reportDraft = null;
let reportBusy = false;
function showReportDraft(result) {
  if (!result?.id || !result.data) throw Error(__('Atualize o app e o servidor para enviar relatos.'));
  reportDraft = result.id;
  $('report-consent').checked = result.enabled;
  $('report-preview').textContent = JSON.stringify(result.data, null, 2);
}
async function reportAction(command) {
  reportBusy = true;
  $('report-send').disabled = $('report-consent').disabled = true;
  const status = $('report-status');
  status.textContent = '';
  try {
    showReportDraft(await api.roomAction(command));
    if (command.type === 'report-send') {
      $('report-description').value = '';
      status.textContent = __('Relato enviado ao administrador.');
    }
  } catch (error) {
    status.textContent = error.message;
    if (command.type !== 'report-send') reportDraft = null;
  } finally {
    reportBusy = false;
    $('report-send').disabled = $('report-consent').disabled = !reportDraft;
  }
}
$('report-consent').addEventListener('change', () => reportAction({ type:'report-consent', enabled:$('report-consent').checked }));
$('report-send').addEventListener('click', () => {
  const description = $('report-description').value.trim();
  if (description) return reportAction({ type:'report-send', id:reportDraft, description });
  $('report-status').textContent = __('Descreva o problema antes de enviar.');
  $('report-description').focus();
});

// ---------- teste de conexão ----------
// As etapas (a sala faz o teste e devolve o estado; aqui só mostra). Antes do primeiro teste,
// cada uma diz o que mede.
const CONN_STEPS = [
  ['device', __('Este aparelho'), __('Rede, Wi-Fi e sistema')],
  ['server', __('Servidor'), __('Atraso e estado do servidor')],
  ['speed', __('Velocidade'), __('Download, upload e atraso com a rede ocupada')],
  ['turn', 'TURN', __('UDP, TCP e TLS')],
  ['relay', __('Caminho pelo TURN'), __('Atraso e banda passando pelo servidor')],
  ['network', __('Rede e NAT'), __('CGNAT, VPN e roteador')],
  ['media', __('Vídeo'), __('Codecs e hardware')],
  ['session', __('Conexões agora'), __('Rota, atraso e perda de cada transmissão')],
];
const CONN_ICON = { ok: '✓', warn: '!', fail: '✕', skip: '–', pending: '', running: '' };
let connData = null;
function connStepNode(id, title) {
  let li = document.querySelector(`#conn-steps > li[data-id="${id}"]`);
  if (li) return li;
  li = document.createElement('li');
  li.dataset.id = id;
  const details = document.createElement('details');
  details.className = 'conn-step';
  const summary = document.createElement('summary');
  const icon = document.createElement('span');
  icon.className = 'conn-icon';
  icon.setAttribute('aria-hidden', 'true');
  const name = document.createElement('span');
  name.className = 'conn-title';
  name.textContent = title;
  const line = document.createElement('span');
  line.className = 'conn-summary';
  summary.append(icon, name, line);
  const body = document.createElement('div');
  body.className = 'conn-body';
  details.append(summary, body);
  // Sem resultado ainda: não abre.
  summary.addEventListener('click', (e) => { if (['pending', 'running'].includes(details.dataset.status)) e.preventDefault(); });
  li.append(details);
  $('conn-steps').append(li);
  return li;
}
function renderConnStep(id, title, hint, step, section) {
  const details = connStepNode(id, title).firstElementChild;
  const status = section?.status || step?.status || 'pending';
  details.dataset.status = status;
  details.querySelector('.conn-icon').textContent = CONN_ICON[status] ?? '';
  details.querySelector('.conn-summary').textContent = section?.summary || step?.summary || (status === 'running' ? __('Testando…') : status === 'pending' && !connData?.running ? hint : '');
  const key = section ? JSON.stringify([section.notes, section.rows]) : '';
  const body = details.querySelector('.conn-body');
  if (body.dataset.key !== key) {
    body.dataset.key = key;
    body.replaceChildren();
    if (section?.notes?.length) {
      const ul = document.createElement('ul');
      ul.className = 'conn-notes';
      for (const n of section.notes) { const li = document.createElement('li'); li.textContent = n; ul.append(li); }
      body.append(ul);
    }
    if (section?.rows?.length) {
      const dl = document.createElement('dl');
      dl.className = 'conn-rows';
      for (const [k, v] of section.rows) { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); }
      body.append(dl);
    }
  }
  // Atenção ou falha: abre sozinho na primeira vez que aparece.
  if (section && (section.notes?.length || section.rows?.length) && details.dataset.opened !== key && ['warn', 'fail'].includes(status)) { details.dataset.opened = key; details.open = true; }
  if (!section) details.open = false;
}
function renderConn(data) {
  connData = data;
  const legacy = data && !Array.isArray(data.steps);
  $('conn-steps').hidden = legacy;
  $('diagnostic-output').hidden = !legacy;
  if (legacy) {
    $('diagnostic-output').textContent = data?.diagnostics || data?.reason || __('Nenhum teste executado nesta sessão.');
    $('conn-actions').hidden = !data?.diagnostics;
    $('save-diagnostics').hidden = true;
    return;
  }
  const report = data?.report || null;
  const sections = new Map((report?.sections || []).map((s) => [s.id, s]));
  const steps = new Map((data?.steps || []).map((s) => [s.id, s]));
  // Rodando: cada etapa que terminou já mostra o que achou (a sala de antes manda só o status
  // e a frase; as medidas dela chegam no fim).
  for (const [id, title, hint] of CONN_STEPS) {
    const step = steps.get(id);
    const done = step && !['pending', 'running'].includes(step.status);
    const section = data?.running ? (done ? { status: step.status, summary: step.summary, notes: step.notes || [], rows: step.rows || [] } : null) : sections.get(id) || null;
    renderConnStep(id, title, hint, step, section);
  }
  const verdict = $('conn-verdict');
  verdict.hidden = !report || data.running;
  if (report && !data.running) {
    const warns = report.sections.filter((s) => s.status === 'warn');
    const fails = report.sections.filter((s) => s.status === 'fail');
    verdict.dataset.status = report.verdict;
    verdict.textContent = fails.length ? __('Problema em {map}.', { map: fails.map((s) => s.title).join(', ') })
      : warns.length ? __n(warns.length, '{n} ponto de atenção: {list}.', '{n} pontos de atenção: {list}.', { list: warns.map((s) => s.title).join(', ') }) : __('Tudo certo com a conexão.');
  }
  $('conn-actions').hidden = !report || data.running;
  $('save-diagnostics').hidden = false;
  if (report) {
    const at = new Date(report.generatedAt);
    $('conn-when').textContent = __('Teste de {toLocaleDateString} às {toLocaleTimeString} · {round} s', { toLocaleDateString: at.toLocaleDateString(WssI18n.locale()), toLocaleTimeString: at.toLocaleTimeString(WssI18n.times(), { hour: '2-digit', minute: '2-digit' }), round: Math.round(report.durationMs / 1000) });
  }
  // O botão vira a barra do teste: enche a cada etapa terminada e volta com um ✓.
  const bar = window.WssMotion?.progress($('run-diagnostics'));
  const runText = data?.running ? __('Testando…') : report ? __('Testar de novo') : __('Testar conexão');
  if (bar) bar.label(runText); else $('run-diagnostics').textContent = runText;
  if (bar && data?.running) {
    const finished = CONN_STEPS.filter(([id]) => { const st = steps.get(id); return st && !['pending', 'running'].includes(st.status); }).length;
    bar.set(Math.max(0.04, finished / CONN_STEPS.length));
  } else if (bar?.running) bar.done(Boolean(report));
}
async function pollDiagnostics() {
  clearTimeout(diagnosticTimer);
  diagnosticTimer = null;
  if (activeTab !== 'connection' || document.hidden) return;
  // Compartilha a consulta em voo, mas só a chamada mais recente pode pintar
  // ou agendar outra consulta após troca de aba/visibilidade.
  const request = ++diagnosticGeneration;
  if (!diagnosticRead) diagnosticRead = api.readRoom('diagnostics').finally(() => { diagnosticRead = null; });
  let available = false;
  try {
    const data = await diagnosticRead;
    if (request !== diagnosticGeneration || activeTab !== 'connection' || document.hidden) return;
    available = data.available;
    if (!data.available) {
      renderConn(null);
      $('conn-hint').textContent = data.reason || __('Entre na sala para testar a conexão.');
    } else {
      $('conn-hint').textContent = __('Leva menos de 1 minuto e usa a rede durante o teste.');
      // Servidor antigo: o texto do teste de antes.
      if (Array.isArray(data.steps)) diagnosticsRunning = Boolean(data.running);
      else if (data.diagnostics?.trim().endsWith('Fim do teste.')) diagnosticsRunning = false;
      renderConn(data);
    }
  } catch (error) {
    if (request !== diagnosticGeneration || activeTab !== 'connection' || document.hidden) return;
    $('conn-hint').textContent = error.message; diagnosticsRunning = false;
  }
  $('run-diagnostics').disabled = !available || diagnosticsRunning;
  if (diagnosticsRunning) diagnosticTimer = setTimeout(pollDiagnostics, 500);
}
$('run-diagnostics').addEventListener('click', async () => {
  $('run-diagnostics').disabled = true;
  try { await api.roomAction({ type: 'diagnostics' }); diagnosticsRunning = true; await pollDiagnostics(); }
  catch (error) { status(error.message, true); $('run-diagnostics').disabled = false; }
});
$('copy-diagnostics').addEventListener('click', async () => {
  const text = connData?.text || $('diagnostic-output').textContent;
  try { await copyText(text); status(__('Relatório copiado.')); window.WssMotion?.confirm($('copy-diagnostics')); }
  catch (error) { status(error.message, true); }
});
$('save-diagnostics').addEventListener('click', () => {
  const report = connData?.report;
  if (!report) return;
  const at = new Date(report.generatedAt);
  const pad = (n) => String(n).padStart(2, '0');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  link.download = __('teste-de-conexao-{getFullYear}-{pad}-{pad2}-{pad3}{pad4}.json', { getFullYear: at.getFullYear(), pad: pad(at.getMonth() + 1), pad2: pad(at.getDate()), pad3: pad(at.getHours()), pad4: pad(at.getMinutes()) });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
});
renderConn(null);
for (const id of ['copy-trial-metrics']) {
  const button = $(id);
  const trial = id === 'copy-trial-metrics';
  button.addEventListener('click', async () => {
    button.disabled = true;
    const condition = trial ? $('trial-condition').value : null;
    try {
      const value = await api.roomAction({ type: 'performance-report' });
      if (!value?.report) throw Error(__('Atualize o servidor para copiar as métricas da sessão.'));
      if (trial && !value.report.streams?.some(stream => stream.watching && stream.state === 'connected' && stream.metrics?.frames > 0 && Number.isFinite(stream.metrics.ageMs) && stream.metrics.ageMs <= 10000)) {
        throw Error(__('Assista à transmissão e aguarde a primeira amostra de vídeo.'));
      }
      const payload = trial ? { condition, report: value.report } : value.report;
      await copyText(JSON.stringify(payload, null, 2));
      if (trial) $('trial-result').textContent = __('Amostra copiada para {condition}.', { condition });
      else status(__('Métricas da sessão copiadas.'));
    } catch (error) {
      if (trial) $('trial-result').textContent = error.message;
      else status(error.message, true);
    } finally { button.disabled = !roomState.available; }
  });
}
document.addEventListener('visibilitychange', () => { diagnosticGeneration++; if (activeTab === 'connection') pollDiagnostics(); updateLogSubscription(); });
api.onSection((name) => { document.body.classList.remove('closing'); selectTab(name); });

// Popup: fecha no X, no Esc ou clicando fora do painel (o clique tem que começar e
// terminar fora, pra não fechar ao soltar um arrasto que saiu do painel).
let closing = false;
function closePanel() {
  if (closing) return;
  closing = true;
  document.body.classList.add('closing');
  const done = () => api.close().catch(() => {}).finally(() => { closing = false; document.body.classList.remove('closing'); });
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
  else setTimeout(done, 130);
}
$('close').addEventListener('click', closePanel);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !event.defaultPrevented && !event.repeat) { event.preventDefault(); closePanel(); }
});
let downOutside = false;
document.addEventListener('pointerdown', (event) => { downOutside = event.target === document.body; });
document.addEventListener('click', (event) => {
  if (downOutside && event.target === document.body) closePanel();
  downOutside = false;
});

async function refreshOverlay() {
  try {
    const data = await api.readRoom('obs-overlay');
    const options = (data.displays || []).map((display) => {
      const option = document.createElement('option'); option.value = String(display.id); option.textContent = display.label; return option;
    });
    const off = document.createElement('option'); off.value = 'off'; off.textContent = __('Desligado');
    $('obs-monitor').replaceChildren(...options, off);
    $('obs-monitor').value = data.obsDisplay || 'off';
    $('obs-monitor').disabled = !data.overlaySupported;
  } catch (error) { $('obs-monitor').disabled = true; status(error.message,true); }
}

async function refreshObs() {
  $('obs-url').value = ''; $('obs-token').value = ''; $('obs-token-field').hidden = true;
  $('copy-obs-url').disabled = true;
  try {
    const data = await api.readRoom('obs');
    $('obs-status').textContent = !data.available ? data.reason : data.supported ? (data.local ? __('Use no OBS o endereço e o token abaixo.') : __('Transmissão do OBS como {name}.', { name: data.name })) : __('A integração com o OBS está desativada neste servidor.');
    $('obs-url').value = data.url || '';
    $('obs-token').value = data.token || '';
    $('obs-token-field').hidden = !data.token;
    $('obs-token-hint').textContent = !data.available || !data.supported
      ? ''
        : data.individual ? __('Cole este token no campo Bearer Token do OBS. Não compartilhe.')
        : data.authRequired ? __('Use no campo Bearer Token do OBS o token fornecido pelo administrador.')
        : __('Este servidor não exige Bearer Token.');
    $('copy-obs-url').disabled = !data.available || !data.supported;
    $('obs-certificate').hidden = !data.certificateWarning;
    // As marcações na tela só existem no app (no navegador a opção nem aparece).
    if (data.available && !data.overlaySupported && !api.web) $('obs-status').textContent += ` ${__('As marcações não estão disponíveis neste sistema.')}`;
    if (data.available && data.supported && !data.local) checkObsPort();
  } catch (error) { $('obs-status').textContent = error.message; }
}
// A porta UDP por onde o OBS manda o vídeo (o teste roda na sala, que tem o TURN).
let obsCheckRun = 0;
async function checkObsPort() {
  const run = ++obsCheckRun;
  const box = $('obs-check');
  box.hidden = false; box.className = 'obs-check'; box.textContent = __('Testando a porta UDP do servidor…');
  try {
    const result = await api.roomAction({ type: 'obs-check' });
    if (run !== obsCheckRun) return;
    if (!result || !result.check) { box.hidden = true; return; }
    box.className = `obs-check ${result.check.ok ? 'is-ok' : 'is-bad'}`;
    box.textContent = result.check.text;
  } catch { if (run === obsCheckRun) box.hidden = true; } // sala antiga, sem o teste
}
$('obs-monitor').addEventListener('change', async () => {
  const value = $('obs-monitor').value;
  $('obs-monitor').disabled = true;
  try { await api.roomAction({ type: 'obs-display', value }); status(__('Monitor das marcações salvo e aplicado.')); }
  catch (error) { status(error.message, true); }
  await refreshOverlay();
});
$('copy-obs-url').addEventListener('click', async () => {
  try { await copyText($('obs-url').value); status(__('Endereço do OBS copiado.')); window.WssMotion?.confirm($('copy-obs-url')); }
  catch (error) { status(error.message, true); }
});
$('copy-obs-token').addEventListener('click', async () => {
  try { await copyText($('obs-token').value); status(__('Token OBS copiado.')); window.WssMotion?.confirm($('copy-obs-token')); }
  catch (error) { status(error.message, true); }
});
load().catch((error) => status(error.message, true));
refreshRoom();

// ---------- cor: o mesmo seletor da sala (estilo Discord) ----------
// Quadrado de saturação × brilho, faixa do tom, HEX e RGB, conta-gotas, cores prontas, da
// sua foto e recentes. A cor vai pra sala pelo adaptador: "ao vivo" enquanto você arrasta
// (a sala espera 300 ms parada pra mandar) e confirmada ao soltar (entra nas recentes).
const HEX_COLOR = /^#[0-9a-f]{6}$/;
const { clampByte, hexToRgb, rgbToHex, hsvToRgb, rgbToHsv, normalizeHex, inkFor } = window.WssColor;
const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

const picker = { h: 0, s: 1, v: 1 }; // o tom fica guardado mesmo no cinza/preto
const pickerHex = () => rgbToHex(...hsvToRgb(picker.h, picker.s, picker.v));
function pickerFrom(hex) {
  const hsv = rgbToHsv(...hexToRgb(hex));
  if (hsv.s > 0.001 && hsv.v > 0.001) picker.h = hsv.h;
  picker.s = hsv.s;
  picker.v = hsv.v;
}

function renderPicker(force = false) {
  if ($('color-picker').hidden) return;
  const hex = pickerHex();
  $('cp-area').style.setProperty('--hue', `hsl(${picker.h} 100% 50%)`);
  $('cp-area').style.setProperty('--c', hex);
  $('cp-hue').style.setProperty('--c', `hsl(${picker.h} 100% 50%)`);
  $('cp-area').firstElementChild.style.left = `${picker.s * 100}%`;
  $('cp-area').firstElementChild.style.top = `${(1 - picker.v) * 100}%`;
  $('cp-hue').firstElementChild.style.left = `${(picker.h / 360) * 100}%`;
  $('cp-area').setAttribute('aria-valuetext', __('saturação {round}%, brilho {round2}%', { round: Math.round(picker.s * 100), round2: Math.round(picker.v * 100) }));
  $('cp-hue').setAttribute('aria-valuenow', String(Math.round(picker.h)));
  $('cp-preview').style.background = hex;
  const typing = force ? null : document.activeElement; // não mexe no campo que você está digitando
  if (typing !== $('cp-hex')) $('cp-hex').value = hex.toUpperCase();
  hexToRgb(hex).forEach((v, i) => { const field = $(['cp-r', 'cp-g', 'cp-b'][i]); if (typing !== field) field.value = String(v); });
}

function renderChips(row, colors) {
  row.hidden = !colors.length;
  row.querySelector('.cp-chips').replaceChildren(...colors.map((color) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'cp-chip room-control';
    chip.style.setProperty('--sw', color);
    chip.title = color.toUpperCase();
    chip.setAttribute('aria-label', __('Usar a cor {toUpperCase}', { toUpperCase: color.toUpperCase() }));
    chip.classList.toggle('active', color === roomState.color);
    chip.addEventListener('click', () => { pickerFrom(color); sendColor(color, true); });
    return chip;
  }));
}

function renderColor() {
  if (!roomState.available) return;
  const color = HEX_COLOR.test(roomState.color || '') ? roomState.color : null;
  const presets = roomState.presets || [];
  const isAuto = !color && (roomState.legacyHue === null || roomState.legacyHue === undefined);
  const isPreset = Boolean(color) && presets.includes(color);
  const auto = $('color-auto');
  auto.style.setProperty('--sw', roomState.autoFill || '#5363ae');
  auto.classList.toggle('active', isAuto);
  auto.setAttribute('aria-pressed', String(isAuto));
  const custom = $('color-custom');
  const customOn = !isAuto && !isPreset;
  const mark = roomState.markColor || color;
  custom.classList.toggle('active', customOn);
  custom.classList.toggle('has-color', customOn && Boolean(mark));
  custom.setAttribute('aria-pressed', String(customOn));
  custom.style.setProperty('--sw', customOn && mark ? mark : 'transparent');
  custom.style.setProperty('--ink', customOn && mark ? inkFor(mark) : '#9ca6bf');
  const known = [...$('color-presets').children].map((b) => b.dataset.color).join();
  if (known !== presets.join()) {
    $('color-presets').replaceChildren(...presets.map((preset) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'room-control';
      button.dataset.color = preset;
      button.title = preset.toUpperCase();
      button.setAttribute('aria-label', __('Cor {toUpperCase}', { toUpperCase: preset.toUpperCase() }));
      button.style.setProperty('--sw', preset);
      button.style.setProperty('--ink', inkFor(preset));
      button.innerHTML = CHECK;
      button.addEventListener('click', () => { pickerFrom(preset); sendColor(preset, true); });
      return button;
    }));
  }
  for (const button of $('color-presets').children) button.setAttribute('aria-pressed', String(button.dataset.color === color));
  renderChips($('cp-photo'), roomState.photo ? roomState.photoColors || [] : []);
  renderChips($('cp-recent'), roomState.recent || []);
  renderPicker();
}


// Manda a cor pra sala. commit: confirmar (na hora; entra nas recentes). Sem, "ao vivo":
// só a última de cada ~120 ms vai, uma de cada vez.
let liveTimer = null;
let livePending = null;
let liveBusy = false;
async function flushLive() {
  liveTimer = null;
  if (liveBusy) { liveTimer = setTimeout(flushLive, 60); return; }
  const color = livePending;
  livePending = null;
  if (!color) return;
  liveBusy = true;
  try { await api.roomAction({ type: 'color', color, commit: false }); } catch {}
  liveBusy = false;
}
async function sendColor(color, commit) {
  if (color) { roomState.color = color; roomState.markColor = color; roomState.legacyHue = null; }
  renderColor();
  if (!commit) {
    livePending = color;
    if (!liveTimer) liveTimer = setTimeout(flushLive, 120);
    return;
  }
  clearTimeout(liveTimer);
  liveTimer = null;
  livePending = null;
  while (liveBusy) await new Promise((resolve) => setTimeout(resolve, 30));
  await roomAction({ type: 'color', color, commit: true });
}

$('color-auto').addEventListener('click', () => roomAction({ type: 'color', color: null }));
$('color-custom').addEventListener('click', () => $('cp-hex').focus());

function dragSlider(node, apply) {
  const move = (e) => {
    const r = node.getBoundingClientRect();
    apply(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
    sendColor(pickerHex(), false);
  };
  node.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !roomState.available) return;
    e.preventDefault();
    node.focus();
    node.setPointerCapture(e.pointerId);
    move(e);
  });
  node.addEventListener('pointermove', (e) => { if (node.hasPointerCapture(e.pointerId)) move(e); });
  const done = (e) => {
    if (!node.hasPointerCapture(e.pointerId)) return;
    node.releasePointerCapture(e.pointerId);
    sendColor(pickerHex(), true);
  };
  node.addEventListener('pointerup', done);
  node.addEventListener('pointercancel', done);
}
dragSlider($('cp-area'), (x, y) => { picker.s = x; picker.v = 1 - y; });
dragSlider($('cp-hue'), (x) => { picker.h = Math.min(359.9, x * 360); });

let keyCommit = null;
function arrowKeys(node, apply) {
  node.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 10 : 1;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
    if (!delta || !roomState.available) return;
    e.preventDefault();
    apply(...delta);
    sendColor(pickerHex(), false);
    clearTimeout(keyCommit);
    keyCommit = setTimeout(() => sendColor(pickerHex(), true), 800); // entra nas recentes só onde parou
  });
}
arrowKeys($('cp-area'), (dx, dy) => {
  picker.s = Math.min(1, Math.max(0, picker.s + dx / 100));
  picker.v = Math.min(1, Math.max(0, picker.v + dy / 100));
});
arrowKeys($('cp-hue'), (dx, dy) => { picker.h = (picker.h + dx + dy + 360) % 360; });

// Digitando: vale assim que o código fica completo; Enter (ou sair do grupo) confirma.
const typedColor = () => normalizeHex($('cp-hex').value);
function rgbColor() {
  const values = ['cp-r', 'cp-g', 'cp-b'].map((id) => $(id).value.trim());
  if (!values.every((v) => /^\d{1,3}$/.test(v) && Number(v) <= 255)) return null;
  return rgbToHex(...values.map(Number));
}
for (const [ids, read] of [[['cp-hex'], typedColor], [['cp-r', 'cp-g', 'cp-b'], rgbColor]]) {
  let dirty = false;
  const commit = () => {
    const color = read();
    if (dirty && color) { pickerFrom(color); sendColor(color, true); }
    dirty = false;
    renderPicker(true);
  };
  for (const id of ids) {
    const field = $(id);
    field.addEventListener('input', () => {
      dirty = true;
      const color = read();
      if (!color || color === roomState.color) return;
      pickerFrom(color);
      sendColor(color, false);
    });
    field.addEventListener('focusout', (e) => { if (!ids.some((other) => $(other) === e.relatedTarget)) commit(); });
    field.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      commit();
      field.select();
    });
  }
}

// Conta-gotas: a cor de qualquer pixel da tela.
$('cp-eyedropper').hidden = typeof window.EyeDropper !== 'function';
$('cp-eyedropper').addEventListener('click', async () => {
  try {
    const { sRGBHex } = await new window.EyeDropper().open();
    const color = normalizeHex(sRGBHex);
    if (!color) return;
    pickerFrom(color);
    sendColor(color, true);
  } catch {} // Esc: desistiu
});

window.WssGamepadClient.start({ panel: $('gamepad-config'), canSend: () => false, send: () => {} });
// ---------- mouse e efeitos: o mesmo editor da sala (../shared/fx.js) ----------
// Setinha, tamanho, efeito, rastro, clique, ping, som do ping, pincel e
// espessura, com a prévia ao vivo. Cada escolha vai pra sala na hora.
let fxEditor = null;
function fxLook() {
  const name = roomState.name || '';
  const color = roomState.markColor || '#4d8dff';
  return { color, ink: inkFor(color), letter: [...name][0] || '?', photo: roomState.photo || null, name,
    frame: Look.normalize(roomState.look).frame, frameImg: roomState.frameImages ? roomState.frameImage || null : null };
}
function renderFx() {
  const supported = roomState.available && roomState.style !== undefined;
  $('fx-editor').hidden = !supported;
  $('fx-status').textContent = roomState.available && !supported ? __('Atualize o servidor para escolher o estilo do ponteiro e das marcações.') : '';
  if (!supported) return;
  if (!fxEditor) {
    fxEditor = window.WssFx.editor($('fx-editor'), {
      get: () => roomState.style,
      look: fxLook,
      change: async (style) => {
        roomState.style = style;
        try {
          await api.roomAction({ type: 'style', style });
          status(__('Estilo do mouse aplicado na sala.'));
        } catch (error) { status(error.message, true); }
      },
      // Imagens próprias (setinha e ping): a sala lê o arquivo e manda pro servidor.
      images: roomState.styleImages ? {
        upload: async (kind, file) => {
          if (file.size > 8 * 1024 * 1024) return { error: __('Esse arquivo é grande demais (até 8 MB).') };
          try {
            const data = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
              reader.onerror = () => reject(new Error(__('Não foi possível ler a imagem.')));
              reader.readAsDataURL(file);
            });
            const res = await api.roomAction({ type: 'fx-image', kind, data, name: file.name, mime: file.type });
            if (res && res.url) roomState.style = { ...roomState.style, [kind === 'cursor' ? 'img' : 'pingImg']: res.url };
            return res;
          } catch (error) { return { error: error.message }; }
        },
        // A imagem de agora (para editar), pela sala.
        get: async (kind) => {
          const res = await api.roomAction({ type: 'image-get', which: kind });
          return fileFromBase64(res.data, res.mime, 'imagem');
        },
        remove: async (kind) => {
          try {
            await api.roomAction({ type: 'fx-image-remove', kind });
            const next = { ...roomState.style };
            delete next[kind === 'cursor' ? 'img' : 'pingImg'];
            roomState.style = next;
          } catch (error) { status(error.message, true); }
        },
      } : null,
    });
  } else fxEditor.refresh();
}

// O mouse dos outros nas Configurações (shared/here.js): em cima das abas, aparece para quem estiver em
// qualquer uma; no conteúdo, só para quem está na mesma aba.
if (typeof api.here === 'function' && window.WssHere) {
  const cards = (panel) => [...(panel?.querySelectorAll('.card') || [])];
  window.WssHere.side({
    connect: (listen) => api.here(listen),
    views: () => (api.hereOpen && !api.hereOpen() ? [] : ['config', `config/${activeTab}`]),
    place: (target) => (target.closest('main') ? `config/${activeTab}` : 'config'),
    root: () => document.querySelector('.sheet-body').getBoundingClientRect(),
    host: () => [...document.querySelectorAll('dialog[open]')].at(-1) || document.body,
    rules: [{ p: 'cartao', sel: 'main .card', key: (n) => { const panel = n.closest('section[role=tabpanel]'); return panel && `${panel.id}.${cards(panel).indexOf(n)}`; },
      find: (key) => { const [id, i] = key.split('.'); return cards(document.getElementById(id))[Number(i)]; } }],
  });
}

// App de desktop do Web Screen Share. Abre a sala do seu servidor (a mesma página do
// navegador, então ela se atualiza junto com o servidor) e acrescenta o que o navegador
// não faz sozinho:
// - um seletor próprio de tela/janela, com o som do PC no Windows;
// - uma camada transparente por cima da tela que você está transmitindo (pelo app ou
//   pelo OBS), que não pega cliques e fica de fora da captura: quando alguém aponta,
//   desenha ou reage na sua transmissão, aparece ali, na sua tela de verdade;
// - o modo desenho (Ctrl+Shift+D): você rabisca direto na sua tela, e quem assiste vê
//   o traço na transmissão, ao vivo;
// - o mouse de quem assiste aparecendo na sua tela, e o controle remoto: quem você
//   deixar mexe no seu mouse e teclado (Ctrl+Shift+X tira o controle na hora);
// - o aviso de versão nova do app (instalado: botão de atualizar; portátil: link).
// A tradução (__) antes de tudo: os módulos de shared/ usam ao carregar.
const i18n = require('./shared/i18n');
const { app, BrowserWindow, ClipboardItem, Menu, Notification, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, nativeImage, net, powerMonitor, protocol, screen, session, shell } = require('electron');
// Galeria: a sala toca os clipes e mostra os prints das pastas por wss-gallery:// (com Range,
// para avançar e voltar). Tem que ser registrado antes do app ficar pronto.
// (Os testes que carregam o main.js depois do app pronto seguem sem ele.)
// Wallpapers: a sala e os wallpapers carregam os arquivos da pasta por wss-wallpaper:// (wallpapers.js).
if (!app.isReady()) protocol.registerSchemesAsPrivileged([
  { scheme: 'wss-gallery', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
  { scheme: 'wss-wallpaper', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);
const fs = require('fs');
const path = require('path');
// Primeiro de tudo: os ganchos do Velopack (instalar, atualizar, desinstalar) rodam o app só
// para isso e saem.
const velopack = require('./velopack');
if (velopack.runVelopackHooks()) process.exit(0);
// Versão nova já preparada enquanto o app rodava (e ele caiu ou o PC desligou antes de
// trocar): troca as pastas e abre de novo, antes de carregar o resto.
if (velopack.swapAtStartup({ packaged: app.isPackaged, lock: () => app.requestSingleInstanceLock() })) process.exit(0);
const { createInput } = require('./input');
const { createSystemCursor } = require('./system-cursor');
const { createWindowAudio } = require('./window-audio');
const { createGamepads } = require('./gamepad');
const { programName, programIcon } = require('./program-name');
const { createGamepadSetup } = require('./gamepad-setup');
const gamepadModel = require('./shared/gamepad');
const controlWire = require('./shared/control-wire');
const { createNativeInputBudget } = require('./shared/native-input-budget');
const { createControlReceiver } = require('./control-receiver');
const commandBatch = require('./shared/native-command-batch');
const { installNativeRoomAssets } = require('./shared/native-room-assets');
const { pathToFileURL } = require('node:url');
const networkDiagnostics = require('./shared/network-diagnostics').createNetworkDiagnostics();
const gpuTelemetry = require('./gpu-telemetry').createGpuTelemetry();
const { createUpdates } = require('./updates');
const { createSplash } = require('./splash');
const { createTrayIcon } = require('./tray');
const { createKeyHook } = require('./keyhook');
const { createBorderlessFullscreen } = require('./borderless-fullscreen');
const { resolveCaptureDisplay, findSelectedDisplay, snapshotInputDisplay, displayMemory, findSavedDisplay } = require('./capture-display');
const { crossTarget } = require('./shared/display-cross');
const { hwndOf, windowRect, windowState, keepAbove, nativeHandle } = require('./window-rect');
const { createVirtualDisplay, RESOLUTIONS: VD_RESOLUTIONS, RATES: VD_RATES, DEFAULT_MODE: VD_DEFAULT, cleanMode: cleanVirtualMode } = require('./virtual-display');
const { normalizePreferences, startupPreferences } = require('./preferences');
const { createActivityLog } = require('./activity-log');
const { createHealthLog } = require('./health-log');
const { createSettingsPanel } = require('./settings-panel');
const panelZoom = require('./panel-zoom');
const { createShortcuts } = require('./shortcuts');
const { keyState } = require('./key-state');
const { createRoomSettings } = require('./room-settings');
const { readConfig, writeConfig } = require('./config-store');
const { normalize: normalizeStyle } = require('./shared/fx');

// Perfil e opções gráficas precisam estar definidos antes de app.ready.
if (process.env.WSS_USER_DATA) app.setPath('userData', process.env.WSS_USER_DATA);

let config = { server: null, trusted: {}, bounds: null, maximized: false, obsDisplay: null, desktop: normalizePreferences() };
const startupWarnings = [];
let configExisted = false; // já tinha config.json (o app já era usado)
loadConfig();

// ---------- idioma (Configurações › Aparência) ----------
// config.language: 'auto' (a do sistema) ou uma língua. Quem já usava o app antes dos idiomas
// fica em português; quem instala agora segue o sistema. As janelas pegam a língua pela
// preload (window.wssLang); trocar recarrega as janelas.
function systemLanguage() {
  let tags = [];
  try { tags = [...(app.getPreferredSystemLanguages ? app.getPreferredSystemLanguages() : []), app.getLocale()]; } catch { /* antes do ready */ }
  return i18n.system(tags);
}
function languageChoice() { return config.language === 'auto' || i18n.match(config.language) === config.language ? config.language : 'auto'; }
function pickLanguage() {
  if (config.language === undefined) { config.language = configExisted ? 'pt-BR' : 'auto'; saveConfig(); }
  const choice = languageChoice();
  return choice === 'auto' ? systemLanguage() : choice;
}
// WSS_LANG: a janela da instalação (native/install-splash.cs) usa a mesma língua.
function applyLanguage(lang) { i18n.use(lang); process.env.WSS_LANG = i18n.lang(); tray.refresh(); }
app.whenReady().then(() => applyLanguage(pickLanguage()));
ipcMain.on('i18n:lang', (event) => { event.returnValue = i18n.lang(); });
// Os preloads em sandbox não carregam shared/i18n.js e pedem a tradução aqui.
ipcMain.on('i18n:t', (event, key, vars) => { event.returnValue = typeof key === 'string' ? i18n.t(key, vars && typeof vars === 'object' ? vars : undefined) : ''; });
function setLanguage(value) {
  if (value !== 'auto' && i18n.match(value) !== value) return { ok: false, error: __('Idioma inválido.') };
  const previous = config.language;
  config.language = value;
  if (!saveConfig()) { config.language = previous; return { ok: false, error: __('Não foi possível salvar.') }; }
  const next = pickLanguage();
  const changed = next !== i18n.lang();
  applyLanguage(next);
  if (changed) for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.reload();
  if (changed) setImmediate(() => settingsPanel?.reload('appearance')); // depois de responder à página
  return { ok: true, choice: languageChoice(), lang: next };
}
const activePreferences = startupPreferences(config.desktop);
if (!activePreferences.hardwareAcceleration) app.disableHardwareAcceleration();
const activity = createActivityLog({ enabled: activePreferences.logging, limit: activePreferences.logLimit,
  file: path.join(app.getPath('userData'), 'activity-log.json'), version: app.getVersion() });
// safe: a mesma linha sem o que é da pessoa, para o monitoramento da administração (monitor.js).
const log = (category, message, level = 'info', direction = 'local', safe = undefined) => activity.add({ category, message, level, direction, safe });
// Vai pro disco na hora: antes de algo que já travou o app (celular, câmera), pra ficar o rastro.
const logNow = (...args) => { log(...args); activity.flush(); };
const healthLog = createHealthLog({ app, log });
for (const warning of startupWarnings) log('error', warning, 'warn');
// Vigia do processo principal (hang-watch.js): travado, o log normal não chega a ser salvo.
require('./hang-watch').watchMainThread({ file: path.join(app.getPath('userData'), 'main-hang.json'),
  previous: (since) => log('error', __('Da última vez o processo principal do app parou de responder às {time}.', { time: new Date(since).toLocaleTimeString(i18n.locale()) }), 'warn'),
  recovered: (seconds) => logNow('error', __('O processo principal ficou {seconds} s sem responder.', { seconds }), 'warn') });
if (activity.previousEndedAbruptly()) {
  const last = activity.previousSummary();
  log('error', last.savedAt ? __('Da última vez o app não foi fechado normalmente. Último registro: {time}. O log dessa sessão vai junto ao exportar.', { time: last.savedAt }) : __('Da última vez o app não foi fechado normalmente. O log dessa sessão vai junto ao exportar.'), 'warn');
}

const PAGES = path.join(__dirname, 'pages');
const ICON = path.join(PAGES, 'icon.png');
const SELF_TEST = process.argv.includes('--self-test');
// Diagnóstico no Windows: ampliar o vídeo dentro da janela, sem entrar no
// fullscreen nativo. Mantém a aceleração de hardware no seu estado normal.
const WINDOWED_FULLSCREEN_TEST = process.platform === 'win32' && activePreferences.fullscreen === 'windowed';
const BORDERLESS_FULLSCREEN = process.platform === 'win32' && activePreferences.fullscreen === 'borderless';
// A camada por cima da tela só existe onde dá pra tirá-la da captura (senão quem
// assiste veria as marcações duas vezes): Windows 10 2004 ou mais novo, e macOS.
const OVERLAY_SUPPORTED = process.platform === 'win32' || process.platform === 'darwin' || process.env.WSS_FORCE_OVERLAY === '1';
// Som do PC junto com a tela: o Chromium só sabe capturar no Windows.
const SYSTEM_AUDIO = process.platform === 'win32';
// Atalhos globais (Configurações › Atalhos): cada um dá para trocar; ficam em config.shortcuts
// como "Ctrl+Shift+KeyD" (shared/keys.js), null desligado. Os da voz começam sem tecla.
const Keys = require('./shared/keys');
const GLOBAL_KEYS = {
  draw: { def: 'Ctrl+Shift+KeyD', get label() { return __('Alternar desenho na tela'); } },
  revoke: { def: 'Ctrl+Shift+KeyX', get label() { return __('Revogar controle remoto'); } },
  mic: { def: null, get label() { return __('Ligar ou desligar o microfone'); } },
  deafen: { def: null, get label() { return __('Silenciar a voz'); } },
  clipAll: { def: null, get label() { return __('Salvar todos os clipes'); } },
  clipOwn: { def: null, get label() { return __('Salvar o clipe da minha tela'); } },
};
function globalBinding(id) {
  const saved = config.shortcuts && Object.hasOwn(config.shortcuts, id) ? config.shortcuts[id] : GLOBAL_KEYS[id].def;
  return saved && Keys.globalSafe(saved) ? saved : null;
}
const globalKeyText = (binding) => (binding ? Keys.text(binding).replace(/^Ctrl\b/, process.platform === 'darwin' ? '⌘' : 'Ctrl') : '');
const globalShortcut_ = (id) => ({ binding: globalBinding(id), def: GLOBAL_KEYS[id].def, editable: true,
  accelerator: Keys.accelerator(globalBinding(id)), keys: globalKeyText(globalBinding(id)) });
// pointerLock: o mouse por movimento do controle remoto prende o mouse na transmissão.
const PERMISSIONS = new Set(['media', 'display-capture', 'fullscreen', 'clipboard-sanitized-write', 'notifications', 'pointerLock']);

let mainWindow = null;
let borderlessFullscreen = null;
let overlay = null;
let overlayOwner = null; // de quem é a camada aberta: 'share' (tela escolhida no app) ou 'obs'
let obsWanted = false; // a sua transmissão do OBS está no ar (com você na sala pelo app)
let drawMode = false; // você está rabiscando a sua tela (a camada pega o mouse)
let identity = { hue: 200, color: null, style: null }; // a sua cor (color: #rrggbb) e o seu estilo (pincel) na sala
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
let input; // mouse e teclado de verdade (criado na primeira vez que alguém controla)
const gamepads = createGamepads({ directory: path.join(app.getPath('userData'), 'gamepad'), onFeedback(value) {
  const session = controlSessions.get(value.id);
  if (controller && ((overlay && !overlay.isDestroyed()) || obsLocal.active()) && controlPeople.get(value.id)?.gamepad && session && !nativeInputBudget.blocked(value.id)) {
    toPage('desktop:gamepad-feedback', { from: value.id, session, strong: value.strong, weak: value.weak, duration: value.duration });
    commandReceiver.event('feedback',{from:value.id,session,strong:value.strong,weak:value.weak,duration:value.duration});
  }
} });
const gamepadSetup = createGamepadSetup({ directory: path.join(app.getPath('userData'), 'gamepad') });
let controlPeople = new Map();
let controlSessions = new Map();
const controlPulses = new Map();
const nativeInputBudget = createNativeInputBudget({ onBlock(id, session) {
  resetPeerInput(id);
  controlPulses.delete(id);
  toPage('desktop:control-blocked', { from: id, session });
  commandReceiver.event('blocked',{from:id,session});
  log('control', __('Concessão de controle bloqueada por excesso de comandos.'), 'warn');
} });
const gamepadReceivers = new Map();
let controller = null; // quem está controlando agora: { name }
// Um mouse só: enquanto alguém com o mouse liberado está no modo controle (o 🎮 ligado em
// cima da sua transmissão), o seu mouse some da captura (fica transparente no Windows) e
// a camada, que fica fora da captura, desenha um no lugar só pra você. Quem controla vê o
// mouse dele com o formato do seu (seta, texto, mãozinha...).
let systemCursor; // undefined até a primeira vez; null fora do Windows
const controlModes = new Set(); // quem está no modo controle agora (ids da sala)
const controlLooks = new Map(); // quem controla -> o mouse do perfil dela (vira o seu na camada)
let lastMouseFrom = null; // quem mexeu no mouse por último
let remoteCursorTimer = null;
let localCursorDrawn = ''; // o que a camada está desenhando agora ('' = nada)
let lastCursorShape = null;
const REMOTE_CURSOR_MS = 16;
const commandReceiver=createControlReceiver({getServer:()=>config.server,getMain:()=>mainWindow?.webContents,
  allowed:(peer,grant)=>controlSessions.get(peer)===grant&&controlPeople.has(peer)&&!nativeInputBudget.blocked(peer),
  fault:value=>nativeInputBudget.block(value.from,value.session)});
let picker = null; // seletor de tela aberto: { win, finish }
const windowAudio = createWindowAudio({
  send: (pcm) => toPage('desktop:window-audio-pcm', pcm),
  log: (message) => log('error', message, 'warn'),
});
// O som de tudo o que sai do app, para o wallpaper que reage ao som (só enquanto ele pede).
const appAudio = createWindowAudio({
  send: (pcm) => toPage('desktop:app-audio-pcm', pcm),
  log: (message) => log('error', __('Som do app para o wallpaper: {message}', { message }), 'warn'),
});
let keyHook; // gancho de teclado (Windows): undefined até a primeira vez, null se não tem
let keysWanted = false; // você está controlando alguém, com o mouse em cima da transmissão
const updates = createUpdates({
  getWindow: () => mainWindow,
  send: (state) => toPage('desktop:update', state),
  icon: ICON,
  getAuto: () => autoUpdateOn(),
});
// Fechar minimiza na bandeja (Configurações > Aplicativo): ligado se nunca mexeram. Só no
// Windows (no Linux, sem bandeja garantida, a janela sumiria). WSS_TRAY=1: testes.
const TRAY_SUPPORTED = process.platform === 'win32' || process.env.WSS_TRAY === '1';
function closeToTrayOn() { return TRAY_SUPPORTED && config.closeToTray !== false; }
let quitting = false; // Sair de verdade (menu da bandeja, atualização, fim do Windows)
app.on('before-quit', () => { quitting = true; });
const tray = createTrayIcon({
  icon: ICON,
  onOpen: () => showMainWindow(),
  onQuit: () => { quitting = true; app.quit(); },
});
function showMainWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}
function setCloseToTray(value) {
  const previous = config.closeToTray;
  config.closeToTray = value === true;
  if (!saveConfig()) { config.closeToTray = previous; return { ok: false, on: closeToTrayOn(), error: __('Não foi possível salvar.') }; }
  if (closeToTrayOn()) tray.show(); else tray.hide();
  return { ok: true, on: closeToTrayOn() };
}
// Tamanho da interface (Configurações › Aparência; Ctrl + e Ctrl - também mudam e guardam).
function interfaceZoom() { const z = Number(config.zoom); return Number.isFinite(z) && z >= 0.5 && z <= 2.5 ? z : 1; }
function applyZoom() { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setZoomFactor(interfaceZoom()); }
// O tamanho das Configurações e dos outros popups do app: automático (cresce com a tela) ou um fixo.
function panelZoomChoice() { return panelZoom.validChoice(config.panelZoom) ? config.panelZoom : 'auto'; }
function panelZoomNow() {
  if (!mainWindow || mainWindow.isDestroyed()) return 1;
  return panelZoom.panelZoom({ choice: panelZoomChoice(), room: interfaceZoom(), window: mainWindow.getContentSize(), display: screen.getDisplayMatching(mainWindow.getBounds()).size });
}
// Ctrl +, Ctrl - e Ctrl 0 com as Configurações abertas.
function stepPanelZoom(direction) {
  setAppOption({ key: 'panelZoom', value: direction ? panelZoom.stepZoom(panelZoomNow(), direction) : 'auto' });
  settingsPanel?.appOptionsChanged(appOptionsState());
}
// Abrir com o Windows e começar na bandeja (Configurações › Aplicativo). O Windows abre o app
// com --hidden quando "começar na bandeja" está ligado.
const LOGIN_SUPPORTED = process.platform === 'win32' || process.platform === 'darwin';
const loginArgs = () => (config.startHidden === true ? ['--hidden'] : []);
function openAtLoginOn() {
  if (!LOGIN_SUPPORTED) return false;
  try { return app.getLoginItemSettings({ path: process.execPath, args: loginArgs() }).openAtLogin; } catch { return false; }
}
function appOptionsState() {
  return { zoom: interfaceZoom(), panelZoom: panelZoomChoice(), login: LOGIN_SUPPORTED ? { on: openAtLoginOn(), hidden: config.startHidden === true } : null };
}
function setAppOption(value) {
  const key = value?.key;
  const previous = { ...config };
  const loginBefore = openAtLoginOn();
  if (key === 'zoom') {
    const zoom = Number(value.value);
    if (!Number.isFinite(zoom) || zoom < 0.5 || zoom > 2.5) throw new Error(__('Tamanho inválido.'));
    config.zoom = Math.round(zoom * 100) / 100;
  } else if (key === 'panelZoom') {
    if (!panelZoom.validChoice(value.value)) throw new Error(__('Tamanho inválido.'));
    config.panelZoom = value.value;
  } else if (key === 'startHidden' && typeof value.value === 'boolean') {
    config.startHidden = value.value;
  } else if (key === 'openAtLogin' && typeof value.value === 'boolean') {
    if (!LOGIN_SUPPORTED) throw new Error(__('Disponível no Windows.'));
  } else throw new Error(__('Opção inválida.'));
  if (!saveConfig()) { config = previous; throw new Error(__('Não foi possível salvar.')); }
  if (key === 'zoom') applyZoom();
  if ((key === 'zoom' || key === 'panelZoom') && settingsPanel?.isOpen()) settingsPanel.layout();
  if (key === 'openAtLogin' || key === 'startHidden') {
    // A entrada antiga (com ou sem --hidden) sai antes de a nova entrar.
    const on = key === 'openAtLogin' ? value.value : loginBefore;
    if (LOGIN_SUPPORTED) {
      for (const args of [[], ['--hidden']]) app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args });
      if (on) app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: loginArgs() });
    }
  }
  return appOptionsState();
}
// Aberto pelo Windows com "começar na bandeja": a janela fica escondida (ou minimizada, sem bandeja).
const START_HIDDEN = process.argv.includes('--hidden');

// Atualizações automáticas (Configurações > Aplicativo): ligadas se nunca mexeram.
function autoUpdateOn() { return config.autoUpdate !== false; }
function setAutoUpdate(value) {
  const previous = config.autoUpdate;
  config.autoUpdate = value === true;
  if (!saveConfig()) { config.autoUpdate = previous; return { ok: false, auto: autoUpdateOn(), error: __('Não foi possível salvar.') }; }
  updates.autoChanged();
  return { ok: true, auto: autoUpdateOn() };
}
const UPDATE_MESSAGES = {
  off: () => __('Atualização automática indisponível ao rodar pelo código-fonte.'),
  available: (r) => __('Versão {version} disponível.', { version: r.version }),
  ready: (r) => __('A versão {version} está pronta. Reinicie para aplicar.', { version: r.version }),
  busy: (r) => __('Baixando a versão {version}…', { version: r.version }),
  current: (r) => __('O app está atualizado: versão {current}.', { current: r.current }),
  error: () => __('Não foi possível verificar atualizações.'),
};
let lastSources = new Map(); // id -> fonte do desktopCapturer mostrada no seletor
let picked = null; // última escolha do seletor: { kind, displayId }
let shareWanted = false;
let serverLoadFailed = false; // a última tentativa de abrir o servidor falhou
let diagnosticOrigin = null;
let pendingDiagnosticFault = null;
ipcMain.handle('desktop:diagnostic-fault', (event, enabled) => {
  if (!fromServer(event)) return null;
  if (enabled !== true || diagnosticOrigin !== config.server) pendingDiagnosticFault = null;
  diagnosticOrigin = enabled === true ? config.server : null;
  const result = pendingDiagnosticFault;
  pendingDiagnosticFault = null;
  return result;
});
let failure = null; // { message, timer }: aviso de falha esperando a página de erro carregar
const declined = new Set(); // certificados recusados nesta sessão
let pendingPreferences = { ...activePreferences };
let settingsPanel;
let changelogPanel;
// Novidades: a versão de antes (a última cujas novidades a pessoa viu), quando o app acabou
// de atualizar; null quando não tem o que mostrar. A tela abre ao entrar na sala.
let changelogFrom = null;
let changelogCache = null;
const changelogVersions = () => (changelogCache ||= require('./changelog').read({ packaged: app.isPackaged, resourcesPath: process.resourcesPath }));
function changelogData(mode) {
  const lib = require('./changelog');
  const all = lib.translated(changelogVersions(), i18n.lang());
  const current = app.getVersion();
  const versions = mode === 'all' ? all.filter((v) => lib.compare(v.version, current) <= 0) : lib.between(all, changelogFrom, current);
  return { mode, current, from: mode === 'all' ? null : changelogFrom, versions, total: lib.count(versions), allCount: all.filter((v) => lib.compare(v.version, current) <= 0).length };
}
// Na primeira abertura depois de atualizar (o app já vem do instalador com a versão nova).
function prepareChangelog() {
  const lib = require('./changelog');
  const current = app.getVersion();
  const before = process.env.WSS_CHANGELOG_FROM || config.changelogSeen || config.lastVersion || null; // WSS_CHANGELOG_FROM: testes
  // Instalação nova (nada antes) ou voltou de versão: só marca como visto.
  if (!before || lib.compare(before, current) >= 0) {
    if (config.changelogSeen !== current) { config.changelogSeen = current; saveConfig(); }
    return;
  }
  changelogFrom = before;
}
// Entrou na sala (a página mostra a sala: #app visível): abre as novidades uma vez. Com o app
// escondido na bandeja (aberto pelo Windows), espera a janela aparecer.
let changelogWatch = null;
function watchRoomForChangelog(webContents) {
  clearInterval(changelogWatch);
  if (!changelogFrom || !isServerUrl(webContents.getURL())) return;
  changelogWatch = setInterval(async () => {
    if (!changelogFrom || webContents.isDestroyed()) { clearInterval(changelogWatch); return; }
    const win = BrowserWindow.fromWebContents(webContents);
    if (!win || !win.isVisible() || win.isMinimized()) return;
    const inRoom = await webContents.executeJavaScript('(() => { const a = document.getElementById("app"); return Boolean(a && !a.hidden); })()').catch(() => false);
    if (!inRoom || !changelogFrom || settingsPanel?.isOpen?.()) return;
    clearInterval(changelogWatch);
    changelogPanel?.open('update');
  }, 1500);
}
let roomSettings;

// ---------- configuração ----------

function configFile() { return path.join(app.getPath('userData'), 'config.json'); }

function loadConfig() {
  const saved = readConfig(configFile(), (message) => startupWarnings.push(message));
  configExisted = Object.keys(saved).length > 0;
  config = { ...config, ...saved };
  if (!config.trusted || typeof config.trusted !== 'object') config.trusted = {};
  config.desktop = normalizePreferences(config.desktop);
  if (config.pendingServer) { config.server = config.pendingServer; delete config.pendingServer; }
  if (process.env.WSS_SERVER) config.server = normalizeServer(process.env.WSS_SERVER);
}

function saveConfig() {
  try {
    writeConfig(configFile(), config);
    return true;
  } catch (err) {
    console.error('Não foi possível salvar a configuração:', err.message);
    return false;
  }
}

// "nas.tail1234.ts.net:3100" -> "https://nas.tail1234.ts.net:3100"
// http:// só na rede local (localhost, IPs privados, Tailscale, .local): pela internet, sem
// HTTPS, qualquer um no caminho troca a página da sala, que tem acesso ao PC pelo app.
const LOCAL_HOST = /^(localhost|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])(\.\d+){2}|\[::1\]|[^.]+\.local|.+\.ts\.net)$/i;
function plainHttpOutside(origin) {
  try { const url = new URL(origin); return url.protocol === 'http:' && !LOCAL_HOST.test(url.hostname); } catch { return false; }
}
function normalizeServer(raw) {
  let text = String(raw || '').trim();
  if (!text) return null;
  if (!/^[a-z]+:\/\//i.test(text)) text = `https://${text}`;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

// O CSS do tema da sala (THEMES.md): as páginas do app seguem ele inteiro. null: não deu
// para ler (a sala não abriu ou demorou).
async function readRoomTheme() {
  const wc = mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents : null;
  if (!wc || !isServerUrl(wc.getURL())) return null;
  const read = wc.executeJavaScript("window.WssTheme ? window.WssTheme.get() : ''", true).catch(() => null);
  const css = await Promise.race([read, new Promise((resolve) => setTimeout(() => resolve(null), 800))]);
  return typeof css === 'string' ? css.slice(0, 600000) : null;
}
async function roomThemeCss() { return (await readRoomTheme()) ?? ''; }
const roomThemeBase = () => (config.server ? `${config.server}/` : '');

// O tema guardado no disco: a janela de início e a tela do servidor abrem antes da sala, então
// usam o da última vez. Atualiza quando a sala carrega e quando o tema muda nas Configurações.
const themeCacheFile = () => path.join(app.getPath('userData'), 'theme.json');
let themeCache;
function cachedTheme() {
  if (themeCache === undefined) {
    try {
      const value = JSON.parse(fs.readFileSync(themeCacheFile(), 'utf8'));
      themeCache = value && typeof value.css === 'string' && value.css && typeof value.base === 'string'
        ? { css: value.css.slice(0, 600000), base: value.base } : null;
    } catch {
      themeCache = null;
    }
  }
  return themeCache;
}
async function rememberTheme() {
  const css = await readRoomTheme();
  if (css === null) return;
  const next = css ? { css, base: roomThemeBase() } : null;
  const current = cachedTheme();
  if ((current?.css || '') === (next?.css || '') && (current?.base || '') === (next?.base || '')) return;
  themeCache = next;
  try {
    if (next) await fs.promises.writeFile(themeCacheFile(), JSON.stringify(next));
    else await fs.promises.rm(themeCacheFile(), { force: true });
  } catch { /* fica para a próxima */ }
}
// As páginas do servidor que a sala abre numa janela própria: o editor de cenas, a Galeria e a
// administração.
const APP_WINDOWS = { '/scene-editor.html': 'scene', '/gallery.html': 'gallery', '/admin': 'admin' };
const APP_WINDOW_SIZES = { scene: [900, 560], gallery: [720, 480], admin: [560, 480] };
function appWindowOf(url) {
  if (!isServerUrl(url)) return null;
  try { return APP_WINDOWS[new URL(url).pathname] || null; } catch { return null; }
}
function appWindowOptions(kind) {
  const [minWidth, minHeight] = APP_WINDOW_SIZES[kind];
  return {
    title: kind === 'admin' ? __('Administração') : kind === 'gallery' ? __('Galeria') : __('Cenas'),
    icon: ICON,
    minWidth,
    minHeight,
    ...(kind === 'admin' ? { width: 1180, height: 860 } : {}),
    backgroundColor: '#0f121c',
    autoHideMenuBar: true,
    // Sem a ponte da sala: a página usa a da janela principal (window.opener), e a administração
    // não usa nenhuma.
    webPreferences: {
      preload: path.join(__dirname, kind === 'admin' ? 'admin-window-preload.js' : 'scene-window-preload.js'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
    },
  };
}
// As janelas próprias abertas (uma de cada) e o meio da tela da sala, para a que abriria fora
// de todas as telas: o lugar salvo de quando estava minimizada, ou de um monitor que saiu.
const appWindows = new Map();
function centerOnRoom(win) {
  const area = screen.getDisplayMatching(mainWindow && !mainWindow.isDestroyed() ? mainWindow.getBounds() : win.getBounds()).workArea;
  const { width, height } = win.getBounds();
  const w = Math.min(width, area.width);
  const h = Math.min(height, area.height);
  win.setBounds({ x: Math.round(area.x + (area.width - w) / 2), y: Math.round(area.y + (area.height - h) / 2), width: w, height: h });
}
function isServerUrl(url) {
  if (!config.server || !url) return false;
  try {
    return new URL(url).origin === config.server;
  } catch {
    return false;
  }
}

// Mensagens só valem vindas da página do servidor aberta na janela principal.
const fromServer = (event) => Boolean(mainWindow) && event.sender === mainWindow.webContents
  && isServerUrl(event.senderFrame ? event.senderFrame.url : mainWindow.webContents.getURL());
const fromSetup = (event) => Boolean(mainWindow) && event.sender === mainWindow.webContents
  && mainWindow.webContents.getURL().startsWith('file:');

// ---------- janela principal ----------

function visibleBounds(bounds) {
  if (!bounds) return null;
  const fits = screen.getAllDisplays().some(({ workArea: a }) =>
    bounds.x < a.x + a.width - 80 && bounds.x + bounds.width > a.x + 80 && bounds.y >= a.y - 10 && bounds.y < a.y + a.height - 80);
  return fits ? bounds : null;
}

function showSetup(error, { waiting = false } = {}) {
  mainWindow.loadFile(path.join(PAGES, 'setup.html'), { query: { server: config.server || '', error: error || '', wait: waiting ? '1' : '' } });
}

function showFailure() {
  if (!failure || !mainWindow) return;
  const { message, waiting } = failure;
  failure = null;
  showSetup(message, { waiting });
  if (waiting) waitForServer();
}

// Falhas de rede que passam sozinhas: o Tailscale ainda conectando quando o app abre com o
// Windows, o Wi-Fi voltando, o servidor reiniciando. Com elas, o app testa o servidor de
// tempos em tempos, cada vez com mais calma, e abre a sala quando ele responder (também
// escondido na bandeja). Digitar outro endereço na tela para as tentativas.
const PASSING_ERRORS = new Set([-7, -15, -21, -100, -101, -102, -104, -105, -106, -109, -118, -130, -137, -324]);
const WAIT_STEPS = [2000, 3000, 5000, 8000, 10000, 15000];
let serverWait = null; // { server, timer }
let waitAttempt = 0; // volta a zero quando a sala abre
function stopServerWait() {
  if (serverWait) clearTimeout(serverWait.timer);
  serverWait = null;
}
// Responder já basta: até um certificado que o app ainda vai perguntar (o aviso vem ao abrir).
async function serverAnswers(server) {
  try {
    await net.fetch(`${server}/`, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(8000) });
    return true;
  } catch (err) {
    return /ERR_CERT|ERR_SSL|ERR_BAD_SSL/.test(String(err && err.message));
  }
}
function waitForServer() {
  stopServerWait();
  if (!config.server) return;
  const wait = { server: config.server, timer: null };
  serverWait = wait;
  const step = () => {
    const delay = WAIT_STEPS[Math.min(waitAttempt, WAIT_STEPS.length - 1)];
    waitAttempt += 1;
    wait.timer = setTimeout(async () => {
      if (serverWait !== wait) return;
      const up = await serverAnswers(wait.server);
      if (serverWait !== wait) return;
      if (!up) { step(); return; }
      serverWait = null;
      if (config.server !== wait.server) return;
      log('connection', __('O servidor respondeu: abrindo a sala.'));
      openServer();
    }, delay);
  };
  step();
}

function openServer() {
  stopServerWait();
  serverLoadFailed = false;
  if (failure) clearTimeout(failure.timer);
  failure = null;
  if (!config.server) showSetup();
  else mainWindow.loadURL(`${config.server}/`);
}

// Corretor ortográfico (Configurações › Aparência › Chat): desligado até a sala pedir. As línguas:
// a do app e o inglês, das que o Chromium tem dicionário (japonês e chinês não têm).
const SPELL_LANGS = { 'pt-BR': 'pt-BR', en: 'en-US', es: 'es', fr: 'fr', de: 'de', it: 'it', ru: 'ru' };
function setSpelling(on) {
  const ses = session.defaultSession;
  try {
    if (on && process.platform !== 'darwin') { // no macOS a língua é a do sistema
      const known = ses.availableSpellCheckerLanguages || [];
      ses.setSpellCheckerLanguages([...new Set([SPELL_LANGS[i18n.lang()], 'en-US'])].filter((l) => known.includes(l)));
    }
    ses.setSpellCheckerEnabled(on);
    return ses.isSpellCheckerEnabled() === on;
  } catch (err) { log('system', __('Corretor ortográfico: {error}', { error: err.message }), 'warn'); return false; }
}
ipcMain.handle('desktop:spelling', (event, value) => {
  if (!fromServer(event)) return false;
  if (typeof value?.on === 'boolean') return setSpelling(value.on);
  if (typeof value?.learn === 'string' && value.learn && value.learn.length <= 80) return session.defaultSession.addWordToSpellCheckerDictionary(value.learn);
  return false;
});

function createMainWindow() {
  const bounds = visibleBounds(config.bounds) || { width: 1280, height: 800 };
  mainWindow = new BrowserWindow({
    ...bounds,
    minWidth: 420,
    minHeight: 480,
    show: false,
    title: 'Web Screen Share',
    icon: ICON,
    backgroundColor: '#07080d',
    autoHideMenuBar: true,
    frame: !BORDERLESS_FULLSCREEN,
    thickFrame: !BORDERLESS_FULLSCREEN,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true, // quem liga e desliga é a opção da sala (setSpelling), na sessão
      // Transmissão e voz continuam firmes com a janela minimizada ou atrás de outras.
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
      disableHtmlFullscreenWindowResize: WINDOWED_FULLSCREEN_TEST || BORDERLESS_FULLSCREEN,
      additionalArguments: BORDERLESS_FULLSCREEN ? ['--wss-borderless-window'] : [],
    },
  });
  // maximize() também mostra a janela. Aberta escondida pelo Windows, ela só maximiza quando
  // aparecer de verdade: pela bandeja, ou ao sair da barra de tarefas.
  if (config.maximized && !START_HIDDEN) mainWindow.maximize();
  else if (config.maximized) {
    const go = () => { if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMaximized()) mainWindow.maximize(); };
    mainWindow.once(closeToTrayOn() ? 'show' : 'restore', go);
  }
  mainWindow.once('ready-to-show', () => {
    if (!SELF_TEST) {
      if (START_HIDDEN && closeToTrayOn()) return;
      // Direto para a barra de tarefas, sem aparecer antes na tela.
      if (START_HIDDEN) { mainWindow.minimize(); return; }
      mainWindow.show();
      if (process.argv.includes('--settings')) openSettings();
    }
  });

  const { webContents } = mainWindow;
  setSpelling(false);
  // Botão direito numa palavra errada: a sala mostra as sugestões no menu dela.
  webContents.on('context-menu', (_event, params) => {
    if (!params.isEditable || !params.misspelledWord) return;
    toPage('desktop:spelling', { x: params.x, y: params.y, word: params.misspelledWord, suggestions: (params.dictionarySuggestions || []).slice(0, 5) });
  });
  if (BORDERLESS_FULLSCREEN) {
    borderlessFullscreen = createBorderlessFullscreen(mainWindow, screen,
      (state) => { toPage('desktop:window-state', state); settingsPanel?.layout(); log('system', state.fullscreen ? __('Tela cheia sem bordas ativada.') : __('Janela restaurada.')); });
    mainWindow.on('enter-html-full-screen', () => borderlessFullscreen.set('html', true));
    mainWindow.on('leave-html-full-screen', () => borderlessFullscreen.set('html', false));
    mainWindow.on('focus', () => borderlessFullscreen.focus(true));
    mainWindow.on('blur', () => borderlessFullscreen.focus(false));
    mainWindow.on('maximize', () => borderlessFullscreen.publish());
    mainWindow.on('unmaximize', () => borderlessFullscreen.publish());
  }
  // Links (do chat, do README...) abrem no navegador; nada sai do servidor aqui dentro. As
  // exceções são o editor de cenas, a Galeria e a administração, que abrem numa janela própria.
  webContents.setWindowOpenHandler(({ url }) => {
    const kind = appWindowOf(url);
    // A Galeria pronta de antemão (?fundo=1): abre escondida e aparece na hora quando pedirem.
    const hidden = kind === 'gallery' && /[?&]fundo=1(?:&|$)/.test(url);
    // A administração já aberta: vem para a frente.
    const opened = kind === 'admin' && appWindows.get(kind);
    if (opened && !opened.isDestroyed()) {
      if (opened.isMinimized()) opened.restore();
      opened.show();
      opened.focus();
      return { action: 'deny' };
    }
    if (kind) return { action: 'allow', overrideBrowserWindowOptions: { ...appWindowOptions(kind), ...(hidden ? { show: false } : {}) } };
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  webContents.on('did-create-window', (win, { url }) => {
    const kind = appWindowOf(url);
    if (!kind) { win.destroy(); return; }
    win.setMenu(null);
    appWindows.set(kind, win);
    win.on('closed', () => { if (appWindows.get(kind) === win) appWindows.delete(kind); });
    // Fechar a Galeria só esconde: abre de novo na hora, já com a lista. A página para o que
    // estava tocando. Sai de verdade quando a sala recarrega ou o app fecha.
    if (kind === 'gallery') {
      win.on('close', (event) => {
        if (quitting || !mainWindow || mainWindow.isDestroyed()) return;
        event.preventDefault();
        if (win.isFullScreen()) win.setFullScreen(false);
        win.hide();
        win.webContents.executeJavaScript('window.wssGalleryHidden && window.wssGalleryHidden()').catch(() => {});
      });
    }
    if (kind === 'admin' || !visibleBounds(win.getBounds())) centerOnRoom(win);
    win.webContents.setWindowOpenHandler(({ url: link }) => {
      if (/^https?:/i.test(link) && !isServerUrl(link)) shell.openExternal(link);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (event, link) => { if (appWindowOf(link) !== kind) event.preventDefault(); });
  });
  webContents.on('will-navigate', (event, url) => {
    if (isServerUrl(url)) return;
    event.preventDefault();
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
  });
  webContents.on('did-start-navigation', (details) => {
    if (!details.isMainFrame || details.isSameDocument) return;
    gameCapture.stop();obsLocal.stop();mobileLocal.close();cameraRelay.stop();
    gamePage = false; nativeFallback = null;
    // A Galeria escondida é da página que está saindo.
    const galleryWin = appWindows.get('gallery');
    if (galleryWin && !galleryWin.isDestroyed()) galleryWin.destroy();
    // Trocou de servidor: a administração aberta era do outro.
    const adminWin = appWindows.get('admin');
    if (adminWin && !adminWin.isDestroyed() && !isServerUrl(adminWin.webContents.getURL())) adminWin.destroy();
    lastInputBatch.delete(webContents);
    updates.pageGone();
    roomSettings?.cancel();
    windowAudio.stop();
    shareWanted = false;
    obsWanted = false;
    closeOverlay();
    if (borderlessFullscreen) borderlessFullscreen.exit();
    setKeyCapture(false); // a sala vai recarregar: o teclado volta a ser seu
  });
  webContents.on('render-process-gone', () => { gameCapture.stop();obsLocal.stop();mobileLocal.close();cameraRelay.stop(); setKeyCapture(false); setController(null); });
  webContents.on('did-fail-load', (event, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || !isServerUrl(url)) return; // -3: carregamento interrompido
    serverLoadFailed = true;
    log('error', __('Falha ao carregar o servidor: {description} ({code}).', { description, code }), 'error');
    // Trocar de página enquanto o Chromium ainda monta a página de erro deixa a janela
    // sem desenhar: espera ela terminar de carregar (ou um tempo, se não vier).
    if (failure) clearTimeout(failure.timer);
    const waiting = PASSING_ERRORS.has(code);
    failure = {
      message: waiting ? __('Não foi possível abrir {server}: {description}.', { server: config.server, description }) : __('Não foi possível abrir {server}: {description}. Verifique se o servidor está ligado e acessível deste PC.', { server: config.server, description }),
      waiting,
      timer: setTimeout(showFailure, 1500),
    };
  });
  webContents.on('did-finish-load', async () => {
    if (interfaceZoom() !== 1 || webContents.getZoomFactor() !== 1) webContents.setZoomFactor(interfaceZoom());
    await webContents.insertCSS(fs.readFileSync(path.join(PAGES, 'window.css'), 'utf8'));
    if (borderlessFullscreen) borderlessFullscreen.publish();
    publishOverlayState();
    publishVisualMode();
    publishShortcutState(true);
    log('connection', isServerUrl(webContents.getURL()) ? __('Página da sala carregada.') : __('Tela de configuração carregada.'));
    watchRoomForChangelog(webContents);
    // Um tema que vem com o app se atualiza sozinho ao carregar: lê depois disso.
    if (isServerUrl(webContents.getURL())) setTimeout(() => rememberTheme().catch(() => {}), 2500);
    if (SELF_TEST) {
      // Instalado pelo Velopack: o módulo dele tem que carregar (senão o app não se atualiza).
      const updater = process.platform === 'win32' ? velopack.selfTest({ version: app.getVersion() }) : 'skip';
      if (updater !== 'ok' && updater !== 'skip') {
        console.log(`SELF-TEST FAIL: Velopack: ${updater}`);
        app.exit(5);
        return;
      }
      const keys = await selfTestKeys();
      console.log(`SELF-TEST ${keys === 'ok' ? 'OK' : `TECLADO: ${keys}`}: ${webContents.getURL().split('?')[0]}`); // i18n-ok
      // 3: o gancho de teclado nem instala (erro de verdade); 4: instalou, mas a tecla de
      // teste não chegou (pode ser a máquina do teste, que não deixa simular tecla).
      app.exit(keys === 'ok' ? 0 : keys === 'no-hook' ? 3 : 4);
      return;
    }
    if (failure) {
      clearTimeout(failure.timer);
      setTimeout(showFailure, 50);
      return;
    }
    if (serverLoadFailed || !isServerUrl(webContents.getURL())) return;
    const ok = await webContents.executeJavaScript('Boolean(document.getElementById("login-form") && document.getElementById("grid"))').catch(() => false);
    if (!ok) showSetup(__('Esse endereço abriu, mas não é um servidor do Web Screen Share.'));
    else waitAttempt = 0;
  });
  webContents.on('render-process-gone', (event, details) => {
    if (diagnosticOrigin === config.server && ['crashed','oom','abnormal-exit'].includes(details.reason))
      pendingDiagnosticFault = { code:'renderer_crash', at:Date.now(), detail:`Motivo: ${details.reason}, código ${details.exitCode}.` }; // i18n-ok
    shareWanted = false;
    log('error', __('Processo da interface encerrado: {reason}, código {exitCode}.', { reason: details.reason, exitCode: details.exitCode }), 'error');
    healthLog.now(__('Logo depois da queda da interface'));
    if (borderlessFullscreen) borderlessFullscreen.exit();
    obsWanted = false;
    closeOverlay();
    if (details.reason !== 'clean-exit') openServer();
  });
  webContents.on('before-input-event', (event, input) => handleShortcut(event, input));
  mainWindow.on('unresponsive', () => {
    if (diagnosticOrigin === config.server && isServerUrl(webContents.getURL()))
      pendingDiagnosticFault = { code:'interface_stalled', at:Date.now(), detail:'O Electron avisou que a janela parou de responder.' }; // i18n-ok
    log('error', __('A interface deixou de responder.'), 'warn');
    healthLog.now(__('Com a interface sem responder'));
  });
  mainWindow.on('responsive', () => log('system', __('A interface voltou a responder.')));
  webContents.on('console-message', (event) => {
    if (event.level === 'warning' || event.level === 'error') {
      log('error', event.message || __('Aviso da interface.'), event.level === 'error' ? 'error' : 'warn');
    }
  });

  mainWindow.on('focus', () => mainWindow.flashFrame(false));
  // Na bandeja: a sala para de receber as transmissões (continua "assistindo") e volta ao abrir.
  mainWindow.on('hide', () => toPage('desktop:background', mobileLocal.clients() === 0));
  mainWindow.on('show', () => toPage('desktop:background', false));
  // A janela à vista (nem na bandeja nem minimizada): o wallpaper pausa fora dela. Com o
  // backgroundThrottling desligado, a página não fica "hidden" sozinha.
  const sendShown = () => toPage('desktop:window-shown', windowShown());
  for (const name of ['hide', 'show', 'minimize', 'restore']) mainWindow.on(name, sendShown);
  // O Windows desligando ou saindo da conta: fecha de verdade (esconder travaria o desligar).
  mainWindow.on('query-session-end', () => { quitting = true; });
  mainWindow.on('session-end', () => { quitting = true; });
  mainWindow.on('close', (event) => {
    // Fechar minimiza na bandeja: só esconde (a voz continua). Sair é pelo menu da bandeja.
    if (!quitting && closeToTrayOn() && tray.show()) {
      event.preventDefault();
      mainWindow.hide();
      return;
    }
    const restore = borderlessFullscreen && borderlessFullscreen.restoreState;
    config.maximized = restore ? restore.maximized : mainWindow.isMaximized();
    if (restore) config.bounds = restore.bounds;
    else if (!config.maximized && !mainWindow.isMinimized()) config.bounds = mainWindow.getBounds();
    saveConfig();
  });
  mainWindow.on('closed', () => {
    gameCapture.stop();obsLocal.stop();mobileLocal.close();cameraRelay.stop();
    if (settingsPanel) settingsPanel.close();
    mainWindow = null;
    borderlessFullscreen = null;
    closeOverlay();
    app.quit();
  });
  openServer();
}

// Sem menu (a tecla Alt é do "apontar/desenhar" na sala), os atalhos do navegador vêm daqui.
function handleShortcut(event, input) {
  if (input.type !== 'keyDown') return;
  const key = input.key.toLowerCase();
  const ctrl = input.control || input.meta;
  const { webContents } = mainWindow;
  let handled = true;
  if (key === 'f5' || (ctrl && !input.shift && key === 'r')) webContents.reload();
  else if (ctrl && input.shift && key === 'r') webContents.reloadIgnoringCache();
  else if (key === 'f11') {
    if (borderlessFullscreen) {
      if (borderlessFullscreen.active) exitBorderlessFullscreen();
      else borderlessFullscreen.set('window', true);
    } else if (WINDOWED_FULLSCREEN_TEST) {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else mainWindow.setFullScreen(!mainWindow.isFullScreen());
  }
  else if (key === 'escape' && settingsPanel?.isOpen()) settingsPanel.close();
  else if (key === 'escape' && borderlessFullscreen && borderlessFullscreen.active) exitBorderlessFullscreen();
  else if (ctrl && (key === ',' || input.code === 'Comma')) openSettings();
  else if (key === 'f12' || (ctrl && input.shift && key === 'i')) webContents.toggleDevTools();
  else if (ctrl && (key === '=' || key === '+')) webContents.setZoomLevel(Math.min(webContents.getZoomLevel() + 0.5, 4));
  else if (ctrl && key === '-') webContents.setZoomLevel(Math.max(webContents.getZoomLevel() - 0.5, -3));
  else if (ctrl && key === '0') webContents.setZoomLevel(0);
  else handled = false;
  if (handled && ctrl && ['=', '+', '-', '0'].includes(key)) { config.zoom = Math.round(webContents.getZoomFactor() * 100) / 100; saveConfig(); }
  if (handled) event.preventDefault();
  if (handled && settingsPanel?.isOpen()) settingsPanel.layout(); // o zoom muda a barra de título
}

function exitBorderlessFullscreen() {
  if (!borderlessFullscreen) return;
  borderlessFullscreen.exit();
  mainWindow.webContents.executeJavaScript('document.fullscreenElement ? document.exitFullscreen() : undefined').catch(() => {});
}

ipcMain.on('desktop:window-action', (event, action) => {
  if (!BORDERLESS_FULLSCREEN || (!fromServer(event) && !fromSetup(event))) return;
  if (action === 'close') mainWindow.close();
  else if (action === 'minimize') mainWindow.minimize();
  else if (action === 'maximize' && !borderlessFullscreen.active) {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  }
});

function openSettings(section = 'profile') {
  if (borderlessFullscreen && borderlessFullscreen.active) exitBorderlessFullscreen();
  if (settingsPanel) settingsPanel.open(section);
}
ipcMain.on('desktop:here', (event, msg) => { if (fromServer(event) && msg && typeof msg === 'object') settingsPanel?.here(msg); });
ipcMain.on('desktop:settings-open', (event, section) => {
  if (fromServer(event) || fromSetup(event)) openSettings(section);
});
// As preferências da sala guardadas no app (room-store.js): a página pede ao abrir e manda o
// que muda.
let roomStore = null;
const roomStoreOf = () => roomStore || (roomStore = require('./room-store').createRoomStore({
  file: path.join(app.getPath('userData'), 'room-store.json'), log: (message) => console.error(message) }));
ipcMain.on('desktop:room-store-get', (event) => { event.returnValue = fromServer(event) ? roomStoreOf().all() : {}; });
ipcMain.on('desktop:room-store-put', (event, changes) => {
  if (fromServer(event)) roomStoreOf().apply(changes);
  event.returnValue = true;
});
app.on('will-quit', () => { if (roomStore) roomStore.flush(); });
ipcMain.on('desktop:activity', (event, entry) => {
  if (!fromServer(event)) return;
  activity.add(entry);
  if (entry && entry.flush === true) activity.flush();
});

function settingsState() {
  const restartRequired = Boolean(config.pendingServer)
    || pendingPreferences.fullscreen !== activePreferences.fullscreen
    || pendingPreferences.hardwareAcceleration !== activePreferences.hardwareAcceleration;
  return {
    nativeCapture: gameCapture.available(),
    server: config.pendingServer || config.server, activeServer: config.server,
    preferences: pendingPreferences, active: activePreferences, restartRequired, log: activity.snapshot(), shortcuts: shortcutState(),
    update: { mode: updates.mode, auto: autoUpdateOn() },
    tray: { supported: TRAY_SUPPORTED, on: closeToTrayOn() },
    app: appOptionsState(),
    captureDirs: captureDirsState(),
    imageFolders: imageFoldersState(),
    games: gamesState(),
    environment: {
      app: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome,
      platform: `${process.platform} ${process.arch}`,
      displays: screen.getAllDisplays().map((d) => __('{name}: {width}×{height} · {hz} Hz · escala {scale}%', { name: d.label || __('Monitor {id}', { id: d.id }), width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor), hz: Math.round(d.displayFrequency), scale: Math.round(d.scaleFactor * 100) })),
    },
  };
}

function saveSettings(value) {
  const server = normalizeServer(value && value.server);
  if (!server) return { ok: false, error: __('Informe um endereço HTTP ou HTTPS válido.') };
  if (server !== config.server && plainHttpOutside(server)) return { ok: false, error: __('Use https:// para servidores fora da rede local.') };
  const preferences = normalizePreferences(value.preferences);
  if (process.platform !== 'win32' && preferences.fullscreen !== 'native') return { ok: false, error: __('Este modo de tela cheia está disponível no Windows.') };
  const previous = { ...config };
  config.desktop = preferences;
  if (server === config.server) delete config.pendingServer;
  else config.pendingServer = server;
  if (!saveConfig()) { config = previous; return { ok: false, error: __('Não foi possível salvar as configurações.') }; }
  const overlayChanged = pendingPreferences.overlay !== preferences.overlay;
  pendingPreferences = preferences;
  activity.configure(preferences);
  publishVisualMode();
  if (overlayChanged) reconcileOverlays();
  log('system', __('Configurações do aplicativo salvas.'));
  return { ok: true };
}

// ---------- seletor de tela/janela ----------
function obsPublication(value){
  if(!value || !/^pub_[a-f0-9]{32}$/.test(value.path) || !/^[a-f0-9]{64}$/.test(value.token))throw Error(__('Publicação OBS inválida.'));
  return {path:value.path,token:value.token,url:config.server+'/obs-publish/'+value.path.slice(4),expiresAt:Number(value.expiresAt)||0,keys:value.keys===true};
}
const relaySourceLabel=(source)=>source==='camera'?__('Câmera'):source==='game'?__('Captura de jogo'):source==='app'?__('Captura nativa'):'OBS';
const relayLostReason=(state)=>state==='closed'?__('o servidor fechou'):state==='timeout'?__('não conectou'):state==='moved'?__('a sala renovou a publicação'):__('a rede falhou');
const obsLocal=require('./obs-local').createObsLocal({
  fetch:(url,options)=>mainWindow.webContents.session.fetch(url,options),
  renew:async()=>{
    const wc=mainWindow?.webContents;
    if(!wc || !isServerUrl(wc.getURL()))return null;
    return obsPublication(await wc.executeJavaScript('window.wssRoomSettings.read("obs-publication")'));
  },
  // O vídeo do OBS não vai aparecer pra ninguém (AV1 de 10 bits): a sala avisa quem transmite.
  onWarning:(value)=>{
    // Entre a origem e o app: só no log (é o que explica uma travada que passa sozinha).
    if(value.type==='ingress'){log('stream',__('{source} até o app: {lost} pacotes perdidos e {gap} ms sem chegar nada nos últimos {seconds} s.',{source:relaySourceLabel(value.source),lost:value.lost,gap:value.gapMs,seconds:value.seconds}),'warn');return;}
    // A conexão do repasse até o servidor caiu e o app publica de novo (obs-local.js).
    if(value.type==='server-lost'){log('stream',__('{source}: a conexão com o servidor caiu ({reason}). Reconectando a transmissão.',{source:relaySourceLabel(value.source),reason:relayLostReason(value.state)}),'warn');toPage('desktop:obs-warning',value);return;}
    if(value.type==='server-back'){log('stream',__('{source}: transmissão reconectada em {seconds} s.',{source:relaySourceLabel(value.source),seconds:value.seconds}),'info');toPage('desktop:obs-warning',value);return;}
    if(value.type==='server-gave-up'){log('stream',value.refused?__('{source}: o servidor recusou a reconexão ({error}). Transmissão encerrada.',{source:relaySourceLabel(value.source),error:value.refused}):__('{source}: não foi possível reconectar em {seconds} s. Transmissão encerrada.',{source:relaySourceLabel(value.source),seconds:value.seconds}),'error');toPage('desktop:obs-warning',value);return;}
    if(value.type==='x264'){const o=value.options||{};log('stream',__('OBS: o x264 segura cerca de {frames} quadros antes de soltar o vídeo: {options}. No OBS, use Tune zerolatency.',{frames:value.frames,options:`bframes=${o.bframes}, rc_lookahead=${o.rc_lookahead}, threads=${o.threads}, sliced_threads=${o.sliced_threads}`}),'warn');}
    else if(value.type==='bframes')log('stream',__('{source}: o vídeo vem com B-frames, que atrasam a imagem.',{source:relaySourceLabel(value.source)}),'warn');
    else if(value.type==='av1')log('stream',__('OBS mandando AV1 perfil {profile}, {bitDepth} bits: o navegador não decodifica (só 8 bits).', { profile: value.profile, bitDepth: value.bitDepth }),'warn');
    else if(value.type==='av1-sequence'){log('stream',__('OBS mandando AV1 sem o cabeçalho de sequência nos quadros-chave: o app está colocando de volta.'),'info');return;}
    else if(value.type==='loss')log('stream',__('{source}: {percent}% do vídeo se perde até o servidor. Falta banda nesse caminho.',{source:relaySourceLabel(value.source),percent:value.percent}),'warn');
    else log('stream',value.seconds?__('OBS com quadro-chave a cada {seconds} s: quem entra fica esse tempo sem imagem.',{seconds:value.seconds}):__('OBS há mais de 10 s sem quadro-chave: quem entra fica esse tempo sem imagem.'),'warn');
    toPage('desktop:obs-warning',value);
  },
});
function qrImage(text){
  const qr=require('qrcode-generator')(0,'M');
  qr.addData(text);qr.make();
  const svg=qr.createSvgTag({cellSize:4,margin:4,scalable:true});
  return 'data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64');
}
// WSS Mobile (celular): uma tela a mais da sessão, pela rede local (38218). A sala manda e recebe.
const mobileLocal=require('./mobile-local').createMobileLocal({
  devices:{
    list:()=>Array.isArray(config.mobileDevices)?config.mobileDevices:[],
    save:(list)=>{config.mobileDevices=list;saveConfig();},
  },
  ask:async(device,signal)=>{
    const options={type:'question',title:'WSS Mobile',message:__('Conectar o celular "{device}"?', { device }),buttons:[__('Conectar'),__('Recusar')],defaultId:0,cancelId:1,noLink:true,signal};
    const win=mainWindow&&!mainWindow.isDestroyed()?mainWindow:null;
    if(win){if(win.isMinimized())win.restore();win.show();win.focus();}
    const {response}=await (win?dialog.showMessageBox(win,options):dialog.showMessageBox(options));
    return response===0&&!signal.aborted;
  },
  toRoom:(value)=>{
    toPage('desktop:mobile',value);
    if(value.type==='open')logNow('system',__('Celular conectado: {device}.', { device: value.device }),'info');
    else if(value.type==='close')logNow('system',__('Celular desconectado.'),'info');
    // Com o celular assistindo, a sala continua recebendo mesmo com o app na bandeja.
    if(value.type==='open'||value.type==='close')toPage('desktop:background',Boolean(mainWindow&&!mainWindow.isDestroyed()&&!mainWindow.isVisible())&&mobileLocal.clients()===0);
  },
  onChange:()=>settingsPanel?.mobileChanged?.(),
});
ipcMain.on('desktop:mobile-room',(event,on)=>{if(fromServer(event))mobileLocal.room(on===true);});
ipcMain.on('desktop:mobile-send',(event,value)=>{
  if(!fromServer(event)||!value||typeof value!=='object')return;
  mobileLocal.send(String(value.client||''),value.msg);
});
// Captura nativa (tela, janela e jogo pela placa): publica pelo mesmo repasse do OBS.
// nativeChoice: o que foi escolhido, pra ir pela captura do navegador se não ligar (a sala
// pede de novo, sem abrir o seletor). gamePage: a sala carregada sabe lidar com a captura
// nativa (servidor novo).
let nativeChoice=null,nativeFallback=null,gamePage=false;
// Trocar transmissão: a sala avisa antes de pedir a tela (shareSwitch); com a captura nativa
// no ar, a fonte troca na mesma publicação e pendingSwitch guarda o que vale quando ela entrar.
let shareSwitch=0,pendingSwitch=null;
// A placa não tem codificador H.264 que aceite (nem em 1280x720): por 10 minutos, vai direto pela
// captura do navegador; depois tenta a nativa de novo (sem precisar reiniciar o app).
let nativeNoEncoderAt=0;
const nativeNoEncoder=()=>Boolean(nativeNoEncoderAt)&&Date.now()-nativeNoEncoderAt<10*60000;
// Monitor virtual ligado pra transmissão (o token da captura): desliga quando ela acaba.
let virtualToken=null;
const virtualDisplay=createVirtualDisplay({log:(message)=>log('stream',message,'info'),fakeBounds:()=>screen.getPrimaryDisplay().bounds});
function stopVirtualDisplay(){
  if(!virtualToken)return;
  virtualToken=null;
  virtualDisplay.off().catch((e)=>log('stream',__('Monitor virtual: não desligou ({message})', { message: e.message }),'warn'));
}
// Monitor virtual pela captura do navegador (a placa não codifica, ou a captura nativa está
// desligada): o monitor liga e a tela dele vai pro Chromium. virtualToken 'browser': desliga
// quando a sala avisar que a transmissão parou (desktop:sharing) ou, se ela nem começar, em 30 s.
let virtualAudio=false,virtualBrowserTimer=null;
async function virtualScreenSource(displayId){
  for(let i=0;i<6;i++){
    const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:0,height:0}});
    // Uma tela só (testes no Linux: o monitor de mentira liga em cima da principal).
    const found=sources.find((s)=>String(s.display_id)===String(displayId))||(sources.length===1&&screen.getAllDisplays().length===1?sources[0]:null);
    if(found)return {id:found.id,name:found.name,display_id:found.display_id};
    await new Promise((r)=>setTimeout(r,300));
  }
  return null;
}
function watchVirtualBrowser(){
  virtualToken='browser';
  clearTimeout(virtualBrowserTimer);
  virtualBrowserTimer=setTimeout(()=>{virtualBrowserTimer=null;if(virtualToken==='browser'&&!shareWanted)stopVirtualDisplay();},30000);
}
// A captura nativa do monitor virtual não ligou (ex.: a placa não aceitou codificar): ele
// continua ligado e a sala pede de novo pela captura do navegador, sem abrir o seletor.
async function virtualViaBrowser(value){
  const displayId=picked?.virtual?picked.displayId:null;
  virtualToken='browser';
  const source=displayId?await virtualScreenSource(displayId).catch(()=>null):null;
  if(virtualToken!=='browser')return;
  if(!source){
    stopVirtualDisplay();
    toPage('desktop:game-capture',{...value,type:'error',error:__('a placa de vídeo não aceitou transmitir o monitor virtual')});
    return;
  }
  log('stream',__('Monitor virtual: a captura nativa não ligou ({stage}). Usando a captura do navegador.',{stage:value.stage||'?'}),'warn');
  nativeFallback={choice:{source,kind:'screen',displayId:String(displayId),audio:virtualAudio,windowAudio:false,native:false,gameCapture:false,virtualScreen:true},at:Date.now()};
  watchVirtualBrowser();
  toPage('desktop:game-capture',{...value,kind:'screen',virtual:true});
}
// Configurações > Drivers: como estão o do gamepad (ViGEmBus) e o do monitor virtual; instalar,
// reinstalar (pra erros que não aparecem) e desligar a tela virtual que ficou ligada.
async function driversStatus(){
  const [gamepad,virtual]=await Promise.all([
    gamepadSetup.status().catch((e)=>({supported:true,driver:'unknown',dll:'missing',error:e.message})),
    virtualDisplay.available()?virtualDisplay.status().catch((e)=>({ok:false,error:e.message})):null,
  ]);
  return {
    gamepad:gamepad.supported?{driver:gamepad.driver,dll:gamepad.dll,dllPath:gamepad.dllPath||'',loaded:gamepads.loaded()}:null,
    virtual:virtual?{...virtual,streaming:Boolean(virtualToken)}:null,
  };
}
async function driverAction(value){
  const action=String(value||'');
  if(action==='gamepad-install'||action==='gamepad-repair'){
    const repair=action==='gamepad-repair';
    try{
      const result=await gamepadSetup.prepare({repair});
      log('system',`${__('Driver do gamepad')}: ${result.message}`,'info');
      return {...result,status:await driversStatus()};
    }catch(e){log('system',`${__('Driver do gamepad')}: ${e.message}`,'warn');throw e;}
  }
  if(!['virtual-install','virtual-repair','virtual-off'].includes(action))throw Error(__('Ação desconhecida.'));
  if(!virtualDisplay.available())throw Error(__('O monitor virtual não está disponível neste app.'));
  if(virtualToken)throw Error(__('Pare a transmissão do monitor virtual antes.'));
  let message;
  if(action==='virtual-off'){
    const result=await virtualDisplay.off();
    if(!result.ok)throw Error(result.error||__('O Windows não desligou o monitor virtual.'));
    message=__('Monitor virtual desligado.');
  }else{
    try{await virtualDisplay.install({repair:action==='virtual-repair'});}
    catch(e){log('stream',`${__('Monitor virtual')}: ${e.message}`,'warn');throw e;}
    message=action==='virtual-repair'?__('Monitor virtual reinstalado.'):__('Monitor virtual instalado.');
  }
  return {message,status:await driversStatus()};
}
const gameCapture=require('./game-capture').createGameCapture({
  obs:obsLocal,
  quality:()=>pendingPreferences.captureQuality,
  log:(message,safe)=>log('stream',message,'info','local',safe),
  onMonitor:(rect,token)=>followCaptureDisplay(rect,token),
  notify:(value)=>{
    // Monitor virtual: o plano B é a captura do navegador do próprio monitor (não marca a placa
    // como sem codificador: as outras opções continuam no seletor).
    if(value.type==='fallback'&&value.token&&value.token===virtualToken){virtualViaBrowser(value);return;}
    if(['ended','error','stopped'].includes(value.type)&&value.token&&value.token===virtualToken)stopVirtualDisplay();
    // Deu certo nesse programa: na próxima, ele já aparece em Jogos (mesmo em janela).
    if(value.type==='live' && nativeChoice?.exePath && !gameList('notGameExes').includes(nativeChoice.exePath.toLowerCase()) && !gameList('gameExes').includes(nativeChoice.exePath.toLowerCase()))rememberGame(nativeChoice.exePath,true);
    if(value.type==='fallback' && value.stage==='encoder')nativeNoEncoderAt=Date.now();
    if(value.type==='fallback' && nativeChoice){nativeFallback={choice:nativeChoice,at:Date.now()};log('stream',__('Captura nativa não ligou ({stage}): {error}. Usando a captura do navegador.',{stage:value.stage||'?',error:value.error||''}),'warn');}
    if(value.type==='switched' && pendingSwitch?.token===value.token){
      const done=pendingSwitch;pendingSwitch=null;
      nativeChoice=done.nativeChoice;
      log('stream',__('Transmissão trocada para {name}.',{name:value.title||value.name||value.kind}),'info','local',__('Transmissão trocada para {name}.',{name:value.kind}));
      // Saiu do monitor virtual: ele desliga.
      if(virtualToken===value.token)stopVirtualDisplay();
      if(nativeChoice?.exePath && value.kind==='game' && !gameList('notGameExes').includes(nativeChoice.exePath.toLowerCase()) && !gameList('gameExes').includes(nativeChoice.exePath.toLowerCase()))rememberGame(nativeChoice.exePath,true);
    }
    if(value.type==='switch-failed' && pendingSwitch?.token===value.token){
      picked=pendingSwitch.picked;pendingSwitch=null;
      log('stream',__('Trocar transmissão: a fonte nova não ligou ({stage}): {error}',{stage:value.stage||'?',error:value.error||''}),'warn');
    }
    if(['fallback','ended','error','stopped'].includes(value.type)){nativeChoice=null;if(pendingSwitch?.token===value.token)pendingSwitch=null;}
    toPage('desktop:game-capture',value);
  },
});
// A sala (re)carregou: uma transmissão pela captura do navegador que estava no ar acabou junto.
ipcMain.on('desktop:game-capture-ready',(event)=>{if(!fromServer(event))return;gamePage=true;if(virtualToken==='browser')stopVirtualDisplay();});
ipcMain.on('desktop:game-capture-stop',(event,token)=>{if(fromServer(event))gameCapture.stop(String(token||''));});
ipcMain.on('desktop:share-switch',(event)=>{if(fromServer(event))shareSwitch=Date.now();});
// "Jogando X" (Windows): o jogo na frente, se for um que o app conhece ou reconhece (o mesmo
// exame do seletor, uma vez por programa). A sala mostra na lista, se a pessoa deixar.
const gameKindCache = new Map(); // caminho -> é jogo
let gamePresenceNow = null;
const gamePresence = require('./game-presence').createGamePresence({
  async isGame(exePath, hwnd) {
    const key = exePath.toLowerCase();
    if (gameList('notGameExes').includes(key)) return false;
    if (gameList('gameExes').includes(key)) return true;
    if (gameKindCache.has(key)) return gameKindCache.get(key);
    let game = false;
    if (gameCapture.available()) {
      const found = await gameCapture.classify([{ hwnd: String(hwnd), name: '' }]).catch(() => new Map());
      const info = found.get(String(hwnd));
      game = Boolean(info) && windowKind({ ...info, path: info.path || exePath }) === 'game';
    }
    gameKindCache.set(key, game);
    if (game) rememberSeen(key);
    return game;
  },
  onChange(value, exePath) {
    if (value && exePath) rememberTitle(exePath.toLowerCase(), value.name);
    gamePresenceNow = value;
    toPage('desktop:game-presence', value);
  },
});
ipcMain.handle('desktop:game-presence', (event) => (fromServer(event) ? gamePresenceNow : null));
// Voz (a sala avisa ao entrar e sair): os atalhos globais da voz valem e, com apertar para
// falar, o app lê a tecla direto do Windows (vale com o jogo na frente) e manda subir/descer.
// Devolve true quando lê pelo Windows (aí a sala não precisa olhar a tecla na página).
let pttTimer=null,pttDown=false;
function stopPtt(){clearInterval(pttTimer);pttTimer=null;if(pttDown){pttDown=false;toPage('desktop:voice-key',{type:'ptt',down:false});}}
ipcMain.handle('desktop:voice-keys',(event,value)=>{
  if(!fromServer(event))throw Error(__('Origem não autorizada.'));
  const inVoice=value?.voice===true;
  shortcuts.setActive(['mic','deafen'],inVoice);
  stopPtt();
  const binding=inVoice && typeof value.ptt==='string' && Keys.valid(value.ptt)?value.ptt:null;
  const state=binding && keyState();
  if(!state)return false;
  const vks=Keys.virtualKeys(binding).slice(-1); // só a tecla: Ctrl ou Shift apertados no jogo não atrapalham
  pttTimer=setInterval(()=>{
    const down=state.down(vks);
    if(down===pttDown)return;
    pttDown=down;
    toPage('desktop:voice-key',{type:'ptt',down});
  },20);
  return true;
});
ipcMain.handle('desktop:obs-local',async(event,value)=>{
  if(!fromServer(event))throw Error(__('Origem não autorizada.'));
  if(!value){gameCapture.stop();obsLocal.stop();mobileLocal.close();cameraRelay.stop();return null;}
  const publication=obsPublication(value);
  const crypto=require('node:crypto');
  if(!config.obsLocalSecret){config.obsLocalSecret=crypto.randomBytes(32).toString('hex');saveConfig();}
  const localToken=crypto.createHmac('sha256',config.obsLocalSecret).update(config.server).digest('hex');
  const endpoint=await obsLocal.configure({...publication,localToken});
  return endpoint;
});
// Câmera (a do PC ou a do celular, pelo WSS Mobile): um repasse só dela, numa publicação
// separada da tela (as duas ficam no ar juntas). A sala manda a oferta WebRTC com a câmera;
// o repasse responde e publica na sala com a etiqueta "Câmera".
let cameraLocalToken=null;
const cameraRelay=require('./obs-local').createObsLocal({
  fetch:(url,options)=>mainWindow.webContents.session.fetch(url,options),
  port:0,
  onWarning:(value)=>{
    if(value.type==='ingress'){log('stream',__('{source} até o app: {lost} pacotes perdidos e {gap} ms sem chegar nada nos últimos {seconds} s.',{source:__('Câmera'),lost:value.lost,gap:value.gapMs,seconds:value.seconds}),'warn');return;}
    if(value.type==='loss')log('stream',__('Câmera: {percent}% do vídeo se perde até o servidor. Falta banda nesse caminho.', { percent: value.percent }),'warn');
    // A conexão até o servidor caiu e o repasse publica de novo (obs-local.js), como no OBS.
    if(value.type==='server-lost')log('stream',__('{source}: a conexão com o servidor caiu ({reason}). Reconectando a transmissão.',{source:__('Câmera'),reason:relayLostReason(value.state)}),'warn');
    else if(value.type==='server-back')log('stream',__('Câmera: reconectada em {seconds} s.', { seconds: value.seconds }),'info');
    else if(value.type==='server-gave-up')log('stream',__('Câmera: não foi possível reconectar em {seconds} s. Câmera desligada.', { seconds: value.seconds }),'error');
    toPage('desktop:obs-warning',{...value,source:'camera'});
  },
});
// Pausas curtas do processo principal com um repasse no ar (OBS, câmera, captura nativa): o vigia
// de travamento só pega as longas, mas meio segundo aqui já segura todo o vídeo que passa.
{
  const lag=require('node:perf_hooks').monitorEventLoopDelay({resolution:20});
  lag.enable();
  setInterval(()=>{
    const ms=Math.round(lag.max/1e6);
    if(ms>=250 && (obsLocal.session() || cameraRelay.session()))log('system',__('O processo principal do app ficou {ms} ms ocupado durante a transmissão.', { ms }),'warn');
    lag.reset();
  },10000).unref();
}
ipcMain.handle('desktop:camera-publish',async(event,value)=>{
  if(!fromServer(event))throw Error(__('Origem não autorizada.'));
  if(!value || typeof value.sdp!=='string' || value.sdp.length>65536)throw Error(__('Oferta inválida.'));
  const publication=obsPublication(value);
  logNow('stream',__('Câmera: publicando no servidor.'),'info');
  cameraRelay.stop();
  cameraLocalToken=require('node:crypto').randomBytes(32).toString('hex');
  await cameraRelay.configure({...publication,localToken:cameraLocalToken});
  const started=await cameraRelay.start(value.sdp,{});
  if(!started)throw Error(__('A câmera já está no ar.'));
  logNow('stream',__('Câmera no ar.'),'info');
  return started.answer;
});
// A sala voltou (queda curta ou o servidor reiniciou) com a câmera no ar: a credencial nova
// (ou a mesma, renovada). Com outro caminho, o repasse publica de novo nele.
ipcMain.handle('desktop:camera-renew',async(event,value)=>{
  if(!fromServer(event))throw Error(__('Origem não autorizada.'));
  if(!cameraRelay.session() || !cameraLocalToken)return false;
  await cameraRelay.configure({...obsPublication(value),localToken:cameraLocalToken});
  return true;
});
ipcMain.handle('desktop:camera-stop',(event)=>{
  if(!fromServer(event))throw Error(__('Origem não autorizada.'));
  logNow('stream',__('Câmera: desligando.'),'info');
  cameraRelay.stop();
  return true;
});
// Quem assiste entrou ou perdeu um pedaço do vídeo: o quadro-chave da captura nativa ou da câmera.
ipcMain.handle('desktop:relay-keyframe',(event,path)=>{
  if(!fromServer(event))throw Error(__('Origem não autorizada.'));
  return typeof path==='string' && /^pub_[a-f0-9]{32}$/.test(path) && (obsLocal.keyframe(path) || cameraRelay.keyframe(path));
});
ipcMain.handle('desktop:obs-direct',(event,value)=>{
  if(!fromServer(event))throw Error(__('Origem não autorizada.'));
  return obsLocal.direct(value);
});
// Prévia direta: a fonte da captura nativa em andamento, para a sala mostrar a imagem da tela
// sem passar pelo codificador, como a prévia do OBS. Jogo fica de fora: o navegador não captura
// o gancho do jogo. Ativa e monitor virtual: a tela em que a captura está agora.
ipcMain.handle('desktop:preview-source',async(event)=>{
  if(!fromServer(event))throw Error(__('Origem não autorizada.'));
  const active=gameCapture.active();
  if(!active || active.kind==='game')return null;
  let id=/^(screen|window):/.test(active.sourceId||'')?active.sourceId:null;
  if(!id && picked?.displayId)id=(await virtualScreenSource(picked.displayId).catch(()=>null))?.id||null;
  if(!id || gameCapture.active()?.token!==active.token)return null;
  const display=active.kind==='window'?null:screen.getAllDisplays().find((d)=>String(d.id)===String(picked?.displayId));
  const frameRate=Math.min(60,Math.max(30,Math.round(display?.displayFrequency||60)));
  return {id,token:active.token,frameRate};
});

function pickSource(options = {}) {
  if (picker) {
    picker.win.focus();
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    // Um popup por cima da sala (como os diálogos dela): sem moldura, transparente, cobrindo a
    // área da janela; o fundo escurecido e o cartão vêm do picker.css.
    const bounds = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getContentBounds() : null;
    const win = new BrowserWindow({
      parent: mainWindow,
      modal: true,
      ...(bounds || { width: 880, height: 640 }),
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      skipTaskbar: true,
      show: false,
      title: __('Escolha o que compartilhar'),
      icon: ICON,
      backgroundColor: '#00000000',
      minimizable: false,
      maximizable: false,
      webPreferences: { preload: path.join(__dirname, 'picker-preload.js'), contextIsolation: true, sandbox: true },
    });
    // A sala mudou de tamanho ou de lugar (maximizar, Win+setas): o popup vai junto.
    const size = () => { if (!win.isDestroyed()) win.webContents.setZoomFactor(panelZoomNow()); };
    win.webContents.on('did-navigate', size);
    const follow = () => { if (!win.isDestroyed() && mainWindow && !mainWindow.isDestroyed()) { win.setBounds(mainWindow.getContentBounds()); size(); } };
    if (bounds) for (const name of ['resize', 'move', 'maximize', 'unmaximize']) mainWindow.on(name, follow);
    win.on('closed', () => { if (mainWindow && !mainWindow.isDestroyed()) for (const name of ['resize', 'move', 'maximize', 'unmaximize']) mainWindow.removeListener(name, follow); });
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      picker = null;
      resolve(result);
      if (!win.isDestroyed()) win.close();
    };
    // games: hwnd -> ficha do jogo (game-capture.js classify), uma vez por janela por seletor.
    picker = { win, finish, nativeWindow: options.nativeWindow === true, switching: options.switching === true, games: new Map(), kinds: new Map() };
    win.on('closed', () => finish(null));
    win.once('ready-to-show', () => win.show());
    win.loadFile(path.join(PAGES, 'picker.html'));
  });
}

// O meio da tela em pixels de verdade (o worker acha o monitor por esse ponto).
function screenCenter(display) {
  if (!display) return null;
  const b = display.bounds;
  const dip = { x: b.x + Math.floor(b.width / 2), y: b.y + Math.floor(b.height / 2) };
  const point = process.platform === 'win32' && screen.dipToScreenPoint ? screen.dipToScreenPoint(dip) : dip;
  return { x: Math.round(point.x), y: Math.round(point.y) };
}

// "Tela 2 (2560×1440, principal)", em pixels de verdade (sem a escala do Windows).
function displayLabel(display, displays) {
  const width = Math.round(display.size.width * display.scaleFactor);
  const height = Math.round(display.size.height * display.scaleFactor);
  const vars = { n: displays.indexOf(display) + 1, width, height };
  return display.id === screen.getPrimaryDisplay().id ? __('Tela {n} ({width}×{height}, principal)', vars) : __('Tela {n} ({width}×{height})', vars);
}

// O nome do que vai na transmissão (vai escondido para a sala: é o nome dos clipes de quem
// assiste). Jogo: o título da janela. Outro programa: o nome dele, sem o título da aba. Tela:
// "Tela-1"; a Ativa, "Mouse"; o monitor virtual, "Virtual".
function captureTitle(choice, kind, display) {
  if (choice.virtual) return __('Virtual');
  if (choice.follow) return __('Mouse');
  if (kind === 'screen') {
    const index = display ? screen.getAllDisplays().findIndex((d) => d.id === display.id) : -1;
    return __('Tela-{n}', { n: index >= 0 ? index + 1 : 1 });
  }
  const title = String(choice.source?.name || '').trim();
  if (kind === 'game') return title || programName(choice.programPath);
  return programName(choice.programPath) || title.split(' - ').pop().trim();
}

function screenLabel(source, displays) {
  if (displays.length <= 1) return __('Tela inteira');
  const display = displays.find((d) => String(d.id) === String(source.display_id));
  return display ? displayLabel(display, displays) : __('Tela');
}

// Captura de jogo disponível neste seletor (app no Windows, sala do servidor novo, na sala).
const gameOffered = () => Boolean(picker) && !picker.nativeWindow && gamePage && obsLocal.ready() && !nativeNoEncoder() && gameCapture.available();
// Tela e janela também pela captura nativa: precisa do som do PC sem o app (Windows 10 2004+);
// o experimental "captura do navegador" volta pro jeito antigo.
const nativeOffered = () => gameOffered() && windowAudio.supported && !pendingPreferences.browserCapture;
// "Ativa" (a tela onde está o mouse) com duas telas ou mais; monitor virtual com o driver no app.
const followOffered = () => nativeOffered() && !picker?.nativeWindow
  && (screen.getAllDisplays().length >= 2 || Boolean(process.env.WSS_FAKE_GAME_CAPTURE && process.env.WSS_FAKE_FOLLOW_RECTS));
// O monitor virtual vai pela captura nativa e, sem ela, pela do navegador.
const virtualOffered = () => Boolean(picker) && !picker.nativeWindow && virtualDisplay.available();
ipcMain.handle('picker:info', async () => ({ theme: await roomThemeCss(), themeBase: roomThemeBase(), systemAudio: (SYSTEM_AUDIO || nativeOffered()) && !picker?.nativeWindow, windowAudio: windowAudio.supported && !picker?.nativeWindow,
  overlay: OVERLAY_SUPPORTED, nativeWindow: !!picker?.nativeWindow, switching: !!picker?.switching, gameCapture: gameOffered(), nativeCapture: nativeOffered(),
  virtual: virtualOffered() ? { resolutions: VD_RESOLUTIONS, rates: VD_RATES, mode: cleanVirtualMode(config.virtualMode) || VD_DEFAULT } : null }));

// Janela ou jogo: o que o usuário marcou (pelo caminho do programa) vale mais que o reconhecido.
const GAME_LIST_MAX = 200;
const gameList = (key) => (Array.isArray(config[key]) ? config[key].filter((v) => typeof v === 'string') : []);
function windowKind(info) {
  if (!info || info.blocked) return 'window';
  const key = info.path ? info.path.toLowerCase() : null;
  if (key && gameList('notGameExes').includes(key)) return 'window';
  if (key && gameList('gameExes').includes(key)) return 'game';
  if (typeof info.marked === 'boolean') return info.marked ? 'game' : 'window';
  return info.game ? 'game' : 'window';
}
// Configurações › Atividade: o que você marcou como jogo ou não jogo no seletor e o
// que o app reconheceu sozinho como jogo ("Jogando X"), para poder dizer que não é.
function gamesState() {
  const yes = gameList('gameExes');
  const no = gameList('notGameExes');
  return { yes, no, seen: gameList('seenGames').filter((key) => !yes.includes(key) && !no.includes(key)) };
}
function rememberSeen(key) {
  const list = gameList('seenGames');
  if (list[0] === key) return;
  config.seenGames = [key, ...list.filter((v) => v !== key)].slice(0, 50);
  saveConfig();
  settingsPanel?.gamesChanged?.(gamesState());
}
// Um programa que roda vários jogos (o Java do Minecraft): o nome dele não diz qual é, então vale o
// título da janela da última vez.
const RUNTIME = /(?:^|[\\/])(?:javaw?|pythonw?|py|love|nw|electron|game|launcher)\.exe$/i;
function rememberTitle(key, title) {
  if (!RUNTIME.test(key) || !title || config.gameTitles?.[key] === title) return;
  const kept = Object.entries(config.gameTitles && typeof config.gameTitles === 'object' ? config.gameTitles : {}).filter(([k]) => k !== key).slice(0, 49);
  config.gameTitles = Object.fromEntries([[key, String(title).slice(0, 80)], ...kept]);
  saveConfig();
  settingsPanel?.gamesChanged?.(gamesState());
}
// O nome e o ícone de cada programa da lista, lidos do .exe (o ícone, uma vez por programa). Um por
// vez, com folga entre eles: são até algumas centenas.
const gameIcons = new Map(); // caminho -> endereço data: ou null
async function gameDetails() {
  const out = {};
  for (const key of new Set([...gameList('gameExes'), ...gameList('notGameExes'), ...gameList('seenGames')])) {
    if (!gameIcons.has(key)) {
      await new Promise((resolve) => setImmediate(resolve));
      const own = programIcon(key);
      let icon = own ? `data:image/x-icon;base64,${own.toString('base64')}` : null;
      // Sem ícone no arquivo, ou sem poder ler (apps da Microsoft Store): o do sistema.
      if (!icon && process.platform === 'win32' && fs.existsSync(key)) icon = await app.getFileIcon(key, { size: 'large' }).then((image) => (image.isEmpty() ? null : image.toDataURL()), () => null);
      gameIcons.set(key, icon);
    }
    const title = config.gameTitles?.[key];
    out[key] = { name: typeof title === 'string' && title ? title : programName(key), icon: gameIcons.get(key) };
  }
  return out;
}
function gamesAction(value) {
  if (value?.op === 'details') return gameDetails();
  const key = typeof value?.path === 'string' ? value.path.toLowerCase() : '';
  if (!key || ![...gameList('gameExes'), ...gameList('notGameExes'), ...gameList('seenGames')].includes(key)) throw new Error(__('Programa não encontrado.'));
  if (value.op === 'forget') {
    config.gameExes = gameList('gameExes').filter((v) => v !== key);
    config.notGameExes = gameList('notGameExes').filter((v) => v !== key);
    config.seenGames = gameList('seenGames').filter((v) => v !== key);
    if (config.gameTitles) delete config.gameTitles[key];
    gameKindCache?.clear?.();
    if (!saveConfig()) throw new Error(__('Não foi possível salvar.'));
  } else if (value.op === 'set' && typeof value.game === 'boolean') {
    rememberGame(key, value.game);
    gameKindCache?.clear?.();
  } else throw new Error(__('Ação inválida.'));
  gamePresence?.recheck?.((path) => gameList('notGameExes').includes(path.toLowerCase()));
  return gamesState();
}
function rememberGame(path, game) {
  if (!path) return;
  const key = path.toLowerCase();
  const add = (list) => [key, ...gameList(list).filter((v) => v !== key)].slice(0, GAME_LIST_MAX);
  const drop = (list) => gameList(list).filter((v) => v !== key);
  config.gameExes = game ? add('gameExes') : drop('gameExes');
  config.notGameExes = game ? drop('notGameExes') : add('notGameExes');
  saveConfig();
}

ipcMain.handle('picker:sources', async (event) => {
  if (!picker || event.sender !== picker.win.webContents) return [];
  const currentPicker = picker;
  const sources = await desktopCapturer.getSources({
    types: picker.nativeWindow ? ['window'] : ['screen', 'window'],
    thumbnailSize: { width: 480, height: 270 },
    fetchWindowIcons: true,
  });
  if(picker !== currentPicker) return [];
  // As janelas do próprio app ficam de fora.
  const own = new Set(BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId()));
  const displays = screen.getAllDisplays();
  const list = sources.filter((s) => !own.has(s.id));
  // Jogos: só as janelas que este seletor ainda não perguntou.
  const offered = gameOffered();
  if (offered) {
    const fresh = list.map((s) => ({ hwnd: /^window:(\d+):/.exec(s.id)?.[1], name: s.name })).filter((w) => w.hwnd && !currentPicker.games.has(w.hwnd));
    if (fresh.length) {
      const found = await gameCapture.classify(fresh);
      if (picker !== currentPicker) return [];
      for (const w of fresh) currentPicker.games.set(w.hwnd, found.get(w.hwnd) || { game: false, reason: null, path: null, blocked: null });
    }
  }
  lastSources = new Map();
  // As opções especiais vão no começo das Telas (o cartão desenha o próprio ícone).
  const specials = [];
  if (followOffered()) specials.push({ id: 'special:follow', kind: 'screen', special: 'follow', name: __('Ativa'), note: __('A tela onde está o mouse') });
  if (virtualOffered()) specials.push({ id: 'special:virtual', kind: 'screen', special: 'virtual', name: __('Monitor virtual'), note: __('Tela extra para transmitir') });
  for (const s of specials) lastSources.set(s.id, { id: s.id, name: s.name, display_id: '' });
  return [...specials, ...list.map((s) => {
    lastSources.set(s.id, s);
    const hwnd = /^window:(\d+):/.exec(s.id)?.[1];
    const info = hwnd ? currentPicker.games.get(hwnd) : null;
    const kind = s.id.startsWith('screen:') ? 'screen' : offered ? windowKind(info) : 'window';
    currentPicker.kinds.set(s.id, kind);
    return {
      id: s.id,
      kind,
      markable: offered && kind !== 'screen' && Boolean(info) && !info.blocked,
      name: kind === 'screen' ? screenLabel(s, displays) : s.name,
      thumbnail: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : null,
      icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null,
    };
  })];
});

// "É jogo" / "Não é jogo" num cartão: fica lembrado pelo caminho do programa.
ipcMain.handle('picker:mark-game', (event, value) => {
  if (!picker || event.sender !== picker.win.webContents || !gameOffered() || !value) return false;
  const hwnd = /^window:(\d+):/.exec(String(value.id || ''))?.[1];
  const info = hwnd ? picker.games.get(hwnd) : null;
  if (!info || info.blocked) return false;
  const game = value.game === true;
  info.marked = game;
  rememberGame(info.path, game);
  picker.kinds.set(String(value.id), game ? 'game' : 'window');
  return true;
});

ipcMain.on('picker:choose', (event, choice) => {
  if (!picker || event.sender !== picker.win.webContents || !choice) return;
  const source = lastSources.get(choice.id);
  if (!source) return;
  if (choice.id === 'special:follow' || choice.id === 'special:virtual') {
    const virtual = choice.id === 'special:virtual' ? cleanVirtualMode(choice.mode) : null;
    if ((virtual ? !virtualOffered() : !followOffered()) || (choice.id === 'special:virtual' && !virtual)) return;
    if (virtual) { config.virtualMode = virtual; saveConfig(); }
    // O monitor virtual sem a captura nativa (placa sem codificador, captura do navegador
    // escolhida) vai pela do navegador: decidido aqui, com o seletor aberto.
    picker.finish({ source, kind: 'screen', displayId: null, audio: Boolean(choice.audio), windowAudio: false, gameCapture: false,
      native: virtual ? nativeOffered() : true, follow: !virtual, virtual });
    return;
  }
  const kind = source.id.startsWith('screen:') ? 'screen' : 'window';
  if(picker.nativeWindow && kind!=='window') return;
  // Jogo (reconhecido ou marcado): captura de jogo. A escolha vem daqui, não da página.
  const game = kind === 'window' && !picker.nativeWindow && gameOffered() && picker.kinds.get(source.id) === 'game';
  const hwnd = /^window:(\d+):/.exec(source.id)?.[1];
  picker.finish({ source, kind, displayId: source.display_id, audio: Boolean(choice.audio), windowAudio: kind === 'window' && choice.windowAudio === true && !picker.nativeWindow,
    gameCapture: game, native: game || nativeOffered(), exePath: game ? picker.games.get(hwnd)?.path || null : null,
    programPath: hwnd ? picker.games.get(hwnd)?.path || null : null });
});

// A engrenagem do seletor: abre o "Perfil e qualidade da transmissão" da sala e espera fechar.
// Sala nova: window.wssCaptureSettings; sala de servidor antigo: o botão dela, escondido no app.
const OPEN_CAPTURE_SETTINGS = `new Promise((resolve) => {
  const dialog = document.getElementById('capture-dialog');
  const open = window.wssCaptureSettings?.open || (() => document.getElementById('btn-capture-settings')?.click());
  if (!dialog || dialog.open) return resolve(false);
  dialog.addEventListener('close', () => resolve(true), { once: true });
  open();
  if (!dialog.open) resolve(false);
})`;
ipcMain.handle('picker:settings', async (event) => {
  if (!picker || event.sender !== picker.win.webContents || !mainWindow || mainWindow.isDestroyed()) return false;
  const current = picker;
  current.win.hide();
  try {
    return await mainWindow.webContents.executeJavaScript(OPEN_CAPTURE_SETTINGS, true);
  } catch {
    return false;
  } finally {
    if (picker === current && !current.win.isDestroyed()) { current.win.show(); current.win.focus(); }
  }
});

ipcMain.on('picker:cancel', (event) => {
  if (picker && event.sender === picker.win.webContents) picker.finish(null);
});

// ---------- camada por cima da tela transmitida ----------

// Tela escolhida no seletor do app; numa janela (pela captura do navegador ou pela nativa, ou
// um jogo), o monitor onde ela está: a camada fica só em cima da janela (windowArea).
function shareDisplay() {
  if (!picked) return null;
  if (picked.kind === 'screen') return findSelectedDisplay(picked.displayId, allDisplays());
  if (picked.kind !== 'window' || !picked.hwnd) return null;
  const area = windowArea();
  if (area) return displayMatching(area) || screen.getPrimaryDisplay();
  // Minimizada (ou ainda sem lugar): a camada abre escondida e aparece quando ela voltar.
  return windowState(picked.hwnd).exists ? screen.getPrimaryDisplay() : null;
}

// A área da janela transmitida, em DIP: como a captura de janela pega (com a barra de título);
// na captura de jogo, só o conteúdo. null se ela estiver minimizada ou não der para saber.
function windowArea() {
  if (!picked || picked.kind !== 'window' || !picked.hwnd) return null;
  const rect = windowRect(picked.hwnd, gameCapture.active()?.kind === 'game' ? 'client' : 'frame');
  if (!rect) return null;
  const dip = process.platform === 'win32' && screen.screenToDipRect ? screen.screenToDipRect(null, rect) : rect;
  return { x: Math.round(dip.x), y: Math.round(dip.y), width: Math.round(dip.width), height: Math.round(dip.height) };
}

// Camada em cima de uma janela (como o overlay do Discord): acompanha a janela (lugar e
// tamanho), some com ela minimizada e fica logo acima dela; por cima de tudo só enquanto ela
// está na frente.
const WINDOW_TRACK_MS = 80;
function trackWindowOverlay(self, hwnd) {
  let shownOnce = false;
  const tick = () => {
    if (overlay !== self || self.isDestroyed()) { clearInterval(timer); return; }
    const state = windowState(hwnd);
    const area = state.exists && !state.minimized ? windowArea() : null;
    if (!area) { if (self.isVisible() && !drawMode) self.hide(); return; }
    const display = displayMatching(area) || screen.getPrimaryDisplay();
    const now = self.inputDisplay?.bounds;
    if (!now || ['x', 'y', 'width', 'height'].some((k) => now[k] !== area[k])) {
      const inputDisplay = snapshotInputDisplay({ id: display.id, bounds: area });
      if (inputDisplay) {
        self.displayId = inputDisplay.id;
        self.inputDisplay = inputDisplay;
        self.setBounds(inputDisplay.bounds);
      }
    }
    if (!self.isVisible() && self.loaded) { self.showInactive(); shownOnce = true; }
    if (shownOnce || self.isVisible()) keepAbove(nativeHandle(self.getNativeWindowHandle()), hwnd, state.foreground || drawMode);
  };
  const timer = setInterval(tick, WINDOW_TRACK_MS);
  self.trackWindow = tick;
  self.once('closed', () => clearInterval(timer));
}

// Monitor que o OBS está capturando: o escolhido na janela do OBS da sala, ou o principal.
// O id do monitor muda entre aberturas no Windows: achado pelo nome e pelo lugar, o id
// guardado é atualizado.
function obsDisplay() {
  if (config.obsDisplay === 'off') return null;
  if (config.obsDisplay == null || config.obsDisplay === '') return screen.getPrimaryDisplay();
  const display = findSavedDisplay(config.obsDisplay, screen.getAllDisplays());
  if (display && (typeof config.obsDisplay !== 'object' || config.obsDisplay.id !== String(display.id))) {
    config.obsDisplay = displayMemory(display);
    saveConfig();
  }
  return display;
}

function openObsOverlay() {
  if (overlayOwner === 'share' && overlay) return false; // a tela compartilhada pelo app tem prioridade
  return openOverlay(obsDisplay(), 'obs');
}

function overlayState() {
  const active = Boolean(overlay && !overlay.isDestroyed());
  return { enabled: pendingPreferences.overlay, share: active && overlayOwner === 'share', obs: active && overlayOwner === 'obs' };
}

function publishOverlayState() {
  toPage('desktop:overlay-state', overlayState());
  shortcuts.setActive(['draw'], Boolean(OVERLAY_SUPPORTED && overlay && !overlay.isDestroyed()));
  publishShortcutState();
}
function publishVisualMode() {
  toPage('desktop:visual-mode', pendingPreferences.visualMode);
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send('desktop:visual-mode', pendingPreferences.visualMode);
  settingsPanel?.visualModeChanged(pendingPreferences.visualMode);
}

function reconcileOverlays() {
  if (!pendingPreferences.overlay) closeOverlay();
  else if (shareWanted && shareDisplay()) openOverlay(shareDisplay(), 'share');
  else if (obsWanted) openObsOverlay();
  else closeOverlay();
  publishOverlayState();
}

// A tela do Electron pra um retângulo em pixels de verdade (o monitor virtual acabou de ligar:
// espera o Electron ver a tela nova).
async function displayForRect(rect) {
  const dip = process.platform === 'win32' && screen.screenToDipRect ? screen.screenToDipRect(null, rect) : rect;
  for (let i = 0; i < 40; i++) {
    const exact = screen.getAllDisplays().find((d) => Math.abs(d.bounds.x - dip.x) <= 2 && Math.abs(d.bounds.y - dip.y) <= 2);
    if (exact) return exact;
    await new Promise((r) => setTimeout(r, 150));
  }
  return null;
}
// Os monitores. Nos testes, de mentira (WSS_FAKE_DISPLAYS: uma lista de { id, bounds }), para
// a Ativa e a passagem de monitor terem mais de um no Xvfb.
function allDisplays() {
  if (process.env.WSS_FAKE_DISPLAYS) {
    try { return JSON.parse(process.env.WSS_FAKE_DISPLAYS).map((d) => ({ size: { width: d.bounds.width, height: d.bounds.height }, scaleFactor: 1, ...d })); } catch { return []; }
  }
  return screen.getAllDisplays();
}
function displayMatching(rect) {
  if (!process.env.WSS_FAKE_DISPLAYS) return screen.getDisplayMatching(rect);
  const overlap = (b) => Math.max(0, Math.min(b.x + b.width, rect.x + rect.width) - Math.max(b.x, rect.x))
    * Math.max(0, Math.min(b.y + b.height, rect.y + rect.height) - Math.max(b.y, rect.y));
  return allDisplays().reduce((best, d) => (!best || overlap(d.bounds) > overlap(best.bounds) ? d : best), null);
}
// Captura "Ativa": o worker avisou que foi pra outra tela. As marcações e o controle remoto vão
// junto (a camada por cima da tela muda de lugar).
function followCaptureDisplay(rect, token) {
  const active = gameCapture.active();
  if (!active || active.token !== token || active.kind !== 'follow') return;
  const dip = process.platform === 'win32' && screen.screenToDipRect ? screen.screenToDipRect(null, rect) : rect;
  const display = displayMatching(dip);
  if (!display) return;
  if (picked) picked.displayId = String(display.id);
  log('stream', __('Captura Ativa: foi para a tela {id} ({width}×{height})', { id: display.id, width: rect.width, height: rect.height }), 'info');
  if (overlay && !overlay.isDestroyed() && !moveInputDisplay(display)) return;
  toPage('desktop:game-capture', { type: 'display', token, displayId: String(display.id) });
}
// O vídeo tem a proporção da maior tela: uma tela de outra proporção chega com faixas pretas.
// A camada (marcações e controle remoto) cobre a mesma área do vídeo, faixas inclusive.
function moveInputDisplay(display) {
  if (!overlay || overlay.isDestroyed()) return false;
  const inputDisplay = snapshotInputDisplay({ id: display.id, bounds: followBounds(display) });
  if (!inputDisplay) return false;
  const now = overlay.inputDisplay?.bounds, next = inputDisplay.bounds;
  if (overlay.inputDisplay?.id === inputDisplay.id && now && ['x', 'y', 'width', 'height'].every((k) => now[k] === next[k])) return true;
  overlay.displayId = inputDisplay.id;
  overlay.inputDisplay = inputDisplay;
  overlay.setBounds(inputDisplay.bounds);
  return true;
}

// A área da captura "Ativa" pra uma tela: a tela, aumentada pra proporção do vídeo (a da
// maior tela, em pixels de verdade), centralizada.
function followBounds(display) {
  const b = display.bounds;
  const physical = (d) => d.size.width * d.scaleFactor * d.size.height * d.scaleFactor;
  const reference = allDisplays().reduce((best, d) => (physical(d) > physical(best) ? d : best), display);
  const out = reference.size.width / reference.size.height, own = b.width / b.height;
  if (Math.abs(own - out) < 0.01) return { ...b };
  if (own < out) { const width = Math.round(b.height * out); return { x: Math.round(b.x - (width - b.width) / 2), y: b.y, width, height: b.height }; }
  const height = Math.round(b.width / out);
  return { x: b.x, y: Math.round(b.y - (height - b.height) / 2), width: b.width, height };
}

function openOverlay(display, owner) {
  if (!OVERLAY_SUPPORTED || !display || !pendingPreferences.overlay) return false;
  // Na Ativa, a camada cobre a área do vídeo (faixas pretas inclusive), como nas trocas de tela.
  const follow = owner === 'share' && picked?.follow && display.bounds;
  // Numa janela: só a área dela (sem saber ainda, abre escondida no monitor).
  const windowed = owner === 'share' && picked?.kind === 'window' && picked.hwnd ? picked.hwnd : null;
  const area = windowed ? windowArea() : null;
  const inputDisplay = snapshotInputDisplay(follow ? { id: display.id, bounds: followBounds(display) } : area ? { id: display.id, bounds: area } : display);
  if (!inputDisplay) { closeOverlay(); return false; }
  closeOverlay();
  overlay = new BrowserWindow({
    ...inputDisplay.bounds,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    fullscreenable: false,
    alwaysOnTop: true,
    show: false,
    title: __('Web Screen Share (marcações)'),
    webPreferences: { preload: path.join(__dirname, 'overlay-preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  overlay.displayId = inputDisplay.id;
  overlay.inputDisplay = inputDisplay;
  overlay.window = windowed;
  overlayOwner = owner;
  overlay.setIgnoreMouseEvents(true);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  // Fora da captura: quem assiste já vê as marcações por cima do vídeo, no navegador.
  overlay.setContentProtection(true);
  const self = overlay;
  self.webContents.once('did-finish-load', () => {
    if (!self.isDestroyed() && overlay === self) {
      self.webContents.send('desktop:visual-mode', pendingPreferences.visualMode);
      toOverlay({ type: 'draw-mode', on: drawMode, hue: identity.hue, color: identity.color, style: identity.style });
      publishShortcutState(true); renderControlBanner();
    }
  });
  overlay.on('closed', () => {
    if (overlay !== self) return;
    if (controller) {
      setController(null);
      toPage('desktop:control-revoke');
    }
    setDrawMode(false);
    overlay = null;
    overlayOwner = null;
    publishOverlayState();
  });
  overlay.once('ready-to-show', () => {
    if (!overlay || overlay !== self) return;
    self.loaded = true;
    if (!windowed) self.showInactive();
    else self.trackWindow?.();
  });
  if (windowed) trackWindowOverlay(self, windowed);
  // O endereço do servidor: as fotos de perfil no mouse só podem vir dele.
  overlay.loadFile(path.join(PAGES, 'overlay.html'), { query: { server: config.server || '' } });
  publishOverlayState();
  return true;
}

// Sem dono: fecha qualquer uma. Com dono: só se a camada aberta for dele.
function closeOverlay(owner) {
  if (owner && overlayOwner !== owner) return;
  setDrawMode(false);
  if (controller) {
    setController(null);
    toPage('desktop:control-revoke');
  }
  const current = overlay;
  overlay = null;
  overlayOwner = null;
  if (current && !current.isDestroyed()) current.destroy();
  publishOverlayState();
}

// ---------- modo desenho: rabiscar a sua tela, ao vivo pra quem assiste ----------

// Enquanto ele está ligado, estas teclas valem em qualquer programa (a camada não pega
// o foco, pra não tirar o jogo da frente).
const DRAW_KEYS = [
  { id: 'drawExit', accelerator: 'Escape', keys: 'Esc', get label() { return __('Sair do desenho'); }, context: 'draw', action: () => setDrawMode(false) }, // i18n-ok
  { id: 'drawUndo', accelerator: 'CommandOrControl+Z', keys: process.platform === 'darwin' ? '⌘+Z' : 'Ctrl+Z', get label() { return __('Desfazer desenho'); }, context: 'draw', action: () => toOverlay({ type: 'draw-undo' }) },
  { id: 'drawClear', accelerator: 'Delete', keys: 'Del', get label() { return __('Limpar desenho'); }, context: 'draw', action: () => toOverlay({ type: 'draw-clear' }) }, // i18n-ok
];
const shortcutStatuses = new Map();
let shortcutRevision = 0, shortcutSerialized = '', shortcutPublished = 0;
const shortcuts = createShortcuts({ api: globalShortcut, definitions: [
  { id: 'draw', ...globalShortcut_('draw'), get label() { return GLOBAL_KEYS.draw.label; }, context: 'share', action: toggleDrawMode },
  { id: 'revoke', ...globalShortcut_('revoke'), get label() { return GLOBAL_KEYS.revoke.label; }, context: 'control', action: revokeByShortcut },
  // Os da voz valem só com você na voz (a sala avisa: desktop:voice-keys).
  { id: 'mic', ...globalShortcut_('mic'), get label() { return GLOBAL_KEYS.mic.label; }, context: 'voice', action: () => toPage('desktop:voice-key', { type: 'mic' }) },
  { id: 'deafen', ...globalShortcut_('deafen'), get label() { return GLOBAL_KEYS.deafen.label; }, context: 'voice', action: () => toPage('desktop:voice-key', { type: 'deafen' }) },
  // Os dos clipes valem sempre (a sala salva o que estiver gravando).
  { id: 'clipAll', ...globalShortcut_('clipAll'), get label() { return GLOBAL_KEYS.clipAll.label; }, context: 'always', action: () => toPage('desktop:clip-key', { type: 'all' }) },
  { id: 'clipOwn', ...globalShortcut_('clipOwn'), get label() { return GLOBAL_KEYS.clipOwn.label; }, context: 'always', action: () => toPage('desktop:clip-key', { type: 'own' }) },
  ...DRAW_KEYS,
], onChange(rows) {
  for (const row of rows) {
    if (['unavailable', 'release-failed'].includes(row.status) && shortcutStatuses.get(row.id) !== row.status)
      log('system', row.status === 'release-failed' ? __('Não foi possível liberar o atalho {keys}.', { keys: row.keys }) : __('Não foi possível registrar o atalho {keys}. Verifique conflitos com outros programas.', { keys: row.keys }), 'warn');
    shortcutStatuses.set(row.id, row.status);
  }
  publishShortcutState();
} });
function shortcutState() {
  const value = { entries: shortcuts.snapshot(), drawing: drawMode, drawAvailable: Boolean(overlay && !overlay.isDestroyed()),
    controlling: Boolean(controller), emergencyPolling: Boolean(controller && keyState() && globalBinding('revoke')), overlaySupported: OVERLAY_SUPPORTED };
  const serialized = JSON.stringify(value);
  if (serialized !== shortcutSerialized) { shortcutSerialized = serialized; shortcutRevision++; }
  return { ...value, revision: shortcutRevision };
}
function publishShortcutState(force = false) {
  const state = shortcutState();
  if (!force && state.revision === shortcutPublished) return;
  shortcutPublished = state.revision;
  settingsPanel?.shortcutsChanged(state);
  // A sala mostra as teclas escolhidas (a lista de atalhos e o aviso do controle remoto).
  toPage('desktop:shortcut-keys', { revoke: globalKeyText(globalBinding('revoke')), draw: globalKeyText(globalBinding('draw')) });
  toOverlay({ type: 'draw-shortcuts', availability: Object.fromEntries(state.entries.map(row => [row.id, row.status === 'registered'])) });
}
function shortcutAction(action) {
  // Trocar a tecla de um atalho global: { type: 'set', id, binding } ou { type: 'reset' }.
  if (action && typeof action === 'object') {
    const ids = action.type === 'reset' ? Object.keys(GLOBAL_KEYS) : [action.id];
    if (action.type === 'set') {
      if (!Object.hasOwn(GLOBAL_KEYS, action.id)) throw new Error(__('Atalho inválido.'));
      const binding = action.binding === null ? null : String(action.binding || '');
      if (binding !== null && !Keys.globalSafe(binding)) throw new Error(__('Use Ctrl ou Alt junto com a tecla, ou uma tecla F.'));
      if (binding) {
        const other = Object.keys(GLOBAL_KEYS).find((id) => id !== action.id && globalBinding(id) === binding);
        if (other) throw new Error(__('Esse atalho já é de {label}.', { label: GLOBAL_KEYS[other].label }));
        const drawKey = DRAW_KEYS.find((k) => Keys.accelerator(binding) === k.accelerator);
        if (drawKey) throw new Error(__('Esse atalho já é de {label}.', { label: drawKey.label }));
      }
      config.shortcuts = { ...(config.shortcuts || {}), [action.id]: binding };
    } else if (action.type === 'reset') {
      delete config.shortcuts;
    } else throw new Error(__('Ação de atalho inválida.'));
    saveConfig();
    for (const id of ids) shortcuts.rebind(id, globalShortcut_(id));
    renderControlBanner();
    publishShortcutState(); return shortcutState();
  }
  if (action === 'retry') { shortcuts.retry(); renderControlBanner(); }
  else if (action === 'draw-toggle') {
    if (!overlay || overlay.isDestroyed()) throw new Error(__('Inicie uma transmissão com marcações para desenhar.'));
    toggleDrawMode();
  } else if (action === 'revoke') revokeByShortcut();
  else throw new Error(__('Ação de atalho inválida.'));
  publishShortcutState(); return shortcutState();
}

function toOverlay(event) {
  if (overlay && !overlay.isDestroyed()) overlay.webContents.send('overlay:event', event);
}

// O que você rabiscou vai pra página da sala, que manda pra quem assiste a transmissão
// dona da camada (a tela compartilhada pelo app ou a do OBS).
function toRoom(message) {
  if (mainWindow && !mainWindow.isDestroyed() && overlayOwner) {
    mainWindow.webContents.send('desktop:local-draw', { ...message, owner: overlayOwner });
  }
}

function setDrawMode(on) {
  const next = Boolean(on) && Boolean(overlay) && !overlay.isDestroyed();
  if (next === drawMode) return;
  drawMode = next;
  if (overlay && !overlay.isDestroyed()) overlay.setIgnoreMouseEvents(!drawMode);
  shortcuts.setActive(DRAW_KEYS.map(key => key.id), drawMode);
  toOverlay({ type: 'draw-mode', on: drawMode, hue: identity.hue, color: identity.color, style: identity.style });
  if (!drawMode) toRoom({ type: 'clear' }); // saindo, os rabiscos somem pra todo mundo
  publishShortcutState();
}

function toggleDrawMode() {
  if (overlay && !overlay.isDestroyed()) {
    setDrawMode(!drawMode);
    return;
  }
  if (Notification.isSupported()) {
    new Notification({
      title: 'Web Screen Share',
      body: OVERLAY_SUPPORTED
        ? __('Para desenhar na sua tela, transmita a tela inteira pelo app.')
        : __('Desenhar na tela não funciona neste sistema.'),
      icon: ICON,
    }).show();
  }
}

const fromOverlay = (event) => Boolean(overlay) && !overlay.isDestroyed() && event.sender === overlay.webContents;

ipcMain.on('overlay:draw', (event, data) => {
  if (!fromOverlay(event) || !drawMode || !data || !Array.isArray(data.points)) return;
  const points = data.points.filter((v) => Number.isFinite(v)).map((v) => Math.min(1, Math.max(0, v)));
  toRoom({
    type: 'draw', id: Number(data.id) || 0, points, end: Boolean(data.end),
    hue: Number.isInteger(data.hue) ? data.hue : identity.hue,
    color: HEX_COLOR.test(data.color || '') ? data.color : undefined,
    arrow: data.arrow === true, // Shift + arrastar: termina numa flecha
  });
});
ipcMain.on('overlay:undo', (event, id) => {
  if (fromOverlay(event)) toRoom({ type: 'undo', id: Number(id) || 0 });
});
ipcMain.on('overlay:clear', (event) => {
  if (fromOverlay(event)) toRoom({ type: 'clear' });
});
ipcMain.on('overlay:exit', (event) => {
  if (fromOverlay(event)) setDrawMode(false);
});

// ---------- controle remoto ----------

let inputGeneration = 0, inputRecoveryReady = false, inputFailedAt = -Infinity, inputQuitting = false;
const getInput = (retry = false) => {
  if (inputQuitting) return null;
  if (input?.available?.() === false) {
    if (!retry || controller || !inputRecoveryReady || performance.now() - inputFailedAt < 1000) return null;
    input = undefined;
  }
  if (input === undefined) {
    const generation = ++inputGeneration;
    inputRecoveryReady = false;
    input = createInput({ onFailure(reason) {
      if (generation !== inputGeneration) return;
      inputFailedAt = performance.now();
      setController(null); toPage('desktop:control-revoke');
      toPage('desktop:input-error', __('{reason} Controle interrompido.', { reason }));
    } });
    input?.settled?.then(ok => {
      if (generation !== inputGeneration) return;
      inputRecoveryReady = ok === true;
      if (!ok) toPage('desktop:input-error', __('Não foi possível liberar as teclas e botões. O controle ficou bloqueado. Reinicie o app.'));
    });
  }
  return input;
};

// Ponto da tela transmitida (0 a 1) em pixels de verdade do monitor.
// Ponto da tela (em DIP, como o Electron conta) pra uma posição de 0 a 1 no monitor.
function toScreen(display, x, y) {
  const b = display.bounds;
  return {
    x: b.x + Math.min(1, Math.max(0, Number(x) || 0)) * (b.width - 1),
    y: b.y + Math.min(1, Math.max(0, Number(y) || 0)) * (b.height - 1),
  };
}

// O mouse do Windows anda em pixels de verdade (com escala de tela, DIP ≠ pixel).
const toDevice = (point) => (process.platform === 'win32' ? screen.dipToScreenPoint(point) : point);

// ---- você tem prioridade no seu mouse
// Mexeu no seu mouse de verdade enquanto alguém controla: o controle pausa até 1,5 s
// depois do seu último movimento (e solta o que a pessoa estava apertando). Dá pra saber
// que foi você porque o mouse sai de onde o controle (ou a última olhada) deixou.
const LOCAL_PRIORITY_MS = 1500;
const CONTROL_TICK_MS = 50;
const NEAR = 3; // DIP (arredondamento da escala de tela)
let recentMoves = []; // onde o controle pôs o mouse nos últimos instantes: { x, y, at } (DIP)
// Mouse por movimento: o total que cada pessoa já mandou; aplica só a diferença.
const relativeBase = new Map();
const RELATIVE_JUMP = 4000; // mais que isso de uma vez: recomeça a conta (não dá um tranco)
// No movimento relativo não dá para saber onde o mouse vai parar (o Windows aplica a
// aceleração, e o movimento chega depois do envio). Enquanto ele chega, e um pouco depois,
// o mouse andando é de quem controla; parado esse tempo, volta a comparar com a posição.
const RELATIVE_SETTLE_MS = 150;
let relativeUntil = 0;
let lastCursor = null; // onde o mouse estava na última olhada
let localUntil = 0;
let localPaused = false;
let controlTimer = null;
let revokeKeysWereDown = false;

function localActive() {
  const now = Date.now();
  const p = screen.getCursorScreenPoint();
  recentMoves = recentMoves.filter((m) => now - m.at < 600);
  const near = (a) => Math.abs(p.x - a.x) <= NEAR && Math.abs(p.y - a.y) <= NEAR;
  if (now < relativeUntil || recentMoves.some(near)) {
    lastCursor = p; // onde o controle pôs
  } else if (lastCursor && near(lastCursor)) {
    // parado (ou tremidinha): continua comparando com o mesmo ponto
  } else if (lastCursor || recentMoves.length) {
    lastCursor = p;
    localUntil = now + LOCAL_PRIORITY_MS;
    if (!localPaused) {
      localPaused = true;
      if (input) input.releaseAll(); // nada da pessoa fica apertado enquanto você mexe
      renderControlBanner();
    }
  } else {
    lastCursor = p;
  }
  return now < localUntil;
}

function controlTick() {
  if (!controller) return;
  for (const [id, at] of controlPulses) if (Date.now() - at > 750) {
    resetPeerInput(id); controlPulses.delete(id);
  }
  localActive();
  if (localPaused && Date.now() >= localUntil) {
    localPaused = false;
    renderControlBanner();
  }
  // O atalho de revogar lido direto do teclado (Windows), além do registrado.
  const revokeKey = globalBinding('revoke');
  const down = Boolean(revokeKey && keyState()?.down(Keys.virtualKeys(revokeKey)));
  if (down && !revokeKeysWereDown) revokeByShortcut();
  revokeKeysWereDown = down;
}

// Ctrl+Shift+X: para na hora, aqui mesmo, e avisa a sala (a pessoa perde o botão).
function revokeByShortcut() {
  if (!controller) return;
  setController(null);
  toPage('desktop:control-revoke');
}

function renderControlBanner() {
  toOverlay({
    type: 'control',
    on: Boolean(controller),
    name: controller && controller.name,
    hue: controller && controller.hue,
    paused: localPaused,
    shortcut: shortcuts.registered('revoke') || Boolean(keyState() && globalBinding('revoke')),
    shortcutKeys: globalKeyText(globalBinding('revoke')),
  });
}

function setController(next) {
  const wasOn = Boolean(controller);
  const previousPeople = controlPeople;
  const people = Array.isArray(next?.people) ? next.people.slice(0, 16) : [];
  for (const [id, devices] of previousPeople) {
    const replacement = people.find(p => p.id === id);
    const changedSession = !replacement || (replacement.session || '') !== (controlSessions.get(id) || '');
    const revoked = { keyboard: devices.keyboard && (changedSession || !replacement.devices?.keyboard),
      mouse: devices.mouse && (changedSession || !replacement.devices?.mouse) };
    input?.releaseDevices?.(revoked);
    if (devices.gamepad && (changedSession || !replacement.devices?.gamepad)) gamepads.neutralize?.(id);
    if (changedSession) controlPulses.delete(id);
  }
  nativeInputBudget.retain(people);
  controlPeople = new Map(people.filter((p) => typeof p.id === 'string').map((p) => [p.id, gamepadModel.permissions(p.devices)]));
  controlSessions = new Map(people.filter((p) => typeof p.id === 'string' && typeof p.session === 'string').map((p) => [p.id, p.session]));
  commandReceiver.sync(people);
  for (const id of controlPulses.keys()) if (!controlPeople.has(id)) controlPulses.delete(id);
  gamepads.retain(new Set([...controlPeople].filter(([, devices]) => devices.gamepad).map(([id]) => id)));
  for (const id of gamepadReceivers.keys()) if (!controlPeople.get(id)?.gamepad) {
    gamepadReceivers.delete(id); toPage('desktop:gamepad-state', { id, connected: false });
  }
  controller = next && next.name ? { name: String(next.name).slice(0, 40), hue: Number(next.hue) || 0 } : null;
  if (wasOn && !controller && input) input.releaseAll(); // nada fica apertado
  if (controller && !wasOn) {
    recentMoves = [];
    relativeUntil = 0;
    lastCursor = null;
    localUntil = 0;
    localPaused = false;
    revokeKeysWereDown = false;
    getInput();
    shortcuts.setActive(['revoke'], true);
    clearInterval(controlTimer);
    controlTimer = setInterval(controlTick, CONTROL_TICK_MS);
  } else if (!controller && wasOn) {
    clearInterval(controlTimer);
    controlTimer = null;
    localPaused = false;
    shortcuts.setActive(['revoke'], false);
  }
  for (const id of [...controlModes]) if (!controller || !controlPeople.get(id)?.mouse) { controlModes.delete(id); controlLooks.delete(id); controlRelative.delete(id); forgetRelative(id); }
  updateRemoteCursorTimer();
  renderControlBanner();
  publishShortcutState();
}

// ---- um mouse só (veja controlModes)
function getSystemCursor() {
  if (systemCursor === undefined) {
    try { systemCursor = createSystemCursor({ markerFile: path.join(app.getPath('userData'), 'cursor-hidden') }); } catch { systemCursor = null; }
  }
  return systemCursor;
}
const mouseControllers = () => [...controlModes].filter((id) => controlPeople.get(id)?.mouse);
// Com mais de uma pessoa no mouse, o desenho é o de quem mexeu por último.
function activeMouseController() {
  const list = mouseControllers();
  return list.includes(lastMouseFrom) ? lastMouseFrom : list[list.length - 1] || null;
}
function cleanLook(look) {
  if (!look || typeof look !== 'object') return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : null);
  let style = null;
  try { const raw = JSON.stringify(look.style); if (raw && raw.length <= 20000) style = JSON.parse(raw); } catch {}
  return { name: str(look.name, 40), letter: str(look.letter, 2), hue: Number.isFinite(look.hue) ? look.hue : 0,
    color: str(look.color, 9), style, avatar: str(look.avatar, 2048), frame: str(look.frame, 16), frameImg: str(look.frameImg, 2048) };
}
// O clique/rolagem de quem controla, no mouse dela na sua tela (o mesmo efeito da sala).
let lastWheelFx = 0;
function localClick(kind) {
  if (!localCursorDrawn) return;
  if (!['left', 'middle', 'right'].includes(kind)) { // rodinha: um efeito a cada 150 ms, como na sala
    if (Date.now() - lastWheelFx < 150) return;
    lastWheelFx = Date.now();
  }
  toOverlay({ type: 'local-click', kind });
}
function sharedDisplay() {
  if (overlayOwner !== 'share' || !overlay || overlay.isDestroyed()) return null;
  return allDisplays().find((d) => d.id === overlay.displayId) || null;
}
function syncRemoteCursor() {
  const cursor = getSystemCursor();
  const p = screen.getCursorScreenPoint();
  const display = sharedDisplay();
  const b = display && display.bounds;
  const inside = Boolean(b) && p.x >= b.x && p.y >= b.y && p.x < b.x + b.width && p.y < b.y + b.height;
  // Você mexendo no mouse (prioridade) ou ele fora da tela transmitida: o seu volta na hora.
  const hide = Boolean(cursor) && Boolean(controller) && !localPaused && inside && mouseControllers().length > 0;
  try {
    if (hide) cursor.hide();
    else if (cursor) cursor.restore();
  } catch (err) {
    console.error('Cursor do sistema:', err.message);
  }
  // O formato agora, pra quem controla (só manda quando muda).
  if (cursor && controller && mouseControllers().length) {
    let shape = null;
    try { shape = cursor.shape(); } catch {}
    if (shape && shape !== lastCursorShape) {
      lastCursorShape = shape;
      toPage('desktop:cursor-shape', shape);
    }
  }
  if (cursor && controller && mouseControllers().length) noteCaptured(Boolean(cursor.captured?.()));
  sendControlPositions(p);
  // Na camada (fora da captura): o mouse, pra você ver onde ele está. Com o perfil de quem
  // controla, o mouse dela (setinha, foto, rastro); sem (sala de antes), a seta do Windows.
  const who = hide ? activeMouseController() : null;
  const drawn = hide ? `${Math.round(p.x)}|${Math.round(p.y)}|${lastCursorShape}|${who}` : '';
  if (drawn === localCursorDrawn) return;
  localCursorDrawn = drawn;
  if (hide) toOverlay({ type: 'local-cursor', x: (p.x - b.x) / b.width, y: (p.y - b.y) / b.height, shape: lastCursorShape || 'default', id: who, look: controlLooks.get(who) || null });
  else toOverlay({ type: 'local-cursor', gone: true });
}
function updateRemoteCursorTimer() {
  const on = Boolean(controller) && mouseControllers().length > 0;
  if (on && !remoteCursorTimer) {
    remoteCursorTimer = setInterval(syncRemoteCursor, REMOTE_CURSOR_MS);
    syncRemoteCursor();
  } else if (!on && remoteCursorTimer) {
    clearInterval(remoteCursorTimer);
    remoteCursorTimer = null;
    syncRemoteCursor(); // devolve o mouse e apaga o da camada
  }
}
function restoreSystemCursor() {
  try { if (systemCursor) systemCursor.restore(); } catch {}
}

process.on('exit', restoreSystemCursor); // nunca fica escondido depois que o app fecha

// ---- um jogo prendeu o mouse (no automático, quem controla troca para movimento)
// Só vale depois de um instante igual: menus e telas de carregamento ficam trocando.
let capturedSent = null; // o que quem controla sabe (null: mandar de novo)
let capturedSeen = { state: false, since: 0 };
function noteCaptured(state) {
  const now = Date.now();
  if (state !== capturedSeen.state) capturedSeen = { state, since: now };
  if (state === capturedSent || now - capturedSeen.since < (state ? 150 : 400)) return;
  capturedSent = state;
  toPage('desktop:cursor-captured', state);
}

// ---- por movimento: a posição do mouse vai para quem controla
// Quem controla por movimento desenha o mouse na sala, sem o atraso do vídeo: vai a posição
// do mouse na área do vídeo junto com o total de movimento que ela já inclui (a sala soma o
// que mandou depois). Os dois só combinam em dois momentos: logo antes de aplicar um
// movimento novo (o anterior já andou) e com o mouse parado há POSITION_SETTLE_MS.
const controlRelative = new Set(); // quem controla por movimento (ids da sala)
// quem controla -> { rx, ry, at, sample }: o total mais novo entregue ao Windows (at: quando;
// 0 = não mexeu no mouse) e a última posição conhecida com o total que ela inclui
const relativeState = new Map();
const positionSent = new Map(); // quem controla -> { key, at }
const POSITION_BEFORE_MS = 2;
const POSITION_SETTLE_MS = 8;
const POSITION_KEEPALIVE_MS = 500;
function sampleBeforeRelative(id) {
  const state = relativeState.get(id);
  if (!controlRelative.has(id) || state?.rx === undefined || (state.at && Date.now() - state.at < POSITION_BEFORE_MS)) return;
  const p = screen.getCursorScreenPoint();
  state.sample = { x: p.x, y: p.y, rx: state.rx, ry: state.ry };
}
function noteRelative(id, msg, moved) {
  const state = relativeState.get(id) || {};
  state.rx = msg.rx; state.ry = msg.ry; state.at = moved ? Date.now() : 0;
  relativeState.set(id, state);
}
function forgetRelative(id) {
  relativeState.delete(id);
  positionSent.delete(id);
}
function sendControlPositions(p) {
  if (!controlRelative.size || !overlay || overlay.isDestroyed() || !overlay.inputDisplay) return;
  const b = overlay.inputDisplay.bounds, now = Date.now();
  for (const id of controlRelative) {
    const session = controlSessions.get(id);
    if (!session || !controlPeople.get(id)?.mouse || nativeInputBudget.blocked(id)) continue;
    const state = relativeState.get(id);
    let sample = state?.sample || null;
    if (state?.rx === undefined) sample = { x: p.x, y: p.y }; // nada de movimento ainda
    else if (!state.at || now - state.at >= POSITION_SETTLE_MS) sample = { x: p.x, y: p.y, rx: state.rx, ry: state.ry };
    if (!sample) continue;
    const x = (sample.x - b.x) / Math.max(1, b.width - 1), y = (sample.y - b.y) / Math.max(1, b.height - 1);
    const out = !(x >= 0 && x <= 1 && y >= 0 && y <= 1);
    const key = [sample.x, sample.y, sample.rx, sample.ry, b.x, b.y, b.width, b.height].join('|');
    const last = positionSent.get(id);
    if (last?.key === key && now - last.at < POSITION_KEEPALIVE_MS) continue;
    positionSent.set(id, { key, at: now });
    commandReceiver.event('cursor', { from: id, session, w: b.width, h: b.height,
      ...(out ? { out: true } : { x, y }), ...(sample.rx === undefined ? {} : { rx: sample.rx, ry: sample.ry }) });
  }
}

function windowShown() { return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized()); }
function toPage(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, data);
}

function readGamepadProfiles() { return Object.fromEntries(Object.entries(config.gamepadProfiles || {}).slice(0, 32).map(([id, p]) => [id, gamepadModel.profile(p)])); }
function saveGamepadProfile(value) {
  if (typeof value?.id !== 'string' || !value.id || value.id.length > 512) throw new Error(__('Controle inválido.'));
  const previous = config.gamepadProfiles;
  const profiles = readGamepadProfiles(); delete profiles[value.id];
  config.gamepadProfiles = Object.fromEntries([...Object.entries(profiles).slice(-31), [value.id, gamepadModel.profile(value.profile)]]);
  if (!saveConfig()) { config.gamepadProfiles = previous; throw new Error(__('Não foi possível salvar o gamepad.')); }
  const updated = readGamepadProfiles();
  toPage('desktop:gamepad-profiles', updated);
  settingsPanel?.gamepadProfilesChanged?.(updated);
  return { ok: true };
}
ipcMain.handle('desktop:gamepad-profiles', (event) => fromServer(event) ? readGamepadProfiles() : {});
ipcMain.handle('desktop:gamepad-profile-save', (event, value) => { if (!fromServer(event)) throw new Error(__('Não permitido.')); return saveGamepadProfile(value); });

ipcMain.handle('desktop:network-diagnostics', (event) => {
  if (!fromServer(event)) return { available: false, reason: __('Origem não autorizada.') };
  return networkDiagnostics.inspect(config.server);
});
// O PC no teste de conexão: rede, Wi-Fi, DNS e TCP até o servidor (sem endereços).
const connectionInfo = require('./connection-info').createConnectionInfo({
  onBattery: () => { try { return powerMonitor.isOnBatteryPower(); } catch { return null; } },
  resolveProxy: (url) => session.defaultSession.resolveProxy(url),
});
ipcMain.handle('desktop:connection-info', async (event) => {
  if (!fromServer(event)) return null;
  const info = await connectionInfo.inspect(config.server);
  return { ...info, app: { version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome,
    hardwareAcceleration: activePreferences.hardwareAcceleration !== false } };
});
// CGNAT, NAT duplo e VPN no caminho; no Tailscale, a rota de cada ligação (só classes, sem IPs).
const netPath = require('./net-path').createNetPath();
const { isIP: isIpAddress } = require('node:net');
let netPathRunning = null;
ipcMain.handle('desktop:net-path', (event) => {
  if (!fromServer(event)) return null;
  netPathRunning ||= netPath.inspect(config.server).finally(() => { netPathRunning = null; });
  return netPathRunning;
});
ipcMain.handle('desktop:net-peers', (event, request) => {
  if (!fromServer(event)) return null;
  const ips = (list) => (Array.isArray(list) ? list : []).filter((ip) => typeof ip === 'string' && isIpAddress(ip.replace(/%.*$/, ''))).slice(0, 12);
  return netPath.peers({ locals: ips(request?.locals), remotes: ips(request?.remotes) });
});
// Monitoramento ligado pela administração, com a permissão de quem está neste PC (monitor.js): a
// sala liga, lê os números de poucos em poucos segundos e desliga.
const monitor = require('./monitor').createMonitor({
  relays: [['stream', obsLocal], ['camera', cameraRelay]], activity, gpu: gpuTelemetry,
  metrics: () => app.getAppMetrics(), wifi: () => connectionInfo.wifi(), targets: (origin) => netPath.targets(origin),
  info: async () => {
    const [pc, route] = await Promise.all([connectionInfo.inspect(config.server), (netPathRunning ||= netPath.inspect(config.server).finally(() => { netPathRunning = null; })).catch(() => null)]);
    return { app: { version: app.getVersion(), electron: process.versions.electron }, pc, route };
  },
});
ipcMain.handle('desktop:monitor', (event, value) => {
  if (!fromServer(event) || event.senderFrame !== event.sender.mainFrame) throw new Error(__('Origem não autorizada.'));
  if (value?.type === 'start') {
    const port = Number(value.port);
    log('system', __('Monitoramento ligado pela administração.'));
    return monitor.start({ origin: config.server, probe: Number.isInteger(port) && port > 0 && port < 65536 ? { port } : null });
  }
  if (value?.type === 'read') return monitor.read();
  if (value?.type === 'log') return monitor.log();
  if (monitor.active()) log('system', __('Monitoramento desligado.'));
  monitor.stop();
  return true;
});
let mediaCapabilities = null;
let mediaCapabilitiesAt = 0;
ipcMain.handle('desktop:media-capabilities', async (event) => {
  if (!fromServer(event)) return null;
  if (Date.now() - mediaCapabilitiesAt > 60000) mediaCapabilities = null;
  if (!mediaCapabilities) mediaCapabilities = (async () => {
    mediaCapabilitiesAt = Date.now();
    const features = app.getGPUFeatureStatus();
    let info, timer;
    // O modo basic pode listar todos os adaptadores como inativos. Complete
    // identifica o adaptador do renderer; ausência não autoriza adivinhá-lo.
    try { info = await Promise.race([app.getGPUInfo('complete'), new Promise(resolve => { timer = setTimeout(resolve, 3000); })]); }
    catch {}
    finally { clearTimeout(timer); }
    return { features: { video_encode: features.video_encode || null, video_decode: features.video_decode || null,
      gpu_compositing: features.gpu_compositing || null }, devices: (info?.gpuDevice || []).slice(0, 4).map(d => ({
      vendorId: d.vendorId, deviceId: d.deviceId, active: d.active === true })) };
  })();
  const basic = await mediaCapabilities;
  const telemetry = await gpuTelemetry.read();
  const active = basic.devices.filter(d => d.active && d.vendorId === 0x10de);
  for (const device of telemetry.devices) device.active = active.length === 1 && active[0].deviceId === device.deviceId
    && telemetry.devices.filter(d => d.deviceId === device.deviceId).length === 1;
  return { ...basic, telemetry };
});
ipcMain.handle('desktop:caps', (event) => {
  if (!fromServer(event)) return {};
  return { gamepad: gamepads.status(), overlay: OVERLAY_SUPPORTED, control: OVERLAY_SUPPORTED && pendingPreferences.overlay && Boolean(getInput(true)) };
});
ipcMain.handle('desktop:overlay-state', (event) => fromServer(event) ? overlayState() : null);

ipcMain.on('desktop:control-state', (event, data) => {
  if(!fromServer(event))return;
  if(data?.on && pendingPreferences.overlay && overlay) return setController(data);
  if(data?.on && obsLocal.active() && Array.isArray(data.people)) {
    const people=data.people.filter(p=>p.devices?.gamepad).map(p=>({...p,devices:{gamepad:true,keyboard:false,mouse:false}}));
    if(people.length)return setController({...data,people});
  }
  setController(null);
});
// "Só o som deste programa": a página pergunta se ele está vindo (e para no fim).
ipcMain.handle('desktop:window-audio', (event) => (fromServer(event) ? windowAudio.status() : { wanted: false }));
ipcMain.on('desktop:window-audio-stop', (event) => { if (fromServer(event)) windowAudio.stop(); });

// Wallpapers (wallpapers.js): a pasta fixa nos dados do app, a lista, os arquivos que você escolhe
// nas opções de cada um e o som do app para os que reagem ao som.
const wallpapers = require('./wallpapers').createWallpapers({ dir: path.join(app.getPath('userData'), 'wallpapers'),
  picks: { get: () => config.wallpaperPicks, set: (list) => { config.wallpaperPicks = list; saveConfig(); } } });
// Wallpapers para baixar (Configurações › Aparência): fontes do GitHub; a rede do Chromium
// (segue o proxy do sistema).
const wallpaperStore = require('./wallpaper-store').createWallpaperStore({
  dir: wallpapers.dir, fetch: (url, opts) => net.fetch(url, opts), userAgent: `web-screen-share/${app.getVersion()}`,
  // Testes: WSS_FAKE_GITHUB=http://127.0.0.1:porta responde no lugar do GitHub.
  ...(process.env.WSS_FAKE_GITHUB ? { rewrite: (url) => url.replace(/^https:\/\/api\.github\.com\//, `${process.env.WSS_FAKE_GITHUB}/api/`)
    .replace(/^https:\/\/(raw|media)\.githubusercontent\.com\//, `${process.env.WSS_FAKE_GITHUB}/$1/`) } : {}),
  state: { get: () => config.wallpaperStore || null, set: (value) => { config.wallpaperStore = value; saveConfig(); } },
});
ipcMain.handle('desktop:window-shown', (event) => (fromServer(event) ? windowShown() : true));
ipcMain.handle('desktop:wallpapers', (event) => (fromServer(event) ? { dir: wallpapers.ensure(), items: wallpapers.catalog() } : null));
ipcMain.handle('desktop:wallpapers-open', async (event) => {
  if (!fromServer(event)) return { ok: false };
  const error = await shell.openPath(wallpapers.ensure());
  return error ? { ok: false, error: __('Não foi possível abrir a pasta.') } : { ok: true };
});
// Uma opção de arquivo ou de pasta de um wallpaper: a janela do Windows; o escolhido fica liberado.
ipcMain.handle('desktop:wallpaper-pick', async (event, value) => {
  if (!fromServer(event)) return null;
  const folder = value?.kind === 'directory';
  const type = String(value?.fileType || '').toLowerCase();
  const filters = folder ? [] : type === 'video' ? [{ name: __('Vídeos'), extensions: ['mp4', 'webm', 'm4v', 'ogv', 'mov'] }]
    : type === 'image' ? [{ name: __('Imagens'), extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp'] }]
      : [{ name: __('Imagens e vídeos'), extensions: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'mp4', 'webm', 'm4v', 'ogv', 'mov'] }];
  const res = await dialog.showOpenDialog(mainWindow, { properties: [folder ? 'openDirectory' : 'openFile'], filters });
  if (res.canceled || !res.filePaths[0]) return null;
  return { path: wallpapers.addPick(res.filePaths[0], folder ? 'directory' : 'file') };
});
ipcMain.handle('desktop:wallpaper-folder', (event, value) => (fromServer(event) ? wallpapers.folder(value?.path) : null));
ipcMain.handle('desktop:wallpaper-file', (event, value) => {
  if (!fromServer(event) || typeof value?.path !== 'string' || !wallpapers.allowed(value.path)) return null;
  return { url: wallpapers.pickUrl(value.path) };
});
ipcMain.handle('desktop:app-audio', async (event, on) => {
  if (!fromServer(event)) return { ok: false };
  if (!on) { appAudio.stop(); return { ok: true }; }
  if (!appAudio.supported) return { error: __('Disponível no Windows 10 2004 ou mais novo.') };
  appAudio.startApp(process.pid);
  return appAudio.status();
});

// Quem controla ligou/desligou o modo controle em cima da sua transmissão.
ipcMain.on('desktop:control-mode', (event, data) => {
  if (!fromServer(event) || !data || typeof data.from !== 'string') return;
  if (data.on === true && controller && controlPeople.get(data.from)?.mouse) {
    controlModes.add(data.from);
    if (data.relative === true) controlRelative.add(data.from); else controlRelative.delete(data.from);
    positionSent.delete(data.from); // a posição vai na hora
    const look = cleanLook(data.look);
    if (look) controlLooks.set(data.from, look); else controlLooks.delete(data.from);
    lastCursorShape = null; // manda o formato de novo pra quem entrou
    capturedSent = null; // e se um jogo prendeu o mouse
    localCursorDrawn = ''; // e redesenha com o mouse dela
  } else { controlModes.delete(data.from); controlLooks.delete(data.from); controlRelative.delete(data.from); forgetRelative(data.from); }
  updateRemoteCursorTimer();
});

// Você controlando por coordenada: o mouse de lá passou de monitor e o seu vai para o mesmo
// lugar da imagem nova. Só dentro desta janela, com ela em foco, e no máximo 10 vezes por
// segundo (a página não leva o seu mouse para outro lugar).
let lastWarpAt = 0;
ipcMain.handle('desktop:warp-pointer', (event, point) => {
  if (!fromServer(event) || !Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return false;
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed() || !win.isFocused() || Date.now() - lastWarpAt < 100) return false;
  const b = win.getContentBounds(), zoom = event.sender.getZoomFactor() || 1;
  const x = b.x + point.x * zoom, y = b.y + point.y * zoom;
  if (x < b.x || y < b.y || x >= b.x + b.width || y >= b.y + b.height) return false;
  const device = getInput();
  if (!device) return false;
  lastWarpAt = Date.now();
  const target = toDevice({ x, y });
  device.move(target.x, target.y);
  return true;
});

// A permissão e o formato são conferidos aqui também: o DataChannel não passa
// pela validação do servidor e a página não pode fornecer coordenadas arbitrárias.
function resetPeerInput(id) {
  relativeBase.delete(id);
  forgetRelative(id);
  crossHolds.delete(id);
  const devices = controlPeople.get(id);
  if (!devices) return;
  input?.releaseDevices?.(devices);
  if (devices.gamepad) gamepads.neutralize?.(id);
}
function validPeerSession(msg, allowLegacy=false) {
  return msg && typeof msg.from === 'string' && controlPeople.has(msg.from)
    && commandBatch.matchesSession(msg,controlSessions.get(msg.from),allowLegacy);
}
function receiveControlPulse(msg) {
  if (controller && validPeerSession(msg)
    && nativeInputBudget.accept(msg.from, msg.session, 'metadata')) controlPulses.set(msg.from, Date.now());
}
function receiveControlReset(msg) {
  if (validPeerSession(msg) && nativeInputBudget.accept(msg.from, msg.session, 'metadata')) {
    resetPeerInput(msg.from); controlPulses.delete(msg.from);
  }
}
// ---- por coordenada: passar para o monitor vizinho
// O mouse de quem controla encostou na borda do vídeo indo para fora. Na captura Ativa, se
// outro monitor está colado nesse lado, o mouse de lá vai para ele (a captura vai junto) e
// quem controla recebe o ponto novo, para o mouse dela ir para o mesmo lugar da imagem. Até
// lá, o ponto na borda de onde ela veio não vale (senão o mouse volta para a outra ponta).
const crossHolds = new Map(); // quem controla -> { dir, until }
const CROSS_HOLD_MS = 600;
function crossMonitor(from, dir, device) {
  const active = gameCapture.active();
  if (!active || active.kind !== 'follow' || !overlay || overlay.isDestroyed()) return;
  const found = crossTarget(allDisplays(), screen.getCursorScreenPoint(), dir);
  if (!found || !moveInputDisplay(found.display)) return;
  const target = toDevice(found.point);
  device.move(target.x, target.y);
  recentMoves.push({ x: found.point.x, y: found.point.y, at: Date.now() });
  if (recentMoves.length > 64) recentMoves.shift();
  lastMouseFrom = from;
  crossHolds.set(from, { dir, until: Date.now() + CROSS_HOLD_MS });
  log('control', __('Controle remoto: o mouse passou para a tela {id}.', { id: found.display.id }), 'info');
  const session = controlSessions.get(from), b = overlay.inputDisplay.bounds;
  const unit = (v) => Math.min(1, Math.max(0, v));
  if (session) commandReceiver.event('cursor', { from, session, w: b.width, h: b.height, cross: true,
    x: unit((found.point.x - b.x) / Math.max(1, b.width - 1)), y: unit((found.point.y - b.y) / Math.max(1, b.height - 1)) });
}
// Logo depois de passar: o ponto ainda na borda de onde veio (o mouse de quem controla ainda
// não foi para o lugar novo) fica de fora.
function heldAtCrossEdge(from, x, y) {
  const hold = crossHolds.get(from);
  if (!hold) return false;
  const edge = hold.dir === 'right' ? x >= 0.97 : hold.dir === 'left' ? x <= 0.03 : hold.dir === 'down' ? y >= 0.97 : y <= 0.03;
  if (edge && Date.now() < hold.until) return true;
  crossHolds.delete(from);
  return false;
}

let lastGamepadError = 0;
function receiveControl(msg) {
  if (!controller || !msg) return;
  if ((!overlay || overlay.isDestroyed()) && !(msg.kind==='gamepad' && obsLocal.active())) return;
  const allowed = controlPeople.get(msg.from);
  const kind = gamepadModel.kindDevice(msg.kind);
  if (!allowed || !kind || !allowed[kind]) return;
  const clean = controlWire.cleanNativeInput(msg, allowed, controlSessions.get(msg.from));
  if (!clean) return;
  if (!nativeInputBudget.accept(msg.from, msg.session)) return;
  msg = { ...clean, from: msg.from, session: msg.session };
  if (msg.kind === 'gamepad') {
    const connected = gamepads.update(msg.from, msg);
    if (gamepadReceivers.get(msg.from) !== connected) {
      gamepadReceivers.set(msg.from, connected); toPage('desktop:gamepad-state', { id: msg.from, connected, failed: !connected });
      commandReceiver.event('gamepad-state',{id:msg.from,connected,failed:!connected});
    }
    if (!connected && Date.now() - lastGamepadError > 3000) {
      lastGamepadError = Date.now();
      toPage('desktop:gamepad-error', gamepads.status().reason);
    }
    return;
  }
  const device = getInput();
  const display = overlay.inputDisplay;
  if (!device || !display) return;
  // Você mexendo no seu mouse: o da pessoa espera (só soltar tecla/botão passa).
  const release = (msg.kind === 'button' || msg.kind === 'key') && !msg.down;
  let rel = null;
  if (msg.kind === 'mrel') {
    const base = relativeBase.get(msg.from);
    relativeBase.set(msg.from, { rx: msg.rx, ry: msg.ry });
    if (!base) { noteRelative(msg.from, msg, false); return; }
    rel = { dx: msg.rx - base.rx, dy: msg.ry - base.ry };
    if (Math.abs(rel.dx) > RELATIVE_JUMP || Math.abs(rel.dy) > RELATIVE_JUMP || (!rel.dx && !rel.dy)) { noteRelative(msg.from, msg, false); return; }
  }
  if (localActive() && !release) { if (rel) noteRelative(msg.from, msg, false); return; }
  if (msg.kind === 'cross') { crossMonitor(msg.from, msg.dir, device); return; }
  if (rel) {
    // O mouse ainda vai andar (e o jogo pode devolvê-lo para o meio): veja relativeUntil.
    sampleBeforeRelative(msg.from);
    device.moveRelative?.(rel.dx, rel.dy);
    relativeUntil = Date.now() + RELATIVE_SETTLE_MS;
    noteRelative(msg.from, msg, true);
    lastMouseFrom = msg.from;
    return;
  }
  if (kind === 'mouse' && Number.isFinite(msg.x) && Number.isFinite(msg.y) && !release && !heldAtCrossEdge(msg.from, msg.x, msg.y)) {
    const point = toScreen(display, msg.x, msg.y);
    const target = toDevice(point);
    device.move(target.x, target.y);
    recentMoves.push({ x: point.x, y: point.y, at: Date.now() });
    if (recentMoves.length > 64) recentMoves.shift();
  }
  if (kind === 'mouse') lastMouseFrom = msg.from;
  if (msg.kind === 'button') {
    device.button(Number(msg.button), Boolean(msg.down));
    if (msg.down) localClick(['left', 'middle', 'right'][Number(msg.button)] || 'left');
  } else if (msg.kind === 'wheel') {
    if (Number.isFinite(msg.dy) && msg.dy) device.wheel(msg.dy);
    if (Number.isFinite(msg.dx) && msg.dx) device.hwheel(msg.dx); // pros lados
    const sideways = Number.isFinite(msg.dx) && Math.abs(msg.dx) > Math.abs(msg.dy || 0);
    localClick(sideways ? (msg.dx < 0 ? 'sleft' : 'sright') : msg.dy < 0 ? 'up' : 'down');
  }
  else if (msg.kind === 'key' && typeof msg.code === 'string') device.key(msg.code, Boolean(msg.down));
}

ipcMain.handle('desktop:receiver-host',(event,value)=>{
  if(!fromServer(event))throw Error(__('Origem não autorizada.'));
  return commandReceiver.host(value);
});
ipcMain.handle('desktop:receiver-ready',event=>{
  if(!commandReceiver.trusted(event))throw Error(__('Origem não autorizada.'));
  return commandReceiver.state();
});
ipcMain.handle('desktop:receiver-snapshot',event=>fromServer(event)?commandReceiver.snapshot():[]);
function inputSource(event){return fromServer(event)||commandReceiver.trusted(event);}
const lastInputBatch=new WeakMap();
// Comando atrasado: o app ficou ocupado (repassando o vídeo, por exemplo) e ele passou do
// prazo. Não vale mais, mas também não é abuso: descarta, solta o que a pessoa tinha
// apertado e a concessão continua. Excesso de comandos e lote inválido ainda bloqueiam.
let lateInputLoggedAt=0;
function dropLateInput(peer){
  if(!validPeerSession(peer,true))return;
  resetPeerInput(peer.from);
  if(Date.now()-lateInputLoggedAt>=10000){
    lateInputLoggedAt=Date.now();
    log('control',__('Comandos do controle remoto chegaram atrasados e foram descartados: o app ficou ocupado.'),'warn');
  }
}
ipcMain.on('desktop:input-stalled',(event,value)=>{
  if(!inputSource(event))return;
  // O receptor ficou sem resposta (descartou a fila dele) ou acumulou falhas demais (fault:
  // aí bloqueia). ACK já produzido não é perda de entrada: a UI pode estar bloqueada
  // enquanto seu preload aguarda a resposta.
  const handle=value?.fault===true?peer=>{if(validPeerSession(peer,true))nativeInputBudget.block(peer.from,peer.session);}:dropLateInput;
  if(Array.isArray(value?.pending))for(const peer of value.pending.slice(0,16))handle(peer);
  if(Number.isSafeInteger(value?.id)&&(lastInputBatch.get(event.sender)||0)>=value.id)return;
  if(Array.isArray(value?.peers))for(const peer of value.peers.slice(0,16))handle(peer);
});
ipcMain.on('desktop:input-batch',(event,batch)=>{
  if(!inputSource(event))return;
  if(!commandBatch.validBatch(batch,lastInputBatch.get(event.sender)||0)){
    for(const [from,grant]of controlSessions)nativeInputBudget.block(from,grant);
  }else for(const item of batch.items){
    const value=item?.value;
    if(!validPeerSession(value,item.type==='input'||item.type==='fault'))continue;
    const at=item.at??batch.at;
    if(!commandBatch.fresh(at,Date.now())){
      if(item.type==='fault')nativeInputBudget.block(value.from,value.session);
      else if(item.type==='input'||item.type==='reset')dropLateInput(value);
      continue;
    }
    if(item.type==='fault')nativeInputBudget.block(value.from,value.session);
    else if(item.type==='input')receiveControl(value);
    else if(item.type==='pulse')receiveControlPulse(value);
    else if(item.type==='reset')receiveControlReset(value);
    else if(item.type==='report'&&commandReceiver.trusted(event))commandReceiver.report(value);
  }
  if(Number.isSafeInteger(batch?.id))lastInputBatch.set(event.sender,Math.max(lastInputBatch.get(event.sender)||0,batch.id));
  if(!event.sender.isDestroyed())event.sender.send('desktop:input-ack',{id:batch?.id});
});

// ---------- o que a página do servidor pede ----------

ipcMain.on('desktop:version', (event) => { event.returnValue = app.getVersion(); });

// Controlando alguém, com o mouse em cima da transmissão e o app na frente: TODAS as
// teclas (Win, Alt+Tab, Alt+F4...) vão pra lá, pelo gancho de teclado (Windows). Tirou o
// mouse de cima ou foi pra outra janela, o teclado volta a ser seu.
function setKeyCapture(on) {
  keysWanted = Boolean(on);
  if (keysWanted && keyHook === undefined) {
    keyHook = createKeyHook({
      shouldCapture: () => keysWanted && Boolean(mainWindow) && !mainWindow.isDestroyed() && mainWindow.isFocused(),
      onKey: (code, down) => toPage('desktop:captured-key', { code, down }),
    });
  }
  if (!keyHook) return false;
  if (keysWanted) return keyHook.start();
  keyHook.stop();
  return false;
}

ipcMain.handle('desktop:capture-keys', (event, on) => (fromServer(event) ? setKeyCapture(on) : false));

// Autoteste (Windows): instala o gancho, "aperta" uma tecla e vê se ele pega, com o código
// certo. Assim um erro no gancho aparece no build, não no meio do controle.
async function selfTestKeys() {
  if (process.platform !== 'win32') return 'ok';
  const seen = [];
  const hook = createKeyHook({ shouldCapture: () => true, onKey: (code, down) => seen.push(`${down ? 'down' : 'up'}:${code}`), acceptInjected: true });
  if (!hook || !hook.start()) return 'no-hook';
  const device = createInput();
  if (device) {
    device.key('KeyQ', true);
    device.key('KeyQ', false);
  }
  await new Promise((resolve) => setTimeout(resolve, 800));
  hook.stop();
  if (device) device.close();
  return seen.includes('down:KeyQ') && seen.includes('up:KeyQ') ? 'ok' : `sem-tecla ${JSON.stringify(seen)}`;
}

// Aviso de atualização: a sala pede o estado atual (e passa a receber as mudanças) e
// o botão do aviso instala ou abre a página pra baixar.
ipcMain.handle('desktop:update-listen', (event) => (fromServer(event) ? updates.listen() : null));
ipcMain.handle('desktop:update', (event) => fromServer(event) && updates.act());
ipcMain.handle('desktop:update-check', (event) => (fromServer(event) ? updates.check() : null));

ipcMain.on('desktop:identity', (event, data) => {
  if (!fromServer(event) || !data || !Number.isInteger(data.hue)) return;
  identity = {
    hue: data.hue,
    color: HEX_COLOR.test(data.color || '') ? data.color.toLowerCase() : null,
    style: data.style && typeof data.style === 'object' ? normalizeStyle(data.style) : null,
  };
  if (drawMode) toOverlay({ type: 'draw-mode', on: true, hue: identity.hue, color: identity.color, style: identity.style });
});

ipcMain.handle('desktop:sharing', (event, on) => {
  if (!fromServer(event)) return { overlay: false };
  shareWanted = Boolean(on);
  log('stream', on ? __('Captura local iniciada.') : __('Captura local encerrada.'));
  // Monitor virtual pela captura do navegador: fica ligado enquanto ela durar.
  if (virtualToken === 'browser') {
    if (on) { clearTimeout(virtualBrowserTimer); virtualBrowserTimer = null; }
    else stopVirtualDisplay();
  }
  if (!on) {
    closeOverlay('share');
    if (obsWanted && !overlay) openObsOverlay();
    return { overlay: false };
  }
  const display = shareDisplay();
  return { overlay: display ? openOverlay(display, 'share') : false, kind: picked ? picked.kind : null, virtual: Boolean(picked?.virtual) };
});

// A sua transmissão do OBS entrou no ar (ou saiu): abre/fecha a camada no monitor dele.
ipcMain.handle('desktop:obs', (event, on) => {
  if (!fromServer(event)) return { overlay: false };
  obsWanted = Boolean(on);
  if (!obsWanted) {
    closeOverlay('obs');
    return { overlay: false };
  }
  if (overlay && overlayOwner === 'obs') return { overlay: true };
  return { overlay: openObsOverlay() };
});

ipcMain.handle('desktop:obs-display', (event, value) => {
  if (!fromServer(event)) return { overlay: false };
  const previous = config.obsDisplay;
  const chosen = value === 'off' ? null : screen.getAllDisplays().find((d) => String(d.id) === String(value));
  config.obsDisplay = value === 'off' ? 'off' : chosen ? displayMemory(chosen) : String(value);
  if (!saveConfig()) { config.obsDisplay = previous; return { overlay: overlayState().obs, error: __('Não foi possível salvar o monitor das marcações.') }; }
  if (!obsWanted) return { overlay: false };
  closeOverlay('obs');
  return { overlay: openObsOverlay() };
});

ipcMain.handle('desktop:displays', (event) => {
  if (!fromServer(event)) return null;
  const displays = screen.getAllDisplays();
  const current = obsDisplay();
  return {
    overlay: OVERLAY_SUPPORTED,
    obsDisplay: current ? String(current.id) : 'off',
    displays: displays.map((d) => ({ id: String(d.id), label: displayLabel(d, displays) })),
  };
});

// Trocou de programa (Alt+Tab, outra janela): a sala desativa a transmissão ativa. Entre
// as janelas do próprio app (Configurações, seletor, camada) não conta.
app.on('browser-window-blur', () => {
  setTimeout(() => { if (!BrowserWindow.getFocusedWindow()) toPage('desktop:app-focus', false); }, 50);
});
app.on('browser-window-focus', () => toPage('desktop:app-focus', true));

ipcMain.on('desktop:overlay', (event, data) => {
  if (fromServer(event) && overlay && !overlay.isDestroyed() && data && typeof data === 'object') {
    overlay.webContents.send('overlay:event', data);
  }
});

// Notificação do Windows (a sala manda com o app em segundo plano: uma menção no chat, alguém
// começando a transmitir). Clicar traz o app; numa menção, abre o chat daquela sala. Sem som:
// a sala já toca o dela. Fica guardada até fechar (senão o Windows perde o clique).
const notifications = new Set();
// Clipes: salvando, salvo ou o erro (a sala manda). Com a sala na frente, o aviso é o dela;
// com o app atrás (o atalho apertado no jogo), no canto da tela, por cima do jogo.
const clipToast = require('./clip-toast').createClipToast({ BrowserWindow, screen, pages: PAGES, preload: path.join(__dirname, 'clip-toast-preload.js') });
// A sala pede a janela própria já aberta (o botão de novo): volta da minimizada e vem para a frente.
ipcMain.on('desktop:show-app-window', (event, kind) => {
  if (!fromServer(event)) return;
  const win = appWindows.get(kind);
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!visibleBounds(win.getBounds())) centerOnRoom(win);
  win.show();
  // Escondida depois de minimizada: o lugar só vale depois de aparecer.
  if (!visibleBounds(win.getBounds())) centerOnRoom(win);
  win.focus();
});
ipcMain.on('desktop:clip-status', (event, value) => {
  if (!fromServer(event) || !value || typeof value !== 'object') return;
  const front = Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized() && mainWindow.isFocused());
  // O canto (ou nenhum) vem de Configurações › Clipes e prints.
  if (front || value.at === 'off') { clipToast.hide(); return; }
  clipToast.show(value).catch(() => {});
});
ipcMain.on('desktop:notify', (event, value) => {
  if (!fromServer(event) || !Notification.isSupported() || !value || typeof value.title !== 'string') return;
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) return;
  const kind = value.kind === 'mention' ? 'mention' : 'live';
  const room = typeof value.room === 'string' ? value.room.slice(0, 80) : null;
  const note = new Notification({ title: value.title.slice(0, 120), body: String(value.body || '').slice(0, 300), icon: ICON, silent: true });
  notifications.add(note);
  const forget = () => notifications.delete(note);
  note.on('click', () => { forget(); showMainWindow(); toPage('desktop:notification-click', { kind, room }); });
  note.on('close', forget);
  setTimeout(forget, 120000).unref();
  note.show();
});
// Clipes e prints da sala: só na pasta escolhida em Configurações › Clipes e prints (a pasta é
// a Galeria: quem está na sala vê o que tem nela). Sem pasta, não salva: a sala avisa e, com a
// janela atrás (atalho global dentro do jogo), o Windows avisa. Salvou com a janela atrás:
// avisa no Windows; o clique abre a pasta.
const CAPTURE_KINDS = { clip: { ext: '.mp4', exts: ['.mp4'], filter: { get name() { return __('Vídeo MP4'); }, extensions: ['mp4'] }, where: 'videos' }, print: { ext: '.png', exts: ['.png', '.jpg'], filter: { get name() { return __('Imagem PNG'); }, extensions: ['png'] }, where: 'pictures' } };
const captureDir = (kind) => (typeof config.captureDirs?.[kind] === 'string' ? config.captureDirs[kind] : null);
function captureName(kind, name) {
  const base = path.basename(String(name || '')).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').trim().slice(0, 150) || (kind === 'clip' ? 'clipe' : 'print');
  return CAPTURE_KINDS[kind].exts.some((ext) => base.toLowerCase().endsWith(ext)) ? base : `${base}${CAPTURE_KINDS[kind].ext}`;
}
async function freePath(dir, name) {
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let i = 1; i < 1000; i += 1) {
    const candidate = path.join(dir, i === 1 ? name : `${stem} (${i})${ext}`);
    try { await fs.promises.access(candidate); } catch { return candidate; }
  }
  return path.join(dir, `${stem} ${Date.now()}${ext}`);
}
async function freeDir(parent, name) {
  for (let i = 1; i < 1000; i += 1) {
    const candidate = path.join(parent, i === 1 ? name : `${name} (${i})`);
    try { await fs.promises.access(candidate); } catch { return candidate; }
  }
  return path.join(parent, `${name} ${Date.now()}`);
}
async function isFolder(dir) {
  try { return Boolean(dir) && (await fs.promises.stat(dir)).isDirectory(); } catch { return false; }
}
let lastCaptureDir = null;
// folder: uma pasta nova dentro da escolhida, para juntar os clipes (o jogo e a hora).
function noFolderNotice(kind) {
  if (!Notification.isSupported() || (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused())) return;
  const note = new Notification({ title: kind === 'clip' ? __('Clipe não salvo') : __('Print não salvo'), body: kind === 'clip' ? __('Escolha a pasta dos clipes em Configurações › Clipes e prints.') : __('Escolha a pasta dos prints em Configurações › Clipes e prints.'), icon: ICON, silent: true });
  notifications.add(note);
  const forget = () => notifications.delete(note);
  note.on('click', () => { forget(); showMainWindow(); openSettings('clips'); });
  note.on('close', forget);
  setTimeout(forget, 120000).unref();
  note.show();
}
async function saveCaptures(kind, files, notify = true, folder = null, limitGb = 0) {
  let dir = captureDir(kind);
  if (!dir || !(await isFolder(dir))) {
    if (dir) log('system', kind === 'clip' ? __('A pasta dos clipes não existe mais: {dir}', { dir }) : __('A pasta dos prints não existe mais: {dir}', { dir }), 'warn');
    noFolderNotice(kind);
    return { error: 'no-folder' };
  }
  if (folder) {
    dir = path.join(dir, folder);
    await fs.promises.mkdir(dir, { recursive: true });
  }
  // Clipe com a voz da chamada: uma pasta só dele, com o vídeo e o WAV de cada pessoa ("Nome_voz_Ana.wav";
  // de uma sala antiga, um com todos) com o mesmo nome dela (se a pasta já existe, "Nome (2)", e os
  // arquivos também).
  const targets = [];
  const voices = [];
  for (const f of files) {
    if (f.voice || f.voices.length) {
      const place = await freeDir(dir, f.name.replace(/\.mp4$/i, ''));
      await fs.promises.mkdir(place, { recursive: true });
      const stem = path.basename(place);
      targets.push(path.join(place, `${stem}.mp4`));
      const used = new Set();
      voices.push(f.voice ? [{ file: path.join(place, `${stem}_voz.wav`), data: f.voice, name: '' }]
        : f.voices.map((v) => ({ file: path.join(place, require('./gallery').voiceFor(stem, v.name, used)), from: v.from, name: v.name })));
    } else {
      targets.push(await freePath(dir, f.name));
      voices.push([]);
    }
  }
  for (let i = 0; i < files.length; i += 1) {
    if (files[i].from) await moveFile(files[i].from, targets[i]);
    else await fs.promises.writeFile(targets[i], files[i].data);
    for (const v of voices[i]) if (v.from) await moveFile(v.from, v.file); else await fs.promises.writeFile(v.file, v.data);
  }
  // Galeria: o que a sala sabe agora (jogo, quem aparece, duração) e a miniatura.
  const ids = [];
  for (let i = 0; i < files.length; i += 1) {
    const id = gallery().record(kind, targets[i], { ...(files[i].info || {}), voices: voices[i].map((v) => ({ file: path.basename(v.file), name: v.name })), savedAt: Date.now() });
    if (id) ids.push(id);
    if (id && files[i].thumb) await gallery().setThumb(id, files[i].thumb).catch(() => {});
  }
  // Passou do espaço escolhido: os clipes mais antigos que o app salvou vão para a Lixeira.
  let removed = 0;
  if (kind === 'clip' && limitGb > 0) {
    removed = await gallery().makeRoom(limitGb * 1024 ** 3, (file) => shell.trashItem(file), ids).catch(() => 0);
    if (removed) log('system', __n(removed, 'Espaço para os clipes: 1 clipe antigo foi para a Lixeira.', 'Espaço para os clipes: {n} clipes antigos foram para a Lixeira.'));
  }
  toPage('desktop:gallery-changed', {});
  lastCaptureDir = path.dirname(targets[0]);
  const withVoice = voices.filter((list) => list.length).length;
  log('system', kind !== 'clip' ? __('Print salvo em {dir}.', { dir: lastCaptureDir })
    : withVoice ? __n(files.length, 'Clipe salvo com a voz da chamada em {dir}.', '{n} clipes salvos com a voz da chamada em {dir}.', { dir: lastCaptureDir })
      : __n(files.length, 'Clipe salvo em {dir}.', '{n} clipes salvos em {dir}.', { dir: lastCaptureDir }));
  if (notify && kind === 'clip' && Notification.isSupported() && !(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused())) {
    const note = new Notification({ title: __n(files.length, 'Clipe salvo', '{n} clipes salvos'), body: lastCaptureDir, icon: ICON, silent: true });
    notifications.add(note);
    const forget = () => notifications.delete(note);
    note.on('click', () => { forget(); shell.showItemInFolder(targets[0]); });
    note.on('close', forget);
    setTimeout(forget, 120000).unref();
    note.show();
  }
  return { saved: targets.map((t) => path.basename(t)), folder: lastCaptureDir, ...(removed ? { removed } : {}) };
}
ipcMain.handle('desktop:save-captures', async (event, value) => {
  if (!fromServer(event)) throw new Error(__('Não permitido.'));
  const kind = value && Object.hasOwn(CAPTURE_KINDS, value.kind) ? value.kind : null;
  const files = Array.isArray(value?.files) ? value.files.slice(0, 20) : [];
  if (!kind || !files.length) throw new Error(__('Nada para salvar.'));
  const clean = files.map((f) => {
    // O clipe que o app já baixou do servidor (desktop:clip-download): só move o arquivo.
    const from = kind === 'clip' && typeof f?.file === 'string' ? takeClipDownload(f.file) : null;
    if (typeof f?.file === 'string' && !from) throw new Error(__('Arquivo inválido.'));
    const data = from ? null : f?.data instanceof ArrayBuffer ? Buffer.from(f.data) : ArrayBuffer.isView(f?.data) ? Buffer.from(f.data.buffer, f.data.byteOffset, f.data.byteLength) : null;
    if (!from && (!data || !data.length || data.length > 1024 * 1024 * 1024)) throw new Error(__('Arquivo inválido.'));
    const thumb = f?.thumb instanceof ArrayBuffer ? Buffer.from(f.thumb) : ArrayBuffer.isView(f?.thumb) ? Buffer.from(f.thumb.buffer, f.thumb.byteOffset, f.thumb.byteLength) : null;
    const info = f?.info && typeof f.info === 'object' ? f.info : {};
    // A voz da chamada (WAV) de um clipe: vai numa pasta com ele.
    const voice = kind === 'clip' && f?.voice instanceof ArrayBuffer ? Buffer.from(f.voice) : kind === 'clip' && ArrayBuffer.isView(f?.voice) ? Buffer.from(f.voice.buffer, f.voice.byteOffset, f.voice.byteLength) : null;
    if (voice && (voice.length > 512 * 1024 * 1024 || voice.toString('latin1', 0, 4) !== 'RIFF')) throw new Error(__('Arquivo inválido.'));
    // Um por pessoa, já no disco (desktop:clip-voice): também só move.
    const voices = kind === 'clip' && !voice && Array.isArray(f?.voices) ? f.voices.slice(0, 40).map((v) => ({ name: typeof v?.name === 'string' ? v.name.slice(0, 80) : '', from: takeClipDownload(String(v?.file || '')) })).filter((v) => v.from) : [];
    return { name: captureName(kind, f.name), data, from, voice, voices, thumb: thumb && thumb.length <= 400 * 1024 ? thumb : null,
      info: { game: typeof info.game === 'string' ? info.game : undefined, people: Array.isArray(info.people) ? info.people : undefined,
        seconds: Number(info.seconds), width: Number(info.width), height: Number(info.height), start: Number(info.start) } };
  });
  // A pasta nova: um nome só, sem caminho nem caracteres que o Windows não aceita.
  const folder = typeof value.folder === 'string' ? value.folder.replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 120) : '';
  // O que o app baixou e não foi para a pasta (sem pasta, erro): sai do disco.
  const leftovers = () => Promise.all(clean.flatMap((f) => [f.from, ...f.voices.map((v) => v.from)]).filter(Boolean).map((file) => fs.promises.rm(file, { force: true }).catch(() => {})));
  try {
    const result = await saveCaptures(kind, clean, value.notify !== false, kind === 'clip' && folder && !/^\.+$/.test(folder) ? folder : null,
      Number.isInteger(value.limitGb) && value.limitGb > 0 && value.limitGb <= 2000 ? value.limitGb : 0);
    if (result?.error) await leftovers();
    return result;
  } catch (err) {
    await leftovers();
    log('system', kind === 'clip' ? __('Não foi possível salvar o clipe: {error}', { error: err.message }) : __('Não foi possível salvar o print: {error}', { error: err.message }), 'error');
    throw new Error(__('Não foi possível salvar.'));
  }
});
// ---------- Clipe pelo servidor, direto para o disco ----------
// A sala pede o clipe (replay:clip) e passa o endereço; o app baixa direto para um arquivo na
// pasta dos clipes, avisando a sala de quanto já chegou. O vídeo não passa pela página: um clipe
// de centenas de MB derrubava a página da sala. O salvamento (desktop:save-captures) só move o
// arquivo. { id, url } -> { file, size, seconds, took, answered } ou { error, stalled, got }.
const CLIP_STALL_MS = 30000;
const clipDownloads = new Map(); // chave -> { file, timer }
const clipPart = (dir) => path.join(dir, `.wss-clip-${require('node:crypto').randomBytes(8).toString('hex')}.part`);
function dropClipDownload(key) {
  const d = clipDownloads.get(key);
  if (!d) return;
  clipDownloads.delete(key);
  clearTimeout(d.timer);
  fs.promises.rm(d.file, { force: true }).catch(() => {});
}
function takeClipDownload(key) {
  const d = clipDownloads.get(key);
  if (!d) return null;
  clipDownloads.delete(key);
  clearTimeout(d.timer);
  return d.file;
}
async function moveFile(from, to) {
  try { await fs.promises.rename(from, to); } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fs.promises.copyFile(from, to);
    await fs.promises.rm(from, { force: true });
  }
}
// O tamanho do MP4 pelo começo dele (o mdat diz quanto falta), para a porcentagem.
function mp4TotalSize(head) {
  let at = 0;
  while (at + 8 <= head.length) {
    let size = head.readUInt32BE(at);
    const type = head.toString('latin1', at + 4, at + 8);
    if (size === 1) { if (at + 16 > head.length) return null; size = Number(head.readBigUInt64BE(at + 8)); }
    if (size < 8) return 0;
    if (type === 'mdat') return at + size;
    at += size;
  }
  return null;
}
async function mp4Seconds(file, size) {
  let handle = null;
  try {
    handle = await fs.promises.open(file, 'r');
    const read = async (offset, length) => { const b = Buffer.alloc(length); const { bytesRead } = await handle.read(b, 0, length, offset); return b.subarray(0, bytesRead); };
    const info = await require('./shared/mp4-trim').inspect({ read, size });
    return Number.isFinite(info.duration) ? info.duration : null;
  } catch { return null; } finally { await handle?.close().catch(() => {}); }
}
ipcMain.handle('desktop:clip-download', async (event, value) => {
  if (!fromServer(event)) throw new Error(__('Não permitido.'));
  let url;
  try { url = new URL(String(value?.url || ''), event.sender.getURL()); } catch { return { error: 'bad-url' }; }
  if (url.origin !== new URL(event.sender.getURL()).origin || !/^\/replay\/[\w-]{8,64}$/.test(url.pathname)) return { error: 'bad-url' };
  const dir = captureDir('clip');
  if (!dir || !(await isFolder(dir))) { noFolderNotice('clip'); return { error: 'no-folder' }; }
  const id = String(value?.id || '').slice(0, 200);
  const file = clipPart(dir);
  const began = Date.now();
  const control = new AbortController();
  let stall = null;
  const touch = () => { clearTimeout(stall); stall = setTimeout(() => control.abort(Object.assign(new Error('parou'), { stalled: true })), CLIP_STALL_MS); };
  let got = 0;
  let output = null;
  touch();
  try {
    const res = await event.sender.session.fetch(url.href, { cache: 'no-store', signal: control.signal });
    if (!res.ok || !res.body) { clearTimeout(stall); return { error: 'status', status: res.status }; }
    const answered = (Date.now() - began) / 1000;
    let total = Number(res.headers.get('content-length')) || null;
    let head = total ? null : Buffer.alloc(0);
    let lastSent = 0;
    output = fs.createWriteStream(file);
    for await (const piece of Readable.fromWeb(res.body)) {
      touch();
      const chunk = Buffer.isBuffer(piece) ? piece : Buffer.from(piece);
      if (!output.write(chunk)) await new Promise((resolve) => output.once('drain', resolve));
      got += chunk.length;
      if (head) {
        head = Buffer.concat([head, chunk]);
        const size = mp4TotalSize(head);
        if (size !== null || head.length > 4 * 1024 * 1024) { total = size || null; head = null; }
      }
      const now = Date.now();
      if (now - lastSent > 250 && !event.sender.isDestroyed()) { lastSent = now; event.sender.send('desktop:clip-progress', { id, got, total }); }
    }
    clearTimeout(stall);
    await new Promise((resolve, reject) => { output.end((err) => (err ? reject(err) : resolve())); });
    output = null;
    if (!got) { await fs.promises.rm(file, { force: true }); return { error: 'empty' }; }
    const seconds = await mp4Seconds(file, got);
    const key = require('node:crypto').randomBytes(16).toString('hex');
    // Sem salvar em 10 minutos (a sala caiu no meio), o arquivo sai.
    clipDownloads.set(key, { file, timer: setTimeout(() => dropClipDownload(key), 10 * 60 * 1000) });
    return { file: key, size: got, seconds, took: (Date.now() - began) / 1000, answered };
  } catch (err) {
    clearTimeout(stall);
    output?.destroy();
    await fs.promises.rm(file, { force: true }).catch(() => {});
    const reason = control.signal.reason;
    return { error: reason?.stalled ? 'stalled' : 'failed', stalled: Boolean(reason?.stalled), got, message: String(err?.message || err).slice(0, 200) };
  }
});
// A voz de uma pessoa num clipe (WAV): vai para o disco, e o salvamento só move. { data } -> { file } ou { error }.
ipcMain.handle('desktop:clip-voice', async (event, value) => {
  if (!fromServer(event)) throw new Error(__('Não permitido.'));
  const data = value?.data instanceof ArrayBuffer ? Buffer.from(value.data) : ArrayBuffer.isView(value?.data) ? Buffer.from(value.data.buffer, value.data.byteOffset, value.data.byteLength) : null;
  if (!data || data.length > 512 * 1024 * 1024 || data.toString('latin1', 0, 4) !== 'RIFF') return { error: 'bad-data' };
  const dir = captureDir('clip');
  if (!dir || !(await isFolder(dir))) return { error: 'no-folder' };
  const file = clipPart(dir);
  try { await fs.promises.writeFile(file, data); } catch (err) { await fs.promises.rm(file, { force: true }).catch(() => {}); return { error: String(err?.message || err).slice(0, 200) }; }
  const key = require('node:crypto').randomBytes(16).toString('hex');
  clipDownloads.set(key, { file, timer: setTimeout(() => dropClipDownload(key), 10 * 60 * 1000) });
  return { file: key };
});
ipcMain.on('desktop:clip-download-drop', (event, key) => { if (fromServer(event)) dropClipDownload(String(key || '')); });
// Sobras de downloads que não terminaram (o app fechou no meio): saem ao abrir.
app.whenReady().then(async () => {
  const dir = captureDir('clip');
  if (!dir) return;
  try {
    for (const name of await fs.promises.readdir(dir)) {
      if (/^\.wss-clip-[0-9a-f]{16}\.part$/.test(name)) await fs.promises.rm(path.join(dir, name), { force: true }).catch(() => {});
    }
  } catch {}
});

// ---------- Galeria ----------
const { Readable } = require('node:stream');
let galleryStore = null;
const gallery = () => (galleryStore ||= require('./gallery').createGallery({
  dirs: () => ({ clip: captureDir('clip'), print: captureDir('print') }), dataDir: app.getPath('userData'),
  // A pasta mudou por fora do app (lida por trás): a Galeria aberta lê de novo.
  onChange: () => toPage('desktop:gallery-changed', {}) }));
// wss-gallery://media/<id> (o arquivo, com Range), wss-gallery://voice/<id>?n=0 (a voz de cada pessoa
// no clipe, com Range) e wss-gallery://thumb/<id> (a miniatura).
// Só a sala lê (fetch, com Origin): um wallpaper, que roda isolado (origem "null"), não.
// A chave desta execução do app: só a sala e a janela da Galeria a recebem (pela lista), então
// nada que roda dentro da sala sem acesso a ela (o wallpaper, isolado num iframe, ou um worker
// dele) consegue ler a galeria, mesmo sabendo o endereço. O Chromium não manda Origin para cá.
const GALLERY_KEY = require('node:crypto').randomBytes(16).toString('hex');
async function galleryProtocol(request) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
  try {
    const url = new URL(request.url);
    if (url.searchParams.get('k') !== GALLERY_KEY) return new Response(null, { status: 403 });
    const id = url.pathname.replace(/^\/+/, '');
    if (url.host === 'thumb') {
      const file = gallery().thumbFile(id);
      return file ? new Response(await fs.promises.readFile(file), { headers: { ...cors, 'Content-Type': 'image/jpeg' } }) : new Response(null, { status: 404, headers: cors });
    }
    const item = url.host === 'media' || url.host === 'voice' ? await gallery().file(id, url.host, url.searchParams.get('n')) : null;
    if (!item) return new Response(null, { status: 404, headers: cors });
    const range = parseRange(request.headers.get('range'), item.size);
    if (range === false) return new Response(null, { status: 416, headers: { ...cors, 'Content-Range': `bytes */${item.size}` } });
    const [start, end] = range || [0, item.size - 1];
    const headers = { ...cors, 'Content-Type': item.type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1) };
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${item.size}`;
    return new Response(Readable.toWeb(fs.createReadStream(item.path, { start, end })), { status: range ? 206 : 200, headers });
  } catch (err) {
    log('system', `${__('Galeria')}: ${err.message}`, 'warn');
    return new Response(null, { status: 500, headers: cors });
  }
}
// "bytes=a-b" -> [a, b] dentro do arquivo; sem Range: null; fora do arquivo: false.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m) return null;
  let start; let end;
  if (m[1]) { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; }
  else if (m[2]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  else return null;
  return start <= end && start < size ? [start, end] : false;
}
const galleryOk = (event) => fromServer(event);
// ---------- Imagens (o menu do botão direito numa imagem da sala) ----------
// As pastas para salvar (Downloads sempre, mais as de Configurações › Clipes e prints), salvar
// numa delas (ou numa subpasta, ou escolhendo onde), copiar e mostrar na pasta o que salvou.
const imageSave = require('./image-save');
const imageFolderList = () => imageSave.folders(config, app.getPath('downloads'));
const imageFoldersState = () => imageFolderList().map(({ id, name, path: dir, fixed }) => ({ id, name, path: dir, ...(fixed ? { fixed } : {}) }));
const savedImages = new Set();
ipcMain.handle('desktop:image-folders', (event) => (fromServer(event) ? imageFolderList().map((f) => ({ id: f.id, name: f.name, subfolders: imageSave.subfolders(f.path) })) : null));
ipcMain.handle('desktop:image-save', async (event, value) => {
  if (!fromServer(event)) return { error: __('Não foi possível salvar a imagem.') };
  const data = ArrayBuffer.isView(value?.data) ? Buffer.from(value.data.buffer, value.data.byteOffset, value.data.byteLength) : value?.data instanceof ArrayBuffer ? Buffer.from(value.data) : null;
  const kind = data ? imageSave.kindOf(data) : null;
  if (!kind || data.length > imageSave.MAX_BYTES) return { error: __('Essa imagem não pode ser salva.') };
  const name = imageSave.clean(value.name, 80) || __('imagem');
  let dir; let label;
  if (value.ask === true) {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const result = await dialog.showSaveDialog(parent, { title: __('Salvar imagem'), defaultPath: require('node:path').join(app.getPath('downloads'), `${name}.${kind}`), filters: [{ name: __('Imagem'), extensions: [kind] }] });
    if (result.canceled || !result.filePath) return { canceled: true };
    try { await fs.promises.writeFile(result.filePath, data); } catch (err) { log('system', __('Imagem: não foi possível salvar ({message}).', { message: err.code || err.message }), 'warn'); return { error: __('Não foi possível salvar a imagem nessa pasta.') }; }
    savedImages.add(result.filePath);
    return { ok: true, path: result.filePath, folder: require('node:path').basename(require('node:path').dirname(result.filePath)) };
  }
  const folder = imageFolderList().find((f) => f.id === (typeof value.folder === 'string' ? value.folder : 'downloads')) || imageFolderList()[0];
  dir = folder.path; label = folder.name;
  if (typeof value.sub === 'string' && value.sub) {
    if (!imageSave.subfolders(folder.path).includes(value.sub)) return { error: __('Essa pasta não existe mais.') };
    dir = require('node:path').join(folder.path, value.sub);
    label = value.sub;
  }
  try {
    const file = imageSave.write(dir, name, data);
    savedImages.add(file);
    log('system', __('Imagem salva em {label} ({max} KB).', { label, max: Math.max(1, Math.round(data.length / 1024)) }));
    return { ok: true, path: file, folder: label };
  } catch (err) {
    log('system', __('Imagem: não foi possível salvar ({message}).', { message: err.code || err.message }), 'warn');
    return { error: __('Não foi possível salvar a imagem nessa pasta.') };
  }
});
// A sala manda em PNG; o clipboard do Electron (o do W3C, assíncrono) leva para o sistema.
ipcMain.handle('desktop:image-copy', async (event, value) => {
  if (!fromServer(event)) return false;
  const data = ArrayBuffer.isView(value) ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : value instanceof ArrayBuffer ? Buffer.from(value) : null;
  if (!data || data.length > imageSave.MAX_BYTES || imageSave.kindOf(data) !== 'png') return false;
  try {
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([data], { type: 'image/png' }) })]);
    return true;
  } catch (err) {
    log('system', __('Imagem: não foi possível copiar ({message}).', { message: err.message }), 'warn');
    return false;
  }
});
ipcMain.handle('desktop:image-reveal', (event, file) => {
  if (!fromServer(event) || !savedImages.has(file)) return false;
  shell.showItemInFolder(file);
  return true;
});
// Arrastar para fora (para a área de trabalho, o Discord, uma pasta): a imagem do chat vira um
// arquivo temporário com o nome certo (preparado quando aperta o mouse); os seus clipes e prints
// da Galeria vão como estão na pasta. O arrastar começa na janela onde está o mouse.
const DRAG_DIR = path.join(app.getPath('temp'), 'wss-arrastar');
const dragFiles = new Set();
try { fs.rmSync(DRAG_DIR, { recursive: true, force: true }); } catch { /* sem a pasta */ }
app.on('will-quit', () => { try { fs.rmSync(DRAG_DIR, { recursive: true, force: true }); } catch { /* em uso */ } });
ipcMain.handle('desktop:drag-prepare', async (event, value) => {
  if (!fromServer(event)) return null;
  const data = ArrayBuffer.isView(value?.data) ? Buffer.from(value.data.buffer, value.data.byteOffset, value.data.byteLength) : value?.data instanceof ArrayBuffer ? Buffer.from(value.data) : null;
  const kind = data ? imageSave.kindOf(data) : null;
  if (!kind || data.length > imageSave.MAX_BYTES) return null;
  const dir = path.join(DRAG_DIR, require('node:crypto').randomBytes(6).toString('hex'));
  const file = path.join(dir, `${imageSave.clean(value.name, 80) || __('imagem')}.${kind}`);
  try { await fs.promises.mkdir(dir, { recursive: true }); await fs.promises.writeFile(file, data); } catch { return null; }
  dragFiles.add(file);
  return file;
});
function dragIcon(file) {
  let img = /\.(png|jpe?g)$/i.test(file) ? nativeImage.createFromPath(file) : null;
  if (!img || img.isEmpty()) img = nativeImage.createFromPath(path.join(__dirname, 'pages', 'icon.png'));
  return img.isEmpty() ? img : img.resize({ width: 72 });
}
ipcMain.on('desktop:drag-start', async (event, value) => {
  if (!fromServer(event)) return;
  let file = null;
  if (typeof value?.file === 'string' && dragFiles.has(value.file)) file = value.file;
  else if (typeof value?.gallery === 'string') file = (await gallery().file(value.gallery).catch(() => null))?.path || null;
  if (!file) return;
  const target = value.where === 'gallery' ? appWindows.get('gallery')?.webContents : event.sender;
  if (!target || target.isDestroyed()) return;
  try { target.startDrag({ file, icon: dragIcon(file) }); } catch (err) { log('system', __('Não foi possível arrastar o arquivo: {error}', { error: err.message }), 'warn'); }
});
// Configurações › Clipes e prints › Imagens: adicionar (escolhendo a pasta) e tirar.
async function imageDirAction(value) {
  let list = Array.isArray(config.imageFolders) ? config.imageFolders : [];
  if (value?.op === 'add') {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const result = await dialog.showOpenDialog(parent, { title: __('Pasta para salvar imagens'), defaultPath: app.getPath('pictures'), properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || !result.filePaths?.[0]) return imageFoldersState();
    list = imageSave.addFolder(list, result.filePaths[0]);
  } else if (value?.op === 'remove' && typeof value.id === 'string') list = imageSave.removeFolder(list, value.id);
  else throw new Error(__('Ação inválida.'));
  const previous = config.imageFolders;
  config.imageFolders = list;
  if (!saveConfig()) { config.imageFolders = previous; throw new Error(__('Não foi possível salvar.')); }
  return imageFoldersState();
}
ipcMain.handle('desktop:gallery-list', async (event) => {
  if (!galleryOk(event)) return null;
  return { folders: { clip: Boolean(captureDir('clip')), print: Boolean(captureDir('print')) }, items: await gallery().list(), key: GALLERY_KEY };
});
// Um pedaço de um arquivo (para quem vê a sua galeria pela sala): até 1 MB por vez.
const GALLERY_CHUNK = 1024 * 1024;
ipcMain.handle('desktop:gallery-read', async (event, value) => {
  if (!galleryOk(event)) return null;
  const part = ['thumb', 'voice'].includes(value?.part) ? value.part : 'media';
  if (part === 'thumb') {
    const file = gallery().thumbFile(String(value?.id || ''));
    return file ? { data: await fs.promises.readFile(file), type: 'image/jpeg' } : null;
  }
  const item = await gallery().file(String(value?.id || ''), part, value?.n);
  if (!item) return null;
  const start = Math.max(0, Math.floor(Number(value.start) || 0));
  if (start >= item.size) return { data: new Uint8Array(0), size: item.size, type: item.type, start };
  const end = Math.min(item.size - 1, Number.isFinite(Number(value.end)) ? Math.floor(Number(value.end)) : item.size - 1, start + GALLERY_CHUNK - 1);
  const handle = await fs.promises.open(item.path, 'r');
  try {
    const data = Buffer.alloc(end - start + 1);
    const { bytesRead } = await handle.read(data, 0, data.length, start);
    return { data: data.subarray(0, bytesRead), size: item.size, type: item.type, name: item.name, start };
  } finally { await handle.close(); }
});
ipcMain.handle('desktop:gallery-thumb', async (event, value) => {
  if (!galleryOk(event)) return false;
  const bytes = ArrayBuffer.isView(value?.data) ? Buffer.from(value.data.buffer, value.data.byteOffset, value.data.byteLength) : value?.data instanceof ArrayBuffer ? Buffer.from(value.data) : null;
  return gallery().setThumb(String(value?.id || ''), bytes);
});
ipcMain.on('desktop:gallery-learn', (event, value) => { if (galleryOk(event)) gallery().learn(String(value?.id || ''), value || {}); });
ipcMain.handle('desktop:gallery-reveal', async (event, id) => {
  if (!galleryOk(event)) return false;
  const item = await gallery().file(String(id || ''));
  if (item) shell.showItemInFolder(item.path);
  return Boolean(item);
});
// Apagar: vai para a Lixeira (dá para desfazer pelo Windows).
ipcMain.handle('desktop:gallery-remove', async (event, id) => {
  if (!galleryOk(event)) return false;
  await gallery().remove(String(id || ''), (file) => shell.trashItem(file).catch(() => fs.promises.unlink(file)));
  toPage('desktop:gallery-changed', {});
  return true;
});

// Cortar um clipe seu de A até B (shared/mp4-trim.js, sem codificar de novo): escreve ao lado
// e troca o arquivo só no fim. { id, from, to } -> { ok, seconds, size } ou { error }.
ipcMain.handle('desktop:gallery-trim', async (event, value) => {
  if (!galleryOk(event)) return { error: __('Não foi possível cortar.') };
  const item = await gallery().file(String(value?.id || ''));
  if (!item || item.kind !== 'clip') return { error: __('Esse clipe não está mais na pasta.') };
  const from = Number(value?.from), to = Number(value?.to);
  if (!(Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to - from >= 0.5)) return { error: __('Escolha um trecho de pelo menos meio segundo.') };
  const tmp = `${item.path}.corte.tmp`;
  let input = null; let output = null;
  try {
    input = await fs.promises.open(item.path, 'r');
    output = await fs.promises.open(tmp, 'w');
    const read = async (offset, length) => { const b = Buffer.alloc(length); const { bytesRead } = await input.read(b, 0, length, offset); return b.subarray(0, bytesRead); };
    const res = await require('./shared/mp4-trim').trim({ read, size: item.size, from, to, write: (chunk) => output.write(chunk) });
    await output.close(); output = null;
    await input.close(); input = null;
    // No Windows, o player ainda pode estar soltando o arquivo: tenta de novo por um tempo.
    for (let i = 0; ; i += 1) {
      try { await fs.promises.rename(tmp, item.path); break; } catch (err) {
        if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
    gallery().trimmed(String(value.id), res.duration, from);
    // A voz da chamada, ao lado, no mesmo trecho.
    const voice = await require('./gallery').trimVoice(item.path, from, to).catch(() => false);
    log('system', __('Galeria: clipe cortado, {seconds} s, {size} MB.', { seconds: i18n.number(res.duration, { maximumFractionDigits: 1 }), size: Math.round(res.bytes / 1024 / 1024) }));
    toPage('desktop:gallery-changed', {});
    return { ok: true, seconds: res.duration, size: res.bytes };
  } catch (err) {
    log('system', __('Galeria: não foi possível cortar ({message}).', { message: err.message }), 'warn');
    return { error: err.userText ? err.message : __('Não foi possível cortar esse clipe.') };
  } finally {
    await output?.close().catch(() => {});
    await input?.close().catch(() => {});
    fs.promises.unlink(tmp).catch(() => {});
  }
});

// Configurações › Clipes e prints: escolher a pasta. Antes, o aviso: o que estiver nela fica
// visível para a sala, na Galeria.
async function captureDirAction(value) {
  const kind = value && Object.hasOwn(CAPTURE_KINDS, value.kind) ? value.kind : null;
  if (!kind) throw new Error(__('Pasta inválida.'));
  const dirs = { ...(config.captureDirs || {}) };
  if (value.op === 'choose') {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const warning = await dialog.showMessageBox(parent, { type: 'info', buttons: [__('Escolher pasta'), __('Cancelar')], defaultId: 0, cancelId: 1, noLink: true,
      title: kind === 'clip' ? __('Pasta dos clipes') : __('Pasta dos prints'),
      message: kind === 'clip' ? __('Tudo o que estiver na pasta dos clipes poderá ser visto por quem estiver na sala, na Galeria.') : __('Tudo o que estiver na pasta dos prints poderá ser visto por quem estiver na sala, na Galeria.'),
      detail: __('Escolha uma pasta só para isso.') });
    if (warning.response !== 0) return captureDirsState();
    const result = await dialog.showOpenDialog(parent, { title: kind === 'clip' ? __('Pasta dos clipes') : __('Pasta dos prints'), defaultPath: dirs[kind] || app.getPath(CAPTURE_KINDS[kind].where), properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || !result.filePaths?.[0]) return captureDirsState();
    dirs[kind] = result.filePaths[0];
  } else throw new Error(__('Ação inválida.'));
  const previous = config.captureDirs;
  config.captureDirs = dirs;
  if (!saveConfig()) { config.captureDirs = previous; throw new Error(__('Não foi possível salvar.')); }
  galleryStore?.invalidate();
  toPage('desktop:gallery-changed', {});
  return captureDirsState();
}
const captureDirsState = () => ({ clip: captureDir('clip'), print: captureDir('print') });
// A sala pergunta se já tem pasta (para avisar antes de gravar o replay).
ipcMain.handle('desktop:capture-folders', (event) => (fromServer(event) ? { clip: Boolean(captureDir('clip')), print: Boolean(captureDir('print')) } : null));

ipcMain.on('desktop:attention', (event) => {
  if (fromServer(event) && !mainWindow.isFocused()) mainWindow.flashFrame(true);
});

ipcMain.on('desktop:change-server', (event) => {
  if (!fromServer(event)) return;
  obsWanted = false;
  closeOverlay();
  showSetup();
});

ipcMain.handle('setup:connect', (event, raw) => {
  if (!fromSetup(event)) return { error: __('Não permitido.') };
  const origin = normalizeServer(raw);
  if (!origin) return { error: __('Endereço inválido. Exemplo: https://meu-nas.tail1234.ts.net:3100') };
  if (origin !== config.server && plainHttpOutside(origin)) return { error: __('Use https:// para servidores fora da rede local.') };
  config.server = origin;
  delete config.pendingServer;
  saveConfig();
  openServer();
  return { ok: true };
});

ipcMain.on('setup:retry', (event) => {
  if (fromSetup(event)) openServer();
});
// Digitando outro endereço: para de tentar o de antes.
ipcMain.on('setup:hold', (event) => {
  if (fromSetup(event)) stopServerWait();
});

// O tema da sala guardado, para a tela do servidor seguir ele.
ipcMain.handle('setup:theme', (event) => (fromSetup(event) ? cachedTheme() : null));

// ---------- app ----------

// Certificado autoassinado (o que a imagem Docker gera sem o do Tailscale): pergunta uma
// vez e lembra deste servidor.
app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
  if (!isServerUrl(url)) {
    callback(false);
    return;
  }
  event.preventDefault();
  const host = new URL(url).host;
  if (config.trusted[host] === certificate.fingerprint) {
    callback(true);
    return;
  }
  if (declined.has(certificate.fingerprint)) {
    callback(false);
    return;
  }
  // Já confiava em outro certificado para este servidor: pode ser alguém no meio do caminho.
  // Aviso de erro, com Cancelar como padrão (não o mesmo diálogo da primeira vez).
  if (config.trusted[host]) {
    if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
    const changed = dialog.showMessageBoxSync(mainWindow, {
      type: 'error',
      buttons: [__('Cancelar'), __('Confiar no certificado novo')],
      defaultId: 0,
      cancelId: 0,
      title: __('Certificado do servidor mudou'),
      message: __('O certificado de {host} mudou. Se você não trocou o certificado do servidor, cancele.', { host }),
      detail: __('Impressão digital nova:\n{fingerprint}', { fingerprint: certificate.fingerprint }),
    });
    if (changed !== 1) { declined.add(certificate.fingerprint); callback(false); return; }
    config.trusted[host] = certificate.fingerprint;
    saveConfig();
    callback(true);
    return;
  }
  // The first HTTPS load may request trust before ready-to-show fires.
  // Keep the parent visible so the certificate dialog can be reached.
  if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
  const choice = dialog.showMessageBoxSync(mainWindow, {
    type: 'warning',
    buttons: [__('Confiar neste servidor'), __('Cancelar')],
    defaultId: 1,
    cancelId: 1,
    title: __('Certificado não reconhecido'),
    message: __('O certificado HTTPS de {host} não é reconhecido: {error}.', { host, error }),
    detail: __('Confie apenas se for o seu servidor com o certificado do app.\n\nImpressão digital:\n{fingerprint}', { fingerprint: certificate.fingerprint }),
  });
  if (choice === 0) {
    config.trusted[host] = certificate.fingerprint;
    saveConfig();
    callback(true);
  } else {
    declined.add(certificate.fingerprint);
    callback(false);
  }
});

// Os pedidos que o próprio app faz ao servidor (a transmissão nativa, a câmera, o OBS pelo
// app) não passam pelo certificate-error, que só cobre a página: sem isto, o certificado em
// que a pessoa confiou abria a sala, mas a transmissão parava com ERR_CERT_*. Vale só para o
// servidor configurado e só a impressão digital confiada; o resto segue a conferência normal.
function trustServerCertificate(ses) {
  ses.setCertificateVerifyProc((request, callback) => {
    if (request.errorCode === 0) { callback(-3); return; }
    let server = null;
    try { server = config.server ? new URL(config.server) : null; } catch { /* sem servidor */ }
    const trusted = server && server.protocol === 'https:' && server.hostname === request.hostname
      && Boolean(config.trusted[server.host]) && config.trusted[server.host] === request.certificate?.fingerprint;
    callback(trusted ? 0 : -3);
  });
}

const gotLock = app.requestSingleInstanceLock();
// Versão nova já baixada e não aplicada (ou o Velopack ainda trocando a versão), ou, no
// instalador antigo, o Setup do Velopack já baixado: fecha e abre de novo com ela, antes de
// qualquer janela (só aplica, em segundos; nada para baixar).
const updateFirst = gotLock && process.platform === 'win32' && app.isPackaged && !SELF_TEST
  && (velopack.applyAtStartup({ version: app.getVersion() }) || velopack.migrateAtStartup({ userData: app.getPath('userData'), version: app.getVersion() }));
if (!gotLock) {
  app.quit();
} else if (updateFirst) {
  app.exit(0);
} else {
  app.on('second-instance', () => showMainWindow());

  app.whenReady().then(() => {
    trustServerCertificate(session.defaultSession);
    // Fechou (ou caiu) da última vez com o mouse escondido por um controle: devolve já.
    if (fs.existsSync(path.join(app.getPath('userData'), 'cursor-hidden'))) getSystemCursor();
    if (process.platform === 'win32') app.setAppUserModelId('com.webscreenshare.desktop');
    if (process.platform === 'win32' && velopack.velopackLayout()) {
      velopack.cleanMigration(app.getPath('userData'));
      setTimeout(() => velopack.cleanStaged(velopack.velopackLayout()).catch(() => {}), 5000); // sobras das trocas
      // O atalho WSS no Menu Iniciar (a pesquisa do Windows acha o app pela sigla).
      setTimeout(() => {
        try { require('./start-alias').ensureStartAlias({ shell, layout: velopack.velopackLayout() }); }
        catch (err) { console.error('Atalho WSS:', err && err.message); }
      }, 4000);
    }
    Menu.setApplicationMenu(null);
    shortcuts.setActive(['clipAll', 'clipOwn'], true); // valem sempre (sem tecla, nada registra)
    roomSettings = createRoomSettings({ getContents: () => mainWindow?.webContents, isServer: isServerUrl });
    prepareChangelog();
    changelogPanel = require('./changelog-panel').createChangelogPanel({
      getParent: () => mainWindow,
      getInset: () => (BORDERLESS_FULLSCREEN && mainWindow && !borderlessFullscreen?.active ? 32 * mainWindow.webContents.getZoomFactor() : 0),
      getZoom: panelZoomNow,
      getData: changelogData,
      // O tema da sala, para as novidades seguirem ele também.
      theme: async () => ({ css: await roomThemeCss(), base: roomThemeBase() }),
      visualMode: () => pendingPreferences.visualMode,
      // Viu as novidades desta versão: não abre de novo.
      onClose: () => {
        changelogFrom = null;
        if (config.changelogSeen !== app.getVersion()) { config.changelogSeen = app.getVersion(); saveConfig(); }
      },
    });
    settingsPanel = createSettingsPanel({
      onHere: (msg) => toPage('desktop:here', msg),
      // "Ver novidades" (Configurações > Aplicativo): fecha as Configurações e mostra tudo.
      openChangelog: () => { setImmediate(() => { settingsPanel.close(); changelogPanel.open('all'); }); return { ok: true }; },
      readGamepadProfiles, saveGamepadProfile,
      drivers: driversStatus, driverAction,
      getParent: () => mainWindow, getState: settingsState, save: saveSettings, activity, getShortcuts: shortcutState, shortcutAction,
      // A barra de título própria (janela sem bordas) fica de fora do popup.
      getInset: () => (BORDERLESS_FULLSCREEN && mainWindow && !borderlessFullscreen?.active
        ? 32 * mainWindow.webContents.getZoomFactor() : 0),
      getZoom: panelZoomNow, stepZoom: stepPanelZoom,
      // Trocou o tema nas Configurações: guarda para a janela de início.
      room: { ...roomSettings, action: (value) => roomSettings.action(value).finally(() => {
        if (/^theme-/.test(String(value?.type))) rememberTheme().catch(() => {});
      }) },
      restart: () => {
        for (const name of ['WSS_SERVER', 'WSS_DISABLE_HARDWARE_ACCELERATION', 'WSS_WINDOWED_FULLSCREEN', 'WSS_BORDERLESS_FULLSCREEN']) delete process.env[name];
        setImmediate(() => { app.relaunch(); app.quit(); });
        return { ok: true };
      },
      // Procura direto (o aviso chega na sala sozinho) e responde aqui mesmo.
      mobile: {
        pairing: () => { const value = mobileLocal.pairing(); return { ...value, qr: qrImage(value.url) }; },
        devices: () => mobileLocal.devices(),
        remove: (id) => { mobileLocal.remove(String(id || '')); return mobileLocal.devices(); },
      },
      checkUpdate: async () => {
        const found = await updates.check();
        return { message: (UPDATE_MESSAGES[found.result] || UPDATE_MESSAGES.error)(found) };
      },
      setAutoUpdate,
      setCloseToTray,
      setAppOption,
      language: () => ({ choice: languageChoice(), lang: i18n.lang() }),
      setLanguage,
      captureDirAction,
      imageDirAction,
      gamesAction,
      wallpaperStore: (value) => wallpaperStore.action(value),
    });
    log('system', `${__('App {version} iniciado', { version: app.getVersion() })} · Electron ${process.versions.electron} · ${process.platform} ${require('node:os').release()} · ${__('tela cheia: {mode}', { mode: activePreferences.fullscreen })} · ${activePreferences.hardwareAcceleration ? __('aceleração ativada') : __('aceleração desativada')}`); // i18n-ok
    healthLog.start();
    if (SELF_TEST) {
      setTimeout(() => {
        console.log('SELF-TEST FAIL: a janela não carregou');
        app.exit(1);
      }, 30000);
    }

    const ses = session.defaultSession;
    ses.protocol.handle('wss-gallery', galleryProtocol);
    ses.protocol.handle('wss-wallpaper', (request) => wallpapers.protocol(request));
    const removeAssetBridge = installNativeRoomAssets({ session: ses, getServer: () => config.server,
      getContents: id => BrowserWindow.getAllWindows().find(win => win.webContents.id === id)?.webContents,
      pages: ['settings.html', 'overlay.html'].map(file => pathToFileURL(path.join(PAGES, file)).href) });
    app.once('will-quit', removeAssetBridge);
    ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
      callback(PERMISSIONS.has(permission) && isServerUrl(details.requestingUrl || webContents.getURL()));
    });
    ses.setPermissionCheckHandler((webContents, permission, origin) => PERMISSIONS.has(permission) && isServerUrl(origin));
    // "Compartilhar tela" na sala abre o seletor do app.
    ses.setDisplayMediaRequestHandler(async (request, respond) => {
      // Sem vídeo (cancelou, ou a captura nativa publica sozinha) a sala recebe a recusa, e o
      // Electron também lança um erro aqui. Na troca, ele virava "não foi possível trocar".
      const callback = (streams) => { try { respond(streams); } catch (e) { if (streams.video) throw e; } };
      const origin = request.securityOrigin || (request.frame ? request.frame.url : '');
      let choice = null, switching = false;
      if (isServerUrl(origin)) {
        switching = Boolean(shareSwitch) && Date.now() - shareSwitch < 15000;
        shareSwitch = 0;
        // A captura nativa não ligou: a mesma tela ou janela, na captura do navegador.
        if (!switching && nativeFallback && Date.now() - nativeFallback.at < 60000) choice = nativeFallback.choice;
        else choice = await pickSource({ switching });
        nativeFallback = null;
      }
      if (!choice || !mainWindow) {
        callback({});
        return;
      }
      // Trocar transmissão com a captura nativa no ar (menos para o monitor virtual, que liga
      // do zero): a fonte nova entra na mesma publicação.
      const swapping = switching && !choice.virtual && Boolean(choice.native) && gameCapture.active();
      const previousPicked = picked;
      const display = resolveCaptureDisplay(choice, screen.getAllDisplays());
      picked = { kind: choice.kind, displayId: display ? String(display.id) : choice.displayId || null, virtual: choice.virtualScreen === true,
        hwnd: choice.kind === 'window' ? hwndOf(choice.source?.id) : null };
      // Captura nativa (tela, janela, jogo): o app publica sozinho (a sala recebe "started");
      // aqui não sai vídeo. Som: o do programa, ou o do PC menos o app (sem a voz da sala).
      if (choice.virtual && !choice.native) {
        // Sem a captura nativa (placa sem codificador, captura do navegador escolhida): liga o
        // monitor e entrega a tela dele.
        try {
          stopVirtualDisplay();
          virtualToken = 'starting';
          const monitor = await virtualDisplay.on(choice.virtual, (text) => toPage('desktop:game-capture', { type: 'notice', text }));
          const target = await displayForRect({ x: monitor.left, y: monitor.top, width: monitor.width, height: monitor.height });
          if (!target) throw Error(__('O monitor virtual ligou, mas o Windows não exibiu a tela.'));
          const source = await virtualScreenSource(target.id);
          if (!source) throw Error(__('O monitor virtual ligou, mas a tela não foi encontrada.'));
          picked = { kind: 'screen', displayId: String(target.id), virtual: true };
          watchVirtualBrowser();
          log('stream', __('Monitor virtual pela captura do navegador.'), 'info');
          const streams = { video: source };
          if (choice.audio && SYSTEM_AUDIO) streams.audio = 'loopback';
          windowAudio.stop();
          callback(streams);
        } catch (e) {
          virtualToken = virtualToken || 'starting'; stopVirtualDisplay();
          log('stream', `${__('Monitor virtual')}: ${e.message}`, 'warn');
          toPage('desktop:game-capture', { type: 'notice', text: e.message, ms: 9000 });
          callback({});
        }
        return;
      }
      if (choice.native && (choice.follow || choice.virtual)) {
        try {
          const busy = obsLocal.session();
          if (busy && !['game', 'app'].includes(busy.source)) throw Error(busy.source === 'camera' ? __('A câmera do celular já está transmitindo.') : __('O OBS já está transmitindo.'));
          const sound = choice.audio ? 'system' : null;
          let started;
          if (choice.virtual) {
            stopVirtualDisplay();
            virtualToken = 'starting'; // os drivers não reinstalam no meio
            virtualAudio = Boolean(choice.audio);
            const monitor = await virtualDisplay.on(choice.virtual, (text) => toPage('desktop:game-capture', { type: 'notice', text }));
            const target = await displayForRect({ x: monitor.left, y: monitor.top, width: monitor.width, height: monitor.height });
            if (!target) throw Error(__('O monitor virtual ligou, mas o Windows não exibiu a tela.'));
            picked = { kind: 'screen', displayId: String(target.id), virtual: true };
            started = gameCapture.start({ sourceId: 'special:virtual', kind: 'screen', point: screenCenter(target), name: 'o monitor virtual', sound, title: captureTitle(choice, 'screen', target) }); // i18n-ok
            virtualToken = started.token;
            nativeChoice = null;
          } else {
            const cursor = screen.getCursorScreenPoint();
            const here = displayMatching({ x: cursor.x, y: cursor.y, width: 1, height: 1 }) || screen.getDisplayNearestPoint(cursor);
            const physical = process.platform === 'win32' && screen.dipToScreenPoint ? screen.dipToScreenPoint(cursor) : cursor;
            picked = { kind: 'screen', displayId: String(here.id), follow: true };
            const options = { sourceId: 'special:follow', kind: 'follow', point: { x: Math.round(physical.x), y: Math.round(physical.y) }, name: 'a tela ativa', sound, title: captureTitle(choice, 'screen', here) }; // i18n-ok
            // Se a captura nativa não ligar: a tela onde o mouse está, pela captura do navegador.
            const screenSource = [...lastSources.values()].find((s) => String(s.id).startsWith('screen:') && String(s.display_id) === String(here.id));
            const fallbackChoice = screenSource ? { source: screenSource, kind: 'screen', displayId: String(here.id), audio: choice.audio, windowAudio: false, native: false, gameCapture: false } : null;
            if (swapping) {
              const { token } = gameCapture.switchTo(options);
              pendingSwitch = { token, picked: previousPicked, nativeChoice: fallbackChoice };
              toPage('desktop:game-capture', { type: 'switching', token, follow: true });
              callback({});
              return;
            }
            started = gameCapture.start(options);
            nativeChoice = fallbackChoice;
          }
          toPage('desktop:game-capture', { type: 'started', ...started, virtual: Boolean(choice.virtual), follow: Boolean(choice.follow) });
        } catch (e) {
          if (swapping) {
            picked = previousPicked;
            log('stream', `${__('Trocar transmissão')}: ${e.message}`, 'warn');
            toPage('desktop:game-capture', { type: 'switch-failed', token: gameCapture.active()?.token, error: e.message });
            callback({});
            return;
          }
          if (choice.virtual) { virtualToken = virtualToken || 'starting'; stopVirtualDisplay(); }
          nativeChoice = null;
          log('stream', `${choice.virtual ? __('Monitor virtual') : __('Captura Ativa')}: ${e.message}`, 'warn');
          toPage('desktop:game-capture', { type: 'notice', text: e.message, ms: 9000 });
        }
        callback({});
        return;
      }
      if (choice.native) {
        const kind = choice.gameCapture ? 'game' : choice.kind;
        try {
          const busy = obsLocal.session();
          if (busy && !['game', 'app'].includes(busy.source)) throw Error(busy.source === 'camera' ? __('A câmera do celular já está transmitindo.') : __('O OBS já está transmitindo.'));
          const sound = choice.windowAudio ? 'window' : choice.audio ? 'system' : null;
          const options = { sourceId: choice.source.id, kind, point: kind === 'screen' ? screenCenter(display) : null,
            name: kind === 'screen' ? 'a tela' : choice.source.name, sound, title: captureTitle(choice, kind, display) }; // i18n-ok
          if (swapping) {
            const { token } = gameCapture.switchTo(options);
            pendingSwitch = { token, picked: previousPicked, nativeChoice: { ...choice, native: false, gameCapture: false } };
            toPage('desktop:game-capture', { type: 'switching', token });
            callback({});
            return;
          }
          const started = gameCapture.start(options);
          nativeChoice = { ...choice, native: false, gameCapture: false };
          toPage('desktop:game-capture', { type: 'started', ...started });
        } catch (e) {
          if (swapping) {
            // A transmissão continua com a fonte de antes.
            picked = previousPicked;
            log('stream', `${__('Trocar transmissão')}: ${e.message}`, 'warn');
            toPage('desktop:game-capture', { type: 'switch-failed', token: gameCapture.active()?.token, error: e.message });
            callback({});
            return;
          }
          nativeChoice = null;
          nativeFallback = { choice: { ...choice, native: false, gameCapture: false }, at: Date.now() };
          toPage('desktop:game-capture', { type: 'fallback', kind, error: e.message });
        }
        callback({});
        return;
      }
      const streams = { video: choice.source };
      if (choice.audio && SYSTEM_AUDIO) streams.audio = 'loopback';
      // "Só o som deste programa": o app pega o som do programa da janela e a sala troca o
      // som do PC por ele (se não der, fica o do PC).
      if (choice.windowAudio) windowAudio.start(choice.source.id);
      else windowAudio.stop();
      callback(streams);
    });

    screen.on('display-metrics-changed', (event, display) => {
      if (borderlessFullscreen) borderlessFullscreen.position();
      if (overlay && overlay.displayId === display.id && !overlay.window) {
        const inputDisplay = snapshotInputDisplay(display);
        if (!inputDisplay) { closeOverlay(); return; }
        overlay.inputDisplay = inputDisplay;
        overlay.setBounds(inputDisplay.bounds);
      }
    });
    screen.on('display-removed', (event, display) => {
      if (borderlessFullscreen) borderlessFullscreen.position();
      if (overlay && overlay.displayId === display.id && !overlay.window) closeOverlay();
    });

    startApp().catch((err) => { console.error('Início:', err); if (!mainWindow) createMainWindow(); });
  });

  // Janela de início (app instalado; WSS_SPLASH=1 nos testes): mostra quando acabou de
  // atualizar e abre, sem esperar atualização (ela baixa com o app aberto). Rodando do
  // código-fonte, abre direto.
  async function startApp() {
    const useSplash = !SELF_TEST && !START_HIDDEN && (app.isPackaged || process.env.WSS_SPLASH === '1') && process.env.WSS_SPLASH !== '0';
    const version = app.getVersion();
    const splash = useSplash ? createSplash({ icon: ICON, pages: PAGES, version, theme: cachedTheme() }) : null;
    if (splash) {
      const updated = config.lastVersion && config.lastVersion !== version;
      if (config.lastVersion !== version) { config.lastVersion = version; saveConfig(); }
      if (updated) {
        splash.set({ step: 'updated', version });
        await new Promise((r) => setTimeout(r, 1200));
      }
      splash.set({ step: 'open' });
    }
    createMainWindow();
    if (closeToTrayOn()) tray.show();
    if (splash) {
      const done = () => splash.close();
      mainWindow.once('show', done);
      mainWindow.once('closed', done);
      setTimeout(done, 20000); // nunca fica presa
    }
    if (!SELF_TEST) updates.start();
    // Verificação da atualização no Windows (CI): fecha sozinho depois de um tempo, como
    // quem fecha o app pela bandeja.
    const quitAfter = Number(process.env.WSS_UPDATE_QUIT_AFTER);
    if (quitAfter > 0) setTimeout(() => { quitting = true; app.quit(); }, quitAfter);
  }

  let inputQuitReady = false;
  app.on('before-quit', event => {
    gameCapture.stop();obsLocal.stop();mobileLocal.close();cameraRelay.stop();
    if (process.platform !== 'linux' || !input?.settled || inputQuitReady) return;
    event.preventDefault();
    inputQuitting = true;
    if (controller) setController(null);
    input.close();
    input.settled.finally(() => { inputQuitReady = true; app.quit(); });
  });
  app.on('will-quit', () => {
    // O monitor virtual não fica ligado depois que o app fecha.
    if (virtualToken) { try { virtualDisplay.offSync(); } catch {} virtualToken = null; }
    // O WebRTC nativo do OBS local (node-datachannel) tem threads próprias: sem o
    // cleanup(), depois da primeira transmissão do OBS pelo app o processo não termina.
    try { require('node-datachannel').cleanup(); } catch {}
    restoreSystemCursor();
    windowAudio.stop();
    healthLog.stop();
    activity.close();
    shortcuts.dispose();
    gamepads.close();
    if (input) input.close();
    if (keyHook) keyHook.stop();
  });
  app.on('child-process-gone', (_event, details) => {
    log('error', __('Processo {name}: {reason}, código {code}.', { name: details.serviceName ? `${details.type} (${details.serviceName})` : details.type, reason: details.reason, code: details.exitCode }), 'error');
    healthLog.now(__('Logo depois da queda do processo {type}', { type: details.type }));
    // Sem o processo da placa, o Chromium pode ter passado a decodificar pelo processador.
    if (details.type === 'GPU') setTimeout(() => healthLog.gpu(), 3000).unref?.();
  });
  app.on('window-all-closed', () => app.quit());
}

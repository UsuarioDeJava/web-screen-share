(() => {
  const PRESETS = window.QUALITY_PRESETS;
  const DEFAULT_QUALITY = window.DEFAULT_QUALITY;
  const Video = window.WssVideoPolicy;
  const gpuCapacity = Video.createCapacityController();
  let gpuHardwarePending = null, gpuHardwareAt = -Infinity;
  const transportExperiments = window.WssExperiments.create(localStorage);
  const peerStats = Video.createStatsReader();
  // crypto.randomUUID não existe em endereço sem HTTPS.
  const newUuid = () => ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
  const codecProbe = Video.createCapabilityProbe({ mediaCapabilities: navigator.mediaCapabilities,
    rtpCapabilities: direction => (direction === 'encode' ? window.RTCRtpSender : window.RTCRtpReceiver)?.getCapabilities('video') });
  const TILE_BAR_HEIGHT = 48; // precisa bater com .tile-bar no CSS
  const TILE_BORDER = 1; // borda do .tile no CSS
  const TILE_GAP = 12;
  const MIN_TILE_WIDTH = 280;
  // Miniaturas das outras transmissões quando uma está fixada em destaque.
  const PIN_THUMB_MIN = 160;
  const PIN_THUMB_MAX = 360;

  const ICONS = {
    more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    gallery: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    share: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4M9 10l3-3 3 3M12 7v6"/>',
    stop: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4M9.5 7.5l5 5M14.5 7.5l-5 5"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    volumeX: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="m22 9-6 6M16 9l6 6"/>',
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M16 21h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>',
    minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    youtube: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>',
    jellyfin: '<path d="M12 3c-2.6 0-9.6 12.6-8.3 15.2 1.3 2.5 15.3 2.5 16.6 0C21.6 15.6 14.6 3 12 3z"/><path d="M12 10c-.9 0-3.3 4.3-2.8 5.2.4.9 5.2.9 5.6 0 .5-.9-1.9-5.2-2.8-5.2z"/>',
    library: '<path d="M4 4v16M9 4v16M14 4.5l5.5 15"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    play: '<path d="M7 4.5v15l12.5-7.5z"/>',
    pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    skipNext: '<path d="m5 4.5 10 7.5-10 7.5z"/><path d="M19 5v14"/>',
    captions: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M10 10.5a2 2 0 1 0 0 3M17 10.5a2 2 0 1 0 0 3"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="m2 2 20 20"/>',
    pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    pinOff: '<path d="M12 17v5"/><path d="M15 9.34V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H7.89"/><path d="m2 2 20 20"/><path d="M9 9v1.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h11"/>',
    video: '<path d="m16 13 5.22 3.48a.5.5 0 0 0 .78-.42V7.87a.5.5 0 0 0-.75-.43L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    smilePlus: '<path d="M22 11v1a10 10 0 1 1-9-10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01M16 5h6M19 2v6"/>',
    reply: '<path d="m9 17-5-5 5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
    edit: '<path d="M21.17 6.81a1 1 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/><path d="m15 5 4 4"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
    scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="3.5" height="3.5" rx="0.6"/><rect x="13.5" y="7" width="3.5" height="3.5" rx="0.6"/><rect x="7" y="13.5" width="3.5" height="3.5" rx="0.6"/><path d="M14 14h.01M17 17h.01M14 17h.01M17 14h.01"/>',
    download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    clip: '<rect x="2" y="5" width="15" height="14" rx="2"/><path d="m17 10 5-3v10l-5-3"/><path d="M7 9.5v5l4-2.5z"/>',
    rec: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor"/>',
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
    pip: '<path d="M21 9V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v10c0 1.1.9 2 2 2h4"/><rect width="10" height="7" x="12" y="13" rx="2"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    bellOff: '<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>',
    headphones: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
    headphonesOff: '<path d="M21 14h-1.343"/><path d="M9.128 3.47A9 9 0 0 1 21 12v3.343"/><path d="m2 2 20 20"/><path d="M20.414 20.414A2 2 0 0 1 19 21h-1a2 2 0 0 1-2-2v-3"/><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 2.636-6.364"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
    micOff: '<path d="m2 2 20 20M18.89 13.23A7.12 7.12 0 0 0 19 12v-2M5 10v2a7 7 0 0 0 12 5M15 9.34V5a3 3 0 0 0-5.68-1.33M9 9v3a3 3 0 0 0 5.12 2.12M12 19v3"/>',
    phoneOff: '<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91M22 2 2 22"/>',
    pointer: '<path d="M4.04 4.69a.5.5 0 0 1 .65-.65l16 6.5a.5.5 0 0 1-.06.95l-6.13 1.58a2 2 0 0 0-1.43 1.43l-1.58 6.13a.5.5 0 0 1-.95.06z"/>',
    pointerOff: '<path d="M4.04 4.69a.5.5 0 0 1 .65-.65l16 6.5a.5.5 0 0 1-.06.95l-6.13 1.58a2 2 0 0 0-1.43 1.43l-1.58 6.13a.5.5 0 0 1-.95.06z"/><path d="m2 2 20 20"/>',
    mouse: '<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 6v4"/>',
    crosshair: '<circle cx="12" cy="12" r="10"/><path d="M22 12h-4M6 12H2M12 6V2M12 22v-4"/>',
    move: '<path d="M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    room: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
    bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
    trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/>',
    hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
    hourglass: '<path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.42L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.42L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    gamepad: '<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01"/><path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59C2.6 9.42 2 14.46 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.41-1.41A2 2 0 0 1 9.83 16h4.34a2 2 0 0 1 1.41.59L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.54-.6-6.58-.68-7.26A4 4 0 0 0 17.32 5z"/>',
    broadcast: '<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/>',
  };

  // Reações que sobem por cima da transmissão (o servidor aceita só estas).

  const CONNECTION_LABELS = {
    new: __('iniciando'),
    connecting: __('conectando'),
    connected: __('conectado'),
    disconnected: __('instável'),
    failed: __('falhou'),
    closed: __('encerrada'),
  };

  const $ = (id) => document.getElementById(id);
  const loginEl = $('login');
  const loginForm = $('login-form');
  const nickInput = $('nick');
  const loginBtn = $('login-btn');
  const loginError = $('login-error');
  const appEl = $('app');
  const userListEl = $('user-list');
  const userCountEl = $('user-count');
  const meAvatarEl = $('me-avatar');
  const meNameEl = $('me-name');
  const connDot = $('conn-dot');
  const connText = $('conn-text');
  const btnLeave = $('btn-leave');
  const btnShare = $('btn-share');
  const btnShareMore = $('btn-share-more');
  const shareSplit = $('share-split');
  const shareHint = $('share-hint');
  const liveCountEl = $('live-count');
  const gridEl = $('grid');
  const gridInner = $('grid-inner');
  // Arrastar as transmissões para mudar a ordem (a fixada e a de tela cheia ficam onde estão).
  const tileOrder = window.WssTileOrder.create({ grid: gridEl, inner: gridInner,
    canDrag: (tile) => !tile.classList.contains('is-pinned') && document.fullscreenElement !== tile,
    onMove: () => slideTiles(false) });
  const emptyEl = $('empty');
  let textView = null; // o canal de texto aberto no meio da tela
  let stageTiles = 0; // quadros na tela (sem nenhum, o chat vai para o meio)
  let stageWas = '';
  const emptyHint = $('empty-hint');
  const emptyTitle = $('empty-title');
  const defaultEmptyTitle = emptyTitle.textContent;
  const defaultEmptyHint = emptyHint.innerHTML;
  const loginVersionEl = $('login-version');
  const sidebarVersionEl = $('sidebar-version');
  const loginCertEl = $('login-cert');
  const CERT_WARNING_DAYS = 30;
  // Transmitir pelo OBS: no menu da setinha do Compartilhar tela (no app, fica nas Configurações).
  let obsOn = false;
  let localObsEndpoint=null;
  // A câmera no ar (app do PC): { choice, stream, pc, path, client (celular), starting }.
  let localCamera = null;
  let obsCredentials = null, obsCredentialRequest = null, obsCredentialOwner = null, obsIdentitySupported = false, obsCredentialGeneration = 0;
  try {
    const raw = sessionStorage.getItem('wss-obs-publication');
    const saved = raw && raw.length < 512 ? JSON.parse(raw) : null;
    if (saved && /^pub_[a-f0-9]{32}$/.test(saved.path) && /^[a-f0-9]{64}$/.test(saved.token) && Number.isFinite(saved.expiresAt))
      obsCredentials = { path: saved.path, token: saved.token, expiresAt: saved.expiresAt,
        url: new URL('/obs-publish/' + saved.path.slice(4), location.origin).href, individual: true };
  } catch {}
  const sidebarEl = $('sidebar');
  const btnPeople = $('btn-people');
  const peopleCountEl = $('people-count');
  const topbarConn = $('topbar-conn');
  const btnChat = $('btn-chat');
  const chatUnreadEl = $('chat-unread');
  const chatEl = $('chat');
  const chatList = $('chat-list');
  const chatEmpty = $('chat-empty');
  const chatForm = $('chat-form');
  const chatInput = $('chat-input');
  const chatError = $('chat-error');
  const keysDialog = $('keys-dialog');
  const btnVoice = $('btn-voice');
  const voiceControls = $('voice-controls');
  const voicePeople = $('voice-people');
  const btnMic = $('btn-mic');
  const btnDeafen = $('btn-deafen');
  const btnVoiceLeave = $('btn-voice-leave');
  const sounds = window.RoomSounds;

  // A língua vai junto: os avisos e erros do servidor voltam nela.
  const socket = io({ autoConnect: false, query: { lang: WssI18n.lang() } });
  let stopRelayProbe = null;
  // Identifica esta aba entre reconexões do socket, pro servidor derrubar o
  // socket antigo ("fantasma") em vez de duplicar a pessoa na sala.
  // Este navegador/app: o mesmo de uma vez para outra (F5, reabrir), para o servidor tirar a
  // conexão antiga em vez de deixar a pessoa duplicada.
  const clientId = (() => {
    let id = '';
    try { id = localStorage.getItem('wss-client-id') || ''; } catch {}
    if (!/^[a-z0-9]{12,64}$/.test(id)) {
      id = Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { localStorage.setItem('wss-client-id', id); } catch {}
    }
    return id;
  })();
  const getIceServers = window.createIceServers({ fetch: window.fetch.bind(window),
    onRateLimit: seconds => showToast(__('O servidor limitou as consultas de conexão. Aguarde {seconds} s antes de tentar novamente.', { seconds })) });
  const canShare = Boolean(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  // iOS ignora video.volume (é sempre 1); lá só o botão de mutar funciona.
  const canSetVolume = (() => {
    const probe = document.createElement('video');
    probe.volume = 0.5;
    return probe.volume === 0.5;
  })();

  let wantedName = null;
  let me = null; // { id, name } enquanto estiver na sala
  const users = new Map(); // id -> { id, name, sharing }
  let gallery = null; // a Galeria (gallery.js), criada mais embaixo
  let localStream = null;
  let localGame = null; // captura nativa do app (tela, janela ou jogo pela placa): { token, name, kind, live }
  let capturePending = false, captureAttempt = 0, activeCapture = null;
  let captureMonitor = null, captureState = null;
  let captureHardware = null, captureCodecEstimates = null, captureProbePending = false;
  let captureOptions;
  try { captureOptions = Video.normalize(JSON.parse(localStorage.getItem('wss-capture-options') || '{}')); }
  catch { captureOptions = Video.normalize(); }
  const captureDialog = $('capture-dialog');
  const captureFields = { profile: $('capture-profile'), priority: $('capture-priority'), codec: $('capture-codec'),
    uploadMbps: $('capture-upload'), adaptive: $('capture-adaptive'), preview: $('capture-preview') };
  let selfTile = null;
  // A prévia da própria transmissão (captura do navegador) escondida, como "parar de
  // assistir": sobra espaço pras outras. Fica lembrado; a transmissão segue igual.
  let selfPreviewHidden = false;
  try { selfPreviewHidden = localStorage.getItem('wss-self-preview') === 'off'; } catch {}
  // Monitor virtual pela captura do navegador (app): a prévia fica sempre ligada, como na nativa.
  let localVirtual = false;
  const selfHiddenNow = () => selfPreviewHidden && !localVirtual;
  let uptimeTicker;
  const outgoing = new Map(); // viewerId -> { pc, sid, quality, pending }
  const streams = new Map(); // broadcasterId -> estado do tile de quem está transmitindo
  const extraTiles = new Set(); // quadros que não são transmissão (o YouTube juntos): fixam e entram na grade
  let youtubeTogether = null; // youtube-together.js (criado mais abaixo)
  let jellyfinTogether = null; // jellyfin-together.js, com a biblioteca do Jellyfin do servidor
  let jellyfinOn = false; // o servidor tem um Jellyfin ligado
  let sidCounter = 0;
  const signalQueue = WssSignaling.createQueue({
    handle: ({ from, data, address }) => handleSignal(from, data, address),
    onError: error => console.warn('Erro de sinalização', error),
  });
  let pageVersion = null; // versão do servidor quando esta página foi carregada
  let serverStatus = {};
  let serverOffset = 0; // hora do servidor menos a hora daqui (pro tempo ao vivo)
  // O atraso do som do bot da voz até aqui (s), medido no WebRTC (veja watchBotLag).
  const botLag = { id: null, s: 0, prev: null, timer: null, applied: 0 };
  let shareStartedAt = null; // quando você começou a transmitir (hora daqui)
  let quietUntil = 0; // logo depois de reconectar: sem avisos de quem reconecta junto
  let joinedBefore = false;

  // ---------- helpers de DOM ----------

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name) {
    const span = el('span', 'icon');
    span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
    return span;
  }

  function setIcon(btn, name, label) {
    // Mudou de ícone (fixar e desafixar, silenciar...): o novo entra girando.
    const changed = btn.dataset.icon && btn.dataset.icon !== name;
    btn.dataset.icon = name;
    const svg = icon(name);
    btn.replaceChildren(svg);
    if (changed) window.WssMotion?.swapIn(svg);
    btn.dataset.tip = label; // o balão do tema (shared/tips.js)
    btn.setAttribute('aria-label', label);
  }

  function iconButton(name, label) {
    const btn = el('button', 'icon-btn');
    btn.type = 'button';
    setIcon(btn, name, label);
    return btn;
  }

  // Cor de cada pessoa (avatar, nome no chat, marcação na tela, mouse): a que ela
  // escolheu no perfil ou, sem escolha, uma fixa pelo nick. A foto de perfil (se tiver)
  // entra no lugar da letrinha. Os perfis dos outros chegam com a lista da sala.
  const profileColors = new Map(); // nick -> cor escolhida (#rrggbb)
  const profileHues = new Map(); // nick -> tom escolhido (de antes da cor livre)
  const profileAvatars = new Map(); // nick -> endereço da foto no servidor
  const profileFrames = new Map(); // nick -> endereço da moldura personalizada no servidor
  // Estilo do mouse e das marcações (setinha, efeito, rastro, clique, ping, pincel): o
  // catálogo e os desenhos ficam em js/fx.js. nick -> estilo.
  const Fx = window.WssFx;
  const profileStyles = new Map();
  // myStyle: o que você escolheu (salvo; "imagem própria" continua escolhida mesmo antes de
  // a imagem chegar no servidor). myImages: as suas imagens já mandadas. myFull: o estilo
  // de verdade, com as imagens (é o que aparece, aqui e pros outros).
  let myStyle = Fx.normalize(null);
  const myImages = { cursor: null, ping: null, frame: null };
  // Campo de cada imagem própria no usuário (o servidor usa os mesmos nomes).
  const IMAGE_FIELDS = { cursor: 'cursorImg', ping: 'pingImg', frame: 'frameImg' };
  const plainStyle = (style) => {
    const out = Fx.normalize({ ...style, keepCustom: true });
    delete out.img;
    delete out.pingImg;
    return out;
  };
  try {
    myStyle = plainStyle(JSON.parse(localStorage.getItem('wss-style') || 'null'));
  } catch {}
  let myFull = Fx.normalize(myStyle);
  const refreshMyFull = () => {
    myFull = Fx.normalize({ ...myStyle, img: myImages.cursor, pingImg: myImages.ping });
  };
  const AVATAR_PATH = /^\/avatar\/[0-9a-f]{32}$/;
  const HEX_COLOR = /^#[0-9a-f]{6}$/;
  let myColor = null; // a cor que você escolheu (null: automática), salva neste navegador
  let myHue = null; // só o tom (quem escolheu antes da cor livre), até escolher de novo
  try {
    const savedColor = String(localStorage.getItem('wss-color') || '').toLowerCase();
    const savedHue = parseInt(localStorage.getItem('wss-hue'), 10);
    if (HEX_COLOR.test(savedColor)) myColor = savedColor;
    else if (savedHue >= 0 && savedHue < 360) myHue = savedHue;
  } catch {}

  const { clampByte, hexToRgb, rgbToHex, hsvToRgb, rgbToHsv, hslToHex, hexHue, normalizeHex, luminance, contrast, autoHue } = window.WssColor;

  // O nome escrito na cor escolhida: escura demais pro fundo escuro da sala, clareia só o
  // necessário pra dar pra ler.
  const readableCache = new Map();
  function readable(hex) {
    if (readableCache.has(hex)) return readableCache.get(hex);
    const [r, g, b] = hexToRgb(hex);
    let out = '#ffffff';
    for (let t = 0; t <= 1.001; t += 0.05) {
      const c = rgbToHex(r + (255 - r) * t, g + (255 - g) * t, b + (255 - b) * t);
      if (contrast(c, '#141725') >= 4.5) {
        out = c;
        break;
      }
    }
    readableCache.set(hex, out);
    return out;
  }

  // A cor de alguém: { hue, color }. color: a cor exata que a pessoa escolheu; sem ela,
  // tudo sai do tom (hue), escolhido ou fixo pelo nick. saved: a cor guardada junto (ex.:
  // numa mensagem antiga do chat), pra quem não está mais na sala.
  function toneOf(name, saved) {
    const color = profileColors.get(name);
    if (color) return { hue: hexHue(color), color };
    if (profileHues.has(name)) return { hue: profileHues.get(name) };
    if (saved && HEX_COLOR.test(saved.color || '')) return { hue: hexHue(saved.color), color: saved.color };
    if (saved && Number.isInteger(saved.hue)) return { hue: saved.hue };
    return { hue: autoHue(name) };
  }

  const nameHue = (name) => toneOf(name).hue;
  const styleOf = (name) => (me && name === me.name ? myFull : profileStyles.get(name) || Fx.normalize(null));
  // Pra camada do app (uma página local): as imagens com o endereço completo do servidor.
  const absoluteStyle = (style) => {
    const out = { ...style };
    for (const key of ['img', 'pingImg']) if (out[key]) out[key] = new URL(out[key], location.href).href;
    return out;
  };
  const overlayStyle = (name) => absoluteStyle(styleOf(name));
  const avatarFill = (tone) => tone.color || `hsl(${tone.hue} 45% 42%)`;
  // Letra em cima da cor: escura numa cor clara (amarelo, branco...), senão branca.
  const inkFor = (tone) => (tone.color && luminance(tone.color) > 0.36 ? '#12141c' : '#ffffff');
  const nameFill = (tone, lightness) => (tone.color ? readable(tone.color) : `hsl(${tone.hue} ${lightness})`);
  // Mouse, marcação, rabisco e reação: a cor exata (ou a viva do tom), sempre em #rrggbb.
  const markFill = (tone) => tone.color || hslToHex(tone.hue, 95, 64);

  // A moldura do perfil numa foto (lista, chat, ponteiro): a personalizada só com a imagem no
  // servidor.
  function paintFrame(node, name) {
    const frame = profileLooks.get(name)?.frame || 'none';
    const frameImg = frame === 'custom' ? profileFrames.get(name) : null;
    node.dataset.photoFrame = frame === 'custom' && !frameImg ? 'none' : frame;
    node.style.setProperty('--frame-color', markFill(toneOf(name)));
    if (frameImg) node.style.setProperty('--frame-img', `url("${frameImg}")`);
    else node.style.removeProperty('--frame-img');
  }
  // A moldura para a camada de marcações do app (o endereço da imagem completo).
  function frameFor(name) {
    const frame = profileLooks.get(name)?.frame || 'none';
    const img = frame === 'custom' ? profileFrames.get(name) : null;
    return { frame, frameImg: img ? new URL(img, location.href).href : null };
  }

  function paintAvatar(node, name) {
    const photo = profileAvatars.get(name);
    const tone = toneOf(name);
    paintFrame(node, name);
    node.dataset.name = name;
    node.textContent = photo ? '' : [...name][0] || '?';
    node.style.setProperty('--avatar', avatarFill(tone));
    node.style.setProperty('--avatar-ink', inkFor(tone));
    node.style.backgroundImage = photo ? `url("${photo}")` : '';
    node.classList.toggle('has-photo', Boolean(photo));
    return node;
  }

  function avatar(name) {
    return paintAvatar(el('span', 'avatar'), name);
  }

  // Nome colorido (chat): guarda de quem é, pra mudar de cor junto com o perfil.
  function paintNick(node, name) {
    node.dataset.nickStyle = profileLooks.get(name)?.nick || 'normal';
    node.style.setProperty('--nick-color', nameFill(toneOf(name), '75% 72%'));
  }

  function paintName(node, msg, lightness) {
    node.dataset.nickStyle = profileLooks.get(msg.name)?.nick || 'normal';
    node.dataset.hueName = msg.name;
    node.dataset.hueSl = lightness;
    if (Number.isInteger(msg.hue)) node.dataset.hue = String(msg.hue);
    if (HEX_COLOR.test(msg.color || '')) node.dataset.color = msg.color;
    node.style.setProperty('--name', nameFill(toneOf(msg.name, msg), lightness));
  }

  // Remonta os perfis pela lista da sala; se algo mudou, repinta o que já está na tela.
  const profileLooks = new Map();
  let myLookSettings = window.WssProfileLook.normalize();
  try { myLookSettings = window.WssProfileLook.normalize(JSON.parse(localStorage.getItem('wss-profile-look'))); } catch {}
  // Troca o seu estilo do nick e a moldura: guarda e, na sala, avisa os outros.
  function setMyLook(look) {
    myLookSettings = window.WssProfileLook.normalize(look);
    try { localStorage.setItem('wss-profile-look', JSON.stringify(myLookSettings)); } catch {}
    if (!me) return;
    socket.emit('profile', { look: myLookSettings });
    renderUsers();
  }
  // Datas festivas (js/festive.js): a moldura da data na primeira abertura e, depois dela,
  // a de antes.
  function festiveFrame() {
    const frame = window.WssFestiveRoom?.frameFor(myLookSettings.frame);
    if (frame) setMyLook({ ...myLookSettings, frame });
  }
  function indexProfiles() {
    const colors = new Map();
    const hues = new Map();
    const photos = new Map();
    const styles = new Map();
    const looks = new Map();
    const frames = new Map();
    // Quem está em outra sala ou fora (conversas diretas): só a foto e a cor.
    for (const p of [...(direct?.people() || []), ...roomList.flatMap((r) => r.members || [])]) {
      if (typeof p.color === 'string' && HEX_COLOR.test(p.color)) colors.set(p.name, p.color);
      if (Number.isInteger(p.hue)) hues.set(p.name, p.hue);
      if (typeof p.avatar === 'string' && AVATAR_PATH.test(p.avatar)) photos.set(p.name, p.avatar);
    }
    for (const u of users.values()) {
      if (u.kind === 'obs') continue; // o OBS usa o perfil de quem tem o mesmo nick
      if (u.name) { colors.delete(u.name); hues.delete(u.name); photos.delete(u.name); }
      looks.set(u.name, window.WssProfileLook.normalize(u.id === me?.id ? myLookSettings : u.look));
      if ((u.style && typeof u.style === 'object') || u.cursorImg || u.pingImg) {
        const imgs = { img: AVATAR_PATH.test(u.cursorImg || '') ? u.cursorImg : null, pingImg: AVATAR_PATH.test(u.pingImg || '') ? u.pingImg : null };
        styles.set(u.name, JSON.stringify(Fx.normalize({ ...(u.style || {}), ...imgs })));
      }
      if (typeof u.color === 'string' && HEX_COLOR.test(u.color)) colors.set(u.name, u.color);
      if (Number.isInteger(u.hue)) hues.set(u.name, u.hue);
      if (typeof u.avatar === 'string' && AVATAR_PATH.test(u.avatar)) photos.set(u.name, u.avatar);
      if (typeof u.frameImg === 'string' && AVATAR_PATH.test(u.frameImg)) frames.set(u.name, u.frameImg);
    }
    const same = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);
    const knownStyles = new Map([...profileStyles].map(([k, v]) => [k, JSON.stringify(v)]));
    const sameLooks = looks.size === profileLooks.size && [...looks].every(([name,look]) =>
      profileLooks.get(name)?.nick === look.nick && profileLooks.get(name)?.frame === look.frame);
    if (sameLooks && same(colors, profileColors) && same(hues, profileHues) && same(photos, profileAvatars) && same(frames, profileFrames) && same(styles, knownStyles)) return;
    profileLooks.clear();
    for (const [name,look] of looks) profileLooks.set(name,look);
    for (const [target, source] of [[profileColors, colors], [profileHues, hues], [profileAvatars, photos], [profileFrames, frames]]) {
      target.clear();
      for (const [k, v] of source) target.set(k, v);
    }
    profileStyles.clear();
    for (const [k, v] of styles) profileStyles.set(k, JSON.parse(v));
    meNameEl.dataset.nickStyle = myLookSettings.nick;
    if (me) meNameEl.style.setProperty('--nick-color', nameFill(toneOf(me.name), '75% 72%'));
    for (const node of document.querySelectorAll('.avatar[data-name]')) paintAvatar(node, node.dataset.name);
    for (const node of document.querySelectorAll('[data-hue-name]')) {
      node.dataset.nickStyle = looks.get(node.dataset.hueName)?.nick || 'normal';
      const saved = { hue: node.dataset.hue === undefined ? undefined : Number(node.dataset.hue), color: node.dataset.color };
      node.style.setProperty('--name', nameFill(toneOf(node.dataset.hueName, saved), node.dataset.hueSl));
    }
    if (me) onMyProfileChanged();
  }

  function exitFullscreen() {
    const result = document.exitFullscreen && document.exitFullscreen();
    if (result && result.catch) result.catch(() => {});
  }

  // Avisos (notices.js): a pilha no canto de cima das transmissões. O que era toast entra
  // nela; erros ficam em vermelho. O mesmo texto de novo troca o que está na tela.
  // No canto das transmissões; com o chat no meio e sem transmissões, no canto da área de baixo.
  const notices = window.WssNotices.create({ observe: document.querySelector('.content'),
    anchor: () => document.querySelector(appEl.classList.contains('chat-stage') && !appEl.classList.contains('stage-tiles') ? '.content' : '.stage') });
  const ERROR_TEXT = /^(Não foi possível|Falha|A transmissão (parou|caiu)|A conexão com o servidor caiu|A câmera (perdeu|desligou)|Permissão do microfone|Nenhum microfone|O microfone exige|O servidor limitou|Controle revogado|Receptor de comandos)/;
  function showToast(text, ms = 5000) {
    const value = String(text || '');
    if (!value) return;
    notices.show({ id: `toast:${value}`, kind: ERROR_TEXT.test(value) ? 'error' : 'info', text: value, timeout: ms });
  }
  // Os que ficam até fechar (avisos e versões novas): fechado no X, não volta enquanto o app
  // (ou a aba) estiver aberto.
  function stickyNotice(key, opts) {
    const store = `wss-notice-closed:${key}`;
    try { if (sessionStorage.getItem(store)) return null; } catch {}
    return notices.show({ timeout: 0, ...opts, onClose: (reason) => {
      if (reason === 'user') { try { sessionStorage.setItem(store, '1'); } catch {} }
      opts.onClose?.(reason);
    } });
  }

  // Partes da sala em arquivo próprio, criadas mais embaixo (quando o que elas usam existe):
  // conversas diretas, arquivos e busca do chat, e o menu de cada pessoa.
  let direct = null, chatFiles = null, chatSearch = null, peopleMenu = null;
  let fileLimitMb = 0; // o maior arquivo do chat (0: só imagens)

  // ---------- login / sala ----------

  try { nickInput.value = localStorage.getItem('wss-nick') || ''; } catch {}
  // No app, quem entrou pelo nick entra sozinho da próxima vez (até clicar em Sair).
  const AUTO_JOIN = 'wss-auto-join';
  function setAutoJoin(on) {
    try { if (on) localStorage.setItem(AUTO_JOIN, '1'); else localStorage.removeItem(AUTO_JOIN); } catch {}
  }
  function autoJoinWanted() {
    try { return localStorage.getItem(AUTO_JOIN) === '1'; } catch { return false; }
  }

  function setPageVersion(version) {
    if (pageVersion || !version) return;
    pageVersion = version;
    const label = version === 'dev' ? __('versão de desenvolvimento') : __('versão {version}', { version });
    loginVersionEl.textContent = label;
    sidebarVersionEl.textContent = label;
    window.wssServerVersion = version === 'dev' ? __('em desenvolvimento') : version; // topo das Configurações
  }

  function showCertificateWarning(cert) {
    if (!cert) return;
    const expires = new Date(cert.expiresAt);
    const days = Math.ceil((expires.getTime() - Date.now()) / 86400000);
    if (days > CERT_WARNING_DAYS) return;
    const date = expires.toLocaleDateString(WssI18n.locale());
    const host = cert.names[0] || '';
    const text = days <= 0
      ? (host ? __('O certificado HTTPS deste servidor ({host}) venceu em {date}. Para renovar, execute "tailscale cert" no servidor e reinicie o app.', { host, date })
        : __('O certificado HTTPS deste servidor venceu em {date}. Para renovar, execute "tailscale cert" no servidor e reinicie o app.', { date }))
      : host ? __n(days, 'O certificado HTTPS deste servidor ({host}) vence amanhã, em {date}. Para renovar, execute "tailscale cert" no servidor e reinicie o app.',
        'O certificado HTTPS deste servidor ({host}) vence em {n} dias, em {date}. Para renovar, execute "tailscale cert" no servidor e reinicie o app.', { host, date })
        : __n(days, 'O certificado HTTPS deste servidor vence amanhã, em {date}. Para renovar, execute "tailscale cert" no servidor e reinicie o app.',
          'O certificado HTTPS deste servidor vence em {n} dias, em {date}. Para renovar, execute "tailscale cert" no servidor e reinicie o app.', { date });
    loginCertEl.textContent = text;
    loginCertEl.classList.toggle('is-expired', days <= 0);
    loginCertEl.hidden = false;
    stickyNotice(`cert:${cert.expiresAt}`, { id: 'cert', kind: days <= 0 ? 'error' : 'warn', text });
  }

  let serverStatusRequest = null;
  function loadServerStatus() {
    if (serverStatusRequest) return serverStatusRequest;
    serverStatusRequest = fetch('/status', { cache: 'no-store' })
    .then((res) => res.ok ? res.json() : null)
    .then((status) => {
      if (!status) return;
      serverStatus = status;
      if (!LOCAL_REPLAY && replaySupported !== Boolean(status.replay)) { replaySupported = Boolean(status.replay); serverWant = null; syncClips(); }
      setPageVersion(status.version);
      showCertificateWarning(status.certificate);
      obsOn = Boolean(status.obs);
      applyRoomSettings({ ...status });
      if (status.accounts) enableAccounts();
      if (status.proxy) stickyNotice('proxy', { id: 'proxy', kind: 'warn', text: proxyWarningText(status.proxy.port) });
    })
    .catch(() => {}).finally(() => { serverStatusRequest = null; });
    return serverStatusRequest;
  }

  // Aberta por um proxy reverso (ex.: Caddy numa porta "+30000") sem PUBLIC_PORT: o
  // TURN do servidor não atravessa o proxy.
  function proxyWarningText(port) {
    return __('Página aberta por um proxy na porta {port}: o TURN do servidor não passa por ele e algumas conexões podem falhar. Defina PUBLIC_PORT com a porta publicada diretamente no servidor e reinicie.', { port });
  }

  // O servidor atualizou e esta página ainda é a de antes.
  function showServerUpdate(version) {
    stickyNotice(`server:${version}`, { id: 'server-update', kind: 'update', text: __('Nova versão disponível. Recarregue a página.'),
      actions: [{ label: __('Recarregar'), primary: true, run: () => { window.location.reload(); return false; } }] });
  }

  function showLogin(error) {
    appEl.hidden = true;
    loginEl.hidden = false;
    loginForm.hidden = false;
    newpassForm.hidden = true;
    loginBtn.disabled = false;
    loginBtn.textContent = __('Entrar');
    loginError.textContent = error || '';
    if (accountsMode && nickInput.value) passwordInput.focus();
    else nickInput.focus();
  }

  // ---------- contas (opcional: ACCOUNTS=on no servidor) ----------
  // Com contas, só entra quem tem conta: nick e senha. A sessão (um token) fica guardada
  // neste navegador/app e da próxima vez entra direto. A conta Admin só abre a
  // administração (/admin); as contas com administração entram na sala e abrem a
  // administração pelo botão do escudo.
  const passwordInput = $('password');
  const newpassForm = $('newpass-form');
  const btnAdmin = $('btn-admin');
  let accountsMode = false;
  let account = null; // { id, nick, admin, root, mustChange, obsKey }
  let session = null;
  try { session = localStorage.getItem('wss-session') || null; } catch {}
  function saveSession(token) {
    session = token || null;
    try {
      if (session) localStorage.setItem('wss-session', session);
      else localStorage.removeItem('wss-session');
    } catch {}
  }
  // Pra assistir pelo OBS (WHEP) com contas: a sessão vai junto.
  const authHeaders = () => (accountsMode && session ? { Authorization: `Bearer ${session}` } : {});
  let roomSettings = { roomName: '', notice: '', sharing: 'all', control: true };

  function enableAccounts() {
    if (accountsMode) return;
    accountsMode = true;
    passwordInput.hidden = false;
    $('login-sub').textContent = __('Entre com a sua conta.');
    $('login-hint').textContent = __('Peça uma conta ao administrador do servidor.');
    $('ptab-account').hidden = false;
    if (session && socket.connected) resumeSession();
  }

  // O nome da sala, o recado da entrada e as regras que o dono escolheu no painel.
  function applyRoomSettings(next) {
    roomSettings = {
      roomName: typeof next.roomName === 'string' ? next.roomName : roomSettings.roomName,
      notice: typeof next.notice === 'string' ? next.notice : roomSettings.notice,
      sharing: next.sharing === 'admins' ? 'admins' : 'all',
      control: next.control !== false,
    };
    if (typeof next.tempRooms === 'boolean') { tempRoomsAllowed = next.tempRooms; renderRooms(); }
    fileLimitMb = Number.isInteger(next.fileLimitMb) ? next.fileLimitMb : 0;
    renderAttachButton();
    $('login-title').textContent = roomSettings.roomName || 'Web Screen Share';
    $('room-name').textContent = roomSettings.roomName || 'Web Screen Share';
    $('login-notice').textContent = roomSettings.notice;
    $('login-notice').hidden = !roomSettings.notice;
    if (typeof next.obs === 'boolean') obsOn = next.obs;
    jellyfinOn = next.jellyfin === true;
  }
  const shareAllowed = () => roomSettings.sharing !== 'admins' || Boolean(me && me.admin);

  // A administração é a página /admin: numa aba nova do navegador ou, no app, numa janela dele.
  // Entra sozinha com a sessão desta conta. Nos apps antigos, abre no navegador do sistema.
  const adminUrl = (part = '') => new URL(`/admin${part}`, location.href).href;
  function openAdmin() {
    if (!account || !account.admin) return;
    window.open(adminUrl(), '_blank', 'noopener');
  }
  btnAdmin.addEventListener('click', openAdmin);

  // Entrou na conta (ou voltou numa sessão guardada): cria a senha, vai pra
  // administração (a conta Admin) ou entra na sala.
  function afterAuth(enter) {
    try { localStorage.setItem('wss-nick', account.nick); } catch {}
    nickInput.value = account.nick;
    if (account.mustChange) {
      showNewPass();
      return;
    }
    if (account.root) {
      wantedName = null;
      if (desktop?.adminWindow) {
        // A janela entra com a sessão guardada, e é ela que a tira daqui (admin.js).
        const token = session;
        forgetAccount();
        try { localStorage.setItem('wss-session', token); } catch {}
        window.open(adminUrl('#conta'), '_blank', 'noopener');
        showLogin(__('A conta Admin só acessa a administração, que foi aberta em outra janela.'));
      } else if (desktop) {
        window.open(adminUrl(), '_blank', 'noopener');
        socket.emit('auth:logout');
        forgetAccount();
        showLogin(__('A conta Admin só acessa a administração, que foi aberta no navegador.'));
      } else location.assign(adminUrl('#conta'));
      return;
    }
    if (enter || wantedName) {
      wantedName = account.nick;
      loginBtn.disabled = true;
      loginBtn.textContent = __('Entrando…');
      join();
    }
  }

  function resumeSession(enter = true) {
    socket.emit('auth:resume', { token: session }, (res) => {
      if (!res || res.error) {
        const wasIn = Boolean(me) || Boolean(wantedName);
        forgetAccount();
        if (wasIn || !loginEl.hidden) showLogin(wasIn ? (res && res.error) || __('Entre de novo.') : '');
        return;
      }
      account = res.account;
      afterAuth(enter);
    });
  }

  function forgetAccount() {
    saveSession(null);
    account = null;
    wantedName = null;
  }

  // Sair da conta: a sessão deste aparelho acaba (as dos outros continuam).
  function logout() {
    leaveVoice();
    stopSharing();
    socket.emit('auth:logout');
    forgetAccount();
    if (me) leaveRoomLocally();
    showLogin();
  }

  function showNewPass() {
    loginEl.hidden = false;
    appEl.hidden = true;
    loginForm.hidden = true;
    newpassForm.hidden = false;
    $('newpass-nick').textContent = account.nick;
    $('newpass-error').textContent = '';
    $('newpass').value = '';
    $('newpass2').value = '';
    $('newpass').focus();
  }

  newpassForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const next = $('newpass').value;
    const error = $('newpass-error');
    if (next.length < 6) { error.textContent = __('A senha precisa de pelo menos 6 caracteres.'); return; }
    if (next !== $('newpass2').value) { error.textContent = __('As duas senhas não estão iguais.'); return; }
    $('newpass-btn').disabled = true;
    socket.emit('auth:password', { next }, (res) => {
      $('newpass-btn').disabled = false;
      if (!res || res.error) { error.textContent = (res && res.error) || __('Não foi possível salvar a senha.'); return; }
      account = res.account;
      afterAuth(true);
    });
  });
  $('newpass-cancel').addEventListener('click', logout);

  // A conta mudou do lado do servidor (nick, administração) ou acabou.
  socket.on('auth:account', (next) => {
    if (!next || !account || next.id !== account.id) return;
    const renamed = next.nick !== account.nick;
    account = next;
    if (me) {
      me.admin = Boolean(next.admin);
      btnAdmin.hidden = !me.admin;
      if (renamed) rejoin();
    }
  });
  socket.on('auth:expired', (msg) => {
    const wasIn = Boolean(me) || Boolean(account);
    leaveVoice();
    stopSharing();
    forgetAccount();
    if (me) leaveRoomLocally();
    if (wasIn) showLogin((msg && msg.reason) || __('A sua sessão acabou: entre de novo.'));
  });
  socket.on('room:kicked', (msg) => {
    leaveVoice();
    stopSharing();
    wantedName = null;
    setAutoJoin(false);
    saveSession(null);
    account = null;
    if (me) leaveRoomLocally();
    showLogin(msg && msg.until ? bannedText(msg) : msg && msg.by ? __('Você foi desconectado da sala por {name}.', { name: msg.by }) : __('Você foi desconectado da sala.'));
  });
  // Expulso por um tempo: até quando, no relógio daqui (com o dia, se não for hoje).
  function bannedText({ until, by }) {
    const d = new Date(until);
    const time = d.toLocaleTimeString(WssI18n.times(), { hour: '2-digit', minute: '2-digit' });
    const when = d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(WssI18n.locale(), { day: 'numeric', month: 'long' })}, ${time}`;
    return by && by !== 'Administração' ? __('{name} expulsou você da sala até {when}.', { name: by, when }) : __('Você foi expulso da sala até {when}.', { when }); // i18n-ok
  }
  // A administração parou a sua transmissão: a tela, a captura do app, o OBS e a câmera.
  socket.on('share:stopped', (msg) => {
    if (localGame) stopGameCapture(); else stopSharing();
    if (localCamera) stopCamera();
    showToast(msg && msg.by ? __('{name} parou a sua transmissão.', { name: msg.by }) : __('A administração parou a sua transmissão.'), 9000);
  });
  // O microfone, pela administração: aqui ele trava; nos outros, a sua voz não toca.
  socket.on('voice:silenced', (msg) => {
    const self = me && users.get(me.id);
    if (!self) return;
    const on = Boolean(msg && msg.on);
    if (on) self.silenced = true; else delete self.silenced;
    if (voice.joined) sendVoiceState(); else renderUsers();
    showToast(on ? __('A administração silenciou o seu microfone.') : __('O seu microfone foi liberado.'), 8000);
  });
  socket.on('room:settings', (next) => {
    if (!next) return;
    applyRoomSettings(next);
    if (me) renderUsers();
  });
  socket.on('share:refused', (msg) => {
    stopSharing();
    showToast((msg && msg.reason) || __('Você não pode transmitir nesta sala.'));
  });

  // Trocou de nick: sai e entra de novo com o nick novo (pros outros, sai um e entra o
  // outro; transmissão e voz continuam).
  function rejoin() {
    if (!me || !account) return;
    socket.emit('leave');
    leaveRoomLocally();
    wantedName = account.nick;
    join();
  }

  function showApp() {
    loginEl.hidden = true;
    appEl.hidden = false;
    meNameEl.textContent = me.name;
    paintAvatar(meAvatarEl, me.name);
    renderAll();
  }

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    // Saiu porque entrou em outro lugar: com a sessão guardada, volta sem digitar a senha.
    if (replacedHere) {
      replacedHere = false;
      if (accountsMode && session) {
        passwordInput.hidden = false;
        sounds.unlock();
        loginBtn.disabled = true;
        loginBtn.textContent = __('Entrando…');
        loginError.textContent = '';
        if (socket.connected) resumeSession(); else socket.connect();
        return;
      }
    }
    const name = nickInput.value.replace(/\s+/g, ' ').trim();
    if (!name) {
      loginError.textContent = __('Digite um nick.');
      return;
    }
    // Com contas, a senha vai junto.
    const password = passwordInput.value;
    if (accountsMode && !password) {
      loginError.textContent = __('Digite a senha.');
      passwordInput.focus();
      return;
    }
    sounds.unlock(); // o navegador só libera som depois de um clique
    loginBtn.disabled = true;
    loginBtn.textContent = socket.connected ? __('Entrando…') : __('Conectando ao servidor…');
    loginError.textContent = '';
    try {
      if (!serverStatus.version) await loadServerStatus();
      if (accountsMode) {
        if (!socket.connected) socket.connect();
        socket.emit('auth:login', { nick: name, password }, (res) => {
          if (!res || res.error) {
            showLogin((res && res.error) || __('Não foi possível entrar.'));
            passwordInput.select();
            return;
          }
          passwordInput.value = '';
          saveSession(res.token);
          account = res.account;
          afterAuth(true);
        });
        return;
      }
      wantedName = name;
      try { localStorage.setItem('wss-nick', name); } catch {}
      if (socket.connected) join(); else socket.connect();
    } catch (error) { showLogin(error.message || __('Não foi possível entrar.')); }
  });

  // O relógio do servidor: 5 idas e voltas, vale a mais rápida (a hora de lá é a do meio
  // dela). Servidor antigo (sem 'clock'): fica a hora da entrada.
  let clockTimer = null;
  async function syncClock() {
    clearTimeout(clockTimer);
    let best = null;
    for (let i = 0; i < 5 && socket.connected; i += 1) {
      const t0 = Date.now();
      const now = await new Promise((resolve) => socket.timeout(2000).emit('clock', null, (err, v) => resolve(err ? null : v)));
      const t1 = Date.now();
      if (!Number.isFinite(now)) break;
      if (!best || t1 - t0 < best.rtt) best = { rtt: t1 - t0, offset: now - (t0 + t1) / 2 };
      await new Promise((r) => setTimeout(r, 120));
    }
    if (best) { serverOffset = best.offset; syncMediaSession(); }
    clockTimer = setTimeout(syncClock, 10 * 60000);
  }

  function join() {
    festiveFrame();
    const joinSentAt = Date.now();
    socket.emit('join', { name: wantedName, clientId, look:myLookSettings, hue: myColor ? hexHue(myColor) : myHue, color: myColor, style: Fx.isDefault(myStyle) ? null : myStyle,
      room: currentRoom?.id || savedRoom() }, (res) => {
      if (!res || res.error) {
        wantedName = null;
        setAutoJoin(false);
        stopSharing();
        // Com contas: sem sessão (expirou), ou a conta ainda precisa de senha nova.
        if (res && res.auth && account && account.mustChange) { showNewPass(); return; }
        if (res && res.auth && account && account.root) { afterAuth(false); return; }
        showLogin(res && res.banned ? bannedText(res.banned) : (res && res.error) || __('Não foi possível entrar na sala.'));
        return;
      }
      me = { id: res.me.id, name: res.me.name, admin: Boolean(res.me.admin) };
      if (desktop && !accountsMode) setAutoJoin(true);
      btnAdmin.hidden = !me.admin;
      if (res.settings) applyRoomSettings(res.settings);
      stopRelayProbe?.();
      if (transportExperiments.snapshot().active.relaySelection && window.WssRelayProbe)
        stopRelayProbe = window.WssRelayProbe.start(socket);
      assetUploadHttp = res.assetUpload === 1;
      scenesOn = res.scenes === 1 && Boolean(window.WssScene);
      // Permissões de controle não sobrevivem a uma queda (o servidor já cancelou): o
      // aviso do app some junto.
      if (window.wssDesktop && window.wssDesktop.controlState) window.wssDesktop.controlState({ on: false });
      if (Number.isFinite(res.now)) { serverOffset = res.now - (joinSentAt + Date.now()) / 2; syncClock(); }
      // Voltando de uma queda (ou do app atualizando), os outros reconectam junto com
      // você: isso não vira aviso de "entrou" nem de "começou a transmitir".
      if (joinedBefore) quietUntil = Date.now() + 8000;
      joinedBefore = true;
      setPageVersion(res.version);
      obsIdentitySupported = res.obsPublication === 1;
      loadServerStatus();
      // O container reinicia ao atualizar e o socket reconecta sozinho, mas esta
      // página continua com o código antigo até ser recarregada.
      if (res.version && res.version !== pageVersion) showServerUpdate(res.version);
      else notices.close('server-update');
      users.clear();
      for (const u of res.users) users.set(u.id, u);
      if (res.me.silenced && users.get(me.id)) users.get(me.id).silenced = true;
      direct?.load(res.direct);
      for (const talk of res.direct || []) roomUnread.set(talk.id, talk.unread);
      applyRoom(res.room, res.rooms);
      indexProfiles();
      sendDesktopIdentity();
      renderSceneTop();
      // Reconexão no meio de uma transmissão: continua transmitindo.
      if (localStream) {
        users.get(me.id).sharing = true;
        socket.emit('share', true, shareStartedAt + serverOffset);
      }
      if (voice.joined) {
        users.get(me.id).voice = voiceState();
        socket.emit('voice:join', voiceState());
      }
      showApp();
      hereHub.refresh({ again: true });
      reporting.joined();
      maybeAskConsent();
      if(obsIdentitySupported && desktop?.obsLocal) configureLocalObs().catch(e=>showToast(__('Entrada OBS local indisponível: {message}', { message: e.message })));
      renewCamera();
      presenceSent = ''; syncPresence(true);
      setTimeout(sendGamepadLimit, 500);
      gallery?.announce();
      serverWant = null; syncClips();
      loadRoomChat(res.chat || []);
      window.WssMobileHost?.room(true); // WSS Mobile: a porta do celular abre com o app na sala
      renderCamera();
      if (voice.joined) {
        for (const u of users.values()) {
          if (u.id === me.id || !u.voice) continue;
          if (u.voice.path) connectPathVoice(u.id);
          else if (shouldOffer(u.id)) connectVoice(u.id);
        }
      } else if (desktop && voicePref.in && !voiceRestored) {
        // O app fechou (ou recarregou) com você na voz: volta para ela, na sala em que estava.
        voiceRestored = true;
        joinVoice();
      }
      voiceRestored = true;
      for (const u of users.values()) {
        if (u.sharing && u.id !== me.id) addStreamTile(u);
      }
      // O que estava no ar antes da queda e não está mais: conta a janela pra retomar
      // a partir de agora (se voltar logo, volta do jeito que estava).
      const live = new Set([...streams.values()].map((s) => s.key));
      for (const [key, prefs] of streamPrefs) {
        if (prefs.endedAt == null && !live.has(key)) prefs.endedAt = Date.now();
      }
      renderUsers(); // agora com os quadros criados (botões de assistir/ir pra tela)
      // Com contas, o perfil salvo no servidor vale; sem ele (ou sem contas), vai o daqui.
      if (res.profile === 1) adoptServerProfile(res.me); else restoreProfilePhoto();
      if (obsCredentials && obsIdentitySupported) getObsPublication().catch(() => {});
    });
  }

  // Transmissão nova abre sozinha, mas sem som. Como você deixou cada uma (assistindo
  // ou fechada no X, som, volume, qualidade) fica guardado pelo nick, que sobrevive a
  // reconexões: quando a SUA conexão cai e volta (ou o app é atualizado), ou quando a
  // transmissão cai e volta logo (ex.: o OBS reconectando), ela volta do mesmo jeito,
  // inclusive fixada em destaque. endedAt: quando a transmissão acabou (null = no ar).
  const streamPrefs = new Map(); // chave -> { watching, muted, volume, quality, endedAt }
  const RESUME_WINDOW_MS = 60000;
  const streamKey = (user) => `${user.kind === 'obs' ? 'obs' : 'web'}:${user.name}`;
  let pinnedKey = null; // transmissão fixada em destaque (uma só)

  // watching: a transmissão abre sozinha ao entrar no ar (a sua própria do OBS, não:
  // pra ver, é o Assistir na lista).
  // O volume que você deixou em cada transmissão (Configurações › Assistir › Lembrar o volume), pela
  // pessoa: a próxima dela começa igual.
  let streamVolumes = {};
  try { streamVolumes = Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem('wss-stream-volumes') || '{}') || {}).filter(([, v]) => v > 0 && v <= 1)); } catch {}
  let streamVolumesTimer = null;
  function keepStreamVolume(s) {
    if (!userPrefs.rememberVolume || !s.prefs || !(s.volume > 0)) return;
    const key = streamKey(s);
    delete streamVolumes[key]; // no fim: as 200 mais recentes ficam
    streamVolumes = Object.fromEntries([...Object.entries(streamVolumes), [key, Math.round(s.volume * 100) / 100]].slice(-200));
    clearTimeout(streamVolumesTimer);
    streamVolumesTimer = setTimeout(() => { try { localStorage.setItem('wss-stream-volumes', JSON.stringify(streamVolumes)); } catch {} }, 300);
  }
  function forgetStreamVolumes() {
    streamVolumes = {};
    clearTimeout(streamVolumesTimer);
    try { localStorage.removeItem('wss-stream-volumes'); } catch {}
  }
  function prefsFor(key, watching = true) {
    const saved = streamPrefs.get(key);
    if (saved && (saved.endedAt == null || Date.now() - saved.endedAt < RESUME_WINDOW_MS)) {
      saved.endedAt = null;
      return saved;
    }
    if (pinnedKey === key) pinnedKey = null;
    const prefs = { watching, muted: userPrefs.startMuted, volume: streamVolumes[key] ?? userPrefs.watchVolume / 100, quality: userPrefs.watchQuality, endedAt: null };
    streamPrefs.set(key, prefs);
    return prefs;
  }

  // keepPublishing: a conexão com a sala caiu (rede, servidor reiniciando). O OBS e a captura
  // nativa continuam no ar pelo repasse do app; ao voltar, a sala renova a publicação.
  function leaveRoomLocally({ keepPublishing = false } = {}) {
    // Numa queda curta, a câmera e o celular também continuam (a sala renova ao voltar).
    if (!keepPublishing) {
      window.WssMobileHost?.room(false);
      stopCamera?.();
    }
    reporting.left();
    if (!keepPublishing) { localObsEndpoint = null; desktop?.obsLocal?.(null).catch(() => {}); }
    stopRelayProbe?.(); stopRelayProbe = null;
    obsCredentialGeneration++; obsCredentialOwner = null;
    signalQueue.reset();
    me = null;
    resetControl();
    // Continua "na voz": ao reconectar, as conexões de voz são refeitas.
    for (const id of [...voicePeers.keys()]) closeVoicePeer(id);
    for (const id of [...outgoing.keys()]) closeOutgoing(id);
    for (const id of [...streams.keys()]) removeStreamTile(id);
    resetScenes();
    users.clear();
    renderAll();
    renderSceneTop();
  }

  btnLeave.addEventListener('click', async () => {
    obsCredentials = null; obsCredentialOwner = null;
    try { sessionStorage.removeItem('wss-obs-publication'); } catch {}
    leaveVoice();
    streamPrefs.clear();
    pinnedKey = null;
    roomSeen.clear();
    roomUnread.clear();
    joinedBefore = false;
    stopSharing();
    setAutoJoin(false);
    if (accountsMode) {
      logout();
      return;
    }
    socket.emit('leave');
    wantedName = null;
    leaveRoomLocally();
    currentRoom = null;
    showLogin();
  });

  function setConnection(ok) {
    connDot.className = `dot me-dot ${ok ? 'ok' : 'err'}`;
    connText.textContent = ok ? __('Conectado') : __('Reconectando…');
    connText.classList.toggle('is-ok', ok);
    // A lista de pessoas fica escondida no computador: o aviso aparece no topo também.
    topbarConn.hidden = ok;
  }

  socket.on('connect', () => {
    setConnection(true);
    // Com contas, o socket novo precisa da sessão de novo antes de entrar (a sessão
    // guardada entra direto, inclusive ao abrir a página).
    if (accountsMode && session) resumeSession();
    else if (wantedName) join();
  });

  // A mesma conta (ou este navegador/app) entrou de novo em outro lugar: esta sai e não
  // reconecta sozinha, senão as duas ficariam se derrubando. "Entrar aqui" volta.
  let replacedHere = false;
  socket.on('session:replaced', () => {
    replacedHere = true;
    leaveVoice();
    stopSharing();
  });
  function showReplaced() {
    showLogin(accountsMode ? __('A sua conta entrou na sala em outro lugar.') : __('Você entrou na sala em outro lugar.'));
    if (accountsMode && session) passwordInput.hidden = true;
    loginBtn.textContent = __('Entrar aqui');
  }

  socket.on('disconnect', (reason) => {
    setConnection(false);
    if (replacedHere) {
      if (me) leaveRoomLocally();
      wantedName = null;
      showReplaced();
      return;
    }
    if (me) leaveRoomLocally({ keepPublishing: ['transport close', 'transport error', 'ping timeout', 'io server disconnect'].includes(reason) });
    if (reason !== 'io server disconnect') return; // queda: o Socket.IO reconecta sozinho
    // O servidor fechou a conexão ao parar (reiniciando ou atualizando o container): nesse
    // caso o Socket.IO não tenta de novo sozinho. Tenta, como numa queda.
    setTimeout(() => { if (!socket.connected) socket.connect(); }, 1000);
  });

  socket.on('user:joined', (user) => {
    if (!me) return;
    users.set(user.id, user);
    if (user.voice && user.voice.path) onVoiceJoined(user);
    // Quem entra pelo OBS já chega transmitindo.
    if (user.sharing) addStreamTile(user);
    renderUsers();
    if (user.kind === 'obs') announceLive(user.name, user.bot || user.source === 'app' ? '' : user.source === 'game' ? 'game' : user.source === 'camera' ? 'camera' : 'obs');
    else announceJoin(user.name);
  });

  socket.on('user:updated', (user) => {
    if (!me) return;
    const before = users.get(user.id);
    users.set(user.id, user);
    const existing = streams.get(user.id);
    if (user.kind === 'obs' && existing && before?.ownerId !== user.ownerId) {
      // Só o participante que ganha/perde a propriedade muda seus controles
      // locais. Os demais mantêm a mesma conexão WHEP e a imagem em reprodução.
      if (existing.mine !== Boolean(me && user.ownerId === me.id)) {
        removeStreamTile(user.id);
        if (user.sharing) addStreamTile(user);
      }
    }
    if (user.sharing && !(before && before.sharing)) {
      addStreamTile(user);
      announceLive(user.name, '');
    }
    if (!user.sharing && before && before.sharing) removeStreamTile(user.id, { ended: true });
    if (Boolean(user.voice) !== Boolean(before && before.voice)) {
      if (user.voice) onVoiceJoined(user);
      else onVoiceLeft(user.id);
    }
    if (Boolean(user.silenced) !== Boolean(before && before.silenced)) applyPeerVolume(user.id);
    renderUsers();
  });

  socket.on('user:left', ({ id }) => {
    if (!me || id === me.id) return;
    signalQueue.remove(id);
    const gone = users.get(id);
    if (gone && gone.kind !== 'obs') announceLeave(gone.name);
    closeVoicePeer(id);
    users.delete(id);
    if (gone && gone.kind !== 'obs') releaseAltStrokes(gone.name);
    clearPeerCursors((key) => key.endsWith(`|${id}`));
    removeStreamTile(id, { ended: true });
    closeOutgoing(id);
    if (liveScenes.delete(id) || sceneAccess.delete(id)) applyScenes();
    renderUsers();
  });

  // ---------- salas ----------
  // Cada sala tem as próprias pessoas, transmissões, voz e chat. A lista mostra todas; a
  // sua abre com a lista completa. Trocar de sala leva junto a sua transmissão e a voz.
  let currentRoom = null; // { id, name, temp }
  let roomList = []; // [{ id, name, temp, kind, live, members: [...] }]
  // A primeira sala nasce como "Geral": sem ninguém ter mudado o nome, aparece na língua de quem vê.
  const localRoom = (room) => (room && room.id === 'sala' && room.name === 'Geral' ? { ...room, name: __('Geral') } : room); // i18n-ok
  const isTextRoom = (id) => Boolean(id) && roomList.some((r) => r.id === id && r.kind === 'text');
  // Conversas diretas (direct.js): o id começa com d_. Como os canais de texto, abrem no meio da
  // tela e guardam todas as mensagens.
  const isDirect = (id) => Boolean(window.WssDirect?.is(id));
  const isTalk = (id) => isDirect(id) || isTextRoom(id);
  const roomNameOf = (id) => (isDirect(id) ? direct?.get(id)?.name : roomList.find((r) => r.id === id)?.name) || '';
  const roomChatButtons = new Map(); // sala -> o botão do chat dela na lista
  let tempRoomsAllowed = true;
  // Os textos que o CSS desenha por cima do vídeo (::after).
  for (const [name, text] of Object.entries({ controlling: __('Controlando · com o mouse aqui em cima, todas as teclas vão para lá'),
    'mouse-game': __('Mouse por movimento · clique para prender o mouse'), 'mouse-locked': __('Mouse preso · Esc solta') })) document.documentElement.style.setProperty(`--txt-${name}`, JSON.stringify(text));
  const roomsEl = $('rooms');
  const roomNewForm = $('room-new');
  const roomNewName = $('room-new-name');
  const btnRoomNew = $('btn-room-new');
  const roomTitle = $('room-title');
  const savedRoom = () => { try { return localStorage.getItem('wss-room') || null; } catch { return null; } };
  function applyRoom(room, list) {
    if (room && typeof room.id === 'string') {
      currentRoom = { id: room.id, name: String(localRoom(room).name || ''), temp: room.temp === true };
      try { localStorage.setItem('wss-room', currentRoom.id); } catch {}
    }
    if (Array.isArray(list)) roomList = list.map(localRoom);
    renderRooms();
    window.WssMobileHost?.changed();
  }
  socket.on('rooms:list', (list) => {
    if (!me || !Array.isArray(list)) return;
    list = list.map(localRoom);
    roomList = list;
    const mine = list.find((r) => r.id === currentRoom?.id);
    if (mine && mine.name !== currentRoom.name) { currentRoom.name = mine.name; window.WssMobileHost?.changed(); } // renomeada
    // O chat de uma sala que sumiu: volta para o da sua.
    const gone = (room) => !isDirect(room) && !list.some((r) => r.id === room);
    for (const room of roomUnread.keys()) if (gone(room)) roomUnread.delete(room);
    if (textView && gone(textView)) closeTextChannel();
    if (chatRoom && gone(chatRoom)) showRoomChat(null);
    indexProfiles();
    renderRooms();
    renderChatTitle();
    renderUnread();
  });

  // Mudou de sala (você trocou, criou uma, a administração levou ou a sala foi apagada):
  // quem não está na nova some sem aviso, quem está aparece, e a voz entra de novo.
  socket.on('room:moved', (snap) => {
    if (!me || !snap || !snap.room || !Array.isArray(snap.users)) return;
    if (textView) closeTextChannel();
    quietUntil = Date.now() + 3000;
    const next = new Set(snap.users.map((u) => u.id));
    for (const [id, u] of [...users]) {
      if (id === me.id || next.has(id)) continue;
      if (u.kind === 'obs' && u.ownerId === me.id) continue; // as suas transmissões vêm junto
      signalQueue.remove(id);
      closeVoicePeer(id);
      users.delete(id);
      if (u.kind !== 'obs') releaseAltStrokes(u.name);
      clearPeerCursors((key) => key.endsWith(`|${id}`));
      removeStreamTile(id, { ended: true });
      closeOutgoing(id);
    }
    for (const u of snap.users) users.set(u.id, u);
    liveScenes.clear();
    sceneAccess = new Set();
    closeSceneEditors();
    const self = users.get(me.id);
    if (self && localStream) self.sharing = true;
    applyRoom(snap.room, snap.rooms);
    indexProfiles();
    if (voice.joined && self) {
      self.voice = voiceState();
      socket.emit('voice:join', voiceState());
      for (const u of users.values()) {
        if (u.id === me.id || !u.voice) continue;
        if (u.voice.path) connectPathVoice(u.id);
        else if (shouldOffer(u.id)) connectVoice(u.id);
      }
    } else if (self && userPrefs.voiceOnSwitch && (snap.how === 'switch' || snap.how === 'created')) {
      // Entrou numa sala: já entra na voz dela, como no Discord.
      joinVoice({ auto: true });
    }
    for (const u of users.values()) if (u.sharing && u.id !== me.id) addStreamTile(u);
    loadRoomChat(snap.chat || []);
    window.WssMobileHost?.chatReset?.();
    const name = currentRoom.name;
    if (snap.how === 'created') chatNote(__('Sala {name} criada: chame a galera.', { name }));
    else if (snap.how === 'removed') { chatNote(__('A sala em que você estava foi apagada. Você está na {name}.', { name })); showToast(__('Você foi para a sala {name}.', { name })); }
    else if (snap.how === 'admin') showToast(__('A administração moveu você para a sala {name}.', { name }));
    sounds.play('join');
    renderAll();
  });

  function switchRoom(id) {
    if (textView) closeTextChannel();
    if (!me || !id || id === currentRoom?.id) return;
    socket.emit('room:switch', { room: id }, (res) => {
      if (res && res.error) showToast(res.error);
    });
  }
  function openRoomForm(open) {
    roomNewForm.hidden = !open;
    if (!open) return;
    roomNewName.value = me ? __('Sala do {name}', { name: me.name }).slice(0, 32) : '';
    roomsEl.scrollTop = roomsEl.scrollHeight;
    roomNewName.focus();
    roomNewName.select();
  }
  btnRoomNew.addEventListener('click', () => openRoomForm(roomNewForm.hidden));
  roomNewName.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); openRoomForm(false); } });
  roomNewForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = roomNewName.value.trim();
    if (!name) { roomNewName.focus(); return; }
    const button = roomNewForm.querySelector('button');
    button.disabled = true;
    socket.emit('room:create', { name }, (res) => {
      button.disabled = false;
      if (res && res.error) { showToast(res.error); return; }
      openRoomForm(false);
    });
  });

  // A bolinha pequena de quem está em outra sala (só o que a lista das salas traz).
  function memberFace(m) {
    const face = el('span', 'avatar avatar-xs');
    const tone = toneOf(m.name, m);
    face.textContent = m.avatar ? '' : [...m.name][0] || '?';
    face.style.setProperty('--avatar', avatarFill(tone));
    face.style.setProperty('--avatar-ink', inkFor(tone));
    if (typeof m.avatar === 'string' && AVATAR_PATH.test(m.avatar)) { face.style.backgroundImage = `url("${m.avatar}")`; face.classList.add('has-photo'); }
    return face;
  }
  function roomHead(r, current) {
    const head = el('button', current ? 'room-head is-current' : 'room-head');
    head.type = 'button';
    if (!current) {
      head.title = __('Entrar na sala {name}', { name: r.name });
      head.addEventListener('click', () => switchRoom(r.id));
    } else {
      // No celular a lista vira a faixa de cima: a sala atual abre o menu das salas. Com um
      // canal de texto aberto, volta para a sala.
      head.addEventListener('click', () => { if (textView) closeTextChannel(); else if (!desktopLayout.matches) openRoomMenu(head); });
    }
    const mark = icon(r.temp ? 'hourglass' : 'room');
    mark.classList.add('room-icon');
    if (r.temp) {
      mark.classList.add('is-temp');
      mark.dataset.tip = __('Temporária');
      mark.dataset.tipSub = __('Some quando todo mundo sair');
      mark.setAttribute('aria-label', __('Sala temporária'));
      mark.setAttribute('role', 'img');
    }
    head.append(mark, el('span', 'room-name-text', r.name));
    if (r.live) {
      const live = el('span', 'room-live', String(r.live));
      live.title = __n(r.live, '{n} transmissão ao vivo', '{n} transmissões ao vivo');
      head.append(live);
    }
    // A linha da sala: entrar (ou o menu, no celular), o chat dela e quantos estão lá.
    const line = el('div', current ? 'room-line is-current' : 'room-line');
    line.append(head, roomChatButton(r));
    if (current) {
      userCountEl.hidden = false;
      line.append(userCountEl);
    } else if (r.members.length) line.append(el('span', 'room-count', String(r.members.length)));
    return line;
  }
  function renderRooms() {
    if (!roomsEl) return;
    btnRoomNew.hidden = !me || !tempRoomsAllowed;
    if (!tempRoomsAllowed && !roomNewForm.hidden) openRoomForm(false);
    roomTitle.replaceChildren();
    roomTitle.disabled = !currentRoom;
    if (currentRoom) {
      if (currentRoom.temp) {
        const mark = icon('hourglass');
        mark.classList.add('room-icon', 'is-temp');
        mark.dataset.tip = __('Temporária');
        mark.dataset.tipSub = __('Some quando todo mundo sair');
        roomTitle.append(mark);
      }
      roomTitle.append(el('span', 'room-title-text', currentRoom.name), icon('chevronDown'));
      document.title = `${currentRoom.name} · ${roomSettings.roomName || 'Web Screen Share'}`;
    } else roomTitle.textContent = __('Transmissões');
    const all = roomList.length ? roomList : currentRoom ? [{ ...currentRoom, members: [], live: 0 }] : [];
    const list = all.filter((r) => r.kind !== 'text');
    const texts = all.filter((r) => r.kind === 'text');
    roomChatButtons.clear();
    const blocks = list.map((r) => {
      const current = r.id === currentRoom?.id;
      const block = el('section', current ? 'room is-current' : 'room');
      block.dataset.room = r.id;
      block.append(roomHead(r, current));
      if (current) block.append(userListEl);
      else if (r.members.length) {
        const ul = el('ul', 'room-members');
        for (const m of r.members) {
          const li = el('li', 'room-member');
          li.append(memberFace(m), el('span', 'room-member-name', m.name));
          if (m.bot) li.append(el('span', 'tag tag-bot', 'BOT'));
          if (m.live) { const dot = el('span', 'room-member-live'); dot.title = __('Ao vivo'); li.append(dot); }
          if (m.voice) { const v = icon(m.voice.deafened ? 'headphonesOff' : m.voice.muted ? 'micOff' : 'headphones'); v.classList.add('room-member-voice'); v.title = __('Na voz'); li.append(v); }
          li.title = __('Entrar na sala {name}', { name: r.name });
          li.addEventListener('click', () => switchRoom(r.id));
          li.addEventListener('contextmenu', (e) => peopleMenu?.open(e, m));
          ul.append(li);
        }
        block.append(ul);
      }
      return block;
    });
    // Os canais de texto ficam embaixo das salas, num grupo só deles.
    if (texts.length) blocks.push(textChannelsBlock(texts));
    if (direct?.enabled) blocks.push(direct.block(textView));
    // O formulário de sala nova fica no fim; a lista da sala atual é sempre o mesmo nó.
    roomsEl.replaceChildren(...blocks, roomNewForm);
    if (!currentRoom) roomsEl.append(userListEl);
    if (me) renderRoomChatButtons();
    if (!roomMenu.hidden) fillRoomMenu();
  }

  // Os canais de texto: # nome e as não lidas; clicar abre o canal no meio da tela.
  function textChannelsBlock(texts) {
    const block = el('section', 'room text-channels');
    block.append(el('h3', 'text-channels-title', __('Canais de texto')));
    for (const r of texts) {
      const item = el('button', textView === r.id ? 'text-channel is-open' : 'text-channel');
      item.type = 'button';
      item.dataset.room = r.id;
      item.setAttribute('aria-pressed', String(textView === r.id));
      const mark = icon('hash');
      mark.classList.add('room-icon');
      item.append(mark, el('span', 'room-name-text', r.name), el('span', 'room-unread'));
      item.addEventListener('click', () => (textView === r.id ? closeTextChannel() : openTextChannel(r.id)));
      roomChatButtons.set(r.id, item);
      block.append(item);
    }
    return block;
  }

  // O menu das salas (o nome da sala em cima; no celular, também a sala na faixa): entra
  // em outra ou cria uma temporária.
  const roomMenu = el('div', 'room-menu motion-pop');
  roomMenu.hidden = true;
  roomMenu.setAttribute('role', 'menu');
  document.body.append(roomMenu);
  let roomMenuAnchor = null;
  function fillRoomMenu() {
    const items = (roomList.length ? roomList : currentRoom ? [{ ...currentRoom, members: [], live: 0 }] : []).map((r) => {
      const item = el('button', r.id === currentRoom?.id ? 'room-menu-item is-current' : 'room-menu-item');
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(r.id === currentRoom?.id));
      const mark = icon(r.temp ? 'hourglass' : 'room');
      mark.classList.add('room-icon');
      if (r.temp) mark.classList.add('is-temp');
      item.append(mark, el('span', 'room-name-text', r.name));
      if (r.temp) item.append(el('span', 'room-menu-temp', __('temporária')));
      if (r.live) item.append(el('span', 'room-live', String(r.live)));
      item.append(el('span', 'room-count', String(r.members.length)));
      if (r.kind === 'text') {
        item.replaceChildren(icon('hash'), el('span', 'room-name-text', r.name));
        item.firstChild.classList.add('room-icon');
        item.setAttribute('aria-checked', String(textView === r.id));
        item.classList.toggle('is-current', textView === r.id);
        item.addEventListener('click', () => { closeRoomMenu(); openTextChannel(r.id); });
        return item;
      }
      item.addEventListener('click', () => { closeRoomMenu(); switchRoom(r.id); });
      return item;
    });
    for (const talk of direct?.enabled ? direct.list().filter((t) => t.last) : []) {
      const item = el('button', textView === talk.id ? 'room-menu-item is-current' : 'room-menu-item');
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.setAttribute('aria-checked', String(textView === talk.id));
      const unread = roomUnread.get(talk.id) || 0;
      item.append(icon('chat'), el('span', 'room-name-text', talk.name));
      item.firstChild.classList.add('room-icon');
      if (unread) item.append(el('span', 'room-unread', unreadText(unread)));
      item.addEventListener('click', () => { closeRoomMenu(); openTextChannel(talk.id); });
      items.push(item);
    }
    if (direct?.enabled) {
      const item = el('button', 'room-menu-item');
      item.type = 'button';
      item.setAttribute('role', 'menuitem');
      item.append(icon('plus'), el('span', 'room-name-text', __('Nova conversa')));
      item.firstChild.classList.add('room-icon');
      item.addEventListener('click', () => { const anchor = roomMenuAnchor; closeRoomMenu(); direct.choose(anchor); });
      items.push(item);
    }
    roomMenu.replaceChildren(...items);
    if (tempRoomsAllowed) {
      const form = el('form', 'room-menu-new');
      const name = el('input');
      name.maxLength = 32;
      name.autocomplete = 'off';
      name.placeholder = __('Nova sala temporária');
      name.setAttribute('aria-label', __('Nome da sala nova'));
      const go = el('button', 'btn btn-primary', __('Criar'));
      go.type = 'submit';
      form.append(name, go);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (!name.value.trim()) { name.focus(); return; }
        go.disabled = true;
        socket.emit('room:create', { name: name.value.trim() }, (res) => {
          go.disabled = false;
          if (res && res.error) { showToast(res.error); return; }
          closeRoomMenu();
        });
      });
      roomMenu.append(form);
    }
  }
  function placeRoomMenu() {
    if (!roomMenuAnchor) return;
    const r = roomMenuAnchor.getBoundingClientRect();
    const width = roomMenu.offsetWidth;
    roomMenu.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, r.left))}px`;
    roomMenu.style.top = `${r.bottom + 6}px`;
  }
  function openRoomMenu(anchor) {
    if (!me) return;
    if (!roomMenu.hidden && roomMenuAnchor === anchor) { closeRoomMenu(); return; }
    roomMenuAnchor = anchor;
    fillRoomMenu();
    roomMenu.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    placeRoomMenu();
  }
  function closeRoomMenu() {
    if (roomMenu.hidden) return;
    roomMenu.hidden = true;
    roomMenuAnchor?.setAttribute('aria-expanded', 'false');
    roomMenuAnchor = null;
  }
  roomTitle.addEventListener('click', () => openRoomMenu(roomTitle));
  document.addEventListener('pointerdown', (e) => {
    if (!roomMenu.hidden && !roomMenu.contains(e.target) && !roomMenuAnchor?.contains(e.target)) closeRoomMenu();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !roomMenu.hidden) { e.stopPropagation(); closeRoomMenu(); } }, true);
  window.addEventListener('resize', () => { if (!roomMenu.hidden) placeRoomMenu(); });


  // ---------- renderização ----------

  function renderAll() {
    renderUsers();
    renderShareButton();
    layoutGrid();
  }

  // Uma linha por pessoa. A transmissão OBS vinculada ao ID do participante entra
  // na linha dessa pessoa; a de quem só está no OBS, sem a página aberta, fica sozinha.
  function roomEntries() {
    const myId = me && me.id;
    const entries = [];
    const byId = new Map();
    for (const u of users.values()) {
      if (u.kind === 'obs') continue;
      const entry = { user: u, live: Boolean(u.sharing), obs: false, streamIds: u.sharing && u.id !== myId ? [u.id] : [] };
      entries.push(entry);
      byId.set(u.id, entry);
    }
    for (const u of users.values()) {
      if (u.kind !== 'obs') continue;
      const entry = byId.get(u.ownerId);
      if (entry) {
        entry.live = true;
        if (u.bot) entry.botStream = true; else if (relayTag(u)) entry.obs = relayTag(u);
        entry.streamIds.push(u.id);
      } else {
        entries.push({ user: u, live: true, obs: !u.bot && relayTag(u), botStream: Boolean(u.bot), streamIds: [u.id] });
      }
    }
    return entries;
  }

  function renderUsers() {
    indexProfiles();
    hereHub.repaint();
    const myId = me && me.id;
    const list = roomEntries().sort((a, b) =>
      (b.user.id === myId) - (a.user.id === myId) || b.live - a.live || a.user.name.localeCompare(b.user.name));
    userCountEl.textContent = list.length;
    userListEl.replaceChildren(...list.map((entry) => {
      const u = entry.user;
      const li = el('li', entry.live ? 'user is-live' : 'user');
      li.dataset.person = u.name;
      // Ao vivo: anel vermelho na foto e "AO VIVO" embaixo dela. "você" e "OBS" vão numa
      // linha pequena embaixo do nick, sem tirar espaço do nome.
      const face = el('span', entry.live ? 'user-face is-live' : 'user-face');
      const photo = avatar(u.name);
      if (u.voice) photo.dataset.voiceId = u.id;
      face.append(photo);
      if (entry.live) face.append(el('span', 'live-mark', __('AO VIVO')));
      const nick = el('span', 'user-name', u.name);
      paintNick(nick, u.name);
      const label = el('span', 'user-text');
      label.append(nick);
      if (u.playing) {
        const playing = el('span', 'user-playing');
        playing.append(icon('gamepad'), el('span', null, __('Jogando {playing}', { playing: u.playing })));
        label.append(playing);
      }
      // YouTube juntos aberto por essa pessoa: o vídeo e, se você fechou o quadro, Assistir.
      const yt = youtubeTogether?.ofUser(u.id);
      if (yt) {
        const line = el('span', 'user-playing user-yt');
        line.append(icon('youtube'), el('span', null, yt.title ? `YouTube: ${yt.title}` : 'YouTube'));
        label.append(line);
      }
      const jf = jellyfinTogether?.ofUser(u.id);
      if (jf) {
        const line = el('span', 'user-playing user-yt');
        line.append(icon('jellyfin'), el('span', null, jf.title ? `Jellyfin: ${jf.title}` : 'Jellyfin'));
        label.append(line);
      }
      const tags = [];
      if (u.id === myId) tags.push(el('span', 'user-you', __('você')));
      if (u.bot || entry.botStream) tags.push(el('span', 'tag tag-bot', 'BOT'));
      if (entry.obs) tags.push(el('span', 'tag tag-obs', entry.obs === 'OBS' && u.kind === 'obs' && !u.ownerId ? __('OBS · sem vínculo') : entry.obs));
      const tiles = entry.streamIds.map((id) => streams.get(id)).filter(Boolean);
      const watched = tiles.find((s) => s.watching);
      const unwatched = tiles.filter((s) => !s.watching);
      const selfHidden = u.id === myId && Boolean(localStream) && selfHiddenNow();
      const resume = () => (u.id === myId ? setSelfPreview(true) : unwatched.forEach(resumeWatching));
      if (yt?.hidden) {
        const btn = el('button', 'watch-btn');
        btn.type = 'button';
        btn.setAttribute('aria-label', __('Assistir o YouTube de {name}', { name: u.name }));
        btn.append(icon('eye'), __('Assistir'));
        btn.addEventListener('click', (e) => { e.stopPropagation(); youtubeTogether.show(yt.id); });
        tags.push(btn);
      }
      if (jf?.hidden) {
        const btn = el('button', 'watch-btn');
        btn.type = 'button';
        btn.setAttribute('aria-label', __('Assistir o Jellyfin de {name}', { name: u.name }));
        btn.append(icon('eye'), __('Assistir'));
        btn.addEventListener('click', (e) => { e.stopPropagation(); jellyfinTogether.show(jf.id); });
        tags.push(btn);
      }
      if (unwatched.length || selfHidden) {
        const btn = el('button', 'watch-btn');
        btn.type = 'button';
        btn.title = u.id === myId ? __('Ver a sua própria transmissão') : __('Assistir a tela de {name}', { name: u.name });
        btn.setAttribute('aria-label', btn.title);
        btn.append(icon('eye'), __('Assistir'));
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          resume();
        });
        tags.push(btn);
      }
      if (tags.length) {
        const meta = el('span', 'user-meta');
        meta.append(...tags);
        label.append(meta);
      }
      li.append(face, label);
      if (u.voice) li.append(voiceIndicator(u));
      const grant = controlGrantButton(u);
      if (grant) li.append(grant);
      // Galeria: quem tem a pasta dos clipes ou dos prints no app.
      if (u.gallery && gallery && !u.kind) {
        const own = u.id === myId;
        const g = el('button', 'icon-btn user-gallery-btn');
        g.type = 'button';
        g.append(icon('gallery'));
        g.dataset.tip = own ? __('Sua galeria') : __('Galeria');
        g.setAttribute('aria-label', own ? __('Abrir a sua galeria') : __('Ver a galeria de {name}', { name: u.name }));
        g.addEventListener('click', (e) => { e.stopPropagation(); gallery.open(u.id); });
        li.append(g);
      }
      // Botão direito, ou o ⋯ da linha: conversar e, para a administração, moderar.
      if (!u.kind) {
        const person = { ...u, live: entry.live || Boolean(yt) };
        const more = peopleMenu?.button(person);
        if (more) {
          label.after(more); // antes da voz e da galeria: aparece sem empurrar nem cobrir os botões
          li.addEventListener('contextmenu', (e) => peopleMenu.open(e, person));
          // Na faixa do celular, o toque na pessoa abre o menu (com transmissões, o toque assiste).
          if (!tiles.length && !selfHidden) li.addEventListener('click', (e) => { if (!desktopLayout.matches) peopleMenu.open(e, person, li); });
        }
      }
      if (tiles.length || selfHidden) {
        li.tabIndex = 0;
        li.title = watched ? __('Ir para a tela de {name}', { name: u.name }) : u.id === myId ? __('Ver a sua própria transmissão') : __('Assistir a tela de {name}', { name: u.name });
        const go = () => (watched ? focusTile(watched.id) : resume());
        li.addEventListener('click', go);
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      }
      if (u.voice && volumeOpenFor === u.id && canAdjustVoice(u)) {
        li.classList.add('has-volume');
        li.append(voiceVolumeRow(u));
      }
      return li;
    }));
    syncGalleryButton();
    const live = list.filter((entry) => entry.live).length;
    liveCountEl.textContent = live ? __('{live} ao vivo', { live }) : '';
    peopleCountEl.textContent = list.length;
    controlTargetsShown = myControlStream();
    const unwatched = [...streams.values()].some((s) => !s.watching && !s.mine);
    btnPeople.classList.toggle('has-unwatched', unwatched);
    btnPeople.title = unwatched
      ? __('Pessoas na sala · há transmissões que você não está assistindo')
      : __('Pessoas na sala');
    renderVoice();
    syncObsOverlay();
    renderNowPlaying();
    if (controlDialog.open) renderControlPanel();
    window.WssMobileHost?.changed(); // o estado mudou: o celular recebe de novo
  }

  // ---- tocando agora (bot de música): capa, nome, artista e o tempo. Onde fica é escolha
  // de cada um (Configurações > Aplicativo): na barra de cima (o padrão), numa faixa
  // embaixo dela, numa faixa embaixo das transmissões, flutuando no canto delas, num cartão
  // no fim da lista da sala ou escondido.
  // Wallpaper animado atrás da sala (wallpaper.js, só no app; Configurações › Aparência).
  const wallpaper = window.WssWallpaper?.create() || null;
  const nowPlayingEl = $('now-playing');
  let nowPlayingTimer = null;
  const NP_PLACES = ['top', 'strip', 'bottom', 'float', 'side', 'off'];
  let nowPlayingPlace = (() => {
    try { const saved = localStorage.getItem('wss-now-playing-place'); return NP_PLACES.includes(saved) ? saved : 'top'; } catch { return 'top'; }
  })();
  const narrowTopbar = window.matchMedia('(max-width: 760px)');
  const topbarEl = document.querySelector('.topbar');
  // Sem espaço na barra de cima (celular, janela estreita, voz e muitos botões), o banner
  // vira a faixa e volta quando abre espaço. Medido direto: na barra, a largura dele; na
  // faixa, o vão entre o título e os botões (a folga entre 190 e 200 evita ficar pulando).
  const topbarGap = () => topbarEl.querySelector('.topbar-actions').getBoundingClientRect().left
    - topbarEl.querySelector('.topbar-title').getBoundingClientRect().right - 28;
  function nowPlayingFits() {
    if (narrowTopbar.matches) return false;
    if (nowPlayingAt !== 'top') return topbarGap() >= 200;
    return nowPlayingEl.hidden || nowPlayingEl.getBoundingClientRect().width >= 190;
  }
  let nowPlayingAt = null;
  function placeNowPlaying(force = true) {
    const place = nowPlayingPlace === 'top' && !nowPlayingFits() ? 'strip' : nowPlayingPlace;
    if (!force && place === nowPlayingAt) return;
    nowPlayingAt = place;
    if (place === 'top') document.querySelector('.topbar-title').insertBefore(nowPlayingEl, $('topbar-conn'));
    else if (place === 'float') document.querySelector('.stage').append(nowPlayingEl);
    else if (place === 'bottom') document.querySelector('.stage').append(nowPlayingEl); // só embaixo das transmissões (o chat fica inteiro)
    else if (place === 'side') document.querySelector('.sidebar').insertBefore(nowPlayingEl, document.querySelector('.sidebar-foot')); // cartão no fim da lista, em cima da versão
    else document.querySelector('.stage').insertBefore(nowPlayingEl, $('grid')); // faixa: no alto das transmissões, embaixo dos avisos (o chat fica inteiro)
    for (const p of ['top', 'strip', 'bottom', 'float', 'side']) nowPlayingEl.classList.toggle(`np-${p}`, place === p);
    document.querySelector('.topbar').classList.toggle('np-in-top', place === 'top');
    renderNowPlaying();
  }
  function setNowPlayingPlace(place) {
    if (!NP_PLACES.includes(place)) return;
    nowPlayingPlace = place;
    try { localStorage.setItem('wss-now-playing-place', place); } catch {}
    placeNowPlaying();
  }
  narrowTopbar.addEventListener('change', () => placeNowPlaying());
  new ResizeObserver(() => { if (nowPlayingPlace === 'top') placeNowPlaying(false); }).observe(topbarEl);
  new ResizeObserver(() => { if (nowPlayingPlace === 'top') placeNowPlaying(false); }).observe(topbarEl.querySelector('.topbar-actions'));
  const safeCover = (url) => (typeof url === 'string' && /^(https:\/\/[^\s"'<>\\()]{1,2000}|\/bot-cover\/[0-9a-f]{32})$/.test(url) ? url : null);
  const clockText = (s) => { const t = Math.max(0, Math.floor(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  // O progresso em ondas (no jeito da One UI): três camadas coloridas, cada uma com o seu
  // ritmo, por toda a parte que já tocou. Pausado, elas abaixam até
  // virar linha (e o desenho para). Só desenha com o banner na tela.
  const npWave = (() => {
    const canvas = $('np-wave');
    const ctx = canvas.getContext('2d');
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    const api = { progress: () => 0, playing: false, start, stop };
    let frame = 0, amp = 0, last = 0, t = 0;
    const color = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
    const rgba = (rgb, a) => `rgb(${rgb} / ${a})`;
    const LAYERS = [
      { color: '--violet-rgb', fb: '122 92 255', len: 70, speed: 1.1, phase: 0, height: 1 },
      { color: '--accent-2-rgb', fb: '47 194 255', len: 47, speed: -1.5, phase: 2.1, height: 0.8 },
      { color: '--live-rgb', fb: '255 59 92', len: 95, speed: 0.8, phase: 4.2, height: 0.9 },
    ];
    function draw(now) {
      frame = 0;
      if (nowPlayingEl.hidden || !canvas.isConnected) return;
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      if (!still.matches) t += dt;
      const target = api.playing ? 1 : 0;
      amp += (target - amp) * Math.min(1, dt * 4);
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) { if (api.playing) frame = requestAnimationFrame(draw); return; }
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const r = h >= 20 ? 5.5 : 4.5; // a bolinha
      const pad = r + 2;
      const base = h - r - 1.5; // a linha fica embaixo; as ondas sobem dela
      const x0 = pad, x1 = w - pad;
      const px = x0 + (x1 - x0) * api.progress();
      const maxH = base - 1; // até onde as ondas podem subir
      // O resto (o que falta tocar).
      ctx.lineCap = 'round';
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgb(255 255 255 / 0.22)';
      ctx.beginPath(); ctx.moveTo(px, base); ctx.lineTo(x1, base); ctx.stroke();
      if (px > x0 + 1) {
        const span = px - x0;
        if (amp > 0.01) {
          ctx.globalCompositeOperation = 'lighter';
          for (const layer of LAYERS) {
            const rgb = color(layer.color, layer.fb);
            const grad = ctx.createLinearGradient(0, base - maxH, 0, base);
            grad.addColorStop(0, rgba(rgb, 1));
            grad.addColorStop(1, rgba(rgb, 0.35));
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(x0, base);
            for (let x = x0; x <= px; x += 1.5) {
              const p = (x - x0) / span; // 0 no começo, 1 na bolinha
              // Por toda a parte que já tocou: só afinam no começo da barra e na bolinha.
              const d = px - x;
              const env = Math.min(1, (x - x0) / 24) * Math.min(1, d / 10 + 0.15) * Math.min(1, span / 60);
              const wave = Math.pow(0.5 + 0.5 * Math.sin((x / layer.len) * Math.PI * 2 + t * layer.speed * 3 + layer.phase), 1.4);
              const wobble = 0.8 + 0.2 * Math.sin(t * layer.speed * 1.3 + layer.phase * 2 + p * 4);
              ctx.lineTo(x, base - maxH * amp * env * layer.height * (0.35 + 0.65 * wave) * wobble);
            }
            ctx.lineTo(px, base);
            ctx.closePath();
            ctx.fill();
          }
          ctx.globalCompositeOperation = 'source-over';
        }
        // A linha do que já tocou, por cima das ondas.
        const line = ctx.createLinearGradient(x0, 0, px, 0);
        line.addColorStop(0, rgba(color('--accent-2-rgb', '47 194 255'), 0.9));
        line.addColorStop(1, 'rgb(255 255 255 / 0.95)');
        ctx.strokeStyle = line;
        ctx.beginPath(); ctx.moveTo(x0, base); ctx.lineTo(px, base); ctx.stroke();
      }
      // A bolinha, com brilho.
      const dot = color('--accent-rgb', '91 108 255');
      ctx.shadowColor = rgba(dot, 0.9);
      ctx.shadowBlur = 8;
      ctx.fillStyle = rgba(dot, 1);
      ctx.beginPath(); ctx.arc(px, base, r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = '#fff';
      ctx.beginPath(); ctx.arc(px, base, r - 0.9, 0, Math.PI * 2); ctx.stroke();
      // Tocando: anima sempre. Pausado: até as ondas baixarem; depois, só redesenha a cada
      // segundo (se mudar de tamanho ou de posição).
      if (api.playing || amp > 0.01) frame = requestAnimationFrame(draw);
    }
    function start() {
      if (!frame) { last = 0; frame = requestAnimationFrame(draw); }
    }
    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    new ResizeObserver(() => { if (!nowPlayingEl.hidden) start(); }).observe(canvas);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && !nowPlayingEl.hidden) start(); });
    return api;
  })();

  placeNowPlaying();
  // Flutuando, no toque (sem mouse pra passar em cima): um toque abre, outro (ou fora) fecha.
  nowPlayingEl.addEventListener('pointerup', (e) => {
    if (e.target.closest('.np-pin')) return;
    if (e.pointerType !== 'mouse' && nowPlayingEl.classList.contains('np-float')) nowPlayingEl.classList.toggle('np-open');
  });
  // O alfinete: flutuando, fica aberto (lembrado).
  const npPin = $('np-pin');
  npPin.append(icon('pin'));
  function setNowPlayingPinned(on, save = true) {
    nowPlayingEl.classList.toggle('np-pinned', on);
    npPin.setAttribute('aria-pressed', String(on));
    const label = on ? __('Deixar fechar sozinho') : __('Deixar aberto');
    npPin.title = label;
    npPin.setAttribute('aria-label', label);
    if (save) try { localStorage.setItem('wss-np-float-pinned', on ? '1' : '0'); } catch {}
  }
  try { setNowPlayingPinned(localStorage.getItem('wss-np-float-pinned') === '1', false); } catch { setNowPlayingPinned(false, false); }
  npPin.addEventListener('click', () => setNowPlayingPinned(!nowPlayingEl.classList.contains('np-pinned')));
  document.addEventListener('pointerdown', (e) => {
    if (!nowPlayingEl.contains(e.target)) nowPlayingEl.classList.remove('np-open');
  });
  // O controle de mídia do Windows e o wallpaper (só no app): a música do bot com você na voz
  // junto com ele, ouvindo. Sem você na voz, ou com a voz silenciada, não tem som: some de lá.
  // O som do bot chega aqui depois do relógio dele (rede e buffer do WebRTC): o tempo da
  // música no wallpaper (a letra) e no Windows desconta esse atraso, medido a cada 2 s.
  function watchBotLag(id) {
    if (botLag.id === id) return;
    clearInterval(botLag.timer);
    Object.assign(botLag, { id, s: 0, prev: null, timer: null, applied: 0 });
    if (!id) return;
    const measure = () => {
      const peer = voicePeers.get(id);
      if (!peer?.pc) return;
      peer.pc.getStats().then((stats) => {
        let jb = null, n = null, rtt = null;
        stats.forEach((r) => {
          if (r.type === 'inbound-rtp' && r.kind === 'audio') { jb = r.jitterBufferDelay; n = r.jitterBufferEmittedCount; }
          else if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded' && Number.isFinite(r.currentRoundTripTime)) rtt = r.currentRoundTripTime;
        });
        if (botLag.id !== id || !Number.isFinite(jb) || !Number.isFinite(n)) return;
        const prev = botLag.prev;
        botLag.prev = { jb, n };
        const buffer = prev && n > prev.n ? (jb - prev.jb) / (n - prev.n) : n > 0 ? jb / n : null;
        if (buffer == null) return;
        const lag = Math.min(1.5, Math.max(0, buffer + (rtt || 0) / 2));
        botLag.s = botLag.s ? botLag.s * 0.7 + lag * 0.3 : lag;
        if (Math.abs(botLag.s - botLag.applied) > 0.04) syncMediaSession();
      }, () => {});
    };
    measure();
    botLag.timer = setInterval(measure, 2000);
  }
  // O YouTube ou o Jellyfin juntos na tela: o que está tocando, ou o YouTube.
  function togetherMedia() {
    const list = [youtubeTogether, jellyfinTogether].map((from) => ({ from, media: from?.media() || null })).filter((x) => x.media);
    return list.find((x) => !x.media.paused) || list[0] || { from: null, media: null };
  }
  function syncMediaSession() {
    if (!window.WssMediaSession) return;
    // Um YouTube (ou Jellyfin) na tela é dono da tecla de mídia: ela pausa e continua para a sala. Pausado, a música
    // do bot (se houver) volta a aparecer no Windows, e a tecla continua sendo do YouTube.
    const { media: yt, from: together } = me ? togetherMedia() : {};
    let bot = null;
    let shownMedia = yt; // o que o Windows mostra
    window.WssMediaSession.control(yt ? (action) => {
      const now = together.media();
      if (now && (shownMedia !== yt || (action === 'play') === now.paused)) together.toggleMedia();
    } : null);
    if (!window.wssDesktop) { window.WssMediaSession.update(yt); return; }
    if (me && voice.joined && !voice.deafened) {
      for (const u of users.values()) if (u.bot && u.voice && u.nowPlaying) { bot = u; break; }
    }
    const np = bot && bot.nowPlaying;
    watchBotLag(np ? bot.id : null);
    if (!np) { window.WssMediaSession.update(yt); wallpaper?.nowPlaying(null); return; }
    botLag.applied = np.paused ? 0 : botLag.s;
    const elapsed = np.paused ? np.position : Math.max(0, np.position + Math.max(0, (Date.now() + serverOffset - np.at) / 1000) - botLag.applied);
    const cover = safeCover(np.cover);
    const track = { title: np.title, artist: np.artist || bot.name, album: np.album || '', cover,
      duration: np.duration || 0, position: elapsed, paused: Boolean(np.paused) };
    shownMedia = yt && (!yt.paused || track.paused) ? yt : track;
    window.WssMediaSession.update(shownMedia);
    wallpaper?.nowPlaying({ ...track, cover: cover ? new URL(cover, location.href).href : '' });
  }

  function renderNowPlaying() {
    syncMediaSession();
    let bot = null;
    for (const u of users.values()) if (u.bot && u.nowPlaying && (!bot || u.voice)) bot = u;
    const np = me && bot && nowPlayingPlace !== 'off' ? bot.nowPlaying : null;
    clearInterval(nowPlayingTimer);
    nowPlayingTimer = null;
    nowPlayingEl.hidden = !np;
    if (!np) { npWave.stop(); return; }
    $('np-title').textContent = np.title;
    $('np-artist').textContent = np.artist || bot.name;
    const cover = safeCover(np.cover);
    const coverEl = $('np-cover');
    coverEl.style.backgroundImage = cover ? `url("${cover}")` : '';
    coverEl.textContent = cover ? '' : '♪';
    nowPlayingEl.style.setProperty('--np-cover', cover ? `url("${cover}")` : 'none');
    nowPlayingEl.classList.toggle('has-cover', Boolean(cover));
    nowPlayingEl.classList.toggle('paused', Boolean(np.paused));
    nowPlayingEl.title = `${np.title}${np.artist ? ` · ${np.artist}` : ''}${np.album ? ` · ${np.album}` : ''} (${bot.name})`;
    const tick = () => {
      const elapsed = np.paused ? np.position : np.position + Math.max(0, (Date.now() + serverOffset - np.at) / 1000);
      const pos = np.duration ? Math.min(np.duration, elapsed) : elapsed;
      $('np-time').textContent = np.duration ? `${clockText(pos)} / ${clockText(np.duration)}` : clockText(pos);
    };
    npWave.progress = () => {
      if (!np.duration) return 0;
      const elapsed = np.paused ? np.position : np.position + Math.max(0, (Date.now() + serverOffset - np.at) / 1000);
      return Math.min(1, elapsed / np.duration);
    };
    npWave.playing = !np.paused;
    npWave.start();
    tick();
    if (!np.paused) nowPlayingTimer = setInterval(tick, 1000);
    if (nowPlayingAt === 'top' && !nowPlayingFits()) placeNowPlaying();
  }

  // O Compartilhar tela com a setinha (modelo A): parado, "Compartilhar tela"; transmitindo,
  // "Ao vivo" com o tempo, e o clique abre o menu (Parar fica nele). Sem poder compartilhar a
  // tela neste navegador, sobra só o botão do menu (YouTube, Cena, OBS).
  let liveSince = 0;
  let liveTicker = null;
  const shareChevron = btnShareMore.firstElementChild;
  const liveText = () => __('Ao vivo · {formatUptime}', { formatUptime: formatUptime(Date.now() - (shareStartedAt || liveSince)) });
  function renderShareButton() {
    const sharing = canShare && Boolean(localStream || localGame);
    if (sharing && !liveSince) liveSince = Date.now();
    if (!sharing) liveSince = 0;
    btnShareMore.disabled = !me;
    if (!canShare) {
      btnShare.hidden = true;
      shareHint.hidden = false;
      shareHint.textContent = window.isSecureContext
        ? __('Este navegador não permite compartilhar a tela.')
        : __('Compartilhar a tela exige HTTPS.');
      btnShareMore.hidden = false;
      btnShareMore.className = 'btn share-more alone';
      btnShareMore.replaceChildren(icon('more'));
      shareSplit.classList.remove('split', 'live');
      syncShareTip();
      return;
    }
    const label = sharing ? __('Ao vivo') : __('Compartilhar tela');
    const shareIcon = sharing ? el('span', 'live-dot') : icon('share');
    const shareWas = btnShare.dataset.state;
    btnShare.dataset.state = sharing ? 'on' : 'off';
    btnShare.replaceChildren(shareIcon, el('span', 'btn-label', sharing ? liveText() : label));
    if (shareWas && shareWas !== btnShare.dataset.state) window.WssMotion?.swapIn(shareIcon);
    btnShare.setAttribute('aria-label', label);
    if (sharing) { btnShare.setAttribute('aria-haspopup', 'menu'); btnShare.setAttribute('aria-expanded', String(shareMenuOpen())); }
    else { btnShare.removeAttribute('aria-haspopup'); btnShare.removeAttribute('aria-expanded'); }
    btnShare.className = sharing ? 'btn btn-danger' : 'btn btn-primary';
    btnShare.disabled = !me || (!sharing && (capturePending || captureProbePending));
    btnShareMore.hidden = false;
    btnShareMore.className = `btn ${sharing ? 'btn-danger' : 'btn-primary'} share-more`;
    if (btnShareMore.firstElementChild !== shareChevron) btnShareMore.replaceChildren(shareChevron);
    shareSplit.classList.add('split');
    shareSplit.classList.toggle('live', sharing);
    liveTicker?.sync();
    syncShareTip();
    renderCaptureSettings();
  }
  // O tempo no Ao vivo, a cada segundo (só com a janela à vista).
  liveTicker = createVisibleTicker({ document, interval: 1000, active: () => btnShare.dataset.state === 'on', run: () => {
    const text = btnShare.querySelector('.btn-label');
    if (text && btnShare.dataset.state === 'on') text.textContent = liveText();
  } });
  // Balão só quando o texto do botão some (topo apertado ou celular).
  function syncShareTip() {
    const text = btnShare.querySelector('.btn-label');
    if (!btnShare.hidden && text && !text.offsetWidth) btnShare.dataset.tip = btnShare.getAttribute('aria-label');
    else delete btnShare.dataset.tip;
  }

  function focusTile(id) {
    const s = streams.get(id);
    if (!s) return;
    revealTile(s.tile);
  }
  // Rola até o quadro e o destaca. Pelo lugar dele, não pelo desenho: ele pode estar deslizando.
  function revealTile(tile) {
    const top = tile.offsetTop - gridEl.offsetTop, view = gridEl.clientHeight, now = gridEl.scrollTop;
    const past = top + tile.offsetHeight - (now + view);
    if (top < now || tile.offsetHeight > view) gridEl.scrollTo({ top, behavior: 'smooth' });
    else if (past > 0) gridEl.scrollTo({ top: now + past, behavior: 'smooth' });
    tile.classList.remove('flash');
    void tile.offsetWidth;
    tile.classList.add('flash');
  }

  // Escolhe o número de colunas que deixa os tiles (16:9 + barra) o maior
  // possível sem precisar rolar; se não couber nem no tamanho mínimo, rola.
  function renderEmpty(count) {
    stageTiles = count;
    renderChatStage();
    emptyEl.hidden = count > 0;
    if (count) return;
    if ([...streams.values()].some((s) => !s.watching && !s.mine)) {
      emptyTitle.textContent = __('Você não está assistindo nenhuma transmissão');
      emptyHint.textContent = __('Há transmissões no ar. Clique em Assistir na lista de pessoas.');
    } else if ((localStream && selfHiddenNow()) || [...streams.values()].some((s) => s.mine)) {
      const obs = [...streams.values()].some((s) => s.mine && !users.get(s.id)?.source);
      emptyTitle.textContent = obs && !localStream ? __('A sua transmissão do OBS está no ar') : __('A sua transmissão está no ar');
      emptyHint.textContent = __('Para ver, clique em Assistir ao lado do seu nome.');
    } else {
      emptyTitle.textContent = defaultEmptyTitle;
      if (canShare) emptyHint.innerHTML = defaultEmptyHint;
      else emptyHint.textContent = __('As transmissões aparecem aqui.');
    }
  }

  // Altura de um quadro com essa largura (vídeo 16:9 + barra + borda) e o contrário.
  const tileHeight = (w) => (w - TILE_BORDER * 2) * (9 / 16) + TILE_BAR_HEIGHT + TILE_BORDER * 2;
  const tileWidthFor = (h) => (h - TILE_BAR_HEIGHT - TILE_BORDER * 2) * (16 / 9) + TILE_BORDER * 2;

  // Os quadros deslizam do lugar em que estavam até o novo (chegou ou saiu alguém, fixou em
  // destaque): onde cada um ficou na última arrumação (offset*: sem as animações). Com a área
  // mudando de tamanho (janela, chat), só acompanha, sem animar.
  const tileSpots = new WeakMap();
  let tileArea = '';
  function slideTiles(allow = true) {
    const area = `${gridEl.offsetWidth}x${gridEl.offsetHeight}`;
    const animate = allow && area === tileArea && !window.WssMotion?.reduced() && !document.fullscreenElement;
    tileArea = area;
    for (const tile of gridInner.children) {
      if (!tile.classList.contains('tile') || tile.hidden) { tileSpots.delete(tile); continue; }
      const now = { x: tile.offsetLeft, y: tile.offsetTop, w: tile.offsetWidth, h: tile.offsetHeight };
      const was = tileSpots.get(tile);
      tileSpots.set(tile, now);
      if (!animate || !now.w || tile.getAnimations().some((a) => a.id === 'tile-order')) continue;
      if (!was) {
        tile.animate([{ opacity: 0, transform: 'scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }).id = 'tile-slide';
        continue;
      }
      const dx = was.x - now.x, dy = was.y - now.y, sx = was.w / now.w, sy = was.h / now.h;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01 && Math.abs(sy - 1) < 0.01) continue;
      for (const a of tile.getAnimations()) if (a.id === 'tile-slide') a.cancel();
      // O que cresce (o fixado) passa por cima dos outros.
      const z = sx > 1.02 ? 3 : 2;
      tile.animate([
        { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, zIndex: z },
        { transformOrigin: '0 0', transform: 'none', zIndex: z },
      ], { duration: 320, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }).id = 'tile-slide';
    }
  }

  function layoutGrid() {
    arrangeGrid();
    slideTiles();
  }
  function arrangeGrid() {
    uptimeTicker?.sync();
    let pinned = null;
    for (const s of [...streams.values(), ...extraTiles]) {
      const on = s.key === pinnedKey;
      s.tile.classList.toggle('is-pinned', on);
      if (on && !s.tile.hidden) pinned = s;
      if (s.pinShown !== on) {
        s.pinShown = on;
        setIcon(s.btnPin, on ? 'pinOff' : 'pin', on ? __('Desafixar') : __('Fixar em destaque'));
        s.btnPin.classList.toggle('active', on);
        s.btnPin.setAttribute('aria-pressed', String(on));
      }
    }
    tileOrder.refresh();
    // Quadros de quem você parou de assistir ficam escondidos e não ocupam espaço.
    const count = [...gridInner.children].filter((tile) => !tile.hidden).length;
    renderEmpty(count);
    // A área inteira, com ou sem a barra de rolagem: se a conta usasse o que sobra dela, a barra
    // mudaria o tamanho dos quadros, que mudariam a barra, e a tela tremia.
    const width = gridEl.offsetWidth;
    const height = gridEl.offsetHeight;
    const plan = (w) => (pinned && count > 1 ? planPinned(count - 1, w, height) : planTiles(count, w, height));
    const spills = (p) => p.needWidth > width + 1 || p.needHeight > height + 1;
    let layout = count && width && height ? plan(width) : null;
    let scrolls = Boolean(layout && spills(layout));
    if (scrolls) {
      gridEl.classList.add('scrolls'); // a barra fica sempre à vista: a largura que sobra não muda
      layout = plan(gridEl.clientWidth);
      scrolls = spills(layout);
    }
    gridInner.classList.toggle('pin-side', layout?.place === 'side');
    gridInner.classList.toggle('pin-below', layout?.place === 'below');
    if (layout) {
      gridEl.style.setProperty('--tile-w', `${layout.tile}px`);
      if (layout.place) gridEl.style.setProperty('--pin-w', `${layout.pin}px`);
    }
    gridEl.classList.toggle('scrolls', scrolls);
    gridEl.classList.toggle('scrolls-side', scrolls && layout.needWidth > gridEl.clientWidth + 1);
  }

  // O tamanho dos quadros (tile, pin: a largura) e a área de que eles precisam.
  function planTiles(count, width, height) {
    let best = 0;
    for (let cols = 1; cols <= count; cols += 1) {
      const rows = Math.ceil(count / cols);
      const byWidth = (width - TILE_GAP * (cols - 1)) / cols;
      const byHeight = tileWidthFor((height - TILE_GAP * (rows - 1)) / rows);
      best = Math.max(best, Math.min(byWidth, byHeight));
    }
    if (best < MIN_TILE_WIDTH) best = width < MIN_TILE_WIDTH * 2 + TILE_GAP ? width : MIN_TILE_WIDTH;
    const tile = Math.floor(best) - 1;
    const rows = Math.ceil(count / Math.max(1, Math.floor((width + TILE_GAP) / (tile + TILE_GAP))));
    return { place: null, tile, needWidth: tile, needHeight: rows * (tileHeight(tile) + TILE_GAP) - TILE_GAP };
  }

  // Uma transmissão fixada fica grande e as outras (n) viram miniaturas, numa coluna do
  // lado ou numa fileira embaixo: o que deixar a fixada maior (tela larga: do lado;
  // celular em pé: embaixo). Todas continuam tocando.
  function planPinned(n, width, height) {
    const thumb = (w, max) => Math.max(Math.min(PIN_THUMB_MIN, max), Math.min(w, max));
    const sideThumb = thumb(tileWidthFor((height - TILE_GAP * (n - 1)) / n), Math.min(PIN_THUMB_MAX, width * 0.3));
    const perColumn = Math.max(1, Math.floor((height + TILE_GAP) / (tileHeight(sideThumb) + TILE_GAP)));
    const sidePin = Math.min(width - Math.ceil(n / perColumn) * (sideThumb + TILE_GAP), tileWidthFor(height));
    const belowThumb = thumb((width - TILE_GAP * (n - 1)) / n, Math.min(PIN_THUMB_MAX, width * 0.45));
    const perRow = Math.max(1, Math.floor((width + TILE_GAP) / (belowThumb + TILE_GAP)));
    const belowRows = Math.ceil(n / perRow);
    const belowPin = Math.min(width, tileWidthFor(height - belowRows * (tileHeight(belowThumb) + TILE_GAP)));
    const side = sidePin >= belowPin;
    const pin = Math.floor(Math.max(side ? sidePin : belowPin, Math.min(width, MIN_TILE_WIDTH))) - 1;
    const tile = Math.floor(side ? sideThumb : belowThumb) - 1;
    if (!side) return { place: 'below', tile, pin, needWidth: pin, needHeight: tileHeight(pin) + belowRows * (tileHeight(tile) + TILE_GAP) };
    const stack = Math.min(n, perColumn) * (tileHeight(tile) + TILE_GAP) - TILE_GAP;
    return { place: 'side', tile, pin, needWidth: pin + Math.ceil(n / perColumn) * (tile + TILE_GAP), needHeight: Math.max(tileHeight(pin), stack) };
  }

  function togglePin(s) {
    pinnedKey = pinnedKey === s.key ? null : s.key;
    layoutGrid();
  }

  new ResizeObserver(layoutGrid).observe(gridEl);

  // A etiqueta de uma transmissão pelo repasse do app (o servidor diz de onde vem): nenhuma
  // na captura nativa (é a transmissão da pessoa), "Jogo", "Câmera" ou "OBS".
  function relayTag(u) {
    return u.source === 'app' ? null : u.source === 'game' ? __('Jogo') : u.source === 'camera' ? __('Câmera') : 'OBS';
  }

  function createTile(name, label, kind, bot = false, source = null) {
    const tile = el('div', 'tile');
    // Pelo repasse (OBS, câmera, captura nativa do app) ou direto do navegador.
    tile.dataset.route = kind === 'obs' ? 'relay' : 'direct';
    if (source) tile.dataset.source = source;
    const media = el('div', 'tile-media');
    const video = el('video');
    video.autoplay = true;
    video.playsInline = true;
    const status = el('div', 'tile-status');
    status.hidden = true;
    // Camada das reações e marcações, por cima do vídeo e sem pegar cliques.
    const fx = el('div', 'tile-fx');
    media.append(video, status, fx);
    const bar = el('div', 'tile-bar');
    const who = el('div', 'tile-who');
    // O espaço livre da barra: o pegador para arrastar a transmissão para outro lugar.
    const grip = el('div', 'tile-grip');
    grip.tabIndex = 0;
    grip.setAttribute('role', 'button');
    grip.setAttribute('aria-label', __('Mover a transmissão'));
    who.append(avatar(name), el('span', 'tile-name', label));
    const tag = kind === 'obs' && !bot ? relayTag({ source }) : null;
    if (kind === 'obs' && bot) who.append(el('span', 'tag tag-bot', 'BOT'));
    else if (tag) who.append(el('span', 'tag tag-obs', tag));
    const uptime = el('span', 'tile-uptime');
    uptime.title = __('Tempo ao vivo');
    who.append(el('span', 'live-badge', __('AO VIVO')), uptime);
    bar.append(who, grip);
    // Em tela cheia, monitor com G-SYNC/FreeSync acompanha a quantidade de quadros que o
    // app desenha: com só o vídeo mudando (uns 30 por segundo), o monitor inteiro caía pra
    // ~30 Hz e o mouse ficava travando. Este pontinho (invisível) muda a cada quadro e
    // mantém o monitor na taxa máxima dele.
    tile.append(media, bar, el('span', 'keep-hz'));
    return { tile, media, video, status, bar, fx, uptime };
  }

  function setStatus(s, text, loading) {
    s.status.textContent = text || '';
    s.status.hidden = !text;
    s.status.classList.toggle('loading', Boolean(loading));
  }

  // ---------- tile da própria transmissão ----------

  function renderSelfTile() {
    if (!localStream) {
      if (selfTile) {
        selfTile.sceneView?.destroy();
        selfTile.tile.remove();
        selfTile = null;
        layoutGrid();
      }
      return;
    }
    if (!selfTile) {
      const base = createTile(me ? me.name : wantedName, __('Você'));
      base.tile.classList.add('tile-self');
      base.video.muted = true;
      const meta = el('div', 'tile-meta');
      const viewers = el('span', 'tile-viewers');
      meta.append(viewers);
      if (!localStream.getAudioTracks().length) meta.append(el('span', 'tag', __('sem áudio')));
      const overlayTag = el('span', 'tag tag-overlay', __('na sua tela'));
      overlayTag.title = __('As marcações também aparecem na sua tela');
      overlayTag.hidden = true;
      meta.prepend(overlayTag);
      base.bar.append(meta);
      // × como nas outras transmissões: esconde a prévia (volta pelo Assistir na lista).
      const btnClose = iconButton('close', __('Parar de assistir'));
      btnClose.classList.add('close-btn');
      btnClose.addEventListener('click', () => setSelfPreview(false));
      base.bar.append(btnClose);
      const replayTag = el('span', 'tag-replay', __('Replay'));
      replayTag.hidden = !clipRecorders.has('own:web');
      base.bar.querySelector('.tile-who').append(replayTag);
      selfTile = { ...base, viewers, overlayTag, btnClose, replayTag };
      base.video.addEventListener('resize', () => captureMonitor?.refresh());
      // Quem transmite também pode apontar na própria tela, pra quem está assistindo.
      enableMarkup(base, () => me && me.id);
      base.tile.hidden = selfHiddenNow();
      base.tile.dataset.order = 'self';
      tileOrder.place(base.tile, { first: true });
      applyScene(selfTile);
      layoutGrid();
      renderUptimes();
    }
    const hidden = selfHiddenNow();
    selfTile.btnClose.hidden = localVirtual;
    if (selfTile.tile.hidden !== hidden) { selfTile.tile.hidden = hidden; layoutGrid(); }
    if (hidden) {
      selfTile.video.pause(); selfTile.video.srcObject = null;
    } else if (captureOptions.preview || localVirtual) {
      if (selfTile.video.srcObject !== localStream) { selfTile.video.srcObject = localStream; selfTile.video.play().catch(() => {}); }
      selfTile.video.hidden = false;
      setStatus(selfTile, captureState?.muted ? __('Captura temporariamente pausada; aguardando a fonte.') : '');
    } else {
      selfTile.video.pause(); selfTile.video.srcObject = null; selfTile.video.hidden = true;
      setStatus(selfTile, __('Prévia desativada; a transmissão continua.'));
    }
    const names = [...outgoing.entries()]
      .filter(([, o]) => o.pc.connectionState === 'connected')
      .map(([id]) => users.get(id))
      .filter(Boolean)
      .map((u) => u.name);
    selfTile.overlayTag.hidden = !desktopOverlay;
    selfTile.viewers.replaceChildren(icon('eye'), String(names.length));
    selfTile.viewers.title = names.length ? __('Assistindo: {names}', { names: names.join(', ') }) : __('Ninguém assistindo ainda');
  }

  function setSelfPreview(show) {
    selfPreviewHidden = !show;
    try { localStorage.setItem('wss-self-preview', show ? 'on' : 'off'); } catch {}
    for (const s of [...streams.values()]) {
      if (!s.mine || s.forcedPreview) continue;
      if (show && !s.watching) { s.previewAsked = true; resumeWatching(s); }
      else if (!show && s.watching) stopWatching(s);
    }
    renderSelfTile();
    layoutGrid();
    renderUsers();
  }

  // ---------- transmitir ----------

  function captureSnapshot() {
    const settings = localStream?.getVideoTracks()[0]?.getSettings() || {};
    return { active: Boolean(localStream), pending: capturePending, options: { ...captureOptions },
      capacity: { enabled: transportExperiments.snapshot().active.gpuBudget && captureOptions.adaptive, ...gpuCapacity.snapshot() },
      actual: { width: settings.width, height: settings.height, frameRate: settings.frameRate }, sourceState: captureState && { ...captureState }, hardware: captureHardware,
      senders: [...outgoing.entries()].map(([id, o]) => ({ id, name: users.get(id)?.name || __('Participante'),
        state: o.pc.connectionState, quality: o.quality, codecPreference: o.codecPreference || 'auto', encoderCapabilities: o.encoderCapabilities || null,
        policy: o.policy || null, metrics: o.metrics || null,
        adaptation: { factor: o.rate.factor, bitrateCeiling: o.rate.maxBitrate ?? null, intervalMs: o.rate.intervalMs || 2000, strategy: o.rate.strategy || 'legacy' },
        error: o.qualityError || null })) };
  }
  function renderCaptureSettings(syncFields = true) {
    if (syncFields) {
      for (const [key, field] of Object.entries(captureFields)) {
        if (field !== document.activeElement) {
          if (field.type === 'checkbox') field.checked = captureOptions[key]; else field.value = captureOptions[key];
        }
      }
      // Escolhendo a tela (o seletor aberto), ainda dá pra mudar: vale o que estiver na hora
      // de compartilhar.
      captureFields.profile.disabled = captureFields.codec.disabled = Boolean(localStream || captureProbePending);
      $('capture-probe').disabled = Boolean(localStream || capturePending || captureProbePending);
    }
    if (!captureDialog.open) return;
    const state = captureSnapshot(), lines = [];
    if (captureHardware) {
      lines.push(__('Recursos gráficos do app: encode {encode}; decode {decode}.', { encode: captureHardware.features?.video_encode || __('não informado'), decode: captureHardware.features?.video_decode || __('não informado') }));
      lines.push(__('Disponibilidade gráfica não comprova uso do encoder por hardware nesta transmissão.'), '');
      for (const device of captureHardware.telemetry?.devices || []) {
        lines.push(__('{gpu}: {sessions} sessões de encoder no driver (todos os apps); uso do encoder {use}%; VRAM livre {free} / {total} MiB.', { gpu: device.active ? __('GPU ativa') : 'GPU', sessions: device.encoderSessions ?? '?', use: device.encoderUtilization ?? '?', free: device.memoryFreeMiB ?? '?', total: device.memoryTotalMiB ?? '?' }));
      }
      lines.push(__('Limite máximo de sessões do driver: desconhecido; sessões não são unidades físicas de encoder.'));
    }
    if (captureCodecEstimates) {
      lines.push(__('Capacidades estimadas:'));
      for (const [codec, capability] of Object.entries(captureCodecEstimates)) {
        lines.push(__('{codec}: {support}; eficiente: {efficient}', { codec: codec.toUpperCase(), support: capability.supported ? __('suportado') : __('não indicado'),
          efficient: capability.powerEfficient === true ? __('sim') : capability.powerEfficient === false ? __('não') : __('desconhecido') }));
      }
      lines.push('');
    }
    if (state.active) {
      lines.push(__('Captura: {width}×{height} · {fps} FPS', { width: state.actual.width || '?', height: state.actual.height || '?', fps: state.actual.frameRate?.toFixed(1) || '?' }));
      if (state.sourceState?.muted) lines.push(__('Fonte temporariamente indisponível.'));
      const ceiling = state.senders.reduce((total, o) => total + (o.policy?.maxBitrate || 0), 0);
      lines.push(__n(state.senders.length, '{n} conexão de vídeo · teto somado {mbps} Mbps, sem overhead', '{n} conexões de vídeo · teto somado {mbps} Mbps, sem overhead', { mbps: (ceiling / 1e6).toFixed(1) }));
      lines.push(__('Conexões não comprovam quantas sessões físicas de encoder a GPU utiliza.'));
      if (state.capacity.enabled) {
        const reason = { unknown: __('aguardando medições válidas'), 'driver-pressure': __('pressão medida na GPU'),
          'encoder-pressure': __('encoder sobrecarregado'), healthy: __('carga normal') }[state.capacity.reason];
        lines.push(__('Limite experimental de GPU: nível {level}/3 ({reason}).', { level: state.capacity.level, reason }));
      }
      for (const sender of state.senders) {
        lines.push('', `${sender.name}: ${sender.state}`);
        lines.push(__('Preferência de codec: {toUpperCase} (capacidades estimadas; confirme o codec efetivo abaixo)', { toUpperCase: sender.codecPreference.toUpperCase() }));
        if (sender.metrics) lines.push(...videoMetricLines(sender.metrics, true));
        else lines.push(__('Aguardando estatísticas do encoder.'));
        if (sender.error) lines.push(sender.error);
      }
    } else lines.push(capturePending ? __('Aguardando escolha da fonte…') : __('Nenhuma transmissão ativa.'));
    $('capture-status').textContent = lines.join('\n');
  }
  function saveCaptureSettings() {
    const next = Video.normalize({ profile: captureFields.profile.value, priority: captureFields.priority.value,
      codec: captureFields.codec.value, uploadMbps: Number(captureFields.uploadMbps.value),
      adaptive: captureFields.adaptive.checked, preview: captureFields.preview.checked });
    if (localStream) { next.profile = captureOptions.profile; next.codec = captureOptions.codec; }
    if (next.profile !== captureOptions.profile) captureCodecEstimates = null;
    captureOptions = next;
    if (!next.adaptive) gpuCapacity.reset();
    try { localStorage.setItem('wss-capture-options', JSON.stringify(next)); } catch {}
    const track = localStream?.getVideoTracks()[0];
    if (track) track.contentHint = next.priority === 'auto' ? Video.profiles[next.profile].hint : next.priority;
    for (const o of outgoing.values()) { if (!next.adaptive) o.rate.reset(); applyQuality(o); }
    renderSelfTile(); renderCaptureSettings();
  }
  for (const field of Object.values(captureFields)) field.addEventListener('change', saveCaptureSettings);
  // Configurações › Transmitir: as mesmas opções do botão Transmissão do topo, com as escolhas dele.
  const fieldOptions = (select) => [...select.options].map((o) => ({ value: o.value, label: o.textContent }));
  function captureSettingsSnapshot() {
    return { ...captureOptions, sharing: Boolean(localStream), profiles: fieldOptions(captureFields.profile),
      priorities: fieldOptions(captureFields.priority), codecs: fieldOptions(captureFields.codec) };
  }
  function setCaptureSettings(options = {}) {
    if (options.profile !== undefined) captureFields.profile.value = options.profile;
    if (options.priority !== undefined) captureFields.priority.value = options.priority;
    if (options.codec !== undefined) captureFields.codec.value = options.codec;
    if (options.uploadMbps !== undefined) captureFields.uploadMbps.value = String(options.uploadMbps);
    if (options.adaptive !== undefined) captureFields.adaptive.checked = options.adaptive;
    if (options.preview !== undefined) captureFields.preview.checked = options.preview;
    saveCaptureSettings();
    return captureSettingsSnapshot();
  }
  $('capture-probe').addEventListener('click', async () => {
    if (localStream || capturePending || captureProbePending) return;
    captureProbePending = true; renderShareButton();
    try { captureCodecEstimates = await codecProbe.probe('encode', Video.profiles[captureOptions.profile]); }
    finally { captureProbePending = false; renderShareButton(); }
  });
  // Perfil e qualidade da transmissão: no app, pela engrenagem do seletor de telas (main.js chama
  // window.wssCaptureSettings); no navegador (o seletor é o dele), pelo menu da setinha.
  const captureInPicker = Boolean(window.wssDesktop?.pickerSettings);
  function openCaptureSettings() {
    if (!captureDialog.open) captureDialog.showModal();
    renderCaptureSettings();
    desktop?.mediaCapabilities?.().then(info => { captureHardware = info; renderCaptureSettings(); }).catch(() => {});
  }
  window.wssCaptureSettings = Object.freeze({ open: openCaptureSettings });
  captureDialog.addEventListener('click', event => { if (event.target === captureDialog) captureDialog.close(); });

  const stopShare = () => { if (localGame) stopGameCapture(); else if (localStream) stopSharing(); };
  btnShare.addEventListener('click', (e) => {
    if (btnShare.dataset.state === 'on') openShareMenu(e);
    else if (!localGame && !localStream) startSharing();
  });
  // O menu da setinha (e do Ao vivo). Um clique num dos dois com ele aberto só fecha.
  let shareMenuWasOpen = false;
  function shareMenuOpen() { return btnShareMore.getAttribute('aria-expanded') === 'true'; }
  function setShareMenuOpen(on) {
    btnShareMore.setAttribute('aria-expanded', String(on));
    if (btnShare.hasAttribute('aria-haspopup')) btnShare.setAttribute('aria-expanded', String(on));
  }
  window.addEventListener('pointerdown', (e) => { if (shareSplit.contains(e.target)) shareMenuWasOpen = shareMenuOpen(); }, true);
  function shareMenuItems() {
    const sharing = btnShare.dataset.state === 'on' && Boolean(localStream || localGame);
    const watching = youtubeTogether?.mine();
    // No app, o OBS fica nas Configurações.
    const obs = obsOn && !document.documentElement.hasAttribute('data-wss-settings-unified');
    return [
      ...(sharing ? [{ label: __('Trocar transmissão'), icon: 'swap', disabled: Boolean(localGame?.switching), run: switchSharing }] : []),
      ...(sceneTopOn ? [sceneMenuItem()] : []),
      ...(canShare ? [{ label: __('Controle'), iconEl: icon('gamepad'), badge: sharingState.counts.connected || 0, run: openSharingDetails }] : []),
      ...(canShare && !captureInPicker ? [{ label: __('Qualidade'), iconEl: icon('sliders'), run: openCaptureSettings }] : []),
      { sep: true },
      watching ? { label: __('Encerrar o YouTube'), iconEl: icon('youtube'), run: () => youtubeTogether.stop() }
        : { label: __('Assistir YouTube'), iconEl: icon('youtube'), run: () => youtubeTogether?.start() },
      ...(jellyfinTogether?.mine() ? [{ label: __('Encerrar o Jellyfin'), iconEl: icon('jellyfin'), run: () => jellyfinTogether.stop() }]
        : jellyfinOn ? [{ label: __('Assistir Jellyfin'), iconEl: icon('jellyfin'), run: () => jellyfinTogether?.start() }] : []),
      ...(obs ? [{ label: __('Transmitir pelo OBS'), iconEl: icon('broadcast'), run: () => openSettings('obs') }] : []),
      ...(sharing ? [{ sep: true }, { label: __('Parar transmissão'), iconEl: icon('stop'), danger: true, run: stopShare }] : []),
    ];
  }
  function openShareMenu(e) {
    if (shareMenuWasOpen || shareMenuOpen()) { shareMenuWasOpen = false; imageTools?.closeMenus(); return; }
    if (!imageTools || !me) return;
    // Na barra de baixo, o menu abre para cima.
    const up = Boolean(shareSplit.closest('.dock'));
    const r = shareSplit.getBoundingClientRect();
    setShareMenuOpen(true);
    imageTools.popup({ clientX: r.left, clientY: up ? r.top - 6 : r.bottom + 6, detail: e.detail }, shareMenuItems(),
      { owner: e.currentTarget, up, onClose: () => setShareMenuOpen(false) });
  }
  btnShareMore.addEventListener('click', openShareMenu);

  // ---------- YouTube juntos (youtube-together.js): um quadro como o de uma transmissão ----------
  const togetherDeps = {
    socket, el, icon, iconButton, setIcon, avatar, createTile, setStatus,
    me: () => me,
    people: () => [...users.values()],
    serverNow: () => Date.now() + serverOffset,
    toast: (text) => showToast(text),
    // Um aviso que não pode passar batido: com a janela atrás, também no Windows, e fica até você voltar.
    alert: (text) => {
      const front = inFront();
      showToast(text, front ? 8000 : 0);
      if (!front && !isQuiet()) window.wssDesktop?.notify?.({ title: text, body: currentRoom?.name || '', kind: 'live' });
    },
    popup: (e, items, opts) => imageTools?.popup(e, items, opts),
    place: (tile) => { tileOrder.place(tile); layoutGrid(); },
    remove: (tile) => { tile.remove(); layoutGrid(); },
    layout: () => layoutGrid(),
    register: (v) => { extraTiles.add(v); addYoutubeMarks(v); },
    unregister: (v) => { extraTiles.delete(v); removeYoutubeMarks(v); if (pinnedKey === v.key) pinnedKey = null; },
    togglePin: (v) => togglePin(v),
    toggleFullscreen: (v) => toggleFullscreen(v),
    focus: (tile) => revealTile(tile),
    autoOpen: () => userPrefs.autoYoutube,
    // No menu do quadro: reagir, quando o botão não cabe na barra, e o seu mouse.
    markItems: (v) => {
      const s = ytMarks.get(v.key), on = cursorOnFor(s);
      return [...(s.btnReact.getClientRects().length ? [] : [{ label: __('Reagir'), iconEl: icon('smile'), run: () => toggleReactions(s) }]),
        ...(userPrefs.mouseShare ? [{ label: __('Meu ponteiro nesta transmissão'), iconEl: icon('pointer'), checked: on, run: () => setCursorFor(s, !on) }] : [])];
    },
    changed: () => { renderUsers(); fillLinkPop(); syncMediaSession(); },
    sound: (video) => applySink(video),
  };
  youtubeTogether = window.WssYouTube?.create(togetherDeps) || null;
  // ---------- Jellyfin juntos (jellyfin-together.js): o mesmo quadro, com a biblioteca da casa ----------
  jellyfinTogether = window.WssJellyfin?.create(togetherDeps) || null;
  // Controlando o PC de alguém, o Ctrl+V vai para lá.
  document.addEventListener('paste', (e) => { if (me && !controlling) youtubeTogether?.paste(e); });

  // Captura nativa (app no Windows): tela, janela e jogo pela placa; o app publica sozinho
  // pelo repasse do OBS. Se não ligar, vai pela captura do navegador (sem abrir o seletor de novo).
  function stopGameCapture() {
    const game = localGame;
    localGame = null;
    syncPresence();
    if (game) window.wssDesktop?.gameCaptureStop?.(game.token);
    if (game?.live) stopDesktopOverlay();
    renderShareButton();
  }
  window.wssDesktop?.onGameCapture?.((value) => {
    if (!value || typeof value !== 'object') return;
    // Avisos do app (ex.: instalando o monitor virtual).
    if (value.type === 'notice') {
      if (typeof value.text === 'string' && value.text) showToast(value.text.slice(0, 300), Math.min(15000, Number(value.ms) || 7000));
      return;
    }
    // A "Ativa" foi para outra tela: as marcações vão junto (no app) e a prévia direta também.
    if (value.type === 'display') { followDirectPreview(); return; }
    if (value.type === 'started') {
      // Trocou da captura do navegador para a nativa: a do navegador sai.
      if (localStream) stopSharing();
      localGame = { token: value.token, name: value.name || '', kind: value.kind || 'game', live: false,
        virtual: value.virtual === true, follow: value.follow === true, title: typeof value.title === 'string' ? value.title : '' };
      if (localGame.kind === 'game') showToast(__('Ligando a captura de jogo…'));
      else if (localGame.virtual) showToast(__('Monitor virtual ligado à direita das suas telas.'), 9000);
      else if (localGame.follow) showToast(__('Captura Ativa: a transmissão segue o mouse entre as telas.'), 7000);
      renderShareButton();
      return;
    }
    if (value.type === 'fallback' && (!value.token || localGame?.token === value.token)) {
      const kind = value.kind || localGame?.kind || 'game';
      localGame = null;
      syncPresence();
      renderShareButton();
      showToast(kind === 'game'
        ? (value.stage === 'encoder' ? __('A placa de vídeo não aceitou a captura de jogo. Usando a captura da janela.')
          : __('A captura de jogo não funcionou neste jogo. Usando a captura da janela.'))
        : value.stage === 'encoder' ? __('A placa de vídeo não aceitou a captura. Usando a captura do navegador.') : __('A captura nativa não iniciou. Usando a captura do navegador.'), 8000);
      startSharing();
      return;
    }
    if (!localGame || value.token !== localGame.token) return;
    // Trocar transmissão pela captura nativa: a fonte nova liga ao lado e entra no lugar da
    // antiga, na mesma publicação.
    if (value.type === 'switching') { localGame.switching = true; localGame.fromWindow = false; return; }
    if (value.type === 'switched') {
      Object.assign(localGame, { switching: false, name: value.name || '', kind: value.kind || localGame.kind,
        title: typeof value.title === 'string' ? value.title : '', virtual: false, follow: value.kind === 'follow' });
      syncPresence();
      socket.emit('obs:source', { source: localGame.kind === 'game' ? 'game' : 'app', title: localGame.title });
      if (localGame.live) startDesktopOverlay();
      followDirectPreview();
      return;
    }
    if (value.type === 'hook-failed') { localGame.fromWindow = true; showToast(__('A captura de jogo não funcionou neste jogo. Usando a captura da janela.'), 7000); return; }
    if (value.type === 'switch-failed') {
      localGame.switching = false;
      showToast(__('Não foi possível trocar a transmissão; a anterior continua no ar.'), 7000);
      return;
    }
    if (value.type === 'live') {
      localGame.live = true;
      syncPresence();
      if (localGame.kind === 'game' && !localGame.fromWindow) showToast(__('Captura de jogo ao vivo.'));
      startDesktopOverlay();
    } else if (['ended', 'error', 'stopped'].includes(value.type)) {
      const { kind, live } = localGame;
      localGame = null;
      syncPresence();
      if (live) stopDesktopOverlay();
      renderShareButton();
      if (value.type === 'ended') showToast(kind === 'game' ? __('O jogo foi fechado. Transmissão encerrada.') : kind === 'window' ? __('A janela foi fechada. Transmissão encerrada.') : __('Transmissão encerrada.'));
      else if (value.type === 'error') showToast(__('A transmissão parou: {error}.', { error: value.error || __('erro desconhecido') }), 8000);
    }
  });

  async function startSharing() {
    if (capturePending || captureProbePending || localStream || localGame || !me) return;
    if (!shareAllowed()) {
      showToast(__('Nesta sala, só administradores transmitem.'));
      return;
    }
    capturePending = true;
    const attempt = ++captureAttempt, owner = me.id;
    renderShareButton();
    const picked = await pickCapture();
    capturePending = false;
    if (!picked) { renderShareButton(); return; }
    if (!me || me.id !== owner || localStream || attempt !== captureAttempt) {
      picked.stream.getTracks().forEach((t) => t.stop());
      renderShareButton();
      return;
    }
    await adoptStream(picked.stream, picked.options);
  }

  // O seletor do navegador (no app, o do app). Devolve { stream, options } ou null (cancelou ou
  // não deu; o erro já aparece). No app, a captura nativa também volta como null: ela avisa
  // pelo onGameCapture.
  async function pickCapture() {
    let options = { ...captureOptions };
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: Video.captureConstraints(options, true),
        // Sem isso, o áudio do sistema leva junto a voz dos outros e o som das outras
        // transmissões que tocam nesta página (eco pra quem assiste). Navegador antigo
        // ignora.
        audio: { restrictOwnAudio: true },
        systemAudio: 'include',
        selfBrowserSurface: 'exclude',
      });
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error(__('A fonte escolhida não forneceu vídeo.'));
      options = { ...captureOptions }; // mudou o perfil com o seletor aberto (engrenagem): vale o novo
      track.contentHint = options.priority === 'auto' ? Video.profiles[options.profile].hint : options.priority;
      // Restrições max/exact não são permitidas na chamada inicial getDisplayMedia.
      // Depois da escolha, tenta limitar a captura; o sender também aplica os tetos.
      try { await track.applyConstraints(Video.captureConstraints(options)); }
      catch { showToast(__('A fonte não aceitou os limites de captura. O app vai limitar o envio.')); }
      if (track.readyState !== 'live') throw new Error(__('A fonte foi encerrada antes de a transmissão começar.'));
    } catch (err) {
      stream?.getTracks().forEach(t => t.stop());
      // Cancelar a escolha não é erro (no app de desktop, o cancelamento chega assim).
      const cancelled = err.name === 'NotAllowedError' || err.name === 'AbortError'
        || (window.wssDesktop && /invalid capture constraints/i.test(err.message));
      if (!cancelled) { reporting.fault('capture_failed', undefined, undefined, `${err.name || 'Erro'}: ${err.message || ''}`); showToast(__('Não foi possível compartilhar a tela: {message}', { message: err.message })); }
      return null;
    }
    return { stream, options };
  }

  async function adoptStream(stream, options) {
    await useWindowAudio(stream);
    if (!me || localStream || stream.getVideoTracks()[0]?.readyState !== 'live') {
      stopWindowAudio();
      stream.getTracks().forEach((t) => t.stop());
      renderShareButton();
      return;
    }
    localStream = stream;
    activeCapture = options;
    shareStartedAt = Date.now();
    if (!watchCapture(stream)) { stopSharing(); showToast(__('A fonte foi encerrada antes de a transmissão começar.')); return; }
    users.get(me.id).sharing = true;
    socket.emit('share', true, shareStartedAt + serverOffset);
    renderSelfTile();
    renderAll();
    startDesktopOverlay();
  }

  // Eventos pertencem a esta captura; uma track antiga nunca encerra a nova.
  function watchCapture(stream) {
    try {
      captureMonitor = Video.observeCapture(stream.getVideoTracks()[0], {
        onChange(state, before) {
          if (localStream !== stream) return;
          captureState = state;
          if (state.width !== before.width || state.height !== before.height || (before.muted && !state.muted)) {
            for (const sender of outgoing.values()) applyQuality(sender);
          }
          if (state.muted !== before.muted) renderSelfTile();
          renderCaptureSettings(false);
        },
        onEnded() { if (localStream === stream) stopSharing(); },
      });
      captureState = captureMonitor.read();
      return true;
    } catch {
      return false;
    }
  }

  // Trocar transmissão: o seletor de novo, e a fonte escolhida entra no lugar da atual sem
  // encerrar. Pelo navegador, as conexões com quem assiste continuam (replaceTrack); com a
  // captura nativa no ar, o app troca a fonte na mesma publicação (switching/switched).
  async function switchSharing() {
    if (capturePending || captureProbePending || !me || (!localStream && !localGame) || localGame?.switching) return;
    capturePending = true;
    const attempt = captureAttempt, owner = me.id;
    renderShareButton();
    desktop?.shareSwitch?.();
    const picked = await pickCapture();
    capturePending = false;
    if (!picked) { renderShareButton(); return; }
    const { stream, options } = picked;
    if (!me || me.id !== owner || attempt !== captureAttempt || (!localStream && !localGame)) {
      stream.getTracks().forEach((t) => t.stop());
      renderShareButton();
      return;
    }
    // Da captura nativa para a do navegador: a nativa sai e esta entra.
    if (localGame) { stopGameCapture(); await adoptStream(stream, options); return; }
    await replaceStream(stream, options);
  }

  async function replaceStream(stream, options) {
    const old = localStream;
    // O som do programa da fonte antiga: o app já trocou para o da nova (ou desligou).
    const oldAudio = windowAudio;
    windowAudio = null;
    await useWindowAudio(stream);
    const video = stream.getVideoTracks()[0];
    if (localStream !== old || !me || video?.readyState !== 'live') {
      closeRoomAudio(windowAudio);
      if (localStream === old) windowAudio = oldAudio;
      else { windowAudio = null; closeRoomAudio(oldAudio); }
      stream.getTracks().forEach((t) => t.stop());
      renderShareButton();
      return;
    }
    closeRoomAudio(oldAudio);
    captureMonitor?.close(); captureMonitor = null; captureState = null;
    localStream = stream;
    activeCapture = options;
    if (!watchCapture(stream)) { stopSharing(); showToast(__('A fonte nova foi encerrada antes de entrar na transmissão.')); return; }
    const audio = stream.getAudioTracks()[0] || null;
    for (const [viewerId, o] of [...outgoing]) {
      if (await swapTracks(o, video, audio)) continue;
      // Sem como trocar nesta conexão (ela não tinha som): liga de novo com a fonte nova.
      if (outgoing.get(viewerId) === o && localStream === stream) await startOutgoing(viewerId, o.quality, o.decoderCapabilities);
    }
    old.getTracks().forEach((t) => t.stop());
    for (const o of outgoing.values()) applyQuality(o);
    renderSelfTile();
    renderAll();
    startDesktopOverlay();
  }

  async function swapTracks(o, video, audio) {
    if (o.closed || !o.sender || (audio && !o.audioSender)) return false;
    try {
      await o.sender.replaceTrack(video);
      if (o.audioSender) await o.audioSender.replaceTrack(audio);
      return !o.closed;
    } catch {
      return false;
    }
  }

  // App (Windows): "só o som deste programa", escolhido no seletor. O app pega o som do
  // programa da janela e manda pra cá, ao vivo; ele entra na transmissão no lugar do som
  // do PC. Não deu: fica o som do PC (e um aviso).
  let windowAudio = null; // { ctx, unsubscribe }
  async function useWindowAudio(stream) {
    if (!desktop || typeof desktop.windowAudio !== 'function') return;
    const status = await desktop.windowAudio().catch(() => null);
    if (!status || !status.wanted) return;
    if (!status.ok) {
      showToast(__('Não foi possível capturar só o som do programa. Usando o som do PC.'));
      return;
    }
    let ctx = null;
    let unsubscribe = null;
    try {
      ctx = new AudioContext({ sampleRate: status.rate, latencyHint: 'interactive' });
      await ctx.audioWorklet.addModule('/js/pcm-worklet.js');
      const node = new AudioWorkletNode(ctx, 'wss-pcm-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [status.channels] });
      const dest = ctx.createMediaStreamDestination();
      node.connect(dest);
      unsubscribe = desktop.onWindowAudio((pcm) => node.port.postMessage(pcm));
      await ctx.resume().catch(() => {});
      for (const track of stream.getAudioTracks()) {
        stream.removeTrack(track);
        track.stop();
      }
      stream.addTrack(dest.stream.getAudioTracks()[0]);
      windowAudio = { ctx, unsubscribe };
    } catch (err) {
      if (unsubscribe) unsubscribe();
      if (ctx) ctx.close().catch(() => {});
      desktop.windowAudioStop?.();
      showToast(__('Não foi possível capturar só o som do programa. Usando o som do PC.'));
    }
  }
  function closeRoomAudio(entry) {
    if (!entry) return;
    entry.unsubscribe?.();
    entry.ctx.close().catch(() => {});
  }
  function stopWindowAudio() {
    closeRoomAudio(windowAudio);
    windowAudio = null;
    desktop?.windowAudioStop?.();
  }

  function stopSharing() {
    gpuCapacity.reset();
    captureAttempt++;
    captureMonitor?.close(); captureMonitor = null; captureState = null;
    if (!localStream) return;
    stopWindowAudio();
    if (me) {
      socket.emit('share', false);
      users.get(me.id).sharing = false;
    }
    for (const id of [...outgoing.keys()]) closeOutgoing(id);
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
    localVirtual = false;
    activeCapture = null;
    shareStartedAt = null;
    stopDesktopOverlay();
    renderSelfTile();
    renderAll();
  }

  function send(to, data) {
    socket.emit('signal', { to, data });
  }

  async function startOutgoing(viewerId, quality, decoderCapabilities) {
    const previousSource = localStream;
    let previousRate = captureOptions.adaptive && transportExperiments.videoOptions.realtime ? outgoing.get(viewerId)?.rate : null;
    closeOutgoing(viewerId);
    const iceServers = await getIceServers();
    if (!localStream || !users.has(viewerId)) return;
    if (localStream !== previousSource) previousRate = null;
    previousRate?.restartSampling();
    const source = localStream;
    const encoderCapabilities = codecProbe.rtp('encode');
    if (localStream !== source || !users.has(viewerId)) return;
    const codecPreference = Video.selectCodec(activeCapture?.codec || 'auto', encoderCapabilities, decoderCapabilities);
    const pc = new RTCPeerConnection({ iceServers });
    const o = { pc, sid: ++sidCounter, quality: Object.hasOwn(PRESETS, quality) ? quality : DEFAULT_QUALITY, pending: [], decoderCapabilities,
      sampler: Video.createMetrics('outbound'), rate: previousRate || Video.createRateController({ realtime: transportExperiments.videoOptions.realtime }), policyRevision: 0, codecPreference, encoderCapabilities };
    outgoing.set(viewerId, o);
    for (const track of localStream.getTracks()) {
      const initial = track.kind === 'video' ? Video.encodePolicy({ options: captureOptions, quality: PRESETS[o.quality],
        source: track.getSettings(), peers: outgoing.size,
        factor: captureOptions.adaptive ? o.rate.factor : 1, adaptiveBitrate: captureOptions.adaptive ? o.rate.maxBitrate : null,
        capacityLevel: captureOptions.adaptive && transportExperiments.snapshot().active.gpuBudget ? gpuCapacity.snapshot().level : 0 }) : null;
      const sender = initial ? pc.addTransceiver(track, { direction: 'sendonly', streams: [localStream], sendEncodings: [{
        maxBitrate: initial.maxBitrate, maxFramerate: initial.maxFramerate, scaleResolutionDownBy: initial.scaleResolutionDownBy,
      }] }).sender : pc.addTrack(track, localStream);
      if (track.kind === 'audio') o.audioSender = sender;
      if (track.kind === 'video') {
        o.sender = sender;
        o.policy = initial;
        const transceiver = pc.getTransceivers().find(t => t.sender === sender);
        if (transceiver?.setCodecPreferences && codecPreference !== 'auto') {
          try { transceiver.setCodecPreferences(Video.preferCodecs(RTCRtpSender.getCapabilities('video').codecs, codecPreference)); }
          catch { o.qualityError = __('Preferência de codec indisponível; usando negociação automática.'); }
        }
      }
    }
    for (const other of outgoing.values()) applyQuality(other);

    pc.onicecandidate = (e) => {
      if (e.candidate) send(viewerId, { stream: me.id, sid: o.sid, type: 'candidate', candidate: e.candidate });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && outgoing.get(viewerId) === o) closeOutgoing(viewerId);
      if (pc.connectionState === 'connected') startOutgoingHealth(o);
      renderSelfTile();
    };

    const offer = await pc.createOffer();
    if (outgoing.get(viewerId) !== o) return;
    await pc.setLocalDescription(offer);
    if (outgoing.get(viewerId) !== o || !me) return;
    send(viewerId, { stream: me.id, sid: o.sid, type: 'offer', sdp: pc.localDescription });
  }

  function closeOutgoing(viewerId) {
    const o = outgoing.get(viewerId);
    if (!o) return;
    outgoing.delete(viewerId);
    o.pending.length = 0;
    o.closed = true; clearTimeout(o.healthTimer); peerStats.clear(o.pc);
    o.pc.close();
    for (const other of outgoing.values()) applyQuality(other);
    renderSelfTile();
  }

  function applyQuality(o) {
    o.policyRevision++;
    if (o.closed || !o.pc.remoteDescription || !o.sender) return Promise.resolve();
    if (o.applyingPolicy) return o.applyingPolicy;
    o.applyingPolicy = (async () => {
      let revision;
      do {
        revision = o.policyRevision;
        if (o.closed || !localStream) break;
        const policy = Video.encodePolicy({ options: { ...captureOptions, profile: activeCapture?.profile || captureOptions.profile },
          quality: PRESETS[o.quality], source: o.sender.track.getSettings(), peers: outgoing.size,
          factor: captureOptions.adaptive ? o.rate.factor : 1, adaptiveBitrate: captureOptions.adaptive ? o.rate.maxBitrate : null,
          capacityLevel: captureOptions.adaptive && transportExperiments.snapshot().active.gpuBudget ? gpuCapacity.snapshot().level : 0 });
        const key = JSON.stringify(policy);
        if (key !== o.appliedPolicy) {
          try {
            const params = o.sender.getParameters();
            if (!params.encodings?.length) params.encodings = [{}];
            Object.assign(params.encodings[0], { maxBitrate: policy.maxBitrate, maxFramerate: policy.maxFramerate, scaleResolutionDownBy: policy.scaleResolutionDownBy });
            if (!o.preferenceUnsupported) params.degradationPreference = policy.degradationPreference;
            else delete params.degradationPreference;
            try { await o.sender.setParameters(params); }
            catch (error) {
              if (o.preferenceUnsupported || o.closed) throw error;
              const fallback = o.sender.getParameters();
              if (!fallback.encodings?.length) fallback.encodings = [{}];
              Object.assign(fallback.encodings[0], { maxBitrate: policy.maxBitrate, maxFramerate: policy.maxFramerate, scaleResolutionDownBy: policy.scaleResolutionDownBy });
              delete fallback.degradationPreference;
              await o.sender.setParameters(fallback); o.preferenceUnsupported = true;
            }
            o.policy = policy; o.appliedPolicy = key; o.qualityError = null;
          } catch (error) {
            o.qualityError = __('O navegador não aplicou o perfil de envio: {error}.', { error: error.name || __('erro') });
          }
        }
      } while (revision !== o.policyRevision && !o.closed);
    })().finally(() => { o.applyingPolicy = null; renderCaptureSettings(false); });
    return o.applyingPolicy;
  }
  async function updateGpuCapacity() {
    if (!captureOptions.adaptive || !transportExperiments.snapshot().active.gpuBudget) return;
    const source = localStream;
    if (performance.now() - gpuHardwareAt >= 5000 && !gpuHardwarePending) {
      gpuHardwareAt = performance.now();
      gpuHardwarePending = Promise.resolve().then(() => desktop?.mediaCapabilities?.()).then(value => {
        captureHardware = value || null;
      }).catch(() => { captureHardware = null; }).finally(() => { gpuHardwarePending = null; });
    }
    await gpuHardwarePending;
    if (source !== localStream || !captureOptions.adaptive) return;
    const before = gpuCapacity.snapshot().level;
    const level = gpuCapacity.sample(captureHardware, [...outgoing.values()], performance.now());
    if (level !== before) for (const sender of outgoing.values()) applyQuality(sender);
  }
  function startOutgoingHealth(o) {
    if (o.healthStarted) return;
    o.healthStarted = true;
    const tick = async () => {
      if (o.closed) return;
      try {
        if (o.pc.connectionState === 'connected') {
          captureMonitor?.refresh();
          const stats = await peerStats.read(o.pc);
          o.diagnosticRoute = window.WssNetworkHealth.routeFromStats(stats).kind;
          o.metrics = o.sampler.sample(stats);
          checkSilentSender(o, stats);
          if (o.closed) return;
          await updateGpuCapacity();
          if (o.closed) return;
          if (captureOptions.adaptive && o.sender) {
            const ceiling = o.rate.requiresCeiling ? Video.encodePolicy({
              options: { ...captureOptions, profile: activeCapture?.profile || captureOptions.profile },
              quality: PRESETS[o.quality], source: o.sender.track.getSettings(), peers: outgoing.size }).maxBitrate : undefined;
            o.rate.sample(o.metrics, performance.now(), ceiling);
          }
          await applyQuality(o);
        }
      } catch {}
      finally { if (!o.closed) o.healthTimer = setTimeout(tick, captureOptions.adaptive ? o.rate.intervalMs || 2000 : 2000); }
    };
    tick();
  }

  // Sem permissão de câmera/microfone o navegador troca o IP local por um nome .local
  // (mDNS), que não resolve entre redes diferentes (o Tailscale não repassa mDNS). A
  // mesma porta no IP de onde o outro lado chega ao servidor costuma alcançar o socket.
  function withPeerAddress(candidate, address) {
    if (!address || !candidate.candidate) return null;
    const parts = candidate.candidate.split(' ');
    if (parts[7] !== 'host' || !parts[4] || !parts[4].endsWith('.local')) return null;
    parts[4] = address;
    return { ...candidate, candidate: parts.join(' ') };
  }

  async function addCandidate(entry, candidate, address) {
    const pc = entry.pc;
    if (!candidate || !pc || pc.signalingState === 'closed') return;
    if (!pc.remoteDescription) {
      if (entry.pending.length < 64) entry.pending.push({ candidate, address });
      return;
    }
    for (const c of [candidate, withPeerAddress(candidate, address)]) {
      if (entry.pc !== pc || pc.signalingState === 'closed') return;
      if (!c) continue;
      try {
        await pc.addIceCandidate(c);
      } catch (err) {
        console.warn('Falha ao adicionar ICE candidate', err);
      }
    }
  }

  async function flushPending(entry) {
    const pc = entry.pc;
    for (const { candidate, address } of entry.pending.splice(0)) {
      if (entry.pc !== pc) return;
      await addCandidate(entry, candidate, address);
    }
  }

  // ---------- sinalização ----------

  // Processa em ordem: um candidate não pode ser aplicado antes do offer/answer
  // da mesma conexão terminar de ser processado.
  socket.on('signal', ({ from, address, data }) => {
    const clean = WssSignaling.clean(data);
    if (clean) signalQueue.enqueue(from, { from, address: typeof address === 'string' && address.length <= 64 ? address : null, data: clean });
  });

  async function handleSignal(from, data, address) {
    if (!me || !data) return;
    if (data.voice) {
      await handleVoiceSignal(from, data, address);
      return;
    }
    if (data.stream === me.id) await handleAsBroadcaster(from, data, address);
    else if (data.stream === from) await handleAsViewer(from, data, address);
  }

  async function handleAsBroadcaster(viewerId, data, address) {
    if (data.type === 'watch') {
      if (localStream) await startOutgoing(viewerId, data.quality, Video.cleanCapabilities(data.decoderCapabilities));
      return;
    }
    if (data.type === 'unwatch') {
      closeOutgoing(viewerId);
      return;
    }
    const o = outgoing.get(viewerId);
    if (!o) return;
    if (data.type === 'quality' && Object.hasOwn(PRESETS, data.quality)) {
      o.quality = data.quality;
      applyQuality(o);
    }
    if (data.sid !== o.sid) return;
    if (data.type === 'answer') {
      await o.pc.setRemoteDescription(data.sdp);
      await flushPending(o);
      applyQuality(o);
    } else if (data.type === 'candidate') {
      await addCandidate(o, data.candidate, address);
    }
  }

  async function handleAsViewer(broadcasterId, data, address) {
    const s = streams.get(broadcasterId);
    if (!s || !s.watching) return;
    if (data.type === 'offer') {
      closeIncoming(s);
      const iceServers = await getIceServers();
      if (!s.watching || streams.get(broadcasterId) !== s) return;
      const pc = new RTCPeerConnection({ iceServers });
      s.pc = pc;
      s.sid = data.sid;

      pc.ontrack = (e) => {
        if (s.pc !== pc) return;
        configureReceiverBuffer(s, e.receiver);
        const stream = e.streams[0] || new MediaStream([e.track]);
        s.hasAudio = stream.getAudioTracks().length > 0;
        renderAudio(s);
        if (s.video.srcObject !== stream) {
          s.video.srcObject = stream;
          playVideo(s);
        }
      };
      pc.onicecandidate = (e) => {
        if (s.pc === pc && e.candidate) {
          send(broadcasterId, { stream: broadcasterId, sid: data.sid, type: 'candidate', candidate: e.candidate });
        }
      };
      pc.onconnectionstatechange = () => onIncomingState(s, pc);

      await pc.setRemoteDescription(data.sdp);
      if (s.pc !== pc || !s.watching) return;
      await flushPending(s);
      if (s.pc !== pc || !s.watching) return;
      const answer = await pc.createAnswer();
      if (s.pc !== pc || !s.watching) return;
      await pc.setLocalDescription(answer);
      if (s.pc !== pc || !s.watching) return;
      send(broadcasterId, { stream: broadcasterId, sid: data.sid, type: 'answer', sdp: pc.localDescription });
    } else if (data.type === 'candidate' && s.pc && data.sid === s.sid) {
      await addCandidate(s, data.candidate, address);
    }
  }

  function onIncomingState(s, pc) {
    if (s.pc !== pc) return;
    if ((pc.connectionState === 'failed' || pc.connectionState === 'disconnected') && s.decodeLog?.pc === pc) {
      const ago = s.decodeLog.lastFrameAt ? Math.round((Date.now() - s.decodeLog.lastFrameAt) / 1000) : null;
      const name = watchName(s);
      const failed = pc.connectionState === 'failed';
      appLog(ago === null ? (failed ? __('{name}: conexão caiu.', { name }) : __('{name}: conexão instável.', { name }))
        : failed ? __('{name}: conexão caiu, último quadro há {seconds} s.', { name, seconds: ago }) : __('{name}: conexão instável, último quadro há {seconds} s.', { name, seconds: ago }), 'warn');
    }
    if (pc.connectionState === 'failed') {
      setStatus(s, __('A conexão falhou. Tentando de novo…'), true);
      scheduleRetry(s);
    } else if (pc.connectionState === 'disconnected') {
      setStatus(s, __('Conexão instável…'), true);
    } else if (pc.connectionState === 'connected' && !s.video.paused) {
      setStatus(s, '');
    }
    if (pc.connectionState === 'connected') startVideoHealth(s, pc);
  }

  function startVideoHealth(s, pc) {
    if (s.healthTimer) return;
    const health = window.createVideoHealth();
    let busy = false;
    const tick = async () => {
      if (busy) return;
      if (s.pc !== pc || !s.watching || s.video.paused || document.hidden || pc.connectionState !== 'connected') { health.reset(); return; }
      busy = true;
      try {
        const stats = await peerStats.read(pc);
        if (s.pc !== pc) return;
        const video = [...stats.values()].filter((r) => r.type === 'inbound-rtp' && r.kind === 'video' && Number.isFinite(r.framesDecoded))
          .sort((a, b) => (b.bytesReceived || 0) - (a.bytesReceived || 0))[0];
        const codec = video && stats.get(video.codecId)?.mimeType;
        checkBlackVideo(s, pc, video, codec);
        if (!video) return;
        // O navegador pediu um quadro-chave (perdeu um pedaço do vídeo): leva até quem transmite.
        if (s.kind === 'obs' && s.pliSeen?.pc === pc && (video.pliCount || 0) > s.pliSeen.count) needKey(s);
        s.pliSeen = { pc, count: video.pliCount || 0 };
        logDecoding(s, pc, video, codec);
        // AV1 que chega e não decodifica nunca (10 bits, que o navegador não decodifica, ou
        // perda no caminho de quem transmite; o app de quem transmite avisa qual): mostra e
        // não fica reconectando à toa.
        if (/av1/i.test(codec || '') && !video.framesDecoded && (video.framesReceived || 0) >= 60) {
          if (s.undecodablePc !== pc) { s.undecodablePc = pc; setStatus(s, AV1_UNDECODABLE, false); }
          health.reset();
          return;
        }
        if (s.undecodablePc === pc) { s.undecodablePc = null; setStatus(s, ''); }
        s.videoSampler ||= Video.createMetrics('inbound');
        s.videoMetrics = s.videoSampler.sample(stats);
        s.diagnosticRoute = window.WssNetworkHealth.routeFromStats(stats).kind;
        const recoveryAllowed = Date.now() - (s.lastHealthRecovery || 0) > 60000;
        s.healthStats = health.sample(video, performance.now(), { metrics: s.videoMetrics,
          lowLatency: transportExperiments.videoOptions.recoverDelayedVideo && recoveryAllowed && s.kind !== 'obs'
            && (controlling === s.id || s.quality === 'jogo720' || s.quality === 'jogo1080') });
        // Conectado e chegando vídeo, mas ainda sem um quadro-chave pra começar a imagem.
        if (s.healthStats.waitingKeyframe && !s.waitingKeyframe) { s.waitingKeyframe = true; setStatus(s, __('Esperando a imagem…'), true); }
        else if (!s.healthStats.waitingKeyframe && s.waitingKeyframe) { s.waitingKeyframe = false; setStatus(s, ''); }
        if ((s.healthStats.stalled || s.healthStats.latencyRecovery) && recoveryAllowed) {
          s.lastHealthRecovery = Date.now();
          if (s.healthStats.latencyRecovery) {
            s.latencyRecoveries = (s.latencyRecoveries || 0) + 1;
            console.info('Rede recuperada com atraso persistente no vídeo de jogo; renovando somente a conexão de mídia.');
            setStatus(s, __('Atualizando a conexão para reduzir o atraso…'), true);
            scheduleRetry(s, 0);
          } else {
            reporting.fault('video_stalled');
            console.warn('Vídeo recebe dados sem decodificar novos quadros; reconectando a transmissão.');
            setStatus(s, __('Vídeo sem novos quadros. Reconectando…'), true);
            scheduleRetry(s, 1000);
          }
        }
      } catch { health.reset(); }
      finally { busy = false; }
    };
    s.healthTimer = setInterval(tick, 2000);
    tick();
  }

  // ---------- log do app: como cada transmissão assistida está sendo decodificada ----------
  // No app, vai pro log (Configurações > Log), que fica salvo mesmo se o PC travar. Diz se o
  // vídeo é decodificado pela placa ou pelo processador e, de tempos em tempos (ou logo, se
  // algo piora), quantos quadros por segundo e quanto tempo cada quadro leva pra decodificar.
  const appLog = (message, level = 'info') => { try { window.wssDesktop?.activity?.({ category: 'stream', direction: 'in', level, message }); } catch {} };
  const watchName = (s) => `${s.mine ? __('Prévia da sua transmissão') : __('Transmissão de {name}', { name: s.name || __('alguém') })}${s.kind === 'obs' && !users.get(s.id)?.source ? ' (OBS)' : ''}`;
  // O Chromium só informa o decodificador com o microfone ou a câmera em uso (na voz, por exemplo).
  const decoderName = (video) => (!video.decoderImplementation ? ''
    : video.powerEfficientDecoder === true ? __('decodificador {name} (placa de vídeo)', { name: video.decoderImplementation })
      : video.powerEfficientDecoder === false ? __('decodificador {name} (processador)', { name: video.decoderImplementation }) : __('decodificador {name}', { name: video.decoderImplementation }));
  function logDecoding(s, pc, video, codec) {
    if (!window.wssDesktop?.activity) return;
    const now = Date.now();
    const sample = { at: now, decoded: video.framesDecoded || 0, dropped: video.framesDropped || 0, freezes: video.freezeCount || 0,
      freezeTime: video.totalFreezesDuration || 0, decodeTime: video.totalDecodeTime || 0, lost: video.packetsLost || 0 };
    let log = s.decodeLog;
    if (!log || log.pc !== pc) {
      if (!sample.decoded) return;
      log = s.decodeLog = { pc, decoder: decoderName(video), last: sample, loggedAt: now, lastFrameAt: now };
      appLog(`${watchName(s)}: ${String(codec || '?').replace(/^video\//, '')} ${video.frameWidth || '?'}x${video.frameHeight || '?'}${log.decoder ? `, ${log.decoder}` : ''}.`);
      return;
    }
    if (sample.decoded > log.last.decoded) log.lastFrameAt = now;
    const decoder = decoderName(video);
    if (decoder && decoder !== log.decoder) {
      appLog(log.decoder ? __('{name}: trocou do {from} para o {to}.', { name: watchName(s), from: log.decoder, to: decoder }) : `${watchName(s)}: ${decoder}.`, log.decoder ? 'warn' : 'info');
      log.decoder = decoder;
    }
    const seconds = (now - log.last.at) / 1000;
    if (seconds < 60) return;
    // Ficou um tempo sem medir (janela escondida, vídeo pausado): recomeça a conta.
    if (seconds > 120) { log.last = sample; return; }
    const frames = sample.decoded - log.last.decoded;
    const fps = frames / seconds;
    const decodeMs = frames > 0 ? ((sample.decodeTime - log.last.decodeTime) * 1000) / frames : 0;
    const dropped = sample.dropped - log.last.dropped;
    const freezes = sample.freezes - log.last.freezes;
    const freezeTime = sample.freezeTime - log.last.freezeTime;
    const lost = sample.lost - log.last.lost;
    log.fps = Math.max(log.fps || 0, fps);
    const bad = fps < log.fps * 0.6 || decodeMs > 25 || freezes > 0 || dropped > frames * 0.05;
    if (bad || now - log.loggedAt >= 5 * 60000) {
      log.loggedAt = now;
      const one = (v) => WssI18n.number(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      appLog(__('{name}, último minuto em {size}: {fps} fps, {decode} ms por quadro para decodificar, quadros descartados: {dropped}, travadas: {freezes} ({freezeTime} s), pacotes perdidos: {lost}.', { name: watchName(s),
        size: `${video.frameWidth || '?'}x${video.frameHeight || '?'}`, fps: Math.round(fps), decode: one(decodeMs), dropped, freezes, freezeTime: one(freezeTime), lost }), bad ? 'warn' : 'info');
    }
    log.last = sample;
  }

  // ---------- tela preta: conectado, mas sem quadros ----------
  // Conectado há 15 s e nenhum quadro: quem assiste não vê nada (às vezes nem chega pacote
  // de vídeo) e quem transmite não está codificando (o caso do H.264 que ficava preto).
  // Vira um erro automático, uma vez por conexão, com o que ajuda a achar a causa.
  const SILENT_AFTER = 15000;
  function checkSilentSender(o, stats) {
    if (o.silentPc !== o.pc) { o.silentPc = o.pc; o.silentSince = Date.now(); o.silentReported = false; }
    const video = [...stats.values()].find((r) => r.type === 'outbound-rtp' && r.kind === 'video');
    if (o.silentReported || (video && video.framesEncoded > 0) || Date.now() - o.silentSince < SILENT_AFTER) return;
    o.silentReported = true;
    const track = localStream && localStream.getVideoTracks()[0];
    const set = track && track.getSettings ? track.getSettings() : {};
    const codec = video && stats.get(video.codecId)?.mimeType;
    reporting.fault('encode_stalled', undefined, undefined, `Conectado há ${Math.round((Date.now() - o.silentSince) / 1000)} s sem codificar quadros. `
      + `Codec ${codec || 'não negociado'}, preferência ${captureOptions.codec || 'auto'}, codificador ${video?.encoderImplementation || 'não informado'}, `
      + `${video ? `${video.packetsSent || 0} pacotes enviados` : 'sem envio de vídeo'}; captura ${set.width || '?'}x${set.height || '?'} a ${Math.round(set.frameRate || 0)} fps, `
      + `faixa ${track ? track.readyState : 'ausente'}${track && track.muted ? ' (muda)' : ''}.`);
  }
  const AV1_UNDECODABLE = __('Sem imagem: o vídeo AV1 chega, mas não decodifica.');
  function checkBlackVideo(s, pc, video, codec) {
    if (s.blackPc !== pc) { s.blackPc = pc; s.blackSince = Date.now(); s.blackReported = false; }
    if (s.blackReported || (video && video.framesDecoded > 0) || s.video.videoWidth > 0 || Date.now() - s.blackSince < SILENT_AFTER) return;
    s.blackReported = true;
    reporting.fault('video_black', undefined, undefined, `Conectado há ${Math.round((Date.now() - s.blackSince) / 1000)} s sem nenhum quadro`
      + `${s.kind === 'obs' ? ' (transmissão do OBS)' : ''}: ${video ? `${video.bytesReceived || 0} bytes e ${video.packetsReceived || 0} pacotes de vídeo recebidos, `
      + `${video.framesReceived || 0} quadros recebidos (${video.keyFramesDecoded || 0} quadros-chave decodificados, ${video.pliCount || 0} pedidos de quadro-chave), codec ${codec || 'não informado'}, `
      + `decodificador ${video.decoderImplementation || 'não informado'}` : 'nenhum pacote de vídeo chegou'}.`);
  }

  // ---------- assistir uma transmissão do OBS (WHEP) ----------

  const OBS_CODEC_ERROR = __('Sem codec em comum com a transmissão do OBS. Confira o suporte a AV1 e H.264 em Conexão e testes.');

  // Sem trickle: manda a oferta já com os candidatos (o caminho é sempre pelo TURN
  // do servidor, que responde rápido), com um limite pra não travar se demorar.
  function iceGatheringDone(pc, timeoutMs) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState !== 'complete') return;
        clearTimeout(timer);
        resolve();
      });
    });
  }

  function configureReceiverBuffer(s, receiver) {
    const target = Video.applyReceiverBuffer(receiver, transportExperiments.videoOptions.receiverBufferTargetMs ?? null);
    if (target) (s.receiverTargets ||= {})[target.kind] = target;
  }

  // A prévia da sua transmissão no app. Captura nativa de tela ou janela: a imagem da própria
  // tela, sem passar pelo codificador, como a prévia do OBS. Jogo, OBS e o resto: pelo repasse.
  async function startLocalPreview(s) {
    if (await startDirectPreview(s)) return;
    startRelayPreview(s);
  }

  // Prévia direta: o navegador captura a mesma tela ou janela da captura nativa e mostra na hora.
  // Devolve falso quando não dá (jogo, fonte não encontrada); aí a prévia vem pelo repasse.
  async function startDirectPreview(s) {
    if (!s.mine || s.tile.dataset.source !== 'app' || typeof desktop?.previewSource !== 'function') return false;
    const attempt = s.attempt;
    const current = () => s.attempt === attempt && s.watching && streams.get(s.id) === s;
    const request = (s.directRequest = (s.directRequest || 0) + 1);
    const fresh = () => current() && s.directRequest === request;
    let source = null;
    try { source = await desktop.previewSource(); } catch {}
    if (!fresh()) return true;
    if (!source?.id) return false;
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false,
        video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: source.id, maxFrameRate: source.frameRate || 60 } } });
    } catch { return fresh() ? false : true; }
    if (!fresh()) { stream.getTracks().forEach((t) => t.stop()); return true; }
    const previous = s.directPreview;
    s.directPreview = { stream, sourceId: source.id };
    stream.getVideoTracks()[0]?.addEventListener('ended', () => {
      if (s.directPreview?.stream !== stream) return;
      // A fonte sumiu (janela fechada, tela desconectada): segue pelo repasse.
      stopDirectPreview(s);
      if (current()) startRelayPreview(s);
    });
    s.tile.dataset.obsRoute = 'captura';
    noStats(s);
    s.video.srcObject = stream;
    playVideo(s);
    setStatus(s, '');
    previous?.stream.getTracks().forEach((t) => t.stop());
    return true;
  }

  // Prévia sem conexão (direto da tela ou da câmera): sem o botão de estatísticas.
  function noStats(s) {
    stopStats(s);
    s.btnStats.hidden = true;
  }

  function stopDirectPreview(s) {
    const direct = s.directPreview;
    s.directPreview = null;
    s.directRequest = (s.directRequest || 0) + 1;
    direct?.stream.getTracks().forEach((t) => t.stop());
    s.btnStats.hidden = false;
  }

  // A "Ativa" foi para outra tela: a prévia direta troca junto, sem apagar a anterior antes.
  async function followDirectPreview() {
    for (const s of streams.values()) {
      if (!s.directPreview || !s.watching) continue;
      if (!(await startDirectPreview(s)) && s.directPreview) { stopDirectPreview(s); startRelayPreview(s); }
    }
  }

  // A prévia pelo repasse do app: uma saída a mais do repasse, aqui no PC, com os mesmos
  // pacotes que vão pro servidor (é exatamente o que está sendo enviado). Sem o app no meio
  // (OBS publicando direto no servidor), só pelo servidor, e só se você pediu.
  async function startRelayPreview(s) {
    const attempt = s.attempt;
    const current = () => s.attempt === attempt && s.watching && streams.get(s.id) === s;
    const session = newUuid();
    let offer = null;
    try { offer = await desktop.obsDirect({ type: 'offer', session, iceServers: [], local: true }); } catch {}
    if (!current()) { if (offer) desktop.obsDirect({ type: 'close', session }).catch(() => {}); return; }
    if (typeof offer !== 'string' || !offer) {
      if (s.previewAsked) { startWhep(s); return; }
      stopWatching(s);
      return;
    }
    const pc = new RTCPeerConnection({ iceServers: [] });
    s.pc = pc;
    s.localPreview = session;
    s.tile.dataset.obsRoute = 'local';
    const media = new MediaStream();
    pc.ontrack = (e) => {
      if (s.pc !== pc) return;
      // Prévia no próprio PC: sem folga contra variação de rede.
      try { if ('jitterBufferTarget' in e.receiver) e.receiver.jitterBufferTarget = 0; } catch {}
      media.addTrack(e.track);
      if (s.video.srcObject !== media) { s.video.srcObject = media; playVideo(s); }
    };
    pc.onconnectionstatechange = () => onIncomingState(s, pc);
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: offer });
      await pc.setLocalDescription(await pc.createAnswer());
      await iceGatheringDone(pc, 2500);
      if (!current()) return;
      await desktop.obsDirect({ type: 'answer', session, sdp: pc.localDescription.sdp });
    } catch {
      if (current()) { setStatus(s, __('A prévia não conectou. Tentando de novo…'), true); scheduleRetry(s); }
    }
  }

  // O quadro-chave sai só quando alguém precisa: quem começa a assistir pede até a imagem aparecer, e
  // quem perdeu um pedaço do vídeo pede de novo (startVideoHealth).
  const needKey = (s) => { if (/^pub_/.test(s.stream || '')) socket.emit('obs:need-key', { stream: s.stream }); };
  async function askFirstKey(s, pc) {
    for (let i = 0; i < 40; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 200));
      if (s.pc !== pc || pc.connectionState === 'closed' || pc.connectionState === 'failed') return;
      if (pc.connectionState !== 'connected') continue;
      const stats = await pc.getStats().catch(() => null);
      if (!stats || [...stats.values()].some((r) => r.type === 'inbound-rtp' && r.kind === 'video' && r.framesDecoded > 0)) return;
      needKey(s);
    }
  }

  async function startWhep(s) {
    const attempt = s.attempt;
    const current = () => s.attempt === attempt && s.watching && streams.get(s.id) === s;
    const iceServers = await getIceServers();
    if (!current()) return;
    const pc = new RTCPeerConnection({ iceServers });
    s.pc = pc;
    pc.addTransceiver('video', { direction: 'recvonly' });
    pc.addTransceiver('audio', { direction: 'recvonly' });
    const media = new MediaStream();
    pc.ontrack = (e) => {
      if (s.pc !== pc) return;
      configureReceiverBuffer(s, e.receiver);
      media.addTrack(e.track);
      if (s.video.srcObject !== media) {
        s.video.srcObject = media;
        playVideo(s);
      }
    };
    pc.onconnectionstatechange = () => onIncomingState(s, pc);
    try {
      await pc.setLocalDescription(await pc.createOffer());
      await iceGatheringDone(pc, 3000);
      if (!current()) return;
      const res = await fetch(`/mtx/${encodeURIComponent(s.stream)}/whep`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/sdp', 'X-WSS-Viewer': '1', ...authHeaders() }, // esta página pede os quadros-chave
        body: pc.localDescription.sdp,
      });
      const location = res.status === 201 && res.headers.get('Location');
      if (!current()) {
        if (location) fetch(location, { method: 'DELETE', keepalive: true }).catch(() => {});
        return;
      }
      if (!location) {
        const reason = await res.text().catch(() => '');
        // O OBS manda H.264; navegador sem esse decodificador nunca vai conseguir, então
        // explica em vez de ficar tentando de novo.
        if (res.status === 400 && /codecs not supported/i.test(reason)) {
          closeIncoming(s);
          setStatus(s, OBS_CODEC_ERROR, false);
          return;
        }
        throw new Error(__('WHEP respondeu {status}', { status: res.status }));
      }
      s.whepUrl = location;
      await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
      askFirstKey(s, pc);
      s.hasAudio = media.getAudioTracks().length > 0;
      renderAudio(s);
    } catch (err) {
      if (!current()) return;
      console.warn('Falha ao assistir a transmissão do OBS', err);
      setStatus(s, __('Não foi possível conectar. Tentando de novo…'), true);
      scheduleRetry(s);
    }
  }

  // ---------- transmitir pelo OBS ----------

  // Alguém precisa de um quadro-chave da minha transmissão: o app pede à captura ou à câmera.
  socket.on('obs:keyframe', (msg) => { if (typeof msg?.path === 'string') desktop?.relayKeyframe?.(msg.path)?.catch(() => {}); });

  async function configureLocalObs() {
    const owner=me?.id;
    const publication=await getObsPublication();
    if(!desktop?.obsLocal || !publication.individual || me?.id!==owner)return null;
    const endpoint=await desktop.obsLocal({path:publication.path,token:publication.token,expiresAt:publication.expiresAt-serverOffset,keys:publication.keys===true});
    if(me?.id===owner) localObsEndpoint=endpoint;
    return endpoint;
  }
  async function getObsPublication() {
    if (!me) throw Error(__('Entre na sala para configurar o OBS.'));
    if (!obsIdentitySupported) return { url: `${location.origin}/obs/${encodeURIComponent(me.name)}`, token: null, individual: false };
    const owner = me.id, generation = obsCredentialGeneration;
    if (obsCredentialOwner === owner && obsCredentials?.expiresAt > Date.now() + serverOffset + 1000) return obsCredentials;
    if (obsCredentialRequest?.owner === owner && obsCredentialRequest.generation === generation) return obsCredentialRequest.promise;
    const promise = new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => { settled = true; reject(Error(__('O servidor não respondeu à configuração OBS.'))); }, 5000);
      socket.emit('obs:credentials', obsCredentials ? { path: obsCredentials.path, token: obsCredentials.token } : null, result => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (!me || me.id !== owner || !socket.connected || generation !== obsCredentialGeneration) return reject(Error(__('A conexão com a sala mudou.')));
        if (!result || result.error || !/^pub_[a-f0-9]{32}$/.test(result.path) || !/^[a-f0-9]{64}$/.test(result.token)
          || result.url !== '/obs-publish/' + result.path.slice(4)) return reject(Error(result?.error || __('Credencial OBS inválida.')));
        obsCredentials = { ...result, url: new URL(result.url, location.origin).href, individual: true };
        try { sessionStorage.setItem('wss-obs-publication', JSON.stringify({ path: result.path, token: result.token, expiresAt: result.expiresAt })); } catch {}
        obsCredentialOwner = owner; resolve(obsCredentials);
      });
    });
    obsCredentialRequest = { owner, generation, promise };
    try { return await promise; } finally { if (obsCredentialRequest?.promise === promise) obsCredentialRequest = null; }
  }



  // O OBS manda o vídeo pelo TURN em UDP (não sabe usar TURN por TCP). Testa daqui se
  // essa porta está publicada, que é o passo que mais fica pra trás no CasaOS.
  // A aba OBS das Configurações mostra o resultado (ação 'obs-check'). null: sem TURN por UDP.
  async function obsPortCheck() {
    const servers = await getIceServers();
    let server = null;
    let url = null;
    for (const candidate of servers) {
      url = [].concat(candidate.urls).find((u) => /^turn:.*transport=udp/.test(u));
      if (url) {
        server = candidate;
        break;
      }
    }
    if (!server) return null;
    if (serverStatus.proxy) return { ok: false, text: proxyWarningText(serverStatus.proxy.port) };
    const port = (url.match(/:(\d+)\?/) || [])[1] || '3000';
    let pc;
    let ok = false;
    try {
      pc = new RTCPeerConnection({
        iceServers: [{ urls: url, username: server.username, credential: server.credential }],
        iceTransportPolicy: 'relay',
      });
      pc.createDataChannel('teste');
      const relay = new Promise((resolve) => {
        setTimeout(() => resolve(false), 5000);
        pc.onicecandidate = (e) => {
          if (!e.candidate) resolve(false);
          else if (/ typ relay/.test(e.candidate.candidate)) resolve(true);
        };
      });
      await pc.setLocalDescription(await pc.createOffer());
      ok = await relay;
    } catch {
      ok = false;
    } finally {
      if (pc) pc.close();
    }
    return {
      ok,
      text: ok
        ? __('Porta {port}/UDP do servidor acessível.', { port })
        : __('A porta {port}/UDP do servidor não respondeu. O OBS precisa dela para enviar o vídeo. Publique a porta {port2} → 3478/UDP no servidor.', { port, port2: port }),
    };
  }

  // ---------- diagnóstico de conexão ----------

  // Quem não consegue assistir roda isto e manda o resultado: mostra se o TURN do
  // servidor responde por UDP e por TCP, se uma conexão completa por ele fecha neste
  // navegador, se ele decodifica H.264 (o codec do OBS) e se conecta numa transmissão
  // do OBS que estiver no ar.

  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  async function selectedRoute(pc) {
    const report = await pc.getStats();
    let pair = null;
    report.forEach((r) => {
      if (r.type === 'transport' && r.selectedCandidatePairId) pair = report.get(r.selectedCandidatePairId);
    });
    if (!pair) report.forEach((r) => { if (r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded'))) pair = r; });
    const local = pair && report.get(pair.localCandidateId);
    const remote = pair && report.get(pair.remoteCandidateId);
    const describe = (c) => c && `${c.candidateType} ${c.address || c.ip}:${c.port}${c.relayProtocol ? ` via ${c.relayProtocol}` : ''}`;
    return local ? `${describe(local)} → ${describe(remote)}` : __('sem par escolhido');
  }

  async function testWhep(stream, iceServers, timeoutMs) {
    const pc = new RTCPeerConnection({ iceServers });
    let location = null;
    try {
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });
      await pc.setLocalDescription(await pc.createOffer());
      await iceGatheringDone(pc, 3000);
      const res = await fetch(`/mtx/${encodeURIComponent(stream)}/whep`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/sdp', ...authHeaders() },
        body: pc.localDescription.sdp,
      });
      const body = await res.text();
      if (res.status !== 201) return { ok: false, detail: __('servidor respondeu {status}: {slice}', { status: res.status, slice: body.slice(0, 160) }) };
      location = res.headers.get('Location');
      const video = /m=video [1-9]/.test(body) ? (body.match(/a=rtpmap:\d+ ([A-Za-z0-9]+)\/90000/) || [])[1] : null;
      await pc.setRemoteDescription({ type: 'answer', sdp: body });
      if (!video) return { ok: false, detail: __('o servidor não aceitou nenhum codec de vídeo deste navegador') };
      const connected = await new Promise((resolve) => {
        const check = () => {
          if (pc.connectionState === 'connected') resolve(true);
          else if (pc.connectionState === 'failed') resolve(false);
        };
        pc.addEventListener('connectionstatechange', check);
        setTimeout(() => resolve(pc.connectionState === 'connected'), timeoutMs);
      });
      if (!connected) return { ok: false, detail: __('não conectou (estado: {connectionState}, ICE: {iceConnectionState}); codec {video}', { connectionState: pc.connectionState, iceConnectionState: pc.iceConnectionState, video }) };
      await wait(2500);
      let bytes = 0;
      let frames = 0;
      (await pc.getStats()).forEach((r) => {
        if (r.type === 'inbound-rtp' && r.kind === 'video') {
          bytes = r.bytesReceived || 0;
          frames = r.framesDecoded || 0;
        }
      });
      return {
        ok: frames > 0,
        detail: __('conectou ({route}), codec {video}, {frames} quadros decodificados, {kb} KB recebidos', { route: await selectedRoute(pc), video, frames, kb: Math.round(bytes / 1024) }),
      };
    } finally {
      pc.close();
      if (location) fetch(location, { method: 'DELETE', keepalive: true }).catch(() => {});
    }
  }

  // O teste de conexão (Configurações › Conexão): public/js/connection-test.js. Criado na
  // primeira vez que alguém pede (precisa da ponte do app, definida mais abaixo).
  let connectionTest = null;
  const connTest = () => (connectionTest ||= window.WssConnectionTest.create({
    socket, version: pageVersion, origin: location.origin, getIceServers, authHeaders, desktop,
    connections: () => [
      ...[...outgoing.entries()].map(([viewerId, o]) => ({ label: __('Enviando para'), name: users.get(viewerId)?.name || null, pc: o.pc })),
      ...[...streams.values()].filter((s) => s.watching && s.pc).map((s) => (s.mine ? { label: __('Sua transmissão'), name: null, pc: s.pc } : { label: __('Assistindo'), name: s.name || __('alguém'), pc: s.pc })),
    ],
    controls: async () => [...controlTransport.snapshot(), ...(await desktop?.receiverSnapshot?.() || [])],
    sessionReport: () => performanceReport(),
    relayStream: () => { const u = [...users.values()].find((x) => x.kind === 'obs' && x.stream); return u ? { stream: u.stream, name: u.name } : null; },
    testWhep,
  }));
  let performanceReportPending = null;
  function performanceReport() {
    if (performanceReportPending) return performanceReportPending;
    performanceReportPending = (async () => {
      const capture = captureSnapshot(), controls = [...controlTransport.snapshot(),...await desktop?.receiverSnapshot?.()||[]];
      const hardwareTask = Promise.resolve(desktop?.mediaCapabilities?.()).catch(() => null);
      const incoming = [...streams.values()].map(s => ({ state: s.pc?.connectionState, watching: s.watching, metrics: s.videoMetrics, pc: s.pc,
        latencyRecoveries: s.latencyRecoveries || 0, receiverTargets: Object.values(s.receiverTargets || {}) }));
      const peers = [...outgoing.values()].map((o, index) => ({ pc: o.pc, target: capture.senders[index], direction: 'outbound' }))
        .concat(incoming.map(s => ({ pc: s.pc, target: s, direction: 'inbound' })));
      await Promise.allSettled(peers.slice(0, 128).map(async ({ pc, target, direction }) => {
        if (!pc || !target || typeof pc.getStats!=='function') return;
        let timer;
        try {
          const report = await Promise.race([peerStats.read(pc), new Promise((_, reject) => { timer = setTimeout(() => reject(Error(__('Stats timeout'))), 2000); })]);
          // Primeira consulta pode preceder o monitor periódico. Aproveita os
          // campos já expostos pelo RTC; taxas sem baseline continuam null.
          const age = Date.now() - target.metrics?.sampledAt;
          if (!target.metrics || !Number.isFinite(age) || age < 0 || age > 10000) {
            target.metrics = Video.createMetrics(direction).sample(report);
          }
          target.state = pc.connectionState;
          target.route = pc.connectionState === 'connected' ? window.WssNetworkHealth.routeFromStats(report) : window.WssNetworkHealth.route();
        } finally { clearTimeout(timer); }
      }));
      const hardware = await hardwareTask || capture.hardware;
      return window.WssPerformanceReport.build({ at: Date.now(), version: pageVersion, platform: navigator.platform, capture, controls, streams: incoming, hardware, experiments: transportExperiments.snapshot() });
    })().finally(() => { performanceReportPending = null; });
    return performanceReportPending;
  }
  // ---------- assistir ----------

  function addStreamTile(user) {
    if (streams.has(user.id)) return;
    const isObs = user.kind === 'obs';
    const isMine = isObs && me && user.ownerId === me.id;
    const base = createTile(user.name, isMine ? __('Você') : user.name, user.kind, Boolean(user.bot), user.source || null);
    const key = streamKey(user);
    // Toda transmissão nova começa tocando sem som (inclusive a sua do OBS, cujo som
    // voltaria pro OBS pelo áudio do PC); uma que voltou fica como você deixou. A sua do
    // OBS nem abre sozinha: assistir a própria transmissão só gasta internet.
    const prefs = prefsFor(key, !isMine && userPrefs.autoWatch);
    // No app, a sua transmissão pelo repasse é a prévia local (do próprio PC): começa sozinha,
    // a não ser que você tenha escondido as prévias.
    // Monitor virtual: ninguém vê essa tela no PC, então a prévia fica sempre ligada (vem do
    // próprio PC, não do servidor) e não tem "Parar de assistir".
    const forcedPreview = Boolean(isMine && localGame?.virtual);
    if (isMine && desktop?.obsDirect) prefs.watching = forcedPreview || !selfPreviewHidden;
    const s = {
      ...base,
      id: user.id,
      key,
      mine: Boolean(isMine),
      prefs,
      name: user.name,
      since: user.since || Date.now() + serverOffset,
      kind: user.kind || null,
      stream: user.stream || null,
      whepUrl: null,
      attempt: 0,
      pc: null,
      sid: null,
      pending: [],
      watching: prefs.watching,
      quality: Object.hasOwn(PRESETS, prefs.quality) ? prefs.quality : DEFAULT_QUALITY,
      volume: prefs.volume,
      muted: prefs.muted,
      hasAudio: true,
      pinShown: null,
      retryTimer: null,
      statsTimer: null,
      lastBytes: null,
    };

    // Nada por cima do vídeo: o que se usa sempre fica na barra de baixo (fixar, tela cheia,
    // fechar, controlar, volume); o resto, no menu do quadro (botão direito no vídeo, o "Mais
    // opções" da barra ou Ctrl+Shift+M). Os botões do menu existem fora da tela: o menu usa
    // eles, com o mesmo estado.
    // A qualidade vem do próprio OBS (um vídeo só, igual pra todo mundo).
    const qualitySelect = isObs ? null : el('select');
    if (qualitySelect) {
      qualitySelect.title = __('Qualidade');
      qualitySelect.setAttribute('aria-label', __('Qualidade'));
      for (const [key, preset] of Object.entries(PRESETS)) {
        const opt = el('option', null, preset.label);
        opt.value = key;
        opt.selected = key === s.quality;
        qualitySelect.append(opt);
      }
    }
    const btnStats = iconButton('info', __('Estatísticas da conexão'));
    btnStats.classList.add('stats-btn');
    const btnPin = iconButton('pin', __('Fixar em destaque'));
    btnPin.classList.add('pin-btn');
    const btnFull = iconButton('maximize', __('Tela cheia'));
    btnFull.classList.add('full-btn');
    const btnClose = iconButton('close', __('Parar de assistir'));
    btnClose.classList.add('close-btn');
    const btnMore = iconButton('more', __('Mais opções'));
    btnMore.classList.add('more-btn');
    btnMore.setAttribute('aria-haspopup', 'menu');
    if (forcedPreview) { btnClose.hidden = true; s.forcedPreview = true; }
    // Replay desta transmissão (com o Replay do topo ligado).
    const btnReplay = isMine ? null : iconButton('rec', __('Gravar replay'));
    if (btnReplay) { btnReplay.classList.add('replay-tile-btn'); btnReplay.hidden = true; btnReplay.setAttribute('aria-pressed', 'false'); }

    // Janelinha por cima de tudo, pra continuar vendo enquanto usa outro programa.
    const btnPip = document.pictureInPictureEnabled && base.video.requestPictureInPicture
      ? iconButton('pip', __('Picture-in-picture: janelinha por cima de tudo'))
      : null;
    if (btnPip) btnPip.classList.add('pip-btn');
    // Controle remoto: só aparece quando quem transmite deixou você mexer.
    const btnControl = isMine ? null : iconButton('gamepad', __('Controlar o mouse e o teclado de {name}', { name: user.name }));
    // Controlando: esconde tudo que fica por cima da transmissão (pra clicar em qualquer
    // canto da tela de lá). Volta pelo botão na barra de baixo ou Ctrl+Shift+H.
    const btnHudHide = btnControl ? iconButton('eyeOff', __('Ocultar botões')) : null;
    // Mouse automático, por coordenada ou por movimento, escolhido em cada transmissão.
    const btnMouse = btnControl ? iconButton('mouse', __('Mouse automático')) : null;
    const btnSens = btnControl ? iconButton('gauge', __('Sensibilidade do mouse')) : null;
    if (btnMouse) {
      btnMouse.classList.add('mouse-btn');
      btnSens.classList.add('sens-btn');
      btnMouse.hidden = btnSens.hidden = true;
    }
    if (btnHudHide) {
      btnHudHide.classList.add('hud-btn');
      btnHudHide.hidden = true;
    }
    if (btnControl) {
      btnControl.classList.add('control-btn');
      btnControl.hidden = true;
    }

    const stats = el('pre', 'tile-stats');
    stats.hidden = true;
    base.media.append(stats);

    const audio = el('div', 'tile-audio');
    const btnMute = iconButton('volume', __('Silenciar'));
    audio.append(btnMute);
    let slider = null;
    if (canSetVolume) {
      slider = el('input', 'volume');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '100';
      slider.setAttribute('aria-label', __('Volume de {name}', { name: user.name }));
      audio.append(slider);
    }
    const actions = el('div', 'tile-actions');
    const btnReact = iconButton('smile', __('Reagir'));
    btnReact.classList.add('react-btn');
    const btnShot = iconButton('camera', __('Capturar imagem'));
    btnShot.classList.add('shot-btn');
    // Ler os códigos (QR e outros) do quadro de agora.
    const btnCodes = codeLens ? iconButton('scan', __('Ler códigos')) : null;
    if (btnCodes) {
      btnCodes.classList.add('codes-btn');
      btnCodes.addEventListener('pointerenter', () => codeLens.warm(), { once: true });
      btnCodes.addEventListener('click', (e) => readCodes(s, { keyboard: e.detail === 0 }));
    }
    const btnClip = iconButton('clip', __('Salvar clipe'));
    btnClip.classList.add('clip-btn');
    btnClip.hidden = true;
    btnClip.addEventListener('click', () => saveClip(s));
    if (btnReplay) btnReplay.addEventListener('click', () => toggleStreamReplay(s));
    // Gravando replay: na barra de baixo, fora do vídeo.
    const replayTag = el('span', 'tag-replay', __('Replay'));
    replayTag.hidden = true;
    base.bar.querySelector('.tile-who').append(replayTag);
    actions.append(btnReact, btnShot);
    if (btnCodes) actions.append(btnCodes);
    if (btnReplay) actions.append(btnReplay);
    actions.append(btnClip);
    // Com permissão de controle: o modo do mouse e a sensibilidade ao lado de Controlar.
    if (btnMouse) actions.append(btnMouse, btnSens);
    if (btnControl) actions.append(btnControl);
    const btnHudShow = btnControl ? iconButton('eye', __('Mostrar botões')) : null;
    if (btnHudShow) {
      btnHudShow.classList.add('hud-show-btn');
      btnHudShow.hidden = true;
      actions.prepend(btnHudShow);
    }
    const reactPop = el('div', 'react-pop motion-pop');
    reactPop.hidden = true;
    reactPop.replaceChildren(...reactChoices(s));
    base.tile.append(reactPop);
    // Sensibilidade do mouse por movimento.
    const mousePop = btnMouse ? el('div', 'mouse-pop motion-pop') : null;
    if (mousePop) {
      mousePop.hidden = true;
      mousePop.innerHTML = `<label class="mouse-sens">${__('Sensibilidade')} <input type="range" min="0.25" max="4" step="0.05" aria-label="${__('Sensibilidade')}" /><output></output></label>`;
      const range = mousePop.querySelector('input'), out = mousePop.querySelector('output');
      const showSens = () => { const sens = mouseFor(s).sens; range.value = String(sens); out.textContent = `${sens.toFixed(2)}×`; };
      range.addEventListener('input', () => { saveMouse(s, { sens: Number(range.value) }); showSens(); });
      mousePop.addEventListener('pointerdown', (e) => e.stopPropagation());
      btnMouse.addEventListener('click', (e) => {
        e.stopPropagation();
        setMouseMode(s, MOUSE_MODES[(MOUSE_MODES.indexOf(mouseFor(s).mode) + 1) % MOUSE_MODES.length]);
      });
      btnSens.addEventListener('click', (e) => {
        e.stopPropagation();
        mousePop.hidden = !mousePop.hidden;
        if (mousePop.hidden) return;
        showSens();
        // Embaixo, à direita, logo acima da barra (de onde se abriu o menu).
        mousePop.style.top = `${Math.max(8, base.media.clientHeight - mousePop.offsetHeight - 10)}px`;
      });
      base.media.append(mousePop);
    }
    // Fixar, tela cheia, o menu e fechar, no fim da barra (como no YouTube).
    const end = el('div', 'tile-end');
    end.append(btnPin, btnFull, btnMore, btnClose);
    base.bar.append(actions, audio, end);
    // Clicar no "⋯" com o menu aberto só fecha: o toque no botão fecha o menu (antes de chegar
    // aqui) e o clique que vem depois não abre de novo.
    let moreClosedAt = 0;
    let moreSkip = false;
    btnMore.addEventListener('pointerdown', () => { moreSkip = performance.now() - moreClosedAt < 50; });
    btnMore.addEventListener('click', (e) => {
      e.stopPropagation();
      if (moreSkip) { moreSkip = false; return; }
      const box = openTileMenu(s, e, { owner: btnMore, onClose: () => { moreClosedAt = performance.now(); btnMore.setAttribute('aria-expanded', 'false'); } });
      if (box) btnMore.setAttribute('aria-expanded', 'true');
    });
    // Botão direito no vídeo: o mesmo menu (controlando, o botão direito vai para o PC de lá).
    base.media.addEventListener('contextmenu', (e) => {
      if (controlling === s.id || e.defaultPrevented || e.target.closest('.tile-stats, .react-pop, .mouse-pop')) return;
      openTileMenu(s, e);
    });
    base.tile.addEventListener('pointerenter', () => { lastTileHover = s.id; });
    Object.assign(s, { qualitySelect, btnStats, btnPin, btnPip, btnMore, btnControl, btnMouse, btnSens, mousePop, btnHudHide, btnHudShow, stats, audio, btnMute, slider, btnReact, btnShot, btnCodes, reactPop, btnReplay, btnClip, replayTag });

    btnMute.addEventListener('click', () => {
      s.muted = !s.muted;
      if (!s.muted && s.volume === 0) s.volume = 1;
      renderAudio(s);
      if (!s.muted && s.video.paused && s.video.srcObject) s.video.play().catch(() => {});
    });
    if (slider) {
      slider.addEventListener('input', () => {
        const value = Number(slider.value) / 100;
        if (value === 0) {
          s.muted = true;
        } else {
          s.volume = value;
          s.muted = false;
          keepStreamVolume(s);
        }
        renderAudio(s);
      });
    }
    if (qualitySelect) {
      qualitySelect.addEventListener('change', () => {
        s.quality = qualitySelect.value;
        s.prefs.quality = s.quality;
        if (s.pc) send(s.id, { stream: s.id, type: 'quality', quality: s.quality });
        qualitySelect.blur(); // senão o foco prende os botões de cima na tela
      });
    }
    btnStats.addEventListener('click', () => toggleStats(s));
    btnPin.addEventListener('click', () => togglePin(s));
    btnFull.addEventListener('click', () => toggleFullscreen(s));
    base.video.addEventListener('dblclick', () => {
      if (controlling !== s.id) toggleFullscreen(s);
    });
    btnClose.addEventListener('click', () => (s.mine ? setSelfPreview(false) : stopWatching(s)));
    base.video.addEventListener('playing', () => setStatus(s, ''));
    btnReact.addEventListener('click', () => toggleReactions(s));
    // Clique salva o print; Shift+clique copia; botão direito, as duas opções.
    btnShot.dataset.tipSub = __('Shift: copiar');
    btnShot.addEventListener('click', (e) => capture(s, { copy: e.shiftKey }));
    btnShot.addEventListener('contextmenu', (e) => imageTools?.popup(e, [
      { label: __('Salvar print'), icon: 'save', run: () => capture(s) },
      ...(imageTools.canCopy() ? [{ label: __('Copiar print'), icon: 'copy', run: () => capture(s, { copy: true }) }] : []),
    ]));
    if (btnPip) {
      btnPip.addEventListener('click', () => togglePip(s));
      base.video.addEventListener('enterpictureinpicture', () => btnPip.classList.add('active'));
      base.video.addEventListener('leavepictureinpicture', () => btnPip.classList.remove('active'));
    }
    enableMarkup(s, () => s.id);
    if (btnHudHide) btnHudHide.addEventListener('click', () => setHudHidden(true));
    if (btnHudShow) btnHudShow.addEventListener('click', () => setHudHidden(false));
    if (btnControl) {
      btnControl.addEventListener('click', () => toggleControlling(s));
      enableCursorShare(s);
      enableControl(s);
    }

    if (isMine && window.wssDesktop) {
      s.overlayTag = el('span', 'tag tag-overlay', __('na sua tela'));
      s.overlayTag.title = __('As marcações também aparecem na sua tela');
      s.overlayTag.hidden = true;
      base.bar.firstElementChild.append(s.overlayTag);
    }
    streams.set(user.id, s);
    renderReplay();
    s.tile.dataset.order = `${key}:${user.source || ''}`;
    tileOrder.place(s.tile);
    applyScene(s);
    renderControlButton(s);
    renderAudio(s);
    if (s.watching) requestWatch(s);
    else s.tile.hidden = true; // fechada no X: fica na lista, com o botão Assistir
    layoutGrid();
    renderUptimes();
  }

  // ended: a transmissão acabou (ou quem transmite caiu): o jeito que você deixou vale
  // se ela voltar logo. Sem isso, é a sua conexão que caiu, e vale quando você voltar.
  function removeStreamTile(id, { ended = false } = {}) {
    const s = streams.get(id);
    if (!s) return;
    if (ended) s.prefs.endedAt = Date.now();
    if (activeStream === id) deactivateCursor();
    s.cursorShare?.close();
    s.controlPointerReset?.();
    streams.delete(id);
    if (controlling === id) stopControlling();
    leavePip(s);
    closeIncoming(s);
    stopStats(s);
    if (document.fullscreenElement === s.tile) exitFullscreen();
    s.sceneView?.destroy();
    s.tile.remove();
    layoutGrid();
    syncClips(); // gravando replay dela: para já
  }

  // O app foi pra bandeja: quem você assiste para de chegar (continua "assistindo"); ao
  // voltar, reconecta. A voz continua.
  let backgrounded = false;
  function setBackgrounded(on) {
    backgrounded = on;
    for (const s of streams.values()) {
      // A prévia direta não captura com a janela na bandeja; volta junto com ela.
      if (s.mine && on && s.directPreview) { closeIncoming(s); s.directPaused = true; continue; }
      if (s.mine && !on && s.directPaused) { s.directPaused = false; if (s.watching) requestWatch(s); continue; }
      if (s.mine || !s.watching) continue;
      if (on && window.WssMobileHost?.watching(s.id)) continue; // o celular assiste: continua recebendo
      if (on && LOCAL_REPLAY && replay.on && replaySupported && replay.streams.has(s.key)) continue; // gravando replay local: continua
      if (on) {
        if (s.kind !== 'obs' && s.pc) send(s.id, { stream: s.id, type: 'unwatch' });
        closeIncoming(s);
        s.frozen = true;
      } else if (s.frozen) {
        s.frozen = false;
        requestWatch(s);
      }
    }
  }

  function requestWatch(s) {
    closeIncoming(s);
    s.watching = true;
    s.prefs.watching = true;
    // Na bandeja, congela (a menos que o celular esteja assistindo: WSS Mobile).
    if (backgrounded && !s.mine && !window.WssMobileHost?.watching(s.id)) { s.frozen = true; return; }
    setStatus(s, __('Conectando…'), true);
    const attempt = s.attempt;
    if (s.kind === 'obs') {
      // A própria câmera: a prévia vem direto dela (sem passar pelo repasse nem pelo servidor).
      if (s.mine && localCamera?.stream && localCamera.path && s.id === `obs:${localCamera.path}`) showOwnCamera(s);
      else if (s.mine && desktop?.obsDirect) startLocalPreview(s);
      else { startWhep(s); obsRoutes.watch(s); }
    }
    s.decoderCapabilities = codecProbe.rtp('decode');
    if (s.attempt === attempt && s.kind !== 'obs') send(s.id, { stream: s.id, type: 'watch', quality: s.quality, decoderCapabilities: s.decoderCapabilities });
  }

  // Parar de assistir tira o quadro da tela (pra sobrar espaço pras outras
  // transmissões); pra voltar, é o botão Assistir na lista de pessoas.
  function stopWatching(s) {
    if (activeStream === s.id) deactivateCursor();
    s.watching = false;
    s.prefs.watching = false;
    if (pinnedKey === s.key) pinnedKey = null;
    if (controlling === s.id) stopControlling();
    if (s.kind !== 'obs') send(s.id, { stream: s.id, type: 'unwatch' });
    leavePip(s);
    s.reactPop.hidden = true;
    closeIncoming(s);
    stopStats(s);
    setStatus(s, '');
    if (document.fullscreenElement === s.tile) exitFullscreen();
    s.tile.hidden = true;
    layoutGrid();
    renderUsers();
    syncClips();
  }

  function resumeWatching(s) {
    if (streams.get(s.id) !== s) return;
    s.tile.hidden = false;
    requestWatch(s);
    layoutGrid();
    renderUsers();
    focusTile(s.id);
  }

  function closeIncoming(s) {
    obsRoutes.stop(s);
    stopDirectPreview(s);
    if (s.localPreview) { desktop?.obsDirect?.({ type: 'close', session: s.localPreview }).catch(() => {}); s.localPreview = null; }
    delete s.tile.dataset.obsRoute;
    clearInterval(s.healthTimer);
    s.healthTimer = null;
    s.healthStats = null;
    s.videoSampler = null; s.videoMetrics = null;
    s.receiverTargets = null;
    clearTimeout(s.retryTimer);
    s.retryTimer = null;
    s.attempt += 1;
    if (s.whepUrl) {
      fetch(s.whepUrl, { method: 'DELETE', keepalive: true }).catch(() => {});
      s.whepUrl = null;
    }
    if (s.pc) {
      peerStats.clear(s.pc);
      s.pc.close();
      s.pc = null;
    }
    s.sid = null;
    s.pending = [];
    s.video.srcObject = null;
  }

  function scheduleRetry(s, delay = 3000) {
    if (s.retryTimer) return;
    s.retryTimer = setTimeout(() => {
      s.retryTimer = null;
      if (s.watching && streams.get(s.id) === s) { reporting.retry(s.id); requestWatch(s); }
    }, delay);
  }

  function playVideo(s) {
    s.video.muted = s.muted;
    s.video.play().catch((err) => {
      if (err.name !== 'NotAllowedError') return;
      // Navegador bloqueou autoplay com som: começa mudo e a pessoa ativa no botão.
      s.muted = true;
      renderAudio(s);
      s.video.play().catch(() => {});
      showToast(__('O navegador bloqueou o som. Clique no alto-falante para ativar.'));
    });
  }

  function renderAudio(s) {
    s.prefs.muted = s.muted;
    s.prefs.volume = s.volume;
    const silent = s.muted || s.volume === 0;
    s.video.muted = s.muted;
    s.video.volume = s.volume;
    s.audio.classList.toggle('no-audio', !s.hasAudio);
    s.btnMute.disabled = !s.hasAudio;
    if (!s.hasAudio) setIcon(s.btnMute, 'volumeX', __('Esta transmissão não tem áudio'));
    else setIcon(s.btnMute, silent ? 'volumeX' : 'volume', s.muted ? __('Ativar som') : __('Silenciar'));
    s.btnMute.classList.toggle('is-muted', silent);
    if (s.slider) {
      const value = s.muted ? 0 : Math.round(s.volume * 100);
      s.slider.value = String(value);
      s.slider.disabled = !s.hasAudio;
      s.slider.dataset.tip = __('Volume: {value}%', { value });
      s.slider.style.setProperty('--fill', `${value}%`);
    }
  }

  // ---------- lista de pessoas por cima (computador) ----------

  // No computador a lista não ocupa espaço: aparece por cima das transmissões quando o
  // mouse encosta na borda esquerda e some quando ele sai; o botão do topo abre e
  // deixa aberta até clicar fora, apertar Esc ou no botão de novo. Fixada (o "<<" no topo
  // dela, que vira "x"), ela fica sempre aberta, do lado, e as transmissões se ajeitam no resto.
  const desktopLayout = window.matchMedia('(min-width: 761px)');
  const SIDEBAR_EDGE_PX = 8;
  const SIDEBAR_HIDE_MS = 400;
  const btnSidebarPin = $('btn-sidebar-close');
  let sidebarPinned = false; // aberta pelo botão do topo (fica até clicar fora)
  let sidebarDocked = false; // fixada do lado
  let sidebarTimer = null;
  try {
    sidebarDocked = localStorage.getItem('wss-sidebar-docked') === '1';
  } catch {}

  // Onde o mouse está e de onde veio o clique. Com o botão apertado, o :hover e o pointerleave não dizem se
  // ele saiu de um painel (quem recebeu o clique fica com o mouse); a posição diz.
  const mouseAt = { x: null, y: 0, down: null }; // down: onde o botão foi apertado
  document.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') mouseAt.down = e.target; }, true);
  for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { mouseAt.down = null; }, true);
  document.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch') return; mouseAt.x = e.clientX; mouseAt.y = e.clientY; if (!e.buttons) mouseAt.down = null; }, true);
  document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) mouseAt.x = null; });
  // Arrastando algo que é do painel (o volume, a largura): ele fica.
  const heldBy = (el) => Boolean(mouseAt.down && el.contains(mouseAt.down));
  function mouseOver(el) {
    if (heldBy(el)) return true;
    if (mouseAt.x === null || !mouseAt.down) return el.matches(':hover');
    const r = el.getBoundingClientRect();
    return mouseAt.x >= r.left && mouseAt.x < r.right && mouseAt.y >= r.top && mouseAt.y < r.bottom;
  }
  // Com o botão apertado, o mouse continua contando fora da janela (no outro monitor).
  const offWindow = (e) => e.clientX < 0 || e.clientY < 0 || e.clientX > window.innerWidth || e.clientY > window.innerHeight;

  function setSidebar(open, pinned = false) {
    clearTimeout(sidebarTimer);
    sidebarTimer = null;
    sidebarPinned = open && pinned;
    appEl.classList.toggle('show-sidebar', open);
    btnPeople.setAttribute('aria-expanded', String(open || sidebarDocked));
  }

  // O alfinete do topo da lista (só no computador; no celular ela é a faixa de cima):
  // fixa a lista do lado; desfixar deixa ela aberta até o mouse sair de cima.
  function renderSidebarPin() {
    appEl.classList.toggle('sidebar-docked', sidebarDocked);
    btnSidebarPin.classList.toggle('docked', sidebarDocked);
    btnSidebarPin.setAttribute('aria-pressed', String(sidebarDocked));
    const label = sidebarDocked ? __('Desfixar a lista') : __('Fixar a lista do lado');
    btnSidebarPin.title = label;
    btnSidebarPin.setAttribute('aria-label', label);
    btnPeople.setAttribute('aria-expanded', String(sidebarDocked || appEl.classList.contains('show-sidebar')));
  }

  // stayOpen: desfixou pelo alfinete (o mouse está em cima): continua aberta, flutuando.
  function setSidebarDocked(docked, stayOpen = false) {
    sidebarDocked = docked;
    try { localStorage.setItem('wss-sidebar-docked', docked ? '1' : '0'); } catch {}
    setSidebar(!docked && stayOpen && desktopLayout.matches);
    renderSidebarPin();
    layoutGrid(); // as transmissões ganham (ou perdem) o espaço da lista
  }
  renderSidebarPin();
  btnSidebarPin.addEventListener('click', () => setSidebarDocked(!sidebarDocked, true));

  // No computador, cada sala da lista tem o botão do chat dela; no celular a lista vira a
  // faixa de cima e fica o Chat da barra de cima (o da sua sala).
  function placeChatButton() {
    btnChat.hidden = desktopLayout.matches;
  }
  desktopLayout.addEventListener('change', placeChatButton);
  placeChatButton();

  // Largura da lista: arrastando a borda direita dela (vale fixada e flutuando).
  const SIDEBAR_WIDTH = { min: 200, max: 480, base: 248 };
  const sidebarResize = $('sidebar-resize');
  function setSidebarWidth(px, save = false) {
    const width = Math.round(Math.min(SIDEBAR_WIDTH.max, Math.max(SIDEBAR_WIDTH.min, px)));
    appEl.style.setProperty('--sidebar-w', `${width}px`);
    if (save) try { localStorage.setItem('wss-sidebar-width', String(width)); } catch {}
    if (sidebarDocked) layoutGrid();
  }
  try {
    const saved = Number(localStorage.getItem('wss-sidebar-width'));
    if (saved) setSidebarWidth(saved);
  } catch {}
  sidebarResize.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !desktopLayout.matches) return;
    e.preventDefault();
    sidebarResize.setPointerCapture(e.pointerId);
    const left = sidebarEl.getBoundingClientRect().left;
    appEl.classList.add('sidebar-resizing');
    const move = (ev) => setSidebarWidth(ev.clientX - left);
    const end = (ev) => {
      sidebarResize.removeEventListener('pointermove', move);
      sidebarResize.removeEventListener('pointerup', end);
      sidebarResize.removeEventListener('pointercancel', end);
      appEl.classList.remove('sidebar-resizing');
      setSidebarWidth(ev.clientX - left, true);
    };
    sidebarResize.addEventListener('pointermove', move);
    sidebarResize.addEventListener('pointerup', end);
    sidebarResize.addEventListener('pointercancel', end);
  });
  sidebarResize.addEventListener('dblclick', () => setSidebarWidth(SIDEBAR_WIDTH.base, true));

  btnPeople.addEventListener('click', () => {
    if (sidebarDocked && desktopLayout.matches) {
      setSidebarDocked(false); // fixada: o botão do topo solta e esconde
      return;
    }
    setSidebar(!(appEl.classList.contains('show-sidebar') && sidebarPinned), true);
  });

  document.addEventListener('pointermove', (e) => {
    if (!desktopLayout.matches || sidebarDocked || appEl.hidden || document.fullscreenElement || e.pointerType === 'touch') return;
    const open = appEl.classList.contains('show-sidebar');
    if (e.clientX <= SIDEBAR_EDGE_PX && !offWindow(e)) {
      if (!open) setSidebar(true);
      else if (!sidebarPinned) {
        clearTimeout(sidebarTimer);
        sidebarTimer = null;
      }
    } else if (open && !sidebarPinned) {
      if ((e.clientX <= sidebarEl.offsetWidth && !offWindow(e)) || heldBy(sidebarEl)) {
        clearTimeout(sidebarTimer);
        sidebarTimer = null;
      } else if (!sidebarTimer) {
        sidebarTimer = setTimeout(() => {
          sidebarTimer = null;
          if (!sidebarPinned && !mouseOver(sidebarEl)) setSidebar(false);
        }, SIDEBAR_HIDE_MS);
      }
    }
  });

  document.addEventListener('pointerdown', (e) => {
    if (!sidebarPinned || sidebarEl.contains(e.target) || btnPeople.contains(e.target)) return;
    if (e.target.closest && e.target.closest('dialog')) return;
    setSidebar(false);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && appEl.classList.contains('show-sidebar') && !document.querySelector('dialog[open]')) setSidebar(false);
  });

  // ---------- tela cheia ----------

  const FS_EDGE_PX = 8; // encostar o mouse a até 8px da borda de baixo mostra a barra
  const fsIdleMs = () => userPrefs.fsHide * 1000; // mouse parado: somem a barra e o cursor (0: ficam)
  const FS_BAR_HIDE_MS = 600; // atraso pra esconder a barra depois que o mouse sai dela
  const fs = { idleTimer: null, barTimer: null };

  const fullscreenTile = () => {
    const node = document.fullscreenElement;
    return node && node.classList.contains('tile') ? node : null;
  };

  // Mexeu o mouse: a barra aparece e some quando ele para, como no YouTube. Controlando a
  // transmissão, ela só aparece na borda de baixo, para não cobrir a tela de lá.
  function fsActivity(tile) {
    tile.classList.remove('is-idle');
    const own = tile.classList.contains('is-controlling') || tile.classList.contains('hud-hidden');
    if (!own) fsShowBar(tile, fsIdleMs());
    clearTimeout(fs.idleTimer);
    if (!own && !fsIdleMs()) return; // Nunca: a barra fica
    fs.idleTimer = setTimeout(() => {
      if (fullscreenTile() !== tile) return;
      if (tile.querySelector('.img-menu')) {
        fsActivity(tile);
        return;
      }
      if (!tile.classList.contains('show-bar')) tile.classList.add('is-idle');
    }, fsIdleMs() || 2500);
  }

  function fsCancelBarHide() {
    clearTimeout(fs.barTimer);
    fs.barTimer = null;
  }

  function fsScheduleBarHide(tile, ms) {
    fsCancelBarHide();
    fs.barTimer = setTimeout(() => {
      fs.barTimer = null;
      fsHideBar(tile);
    }, ms);
  }

  function fsShowBar(tile, hideAfterMs) {
    tile.classList.add('show-bar');
    tile.classList.remove('is-idle');
    if (hideAfterMs) fsScheduleBarHide(tile, hideAfterMs);
    else fsCancelBarHide();
  }

  function fsHideBar(tile) {
    if (fullscreenTile() !== tile || mouseOver(tile.querySelector('.tile-bar'))) return;
    tile.classList.remove('show-bar');
  }

  document.addEventListener('fullscreenchange', () => {
    clearTimeout(fs.idleTimer);
    fsCancelBarHide();
    for (const node of gridInner.querySelectorAll('.tile')) node.classList.remove('show-bar', 'is-idle');
    const tile = fullscreenTile();
    if (!tile) return;
    // Mostra tudo por um instante ao entrar, pra deixar claro onde as coisas estão.
    fsShowBar(tile, fsIdleMs() && 2000);
    fsActivity(tile);
  });

  document.addEventListener('pointermove', (e) => {
    const tile = fullscreenTile();
    if (!tile) return;
    fsActivity(tile);
    if (e.pointerType === 'touch' || (!fsIdleMs() && !tile.classList.contains('is-controlling') && !tile.classList.contains('hud-hidden'))) return;
    const fromBottom = window.innerHeight - e.clientY;
    const barHeight = tile.querySelector('.tile-bar').offsetHeight;
    if (fromBottom <= FS_EDGE_PX && !offWindow(e)) {
      fsShowBar(tile);
    } else if ((fromBottom <= barHeight && !offWindow(e)) || heldBy(tile.querySelector('.tile-bar'))) {
      // Em cima da barra, ou arrastando o volume: continua aberta.
      if (tile.classList.contains('show-bar')) fsCancelBarHide();
    } else if (tile.classList.contains('show-bar') && !fs.barTimer) {
      fsScheduleBarHide(tile, FS_BAR_HIDE_MS);
    }
  });

  // O mouse saiu da janela (ex.: foi pra outro monitor) ou o foco foi pra outro
  // programa: esconde tudo que aparece por cima do vídeo. Sem isso, passar pela borda
  // de baixo a caminho do monitor de baixo abria a barra e ela ficava aberta, porque
  // a página não recebe mais o movimento do mouse.
  function hideOverlays() {
    const tile = fullscreenTile();
    if (tile && fsIdleMs()) {
      clearTimeout(fs.idleTimer);
      fsCancelBarHide();
      tile.classList.remove('show-bar');
      tile.classList.add('is-idle');
    }
    if (appEl.classList.contains('show-sidebar')) setSidebar(false);
    // Um botão clicado continua com foco e mantém os controles do quadro visíveis.
    // Menu de qualidade aberto fica de fora: tirar o foco fecharia o menu.
    const active = document.activeElement;
    if (active && active.tagName !== 'SELECT' && active.closest && active.closest('.tile-bar')) active.blur();
  }

  document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget) hideOverlays();
  });
  window.addEventListener('blur', hideOverlays);

  // No celular/tablet não tem mouse: um toque mostra a barra e os botões por um tempo.
  document.addEventListener('pointerdown', (e) => {
    const tile = fullscreenTile();
    if (!tile || e.pointerType !== 'touch') return;
    fsShowBar(tile, 4000);
    fsActivity(tile);
  });

  function toggleFullscreen(s) {
    if (document.fullscreenElement) {
      exitFullscreen();
    } else if (s.tile.requestFullscreen) {
      s.tile.requestFullscreen().catch(() => {});
    } else if (s.video?.webkitEnterFullscreen) {
      s.video.webkitEnterFullscreen();
    }
  }

  // ---------- estatísticas ----------

  function toggleStats(s) {
    if (s.statsOpen) {
      stopStats(s);
      return;
    }
    s.stats.hidden = false;
    s.statsOpen = true;
    const generation = s.statsGeneration = (s.statsGeneration || 0) + 1;
    s.btnStats.classList.add('active');
    s.lastBytes = null;
    s.lastObs = null;
    let busy = false;
    const tick = async () => {
      if (busy || document.hidden || !s.statsOpen || s.statsGeneration !== generation) return;
      busy = true;
      try {
        const text = await describeStats(s).catch(() => __('Estatísticas indisponíveis.'));
        if (document.hidden || !s.statsOpen || s.statsGeneration !== generation) return;
        s.stats.textContent = text;
      } finally { busy = false; }
    };
    s.statsTicker = window.createVisibleTicker({ document, interval: 1000,
      active: () => s.statsOpen && s.statsGeneration === generation, run: tick });
    tick();
  }

  function stopStats(s) {
    s.statsTicker?.close(); s.statsTicker = null;
    clearTimeout(s.statsTimer);
    s.statsTimer = null;
    s.statsOpen = false; s.statsGeneration = (s.statsGeneration || 0) + 1;
    s.stats.hidden = true;
    s.btnStats.classList.remove('active');
  }

  const measureStream = (s) => window.WssStreamProbe.record({ pc: s.pc, video: s.video, seconds: 30,
    info: { version: sidebarVersionEl.textContent, app: desktop?.version || null, stream: s.kind === 'obs' ? s.tile.dataset.source || 'obs' : 'p2p', direct: Boolean(s.obsDirect?.active), quality: s.quality || null, health: s.healthStats || null } });
  // Meio minuto desta transmissão medido de perto (stream-probe.js), num arquivo para analisar.
  async function saveProbe(s) {
    if (s.probing || !s.pc) return;
    s.probing = true;
    showToast(__('Medindo por 30 segundos. Deixe a transmissão visível.'));
    try {
      window.WssStreamProbe.save(await measureStream(s));
      showToast(__('Diagnóstico salvo.'));
    } catch { showToast(__('Não foi possível medir a transmissão. Tente de novo.')); } finally { s.probing = false; }
  }

  function describeStats(s) {
    if (s.statsDescription) return s.statsDescription;
    const pending = collectStatsDescription(s).finally(() => {
      if (s.statsDescription === pending) s.statsDescription = null;
    });
    s.statsDescription = pending; return pending;
  }
  async function collectStatsDescription(s) {
    const pc = s.pc;
    if (!pc) return __('Sem conexão.');
    const report = await peerStats.read(pc);
    if (s.pc !== pc) return __('A conexão mudou; aguardando novas estatísticas.');
    let video = null;
    let pair = null;
    report.forEach((r) => {
      if (r.type === 'inbound-rtp' && r.kind === 'video') video = r;
      if (r.type === 'transport' && r.selectedCandidatePairId) pair = report.get(r.selectedCandidatePairId);
    });
    if (!pair) {
      report.forEach((r) => {
        if (r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded'))) pair = r;
      });
    }
    const local = pair && report.get(pair.localCandidateId);
    const remote = pair && report.get(pair.remoteCandidateId);
    const route = window.WssNetworkHealth.route(local, remote).label;
    const lines = [
      __('Conexão: {connectionState}', { connectionState: CONNECTION_LABELS[pc.connectionState] || pc.connectionState }),
      __('Rota: {route}', { route }),
    ];
    if (video) {
      const codec = video.codecId && report.get(video.codecId);
      if (codec && codec.mimeType) lines.push(`Codec: ${codec.mimeType.replace(/^video\//, '')}`);
      if (video.frameWidth) lines.push(__('Resolução: {frameWidth}×{frameHeight}', { frameWidth: video.frameWidth, frameHeight: video.frameHeight }));
      if (video.framesPerSecond != null) lines.push(__('Quadros: {fps} fps', { fps: Math.round(video.framesPerSecond) }));
      if (video.framesDecoded != null) lines.push(__('Decodificados: {n}', { n: video.framesDecoded }));
      if (video.framesDropped != null) lines.push(__('Descartados (total): {framesDropped}', { framesDropped: video.framesDropped }));
      if (video.freezeCount != null) lines.push(__('Congelamentos: {n}', { n: video.freezeCount }));
      if (video.framesDecoded && video.totalDecodeTime != null) lines.push(__('Decodificação: {ms} ms/quadro', { ms: (video.totalDecodeTime * 1000 / video.framesDecoded).toFixed(1) }));
      if (s.lastBytes && video.bytesReceived >= s.lastBytes.bytes && video.timestamp > s.lastBytes.ts) {
        const kbps = ((video.bytesReceived - s.lastBytes.bytes) * 8) / (video.timestamp - s.lastBytes.ts);
        lines.push(__('Taxa: {rate} Mbps', { rate: WssI18n.number(kbps / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }));
      }
      s.lastBytes = { bytes: video.bytesReceived, ts: video.timestamp };
    }
    s.videoSampler ||= Video.createMetrics('inbound');
    s.videoMetrics = s.videoSampler.sample(report);
    if (s.videoMetrics) lines.push(...videoMetricLines(s.videoMetrics, false));
    const codecKey = s.videoMetrics?.codec?.split('/')[1]?.toLowerCase();
    const decodeCapability = s.decoderCapabilities?.[codecKey];
    if (decodeCapability) lines.push(__('Capacidade estimada de decodificação eficiente: {value} (não comprova o decoder em uso)', { value: decodeCapability.powerEfficient === true ? __('sim') : decodeCapability.powerEfficient === false ? __('não') : __('não informada') }));
    if (pair && pair.currentRoundTripTime != null) {
      lines.push(__('RTT da conexão de mídia: {round} ms (não mede atraso da imagem)', { round: Math.round(pair.currentRoundTripTime * 1000) }));
    }
    const controls = controlTransport.snapshot().find(c => c.role === 'guest' && c.stream === s.id);
    if (controls) {
      lines.push(controls.transport === 'webrtc' ? __('Comandos: WebRTC') : __('Comandos: pelo servidor'));
      if (controls.transport === 'webrtc') {
        if (controls.routeLabel) lines.push(__('Rota dos comandos: {routeLabel}', { routeLabel: controls.routeLabel }));
        if (controls.commandLatency) {
          const p = controls.commandLatency;
          lines.push(__('RTT do DataChannel: p50 {toFixed} / p95 {toFixed2} / p99 {toFixed3} ms ({count} amostras; sem execução nativa)', { toFixed: p.p50.toFixed(1), toFixed2: p.p95.toFixed(1), toFixed3: p.p99.toFixed(1), count: p.count }));
        }
        if (controls.commandProbeTimeouts) lines.push(__('Diagnósticos de comandos sem resposta em 5 s: {commandProbeTimeouts}', { commandProbeTimeouts: controls.commandProbeTimeouts }));
      } else if (controls.reason) lines.push(controls.reason);
    }
    if (s.kind === 'obs') lines.push(s.obsDirect?.active?__('OBS → jogador: conexão direta'):__('OBS → espectador: via servidor'),...(await describeObsSource(s)));
    if (s.pc !== pc) return __('A conexão mudou; aguardando novas estatísticas.');
    return lines.join('\n');
  }

  function videoMetricLines(metrics, outbound) {
    const lines = [];
    const name = outbound ? __('Encoder') : __('Decoder');
    if (metrics.codec) lines.push(`Codec: ${metrics.codec.replace(/^video\//, '')}`);
    lines.push(`${name}: ${metrics.implementation || __('implementação não informada')}`);
    lines.push(__('Aceleração por hardware: {value}', { value: metrics.powerEfficient === true ? __('indicada pelo navegador') : metrics.powerEfficient === false ? __('não indicada pelo navegador') : __('não informada') }));
    if (metrics.width && metrics.height) lines.push(metrics.fps != null ? __('Vídeo: {width}×{height} · {fps} FPS', { width: metrics.width, height: metrics.height, fps: metrics.fps.toFixed(1) }) : __('Vídeo: {width}×{height}', { width: metrics.width, height: metrics.height }));
    if (outbound && metrics.sourceFps != null) lines.push(__('Entrada no encoder: {toFixed} FPS', { toFixed: metrics.sourceFps.toFixed(1) }));
    if (metrics.bitrate != null) lines.push(`${outbound ? __('Enviando') : __('Recebendo')}: ${(metrics.bitrate / 1e6).toFixed(2)} Mbps`);
    const values = outbound ? [[__('Codificação'), metrics.encodeMs], [__('Fila de envio por pacote'), metrics.sendQueueMs]]
      : [[__('Decodificação'), metrics.decodeMs], [__('Jitter buffer por quadro'), metrics.jitterBufferMs], [__('Alvo informado pelo navegador'), metrics.jitterTargetMs],
        [__('Mínimo estimado pela rede'), metrics.jitterMinimumMs], [__('Processamento de recepção'), metrics.processingMs]];
    for (const [label, value] of values) if (value != null) lines.push(__('{label}: {ms} ms (intervalo recente)', { label, ms: value.toFixed(2) }));
    if (!outbound) {
      if (metrics.framesDropped != null) lines.push(__('Quadros descartados: {framesDropped} (intervalo recente)', { framesDropped: metrics.framesDropped }));
      if (metrics.freezes != null) lines.push(__('Congelamentos registrados: {freezes} (intervalo recente)', { freezes: metrics.freezes }));
      if (metrics.freezeMs != null) lines.push(__('Tempo em congelamentos registrados: {seconds} s (intervalo recente)', { seconds: (metrics.freezeMs / 1000).toFixed(2) }));
    }
    if (metrics.qualityLimitation) lines.push(__('Limitação informada: {qualityLimitation}', { qualityLimitation: metrics.qualityLimitation }));
    return lines;
  }

  // Trecho do OBS até o servidor. Pacote perdido ali vira imagem "derretida" pra todo
  // mundo até o próximo quadro-chave do OBS, e não aparece nas estatísticas acima.
  async function describeObsSource(s) {
    let st;
    try {
      const res = await fetch(`/mtx/${encodeURIComponent(s.stream)}/stats`, { cache: 'no-store', headers: authHeaders() });
      if (!res.ok) return [];
      st = await res.json();
    } catch {
      return [];
    }
    const now = performance.now();
    const prev = s.lastObs;
    s.lastObs = { ...st, at: now };
    const lines = ['', __('Do OBS até o servidor:')];
    const total = st.packets + st.lost;
    const pct = total ? (st.lost * 100) / total : 0;
    let lost = __('{total} no total ({percent}%)', { total: WssI18n.number(st.lost), percent: WssI18n.number(pct, { maximumFractionDigits: 2 }) });
    if (prev && st.lost >= prev.lost) lost = __('{now} agora, {total}', { now: st.lost - prev.lost, total: lost });
    lines.push(__('Perdas: {n}', { n: lost }));
    // O MediaMTX conta cada pedaço de vídeo que teve de jogar fora (o resto de um quadro
    // que perdeu um pacote), não quadros inteiros.
    if (prev && st.framesInError >= prev.framesInError) {
      lines.push(__('Descartados: {framesInError} agora, {framesInError2} no total', { framesInError: st.framesInError - prev.framesInError, framesInError2: st.framesInError }));
    } else {
      lines.push(__('Descartados: {framesInError} no total', { framesInError: st.framesInError }));
    }
    if (prev && st.bytes >= prev.bytes && now > prev.at) {
      const mbps = ((st.bytes - prev.bytes) * 8) / ((now - prev.at) * 1000);
      lines.push(__('Chegando: {toFixed} Mbps', { toFixed: mbps.toFixed(1) }));
    }
    return lines;
  }

  // ---------- tempo ao vivo ----------

  function formatUptime(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const pad = (n) => String(n).padStart(2, '0');
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return h ? `${h}:${pad(m)}:${pad(total % 60)}` : `${m}:${pad(total % 60)}`;
  }

  function renderUptimes() {
    uptimeTicker?.sync();
    if (document.hidden) return;
    const now = Date.now();
    if (selfTile && shareStartedAt) selfTile.uptime.textContent = formatUptime(now - shareStartedAt);
    for (const s of streams.values()) {
      if (!s.tile.hidden) s.uptime.textContent = formatUptime(now + serverOffset - s.since);
    }
  }

  uptimeTicker = createVisibleTicker({ document, interval: 1000, run: renderUptimes, active: () => {
    if (selfTile && shareStartedAt) return true;
    for (const s of streams.values()) if (!s.tile.hidden) return true;
    return false;
  } });

  // ---------- reações, "olha aqui", print e picture-in-picture ----------

  // Onde dá para marcar: as transmissões, o YouTube (yt:<id>) e o Jellyfin juntos (jf:<id>), que
  // entram com o que as marcações usam de uma transmissão (addYoutubeMarks).
  const ytMarks = new Map();
  const markTile = (id) => streams.get(id) || ytMarks.get(id) || null;
  const markTiles = () => [...streams.values(), ...ytMarks.values()];
  function addYoutubeMarks(v) {
    const id = v.key;
    const s = { id, name: `${id.slice(0, 2)}:${v.state.ownerName}`, youtube: true, over: false, tile: v.tile, media: v.media, fx: v.fx,
      get watching() { return !v.tile.hidden && Boolean(v.state.video); },
      // O player é um iframe: a imagem fica no meio dele, no formato que o servidor descobriu.
      video: v.video || { get videoWidth() { return (v.state.video?.ratio || 16 / 9) * 1000; }, videoHeight: 1000, getBoundingClientRect: () => v.frame.getBoundingClientRect() } };
    s.btnReact = iconButton('smile', __('Reagir'));
    s.btnReact.classList.add('react-btn');
    s.btnReact.addEventListener('click', () => toggleReactions(s));
    v.actions.append(s.btnReact);
    s.reactPop = el('div', 'react-pop motion-pop');
    s.reactPop.hidden = true;
    s.reactPop.replaceChildren(...reactChoices(s));
    v.tile.append(s.reactPop);
    ytMarks.set(id, s);
    enableMarkup(s, () => (s.watching ? id : null), () => { v.markedAt = performance.now(); });
    enableCursorShare(s);
  }
  function removeYoutubeMarks(v) {
    const s = ytMarks.get(v.key);
    if (!s) return;
    ytMarks.delete(s.id);
    s.cursorShare.close();
    clearPeerCursors((key) => key.startsWith(`${s.id}|`));
  }

  let lastReactionAt = 0;

  function sendReaction(streamId, emoji) {
    const now = Date.now();
    if (!me || now - lastReactionAt < 120) return;
    lastReactionAt = now;
    socket.emit('react', { stream: streamId, emoji });
  }

  function toggleReactions(s) {
    const open = s.reactPop.hidden;
    closeReactions();
    s.reactPop.hidden = !open;
    s.btnReact.classList.toggle('active', open);
  }

  function closeReactions() {
    for (const s of markTiles()) {
      s.reactPop.hidden = true;
      s.btnReact.classList.remove('active');
    }
  }

  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest || e.target.closest('.react-pop, .react-btn')) return;
    closeReactions();
  });

  // Quadro onde aparecem as reações e marcações de uma transmissão: o seu (se for a
  // sua) ou o de quem você está assistindo.
  function fxTarget(streamId) {
    if (me && streamId === me.id) return selfTile;
    const s = markTile(streamId);
    return s && s.watching && !s.tile.hidden ? s : null;
  }

  socket.on('react', ({ stream, emoji, name }) => {
    if (!WssEmoji.clean(emoji)) return;
    const tone = toneOf(name);
    toDesktopOverlay(stream, { type: 'react', emoji, name, hue: tone.hue, color: markFill(tone) });
    const target = fxTarget(stream);
    if (!target) return;
    const { fx } = target;
    const old = fx.querySelectorAll('.fx-reaction');
    for (let i = 0; i <= old.length - 30; i += 1) old[i].remove();
    const item = el('span', 'fx-reaction');
    item.append(el('span', 'fx-emoji', emoji), el('span', 'fx-who', name));
    item.style.left = `${10 + Math.random() * 80}%`;
    item.style.setProperty('--drift', `${Math.round(Math.random() * 80 - 40)}px`);
    item.style.setProperty('--tilt', `${Math.round(Math.random() * 30 - 15)}deg`);
    item.addEventListener('animationend', () => item.remove());
    fx.append(item);
  });

  // Área da imagem dentro do elemento (o vídeo fica centralizado, com faixas pretas).
  function contentBox(video, width, height) {
    const vw = video.videoWidth || 16;
    const vh = video.videoHeight || 9;
    const scale = Math.min(width / vw, height / vh);
    return { left: (width - vw * scale) / 2, top: (height - vh * scale) / 2, width: vw * scale, height: vh * scale };
  }

  // ---------- cenas da transmissão (estilo OBS) ----------
  // A cena no ar de cada pessoa que transmite vem do servidor e fica por cima do vídeo dela
  // (presa ao quadro, crescendo junto). Quem transmite e os moderadores dela editam pelo botão
  // Cena (no topo e em cada transmissão).
  const SceneModel = window.WssSceneModel;
  const liveScenes = new Map(); // id de quem transmite -> { scene, layers }
  let sceneAccess = new Set(); // quem da sala me pôs de moderador
  let scenesOn = false; // o servidor tem cenas
  let sceneTopOn = false; // Cena no menu da setinha do Compartilhar tela
  // De quem é a transmissão (a câmera do app fica sem cena: é outra imagem).
  function sceneOwnerOf(target) {
    if (target === selfTile) return me ? me.id : null;
    const user = users.get(target.id);
    if (!user) return null;
    if (user.kind === 'obs') return user.source === 'camera' ? null : user.ownerId || null;
    return user.id;
  }
  function applyScene(target) {
    if (!target || !window.WssScene) return;
    const owner = sceneOwnerOf(target);
    const live = owner ? liveScenes.get(owner) : null;
    if (!live || !live.layers.length) {
      if (target.sceneView) target.sceneView.set([], null);
    } else {
      if (!target.sceneView) {
        target.sceneView = window.WssScene.mount(target.media, target.video, {
          since: () => users.get(owner)?.since || 0, offset: () => serverOffset, chat: sceneChat,
        });
      }
      target.sceneView.set(live.layers, live.scene);
    }
    renderSceneButton(target);
  }
  function applyScenes() {
    for (const s of streams.values()) applyScene(s);
    if (selfTile) applyScene(selfTile);
    renderSceneTop();
  }
  // As mensagens da sala para a camada Chat (as últimas, com a cor do nome).
  function sceneChat() {
    return mobileChat.slice(-12).filter((m) => m && typeof m.text === 'string' && m.text).map((m) => ({
      id: m.id, name: m.name, text: m.text, at: m.at || 0, color: nameFill(toneOf(m.name, m), '75% 72%'),
    }));
  }
  function sceneChatChanged() {
    for (const s of streams.values()) s.sceneView?.chat();
    selfTile?.sceneView?.chat();
    window.WssSceneEditor?.chat();
    sceneWindowOpen()?.WssSceneEditor?.chat();
  }
  const canEditScene = (owner) => Boolean(scenesOn && me && owner && (owner === me.id || sceneAccess.has(owner)));
  // O botão Cena em cada transmissão que você pode editar.
  function renderSceneButton(target) {
    const owner = sceneOwnerOf(target);
    const can = canEditScene(owner);
    // Fica no menu do quadro ("Editar a cena").
    if (!target.sceneBtn && can) {
      target.sceneBtn = iconButton('layers', __('Editar a cena'));
      target.sceneBtn.addEventListener('click', () => openSceneEditor(sceneOwnerOf(target)));
    }
    if (target.sceneBtn) target.sceneBtn.hidden = !can;
  }
  function renderSceneTop() {
    sceneTopOn = Boolean(scenesOn && me && window.WssSceneEditor);
  }
  // O editor abre numa janela própria (scene-editor.html), com o quadro grande e uma margem em
  // volta. A janela usa a conexão e o vídeo daqui (window.wssSceneHost). Sem pop-up (bloqueado
  // ou tela de toque), abre por cima da sala.
  let sceneWin = null;
  let sceneWinOpts = null;
  window.wssSceneHost = Object.freeze({ options: () => sceneWinOpts, me: () => me?.name || null });
  const sceneWindowOpen = () => (sceneWin && !sceneWin.closed ? sceneWin : null);
  function closeSceneEditors() {
    window.WssSceneEditor?.close();
    const win = sceneWindowOpen();
    sceneWin = null;
    sceneWinOpts = null;
    if (win) win.close();
  }
  window.addEventListener('pagehide', () => { const win = sceneWindowOpen(); if (win) win.close(); });
  function sceneWindowFeatures() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('wss-scene-window') || 'null'); } catch { /* sem armazenamento */ }
    const sw = screen.availWidth || 1600;
    const sh = screen.availHeight || 900;
    const ok = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
    const w = saved && ok(saved.w, 900, sw + 40) ? saved.w : Math.round(Math.min(1680, sw * 0.92));
    const h = saved && ok(saved.h, 560, sh + 40) ? saved.h : Math.round(Math.min(1020, sh * 0.92));
    const left = saved && Number.isFinite(saved.x) ? saved.x : Math.round((screen.availLeft || 0) + (sw - w) / 2);
    const top = saved && Number.isFinite(saved.y) ? saved.y : Math.round((screen.availTop || 0) + (sh - h) / 2);
    return `popup,width=${w},height=${h},left=${left},top=${top}`;
  }
  function openSceneEditor(ownerId = null) {
    if (!window.WssSceneEditor || !me) return;
    const owner = ownerId && ownerId !== me.id ? ownerId : null;
    const ownerKey = owner || me.id;
    // O fundo do quadro: a transmissão dessa pessoa, se você está assistindo (a de agora:
    // ela pode começar ou voltar com o editor aberto).
    const target = () => [...streams.values()].find((s) => sceneOwnerOf(s) === ownerKey && s.video.srcObject)
      || (!owner && selfTile && selfTile.video.srcObject ? selfTile : null);
    const opts = {
      socket, owner, offset: () => serverOffset,
      since: () => users.get(ownerKey)?.since || 0,
      video: () => target()?.video || null,
      people: () => [...users.values()].filter((u) => u.kind !== 'obs').map((u) => ({ id: u.id, name: u.name, self: u.id === me.id, ...(u.bot ? { bot: true } : {}) })),
      upload: (file) => sendImageAsset('scene', file),
      chat: sceneChat,
      toast: (text) => showToast(text),
    };
    const open = sceneWindowOpen();
    if (open) {
      const same = sceneWinOpts && sceneWinOpts.owner === owner;
      sceneWinOpts = opts;
      if (!same && open.wssSceneReopen) open.wssSceneReopen();
      open.focus();
      window.wssDesktop?.showAppWindow?.('scene'); // minimizada, o foco sozinho não traz de volta
      return;
    }
    if (window.WssSceneEditor.isOpen() || matchMedia('(hover: none) and (pointer: coarse)').matches) {
      window.WssSceneEditor.open(opts);
      return;
    }
    sceneWinOpts = opts;
    sceneWin = window.open('/scene-editor.html', 'wss-scenes', sceneWindowFeatures());
    if (!sceneWin) { sceneWinOpts = null; window.WssSceneEditor.open(opts); }
  }
  // A Cena do menu da setinha: a sua; sendo moderador de alguém, escolhe de quem.
  function sceneMenuItem() {
    const owners = [...sceneAccess].map((id) => users.get(id)).filter(Boolean);
    if (!owners.length) return { label: __('Cena'), iconEl: icon('layers'), run: () => openSceneEditor(null) };
    return { label: __('Cena'), iconEl: icon('layers'), sub: () => [
      { label: __('Sua cena'), run: () => openSceneEditor(null) },
      ...owners.map((u) => ({ label: __('Cena de {name}', { name: u.name }), run: () => openSceneEditor(u.id) })),
    ] };
  }
  socket.on('scene:live', (msg) => {
    if (!me || !msg || typeof msg.owner !== 'string' || !SceneModel) return;
    const layers = Array.isArray(msg.layers) ? msg.layers.map(SceneModel.cleanLayer).filter(Boolean) : [];
    if (layers.length) liveScenes.set(msg.owner, { scene: msg.scene || null, layers });
    else liveScenes.delete(msg.owner);
    applyScenes();
  });
  socket.on('scene:access', (msg) => {
    sceneAccess = new Set(Array.isArray(msg && msg.owners) ? msg.owners.filter((id) => typeof id === 'string') : []);
    applyScenes();
  });
  function resetScenes() {
    liveScenes.clear();
    sceneAccess = new Set();
    closeSceneEditors();
  }

  // Ponto da imagem (de 0 a 1) debaixo do ponteiro; null nas faixas pretas. Com clamp,
  // o ponto mais perto dentro da imagem (pra um traço que passa da borda).
  function videoPoint(video, clientX, clientY, clamp = false) {
    const r = video.getBoundingClientRect();
    const box = contentBox(video, r.width, r.height);
    let x = (clientX - r.left - box.left) / box.width;
    let y = (clientY - r.top - box.top) / box.height;
    if (clamp) {
      x = Math.min(1, Math.max(0, x));
      y = Math.min(1, Math.max(0, y));
    }
    return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
  }

  // ---------- desenho ao vivo ----------

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const STROKE_MAX = 1200; // números por traço ([x, y, x, y...]: 600 pontos)
  let strokeCounter = 0;
  let altGesture = false;

  // Traço suave: curvas que passam pelo meio entre os pontos.
  function strokePath(pts) {
    const f = (v) => v.toFixed(4);
    if (pts.length < 2) return '';
    const start = `M${f(pts[0])} ${f(pts[1])}`;
    if (pts.length === 2) return `${start}L${f(pts[0])} ${f(pts[1])}`;
    let d = start;
    for (let i = 2; i < pts.length - 2; i += 2) {
      d += `Q${f(pts[i])} ${f(pts[i + 1])} ${f((pts[i] + pts[i + 2]) / 2)} ${f((pts[i + 1] + pts[i + 3]) / 2)}`;
    }
    return `${d}L${f(pts[pts.length - 2])} ${f(pts[pts.length - 1])}`;
  }

  // O desenho fica em cima só da imagem (sem as faixas pretas), em coordenadas de 0 a 1:
  // acompanha o quadro se ele mudar de tamanho.
  // A cor de um traço: a que veio com ele (#rrggbb, ou o tom: -1 é branco) ou a da pessoa.
  function strokeColor(name, hue, color) {
    if (HEX_COLOR.test(color || '')) return color;
    if (hue === -1) return '#ffffff';
    return Number.isInteger(hue) ? hslToHex(hue, 95, 64) : markFill(toneOf(name));
  }

  // style: o estilo de quem desenha (o pincel e a espessura, do js/fx.js).
  // arrow: com ponta de flecha (Alt + Shift + arrastar).
  function createStrokeView(target, color, style, arrow = false) {
    const { fx, video } = target;
    const width = fx.clientWidth || 1;
    const height = fx.clientHeight || 1;
    const box = contentBox(video, width, height);
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'fx-draw');
    svg.setAttribute('viewBox', '0 0 1 1');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.style.left = `${(box.left / width) * 100}%`;
    svg.style.top = `${(box.top / height) * 100}%`;
    svg.style.width = `${(box.width / width) * 100}%`;
    svg.style.height = `${(box.height / height) * 100}%`;
    svg.style.setProperty('--ping', color);
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(path);
    fx.append(svg);
    return { svg, path, points: [], expire: null, arrow, brush: Fx.brush(svg, path, style, color, strokePath, { arrow }) };
  }

  function drawStroke(view) {
    view.brush.update(view.points);
  }

  // Terminado, o traço fica uns segundos na tela e some devagar.
  function finishStroke(view) {
    clearTimeout(view.expire);
    view.svg.classList.add('fading');
    view.svg.addEventListener('animationend', () => view.svg.remove());
  }

  // alt: desenhando com o Alt apertado (mouse): o traço fica até soltar o Alt. arrow: com
  // o Shift também, o traço termina numa flecha.
  function startStroke(target, streamId, clientX, clientY, alt = false, arrow = false) {
    const stroke = {
      id: (++strokeCounter).toString(36),
      stream: streamId,
      alt,
      arrow,
      target,
      pending: [],
      timer: null,
      view: createStrokeView(target, markFill(toneOf(me.name)), myFull, arrow),
    };
    addStrokePoint(stroke, clientX, clientY);
    return stroke;
  }

  function setStrokeArrow(stroke) {
    if (stroke.arrow) return;
    stroke.arrow = true;
    stroke.view.arrow = true;
    stroke.view.brush.setArrow(true);
    if (!stroke.timer) stroke.timer = setTimeout(() => flushStroke(stroke), 40); // avisa os outros
  }

  function addStrokePoint(stroke, clientX, clientY) {
    const { points } = stroke.view;
    if (points.length >= STROKE_MAX) return;
    const p = videoPoint(stroke.target.video, clientX, clientY, true);
    const x = Math.round(p.x * 10000) / 10000;
    const y = Math.round(p.y * 10000) / 10000;
    const n = points.length;
    if (n && Math.hypot(x - points[n - 2], y - points[n - 1]) < 0.002) return;
    points.push(x, y);
    stroke.pending.push(x, y);
    drawStroke(stroke.view);
    // Vai saindo em pedaços enquanto a pessoa desenha (uns 25 por segundo).
    if (!stroke.timer) stroke.timer = setTimeout(() => flushStroke(stroke), 40);
  }

  function flushStroke(stroke, end = false) {
    clearTimeout(stroke.timer);
    stroke.timer = null;
    const message = (points, last) => ({ stream: stroke.stream, id: stroke.id, points, end: last, ...(stroke.alt ? { hold: 'alt' } : {}), ...(stroke.arrow ? { arrow: true } : {}) });
    flushStyle();
    while (stroke.pending.length > 128) socket.emit('draw', message(stroke.pending.splice(0, 128), false));
    if (stroke.pending.length || end) socket.emit('draw', message(stroke.pending.splice(0), end));
  }

  // Os seus traços com o Alt ainda apertado: ficam (aqui e pros outros) até você soltar.
  const myAltStrokes = [];

  // keep: ainda segurando o Alt. Senão o traço some como sempre (e, se era um traço com
  // Alt, avisa que o Alt foi solto: os anteriores somem junto).
  function endStroke(stroke, keep = false) {
    flushStroke(stroke, true);
    if (keep && stroke.alt) {
      myAltStrokes.push(stroke.view);
      return;
    }
    finishStroke(stroke.view);
    if (stroke.alt) releaseMyAltStrokes(true);
  }

  // Soltou o Alt (ou a janela perdeu o foco): os traços somem, do mesmo jeito de sempre.
  function releaseMyAltStrokes(force = false) {
    if (!myAltStrokes.length && !force) return;
    for (const view of myAltStrokes.splice(0)) finishStroke(view);
    if (me) socket.emit('draw:release');
  }

  const remoteStrokes = new Map(); // "transmissão|nome|id" -> traço sendo desenhado
  // Traços de quem transmite rabiscando a própria tela pelo app: ficam até ela desfazer,
  // limpar ou sair do modo desenho. "transmissão|nome" -> Map(id -> traço)
  const heldStrokes = new Map();

  // local: o seu próprio rabisco (do modo desenho do app), mostrado no seu quadro.
  function handleDraw({ stream, id, points, end, name, hold, hue, color: sent, arrow }, local = false) {
    const color = strokeColor(name, hue, sent);
    // hue: pro app de antes da cor livre (ele só entende o tom).
    const oldHue = Number.isInteger(hue) ? hue : HEX_COLOR.test(sent || '') ? hexHue(sent) : nameHue(name);
    if (!local) toDesktopOverlay(stream, { type: 'draw', key: `${name}|${id}`, points, end: Boolean(end), hue: oldHue, color, name, hold: hold === 'alt' ? 'alt' : undefined, style: overlayStyle(name), arrow: arrow === true });
    const target = fxTarget(stream);
    if (!target || !Array.isArray(points)) return;
    const key = `${stream}|${name}|${id}`;
    let view = remoteStrokes.get(key);
    if (!view) {
      if (!points.length) return;
      view = createStrokeView(target, color, styleOf(name), arrow === true);
      remoteStrokes.set(key, view);
    } else if (arrow === true && !view.arrow) {
      view.arrow = true; // o Shift veio no meio do traço
      view.brush.setArrow(true);
    }
    view.points.push(...points);
    drawStroke(view);
    clearTimeout(view.expire);
    const done = () => {
      remoteStrokes.delete(key);
      if (hold === 'alt') {
        keepAltStroke(name, view);
        return;
      }
      if (!hold) {
        finishStroke(view);
        return;
      }
      const owner = `${stream}|${name}`;
      if (!heldStrokes.has(owner)) heldStrokes.set(owner, new Map());
      heldStrokes.get(owner).set(id, view);
    };
    if (end) done();
    else view.expire = setTimeout(done, hold === true ? 60000 : 5000); // quem desenhava caiu no meio do traço
  }

  // Traços de quem assiste com o Alt ainda apertado: ficam até a pessoa soltar o Alt
  // (draw:release) ou sair da sala. Se o aviso não vier, somem sozinhos em 2 minutos.
  const altStrokes = new Map(); // nick -> { views, timer }

  function keepAltStroke(name, view) {
    let held = altStrokes.get(name);
    if (!held) {
      held = { views: [], timer: null };
      altStrokes.set(name, held);
    }
    held.views.push(view);
    clearTimeout(held.timer);
    held.timer = setTimeout(() => releaseAltStrokes(name), 120000);
  }

  function releaseAltStrokes(name) {
    const held = altStrokes.get(name);
    if (held) {
      altStrokes.delete(name);
      clearTimeout(held.timer);
      for (const view of held.views) finishStroke(view);
    }
    // Na sua tela de verdade (app), os traços dessa pessoa também somem.
    if (desktop && me && (desktopOverlay || obsOverlay)) desktop.overlay({ type: 'draw-release', name });
  }

  function undoStroke(stream, name, id) {
    const key = `${stream}|${name}|${id}`;
    const held = heldStrokes.get(`${stream}|${name}`);
    const view = (held && held.get(id)) || remoteStrokes.get(key);
    if (held) held.delete(id);
    remoteStrokes.delete(key);
    if (!view) return;
    clearTimeout(view.expire);
    view.svg.remove();
  }

  function clearHeld(stream, name) {
    const owner = `${stream}|${name}`;
    const held = heldStrokes.get(owner);
    heldStrokes.delete(owner);
    if (!held) return;
    // Limpar ou sair do modo desenho: os rabiscos somem logo.
    for (const view of held.values()) {
      clearTimeout(view.expire);
      view.svg.classList.add('clearing');
      view.svg.addEventListener('animationend', () => view.svg.remove());
    }
  }

  socket.on('draw', (msg) => handleDraw(msg || {}));
  socket.on('draw:undo', ({ stream, id, name }) => undoStroke(stream, name, id));
  socket.on('draw:clear', ({ stream, name }) => clearHeld(stream, name));
  socket.on('draw:release', (msg) => {
    if (msg && typeof msg.name === 'string') releaseAltStrokes(msg.name);
  });

  // Alt + clique aponta e Alt + arrastar desenha, ao vivo, pra todo mundo que está vendo
  // a transmissão (inclusive quem transmite, que também pode marcar a própria tela). No
  // celular: tocar e segurar aponta; segurar e arrastar desenha.
  // onMark: a cada marca (no YouTube, o clique que vem junto não pausa).
  function enableMarkup(target, streamId, onMark = () => {}) {
    const { media, video } = target;
    let gesture = null;
    const outside = (node) => node.closest('.tile-bar, .tile-stats, .jf-library, .yt-queue, .yt-progress, .yt-empty, .yt-blocked');
    const ping = (clientX, clientY) => {
      const point = videoPoint(video, clientX, clientY);
      const id = streamId();
      if (point && id && me) {
        flushStyle(); // o estilo novo chega antes do ping
        socket.emit('ping', { stream: id, x: point.x, y: point.y });
      }
    };
    // altKey: o Alt ainda está apertado quando o traço acaba (aí ele fica até soltar).
    const finish = (g, cancelled, altKey = false) => {
      clearTimeout(g.timer);
      if (gesture === g) gesture = null;
      if (g.armed) onMark();
      if (g.stroke) endStroke(g.stroke, altKey);
      else if (g.armed && !cancelled) ping(g.x, g.y);
    };
    media.addEventListener('pointerdown', (e) => {
      if (!me || outside(e.target)) return;
      if (controlling && controlling === streamId()) return; // controlando: o clique vai pro PC de lá
      if (gesture) finish(gesture, true);
      const g = { id: e.pointerId, touch: e.pointerType === 'touch', x: e.clientX, y: e.clientY, armed: false, stroke: null, timer: null, arrow: e.shiftKey };
      if (g.touch) {
        g.timer = setTimeout(() => {
          g.armed = true;
          if (navigator.vibrate) navigator.vibrate(15);
        }, 450);
      } else {
        if (!e.altKey || e.button !== 0) return;
        e.preventDefault();
        g.armed = true;
        altGesture = true;
        try { media.setPointerCapture(e.pointerId); } catch {}
      }
      gesture = g;
    });
    media.addEventListener('pointermove', (e) => {
      const g = gesture;
      if (!g || e.pointerId !== g.id) return;
      const dist = Math.hypot(e.clientX - g.x, e.clientY - g.y);
      if (!g.armed) {
        if (dist > 12) finish(g, true); // o dedo andou antes de segurar: é rolagem
        return;
      }
      if (e.shiftKey && !g.arrow) {
        // Apertou o Shift no meio: o traço vira flecha.
        g.arrow = true;
        if (g.stroke) setStrokeArrow(g.stroke);
      }
      if (!g.stroke) {
        const id = streamId();
        if (dist < 6 || !id) return;
        g.stroke = startStroke(target, id, g.x, g.y, !g.touch, g.arrow);
      }
      const coalesced = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      for (const ev of coalesced.length ? coalesced : [e]) addStrokePoint(g.stroke, ev.clientX, ev.clientY);
    });
    media.addEventListener('pointerup', (e) => {
      if (gesture && e.pointerId === gesture.id) finish(gesture, false, e.altKey);
    });
    media.addEventListener('pointercancel', (e) => {
      if (gesture && e.pointerId === gesture.id) finish(gesture, true, e.altKey);
    });
    // Segurando o dedo pra desenhar, a tela não rola nem abre o menu do navegador.
    media.addEventListener('touchmove', (e) => {
      if (gesture && gesture.armed) e.preventDefault();
    }, { passive: false });
    media.addEventListener('contextmenu', (e) => {
      if (gesture && gesture.touch) e.preventDefault();
    });
  }

  // Com o Alt apertado, o cursor vira uma mira em cima dos vídeos. Soltou: os rabiscos
  // feitos com ele somem.
  const setAltDown = (on) => {
    document.body.classList.toggle('alt-down', on);
    if (!on) releaseMyAltStrokes();
  };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Alt') setAltDown(true);
  });
  window.addEventListener('keyup', (e) => {
    if (e.key !== 'Alt') return;
    setAltDown(false);
    // Soltar o Alt depois de apontar/desenhar não abre o menu do navegador (Windows).
    if (altGesture) e.preventDefault();
    altGesture = false;
  });
  window.addEventListener('blur', () => setAltDown(false));

  socket.on('ping', ({ stream, x, y, name }) => {
    // O seu próprio clique no seu quadro não precisa aparecer na sua tela de verdade.
    const tone = toneOf(name);
    const style = styleOf(name);
    if (me && name !== me.name) toDesktopOverlay(stream, { type: 'ping', x, y, name, hue: tone.hue, color: markFill(tone), style: absoluteStyle(style) });
    const target = fxTarget(stream);
    if (!target) return;
    const { fx, video } = target;
    const width = fx.clientWidth;
    const height = fx.clientHeight;
    if (!width || !height) return;
    const box = contentBox(video, width, height);
    const left = `${((box.left + x * box.width) / width) * 100}%`;
    const top = `${((box.top + y * box.height) / height) * 100}%`;
    // O estilo de ping e o som que a pessoa escolheu (o clássico é este daqui).
    if (style.pingSound === 'classic') sounds.play('ping');
    else if (sounds.enabled) Fx.playPing(style.pingSound);
    if (Fx.ping(fx, left, top, style, markFill(tone), name, x > 0.75)) return;
    const mark = el('span', 'fx-ping');
    mark.style.left = left;
    mark.style.top = top;
    mark.style.setProperty('--ping', markFill(tone));
    // Sem o nome (atrapalhava): a cor (e a foto no mouse) já dizem quem foi.
    mark.append(el('span', 'fx-ping-ring'), el('span', 'fx-ping-ring'), el('span', 'fx-ping-dot'));
    mark.addEventListener('animationend', (e) => {
      if (e.target === mark) mark.remove();
    });
    fx.append(mark);
  });


  // Miniatura para a Galeria: o quadro de agora (de um vídeo ou canvas), até 480 px, em JPEG.
  function frameThumb(source) {
    const w = source?.videoWidth || source?.width || 0;
    const h = source?.videoHeight || source?.height || 0;
    if (!w || !h || (source.readyState !== undefined && source.readyState < 2)) return Promise.resolve(null);
    const scale = Math.min(1, 480 / w);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    try { c.getContext('2d').drawImage(source, 0, 0, c.width, c.height); } catch { return Promise.resolve(null); }
    return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.8));
  }
  // Print do quadro atual na resolução de verdade da transmissão, baixado como PNG. Com uma
  // cena no ar, ela vai por cima, como aparece na sala.
  // copy: o print vai para a área de transferência (para colar no Discord, por exemplo), sem arquivo.
  // O quadro de agora, no tamanho original, com a cena da transmissão por cima.
  async function frameOf(s, { taken = () => {} } = {}) {
    const { video } = s;
    if (!video.videoWidth) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0);
    taken();
    const owner = sceneOwnerOf(s);
    const live = owner && scenesOn ? liveScenes.get(owner) : null;
    if (live?.layers?.length && window.WssScene?.snapshot) {
      const scene = await window.WssScene.snapshot(live.layers, { width: canvas.width, height: canvas.height,
        since: () => users.get(owner)?.since || 0, offset: () => serverOffset, chat: sceneChat }).catch(() => null);
      if (scene) ctx.drawImage(scene, 0, 0, canvas.width, canvas.height);
    }
    return canvas;
  }

  // ---------- ler códigos (code-lens.js) ----------
  // Com o mouse e o teclado indo para o PC de lá, o controle fica em pausa enquanto os códigos
  // estão na tela, como no menu rápido.
  const codeLens = window.WssCodeLens?.supported ? window.WssCodeLens.create({
    frame: (s) => frameOf(s),
    toast: (text) => showToast(text),
    copy: copyText,
    youtube: youtubeTogether && { canQueue: () => youtubeTogether.canQueue(), watch: (url) => youtubeTogether.watch(url), queue: (url) => youtubeTogether.queue(url) },
    onOpen: (s) => { if (controlling === s.id) { controlPause = s.id; stopControlling(); } },
    onClose: () => setTimeout(resumeControl, 0),
  }) : null;
  function readCodes(s, options) {
    if (!codeLens || !s.video.videoWidth) return;
    codeLens.toggle(s, options);
  }
  // A área de transferência só existe em HTTPS; em http, o jeito antigo.
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* tenta o outro */ }
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('aria-hidden', 'true');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    const back = document.activeElement;
    (document.fullscreenElement || document.body).append(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* sem permissão */ }
    area.remove();
    back?.focus?.({ preventScroll: true });
    return ok;
  }

  async function capture(s, { copy = false } = {}) {
    const flash = el('span', 'fx-flash');
    flash.addEventListener('animationend', () => flash.remove());
    const canvas = await frameOf(s, { taken: () => s.fx.append(flash) });
    if (!canvas) return;
    if (copy) {
      canvas.toBlob((blob) => { if (blob) imageTools?.copy({ blob, noun: 'print' }); }, 'image/png');
      return;
    }
    const jpg = userPrefs.printFormat === 'jpg';
    const own = s.mine || s === selfTile;
    const info = { game: clipTitle(own ? 'own:print' : s.id, own), people: [own ? me?.name || s.name : s.name].filter(Boolean), width: canvas.width, height: canvas.height };
    const name = window.wssClipNames.file(info.game === info.people[0] ? '' : info.game, info.people[0], new Date(), { ext: jpg ? 'jpg' : 'png' });
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const thumb = await frameThumb(canvas);
      storeCaptures('print', [{ name, blob, info, thumb }])
        .then((r) => { if (r && !r.canceled && !r.error) flyToGallery(s, canvas); })
        .catch(() => showToast(__('Não foi possível salvar o print; confira a pasta em Configurações › Clipes e prints.')));
    }, jpg ? 'image/jpeg' : 'image/png', userPrefs.jpgQuality / 100);
  }

  // ---------- replay: os últimos segundos das transmissões, para salvar como clipe ----------
  // Tudo começa desligado. O Replay no topo das transmissões liga a gravação (sem ele, nada
  // grava) e a da sua própria tela; cada transmissão liga no botão de gravação por cima dela.
  // Fica lembrado pelo nick (wss-replay): se a transmissão cair e voltar, volta a gravar
  // sozinha. Gravar é codificar o vídeo de novo, por isso só o que você ligou. O clipe sai na
  // hora (clip-buffer.js). Duração, qualidade e pastas: Configurações › Clipes.
  const CLIP_SECONDS = [15, 30, 60, 120, 300];
  const CLIP_QUALITY = { alta: 10_000_000, media: 6_000_000, baixa: 3_000_000 };
  const replay = { on: false, own: false, streams: new Set(), seconds: 30, quality: 'media' };
  try {
    const saved = JSON.parse(localStorage.getItem('wss-replay') || 'null');
    if (saved && typeof saved === 'object') {
      replay.on = saved.on === true;
      replay.own = saved.own === true;
      if (Array.isArray(saved.streams)) replay.streams = new Set(saved.streams.filter((k) => typeof k === 'string' && k.length <= 120).slice(-200));
      if (CLIP_SECONDS.includes(saved.seconds)) replay.seconds = saved.seconds;
      if (Object.hasOwn(CLIP_QUALITY, saved.quality)) replay.quality = saved.quality;
    }
  } catch {}
  // Replay local: a sala codificava de novo o vídeo que chega para gravar (clip-buffer.js). Pesa
  // no PC de quem assiste e corrompe o clipe quando a resolução muda; fica DESLIGADO enquanto
  // testamos o replay pelo servidor (server/replay.js), que guarda o vídeo original. Para voltar
  // ao local, é só trocar para true.
  const LOCAL_REPLAY = false;
  // Com o replay pelo servidor, só as transmissões que passam por ele (captura do app, jogo,
  // câmera, OBS); o servidor avisa em /status (replay).
  let replaySupported = LOCAL_REPLAY && Boolean(window.WssClip?.supported);
  const serverRecording = new Set(); // ids das transmissões que o servidor está gravando para você
  let serverWant = null; // o último pedido mandado ao servidor (para não repetir)
  const isRecording = (id) => (LOCAL_REPLAY ? clipRecorders.has(id) : serverRecording.has(id));
  const recordingIds = () => (LOCAL_REPLAY ? [...clipRecorders.keys()] : [...serverRecording]);
  function saveReplay() {
    try { localStorage.setItem('wss-replay', JSON.stringify({ on: replay.on, own: replay.own, streams: [...replay.streams], seconds: replay.seconds, quality: replay.quality })); } catch {}
  }
  const clipRecorders = new Map(); // id da transmissão, ou "own:..." para a sua -> gravação
  const ownFeeds = new Map(); // id da sua transmissão pelo repasse -> { pc, session, media }
  const liveVideo = (media) => media instanceof MediaStream && media.getVideoTracks().some((t) => t.readyState === 'live');
  const isOwnCamera = (s) => Boolean(localCamera?.path && s.id === `obs:${localCamera.path}`);
  const ownRelayStreams = () => [...streams.values()].filter((s) => s.mine && s.kind === 'obs' && !isOwnCamera(s));

  // A sua tela pelo repasse do app (OBS, captura nativa): uma saída a mais do repasse, aqui
  // no PC, só para gravar, com ou sem a prévia aberta.
  async function startOwnFeed(s) {
    const session = newUuid();
    const feed = { pc: null, session, media: new MediaStream(), closed: false };
    ownFeeds.set(s.id, feed);
    const alive = () => !feed.closed && ownFeeds.get(s.id) === feed;
    let offer = null;
    try { offer = await window.wssDesktop.obsDirect({ type: 'offer', session, iceServers: [], local: true }); } catch {}
    if (!alive() || typeof offer !== 'string' || !offer) { if (offer) window.wssDesktop.obsDirect({ type: 'close', session }).catch(() => {}); if (alive()) setTimeout(() => stopOwnFeed(s.id), 5000); return; }
    const pc = new RTCPeerConnection({ iceServers: [] });
    feed.pc = pc;
    pc.ontrack = (e) => { feed.media.addTrack(e.track); setTimeout(syncClips, 300); };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState) && alive()) stopOwnFeed(s.id); };
    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: offer });
      await pc.setLocalDescription(await pc.createAnswer());
      await iceGatheringDone(pc, 2500);
      if (!alive()) return;
      await window.wssDesktop.obsDirect({ type: 'answer', session, sdp: pc.localDescription.sdp });
    } catch { if (alive()) stopOwnFeed(s.id); }
  }
  function stopOwnFeed(id) {
    const feed = ownFeeds.get(id);
    if (!feed) return;
    feed.closed = true;
    ownFeeds.delete(id);
    try { feed.pc?.close(); } catch {}
    window.wssDesktop?.obsDirect?.({ type: 'close', session: feed.session }).catch(() => {});
  }

  // O que deve estar gravando agora: id -> { media, name, own, s }.
  function replayTargets() {
    const out = new Map();
    if (!replay.on || !replaySupported) return out;
    if (!LOCAL_REPLAY) {
      for (const s of streams.values()) {
        if (s.kind !== 'obs' || isOwnCamera(s)) continue;
        if (s.mine ? replay.own : replay.streams.has(s.key)) out.set(s.id, { name: s.name, own: s.mine, s });
      }
      return out;
    }
    for (const s of streams.values()) {
      if (s.mine || !replay.streams.has(s.key) || !s.watching) continue;
      if (liveVideo(s.video.srcObject)) out.set(s.id, { media: s.video.srcObject, name: s.name, own: false, s });
    }
    if (replay.own) {
      if (liveVideo(localStream)) out.set('own:web', { media: localStream, name: me?.name || wantedName, own: true, s: selfTile });
      for (const s of ownRelayStreams()) {
        const feed = ownFeeds.get(s.id);
        if (feed && liveVideo(feed.media)) out.set(`own:${s.id}`, { media: feed.media, name: s.name, own: true, s });
      }
    }
    return out;
  }
  // Pelo servidor: avisa quais transmissões você quer gravando; ele responde as que estão.
  function syncServerReplay(force = false) {
    if (!me || !socket.connected) { serverRecording.clear(); renderReplay(); return; }
    const want = [...replayTargets().keys()].sort();
    const key = want.join(',');
    if (!force && key === serverWant) { renderReplay(); return; }
    serverWant = key;
    socket.timeout(8000).emit('replay:want', { streams: want }, (err, res) => {
      if (err || !res || key !== serverWant) { if (err) serverWant = null; return; }
      serverRecording.clear();
      for (const id of res.recording || []) serverRecording.add(id);
      renderReplay();
    });
    renderReplay();
  }
  function syncClips() {
    if (!LOCAL_REPLAY) return syncServerReplay();
    // A sua tela pelo repasse: abre (ou fecha) a saída só de gravação.
    const relayOwn = replay.on && replay.own && replaySupported && window.wssDesktop?.obsDirect ? ownRelayStreams() : [];
    for (const id of [...ownFeeds.keys()]) if (!relayOwn.some((s) => s.id === id)) stopOwnFeed(id);
    // A saída do repasse sem imagem (8 s gravando e nenhum pedaço de vídeo): refaz a saída, que
    // pede um quadro-chave novo à origem.
    for (const s of relayOwn) {
      const rec = clipRecorders.get(`own:${s.id}`);
      const st = rec?.stats();
      if (st && st.since >= 8 && st.fragments === 0) {
        appLog(__('Replay de {name}: a sua tela não chegou ao gravador; conectando de novo ({stringify}).', { name: s.name, stringify: JSON.stringify(st) }), 'warn');
        rec.stop();
        clipRecorders.delete(`own:${s.id}`);
        stopOwnFeed(s.id);
      }
    }
    for (const s of relayOwn) if (!ownFeeds.has(s.id)) startOwnFeed(s);
    const want = replayTargets();
    // Mesma transmissão, mesmas faixas e o gravador de pé: continua. Senão, começa outro.
    for (const [id, rec] of clipRecorders) {
      const target = want.get(id);
      const sameTracks = target && window.WssClip.tracks(target.media) === rec.tracks;
      if (target?.media === rec.stream && rec.alive() && sameTracks) continue;
      // Recomeçar perde o que estava guardado: fica no log o motivo.
      if (target) appLog(__('Replay de {name}: o gravador recomeçou ({reason}).', { name: target.name, reason: !rec.alive() ? rec.why() || __('parou') : !sameTracks ? __('as faixas mudaram') : __('a transmissão mudou') }), rec.alive() ? 'info' : 'warn');
      rec.stop();
      clipRecorders.delete(id);
    }
    for (const [id, target] of want) {
      if (clipRecorders.has(id)) continue;
      const rec = window.WssClip.start(target.media, { seconds: replay.seconds, videoBitsPerSecond: CLIP_QUALITY[replay.quality] });
      if (rec) clipRecorders.set(id, rec);
      else appLog(__('Replay de {name}: não foi possível começar a gravar.', { name: target.name }), 'warn');
    }
    renderReplay();
  }
  setInterval(syncClips, 2000);
  function restartClips() {
    if (!LOCAL_REPLAY) return syncClips();
    for (const rec of clipRecorders.values()) rec.stop();
    clipRecorders.clear();
    syncClips();
  }

  // ---------- os controles: Replay no topo, o botão em cada transmissão e o indicador ----------
  const replayBtn = $('btn-replay');
  const replayPop = $('replay-pop');
  function renderReplay() {
    const recording = recordingIds().length > 0;
    replayBtn.hidden = !replaySupported;
    replayBtn.classList.toggle('is-on', replay.on);
    replayBtn.classList.toggle('is-recording', recording);
    $('replay-on').checked = replay.on;
    $('replay-own').checked = replay.own;
    $('replay-own').disabled = !replay.on;
    $('replay-own-row').classList.toggle('is-off', !replay.on);
    $('replay-save-all').disabled = !recording;
    for (const s of streams.values()) {
      const on = replay.streams.has(s.key);
      const ownRec = s.mine && (LOCAL_REPLAY ? clipRecorders.has(`own:${s.id}`) : serverRecording.has(s.id));
      if (s.btnReplay) {
        // Pelo servidor, só as transmissões que passam por ele.
        s.btnReplay.hidden = !replaySupported || !replay.on || s.mine || (!LOCAL_REPLAY && s.kind !== 'obs');
        if (s.btnReplay.getAttribute('aria-pressed') !== String(on)) {
          s.btnReplay.classList.toggle('active', on);
          s.btnReplay.setAttribute('aria-pressed', String(on));
          setIcon(s.btnReplay, 'rec', on ? __('Parar de gravar replay') : __('Gravar replay'));
        }
      }
      const rec = isRecording(s.id) || ownRec;
      if (s.replayTag) s.replayTag.hidden = !rec;
      if (s.btnClip) s.btnClip.hidden = !rec;
    }
    if (selfTile?.replayTag) selfTile.replayTag.hidden = !(LOCAL_REPLAY && clipRecorders.has('own:web'));
  }
  function setReplay(changes) {
    if ('on' in changes) replay.on = Boolean(changes.on);
    // No app, sem a pasta dos clipes não dá para salvar: avisa logo ao ligar.
    if (changes.on && window.wssDesktop?.captureFolders) window.wssDesktop.captureFolders().then((f) => { if (f && !f.clip) showToast(__('Escolha a pasta dos clipes em Configurações › Clipes e prints para salvar.')); }).catch(() => {});
    if ('own' in changes) replay.own = Boolean(changes.own);
    saveReplay();
    syncClips();
  }
  function toggleStreamReplay(s) {
    if (replay.streams.has(s.key)) replay.streams.delete(s.key); else replay.streams.add(s.key);
    saveReplay();
    syncClips();
  }
  function setClipSettings({ seconds, quality }) {
    if (seconds !== undefined) {
      if (!CLIP_SECONDS.includes(seconds)) throw new Error(__('Duração inválida.'));
      replay.seconds = seconds;
    }
    if (quality !== undefined) {
      if (!Object.hasOwn(CLIP_QUALITY, quality)) throw new Error(__('Qualidade inválida.'));
      replay.quality = quality;
    }
    saveReplay();
    restartClips();
    return { seconds: replay.seconds, quality: replay.quality };
  }
  function placeReplayPop() {
    const r = replayBtn.getBoundingClientRect();
    const width = Math.min(300, window.innerWidth - 16);
    replayPop.style.width = `${width}px`;
    replayPop.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, r.left))}px`;
    replayPop.style.top = `${r.bottom + 8}px`;
  }
  function closeReplayPop() { replayPop.hidden = true; replayBtn.setAttribute('aria-expanded', 'false'); }
  replayBtn.addEventListener('click', () => {
    if (!replayPop.hidden) { closeReplayPop(); return; }
    renderReplay();
    placeReplayPop();
    replayPop.hidden = false;
    replayBtn.setAttribute('aria-expanded', 'true');
  });
  document.addEventListener('pointerdown', (e) => { if (!replayPop.hidden && !replayPop.contains(e.target) && !replayBtn.contains(e.target)) closeReplayPop(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !replayPop.hidden) closeReplayPop(); });
  window.addEventListener('resize', () => { if (!replayPop.hidden) placeReplayPop(); });
  $('replay-on').addEventListener('change', (e) => setReplay({ on: e.target.checked }));
  $('replay-own').addEventListener('change', (e) => setReplay({ own: e.target.checked }));
  $('replay-save-all').addEventListener('click', () => { closeReplayPop(); saveAllClips(); });
  renderReplay();

  // ---------- topo sem nada por cima de nada ----------
  // Quando os botões não cabem, ficam só com o ícone (is-tight); faltando ainda, o Replay vira
  // a bolinha e o "ao vivo" sai (is-tighter); e, no celular na voz, saem a escolha do microfone
  // e quem está na voz (is-tightest). Mede de novo quando a janela muda de tamanho ou algo
  // aparece ou some no topo.
  const topbarTitle = topbarEl.querySelector('.topbar-title');
  const topbarActions = topbarEl.querySelector('.topbar-actions');
  const topbarOverflows = () => topbarTitle.scrollWidth > topbarTitle.clientWidth + 1 || topbarActions.scrollWidth > topbarActions.clientWidth + 1;
  function fitTopbar() {
    if (!topbarEl.offsetWidth) return;
    topbarEl.classList.remove('is-tight', 'is-tighter', 'is-tightest');
    if (topbarOverflows()) topbarEl.classList.add('is-tight');
    if (topbarOverflows()) topbarEl.classList.add('is-tighter');
    if (topbarOverflows()) topbarEl.classList.add('is-tightest');
    // Só a bolinha: o nome vai para o balão.
    if (topbarEl.classList.contains('is-tighter')) replayBtn.dataset.tip = __('Replay'); else delete replayBtn.dataset.tip;
    syncShareTip();
  }
  let fitQueued = false;
  const queueFit = () => { if (fitQueued) return; fitQueued = true; requestAnimationFrame(() => { fitQueued = false; fitTopbar(); }); };
  new ResizeObserver(queueFit).observe(topbarEl);
  new MutationObserver(queueFit).observe(topbarEl, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  document.fonts?.ready.then(queueFit);

  // ---------- salvar ----------
  // "Fortnite_Ana_08-12-26_17-03-48.mp4": o que aparece no clipe, quem e quando (clip-names.js).
  const clipFileName = (title, nick) => window.wssClipNames.file(title, nick);
  // No app: a pasta das Configurações › Clipes (sem pasta, pergunta onde salvar). No navegador,
  // o download dele.
  // folder: no app, uma pasta nova dentro da escolhida para juntar os arquivos (o jogo e a hora).
  // notify: a notificação do Windows de salvo (o último de vários clipes avisa por todos).
  // A voz de cada pessoa, uma por vez: juntas, num clipe longo, passariam de centenas de MB pela página.
  async function handVoices(list) {
    const out = [];
    for (const v of list) {
      const r = await window.wssDesktop.clipVoice({ data: await v.blob.arrayBuffer() }).catch((err) => ({ error: err?.message || String(err) }));
      if (r?.file) out.push({ name: v.name, file: r.file }); else appLog(__('Clipe: não foi possível gravar a voz de {name} ({error}).', { name: v.name || '?', error: r?.error || '?' }), 'warn');
    }
    return out;
  }
  async function storeCaptures(kind, files, folder = null, { notify = true } = {}) {
    const desktopApi = window.wssDesktop;
    if (desktopApi?.saveCaptures) {
      // Para a Galeria: o jogo, quem aparece, a duração e uma miniatura.
      const voices = new Map();
      for (const f of files) if (f.voices?.length) voices.set(f, await handVoices(f.voices));
      const packed = await Promise.all(files.map(async (f) => ({ name: f.name, ...(f.file ? { file: f.file } : { data: await f.blob.arrayBuffer() }),
        ...(f.voice ? { voice: await f.voice.arrayBuffer() } : {}), ...(voices.get(f)?.length ? { voices: voices.get(f) } : {}),
        ...(f.info ? { info: f.info } : {}), ...(f.thumb ? { thumb: new Uint8Array(await f.thumb.arrayBuffer()) } : {}) })));
      const result = await desktopApi.saveCaptures({ kind, files: packed, notify: userPrefs.saveNotify && notify, ...(folder ? { folder } : {}), ...(kind === 'clip' && userPrefs.clipSpace ? { limitGb: userPrefs.clipSpace } : {}) });
      // Sem pasta, o app não salva: avisa e, com a sala na frente, abre onde escolher (o
      // clipe avisa no aviso dele).
      if (result?.error === 'no-folder') {
        if (kind !== 'clip') showToast(__('Escolha a pasta dos prints em Configurações › Clipes e prints.'));
        if (document.hasFocus()) openSettings('clips');
        return { canceled: true, noFolder: true };
      }
      if (result?.removed) notices.show({ id: 'clip-space', kind: 'info', text: __n(result.removed, 'Um clipe antigo foi para a Lixeira para caber no espaço escolhido.', '{n} clipes antigos foram para a Lixeira para caber no espaço escolhido.') });
      return result;
    }
    // No navegador, cada arquivo baixa separado: o vídeo e o WAV de cada pessoa, com o mesmo nome.
    const downloads = files.flatMap((f) => [[f.name, f.blob], ...(f.voices || []).map((v) => [f.name.replace(/\.mp4$/i, `_voz_${window.wssClipNames.clean(v.name, 60) || '1'}.wav`), v.blob])]); // i18n-ok
    for (const [name, blob] of downloads) {
      const url = URL.createObjectURL(blob);
      const link = el('a');
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    return { saved: files.map((f) => f.name) };
  }
  function flashTile(target) {
    if (!target?.fx) return;
    const flash = el('span', 'fx-flash');
    flash.addEventListener('animationend', () => flash.remove());
    target.fx.append(flash);
  }
  // Salvou na Galeria do app: o quadro sai da transmissão e voa até o botão da Galeria.
  // source: o que vira a miniatura (o vídeo do quadro ou o print pronto).
  function flyToGallery(target, source = target?.video) {
    const m = window.WssMotion;
    const btn = $('btn-gallery');
    if (!m || m.reduced() || !window.wssDesktop?.saveCaptures || document.visibilityState !== 'visible' || !btn || btn.hidden) return;
    const box = m.inView(target?.media || target?.video);
    const w = source?.videoWidth || source?.width || 0, h = source?.videoHeight || source?.height || 0;
    if (!box || !w || !h) return;
    // Onde o vídeo aparece no quadro (object-fit: contain).
    const cw = Math.min(box.width, box.height * (w / h)), ch = cw * (h / w);
    const from = { left: box.left + (box.width - cw) / 2, top: box.top + (box.height - ch) / 2, width: cw, height: ch };
    const c = document.createElement('canvas');
    const scale = Math.min(1, 360 / w);
    c.width = Math.max(1, Math.round(w * scale));
    c.height = Math.max(1, Math.round(h * scale));
    try { c.getContext('2d').drawImage(source, 0, 0, c.width, c.height); } catch { return; }
    m.fly(c, from, btn);
  }
  // ids: as gravações a salvar. Avisa numa frase (e o app, com a janela atrás, no Windows).
  // O seu nome nos clipes (e na pasta do Salvar todos): o que você transmite pelo app (o jogo,
  // o programa ou a tela); sem transmitir, o jogo que o app vê.
  const myClipTitle = () => localGame?.title || (localGame && localGame.kind === 'game' && localGame.live ? localGame.name : '') || gameInFront?.name || users.get(me?.id)?.playing || '';
  // O nome de um clipe: o que vai na transmissão (o app de quem transmite manda escondido); a
  // câmera, "Camera"; o OBS e o app antigo, o "Jogando X" da pessoa (sem jogo, o OBS é "OBS").
  function clipTitle(id, own = false) {
    if (id.startsWith('own:') && !users.has(id.slice(4))) return myClipTitle();
    const u = users.get(id.startsWith('own:') ? id.slice(4) : id);
    if (u?.source === 'camera') return __('Camera');
    if (u?.title) return u.title;
    if (own && u?.source) return myClipTitle();
    const person = u?.kind === 'obs' ? users.get(u.ownerId) : u;
    return person?.playing || (u?.kind === 'obs' && !u.source ? 'OBS' : '');
  }
  function mediaDuration(blob) {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      const url = URL.createObjectURL(blob);
      const done = (value) => { clearTimeout(timer); URL.revokeObjectURL(url); v.removeAttribute('src'); resolve(value); };
      const timer = setTimeout(() => done(null), 3000);
      v.preload = 'metadata';
      v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
      v.onerror = () => done(null);
      v.src = url;
    });
  }
  // Pelo servidor, a sua tela pela captura do navegador (direto de PC para PC) não passa por ele.
  const OWN_BROWSER_NOTE = __('O replay da sua tela funciona com a captura do app.');
  const ownBrowserOnly = () => !LOCAL_REPLAY && replay.on && replay.own && liveVideo(localStream) && !ownRelayStreams().length;
  // O tamanho do MP4 pelos primeiros bytes: o MP4 do replay traz o índice antes do vídeo, e a
  // caixa do vídeo (mdat) diz onde termina. null: falta chegar mais; 0: não dá para saber.
  function mp4Size(head) {
    const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
    let at = 0;
    while (at + 8 <= head.byteLength) {
      let size = view.getUint32(at);
      const type = String.fromCharCode(head[at + 4], head[at + 5], head[at + 6], head[at + 7]);
      if (size === 1) {
        if (at + 16 > head.byteLength) return null;
        size = Number(view.getBigUint64(at + 8));
      }
      if (size < 8) return 0;
      if (type === 'mdat') return at + size;
      at += size;
    }
    return null;
  }
  // Baixa o MP4 contando o que já chegou: onProgress(0 a 1), quando dá para saber o tamanho.
  // Sem chegar nada por stallMs, desiste (a conexão travada esperava para sempre): o erro diz
  // quanto chegou (got) e se foi por isso (stalled).
  async function readClip(res, onProgress, stallMs = 30000) {
    if (!res.body?.getReader) return res.blob();
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    let total = Number(res.headers.get('content-length')) || null;
    let head = null;
    for (;;) {
      let timer = null;
      const stalled = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('parou'), { stalled: true })), stallMs); });
      let step;
      try { step = await Promise.race([reader.read(), stalled]); }
      catch (err) { reader.cancel().catch(() => {}); throw Object.assign(err instanceof Error ? err : new Error(String(err)), { got, total }); }
      finally { clearTimeout(timer); }
      const { value, done } = step;
      if (done) break;
      chunks.push(value);
      got += value.byteLength;
      if (total == null) {
        if (head) { const both = new Uint8Array(head.byteLength + value.byteLength); both.set(head); both.set(value, head.byteLength); head = both; }
        else head = value;
        const size = mp4Size(head);
        if (size !== null || head.byteLength > 4 * 1024 * 1024) { total = size || 0; head = null; }
      }
      if (total) onProgress(Math.min(1, got / total));
    }
    return new Blob(chunks, { type: 'video/mp4' });
  }
  // A diferença entre o relógio do servidor e o deste PC (ms): o melhor de 5 pings, o que menos
  // esperou na rede. Com ela, a voz é cortada no mesmo instante em que o vídeo começa.
  let clockOffset = null;
  async function serverClockOffset() {
    if (clockOffset && performance.now() - clockOffset.at < 60000) return clockOffset.value;
    let best = null;
    for (let i = 0; i < 5; i += 1) {
      const t0 = performance.timeOrigin + performance.now();
      const r = await new Promise((resolve) => socket.timeout(2000).emit('diag:ping', {}, (err, value) => resolve(err ? null : value)));
      const t1 = performance.timeOrigin + performance.now();
      if (!Number.isFinite(r?.now)) continue;
      if (!best || t1 - t0 < best.rtt) best = { rtt: t1 - t0, value: r.now - (t0 + t1) / 2 };
    }
    if (best) clockOffset = { at: performance.now(), value: best.value };
    return best ? best.value : 0;
  }
  // Pelo servidor: pede o trecho (o vídeo original, recortado lá) e baixa o MP4. Com a voz:
  // corta a voz da chamada de start (o tempo zero do MP4) por duration, na hora (antes de o
  // trecho sair da memória).
  async function serverClip(id, onProgress = () => {}, thumb = null, { offset = null } = {}) {
    const target = replayTargets().get(id);
    const r = await new Promise((resolve) => socket.timeout(15000).emit('replay:clip', { stream: id, seconds: replay.seconds },
      (err, value) => resolve(err ? { error: __('Não foi possível pegar o replay agora.') } : value || {})));
    if (r.error) return { error: r.error };
    // Um arquivo por pessoa (o volume de cada uma no player); num app antigo, todos num só.
    let voiceWav = null, voices = null;
    if (offset !== null && voiceClip && Number.isFinite(r.start) && Number.isFinite(r.duration)) {
      // O que foi falado no instante t chegou aqui voiceLagMs depois.
      const from = r.start - offset + voiceLagMs, info = { comment: __('Início do vídeo: {toISOString}', { toISOString: new Date(r.start).toISOString() }) };
      if (window.wssDesktop?.saveCaptures && !window.wssDesktop.clipVoice) voiceWav = voiceClip.clip(from, r.duration, info)?.blob || null;
      else voices = voiceClip.tracks(from, r.duration, info);
    }
    // No log do app, cada clipe com o tamanho e o tempo: é o que mostra onde está a demora.
    const who = __('Clipe de {id}', { id: target?.name || id });
    const mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
    const began = performance.now();
    const secs = () => ((performance.now() - began) / 1000).toFixed(1);
    const game = clipTitle(id, Boolean(target?.own));
    const rate = (size, s) => (s > 0 ? (size * 8 / s / 1e6).toFixed(1) : null);
    const downloadLog = (v) => (v.mbps !== null
      ? __('{who}: {mb}, {seconds} s de vídeo, {mbps} Mbps, baixados em {took} s, {speed} MB/s (o servidor respondeu em {answered} s).', v)
      : __('{who}: {mb}, {seconds} s de vídeo, baixados em {took} s, {speed} MB/s (o servidor respondeu em {answered} s).', v));
    // No app: baixa direto para a pasta dos clipes, sem o vídeo passar pela página (um clipe de
    // centenas de MB derrubava a sala).
    if (window.wssDesktop?.clipDownload) {
      const d = await window.wssDesktop.clipDownload({ id, url: new URL(r.url, location.href).href }, (got, total) => { if (total) onProgress(Math.min(1, got / total)); })
        .catch((err) => ({ error: 'failed', message: String(err?.message || err) }));
      if (d.error === 'no-folder') return { error: __('Escolha a pasta dos clipes em Configurações › Clipes e prints.') };
      if (d.error) {
        const failure = { who, seconds: secs(), mb: mb(d.got || 0), status: d.status, error: d.message || d.error };
        appLog(d.stalled ? __('{who}: o download parou em {mb}, depois de {seconds} s.', failure)
          : d.status ? __('{who}: o servidor não entregou o clipe, HTTP {status}, depois de {seconds} s.', failure)
            : __('{who}: o download caiu depois de {seconds} s: {error}', failure), 'warn');
        return { error: d.stalled ? __('O download do clipe parou. Tente de novo.') : __('Não foi possível pegar o replay agora.') };
      }
      const seconds = Math.max(1, Math.round(d.seconds ?? r.seconds));
      appLog(downloadLog({ who, mb: mb(d.size), seconds, mbps: rate(d.size, d.seconds ?? r.seconds), took: d.took.toFixed(1), speed: (d.size / 1048576 / Math.max(d.took, 0.001)).toFixed(1), answered: d.answered.toFixed(1) }));
      onProgress(1);
      return { name: clipFileName(game, target?.name), file: d.file, size: d.size, seconds, target: target?.s, game, voice: voiceWav, voices,
        info: { game, people: target?.name ? [target.name] : [], seconds, ...(Number.isFinite(r.start) ? { start: r.start } : {}) }, thumb: thumb || await frameThumb(target?.s?.video) };
    }
    const res = await fetch(r.url, { cache: 'no-store' }).catch(() => null);
    if (!res || !res.ok) {
      appLog(__('{who}: o servidor não entregou o clipe ({reason}, {secs} s).', { who, reason: res ? __('resposta {status}', { status: res.status }) : __('sem resposta'), secs: secs() }), 'warn');
      return { error: __('Não foi possível pegar o replay agora.') };
    }
    const answered = secs();
    let blob;
    try { blob = new Blob([await readClip(res, onProgress)], { type: 'video/mp4' }); }
    catch (err) {
      const part = err.total ? __('{got} de {total}', { got: mb(err.got || 0), total: mb(err.total) }) : mb(err.got || 0);
      appLog(err.stalled ? __('{who}: o download parou em {part}, depois de {seconds} s.', { who, part, seconds: secs() })
        : __('{who}: o download caiu em {part}, depois de {seconds} s.', { who, part, seconds: secs() }), 'warn');
      return { error: err.stalled ? __('O download do clipe parou. Tente de novo.') : __('A conexão caiu no meio do clipe. Tente de novo.') };
    }
    const took = (performance.now() - began) / 1000;
    onProgress(1);
    // A duração de verdade do arquivo (a gravação começa no primeiro quadro-chave).
    const real = await mediaDuration(blob);
    const seconds = Math.max(1, Math.round(real ?? r.seconds));
    appLog(downloadLog({ who, mb: mb(blob.size), seconds, mbps: rate(blob.size, real ?? r.seconds), took: took.toFixed(1), speed: (blob.size / 1048576 / Math.max(took, 0.001)).toFixed(1), answered }));
    return { name: clipFileName(game, target?.name), blob, seconds, target: target?.s, game, voice: voiceWav, voices,
      info: { game, people: target?.name ? [target.name] : [], seconds, ...(Number.isFinite(r.start) ? { start: r.start } : {}) }, thumb: thumb || await frameThumb(target?.s?.video) };
  }
  // O que está acontecendo com o clipe, num aviso só: salvando (na hora que aperta), salvo ou
  // o erro. Com o app atrás (o atalho no jogo), o app mostra o mesmo no canto da tela.
  // Salvando: progress de 0 a 100 (sem ele, a barra só anda); a mesma chamada atualiza o aviso
  // que já está aberto, sem a entrada de novo (fechado no X, fica fechado até o resultado).
  let clipNotice = null;
  function clipStatus(state, text, { actions = [], progress = null } = {}) {
    if (state === 'saving' && progress != null) { if (clipNotice?.open) clipNotice.update({ text, progress }); }
    else if (state === 'saving') clipNotice = notices.show({ id: 'clip-save', kind: 'info', text, timeout: 0, progress: true });
    else { clipNotice = null; notices.show({ id: 'clip-save', kind: state === 'saved' ? 'ok' : 'error', text, timeout: state === 'saved' ? 6000 : 8000, actions }); }
    window.wssDesktop?.clipStatus?.({ state, text, at: userPrefs.clipToast, ...(progress != null ? { progress } : {}) });
  }
  async function saveClips(ids, { quiet = false, group = false } = {}) {
    const saving = __n(ids.length, 'Salvando clipe…', 'Salvando {n} clipes…');
    // A porcentagem: a média do que já chegou de cada clipe, até 95; o resto, gravar na pasta.
    const got = new Map();
    let shown = -1;
    let shownAt = 0;
    // O aviso por cima do jogo some se ficar um minuto sem notícia: enquanto salva, repete o
    // estado de agora a cada 20 s (também na hora de gravar, que não tem porcentagem).
    let now = { text: saving, progress: null };
    const progress = (pct) => {
      if (quiet || pct <= shown || (pct < 95 && performance.now() - shownAt < 120)) return;
      shown = pct;
      shownAt = performance.now();
      now = { text: `${saving} ${pct}%`, progress: pct };
      clipStatus('saving', now.text, { progress: pct });
    };
    // Na Galeria do app, cada clipe aparece na hora, cinza, com quanto já chegou.
    const tracks = new Map();
    const downloaded = (id, part) => {
      got.set(id, part);
      tracks.get(id)?.progress(part * 95);
      progress(Math.floor((ids.reduce((sum, x) => sum + (got.get(x) || 0), 0) / ids.length) * 95));
    };
    if (!quiet) clipStatus('saving', saving);
    // A voz da chamada: gravando e com voz no trecho do clipe. Cada clipe com voz vai numa
    // pasta só dele (o vídeo e o WAV).
    const nowMs = performance.timeOrigin + performance.now();
    const withVoice = !LOCAL_REPLAY && userPrefs.clipVoice && Boolean(voiceClip) && voiceClip.covers(nowMs - replay.seconds * 1000, nowMs) > 0
      && ids.some((id) => voiceForClip(Boolean(replayTargets().get(id)?.own)));
    const offset = withVoice ? await serverClockOffset() : null;
    // "Salvar todos" com a pasta ligada, ou com a voz: uma pasta para o momento, com o seu nome
    // (o que você transmite ou joga), e dentro dela os clipes.
    const folder = group && (userPrefs.clipGameFolder || withVoice) && window.wssDesktop?.saveCaptures ? window.wssClipNames.folder(myClipTitle()) : null;
    // Cada clipe vai para a pasta assim que fica pronto. stop: o que impede todos (sem pasta,
    // não salvou, cancelado).
    const saved = [];
    let problem = null;
    let stop = null;
    let waiting = ids.length;
    async function store(files) {
      if (stop) return;
      if (!quiet && waiting === 0) { now = { text: __('Gravando na pasta…'), progress: 97 }; clipStatus('saving', now.text, { progress: 97 }); }
      let result;
      try { result = await storeCaptures('clip', files, folder, { notify: waiting === 0 }); }
      catch (err) { appLog(__('Clipe: não foi possível gravar na pasta ({err}).', { err: err?.message || err }), 'warn'); stop = __('Não foi possível salvar o clipe. Confira a pasta em Configurações › Clipes e prints.'); return; }
      if (result?.noFolder) { stop = __('Escolha a pasta dos clipes em Configurações › Clipes e prints.'); return; }
      // Antes, isso fechava o aviso sem dizer nada.
      if (!result || result.canceled || !result.saved?.length) {
        appLog(__('Clipe: o app não gravou o arquivo ({String}).', { String: String(JSON.stringify(result ?? null)).slice(0, 200) }), 'warn');
        stop = __('Não foi possível salvar o clipe. Tente de novo.');
        return;
      }
      saved.push(...files);
      for (const f of files) { flashTile(f.target); flyToGallery(f.target); }
    }
    const beat = quiet ? null : setInterval(() => window.wssDesktop?.clipStatus?.({ state: 'saving', text: now.text, at: userPrefs.clipToast, ...(now.progress != null ? { progress: now.progress } : {}) }), 20000);
    try {
      if (!LOCAL_REPLAY) {
        // A miniatura é o quadro da hora que apertou.
        const thumbs = new Map(await Promise.all(ids.map(async (id) => [id, await frameThumb(replayTargets().get(id)?.s?.video).catch(() => null)])));
        if (window.wssDesktop?.saveCaptures && gallery?.track) {
          for (const id of ids) {
            const target = replayTargets().get(id);
            tracks.set(id, gallery.track({ game: clipTitle(id, Boolean(target?.own)), people: target?.name ? [target.name] : [], seconds: replay.seconds, thumb: thumbs.get(id), folder }));
          }
        }
        await Promise.all(ids.map(async (id) => {
          const r = await serverClip(id, (part) => downloaded(id, part), thumbs.get(id), { offset: voiceForClip(Boolean(replayTargets().get(id)?.own)) ? offset : null }).catch(() => ({ error: __('Não foi possível pegar o replay agora.') }));
          waiting -= 1;
          if (r.error) {
            problem = problem || r.error;
            appLog(__('Clipe de {replayTargets}: {error}', { replayTargets: replayTargets().get(id)?.name || id, error: r.error }), 'warn');
          } else await store([r]);
          // Salvo, a Galeria já está lendo a pasta: o cartão cinza dá lugar ao arquivo.
          tracks.get(id)?.end();
        }));
      } else {
        const files = [];
        for (const id of ids) {
          const rec = clipRecorders.get(id);
          const result = rec?.clip();
          if (!result || result.seconds < 2) {
            if (rec) appLog(__('Replay de {replayTargets}: ainda sem clipe ({stringify}).', { replayTargets: replayTargets().get(id)?.name || id, stringify: JSON.stringify(rec.stats()) }), 'warn');
            continue;
          }
          const target = replayTargets().get(id);
          const game = clipTitle(id, Boolean(target?.own));
          files.push({ name: clipFileName(game, target?.name), blob: result.blob, seconds: result.seconds, target: target?.s, game,
            info: { game, people: target?.name ? [target.name] : [], seconds: result.seconds }, thumb: await frameThumb(target?.s?.video) });
        }
        waiting = 0;
        if (files.length) await store(files);
      }
      if (quiet) return;
      if (stop) { clipStatus('error', stop); return; }
      if (!saved.length) { clipStatus('error', problem || __('Ainda não há o bastante para um clipe. Tente daqui a pouco.')); return; }
      const open = window.wssDesktop?.galleryList && gallery && me ? [{ label: __('Abrir galeria'), run: () => { gallery.open(me.id); } }] : [];
      // Pelo servidor, um que não veio: diz quantos (sem isso, parecia que todos tinham salvo).
      const missing = LOCAL_REPLAY ? 0 : ids.length - saved.length;
      if (missing) {
        const part = folder ? __('{saved} de {total} clipes salvos em {folder}.', { saved: saved.length, total: ids.length, folder })
          : __('{saved} de {total} clipes salvos.', { saved: saved.length, total: ids.length });
        clipStatus('error', `${part} ${__n(missing, 'Não foi possível pegar o outro.', 'Não foi possível pegar os outros {n}.')}`, { actions: open });
        return;
      }
      const voice = saved.some((f) => f.voice || f.voices?.length);
      const seconds = saved[0].seconds;
      const n = saved.length;
      const text = n === 1
        ? (voice ? (folder ? __('Clipe de {seconds} s salvo com a voz da chamada em {folder}.', { seconds, folder }) : __('Clipe de {seconds} s salvo com a voz da chamada.', { seconds }))
          : (folder ? __('Clipe de {seconds} s salvo em {folder}.', { seconds, folder }) : __('Clipe de {seconds} s salvo.', { seconds })))
        : (voice ? (folder ? __n(n, '{n} clipe salvo com a voz da chamada em {folder}.', '{n} clipes salvos com a voz da chamada em {folder}.', { folder }) : __n(n, '{n} clipe salvo com a voz da chamada.', '{n} clipes salvos com a voz da chamada.'))
          : (folder ? __n(n, '{n} clipe salvo em {folder}.', '{n} clipes salvos em {folder}.', { folder }) : __n(n, '{n} clipe salvo.', '{n} clipes salvos.')));
      clipStatus('saved', text, { actions: open });
    } catch (err) {
      // Um erro que ninguém esperava: diz e fica no log (antes, o aviso ficava parado).
      appLog(__('Clipe: erro ao salvar ({err}).', { err: err?.message || err }), 'error');
      if (!quiet) clipStatus('error', __('Não foi possível salvar o clipe. Tente de novo.'));
    } finally {
      clearInterval(beat);
      for (const t of tracks.values()) t?.end();
    }
  }
  function saveClip(s) {
    if (!replaySupported) return;
    syncClips();
    if (!replay.on) { clipStatus('error', __('Ligue o Replay no topo das transmissões para gravar clipes.')); return; }
    const own = s.mine && LOCAL_REPLAY ? [...clipRecorders.keys()].find((id) => id === `own:${s.id}`) : null;
    if (!isRecording(s.id) && !own) {
      clipStatus('error', s.mine ? __('Ligue a gravação da sua tela no Replay, no topo das transmissões.') : __('Ligue o replay desta transmissão no botão de gravação do quadro.'));
      return;
    }
    saveClips([own || s.id]);
  }
  function saveOwnClip() {
    if (!replaySupported) return;
    syncClips();
    const ids = recordingIds().filter((id) => (LOCAL_REPLAY ? id.startsWith('own:') : streams.get(id)?.mine));
    if (!ids.length) { clipStatus('error', ownBrowserOnly() ? OWN_BROWSER_NOTE : __('Ligue a gravação da sua tela no Replay, no topo das transmissões.')); return; }
    saveClips(ids);
  }
  function saveAllClips() {
    if (!replaySupported) return;
    syncClips();
    if (!recordingIds().length) { clipStatus('error', ownBrowserOnly() ? OWN_BROWSER_NOTE : __('Ligue o replay de uma transmissão para salvar clipes.')); return; }
    saveClips(recordingIds(), { group: true });
  }

  function togglePip(s) {
    if (document.pictureInPictureElement === s.video) {
      document.exitPictureInPicture().catch(() => {});
    } else if (s.video.readyState >= 1) {
      s.video.requestPictureInPicture().catch(() => {});
    }
  }

  function leavePip(s) {
    if (document.pictureInPictureElement === s.video) document.exitPictureInPicture().catch(() => {});
  }

  // ---------- chat ----------

  const BASE_TITLE = document.title;
  const URL_PATTERN = /\bhttps?:\/\/[^\s<>"]+/gi;
  let chatOpen = false;
  try { chatOpen = localStorage.getItem('wss-chat') !== '0'; } catch {} // ligado por padrão
  // O chat de cada sala: dá para ler e escrever no de outra sala (o botão do chat dela na
  // lista). O painel mostra um por vez; as outras contam as não lidas.
  let chatRoom = null; // a sala do chat no painel, quando não é a sua
  let chatMediaOpen = false; // o chat mostrando as imagens da conversa
  const chatRoomId = () => chatRoom || currentRoom?.id || null;
  const roomUnread = new Map(); // sala -> mensagens não lidas
  const roomSeen = new Map(); // sala -> última mensagem vista
  let chatLastId = 0; // última mensagem no painel
  let mobileChat = []; // o histórico da sua sala, pro celular (WSS Mobile)
  let chatLast = null; // última linha, pra juntar mensagens seguidas da mesma pessoa
  let chatErrorTimer = null;
  const isTouch = window.matchMedia('(hover: none)').matches;

  // No computador, o chat é um painel do lado direito (igual à lista de pessoas): ligado, ele
  // aparece uns segundos e recolhe pra direita sozinho (volta encostando o mouse na borda);
  // fixado, a área das transmissões abre espaço pra ele. No celular, fica embaixo.
  // Configurações › Aparência › Chat: o tempo aberto antes de recolher (0: não recolhe sozinho) e o
  // de depois que o mouse sai de cima.
  const chatPeekMs = () => userPrefs.chatPeek * 1000;
  const chatLeaveMs = () => userPrefs.chatLeave * 1000;
  const CHAT_EDGE_PX = 8;
  let chatDocked = false;
  let chatShown = false; // o painel aparecendo (sem estar fixado)
  let chatTimer = null;
  try { chatDocked = localStorage.getItem('wss-chat-docked') === '1'; } catch {}
  const chatSide = () => window.matchMedia('(min-width: 761px)').matches;
  // O chat está na tela (as mensagens contam como lidas).
  const chatVisible = () => !document.hidden && (chatOnStage() || (chatOpen && (!chatSide() || chatDocked || chatShown)));

  // O chat no meio da tela: um canal de texto aberto ou, sem nenhuma transmissão na tela, o
  // chat da sala (no lugar do "Ninguém está transmitindo"). As transmissões, se houver, ficam
  // numa coluna do lado.
  const chatOnStage = () => Boolean(me) && (Boolean(textView) || (chatOpen && stageTiles === 0));
  // Trocar entre o chat no meio e o do lado: o chat some ali mesmo (sem virar o painel do
  // lado no meio do caminho) e só então a tela troca; o do lado entra deslizando e o do meio
  // aparece subindo.
  let stageLeaving = null;
  function renderChatStage() {
    const on = chatOnStage();
    const wasStage = appEl.classList.contains('chat-stage');
    const still = !window.WssMotion || window.WssMotion.reduced() || appEl.hidden;
    if (wasStage && !on && !still) {
      if (stageLeaving) return;
      stageLeaving = chatEl.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(10px) scale(0.985)' }],
        { duration: 170, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
      stageLeaving.finished.catch(() => {}).then(() => {
        const fade = stageLeaving;
        stageLeaving = null;
        if (!fade || fade.playState === 'idle') return; // voltou para o meio no caminho
        chatEl.style.transition = 'none';
        applyChatStage();
        void chatEl.offsetWidth;
        chatEl.style.transition = '';
        fade.cancel();
        if (appEl.classList.contains('chat-stage')) return;
        if (chatVisible() && chatSide()) chatEl.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
        document.querySelector('.stage')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });
      });
      return;
    }
    if (stageLeaving) { stageLeaving.cancel(); stageLeaving = null; }
    applyChatStage();
    if (!wasStage && on && !still) {
      chatEl.animate([{ opacity: 0, transform: 'translateY(10px) scale(0.985)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    }
  }
  function applyChatStage() {
    const on = chatOnStage();
    const mode = on ? `${textView ? 'text' : 'home'}${stageTiles ? '+tiles' : ''}` : '';
    appEl.classList.toggle('chat-stage', on);
    appEl.classList.toggle('text-view', Boolean(textView));
    appEl.classList.toggle('stage-tiles', on && stageTiles > 0);
    const closeBtn = $('btn-chat-close');
    const label = isDirect(textView) ? __('Fechar a conversa') : textView ? __('Fechar o canal') : __('Fechar chat');
    closeBtn.setAttribute('aria-label', label);
    closeBtn.dataset.tip = label;
    if (mode === stageWas) return;
    const left = stageWas && !on;
    stageWas = mode;
    // Alguém começou a transmitir: o chat volta para o lado, aparecendo uns segundos.
    if (left && chatOpen && !chatDocked && chatSide()) setChatShown(true, chatPeekMs());
    // A área das transmissões mudou de tamanho: os quadros se arrumam de novo.
    requestAnimationFrame(() => { layoutGrid(); notices.place(); });
    if (on) { markChatRead(); scrollChat(); }
  }

  // Abre um canal de texto, ou uma conversa direta, no meio da tela (as transmissões da sala
  // ficam numa coluna).
  function openTextChannel(room) {
    if (!me || !isTalk(room)) return;
    textView = room;
    showRoomChat(room);
    renderChatStage();
    renderRooms();
    if (!isTouch) chatInput.focus();
  }
  function closeTextChannel() {
    if (!textView) return;
    textView = null;
    showRoomChat(null);
    renderChatStage();
    renderRooms();
  }

  // O botão do chat: liga (aparece uns segundos) ou desliga.
  function setChat(open, { focus = false, peek = true } = {}) {
    chatOpen = open;
    if (!open && chatMediaOpen) setChatMedia(false);
    appEl.classList.toggle('show-chat', open);
    btnChat.classList.toggle('active', open);
    btnChat.setAttribute('aria-expanded', String(open));
    btnChat.setAttribute('aria-label', open ? __('Desligar o chat') : __('Ligar o chat'));
    try { localStorage.setItem('wss-chat', open ? '1' : '0'); } catch {}
    setChatShown(open && peek && !chatDocked, chatPeekMs());
    renderRoomChatButtons();
    renderChatStage();
    if (open) {
      if (chatVisible()) markChatRead();
      scrollChat();
      if (focus && !isTouch) chatInput.focus();
    } else if (chatEl.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    renderChatPin();
  }

  // Mostra (ou recolhe) o painel; hideAfter: recolhe sozinho depois disso, se o mouse não
  // estiver em cima e ninguém estiver digitando.
  function setChatShown(on, hideAfter = 0) {
    clearTimeout(chatTimer);
    chatTimer = null;
    chatShown = Boolean(on) && chatOpen;
    appEl.classList.toggle('chat-shown', chatShown);
    if (!chatShown && !chatDocked && chatSide() && chatEl.contains(document.activeElement)) document.activeElement.blur();
    if (chatShown) { markChatRead(); scrollChat(); }
    if (chatShown && hideAfter) scheduleChatHide(hideAfter);
  }
  // Digitando: com texto no campo (só o cursor lá, sem texto, não segura o painel).
  const chatTyping = () => document.activeElement === chatInput && chatInput.value.trim() !== '';
  function scheduleChatHide(ms) {
    clearTimeout(chatTimer);
    chatTimer = null;
    if (!ms) return; // Não recolher: espera o mouse passar por cima e sair
    chatTimer = setTimeout(() => {
      chatTimer = null;
      if (!chatShown || chatDocked) return;
      if (mouseOver(chatEl) || chatTyping() || chatPickerOpen() || linkPopFor) return; // em cima, digitando ou escolhendo reação: espera
      // Com uma imagem do chat aberta: fica, para a imagem voltar para a miniatura ao fechar.
      if (document.getElementById('image-view')?.open) { scheduleChatHide(1000); return; }
      setChatShown(false);
    }, ms);
  }

  // O alfinete do chat: fixa do lado; desfixar deixa ele aberto até o mouse sair de cima.
  const btnChatPin = $('btn-chat-pin');
  function renderChatPin() {
    appEl.classList.toggle('chat-docked', chatDocked);
    btnChatPin.classList.toggle('docked', chatDocked);
    btnChatPin.setAttribute('aria-pressed', String(chatDocked));
    const label = chatDocked ? __('Desfixar o chat') : __('Fixar o chat do lado');
    btnChatPin.title = label;
    btnChatPin.setAttribute('aria-label', label);
  }
  function setChatDocked(docked) {
    chatDocked = docked;
    try { localStorage.setItem('wss-chat-docked', docked ? '1' : '0'); } catch {}
    renderChatPin();
    setChatShown(!docked && chatOpen);
    if (!docked) scheduleChatHide(chatLeaveMs());
    layoutGrid(); // as transmissões ganham (ou perdem) o espaço do chat
  }
  btnChatPin.addEventListener('click', () => setChatDocked(!chatDocked));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && chatShown && !chatDocked && !document.querySelector('dialog[open]')) setChatShown(false);
  });
  chatEl.addEventListener('pointerenter', () => { if (chatShown) { clearTimeout(chatTimer); chatTimer = null; } });
  chatEl.addEventListener('pointerleave', (e) => { if (chatShown && !chatDocked && e.pointerType !== 'touch') scheduleChatHide(chatLeaveMs()); });
  // Mandou a mensagem (o campo esvaziou): volta a contar o tempo pra recolher.
  chatInput.addEventListener('input', () => {
    if (!chatShown || chatDocked) return;
    if (chatInput.value.trim()) { clearTimeout(chatTimer); chatTimer = null; } else if (!chatEl.matches(':hover')) scheduleChatHide(chatPeekMs());
  });
  chatEl.addEventListener('focusout', () => setTimeout(() => {
    if (chatShown && !chatDocked && !chatTyping() && !chatEl.matches(':hover')) scheduleChatHide(chatLeaveMs());
  }, 0));
  // Encostou o mouse na borda direita, com o chat ligado: ele aparece.
  document.addEventListener('pointermove', (e) => {
    if (!chatOpen || chatDocked || !chatSide() || appEl.hidden || document.fullscreenElement || e.pointerType === 'touch') return;
    if (e.clientX >= window.innerWidth - CHAT_EDGE_PX && !offWindow(e)) { if (!chatShown) setChatShown(true); else if (mouseAt.down) { clearTimeout(chatTimer); chatTimer = null; } return; }
    // Com o botão apertado, o pointerleave do chat pode não vir: vale a posição.
    if (chatShown && mouseAt.down && !chatTimer && !mouseOver(chatEl)) scheduleChatHide(chatLeaveMs());
  });

  // Largura do chat: arrastando a borda esquerda dele (fixado ou aparecendo).
  const CHAT_WIDTH = { min: 260, max: 600, base: 340 };
  const chatResize = $('chat-resize');
  function setChatWidth(px, save = false) {
    const width = Math.round(Math.min(CHAT_WIDTH.max, Math.max(CHAT_WIDTH.min, px)));
    appEl.style.setProperty('--chat-w', `${width}px`);
    if (save) try { localStorage.setItem('wss-chat-width', String(width)); } catch {}
    if (chatDocked) layoutGrid();
  }
  try { const saved = Number(localStorage.getItem('wss-chat-width')); if (saved) setChatWidth(saved); } catch {}
  chatResize.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !chatSide()) return;
    e.preventDefault();
    chatResize.setPointerCapture(e.pointerId);
    const right = chatEl.getBoundingClientRect().right;
    appEl.classList.add('chat-resizing');
    const move = (ev) => setChatWidth(right - ev.clientX);
    const end = (ev) => {
      chatResize.removeEventListener('pointermove', move);
      chatResize.removeEventListener('pointerup', end);
      chatResize.removeEventListener('pointercancel', end);
      appEl.classList.remove('chat-resizing');
      setChatWidth(right - ev.clientX, true);
    };
    chatResize.addEventListener('pointermove', move);
    chatResize.addEventListener('pointerup', end);
    chatResize.addEventListener('pointercancel', end);
  });
  chatResize.addEventListener('dblclick', () => setChatWidth(CHAT_WIDTH.base, true));

  // Coluna das transmissões ao lado do chat no meio da tela: arrastando a borda dela. O CSS
  // segura o mínimo e deixa ao menos 360px para o chat; os quadros se arrumam pelo
  // ResizeObserver da grade.
  const TILE_COL = { min: 240, chat: 360, base: 340 };
  const stageResize = $('stage-resize');
  const contentEl = document.querySelector('.content');
  function setTileCol(px, save = false) {
    const max = Math.max(TILE_COL.min, contentEl.clientWidth - TILE_COL.chat);
    const width = Math.round(Math.min(max, Math.max(TILE_COL.min, px)));
    appEl.style.setProperty('--tile-col', `${width}px`);
    if (save) try { localStorage.setItem('wss-tile-col', String(width)); } catch {}
  }
  try { const saved = Number(localStorage.getItem('wss-tile-col')); if (saved >= TILE_COL.min) appEl.style.setProperty('--tile-col', `${Math.round(saved)}px`); } catch {}
  stageResize.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stageResize.setPointerCapture(e.pointerId);
    const right = contentEl.getBoundingClientRect().right;
    appEl.classList.add('stage-resizing');
    const move = (ev) => setTileCol(right - ev.clientX);
    const end = (ev) => {
      stageResize.removeEventListener('pointermove', move);
      stageResize.removeEventListener('pointerup', end);
      stageResize.removeEventListener('pointercancel', end);
      appEl.classList.remove('stage-resizing');
      setTileCol(right - ev.clientX, true);
    };
    stageResize.addEventListener('pointermove', move);
    stageResize.addEventListener('pointerup', end);
    stageResize.addEventListener('pointercancel', end);
  });
  stageResize.addEventListener('dblclick', () => setTileCol(TILE_COL.base, true));

  function markChatRead() {
    const room = chatRoomId();
    if (!room) return;
    closeChatPreview();
    if (isDirect(room) && chatLastId > (roomSeen.get(room) || 0)) socket.emit('direct:seen', { room, id: chatLastId });
    roomSeen.set(room, chatLastId);
    roomUnread.set(room, 0);
    renderUnread();
  }

  const unreadText = (n) => (n > 99 ? '99+' : String(n));
  // O botão do chat (celular) conta a sua sala; cada sala da lista, a dela; a aba, todas.
  function renderUnread() {
    const mine = roomUnread.get(currentRoom?.id) || 0;
    chatUnreadEl.hidden = !mine;
    rollText(chatUnreadEl, unreadText(mine));
    let total = 0;
    for (const n of roomUnread.values()) total += n;
    document.title = total ? `(${total}) ${BASE_TITLE}` : BASE_TITLE;
    renderRoomChatButtons();
  }

  // O botão do chat de cada sala (na lista): aceso com o chat dela no painel, e as não lidas.
  function renderRoomChatButtons() {
    for (const talk of direct?.list() || []) {
      const item = direct.badge(talk.id);
      if (item) roomChatButtons.set(talk.id, item);
    }
    for (const [room, btn] of roomChatButtons) {
      const on = isTalk(room) ? textView === room : chatOpen && !textView && chatRoomId() === room;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
      const n = roomUnread.get(room) || 0;
      const badge = btn.querySelector('.room-unread');
      badge.hidden = !n;
      rollText(badge, unreadText(n));
    }
  }
  function roomChatButton(r) {
    const btn = el('button', 'icon-btn room-chat');
    btn.type = 'button';
    btn.append(icon('chat'), el('span', 'room-unread'));
    btn.dataset.tip = __('Chat');
    btn.setAttribute('aria-label', __('Chat da sala {name}', { name: r.name }));
    btn.addEventListener('click', (e) => { e.stopPropagation(); toggleRoomChat(r.id); });
    roomChatButtons.set(r.id, btn);
    return btn;
  }

  // O título do painel e o campo dizem de que sala é o chat (com mais de uma sala).
  const chatTitle = chatEl.querySelector('.chat-title');
  function renderChatTitle() {
    const talk = isDirect(chatRoomId()) ? direct?.get(chatRoomId()) : null;
    if (talk) {
      chatTitle.textContent = talk.name;
      chatInput.placeholder = talk.gone ? __('Essa conta não existe mais') : __('Mensagem para {name}', { name: talk.name });
      return;
    }
    const room = roomList.find((r) => r.id === chatRoomId());
    const name = room ? room.name : currentRoom?.name;
    if (room && room.kind === 'text') {
      chatTitle.textContent = `# ${name}`;
      chatInput.placeholder = __('Mensagem para #{name}', { name });
      return;
    }
    chatTitle.textContent = roomList.length > 1 && name ? __('Chat · {name}', { name }) : __('Chat');
    chatInput.placeholder = chatRoom && name ? __('Mensagem para {name}', { name }) : __('Mensagem');
  }

  // Mostra no painel o chat de uma sala (a sua: o histórico que já está aqui; outra: pede).
  let chatRequest = 0;
  function showRoomChat(room) {
    if (!me || !currentRoom) return;
    const next = !room || room === currentRoom.id ? null : room;
    if (next === chatRoom && chatList.childElementCount) return;
    chatRoom = next;
    renderChatTitle();
    renderRoomChatButtons();
    renderTyping();
    chatSearch?.close();
    if (chatMediaOpen) { chatMedia.replaceChildren(); loadChatMedia(); }
    const ask = ++chatRequest;
    if (!chatRoom) { loadChat(mobileChat.slice()); return; }
    loadChat([]);
    chatEmpty.hidden = true;
    socket.emit('chat:history', { room: chatRoom }, (res) => {
      if (ask !== chatRequest || !res || res.room !== chatRoom) return;
      if (res.error) { showChatError(res.error); if (textView === chatRoom) closeTextChannel(); else showRoomChat(null); return; }
      loadChat(res.chat || [], { more: res.more === true });
    });
  }

  // Canal de texto: rolando até o começo, vêm as mensagens de antes (e, no fim, o início do canal).
  let chatMore = false; // o servidor tem mensagens mais antigas que as do painel
  let chatNewer = false; // aberto num resultado da busca: há mais novas que ainda não estão aqui
  let chatLoadingMore = false;
  const chatTop = el('li', 'chat-top');
  function renderChatTop() {
    const text = isTalk(chatRoomId());
    chatTop.remove();
    if ((!text && !chatMore) || (!chatMore && !chatList.querySelector('.chat-msg'))) return;
    const name = roomNameOf(chatRoomId());
    chatTop.classList.toggle('is-loading', chatMore);
    chatTop.replaceChildren(chatMore ? el('span', 'chat-top-loading')
      : el('span', 'chat-top-start', isDirect(chatRoomId()) ? __('Início da conversa com {name}', { name }) : __('Início de #{name}', { name })));
    chatList.prepend(chatTop);
  }
  function loadMoreChat() {
    const room = chatRoomId();
    const first = chatList.querySelector('.chat-msg');
    if (!chatMore || chatLoadingMore || !first) return;
    chatLoadingMore = true;
    const ask = chatRequest;
    socket.emit('chat:history', { room, before: Number(first.dataset.id) }, (res) => {
      chatLoadingMore = false;
      if (ask !== chatRequest || !res || res.room !== room || res.error) return;
      chatMore = res.more === true;
      prependChat(res.chat || []);
      // Ainda no começo (a página foi curta): continua.
      if (chatMore && chatList.scrollTop < 200) requestAnimationFrame(loadMoreChat);
    });
  }
  chatList.addEventListener('scroll', () => { if (chatList.scrollTop < 200) loadMoreChat(); else if (chatNewer && chatAtBottom()) loadNewerChat(); }, { passive: true });
  // Aberto no meio do histórico (um resultado da busca): descendo, vêm as mais novas; o botão
  // volta direto para o fim. As mensagens que chegam só entram quando a lista alcança o fim.
  const chatToEnd = $('chat-to-end');
  function setChatNewer(on) {
    chatNewer = on;
    chatToEnd.hidden = !on;
  }
  function loadNewerChat() {
    const room = chatRoomId(), ask = chatRequest;
    if (!chatNewer || chatLoadingMore) return;
    chatLoadingMore = true;
    socket.emit('chat:history', { room, after: chatLastId }, (res) => {
      chatLoadingMore = false;
      if (ask !== chatRequest || !res || res.room !== room || res.error) return;
      const top = chatList.scrollTop;
      for (const msg of res.chat || []) if (msg.id > chatLastId) appendChatMessage(msg);
      chatList.scrollTop = top;
      setChatNewer(res.newer === true);
      if (!chatNewer && chatVisible()) markChatRead();
    });
  }
  function reloadChat() {
    const room = chatRoomId(), ask = ++chatRequest;
    socket.emit('chat:history', { room }, (res) => {
      if (ask !== chatRequest || !res || res.room !== room || res.error) return;
      loadChat(res.chat || [], { more: res.more === true });
      if (chatVisible()) markChatRead();
    });
  }
  chatToEnd.addEventListener('click', () => { reloadChat(); chatInput.focus(); });
  // Vai até uma mensagem: a que está na tela, ou a página em volta dela.
  function openMessage(id) {
    if (chatLine(id)) { jumpToMessage(id); return; }
    const room = chatRoomId(), ask = ++chatRequest;
    socket.emit('chat:history', { room, around: Number(id) }, (res) => {
      if (ask !== chatRequest || !res || res.room !== room || res.error) return;
      loadChat(res.chat || [], { more: res.more === true, newer: res.newer === true });
      if (chatLine(id)) requestAnimationFrame(() => jumpToMessage(id, { smooth: false }));
      else showChatError(__('Essa mensagem não está mais no chat.'));
    });
  }
  // Põe as mais antigas em cima sem tirar do lugar o que está na tela.
  function prependChat(older) {
    const height = chatList.scrollHeight, top = chatList.scrollTop;
    const current = [...chatList.children].filter((node) => node !== chatTop);
    const last = chatLast;
    chatList.replaceChildren();
    chatLast = null;
    for (const msg of older) appendChatMessage(msg);
    chatList.append(...current);
    chatLast = last;
    renderChatTop();
    chatList.scrollTop = top + (chatList.scrollHeight - height);
  }

  // O botão de uma sala na lista: abre o chat dela (ou fecha, se já é o que está na tela).
  function toggleRoomChat(room) {
    if (isTalk(room)) { if (textView === room) closeTextChannel(); else openTextChannel(room); return; }
    if (textView) closeTextChannel();
    const target = room === currentRoom?.id ? null : room;
    if (chatOpen && target === chatRoom && (chatOnStage() || chatDocked || chatShown || !chatSide())) { setChat(false); return; }
    showRoomChat(room);
    setChat(true, { focus: true });
  }

  const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const foldName = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const replyExcerpt = (text) => text.replace(/\s+/g, ' ').trim().slice(0, 140);

  // Reações à mão no chat (o servidor aceita qualquer emoji: os bots usam outros).
  const chatById = new Map(); // id -> mensagem (a mesma do histórico do celular)
  const chatLine = (id) => chatList.querySelector(`.chat-msg[data-id="${Number(id)}"]`);

  // Te citaram: @seu nick no texto ou uma resposta a uma mensagem sua.
  function mentionsMe(msg) {
    if (!me || !msg || msg.name === me.name) return false;
    if (msg.replyTo && msg.replyTo.name === me.name) return true;
    return new RegExp(`@${escapeRegExp(me.name)}(?![\\p{L}\\p{N}_])`, 'iu').test(msg.text || '');
  }

  // @nick de quem está (ou passou) na sala ou falou no chat aparece destacado no texto.
  const seenNames = new Set();
  function mentionPattern() {
    for (const u of users.values()) if (u.kind !== 'obs') seenNames.add(u.name);
    for (const r of roomList) for (const m of r.members || []) seenNames.add(m.name);
    const names = new Set(seenNames);
    for (const m of chatById.values()) {
      names.add(m.name);
      if (m.replyTo) names.add(m.replyTo.name);
    }
    if (!names.size) return null;
    const list = [...names].sort((a, b) => b.length - a.length).map(escapeRegExp);
    return new RegExp(`@(?:${list.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  }

  function appendMentions(node, text, pattern) {
    let last = 0;
    if (pattern) {
      for (const match of text.matchAll(pattern)) {
        if (match.index > last) node.append(text.slice(last, match.index));
        const chip = el('span', 'chat-mention', match[0]);
        if (me && match[0].slice(1).toLowerCase() === me.name.toLowerCase()) chip.classList.add('is-me');
        node.append(chip);
        last = match.index + match[0].length;
      }
    }
    if (last < text.length) node.append(text.slice(last));
  }

  function linkify(node, text, pattern = null) {
    let last = 0;
    for (const match of text.matchAll(URL_PATTERN)) {
      const url = match[0].replace(/[.,;:!?)\]]+$/, ''); // pontuação colada no fim fica de fora
      if (match.index > last) appendMentions(node, text.slice(last, match.index), pattern);
      const link = el('a', null, url);
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const video = window.WssYouTubeLink?.link(url);
      if (video && youtubeTogether) link.dataset.yt = video.url;
      node.append(link);
      last = match.index + url.length;
    }
    if (last < text.length) appendMentions(node, text.slice(last), pattern);
  }

  const chatTime = (at) => new Date(at).toLocaleTimeString(WssI18n.times(), { hour: '2-digit', minute: '2-digit' });
  const timeNode = (name, at) => { const node = el('time', name, chatTime(at)); node.dataset.at = at; return node; };

  function scrollChat() {
    chatList.scrollTop = chatList.scrollHeight;
  }

  // Voltando da busca: a lista ficou escondida e pode ter perdido o fim.
  function scrollChatIfEnd() { if (!chatNewer) scrollChat(); }
  const chatAtBottom = () => chatList.scrollHeight - chatList.scrollTop - chatList.clientHeight < 80;

  function pushChatLine(li, { stick = false } = {}) {
    const atBottom = chatAtBottom();
    chatList.append(li);
    if (!isTalk(chatRoomId()) && !chatNewer) while (chatList.childElementCount > 200) chatList.firstElementChild.remove();
    chatEmpty.hidden = true;
    if (atBottom || stick) scrollChat();
  }

  // Mudou o tamanho de uma mensagem (reação, edição): quem estava no fim continua no fim.
  function keepChatBottom(change) {
    const atBottom = chatAtBottom();
    change();
    if (atBottom) scrollChat();
  }

  // A pessoa (ou a mensagem) com a cor do nome.
  const lookOf = (name) => [...users.values()].find((u) => u.name === name) || { name };

  // Mensagem só com imagem, clipe ou print: o que ela é, na língua de quem lê.
  const mediaText = (m) => (m.kind === 'files' ? __n(Number(m.count) || 2, '{n} arquivo', '{n} arquivos') : m.kind === 'file' ? m.name || __('Arquivo') : m.kind === 'images' ? __n(Number(m.count) || 2, '{n} imagem', '{n} imagens') : m.kind === 'clip' ? __('Clipe') : m.kind === 'print' ? __('Print') : __('Imagem'));

  function replyQuote(reply) {
    const quote = el('button', 'chat-reply');
    quote.type = 'button';
    quote.dataset.replyTo = String(reply.id);
    const name = el('span', 'chat-reply-name', reply.name);
    paintName(name, chatById.get(reply.id) || lookOf(reply.name), '75% 72%');
    quote.append(name, el('span', 'chat-reply-text'));
    paintQuote(quote, reply);
    return quote;
  }

  // O trecho citado (ou que a mensagem foi apagada).
  function paintQuote(quote, reply) {
    quote.classList.toggle('is-deleted', Boolean(reply.deleted));
    quote.querySelector('.chat-reply-text').textContent = reply.deleted ? __('Mensagem apagada') : reply.media ? mediaText(reply.media) : reply.text;
  }

  function renderChatBody(li, msg) {
    const body = li.querySelector('.chat-text');
    body.replaceChildren();
    // O comando de um bot: o /nome destacado, e o resto como texto.
    const command = msg.command && new RegExp(`^/${msg.command.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'iu').exec(msg.text || '');
    if (command) body.append(el('span', 'chat-command', command[0]));
    if (msg.text) linkify(body, command ? msg.text.slice(command[0].length) : msg.text, mentionPattern());
    li.querySelector('.chat-mosaic')?.remove();
    li.querySelector('.chat-image')?.remove();
    li.querySelector('.chat-share')?.remove();
    li.querySelector('.chat-files')?.remove();
    if (msg.files?.length && chatFiles) body.after(chatFiles.node(msg.files));
    if (msg.images?.length > 1) body.after(chatMosaicNode(msg.images, msg));
    else if (msg.image) body.after(chatImageNode(msg.image, msg));
    if (msg.share) body.after(shareCardNode(msg.share));
    if (msg.edited) body.append(el('span', 'chat-edited', __('editado')));
    li.classList.toggle('mention', mentionsMe(msg));
  }

  // Um número que muda rola (para cima quando sobe); sem o kit de movimento, só troca.
  function rollText(node, text) { if (window.WssMotion) window.WssMotion.roll(node, text); else node.textContent = text; }
  function renderReactions(li, msg) {
    // As contagens de antes: a que mudou rola até a nova.
    const before = new Map([...li.querySelectorAll('.chat-reaction')].map((c) => [c.dataset.emoji, c.querySelector('.chat-reaction-count')?.textContent]));
    li.querySelector('.chat-reactions')?.remove();
    const list = msg.reactions || [];
    if (!list.length) return;
    const row = el('div', 'chat-reactions');
    for (const r of list) {
      const mine = Boolean(me) && r.names.includes(me.name);
      const chip = el('button', 'chat-reaction');
      chip.type = 'button';
      chip.dataset.emoji = r.emoji;
      chip.classList.toggle('mine', mine);
      chip.setAttribute('aria-pressed', String(mine));
      chip.setAttribute('aria-label', `${r.emoji} ${r.names.join(', ')}`);
      const count = el('span', 'chat-reaction-count', before.get(r.emoji) ?? String(r.names.length));
      chip.append(el('span', 'chat-reaction-emoji', r.emoji), count);
      if (!before.has(r.emoji) && before.size) chip.classList.add('is-new');
      row.append(chip);
    }
    li.querySelector('.chat-text').after(row);
    for (const chip of row.children) rollText(chip.querySelector('.chat-reaction-count'), String(list.find((r) => r.emoji === chip.dataset.emoji).names.length));
  }

  function appendChatMessage(msg) {
    chatById.set(msg.id, msg);
    if (!isTalk(chatRoomId()) && !chatNewer) while (chatById.size > 400) chatById.delete(chatById.keys().next().value);
    const mine = Boolean(me) && msg.name === me.name;
    const grouped = !msg.replyTo && !msg.private && chatLast && !chatLast.private && chatLast.name === msg.name && msg.at - chatLast.at < 300000;
    pushChatLine(chatMessageNode(msg, grouped), { stick: mine && !chatNewer });
    chatLast = { name: msg.name, at: msg.at, private: Boolean(msg.private) };
    chatLastId = Math.max(chatLastId, msg.id);
    if (!chatTop.isConnected && isTalk(chatRoomId())) renderChatTop(); // a primeira mensagem
  }
  function chatMessageNode(msg, grouped) {
    const li = el('li', 'chat-msg');
    li.dataset.id = String(msg.id);
    li.classList.toggle('grouped', Boolean(grouped));
    li.classList.toggle('private', Boolean(msg.private));
    if (msg.replyTo) li.append(replyQuote(msg.replyTo));
    if (!grouped) {
      const meta = el('div', 'chat-meta');
      const name = el('span', 'chat-name', msg.name);
      paintName(name, msg, '75% 72%');
      meta.append(avatar(msg.name), name);
      if (msg.bot) meta.append(el('span', 'tag tag-bot', 'BOT'));
      if (msg.private) meta.append(el('span', 'chat-private', __('Só você vê')));
      meta.append(timeNode('chat-time', msg.at));
      li.append(meta);
    } else {
      li.append(timeNode('chat-side-time', msg.at));
    }
    li.append(el('div', 'chat-text'));
    renderChatBody(li, msg);
    renderReactions(li, msg);
    return li;
  }

  // Linha cinza de aviso (entrou, saiu, começou a transmitir). Fica só nesta página.
  const recentNotes = new Map();
  function chatNote(text) {
    if (chatRoom) return; // o painel está no chat de outra sala
    const now = Date.now();
    if (now - (recentNotes.get(text) || 0) < 120000) return; // OBS caindo e voltando não enche o chat
    recentNotes.set(text, now);
    const li = el('li', 'chat-note');
    li.append(el('span', null, text), timeNode('chat-time', now));
    pushChatLine(li);
    chatLast = null;
  }

  // Põe no painel o histórico do chat que ele mostra (chatRoomId).
  function loadChat(history, { more = false, newer = false } = {}) {
    chatList.replaceChildren();
    chatById.clear();
    chatMore = more;
    setChatNewer(newer);
    chatLoadingMore = false;
    closeChatPicker();
    setCompose(null);
    chatLast = null;
    chatLastId = 0;
    for (const msg of history) appendChatMessage(msg);
    chatEmpty.hidden = history.length > 0;
    const room = chatRoomId();
    const lastId = history.length ? history[history.length - 1].id : 0;
    if (newer) { /* no meio do histórico: as não lidas não mudam */ }
    else if (isDirect(room) && history.length) { if (chatVisible()) markChatRead(); }
    else {
      if (!roomSeen.has(room) || chatVisible()) roomSeen.set(room, lastId); // aberto pela primeira vez: conta como lido
      const seen = roomSeen.get(room);
      roomUnread.set(room, history.filter((m) => m.id > seen && m.name !== me.name).length);
    }
    renderUnread();
    renderChatTitle();
    renderChatTop();
    if (!newer) scrollChat();
  }

  // Entrou numa sala (ou chegou o histórico dela de novo): o celular e o painel com o chat dela.
  function loadRoomChat(history) {
    mobileChat = history.slice(-200);
    sceneChatChanged();
    chatRoom = null;
    chatRequest += 1;
    loadChat(history);
  }

  const roomOfChat = (data) => (data && typeof data.room === 'string' ? data.room : currentRoom?.id);
  // As cópias de uma mensagem aqui: a do painel e a do histórico do celular.
  function chatCopies(room, id) {
    const out = new Set();
    if (room === chatRoomId() && chatById.has(id)) out.add(chatById.get(id));
    if (room === currentRoom?.id) for (const m of mobileChat) if (m.id === id) out.add(m);
    return [...out];
  }

  socket.on('chat:message', (msg) => {
    if (!me || !msg) return;
    const room = roomOfChat(msg);
    const mine = room === currentRoom?.id;
    if (mine && !mobileChat.some((m) => m.id === msg.id)) {
      mobileChat.push(msg);
      if (mobileChat.length > 200) mobileChat.shift();
      sceneChatChanged();
    }
    const shown = room === chatRoomId();
    const talk = isDirect(room);
    clearTyping(room, msg.name);
    if (shown) {
      if (msg.id <= chatLastId) return;
      // No meio do histórico: a sua volta para o fim; a dos outros espera a lista chegar lá.
      if (chatNewer) { if (msg.name === me.name) reloadChat(); } else appendChatMessage(msg);
      if (msg.image) chatMediaChanged();
    }
    if (mine || talk) fsChatLine(msg);
    window.WssFestiveRoom?.cheer('message', talk ? null : msg.name, msg.id);
    if (msg.name === me.name) return;
    const visible = shown && chatVisible() && !chatNewer;
    if (visible && talk) markChatRead();
    else if (visible) roomSeen.set(room, msg.id);
    else {
      // Numa conversa direta, a conta já veio do servidor (direct:update).
      if (!talk) roomUnread.set(room, (roomUnread.get(room) || 0) + 1);
      renderUnread();
    }
    // Numa conversa direta, toda mensagem é para você: avisa como uma menção.
    const mention = talk || mentionsMe(msg);
    if (mention) sounds.play('mention');
    else if (!visible && mine) sounds.play('message');
    if (desktop && notifyPrefs.flash && !isQuiet() && (mine || mention) && (!visible || !document.hasFocus())) desktop.attention();
    // Chat fechado (ou em outra sala), com a sala na tela: a prévia, se ligada.
    const previewed = !visible && (mine || shown) && notifyPrefs.preview && !isQuiet() && onScreen() && !fullscreenTile();
    if (previewed) chatPreview(room, msg, mention);
    if (!mention && mine) notify('messages', { title: msg.name, body: messageSummary(msg), kind: 'mention', room });
    const mentionTitle = () => (talk ? msg.name : mine ? __('{name} marcou você', { name: msg.name }) : __('{name} marcou você em {room}', { name: msg.name, room: roomList.find((r) => r.id === room)?.name || __('outra sala') }));
    if (mention) notify('mentions', { title: mentionTitle(), body: messageSummary(msg), kind: 'mention', room },
      visible || previewed ? null : { id: `mention:${room}:${talk ? '' : msg.id}`, kind: talk ? 'chat' : 'mention', title: mentionTitle(), text: messageSummary(msg), onClick: () => openChatAt(room) });
  });

  let userPrefsReady = false; // as opções (userPrefs) nascem mais embaixo
  // ---------- "Jogando X": o jogo na frente (o app vê no Windows) vai para a lista ----------
  // Dá para esconder (Configurações › Aplicativo); fica neste app (wss-presence).
  let presenceOn = true;
  try { presenceOn = localStorage.getItem('wss-presence') !== '0'; } catch {}
  let gameInFront = null; // { name } do app
  let presenceSent = '';
  function syncPresence(force = false) {
    if (userPrefsReady) syncQuiet();
    if (!me) return;
    const live = localGame && localGame.kind === 'game' && localGame.live ? localGame.name : '';
    const playing = presenceOn ? (live || gameInFront?.name || '') : '';
    if (!force && playing === presenceSent) return;
    presenceSent = playing;
    socket.emit('presence', { playing: playing || null });
  }
  window.wssDesktop?.onGamePresence?.((value) => { gameInFront = value && typeof value.name === 'string' ? value : null; syncPresence(); });
  window.wssDesktop?.gamePresence?.().then((value) => { gameInFront = value && typeof value.name === 'string' ? value : null; syncPresence(); }).catch(() => {});
  function setPresence(on) {
    presenceOn = Boolean(on);
    try { localStorage.setItem('wss-presence', presenceOn ? '1' : '0'); } catch {}
    syncPresence();
    return presenceOn;
  }

  // ---------- notificações do Windows (app em segundo plano) ----------
  // Quais avisar ficam neste app (wss-notify); cada pessoa avisa de novo que está ao vivo só
  // depois de 2 minutos.
  const NOTIFY_DEFAULTS = { mentions: true, live: true, preview: true, messages: false, flash: true };
  let notifyPrefs = { ...NOTIFY_DEFAULTS };
  try { notifyPrefs = { ...NOTIFY_DEFAULTS, ...JSON.parse(localStorage.getItem('wss-notify') || '{}') }; } catch {}
  const liveNotified = new Map();

  // ---------- Configurações: o resto das escolhas (wss-prefs, neste navegador ou app) ----------
  // Os padrões repetem o comportamento de antes de cada opção existir.
  const CORNERS = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];
  const PREF_DEFAULTS = {
    festive: true, festival: '', clock: 'auto', fsHide: 2.5, chatPeek: 6, chatLeave: 1.2, spelling: false, // Aparência
    reactEmojis: [...WssEmoji.STREAM], chatEmojis: [...WssEmoji.CHAT], // Aparência › Reações
    micVolume: 100, voiceVolume: 100, outputStreams: 'same', outputSounds: 'same', cameraFps: 30, // Voz e vídeo
    dnd: 'off', noticeAt: 'top-right', noticeTime: 'normal', // Notificações
    watchVolume: 100, rememberVolume: true, autoYoutube: true, mouseShare: true, mouseSee: true, // Assistir
    clipToast: 'top-right', fileName: 'game-nick-date', clipSpace: 0, jpgQuality: 92, // Clipes e prints
    echo: true, noise: true, agc: true, output: '', camera: '720p', voiceInClips: true, voiceOnSwitch: true, // Voz e vídeo
    autoWatch: true, startMuted: true, watchQuality: DEFAULT_QUALITY, // Assistir
    systemKeys: true, gamepadLimit: 4, // Controle remoto
    chatText: 'normal', chatImages: 'show', chatGifs: 'always', // Aparência › Chat
    controlsAt: 'top', // Aparência › Barra de controles
    printFormat: 'png', saveNotify: true, clipGameFolder: false, clipVoice: true, // Clipes e prints
  };
  // festival: '' (a escolha escondida), 'auto' (as datas) ou uma data ligada antes da hora.
  const PREF_CHOICES = { festival: ['', 'auto', ...(window.WssFestive?.FESTIVALS || []).map((f) => f.id)], clock: ['auto', '24', '12'], fsHide: [1, 2.5, 5, 10, 0], chatPeek: [3, 6, 10, 20, 0], chatLeave: [0.3, 1.2, 3, 6], cameraFps: [30, 60],
    dnd: ['off', 'on', 'game'], noticeAt: CORNERS, noticeTime: ['short', 'normal', 'long'], clipToast: [...CORNERS, 'off'],
    fileName: window.wssClipNames.MODELS, clipSpace: [0, 5, 10, 20, 50, 100, 200, 500], jpgQuality: [80, 92, 100],
    camera: ['480p', '720p', '1080p'], watchQuality: Object.keys(PRESETS), chatText: ['small', 'normal', 'large'],
    chatImages: ['show', 'click'], chatGifs: ['always', 'hover'], printFormat: ['png', 'jpg'], controlsAt: ['top', 'bottom'] };
  const PREF_RANGES = { gamepadLimit: [1, 4], micVolume: [10, 200], voiceVolume: [0, 200], watchVolume: [5, 100] };
  const CAMERA_SIZES = { '480p': [854, 480], '720p': [1280, 720], '1080p': [1920, 1080] };
  let userPrefs = { ...PREF_DEFAULTS };
  try {
    const saved = JSON.parse(localStorage.getItem('wss-prefs') || '{}');
    if (saved && typeof saved === 'object') for (const key of Object.keys(PREF_DEFAULTS)) if (key in saved) userPrefs[key] = saved[key];
    userPrefs = cleanPrefs(userPrefs);
  } catch {}
  // As datas festivas da sala inteira (server/fest.js): quem sou eu aqui, o que faço e o que chega.
  const festLink = {
    id: () => (me && socket.connected && me.id === socket.id ? me.id : null),
    join: (festival) => socket.emit('fest:join', festival || null),
    act: (op, done) => (done ? socket.emit('fest:do', op, done) : socket.emit('fest:do', op)),
    listen: (fn) => socket.on('fest', fn),
    who: personMark,
  };
  window.WssFestiveRoom?.choose(() => (userPrefs.festival === 'auto' ? '' : userPrefs.festival));
  // Já na tela de entrada, com a hora certa do servidor.
  window.WssFestiveRoom?.ready.then(() => window.WssFestiveRoom.start({ check: () => { if (me) festiveFrame(); }, on: () => userPrefs.festive, link: festLink }));
  function cleanPrefs(value) {
    const out = { ...PREF_DEFAULTS };
    for (const [key, def] of Object.entries(PREF_DEFAULTS)) {
      const v = value[key];
      if (typeof def === 'boolean') out[key] = typeof v === 'boolean' ? v : def;
      else if (PREF_RANGES[key]) out[key] = Number.isInteger(v) && v >= PREF_RANGES[key][0] && v <= PREF_RANGES[key][1] ? v : def;
      else if (Array.isArray(def)) out[key] = WssEmoji.list(v, def.length) || def;
      else if (key.startsWith('output')) out[key] = typeof v === 'string' && v.length <= 300 ? v : def;
      else out[key] = PREF_CHOICES[key]?.includes(v) ? v : def;
    }
    return out;
  }
  function setPrefs(change = {}) {
    if (change.festival && change.festival !== 'auto') change = { festive: true, ...change }; // uma data ligada liga os efeitos
    const before = userPrefs;
    const next = cleanPrefs({ ...userPrefs, ...change });
    for (const key of Object.keys(change)) if (!(key in PREF_DEFAULTS) || JSON.stringify(next[key]) !== JSON.stringify(change[key])) throw new Error(__('Configuração inválida.'));
    userPrefs = next;
    try { localStorage.setItem('wss-prefs', JSON.stringify(userPrefs)); } catch {}
    const changed = (key) => before[key] !== userPrefs[key];
    // Filtros do microfone: na voz, pega o microfone de novo com eles.
    if ((changed('echo') || changed('noise') || changed('agc')) && (voice.joined || clipMic)) switchMic(micDevice);
    if (changed('output') || changed('outputStreams') || changed('outputSounds')) applySinkAll();
    if (changed('micVolume')) tuneMics();
    if (changed('voiceVolume')) for (const id of voicePeers.keys()) applyPeerVolume(id);
    if (changed('rememberVolume') && !userPrefs.rememberVolume) forgetStreamVolumes();
    if (changed('clock')) { WssI18n.clock(userPrefs.clock); repaintTimes(); }
    if (changed('spelling')) applySpelling();
    if (changed('noticeAt') || changed('noticeTime')) applyNotices();
    if (changed('dnd')) syncQuiet();
    if (changed('festive') || changed('festival')) window.WssFestiveRoom?.refresh?.();
    if (JSON.stringify([before.reactEmojis, before.chatEmojis]) !== JSON.stringify([userPrefs.reactEmojis, userPrefs.chatEmojis])) paintEmojis();
    if (changed('systemKeys')) {
      if (keysCaptured && desktop && typeof desktop.captureKeys === 'function') desktop.captureKeys(userPrefs.systemKeys).catch(() => {});
      syncKeyCapture();
    }
    if (changed('gamepadLimit')) sendGamepadLimit(true);
    if (changed('mouseShare') || changed('mouseSee')) hereHub.refresh({ hide: !userPrefs.mouseShare });
    if (changed('voiceInClips') && voice.joined) sendVoiceState();
    if (changed('clipVoice')) syncVoiceClip();
    if (changed('controlsAt')) applyControlsAt();
    applyChatPrefs();
    return { ...userPrefs };
  }
  // As saídas de áudio escolhidas: a da voz (e, sem outra escolha, de tudo), a das transmissões e
  // clipes e a dos sons da sala.
  const sinkOf = (kind) => { const v = kind === 'voice' ? userPrefs.output : userPrefs[kind === 'sounds' ? 'outputSounds' : 'outputStreams']; return (v === 'same' ? userPrefs.output : v) || ''; };
  const sinksChosen = () => Boolean(sinkOf('voice') || sinkOf('streams') || sinkOf('sounds'));
  function applySink(node) { if (typeof node.setSinkId === 'function') node.setSinkId(sinkOf(voiceAudio.contains(node) ? 'voice' : 'streams')).catch(() => {}); }
  function applySinkAll() {
    for (const node of document.querySelectorAll('audio, video')) applySink(node);
    sounds.setSink?.(sinkOf('sounds'));
    voiceBoost?.setSinkId?.(sinkOf('voice')).catch(() => {});
  }
  new MutationObserver((records) => {
    if (!sinksChosen()) return;
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      if (node.matches('audio, video')) applySink(node);
      for (const media of node.querySelectorAll?.('audio, video') || []) applySink(media);
    }
  }).observe(document.body, { childList: true, subtree: true });
  if (sinksChosen()) setTimeout(applySinkAll, 0);
  // Quando você transmite: quantas pessoas podem usar gamepad. O servidor guarda por conexão e
  // começa em 4; ao entrar, só manda quando a escolha é outra.
  function sendGamepadLimit(force = false) {
    if (!me || !socket.connected || (!force && userPrefs.gamepadLimit === 4)) return;
    socket.timeout(2500).emit('control:options', { gamepadPaused: sharingState.options.gamepadPaused, maxGamepads: userPrefs.gamepadLimit }, () => {});
  }
  // Chat: tamanho do texto; imagens e GIFs valem para as mensagens que chegarem.
  function applyChatPrefs() { document.documentElement.dataset.chatText = userPrefs.chatText; }
  applyChatPrefs();
  // As horas que já estão no chat, no formato novo.
  function repaintTimes() { for (const node of chatList.querySelectorAll('time[data-at]')) node.textContent = chatTime(Number(node.dataset.at)); }
  // Corretor ortográfico (só no app: no navegador, é o dele). O dicionário é o do Chromium; a palavra
  // errada clicada com o botão direito abre as sugestões no menu da sala.
  function applySpelling() {
    if (!desktop?.spelling) return;
    chatInput.spellcheck = userPrefs.spelling;
    desktop.spelling({ on: userPrefs.spelling }).catch(() => {});
  }
  if (userPrefs.spelling) setTimeout(applySpelling, 0);
  window.wssDesktop?.onSpelling?.(({ x, y, word, suggestions }) => {
    const field = document.activeElement;
    if (!field?.matches?.('input, textarea') || !imageTools) return;
    // A palavra clicada: a que o Chromium selecionou, ou a mais perto do cursor.
    const caret = field.selectionStart ?? 0;
    let at = field.value.slice(field.selectionStart, field.selectionEnd) === word ? caret : -1;
    if (at < 0) for (let i = field.value.indexOf(word); i >= 0; i = field.value.indexOf(word, i + 1)) if (at < 0 || Math.abs(i - caret) < Math.abs(at - caret)) at = i;
    if (at < 0) return;
    const put = (text) => { field.focus(); field.setSelectionRange(at, at + word.length); document.execCommand('insertText', false, text); };
    imageTools.popup(null, [...(suggestions.length ? suggestions.map((text) => ({ label: text, run: () => put(text) })) : [{ label: __('Sem sugestões'), disabled: true, run: () => {} }]),
      { sep: true }, { label: __('Adicionar ao dicionário'), run: () => { desktop.spelling({ learn: word }).catch(() => {}); field.focus(); } }], { at: { x, y } });
  });
  // Os avisos da sala: o canto e o tempo na tela.
  function applyNotices() { notices.configure({ at: userPrefs.noticeAt, scale: { short: 0.6, normal: 1, long: 2 }[userPrefs.noticeTime] }); }
  applyNotices();
  // Não perturbe: ligado, ou durante um jogo (o que você transmite ou o que está na frente). Sem
  // avisos, prévias, sons do que os outros fazem e sem piscar; a conta de não lidas continua.
  const playingNow = () => Boolean((localGame && localGame.kind === 'game' && localGame.live) || gameInFront);
  const isQuiet = () => userPrefs.dnd === 'on' || (userPrefs.dnd === 'game' && playingNow());
  function syncQuiet() {
    const btn = $('btn-dnd');
    btn.hidden = !isQuiet();
    btn.dataset.tip = userPrefs.dnd === 'on' ? __('Não perturbe ligado. Clique para desligar.') : __('Não perturbe: você está jogando');
  }
  $('btn-dnd').addEventListener('click', () => { if (userPrefs.dnd === 'on') setPrefs({ dnd: 'off' }); else openSettings('notifications'); });
  sounds.setQuiet?.(isQuiet);
  userPrefsReady = true;
  syncQuiet();
  // Com o app (ou a aba) na frente, o aviso aparece dentro dele (local); em segundo plano,
  // no Windows (só no app).
  // A janela do app minimizada ou na bandeja não conta como na frente (o app avisa; a página
  // não fica "hidden" sozinha nele).
  let windowShown = true;
  window.wssDesktop?.onWindowShown?.((on) => { windowShown = on; });
  window.wssDesktop?.windowShown?.().then((on) => { windowShown = on !== false; }, () => {});
  const onScreen = () => !document.hidden && windowShown;
  const inFront = () => onScreen() && document.hasFocus();
  function notify(kind, value, local) {
    if (!notifyPrefs[kind] || isQuiet()) return;
    if (inFront()) { if (local) notices.show(local); return; }
    window.wssDesktop?.notify?.(value);
  }
  // A prévia do chat fechado: as últimas mensagens de cada sala num aviso que some sozinho
  // (fica com o mouse em cima); clicar abre o chat nela.
  const previewLines = new Map(); // sala -> { lines, count, mention }
  const messageSummary = (msg) => String(msg.text || (msg.files?.length ? window.WssChatFiles.summary(msg.files) : msg.images?.length > 1 ? __n(msg.images.length, '{n} imagem', '{n} imagens') : msg.image ? __('Imagem') : msg.share ? (msg.share.kind === 'clip' ? __('Clipe') : __('Print')) : '')).slice(0, 200);
  function openChatAt(room) {
    if (isTalk(room)) { openTextChannel(room); return; }
    if (textView) closeTextChannel();
    if (!chatOpen) setChat(true, { focus: true });
    else if (!chatVisible()) setChatShown(true, chatPeekMs());
    if (room !== chatRoomId()) showRoomChat(room);
  }
  function chatPreview(room, msg, mention) {
    const id = `chat:${room}`;
    const last = notices.get(id) && previewLines.get(room) || { lines: [], count: 0, mention: false };
    last.lines = [...last.lines, { name: msg.name, color: nameFill(toneOf(msg.name, msg), '80% 72%'), text: messageSummary(msg) }].slice(-3);
    last.count += 1;
    last.mention = last.mention || mention;
    previewLines.set(room, last);
    const other = isDirect(room) ? __('Mensagem direta') : room !== currentRoom?.id ? roomList.find((r) => r.id === room)?.name || __('Outra sala') : '';
    const many = last.count > 1 ? __n(last.count, '{n} mensagem nova', '{n} mensagens novas') : '';
    notices.show({ id, kind: last.mention ? 'mention' : 'chat', title: [other, many].filter(Boolean).join(' · '), lines: last.lines,
      onClick: () => openChatAt(room), onClose: () => { if (!notices.get(id)) previewLines.delete(room); } });
  }
  // O chat apareceu: a prévia dele sai.
  function closeChatPreview() {
    const room = chatRoomId();
    if (room && chatVisible()) notices.close(`chat:${room}`);
  }
  function setNotify(key, on) {
    if (!Object.hasOwn(NOTIFY_DEFAULTS, key)) throw new Error(__('Aviso inválido.'));
    notifyPrefs = { ...notifyPrefs, [key]: Boolean(on) };
    try { localStorage.setItem('wss-notify', JSON.stringify(notifyPrefs)); } catch {}
    return { ...notifyPrefs };
  }
  window.wssDesktop?.onNotificationClick?.((value) => {
    if (value?.kind === 'mention' && value.room && me) openChatAt(value.room);
  });

  socket.on('chat:edited', (edit) => {
    if (!me || !edit || typeof edit.text !== 'string') return;
    const room = roomOfChat(edit);
    const copies = chatCopies(room, edit.id);
    if (!copies.length) return;
    const excerpt = replyExcerpt(edit.text);
    for (const msg of copies) {
      msg.text = edit.text;
      msg.edited = edit.edited;
    }
    if (room === currentRoom?.id) for (const m of mobileChat) if (m.replyTo && m.replyTo.id === edit.id) { m.replyTo.text = excerpt; delete m.replyTo.media; }
    if (room === currentRoom?.id) sceneChatChanged();
    if (room !== chatRoomId()) return;
    for (const m of chatById.values()) if (m.replyTo && m.replyTo.id === edit.id) { m.replyTo.text = excerpt; delete m.replyTo.media; }
    keepChatBottom(() => {
      const li = chatLine(edit.id);
      if (li) renderChatBody(li, chatById.get(edit.id));
      for (const quote of chatList.querySelectorAll(`.chat-reply[data-reply-to="${Number(edit.id)}"] .chat-reply-text`)) quote.textContent = excerpt;
    });
  });

  // Apagada: sai da lista (encolhendo) e a resposta a ela perde o trecho.
  socket.on('chat:deleted', (gone) => {
    if (!me || !gone || !Number.isFinite(gone.id)) return;
    const room = roomOfChat(gone);
    const scrub = (m) => { if (m.replyTo && m.replyTo.id === gone.id) { m.replyTo.text = ''; delete m.replyTo.media; m.replyTo.deleted = true; } };
    if (room === currentRoom?.id) {
      mobileChat = mobileChat.filter((m) => m.id !== gone.id);
      mobileChat.forEach(scrub);
      sceneChatChanged();
      window.WssMobileHost?.chatReset?.();
    }
    const unread = roomUnread.get(room) || 0;
    if (unread && gone.name !== me.name && gone.id > (roomSeen.get(room) || 0)) { roomUnread.set(room, unread - 1); renderUnread(); }
    if (room !== chatRoomId()) return;
    if (compose?.msg.id === gone.id) setCompose(null);
    if (actionsFor?.id === gone.id) { closeChatPicker(); imageTools?.closeMenus(); chatActions.remove(); actionsFor = null; }
    const was = chatById.get(gone.id);
    chatById.delete(gone.id);
    for (const m of chatById.values()) scrub(m);
    for (const quote of chatList.querySelectorAll(`.chat-reply[data-reply-to="${gone.id}"]`)) paintQuote(quote, { deleted: true });
    if (was?.image) chatMediaChanged();
    const li = chatLine(gone.id);
    if (!li) return;
    // A de baixo era do mesmo grupo: ganha o nome e a foto que estavam nesta.
    const next = li.nextElementSibling;
    if (!li.classList.contains('grouped') && next?.classList.contains('grouped') && chatById.has(Number(next.dataset.id))) next.replaceWith(chatMessageNode(chatById.get(Number(next.dataset.id)), false));
    if (li === chatList.lastElementChild) chatLast = null;
    li.classList.add('is-leaving');
    li.removeAttribute('data-id');
    const done = () => { li.remove(); chatEmpty.hidden = Boolean(chatList.querySelector('.chat-msg, .chat-note')); renderChatTop(); };
    if (motionOff()) { done(); return; }
    li.animate([{ height: `${li.offsetHeight}px`, opacity: 1 }, { height: '0px', opacity: 0, marginTop: '0px', paddingTop: '0px', paddingBottom: '0px' }],
      { duration: 200, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' }).finished.then(done, done);
  });

  // ---------- "Fulano está digitando" ----------
  // Quem digita avisa no máximo a cada 3 s; aqui o aviso some 6 s depois do último, quando a
  // mensagem chega ou quando a pessoa apaga o que escreveu.
  const typingEl = $('chat-typing');
  const typing = new Map(); // sala -> Map(nick -> timer)
  function clearTyping(room, name) {
    const list = typing.get(room);
    if (!list?.has(name)) return;
    clearTimeout(list.get(name));
    list.delete(name);
    if (room === chatRoomId()) renderTyping();
  }
  function renderTyping() {
    const names = [...(typing.get(chatRoomId())?.keys() || [])];
    typingEl.classList.toggle('is-on', names.length > 0);
    if (!names.length) return;
    const b = (name) => el('b', null, name);
    typingEl.replaceChildren(el('span', 'chat-typing-dots'), el('span', null));
    typingEl.lastChild.append(...(names.length === 1 ? WssI18n.nodes('{name} está digitando', { name: b(names[0]) })
      : names.length === 2 ? WssI18n.nodes('{a} e {b} estão digitando', { a: b(names[0]), b: b(names[1]) }) : [__('Várias pessoas estão digitando')]));
    typingEl.firstChild.append(el('i'), el('i'), el('i'));
  }
  socket.on('chat:typing', (msg) => {
    if (!me || !msg || typeof msg.name !== 'string' || msg.name === me.name) return;
    const room = roomOfChat(msg);
    if (!msg.on) { clearTyping(room, msg.name); return; }
    if (!typing.has(room)) typing.set(room, new Map());
    const list = typing.get(room), fresh = !list.has(msg.name);
    clearTimeout(list.get(msg.name));
    list.set(msg.name, setTimeout(() => clearTyping(room, msg.name), 6000));
    if (fresh && room === chatRoomId()) renderTyping();
  });
  let typingSent = { room: null, at: 0 };
  function tellTyping(input, room) {
    const on = Boolean(input.value.trim()) && !input.value.startsWith('/') && !(input === chatInput && compose?.mode === 'edit');
    if (!me || !room || (!on && !typingSent.at)) return;
    if (on && typingSent.room === room && Date.now() - typingSent.at < 3000) return;
    socket.emit('chat:typing', { room, on });
    typingSent = { room, at: on ? Date.now() : 0 };
  }
  chatInput.addEventListener('input', () => tellTyping(chatInput, chatRoomId()));

  socket.on('chat:reaction', (reaction) => {
    if (!me || !reaction || !Array.isArray(reaction.reactions)) return;
    const room = roomOfChat(reaction);
    for (const msg of chatCopies(room, reaction.id)) {
      if (reaction.reactions.length) msg.reactions = reaction.reactions;
      else delete msg.reactions;
    }
    const li = room === chatRoomId() ? chatLine(reaction.id) : null;
    if (li) keepChatBottom(() => renderReactions(li, chatById.get(reaction.id)));
  });

  socket.on('chat:cleared', (data) => {
    if (!me) return;
    const room = roomOfChat(data);
    roomUnread.set(room, 0);
    if (room === currentRoom?.id) { mobileChat = []; sceneChatChanged(); }
    if (room === chatRoomId()) loadChat([]);
    else renderUnread();
  });

  document.addEventListener('visibilitychange', () => {
    if (chatVisible()) markChatRead();
  });

  function showChatError(text) {
    chatError.textContent = text;
    chatError.hidden = false;
    clearTimeout(chatErrorTimer);
    chatErrorTimer = setTimeout(() => { chatError.hidden = true; }, 4000);
  }

  // ---------- responder, editar e reagir ----------

  const chatCompose = $('chat-compose');
  const chatComposeText = $('chat-compose-text');
  let compose = null; // { mode: 'reply' | 'edit', msg }

  function setCompose(next) {
    const wasEdit = compose && compose.mode === 'edit';
    compose = next && next.msg ? next : null;
    chatCompose.hidden = !compose;
    chatForm.classList.toggle('editing', Boolean(compose && compose.mode === 'edit'));
    if (!compose) {
      if (wasEdit) chatInput.value = '';
      return;
    }
    if (compose.mode === 'reply') {
      chatComposeText.replaceChildren(...WssI18n.nodes('Respondendo a {name}', { name: el('b', null, compose.msg.name) }));
    } else {
      chatComposeText.textContent = __('Editando mensagem');
      chatInput.value = compose.msg.text;
    }
    chatInput.focus();
    chatInput.setSelectionRange(chatInput.value.length, chatInput.value.length);
  }
  $('btn-chat-compose-close').addEventListener('click', () => { setCompose(null); chatInput.focus(); });

  // O que vai pro servidor sobre o chat do painel leva a sala, quando não é a sua.
  const withChatRoom = (data) => (chatRoom ? { ...data, room: chatRoom } : data);
  function reactTo(id, emoji) {
    socket.emit('chat:react', withChatRoom({ id, emoji }), (res) => { if (res && res.error) showChatError(res.error); });
  }

  function jumpToMessage(id, { smooth = true } = {}) {
    const li = chatLine(id);
    if (!li) return;
    li.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    li.classList.remove('flash');
    void li.offsetWidth;
    li.classList.add('flash');
  }

  // As ações aparecem em cima da mensagem com o mouse (no celular, tocando nela).
  const chatActions = el('div', 'chat-actions');
  const btnMsgReact = iconButton('smilePlus', __('Reagir'));
  const btnMsgReply = iconButton('reply', __('Responder'));
  const btnMsgEdit = iconButton('edit', __('Editar'));
  const btnMsgDelete = iconButton('trash', __('Apagar'));
  btnMsgDelete.classList.add('is-danger');
  chatActions.append(btnMsgReact, btnMsgReply, btnMsgEdit, btnMsgDelete);
  // Confirma no próprio botão: um menu com uma opção só.
  btnMsgDelete.addEventListener('click', (e) => {
    const msg = actionsFor;
    if (!msg || !imageTools) return;
    btnMsgDelete.classList.add('active');
    imageTools.popup(e, [{ label: msg.name === me?.name ? __('Apagar mensagem') : __('Apagar mensagem de {name}', { name: msg.name }), iconEl: icon('trash'), danger: true,
      run: () => socket.emit('chat:delete', withChatRoom({ id: msg.id }), (res) => { if (res && res.error) showChatError(res.error); }) }],
    { owner: btnMsgDelete, anchor: btnMsgDelete, onClose: () => { btnMsgDelete.classList.remove('active'); if (!chatList.matches(':hover')) hideChatActions(); } });
  });
  let actionsFor = null;

  function showChatActions(li) {
    const msg = li && chatById.get(Number(li.dataset.id));
    if (!msg || msg.private) return; // a resposta só para você não fica no chat: sem ações
    actionsFor = msg;
    btnMsgEdit.hidden = !(me && msg.name === me.name) || Boolean(msg.command);
    btnMsgDelete.hidden = !me || !(msg.name === me.name || (me.admin && !isDirect(chatRoomId())));
    li.append(chatActions);
  }
  function hideChatActions() {
    if (!chatPicker.hidden || btnMsgDelete.classList.contains('active')) return;
    chatActions.remove();
    actionsFor = null;
  }

  chatList.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const li = e.target.closest('.chat-msg');
    if (li && chatActions.parentElement !== li) showChatActions(li);
  });
  chatList.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') hideChatActions(); });
  chatList.addEventListener('click', (e) => {
    const chip = e.target.closest('.chat-reaction');
    if (chip) { reactTo(Number(chip.closest('.chat-msg').dataset.id), chip.dataset.emoji); return; }
    const quote = e.target.closest('.chat-reply');
    if (quote) { if (!quote.classList.contains('is-deleted')) openMessage(quote.dataset.replyTo); return; }
    if (!(isTouch || e.pointerType === 'touch') || e.target.closest('a, button, .chat-actions')) return;
    const li = e.target.closest('.chat-msg');
    if (li && chatActions.parentElement === li) hideChatActions();
    else showChatActions(li);
  });
  btnMsgReply.addEventListener('click', () => { if (actionsFor) setCompose({ mode: 'reply', msg: actionsFor }); hideChatActions(); });
  btnMsgEdit.addEventListener('click', () => { if (actionsFor) setCompose({ mode: 'edit', msg: actionsFor }); hideChatActions(); });

  const chatPicker = el('div', 'chat-picker motion-pop');
  chatPicker.hidden = true;
  chatPicker.setAttribute('role', 'menu');
  let pickerFor = null;
  // Os emojis de Configurações › Aparência › Reações: os do chat e os dos quadros abertos.
  const reactChoices = (s) => userPrefs.reactEmojis.map((emoji) => {
    const choice = el('button', 'react-choice', emoji);
    choice.type = 'button';
    choice.setAttribute('aria-label', emoji);
    choice.addEventListener('click', () => sendReaction(s.id, emoji));
    return choice;
  });
  function paintEmojis() {
    chatPicker.replaceChildren(...userPrefs.chatEmojis.map((emoji) => {
      const pick = el('button', 'chat-picker-emoji', emoji);
      pick.type = 'button';
      pick.setAttribute('role', 'menuitem');
      pick.addEventListener('click', () => {
        const msg = pickerFor;
        closeChatPicker();
        if (msg) reactTo(msg.id, emoji);
      });
      return pick;
    }));
    for (const s of [selfTile, ...markTiles()]) s?.tile?.querySelector('.react-pop')?.replaceChildren(...reactChoices(s));
    window.WssMobileHost?.changed?.();
  }
  paintEmojis();
  document.body.append(chatPicker);

  function openChatPicker(anchor) {
    if (!actionsFor) return;
    pickerFor = actionsFor;
    chatPicker.hidden = false;
    const a = anchor.getBoundingClientRect();
    const p = chatPicker.getBoundingClientRect();
    const left = Math.min(window.innerWidth - p.width - 8, Math.max(8, a.right - p.width));
    const above = a.top - p.height - 6;
    chatPicker.style.left = `${Math.round(left)}px`;
    chatPicker.style.top = `${Math.round(above >= 8 ? above : a.bottom + 6)}px`;
    chatPicker.querySelector('button').focus({ preventScroll: true });
  }
  function closeChatPicker() {
    if (chatPicker.hidden) return;
    chatPicker.hidden = true;
    pickerFor = null;
    if (!chatList.matches(':hover')) hideChatActions();
    if (chatShown && !chatDocked && !chatEl.matches(':hover')) scheduleChatHide(chatLeaveMs());
  }
  // O seletor fica fora do painel: aberto, o chat recolhível não recolhe.
  function chatPickerOpen() {
    return !chatPicker.hidden;
  }
  btnMsgReact.addEventListener('click', () => (chatPicker.hidden ? openChatPicker(btnMsgReact) : closeChatPicker()));
  document.addEventListener('pointerdown', (e) => {
    if (!chatPicker.hidden && !chatPicker.contains(e.target) && !btnMsgReact.contains(e.target)) closeChatPicker();
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !chatPicker.hidden) { e.stopPropagation(); closeChatPicker(); } }, true);
  chatList.addEventListener('scroll', closeChatPicker, { passive: true });
  window.addEventListener('resize', closeChatPicker);

  // ---------- link do YouTube no chat ----------

  // Com o mouse (ou o foco) no link, um popup embaixo dele: assistir na sala ou pôr na fila (só
  // vendo um YouTube em que você pode adicionar). No toque, tocar no link abre o popup, com o
  // link do site também.
  const linkPop = el('div', 'link-pop motion-pop');
  linkPop.hidden = true;
  linkPop.setAttribute('role', 'menu');
  document.body.append(linkPop);
  let linkPopFor = null; // o link com o popup aberto
  let linkPopTimer = null;
  let linkPopTouch = false;
  function fillLinkPop() {
    if (!linkPopFor) return;
    const url = linkPopFor.dataset.yt, href = linkPopFor.href;
    const items = [['play', __('Assistir agora'), () => youtubeTogether.watch(url)]];
    if (youtubeTogether.canQueue()) items.push(['plus', __('Adicionar à fila'), () => youtubeTogether.queue(url)]);
    if (linkPopTouch) items.push(['youtube', __('Abrir no YouTube'), () => window.open(href, '_blank', 'noopener,noreferrer')]);
    if (linkPop.childElementCount === items.length && linkPop.dataset.url === url) return;
    linkPop.dataset.url = url;
    linkPop.replaceChildren(...items.map(([sign, label, run]) => {
      const b = el('button', 'link-pop-item');
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      b.append(icon(sign), el('span', null, label));
      b.addEventListener('click', () => { closeLinkPop(); run(); });
      return b;
    }));
    placeLinkPop();
  }
  function placeLinkPop() {
    const a = linkPopFor.getBoundingClientRect(), w = linkPop.offsetWidth, h = linkPop.offsetHeight;
    const below = a.bottom + 5, fits = below + h <= window.innerHeight - 8;
    linkPop.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, a.left)))}px`;
    linkPop.style.top = `${Math.round(fits ? below : Math.max(8, a.top - h - 5))}px`;
    window.WssMotion?.originFrom(linkPop, { x: a.left + Math.min(40, a.width / 2), y: fits ? a.bottom : a.top });
  }
  function openLinkPop(link, { touch = false } = {}) {
    clearTimeout(linkPopTimer);
    if (linkPopFor === link) return;
    linkPopFor = link;
    linkPopTouch = touch;
    linkPop.replaceChildren();
    linkPop.hidden = false;
    fillLinkPop();
  }
  function closeLinkPop() {
    clearTimeout(linkPopTimer);
    if (!linkPopFor) return;
    linkPopFor = null;
    linkPop.hidden = true;
    if (chatShown && !chatDocked && !chatEl.matches(':hover')) scheduleChatHide(chatLeaveMs());
  }
  const ytLinkOf = (node) => node.closest?.('a[data-yt]');
  let linkPopOver = null; // o link em que o mouse está e que já foi visto: aberto, ou fechado de propósito
  function hoverLink(e) {
    const link = e.pointerType !== 'touch' && ytLinkOf(e.target);
    if (!link || (e.type === 'pointermove' && linkPopOver === link)) return;
    linkPopOver = link;
    clearTimeout(linkPopTimer);
    // Só de passagem para outro lugar, não abre.
    linkPopTimer = setTimeout(() => { if (link.isConnected && link.matches(':hover')) openLinkPop(link); }, 140);
  }
  chatEl.addEventListener('pointerover', hoverLink);
  chatEl.addEventListener('pointermove', hoverLink); // a conversa rolou com o mouse parado no link: mexer nele abre
  chatEl.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'touch' || !ytLinkOf(e.target) || ytLinkOf(e.target).contains(e.relatedTarget)) return;
    linkPopOver = null;
    clearTimeout(linkPopTimer);
    linkPopTimer = setTimeout(closeLinkPop, 260); // o tempo de o mouse chegar no popup
  });
  linkPop.addEventListener('pointerenter', () => clearTimeout(linkPopTimer));
  linkPop.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch') linkPopTimer = setTimeout(closeLinkPop, 260); });
  chatEl.addEventListener('click', (e) => {
    const link = ytLinkOf(e.target);
    if (!link || !(isTouch || e.pointerType === 'touch')) { if (link) closeLinkPop(); return; }
    e.preventDefault();
    const again = linkPopFor === link && linkPopTouch;
    closeLinkPop();
    if (!again) openLinkPop(link, { touch: true });
  });
  // Pelo teclado: o foco no link abre, a seta para baixo entra no popup e Esc volta para o link.
  let linkPopBack = false; // Esc devolveu o foco ao link: não abre de novo
  chatEl.addEventListener('focusin', (e) => { const link = ytLinkOf(e.target); if (link?.matches(':focus-visible') && !linkPopBack && !window.WssSpace?.fromMouse()) openLinkPop(link); });
  chatEl.addEventListener('focusout', (e) => { if (ytLinkOf(e.target) === linkPopFor && !linkPop.contains(e.relatedTarget) && !linkPop.matches(':hover')) closeLinkPop(); });
  document.addEventListener('keydown', (e) => {
    if (!linkPopFor) return;
    const inside = linkPop.contains(document.activeElement), items = [...linkPop.children], at = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const link = linkPopFor; closeLinkPop(); if (inside) { linkPopBack = true; link.focus(); linkPopBack = false; } }
    else if (e.key === 'ArrowDown' && document.activeElement === linkPopFor) { e.preventDefault(); e.stopPropagation(); items[0]?.focus(); }
    else if (inside && /^Arrow/.test(e.key)) { e.preventDefault(); e.stopPropagation(); items[(at + (/Right|Down/.test(e.key) ? 1 : items.length - 1)) % items.length].focus(); }
    else if (inside && e.key === 'Tab') closeLinkPop();
  }, true);
  document.addEventListener('pointerdown', (e) => { if (linkPopFor && !linkPop.contains(e.target) && !ytLinkOf(e.target)) closeLinkPop(); }, true);
  document.addEventListener('dragstart', closeLinkPop, true);
  chatList.addEventListener('scroll', () => { closeLinkPop(); linkPopOver = null; }, { passive: true });
  window.addEventListener('resize', closeLinkPop);
  // A mensagem saiu da tela (apagada, editada, outra sala): o popup vai junto.
  new MutationObserver(() => { if (linkPopFor && !linkPopFor.isConnected) closeLinkPop(); }).observe(chatList, { childList: true, subtree: true });

  // ---------- @ no campo do chat ----------

  // Digitou @: a lista de quem está na sala; clicar (ou Enter/Tab) completa o nick.
  // pool: quem pode ser citado (a sala do chat daquele campo).
  function attachMentions(input, host, pool = () => [...users.values()]) {
    const list = el('ul', 'mention-list motion-pop');
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    host.append(list);
    let found = [];
    let active = 0;
    let range = null; // do @ até o cursor
    let lastQuery = null;

    function close() {
      list.hidden = true;
      found = [];
      range = null;
      lastQuery = null;
    }
    function people(query) {
      const q = foldName(query);
      return pool()
        .filter((u) => u.kind !== 'obs' && !(me && (u.id === me.id || u.name === me.name)))
        .filter((u) => {
          const name = foldName(u.name);
          return name.startsWith(q) || (!q.includes(' ') && name.split(/[\s._-]+/).some((w) => w.startsWith(q)));
        })
        .sort((a, b) => a.name.localeCompare(b.name, WssI18n.locale()))
        .slice(0, 8);
    }
    function render() {
      list.replaceChildren(...found.map((u, i) => {
        const item = el('li', 'mention-item');
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(i === active));
        item.classList.toggle('active', i === active);
        const name = el('span', 'mention-name', u.name);
        paintName(name, u, '75% 72%');
        item.append(avatar(u.name), name);
        if (u.bot) item.append(el('span', 'tag tag-bot', 'BOT'));
        item.addEventListener('pointerdown', (e) => e.preventDefault()); // o campo continua com o foco
        item.addEventListener('click', () => pick(u));
        return item;
      }));
      list.hidden = false;
      list.children[active]?.scrollIntoView({ block: 'nearest' });
    }
    function update() {
      const caret = input.selectionStart ?? input.value.length;
      if (input.selectionEnd !== caret) return close();
      const m = /(?:^|\s)@([^@\n]{0,24})$/u.exec(input.value.slice(0, caret));
      if (!m) return close();
      const next = people(m[1]);
      if (!next.length) return close();
      if (m[1] !== lastQuery) active = 0;
      lastQuery = m[1];
      found = next;
      active = Math.min(active, found.length - 1);
      range = [caret - m[1].length - 1, caret];
      render();
    }
    function pick(user) {
      if (!range) return;
      const [from, to] = range;
      const rest = input.value.slice(to).replace(/^ /, '');
      input.value = `${input.value.slice(0, from)}@${user.name} ${rest}`;
      const at = from + user.name.length + 2;
      input.focus();
      input.setSelectionRange(at, at);
      close();
    }
    input.addEventListener('input', update);
    input.addEventListener('click', update);
    input.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) update(); });
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(); }, 120));
    input.addEventListener('keydown', (e) => {
      if (list.hidden || !found.length || e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length;
        render();
      } else if (e.key === 'Enter' || e.key === 'Tab') pick(found[active]);
      else if (e.key === 'Escape') close();
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    });
  }
  // No chat de outra sala, quem está nela (o que a lista das salas traz).
  const chatPeople = () => (isDirect(chatRoom) ? [direct?.get(chatRoom)].filter(Boolean) : chatRoom ? (roomList.find((r) => r.id === chatRoom)?.members || []) : [...users.values()]);
  attachMentions(chatInput, chatForm, chatPeople);

  // ---------- / no campo do chat: os comandos dos bots da sala ----------
  // A lista vem do servidor (chat:commands) e fica guardada por sala até mudar
  // (chat:commands-changed). Primeiro os comandos; escolhido um, as opções dele, com as
  // escolhas de cada uma (clique, setas e Tab ou Enter completam).
  const commandCache = new Map(); // sala -> lista, ou a promessa enquanto pede
  const commandInputs = new Set(); // os campos com a lista, para atualizar quando muda
  function roomCommands(room) {
    const cached = commandCache.get(room);
    if (Array.isArray(cached)) return cached;
    if (!cached && room) {
      commandCache.set(room, new Promise((resolve) => socket.emit('chat:commands', { room }, resolve)).then((res) => {
        if (commandCache.get(room) instanceof Promise) commandCache.set(room, Array.isArray(res?.commands) ? res.commands : []);
        for (const refresh of commandInputs) refresh();
      }));
    }
    return null;
  }
  socket.on('chat:commands-changed', (data) => {
    commandCache.delete(roomOfChat(data));
    for (const refresh of commandInputs) refresh(true);
  });
  socket.on('connect', () => commandCache.clear());

  const commandUsage = (c) => [`/${c.name}`, ...c.options.map((o) => (o.required ? `<${o.name}>` : `[${o.name}]`))].join(' ');
  // Onde o cursor está nas opções: a opção (index), o que já foi digitado nela e onde começa.
  function commandArgsState(command, text) {
    let rest = text, pos = 0;
    for (let i = 0; i < command.options.length; i += 1) {
      const option = command.options[i];
      if (i === command.options.length - 1 && ['string', 'user'].includes(option.type) && !option.choices) return { index: i, partial: rest, start: pos };
      if (rest.startsWith('"')) {
        const end = rest.indexOf('"', 1);
        const after = end < 0 ? '' : rest.slice(end + 1);
        if (end < 0 || !/^\s/.test(after)) return { index: i, partial: rest.slice(1, end < 0 ? undefined : end), start: pos };
        const gap = /^\s+/.exec(after)[0].length;
        pos += end + 1 + gap; rest = after.slice(gap);
        continue;
      }
      const m = /^(\S*)(\s+)?/.exec(rest);
      if (!m[2]) return { index: i, partial: m[1], start: pos };
      pos += m[0].length; rest = rest.slice(m[0].length);
    }
    return { index: command.options.length, partial: rest, start: pos };
  }

  function attachCommands(input, host, roomOf, people) {
    const list = el('ul', 'mention-list command-list');
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    host.append(list);
    let found = []; // [{ label, insert, command? }]
    let active = 0;
    let range = null; // o trecho que a escolha troca
    let lastKey = null;
    let shown = null; // o comando da linha de uso

    function close() {
      list.hidden = true;
      found = []; range = null; lastKey = null; shown = null;
    }
    function usageRow(command, current) {
      const row = el('li', 'command-usage');
      row.setAttribute('role', 'presentation');
      const line = el('div', 'command-usage-line');
      line.append(el('span', 'command-name', `/${command.name}`));
      command.options.forEach((o, i) => {
        const chip = el('span', 'command-opt', o.name);
        chip.classList.toggle('optional', !o.required);
        chip.classList.toggle('current', i === current);
        line.append(chip);
      });
      const option = command.options[current];
      row.append(line, el('div', 'command-desc', option ? option.description : command.description));
      return row;
    }
    function render() {
      const items = found.map((f, i) => {
        const item = el('li', 'mention-item command-item');
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(i === active));
        item.classList.toggle('active', i === active);
        if (f.command) {
          item.append(el('span', 'command-name', `/${f.command.name}`), el('span', 'command-desc', f.command.description), el('span', 'command-bot', f.command.bot));
        } else {
          if (f.user) item.append(avatar(f.label));
          item.append(el('span', 'mention-name', f.label));
        }
        item.addEventListener('pointerdown', (e) => e.preventDefault());
        item.addEventListener('click', () => pick(f));
        return item;
      });
      list.replaceChildren(...(shown ? [usageRow(shown.command, shown.index)] : []), ...items);
      list.hidden = false;
      list.children[active + (shown ? 1 : 0)]?.scrollIntoView({ block: 'nearest' });
    }
    function update() {
      const caret = input.selectionStart ?? input.value.length;
      if (input.selectionEnd !== caret || !input.value.startsWith('/')) return close();
      const before = input.value.slice(0, caret);
      if (/(?:^|\s)@[^@\n]{0,24}$/u.test(before) && !/^\/\S*$/.test(before)) return close(); // a lista do @ cuida
      const commands = roomCommands(roomOf());
      if (!commands || !commands.length) return close();
      const typing = /^\/(\S*)$/.exec(before);
      if (typing) {
        const q = foldName(typing[1]);
        const next = commands.filter((c) => foldName(c.name).startsWith(q)).slice(0, 25).map((c) => ({ label: c.name, command: c }));
        if (!next.length) return close();
        if (lastKey !== `c:${q}`) active = 0;
        lastKey = `c:${q}`;
        found = next; shown = null;
        active = Math.min(active, found.length - 1);
        range = [0, caret];
        return render();
      }
      const head = /^\/(\S+)(\s+)/.exec(before);
      if (!head) return close();
      const name = head[1].toLowerCase();
      const matches = commands.filter((c) => c.name === name || foldName(c.name) === foldName(name));
      if (!matches.length) return close();
      const command = matches.find((c) => c.to === input.commandTo) || matches[0];
      const argsAt = head[0].length;
      const state = commandArgsState(command, before.slice(argsAt));
      const option = command.options[state.index];
      const q = foldName(state.partial.replace(/^"/, '').replace(/^@/, ''));
      let next = [];
      if (option && (option.choices || option.type === 'boolean')) {
        const choices = option.choices || [{ name: 'sim' }, { name: __('não') }];
        next = choices.filter((c) => foldName(c.name).includes(q)).map((c) => ({ label: c.name, insert: c.name }));
      } else if (option && option.type === 'user') {
        next = people().filter((u) => u.kind !== 'obs').filter((u) => foldName(u.name).startsWith(q))
          .sort((a, b) => a.name.localeCompare(b.name, WssI18n.locale())).slice(0, 8).map((u) => ({ label: u.name, insert: u.name, user: true }));
      }
      const last = state.index === command.options.length - 1;
      for (const f of next) {
        if (f.user && last) f.insert = `@${f.insert}`;
        else if (/\s/.test(f.insert) && !(last && option.type === 'string' && !option.choices)) f.insert = `"${f.insert}"`;
      }
      const key = `o:${command.name}:${state.index}:${q}`;
      if (lastKey !== key) active = 0;
      lastKey = key;
      found = next;
      shown = { command, index: state.index };
      active = Math.min(active, Math.max(0, found.length - 1));
      range = [argsAt + state.start, caret];
      render();
    }
    function pick(f) {
      if (!range) return;
      const [from, to] = range;
      const rest = input.value.slice(to).replace(/^\S*\s?/, '');
      const text = f.command ? `/${f.command.name}` : f.insert;
      input.value = `${input.value.slice(0, from)}${text} ${rest}`;
      if (f.command) input.commandTo = f.command.to;
      const at = from + text.length + 1;
      input.focus();
      input.setSelectionRange(at, at);
      lastKey = null;
      update();
    }
    commandInputs.add((changed) => { if (changed || !list.hidden || document.activeElement === input) update(); });
    input.addEventListener('input', () => { if (!input.value.startsWith('/')) input.commandTo = null; update(); });
    input.addEventListener('click', update);
    input.addEventListener('keyup', (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) update(); });
    input.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== input) close(); }, 120));
    input.addEventListener('keydown', (e) => {
      if (list.hidden || e.isComposing) return;
      if (e.key === 'Escape') { close(); e.preventDefault(); e.stopImmediatePropagation(); return; }
      if (!found.length) return;
      const f = found[active];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        active = (active + (e.key === 'ArrowDown' ? 1 : -1) + found.length) % found.length;
        render();
      } else if (e.key === 'Tab') pick(f);
      else if (e.key === 'Enter') {
        // Já digitado por inteiro: o Enter manda (o comando sem opção obrigatória, ou a escolha).
        const caret = input.selectionStart ?? input.value.length;
        const typed = input.value.slice(range[0], caret).replace(/^\//, '').replace(/^"|"$/g, '').replace(/^@/, '');
        const whole = foldName(typed) === foldName(f.label) && (f.command ? !f.command.options.some((o) => o.required) : true);
        if (whole) { if (f.command) input.commandTo = f.command.to; close(); return; }
        pick(f);
      } else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    });
  }
  attachCommands(chatInput, chatForm, chatRoomId, chatPeople);

  function sendChat(input) {
    const text = input.value.trim();
    if (!me) return;
    const mode = input === chatInput ? compose : null;
    // Editando, os anexos da bandeja esperam a próxima mensagem.
    if (input === chatInput && chatAttachments.length && mode?.mode !== 'edit') { sendChatImage(text); return; }
    if (mode && mode.mode === 'edit') {
      if (!text) return;
      setCompose(null);
      socket.emit('chat:edit', withChatRoom({ id: mode.msg.id, text }), (res) => {
        if (!res || !res.error) return;
        if (!chatInput.value && !compose) { setCompose(mode); chatInput.value = text; }
        showChatError(res.error);
      });
      return;
    }
    if (!text) return;
    input.value = '';
    typingSent.at = 0;
    const replyTo = mode && mode.mode === 'reply' ? mode.msg.id : null;
    if (replyTo) setCompose(null);
    const other = input === chatInput && chatRoom;
    // O comando escolhido na lista vai para aquele bot (dois bots com o mesmo comando).
    const commandTo = text.startsWith('/') ? input.commandTo : null;
    input.commandTo = null;
    socket.emit('chat:send', replyTo || other || commandTo ? { text, ...(replyTo ? { replyTo } : {}), ...(other ? { room: chatRoom } : {}),
      ...(commandTo ? { command: { to: commandTo } } : {}) } : text, (res) => {
      if (!res || !res.error) return;
      if (!input.value) { input.value = text; input.commandTo = commandTo; }
      showChatError(res.error);
    });
  }

  // ---------- anexos do chat: colar, arrastar ou escolher; ficam na bandeja do campo ----------
  // Imagens e outros arquivos (chat-files.js), até 10 de uma vez, numa mensagem só. Cada uma tem o X para tirar; clicar nela (o lápis) abre o editor
  // (image-markup.js) e a editada entra no lugar. O + adiciona mais. Um arquivo
  // mostra o quanto já subiu, e o X cancela.
  const chatTray = $('chat-tray');
  const chatTrayAdd = $('chat-tray-add');
  let chatAttachments = []; // [{ blob, name, node, url (imagem) | file: true, control }]
  const CHAT_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  const CHAT_IMAGE_MAX = 8 * 1024 * 1024;
  const CHAT_ATTACH_MAX = 10;
  const motionOff = () => !!window.WssMotion?.reduced?.() || document.documentElement.hasAttribute('data-wss-economy');
  function attachChatImages(files) {
    const list = [...(files || [])].filter(Boolean);
    if (!list.length || !me) return;
    // Sem o envio de arquivos no servidor, só imagens.
    const isImage = (f) => CHAT_IMAGE_TYPES.includes(f.type);
    let problem = '';
    const images = list.filter((f) => {
      if (isImage(f)) return true;
      const error = fileLimitMb && chatFiles ? chatFiles.check(f) : __('Use PNG, JPG, WebP ou GIF.');
      problem ||= error;
      return !error;
    });
    if (!images.length) { showChatError(problem); return; }
    const room = CHAT_ATTACH_MAX - chatAttachments.length;
    const wasEmpty = !chatAttachments.length;
    for (const file of images.slice(0, Math.max(0, room))) {
      const att = isImage(file) ? { blob: file, url: URL.createObjectURL(file), name: file.name || __('Imagem colada') } : { blob: file, name: file.name || __('Arquivo'), file: true, control: {} };
      att.node = att.file ? chatTrayFile(att) : chatTrayItem(att);
      chatAttachments.push(att);
      chatTray.insertBefore(att.node, chatTrayAdd);
      if (!wasEmpty && !motionOff()) att.node.animate([{ opacity: 0, transform: 'scale(0.86)' }, { opacity: 1, transform: 'none' }], { duration: 190, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    }
    if (images.length > room) showChatError(__('Até {n} anexos por mensagem.', { n: CHAT_ATTACH_MAX }));
    else if (problem) showChatError(problem);
    paintChatTray(wasEmpty);
    chatTray.scrollLeft = chatTray.scrollWidth;
    chatInput.focus();
  }
  // Uma imagem na bandeja: a miniatura (clicar edita; o lápis aparece por cima) e o X.
  function chatTrayItem(att) {
    const item = el('div', 'chat-tray-item');
    item.setAttribute('role', 'listitem');
    const editable = att.blob.type !== 'image/gif' && !!window.WssImageMarkup;
    const open = el(editable ? 'button' : 'span', 'chat-tray-open');
    const img = el('img');
    img.alt = att.name;
    img.draggable = false;
    img.src = att.url;
    open.append(img);
    if (editable) {
      open.type = 'button';
      open.setAttribute('aria-label', __('Editar {name}', { name: att.name }));
      const pencil = icon('edit');
      pencil.classList.add('chat-tray-pencil');
      open.append(pencil);
      open.addEventListener('click', () => editChatAttachment(att));
    }
    item.append(open, chatTrayRemove(att));
    return item;
  }
  function chatTrayRemove(att) {
    const remove = el('button', 'chat-tray-remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', __('Tirar {name}', { name: att.name }));
    remove.dataset.tip = __('Tirar');
    remove.append(icon('close'));
    remove.addEventListener('click', () => { att.control?.abort?.(); removeChatAttachments([att]); chatInput.focus(); });
    return remove;
  }
  // Um arquivo na bandeja: a extensão, o nome e o tamanho; subindo, a barra enche embaixo.
  function chatTrayFile(att) {
    const item = el('div', 'chat-tray-item is-file');
    item.setAttribute('role', 'listitem');
    const text = el('span', 'chat-tray-file');
    text.append(el('b', null, att.name), el('small', null, window.WssChatFiles.size(att.blob.size)));
    const bar = el('span', 'chat-tray-bar');
    item.append(chatFiles.tile(att.name), text, bar, chatTrayRemove(att));
    att.progress = (value) => bar.style.setProperty('--done', String(value));
    return item;
  }
  async function editChatAttachment(att) {
    if (!window.WssImageMarkup || chatImageSending) return;
    const marked = await window.WssImageMarkup.open(att.blob);
    if (marked && chatAttachments.includes(att)) {
      URL.revokeObjectURL(att.url);
      att.blob = marked;
      att.url = URL.createObjectURL(marked);
      att.sent = null;
      att.node.querySelector('img').src = att.url;
    }
    chatInput.focus();
  }
  function removeChatAttachments(list, { animate = true } = {}) {
    const gone = list.filter((att) => chatAttachments.includes(att));
    if (!gone.length) return;
    chatAttachments = chatAttachments.filter((att) => !gone.includes(att));
    const last = !chatAttachments.length;
    for (const att of gone) {
      if (att.url) URL.revokeObjectURL(att.url);
      // A miniatura encolhe e as do lado vêm ocupar o lugar (a bandeja inteira fecha se era a última).
      if (!animate || motionOff()) { att.node.remove(); continue; }
      if (last) continue; // sai junto com a bandeja
      const node = att.node;
      node.style.pointerEvents = 'none';
      const w = node.offsetWidth;
      node.animate([{ opacity: 1, transform: 'none', width: `${w}px` }, { opacity: 0, transform: 'scale(0.86)', width: '0px', marginRight: '-8px' }],
        { duration: 180, easing: 'cubic-bezier(0.4, 0, 1, 1)' }).finished.then(() => node.remove(), () => node.remove());
    }
    paintChatTray(false, animate);
  }
  // Mostra ou esconde a bandeja (crescendo e encolhendo dentro do campo) e o + quando cabe mais.
  let chatTrayAnim = null;
  function paintChatTray(opening = false, animate = true) {
    const any = chatAttachments.length > 0;
    chatTrayAdd.hidden = chatAttachments.length >= CHAT_ATTACH_MAX;
    chatForm.classList.toggle('has-attachments', any);
    if (any === !chatTray.hidden && !opening) return;
    chatTrayAnim?.cancel();
    chatTrayAnim = null;
    if (any) {
      clearTrayItems();
      chatTray.hidden = false;
      if (!animate || motionOff()) return;
      const h = chatTray.offsetHeight;
      chatTrayAnim = chatTray.animate([{ height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px' }, { height: `${h}px`, opacity: 1 }],
        { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
      return;
    }
    if (!animate || motionOff()) { chatTray.hidden = true; clearTrayItems(); return; }
    const h = chatTray.offsetHeight;
    chatTrayAnim = chatTray.animate([{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0, paddingTop: '0px', paddingBottom: '0px' }],
      { duration: 180, easing: 'cubic-bezier(0.4, 0, 1, 1)' });
    const anim = chatTrayAnim;
    anim.finished.then(() => { if (chatTrayAnim !== anim || chatAttachments.length) return; chatTray.hidden = true; clearTrayItems(); chatTrayAnim = null; }, () => {});
  }
  const clearTrayItems = () => { for (const node of chatTray.querySelectorAll('.chat-tray-item')) if (!chatAttachments.some((att) => att.node === node)) node.remove(); };
  const clearChatAttachments = (opts) => removeChatAttachments(chatAttachments.slice(), opts);
  // Na bandeja, a rodinha anda para os lados.
  chatTray.addEventListener('wheel', (e) => {
    if (chatTray.scrollWidth <= chatTray.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    chatTray.scrollLeft += e.deltaY;
  }, { passive: false });
  // Grande demais: diminui (o maior lado até 2560 px) em WebP. O GIF vai como está (animado).
  async function prepareChatImage(blob) {
    if (blob.type === 'image/gif') {
      if (blob.size > CHAT_IMAGE_MAX) throw new Error(__('O GIF pode ter até 8 MB.'));
      return blob;
    }
    const bitmap = await createImageBitmap(blob);
    const side = Math.max(bitmap.width, bitmap.height);
    if (blob.size <= 3 * 1024 * 1024 && side <= 4096) { bitmap.close?.(); return blob; }
    const scale = Math.min(1, 2560 / side);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const out = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    if (!out || out.size > CHAT_IMAGE_MAX) throw new Error(__('A imagem é grande demais.'));
    return out;
  }
  let chatImageSending = false;
  async function sendChatImage(text) {
    if (chatImageSending) return;
    const batch = chatAttachments.slice();
    if (!batch.length) return;
    const mode = compose && compose.mode === 'reply' ? compose : null;
    const other = chatRoom;
    chatImageSending = true;
    chatForm.classList.add('sending');
    for (const att of batch) att.node.classList.add('is-uploading');
    try {
      // Uma de cada vez: o servidor autoriza um upload por vez para cada conexão.
      const images = [], files = [];
      for (const att of batch) {
        if (!chatAttachments.includes(att)) continue; // tirado enquanto os outros subiam
        if (att.file) {
          att.sent ||= await chatFiles.upload(att.blob, att.name, { onProgress: att.progress, control: att.control });
          files.push({ url: att.sent.url });
        } else {
          const image = att.sent || await sendImageAsset('chat', await prepareChatImage(att.blob));
          if (image.error) throw new Error(image.error);
          att.sent = image;
          images.push({ url: image.url, width: image.width, height: image.height });
        }
        att.node.classList.remove('is-uploading');
      }
      if (!images.length && !files.length) return;
      const res = await new Promise((resolve) => socket.emit('chat:send', { text, ...(images.length === 1 ? { image: images[0] } : images.length ? { images } : {}), ...(files.length ? { files } : {}),
        ...(mode ? { replyTo: mode.msg.id } : {}), ...(other ? { room: other } : {}) }, resolve));
      if (res && res.error) throw new Error(res.error);
      removeChatAttachments(batch);
      if (chatInput.value.trim() === text) chatInput.value = '';
      if (mode) setCompose(null);
    } catch (error) {
      if (error.name !== 'AbortError') showChatError(error.message || __('Não foi possível enviar o anexo.'));
    } finally {
      for (const att of batch) att.node.classList.remove('is-uploading');
      chatImageSending = false;
      chatForm.classList.remove('sending');
    }
  }
  // O botão e a escolha dizem o que dá para mandar: arquivos ou, com eles desligados no painel,
  // só imagens.
  function renderAttachButton() {
    const any = Boolean(fileLimitMb && chatFiles), label = any ? __('Anexar arquivo') : __('Mandar imagem');
    for (const [btn, text] of [[$('chat-image-btn'), label], [chatTrayAdd, any ? __('Adicionar arquivo') : __('Adicionar imagem')]]) {
      btn.dataset.tip = text;
      btn.setAttribute('aria-label', text);
    }
    $('chat-image-btn').classList.toggle('is-any', any);
    $('chat-image-file').accept = any ? '' : CHAT_IMAGE_TYPES.join(',');
  }
  const pickChatImages = () => { $('chat-image-file').value = ''; $('chat-image-file').click(); };
  $('chat-image-btn').addEventListener('click', pickChatImages);
  chatTrayAdd.addEventListener('click', pickChatImages);
  $('chat-image-file').addEventListener('change', () => attachChatImages($('chat-image-file').files));
  chatInput.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.items || [])].filter((item) => item.kind === 'file' && (fileLimitMb || CHAT_IMAGE_TYPES.includes(item.type))).map((item) => item.getAsFile());
    if (!files.length) return;
    e.preventDefault();
    attachChatImages(files);
  });
  chatEl.addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer?.items || [])].some((item) => item.kind === 'file')) return;
    e.preventDefault();
    chatEl.classList.add('drop-target');
  });
  chatEl.addEventListener('dragleave', (e) => { if (!chatEl.contains(e.relatedTarget)) chatEl.classList.remove('drop-target'); });
  chatEl.addEventListener('drop', (e) => {
    chatEl.classList.remove('drop-target');
    const files = [...(e.dataTransfer?.files || [])];
    if (!files.length) return;
    e.preventDefault();
    attachChatImages(files);
  });
  // A imagem na mensagem: miniatura no tamanho certo desde o começo (a lista não pula) e,
  // clicando, ela inteira por cima da sala. Botão direito: o menu da imagem (image-tools.js).
  function chatImageNode(image, msg = null) {
    const button = el('button', 'chat-image');
    button.type = 'button';
    button.imageData = { ...image, author: msg?.name || '', at: msg?.at || 0 };
    button.addEventListener('contextmenu', (e) => imageTools?.menu(e, chatImageItem(button.imageData), { view: () => openChatImage(button) }));
    dragOut(button, () => chatImageItem(button.imageData));
    button.setAttribute('aria-label', __('Ver a imagem'));
    const ratio = image.width / image.height;
    const width = Math.round(Math.min(260, image.width, 200 * ratio));
    button.style.width = `${width}px`;
    button.style.aspectRatio = `${image.width} / ${image.height}`;
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    // Carregando: um brilho passa pela miniatura; chegou (e demorou), aparece desembaçando.
    let since = 0;
    const loaded = (node) => {
      const waited = button.classList.contains('motion-loading') && performance.now() - since > 80;
      button.classList.add('is-loaded');
      button.classList.remove('motion-loading');
      if (waited) node?.classList.add('motion-reveal');
    };
    img.addEventListener('load', () => loaded(img), { once: true });
    img.addEventListener('error', () => button.classList.remove('motion-loading'), { once: true });
    button.append(img);
    const gif = /\.gif(?:$|\?)/i.test(image.url);
    // GIF só ao passar o mouse: parado, o primeiro quadro num canvas; em cima, o GIF.
    const still = () => {
      const canvas = el('canvas', 'chat-image-still');
      const first = new Image();
      first.onload = () => { canvas.width = first.naturalWidth; canvas.height = first.naturalHeight; canvas.getContext('2d').drawImage(first, 0, 0); loaded(canvas); };
      first.onerror = () => button.classList.remove('motion-loading');
      first.src = image.url;
      button.append(canvas);
      img.hidden = true;
      button.addEventListener('pointerenter', () => { img.src = image.url; img.hidden = false; canvas.hidden = true; });
      button.addEventListener('pointerleave', () => { img.hidden = true; canvas.hidden = false; img.removeAttribute('src'); });
    };
    const show = () => {
      since = performance.now();
      button.classList.add('motion-loading');
      if (gif && userPrefs.chatGifs === 'hover') still(); else img.src = image.url;
    };
    if (userPrefs.chatImages === 'click') {
      button.classList.add('is-hidden');
      button.append(el('span', 'chat-image-veil', gif ? 'GIF' : __('Imagem')));
      button.setAttribute('aria-label', __('Mostrar a imagem'));
      button.addEventListener('click', () => {
        if (button.classList.contains('is-hidden')) {
          button.classList.remove('is-hidden'); button.querySelector('.chat-image-veil')?.remove();
          button.setAttribute('aria-label', __('Ver a imagem')); show();
        } else openChatImage(button);
      });
    } else {
      show();
      button.addEventListener('click', () => openChatImage(button));
    }
    return button;
  }
  // Várias imagens numa mensagem: o mosaico. Duas lado a lado, três com uma grande, quatro ou
  // mais em 2×2 com "+N" na quarta. O visualizador passa por todas, na ordem; as que passam de
  // quatro ficam escondidas na grade. Com as imagens escondidas, mostrar uma mostra todas.
  function chatMosaicNode(images, msg) {
    const box = el('div', `chat-mosaic n${Math.min(images.length, 4)}`);
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', __n(images.length, '{n} imagem', '{n} imagens'));
    images.forEach((image, i) => {
      const tile = chatImageNode(image, msg);
      tile.style.width = '';
      tile.style.aspectRatio = '';
      if (i >= 4) tile.classList.add('is-extra');
      if (i === 3 && images.length > 4) {
        tile.append(el('span', 'chat-mosaic-more', `+${images.length - 4}`));
        if (!tile.classList.contains('is-hidden')) tile.setAttribute('aria-label', __('Ver as {images} imagens', { images: images.length }));
      }
      box.append(tile);
    });
    // Depois do clique (a que foi clicada se mostra sozinha), as outras também.
    let revealing = false;
    box.addEventListener('click', (e) => {
      const tile = e.target.closest('.chat-image');
      if (revealing || !tile?.classList.contains('is-hidden')) return;
      setTimeout(() => {
        revealing = true;
        for (const other of box.querySelectorAll('.chat-image.is-hidden')) if (other !== tile) other.click();
        revealing = false;
      });
    }, true);
    return box;
  }
  // No app: arrastar a imagem para fora (área de trabalho, Discord, uma pasta) como arquivo, com
  // o mesmo nome de quando salva. Ao apertar o mouse o app já prepara o arquivo.
  function dragOut(node, item) {
    const bridge = window.wssDesktop;
    if (!bridge?.prepareDrag || !bridge.startDrag) return;
    node.draggable = true;
    let ready = null;
    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || ready) return;
      const it = item();
      ready = fetch(it.url, { cache: 'force-cache' }).then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((buf) => (buf ? bridge.prepareDrag({ data: new Uint8Array(buf), name: it.stem }) : null)).catch(() => null);
      ready.then((file) => { if (!file) ready = null; });
    });
    node.addEventListener('dragstart', (e) => {
      e.preventDefault();
      ready?.then((file) => { if (file) bridge.startDrag({ file }); });
    });
  }
  // A imagem para o menu e o visualizador: quem mandou, quando, e o nome do arquivo ao salvar.
  const fullDate = (t) => { const d = new Date(t); return `${d.toLocaleDateString(WssI18n.locale())} ${d.toLocaleTimeString(WssI18n.times(), { hour: '2-digit', minute: '2-digit' })}`; };
  function chatImageItem(d) {
    return { url: d.url, width: d.width, height: d.height, noun: 'imagem', title: d.author || '', subtitle: d.at ? fullDate(d.at) : '',
      stem: window.wssClipNames.file('', d.author || __('Imagem'), new Date(d.at || Date.now()), { model: 'game-nick-date' }).replace(/\.mp4$/i, '') };
  }
  // Abrir uma imagem do chat: o visualizador passa pelas outras da mesma conversa (← e →).
  function openChatImage(button) {
    const list = button.closest('ol, ul, .chat-list') || chatEl;
    const all = [...list.querySelectorAll('.chat-image')].filter((b) => b.imageData);
    const at = Math.max(0, all.indexOf(button));
    // As escondidas do mosaico voltam para a quarta miniatura (a do "+N").
    imageViewer?.open(all.map((b) => chatImageItem(b.imageData)), at, { thumb: (i) => (all[i].classList.contains('is-extra') ? all[i].parentElement.children[3] : all[i]) });
  }

  // ---------- imagens da conversa ----------
  // O botão do topo do chat troca as mensagens pela grade das imagens daquela conversa, por dia
  // (num canal de texto, também as do histórico em arquivo). Cada uma abre no visualizador, com
  // o menu do botão direito e, no app, arrasta para fora.
  const chatMediaBtn = $('btn-chat-images');
  const chatMedia = $('chat-media');
  let chatMediaAsk = 0;
  let chatMediaTimer = null;
  const mediaDay = (t) => {
    const d = new Date(t); const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((start(new Date()) - start(d)) / 86400000);
    return days === 0 ? __('Hoje') : days === 1 ? __('Ontem') : d.toLocaleDateString(WssI18n.locale(), { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
  };
  function setChatMedia(on) {
    chatMediaOpen = on;
    if (on) chatSearch?.close();
    clearTimeout(chatMediaTimer);
    chatEl.classList.toggle('media-open', on);
    chatMedia.hidden = !on;
    chatMediaBtn.setAttribute('aria-pressed', String(on));
    if (on) { loadChatMedia(); chatMedia.focus({ preventScroll: true }); }
    else { chatMediaAsk += 1; chatMedia.replaceChildren(); scrollChat(); }
  }
  function loadChatMedia() {
    const ask = ++chatMediaAsk;
    if (!chatMedia.childElementCount) chatMedia.replaceChildren(el('p', 'chat-media-empty', __('Carregando…')));
    socket.timeout(10000).emit('chat:images', { room: chatRoomId() }, (err, res) => {
      if (ask !== chatMediaAsk || !chatMediaOpen) return;
      if (err || !res || res.error || !Array.isArray(res.images)) { chatMedia.replaceChildren(el('p', 'chat-media-empty', __('Não foi possível carregar as imagens. Tente de novo.'))); return; }
      renderChatMedia(res.images);
    });
  }
  function renderChatMedia(list) {
    if (!list.length) { chatMedia.replaceChildren(el('p', 'chat-media-empty', __('Nenhuma imagem nesta conversa.'))); return; }
    const items = list.map((img) => chatImageItem({ url: img.url, width: img.width, height: img.height, author: img.name, at: img.at }));
    const thumbs = [];
    const open = (i) => imageViewer?.open(items, i, { thumb: (k) => thumbs[k] });
    const parts = [];
    let day = null;
    let grid = null;
    list.forEach((img, i) => {
      const label = mediaDay(img.at);
      if (label !== day) { day = label; grid = el('div', 'chat-media-grid'); parts.push(el('h4', 'chat-media-day', label), grid); }
      const b = el('button', 'chat-media-item');
      b.type = 'button';
      b.setAttribute('aria-label', __('Imagem de {name}, {fullDate}', { name: img.name, fullDate: fullDate(img.at) }));
      b.dataset.tip = `${img.name} · ${new Date(img.at).toLocaleTimeString(WssI18n.times(), { hour: '2-digit', minute: '2-digit' })}`;
      const pic = el('img');
      pic.alt = '';
      pic.loading = 'lazy';
      pic.decoding = 'async';
      // O arquivo não está mais no servidor: fica o ícone no lugar.
      pic.addEventListener('error', () => { b.classList.add('is-missing'); pic.replaceWith(chatMediaBtn.querySelector('svg').cloneNode(true)); }, { once: true });
      pic.src = img.url;
      b.append(pic);
      b.addEventListener('click', () => open(i));
      b.addEventListener('contextmenu', (e) => imageTools?.menu(e, items[i], { view: () => open(i) }));
      dragOut(b, () => items[i]);
      thumbs[i] = b;
      grid.append(b);
    });
    const keep = chatMedia.scrollTop;
    chatMedia.replaceChildren(...parts);
    chatMedia.scrollTop = keep;
  }
  // Imagem nova na conversa aberta: a grade lê de novo (uma vez para várias seguidas).
  function chatMediaChanged() {
    if (!chatMediaOpen) return;
    clearTimeout(chatMediaTimer);
    chatMediaTimer = setTimeout(loadChatMedia, 400);
  }
  chatMediaBtn.addEventListener('click', () => setChatMedia(!chatMediaOpen));
  chatMedia.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.getElementById('image-view')?.open) { e.stopPropagation(); setChatMedia(false); chatMediaBtn.focus(); }
  });

  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendChat(chatInput);
    if (chatShown && !chatDocked && !chatEl.matches(':hover')) scheduleChatHide(chatPeekMs()); // mandou: volta a contar
  });
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (compose) { e.stopPropagation(); setCompose(null); } else chatInput.blur();
    } else if (e.key === 'ArrowUp' && !chatInput.value && !compose && me) {
      // Seta pra cima com o campo vazio: edita a sua última mensagem.
      const last = [...chatById.values()].reverse().find((m) => m.name === me.name);
      if (last) { e.preventDefault(); setCompose({ mode: 'edit', msg: last }); }
    }
  });
  btnChat.addEventListener('click', () => {
    if (!chatOpen) showRoomChat(null); // o botão de cima é o da sua sala
    setChat(!chatOpen, { focus: true });
  });
  $('btn-chat-close').addEventListener('click', () => { if (textView) closeTextChannel(); else setChat(false); });
  setChat(chatOpen, { peek: false }); // ao abrir a sala, ligado: só fixado aparece (ou encostando na borda)

  // Avisos de quem entra, sai e começa a transmitir: linha no chat e som. Quem cai e
  // volta em poucos segundos (internet piscando, app atualizando) não gera aviso.
  const pendingLeaves = new Map(); // nome -> timer
  const rejoinedAt = new Map(); // nome -> quando voltou de uma queda

  function announceJoin(name) {
    if (pendingLeaves.has(name)) {
      clearTimeout(pendingLeaves.get(name));
      pendingLeaves.delete(name);
      rejoinedAt.set(name, Date.now());
      return;
    }
    if (Date.now() < quietUntil) return;
    chatNote(__('{name} entrou na sala', { name }));
    sounds.play('join');
    window.WssFestiveRoom?.cheer('join', name);
  }

  function announceLeave(name) {
    clearTimeout(pendingLeaves.get(name));
    pendingLeaves.set(name, setTimeout(() => {
      pendingLeaves.delete(name);
      if (!me) return;
      chatNote(__('{name} saiu da sala', { name }));
      sounds.play('leave');
    }, 6000));
  }

  function announceLive(name, how) {
    if (Date.now() < quietUntil || Date.now() - (rejoinedAt.get(name) || 0) < 15000) return;
    chatNote(how === 'game' ? __('{name} começou a transmitir um jogo', { name }) : how === 'camera' ? __('{name} começou a transmitir pela câmera', { name })
      : how === 'obs' ? __('{name} começou a transmitir pelo OBS', { name }) : __('{name} começou a transmitir', { name }));
    if (!(me && name === me.name)) sounds.play('live');
    window.WssFestiveRoom?.cheer('live', name);
    if (me && name !== me.name && Date.now() - (liveNotified.get(name) || 0) > 120000) {
      liveNotified.set(name, Date.now());
      notify('live', { title: __('{name} começou a transmitir', { name }), body: currentRoom?.name || '', kind: 'live' },
        { id: `live:${name}`, kind: 'live', title: __('{name} começou a transmitir', { name }), text: currentRoom?.name || '' });
    }
  }

  // ---------- chat em tela cheia ----------

  // Em tela cheia as mensagens novas aparecem por cima do vídeo, e o Enter abre um
  // campo pra responder sem sair dela.
  const fsChat = el('div', 'fs-chat');
  const fsFeed = el('ol', 'fs-chat-feed');
  const fsForm = el('form', 'fs-chat-form');
  const fsInput = el('input');
  fsInput.maxLength = 500;
  fsInput.placeholder = __('Mensagem');
  fsInput.setAttribute('aria-label', __('Mensagem'));
  fsInput.autocomplete = 'off';
  fsForm.hidden = true;
  fsForm.append(fsInput);
  fsChat.append(fsFeed, fsForm);
  attachMentions(fsInput, fsForm);
  attachCommands(fsInput, fsForm, () => currentRoom?.id || null, () => [...users.values()]);

  function fsChatLine(msg) {
    if (!fullscreenTile()) return;
    const li = el('li', 'fs-chat-line');
    const who = el('b', null, msg.name);
    paintName(who, msg, '80% 72%');
    li.append(who, msg.text || (msg.images?.length > 1 ? `🖼 ${__n(msg.images.length, '{n} imagem', '{n} imagens')}` : msg.image ? `🖼 ${__('Imagem')}` : msg.share ? (msg.share.kind === 'clip' ? `🎬 ${__('Clipe')}` : `🖼 ${__('Print')}`) : msg.files?.length ? `📎 ${messageSummary(msg)}` : ''));
    fsFeed.append(li);
    while (fsFeed.childElementCount > 5) fsFeed.firstElementChild.remove();
    setTimeout(() => li.classList.add('fade'), 8000);
    setTimeout(() => li.remove(), 8700);
  }

  function openFsChat() {
    const tile = fullscreenTile();
    if (!tile) return;
    fsForm.hidden = false;
    fsInput.focus();
  }

  fsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendChat(fsInput);
    fsInput.blur();
  });
  fsInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') fsInput.blur();
  });
  fsInput.addEventListener('blur', () => {
    if (!fsInput.value) fsForm.hidden = true;
  });

  document.addEventListener('fullscreenchange', () => {
    fsFeed.replaceChildren();
    fsForm.hidden = true;
    const tile = fullscreenTile();
    if (tile) tile.append(fsChat);
    else fsChat.remove();
  });

  // ---------- atalhos de teclado ----------

  let hoveredTile = null;
  gridInner.addEventListener('pointerover', (e) => { hoveredTile = e.target.closest('.tile'); });
  gridInner.addEventListener('pointerleave', () => { hoveredTile = null; });

  // Quadro que os atalhos controlam: o em tela cheia, o debaixo do mouse, o fixado ou
  // o único na tela.
  function targetStream() {
    const visible = [...streams.values()].filter((s) => s.watching && !s.tile.hidden);
    const byTile = (tile) => (tile ? visible.find((s) => s.tile === tile) : null);
    return byTile(fullscreenTile()) || byTile(hoveredTile)
      || visible.find((s) => s.key === pinnedKey) || (visible.length === 1 ? visible[0] : null);
  }

  // ---------- atalhos da sala: cada um dá para trocar (Configurações › Atalhos) ----------
  // Ficam neste navegador ou app (wss-keys): { id: "Ctrl+KeyV" | null (desligado) }; sem a
  // chave, vale o padrão. Os fixos (reagir com 1 a 6, Enter, ?, Alt + clique) não mudam.
  const ROOM_KEYS = [
    { id: 'voice', label: __('Entrar na voz ou alternar o microfone'), def: 'KeyV' },
    { id: 'ptt', label: __('Apertar para falar'), def: null },
    { id: 'chat', label: __('Abrir ou fechar o chat'), def: 'KeyC' },
    { id: 'mute', label: __('Ativar ou desativar o som'), def: 'KeyM' },
    { id: 'fullscreen', label: __('Tela cheia'), def: 'KeyF' },
    { id: 'pin', label: __('Fixar em destaque'), def: 'KeyP' },
    { id: 'capture', label: __('Capturar imagem da transmissão'), def: 'KeyS' },
    { id: 'copyShot', label: __('Copiar imagem da transmissão'), def: 'Shift+KeyS' },
    { id: 'clip', label: __('Salvar clipe'), def: 'KeyR' },
    { id: 'codes', label: __('Ler códigos da transmissão'), def: 'KeyQ' },
  ];
  const FIXED_KEYS = { Digit1: __('Reagir'), Digit2: __('Reagir'), Digit3: __('Reagir'), Digit4: __('Reagir'), Digit5: __('Reagir'), Digit6: __('Reagir'),
    Enter: __('Escrever no chat em tela cheia'), 'Shift+Slash': __('Lista de atalhos'), 'Shift+IntlRo': __('Lista de atalhos') };
  const Keys = window.WssKeys;
  let keyBindings = {};
  try { keyBindings = JSON.parse(localStorage.getItem('wss-keys') || '{}') || {}; } catch {}
  let keyLayout = null;
  navigator.keyboard?.getLayoutMap?.().then((map) => { keyLayout = map; renderKeysList(); }).catch(() => {});
  const bindingOf = (id) => {
    const value = Object.hasOwn(keyBindings, id) ? keyBindings[id] : ROOM_KEYS.find((k) => k.id === id)?.def;
    return value && Keys?.valid(value) ? value : null;
  };
  const keysSnapshot = () => ROOM_KEYS.map((k) => ({ id: k.id, label: k.label, binding: bindingOf(k.id), def: k.def,
    text: Keys?.label(bindingOf(k.id), keyLayout) || '' }));
  function saveKeys() {
    try { localStorage.setItem('wss-keys', JSON.stringify(keyBindings)); } catch {}
    renderKeysList();
    syncVoiceKeys();
  }
  // binding null: desligado. Erro (sem salvar) se a tecla já for de outro atalho.
  function setKey(id, binding) {
    const entry = ROOM_KEYS.find((k) => k.id === id);
    if (!entry) throw new Error(__('Atalho inválido.'));
    if (binding !== null && !Keys?.valid(binding)) throw new Error(__('Tecla inválida.'));
    if (binding && Keys.parse(binding).mouse && id !== 'ptt') throw new Error(__('Botão do mouse só serve para apertar para falar.'));
    if (binding) {
      const fixed = FIXED_KEYS[binding];
      if (fixed) throw new Error(__('Essa tecla já é de {fixed}.', { fixed }));
      const other = ROOM_KEYS.find((k) => k.id !== id && bindingOf(k.id) === binding);
      if (other) throw new Error(__('Essa tecla já é de {label}.', { label: other.label }));
    }
    keyBindings[id] = binding;
    saveKeys();
    return keysSnapshot();
  }
  function resetKeys() {
    keyBindings = {};
    saveKeys();
    return keysSnapshot();
  }
  // A lista de atalhos da sala (e o que as Configurações leem) mostra as teclas escolhidas.
  function renderKeysList() {
    for (const dt of document.querySelectorAll('#keys-dialog dt[data-key-id]')) {
      const binding = bindingOf(dt.dataset.keyId);
      dt.hidden = !binding;
      if (dt.nextElementSibling) dt.nextElementSibling.hidden = !binding;
      dt.replaceChildren(...(binding ? Keys.label(binding, keyLayout).split('+').flatMap((part, i) => (i ? ['+', el('kbd', '', part)] : [el('kbd', '', part)])) : []));
    }
  }
  renderKeysList();

  document.addEventListener('keydown', (e) => {
    if (appEl.hidden || !me || e.defaultPrevented || e.metaKey) return;
    if (document.querySelector('dialog[open]')) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const key = e.key;
    const plain = !e.ctrlKey && !e.altKey;
    const reaction = plain && /^[1-6]$/.test(key);
    if (e.repeat && !reaction) return;
    if (plain && key === 'Enter' && fullscreenTile()) {
      e.preventDefault();
      openFsChat();
      return;
    }
    if (plain && key === '?') {
      e.preventDefault();
      openSettings('shortcuts');
      return;
    }
    const binding = Keys?.fromEvent(e);
    const action = binding ? ROOM_KEYS.find((k) => k.id !== 'ptt' && bindingOf(k.id) === binding)?.id : null;
    if (action === 'voice') {
      e.preventDefault();
      if (voice.joined) toggleMic();
      else joinVoice();
      return;
    }
    if (action === 'chat' && !fullscreenTile()) {
      e.preventDefault();
      setChat(!chatOpen, { focus: true });
      return;
    }
    const s = targetStream();
    if (!s) return;
    if (action === 'mute') s.btnMute.click();
    else if (action === 'fullscreen') toggleFullscreen(s);
    else if (action === 'pin') togglePin(s);
    else if (action === 'capture') capture(s);
    else if (action === 'copyShot') capture(s, { copy: true });
    else if (action === 'clip') saveClip(s);
    else if (action === 'codes') readCodes(s, { keyboard: true });
    else if (reaction) sendReaction(s.id, userPrefs.reactEmojis[Number(key) - 1]);
    else return;
    e.preventDefault();
  });

  keysDialog.addEventListener('click', (e) => {
    if (e.target === keysDialog) keysDialog.close();
  });

  // ---------- sons ----------

  // ---------- chat de voz ----------

  // O áudio vai direto entre cada par de pessoas na voz (pelo TURN do servidor quando
  // precisa), com o mesmo relay de sinalização das transmissões. Em cada par, quem tem
  // o id menor faz a oferta, pra os dois não ligarem um pro outro ao mesmo tempo.
  // phone: a voz está no celular (WSS Mobile); ownStream: o microfone do PC enquanto isso.
  const voice = { joined: false, joining: false, stream: null, muted: false, deafened: false, noMic: false, meter: null, speakingAt: 0,
    phone: false, ownStream: null };
  // Mudo e sem áudio ficam guardados (entra na voz como estava) e, no app, a chamada também:
  // fechou o app (ou recarregou) na voz, volta para ela ao abrir.
  // A chamada fica numa chave à parte: é deste servidor (o app não leva para outro).
  const VOICE_KEY = 'wss-voice';
  const VOICE_IN_KEY = 'wss-voice-in';
  const voicePref = { muted: false, deafened: false, in: false };
  try {
    const saved = JSON.parse(localStorage.getItem(VOICE_KEY) || '{}') || {};
    for (const k of ['muted', 'deafened']) if (typeof saved[k] === 'boolean') voicePref[k] = saved[k];
    voicePref.in = localStorage.getItem(VOICE_IN_KEY) === '1';
  } catch {}
  voice.muted = voicePref.muted;
  voice.deafened = voicePref.deafened;
  function saveVoicePref(change) {
    Object.assign(voicePref, change);
    try {
      localStorage.setItem(VOICE_KEY, JSON.stringify({ muted: voicePref.muted, deafened: voicePref.deafened }));
      if (voicePref.in) localStorage.setItem(VOICE_IN_KEY, '1'); else localStorage.removeItem(VOICE_IN_KEY);
    } catch {}
  }
  let voiceRestored = false;
  const voicePeers = new Map(); // id -> { pc, sid, pending, audio, speakingAt, retryTimer }
  let volumeOpenFor = null; // pessoa com a barrinha de volume aberta na lista
  const voiceAudio = el('div');
  voiceAudio.hidden = true;
  document.body.append(voiceAudio);
  // A voz da chamada nos clipes (voice-clip.js): com o Replay ligado e você na chamada, a sala
  // guarda os últimos minutos do que você ouve de cada pessoa e do seu microfone, cada um na
  // faixa dele; no clipe, corta o mesmo trecho do vídeo. Quem desligou "voz nos clipes" e os bots
  // ficam de fora. Fora da
  // chamada, com a sua tela no replay, guarda só o seu microfone, para os clipes da sua tela.
  const voiceClip = window.WssVoiceClip?.create({ keepSeconds: 30 }) || null;
  // Quanto a voz dos outros leva para chegar (ms): o pacote do Opus (20 ms) e o tempo que o
  // WebRTC segura o áudio para tocar sem falhas, medido de cada um. O clipe tira esse tanto
  // (a voz fica no instante em que foi falada) e o seu microfone espera o mesmo no gravador.
  // Antes da primeira medida, um valor típico: o microfone gravado antes (fora da chamada) e o
  // de depois ficam perto um do outro quando a medida chega.
  let voiceLagMs = 60;
  let voiceLagAt = 0;
  async function measureVoiceLag() {
    if (performance.now() - voiceLagAt < 4000) return voiceLagMs;
    voiceLagAt = performance.now();
    const lags = [];
    for (const peer of voicePeers.values()) {
      const stats = await peer.pc.getStats().catch(() => null);
      stats?.forEach((r) => {
        if (r.type === 'inbound-rtp' && r.kind === 'audio' && r.jitterBufferEmittedCount > 0) lags.push((r.jitterBufferDelay / r.jitterBufferEmittedCount) * 1000);
      });
    }
    if (lags.length) voiceLagMs = Math.min(300, lags.reduce((a, b) => a + b, 0) / lags.length + 20);
    return voiceLagMs;
  }
  // O microfone fora da chamada (só para o gravador): o escolhido, com os filtros. No navegador,
  // só se já tiver permissão (sem pedir do nada ao começar a transmitir).
  let clipMic = null; // { stream } enquanto aberto (ou abrindo)
  let clipMicFailedAt = 0;
  let lastCallAt = 0; // a última vez (Date.now) que você estava na chamada
  function closeClipMic() {
    clipMic?.stream?.getTracks().forEach((t) => t.stop());
    clipMic = null;
  }
  async function openClipMic() {
    if (clipMic || Date.now() - clipMicFailedAt < 30000) return;
    const mine = { stream: null };
    clipMic = mine;
    try {
      if (!desktop) {
        const perm = await navigator.permissions?.query({ name: 'microphone' }).catch(() => null);
        if (perm && perm.state !== 'granted') throw new Error(__('sem permissão'));
      }
      const stream = await getMic();
      if (clipMic !== mine) { stream.getTracks().forEach((t) => t.stop()); return; }
      mine.stream = stream;
      syncVoiceClip();
    } catch {
      if (clipMic === mine) clipMic = null;
      clipMicFailedAt = Date.now();
    }
  }
  const ownInReplay = () => [...replayTargets().values()].some((t) => t.own);
  // Clipe de outra pessoa sai com a voz só se você estava na chamada no trecho dele; o da sua
  // tela, sempre (fora da chamada, é o seu microfone).
  const voiceForClip = (own) => own || voice.joined || Date.now() - lastCallAt < (replay.seconds + 2) * 1000;
  function voiceClipSources() {
    const list = [];
    const name = me?.name || '';
    if (voice.stream) list.push({ key: 'mic', name, stream: voice.stream, delay: voiceLagMs / 1000 });
    else if (!voice.joined && clipMic?.stream) list.push({ key: 'mic', name, stream: clipMic.stream, delay: voiceLagMs / 1000 });
    for (const [id, peer] of voicePeers) {
      const u = users.get(id);
      if (u?.voice?.noClip || u?.bot) continue;
      const stream = peer.audio && peer.audio.srcObject;
      if (stream) list.push({ key: `peer:${id}`, name: u?.name || '', stream });
    }
    return list;
  }
  function syncVoiceClip() {
    if (!voiceClip) return;
    if (voice.joined) lastCallAt = Date.now();
    const can = userPrefs.clipVoice && replaySupported && replay.on && !LOCAL_REPLAY;
    const solo = can && !voice.joined && ownInReplay();
    if (solo) openClipMic(); else if (clipMic) closeClipMic();
    // Saiu da chamada transmitindo: o gravador segue (com o que já tem) enquanto o microfone abre.
    const want = can && (voice.joined || (solo && (Boolean(clipMic?.stream) || (voiceClip.running && Boolean(clipMic)))));
    voiceClip.keep(replay.seconds);
    if (!want) { if (voiceClip.running) voiceClip.stop(); return; }
    voiceClip.setSources(voiceClipSources());
    if (!voiceClip.running) voiceClip.start().then(() => voiceClip.setSources(voiceClipSources())).catch(() => {});
    measureVoiceLag().catch(() => {});
  }
  // As fontes mudam por muitos caminhos (alguém entra, sai, troca o microfone): confere sempre.
  setInterval(syncVoiceClip, 1000);
  let voiceVolumes = {}; // nick -> volume da voz dessa pessoa (só pra você)
  try { voiceVolumes = JSON.parse(localStorage.getItem('wss-voice-volumes') || '{}') || {}; } catch {}
  let voiceMuted = new Set(); // nicks que você silenciou (só pra você), cada um com o volume dele guardado
  try { voiceMuted = new Set(JSON.parse(localStorage.getItem('wss-voice-muted') || '[]')); } catch {}
  const VOICE_MAX = 200; // % de cada pessoa
  const voiceVolumeOf = (name) => (Number.isFinite(voiceVolumes[name]) ? voiceVolumes[name] : 1);

  // noClip: a pessoa não quer a voz dela nos clipes dos outros (Configurações › Voz e vídeo).
  // Silenciado pela administração: o microfone não liga até ela liberar.
  const micBlocked = () => Boolean(me && users.get(me.id)?.silenced);
  const voiceState = () => ({ muted: voice.muted || micBlocked(), deafened: voice.deafened, ...(userPrefs.voiceInClips ? {} : { noClip: true }) });
  const shouldOffer = (peerId) => Boolean(me) && me.id < peerId;
  const micTrack = () => (voice.stream ? voice.stream.getAudioTracks()[0] || null : null);
  function sendTrackToPeers(track) {
    for (const peer of voicePeers.values()) {
      const sender = peer.pc.getSenders().find((x) => !x.track || x.track.kind === 'audio');
      if (sender) sender.replaceTrack(track).catch(() => {});
    }
  }
  // ---------- partes da sala em arquivo próprio ----------
  chatFiles = window.WssChatFiles?.create({ socket, limitMb: () => fileLimitMb, lazy: () => userPrefs.chatImages === 'click', resized: keepChatBottom }) || null;
  direct = window.WssDirect?.create({ socket, open: openTextChannel, face: avatar, icon, toast: showToast,
    changed(talk, { render = true } = {}) {
      indexProfiles();
      if (!render || !me) return;
      // As não lidas são as do servidor, menos com a conversa na tela.
      if (talk && !(talk.id === chatRoomId() && chatVisible())) roomUnread.set(talk.id, talk.unread);
      renderRooms();
      renderChatTitle();
      renderUnread();
    } }) || null;
  peopleMenu = window.WssPeopleMenu?.create({ socket, me: () => me, direct, icon, toast: showToast, popup: (...args) => imageTools?.popup(...args), openGallery: (id) => gallery?.open(id) }) || null;
  chatSearch = window.WssChatSearch?.create({ button: $('btn-chat-search'), panel: $('chat-search'), face: avatar, summary: messageSummary,
    paintName: (node, msg) => paintName(node, msg, '75% 72%'), time: (at) => (new Date(at).toDateString() === new Date().toDateString() ? chatTime(at) : fullDate(at)),
    ask: (q, before) => new Promise((resolve) => socket.timeout(15000).emit('chat:search', { room: chatRoomId(), q, ...(before ? { before } : {}) }, (err, res) => resolve(err ? null : res))),
    open(msg) { chatSearch.close(); openMessage(msg.id); },
    onToggle(on) { if (on && chatMediaOpen) setChatMedia(false); chatEl.classList.toggle('search-open', on); if (!on) scrollChatIfEnd(); } }) || null;

  // ---------- Galeria (gallery.js) ----------
  // O botão aparece no app (a sua galeria) e no navegador quando alguém na sala tem galeria.
  // Salvar o quadro de um clipe (o player da Galeria): no app, vira um print na sua pasta.
  async function saveGalleryFrame(frame) {
    if (!window.wssDesktop?.saveCaptures) return null;
    let { blob, name } = frame;
    if (userPrefs.printFormat === 'jpg') {
      const bitmap = await createImageBitmap(blob);
      const c = document.createElement('canvas');
      c.width = bitmap.width; c.height = bitmap.height;
      c.getContext('2d').drawImage(bitmap, 0, 0);
      bitmap.close?.();
      blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', userPrefs.jpgQuality / 100));
      name = name.replace(/\.png$/, '.jpg');
    }
    const thumb = await frameThumb(await createImageBitmap(blob).catch(() => null));
    const info = { game: frame.game || '', people: frame.people || [], width: frame.width, height: frame.height };
    const res = await storeCaptures('print', [{ name, blob, info, thumb }]);
    if (res?.canceled) throw new Error(__('Escolha a pasta dos prints em Configurações › Clipes e prints.'));
    return { message: __('Quadro salvo nos prints') };
  }
  // O trecho do clipe de outra pessoa (a Galeria corta): vai para a sua pasta dos clipes.
  async function saveGalleryClip(clip) {
    const info = { game: clip.game || '', people: clip.people || [], seconds: clip.seconds };
    const res = await storeCaptures('clip', [{ name: clip.name, blob: clip.blob, info, thumb: clip.thumb || null }]);
    if (res?.canceled) throw new Error(__('Escolha a pasta dos clipes em Configurações › Clipes e prints.'));
    return { message: __('Trecho salvo nos seus clipes.') };
  }
  gallery = window.WssGallery?.create({ socket, me: () => me, users: () => users, button: $('btn-gallery'), showToast, openSettings, share: shareGalleryItem, sendImage: sendGalleryImage,
    busy: () => capturePending || captureProbePending,
    face: (name) => { const color = markFill(toneOf(name)), photo = profileAvatars.get(name); return { color, ink: inkFor({ color }), photo: photo ? new URL(photo, location.href).href : null }; },
    saveFrame: window.wssDesktop?.saveCaptures ? saveGalleryFrame : null, saveClip: window.wssDesktop?.saveCaptures ? saveGalleryClip : null,
    log: (message, level = 'info') => { try { window.wssDesktop?.activity?.({ category: 'connection', direction: 'in', level, message }); } catch {} } }) || null;
  function syncGalleryButton() {
    const btn = $('btn-gallery');
    if (!btn) return;
    btn.hidden = !gallery || !me || !(window.wssDesktop?.galleryList || [...users.values()].some((u) => u.gallery && u.id !== me.id));
    gallery?.usersChanged();
  }
  // Compartilhar no chat: o cartão leva quem salvou, o id e a miniatura (vira imagem do chat,
  // para aparecer mesmo com a pessoa fora).
  // owner.at: o momento do clipe (com owner.thumbBlob, o quadro de agora como miniatura).
  async function shareGalleryItem(item, owner) {
    let thumb = null;
    try {
      const url = owner.thumbUrl;
      const blob = owner.thumbBlob || (url ? await (await fetch(url)).blob() : null);
      if (blob && blob.size) { const up = await sendImageAsset('chat', blob); if (!up.error) thumb = { url: up.url, width: up.width, height: up.height }; }
    } catch {}
    const share = { owner: owner.name, id: item.id, kind: item.kind, game: item.game || '', seconds: item.seconds ?? undefined, savedAt: item.savedAt, people: item.people || [],
      ...(owner.at > 0 || owner.to > 0 ? { at: owner.at || 0 } : {}), ...(owner.to > 0 ? { to: owner.to } : {}), ...(thumb ? { thumb } : {}) };
    const res = await new Promise((resolve) => socket.timeout(10000).emit('chat:send', { text: '', share, ...(chatRoom ? { room: chatRoom } : {}) }, (err, value) => resolve(err ? { error: __('Não foi possível compartilhar.') } : value)));
    if (res?.error) throw new Error(res.error);
    return true;
  }
  // Um print da Galeria no chat, como imagem (preparada como as coladas), no chat aberto.
  async function sendGalleryImage(blob) {
    const image = await sendImageAsset('chat', await prepareChatImage(blob));
    if (image.error) throw new Error(image.error);
    const res = await new Promise((resolve) => socket.timeout(10000).emit('chat:send', { text: '', image: { url: image.url, width: image.width, height: image.height }, ...(chatRoom ? { room: chatRoom } : {}) },
      (err, value) => resolve(err ? { error: __('Não foi possível enviar no chat. Tente de novo.') } : value)));
    if (res?.error) throw new Error(res.error);
    return true;
  }
  // O cartão no chat: abre a galeria de quem salvou, naquele item.
  function shareCardNode(sh) {
    const b = el('button', `chat-share is-${sh.kind}`);
    b.type = 'button';
    const thumb = el('span', 'chat-share-thumb');
    if (sh.thumb) { const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.src = sh.thumb.url; thumb.append(img); }
    else thumb.append(icon('gallery'));
    if (sh.kind === 'clip') thumb.append(el('span', 'chat-share-play', '▶'));
    const pad2 = (n) => String(n).padStart(2, '0');
    const mmss = (t) => `${Math.floor(t / 60)}:${pad2(Math.floor(t) % 60)}`;
    const len = Number.isFinite(sh.seconds) ? mmss(Math.round(sh.seconds)) : '';
    // Com o momento: o tempo em cima da miniatura e "a partir de" no texto; com o trecho, os dois.
    const span = sh.to > 0 ? `${mmss(sh.at || 0)}–${mmss(sh.to)}` : '';
    if (span || sh.at > 0) thumb.append(el('span', 'chat-share-at', span || mmss(sh.at)));
    const text = el('span', 'chat-share-text');
    text.append(el('b', null, sh.game || (sh.kind === 'clip' ? __('Clipe') : __('Print'))),
      el('small', null, [sh.kind === 'clip' ? __('Clipe de {name}', { name: sh.owner }) : __('Print de {name}', { name: sh.owner }), span ? __('trecho {span}', { span }) : sh.at > 0 ? __('a partir de {mmss}', { mmss: mmss(sh.at) }) : len].filter(Boolean).join(' · ')));
    b.append(thumb, text);
    b.setAttribute('aria-label', [sh.kind === 'clip' ? __('Assistir ao clipe de {name}', { name: sh.owner }) : __('Ver o print de {name}', { name: sh.owner }), span ? __('trecho {span}', { span }) : sh.at > 0 ? __('a partir de {mmss}', { mmss: mmss(sh.at) }) : ''].filter(Boolean).join(', '));
    b.addEventListener('click', () => {
      if (!gallery) return;
      if (me && sh.owner === me.name && window.wssDesktop?.galleryList) { gallery.open(me.id, sh.id, sh.at || 0, sh.to || null); return; }
      socket.timeout(5000).emit('gallery:find', { name: sh.owner }, (err, res) => {
        if (err || !res?.owner) { showToast(__('{owner} não está na sala agora.', { owner: sh.owner })); return; }
        gallery.open(res.owner, sh.id, sh.at || 0, sh.to || null);
      });
    });
    return b;
  }
  // micEnabled: o que a pessoa escolheu (o botão do microfone); micOn: o que vai na voz agora
  // (com apertar para falar, só com a tecla apertada).
  const micEnabled = () => !voice.muted && !voice.deafened && !micBlocked();
  // Com a voz no celular, a tecla de apertar para falar não vale: o celular não tem tecla.
  const micOn = () => micEnabled() && (voice.phone || !pttKey() || pttHeld);
  let pttHeld = false;
  let pttGlobal = false; // o app lê a tecla direto do Windows (vale com o jogo na frente)
  const pttKey = () => bindingOf('ptt');
  function setPttHeld(on) {
    if (pttHeld === Boolean(on)) return;
    pttHeld = Boolean(on);
    applyMic();
  }
  // Na página (sem o app, ou fora do Windows): a tecla com a sala em foco.
  const pttMatch = (code) => Boolean(pttKey()) && Keys.sameKey(pttKey(), code);
  document.addEventListener('keydown', (e) => {
    if (pttGlobal || !voice.joined || e.repeat || !pttMatch(e.code)) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]')) return;
    setPttHeld(true);
  });
  document.addEventListener('keyup', (e) => { if (!pttGlobal && pttMatch(e.code)) setPttHeld(false); });
  const mouseCode = (e) => Keys?.fromMouse({ button: e.button });
  document.addEventListener('mousedown', (e) => { if (!pttGlobal && voice.joined && mouseCode(e) && pttMatch(mouseCode(e))) setPttHeld(true); });
  document.addEventListener('mouseup', (e) => { if (!pttGlobal && mouseCode(e) && pttMatch(mouseCode(e))) setPttHeld(false); });
  window.addEventListener('blur', () => { if (!pttGlobal) setPttHeld(false); });
  // No app: a tecla de apertar para falar e os atalhos globais da voz (microfone, silenciar)
  // valem só com você na voz.
  let voiceKeysSent = '';
  function syncVoiceKeys() {
    const desktop = window.wssDesktop;
    if (!desktop?.voiceKeys) return;
    const value = { voice: Boolean(voice.joined), ptt: voice.joined ? pttKey() : null };
    const key = JSON.stringify(value);
    if (key === voiceKeysSent) return;
    voiceKeysSent = key;
    Promise.resolve(desktop.voiceKeys(value)).then((global) => {
      pttGlobal = Boolean(global && value.ptt);
      if (!value.ptt) setPttHeld(false);
    }).catch(() => { pttGlobal = false; });
  }
  // Atalhos globais dos clipes (Configurações › Atalhos): salvar tudo ou só a sua tela.
  window.wssDesktop?.onClipKey?.((value) => {
    if (value?.type === 'all') saveAllClips();
    else if (value?.type === 'own') saveOwnClip();
  });
  window.wssDesktop?.onVoiceKey?.((value) => {
    if (value?.type === 'ptt') { if (pttGlobal) setPttHeld(value.down === true); return; }
    if (!voice.joined) return;
    if (value?.type === 'mic') toggleMic();
    else if (value?.type === 'deafen') toggleDeafen();
  });

  function applyMic() {
    if (voice.stream) voice.stream.getAudioTracks().forEach((t) => { t.enabled = micOn(); });
  }

  // O volume de cada voz: o da pessoa vezes o geral (Configurações › Voz e vídeo). Até 100% é o do
  // próprio <audio>; acima, ele fica mudo (o Chromium só entrega a voz com um tocando) e o som passa
  // por um ganho, com um limitador para não estourar.
  let voiceBoost = null; // { ctx, out }
  function boostOut() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!voiceBoost && AudioCtx) {
      try {
        const ctx = new AudioCtx({ latencyHint: 'interactive' });
        const out = limiter(ctx);
        out.connect(ctx.destination);
        voiceBoost = { ctx, out, setSinkId: (id) => (ctx.setSinkId ? ctx.setSinkId(id) : Promise.resolve()) };
        const sink = sinkOf('voice');
        if (sink) voiceBoost.setSinkId(sink).catch(() => {});
        // Só começa depois de um clique em alguns navegadores: até lá, vale 100%.
        ctx.onstatechange = () => { for (const id of voicePeers.keys()) applyPeerVolume(id); };
      } catch { return null; }
    }
    if (voiceBoost?.ctx.state === 'suspended') voiceBoost.ctx.resume().catch(() => {});
    return voiceBoost?.ctx.state === 'running' ? voiceBoost : null;
  }
  function limiter(ctx) {
    const node = ctx.createDynamicsCompressor();
    node.threshold.value = -3; node.knee.value = 0; node.ratio.value = 20; node.attack.value = 0.003; node.release.value = 0.12;
    return node;
  }
  function dropBoost(peer) {
    if (!peer.boost) return;
    peer.boost.source.disconnect();
    peer.boost.gain.disconnect();
    peer.boost = null;
  }
  function boostPeer(peer, level) {
    const stream = peer.audio.srcObject;
    const out = stream && boostOut();
    if (!out) { dropBoost(peer); return false; }
    if (peer.boost?.stream !== stream) {
      dropBoost(peer);
      const source = out.ctx.createMediaStreamSource(stream), gain = out.ctx.createGain();
      source.connect(gain).connect(out.out);
      peer.boost = { stream, source, gain };
    }
    peer.boost.gain.gain.value = level;
    return true;
  }
  function applyPeerVolume(id) {
    const peer = voicePeers.get(id);
    const user = users.get(id);
    if (!peer || !peer.audio) return;
    const level = (user ? voiceVolumeOf(user.name) : 1) * (userPrefs.voiceVolume / 100);
    const silent = voice.deafened || voice.phone || Boolean(user?.silenced) || Boolean(user && voiceMuted.has(user.name)); // com a voz no celular, o PC fica quieto
    const boosted = level > 1 && !silent && boostPeer(peer, level);
    if (!boosted) dropBoost(peer);
    peer.audio.volume = Math.min(1, level);
    peer.audio.muted = silent || boosted;
  }

  // Aumentar o volume tira do mudo; diminuir, não.
  function setVoiceVolume(name, value) {
    if (value > voiceVolumeOf(name)) voiceMuted.delete(name);
    voiceVolumes[name] = value;
    saveVoiceVolume(name);
  }
  function setVoiceMuted(name, on) {
    if (on) voiceMuted.add(name); else voiceMuted.delete(name);
    saveVoiceVolume(name);
  }
  const voicePainters = new WeakMap(); // o que mostra o volume na lista -> como se atualiza
  function saveVoiceVolume(name) {
    try {
      localStorage.setItem('wss-voice-volumes', JSON.stringify(voiceVolumes));
      localStorage.setItem('wss-voice-muted', JSON.stringify([...voiceMuted]));
    } catch {}
    for (const node of userListEl.querySelectorAll('.user-voice-btn, .user-volume')) voicePainters.get(node)?.(name);
    for (const [id] of voicePeers) {
      const user = users.get(id);
      if (user && user.name === name) applyPeerVolume(id);
    }
  }

  async function joinVoice({ auto = false } = {}) {
    if (voice.joined || voice.joining || !me) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showToast(__('O microfone exige HTTPS.'));
      return;
    }
    voice.joining = true;
    renderVoice();
    sounds.unlock();
    let stream = null;
    try {
      stream = await getMic();
    } catch (err) {
      if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
        voice.joining = false;
        renderVoice();
        showToast(__('Permissão do microfone negada. Libere no cadeado ao lado do endereço.'));
        return;
      }
      showToast(__('Nenhum microfone encontrado. Você entrou na voz só para ouvir.'));
    }
    voice.joining = false;
    if (!me) {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      renderVoice();
      return;
    }
    voice.joined = true;
    voice.stream = stream;
    voice.noMic = !stream;
    voice.muted = voicePref.muted;
    voice.deafened = voicePref.deafened;
    if (voice.noMic) voice.muted = true;
    saveVoicePref({ in: true });
    applyMic();
    startMeter();
    users.get(me.id).voice = voiceState();
    socket.emit('voice:join', voiceState());
    for (const u of users.values()) {
      if (u.id === me.id || !u.voice) continue;
      if (u.voice.path) connectPathVoice(u.id);
      else if (shouldOffer(u.id)) connectVoice(u.id);
    }
    sounds.play('voiceJoin');
    renderUsers();
    // Entrou sozinho (trocou de sala): diz como silenciar.
    if (auto && !voice.noMic) {
      const key = bindingOf('voice');
      showToast(key && Keys ? __('Você entrou na voz. {label} liga e desliga o microfone.', { label: Keys.label(key, keyLayout) }) : __('Você entrou na voz.'));
    }
  }

  function leaveVoice() {
    if (!voice.joined) return;
    voice.joined = false;
    saveVoicePref({ in: false });
    if (me) {
      socket.emit('voice:leave');
      const self = users.get(me.id);
      if (self) self.voice = null;
    }
    for (const id of [...voicePeers.keys()]) closeVoicePeer(id);
    stopMeter();
    if (voice.stream) voice.stream.getTracks().forEach((t) => t.stop());
    if (voice.ownStream) voice.ownStream.getTracks().forEach((t) => t.stop()); // o microfone do PC, guardado com a voz no celular
    voice.stream = null;
    voice.ownStream = null;
    voice.noMic = false;
    sounds.play('voiceLeave');
    renderUsers();
  }

  function sendVoiceState() {
    applyMic();
    for (const id of voicePeers.keys()) applyPeerVolume(id);
    if (me) {
      const self = users.get(me.id);
      if (self) self.voice = voiceState();
      socket.emit('voice:state', voiceState());
    }
    renderUsers();
  }

  // Ligar o microfone também volta a ouvir (como no Discord).
  function toggleMic() {
    if (!voice.joined || voice.noMic) return;
    if (micBlocked()) { showToast(__('A administração silenciou o seu microfone.')); return; }
    if (micEnabled()) {
      voice.muted = true;
    } else {
      voice.muted = false;
      voice.deafened = false;
    }
    saveVoicePref({ muted: voice.muted, deafened: voice.deafened });
    sounds.play(micEnabled() ? 'unmute' : 'mute');
    sendVoiceState();
  }

  function toggleDeafen() {
    if (!voice.joined) return;
    voice.deafened = !voice.deafened;
    saveVoicePref({ deafened: voice.deafened });
    sounds.play(voice.deafened ? 'mute' : 'unmute');
    sendVoiceState();
  }

  function closeVoicePeer(id) {
    const peer = voicePeers.get(id);
    if (!peer) return;
    voicePeers.delete(id);
    if (peer.whepUrl) fetch(peer.whepUrl, { method: 'DELETE', keepalive: true }).catch(() => {});
    peer.pending.length = 0;
    clearTimeout(peer.retryTimer);
    dropBoost(peer);
    peer.pc.close();
    if (peer.audio) {
      peer.audio.srcObject = null;
      peer.audio.remove();
    }
  }

  function createVoicePeer(id, sid, iceServers) {
    const pc = new RTCPeerConnection({ iceServers });
    const peer = { pc, sid, pending: [], audio: null, speakingAt: 0, retryTimer: null };
    voicePeers.set(id, peer);
    const current = () => voicePeers.get(id) === peer;
    pc.onicecandidate = (e) => {
      if (current() && e.candidate) send(id, { voice: true, sid, type: 'candidate', candidate: e.candidate });
    };
    pc.ontrack = (e) => {
      if (!current()) return;
      if (!peer.audio) {
        peer.audio = el('audio');
        peer.audio.autoplay = true;
        voiceAudio.append(peer.audio);
      }
      peer.audio.srcObject = e.streams[0] || new MediaStream([e.track]);
      applyPeerVolume(id);
      peer.audio.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (!current()) return;
      // Caiu: quem fez a oferta liga de novo; o outro lado só espera.
      if (pc.connectionState === 'failed' && shouldOffer(id)) {
        clearTimeout(peer.retryTimer);
        peer.retryTimer = setTimeout(() => {
          if (current() && voice.joined) connectVoice(id);
        }, 2000);
      }
    };
    return peer;
  }

  // A voz de um bot vem do servidor (WHEP no MediaMTX), não de pessoa pra pessoa; o
  // resto (volume de cada um, quem está falando) é igual.
  async function connectPathVoice(id) {
    closeVoicePeer(id);
    const path = users.get(id)?.voice?.path;
    if (!voice.joined || !me || typeof path !== 'string' || !/^botv_[0-9a-f]{32}$/.test(path)) return;
    const iceServers = await getIceServers();
    if (!voice.joined || voicePeers.has(id) || users.get(id)?.voice?.path !== path) return;
    const peer = createVoicePeer(id, ++sidCounter, iceServers);
    const current = () => voicePeers.get(id) === peer;
    const retry = () => {
      if (!current()) return;
      clearTimeout(peer.retryTimer);
      peer.retryTimer = setTimeout(() => { if (current() && voice.joined) connectPathVoice(id); }, 3000);
    };
    peer.pc.onicecandidate = null;
    peer.pc.onconnectionstatechange = () => { if (current() && peer.pc.connectionState === 'failed') retry(); };
    peer.pc.addTransceiver('audio', { direction: 'recvonly' });
    try {
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      await iceGatheringDone(peer.pc, 3000);
      if (!current()) return;
      const res = await fetch(`/mtx/${path}/whep`, { method: 'POST', headers: { 'Content-Type': 'application/sdp', ...authHeaders() }, body: peer.pc.localDescription.sdp });
      const location = res.status === 201 && res.headers.get('Location');
      if (!current()) { if (location) fetch(location, { method: 'DELETE', keepalive: true }).catch(() => {}); return; }
      if (!location) throw new Error(`WHEP ${res.status}`);
      peer.whepUrl = location;
      await peer.pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
    } catch { retry(); }
  }

  async function connectVoice(id) {
    closeVoicePeer(id);
    const iceServers = await getIceServers();
    if (!voice.joined || !me || !users.has(id) || voicePeers.has(id)) return;
    const peer = createVoicePeer(id, ++sidCounter, iceServers);
    const track = micTrack();
    if (track) peer.pc.addTransceiver(track, { direction: 'sendrecv', streams: [voice.stream] });
    else peer.pc.addTransceiver('audio', { direction: 'sendrecv' });
    const offer = await peer.pc.createOffer();
    if (voicePeers.get(id) !== peer) return;
    await peer.pc.setLocalDescription(offer);
    if (voicePeers.get(id) !== peer || !voice.joined) return;
    send(id, { voice: true, sid: peer.sid, type: 'offer', sdp: peer.pc.localDescription });
  }

  async function handleVoiceSignal(from, data, address) {
    if (!voice.joined) return;
    if (data.type === 'offer') {
      const iceServers = await getIceServers();
      if (!voice.joined || !users.has(from)) return;
      closeVoicePeer(from);
      const peer = createVoicePeer(from, data.sid, iceServers);
      await peer.pc.setRemoteDescription(data.sdp);
      if (voicePeers.get(from) !== peer || !voice.joined) return;
      const track = micTrack();
      if (track) peer.pc.addTrack(track, voice.stream);
      await flushPending(peer);
      if (voicePeers.get(from) !== peer || !voice.joined) return;
      const answer = await peer.pc.createAnswer();
      if (voicePeers.get(from) !== peer) return;
      await peer.pc.setLocalDescription(answer);
      if (voicePeers.get(from) !== peer || !voice.joined) return;
      send(from, { voice: true, sid: data.sid, type: 'answer', sdp: peer.pc.localDescription });
      return;
    }
    const peer = voicePeers.get(from);
    if (!peer || data.sid !== peer.sid) return;
    if (data.type === 'answer') {
      await peer.pc.setRemoteDescription(data.sdp);
      await flushPending(peer);
    } else if (data.type === 'candidate') {
      await addCandidate(peer, data.candidate, address);
    }
  }

  // Alguém entrou ou saiu da voz (um aviso só, mesmo que a pessoa tenha caído e voltado).
  function onVoiceJoined(user) {
    if (!voice.joined) return;
    const quiet = Date.now() < quietUntil || Date.now() - (rejoinedAt.get(user.name) || 0) < 15000;
    if (!quiet) sounds.play('voiceJoin');
    if (user.voice && user.voice.path) connectPathVoice(user.id);
    else if (shouldOffer(user.id)) connectVoice(user.id);
  }

  function onVoiceLeft(id) {
    closeVoicePeer(id);
    if (voice.joined) sounds.play('voiceLeave');
  }

  // ---- quem está falando: o seu microfone e o nível do áudio que chega de cada um

  function startMeter() {
    stopMeter();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!voice.stream || !AudioCtx) return;
    try {
      const ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(voice.stream).connect(analyser);
      voice.meter = { ctx, analyser, buffer: new Float32Array(analyser.fftSize) };
    } catch {
      voice.meter = null;
    }
  }

  function stopMeter() {
    if (!voice.meter) return;
    voice.meter.ctx.close().catch(() => {});
    voice.meter = null;
  }

  function micLevel() {
    const m = voice.meter;
    if (!m) return 0;
    m.analyser.getFloatTimeDomainData(m.buffer);
    let sum = 0;
    for (const v of m.buffer) sum += v * v;
    return Math.sqrt(sum / m.buffer.length);
  }

  // Cada navegador conta o horário dessas medições de um jeito: aceita os dois.
  const freshSource = (src) => Math.min(Math.abs(Date.now() - src.timestamp), Math.abs(performance.now() - src.timestamp)) < 1000;
  const SPEAKING_HOLD_MS = 400;
  let speakingPainted = false;

  // Volume que chega de alguém na voz (0 a 1). A voz de um bot vem do servidor, sem o
  // nível dentro do RTP: aí vale o das estatísticas (o áudio já decodificado).
  function peerAudioLevel(peer) {
    let level = 0;
    let seen = false;
    for (const receiver of peer.pc.getReceivers()) {
      if (!receiver.track || receiver.track.kind !== 'audio' || !receiver.getSynchronizationSources) continue;
      for (const src of receiver.getSynchronizationSources()) {
        if (!freshSource(src)) continue;
        if (typeof src.audioLevel === 'number') seen = true;
        level = Math.max(level, src.audioLevel || 0);
      }
    }
    if (seen || !peer.whepUrl) return level;
    const now = performance.now();
    if (!peer.statsBusy && now - (peer.statsAt || 0) > 60) {
      peer.statsBusy = true;
      peer.pc.getStats().then((stats) => {
        let l = 0;
        for (const s of stats.values()) if (s.type === 'inbound-rtp' && s.kind === 'audio') l = Math.max(l, s.audioLevel || 0);
        peer.statsLevel = l;
      }, () => {}).finally(() => { peer.statsBusy = false; peer.statsAt = performance.now(); });
    }
    return peer.statsLevel || 0;
  }

  function pollSpeaking() {
    if (document.hidden || (!voice.joined && !speakingPainted)) return;
    const now = performance.now();
    const speaking = new Set();
    if (voice.joined && me) {
      if (micOn() && micLevel() > 0.03) voice.speakingAt = now;
      if (now - voice.speakingAt < SPEAKING_HOLD_MS) speaking.add(me.id);
      for (const [id, peer] of voicePeers) {
        if (peerAudioLevel(peer) > 0.03) peer.speakingAt = now;
        if (now - peer.speakingAt < SPEAKING_HOLD_MS) speaking.add(id);
      }
    }
    for (const node of document.querySelectorAll('[data-voice-id]')) {
      node.classList.toggle('speaking', speaking.has(node.dataset.voiceId));
    }
    speakingPainted = speaking.size > 0;
  }

  const speakingTicker = createVisibleTicker({ document, interval: 120, run: pollSpeaking,
    active: () => voice.joined || speakingPainted });

  // ---- reação à voz: o mouse de quem está falando reage ao volume dela (o efeito é o
  // que a pessoa escolheu no perfil). Nos quadros da sala e, transmitindo pelo app, na
  // sua tela de verdade (a camada), mesmo com o app minimizado.
  const voiceSmoother = Fx.createVoiceSmoother((id, v) => {
    for (const [key, c] of peerCursors) if (key.endsWith(`|${id}`)) Fx.setVoice(c.node, v);
  });
  let voiceLevelsSent = false;
  function pollVoiceLevels() {
    if (!voice.joined && !voiceLevelsSent) return;
    const levels = {};
    if (voice.joined) {
      for (const [id, peer] of voicePeers) {
        const v = Fx.voiceLevel(peerAudioLevel(peer));
        if (v > 0.02) levels[id] = Math.round(v * 1000) / 1000;
      }
    }
    voiceSmoother.set(levels);
    const any = Object.keys(levels).length > 0;
    if (desktop && me && (desktopOverlay || obsOverlay) && (any || voiceLevelsSent)) desktop.overlay({ type: 'voice-levels', levels });
    voiceLevelsSent = any;
  }
  setInterval(pollVoiceLevels, 66);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { renderUptimes(); pollSpeaking(); speakingTicker.sync(); }
  });

  // ---- tela

  function voiceStateIcon(state, className) {
    const off = state.deafened || state.muted;
    const node = icon(state.deafened ? 'headphonesOff' : state.muted ? 'micOff' : 'mic');
    node.classList.add(className);
    node.classList.toggle('is-off', off);
    node.title = state.deafened ? __('Na voz, sem ouvir nem falar') : state.muted ? __('Na voz, com o microfone desligado') : __('Na voz');
    return node;
  }

  function voiceMembers() {
    const myId = me && me.id;
    return [...users.values()]
      .filter((u) => u.voice && u.kind !== 'obs')
      .sort((a, b) => (b.id === myId) - (a.id === myId) || a.name.localeCompare(b.name));
  }

  // Volume da voz de cada pessoa, só pra você (no iPhone o navegador não deixa).
  const canAdjustVoice = (u) => voice.joined && Boolean(me) && u.id !== me.id && canSetVolume && desktopLayout.matches;

  // Ícone do microfone na lista da sala. Com você na voz, o balão dele diz o volume da voz
  // daquela pessoa, a rodinha muda (de 5 em 5%) e clicar abre o volume ali mesmo.
  function voiceIndicator(u) {
    const state = voiceStateIcon(u.voice, 'user-voice');
    if (u.silenced) { state.classList.add('is-silenced'); state.title = __('Microfone silenciado pela administração'); }
    if (!canAdjustVoice(u)) return state;
    const btn = el('button', 'user-voice-btn');
    btn.type = 'button';
    btn.dataset.wheel = '';
    btn.dataset.tipSub = __('Clique ou use a rodinha para mudar');
    const label = state.title;
    state.removeAttribute('title');
    const paint = (name) => {
      if (name !== u.name) return;
      const muted = voiceMuted.has(name);
      btn.dataset.tip = muted ? __('{state} · silenciado para você', { state: label }) : __('{state} · volume {percent}%', { state: label, percent: Math.round(voiceVolumeOf(name) * 100) });
      if (btn.classList.contains('is-muted') === muted && btn.firstChild) return;
      btn.classList.toggle('is-muted', muted);
      const off = icon('volumeX');
      off.classList.add('user-voice', 'is-off');
      btn.replaceChildren(muted ? off : state);
    };
    voicePainters.set(btn, paint);
    paint(u.name);
    btn.setAttribute('aria-label', __('Volume da voz de {name}', { name: u.name }));
    btn.setAttribute('aria-expanded', String(volumeOpenFor === u.id));
    btn.addEventListener('wheelstep', (e) => {
      const at = Math.round(voiceVolumeOf(u.name) * 100);
      const next = e.detail.dir > 0 ? Math.floor(at / 5) * 5 + 5 : Math.ceil(at / 5) * 5 - 5;
      setVoiceVolume(u.name, Math.min(VOICE_MAX, Math.max(0, next)) / 100);
      window.WssTips?.now(btn);
    });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      volumeOpenFor = volumeOpenFor === u.id ? null : u.id;
      renderUsers();
    });
    return btn;
  }

  function voiceVolumeRow(u) {
    const row = el('div', 'user-volume');
    const slider = el('input', 'volume');
    slider.type = 'range';
    slider.min = '0';
    slider.max = String(VOICE_MAX);
    slider.setAttribute('aria-label', __('Volume da voz de {name}', { name: u.name }));
    const value = el('span', 'user-volume-value');
    const mute = iconButton('volume', __('Silenciar'));
    mute.classList.add('user-volume-mute');
    // Em 0%, o botão também devolve o som, na metade.
    mute.addEventListener('click', () => {
      if (!voiceMuted.has(u.name) && !voiceVolumeOf(u.name)) setVoiceVolume(u.name, 0.5);
      else setVoiceMuted(u.name, !voiceMuted.has(u.name));
    });
    const paint = (name) => {
      if (name !== u.name) return;
      const percent = Math.round(voiceVolumeOf(name) * 100), muted = voiceMuted.has(name), silent = muted || !percent;
      slider.value = String(percent);
      slider.style.setProperty('--fill', `${(percent / VOICE_MAX) * 100}%`);
      value.textContent = `${percent}%`;
      row.classList.toggle('is-muted', muted);
      if (mute.dataset.icon !== (silent ? 'volumeX' : 'volume')) setIcon(mute, silent ? 'volumeX' : 'volume', silent ? __('Ativar som') : __('Silenciar'));
    };
    voicePainters.set(row, paint);
    paint(u.name);
    // Perto do meio, gruda em 100%.
    slider.addEventListener('input', () => { const at = Number(slider.value); setVoiceVolume(u.name, (Math.abs(at - 100) <= 4 ? 100 : at) / 100); });
    row.append(mute, slider, value);
    // Mexer no volume não conta como clique na pessoa (que levaria até a transmissão).
    row.addEventListener('click', (e) => e.stopPropagation());
    row.addEventListener('keydown', (e) => e.stopPropagation());
    return row;
  }

  function closeVoiceVolume() {
    volumeOpenFor = null;
    for (const node of userListEl.querySelectorAll('.user-volume')) {
      node.parentElement.classList.remove('has-volume');
      node.remove();
    }
    for (const btn of userListEl.querySelectorAll('.user-voice-btn')) btn.setAttribute('aria-expanded', 'false');
  }

  document.addEventListener('pointerdown', (e) => {
    if (volumeOpenFor && e.target.closest && !e.target.closest('.user-volume, .user-voice-btn')) closeVoiceVolume();
  });

  function renderVoice() {
    syncVoiceKeys();
    const members = me ? voiceMembers() : [];
    btnVoice.hidden = voice.joined;
    voiceControls.hidden = !voice.joined;
    btnVoice.disabled = voice.joining || !me;
    btnVoice.replaceChildren(icon('headphones'), el('span', 'btn-label', voice.joining ? __('Entrando…') : __('Voz')));
    btnVoice.setAttribute('aria-label', __('Entrar no chat de voz'));
    const on = micEnabled();
    setIcon(btnMic, on ? 'mic' : 'micOff', voice.noMic ? __('Sem microfone') : on ? __('Desligar microfone') : __('Ligar microfone'));
    btnMic.classList.toggle('is-off', !on);
    btnMic.disabled = voice.noMic;
    setIcon(btnDeafen, voice.deafened ? 'headphonesOff' : 'headphones', voice.deafened ? __('Ativar áudio da voz') : __('Silenciar a voz'));
    btnDeafen.classList.toggle('is-off', voice.deafened);
    setIcon(btnVoiceLeave, 'phoneOff', __('Sair da voz'));
    $('voice-bar').classList.toggle('is-joined', voice.joined);

    voicePeople.hidden = !members.length;
    const faces = members.slice(0, 4).map((u) => {
      const face = avatar(u.name);
      face.dataset.voiceId = u.id;
      return face;
    });
    if (members.length > 4) faces.push(el('span', 'voice-more', `+${members.length - 4}`));
    voicePeople.replaceChildren(...faces);
    voicePeople.title = members.length ? __('Na voz: {map}', { map: members.map((u) => u.name).join(', ') }) : '';
    voicePeople.setAttribute('aria-label', voicePeople.title || __('Ninguém na voz'));
    if (!voice.joined && speakingPainted) pollSpeaking();
    speakingTicker.sync();
    window.WssMobileHost?.changed();
  }

  btnVoice.addEventListener('click', joinVoice);
  btnMic.addEventListener('click', toggleMic);
  btnDeafen.addEventListener('click', toggleDeafen);
  btnVoiceLeave.addEventListener('click', leaveVoice);
  voicePeople.addEventListener('click', () => setSidebar(true, true));
  renderVoice();

  // ---------- app de desktop ----------

  // Dentro do app (Electron), o que acontece na SUA transmissão (alguém apontando,
  // desenhando ou reagindo) aparece também na sua tela de verdade, numa camada por cima
  // de tudo que fica de fora da captura. No navegador, o rodapé oferece o app.
  const desktop = window.wssDesktop || null;
  // As ferramentas de imagem: o menu do botão direito e o visualizador (image-tools.js).
  // As abas do Perfil e dos Detalhes da transmissão: o traço embaixo desliza até a escolhida.
  for (const list of document.querySelectorAll('.profile-tabs, .sharing-tabs')) window.WssMotion?.glide(list, { kind: 'line' });
  const imageTools = window.WssImageTools?.create({ desktop, notify: (kind, text, action) => notices.show({ id: 'image-tools', kind, text, timeout: kind === 'error' ? 8000 : 4000, actions: action ? [action] : [] }) }) || null;
  const imageViewer = imageTools?.viewer($('image-view')) || null;
  // A foto de alguém (na lista, no chat, no perfil): botão direito com ver, copiar e salvar.
  document.addEventListener('contextmenu', (e) => {
    const face = e.target.closest?.('.avatar.has-photo');
    const url = face && /url\("?([^")]+)"?\)/.exec(face.style.backgroundImage || '')?.[1];
    if (!url || !imageTools) return;
    const name = face.dataset.name || face.closest('[data-name]')?.dataset.name || '';
    const item = { url, noun: 'foto', title: name, subtitle: __('Foto de perfil'), stem: `${window.wssClipNames.clean(name) || __('Foto')}_foto` };
    imageTools.menu(e, item, { view: () => imageViewer?.open([item], 0) });
  });

  // ---------- Configurações: iguais no app e no navegador ----------
  // No app, a janela de Configurações dele. No navegador, a MESMA página
  // (/settings/settings.html, do app) num popup por cima da sala: ela desenha o fundo
  // escurecido e o cartão, e fala com a sala pelo wssRoomSettings (settings-web.js).
  // Perfil, OBS, atalhos, teste de conexão e mouse e controle abrem a aba certa dela.
  let settingsLayer = null;
  let settingsReturnFocus = null;
  function openSettings(section = 'profile') {
    if (desktop && typeof desktop.openSettings === 'function') { desktop.openSettings(section); return; }
    if (!me && !accountsMode) return;
    if (!settingsLayer) {
      settingsLayer = document.createElement('dialog');
      settingsLayer.className = 'settings-layer';
      settingsLayer.setAttribute('aria-label', __('Configurações'));
      const frame = document.createElement('iframe');
      frame.title = __('Configurações');
      frame.src = '/settings/settings.html';
      settingsLayer.append(frame);
      // Esc com o foco fora da página das Configurações (raro): fecha igual.
      settingsLayer.addEventListener('cancel', (e) => { e.preventDefault(); closeSettings(); });
      document.body.append(settingsLayer);
    }
    const frame = settingsLayer.querySelector('iframe');
    if (!settingsLayer.open) {
      settingsReturnFocus = document.activeElement;
      settingsLayer.showModal();
    }
    const show = () => {
      frame.contentWindow.wssSettingsSection(section);
      frame.focus();
    };
    if (frame.contentWindow && typeof frame.contentWindow.wssSettingsSection === 'function') show();
    else frame.addEventListener('load', show, { once: true });
  }
  function closeSettings() {
    if (!settingsLayer || !settingsLayer.open) return;
    settingsLayer.close();
    if (settingsReturnFocus && document.contains(settingsReturnFocus)) settingsReturnFocus.focus();
    settingsReturnFocus = null;
  }
  window.WssSettings = Object.freeze({ open: openSettings, close: closeSettings });
  // A engrenagem embaixo da lista (o app põe a dele no mesmo lugar).
  // Espaço pausa e continua o YouTube que você está vendo. Fica de fora num campo de texto, com uma
  // janela aberta, num botão alcançado pelo teclado (aperta o botão) e se for tecla de outro atalho.
  document.addEventListener('keydown', (e) => {
    if (e.key !== ' ' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !me || appEl.hidden) return;
    if (document.querySelector('dialog[open]') || (controlling && controlHover)) return;
    const at = e.target;
    if (at.closest?.('textarea, select, [contenteditable="true"], .img-menu, input:not([type=range], [type=checkbox], [type=radio], [type=button], [type=submit])')) return;
    if (at.closest?.('button, a, summary, [role=button], [role=tab], input:not([type=range])') && !window.WssSpace?.fromMouse()) return; // i18n-ok
    if (ROOM_KEYS.some((k) => bindingOf(k.id) === 'Space')) return;
    // Com um YouTube e um Jellyfin na tela: o que está debaixo do mouse ou em tela cheia.
    const together = jellyfinTogether?.hovered() || !youtubeTogether?.canToggle() ? jellyfinTogether : youtubeTogether;
    if (e.repeat ? together?.canToggle() : together?.toggle()) e.preventDefault();
  });

  const btnSettings = $('btn-settings');
  btnSettings.hidden = Boolean(desktop);
  btnSettings.addEventListener('click', () => openSettings('profile'));
  // Ctrl+, como no app.
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === ',' || e.code === 'Comma') && me) {
      e.preventDefault();
      openSettings('profile');
    }
  });
  let desktopOverlay = false;

  function toDesktopOverlay(stream, event) {
    if (!desktop || !me) return;
    // A sua tela: a captura do navegador (o id é o seu) ou a nativa (o id é o da publicação pelo
    // repasse); pelo OBS, quando a camada está no monitor do OBS.
    const mine = (desktopOverlay && (stream === me.id || (Boolean(localGame?.live) && stream === myObsStreamId())))
      || (obsOverlay && stream === myObsStreamId());
    if (mine) desktop.overlay(event);
  }

  // Transmitindo pelo OBS com credencial vinculada, as marcações também aparecem na sua
  // tela: o app abre a camada no monitor que o OBS captura (escolhido na janela do OBS).
  let obsOverlayWanted = false;
  let obsOverlay = false;
  const desktopObs = () => Boolean(desktop) && typeof desktop.obs === 'function';

  function myObsStreamId() {
    if (!me) return null;
    for (const u of users.values()) {
      if (u.kind === 'obs' && u.ownerId === me.id && u.source !== 'camera') return u.id; // a câmera não é a "minha transmissão" (controle, marcações)
    }
    return null;
  }

  function renderObsOverlayTag() {
    const s = streams.get(myObsStreamId());
    if (s && s.overlayTag) s.overlayTag.hidden = !obsOverlay;
  }

  function syncObsOverlay() {
    if (!desktopObs()) return;
    const live = Boolean(myObsStreamId());
    if (live === obsOverlayWanted) {
      renderObsOverlayTag();
      return;
    }
    obsOverlayWanted = live;
    if (!live) obsOverlay = false;
    desktop.obs(live).then((result) => {
      if (obsOverlayWanted === live) obsOverlay = live && Boolean(result && result.overlay);
      renderObsOverlayTag();
      checkControlTargets();
    }).catch(() => {});
  }

  function startDesktopOverlay() {
    if (!desktop) return;
    desktop.sharing(true).then((result) => {
      desktopOverlay = Boolean(result && result.overlay) && Boolean(localStream || localGame?.live);
      const virtual = Boolean(result && result.virtual) && Boolean(localStream);
      if (virtual !== localVirtual) { localVirtual = virtual; renderUsers(); }
      renderSelfTile();
      checkControlTargets();
    }).catch(() => {});
  }

  function stopDesktopOverlay() {
    desktopOverlay = false;
    if (desktop) desktop.sharing(false).catch(() => {});
    checkControlTargets();
  }

  if (desktop && typeof desktop.onOverlayState === 'function') {
    desktop.onOverlayState((state) => {
      desktopOverlay = Boolean((localStream || localGame?.live) && state.share);
      obsOverlay = Boolean(obsOverlayWanted && state.obs);
      renderSelfTile();
      renderObsOverlayTag();
      desktop.caps().then((caps) => {
        desktopCaps = caps;
        checkControlTargets();
        if (controlDialog.open) renderControlPanel();
      }).catch(() => {});
    });
  }

  // Modo desenho do app (Ctrl+Shift+D): o que você rabisca na sua tela de verdade vai pra
  // quem assiste a sua transmissão (pelo app ou pelo OBS), e aparece também no seu quadro.
  function onLocalDraw(msg) {
    if (!me || !msg) return;
    const stream = msg.owner === 'obs' ? myObsStreamId() : (localStream ? me.id : null);
    if (!stream) return;
    const id = `d${msg.id}`;
    if (msg.type === 'undo') {
      socket.emit('draw:undo', { stream, id });
      undoStroke(stream, me.name, id);
    } else if (msg.type === 'clear') {
      socket.emit('draw:clear', { stream });
      clearHeld(stream, me.name);
    } else if (msg.type === 'draw') {
      const points = Array.isArray(msg.points) ? msg.points : [];
      const hue = Number.isInteger(msg.hue) ? msg.hue : nameHue(me.name);
      const color = HEX_COLOR.test(msg.color || '') ? msg.color : undefined; // app 1.4.6+
      // Em pedaços de até 64 pontos (o tamanho máximo de cada mensagem no servidor).
      for (let i = 0; i < points.length || i === 0; i += 128) {
        const data = { stream, id, points: points.slice(i, i + 128), end: Boolean(msg.end) && i + 128 >= points.length, hold: true, hue, color, ...(msg.arrow === true ? { arrow: true } : {}) };
        socket.emit('draw', data);
        handleDraw({ ...data, name: me.name }, true);
      }
    }
  }

  if (desktop) {
    if (typeof desktop.onLocalDraw === 'function') desktop.onLocalDraw(onLocalDraw);
    for (const node of document.querySelectorAll('.desktop-only')) node.hidden = false;
    // As teclas dos atalhos globais que a pessoa escolheu (sem tecla: some da lista).
    const kbds = (text) => WssI18n.keys(text).split('+').flatMap((part, i) => (i ? ['+', el('kbd', '', part)] : [el('kbd', '', part)]));
    desktop.onShortcutKeys?.((keys) => {
      for (const dt of document.querySelectorAll('#keys-dialog dt[data-key-global]')) {
        const text = keys?.[dt.dataset.keyGlobal] || '';
        dt.replaceChildren(...(text ? kbds(text) : []));
        dt.hidden = !text;
        if (dt.nextElementSibling) dt.nextElementSibling.hidden = !text;
      }
      const hint = $('revoke-keys-hint');
      if (hint) {
        hint.hidden = !keys?.revoke;
        if (keys?.revoke) hint.replaceChildren(' ', ...WssI18n.nodes('{keys} revoga tudo na hora.', { keys: kbds(keys.revoke) }));
      }
    });
    $('btn-server').hidden = false;
    $('btn-server').addEventListener('click', () => {
      leaveVoice();
      stopSharing();
      desktop.changeServer();
    });
    sidebarVersionEl.title = __('App de desktop {version}', { version: desktop.version });
  } else {
    $('desktop-download').hidden = isTouch;
  }

  // ---------- aviso de versão nova do app ----------

  // O app procura versão nova ao abrir, a cada 15 minutos e ao voltar pra ele. Instalado:
  // "Atualizar" baixa, instala e reabre o app; com as atualizações automáticas, ele baixa
  // sozinho e o aviso só aparece pronto ("Reiniciar"). Portátil: "Baixar" abre a página da
  // versão nova. O aviso fica até fechar; fechado, some até o app abrir de novo (fica o link
  // no rodapé).
  const APP_UPDATE_LATER = 'wss-app-update-later';
  let appUpdate = null;

  function appUpdateLater() {
    try { return sessionStorage.getItem(APP_UPDATE_LATER); } catch { return null; }
  }
  let appUpdateHidden = false; // sem sessionStorage: fechado só até mudar o estado

  // Fechar vale pra versão e pro estado: depois de fechar "Saiu a versão X", o "X está
  // pronta" aparece mesmo assim.
  const laterKey = (u) => (u.state === 'ready' ? `ready:${u.version}` : u.version);

  function renderAppUpdate() {
    const u = appUpdate;
    const pending = Boolean(u) && (u.state === 'available' || u.state === 'error' || u.state === 'ready');
    // Baixando sozinho (atualizações automáticas): não mostra nada até ficar pronta.
    const busy = Boolean(u) && ((u.state === 'downloading' && !u.background) || u.state === 'installing');
    const later = pending && (appUpdateLater() === laterKey(u) || appUpdateHidden === laterKey(u));
    $('btn-app-update-link').hidden = !later;
    $('btn-app-update-link').textContent = u?.state === 'ready' ? __('Reiniciar e atualizar') : __('Atualizar o app');
    if (!(pending || busy) || later) { notices.close('app-update'); return; }
    let text;
    let action = null;
    if (u.state === 'ready') {
      text = __('A versão {version} está pronta. Reinicie para aplicar.', { version: u.version });
      action = __('Reiniciar');
    } else if (u.state === 'available') {
      text = __('Versão {version} disponível. Você está na {current}.', { version: u.version, current: u.current });
      action = u.mode === 'install' ? __('Atualizar') : __('Baixar');
    } else if (u.state === 'downloading') {
      text = __('Baixando a versão {version}… {percent}%', { version: u.version, percent: u.percent || 0 });
    } else if (u.state === 'installing') {
      text = __('Instalando a versão {version}. O app será reiniciado.', { version: u.version });
    } else {
      text = __('Não foi possível atualizar automaticamente. Baixe a versão {version}.', { version: u.version });
      action = __('Baixar');
    }
    const opts = {
      kind: u.state === 'error' ? 'error' : 'update',
      text,
      actions: action && !busy ? [{ label: action, primary: true, run: () => { runAppUpdate(); return false; } }] : [],
      progress: u.state === 'downloading' ? u.percent || 0 : u.state === 'installing' ? 100 : null,
    };
    if (notices.update('app-update', opts)) return;
    notices.show({ id: 'app-update', timeout: 0, ...opts, onClose: (reason) => {
      if (reason !== 'user' || !appUpdate) return;
      const key = laterKey(appUpdate);
      try { sessionStorage.setItem(APP_UPDATE_LATER, key); } catch {}
      appUpdateHidden = key;
      renderAppUpdate();
    } });
  }

  function runAppUpdate() {
    if (!appUpdate) return;
    const busyWith = localStream ? 'share' : voice.joined ? 'voice' : null;
    if (busyWith && appUpdate.state === 'ready'
      && !window.confirm(busyWith === 'share' ? __('Você está transmitindo. O app será reiniciado para aplicar a versão nova. Reiniciar agora?')
        : __('Você está na voz. O app será reiniciado para aplicar a versão nova. Reiniciar agora?'))) return;
    if (busyWith && appUpdate.state === 'available' && appUpdate.mode === 'install'
      && !window.confirm(busyWith === 'share' ? __('Você está transmitindo. O app será reiniciado depois do download. Atualizar agora?')
        : __('Você está na voz. O app será reiniciado depois do download. Atualizar agora?'))) return;
    try { sessionStorage.removeItem(APP_UPDATE_LATER); } catch {}
    appUpdateHidden = false;
    desktop.update().catch(() => {});
  }

  // "Verificar atualização" (rodapé da lista, no app): procura agora, sem precisar reabrir
  // o app. Aproveita e confere se o servidor já está numa versão mais nova que esta página.
  const btnCheckUpdate = $('btn-check-update');
  async function checkUpdatesNow() {
    btnCheckUpdate.disabled = true;
    btnCheckUpdate.textContent = __('Verificando…');
    let serverNew = false;
    try {
      const res = await fetch('/version', { cache: 'no-store' });
      const { version } = await res.json();
      serverNew = Boolean(version && pageVersion && version !== pageVersion);
      if (serverNew) showServerUpdate(version);
    } catch {}
    const found = (await desktop.checkUpdate().catch(() => null)) || { result: 'error' };
    btnCheckUpdate.disabled = false;
    btnCheckUpdate.textContent = __('Verificar atualização');
    let text;
    if (found.result === 'available') {
      try { sessionStorage.removeItem(APP_UPDATE_LATER); } catch {} // mesmo se tinha fechado o aviso
      appUpdateHidden = false;
      renderAppUpdate();
      text = __('Versão {version} disponível.', { version: found.version });
    } else if (found.result === 'ready') {
      try { sessionStorage.removeItem(APP_UPDATE_LATER); } catch {}
      appUpdateHidden = false;
      renderAppUpdate();
      text = __('A versão {version} está pronta para instalar.', { version: found.version });
    } else if (found.result === 'busy') {
      text = __('A versão nova já está sendo baixada.');
    } else if (found.result === 'current') {
      text = __('O app está atualizado: versão {current}.', { current: found.current });
    } else if (found.result === 'off') {
      text = __('Atualização automática indisponível ao rodar pelo código-fonte.');
    } else {
      text = __('Não foi possível verificar atualizações.');
    }
    if (serverNew) text += ` ${__('O servidor também tem versão nova: recarregue a página.')}`;
    showToast(text);
    return text;
  }
  if (desktop && typeof desktop.checkUpdate === 'function') {
    btnCheckUpdate.hidden = false;
    btnCheckUpdate.addEventListener('click', checkUpdatesNow);
  }

  if (desktop && typeof desktop.onUpdate === 'function') {
    desktop.onUpdate((data) => {
      if (!data || typeof data.state !== 'string') return;
      appUpdate = data;
      renderAppUpdate();
    });
    $('btn-app-update-link').addEventListener('click', runAppUpdate);
  }

  // ---------- perfil: cor e foto ----------

  // A cor e a foto ficam salvas neste navegador (como o nick) e vão pro servidor a cada
  // entrada na sala. A foto: PNG/JPG/WebP viram um quadrado de 256 px; GIF vai do jeito
  // que está (animado), até 5 MB.
  const profileDialog = $('profile-dialog');
  const PHOTO_MAX_BYTES = 5 * 1024 * 1024;
  // Cores prontas (duas fileiras: vivas e escuras), como no Discord.
  const COLOR_PRESETS = [
    '#ff4d5e', '#ff8a3d', '#ffc53d', '#c6e83a', '#3ee07f', '#2ee6c8', '#3ccfff', '#4d8dff', '#9b6bff', '#f25ce0',
    '#b3263a', '#c25a12', '#a87b0c', '#5f8f14', '#16884a', '#11867a', '#14709e', '#2848b8', '#5d34b8', '#a12d8f',
  ];
  let colorSendTimer = null;

  // A setinha com a fotinha (ou a letrinha) na cor da pessoa: a mesma da tela de quem
  // transmite.
  const CURSOR_ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 2.5 19.5 13l-7 1.2-3.6 6.3z"/></svg>';

  function cursorNode() {
    const node = el('div', 'mouse-cursor');
    node.innerHTML = CURSOR_ARROW;
    node.append(el('span', 'cursor-badge'));
    return node;
  }

  // Clique/rodinha de alguém: a animação fica parada onde aconteceu (js/fx.js), não vai
  // junto do mouse. layer: onde ela entra; left/top: CSS com a unidade.
  function showClick(layer, left, top, kind, name) {
    Fx.click(layer, left, top, kind, styleOf(name), markFill(toneOf(name)));
  }

  function paintCursor(node, name) {
    const photo = profileAvatars.get(name);
    const badge = node.querySelector('.cursor-badge');
    const tone = toneOf(name);
    node.style.setProperty('--c', markFill(tone));
    node.style.setProperty('--ink', inkFor(tone));
    badge.textContent = photo ? '' : [...name][0] || '?';
    badge.style.backgroundImage = photo ? `url("${photo}")` : '';
    badge.classList.toggle('has-photo', Boolean(photo));
    paintFrame(badge, name);
    // Modelo da setinha, tamanho e efeito. No seu próprio mouse a setinha é o cursor do
    // sistema: aqui vai só o efeito (a sua foto você não vê; os outros veem).
    Fx.applyCursor(node, styleOf(name), { arrow: !node.classList.contains('my-badge') });
  }

  // A foto fica no IndexedDB (cabe um GIF de 5 MB, o localStorage não aguenta bem).
  const photoStore = {
    db: null,
    open() {
      if (!this.db) {
        this.db = new Promise((resolve, reject) => {
          const req = indexedDB.open('wss-profile', 1);
          req.onupgradeneeded = () => req.result.createObjectStore('files');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      }
      return this.db;
    },
    // key: 'avatar' (a foto) ou 'fx-cursor' / 'fx-ping' (as imagens do estilo).
    async get(key = 'avatar') {
      try {
        const db = await this.open();
        return await new Promise((resolve) => {
          const req = db.transaction('files').objectStore('files').get(key);
          req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
          req.onerror = () => resolve(null);
        });
      } catch {
        return null;
      }
    },
    async set(blob, key = 'avatar') {
      try {
        const db = await this.open();
        await new Promise((resolve, reject) => {
          const tx = db.transaction('files', 'readwrite');
          if (blob) tx.objectStore('files').put(blob, key);
          else tx.objectStore('files').delete(key);
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
        return true;
      } catch {
        return false;
      }
    },
  };

  async function preparePhoto(file) {
    const gif = file.type === 'image/gif' || (!file.type && /\.gif$/i.test(file.name));
    if (gif) {
      if (file.size > PHOTO_MAX_BYTES) throw new Error(__('Esse GIF passa de 5 MB. Escolha um menor.'));
      return file; // do jeito que veio, animado
    }
    // PNG animado (o editor de imagem faz assim as fotos animadas): vai como veio.
    if ((file.type === 'image/png' || /\.png$/i.test(file.name)) && file.size <= PHOTO_MAX_BYTES) {
      const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
      for (let i = 8; i + 4 <= head.length; i += 1) {
        if (head[i] === 0x61 && head[i + 1] === 0x63 && head[i + 2] === 0x54 && head[i + 3] === 0x4c) return file; // acTL
      }
    }
    if (!/^image\/(png|jpeg|webp)$/.test(file.type) && !/\.(png|jpe?g|webp)$/i.test(file.name)) {
      throw new Error(__('Use uma foto PNG, JPG, WebP ou GIF.'));
    }
    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch {
      throw new Error(__('Não foi possível abrir esta imagem.'));
    }
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 256, 256);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
    if (!blob) throw new Error(__('Não foi possível preparar a foto.'));
    return blob;
  }

  let assetUploadHttp = false;
  async function sendImageAsset(kind, blob) {
    if (!me || !socket.connected) return { error: __('Entre na sala primeiro.') };
    const owner = me;
    if (blob && assetUploadHttp) {
      const permit = await new Promise(resolve => {
        const timer = setTimeout(() => resolve({ error: __('Não foi possível autorizar o upload.') }), 10000);
        socket.emit('asset:permit', kind, reply => { clearTimeout(timer); resolve(reply || {}); });
      });
      if (permit.error) return permit;
      if (owner !== me || !socket.connected) return { error: __('A sessão mudou durante o upload.') };
      if (permit.url !== '/asset-upload' || !/^[a-f0-9]{64}$/.test(permit.token || '')) return { error: __('Autorização de upload inválida.') };
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 60000);
      try {
        const response = await fetch(permit.url, { method: 'POST', cache: 'no-store', signal: controller.signal,
          headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer ' + permit.token }, body: blob });
        const result = await response.json();
        if (owner !== me || !socket.connected) return { error: __('A sessão mudou durante o upload.') };
        return response.ok ? result : { error: result.error || __('Não foi possível enviar a imagem.') };
      } catch { return { error: __('Não foi possível enviar a imagem. Tente novamente.') }; }
      finally { clearTimeout(timer); }
    }
    // Servidor antigo: caminho anterior. Remoções pequenas também ficam no socket.
    const data = blob ? await blob.arrayBuffer() : null;
    if (owner !== me || !socket.connected) return { error: __('A sessão mudou durante o upload.') };
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve({ error: __('O servidor não respondeu (ele já foi atualizado?).') }), 60000);
      const reply = value => { clearTimeout(timer); resolve(owner === me ? value || { error: __('Não foi possível enviar a imagem.') } : { error: __('A sessão mudou durante o upload.') }); };
      if (kind === 'avatar') socket.emit('avatar', data, reply);
      else socket.emit('fx:image', { kind, data }, reply);
    });
  }

  // Manda a foto (ou null pra tirar) pro servidor.
  async function sendPhoto(blob) {
    if (!me) return { error: __('Entre na sala primeiro.') };
    const res = await sendImageAsset('avatar', blob);
    if (res.ok && me && users.has(me.id)) {
      const self = users.get(me.id);
      if (res.avatar) self.avatar = res.avatar;
      else delete self.avatar;
      renderUsers();
    }
    return res;
  }

  // Com contas, o perfil fica no servidor (server/profiles.js): ao entrar, a página fica
  // com o de lá (cor, estilos, foto e imagens próprias) sem mandar nada de novo. As imagens
  // ficam também neste aparelho, que é de onde o editor abre.
  function adoptServerProfile(p) {
    myLookSettings = window.WssProfileLook.normalize(p.look);
    myColor = HEX_COLOR.test(p.color || '') ? p.color : null;
    myHue = !myColor && Number.isInteger(p.hue) ? p.hue : null;
    myStyle = plainStyle(p.style || null);
    for (const [kind, field] of Object.entries(IMAGE_FIELDS)) myImages[kind] = AVATAR_PATH.test(p[field] || '') ? p[field] : null;
    refreshMyFull();
    try {
      localStorage.setItem('wss-profile-look', JSON.stringify(myLookSettings));
      if (myColor) localStorage.setItem('wss-color', myColor); else localStorage.removeItem('wss-color');
      if (myHue !== null) localStorage.setItem('wss-hue', String(myHue)); else localStorage.removeItem('wss-hue');
      const plain = Fx.isDefault(myStyle) ? null : myStyle;
      if (plain) localStorage.setItem('wss-style', JSON.stringify(plain)); else localStorage.removeItem('wss-style');
    } catch {}
    indexProfiles();
    renderUsers();
    onMyProfileChanged();
    const files = { avatar: p.avatar, 'fx-cursor': p.cursorImg, 'fx-ping': p.pingImg, 'fx-frame': p.frameImg };
    for (const [key, url] of Object.entries(files)) {
      if (!AVATAR_PATH.test(url || '')) { photoStore.set(null, key); continue; }
      fetch(url).then((r) => (r.ok ? r.blob() : null)).then((blob) => { if (blob && blob.size) photoStore.set(blob, key); }).catch(() => {});
    }
  }

  // Entrou na sala: a foto salva vai junto, sem precisar escolher de novo (e as imagens
  // próprias da setinha e do ping também).
  async function restoreProfilePhoto() {
    const labels = { cursor: __('Imagem do ponteiro'), ping: __('Imagem do ping'), frame: __('Moldura da foto') };
    for (const kind of ['cursor', 'ping', 'frame']) {
      photoStore.get(`fx-${kind}`).then(async (saved) => {
        if (!saved || !me) return;
        const res = await sendFxImage(kind, saved);
        if (res.error) showToast(`${labels[kind]}: ${res.error}`);
      });
    }
    const blob = await photoStore.get();
    if (!blob || !me) return;
    const res = await sendPhoto(blob);
    if (res.error) showToast(__('Foto de perfil: {error}', { error: res.error }));
  }

  // Imagens próprias do estilo (a setinha e o ping): manda (ou tira, com null) e guarda o
  // endereço que o servidor deu.
  async function sendFxImage(kind, blob) {
    if (!me) return { error: __('Entre na sala primeiro.') };
    const res = await sendImageAsset(kind, blob);
    if (res.ok) {
      myImages[kind] = AVATAR_PATH.test(res.url || '') ? res.url : null;
      if (me && users.has(me.id)) {
        const field = IMAGE_FIELDS[kind];
        if (myImages[kind]) users.get(me.id)[field] = myImages[kind];
        else delete users.get(me.id)[field];
      }
      if (kind === 'frame') renderUsers();
      else refreshMyFull();
      onMyProfileChanged();
    }
    return res;
  }

  // Escolheu um arquivo no editor: prepara (lê .cur/.ani, reduz...), manda e guarda.
  async function uploadFxImage(kind, file) {
    if (!window.WssFxImage) return { error: __('Recarregue a página para usar imagens próprias.') };
    let prepared;
    try {
      prepared = await window.WssFxImage.prepare(file, kind);
    } catch (err) {
      return { error: err.message || __('Não foi possível usar esta imagem.') };
    }
    const res = await sendFxImage(kind, prepared.blob);
    if (res.error) return res;
    if (!(await photoStore.set(prepared.blob, `fx-${kind}`))) showToast(__('Imagem aplicada, mas não foi possível salvá-la neste dispositivo.'));
    return { ok: true, url: myImages[kind], hx: prepared.hx, hy: prepared.hy };
  }

  async function removeFxImage(kind) {
    await photoStore.set(null, `fx-${kind}`);
    return sendFxImage(kind, null);
  }

  // Moldura personalizada: GIF vai como veio (animado); as outras viram um quadrado de 256 px
  // com fundo transparente, a imagem inteira centralizada.
  const FRAME_MAX_BYTES = 2 * 1024 * 1024;
  async function prepareFrame(file) {
    const gif = file.type === 'image/gif' || (!file.type && /\.gif$/i.test(file.name));
    if (!gif && !/^image\/(png|webp)$/.test(file.type) && !/\.(png|webp)$/i.test(file.name)) {
      throw new Error(__('Use PNG, WebP ou GIF com fundo transparente.'));
    }
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error(__('Não foi possível abrir esta imagem.')); }
    try {
      if (gif) {
        if (file.size > FRAME_MAX_BYTES) throw new Error(__('O GIF passa de 2 MB.'));
        if (bitmap.width > 512 || bitmap.height > 512) throw new Error(__('O GIF pode ter até 512 × 512 px.'));
        return file;
      }
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const scale = 256 / Math.max(bitmap.width, bitmap.height);
      const w = bitmap.width * scale, h = bitmap.height * scale;
      canvas.getContext('2d').drawImage(bitmap, (256 - w) / 2, (256 - h) / 2, w, h);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.92));
      if (!blob) throw new Error(__('Não foi possível preparar a imagem.'));
      return blob;
    } finally { if (bitmap.close) bitmap.close(); }
  }

  async function uploadFrameImage(file) {
    let blob;
    try { blob = await prepareFrame(file); } catch (err) { return { error: err.message || __('Não foi possível usar esta imagem.') }; }
    const res = await sendFxImage('frame', blob);
    if (res.error) return res;
    if (!(await photoStore.set(blob, 'fx-frame'))) showToast(__('Moldura aplicada, mas não foi possível salvá-la neste dispositivo.'));
    return { ok: true, url: myImages.frame };
  }

  // color: '#rrggbb' ou null (automática). send 'now': manda já (soltou o mouse, clicou numa
  // cor pronta...); sem, espera 300 ms parado (arrastando no seletor).
  function setMyColor(color, send) {
    myColor = HEX_COLOR.test(color || '') ? color : null;
    myHue = null;
    try {
      if (myColor) localStorage.setItem('wss-color', myColor);
      else localStorage.removeItem('wss-color');
      localStorage.removeItem('wss-hue');
    } catch {}
    const msg = { hue: myColor ? hexHue(myColor) : null, color: myColor };
    if (me && users.has(me.id)) {
      const self = users.get(me.id);
      if (myColor) Object.assign(self, msg);
      else {
        delete self.hue;
        delete self.color;
      }
    }
    clearTimeout(colorSendTimer);
    if (send === 'now') {
      socket.emit('profile', msg);
      if (myColor && !COLOR_PRESETS.includes(myColor)) rememberColor(myColor);
    } else {
      colorSendTimer = setTimeout(() => socket.emit('profile', msg), 300);
    }
    renderUsers();
    renderProfileDialog();
  }

  // As últimas cores personalizadas que você usou.
  const RECENT_COLORS = 8;
  function recentColors() {
    try {
      const list = JSON.parse(localStorage.getItem('wss-color-recent') || '[]');
      return Array.isArray(list) ? list.filter((c) => HEX_COLOR.test(c)).slice(0, RECENT_COLORS) : [];
    } catch {
      return [];
    }
  }
  function rememberColor(color) {
    const list = [color, ...recentColors().filter((c) => c !== color)].slice(0, RECENT_COLORS);
    try {
      localStorage.setItem('wss-color-recent', JSON.stringify(list));
    } catch {}
  }

  function sendDesktopIdentity() {
    if (!me || !desktop || typeof desktop.identity !== 'function') return;
    const tone = toneOf(me.name);
    desktop.identity({ hue: tone.hue, color: markFill(tone), style: absoluteStyle(myFull) });
  }

  // O estilo do mouse e das marcações (aba "Mouse e efeitos" do perfil, ou as
  // Configurações do app): salvo neste navegador e mandado pra sala na hora.
  let styleSendTimer = null;
  let pendingStyle = null; // o estilo esperando pra ir pro servidor
  function setMyStyle(style) {
    myStyle = plainStyle(style);
    refreshMyFull();
    const plain = Fx.isDefault(myStyle) ? null : myStyle;
    try {
      if (plain) localStorage.setItem('wss-style', JSON.stringify(plain));
      else localStorage.removeItem('wss-style');
    } catch {}
    if (me && users.has(me.id)) {
      const self = users.get(me.id);
      if (plain) self.style = plain;
      else delete self.style;
    }
    clearTimeout(styleSendTimer);
    pendingStyle = { style: plain };
    styleSendTimer = setTimeout(flushStyle, 150);
    onMyProfileChanged();
  }

  // Manda já o estilo que estava esperando (antes de um ping ou desenho, pra ele sair no
  // estilo novo).
  function flushStyle() {
    clearTimeout(styleSendTimer);
    if (!pendingStyle) return;
    socket.emit('profile', pendingStyle);
    pendingStyle = null;
  }

  // A aba "Mouse e efeitos": o editor com a prévia (js/fx.js), montado na primeira vez.
  let fxEditor = null;
  function myLook() {
    if (!me) return { color: '#4d8dff', ink: '#ffffff', letter: '?', photo: null, name: '' };
    const tone = toneOf(me.name);
    return { color: markFill(tone), ink: inkFor(tone), letter: [...me.name][0] || '?', photo: profileAvatars.get(me.name) || null, name: me.name,
      frame: myLookSettings.frame, frameImg: myImages.frame };
  }
  // Abas do perfil: 'look' (foto e cor), 'fx' (mouse e efeitos) e 'account' (nick e
  // senha, com contas). Aceita true/false do jeito antigo (fx ou não).
  const PROFILE_TABS = ['look', 'fx', 'account'];
  function selectProfileTab(which) {
    const name = which === true ? 'fx' : which === false ? 'look' : which;
    for (const tab of PROFILE_TABS) {
      const on = tab === name;
      $(`ptab-${tab}`).setAttribute('aria-selected', String(on));
      $(`ptab-${tab}`).tabIndex = on ? 0 : -1;
      $(`ppanel-${tab}`).hidden = !on;
    }
    if (name === 'fx' && !fxEditor) fxEditor = Fx.editor($('fx-editor'), { get: () => myFull, look: myLook, change: setMyStyle, images: { upload: uploadFxImage, remove: removeFxImage } });
    else if (name === 'fx') fxEditor.refresh();
    if (name === 'account') renderAccountTab();
  }
  for (const tab of PROFILE_TABS) {
    $(`ptab-${tab}`).addEventListener('click', () => selectProfileTab(tab));
    $(`ptab-${tab}`).addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const shown = PROFILE_TABS.filter((t) => !$(`ptab-${t}`).hidden);
      const next = shown[(shown.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : -1) + shown.length) % shown.length];
      selectProfileTab(next);
      $(`ptab-${next}`).focus();
    });
  }

  // Aba Conta: trocar o nick (único na sala: se já existir, o aviso vermelho) e a senha.
  function accountMessage(id, text, ok = false) {
    const el = $(id);
    el.textContent = text;
    el.classList.toggle('is-bad', !ok && Boolean(text));
    el.classList.toggle('is-ok', ok);
  }
  function renderAccountTab() {
    $('account-nick').value = account ? account.nick : '';
    accountMessage('account-nick-msg', '');
    accountMessage('account-pass-msg', '');
    for (const id of ['account-pass-current', 'account-pass-new', 'account-pass-new2']) $(id).value = '';
  }
  function changeNick(nick) {
    return new Promise((resolve) => {
      socket.emit('auth:nick', { nick }, (res) => {
        if (!res || res.error) { resolve({ error: (res && res.error) || __('Não foi possível trocar o nick.') }); return; }
        const renamed = account && res.account.nick !== account.nick;
        account = res.account;
        if (renamed) rejoin();
        resolve({ ok: true, nick: res.account.nick });
      });
    });
  }
  function changePassword(current, next) {
    return new Promise((resolve) => {
      socket.emit('auth:password', { current, next }, (res) => {
        if (!res || res.error) { resolve({ error: (res && res.error) || __('Não foi possível trocar a senha.') }); return; }
        account = res.account;
        resolve({ ok: true });
      });
    });
  }
  $('account-nick-save').addEventListener('click', async () => {
    const nick = $('account-nick').value.replace(/\s+/g, ' ').trim();
    if (!nick) { accountMessage('account-nick-msg', __('Digite um nick.')); return; }
    $('account-nick-save').disabled = true;
    const res = await changeNick(nick);
    $('account-nick-save').disabled = false;
    if (res.error) accountMessage('account-nick-msg', res.error);
    else accountMessage('account-nick-msg', __('Pronto: agora você é {nick}.', { nick: res.nick }), true);
  });
  $('account-pass-save').addEventListener('click', async () => {
    const current = $('account-pass-current').value;
    const next = $('account-pass-new').value;
    if (next.length < 6) { accountMessage('account-pass-msg', __('A senha nova precisa de pelo menos 6 caracteres.')); return; }
    if (next !== $('account-pass-new2').value) { accountMessage('account-pass-msg', __('As duas senhas novas não estão iguais.')); return; }
    $('account-pass-save').disabled = true;
    const res = await changePassword(current, next);
    $('account-pass-save').disabled = false;
    if (res.error) { accountMessage('account-pass-msg', res.error); return; }
    for (const id of ['account-pass-current', 'account-pass-new', 'account-pass-new2']) $(id).value = '';
    accountMessage('account-pass-msg', __('Senha trocada. As outras sessões da sua conta foram desconectadas.'), true);
  });

  // A sua cor ou foto mudou: a cor dos rabiscos no app, o seu mouse e a janela do perfil.
  function onMyProfileChanged() {
    sendDesktopIdentity();
    renderMyCursors();
    renderProfileDialog();
  }

  // ---- seletor de cor: quadrado (saturação × brilho), faixa do tom, código (HEX e RGB),
  // conta-gotas (qualquer lugar da tela), cores da sua foto e as recentes.
  const picker = { h: 0, s: 1, v: 1 }; // o tom fica guardado mesmo no cinza/preto
  const pickerEl = $('color-picker');
  const pickerHex = () => rgbToHex(...hsvToRgb(picker.h, picker.s, picker.v));

  function pickerFrom(hex) {
    const hsv = rgbToHsv(...hexToRgb(hex));
    if (hsv.s > 0.001 && hsv.v > 0.001) picker.h = hsv.h;
    picker.s = hsv.s;
    picker.v = hsv.v;
  }

  // A cor que o seletor mostra ao abrir: a escolhida ou a que você tem agora.
  const currentColor = () => myColor || (me ? markFill(toneOf(me.name)) : '#4d8dff');

  // force: arruma até o campo em que você está digitando (confirmou com Enter).
  function renderPicker(force = false) {
    if (pickerEl.hidden) return;
    const hex = pickerHex();
    const area = $('cp-area');
    const hue = $('cp-hue');
    area.style.setProperty('--hue', `hsl(${picker.h} 100% 50%)`);
    area.style.setProperty('--c', hex);
    hue.style.setProperty('--c', `hsl(${picker.h} 100% 50%)`);
    area.firstElementChild.style.left = `${picker.s * 100}%`;
    area.firstElementChild.style.top = `${(1 - picker.v) * 100}%`;
    hue.firstElementChild.style.left = `${(picker.h / 360) * 100}%`;
    area.setAttribute('aria-valuetext', __('saturação {round}%, brilho {round2}%', { round: Math.round(picker.s * 100), round2: Math.round(picker.v * 100) }));
    hue.setAttribute('aria-valuenow', String(Math.round(picker.h)));
    $('cp-preview').style.background = hex;
    // Não mexe no campo que você está digitando.
    const typing = force ? null : document.activeElement;
    if (typing !== $('cp-hex')) $('cp-hex').value = hex.toUpperCase();
    hexToRgb(hex).forEach((v, i) => {
      const field = $(['cp-r', 'cp-g', 'cp-b'][i]);
      if (typing !== field) field.value = String(v);
    });
  }

  // Uma fileira de bolinhas de cor (da foto, recentes).
  function renderChips(row, colors) {
    row.hidden = !colors.length;
    row.querySelector('.cp-chips').replaceChildren(...colors.map((color) => {
      const chip = el('button', 'cp-chip');
      chip.type = 'button';
      chip.style.setProperty('--sw', color);
      chip.title = color.toUpperCase();
      chip.setAttribute('aria-label', __('Usar a cor {toUpperCase}', { toUpperCase: color.toUpperCase() }));
      chip.classList.toggle('active', color === myColor);
      chip.addEventListener('click', () => {
        pickerFrom(color);
        setMyColor(color, 'now');
      });
      return chip;
    }));
  }

  // As cores que mais aparecem na sua foto (no GIF, a do primeiro quadro).
  const photoPalette = { url: null, colors: [] };
  async function loadPhotoPalette(url) {
    if (photoPalette.url === url) return;
    photoPalette.url = url;
    photoPalette.colors = [];
    const colors = await window.WssColor.loadPalette(url);
    if (photoPalette.url === url) { photoPalette.colors = colors; renderProfileDialog(); }
  }

  function setPickerOpen(open) {
    pickerEl.hidden = !open;
    $('color-custom').setAttribute('aria-expanded', String(open));
    if (open) pickerFrom(currentColor());
    renderProfileDialog();
  }

  function renderProfileDialog() {
    if (!profileDialog.open || !me) return;
    const tone = toneOf(me.name);
    paintAvatar($('profile-avatar'), me.name);
    const name = $('profile-name');
    name.textContent = me.name;
    name.style.setProperty('--name', nameFill(tone, '75% 72%'));
    paintCursor($('profile-cursor').firstElementChild, me.name);
    // Automática, personalizada (a escolhida fora das prontas, ou o tom de antes) ou pronta.
    const isAuto = !myColor && myHue === null;
    const isPreset = Boolean(myColor) && COLOR_PRESETS.includes(myColor);
    const auto = $('color-auto');
    const autoTone = { hue: autoHue(me.name) };
    auto.style.setProperty('--sw', avatarFill(autoTone));
    auto.style.setProperty('--ink', inkFor(autoTone));
    auto.classList.toggle('active', isAuto);
    auto.setAttribute('aria-pressed', String(isAuto));
    const custom = $('color-custom');
    const customOn = !isAuto && !isPreset;
    custom.classList.toggle('active', customOn);
    custom.classList.toggle('has-color', customOn);
    custom.setAttribute('aria-pressed', String(customOn));
    custom.style.setProperty('--sw', customOn ? markFill(tone) : 'transparent');
    custom.style.setProperty('--ink', customOn ? inkFor({ color: markFill(tone) }) : 'var(--text)');
    for (const btn of $('color-presets').children) {
      const on = btn.dataset.color === myColor;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
    const photo = profileAvatars.get(me.name) || null;
    loadPhotoPalette(photo);
    renderChips($('cp-photo'), photo ? photoPalette.colors : []);
    renderChips($('cp-recent'), recentColors());
    $('btn-photo-remove').hidden = !photo;
    renderPicker();
    if (fxEditor && !$('ppanel-fx').hidden) fxEditor.refresh();
  }

  function openProfile() {
    if (!me) return;
    openSettings('profile');
  }

  {
    const presets = $('color-presets');
    for (const color of COLOR_PRESETS) {
      const btn = el('button', 'color-preset');
      btn.type = 'button';
      btn.dataset.color = color;
      btn.title = color.toUpperCase();
      btn.style.setProperty('--sw', color);
      btn.style.setProperty('--ink', inkFor({ color }));
      btn.setAttribute('aria-label', __('Cor {toUpperCase}', { toUpperCase: color.toUpperCase() }));
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
      btn.addEventListener('click', () => {
        pickerFrom(color);
        setMyColor(color, 'now');
      });
      presets.append(btn);
    }
    $('profile-cursor').append(cursorNode());
  }
  $('color-auto').addEventListener('click', () => setMyColor(null, 'now'));
  $('color-custom').addEventListener('click', () => setPickerOpen(pickerEl.hidden));

  // Arrastar no quadrado e na faixa do tom (mouse, caneta ou dedo).
  function dragSlider(node, apply) {
    const move = (e) => {
      const r = node.getBoundingClientRect();
      apply(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)));
      setMyColor(pickerHex());
    };
    node.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      node.focus();
      node.setPointerCapture(e.pointerId);
      move(e);
    });
    node.addEventListener('pointermove', (e) => {
      if (node.hasPointerCapture(e.pointerId)) move(e);
    });
    const done = (e) => {
      if (!node.hasPointerCapture(e.pointerId)) return;
      node.releasePointerCapture(e.pointerId);
      setMyColor(pickerHex(), 'now');
    };
    node.addEventListener('pointerup', done);
    node.addEventListener('pointercancel', done);
  }
  dragSlider($('cp-area'), (x, y) => {
    picker.s = x;
    picker.v = 1 - y;
  });
  dragSlider($('cp-hue'), (x) => {
    picker.h = Math.min(359.9, x * 360);
  });

  // Setas do teclado: de 1 em 1 (com Shift, de 10 em 10). Entra nas recentes só a cor
  // em que você parou.
  let keyCommit = null;
  function arrowKeys(node, apply) {
    node.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 10 : 1;
      const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[e.key];
      if (!delta) return;
      e.preventDefault();
      apply(...delta);
      setMyColor(pickerHex());
      clearTimeout(keyCommit);
      keyCommit = setTimeout(() => setMyColor(pickerHex(), 'now'), 800);
    });
  }
  arrowKeys($('cp-area'), (dx, dy) => {
    picker.s = Math.min(1, Math.max(0, picker.s + dx / 100));
    picker.v = Math.min(1, Math.max(0, picker.v + dy / 100));
  });
  arrowKeys($('cp-hue'), (dx, dy) => {
    picker.h = (picker.h + dx + dy + 360) % 360;
  });

  // Digitando o código: vale assim que fica completo; Enter (ou sair do campo) confirma.
  // Enter não pode fechar a janela (o formulário dela fecha com Enter).
  function typedColor() {
    return normalizeHex($('cp-hex').value);
  }
  function rgbColor() {
    const values = ['cp-r', 'cp-g', 'cp-b'].map((id) => $(id).value.trim());
    if (!values.every((v) => /^\d{1,3}$/.test(v) && Number(v) <= 255)) return null;
    return rgbToHex(...values.map(Number));
  }
  // Confirma (manda já e entra nas recentes) com Enter ou quando o foco sai do grupo: de
  // R pra G não conta, senão cada passo da digitação virava uma cor recente.
  for (const [ids, read] of [[['cp-hex'], typedColor], [['cp-r', 'cp-g', 'cp-b'], rgbColor]]) {
    let dirty = false;
    const commit = () => {
      const color = read();
      if (dirty && color) {
        pickerFrom(color);
        setMyColor(color, 'now');
      }
      dirty = false;
      renderPicker(true); // arruma o que ficou no campo (ex.: "abc" vira "#AABBCC")
    };
    for (const id of ids) {
      const field = $(id);
      field.addEventListener('input', () => {
        dirty = true;
        const color = read();
        if (!color || color === myColor) return;
        pickerFrom(color);
        setMyColor(color);
      });
      field.addEventListener('focusout', (e) => {
        if (!ids.some((other) => $(other) === e.relatedTarget)) commit();
      });
      field.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        commit();
        field.select();
      });
    }
  }

  // Conta-gotas do Chrome/Edge e do app: a cor de qualquer pixel da tela.
  const eyeBtn = $('cp-eyedropper');
  eyeBtn.hidden = typeof window.EyeDropper !== 'function';
  eyeBtn.addEventListener('click', async () => {
    try {
      const { sRGBHex } = await new window.EyeDropper().open();
      const color = normalizeHex(sRGBHex);
      if (!color) return;
      pickerFrom(color);
      setMyColor(color, 'now');
    } catch {} // Esc: desistiu
  });
  $('btn-photo').addEventListener('click', () => $('photo-input').click());
  $('photo-input').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const error = $('photo-error');
    const btn = $('btn-photo');
    error.hidden = true;
    btn.disabled = true;
    btn.textContent = __('Enviando…');
    try {
      const blob = await preparePhoto(file);
      const res = await sendPhoto(blob);
      if (res.error) throw new Error(res.error);
      if (!(await photoStore.set(blob))) showToast(__('Foto aplicada, mas o navegador não permitiu salvá-la.'));
    } catch (err) {
      error.textContent = err.message || __('Não foi possível usar esta foto.');
      error.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = __('Escolher foto');
      renderProfileDialog();
    }
  });
  $('btn-photo-remove').addEventListener('click', async () => {
    const res = await sendPhoto(null);
    if (res.error) {
      $('photo-error').textContent = res.error;
      $('photo-error').hidden = false;
      return;
    }
    await photoStore.set(null);
    renderProfileDialog();
  });
  profileDialog.addEventListener('click', (e) => {
    if (e.target === profileDialog) profileDialog.close();
  });
  meAvatarEl.setAttribute('role', 'button');
  meAvatarEl.tabIndex = 0;
  meAvatarEl.title = __('Seu perfil: foto e cor');
  meAvatarEl.addEventListener('click', openProfile);
  meAvatarEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || (e.key === ' ' && !window.WssSpace?.fromMouse())) {
      e.preventDefault();
      openProfile();
    }
  });
  meNameEl.title = __('Seu perfil: foto e cor');
  meNameEl.addEventListener('click', openProfile);

  // ---------- mouse de quem assiste e controle remoto ----------

  const controlDialog = $('control-dialog');
  const round4 = (v) => Math.round(v * 10000) / 10000;
  // O seu mouse em cima das transmissões funciona como janelas do Windows: ele só aparece
  // (pra quem transmite, na tela dela, e pra quem assiste junto) na transmissão que você
  // clicou, a "ativa". Clicou fora dela (outro quadro, o chat, a lista...), trocou de
  // programa ou escondeu a página: ela fica inativa e o seu mouse some de lá. Cada
  // transmissão ainda tem um botão (em cima dela) pra desligar o seu mouse só ali; a
  // escolha fica salva por pessoa que transmite.
  let cursorDefault = true; // transmissões sem escolha própria (o antigo "mostrar o meu mouse")
  let cursorPrefs = {}; // nick de quem transmite -> true/false
  let showCursors = true; // você (transmitindo pelo app) vê o mouse de quem assiste
  let activeStream = null; // a transmissão "ativa" (a última que você clicou)
  try {
    cursorDefault = localStorage.getItem('wss-cursor') !== '0';
    showCursors = localStorage.getItem('wss-show-cursors') !== '0';
    const saved = JSON.parse(localStorage.getItem('wss-cursor-streams') || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      for (const [name, on] of Object.entries(saved)) if (typeof on === 'boolean') cursorPrefs[name] = on;
    }
  } catch {}
  const TILE_CONTROLS = '.tile-bar, .tile-audio, .tile-stats, .cursor-hint, .jf-library, .yt-queue, .yt-progress, button, select, input';
  const cursorOnFor = (s) => (typeof cursorPrefs[s.name] === 'boolean' ? cursorPrefs[s.name] : cursorDefault);
  // No YouTube o clique é do player: o seu mouse aparece só de passar por cima do vídeo.
  const cursorLive = (s) => (s.youtube ? s.over && userPrefs.mouseShare : activeStream === s.id) && cursorOnFor(s) && controlling !== s.id && s.watching;


  function saveCursorPrefs() {
    try {
      localStorage.setItem('wss-cursor', cursorDefault ? '1' : '0');
      localStorage.setItem('wss-cursor-streams', JSON.stringify(cursorPrefs));
    } catch {}
  }

  // Liga/desliga o seu mouse numa transmissão só (o botão em cima dela).
  function setCursorFor(s, on) {
    cursorPrefs[s.name] = on;
    saveCursorPrefs();
    if (!on && (s.youtube || activeStream === s.id)) deactivateCursor();
    renderCursorToggle(s);
  }

  // O antigo "mostrar o meu mouse" (Configurações do app de antes): vale pra todas.
  function setCursorDefault(on) {
    cursorDefault = on;
    cursorPrefs = {};
    saveCursorPrefs();
    if (!on) deactivateCursor();
    for (const s of markTiles()) renderCursorToggle(s);
  }

  function activateCursor(s, e) {
    if (activeStream === s.id) return;
    deactivateCursor();
    activeStream = s.id;
    s.tile.classList.add('cursor-active');
    if (me) s.tile.style.setProperty('--cursor-c', markFill(toneOf(me.name)));
    hideCursorHint(s);
    renderCursorToggle(s);
    if (s.cursorShare && e) s.cursorShare.update(e);
  }

  function deactivateCursor() {
    for (const y of ytMarks.values()) { y.over = false; y.cursorShare?.hide(); }
    const s = activeStream && streams.get(activeStream);
    activeStream = null;
    if (!s) return;
    s.tile.classList.remove('cursor-active');
    if (s.cursorShare) s.cursorShare.hide();
    renderCursorToggle(s);
  }

  // Fica ativa até clicar em outra transmissão ou trocar de programa (Alt+Tab, outra
  // janela); clicar no chat, na lista ou nas Configurações não muda nada. A janela das
  // Configurações é outra página dentro desta: o foco ir pra ela não é trocar de programa.
  document.addEventListener('pointerdown', (e) => {
    const s = activeStream && streams.get(activeStream);
    const other = e.target instanceof Element && e.target.closest('.tile');
    if (s && other && other !== s.tile) deactivateCursor();
  }, true);
  if (desktop && typeof desktop.onAppFocus === 'function') desktop.onAppFocus((on) => { if (!on) deactivateCursor(); });
  if (desktop && typeof desktop.onBackground === 'function') desktop.onBackground(setBackgrounded);
  else {
    window.addEventListener('blur', () => {
      setTimeout(() => { if (!document.hasFocus()) deactivateCursor(); }, 0);
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) deactivateCursor();
  });

  function renderCursorToggle(s) {
    if (!s.btnCursorShare) return;
    const on = cursorOnFor(s);
    const live = on && activeStream === s.id;
    setIcon(s.btnCursorShare, on ? 'pointer' : 'pointerOff', !on
      ? __('Mostrar meu ponteiro nesta transmissão')
      : __('Ocultar meu ponteiro nesta transmissão'));
    s.btnCursorShare.classList.toggle('cursor-off', !on);
    s.btnCursorShare.classList.toggle('active', live);
    s.btnCursorShare.setAttribute('aria-pressed', String(on));
  }

  // "Clique pra mostrar o seu mouse": aparece um pouquinho ao passar por uma transmissão
  // inativa (uma vez a cada entrada).
  function showCursorHint(s) {
    if (s.hintShown || cursorLive(s) || !cursorOnFor(s) || controlling === s.id || !s.watching) return;
    s.hintShown = true;
    clearTimeout(s.hintTimer);
    s.hintTimer = setTimeout(() => {
      if (!s.cursorHint) {
        s.cursorHint = el('div', 'cursor-hint');
        s.media.append(s.cursorHint);
      }
      s.cursorHint.textContent = __('Clique na transmissão para mostrar o seu ponteiro');
      s.cursorHint.classList.add('show');
      s.hintTimer = setTimeout(() => hideCursorHint(s), 2200);
    }, 450);
  }
  function hideCursorHint(s) {
    clearTimeout(s.hintTimer);
    if (s.cursorHint) s.cursorHint.classList.remove('show');
  }

  // Passando o mouse por cima da transmissão ativa: a posição vai (no máximo ~20 vezes
  // por segundo) pra quem transmite, que vê uma setinha na sua cor, na tela dela.
  function enableCursorShare(s) {
    let inside = false;
    const live = () => Boolean(me && socket.connected && markTile(s.id) === s && cursorLive(s));
    // Controlando o mouse de lá: a posição vai pelo controle, mas aqui continua o seu mouse
    // (setinha, foto e rastro), como em qualquer transmissão ativa.
    const visual = () => live() || Boolean(me && streams.get(s.id) === s && controlling === s.id && controlAllowed.get(s.id)?.devices.mouse);
    const positions = window.WssInputPacing.createLatest({ interval: 50, canSend: live,
      deliver(e) {
        const point = videoPoint(s.video, e.clientX, e.clientY);
        if (point) { inside = true; socket.emit('cursor', { stream: s.id, x: round4(point.x), y: round4(point.y) }); }
        else if (inside) { inside = false; socket.emit('cursor', { stream: s.id, gone: true }); }
      } });
    // O cursor nativo continua imediato. Só o enfeite visual acompanha o último
    // evento do frame; não depende dele o envio de posição/clique ou controle.
    const visuals = window.WssInputPacing.createFrameLatest({ canSend: visual,
      deliver(e) {
        const point = videoPoint(s.video, e.clientX, e.clientY);
        mirrorCursor(s, point && !e.target.closest(TILE_CONTROLS) ? e : null);
      } });
    const hide = () => {
      positions.clear(); visuals.clear();
      mirrorCursor(s, null);
      if (!inside) return;
      inside = false;
      if (me && socket.connected) socket.emit('cursor', { stream: s.id, gone: true });
    };
    const update = (e, immediate = true) => {
      if (!visual() || e.pointerType === 'touch') { hide(); return; }
      if (live()) positions.offer(e);
      else if (inside) { inside = false; positions.clear(); if (socket.connected) socket.emit('cursor', { stream: s.id, gone: true }); }
      visuals.offer(e);
      if (immediate) visuals.flush(); // Ativação por clique mantém o cursor imediato.
    };
    s.cursorShare = { update, hide, close() { positions.clear(); visuals.clear(); } };
    s.media.addEventListener('pointermove', (e) => {
      if (s.youtube) s.over = e.pointerType !== 'touch';
      update(e, false);
      if (!s.youtube && e.pointerType !== 'touch' && !e.target.closest(TILE_CONTROLS)) showCursorHint(s);
    });
    s.media.addEventListener('pointerleave', () => {
      s.hintShown = false;
      hideCursorHint(s);
      hide();
      s.over = false;
    });
    s.media.addEventListener('pointercancel', hide);
    // Clique e rolagem viram a animaçãozinha no seu mouse, pros outros (e no seu, aqui).
    const sendClick = (e, click) => {
      if (s.youtube) return; // ali o clique pausa e retoma
      if (e.pointerType === 'touch' || !me || e.target.closest(TILE_CONTROLS)) return;
      // Controlando: o efeito aparece aqui (lá, o app de quem transmite desenha no mouse de verdade).
      if (!cursorLive(s)) { if (visual() && videoPoint(s.video, e.clientX, e.clientY)) showMyClick(s, e, click); return; }
      const point = videoPoint(s.video, e.clientX, e.clientY);
      if (!point) return;
      positions.clear(); visuals.clear(); // Movimento anterior não reaparece após o clique.
      mirrorCursor(s, e);
      socket.emit('cursor', { stream: s.id, x: round4(point.x), y: round4(point.y), click });
      showMyClick(s, e, click); // o mesmo efeito que os outros veem, mesmo sem a sua setinha desenhada aqui
    };
    s.media.addEventListener('pointerdown', (e) => {
      if (e.button > 2 || e.pointerType === 'touch' || e.target.closest(TILE_CONTROLS)) return;
      // O clique que ativa a transmissão já conta (como numa janela do Windows).
      if (!s.youtube && cursorOnFor(s) && controlling !== s.id && s.watching) activateCursor(s, e);
      if (e.altKey) return; // Alt + clique é o "olha aqui"
      sendClick(e, e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left');
    });
    let lastWheel = 0;
    s.media.addEventListener('wheel', (e) => {
      const kind = Fx.scrollKind(e); // pra cima/baixo, ou pros lados (Shift + rodinha, touchpad)
      if (!kind || performance.now() - lastWheel < 150) return;
      lastWheel = performance.now();
      sendClick(e, kind);
    }, { passive: true });

    // O botão em cima da transmissão: o seu mouse nela (ligado/desligado).
    // Fica no menu do quadro ("Meu ponteiro nesta transmissão").
    const btn = iconButton('pointer', '');
    btn.classList.add('cursor-share-btn');
    btn.addEventListener('click', () => setCursorFor(s, !cursorOnFor(s)));
    s.btnCursorShare = btn;
    renderCursorToggle(s);
  }

  // O seu mouse em cima da transmissão vira a mesma setinha que os outros veem. A setinha
  // é o cursor de verdade do sistema (uma imagem no seu modelo e na sua cor, do
  // js/fx.js), sem atraso nenhum; antes ela era desenhada pela página, chegava um ou dois
  // quadros depois do mouse (ficava "pesado") e pulava quando a página engasgava. O
  // efeito e o rastro continuam desenhados pela página, seguindo o mouse com uma
  // folguinha; a sua foto, só os outros veem (aqui ela vinha atrasada). O Chromium só mostra cursor
  // personalizado maior que 32 px se ele couber inteiro na janela: colado na borda, ele
  // voltaria pro mouse normal. Ali o cursor de verdade some e a página desenha a mesma
  // imagem no lugar (edge), até o mouse voltar pra dentro.
  // frames: com imagem própria animada (GIF, .ani...) ou com efeito animado (arco-íris,
  // pulsando...), um cursor por quadro; troca de quadro só enquanto o seu mouse está numa
  // transmissão ativa. O mouse continua o do sistema, sem atraso: só o desenho muda.
  const myCursor = { key: '', css: null, image: null, frames: null, frame: 0, timer: null, load: 0 };
  const cursorImages = new Map(); // css -> { set, w, h, hotX, hotY } (o desenho pra borda)
  const CHROMIUM_CURSOR_MAX = 32;

  function cursorCss(style, color, frame = null, phase = null) {
    const scales = [1, 2];
    if (window.devicePixelRatio > 2) scales.push(3);
    let hot = null;
    let base = null;
    const images = scales.map((scale) => {
      hot = Fx.cursorImage(style, color, scale, frame, phase);
      if (scale === 1) base = hot;
      return `url("${hot.url}") ${scale}x`;
    });
    const css = `image-set(${images.join(', ')}) ${hot.hotX} ${hot.hotY}, auto`;
    if (cursorImages.size > 160) cursorImages.clear();
    cursorImages.set(css, { set: `image-set(${images.join(', ')})`, w: base.w || base.box, h: base.h || base.box, hotX: hot.hotX, hotY: hot.hotY });
    return css;
  }

  function setMyCursorCss(css, image = cursorImages.get(css)) {
    myCursor.css = css;
    myCursor.image = image || null;
    for (const s of markTiles()) {
      if (!s.mirrorOn) continue;
      s.mirrorCss = css;
      if (!s.edgeOn) s.media.style.cursor = css;
      else if (s.edgeCursor && myCursor.image) s.edgeCursor.style.backgroundImage = myCursor.image.set;
    }
  }

  // Perto da borda da janela, o cursor grande não cabe: a página desenha ele (só ali).
  function placeEdgeCursor(s, e, x, y) {
    const img = myCursor.image;
    const big = img && (img.w > CHROMIUM_CURSOR_MAX || img.h > CHROMIUM_CURSOR_MAX);
    const left = e.clientX - (img ? img.hotX : 0);
    const top = e.clientY - (img ? img.hotY : 0);
    const out = big && (left < 1 || top < 1 || left + img.w > window.innerWidth - 1 || top + img.h > window.innerHeight - 1);
    if (!out) {
      if (s.edgeOn) {
        s.edgeOn = false;
        s.media.style.cursor = s.mirrorCss || '';
        if (s.edgeCursor) s.edgeCursor.hidden = true;
      }
      return;
    }
    if (!s.edgeCursor) {
      s.edgeCursor = el('div', 'edge-cursor');
      s.media.append(s.edgeCursor);
    }
    const node = s.edgeCursor;
    if (!s.edgeOn) {
      s.edgeOn = true;
      s.media.style.cursor = 'none';
    }
    node.style.width = `${img.w}px`;
    node.style.height = `${img.h}px`;
    node.style.backgroundImage = img.set;
    node.style.transform = `translate(${x - img.hotX}px, ${y - img.hotY}px)`;
    node.hidden = false;
  }
  function hideEdgeCursor(s) {
    if (s.edgeCursor) s.edgeCursor.hidden = true;
    // Perto da borda, o cursor de verdade fica escondido: volta junto com o desenho.
    if (s.edgeOn) s.media.style.cursor = s.mirrorCss || '';
    s.edgeOn = false;
  }

  function buildMyCursor() {
    if (!me) return;
    const style = myFull;
    const color = markFill(toneOf(me.name));
    // Efeito animado: parado com "reduzir movimento" no sistema ou no modo econômico.
    const anim = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-wss-economy') ? null : Fx.cursorAnim(style);
    const key = [color, style.skin, style.size, style.aura, style.outline, style.img || '', style.hx, style.hy, anim ? 'anim' : ''].join('|');
    if (key === myCursor.key) return;
    myCursor.key = key;
    stopCursorFrames();
    const frame = (css, duration) => ({ css, image: cursorImages.get(css) || null, duration });
    if (style.skin !== 'custom') {
      if (!anim) { setMyCursorCss(cursorCss(style, color)); return; }
      myCursor.frames = Array.from({ length: anim.frames }, (_, i) => frame(cursorCss(style, color, null, i / anim.frames), anim.step));
      myCursor.frame = 0;
      setMyCursorCss(myCursor.frames[0].css, myCursor.frames[0].image);
      tickCursorFrames();
      return;
    }
    // Imagem própria: enquanto ela carrega, a setinha clássica.
    if (!myCursor.css) setMyCursorCss(cursorCss({ ...style, skin: 'classic' }, color));
    const load = ++myCursor.load;
    loadCursorFrames(style.img).then((frames) => {
      if (load !== myCursor.load || !frames || !frames.length) return;
      if (!anim) {
        myCursor.frames = frames.map((f) => frame(cursorCss(style, color, f.canvas), f.duration));
      } else if (frames.length === 1) {
        // Imagem parada com efeito: os quadros do efeito.
        myCursor.frames = Array.from({ length: anim.frames }, (_, i) => frame(cursorCss(style, color, frames[0].canvas, i / anim.frames), anim.step));
      } else {
        // Animada com efeito: o efeito no instante de cada quadro da imagem.
        let at = 0;
        myCursor.frames = frames.map((f) => {
          const out = frame(cursorCss(style, color, f.canvas, at / anim.period), f.duration);
          at += Math.max(20, f.duration || 100);
          return out;
        });
      }
      myCursor.frame = 0;
      setMyCursorCss(myCursor.frames[0].css, myCursor.frames[0].image);
      tickCursorFrames();
    });
  }

  // Os quadros da sua imagem (onde o navegador sabe separar; senão, a imagem parada).
  async function loadCursorFrames(url) {
    try {
      const res = await fetch(url);
      const type = (res.headers.get('content-type') || 'image/png').split(';')[0];
      const bytes = new Uint8Array(await res.arrayBuffer());
      const frames = window.WssFxImage && type !== 'image/jpeg' ? await window.WssFxImage.decodeFrames(bytes, type) : null;
      if (frames && frames.length) return frames;
      const src = URL.createObjectURL(new Blob([bytes], { type }));
      const img = new Image();
      img.src = src;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 1;
      canvas.height = img.naturalHeight || 1;
      canvas.getContext('2d').drawImage(img, 0, 0);
      URL.revokeObjectURL(src);
      return [{ canvas, duration: 0 }];
    } catch {
      return null;
    }
  }

  function tickCursorFrames() {
    clearTimeout(myCursor.timer);
    myCursor.timer = null;
    const frames = myCursor.frames;
    if (document.hidden || !frames || frames.length < 2 || !markTiles().some((s) => s.mirrorOn)) return;
    myCursor.timer = setTimeout(() => {
      myCursor.frame = (myCursor.frame + 1) % frames.length;
      setMyCursorCss(frames[myCursor.frame].css, frames[myCursor.frame].image);
      tickCursorFrames();
    }, Math.max(20, frames[myCursor.frame].duration || 100));
  }

  function stopCursorFrames() {
    clearTimeout(myCursor.timer);
    myCursor.timer = null;
    myCursor.frames = null;
  }
  document.addEventListener('visibilitychange', tickCursorFrames);

  // A bolinha com a foto (ou a letrinha), que segue o mouse.
  function myBadgeNode(s) {
    if (!s.myBadge) {
      s.myBadge = el('div', 'mouse-cursor my-badge');
      s.myBadge.append(el('span', 'cursor-badge'));
      s.myBadge.hidden = true;
      paintCursor(s.myBadge, me.name);
      s.media.append(s.myBadge);
    }
    return s.myBadge;
  }

  function mirrorCursor(s, e) {
    if (e && document.pointerLockElement === s.media) e = null; // mouse preso (por movimento)
    const on = Boolean(e && me);
    if (on) buildMyCursor();
    // O seu mouse aparece mesmo que o programa de lá esconda o dele (veja applyRemoteCursor).
    const css = on ? myCursor.css : null;
    if (css !== (s.mirrorCss || null)) {
      s.mirrorCss = css;
      s.mirrorOn = Boolean(css);
      s.media.classList.toggle('mirror-cursor', Boolean(css));
      hideEdgeCursor(s);
      s.media.style.cursor = css || '';
    }
    if (!s.mirrorOn) {
      if (s.myBadge) s.myBadge.hidden = true;
      hideEdgeCursor(s);
      return;
    }
    if (myCursor.frames && myCursor.frames.length > 1 && !myCursor.timer) tickCursorFrames();
    const badge = myBadgeNode(s);
    const rect = s.media.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    // Só transform: mexer a bolinha não refaz o layout nem redesenha nada.
    badge.style.transform = `translate(${x}px, ${y}px)`;
    badge.hidden = false;
    placeEdgeCursor(s, e, x, y);
    Fx.trail(s.media, s, x, y, myFull, markFill(toneOf(me.name)), 'px');
  }

  // O seu clique/rolagem: a animaçãozinha fica onde você clicou (como os outros veem). Não
  // depende da sua setinha estar desenhada por cima (antes, sem ela, o efeito sumia só aqui).
  function showMyClick(s, e, kind) {
    // Mouse preso (o ponto não muda) ou o clique que prende (não vai pra lá): sem marquinha.
    if (document.pointerLockElement === s.media || (controlling === s.id && gameMode())) return;
    const rect = s.media.getBoundingClientRect();
    showClick(s.media, `${e.clientX - rect.left}px`, `${e.clientY - rect.top}px`, kind, me.name);
  }

  // A sua cor ou foto mudou (ou a de alguém): repinta as setinhas na tela.
  function renderMyCursors() {
    if (me) {
      buildMyCursor();
      const active = activeStream && streams.get(activeStream);
      if (active) active.tile.style.setProperty('--cursor-c', markFill(toneOf(me.name)));
      for (const s of markTiles()) {
        if (s.myBadge) paintCursor(s.myBadge, me.name);
      }
    }
    for (const c of peerCursors.values()) paintCursor(c.node, c.name);
  }

  // O mouse dos outros em cima das transmissões que você está vendo (e, transmitindo
  // pelo app, na sua tela de verdade).
  const peerCursors = new Map(); // `${transmissão}|${pessoa}` -> { node, name, timer }

  function removePeerCursor(key) {
    const c = peerCursors.get(key);
    if (!c) return;
    peerCursors.delete(key);
    clearTimeout(c.timer);
    c.node.remove();
  }

  function clearPeerCursors(match = () => true) {
    for (const key of [...peerCursors.keys()]) {
      if (match(key)) removePeerCursor(key);
    }
  }

  function showPeerCursor({ stream, id, name, x, y, gone, click }) {
    const key = `${stream}|${id}`;
    const target = gone ? null : fxTarget(stream);
    if (!target || !Number.isFinite(x) || !Number.isFinite(y)) {
      removePeerCursor(key);
      return;
    }
    const { fx, video } = target;
    const width = fx.clientWidth;
    const height = fx.clientHeight;
    if (!width || !height) return;
    let c = peerCursors.get(key);
    if (c && (c.node.parentNode !== fx || c.name !== name)) {
      removePeerCursor(key);
      c = null;
    }
    if (!c) {
      c = { node: cursorNode(), name, timer: null };
      c.node.classList.add('peer-cursor');
      paintCursor(c.node, name);
      fx.append(c.node);
      peerCursors.set(key, c);
    }
    const box = contentBox(video, width, height);
    const left = ((box.left + x * box.width) / width) * 100;
    const top = ((box.top + y * box.height) / height) * 100;
    c.node.style.left = `${left}%`;
    c.node.style.top = `${top}%`;
    Fx.trail(fx, c, left, top, styleOf(name), markFill(toneOf(name)), '%');
    if (click) showClick(fx, `${left}%`, `${top}%`, click, name);
    clearTimeout(c.timer);
    c.timer = setTimeout(() => removePeerCursor(key), 4000); // parou de chegar: some
  }

  socket.on('cursor', (msg) => {
    if (!showCursors || !msg || typeof msg.name !== 'string' || typeof msg.id !== 'string') return;
    const { stream, id, name, x, y, gone } = msg;
    if (ytMarks.has(stream) && !userPrefs.mouseSee) return;
    const photo = profileAvatars.get(name);
    toDesktopOverlay(stream, {
      // color só de quem escolheu: a automática o app ainda separa das parecidas.
      type: 'cursor', id, x, y, gone: Boolean(gone), letter: [...name][0] || '?', hue: nameHue(name), color: toneOf(name).color,
      style: overlayStyle(name), name, ...frameFor(name),
      avatar: photo ? new URL(photo, window.location.href).href : null, click: msg.click,
    });
    showPeerCursor(msg);
  });

  // ---------- o mouse de todos pelo app (shared/here.js) ----------
  // Cada um vê quem está no mesmo lugar: a sala, o chat aberto, uma janela por cima, a aba das
  // Configurações, a galeria ou a cena de alguém. Em cima de um vídeo, vale o ponteiro da transmissão.
  function hereWho(id) { return id === me?.id ? null : personMark(id); }
  function personMark(id) {
    const u = users.get(id);
    if (!u) return null;
    const color = markFill(toneOf(u.name)), photo = profileAvatars.get(u.name);
    return { name: u.name, letter: [...u.name][0] || '?', color, ink: inkFor({ color }), photo: photo ? new URL(photo, location.href).href : null, style: overlayStyle(u.name) };
  }
  const hereHub = window.WssHere.hub({ socket, who: hereWho, prefs: () => ({ share: Boolean(me) && userPrefs.mouseShare, see: Boolean(me) && userPrefs.mouseSee }) });
  window.wssHere = hereHub; // as outras janelas (Configurações, Galeria, Cenas) falam com a sala por aqui
  if (!matchMedia('(hover: none) and (pointer: coarse)').matches) {
    const topDialog = () => [...document.querySelectorAll('dialog[open]')].filter((d) => d.matches(':modal')).at(-1) || null;
    // Uma imagem do chat aberta: cada imagem é um lugar.
    const dialogPlace = (d) => { const url = d.id === 'image-view' && imageViewer?.current?.url; return url ? `imagem/${url.replace(/[^\w.-]+/g, '_').slice(-80)}` : `janela/${d.id || d.className.split(' ')[0] || 'aberta'}`; }; // i18n-ok
    const chatPlace = () => (chatRoomId() && chatVisible() ? `chat/${chatRoomId()}` : null);
    const tileId = (tile) => { for (const [id, s] of streams) if (s.tile === tile) return id; return null; };
    const chatIds = () => [...chatList.querySelectorAll('.chat-msg[data-id]')].map((n) => Number(n.dataset.id));
    window.WssHere.side({
      connect: (listen) => hereHub.port('room', listen).post,
      views() {
        if (!me || document.fullscreenElement) return [];
        const d = topDialog();
        if (d) return d === settingsLayer ? [] : [dialogPlace(d)];
        return ['sala', chatPlace()]; // i18n-ok
      },
      place(target) {
        const d = topDialog();
        if (d) return d.contains(target) && d !== settingsLayer ? dialogPlace(d) : null;
        return (target.closest('#chat') && chatPlace()) || 'sala'; // i18n-ok
      },
      skip: (target) => Boolean(target.closest('.tile-media, iframe')),
      root() {
        const d = topDialog(); if (d) return d.getBoundingClientRect();
        const main = document.querySelector('.main').getBoundingClientRect(), top = document.querySelector('.content').getBoundingClientRect().top, side = chatOpen && !chatOnStage() ? $('chat').getBoundingClientRect() : null;
        const right = side?.width && side.height > innerHeight / 2 ? Math.min(main.right, side.left) : main.right;
        return { left: main.left, top, width: Math.max(1, right - main.left), height: Math.max(1, innerHeight - top) };
      },
      host: () => topDialog() || document.body,
      ground: (target, y) => (topDialog() ? null : window.WssFestiveRoom?.ground(target, y) || null),
      rules: [
        { p: 'msg', sel: '.chat-msg[data-id]', within: '#chat-list', key: (n) => n.dataset.id, find: chatLine, list: () => chatList,
          missing: (id) => { const ids = chatIds(); return !ids.length ? 0 : Number(id) < ids[0] ? -1 : Number(id) > ids.at(-1) ? 1 : 0; } },
        { p: 'imagem', sel: '.iv-stage', key: () => '1', at: (n) => n.querySelector('.iv-img'), find: () => document.querySelector('.image-view[open] .iv-img') },
        { p: 'tela', sel: '.tile', key: tileId, find: (id) => { const t = streams.get(id)?.tile; return t && !t.hidden ? t : null; } }, // i18n-ok
        { p: 'pessoa', sel: 'li[data-person]', key: (n) => n.dataset.person, find: (name) => [...userListEl.children].find((n) => n.dataset.person === name) },
        { p: 'lugar', sel: '[data-room]', key: (n) => n.dataset.room, find: (id) => [...document.querySelectorAll('[data-room]')].find((n) => n.dataset.room === id) },
        { p: 'item', sel: '.gallery-item[data-id]', within: '.gallery-body', key: (n) => n.dataset.id, find: (id) => [...document.querySelectorAll('.gallery-item[data-id]')].find((n) => n.dataset.id === id) },
      ],
    });
  }
  // No app, as Configurações são outra página: o app leva e traz.
  if (typeof desktop?.here === 'function') { let port = null; const send = desktop.here((msg) => port?.post(msg)); port = hereHub.port('config', send); }

  // ---- quem transmite: dar e tirar o controle

  const controlGrants = new Map(); // participante -> dispositivos autorizados
  const controlActivityAt = new Map();
  function acceptHostInput(msg) {
    const grant = controlGrants.get(msg?.from);
    if (!grant || (msg.session && msg.session !== grant.session)) return;
    const devices = { ...grant.devices, gamepad: grant.devices.gamepad && !sharingState.options.gamepadPaused };
    const input = window.WssControlWire.cleanInput(msg, devices);
    if (input) desktop?.control?.({ ...input, from: msg.from, session: grant.session });
  }
  let gamepadClient = null;
  const controlTransport = window.WssControlTransport.create({ socket, iceServers: getIceServers,
    ...transportExperiments.options,
    onFeedback: value => { if (controlling === value.stream) gamepadClient?.feedback(value); },
    onFeedbackStop: value => { if (controlling === value.stream) gamepadClient?.stopFeedback(); },
    onCursor: value => streams.get(value.stream)?.remotePointer?.(value),
    onInput: acceptHostInput,
    onReset: (msg) => desktop?.controlReset?.(msg),
    onActivity: (msg) => {
      const time = performance.now();
      const last = controlActivityAt.get(msg.from) || { native: -Infinity, server: -Infinity };
      if (time - last.native >= 100) { last.native = time; desktop?.controlPulse?.(msg); }
      if (msg.gamepad && time - last.server >= 400) {
        last.server = time; socket.emit('control:activity', msg);
      }
      controlActivityAt.set(msg.from, last);
    },
  });
  desktop?.onGamepadFeedback?.(value => {
    const grant = controlGrants.get(value?.from);
    if (grant?.devices.gamepad && grant.session === value.session && !sharingState.options.gamepadPaused) controlTransport.feedback(value.from, value);
  });
  window.addEventListener('pagehide', () => controlTransport.destroy(), { once: true });
  let desktopCaps = null;
  const sharingDialog = $('sharing-dialog');
  let sharingState = { options: { gamepadPaused: false, maxGamepads: 4 }, people: [], counts: { connected: 0, receiving: 0, allowed: 0, physical: 0 } };
  const sharingDrafts = new Map();
  let sharingPeopleKey = '';
  let sharingOptionsDirty = false;
  const sharingNodes = new Map();
  let sharingRequest = null, sharingRevision = 0;

  function sharingStatus(person) {
    if (!person?.devices.gamepad) return __('Sem permissão de gamepad');
    if (sharingState.options.gamepadPaused) return __('Gamepads pausados pelo proprietário');
    if (!person.physicalConnected) return __('Aguardando conectar o controle físico');
    if (person.receiverError) return __('Falha ao conectar o controle virtual');
    if (!person.receiverConnected) return __('Controle físico conectado · aguardando o aplicativo receptor');
    return person.receiving ? __('Conectado · recebendo comandos') : __('Conectado · envio pausado');
  }
  function renderSharingDetails() {
    const counts = sharingState.counts;
    $('sharing-count').textContent = String(counts.connected);
    $('sharing-count').hidden = !counts.connected; // um selinho na setinha só com alguém conectado
    $('sharing-connected').textContent = String(counts.connected);
    $('sharing-receiving').textContent = String(counts.receiving);
    $('sharing-allowed').textContent = `${counts.allowed} / ${sharingState.options.maxGamepads}`;
    if (!sharingDialog.open) return;
    const problem = !canGrantControl() ? __('Liberar dispositivos exige o app no Windows com as marcações ativadas.')
      : !myControlStream() ? __('Transmita a tela ou uma janela para liberar dispositivos.') : '';
    $('sharing-note').textContent = problem || (sharingState.options.gamepadPaused ? __('Gamepads pausados. As permissões foram mantidas.') : '');
    $('sharing-physical').textContent = __n(counts.physical, '{n} controle físico conectado.', '{n} controles físicos conectados.');
    if (!sharingOptionsDirty) {
      $('sharing-limit').value = String(sharingState.options.maxGamepads);
    }
    // Quem pode receber o controle: as pessoas (bots não jogam nem controlam).
    const people = [...users.values()].filter((u) => me && u.id !== me.id && u.kind !== 'obs' && !u.bot).sort((a, b) => a.name.localeCompare(b.name));
    const granted = new Map(sharingState.people.map((p) => [p.id, p]));
    const key = JSON.stringify(people.map((u) => [u.id, u.name, granted.get(u.id)?.devices, Boolean(problem), desktopCaps?.gamepad?.available]));
    if (key !== sharingPeopleKey) {
      sharingPeopleKey = key; sharingNodes.clear();
      $('sharing-people').replaceChildren(...people.map((user) => {
        const state = granted.get(user.id); const li = el('li', 'sharing-person');
        const heading = el('div', 'sharing-person-heading'); heading.append(avatar(user.name), el('strong', null, user.name));
        const status = el('p', 'sharing-person-status'); const device = el('p', 'sharing-device-name');
        const fields = {}; const choices = el('div', 'control-devices');
        const selected = sharingDrafts.get(user.id) || state?.devices || { keyboard: false, mouse: false, gamepad: false };
        for (const [kind, title] of [['keyboard', __('Teclado')], ['mouse', __('Mouse')], ['gamepad', __('Gamepad')]]) {
          const label = el('label'); const field = el('input'); field.type = 'checkbox'; field.checked = selected[kind];
          field.disabled = Boolean(problem) || (kind === 'gamepad' && !desktopCaps?.gamepad?.available);
          field.setAttribute('aria-label', __('{device} para {name}', { device: title, name: user.name })); fields[kind] = field;
          field.addEventListener('change', () => sharingDrafts.set(user.id, Object.fromEntries(Object.entries(fields).map(([k, input]) => [k, input.checked]))));
          label.append(field, document.createTextNode(title)); choices.append(label);
        }
        const actions = el('div', 'sharing-person-actions'); const apply = el('button', 'btn', state ? __('Aplicar permissões') : __('Permitir')); apply.type = 'button'; apply.disabled = Boolean(problem);
        apply.addEventListener('click', () => {
          apply.disabled = true;
          grantControl(user, (res) => { apply.disabled = Boolean(problem); if (!res.error) sharingDrafts.delete(user.id); $('sharing-feedback').textContent = res.error || __('Permissões de {name} aplicadas.', { name: user.name }); refreshSharingDetails(); }, Object.fromEntries(Object.entries(fields).map(([k, input]) => [k, input.checked])));
        }); actions.append(apply);
        if (state) { const revoke = el('button', 'btn btn-danger', __('Revogar')); revoke.type = 'button'; revoke.title = __('Revogar todos os dispositivos desta pessoa'); revoke.addEventListener('click', () => { sharingDrafts.delete(user.id); revokeControl(user.id); }); actions.append(revoke); }
        li.append(heading, status, device, choices, actions); sharingNodes.set(user.id, { status, device }); return li;
      }));
      if (!people.length) $('sharing-people').append(el('li', 'control-empty', __('Nenhum outro participante na sala.')));
    }
    for (const person of people) {
      const state = granted.get(person.id); const nodes = sharingNodes.get(person.id);
      nodes.status.textContent = sharingStatus(state); nodes.status.classList.toggle('is-live', Boolean(state?.receiving && state?.receiverConnected));
      nodes.device.textContent = state?.deviceName || ''; nodes.device.hidden = !state?.deviceName;
    }
    $('sharing-revoke-all').disabled = !sharingState.people.length;
  }
  function acceptSharingDetails(state) {
    if (!state?.options || !Array.isArray(state.people) || !state.counts) return;
    sharingRevision++;
    const pausedChanged = sharingState.options.gamepadPaused !== state.options.gamepadPaused;
    sharingState = state;
    if (pausedChanged && state.options.gamepadPaused) {
      for (const grant of controlGrants.values()) if (grant.devices.gamepad) controlTransport.feedback(grant.to, { strong: 0, weak: 0, duration: 0 });
    }
    if (pausedChanged) syncHostControl();
    renderSharingDetails();
  }
  function refreshSharingDetails() {
    if (!me || !socket.connected || sharingRequest) return;
    const request = { revision: sharingRevision }; sharingRequest = request;
    socket.timeout(2500).emit('control:details', (error, state) => {
      if (sharingRequest !== request) return;
      sharingRequest = null;
      if (request.revision !== sharingRevision) return;
      if (error) { if (sharingDialog.open) $('sharing-feedback').textContent = __('Não foi possível consultar os detalhes. Verifique a conexão e atualize o servidor.'); return; }
      acceptSharingDetails(state);
    });
  }
  socket.on('control:sharing', acceptSharingDetails);
  // Controle (menu da setinha do Compartilhar tela): quem controla e o limite de gamepads.
  async function openSharingDetails() {
    if (desktop?.caps) desktopCaps = await desktop.caps().catch(() => desktopCaps);
    if (!sharingDialog.open) sharingDialog.showModal();
    $('sharing-feedback').textContent = ''; sharingPeopleKey = ''; renderSharingDetails(); refreshSharingDetails();
    sharingTicker.sync();
  }
  $('sharing-close').addEventListener('click', () => sharingDialog.close());
  sharingDialog.addEventListener('click', (event) => { if (event.target === sharingDialog) sharingDialog.close(); });
  // O limite de gamepads vale na hora (sem "Aplicar"). Pausar todos saiu: quem não quer
  // controle desliga nas Configurações ou revoga.
  $('sharing-limit').addEventListener('change', () => {
    sharingOptionsDirty = true;
    socket.timeout(2500).emit('control:options', { gamepadPaused: false, maxGamepads: Number($('sharing-limit').value) }, (error, res) => {
      $('sharing-feedback').textContent = error ? __('Não foi possível salvar. Verifique a conexão.') : res?.error || '';
      if (!error && res?.ok) { sharingOptionsDirty = false; refreshSharingDetails(); }
    });
  });
  $('sharing-revoke-all').addEventListener('click', () => { sharingDrafts.clear(); revokeControl(); });
  const sharingTicker = createVisibleTicker({ document, interval: 2000, run: refreshSharingDetails,
    active: () => sharingDialog.open });
  sharingDialog.addEventListener('close', () => sharingTicker.sync());
  desktop?.onGamepadState?.((state) => {
    const grant = controlGrants.get(state?.id);
    if (grant) socket.emit('control:receiver', { from: state.id, stream: grant.stream, connected: state.connected === true, failed: state.failed === true });
  });

  // A sua transmissão que dá pra controlar: a tela ou uma janela pelo app, ou o OBS com a
  // camada ligada (é ela que sabe onde cada ponto cai).
  function myControlStream() {
    if (desktopOverlay && localStream && me) return me.id;
    // Captura nativa: a transmissão sai pelo repasse (como a do OBS), com a camada na tela.
    if (obsOverlay || localObsEndpoint || (desktopOverlay && localGame?.live)) return myObsStreamId();
    return null;
  }

  function canGrantControl(){
    return Boolean(desktopCaps?.control || (localObsEndpoint && myObsStreamId() && desktopCaps?.gamepad?.available));
  }

  async function openControlPanel() {
    if (typeof desktop?.caps === 'function') desktopCaps = await desktop.caps().catch(() => desktopCaps);
    renderControlPanel();
    if (!controlDialog.open) controlDialog.showModal();
  }

  function renderControlPanel() {
    $('show-cursors').checked = showCursors;
    if (!desktop) return; // no navegador, só a chave do mouse dos outros
    const note = $('control-note');
    const list = $('control-list');
    const stream = myControlStream();
    let problem = '';
    if (typeof desktop.caps !== 'function') problem = __('Atualize o app para usar o controle remoto.');
    else if (!canGrantControl()) problem = __('O controle remoto exige o app no Windows.');
    else if (!stream) problem = __('Transmita a tela ou uma janela para liberar o controle.');
    note.hidden = !problem;
    note.textContent = problem || (desktopCaps?.gamepad?.available ? __('Até quatro gamepads. Teclado e mouse: uma pessoa por vez.') : desktopCaps?.gamepad?.reason || __('Atualize o app para receber gamepads.'));
    note.hidden = false;
    note.className = problem ? 'obs-check is-bad' : 'obs-check';
    const people = [...users.values()].filter((u) => u.kind !== 'obs' && !u.bot && me && u.id !== me.id) // bots não controlam
      .sort((a, b) => a.name.localeCompare(b.name));
    list.replaceChildren(...people.map((u) => {
      const li = el('li', 'control-person');
      const active = controlGrants.has(u.id);
      li.classList.toggle('is-active', Boolean(active));
      li.append(avatar(u.name), el('span', 'control-name', u.name));
      const selected = controlGrants.get(u.id)?.devices || { keyboard: false, mouse: false, gamepad: false };
      const choices = el('div', 'control-devices');
      const fields = {};
      for (const [key, label] of [['keyboard', __('Teclado')], ['mouse', __('Mouse')], ['gamepad', __('Gamepad')]]) {
        const wrap = el('label'); const input = el('input'); input.type = 'checkbox'; input.checked = selected[key];
        input.disabled = Boolean(problem) || (stream===myObsStreamId() && !obsOverlay && !(desktopOverlay && localGame?.live) && key!=='gamepad') || (key === 'gamepad' && !desktopCaps?.gamepad?.available);
        fields[key] = input; wrap.append(input, document.createTextNode(label)); choices.append(wrap);
      }
      li.append(choices);
      const btn = el('button', 'btn', active ? __('Aplicar') : __('Permitir')); btn.type = 'button'; btn.disabled = Boolean(problem);
      btn.addEventListener('click', () => grantControl(u, () => {}, Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.checked]))));
      li.append(btn);
      if (active) {
        const revoke = el('button', 'btn btn-danger', __('Revogar')); revoke.type = 'button';
        revoke.addEventListener('click', () => revokeControl(u.id)); li.append(revoke);
      }
      return li;
    }));
    if (!people.length) list.replaceChildren(el('li', 'control-empty', __('Ninguém mais na sala.')));
  }

  // Na lista da sala, em cada pessoa: deixar ela controlar o seu PC. Só aparece no app,
  // com a sua tela inteira no ar (pelo app ou pelo OBS com as marcações na sua tela).
  // O botão abre a seleção explícita de dispositivos antes de conceder acesso.
  let controlTargetsShown = null; // a transmissão controlável quando a lista foi desenhada

  function controlGrantButton(u) {
    if (!desktop || !me || u.id === me.id || u.kind === 'obs' || !roomSettings.control) return null;
    const active = controlGrants.has(u.id);
    if (!active && !(canGrantControl() && myControlStream())) return null;
    const btn = el('button', 'grant-btn' + (active ? ' active' : '')); btn.type = 'button'; btn.append(icon('gamepad'));
    btn.title = __('Escolher permissões de teclado, mouse e gamepad para {name}', { name: u.name }); btn.setAttribute('aria-label', btn.title);
    // O 🎮 abre o painel de permissões (só existe no app, igual nos dois).
    btn.addEventListener('click', (e) => { e.stopPropagation(); openControlPanel(); });
    return btn;
  }

  // A sua transmissão passou a dar (ou deixou de dar) pra controlar: redesenha a lista.
  function checkControlTargets() {
    if (me && myControlStream() !== controlTargetsShown) renderUsers();
  }

  if (desktop && typeof desktop.caps === 'function') {
    desktop.caps().then((caps) => {
      desktopCaps = caps;
      if (me) renderUsers();
    }).catch(() => {});
  }

  $('show-cursors').addEventListener('change', (e) => {
    showCursors = e.target.checked;
    try { localStorage.setItem('wss-show-cursors', showCursors ? '1' : '0'); } catch {}
    if (!showCursors) clearPeerCursors();
  });
  controlDialog.addEventListener('click', (e) => {
    if (e.target === controlDialog) controlDialog.close();
  });

  function grantControl(user, done = () => {}, devices = { keyboard: true, mouse: true, gamepad: false }) {
    const stream = myControlStream();
    if (!stream) return done({ error: __('Não há transmissão disponível para controle.') });
    if(stream===myObsStreamId() && !obsOverlay && !(desktopOverlay && localGame?.live) && (devices.keyboard || devices.mouse))
      return done({error:__('Ative as marcações para liberar teclado ou mouse. O gamepad pode ser liberado sozinho.')});
    const protocol = desktop?.controlReset && desktop?.controlPulse ? 1 : 0;
    const features = Array.isArray(desktop?.controlFeatures) ? desktop.controlFeatures.slice(0, 8) : [];
    socket.emit('control:grant', { stream, to: user.id, devices, protocol, features }, (res) => {
      if (!res || res.error) {
        showToast((res && res.error) || __('Não foi possível liberar o controle.'));
        done({ error: res?.error || __('Não foi possível liberar o controle.') });
        return;
      }
      controlGrants.set(user.id, { to: user.id, name: user.name, stream, devices: res.devices || devices, session: res.session });
      syncHostControl();
      if (res.protocol === 1 && res.receiverToken && desktop?.hostControl) {
        const grant=controlGrants.get(user.id);grant.nativeReceiver=true;
        desktop.hostControl({owner:me.id,peer:user.id,session:res.session,stream,token:res.receiverToken,
          options:transportExperiments.options}).catch(error=>{
          if(controlGrants.get(user.id)?.session!==res.session)return;
          revokeControl(user.id);showToast(error.message||__('Receptor de comandos indisponível.'));
        });
      } else if (res.protocol === 1) controlTransport.host({ session: res.session, peer: user.id, stream, devices: res.devices || devices });
      chatNote(__('{name} recebeu as permissões selecionadas.', { name: user.name }));
      renderUsers(); // acende o 🎮 na lista (e atualiza o painel, se estiver aberto)
      done({ ok: true });
    });
  }

  function syncHostControl() {
    obsRoutes.sync();
    const people = [...controlGrants.values()];
    desktop?.controlState?.({ on: people.length > 0, name: people.map((p) => p.name).join(', '), hue: 200,
      people: people.map((p) => ({ id: p.to, session: p.session, devices: { ...p.devices, gamepad: p.devices.gamepad && !sharingState.options.gamepadPaused } })) });
  }
  function revokeControl(to) {
    controlTransport.revoke(typeof to === 'string' ? to : undefined);
    if (typeof to === 'string') controlActivityAt.delete(to); else controlActivityAt.clear();
    if (typeof to === 'string') controlGrants.delete(to); else controlGrants.clear();
    syncHostControl(); renderUsers();
    socket.emit('control:revoke', typeof to === 'string' ? { to } : {});
  }
  desktop?.onGamepadError?.((reason) => showToast(reason || __('Falha no gamepad virtual.')));
  desktop?.onInputError?.((reason) => {
    if (desktopCaps) desktopCaps = { ...desktopCaps, control: false };
    showToast(reason || __('Falha no teclado/mouse remoto.')); checkControlTargets();
  });

  if (desktop && typeof desktop.onControlRevoke === 'function') desktop.onControlRevoke(revokeControl);
  // O app repassando o OBS viu AV1 de 10 bits (ou 4:4:4): ninguém vai ver a imagem.
  desktop?.onObsWarning?.((value) => {
    // A conexão da sua transmissão até o servidor caiu: o app reconecta sozinho.
    if (value?.type === 'server-lost') { showToast(__('A conexão com o servidor caiu. Reconectando a transmissão…'), 8000); return; }
    if (value?.type === 'server-back') { showToast(__('Transmissão reconectada.')); return; }
    if (value?.type === 'server-gave-up') { showToast(__('A transmissão caiu e não foi possível reconectar. Transmita de novo.'), 15000); return; }
    if (value?.type === 'av1') showToast(__('O OBS está enviando AV1 de {bitDepth} bits{profile}, que não é exibido. No OBS, use Avançado › Formato de cor: NV12.', { bitDepth: value.bitDepth, profile: value.profile ? ' 4:4:4' : '' }), 20000);
    else if (value?.type === 'loss') showToast(value.source === 'camera' ? __('{percent}% do vídeo da câmera está se perdendo. A conexão não suporta essa qualidade.', { percent: value.percent })
      : value.source === 'app' || value.source === 'game' ? __('{percent}% do vídeo está se perdendo. Reduza a qualidade em Configurações › Aplicativo.', { percent: value.percent })
      : __('{percent}% do vídeo do OBS está se perdendo. Reduza a taxa de bits no OBS.', { percent: value.percent }), 20000);
    else if (value?.type === 'x264') showToast(__('O x264 do OBS está atrasando a imagem; no OBS, em Configurações › Saída, use Tune zerolatency.'), 20000);
    else if (value?.type === 'bframes') showToast(__('O OBS está enviando B-frames, que atrasam a imagem; no OBS, deixe os B-frames em 0.'), 20000);
    else if (value?.type === 'keyframe') showToast(value.seconds ? __('O OBS envia quadro-chave a cada {seconds} s. Quem entra demora para ver a imagem. Use intervalo de 1 s no OBS.', { seconds: value.seconds }) : __('O OBS está há mais de 10 s sem enviar quadro-chave. Quem entra demora para ver a imagem. Use intervalo de 1 s no OBS.'), 20000);
  });
  desktop?.onControlBlocked?.(value => {
    const grant = controlGrants.get(value?.from);
    if (!grant || (grant.session || '') !== value.session) return;
    revokeControl(value.from);
    showToast(__('Controle revogado por excesso de comandos.'));
  });

  // O que quem você deixou controlar fez em cima da sua transmissão (o servidor só manda
  // de quem tem a permissão): vira mouse e teclado de verdade, no app.
  socket.on('control:input', (msg) => {
    if (msg && controlTransport.legacyAllowed(msg.from)) acceptHostInput(msg);
  });
  // Um mouse só (app no Windows): quem controla entrou/saiu do modo controle; o formato do
  // seu mouse vai pra quem pode mexer nele.
  socket.on('control:mode', (msg) => {
    if (desktop && msg && controlGrants.has(msg.from) && typeof desktop.controlMode === 'function') {
      desktop.controlMode({ from: msg.from, on: msg.on === true, relative: msg.on === true && msg.relative === true,
        look: msg.on === true ? controlLook(msg.from) : null });
    }
  });
  // O mouse do perfil de quem controla: vira o seu mouse na sua tela enquanto ela controla
  // (o do Windows fica escondido pra não aparecer na transmissão).
  function controlLook(id) {
    const name = users.get(id)?.name;
    if (!name) return null;
    const photo = profileAvatars.get(name);
    return { name, letter: [...name][0] || '?', hue: nameHue(name), color: toneOf(name).color || null, style: overlayStyle(name), ...frameFor(name),
      avatar: photo ? new URL(photo, window.location.href).href : null };
  }
  if (desktop && typeof desktop.onCursorShape === 'function') {
    desktop.onCursorShape((shape) => { if (me) socket.emit('control:cursor', { shape }); });
    desktop.onCursorCaptured?.((captured) => { if (me) socket.emit('control:captured', { captured }); });
  }

  // ---- quem assiste: controlar o PC de quem deixou

  const controlAllowed = new Map(); // transmissão -> proprietário e dispositivos permitidos
  let controlling = null; // transmissão que você está controlando agora
  let controlHover = false; // o mouse está em cima dela (o teclado só vai pra lá assim)
  let hudHidden = false; // os botões de cima da transmissão controlada estão escondidos
  let hudKeyDown = false; // o H do Ctrl+Shift+H ainda apertado (a repetição não conta)
  let quickKeyDown = false; // o M do Ctrl+Shift+M (menu rápido) ainda apertado
  const controlKeys = new Set();
  const controlButtons = new Set();
  // Mouse por movimento ('game'): preso na transmissão, manda só o quanto andou (passa de
  // um monitor para o outro, serve para jogo em primeira pessoa). Por coordenada ('point'):
  // o mouse vai para o ponto da tela de lá. Automático ('auto', o padrão): por coordenada, e
  // por movimento enquanto um jogo de lá prende o mouse (o app de lá avisa). Cada
  // transmissão guarda o seu modo e a sua sensibilidade.
  const MOUSE_MODES = ['auto', 'point', 'game'];
  const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
  const store = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  const clampSens = (v) => Math.min(4, Math.max(0.25, Number(v) || 1));
  const mouseDefault = { mode: stored('wss.mouseMode') === 'game' ? 'game' : 'auto', sens: clampSens(stored('wss.mouseSens')) };
  const mouseSaved = (() => {
    try { const v = JSON.parse(stored('wss.mouseModes') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
  })();
  // gain: quantos pontos da tela de lá o mouse anda por unidade de movimento mandada (a
  // velocidade do mouse do Windows de lá); aprendido com a posição que volta de lá.
  const clampGain = (v) => Math.min(20, Math.max(0.05, Number(v) || 1));
  // Configurações › Controle remoto: o padrão das transmissões sem escolha própria.
  function setMouseDefault({ mode, sens }) {
    if (mode !== undefined) {
      if (!['auto', 'game'].includes(mode)) throw new Error(__('Modo inválido.'));
      mouseDefault.mode = mode;
      store('wss.mouseMode', mode);
    }
    if (sens !== undefined) {
      mouseDefault.sens = clampSens(sens);
      store('wss.mouseSens', String(mouseDefault.sens));
    }
    return { ...mouseDefault };
  }
  function mouseFor(s) {
    const v = s && Object.hasOwn(mouseSaved, s.key) ? mouseSaved[s.key] : null;
    return { mode: MOUSE_MODES.includes(v?.mode) ? v.mode : mouseDefault.mode,
      sens: v && Number.isFinite(v.sens) ? clampSens(v.sens) : mouseDefault.sens,
      gain: v && Number.isFinite(v.gain) ? clampGain(v.gain) : 1 };
  }
  function saveMouse(s, change) {
    const next = { ...mouseFor(s), ...change };
    next.sens = clampSens(next.sens);
    next.gain = Math.round(clampGain(next.gain) * 1000) / 1000;
    delete mouseSaved[s.key];
    mouseSaved[s.key] = next;
    const keys = Object.keys(mouseSaved);
    for (const key of keys.slice(0, Math.max(0, keys.length - 100))) delete mouseSaved[key];
    store('wss.mouseModes', JSON.stringify(mouseSaved));
  }
  const gameAllowed = (id) => Boolean(controlAllowed.get(id)?.devices.mouse && controlAllowed.get(id)?.features?.includes('mrel'));
  const remoteCaptured = new Map(); // transmissão -> um jogo de lá prendeu o mouse agora
  // O modo valendo agora (no automático, por movimento só enquanto o jogo prende o mouse).
  function mouseModeOf(s) {
    if (!s || !gameAllowed(s.id)) return 'point';
    const mode = mouseFor(s).mode;
    return mode === 'auto' ? (remoteCaptured.get(s.id) ? 'game' : 'point') : mode;
  }
  const gameMode = () => Boolean(controlling) && mouseModeOf(streams.get(controlling)) === 'game';
  // O app de lá manda a posição do mouse dele: por movimento, o mouse é desenhado aqui.
  const pointerAllowed = (id) => gameAllowed(id) && Boolean(controlAllowed.get(id)?.features?.includes('cursor'));
  const relativeMouse = (s) => pointerAllowed(s.id) && mouseModeOf(s) === 'game';
  // Por coordenada, o mouse de lá passa para o monitor vizinho quando o seu encosta na borda
  // (só no app: é ele que leva o seu mouse para o lugar novo da imagem).
  const crossAllowed = (id) => Boolean(controlAllowed.get(id)?.devices.mouse && controlAllowed.get(id)?.features?.includes('cross')
    && typeof desktop?.warpPointer === 'function');
  const unlockMouse = () => { if (document.pointerLockElement) document.exitPointerLock?.(); };
  function setMouseMode(s, mode) {
    saveMouse(s, { mode: MOUSE_MODES.includes(mode) ? mode : 'auto' });
    applyMouseMode(s);
  }
  // O modo valendo mudou: pela escolha ou, no automático, pelo jogo de lá prendendo ou
  // soltando o mouse. Prender sozinho só dá logo depois de um clique seu (o navegador exige);
  // senão, o aviso em cima do vídeo pede o clique.
  function applyMouseMode(s, { captureChanged = false } = {}) {
    const mode = mouseModeOf(s);
    if (controlling === s.id && (!captureChanged || s.appliedMouseMode !== mode)) {
      const wasLocked = document.pointerLockElement === s.media;
      if (mode !== 'game') {
        // O seu mouse volta onde o desenhado estava (no app), em vez de onde você prendeu.
        if (wasLocked) s.warpOnUnlock = s.pointerAt?.() || null;
        unlockMouse();
      }
      // O app de lá manda o formato do mouse de novo (e a posição, por movimento).
      remoteCursors.delete(s.id); applyRemoteCursor(s);
      s.resetPointer?.();
      sendControlMode(s.id, oneMouse(s), relativeMouse(s));
      if (captureChanged && mode === 'game' && !wasLocked) s.lockMouse?.({ quiet: true });
    }
    s.appliedMouseMode = mode;
    renderControlButton(s);
  }
  socket.on('control:captured', (msg) => {
    if (!msg || !controlAllowed.has(msg.stream)) return;
    remoteCaptured.set(msg.stream, msg.captured === true);
    const s = streams.get(msg.stream);
    if (s && mouseFor(s).mode === 'auto') applyMouseMode(s, { captureChanged: true });
  });

  // Caiu a conexão: o servidor cancela as permissões dos dois lados.
  function resetControl() {
    stopControlling();
    controlTransport.revoke(); controlActivityAt.clear();
    controlAllowed.clear(); remoteCaptured.clear();
    controlGrants.clear();obsRoutes.sync();
    sharingState = { options: { gamepadPaused: false, maxGamepads: 4 }, people: [], counts: { connected: 0, receiving: 0, allowed: 0, physical: 0 } };
    sharingDrafts.clear(); sharingPeopleKey = ''; sharingOptionsDirty = false; renderSharingDetails();
    for (const s of streams.values()) renderControlButton(s);
  }

  function renderControlButton(s) {
    if (!s.btnControl) return;
    const from = controlAllowed.get(s.id)?.from;
    s.btnControl.hidden = !from;
    s.btnControl.classList.toggle('active', controlling === s.id);
    setIcon(s.btnControl, 'gamepad', controlling === s.id ? __('Parar de controlar') : __('Controlar os dispositivos permitidos por {name}', { name: from || '' }));
    s.tile.classList.toggle('is-controlling', controlling === s.id);
    const hud = controlling === s.id && hudHidden;
    s.tile.classList.toggle('hud-hidden', hud);
    s.btnHudHide.hidden = controlling !== s.id;
    s.btnHudShow.hidden = !hud;
    const choose = Boolean(from) && gameAllowed(s.id);
    const chosen = mouseFor(s).mode;
    const moving = choose && mouseModeOf(s) === 'game';
    s.btnMouse.hidden = !choose;
    s.btnMouse.classList.toggle('active', moving);
    if (chosen === 'auto') setIcon(s.btnMouse, 'mouse', __('Mouse automático'));
    else setIcon(s.btnMouse, chosen === 'game' ? 'move' : 'crosshair', chosen === 'game' ? __('Mouse por movimento') : __('Mouse por coordenada'));
    s.btnSens.hidden = !(moving && controlling === s.id);
    s.tile.classList.toggle('mouse-game', moving && controlling === s.id);
    if (s.btnSens.hidden) s.mousePop.hidden = true;
  }

  // Esconde (ou mostra) tudo que fica por cima da transmissão que você controla: os
  // botões, o aviso, e em tela cheia a barra e o chat. Nada fica por cima do vídeo.
  function setHudHidden(hidden) {
    hudHidden = Boolean(hidden) && Boolean(controlling);
    const s = controlling && streams.get(controlling);
    if (s) renderControlButton(s);
  }

  // Ctrl+Shift+H: fica aqui (não vai pra lá, mesmo com o teclado inteiro indo).
  const hudKeys = () => ['ControlLeft', 'ControlRight'].some((k) => controlKeys.has(k))
    && ['ShiftLeft', 'ShiftRight'].some((k) => controlKeys.has(k))
    && !['AltLeft', 'AltRight'].some((k) => controlKeys.has(k));

  function sendControl(msg) {
    if (!controlling || !controlAllowed.get(controlling)?.devices[window.WssGamepad.kindDevice(msg.kind)]) return;
    if (!controlTransport.send(controlling, msg) && socket.connected) socket.emit('control:input', { stream: controlling, ...msg });
  }

  // Solta tudo que estava apertado do lado de lá (nada fica preso).
  function releaseControl() {
    if (controlling) streams.get(controlling)?.controlPointerReset?.();
    sendControl({ kind: 'gamepad', ...window.WssGamepad.neutral() });
    gamepadClient?.releaseKeys?.(); // as teclas dos botões do controle (ex.: A → Espaço)
    for (const code of controlKeys) sendControl({ kind: 'key', code, down: false });
    for (const button of controlButtons) sendControl({ kind: 'button', button, down: false });
    controlKeys.clear();
    controlButtons.clear();
    if (controlling) controlTransport.stop(controlling);
  }

  // Um mouse só: avisa quem transmite (o app dela esconde o mouse de lá da captura). Por
  // coordenada, o seu mouse em cima da transmissão fica com o formato do de lá. Por
  // movimento (relative), o seu fica preso e o app de lá manda a posição do dele, que é
  // desenhado aqui sem o atraso do vídeo; com app de lá sem isso, o mouse de lá continua
  // aparecendo no vídeo.
  function sendControlMode(stream, on, relative = false) {
    if (controlAllowed.get(stream)?.devices.mouse) socket.emit('control:mode', { stream, on, relative: Boolean(on && relative) });
  }
  const oneMouse = (s) => mouseModeOf(s) !== 'game' || pointerAllowed(s.id);
  const remoteCursors = new Map(); // transmissão -> formato do mouse de lá (cursor do CSS)
  const CSS_CURSORS = new Set(['default', 'text', 'wait', 'crosshair', 'nwse-resize', 'nesw-resize', 'ew-resize', 'ns-resize', 'move', 'not-allowed', 'pointer', 'progress', 'help', 'none']);
  // O programa de lá esconder o mouse dele não esconde o seu: por coordenada, você precisa
  // ver onde aponta.
  function applyRemoteCursor(s) {
    const shape = remoteCursors.get(s.id);
    if (shape && shape !== 'none') s.media.style.setProperty('--remote-cursor', shape);
    else s.media.style.removeProperty('--remote-cursor');
  }
  socket.on('control:cursor', (msg) => {
    if (!msg || !controlAllowed.has(msg.stream) || !CSS_CURSORS.has(msg.shape)) return;
    remoteCursors.set(msg.stream, msg.shape);
    const s = streams.get(msg.stream);
    if (s) { applyRemoteCursor(s); s.redrawPointer?.(); }
  });

  function stopControlling() {
    if (!controlling) return;
    unlockMouse();
    releaseControl();
    sendControlMode(controlling, false);
    const s = streams.get(controlling);
    controlling = null;
    controlHover = false;
    hudHidden = false;
    syncKeyCapture();
    if (s) renderControlButton(s);
  }

  // ---------- o menu do quadro ----------
  // Botão direito no vídeo, "Mais opções" na barra ou o menu rápido (Ctrl+Shift+M): o que não
  // precisa estar sempre à vista. paused: aberto pelo menu rápido com o controle em pausa.
  let lastTileHover = null;
  let controlPause = null; // a transmissão com o controle em pausa pelo menu rápido
  function tileMenuItems(s, { paused = false } = {}) {
    const items = [];
    const pressed = (b) => b?.getAttribute('aria-pressed') === 'true';
    const hint = (id) => { const b = bindingOf(id); return b && Keys ? Keys.label(b, keyLayout) : ''; };
    if (paused) items.push({ label: __('Voltar a controlar'), iconEl: icon('gamepad'), hint: 'Ctrl+Shift+M', run: () => {} }, { sep: true });
    // Num quadro estreito, os botões que saem da barra (pelo tamanho) entram aqui.
    const away = (b) => b && !b.hidden && !b.getClientRects().length;
    if (away(s.btnReact)) items.push({ label: __('Reagir'), iconEl: icon('smile'), run: () => toggleReactions(s) });
    if (away(s.btnShot)) items.push({ label: __('Capturar imagem'), iconEl: icon('camera'), run: () => capture(s) });
    if (s.btnCodes && (paused || away(s.btnCodes))) items.push({ label: __('Ler códigos'), iconEl: icon('scan'), hint: hint('codes'), run: () => readCodes(s) });
    if (s.sceneBtn && !s.sceneBtn.hidden) items.push({ label: __('Editar a cena'), iconEl: icon('layers'), run: () => s.sceneBtn.click() });
    if (s.btnStats && !s.btnStats.hidden) items.push({ label: __('Estatísticas da conexão'), iconEl: icon('info'), checked: !s.stats.hidden, run: () => s.btnStats.click() });
    if (s.btnStats && !s.btnStats.hidden && s.pc && window.WssStreamProbe) {
      items.push({ label: s.probing ? __('Medindo…') : __('Salvar diagnóstico'), iconEl: icon('download'), disabled: Boolean(s.probing), run: () => saveProbe(s) });
    }
    if (s.btnPip) items.push({ label: __('Picture-in-picture'), iconEl: icon('pip'), checked: document.pictureInPictureElement === s.video, run: () => s.btnPip.click() });
    if (s.qualitySelect) {
      items.push({ label: __('Qualidade'), iconEl: icon('video'), hint: s.qualitySelect.selectedOptions[0]?.textContent || '', sub: () => [...s.qualitySelect.options].map((o) => ({ label: o.textContent, checked: o.selected,
        run: () => { s.qualitySelect.value = o.value; s.qualitySelect.dispatchEvent(new Event('change')); } })) });
    }
    if (s.btnReplay && !s.btnReplay.hidden) items.push({ label: __('Gravar replay'), iconEl: icon('rec'), checked: pressed(s.btnReplay), run: () => s.btnReplay.click() });
    if (s.btnCursorShare) items.push({ label: __('Meu ponteiro nesta transmissão'), iconEl: icon('pointer'), checked: pressed(s.btnCursorShare), run: () => s.btnCursorShare.click() });
    items.push({ sep: true });
    const mine = controlling === s.id || paused;
    if (s.btnControl && !s.btnControl.hidden) {
      items.push({ label: mine ? __('Parar de controlar') : __('Controlar o mouse e o teclado'), iconEl: icon('gamepad'),
        run: () => { if (paused) { controlPause = null; renderControlButton(s); } else s.btnControl.click(); } });
    }
    if (s.btnMouse && mine) {
      const names = { auto: __('Automático'), point: __('Por coordenada'), game: __('Por movimento') };
      items.push({ label: __('Mouse'), iconEl: icon('mouse'), sub: () => MOUSE_MODES.map((mode) => ({ label: names[mode], checked: mouseFor(s).mode === mode, run: () => setMouseMode(s, mode) })) });
      if (mouseModeOf(s) === 'game') items.push({ label: __('Sensibilidade do mouse'), iconEl: icon('gauge'), run: () => { controlPause = null; if (paused) toggleControlling(s); s.btnSens.click(); } });
    }
    if (s.btnHudHide && controlling === s.id) items.push({ label: __('Ocultar botões'), iconEl: icon('eyeOff'), hint: 'Ctrl+Shift+H', run: () => s.btnHudHide.click() });
    items.push({ sep: true });
    items.push({ label: document.fullscreenElement === s.tile ? __('Sair da tela cheia') : __('Tela cheia'), iconEl: icon(document.fullscreenElement === s.tile ? 'minimize' : 'maximize'), hint: hint('fullscreen'), run: () => toggleFullscreen(s) });
    items.push({ label: s.key === pinnedKey ? __('Desafixar') : __('Fixar em destaque'), iconEl: icon(s.key === pinnedKey ? 'pinOff' : 'pin'), hint: hint('pin'), run: () => togglePin(s) });
    if (!s.forcedPreview) items.push({ label: __('Parar de assistir'), iconEl: icon('close'), run: () => (s.mine ? setSelfPreview(false) : stopWatching(s)) });
    return items;
  }
  function openTileMenu(s, event, { owner = null, at = null, paused = false, onClose = null } = {}) {
    if (!imageTools) return null;
    if (owner) return imageTools.popup(event, tileMenuItems(s, { paused }), { owner, onClose, anchor: owner });
    return imageTools.popup(event, tileMenuItems(s, { paused }), { onClose, at });
  }
  // O menu rápido: o menu do quadro no meio dele. Controlando, o controle fica em pausa
  // enquanto está aberto (o mouse solta e as teclas param de ir para lá) e volta ao fechar.
  function quickMenu() {
    const visible = [...streams.values()].filter((x) => x.tile.isConnected && !x.tile.hidden);
    const s = streams.get(controlling) || streams.get(lastTileHover) || visible.find((x) => x.key === pinnedKey) || visible[0];
    if (!s || !s.tile.isConnected || s.tile.hidden) return;
    const paused = controlling === s.id;
    if (paused) { controlPause = s.id; stopControlling(); }
    const r = s.media.getBoundingClientRect();
    const box = openTileMenu(s, null, { paused, at: { x: r.left + r.width / 2, y: r.top + r.height / 2 },
      // Depois da escolha (que pode cancelar a volta): o controle volta.
      onClose: () => setTimeout(resumeControl, 0) });
    if (!box) { resumeControl(); return; }
    box.style.left = `${Math.max(8, Math.min(r.left + (r.width - box.offsetWidth) / 2, innerWidth - 8 - box.offsetWidth))}px`;
    box.style.top = `${Math.max(8, Math.min(r.top + (r.height - box.offsetHeight) / 2, innerHeight - 8 - box.offsetHeight))}px`;
    window.WssMotion?.originFrom(box, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
    box.querySelector('.img-menu-item')?.focus();
  }
  function resumeControl() {
    const id = controlPause;
    if (id && codeLens?.current?.id === id) return; // lendo códigos: volta ao fechar
    controlPause = null;
    const s = id && streams.get(id);
    if (s && controlAllowed.has(id) && controlling !== id) toggleControlling(s);
  }

  function toggleControlling(s) {
    if (controlling === s.id) {
      stopControlling();
      return;
    }
    stopControlling();
    if (!controlAllowed.has(s.id)) return;
    controlling = s.id;
    hudHidden = false;
    s.resetPointer?.();
    s.appliedMouseMode = mouseModeOf(s);
    sendControlMode(s.id, oneMouse(s), relativeMouse(s));
    applyRemoteCursor(s);
    renderControlButton(s);
  }

  // Uma tecla sua indo pro PC de lá: da página ou, no app, do gancho que pega até as
  // teclas do Windows (Win, Alt+Tab, Alt+F4...).
  function forwardKey(code, down) {
    if (down) {
      if (!controlling || !controlHover || !controlAllowed.get(controlling)?.devices.keyboard) return false;
      if (code === 'KeyH' && (hudKeyDown || hudKeys())) {
        if (!hudKeyDown) setHudHidden(!hudHidden);
        hudKeyDown = true;
        return true;
      }
      // Ctrl+Shift+M: o menu rápido (pausa o controle enquanto aberto).
      if (code === 'KeyM' && hudKeys()) {
        quickKeyDown = true;
        quickMenu();
        return true;
      }
      if (code === 'Escape') unlockMouse(); // Esc solta o mouse preso (e vai pra lá também)
      controlKeys.add(code);
      sendControl({ kind: 'key', code, down: true });
      return true;
    }
    if (code === 'KeyH' && hudKeyDown) {
      hudKeyDown = false;
      return true;
    }
    if (code === 'KeyM' && quickKeyDown) {
      quickKeyDown = false;
      return true;
    }
    if (!controlKeys.delete(code)) return false;
    sendControl({ kind: 'key', code, down: false });
    return true;
  }

  // Pegar o teclado inteiro: no app, o gancho do Windows; no navegador, em tela cheia, o
  // Keyboard Lock (só ele deixa a página receber Alt+Tab, a tecla do Windows...).
  let keysCaptured = false;
  // Sem "mandar as teclas do Windows": o gancho do app fica desligado e as teclas vão pela
  // página, como no navegador (Win, Alt+Tab e cia. continuam agindo no seu PC).
  const appKeys = () => Boolean(desktop) && typeof desktop.captureKeys === 'function' && userPrefs.systemKeys;
  function syncKeyCapture() {
    const want = Boolean(controlling && controlHover && controlAllowed.get(controlling)?.devices.keyboard && document.hasFocus());
    if (want !== keysCaptured) {
      keysCaptured = want;
      if (appKeys()) desktop.captureKeys(want).catch(() => {});
    }
    if (!appKeys() && navigator.keyboard && typeof navigator.keyboard.lock === 'function') {
      if (want && document.fullscreenElement && userPrefs.systemKeys) navigator.keyboard.lock().catch(() => {});
      else navigator.keyboard.unlock();
    }
  }
  if (desktop && typeof desktop.onCapturedKey === 'function') {
    desktop.onCapturedKey((data) => {
      if (data && typeof data.code === 'string') forwardKey(data.code, Boolean(data.down));
    });
  }
  document.addEventListener('fullscreenchange', () => {
    if (controlling) streams.get(controlling)?.controlPointerReset?.();
    syncKeyCapture();
    for (const b of gridInner.querySelectorAll('.tile .full-btn')) {
      const on = document.fullscreenElement === b.closest('.tile');
      if ((b.dataset.icon === 'minimize') !== on) setIcon(b, on ? 'minimize' : 'maximize', on ? __('Sair da tela cheia') : __('Tela cheia'));
    }
  });
  window.addEventListener('focus', () => syncKeyCapture());

  function enableControl(s) {
    const { media, video } = s;
    const point = (e) => {
      const p = videoPoint(video, e.clientX, e.clientY, true);
      return { x: round4(p.x), y: round4(p.y) };
    };
    const active = () => controlling === s.id;
    const mouseActive = () => active() && controlAllowed.get(s.id)?.devices.mouse;
    const moves = window.WssInputPacing.createLatest({ canSend: mouseActive,
      deliver: e => sendControl({ kind: 'move', ...point(e) }) });
    // Jogo: o total andado desde o começo (inteiro, em contagens do mouse de lá).
    const rel = { x: 0, y: 0 };
    const rels = window.WssInputPacing.createLatest({ canSend: mouseActive,
      deliver: (v) => sendControl({ kind: 'mrel', rx: v.rx, ry: v.ry }) });
    const locked = () => document.pointerLockElement === media;
    s.controlPointerReset = () => { moves.clear(); rels.flush(); };
    let lockTip = stored('wss.mouseLockTip') === '1';
    // Por movimento, com o app de lá mandando a posição: o seu mouse desenhado aqui, onde o
    // de lá está mais o que você mexeu e ainda não voltou confirmado (vezes o ganho, a
    // velocidade do mouse de lá). Cada posição que chega corrige o desenho e o ganho.
    const pointer = { report: null, gain: null, node: null, set: '', x: null, y: null };
    function drawPointer() {
      const r = pointer.report;
      if (!myCursor.image && me) buildMyCursor();
      const img = myCursor.image;
      const show = Boolean(me && r && !r.out && img && locked() && active() && relativeMouse(s) && remoteCursors.get(s.id) !== 'none');
      if (!show) {
        if (pointer.node) pointer.node.hidden = true;
        pointer.x = pointer.y = null;
        return;
      }
      const w = Math.max(1, r.w - 1), h = Math.max(1, r.h - 1);
      let px = r.x * w, py = r.y * h;
      if (r.rx !== undefined) {
        const gain = pointer.gain ?? mouseFor(s).gain;
        px += (Math.round(rel.x) - r.rx) * gain;
        py += (Math.round(rel.y) - r.ry) * gain;
      }
      px = Math.min(w, Math.max(0, px)); py = Math.min(h, Math.max(0, py));
      const vr = video.getBoundingClientRect(), mr = media.getBoundingClientRect();
      const box = contentBox(video, vr.width, vr.height);
      const x = vr.left - mr.left + box.left + (px / w) * box.width;
      const y = vr.top - mr.top + box.top + (py / h) * box.height;
      if (!pointer.node) {
        pointer.node = el('div', 'lock-pointer');
        media.append(pointer.node);
      }
      const node = pointer.node;
      if (pointer.set !== img.set) {
        pointer.set = img.set;
        node.style.backgroundImage = img.set;
        node.style.width = `${img.w}px`;
        node.style.height = `${img.h}px`;
      }
      node.style.transform = `translate(${x - img.hotX}px, ${y - img.hotY}px)`;
      node.hidden = false;
      if (pointer.x !== x || pointer.y !== y) Fx.trail(media, s, x, y, myFull, markFill(toneOf(me.name)), 'px');
      pointer.x = x; pointer.y = y;
    }
    s.redrawPointer = drawPointer;
    // Onde o mouse desenhado está (na tela), para o seu ir para lá ao soltar.
    s.pointerAt = () => {
      if (pointer.x == null) return null;
      const mr = media.getBoundingClientRect();
      return { x: mr.left + pointer.x, y: mr.top + pointer.y };
    };
    // Começou a controlar ou trocou o modo: a posição de antes não vale mais.
    s.resetPointer = () => { pointer.report = null; pointer.gain = null; drawPointer(); };
    // O mouse de lá passou de monitor: o seu vai para o mesmo lugar da imagem nova (e a
    // borda não pede outra passagem logo em seguida).
    let crossAt = -Infinity;
    function crossedTo(p) {
      crossAt = performance.now();
      const vr = video.getBoundingClientRect(), box = contentBox(video, vr.width, vr.height);
      desktop?.warpPointer?.({ x: vr.left + box.left + p.x * box.width, y: vr.top + box.top + p.y * box.height })?.catch?.(() => {});
    }
    // No automático, por coordenada: o seu mouse encostou na borda do vídeo indo para fora e
    // ficou ali um instante. Pede para o de lá passar para o monitor vizinho desse lado (sem
    // vizinho, o app de lá não faz nada). Sair da transmissão pela borda ou clicar ali não
    // conta: na janela normal, você passa pela borda para ir ao chat.
    const EDGE_DWELL_MS = 250;
    let edge = null; // { dir, timer }
    function cancelEdge() { if (edge) { clearTimeout(edge.timer); edge = null; } }
    function edgeOf(e) {
      const vr = video.getBoundingClientRect(), box = contentBox(video, vr.width, vr.height);
      if (!(box.width > 0 && box.height > 0)) return null;
      const x = (e.clientX - vr.left - box.left) / box.width, y = (e.clientY - vr.top - box.top) / box.height;
      const ex = 2 / box.width, ey = 2 / box.height;
      return x >= 1 - ex ? 'right' : x <= ex ? 'left' : y >= 1 - ey ? 'down' : y <= ey ? 'up' : null;
    }
    function edgeCross(e) {
      const dir = crossAllowed(s.id) && mouseFor(s).mode === 'auto' && !gameMode() && !controlButtons.size ? edgeOf(e) : null;
      if (dir !== edge?.dir) cancelEdge();
      if (!dir || edge) return;
      const mx = e.movementX || 0, my = e.movementY || 0;
      const outward = dir === 'right' ? mx > 0 : dir === 'left' ? mx < 0 : dir === 'down' ? my > 0 : my < 0;
      // O salto do próprio reposicionamento (movimento enorme) não conta.
      if (!outward || Math.abs(mx) > 300 || Math.abs(my) > 300 || performance.now() - crossAt < 400) return;
      edge = { dir, timer: setTimeout(() => {
        const to = edge?.dir;
        edge = null;
        if (!to || !active() || gameMode()) return;
        crossAt = performance.now();
        moves.flush(); // o ponto na borda vai antes
        sendControl({ kind: 'cross', dir: to });
      }, EDGE_DWELL_MS) };
    }
    s.cancelEdge = cancelEdge;
    s.remotePointer = (p) => {
      if (!active()) return;
      if (p.cross) { if (!gameMode()) crossedTo(p); return; }
      const prev = pointer.report;
      pointer.report = p;
      // Ganho: quanto o mouse de lá andou entre duas posições, pelo movimento mandado. Na
      // borda (o mouse parou nela) ou com o mouse de lá escondido, a conta não vale.
      const edge = (v) => v <= 0.001 || v >= 0.999;
      if (prev && !prev.out && !p.out && prev.rx !== undefined && p.rx !== undefined && prev.w === p.w && prev.h === p.h
        && remoteCursors.get(s.id) !== 'none' && !edge(p.x) && !edge(p.y) && !edge(prev.x) && !edge(prev.y)) {
        const sent = Math.hypot(p.rx - prev.rx, p.ry - prev.ry);
        if (sent >= 6) {
          const g = Math.hypot((p.x - prev.x) * (p.w - 1), (p.y - prev.y) * (p.h - 1)) / sent;
          const gain = pointer.gain ?? mouseFor(s).gain;
          if (g >= 0.05 && g <= 20) pointer.gain = clampGain(gain + (g - gain) * 0.3);
        }
      }
      drawPointer();
    };
    // Um pedido para prender: vale a promessa (Chromium) ou, sem ela, os eventos (Firefox).
    // Com promessa, os eventos ficam de fora: o erro de um pedido anterior chega depois e
    // seria contado no próximo.
    const lockOnce = (options) => new Promise((resolve) => {
      let request;
      try { request = options ? media.requestPointerLock(options) : media.requestPointerLock(); } catch { resolve(false); return; }
      if (request && typeof request.then === 'function') { request.then(() => resolve(true), () => resolve(false)); return; }
      let timer = 0;
      const finish = (ok) => {
        clearTimeout(timer);
        document.removeEventListener('pointerlockchange', change);
        document.removeEventListener('pointerlockerror', fail);
        resolve(ok);
      };
      const change = () => { if (locked()) finish(true); };
      const fail = () => finish(false);
      document.addEventListener('pointerlockchange', change);
      document.addEventListener('pointerlockerror', fail);
      timer = setTimeout(() => finish(locked()), 1500);
    });
    async function lockMouse({ quiet = false } = {}) {
      if (!(await lockOnce({ unadjustedMovement: true }) || await lockOnce())) {
        // App de antes da 4.1.5: a janela não deixava prender o mouse. No automático, quieto:
        // o aviso em cima do vídeo já pede o clique.
        if (!quiet) showToast(desktop && !desktop.pointerLock ? __('Atualize o app para usar o mouse por movimento.') : __('Não foi possível prender o mouse; clique de novo na transmissão.'));
        return;
      }
      if (!lockTip) { lockTip = true; store('wss.mouseLockTip', '1'); showToast(__('Mouse preso na transmissão. Pressione Esc para soltar.')); }
    }
    s.lockMouse = lockMouse;
    document.addEventListener('pointerlockchange', () => {
      if (locked()) {
        if (!active() || !gameMode()) { unlockMouse(); return; }
        s.tile.classList.add('mouse-locked');
        controlHover = true; syncKeyCapture();
        drawPointer();
        return;
      }
      if (!s.tile.classList.contains('mouse-locked')) return;
      s.tile.classList.remove('mouse-locked');
      if (s.warpOnUnlock) { desktop?.warpPointer?.(s.warpOnUnlock)?.catch?.(() => {}); s.warpOnUnlock = null; }
      drawPointer();
      // O ganho aprendido fica para a próxima vez (cada PC de lá tem a sua velocidade).
      if (pointer.gain != null && Math.abs(pointer.gain - mouseFor(s).gain) > 0.01) saveMouse(s, { gain: pointer.gain });
      rels.flush();
      // Soltou o mouse: nada fica apertado lá.
      for (const button of controlButtons) sendControl({ kind: 'button', button, down: false });
      controlButtons.clear();
    });
    media.addEventListener('pointerenter', () => {
      if (!active()) return;
      controlHover = true;
      syncKeyCapture();
    });
    media.addEventListener('pointerleave', () => {
      moves.clear();
      cancelEdge();
      if (!active() || locked()) return;
      controlHover = false;
      syncKeyCapture();
      for (const code of controlKeys) sendControl({ kind: 'key', code, down: false });
      controlKeys.clear();
    });
    media.addEventListener('pointermove', (e) => {
      if (!active()) return;
      if (locked()) {
        if (!mouseActive()) return;
        const sens = mouseFor(s).sens;
        rel.x += (e.movementX || 0) * sens; rel.y += (e.movementY || 0) * sens;
        rels.offer({ rx: Math.round(rel.x), ry: Math.round(rel.y) });
        drawPointer(); // na hora, sem esperar a posição voltar de lá
        return;
      }
      if (!controlHover) {
        controlHover = true;
        syncKeyCapture();
      }
      // Por movimento, o mouse solto não leva o de lá para o ponto: só o clique que prende.
      if (!mouseActive() || gameMode()) return;
      // Só calcula geometria quando vai enviar; eventos de alta frequência
      // substituem a posição pendente sem forçar layout a cada callback.
      moves.offer({ clientX: e.clientX, clientY: e.clientY });
      edgeCross(e);
    });
    media.addEventListener('pointerdown', (e) => {
      cancelEdge();
      if (!mouseActive() || (!locked() && e.target.closest('.tile-bar, .mouse-pop'))) return;
      if (s.mousePop && !s.mousePop.hidden) s.mousePop.hidden = true;
      moves.clear();
      e.preventDefault();
      if (gameMode() && !locked()) { lockMouse(); return; } // o clique que prende não vai pra lá
      if (locked()) {
        rels.flush();
        const button = e.button === 1 ? 1 : e.button === 2 ? 2 : 0;
        controlButtons.add(button);
        sendControl({ kind: 'button', button, down: true });
        // O efeito do clique no mouse desenhado (o mesmo de quando ele vai pelo ponto).
        if (pointer.x != null && me) showClick(media, `${pointer.x}px`, `${pointer.y}px`, ['left', 'middle', 'right'][button], me.name);
        return;
      }
      try { media.setPointerCapture(e.pointerId); } catch {}
      const button = e.button === 1 ? 1 : e.button === 2 ? 2 : 0;
      controlButtons.add(button);
      sendControl({ kind: 'button', button, down: true, ...point(e) });
    });
    media.addEventListener('pointerup', (e) => {
      moves.clear();
      if (!active()) return;
      const button = e.button === 1 ? 1 : e.button === 2 ? 2 : 0;
      if (!controlButtons.delete(button)) return;
      if (locked()) { rels.flush(); sendControl({ kind: 'button', button, down: false }); return; }
      sendControl({ kind: 'button', button, down: false, ...point(e) });
    });
    media.addEventListener('pointercancel', () => {
      moves.clear();
      if (!active()) return;
      for (const button of controlButtons) sendControl({ kind: 'button', button, down: false });
      controlButtons.clear();
    });
    media.addEventListener('wheel', (e) => {
      if (!mouseActive()) return;
      moves.clear();
      e.preventDefault();
      // dx: rolagem pros lados (Shift + rodinha vira deltaX no navegador; touchpad).
      const notches = (d) => Math.round((e.deltaMode === 1 ? d / 3 : e.deltaMode === 2 ? d * 3 : d / 100) * 100) / 100;
      const dx = notches(e.deltaX || 0);
      sendControl({ kind: 'wheel', dy: notches(e.deltaY || 0), ...(dx ? { dx } : {}), ...(locked() || gameMode() ? {} : point(e)) });
    }, { passive: false });
    media.addEventListener('contextmenu', (e) => {
      if (mouseActive()) e.preventDefault();
    });
  }

  // Controlando e com o mouse em cima da transmissão, as teclas vão pro PC de lá (os
  // atalhos da sala ficam de fora).
  window.addEventListener('keydown', (e) => {
    // Ctrl+Shift+M fora do controle: o menu rápido do quadro debaixo do mouse.
    if (e.code === 'KeyM' && e.ctrlKey && e.shiftKey && !e.altKey && !(controlling && controlHover)
      && !e.target.closest?.('input, textarea, select, [contenteditable="true"]')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) quickMenu();
      return;
    }
    // Com o mouse fora da transmissão, o Ctrl+Shift+H também esconde/mostra os botões.
    if (controlling && !controlHover && e.code === 'KeyH' && e.ctrlKey && e.shiftKey && !e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) setHudHidden(!hudHidden);
      return;
    }
    if (!controlling || !controlHover || !controlAllowed.get(controlling)?.devices.keyboard || e.isComposing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code) forwardKey(e.code, true);
  }, true);
  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyH' && hudKeyDown) {
      forwardKey('KeyH', false);
      return;
    }
    if (e.code === 'KeyM' && quickKeyDown) {
      quickKeyDown = false;
      return;
    }
    if (!controlling || !controlKeys.has(e.code)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    forwardKey(e.code, false);
  }, true);
  window.addEventListener('blur', () => {
    if (controlling) releaseControl();
    syncKeyCapture();
  });

  socket.on('control:granted', ({ stream, from, devices, session, owner, protocol, features }) => {
    if (controlling === stream) stopControlling();
    controlAllowed.set(stream, { from, owner, session, devices: devices ? window.WssGamepad.permissions(devices) : { keyboard: true, mouse: true, gamepad: false },
      features: Array.isArray(features) ? features.filter((f) => typeof f === 'string') : [] });
    if (protocol === 1 && session && owner) controlTransport.guest({ session, peer: owner, stream, devices });
    const s = streams.get(stream);
    if(s?.obsDirect)obsRoutes.lost(s);
    if (s) {s.directCooldown=0;obsRoutes.watch(s);renderControlButton(s);}
    chatNote(__('{from} liberou dispositivos para você na transmissão', { from }));
    showToast(__('{from} liberou o controle. Clique em 🎮 na transmissão.', { from }));
  });

  socket.on('control:revoked', ({ stream, mine, to }) => {
    if (mine) {
      if (to) controlGrants.delete(to); else controlGrants.clear();
      syncHostControl();
      renderUsers(); // apaga o 🎮 na lista (e atualiza o painel, se estiver aberto)
      return;
    }
    const from = controlAllowed.get(stream)?.from;
    if (controlling === stream) stopControlling();
    controlAllowed.delete(stream);
    const tile=streams.get(stream);if(tile)obsRoutes.lost(tile);
    remoteCursors.delete(stream);
    remoteCaptured.delete(stream);
    const s = streams.get(stream);
    if (s) renderControlButton(s);
    if (from) chatNote(__('{from} tirou o seu controle', { from }));
  });

  window.WssGamepadClient.start({
    canSend: () => Boolean(controlling && document.hasFocus() && !document.hidden && !controlDialog.open && !sharingDialog.open && !captureDialog.open && controlAllowed.get(controlling)?.devices.gamepad),
    send: (state) => sendControl({ kind: 'gamepad', ...state }),
    // Botões do controle como teclas: precisa do gamepad e do teclado liberados.
    canSendKeys: () => Boolean(controlling && controlAllowed.get(controlling)?.devices.keyboard),
    sendKey: (code, down) => sendControl({ kind: 'key', code, down }),
    panel: $('gamepad-config'),
    onStatus: (status) => { for (const [stream, grant] of controlAllowed) if (grant.devices.gamepad) socket.emit('control:presence', { stream, ...status, sending: status.sending && controlling === stream }); },
  }).then(client => { gamepadClient = client; });

  // Contrato usado pelo app local. O adaptador de DOM fica apenas como compatibilidade
  // com servidores antigos; estas operações trabalham sobre o estado real da sala.
  window.wssRoomSettings = Object.freeze({
    version: 1,
    async read(section) {
      if (!me) return { available: false, reason: __('Entre na sala para acessar estas configurações.') };
      if(section==='obs-publication' && desktop?.obsLocal){
        const p=await getObsPublication();return {path:p.path,token:p.token,expiresAt:p.expiresAt-serverOffset,keys:p.keys===true};
      }
      if (section === 'diagnostics') {
        const st = connTest().state();
        const text = st.report ? window.WssConnectionTest.toText(st.report) : '';
        // diagnostics: o texto que as Configurações de versões anteriores mostram.
        return { available: true, ...st, text, diagnostics: st.running ? st.steps.map((x) => `${x.title}: ${x.status}`).join('\n') : text ? `${text}\nFim do teste.` /* i18n-ok: o app antigo procura por este fim */ : '' };
      }
      if (section === 'media') return { available: true, capture: captureSnapshot(), overlay: { share: desktopOverlay, obs: obsOverlay }, controls: [...controlTransport.snapshot(),...await desktop?.receiverSnapshot?.()||[]], streams: [...streams.values()].map((s) => ({ id: s.id, watching: s.watching, state: s.pc?.connectionState, health: s.healthStats, metrics: s.videoMetrics || null, receiverTargets: Object.values(s.receiverTargets || {}), latencyRecoveries: s.latencyRecoveries || 0 })) };
      if (section === 'obs' || section === 'obs-overlay') {
        const info = await desktop?.displays?.();
        if (section === 'obs-overlay') return {available:true, displays:info?.displays || [],
          overlaySupported:Boolean(info?.overlay), obsDisplay:info?.obsDisplay || 'off'};
        const publication = serverStatus.obs ? await getObsPublication() : null;
        const local=desktop?.obsLocal && publication?.individual ? await configureLocalObs() : null;
        return { available: true, supported: Boolean(serverStatus.obs), name: me.name,local:Boolean(local),
          authRequired: Boolean(publication?.individual || serverStatus.obsAuthRequired),
          individual: Boolean(publication?.individual),
          token: local?.token || publication?.token || null,
          url: local?.url || publication?.url || `${location.origin}/obs/${encodeURIComponent(me.name)}`,
          certificateWarning: !local && location.protocol === 'https:' && !serverStatus.certificate,
          overlaySupported: Boolean(info?.overlay), displays: info?.displays || [], obsDisplay: info?.obsDisplay || 'off' };
      }
      const photo = profileAvatars.get(me.name) || null;
      // O que pode demorar (as cores da foto, a lista de microfones) não segura o resto: espera um
      // instante e, sem resposta, as Configurações pedem depois (section "extras").
      if (section === 'extras') {
        if (cameraAvailable && !cameraSelect.options.length) await fillCameraSelect().catch(() => {});
        return { photoColors: await window.WssColor.loadPalette(photo), mics: await micsCached(), outputs: outputSupported ? outputCache : null, camera: cameraAvailable ? cameraSnapshot() : null };
      }
      const quick = (promise) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve(null), 150))]);
      const [photoColors, mics] = await Promise.all([quick(window.WssColor.loadPalette(photo)), micCache ? Promise.resolve(micCache) : quick(micsCached())]);
      if (micCache) micsCached(); // atualiza para a próxima vez
      const problem = !desktopCaps?.control ? __('O controle remoto está indisponível ou as marcações estão desligadas.')
        : !myControlStream() ? __('Transmita a tela ou uma janela para permitir controle remoto.') : '';
      return { available: true, name: me.name, photo: photo ? new URL(photo, location.href).href : null, photoColors: photoColors || [], color: myColor, legacyHue: myHue, style: absoluteStyle(myFull), styleImages: true,
        look: myLookSettings, festiveFrame: window.WssFestiveRoom?.activeFrame() || null, nickColor: nameFill(toneOf(me.name), '75% 72%'), frameImages: true, frameImage: myImages.frame ? new URL(myImages.frame, location.href).href : null, autoFill: `hsl(${autoHue(me.name)} 45% 42%)`, markColor: markFill(toneOf(me.name)), recent: recentColors(),
        // shareCursor: o padrão das transmissões (o seu mouse agora liga em cada uma).
        shareCursor: cursorDefault, cursorPerStream: true, showCursors, sounds: sounds.enabled, nowPlayingPlace, presets: [...COLOR_PRESETS], controlsAvailable: true,
        experiments: transportExperiments.snapshot(),
        themes: window.WssTheme ? window.WssTheme.summary() : null,
        wallpaper: Boolean(wallpaper),
        keys: keysSnapshot(),
        // No navegador: só os avisos dentro da sala (sem os do Windows).
        notify: window.wssDesktop?.notify ? { ...notifyPrefs } : { mentions: notifyPrefs.mentions, live: notifyPrefs.live, preview: notifyPrefs.preview },
        presence: window.wssDesktop?.gamePresence ? presenceOn : null,
        clips: replaySupported ? { seconds: replay.seconds, quality: replay.quality, server: !LOCAL_REPLAY } : null,
        autoJoin: desktop ? autoJoinWanted() : null,
        mouseDefault: { ...mouseDefault },
        capture: captureSettingsSnapshot(),
        camera: cameraAvailable ? cameraSnapshot() : null,
        mic: micDevice, mics, extrasPending: photoColors === null || mics === null,
        outputs: outputSupported ? outputCache || [] : null,
        prefs: { ...userPrefs }, qualities: Object.entries(PRESETS).map(([id, preset]) => ({ id, label: preset.label })),
        soundPrefs: sounds.prefs ? sounds.prefs() : null, camerasAvailable: cameraAvailable,
        gamepad: desktopCaps?.gamepad, gamepadOnly:Boolean(myControlStream() && myControlStream()===myObsStreamId() && !obsOverlay), controlNote: problem, controlPeople: [...users.values()].filter((u) => u.kind !== 'obs' && u.id !== me.id)
          .map((u) => ({ name: u.name, active: controlGrants.has(u.id), devices: controlGrants.get(u.id)?.devices || { keyboard: false, mouse: false, gamepad: false }, disabled: Boolean(problem) })),
        // Com contas: o nick e se ela abre a administração.
        account: accountsMode && account ? { nick: account.nick, admin: Boolean(account.admin) } : null,
        diagnostics: connectionTest?.state().report ? window.WssConnectionTest.toText(connectionTest.state().report) : '', serverVersion: sidebarVersionEl.textContent,
        // Só os fixos: os que dá para trocar vêm em keys; os globais do app, do próprio app.
        shortcuts: [...keysDialog.querySelectorAll('dt')].filter((node) => !node.hidden && !node.nextElementSibling?.hidden && !node.dataset.keyId && !('keyGlobal' in node.dataset))
          .map((node) => ({ keys: node.textContent.trim(), action: node.nextElementSibling?.textContent.trim() || '' })) };
    },
    async action(command) {
      if (!me) throw new Error(__('Entre na sala para usar esta configuração.'));
      if (command.type === 'report-preview') return reporting.preview();
      if (command.type === 'profile-look') {
        setMyLook(command.look);
        return {ok:true};
      }
      if (command.type === 'report-consent') { if (command.enabled !== true) monitoring.forget(); return reporting.setConsent(command.enabled); }
      if (command.type === 'report-send') return reporting.submit(command.id, command.description);
      if (command.type === 'experiment') return { ok: true, experiments: transportExperiments.set(command.key, command.enabled) };
      // Atalhos da sala (Configurações › Atalhos): ficam neste navegador ou app.
      if (command.type === 'key-set') return { ok: true, keys: setKey(command.id, command.binding) };
      if (command.type === 'keys-reset') return { ok: true, keys: resetKeys() };
      if (command.type === 'notify-set') return { ok: true, notify: setNotify(command.key, command.on) };
      if (command.type === 'prefs-set') return { ok: true, prefs: setPrefs(command.prefs) };
      if (command.type === 'sounds-set') {
        if (!sounds.set) throw new Error(__('Atualize a página da sala para usar esta configuração.'));
        return { ok: true, soundPrefs: sounds.set(command.change) };
      }
      if (command.type === 'presence-set') return { ok: true, presence: setPresence(command.on) };
      if (command.type === 'clip-settings-set') return { ok: true, clips: setClipSettings(command) };
      if (command.type === 'auto-join-set') { setAutoJoin(command.on); return { ok: true, autoJoin: autoJoinWanted() }; }
      if (command.type === 'mouse-default-set') return { ok: true, mouseDefault: setMouseDefault(command) };
      if (command.type === 'capture-set') return { ok: true, capture: setCaptureSettings(command.options) };
      if (command.type === 'camera-set') {
        if (localCamera) throw new Error(__('Desligue a câmera para trocar.'));
        if (![...cameraSelect.options].some((o) => o.value === command.value)) throw new Error(__('Câmera não encontrada.'));
        cameraSelect.value = command.value;
        cameraSelect.dispatchEvent(new Event('change'));
        return { ok: true, camera: cameraSnapshot() };
      }
      // Temas (THEMES.md): ficam neste navegador/app; a resposta traz a lista e o CSS do ativo.
      if (command.type === 'theme-add' || command.type === 'theme-use' || command.type === 'theme-remove') {
        if (!window.WssTheme) throw new Error(__('Atualize a página da sala para usar temas.'));
        if (command.type === 'theme-add') return { ok: true, themes: window.WssTheme.add({ name: command.name, css: command.css }) };
        if (command.type === 'theme-use') return { ok: true, themes: await window.WssTheme.use(command.id) };
        return { ok: true, themes: window.WssTheme.remove(command.id) };
      }
      // Wallpaper (wallpaper.js): a lista da pasta, escolher, abrir a pasta e Personalizar.
      if (command.type === 'wallpaper-list' || command.type === 'wallpaper-use' || command.type === 'wallpaper-folder' || command.type === 'wallpaper-customize') {
        if (!wallpaper) throw new Error(__('Disponível no app.'));
        if (command.type === 'wallpaper-list') return { ok: true, wallpapers: await wallpaper.list() };
        if (command.type === 'wallpaper-use') return { ok: true, wallpapers: await wallpaper.choose(command.id) };
        if (command.type === 'wallpaper-folder') {
          const res = await wallpaper.open();
          if (!res || !res.ok) throw new Error((res && res.error) || __('Não foi possível abrir a pasta.'));
          return { ok: true };
        }
        if (!wallpaper.customize()) throw new Error(__('Escolha um wallpaper primeiro.'));
        return { ok: true };
      }
      if (command.type === 'color') {
        if (command.color) pickerFrom(command.color);
        setMyColor(command.color, command.commit ? 'now' : undefined);
      } else if (command.type === 'cursor') {
        if (command.field === 'share') setCursorDefault(command.enabled);
        else {
          showCursors = command.enabled;
          localStorage.setItem('wss-show-cursors', showCursors ? '1' : '0');
          if (!showCursors) clearPeerCursors();
        }
        if (controlDialog.open) renderControlPanel();
      } else if (command.type === 'sounds') { sounds.enabled = command.enabled; }
      else if (command.type === 'mic-list') return { mic: micDevice, mics: await micOptions(true) };
      else if (command.type === 'image-get') {
        // A foto, a setinha ou o ping de agora, para o editor de imagem das Configurações.
        const url = command.which === 'photo' ? profileAvatars.get(me.name) : myImages[command.which];
        if (!url) throw new Error(__('Nenhuma imagem para editar.'));
        const res = await fetch(url);
        if (!res.ok) throw new Error(__('Não foi possível abrir a imagem.'));
        const blob = await res.blob();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return { data: btoa(binary), mime: blob.type || 'image/png' };
      }
      else if (command.type === 'mic') {
        await switchMic(typeof command.deviceId === 'string' ? command.deviceId : '');
        if (mediaDialog.open) micSelect.value = micDevice;
      }
      else if (command.type === 'now-playing-place') { setNowPlayingPlace(command.place); }
      else if (command.type === 'style') { setMyStyle(command.style); }
      else if (command.type === 'fx-image') {
        const bytes = Uint8Array.from(atob(command.data), (c) => c.charCodeAt(0));
        const res = await uploadFxImage(command.kind, new File([bytes], command.name, { type: command.mime }));
        if (res.error) throw new Error(res.error);
        return { ok: true, url: new URL(res.url, location.href).href, hx: res.hx, hy: res.hy };
      } else if (command.type === 'fx-image-remove') {
        const res = await removeFxImage(command.kind);
        if (res.error) throw new Error(res.error);
      } else if (command.type === 'frame-image') {
        const bytes = Uint8Array.from(atob(command.data), (c) => c.charCodeAt(0));
        const res = await uploadFrameImage(new File([bytes], command.name, { type: command.mime }));
        if (res.error) throw new Error(res.error);
        return { ok: true, url: new URL(res.url, location.href).href };
      } else if (command.type === 'frame-image-remove') {
        const res = await removeFxImage('frame');
        if (res.error) throw new Error(res.error);
      }
      else if (command.type === 'photo' || command.type === 'photo-remove') {
        const blob = command.type === 'photo' ? await preparePhoto(new File([Uint8Array.from(atob(command.data), (c) => c.charCodeAt(0))], command.name, { type: command.mime })) : null;
        const response = await sendPhoto(blob);
        if (response.error) throw new Error(response.error);
        if (!(await photoStore.set(blob))) showToast(__('Foto aplicada, mas não foi possível salvá-la neste dispositivo.'));
        renderProfileDialog();
      } else if (command.type === 'account-nick') {
        const res = await changeNick(command.nick);
        if (res.error) throw new Error(res.error);
        return { ok: true, nick: res.nick };
      } else if (command.type === 'account-password') {
        const res = await changePassword(command.current, command.next);
        if (res.error) throw new Error(res.error);
      } else if (command.type === 'admin-open') {
        if (!account || !account.admin) throw new Error(__('Só contas com administração.'));
        openAdmin();
      } else if (command.type === 'performance-report') return { ok: true, report: await performanceReport() };
      else if (command.type === 'diagnostics') { connTest().run(); }
      else if (command.type === 'obs-check') return { ok: true, check: await obsPortCheck() };
      else if (command.type === 'check-updates') return { ok: true, message: await checkUpdatesNow() };
      else if (command.type === 'obs-display') {
        const info = await desktop?.displays?.();
        if (!info?.overlay || (command.value !== 'off' && !info.displays.some((d) => String(d.id) === command.value))) throw new Error(__('O monitor selecionado não está mais conectado.'));
        const result = await desktop.setObsDisplay(command.value);
        if (result.error) throw new Error(result.error);
        obsOverlay = obsOverlayWanted && Boolean(result.overlay); renderObsOverlayTag(); checkControlTargets();
      } else if (command.type === 'control') {
        if (!command.grant) { const target = [...users.values()].find((u) => u.name === command.name); if (target) revokeControl(target.id); return { ok: true }; }
        if (typeof desktop?.caps === 'function') desktopCaps = await desktop.caps().catch(() => desktopCaps);
        const user = [...users.values()].find((u) => u.name === command.name && u.id !== me.id && u.kind !== 'obs');
        if (!user || !canGrantControl() || !myControlStream()) throw new Error(__('Controle remoto indisponível para essa pessoa.'));
        const result = await new Promise((resolve) => grantControl(user, resolve, command.devices));
        if (result.error) throw new Error(result.error);
      } else throw new Error(__('Comando não reconhecido.'));
      return { ok: true };
    },
  });

  renderShareButton();
  const reporting = window.WssDiagnosticClient({ socket, member: () => me, desktop,
    capture: () => ({ ...captureOptions, nativeCapture: Boolean(localGame), experiments: transportExperiments.snapshot().active }),
    streams: () => [
      ...[...outgoing].map(([peer,s]) => ({ peer, direction:'envio', state:s.pc?.connectionState, route:s.diagnosticRoute, metrics:s.metrics })),
      ...[...streams.values()].filter(s=>s.watching).map(s=>({ peer:s.id, direction:'recepção' /* valor do relato, i18n-ok */, state:s.pc?.connectionState, route:s.diagnosticRoute, metrics:s.videoMetrics }))
    ], version: () => desktop?.version || pageVersion });
  // ---------- monitoramento ligado pela administração (monitor.js) ----------
  const monitoring = window.WssMonitor({ socket, desktop, member: () => me, toast: showToast, getIceServers, before: $('topbar-conn'),
    version: () => pageVersion, settings: () => ({ ...captureOptions, native: Boolean(localGame) }),
    sources: () => [
      ...[...outgoing.entries()].filter(([, o]) => o.pc).map(([id, o]) => ({ id, way: 'send', pc: o.pc, info: { to: users.get(id)?.name || null, quality: o.quality || null } })),
      ...[...streams.values()].filter((s) => s.watching && s.pc).map((s) => ({ id: s.id, way: 'watch', pc: s.pc,
        info: { from: s.name || null, mine: s.mine, kind: s.kind || 'p2p', source: s.tile.dataset.source || null, direct: Boolean(s.obsDirect?.active), local: Boolean(s.localPreview) } })),
    ],
    // Os mesmos arquivos que a pessoa exporta nas Configurações e no quadro da transmissão.
    reports: {
      async connection() {
        const test = connTest();
        await test.run();
        while (test.state().running) await new Promise((r) => setTimeout(r, 500));
        return window.WssConnectionTest.toText(test.state().report);
      },
      async stream() {
        const open = [...streams.values()].filter((s) => s.watching && s.pc && s.video.videoWidth).slice(0, 3);
        const list = (await Promise.all(open.map((s) => measureStream(s).catch(() => null)))).filter(Boolean);
        return list.length ? JSON.stringify(list.length === 1 ? list[0] : { kind: 'wss-stream-probes', reports: list }) : null;
      },
      async log() { const log = await desktop?.monitor?.({ type: 'log' }); return log ? JSON.stringify(log, null, 1) : null; },
    } });
  // ---------- compartilhamento de dados: a pergunta da primeira vez ----------
  // Começa desligado. Com o painel /admin ligado (alguém vê os dados), na primeira vez que
  // a pessoa entra na sala por este servidor (neste navegador ou app), a sala pergunta com
  // destaque. Só os botões decidem; Esc fecha e pergunta de novo da próxima vez que abrir.
  const consentDialog = $('consent-dialog');
  function maybeAskConsent() {
    if (!serverStatus.adminPanel || reporting.decided() || consentDialog.open) return;
    try {
      if (sessionStorage.getItem('wss-consent-asked')) return;
      sessionStorage.setItem('wss-consent-asked', '1');
    } catch {}
    consentDialog.showModal();
  }
  function decideConsent(yes) {
    reporting.setConsent(yes);
    consentDialog.close();
    if (yes) showToast(__('Compartilhamento de dados ativado.'));
  }
  $('consent-yes').addEventListener('click', () => decideConsent(true));
  $('consent-no').addEventListener('click', () => decideConsent(false));
  // Escolheu em outra aba: esta fecha também.
  window.addEventListener('storage', () => { if (consentDialog.open && reporting.decided()) consentDialog.close(); });
  const obsRoutes=window.createObsRoutes({socket,desktop,streams,grants:controlGrants,allowed:controlAllowed,getIce:getIceServers,iceDone:iceGatheringDone,
    activate(s,r,media){
      s.obsDirect=null;closeIncoming(s);s.obsDirect=r;r.active=true;
      s.pc=r.pc;s.tile.dataset.obsRoute='direta';s.video.srcObject=media;s.hasAudio=media.getAudioTracks().length>0;
      playVideo(s);renderAudio(s);setStatus(s,'');startVideoHealth(s,r.pc);
    },fallback:requestWatch});

  // ---------- câmera e microfone ----------
  // Microfone: a escolha fica salva (wss-voice-mic) e vale ao entrar na voz; trocar com a voz
  // ligada troca na hora pra todo mundo. Câmera (só no app do PC): a do computador ou a do
  // celular conectado pelo WSS Mobile; vai pra sala numa publicação só dela (a tela
  // continua na outra), pelo repasse do app.
  const mediaDialog = $('media-dialog');
  const micSelect = $('mic-select');
  const cameraSelect = $('camera-select');
  const cameraToggle = $('camera-toggle');
  const cameraStatus = $('camera-status');
  const btnCamera = $('btn-camera');
  const cameraAvailable = Boolean(desktop?.camera);
  let micDevice = '';
  let cameraCredentials = null;
  try { micDevice = localStorage.getItem('wss-voice-mic') || ''; } catch {}

  const micConstraints = (deviceId = micDevice) => ({ echoCancellation: userPrefs.echo, noiseSuppression: userPrefs.noise, autoGainControl: userPrefs.agc,
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}) });
  // O volume do microfone (Configurações › Voz e vídeo): fora de 100%, o som passa por um ganho, com
  // limitador, antes de ir para a voz e para os clipes. Parar a faixa que sai para o microfone.
  const tunedMics = new Map(); // o microfone que sai -> o ganho dele
  async function tuneMic(raw) {
    if (userPrefs.micVolume === 100) return raw;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    let ctx = null;
    try {
      ctx = new AudioCtx({ latencyHint: 'interactive' });
      if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((resolve) => setTimeout(resolve, 500))]);
      if (ctx.state !== 'running') throw new Error('parado'); // i18n-ok
      const gain = ctx.createGain(), out = ctx.createMediaStreamDestination();
      gain.gain.value = userPrefs.micVolume / 100;
      out.channelCount = 1;
      ctx.createMediaStreamSource(raw).connect(gain).connect(limiter(ctx)).connect(out);
      const [track] = out.stream.getAudioTracks(), [source] = raw.getAudioTracks();
      const stop = track.stop.bind(track);
      track.stop = () => { stop(); tunedMics.delete(out.stream); raw.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); };
      source.addEventListener('ended', () => track.dispatchEvent(new Event('ended')));
      tunedMics.set(out.stream, gain);
      return out.stream;
    } catch { ctx?.close().catch(() => {}); return raw; } // sem o ganho, a voz vai como está
  }
  // Mudou o volume: nos que já passam pelo ganho, na hora; num direto, abre o microfone de novo.
  function tuneMics() {
    for (const gain of tunedMics.values()) gain.gain.value = userPrefs.micVolume / 100;
    const direct = (stream) => Boolean(stream) && !tunedMics.has(stream);
    if (userPrefs.micVolume !== 100 && ((voice.joined && !voice.noMic && direct(voice.ownStream || voice.stream)) || direct(clipMic?.stream))) switchMic(micDevice);
  }
  // O microfone escolhido; se ele sumiu (desplugou), o padrão do sistema.
  const getMic = async () => tuneMic(await openMic());
  async function openMic() {
    try { return await navigator.mediaDevices.getUserMedia({ audio: micConstraints() }); } catch (err) {
      if (!micDevice || (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError'))) throw err;
      return navigator.mediaDevices.getUserMedia({ audio: micConstraints('') });
    }
  }

  // Os aparelhos de um tipo. Sem nome (o navegador só mostra depois de liberar), pede uma vez.
  async function listDevices(kind) {
    const read = async () => (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === kind && !['default', 'communications'].includes(d.deviceId));
    let list = [];
    try { list = await read(); } catch { return []; }
    if (list.length && list.every((d) => !d.label)) {
      try {
        const probe = await navigator.mediaDevices.getUserMedia(kind === 'audioinput' ? { audio: true } : { video: true });
        probe.getTracks().forEach((t) => t.stop());
        list = await read();
      } catch {}
    }
    return list;
  }

  // Os microfones para as Configurações (com os ids desta página). ask: sem os nomes ainda
  // (o navegador não liberou), pede o microfone uma vez para eles aparecerem.
  // A lista para as Configurações fica guardada: perguntar ao sistema pode levar segundos no
  // Windows (vários dispositivos, Bluetooth, placas virtuais). Volta a perguntar quando algum
  // dispositivo entra ou sai.
  // As saídas de áudio vêm na mesma pergunta (só onde a página consegue escolher a saída).
  let micCache = null;
  let outputCache = null;
  let micLoading = null;
  const outputSupported = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;
  function micsCached() {
    if (!micLoading) micLoading = (async () => {
      let all = [];
      try { all = await navigator.mediaDevices.enumerateDevices(); } catch {}
      const real = (d, kind) => d.kind === kind && d.deviceId && !['default', 'communications'].includes(d.deviceId);
      micCache = all.filter((d) => real(d, 'audioinput')).map((d, i) => ({ id: d.deviceId, label: d.label || __('Microfone {n}', { n: i + 1 }), unnamed: !d.label }));
      outputCache = outputSupported ? all.filter((d) => real(d, 'audiooutput')).map((d, i) => ({ id: d.deviceId, label: d.label || __('Saída {n}', { n: i + 1 }) })) : [];
      return micCache;
    })().finally(() => { micLoading = null; });
    return micLoading;
  }
  try { navigator.mediaDevices?.addEventListener?.('devicechange', () => { micCache = null; outputCache = null; micsCached(); }); } catch {}
  async function micOptions(ask) {
    let list = [];
    if (ask) list = await listDevices('audioinput');
    else {
      try { list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId && !['default', 'communications'].includes(d.deviceId)); } catch {}
    }
    return list.map((d, i) => ({ id: d.deviceId, label: d.label || __('Microfone {n}', { n: i + 1 }), unnamed: !d.label }));
  }

  async function fillMicSelect() {
    const list = await listDevices('audioinput');
    micSelect.replaceChildren(new Option(__('Padrão do sistema'), ''), ...list.map((d, i) => new Option(d.label || __('Microfone {n}', { n: i + 1 }), d.deviceId)));
    micSelect.value = list.some((d) => d.deviceId === micDevice) ? micDevice : '';
  }

  // Troca o microfone com a voz ligada: as outras pessoas passam a ouvir o novo na hora.
  async function switchMic(deviceId) {
    micDevice = deviceId;
    try { localStorage.setItem('wss-voice-mic', deviceId); } catch {}
    // O microfone do gravador fora da chamada abre de novo com a escolha nova.
    if (clipMic) { closeClipMic(); clipMicFailedAt = 0; syncVoiceClip(); }
    if (!voice.joined) return;
    let stream;
    try { stream = await getMic(); } catch { showToast(__('Não foi possível abrir este microfone.')); return; }
    if (!voice.joined) { stream.getTracks().forEach((t) => t.stop()); return; }
    // Voz no celular (WSS Mobile): troca o do PC guardado; volta quando o celular soltar.
    if (voice.ownStream) {
      voice.ownStream.getTracks().forEach((t) => t.stop());
      voice.ownStream = stream;
      return;
    }
    const old = voice.stream;
    voice.stream = stream;
    if (voice.noMic) { voice.noMic = false; voice.muted = false; }
    sendTrackToPeers(micTrack());
    applyMic(); startMeter(); sendVoiceState();
    if (old) old.getTracks().forEach((t) => t.stop());
    renderUsers();
  }
  micSelect.addEventListener('change', () => switchMic(micSelect.value));

  // Câmeras: as do PC (pc:<id>) e, com o WSS Mobile conectado, a do celular, de frente ou
  // de trás (phone:<conexão>:user|environment).
  async function fillCameraSelect() {
    if (!cameraAvailable) return;
    const current = localCamera ? localCamera.choice : cameraSelect.value;
    let saved = '';
    try { saved = localStorage.getItem('wss-camera') || ''; } catch {}
    const list = await listDevices('videoinput');
    const options = list.map((d, i) => new Option(d.label || __('Câmera {n}', { n: i + 1 }), `pc:${d.deviceId}`));
    for (const phone of window.WssMobileHost?.cameras?.() || []) {
      options.push(new Option(__('Celular · {device} (frente)', { device: phone.device }), `phone:${phone.client}:user`));
      options.push(new Option(__('Celular · {device} (trás)', { device: phone.device }), `phone:${phone.client}:environment`));
    }
    if (!options.length) options.push(new Option(__('Nenhuma câmera encontrada'), ''));
    cameraSelect.replaceChildren(...options);
    const values = options.map((o) => o.value);
    // A do celular é lembrada pelo nome do aparelho (a conexão muda a cada vez).
    const savedPhone = /^phone:[^:]+:(.+)$/.exec(saved);
    const match = values.includes(current) ? current : values.includes(saved) ? saved
      : savedPhone ? values.find((v) => v.startsWith('phone:') && v.endsWith(`:${savedPhone[1]}`)) : null;
    cameraSelect.value = match || values[0];
    renderCamera();
  }
  cameraSelect.addEventListener('change', () => { try { localStorage.setItem('wss-camera', cameraSelect.value); } catch {} renderCamera(); });
  const cameraSnapshot = () => ({ value: cameraSelect.value, on: Boolean(localCamera), options: fieldOptions(cameraSelect) });

  function renderCamera() {
    btnCamera.hidden = !cameraAvailable;
    const on = Boolean(localCamera);
    btnCamera.classList.toggle('active', on && !localCamera.starting);
    const label = on ? (localCamera.starting ? __('Ligando a câmera…') : __('Câmera ligada')) : __('Câmera');
    btnCamera.replaceChildren(icon('video'));
    btnCamera.dataset.tip = label;
    btnCamera.setAttribute('aria-label', label);
    btnCamera.disabled = !me;
    cameraToggle.textContent = on ? (localCamera.starting ? __('Ligando…') : __('Desligar câmera')) : __('Ligar câmera');
    cameraToggle.disabled = !me || (on && localCamera.starting) || (!on && !cameraSelect.value);
    cameraToggle.className = on ? 'btn btn-danger' : 'btn btn-primary';
    cameraSelect.disabled = on;
    window.WssMobileHost?.changed();
  }
  renderCamera();

  async function openMediaDialog() {
    $('camera-section').hidden = !cameraAvailable;
    if (!mediaDialog.open) mediaDialog.showModal();
    cameraStatus.textContent = '';
    await Promise.all([fillMicSelect(), fillCameraSelect()]);
  }
  btnCamera.addEventListener('click', openMediaDialog);

  // Barra de controles (Configurações › Aparência): no topo ou embaixo, como numa chamada.
  // Embaixo vão a voz, a câmera e o Compartilhar tela; Chat e Galeria ficam no topo.
  function applyControlsAt() {
    const bottom = userPrefs.controlsAt === 'bottom';
    const voiceBar = $('voice-bar');
    if (bottom) $('dock-actions').append(voiceBar, btnCamera, shareSplit);
    else {
      shareHint.after(voiceBar);
      $('tool-group').append(btnCamera);
      $('tool-group').after(shareSplit);
    }
    $('dock').hidden = !bottom;
    document.documentElement.dataset.controls = bottom ? 'bottom' : 'top';
    imageTools?.closeMenus();
    syncShareTip();
    layoutGrid();
  }
  applyControlsAt();
  $('btn-voice-devices').replaceChildren(icon('chevronDown'));
  $('btn-voice-devices').addEventListener('click', openMediaDialog);
  mediaDialog.addEventListener('click', (event) => { if (event.target === mediaDialog) mediaDialog.close(); });
  cameraToggle.addEventListener('click', () => { if (localCamera) stopCamera(); else startCamera(cameraSelect.value); });
  navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (mediaDialog.open) { fillMicSelect(); fillCameraSelect(); } });

  function showOwnCamera(s) {
    s.tile.dataset.obsRoute = 'local';
    noStats(s);
    s.video.srcObject = localCamera.stream;
    playVideo(s);
    setStatus(s, '');
  }

  async function startCamera(choice) {
    if (!cameraAvailable || !me || !choice) return;
    if (localCamera) await stopCamera();
    const state = { choice, stream: null, pc: null, path: null, client: null, starting: true };
    localCamera = state;
    cameraStatus.textContent = '';
    renderCamera();
    const trail = (message) => desktop?.activity?.({ category: 'stream', direction: 'local', message, flush: true });
    trail(__('Câmera: ligando a {startsWith}.', { startsWith: choice.startsWith('phone:') ? __('do celular') : __('do PC') }));
    const fail = (text) => {
      if (localCamera !== state) return;
      trail(__('Câmera: {text}', { text }));
      stopCamera();
      cameraStatus.textContent = text;
      showToast(text);
    };
    try {
      let stream;
      if (choice.startsWith('pc:')) {
        const id = choice.slice(3);
        stream = await navigator.mediaDevices.getUserMedia({ video: { ...(id ? { deviceId: { exact: id } } : {}),
          width: { ideal: CAMERA_SIZES[userPrefs.camera][0] }, height: { ideal: CAMERA_SIZES[userPrefs.camera][1] }, frameRate: { ideal: userPrefs.cameraFps, max: userPrefs.cameraFps } } });
      } else {
        const [, client, facing] = choice.split(':');
        state.client = client;
        stream = await window.WssMobileHost.camera(client, { facing, onEnd: (error) => fail(error ? __('Câmera do celular: {error}', { error }) : __('A câmera do celular desligou.')) });
      }
      if (localCamera !== state) { stream.getTracks().forEach((t) => t.stop()); return; }
      trail(__('Câmera: imagem recebida, conectando ao repasse.'));
      state.stream = stream;
      stream.getVideoTracks()[0]?.addEventListener('ended', () => fail(__('A câmera desligou.')));
      await publishCamera(state);
      if (localCamera !== state) return;
      state.starting = false;
      renderCamera();
      mediaDialog.close();
      // A câmera já está na sala: se o tile apareceu antes, mostra a prévia dela agora.
      const tile = streams.get(`obs:${state.path}`);
      if (tile && tile.watching) requestWatch(tile);
    } catch (err) {
      const name = err && err.name;
      fail(name === 'NotAllowedError' ? __('O app não liberou a câmera.') : name === 'NotReadableError' ? __('A câmera está sendo usada por outro programa.')
        : name === 'NotFoundError' || name === 'OverconstrainedError' ? __('Não achei essa câmera.') : (err && err.message) || __('Não foi possível ligar a câmera.'));
    }
  }

  // Manda a câmera pro repasse do app (H.264, como o OBS), que publica na sala.
  async function publishCamera(state) {
    const creds = await new Promise((resolve) => socket.emit('obs:camera-credentials', cameraCredentials, resolve));
    if (!creds || creds.error) throw new Error((creds && creds.error) || __('O servidor não liberou a câmera.'));
    if (localCamera !== state) return;
    cameraCredentials = creds;
    state.path = creds.path;
    const pc = state.pc = new RTCPeerConnection({ iceServers: [] });
    const track = state.stream.getVideoTracks()[0];
    const transceiver = pc.addTransceiver(track, { direction: 'sendonly', streams: [state.stream], sendEncodings: [userPrefs.cameraFps === 60 && !state.client ? { maxBitrate: 4_000_000, maxFramerate: 60 } : { maxBitrate: 2_500_000, maxFramerate: 30 }] });
    const codecs = RTCRtpSender.getCapabilities?.('video')?.codecs || [];
    const h264 = codecs.filter((c) => /h264/i.test(c.mimeType) && /packetization-mode=1/.test(c.sdpFmtpLine || ''));
    if (h264.length && transceiver.setCodecPreferences) transceiver.setCodecPreferences(h264);
    await pc.setLocalDescription(await pc.createOffer());
    await iceGatheringDone(pc, 2500);
    if (localCamera !== state) return;
    const answer = await desktop.camera.publish({ path: creds.path, token: creds.token, expiresAt: creds.expiresAt - serverOffset, keys: creds.keys === true, sdp: pc.localDescription.sdp });
    if (localCamera !== state) return;
    await pc.setRemoteDescription({ type: 'answer', sdp: answer });
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && localCamera === state) {
        stopCamera();
        showToast(__('A câmera perdeu a conexão.'));
      }
    };
  }

  // Voltou para a sala com a câmera no ar: a credencial dela de novo (a mesma, se o servidor
  // ainda lembra; senão, uma nova, e o app publica a câmera no caminho novo).
  async function renewCamera() {
    const state = localCamera;
    if (!state || state.starting || !state.path || !desktop?.camera?.renew) return;
    const creds = await new Promise((resolve) => socket.emit('obs:camera-credentials', cameraCredentials, resolve));
    if (localCamera !== state) return;
    if (!creds || creds.error) { stopCamera(); showToast(__('A câmera desligou ao voltar para a sala. Ligue de novo.')); return; }
    cameraCredentials = creds;
    state.path = creds.path;
    await desktop.camera.renew({ path: creds.path, token: creds.token, expiresAt: creds.expiresAt - serverOffset, keys: creds.keys === true }).catch(() => {});
  }

  async function stopCamera() {
    const state = localCamera;
    if (!state) return;
    localCamera = null;
    try { state.pc?.close(); } catch {}
    state.stream?.getTracks().forEach((t) => t.stop());
    if (state.client) window.WssMobileHost?.cameraOff(state.client);
    renderCamera();
    await desktop?.camera?.stop().catch(() => {});
  }

  // WSS Mobile (só no app do PC): o celular pareado vira uma tela a mais desta sessão
  // (mobile-host.js). Aqui, o acesso ao que a sala guarda e ao que ela faz.
  window.WssMobileHost?.attach({
    snapshot: () => ({
      me: me ? { id: me.id, name: me.name } : null,
      room: currentRoom ? { id: currentRoom.id, name: currentRoom.name } : null,
      // O que este PC já sabe fazer pelo celular (o celular só mostra o que estiver aqui).
      features: ['chat-reply'],
      users: [...users.values()].map((u) => ({ id: u.id, name: u.name, kind: u.kind || null, source: u.source || null, bot: Boolean(u.bot),
        sharing: Boolean(u.sharing), voice: u.voice ? { muted: Boolean(u.voice.muted), deafened: Boolean(u.voice.deafened) } : null,
        color: u.color || null, hue: Number.isFinite(u.hue) ? u.hue : null, ownerId: u.ownerId || null,
        playing: typeof u.playing === 'string' ? u.playing : null })),
      streams: [
        ...(me && localStream ? [{ id: me.id, name: me.name, kind: 'web', source: null, mine: true, watching: true }] : []),
        ...[...streams.values()].map((s) => ({ id: s.id, name: s.name, kind: s.kind, source: users.get(s.id)?.source || null, mine: s.mine, watching: s.watching })),
      ],
      voice: { joined: voice.joined, joining: voice.joining, muted: voice.muted, deafened: voice.deafened, noMic: voice.noMic, phone: voice.phone },
      // A câmera do PC no ar; phone: a conexão do celular, quando é a câmera dele.
      camera: { on: Boolean(localCamera && !localCamera.starting), phone: (localCamera && localCamera.client) || null },
      reactions: userPrefs.reactEmojis,
    }),
    chat: () => mobileChat,
    media: (id) => (me && id === me.id ? localStream : streams.get(id)?.video.srcObject) || null,
    // 'started': o PC não estava assistindo e passou a assistir por causa do celular.
    watch(id, on) {
      const s = streams.get(id);
      if (!s) return null;
      if (on && !s.watching) { resumeWatching(s); return 'started'; }
      if (on && s.frozen) { s.frozen = false; requestWatch(s); }
      if (!on && s.watching) stopWatching(s);
      return null;
    },
    emit(event, data, ack) {
      if (!me) return ack({ error: __('Fora da sala.') });
      if (event === 'chat:send') {
        const text = String((data && typeof data === 'object' ? data.text : data) || '').slice(0, 2000);
        const replyTo = data && typeof data === 'object' && Number.isInteger(data.replyTo) ? data.replyTo : null;
        return socket.emit('chat:send', replyTo ? { text, replyTo } : text, ack);
      }
      // Editar e reagir: a resposta do servidor (os erros) volta para o celular.
      if (event === 'chat:edit' || event === 'chat:react') return socket.emit(event, data, ack);
      if (event === 'draw' || event === 'ping') flushStyle();
      // Os traços do celular ganham o prefixo m (não batem com os traços deste PC).
      if (event === 'draw' && data && typeof data.id === 'string') data = { ...data, id: `m${data.id}`.slice(0, 32) };
      socket.emit(event, data);
      // O servidor não devolve o traço pra quem mandou: aparece aqui também.
      if (event === 'draw' && data) handleDraw({ ...data, name: me.name }, true);
      ack({});
    },
    // O chat das outras salas não vai pro celular (ele mostra o da sua).
    onSocket: (fn) => socket.onAny((event, data, ...rest) => {
      if (event.startsWith('chat:') && data && typeof data.room === 'string' && data.room !== currentRoom?.id) return;
      fn(event, data, ...rest);
    }),
    // Celular com câmera conectou ou saiu: a lista de câmeras atualiza.
    camerasChanged: () => { if (mediaDialog.open) fillCameraSelect(); },
    voice: {
      join: () => joinVoice(),
      leave: () => leaveVoice(),
      toggleMic: () => toggleMic(),
      toggleDeafen: () => toggleDeafen(),
      output: () => [...voicePeers.values()].map((p) => p.audio && p.audio.srcObject).filter(Boolean),
      phone(on) { voice.phone = Boolean(on); applyMic(); for (const id of voicePeers.keys()) applyPeerVolume(id); renderUsers(); },
      // O microfone do celular entra no lugar do microfone do PC (e volta ao soltar).
      useInput(track) {
        if (!voice.joined) return;
        if (track && !voice.ownStream) voice.ownStream = voice.stream || new MediaStream();
        const next = track ? new MediaStream([track]) : voice.ownStream;
        if (!track) voice.ownStream = null;
        voice.stream = next && next.getAudioTracks().length ? next : null;
        if (track && voice.noMic) { voice.noMic = false; voice.muted = false; }
        sendTrackToPeers(micTrack());
        applyMic(); startMeter(); sendVoiceState();
      },
    },
  });
  socket.connect();
  loadServerStatus().then(() => {
    // Com contas, a sessão guardada já entra sozinha; pelo nick, o app entra com o último.
    if (desktop && !accountsMode && !me && !wantedName && autoJoinWanted() && nickInput.value.trim()) loginForm.requestSubmit();
  });
})();

// A tradução (__ e tr por língua) antes dos módulos que usam (alguns vêm da sala).
require('../desktop/shared/i18n');
const lang = require('./lang');
const path = require('path');
const os = require('os');
const fs = require('fs');
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const express = require('express');
const signaling = require('../public/js/signaling');
const { Server } = require('socket.io');
const { setupObs } = require('./obs');
const { createAccounts } = require('./accounts');
const { createAccountAuth } = require('./account-auth');
const { createRoomConfig } = require('./room-config');
const { createAdmin } = require('./admin');
const { createTurnCredentials } = require('./turn-credentials');
const { guardSocket } = require('./socket-guard');
const { createCredentialLimiter } = require('./credential-limiter');
const { createObsAuth } = require('./obs-auth');
const { createObsPublishers } = require('./obs-publishers');
const { addressKey } = require('./address-key');
const { candidates: relayCandidates, createRelaySelection } = require('./relay-selection');
const relaySelection = createRelaySelection();

const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';
const VERSION = process.env.APP_VERSION || 'dev';
const BOOT_ID = crypto.randomBytes(8).toString('hex'); // muda a cada início: o bot refaz a mídia, e o painel sabe que reiniciou
const LOCAL_TURN_SECRET = process.env.LOCAL_TURN_SECRET;
// Contas: desligadas por padrão (entra quem escolher um nick; o painel /admin abre com o
// ADMIN_PASSWORD). ACCOUNTS=on liga: só entra quem tem conta, criada no painel.
const ACCOUNTS_ON = /^(on|true|1|yes|sim)$/i.test((process.env.ACCOUNTS || '').trim());
const obsAuth = createObsAuth(process.env.OBS_PUBLISH_TOKEN);
if (process.env.ROOM_COOKIE_SECURE !== undefined && !['0', '1'].includes(process.env.ROOM_COOKIE_SECURE)) throw Error('ROOM_COOKIE_SECURE deve ser 0 ou 1.'); // i18n-ok
const turnIssuer = LOCAL_TURN_SECRET ? createTurnCredentials({ secret: LOCAL_TURN_SECRET,
  ttlSeconds: process.env.TURN_CREDENTIAL_TTL_SECONDS === undefined ? 3600 : Number(process.env.TURN_CREDENTIAL_TTL_SECONDS) }) : null;
const credentialLimiter = createCredentialLimiter({
  perMinute: process.env.TURN_ISSUE_PER_MINUTE === undefined ? 120 : Number(process.env.TURN_ISSUE_PER_MINUTE),
  identityPerMinute: process.env.TURN_ISSUE_IDENTITY_PER_MINUTE === undefined ? undefined : Number(process.env.TURN_ISSUE_IDENTITY_PER_MINUTE),
  globalPerMinute: process.env.TURN_ISSUE_GLOBAL_PER_MINUTE === undefined ? 1200 : Number(process.env.TURN_ISSUE_GLOBAL_PER_MINUTE),
});
const obsCredentialIdentity = Symbol('OBS publication credential');
const obsPublishers = createObsPublishers({ onChanged: path => obs?.refreshOwner(path) });
const LOCAL_TURN_PORT = Number(process.env.LOCAL_TURN_PORT) || 3478;
// Porta em que o app está publicado no servidor (o lado "Host" do mapeamento). Só
// precisa ser definida quando a página é aberta por um proxy reverso (Caddy, nginx…)
// numa porta diferente: o TURN não passa pelo proxy e precisa ir direto nesta porta.
const PUBLIC_PORT = /^\d+$/.test(process.env.PUBLIC_PORT || '') ? process.env.PUBLIC_PORT : null;
const DISPLAY_PORT = PUBLIC_PORT || PORT;
// Pasta de dados (no container, /data): configurações da sala e, com contas, as contas.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
// O que o backup do painel leva (server/backup.js). Um backup confirmado entra aqui, antes de
// qualquer parte abrir os dados.
const inData = (name) => path.join(DATA_DIR, name);
const BACKUP_PARTS = {
  'settings.json': { path: process.env.SETTINGS_FILE || inData('settings.json') }, 'rooms.json': { path: process.env.ROOMS_FILE || inData('rooms.json') },
  'bots.json': { path: process.env.BOTS_FILE || inData('bots.json') }, 'scenes.json': { path: process.env.SCENES_FILE || inData('scenes.json') },
  'moderation.json': { path: inData('moderation.json') }, 'youtube.json': { path: inData('youtube.json') },
  ...(ACCOUNTS_ON ? { 'accounts.json': { path: process.env.ACCOUNTS_FILE || inData('accounts.json') }, 'direct.json': { path: inData('direct.json') }, profiles: { path: inData('profiles'), dir: true } } : {}),
  ...(process.env.CHAT_FILE ? { 'chat.json': { path: process.env.CHAT_FILE } } : {}),
  'chat-archive': { path: process.env.CHAT_ARCHIVE_DIR || inData('chat-archive'), dir: true },
  'chat-images': { path: inData('chat-images'), dir: true, uploads: true }, 'chat-files': { path: inData('chat-files'), dir: true, uploads: true },
  'scene-assets': { path: inData('scene-assets'), dir: true, uploads: true },
};
const { createBackup, applyRestore } = require('./backup');
try { applyRestore({ dir: DATA_DIR, parts: BACKUP_PARTS, log: (m) => logEvent(m) }); } catch (err) { logEvent(`ERRO restaurando o backup: ${err.message}`); }
const accounts = ACCOUNTS_ON ? createAccounts({ file: process.env.ACCOUNTS_FILE || path.join(DATA_DIR, 'accounts.json'), sessionDays: () => roomConfig.get().sessionDays }) : null;
// Com contas, o perfil de cada uma fica aqui (server/profiles.js): volta a cada entrada.
const { createProfiles, PROFILE_IMAGE_KINDS } = require('./profiles');
const profiles = accounts ? createProfiles({ dir: path.join(DATA_DIR, 'profiles'), log: (m) => logEvent(m) }) : null;
const bots = require('./bots').createBots({ file: process.env.BOTS_FILE || path.join(DATA_DIR, 'bots.json') });
const roomConfig = createRoomConfig({ file: process.env.SETTINGS_FILE || path.join(DATA_DIR, 'settings.json') });
// Expulsões com prazo e microfones silenciados pela administração (server/moderation.js).
const { createModeration, keysOf } = require('./moderation');
const moderation = createModeration({ file: path.join(DATA_DIR, 'moderation.json') });
// Mensagens diretas entre duas contas (server/direct.js): sem contas, não existem.
const { createDirect, isDirect } = require('./direct');
const direct = accounts ? createDirect({ file: path.join(DATA_DIR, 'direct.json'), nickOf: (id) => accounts.get(id)?.nick || null }) : null;
const MEDIAMTX_WEBRTC_URL = process.env.MEDIAMTX_WEBRTC_URL;
const MEDIAMTX_API_URL = process.env.MEDIAMTX_API_URL;
// Replay pelo servidor: o recorte do que o MediaMTX gravou (server/replay.js).
const MEDIAMTX_PLAYBACK_URL = process.env.MEDIAMTX_PLAYBACK_URL;

// Linhas de evento com data e hora (UTC, no mesmo formato do log do MediaMTX), pra
// dar pra cruzar os dois quando algo cai.
function logEvent(message) {
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19).replace(/-/g, '/');
  console.log(`${stamp} ${message}`);
}

function formatDuration(ms) {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h} h ${m} min`;
  if (m) return `${m} min ${s} s`;
  return `${s} s`;
}

// Um erro inesperado numa requisição não pode derrubar o servidor inteiro (isso
// reiniciaria o container e derrubaria todo mundo, OBS inclusive).
process.on('unhandledRejection', (err) => {
  logEvent(`ERRO inesperado (o servidor continua rodando): ${err && err.stack ? err.stack : err}`);
});
// O mesmo para um erro fora de uma promessa (um timer, um evento). Uma enxurrada deles (mais
// de 20 num minuto) é sinal de estado quebrado: aí o processo sai e o container reinicia.
const crashTimes = [];
process.on('uncaughtException', (err) => {
  logEvent(`ERRO inesperado (o servidor continua rodando): ${err && err.stack ? err.stack : err}`);
  const now = Date.now();
  crashTimes.push(now);
  while (crashTimes.length && now - crashTimes[0] > 60000) crashTimes.shift();
  if (crashTimes.length > 20) { logEvent('Erros demais seguidos: reiniciando o servidor.'); process.exit(1); }
});


const app = express();
app.use(lang.middleware);
app.disable('x-powered-by');
// Antes de tudo (o painel /admin troca o X-Frame-Options por DENY). HSTS só com certificado
// de verdade (certificate é lido mais abaixo, antes do servidor abrir).
app.use(require('./security-headers').securityHeaders({ hsts: () => Boolean(certificate && !certificate.selfSigned) }));
const adminRouter = express.Router();
app.use('/admin', adminRouter);
// Arquivos que a sala e o app usam iguais (desktop/shared): gamepads, cores, estilos do mouse,
// política de vídeo e saúde da rede.
const SHARED_DIR = path.join(__dirname, '..', 'desktop', 'shared');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const PAGES_DIR = path.join(__dirname, '..', 'desktop', 'pages');
const SHARED_ROUTES = {
  '/js/gamepad-view.js': 'gamepad-view.js',
  '/js/gamepad.css': 'gamepad.css',
  '/js/gamepad-client.js': 'gamepad-client.js',
  '/js/gamepad-feedback.js': 'gamepad-feedback.js',
  '/js/gamepad.js': 'gamepad.js',
  '/js/control-wire.js': 'control-wire.js',
  '/js/input-pacing.js': 'input-pacing.js',
  '/js/experiments.js': 'experiments.js',
  '/js/visual-policy.js': 'visual-policy.js',
  '/css/visual-policy.css': 'visual-policy.css',
  '/js/network-health.js': 'network-health.js',
  '/js/video-policy.js': 'video-policy.js',
  '/js/decoder-health.js': 'native-video/decoder-health.js',
  '/js/color.js': 'color.js',
  '/js/fx.js': 'fx.js',
  '/js/fx-image.js': 'fx-image.js',
  '/css/fx.css': 'fx.css',
};
const SETTINGS_FILES = new Set(['settings.html', 'settings.js', 'settings.css', 'common.css', 'settings-web.js', 'camera-measurement.js']);
// O texto da página comprimido (gzip) para quem aceita: os mesmos arquivos das rotas abaixo e
// das pastas public e desktop/shared.
const { createStaticGzip, inside } = require('./static-gzip');
app.use(createStaticGzip({
  resolve: (url) => {
    if (Object.hasOwn(SHARED_ROUTES, url)) return path.join(SHARED_DIR, ...SHARED_ROUTES[url].split('/'));
    const settings = /^\/settings\/([^/]+)$/.exec(url);
    if (settings) return SETTINGS_FILES.has(settings[1]) ? path.join(PAGES_DIR, settings[1]) : null;
    if (url.startsWith('/shared/')) return inside(SHARED_DIR, url.slice('/shared'.length));
    return inside(PUBLIC_DIR, url === '/' ? '/index.html' : url);
  },
}));
for (const [route, file] of Object.entries(SHARED_ROUTES)) app.get(route, (_req, res) => res.sendFile(path.join(SHARED_DIR, ...file.split('/'))));
// Configurações: a mesma página do app (desktop/pages/settings.*). No navegador, a sala
// abre ela num popup por cima de tudo; settings-web.js liga ela na sala e esconde o que
// só existe no app. Ela carrega os compartilhados por ../shared/.
app.get('/settings/:file', (req, res, next) => {
  if (!SETTINGS_FILES.has(req.params.file)) return next();
  res.sendFile(path.join(PAGES_DIR, req.params.file));
});
// A hora certa (acertada pela hora pública) para a sala: datas festivas e contagens.
const publicTime = require('./public-time').createPublicTime();
app.get('/api/time', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ now: publicTime.now() });
});
app.use('/shared', express.static(SHARED_DIR));
app.use(express.static(PUBLIC_DIR));

// Fotos de perfil (PNG, JPG, WebP ou GIF animado), guardadas na memória pelo hash do
// conteúdo enquanto alguém usa: o endereço nunca muda pra mesma foto, então o navegador
// guarda em cache. Quem entra manda a foto de novo (ela fica salva no navegador).
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
const avatars = new Map(); // hash -> { buf, type, refs }

function avatarType(buf) {
  if (buf.length < 12) return null;
  if (buf.slice(0, 6).toString('latin1') === 'GIF87a' || buf.slice(0, 6).toString('latin1') === 'GIF89a') return 'image/gif';
  if (buf[0] === 0x89 && buf.slice(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

// Guarda (ou conta mais um uso) e devolve o hash.
function storeAvatar(buf, type) {
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32);
  const entry = avatars.get(hash);
  if (entry) entry.refs += 1;
  else avatars.set(hash, { buf, type, refs: 1 });
  return hash;
}

// Largura e altura (sem abrir a imagem): pras imagens do estilo, que têm limite de tamanho.
const FX_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const FX_IMAGE_MAX_SIDE = 256;
// Imagens próprias: o campo do usuário e o maior lado. A moldura segue o molde (500 x 500).
const OWN_IMAGES = { cursor: { field: 'cursorImg', side: FX_IMAGE_MAX_SIDE }, ping: { field: 'pingImg', side: FX_IMAGE_MAX_SIDE }, frame: { field: 'frameImg', side: 512 } };
function imageSize(buf, type) {
  try {
    if (type === 'image/png') return buf.length >= 24 ? [buf.readUInt32BE(16), buf.readUInt32BE(20)] : null;
    if (type === 'image/gif') return [buf.readUInt16LE(6), buf.readUInt16LE(8)];
    if (type === 'image/webp') {
      const chunk = buf.slice(12, 16).toString('latin1');
      if (chunk === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
      if (chunk === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
      if (chunk === 'VP8L') {
        const bits = buf.readUInt32LE(21);
        return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)];
      }
      return null;
    }
    if (type === 'image/jpeg') {
      let o = 2;
      while (o + 9 < buf.length) {
        if (buf[o] !== 0xff) return null;
        const marker = buf[o + 1];
        const len = buf.readUInt16BE(o + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buf.readUInt16BE(o + 7), buf.readUInt16BE(o + 5)];
        o += 2 + len;
      }
    }
  } catch {}
  return null;
}

function releaseAvatar(hash) {
  const entry = hash && avatars.get(hash);
  if (!entry) return;
  entry.refs -= 1;
  if (entry.refs <= 0) avatars.delete(hash);
}

// A foto salva no perfil de uma conta que está fora da sala (mensagens diretas): o hash é o
// mesmo de quando ela está, e os bytes são lidos do arquivo só quando alguém pede.
const savedFaces = new Map(); // conta -> { at, hash }
function savedAvatar(id) {
  const at = profiles.imageTime(id, 'avatar');
  if (!at) { savedFaces.delete(id); return null; }
  const known = savedFaces.get(id);
  if (known && known.at === at) return known.hash;
  const img = profiles.readImage(id, 'avatar');
  const hash = img && avatarType(img.buf) ? crypto.createHash('sha256').update(img.buf).digest('hex').slice(0, 32) : null;
  savedFaces.set(id, { at, hash });
  return hash;
}
function savedFace(hash) {
  for (const [id, face] of savedFaces) if (face.hash === hash && savedAvatar(id) === hash) return profiles.readImage(id, 'avatar');
  return null;
}
app.get('/avatar/:hash', (req, res) => {
  const entry = avatars.get(req.params.hash) || savedFace(req.params.hash);
  if (!entry) {
    res.status(404).end();
    return;
  }
  res.set({ 'Content-Type': entry.type, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
  res.send(entry.buf);
});

app.get('/version', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ version: VERSION });
});

// Quando a conexão direta entre dois navegadores não sai (NAT, firewall, ou o
// navegador escondendo o próprio IP), a mídia precisa passar por um TURN. A imagem
// Docker traz um (coturn) atendendo na mesma porta do site; fora dela dá pra usar
// um próprio via TURN_URLS/TURN_USERNAME/TURN_CREDENTIAL. Sem nenhum dos dois, fica
// o TURN público de testes (OpenRelay).
function buildIceServers(req) {
  const servers = [{ urls: 'stun:stun.l.google.com:19302' }];
  if (LOCAL_TURN_SECRET) servers.push(localTurnServer(req));
  const defaultTurn = LOCAL_TURN_SECRET
    ? ''
    : 'turn:openrelay.metered.ca:80,turn:openrelay.metered.ca:443,turn:openrelay.metered.ca:443?transport=tcp';
  const turnUrls = (process.env.TURN_URLS || defaultTurn)
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  if (turnUrls.length > 0) {
    servers.push({
      urls: turnUrls,
      username: process.env.TURN_USERNAME || 'openrelayproject',
      credential: process.env.TURN_CREDENTIAL || 'openrelayproject',
    });
  }
  return servers;
}

// Credenciais temporárias no formato "TURN REST API" do coturn (--use-auth-secret):
// usuário = validade Unix + identificador aleatório, senha = HMAC-SHA1(segredo, usuário).
function turnCredentials() {
  return turnIssuer.issue();
}

const splitHostPort = (value) => {
  const match = /^(.*):(\d+)$/.exec(value || '');
  return match ? { hostname: match[1], port: match[2] } : { hostname: value || '', port: null };
};

// Atrás de um proxy reverso o pedido chega com X-Forwarded-For (e o endereço original
// em X-Forwarded-Host), e a porta do endereço é a do proxy, não a deste servidor.
const viaProxy = (req) => Boolean(req.get('x-forwarded-for') || req.get('x-forwarded-host'));

// O TURN fica no mesmo host que abriu a página: por TCP na mesma porta do site e por
// UDP na porta UDP publicada (por padrão o mesmo número, ex.: 3000/udp).
function turnAddress(req) {
  const host = splitHostPort(req.get('host'));
  const forwarded = req.get('x-forwarded-host');
  // O proxy pode trocar o Host pelo endereço interno; o nome que o navegador usou vem
  // no X-Forwarded-Host.
  const { hostname } = forwarded ? splitHostPort(forwarded.split(',')[0].trim()) : host;
  const port = PUBLIC_PORT || host.port || String(req.secure ? 443 : 80);
  return { hostname, tcpPort: port, udpPort: process.env.TURN_UDP_PORT || port };
}

// Aberto por proxy sem PUBLIC_PORT: o TURN vai pra uma porta que provavelmente é a do
// proxy, que não repassa TURN. Avisa na página e no log (uma vez).
let proxyWarned = false;
function proxyWithoutPublicPort(req) {
  if (!LOCAL_TURN_SECRET || PUBLIC_PORT || !viaProxy(req)) return null;
  const { tcpPort } = turnAddress(req);
  if (!proxyWarned) {
    proxyWarned = true;
    console.log(`AVISO: a página foi aberta por um proxy reverso, e o TURN não passa por ele (está indo pra porta ${tcpPort}).`);
    console.log('  Defina a variável PUBLIC_PORT com a porta em que este app está publicado no servidor (veja o README).');
  }
  return { port: tcpPort };
}

function localTurnServer(req) {
  const { hostname, tcpPort, udpPort } = turnAddress(req);
  return {
    urls: [`turn:${hostname}:${udpPort}?transport=udp`, `turn:${hostname}:${tcpPort}?transport=tcp`],
    ...turnCredentials(),
  };
}

// Formato do cabeçalho Link de ICE server do WHIP, que o OBS lê.
function turnLink(req) {
  const { hostname, udpPort } = turnAddress(req);
  const { username, credential } = turnCredentials();
  return `<turn:${hostname}:${udpPort}?transport=udp>; rel="ice-server"; username="${username}"; credential="${credential}"`;
}

function limitCredentialRequests(req, res, next) {
  res.set('Cache-Control', 'no-store');
  // Não confiar em X-Forwarded-For fornecido pelo cliente; proxies compartilham cota.
  // A identidade vem da sessão validada, nunca de ID/nick/header declarado pelo cliente.
  // OBS sem cookie usa uma cota compartilhada da credencial de publicação válida.
  const publicationPath = req.params.publisherId ? 'pub_' + req.params.publisherId : req.params.pathId;
  const identity = obsPublishers.identity(publicationPath, req.get('authorization'))
    || (req.method !== 'GET' && obsAuth.enabled && obsAuth.accepts(req.get('authorization'))
      ? obsCredentialIdentity : null);
  const result = credentialLimiter.consume(addressKey(req.socket.remoteAddress), identity);
  if (!result.allowed) return res.status(429).set('Retry-After', String(result.retryAfter)).json({ error: __('Muitas consultas de conexão. Tente novamente em instantes.') });
  next();
}
// Com contas, as credenciais do TURN só para quem tem sessão (a sala manda o token) ou para a
// publicação do app (credencial individual). ICE_REQUIRE_LOGIN=1 liga: o app até a 4.18.0 não
// manda nada, então só depois que todos estiverem na versão nova.
const ICE_REQUIRE_LOGIN = process.env.ICE_REQUIRE_LOGIN === '1';
function iceAllowed(req) {
  if (!accounts || !ICE_REQUIRE_LOGIN) return true;
  const account = accounts.resume(bearer(req));
  if (account && !account.root) return true;
  const publication = req.get('x-wss-publication');
  return typeof publication === 'string' && obsPublishers.accepts(publication, req.get('authorization'));
}
const requireIceLogin = (req, res, next) => (iceAllowed(req) ? next()
  : res.status(401).set('Cache-Control', 'no-store').json({ error: __('Entre com a sua conta.') }));
app.get('/ice-servers', requireIceLogin, limitCredentialRequests, (req, res) => {
  const servers = buildIceServers(req);
  // Não guardar uma escolha coletiva após entrada/saída ou expiração de amostras.
  const cacheSeconds = relayCandidates(servers).length > 1 ? 0 : turnIssuer?.cacheSeconds || 300;
  res.set({ 'Cache-Control': 'no-store', 'X-ICE-Cache-Seconds': String(cacheSeconds) })
    .json(relaySelection.select(servers, users.keys()));
});

// HTTPS via certificado do Tailscale (`tailscale cert`): necessário em redes
// mais restritivas onde o navegador do visualizador só faz WebRTC em contexto
// seguro. Defina TLS_CERT/TLS_KEY apontando pros arquivos .crt/.key gerados.
const TLS_CERT = process.env.TLS_CERT;
const TLS_KEY = process.env.TLS_KEY;
const useHttps = TLS_CERT && TLS_KEY && fs.existsSync(TLS_CERT) && fs.existsSync(TLS_KEY);

// Dados do certificado em uso: o nome vai pro log de início e a validade pra página,
// que avisa quando estiver perto de vencer (log quase ninguém olha).
function loadCertificate() {
  if (!useHttps) return null;
  try {
    const cert = new crypto.X509Certificate(fs.readFileSync(TLS_CERT));
    const names = (cert.subjectAltName || '')
      .split(', ')
      .filter((entry) => entry.startsWith('DNS:'))
      .map((entry) => entry.slice(4))
      .filter((name) => name !== 'localhost' && !name.startsWith('*'));
    return { names, expiresAt: new Date(cert.validTo).toISOString(), selfSigned: cert.issuer === cert.subject };
  } catch {
    return null;
  }
}

const certificate = loadCertificate();

app.get('/status', (req, res) => {
  res.set('Cache-Control', 'no-store').json({
    version: VERSION,
    certificate: certificate && !certificate.selfSigned
      ? { names: certificate.names, expiresAt: certificate.expiresAt }
      : null,
    obs: obsOn(),
    obsAuthRequired: obsAuth.enabled && !accounts,
    replay: replay.enabled,
    proxy: proxyWithoutPublicPort(req),
    accounts: ACCOUNTS_ON,
    // Alguém vê os dados de diagnóstico (o painel /admin está ligado): a sala pergunta,
    // na primeira vez, se a pessoa quer compartilhar.
    adminPanel: Boolean(accounts) || Boolean(process.env.ADMIN_PASSWORD),
    ...publicSettings(),
  });
});

const webServer = useHttps
  ? https.createServer({ cert: fs.readFileSync(TLS_CERT), key: fs.readFileSync(TLS_KEY) }, app)
  : http.createServer(app);
// As imagens vão por HTTP (/asset-upload); pelo socket, o maior pedaço é o da galeria (1 MB
// de clipe por vez). 3 MB cobre isso e não deixa quem nem entrou na sala mandar 8 MB por
// mensagem. As conexões também têm limite por endereço e no total.
const io = new Server(webServer, { maxHttpBufferSize: 3e6 });
const envInt = (name, fallback) => (process.env[name] === undefined || process.env[name] === '' ? fallback : Number(process.env[name]));
const connectionLimit = require('./socket-limits').createConnectionLimit({
  perAddress: envInt('SOCKET_MAX_PER_ADDRESS', 32), total: envInt('SOCKET_MAX_TOTAL', 2048) });

// Uma porta só pra tudo, pra não precisar publicar outra no Docker/CasaOS: conexões
// que começam com uma mensagem STUN/TURN (magic cookie nos bytes 4-7) vão pro TURN
// local; o resto (TLS ou HTTP) é o site.
const STUN_MAGIC_COOKIE = 0x2112a442;

function isStunMessage(chunk) {
  return chunk.length >= 8 && chunk.readUInt32BE(4) === STUN_MAGIC_COOKIE;
}

function proxyToTurn(socket) {
  const upstream = net.connect(LOCAL_TURN_PORT, '127.0.0.1');
  // Sem o Nagle nos dois lados: o TURN por TCP manda muitos pacotes pequenos de vídeo, e
  // segurar cada um esperando juntar mais derrubava a banda (uns 20 Mbps) e criava picos de
  // atraso. O coturn já faz o mesmo nos dele.
  socket.setNoDelay(true);
  upstream.setNoDelay(true);
  const close = () => {
    socket.destroy();
    upstream.destroy();
  };
  upstream.on('error', close).on('close', close);
  socket.on('close', close);
  socket.pipe(upstream).pipe(socket);
}

const server = net.createServer((socket) => {
  socket.on('error', () => socket.destroy());
  socket.setTimeout(30000, () => socket.destroy());
  socket.once('data', (chunk) => {
    socket.setTimeout(0);
    socket.pause();
    socket.unshift(chunk);
    if (LOCAL_TURN_SECRET && isStunMessage(chunk)) proxyToTurn(socket);
    else webServer.emit('connection', socket);
    process.nextTick(() => socket.resume());
  });
});

function checkLocalTurn(attempt = 1) {
  const probe = net.connect(LOCAL_TURN_PORT, '127.0.0.1');
  probe.once('connect', () => {
    probe.destroy();
    console.log(`TURN embutido ativo na porta ${DISPLAY_PORT} (TCP e UDP): usado quando a conexão direta falha.`);
  });
  probe.once('error', () => {
    if (attempt < 10) setTimeout(() => checkLocalTurn(attempt + 1), 1000);
    else console.log('AVISO: o TURN embutido (coturn) não respondeu; conexões que dependem dele vão falhar.');
  });
}

const MAX_NAME_LENGTH = 24;

const users = new Map(); // socket.id -> { id, name, sharing, clientId, room }

// ---------- salas ----------
// Cada pessoa está numa sala (user.room): a lista, as transmissões, a voz, o chat e as
// marcações vão só pra quem está na mesma sala. As fixas vêm da administração; as
// temporárias, qualquer um cria, e somem quando a última pessoa sai.
const { createRooms } = require('./rooms');
const roomKey = (id) => `room:${id}`;
const MEMBERS = 'members'; // todo mundo que entrou numa sala (recebe a lista das salas)
const toRoom = (id) => io.to(roomKey(id));
const rooms = createRooms({
  file: process.env.ROOMS_FILE || path.join(DATA_DIR, 'rooms.json'),
  members: (id) => { let n = 0; for (const u of users.values()) if (u.room === id) n += 1; return n; },
  onChange: (info) => roomsUpdated(info),
});
const usersIn = (room) => [...users.values()].filter((u) => u.room === room);

function cleanName(raw) {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) : '';
}

function uniqueName(name) {
  const taken = new Set([...users.values()].map((u) => u.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let i = 2; ; i += 1) {
    const candidate = `${name} (${i})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

// since: quando a transmissão começou (hora do servidor), pro tempo ao vivo nos quadros.
// voice: quem está no chat de voz, com o microfone/fone ligado ou não.
// color/hue/avatar/style: a cor, a foto e o estilo do mouse e das marcações que a pessoa
// escolheu. color é a cor exata (#rrggbb); hue, o tom dela (o app de antes da cor livre
// só entende o tom).
// cursorImg/pingImg/frameImg: as imagens próprias da setinha, do ping e da moldura (no mesmo
// lugar das fotos).
const profileLook = require('../desktop/shared/profile-look');
const publicUser = ({ id, name, sharing, kind, stream, ownerId, source, title, since, startedAt, voice, hue, color, avatar, style, look, cursorImg, pingImg, frameImg, bot, nowPlaying, playing, gallery, silenced }) => {
  const user = kind ? { id, name, sharing, kind, stream } : { id, name, sharing };
  if (kind === 'obs') user.ownerId = ownerId || null;
  // Publicação pelo repasse do app: captura nativa (app), jogo ou câmera, no lugar de "OBS".
  if (kind === 'obs' && ['app', 'game', 'camera'].includes(source)) user.source = source;
  // O que vai na captura do app (o jogo, o programa ou a tela): a sala não mostra, é o nome
  // dos clipes.
  if (kind === 'obs' && title && ['app', 'game'].includes(source)) user.title = title;
  if (bot) user.bot = true;
  if (nowPlaying) user.nowPlaying = nowPlaying;
  if (playing) user.playing = playing;
  if (gallery) user.gallery = true; // tem Galeria (o app com a pasta dos clipes ou dos prints)
  if (sharing) user.since = since || startedAt || null;
  // Silenciado pela administração: na lista, sempre com o microfone desligado (o estado dele fica
  // guardado como é, e volta sozinho ao liberar; um bot não manda o dele de novo).
  if (voice) user.voice = silenced ? { ...voice, muted: true } : voice;
  if (silenced) user.silenced = true; // o microfone, pela administração: a sala não toca a voz dela
  if (Number.isInteger(hue)) user.hue = hue;
  if (color) user.color = color;
  if (avatar) user.avatar = `/avatar/${avatar}`;
  if (style) user.style = style;
  if (look) user.look = look;
  if (cursorImg) user.cursorImg = `/avatar/${cursorImg}`;
  if (pingImg) user.pingImg = `/avatar/${pingImg}`;
  if (frameImg) user.frameImg = `/avatar/${frameImg}`;
  return user;
};

const relayLabel = (stream) => ({ app: 'App', game: 'Jogo', camera: 'Câmera' })[stream.source] || 'OBS'; // só no log, i18n-ok

// O perfil salvo da conta (cor, estilos, foto e imagens próprias) na pessoa que entrou.
const profileFields = (user) => ({ hue: Number.isInteger(user.hue) ? user.hue : null, color: user.color || null, style: user.style || null, look: user.look || null });
function applySavedProfile(user, accountId, saved) {
  const hue = cleanHue(saved.hue);
  if (hue === null) delete user.hue; else user.hue = hue;
  const color = cleanColor(saved.color);
  if (color) user.color = color; else delete user.color;
  const style = cleanStyle(saved.style);
  if (style) user.style = style; else delete user.style;
  user.look = profileLook.normalize(saved.look);
  for (const kind of PROFILE_IMAGE_KINDS) {
    const img = profiles.readImage(accountId, kind);
    if (!img || !avatarType(img.buf)) continue;
    const hash = storeAvatar(img.buf, img.type);
    if (kind === 'avatar') user.avatar = hash;
    else user[OWN_IMAGES[kind].field] = hash;
  }
}
const cleanHue = (raw) => (Number.isInteger(raw) && raw >= 0 && raw < 360 ? raw : null);
const cleanColor = (raw) => (typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : null);

// Estilo do mouse e das marcações (setinha, efeito, rastro, clique, ping, pincel...). O
// que cada valor quer dizer fica com a página (public/js/fx.js, que ignora o que não
// conhece); aqui só confere o formato: chaves conhecidas, textos curtos.
const STYLE_KEYS = ['skin', 'size', 'aura', 'voice', 'trail', 'click', 'ping', 'emoji', 'pingSound', 'brush', 'width', 'outline', 'pingAnim', 'pingRing'];
// O lugar da imagem do ping em volta do ponto (px e graus).
const STYLE_NUMBERS = { pingX: [-150, 150], pingY: [-150, 150], pingSize: [16, 160], pingRot: [-180, 180] };
function cleanStyle(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  for (const key of STYLE_KEYS) {
    if (typeof raw[key] === 'string' && /^[a-z0-9-]{1,16}$/i.test(raw[key])) out[key] = raw[key];
  }
  // A ponta da setinha com imagem própria, em % da imagem.
  for (const key of ['hx', 'hy']) {
    if (Number.isInteger(raw[key]) && raw[key] >= 0 && raw[key] <= 100) out[key] = raw[key];
  }
  for (const [key, [min, max]] of Object.entries(STYLE_NUMBERS)) {
    if (Number.isInteger(raw[key]) && raw[key] >= min && raw[key] <= max) out[key] = raw[key];
  }
  return Object.keys(out).length ? out : null;
}

// noClip: a pessoa não quer a voz dela nos clipes dos outros.
const voiceState = (raw) => ({ muted: Boolean(raw && raw.muted), deafened: Boolean(raw && raw.deafened), ...(raw && raw.noClip === true ? { noClip: true } : {}) });

// ---------- chat, reações e "apontar" ----------

// Quantas mensagens o chat guarda: o dono escolhe no painel (padrão 100).
const chatLimit = () => roomConfig.get().chatHistory;
const CHAT_MAX_LENGTH = 500;
const CHAT_IMAGES_MAX = 10; // imagens numa mensagem só (o mosaico)
const CHAT_FILES_MAX = 10; // arquivos numa mensagem só
// O que uma mensagem sem texto mostra (no "respondendo a"): a imagem, as imagens, o cartão ou
// os arquivos.
const mediaOf = (m) => (m.images?.length > 1 ? { kind: 'images', count: m.images.length } : m.image ? { kind: 'image' } : m.share ? { kind: m.share.kind === 'clip' ? 'clip' : 'print' }
  : m.files?.length > 1 ? { kind: 'files', count: m.files.length } : m.files?.length ? { kind: 'file', name: m.files[0].name } : null);
const MEDIA_KINDS = ['images', 'image', 'clip', 'print', 'files', 'file'];
// O texto pronto, para bots e apps de antes dos idiomas; a sala usa o media, na língua dela.
const mediaLabel = (m) => { const media = mediaOf(m); return media ? { images: `${media.count} imagens`, image: 'Imagem', clip: 'Clipe', print: 'Print', files: `${media.count} arquivos`, file: media.name }[media.kind] : ''; }; // i18n-ok
const chats = new Map(); // sala -> mensagens (as das fixas ficam no arquivo)
const chatOf = (room) => {
  let list = chats.get(room);
  if (!list) chats.set(room, list = []);
  return list;
};
// Canais de texto: as últimas mensagens ficam aqui (e no chat.json); as mais antigas vão para
// o histórico em arquivo, que guarda tudo. CHAT_ARCHIVE_DIR põe esse histórico em outro disco.
const TEXT_WINDOW = 100;
const TEXT_PAGE = 50; // "carregar mais": quantas de cada vez
const chatArchive = require('./chat-archive').createChatArchive({ dir: process.env.CHAT_ARCHIVE_DIR || path.join(DATA_DIR, 'chat-archive') });
// Imagens do chat (coladas ou arrastadas): em arquivo, pelo hash; saem quando nenhuma mensagem
// usa mais.
const { quotaFromEnv } = require('./disk-quota');
// Os endereços que as mensagens guardadas usam (as da memória e as do histórico em arquivo).
const chatUploads = () => [...chats.values()].flatMap((list) => list.flatMap((m) => [m.image?.url, ...(m.images || []).map((i) => i?.url), m.share?.thumb?.url, ...(m.files || []).map((f) => f?.url)])).filter(Boolean).concat(chatArchive.images());
const chatImages = require('./chat-images').createChatImages({
  dir: path.join(DATA_DIR, 'chat-images'),
  maxBytes: quotaFromEnv('CHAT_IMAGES_MAX_MB', 2048),
  imageInfo: (buf) => { const type = avatarType(buf); const size = type && imageSize(buf, type); return size ? { type, width: size[0], height: size[1] } : null; },
  inUse: chatUploads,
});
// Os outros arquivos (vídeo curto, PDF, zip...), com o limite do painel e um teto da pasta.
const chatFiles = require('./chat-files').createChatFiles({
  dir: path.join(DATA_DIR, 'chat-files'),
  limitBytes: () => roomConfig.get().fileLimitMb * 1024 * 1024,
  maxBytes: quotaFromEnv('CHAT_FILES_MAX_MB', 4096),
  inUse: chatUploads,
});
// Id da mensagem: cresce sempre, inclusive depois de o servidor reiniciar (é a hora em
// ms), pra quem estava na sala saber o que ainda não leu.
let lastChatId = 0;
// Quem escreveu cada mensagem (a conta, o bot ou o nick): só o autor edita. Fica só aqui
// no servidor (e no arquivo), fora do que vai pra sala.
const chatAuthors = new WeakMap();
const authorOf = (user) => (user.account ? `a:${user.account}` : user.botId ? `b:${user.botId}` : `n:${user.name.toLowerCase()}`);
const CHAT_REACTIONS_MAX = 20; // emojis diferentes por mensagem
const findChat = (room, id) => (Number.isFinite(id) ? chatOf(room).find((m) => m.id === id) : null) || null;
// Canais de texto e conversas diretas guardam tudo; as salas de voz, só as últimas.
const keepsAll = (room) => rooms.isText(room) || isDirect(room);
// Uma mensagem de canal de texto que já foi para o histórico em arquivo (com o autor).
const findArchived = (room, id) => (keepsAll(room) && Number.isFinite(id) ? chatArchive.get(room, id) : Promise.resolve(null));
const withAuthor = (m) => ({ ...m, author: chatAuthors.get(m) });
const forClient = ({ author, ...m }) => m;
// Guarda a mensagem nova: nas salas de voz, até o limite do painel; nos canais de texto e nas
// conversas diretas, as últimas aqui e o resto no arquivo.
function keepChat(room, message) {
  const history = chatOf(room);
  if (keepsAll(room)) {
    history.push(message);
    if (history.length > TEXT_WINDOW) chatArchive.append(room, history.splice(0, history.length - TEXT_WINDOW).map(withAuthor));
    return;
  }
  if (chatLimit()) history.push(message);
  while (history.length > chatLimit()) history.shift();
}
// Uma página do canal de texto: até `limit` antes de `before` (sem before: as últimas).
async function textPage(room, before, limit = TEXT_PAGE) {
  const recent = chatOf(room).filter((m) => before == null || m.id < before);
  let messages = recent.slice(-limit);
  let more = recent.length > messages.length;
  if (!more && keepsAll(room)) {
    const older = await chatArchive.page(room, messages.length ? messages[0].id : (before ?? Infinity), limit - messages.length);
    messages = [...older.messages.map(forClient), ...messages];
    more = older.more;
  }
  return { messages, more };
}
// A página depois de `after` (de volta para as mais novas, saindo de uma busca).
async function newerPage(room, after, limit = TEXT_PAGE) {
  const older = keepsAll(room) ? await chatArchive.after(room, after, limit) : { messages: [], more: false };
  const messages = older.messages.map(forClient);
  if (older.more) return { messages, more: true };
  const recent = chatOf(room).filter((m) => m.id > after);
  messages.push(...recent.slice(0, limit - messages.length));
  return { messages, more: messages.length > 0 && messages[messages.length - 1].id < (recent.at(-1)?.id || 0) };
}
// A página em volta de uma mensagem (abrir um resultado da busca): { messages, more, newer }.
async function pageAround(room, id) {
  const before = await textPage(room, id, TEXT_PAGE / 2);
  const rest = await newerPage(room, id - 1, TEXT_PAGE / 2 + 1);
  return { messages: [...before.messages, ...rest.messages], more: before.more, newer: rest.more };
}
// O trecho da mensagem respondida que aparece em cima da resposta.
const replyExcerpt = (text) => text.replace(/\s+/g, ' ').trim().slice(0, 140);
// Reação: um emoji só (com tom de pele, bandeira, sequência com ZWJ...).
const cleanEmoji = require('../desktop/shared/emoji').clean;
// O que vem do arquivo: resposta, reações e edição, só se estiverem certos.
function cleanStoredExtras(m, message) {
  const reply = m.replyTo;
  if (reply && Number.isFinite(reply.id) && cleanName(reply.name)) {
    message.replyTo = { id: reply.id, name: cleanName(reply.name), text: replyExcerpt(cleanChatText(reply.text)) };
    if (MEDIA_KINDS.includes(reply.media?.kind)) message.replyTo.media = { kind: reply.media.kind, ...(Number.isInteger(reply.media.count) ? { count: reply.media.count } : {}), ...(typeof reply.media.name === 'string' ? { name: reply.media.name.slice(0, 120) } : {}) };
    if (reply.deleted === true) message.replyTo.deleted = true;
  }
  if (Number.isFinite(m.edited)) message.edited = m.edited;
  const command = m.command && typeof m.command === 'object' && typeof m.command.name === 'string' ? m.command.name.toLowerCase() : '';
  if (/^\S{1,32}$/.test(command)) {
    message.command = { name: command };
    if (cleanName(m.command.bot)) message.command.bot = cleanName(m.command.bot);
  }
  if (Array.isArray(m.reactions)) {
    const reactions = [];
    for (const r of m.reactions.slice(0, CHAT_REACTIONS_MAX)) {
      const emoji = cleanEmoji(r && r.emoji);
      const names = [...new Set((Array.isArray(r && r.names) ? r.names : []).map(cleanName).filter(Boolean))].slice(0, 200);
      if (emoji && names.length && !reactions.some((x) => x.emoji === emoji)) reactions.push({ emoji, names });
    }
    if (reactions.length) message.reactions = reactions;
  }
}

// O mouse de cada um pelo app. Numa conversa direta, só as duas pessoas dela.
const here = require('./here').createHere({ users, send: (id, data) => (data.gone ? io.to(id) : io.to(id).volatile).emit('here', data),
  allowed: (user, at) => { const talk = /^chat\/(d_[a-f0-9]+)$/.exec(at)?.[1]; return !talk || Boolean(direct && user.account && direct.includes(talk, user.account)); } });

// As datas festivas: o mesmo mundo para quem está na mesma sala.
const fest = require('./fest').createFest({ send: (id, data) => io.to(id).emit('fest', data), now: publicTime.now });

// Limite por pessoa: no máximo `max` eventos de um tipo a cada `windowMs`.
function allow(socket, kind, max, windowMs) {
  const now = Date.now();
  const times = socket.data[kind] || (socket.data[kind] = []);
  while (times.length && now - times[0] > windowMs) times.shift();
  if (times.length >= max) return false;
  times.push(now);
  return true;
}

function cleanChatText(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, CHAT_MAX_LENGTH);
}

// O histórico vai pra um arquivo (na imagem Docker, na pasta de dados), pra continuar
// lá depois de reiniciar ou atualizar o app.
const CHAT_FILE = process.env.CHAT_FILE || null;
const chatStore = require('./snapshot-store').createSnapshotStore({
  file: CHAT_FILE,
  snapshot: () => ({ v: 2, rooms: Object.fromEntries([...rooms.fixed().map((r) => r.id), ...(direct?.ids() || [])].map((id) => [id, (chats.get(id) || []).map(withAuthor)]).filter(([, list]) => list.length)) }),
  onError: err => console.log(`AVISO: não deu pra salvar o histórico do chat (${err.message}).`),
});

function loadChatHistory() {
  if (!CHAT_FILE) return;
  try {
    const saved = JSON.parse(fs.readFileSync(CHAT_FILE, 'utf8'));
    // Antes das salas o arquivo era uma lista só: vira o chat da primeira sala.
    const byRoom = Array.isArray(saved) ? { [rooms.DEFAULT_ID]: saved } : saved && saved.rooms && typeof saved.rooms === 'object' ? saved.rooms : {};
    for (const [room, list] of Object.entries(byRoom)) {
      if (!(rooms.has(room) || direct?.has(room)) || !Array.isArray(list)) continue;
      const textRoom = keepsAll(room);
      for (const m of textRoom ? list : chatLimit() ? list.slice(-chatLimit()) : []) {
        if (!m || !Number.isFinite(m.id) || !Number.isFinite(m.at)) continue;
        if (textRoom && m.id <= chatArchive.lastId(room)) continue; // já foi para o arquivo
        const name = cleanName(m.name);
        const text = cleanChatText(m.text);
        const image = m.image ? chatImages.clean(m.image) : null;
        // Várias imagens numa mensagem (o mosaico): as que ainda estão guardadas.
        const images = image && Array.isArray(m.images) ? m.images.slice(0, CHAT_IMAGES_MAX).map((i) => chatImages.clean(i)).filter(Boolean) : [];
        const share = m.share ? cleanShare(m.share) : null; // o cartão da Galeria
        const files = Array.isArray(m.files) ? m.files.slice(0, CHAT_FILES_MAX).map((f) => chatFiles.clean(f)).filter(Boolean) : [];
        if (!name || (!text && !image && !share && !files.length)) continue;
        const message = { id: m.id, name, text, at: m.at };
        if (image) message.image = images[0] || image;
        if (images.length > 1) message.images = images;
        if (share) message.share = share;
        if (files.length) message.files = files;
        for (const key of ['hue', 'color', 'bot']) if (m[key] !== undefined) message[key] = m[key];
        if (!Number.isInteger(message.hue)) delete message.hue;
        if (!/^#[0-9a-f]{6}$/i.test(message.color || '')) delete message.color;
        if (message.bot !== true) delete message.bot;
        cleanStoredExtras(m, message);
        chatAuthors.set(message, typeof m.author === 'string' && m.author.length <= 80 ? m.author : `n:${name.toLowerCase()}`);
        chatOf(room).push(message);
        lastChatId = Math.max(lastChatId, m.id);
      }
      const kept = chatOf(room);
      if (textRoom && kept.length > TEXT_WINDOW) chatArchive.append(room, kept.splice(0, kept.length - TEXT_WINDOW).map(withAuthor));
    }
  } catch (err) {
    if (err.code !== 'ENOENT') console.log(`AVISO: não deu pra ler o histórico do chat (${err.message}).`);
  }
}

// Painel: "Apagar o histórico do chat" (pra todo mundo, na hora): de uma sala ou de todas.
// As conversas diretas são das duas pessoas: não entram.
function clearChat(room = null) {
  for (const [id, list] of chats) {
    if (isDirect(id) || (room && id !== room)) continue;
    list.length = 0;
    emitChat(id, 'chat:cleared', {});
  }
  for (const r of rooms.fixed()) {
    if (r.kind !== 'text' || (room && r.id !== room)) continue;
    void chatArchive.clear(r.id);
    if (!chats.has(r.id)) emitChat(r.id, 'chat:cleared', {});
  }
  chatStore.changed();
  void chatStore.flush();
}

loadChatHistory();

// Parar o container (ou Ctrl+C) salva o que ainda não foi pro arquivo.
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    obs?.close();
    obsPublishers.close();
    server.close();
    io.disconnectSockets(true);
    scenes.flush();
    await chatArchive.flush().catch(() => {});
    const saved = (await Promise.all([chatStore.close(), diagnostics.close(), monitor.close(), youtubeSaved.close(), direct ? direct.close() : true])).every(Boolean);
    process.exit(saved ? 0 : 1);
  });
}

// Transmissões do OBS aparecem na sala como participantes que já entram transmitindo.
const obs = MEDIAMTX_WEBRTC_URL && MEDIAMTX_API_URL && LOCAL_TURN_SECRET
  ? setupObs({
    app,
    webrtcUrl: MEDIAMTX_WEBRTC_URL,
    apiUrl: MEDIAMTX_API_URL,
    apiAuth: process.env.MEDIAMTX_API_AUTH,
    cleanName,
    turnLink,
    // Cada POST de publicação gera credenciais TURN (no cabeçalho Link): a mesma cota do /ice-servers.
    credentialLimit: limitCredentialRequests,
    authorizePublish,
    authorizeView,
    // Com contas, o Bearer do endereço antigo (/obs/<nick>) é a chave da conta
    // (authorizePublish); sem contas, o OBS_PUBLISH_TOKEN, se houver.
    // O endereço antigo (/obs/<nick>): com contas, a chave da conta (conferida depois); sem
    // contas, o OBS_PUBLISH_TOKEN. Sem nenhum dos dois, fechado: qualquer um na internet
    // publicava com o nick que quisesse. OBS_OPEN_PUBLISH=1 deixa aberto (só na rede local).
    publicationAuth: accounts ? (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }
      : obsAuth.enabled ? obsAuth.middleware
      : process.env.OBS_OPEN_PUBLISH === '1' ? (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }
      : (_req, res) => res.status(403).set('Cache-Control', 'no-store').type('text/plain')
        .send('Use o endereço e o token de Configurações > Conexão e testes.'),
    // Quem entra sem a página da sala (bots, players) não pede: dois avisos, com a conexão já de pé.
    onViewer: (path) => { for (const wait of [700, 2500]) setTimeout(() => askKeyframe(path), wait).unref(); },
    publicationInfo: (path, nick) => (path.startsWith('pub_') ? obsPublishers.info(path)
      : path.startsWith('bot_') ? botStreamInfo(path.slice(4)) : accountObsOwner(nick)),
    botAuth(req, res, next) {
      res.set('Cache-Control', 'no-store');
      const token = /^Bearer (\S+)$/.exec(req.get('authorization') || '')?.[1];
      const bot = token && bots.verify(token);
      if (!bot) return res.status(401).set('WWW-Authenticate', 'Bearer realm="bot"').json({ error: __('Token de bot inválido.') });
      if (req.params.pathId && !req.params.pathId.endsWith(`_${bot.id}`)) return res.status(403).json({ error: __('Sessão de outro bot.') });
      req.bot = bot;
      next();
    },
    onBotVoice(botId, live) {
      if (live) botVoices.add(botId); else botVoices.delete(botId);
      const user = botUser(botId);
      if (!user) return;
      user.voice = live ? botVoiceState(botId) : null;
      logEvent(`Bot ${user.name} ${live ? 'entrou na' : 'saiu da'} voz`);
      toRoom(user.room).emit('user:updated', publicUser(user));
      roomsChanged();
    },
    publisherAuth(req, res, next) {
      res.set('Cache-Control', 'no-store');
      const path = req.params.publisherId ? 'pub_' + req.params.publisherId : req.params.pathId;
      if (obsPublishers.accepts(path, req.get('authorization'))) {
        const info = req.method === 'POST' ? obsPublishers.info(path) : null;
        const refused = info && obsRefusal(users.get(info.ownerId));
        if (refused) return res.status(refused.status).type('text/plain').send(refused.error);
        return next();
      }
      res.status(401).set('WWW-Authenticate', 'Bearer realm="obs"').json({ error: __('Credencial individual OBS ausente ou encerrada.') });
    },
    onStreamUpdated(stream) {
      revokeControlFor(stream.id);
      placeStream(stream);
    },
    onStreamsChanged(added, removed) {
      for (const stream of added) {
        logEvent(`${relayLabel(stream)}: ${stream.name} começou a transmitir`);
        placeStream(stream);
      }
      for (const stream of removed) {
        revokeControlFor(stream.id);
        logEvent(`${relayLabel(stream)}: ${stream.name} parou de transmitir (ficou no ar ${formatDuration(Date.now() - stream.startedAt)})`);
        unplaceStream(stream);
      }
    },
  })
  : null;

// Quadro-chave só quando alguém precisa: ele leva a imagem inteira, e um atrás do outro faz a
// qualidade cair por um instante a cada vez. O servidor avisa a sala de quem transmite, que pede ao
// app (obs-local.js): alguém entrou, perdeu um pedaço do vídeo, ou o replay está gravando (o clipe
// começa no quadro-chave anterior).
const KEY_REPLAY_MS = 10000;
const keyAsked = new Map(); // publicação -> quando pediu
function askKeyframe(path) {
  const owner = typeof path === 'string' && path.startsWith('pub_') ? obsPublishers.info(path)?.ownerId : null;
  const target = owner && io.sockets.sockets.get(owner);
  const now = Date.now();
  if (!target || now - (keyAsked.get(path) || 0) < 500) return;
  if (keyAsked.size > 500) keyAsked.clear();
  keyAsked.set(path, now);
  target.emit('obs:keyframe', { path });
}
setInterval(() => { for (const path of replay.recording) askKeyframe(path); }, KEY_REPLAY_MS).unref();
// Replay pelo servidor: grava o original das transmissões em que alguém ligou o replay.
const replay = require('./replay').createReplay({
  apiUrl: obs ? MEDIAMTX_API_URL : null, apiAuth: process.env.MEDIAMTX_API_AUTH, playbackUrl: obs ? MEDIAMTX_PLAYBACK_URL : null,
  streamPath: (id) => (obs ? obs.list().find((stream) => stream.id === id)?.stream || null : null),
  canSee: (socket, id) => { const me = users.get(socket.id); return Boolean(me) && streamRooms.get(id) === me.room; },
  log: (text) => logEvent(text),
});
replay.reset();
app.get('/replay/:token', (req, res) => { replay.serve(req, res).catch(() => { if (!res.headersSent) res.status(502).end(); else res.destroy(); }); });

// A transmissão de um bot: com o nome dele e, se estiver na sala, dele (a etiqueta BOT).
function botStreamInfo(id) {
  const bot = bots.get(id);
  if (!bot) return null;
  const user = botUser(id);
  return { name: user ? user.name : bot.name, ownerId: user ? user.id : null, bot: true };
}

// ---------- transmissões do OBS/app nas salas ----------
// A transmissão aparece na sala de quem é dona. Sem dona (a pessoa caiu e ainda pode
// voltar), fica onde estava; sem dona desde o começo (OBS antigo, sem contas), na primeira.
const streamRooms = new Map(); // id da transmissão -> sala onde aparece
function placeOf(stream) {
  const owner = stream.ownerId && users.get(stream.ownerId);
  if (owner && rooms.has(owner.room)) return owner.room;
  const shown = streamRooms.get(stream.id);
  return shown && rooms.has(shown) ? shown : rooms.defaultId();
}
function placeStream(stream) {
  const room = placeOf(stream), shown = streamRooms.get(stream.id);
  if (shown === room) {
    toRoom(room).emit('user:updated', publicUser(stream));
  } else {
    if (shown) {
      revokeControlFor(stream.id);
      toRoom(shown).emit('user:left', { id: stream.id });
    }
    streamRooms.set(stream.id, room);
    toRoom(room).emit('user:joined', publicUser(stream));
  }
  roomsChanged();
}
function unplaceStream(stream) {
  const shown = streamRooms.get(stream.id);
  streamRooms.delete(stream.id);
  if (shown) toRoom(shown).emit('user:left', { id: stream.id });
  roomsChanged();
}
const streamsIn = (room) => (obs ? obs.list().filter((stream) => streamRooms.get(stream.id) === room) : []);
const everyoneIn = (room) => [...usersIn(room), ...streamsIn(room)];

// A lista das salas com quem está em cada uma (pra todo mundo que entrou).
function roomsSummary() {
  const byRoom = new Map(rooms.list().map((r) => [r.id, { ...r, members: [], live: 0 }]));
  const owners = new Set();
  for (const stream of obs ? obs.list() : []) {
    if (stream.ownerId) owners.add(stream.ownerId);
    const room = byRoom.get(streamRooms.get(stream.id));
    if (room) room.live += 1;
  }
  for (const u of users.values()) {
    const room = byRoom.get(u.room);
    if (!room) continue;
    const m = { id: u.id, name: u.name };
    if (u.avatar) m.avatar = `/avatar/${u.avatar}`;
    if (u.color) m.color = u.color;
    if (Number.isInteger(u.hue)) m.hue = u.hue;
    if (u.bot) m.bot = true;
    if (u.sharing || owners.has(u.id)) m.live = true;
    if (u.silenced) m.silenced = true;
    if (u.sharing) room.live += 1;
    if (u.voice) m.voice = { muted: Boolean(u.voice.muted || u.silenced), deafened: Boolean(u.voice.deafened) };
    room.members.push(m);
  }
  return [...byRoom.values()];
}
let roomsTimer = null;
function roomsChanged() {
  if (roomsTimer) return;
  roomsTimer = setTimeout(() => { roomsTimer = null; io.to(MEMBERS).emit('rooms:list', roomsSummary()); }, 120);
  roomsTimer.unref?.();
}
// Uma sala sumiu (a administração apagou, ou a temporária ficou vazia): quem estava nela vai
// pra primeira, as transmissões também, e o chat dela acaba.
function roomsUpdated(info) {
  const gone = info && info.removed;
  if (gone) {
    for (const user of usersIn(gone)) {
      const socket = io.sockets.sockets.get(user.id);
      if (socket) moveUser(socket, rooms.defaultId(), 'removed');
      else user.room = rooms.defaultId();
    }
    if (obs) for (const stream of obs.list()) if (streamRooms.get(stream.id) === gone) placeStream(stream);
    if (chats.delete(gone)) chatStore.changed();
    void chatArchive.clear(gone);
  }
  roomsChanged();
}
const snapshotOf = (room) => ({ room: rooms.get(room), users: everyoneIn(room).map(publicUser), chat: chatOf(room), rooms: roomsSummary(), now: Date.now() });
// Trocar de sala sem sair do servidor: some da lista de uma e aparece na outra, com as
// transmissões (do OBS/app) dela junto. A voz é de cada sala: o app entra de novo na outra.
function moveUser(socket, to, how = 'switch') {
  const user = users.get(socket.id);
  const room = rooms.get(to);
  if (!user || !room || !rooms.canEnter(to)) return false;
  const from = user.room;
  if (from === to) return true;
  here.leave(user, from);
  revokeControlFor(socket.id);
  guided.cancel(socket.id);
  if (!user.bot) user.voice = null;
  socket.leave(roomKey(from));
  toRoom(from).emit('user:left', { id: socket.id });
  user.room = to;
  rooms.occupied(to);
  toRoom(to).emit('user:joined', publicUser(user));
  socket.join(roomKey(to));
  socket.emit('room:moved', { ...snapshotOf(to), how });
  here.enter(user);
  fest.move(user);
  if (user.commands) { commandsChanged(from); commandsChanged(to); }
  scenes.onMove(socket, user, from);
  youtube.onMove(socket, user, from);
  jellyfin.onMove(socket, user, from);
  if (obs) for (const stream of obs.list()) if (stream.ownerId === user.id) placeStream(stream);
  rooms.vacated(from);
  logEvent(`${user.name} foi para a sala ${room.name}`);
  roomsChanged();
  return true;
}

// ---------- contas e configurações da sala ----------

const bearer = (req) => {
  const match = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
  return match ? match[1] : '';
};
// O endereço antigo do OBS (/obs/<nick>): com contas, a chave da conta ("Bearer Token" no
// OBS) diz quem é. O OBS pelo app usa as credenciais individuais, como sem contas.
function authorizePublish(req, nick) {
  const settings = roomConfig.get();
  if (!settings.obs) return { status: 403, error: __('A transmissão pelo OBS está desligada nesta sala.') };
  if (!accounts) return { nick };
  const account = accounts.byObsKey(bearer(req));
  if (!account || account.root) return { status: 401, error: __('Chave do OBS errada: use o endereço e o token de Configurações > Conexão e testes.') };
  if (settings.sharing === 'admins' && !account.admin) return { status: 403, error: __('Nesta sala só contas com administração transmitem.') };
  if (onHold(keysOf({ account: account.id }))) return { status: 403, error: __('A administração parou a sua transmissão. Tente de novo em um minuto.') };
  return { nick: account.nick };
}
// Assistir uma transmissão do OBS: com contas, só com uma sessão aberta.
function authorizeView(req) {
  if (!accounts) return true;
  const account = accounts.resume(bearer(req));
  return Boolean(account && !account.root);
}
const obsOn = () => Boolean(obs) && roomConfig.get().obs;
// Com contas, o endereço antigo (/obs/<nick>) só abre com a chave da conta: a transmissão
// é de quem está na sala com essa conta (sem contas, ela fica sem vínculo).
function accountObsOwner(nick) {
  const account = accounts && nick ? accounts.byNick(nick) : null;
  if (!account) return null;
  const user = [...users.values()].find((u) => u.account === account.id);
  return user ? { ownerId: user.id, name: user.name } : null;
}
// O painel desligou o OBS, ou (com contas) só quem tem administração transmite.
function obsRefusal(user) {
  const settings = roomConfig.get();
  if (!settings.obs) return { status: 403, error: __('A transmissão pelo OBS está desligada nesta sala.') };
  if (accounts && settings.sharing === 'admins' && !(user && user.admin)) return { status: 403, error: __('Nesta sala só contas com administração transmitem.') };
  if (user && onHold(keysFor(user))) return { status: 403, error: __('A administração parou a sua transmissão. Tente de novo em um minuto.') };
  return null;
}
// Com contas, o painel pode deixar só quem tem administração transmitir.
const sharingRefused = (user) => Boolean(accounts) && roomConfig.get().sharing === 'admins' && !(user && user.admin);
// O que a sala mostra (todo mundo, inclusive na tela de entrada).
function publicSettings() {
  const { roomName, notice, control, sharing, tempRooms, fileLimitMb } = roomConfig.get();
  return { roomName, notice, control, sharing: accounts ? sharing : 'all', tempRooms, fileLimitMb, jellyfin: jellyfin.ready() };
}

// IP de onde o cliente chega até este servidor (ex.: o do Tailscale). Vai junto dos
// sinais pro outro lado alcançá-lo mesmo quando o navegador esconde o próprio IP.
function clientAddress(socket) {
  const address = socket.handshake.address || '';
  return address.startsWith('::ffff:') ? address.slice(7) : address;
}

// Nome não prova propriedade. OBS só pertence ao socket vinculado à credencial.
function ownsStream(user, id) {
  if (id === user.id) return user.sharing;
  // Com contas, o endereço antigo (/obs/<nick>) só abre com a chave da conta: o nick prova.
  return Boolean(obs && obs.list().some(stream => stream.id === id && (stream.ownerId === user.id
    || (accounts && user.account && stream.stream.startsWith('obs_') && stream.name === user.name))));
}

const remoteControl = require('./control').createControl({ io, users, ownsStream, allow, logEvent, enabled: () => roomConfig.get().control });

// ---------- moderação (server/moderation.js) ----------
// Quem tem administração, na sala, e o painel /admin (by nulo sem contas): silenciar o
// microfone, parar a transmissão e expulsar por um tempo. Contas com administração só a do
// dono modera, e ela só abre o painel.
const keysFor = (user) => keysOf({ account: user.account, clientId: user.clientId, name: user.wanted || user.name });
// Parou pela administração: o OBS (que tenta de novo sozinho) espera um pouco para voltar.
const STREAM_HOLD_MS = 60000;
const streamHolds = new Map(); // chave da pessoa -> até quando
const onHold = (keys) => { const t = Date.now(); for (const [k, until] of streamHolds) if (until <= t) streamHolds.delete(k); return keys.some((k) => streamHolds.has(k)); };
function moderated(by, id) {
  const user = typeof id === 'string' ? users.get(id) : null;
  if (!user) return { error: __('Essa pessoa já saiu.') };
  if (by && user.account === by.id) return { error: __('Escolha outra pessoa.') };
  if (user.admin && by && !by.root) return { error: __('Só a conta Admin modera contas com administração.') };
  return { user, socket: io.sockets.sockets.get(user.id), name: by ? by.nick : null, who: by ? by.nick : 'Administração' }; // o nome só no log, i18n-ok
}
const moderate = {
  // No ar por qualquer caminho: a tela no navegador, o app, o OBS ou a câmera.
  live: (user) => Boolean(user.sharing || (obs && obs.list().some((s) => s.ownerId === user.id))),
  // O microfone: a página da pessoa desliga e trava, e as dos outros não tocam a voz dela.
  silence(by, id, on) {
    const m = moderated(by, id);
    if (m.error) return m;
    if (Boolean(m.user.silenced) === Boolean(on)) return { ok: true };
    moderation.mute(keysFor(m.user), Boolean(on), { name: m.user.name, by: m.who });
    setSilenced(m.user, Boolean(on));
    logEvent(`${m.who} ${on ? 'silenciou' : 'liberou'} o microfone de ${m.user.name}.`);
    return { ok: true };
  },
  // Tudo o que a pessoa está transmitindo: a tela, o OBS, a câmera, o YouTube e o Jellyfin juntos.
  stop(by, id) {
    const m = moderated(by, id);
    if (m.error) return m;
    const { user } = m;
    const own = obs ? obs.list().filter((s) => s.ownerId === user.id) : [];
    const watching = [youtube, jellyfin].map((x) => x.endFor(user)).some(Boolean);
    if (!user.sharing && !own.length && !watching) return { error: __('{name} não está transmitindo.', { name: user.name }) };
    if (own.length) for (const key of keysFor(user)) streamHolds.set(key, Date.now() + STREAM_HOLD_MS);
    m.socket?.emit('share:stopped', { by: m.name });
    if (user.sharing) {
      user.sharing = false;
      user.since = null;
      remoteControl.revokeStream(user.id);
      toRoom(user.room).emit('user:updated', publicUser(user));
    }
    if (own.length) { obsPublishers.detach(user.id, true); for (const s of own) void obs.kickPath(s.stream); }
    roomsChanged();
    logEvent(`${m.who} parou a transmissão de ${user.name}.`);
    return { ok: true };
  },
  // minutes: 0 só desconecta (dá para voltar na hora).
  kick(by, id, minutes = 0) {
    const m = moderated(by, id);
    if (m.error) return m;
    const time = Number(minutes) || 0;
    const ban = time ? moderation.ban(keysFor(m.user), { name: m.user.name, minutes: time, by: m.who }) : null;
    if (time && !ban) return { error: __('Escolha por quanto tempo.') };
    logEvent(ban ? `${m.who} expulsou ${m.user.name} por ${formatDuration(time * 60000)}.` : `${m.who} desconectou ${m.user.name} da sala.`);
    if (m.socket) {
      removeUser(m.socket);
      m.socket.emit('room:kicked', { by: m.name || '', ...(ban ? { until: ban.until } : {}) });
    }
    return { ok: true };
  },
  // Desfazer uma expulsão ou liberar um microfone pelo painel (a pessoa pode estar fora).
  lift(by, id) {
    const found = moderation.lift(id);
    if (!found) return { error: __('Isso já foi desfeito.') };
    for (const u of users.values()) if (u.silenced && !moderation.muted(keysFor(u))) setSilenced(u, false);
    logEvent(`${by ? by.nick : 'Administração'} liberou ${found.name}.`);
    return { ok: true };
  },
};
function setSilenced(user, on) {
  if (on) user.silenced = true; else delete user.silenced;
  toRoom(user.room).emit('user:updated', publicUser(user));
  io.to(user.id).emit('voice:silenced', { on });
  roomsChanged();
}
function moderationEvents(socket) {
  const on = (event, run) => socket.on(event, (raw, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const user = users.get(socket.id);
    const by = user?.admin && user.account ? accounts.get(user.account) : null;
    if (!by || !by.admin) return reply({ error: __('Só contas com administração.') });
    if (!allow(socket, 'moderate', 20, 10000)) return reply({ error: __('Aguarde um instante.') });
    reply(run(by, raw && typeof raw === 'object' ? raw : {}));
  });
  on('mod:silence', (by, raw) => moderate.silence(by, raw.id, raw.on === true));
  on('mod:stop', (by, raw) => moderate.stop(by, raw.id));
  on('mod:kick', (by, raw) => moderate.kick(by, raw.id, raw.minutes));
}

// O painel mudou alguma coisa: a sala fica sabendo na hora.
function applySettings(changed) {
  if (changed.sharing === 'admins' && accounts) {
    for (const user of users.values()) {
      if (user.sharing && !user.admin) { const target = io.sockets.sockets.get(user.id); target?.emit('share:refused', { reason: lang.say(target, __('Agora nesta sala só contas com administração transmitem.')) }); }
    }
    youtube.recheck();
    jellyfin.recheck();
  }
  if (changed.chatHistory !== undefined) {
    for (const [room, list] of chats) if (!keepsAll(room) && list.length > changed.chatHistory) list.splice(0, list.length - changed.chatHistory);
    chatStore.changed();
  }
  if (changed.control === false) for (const user of users.values()) remoteControl.revoke(user);
  io.emit('room:settings', { ...publicSettings(), obs: obsOn() });
}
const diagnostics = require('./diagnostics').createDiagnostics({ version: VERSION, directory: DATA_DIR, users, allow,
  countSharing: () => [...users.values()].filter(user => user.sharing).length + (obs?.list().length || 0) });
const guided=require('./guided-test').createGuided(io,users);
// Monitoramento de uma pessoa, ligado no painel (server/monitor.js).
const monitor = require('./monitor').createMonitor({ directory: DATA_DIR, io, users, allow, version: VERSION, logEvent,
  streams: () => (obs ? obs.list() : []), summary: () => serverSummary(diagSummary),
  mtx: MEDIAMTX_API_URL ? async (route) => {
    const res = await fetch(MEDIAMTX_API_URL + route, { headers: mtxHeaders, signal: AbortSignal.timeout(900) });
    return res.ok ? res.json() : null;
  } : null });
async function checkServices() {
  const tcp=()=>new Promise(resolve=>{
    const probe=net.connect(LOCAL_TURN_PORT,'127.0.0.1');
    const done=value=>{probe.destroy();resolve(value);};
    probe.setTimeout(2000,()=>done(false));
    probe.once('error',()=>done(false)); probe.once('connect',()=>done(true));
  });
  const [turn,media]=await Promise.all([LOCAL_TURN_SECRET?tcp():null,obs && obsOn()?obs.ready():null]);
  return {room:__k('Respondendo'),turn:turn===null?__k('TURN externo configurado · sem teste TCP local'):turn?__k('Porta TCP local respondendo'):__k('Porta TCP local sem resposta'),
    obs:!obs?__k('Não configurado'):!obsOn()?__k('Desativado'):media?__k('API do MediaMTX respondendo'):__k('API do MediaMTX sem resposta')};
}
const accountAuth = accounts ? createAccountAuth({ io, accounts, users, removeUser, logEvent, allow, clientAddress, onRemoved: (id) => { profiles?.remove(id); youtubeSaved.removePerson(`a:${id}`); },
  // Conta nova, com outro nick ou apagada: as listas de conversas diretas abertas se atualizam.
  onChanged: () => { if (direct) for (const u of users.values()) if (u.account) io.to(u.id).emit('direct:list', directList(u)); } }) : null;
const backup = createBackup({ dir: DATA_DIR, parts: BACKUP_PARTS, version: VERSION,
  flush: async () => { scenes.flush(); await Promise.all([chatStore.flush(), chatArchive.flush(), direct?.flush(), youtubeSaved.flush()]); } });
// Restaurado: no container, o servidor para e o Docker sobe de novo, já com os dados novos.
const restartForBackup = () => { if (!process.env.IN_CONTAINER) return false; setTimeout(() => process.kill(process.pid, 'SIGTERM'), 400); return true; };
// O Jellyfin da casa, ligado no painel; a chave de API fica em jellyfin.json, que não entra no backup.
const jellyfinClient = require('./jellyfin-client').createJellyfinClient({ file: path.join(DATA_DIR, 'jellyfin.json'), log: (m) => logEvent(m) });
createAdmin({ monitor, backup, restartForBackup, bootId: BOOT_ID, guided,checkServices,router: adminRouter, password: process.env.ADMIN_PASSWORD, io, users, config: roomConfig, diagnostics,
  moderate, moderation: () => moderation.list(), clearChat, onSettings: applySettings, jellyfin: { client: jellyfinClient, changed: (reset) => { if (reset) jellyfin.reset(); applySettings({}); } }, logEvent, version: VERSION, obsAvailable: Boolean(obs), accounts, accountAuth,
  bots, botControl: { online: (id) => Boolean(botUser(id)), kick: kickBot, refresh: refreshBot, imageType: avatarType,
    room(id, room) {
      const user = botUser(id), socket = user && io.sockets.sockets.get(user.id);
      if (socket) moveUser(socket, room && rooms.canEnter(room) ? room : rooms.defaultId(), 'admin');
    } },
  rooms: {
    list: () => rooms.list().map((r) => ({ ...r, people: usersIn(r.id).filter((u) => !u.bot).length, bots: usersIn(r.id).filter((u) => u.bot).length })),
    name: (id) => rooms.get(id)?.name || null,
    fixedIds: () => rooms.fixed().filter((r) => r.kind !== 'text').map((r) => r.id),
    create: (name, kind) => rooms.create(name, kind),
    rename: (id, name) => rooms.rename(id, name),
    move: (id, dir) => rooms.move(id, dir),
    remove: (id) => rooms.remove(id),
    moveUser(id, room) {
      const socket = io.sockets.sockets.get(id);
      if (!socket || !users.has(id)) return { error: __('Essa pessoa já saiu.') };
      if (!rooms.has(room)) return { error: __('Essa sala não existe mais.') };
      if (!rooms.canEnter(room)) return { error: __('Canais de texto não recebem pessoas.') };
      moveUser(socket, room, 'admin');
      return { ok: true };
    },
  } });
const revokeControlFor = remoteControl.revokeFor;
const assetUploads = require('./asset-uploads').createAssetUploads({ getOwner: socket => users.get(socket.id) });
app.post('/asset-upload', assetUploads.http);
// Cenas das transmissões (estilo OBS): cenas e moderadores de cada pessoa, salvos em arquivo.
const scenes = require('./scenes').createScenes({
  file: process.env.SCENES_FILE || path.join(DATA_DIR, 'scenes.json'),
  assetsDir: path.join(DATA_DIR, 'scene-assets'),
  assetsMaxBytes: quotaFromEnv('SCENE_ASSETS_MAX_MB', 1024),
  io, users, roomKey, allow, logEvent,
  imageInfo: (buf) => {
    const type = avatarType(buf);
    const size = type && imageSize(buf, type);
    return size ? { ext: { 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[type], width: size[0], height: size[1] } : null;
  },
});
// Assistir YouTube juntos: uma atividade por pessoa, como uma transmissão (youtube.js).
// O título e o formato vêm do oEmbed do YouTube (sem chave); sem internet, o título vem do player
// de quem assiste e o formato vale 16:9.
async function youtubeTitle(id) {
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`,
    { signal: AbortSignal.timeout(4000) });
  if (!res.ok) return null;
  const data = await res.json();
  return { title: typeof data?.title === 'string' ? data.title : '', ratio: Number(data?.width) / Number(data?.height) };
}
// Onde cada pessoa parou em cada vídeo e as filas dela (youtube-saved.js).
const youtubeSaved = require('./youtube-saved').createYouTubeSaved({ file: path.join(DATA_DIR, 'youtube.json'),
  onError: (err) => logEvent(`AVISO: não foi possível ler ou salvar o que fica guardado do YouTube (${err.message}).`) });
const youtube = require('./youtube').createYouTube({
  io, users, roomKey, allow, logEvent,
  canStart: (user) => (sharingRefused(user) ? __('Nesta sala só contas com administração transmitem.') : null),
  fetchTitle: youtubeTitle,
  saved: youtubeSaved, personKey: (user) => keysFor(user)[0],
});
// Jellyfin juntos: o mesmo, com a biblioteca da casa (jellyfin.js).
const jellyfin = require('./jellyfin').createJellyfin({
  client: jellyfinClient, io, users, roomKey, allow, logEvent,
  canStart: (user) => (sharingRefused(user) ? __('Nesta sala só contas com administração transmitem.') : null),
});
jellyfin.routes(app);
app.get('/scene-asset/:file', scenes.serveAsset);
app.get('/chat-image/:file', chatImages.serve);
app.post('/chat-file-upload', chatFiles.upload);
app.get('/chat-file/:id/:name', chatFiles.serve);
// Galeria: o servidor repassa o que vem do app de quem salvou (server/gallery.js).
const galleryRelay = require('./gallery').createGalleryRelay({ io, users, log: (text) => logEvent(text) });
// Teste de conexão (Configurações › Conexão): latência, download, upload e o resumo do
// servidor (server/diag.js).
const mtxHeaders = process.env.MEDIAMTX_API_AUTH ? { Authorization: `Basic ${Buffer.from(process.env.MEDIAMTX_API_AUTH).toString('base64')}` } : {};
async function mediamtxCheck() {
  if (!obs || !MEDIAMTX_API_URL) return null;
  const began = Date.now();
  try {
    const res = await fetch(`${MEDIAMTX_API_URL}/v3/paths/list?itemsPerPage=500`, { headers: mtxHeaders, signal: AbortSignal.timeout(3000) });
    if (!res.ok) return { ok: false, ms: Date.now() - began, status: res.status };
    const items = (await res.json()).items || [];
    return { ok: true, ms: Date.now() - began, paths: items.length, ready: items.filter((p) => p.ready).length,
      readers: items.reduce((sum, p) => sum + (Array.isArray(p.readers) ? p.readers.length : 0), 0) };
  } catch { return { ok: false, ms: Date.now() - began }; }
}
const { createDiag, serverSummary } = require('./diag');
const diagSummary = async () => ({
  version: VERSION,
  people: [...users.values()].filter((u) => !u.bot && !u.kind).length,
  rooms: rooms.list().length,
  streams: [...users.values()].filter((u) => u.sharing || u.kind === 'obs').length,
  tls: certificate ? (certificate.selfSigned ? 'autoassinado' : 'certificado') : 'sem TLS' /* a página traduz, i18n-ok */,
  mediamtx: await mediamtxCheck(),
  replay: { enabled: replay.enabled, recording: replay.recording.size },
});
const diag = createDiag({ canUse: (socket) => users.has(socket.id), summary: diagSummary });
diag.routes(app);
app.get('/gallery/:token/:id/:part', (req, res) => { galleryRelay.serve(req, res).catch(() => { if (!res.headersSent) res.status(500).end(); else res.destroy(); }); });
const collectUploads = () => { chatImages.collect(); chatFiles.collect(); };
setTimeout(collectUploads, 60000).unref();
setInterval(collectUploads, 10 * 60000).unref();

// chat:send: o texto, ou { text, replyTo } (replyTo: o id da mensagem respondida).
async function sendChat(socket, raw, ack) {
  const reply = typeof ack === 'function' ? ack : () => {};
  const user = users.get(socket.id);
  if (!user) return reply({ error: __('Você não está na sala.') });
  const text = cleanChatText(raw && typeof raw === 'object' ? raw.text : raw);
  // Uma imagem já enviada (asset:permit 'chat'); com ela, o texto é opcional.
  const image = raw && typeof raw === 'object' && raw.image !== undefined ? chatImages.clean(raw.image) : null;
  if (raw && typeof raw === 'object' && raw.image !== undefined && !image) return reply({ error: __('A imagem não chegou ao servidor. Mande de novo.') });
  // Várias imagens de uma vez ({ images }, até 10): uma mensagem só, em mosaico. `image` fica
  // com a primeira (quem só lê `image` vê ao menos ela) e `images` com todas.
  const many = raw && typeof raw === 'object' && raw.images !== undefined ? raw.images : null;
  const images = Array.isArray(many) && many.length >= 1 && many.length <= CHAT_IMAGES_MAX && raw.image === undefined ? many.map((m) => chatImages.clean(m)) : null;
  if (many !== null && (!images || images.some((m) => !m))) return reply({ error: __('As imagens não chegaram ao servidor. Mande de novo.') });
  // Um clipe ou print da Galeria: o cartão (quem salvou, o id, o jogo e a miniatura).
  const share = raw && typeof raw === 'object' && raw.share !== undefined ? cleanShare(raw.share) : null;
  if (raw && typeof raw === 'object' && raw.share !== undefined && !share) return reply({ error: __('Não foi possível compartilhar esse item.') });
  // Outros arquivos já enviados (chat:file-permit): { files: [{ url }] }.
  const rawFiles = raw && typeof raw === 'object' && raw.files !== undefined ? raw.files : null;
  const files = Array.isArray(rawFiles) && rawFiles.length >= 1 && rawFiles.length <= CHAT_FILES_MAX ? rawFiles.map((f) => chatFiles.clean(f)) : null;
  if (rawFiles !== null && (!files || files.some((f) => !f))) return reply({ error: __('Os arquivos não chegaram ao servidor. Mande de novo.') });
  if (!text && !image && !images && !share && !files) return reply({ error: __('Mensagem vazia.') });
  if (files && share) return reply({ error: __('Mande os arquivos e o item da Galeria separados.') });
  if (images && share) return reply({ error: __('Mande as imagens e o item da Galeria separados.') });
  const room = chatRoomFor(user, raw);
  if (!room) return reply({ error: __('Essa sala não existe mais.') });
  if (isDirect(room) && !accounts.get(direct.otherOf(room, user.account))) return reply({ error: __('Essa conta não existe mais.') });
  // A mensagem respondida: nas últimas ou, num canal de texto, no histórico em arquivo.
  const replyId = raw && typeof raw === 'object' ? raw.replyTo : undefined;
  const original = findChat(room, replyId) || (raw && typeof raw === 'object' && raw.private !== true ? await findArchived(room, replyId) : null);
  // /comando de um bot da sala: confere as opções antes de mandar (bots não chamam comandos).
  const call = !user.bot && !isDirect(room) && text && !image && !images && !share && !files && text.startsWith('/')
    ? botCommands.parseCommand(text, commandCatalog(room), { prefer: raw && typeof raw === 'object' && raw.command ? raw.command.to : null, findUser: (name) => personIn(room, name) })
    : null;
  if (call && call.error) return reply({ error: call.error });
  // Resposta do bot só para quem usou o comando: não fica no histórico.
  const wantsPrivate = raw && typeof raw === 'object' && raw.private === true;
  const privateTo = wantsPrivate ? commandCalls.get(raw.replyTo) || null : null;
  if (wantsPrivate && (!user.bot || !privateTo || privateTo.botId !== user.botId || Date.now() - privateTo.at > COMMAND_REPLY_MS)) {
    return reply({ error: __('A resposta privada só vale para um comando deste bot, em até 15 minutos.') });
  }
  const privateUsers = privateTo ? [...users.values()].filter((u) => authorOf(u) === privateTo.author) : null;
  if (privateUsers && !privateUsers.length) return reply({ error: __('Quem usou o comando saiu da sala.') });
  if (!allow(socket, 'chat', 5, 5000)) return reply({ error: __('Aguarde um instante para mandar mais mensagens.') });
  lastChatId = Math.max(lastChatId + 1, Date.now());
  const message = { id: lastChatId, name: user.name, text, at: Date.now() };
  if (images) {
    message.image = images[0];
    if (images.length > 1) message.images = images;
  }
  if (privateTo) {
    if (Number.isInteger(user.hue)) message.hue = user.hue;
    if (user.color) message.color = user.color;
    message.bot = true;
    message.replyTo = privateTo.quote;
    message.private = true;
    for (const u of privateUsers) io.to(u.id).emit('chat:message', { ...message, room: privateTo.room });
    return reply({ ok: true, id: message.id, private: true });
  }
  if (call) message.command = { name: call.command.name, bot: call.entry.bot, to: call.entry.to };
  if (image) message.image = image;
  if (share) message.share = share;
  if (files) message.files = files;
  if (Number.isInteger(user.hue)) message.hue = user.hue; // a cor fica no histórico
  if (user.color) message.color = user.color;
  if (user.bot) message.bot = true;
  if (original) message.replyTo = { id: original.id, name: original.name, ...quoteOf(original) };
  chatAuthors.set(message, authorOf(user));
  keepChat(room, message);
  chatChanged(room);
  // Conversa direta: quem recebe fica sabendo dela (o nome, a foto, as não lidas) antes da mensagem.
  if (isDirect(room)) { direct.touch(room, message.id, user.account); tellDirect(room); }
  emitChat(room, 'chat:message', message);
  if (call) {
    commandCalls.set(message.id, { botId: users.get(call.entry.to)?.botId, author: authorOf(user), room, at: message.at,
      quote: { id: message.id, name: message.name, text: replyExcerpt(text) } });
    while (commandCalls.size > 500) commandCalls.delete(commandCalls.keys().next().value);
    io.to(call.entry.to).emit('bot:command', { id: message.id, name: call.command.name, options: call.options, args: call.args,
      text, user: { id: user.id, name: user.name }, at: message.at, room });
  }
  reply({ ok: true, id: message.id });
}

// ---------- comandos de bot (API.md, "Comandos") ----------
const botCommands = require('./bot-commands');
const COMMAND_REPLY_MS = 15 * 60000; // a resposta privada vale até 15 min depois do comando
const commandCalls = new Map(); // id da mensagem do comando -> { botId, author, room, at, quote }
// Os comandos dos bots de uma sala: [{ to (id do bot na sala), bot (nome), command }].
function commandCatalog(room) {
  const out = [];
  for (const u of users.values()) if (u.bot && u.room === room && u.commands) for (const command of u.commands) out.push({ to: u.id, bot: u.name, command });
  return out;
}
// Uma pessoa da sala pelo nome (opção do tipo user).
function personIn(room, name) {
  const people = usersIn(room);
  const lower = name.toLowerCase();
  return people.find((u) => u.name.toLowerCase() === lower) || people.find((u) => botCommands.fold(u.name) === botCommands.fold(name)) || null;
}
// A lista mudou (bot registrou, entrou, saiu ou mudou de sala): a sala pede de novo.
const commandsChanged = (room) => emitChat(room, 'chat:commands-changed', {});

function cleanShare(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !/^[a-f0-9]{24}$/.test(raw.id) || !['clip', 'print'].includes(raw.kind)) return null;
  const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '');
  const owner = str(raw.owner, 80);
  if (!owner) return null;
  const out = { owner, id: raw.id, kind: raw.kind };
  const game = str(raw.game, 80);
  if (game) out.game = game;
  if (Number.isFinite(raw.seconds) && raw.seconds > 0 && raw.seconds < 86400) out.seconds = Math.round(raw.seconds * 10) / 10;
  if (Number.isFinite(raw.savedAt) && raw.savedAt > 0) out.savedAt = Math.round(raw.savedAt);
  // O momento do clipe (em segundos): quem abre o cartão começa a assistir dali.
  if (raw.kind === 'clip' && Number.isFinite(raw.at) && raw.at >= 0 && raw.at < 86400) out.at = Math.round(raw.at * 10) / 10;
  // E o fim do trecho (A e B): quem abre sabe até onde assistir.
  if (out.at !== undefined && Number.isFinite(raw.to) && raw.to > out.at && raw.to <= 86400) out.to = Math.round(raw.to * 10) / 10;
  if (out.at === 0 && out.to === undefined) delete out.at;
  if (Array.isArray(raw.people)) out.people = raw.people.map((p) => str(p, 80)).filter(Boolean).slice(0, 8);
  const thumb = raw.thumb !== undefined ? chatImages.clean(raw.thumb) : null;
  if (thumb) out.thumb = thumb;
  return out;
}

const chatChanged = (room) => { if (!room.startsWith('t_')) chatStore.changed(); };

// O chat de cada sala vai para todo mundo que está em alguma sala (dá para ler e escrever no
// chat de outra sala, com { room }); os bots só recebem o da sala deles. Tudo leva room.
const CHAT_WATCHERS = 'chat-watchers';
function emitChat(room, event, data) {
  const payload = { ...data, room };
  // Conversa direta: só as duas pessoas.
  if (isDirect(room)) { for (const u of directUsers(room)) io.to(u.id).emit(event, payload); return; }
  io.to(CHAT_WATCHERS).emit(event, payload);
  io.to(roomKey(room)).except(CHAT_WATCHERS).emit(event, payload);
}
// A sala do chat pedido: a de { room } (gente; o bot fica na dele) ou a sua. Uma conversa
// direta só abre para quem é dela.
function chatRoomFor(user, raw) {
  if (user.bot || !raw || typeof raw !== 'object' || raw.room === undefined || raw.room === user.room) return user.room;
  if (isDirect(raw.room)) return direct && user.account && direct.includes(raw.room, user.account) ? raw.room : null;
  return typeof raw.room === 'string' && rooms.has(raw.room) ? raw.room : null;
}

// O trecho citado de uma mensagem: o texto ou, sem ele, a imagem, o cartão ou os arquivos.
const quoteOf = (m) => ({ text: replyExcerpt(m.text || mediaLabel(m)), ...(m.text ? {} : { media: mediaOf(m) }) });
const requote = (reply, message) => { delete reply.media; Object.assign(reply, quoteOf(message)); };

// Editar a própria mensagem: { id, text }. A sala recebe chat:edited { id, text, edited }.
async function editChat(socket, raw, ack) {
  const reply = typeof ack === 'function' ? ack : () => {};
  const user = users.get(socket.id);
  if (!user) return reply({ error: __('Você não está na sala.') });
  const room = chatRoomFor(user, raw);
  const message = room ? findChat(room, raw && raw.id) : null;
  if (!message && room && keepsAll(room)) return editArchived(socket, user, room, raw, reply);
  if (!message) return reply({ error: __('Essa mensagem não está mais no chat.') });
  if (chatAuthors.get(message) !== authorOf(user)) return reply({ error: __('Você só pode editar as suas mensagens.') });
  if (message.command) return reply({ error: __('Não é possível editar um comando.') });
  const text = cleanChatText(raw.text);
  if (!text && !message.image && !message.share && !message.files) return reply({ error: __('Mensagem vazia.') });
  if (text === message.text) return reply({ ok: true });
  if (!allow(socket, 'chat-edit', 5, 5000)) return reply({ error: __('Aguarde um instante para editar de novo.') });
  message.text = text;
  message.edited = Date.now();
  for (const m of chatOf(room)) if (m.replyTo && m.replyTo.id === message.id) requote(m.replyTo, message);
  chatChanged(room);
  emitChat(room, 'chat:edited', { id: message.id, text, edited: message.edited });
  reply({ ok: true });
}
// Editar uma mensagem antiga de canal de texto (no histórico em arquivo).
async function editArchived(socket, user, room, raw, reply) {
  const text = cleanChatText(raw && raw.text);
  const found = await findArchived(room, raw && raw.id);
  if (!found) return reply({ error: __('Essa mensagem não está mais no chat.') });
  if (found.author !== authorOf(user)) return reply({ error: __('Você só pode editar as suas mensagens.') });
  if (found.command) return reply({ error: __('Não é possível editar um comando.') });
  if (!text && !found.image && !found.share && !found.files) return reply({ error: __('Mensagem vazia.') });
  if (text === found.text) return reply({ ok: true });
  if (!allow(socket, 'chat-edit', 5, 5000)) return reply({ error: __('Aguarde um instante para editar de novo.') });
  const edited = Date.now();
  const saved = await chatArchive.update(room, found.id, (m) => { m.text = text; m.edited = edited; return true; }, requote);
  if (!saved) return reply({ error: __('Essa mensagem não está mais no chat.') });
  // As respostas a ela que ainda estão nas últimas.
  for (const m of chatOf(room)) if (m.replyTo && m.replyTo.id === found.id) requote(m.replyTo, saved);
  chatChanged(room);
  emitChat(room, 'chat:edited', { id: found.id, text, edited });
  reply({ ok: true });
}

// Apagar: { id }. Cada um apaga as suas; quem tem administração, qualquer uma das salas (as
// conversas diretas, só quem escreveu). A resposta a ela fica, sem o trecho. A sala recebe
// chat:deleted { id, name } (name: de quem era).
const scrubReply = (reply) => { reply.text = ''; delete reply.media; reply.deleted = true; };
async function deleteChat(socket, raw, ack) {
  const reply = typeof ack === 'function' ? ack : () => {};
  const user = users.get(socket.id);
  if (!user) return reply({ error: __('Você não está na sala.') });
  const room = chatRoomFor(user, raw);
  const id = raw && raw.id;
  const message = room ? findChat(room, id) : null;
  const found = message ? withAuthor(message) : room ? await findArchived(room, id) : null;
  if (!found) return reply({ error: __('Essa mensagem não está mais no chat.') });
  const own = found.author === authorOf(user);
  if (!own && !(user.admin && !isDirect(room))) return reply({ error: __('Você só pode apagar as suas mensagens.') });
  if (!allow(socket, 'chat-delete', 10, 10000)) return reply({ error: __('Aguarde um instante para apagar de novo.') });
  // Pode ter ido para o histórico em arquivo enquanto procurava: confere de novo.
  const history = chatOf(room);
  const at = history.findIndex((m) => m.id === id);
  if (at >= 0) history.splice(at, 1);
  else if (!await chatArchive.remove(room, id, scrubReply)) return reply({ error: __('Essa mensagem não está mais no chat.') });
  for (const m of chatOf(room)) if (m.replyTo && m.replyTo.id === id) scrubReply(m.replyTo);
  chatChanged(room);
  if (!own) logEvent(`${user.name} apagou uma mensagem de ${found.name} (${rooms.get(room)?.name || room}).`);
  emitChat(room, 'chat:deleted', { id, name: found.name });
  reply({ ok: true });
}

// "Fulano está digitando": { on } na sala do chat aberto. Não fica guardado.
function typingChat(socket, raw) {
  const user = users.get(socket.id);
  if (!user || !allow(socket, 'chat-typing', 12, 10000)) return;
  const room = chatRoomFor(user, raw);
  if (!room) return;
  const payload = { room, id: user.id, name: user.name, on: !(raw && raw.on === false) };
  if (isDirect(room)) { for (const u of directUsers(room)) if (u.id !== user.id) io.to(u.id).emit('chat:typing', payload); }
  else socket.to(CHAT_WATCHERS).emit('chat:typing', payload);
}

// Buscar: { room, q, before } -> { results, more }, da mais nova para a mais antiga. As palavras
// podem vir em qualquer ordem, sem acento nem maiúscula; @nick acha também o que a pessoa
// escreveu. Vale para o texto e o nome dos arquivos.
const foldText = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const SEARCH_LIMIT = 40;
async function searchChat(socket, raw, ack) {
  if (typeof ack !== 'function') return;
  const user = users.get(socket.id);
  if (!user || user.bot) return ack({ error: __('Você não está na sala.') });
  const room = chatRoomFor(user, raw);
  if (!room) return ack({ error: __('Essa sala não existe mais.') });
  const words = foldText(typeof raw?.q === 'string' ? raw.q.slice(0, 100) : '').split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return ack({ results: [], more: false });
  if (!allow(socket, 'chat-search', 15, 10000)) return ack({ error: __('Aguarde um instante para buscar de novo.') });
  const before = Number.isFinite(raw.before) ? raw.before : Infinity;
  const test = (m) => {
    const text = foldText([m.text, ...(m.files || []).map((f) => f.name)].join(' ')), author = foldText(m.name);
    return words.every((w) => text.includes(w) || (w.startsWith('@') && w.length > 1 && author.startsWith(w.slice(1))));
  };
  const recent = chatOf(room).filter((m) => m.id < before && test(m)).reverse();
  const results = recent.slice(0, SEARCH_LIMIT);
  let more = recent.length > results.length;
  if (!more && keepsAll(room)) {
    const older = await chatArchive.search(room, test, { before, limit: SEARCH_LIMIT - results.length });
    results.push(...older.messages.map(forClient));
    more = older.more;
  }
  ack({ results, more });
}

// ---------- mensagens diretas (server/direct.js) ----------
const accountOnline = (id) => [...users.values()].find((u) => u.account === id) || null;
const directUsers = (room) => [...users.values()].filter((u) => u.account && direct.includes(room, u.account));
// A foto de uma conta que está fora: a salva no perfil, por um endereço que muda com ela.
function accountFace(id) {
  const user = accountOnline(id);
  if (user) return { ...(user.avatar ? { avatar: `/avatar/${user.avatar}` } : {}), ...(user.color ? { color: user.color } : {}), ...(Number.isInteger(user.hue) ? { hue: user.hue } : {}) };
  const saved = profiles.get(id);
  if (!saved) return {};
  const color = cleanColor(saved.color), hue = cleanHue(saved.hue), avatar = savedAvatar(id);
  return { ...(avatar ? { avatar: `/avatar/${avatar}` } : {}), ...(color ? { color } : {}), ...(hue !== null ? { hue } : {}) };
}
// { id (da conversa), name, online, unread, last, avatar, color } do ponto de vista de uma conta.
function directView(room, account) {
  const other = direct.otherOf(room, account), seen = direct.seenBy(room, account);
  const exists = Boolean(accounts.get(other));
  return { id: room, name: direct.nameFor(room, account), online: Boolean(accountOnline(other)), last: direct.last(room), ...(exists ? {} : { gone: true }),
    unread: chatOf(room).filter((m) => m.id > seen && chatAuthors.get(m) !== `a:${account}`).length, ...accountFace(other) };
}
function tellDirect(room) { for (const u of directUsers(room)) io.to(u.id).emit('direct:update', directView(room, u.account)); }
// Entrou, saiu, mudou de nick ou de foto: quem tem conversa com a pessoa vê na hora.
function directChanged(account) { if (direct && account) for (const room of direct.listFor(account)) tellDirect(room); }
const directList = (user) => (direct && user.account ? direct.listFor(user.account).map((room) => directView(room, user.account)) : undefined);
function directEvents(socket) {
  if (!direct) return;
  // Com quem dá para conversar: as contas do servidor, menos a sua e a do dono.
  socket.on('direct:people', (_raw, ack) => {
    const user = users.get(socket.id);
    if (typeof ack !== 'function') return;
    if (!user?.account || !allow(socket, 'direct-people', 10, 10000)) return ack({ people: [] });
    ack({ people: accounts.list().filter((a) => !a.root && a.id !== user.account).map((a) => ({ name: a.nick, online: Boolean(accountOnline(a.id)), ...accountFace(a.id) }))
      .sort((a, b) => b.online - a.online || a.name.localeCompare(b.name)) });
  });
  // Abrir a conversa com alguém, pelo nick: -> { talk }.
  socket.on('direct:open', (raw, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const user = users.get(socket.id);
    if (!user?.account) return reply({ error: __('Você não está na sala.') });
    if (!allow(socket, 'direct-open', 20, 10000)) return reply({ error: __('Aguarde um instante.') });
    const other = typeof raw?.name === 'string' ? accounts.byNick(raw.name.slice(0, 100)) : null;
    if (!other || other.root) return reply({ error: __('Essa conta não existe mais.') });
    if (other.id === user.account) return reply({ error: __('Escolha outra pessoa.') });
    const room = direct.open(user.account, other.id);
    reply({ ok: true, talk: directView(room, user.account) });
  });
  socket.on('direct:seen', (raw) => {
    const user = users.get(socket.id);
    if (user?.account && raw && direct.includes(raw.room, user.account) && allow(socket, 'direct-seen', 60, 10000)) direct.seen(raw.room, user.account, raw.id);
  });
}

// Reagir: { id, emoji } liga ou desliga a sua reação ({ on } força um dos dois). A sala
// recebe chat:reaction { id, emoji, name, on, reactions } (reactions: a lista inteira).
async function reactChat(socket, raw, ack) {
  const reply = typeof ack === 'function' ? ack : () => {};
  const user = users.get(socket.id);
  if (!user) return reply({ error: __('Você não está na sala.') });
  const emoji = cleanEmoji(raw && raw.emoji);
  if (!emoji) return reply({ error: __('Use um emoji.') });
  const room = chatRoomFor(user, raw);
  const message = room ? findChat(room, raw.id) : null;
  let result;
  if (message) result = applyReaction(socket, message, emoji, user.name, raw.on);
  else if (room && keepsAll(room) && Number.isFinite(raw.id)) {
    // Mensagem antiga de canal de texto: muda direto no histórico em arquivo.
    const saved = await chatArchive.update(room, raw.id, (m) => { result = applyReaction(socket, m, emoji, user.name, raw.on); return Boolean(result.changed); });
    if (!saved) result = null;
  }
  if (!result) return reply({ error: __('Essa mensagem não está mais no chat.') });
  if (result.error) return reply({ error: result.error });
  if (!result.changed) return reply({ ok: true, on: result.on });
  if (message) chatChanged(room);
  emitChat(room, 'chat:reaction', { id: raw.id, emoji, name: user.name, on: result.on, reactions: result.reactions });
  reply({ ok: true, on: result.on });
}
// Liga ou desliga a reação de alguém numa mensagem (on: força um dos dois).
function applyReaction(socket, message, emoji, name, force) {
  const reactions = message.reactions || [];
  let entry = reactions.find((r) => r.emoji === emoji);
  const had = Boolean(entry && entry.names.includes(name));
  const on = typeof force === 'boolean' ? force : !had;
  if (on === had) return { on, changed: false };
  if (!allow(socket, 'chat-react', 15, 5000)) return { error: __('Aguarde um instante para reagir de novo.') };
  if (on && !entry) {
    if (reactions.length >= CHAT_REACTIONS_MAX) return { error: __('Essa mensagem já tem reações demais.') };
    reactions.push(entry = { emoji, names: [] });
  }
  if (on) entry.names.push(name);
  else {
    entry.names = entry.names.filter((n) => n !== name);
    if (!entry.names.length) reactions.splice(reactions.indexOf(entry), 1);
  }
  if (reactions.length) message.reactions = reactions;
  else delete message.reactions;
  return { on, changed: true, reactions: message.reactions || [] };
}

function chatEvents(socket) {
  socket.on('chat:send', (raw, ack) => sendChat(socket, raw, ack));
  socket.on('chat:edit', (raw, ack) => editChat(socket, raw, ack));
  socket.on('chat:react', (raw, ack) => reactChat(socket, raw, ack));
  socket.on('chat:delete', (raw, ack) => deleteChat(socket, raw, ack));
  socket.on('chat:typing', (raw) => typingChat(socket, raw));
  socket.on('chat:search', (raw, ack) => searchChat(socket, raw, ack));
  // Mandar um arquivo: { name, size } -> { ok, url, token }; os bytes vão por HTTP
  // (server/chat-files.js) e a resposta traz o { file } para o chat:send.
  socket.on('chat:file-permit', (raw, ack) => {
    if (typeof ack !== 'function') return;
    if (!users.has(socket.id)) return ack({ error: __('Entre na sala primeiro.') });
    if (!allow(socket, 'chat-file', 20, 60000)) return ack({ error: __('Aguarde um instante para mandar outro arquivo.') });
    ack(chatFiles.permit(socket, raw));
  });
  // Os comandos dos bots de uma sala, para completar o /: { room } -> { room, commands }.
  socket.on('chat:commands', (raw, ack) => {
    if (typeof ack !== 'function') return;
    const user = users.get(socket.id);
    if (!user) return ack({ error: __('Você não está na sala.') });
    const room = raw && raw.room !== undefined ? chatRoomFor(user, raw) : user.room;
    if (!room) return ack({ error: __('Essa sala não existe mais.') });
    const commands = commandCatalog(room).map(({ to, bot, command }) => ({ ...command, bot, to }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.bot.localeCompare(b.bot, 'pt-BR'));
    ack({ room, commands });
  });
  // As imagens do chat de uma sala ({ room }, o botão de imagens do chat), as mais novas
  // primeiro: as que a sala guarda e, num canal de texto, também as do histórico em arquivo.
  // Sem sala, de todas.
  socket.on('chat:images', async (raw, ack) => {
    if (typeof ack !== 'function') return;
    const user = users.get(socket.id);
    if (!user || user.bot) return ack({ error: __('Você não está na sala.') });
    if (!allow(socket, 'chat-images', 6, 10000)) return ack({ error: __('Aguarde um instante.') });
    const MAX = 300;
    const out = [];
    const only = typeof raw?.room === 'string' && (rooms.has(raw.room) || isDirect(raw.room)) ? chatRoomFor(user, raw) : null;
    if (!only && isDirect(raw?.room)) return ack({ images: [] });
    const add = (room, m) => {
      if (!m.image) return;
      for (const img of m.images?.length > 1 ? m.images : [m.image]) out.push({ id: m.id, url: img.url, width: img.width, height: img.height, name: m.name, at: m.at, room, roomName: rooms.get(room)?.name || '' });
    };
    const from = only ? [only] : rooms.list().map((r) => r.id);
    for (const id of from) for (const m of chats.get(id) || []) add(id, m);
    for (const id of from.filter(keepsAll)) {
      let before = chats.get(id)?.[0]?.id ?? Infinity;
      for (let i = 0; i < 40 && out.length < MAX * 2; i += 1) {
        const page = await chatArchive.page(id, before, 200);
        for (const m of page.messages) add(id, m);
        if (!page.more || !page.messages.length) break;
        before = page.messages[0].id;
      }
    }
    out.sort((a, b) => b.at - a.at);
    ack({ images: out.slice(0, MAX) });
  });
  // O histórico do chat de outra sala (gente; o bot só tem a dele): { room } -> { room, chat }.
  // Canal de texto e conversa direta: as últimas, ou as de antes de { before } ("carregar mais"),
  // e { more }. Em qualquer uma, { around: id } traz as que estão em volta de uma mensagem (um
  // resultado da busca), com { newer } se há mais novas, e { after } anda para a frente.
  socket.on('chat:history', async (raw, ack) => {
    if (typeof ack !== 'function') return;
    const user = users.get(socket.id);
    if (!user || user.bot) return ack({ error: __('Você não está na sala.') });
    const room = raw && typeof raw.room === 'string' ? chatRoomFor(user, raw) : null;
    if (!room) return ack({ error: __('Essa sala não existe mais.') });
    const [before, after, around] = ['before', 'after', 'around'].map((key) => (Number.isFinite(raw[key]) ? raw[key] : null));
    if ((before ?? after ?? around) !== null && !allow(socket, 'chat-page', 20, 10000)) return ack({ error: __('Aguarde um instante.') });
    if (around !== null) { const page = await pageAround(room, around); return ack({ room, chat: page.messages, more: page.more, newer: page.newer, around }); }
    if (after !== null) { const page = await newerPage(room, after); return ack({ room, chat: page.messages, newer: page.more, after }); }
    if (before === null && !keepsAll(room)) return ack({ room, chat: chatOf(room) });
    const page = await textPage(room, before);
    ack({ room, chat: page.messages, more: page.more, ...(before !== null ? { before } : {}) });
  });
}

// ---------- bots (BOTS.md) ----------
// Um bot entra com o token da administração (Socket.IO, auth.bot): aparece na lista
// com a etiqueta BOT, fala no chat e mostra o que está tocando. A voz (botv_) e a
// transmissão (bot_) chegam por WHIP no MediaMTX (obs.js).
const botVoices = new Set(); // ids dos bots com a voz no ar
const botVoiceState = (id) => ({ muted: false, deafened: false, path: `botv_${id}` });
function botUser(botId) {
  for (const u of users.values()) if (u.botId === botId) return u;
  return null;
}
// reason (vai pro bot em bot:removed antes de cair): token, deleted ou replaced.
function kickBot(botId, reason = 'deleted') {
  const user = botUser(botId);
  const socket = user && io.sockets.sockets.get(user.id);
  if (socket) { socket.emit('bot:removed', { reason }); removeUser(socket); socket.disconnect(true); }
  if (obs) { obs.kickPath(`bot_${botId}`); obs.kickPath(`botv_${botId}`); }
}
// A cor e a foto do bot (da administração) na pessoa dele na sala.
const hueOf = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (Math.round(h * 60) + 360) % 360;
};
function applyBotLook(user) {
  const bot = bots.get(user.botId);
  if (bot && bot.color) { user.color = bot.color; user.hue = hueOf(bot.color); }
  else { delete user.color; delete user.hue; }
  const photo = bot && bot.avatar ? bots.avatar(user.botId) : null;
  const next = photo ? storeAvatar(photo.buf, photo.type) : null;
  releaseAvatar(user.avatar);
  if (next) user.avatar = next;
  else delete user.avatar;
}
// Mudou na administração: com o nome novo, o bot reconecta (ele volta sozinho em 1 s,
// com o nome novo); cor e foto mudam na hora.
function refreshBot(botId, { renamed = false } = {}) {
  const user = botUser(botId);
  if (!user) return;
  const socket = io.sockets.sockets.get(user.id);
  if (renamed && socket) { removeUser(socket); socket.disconnect(true); return; }
  applyBotLook(user);
  toRoom(user.room).emit('user:updated', publicUser(user));
  roomsChanged();
}
// Capas mandadas como imagem (data:): ficam na memória e saem por /bot-cover/<hash>.
const botCovers = new Map(); // hash -> { type, data }
function storeCover(dataUrl) {
  const m = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) return null;
  const data = Buffer.from(m[2], 'base64');
  const hash = require('crypto').createHash('sha256').update(data).digest('hex').slice(0, 32);
  botCovers.delete(hash);
  botCovers.set(hash, { type: m[1], data });
  while (botCovers.size > 40) botCovers.delete(botCovers.keys().next().value);
  return `/bot-cover/${hash}`;
}
app.get('/bot-cover/:hash([0-9a-f]{32})', (req, res) => {
  const cover = botCovers.get(req.params.hash);
  if (!cover) return res.status(404).end();
  res.set({ 'Content-Type': cover.type, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff' }).send(cover.data);
});
function cleanNowPlaying(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
  const title = text(raw.title, 120);
  if (!title) return null;
  const num = (v) => (Number.isFinite(v) && v >= 0 && v <= 86400 ? Math.round(v * 10) / 10 : null);
  let cover = null;
  if (typeof raw.cover === 'string') {
    if (/^https:\/\/[^\s"'<>\\]{1,2000}$/.test(raw.cover)) cover = raw.cover;
    else if (raw.cover.length <= 400000) cover = storeCover(raw.cover);
  }
  return { title, artist: text(raw.artist, 120), album: text(raw.album, 120), cover, duration: num(raw.duration), position: num(raw.position) || 0,
    paused: raw.paused === true, at: Date.now() };
}
io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.bot;
  if (!token) return next();
  const bot = bots.verify(token);
  if (!bot) return next(new Error(lang.say(socket, __('Token de bot inválido.'))));
  socket.data.bot = bot;
  next();
});
function connectBot(socket) {
  const bot = socket.data.bot;
  const previous = botUser(bot.id); // o mesmo bot conectou de novo: derruba o antigo
  if (previous) {
    const old = io.sockets.sockets.get(previous.id);
    if (old) { old.emit('bot:removed', { reason: 'replaced' }); removeUser(old); old.disconnect(true); }
  }
  // A sala do bot vem da administração (sem sala ou se ela sumiu: a primeira).
  const room = bot.room && rooms.canEnter(bot.room) && !bot.room.startsWith('t_') ? bot.room : rooms.defaultId();
  const user = { id: socket.id, name: uniqueName(bot.name), sharing: false, bot: true, botId: bot.id, joinedAt: Date.now(), room };
  if (botVoices.has(bot.id)) user.voice = botVoiceState(bot.id);
  applyBotLook(user);
  if (moderation.muted(keysFor(user))) user.silenced = true;
  users.set(socket.id, user);
  socket.join(roomKey(room));
  socket.join(MEMBERS);
  socket.to(roomKey(room)).emit('user:joined', publicUser(user));
  bots.seen(bot.id);
  logEvent(`Bot ${user.name} entrou na sala ${rooms.get(room).name}`);
  if (obs) obs.refreshOwners();
  roomsChanged();
  const everyone = everyoneIn(room).filter((u) => u.id !== socket.id);
  socket.emit('bot:ready', { id: socket.id, name: user.name, users: everyone.map(publicUser), now: Date.now(), boot: BOOT_ID, room: rooms.get(room) });
  chatEvents(socket);
  scenes.attachBot(socket);
  // Os comandos do bot (a lista inteira; [] tira todos): { ok: true, commands } ou { error }.
  socket.on('bot:commands', (raw, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!users.has(socket.id)) return reply({ error: __('O bot não está na sala.') });
    if (!allow(socket, 'bot-commands', 5, 10000)) return reply({ error: __('Aguarde um instante para registrar os comandos de novo.') });
    const res = botCommands.cleanCommands(raw);
    if (res.error) return reply({ error: res.error });
    const had = Boolean(user.commands && user.commands.length);
    user.commands = res.commands.length ? res.commands : null;
    if (had || user.commands) commandsChanged(user.room);
    reply({ ok: true, commands: res.commands });
  });
  // Resposta: { ok: true, nowPlaying } (o que a sala mostra) ou { error }.
  socket.on('bot:now-playing', (info, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!users.has(socket.id)) return reply({ error: __('O bot não está na sala.') });
    if (!allow(socket, 'now-playing', 20, 10000)) return reply({ error: __('Muitas atualizações seguidas: no máximo 20 a cada 10 s.') });
    const next = info ? cleanNowPlaying(info) : null;
    if (info && !next) return reply({ error: __('Falta o title (o nome da música).') });
    user.nowPlaying = next;
    toRoom(user.room).emit('user:updated', publicUser(user));
    reply({ ok: true, nowPlaying: next });
  });
  socket.on('disconnect', () => {
    if (!users.has(socket.id)) return;
    removeUser(socket);
    logEvent(`Bot ${user.name} saiu da sala`);
    if (obs) obs.refreshOwners();
  });
}

function removeUser(socket, revokePublication = true) {
  galleryRelay.forget(socket.id);
  replay.forget(socket.id);
  guided.cancel(socket.id);
  diagnostics.forget(socket);
  monitor.left(socket.id);
  relaySelection.remove(socket.id);
  obsPublishers.detach(socket.id, revokePublication);
  assetUploads.revoke(socket);
  revokeControlFor(socket.id);
  const user = users.get(socket.id);
  if (user) {
    releaseAvatar(user.avatar);
    releaseAvatar(user.cursorImg);
    releaseAvatar(user.pingImg);
    releaseAvatar(user.frameImg);
  }
  if (user) { here.forget(user); fest.leave(user); }
  if (!users.delete(socket.id)) return;
  socket.leave(roomKey(user.room));
  socket.leave(MEMBERS);
  socket.leave(CHAT_WATCHERS);
  toRoom(user.room).emit('user:left', { id: socket.id });
  if (user.commands) commandsChanged(user.room);
  scenes.onLeave(user);
  youtube.onLeave(user, { dropped: !revokePublication });
  jellyfin.onLeave(user, { dropped: !revokePublication });
  // Caiu a conexão (revokePublication falso): a temporária espera um pouco a volta.
  rooms.vacated(user.room, { grace: !revokePublication });
  if (obs && user && user.account) obs.refreshOwners();
  directChanged(user.account);
  roomsChanged();
}

function listLanAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        addresses.push(iface.address);
      }
    }
  }
  return addresses;
}

io.on('connection', (socket) => {
  if (!connectionLimit.accept(socket)) { socket.disconnect(true); return; }
  guardSocket(socket, logEvent);
  if (socket.data.bot) { connectBot(socket); return; }
  diagnostics.attach(socket);
  guided.attach(socket);
  monitor.attach(socket);
  if (accountAuth) accountAuth.attach(socket);
  socket.on('relay:probe', (_payload, ack) => {
    if (typeof ack !== 'function') return;
    if (!users.has(socket.id) || !allow(socket, 'relay-probe', 1, 60000)) return ack(null);
    const quota = credentialLimiter.consume(addressKey(socket.handshake.address));
    if (!quota.allowed) return ack(null);
    const req = { get: name => socket.handshake.headers[name.toLowerCase()], secure: Boolean(socket.request.socket.encrypted) };
    ack(relaySelection.begin(socket.id, buildIceServers(req)));
  });
  socket.on('relay:report', report => {
    if (users.has(socket.id) && allow(socket, 'relay-report', 2, 60000)) relaySelection.report(socket.id, report);
  });
  socket.on('join', (payload, ack) => {
    if (typeof ack !== 'function') return;
    if (users.has(socket.id)) return ack({ error: __('Você já está na sala.') });
    // Com contas, o nick é o da conta (entrou antes com auth:login ou auth:resume).
    const account = accountAuth ? accountAuth.accountOf(socket) : null;
    if (accountAuth) {
      if (!account) return ack({ error: __('Entre com a sua conta.'), auth: true });
      if (account.root) return ack({ error: __('A conta Admin só abre a administração (/admin).'), auth: true });
      if (account.mustChange) return ack({ error: __('Crie a sua senha primeiro.'), auth: true });
    }
    const name = account ? account.nick : cleanName(payload && payload.name);
    if (!name) return ack({ error: __('Escolha um nick.') });
    const clientId = typeof payload.clientId === 'string' ? payload.clientId.slice(0, 64) : '';
    // Expulso por um tempo: volta quando acabar (a página mostra a hora, no relógio de quem lê).
    const keys = keysOf({ account: account?.id, clientId, name });
    const banned = moderation.banned(keys);
    if (banned) return ack({ error: __('Você foi expulso da sala. Tente de novo mais tarde.'), banned: { until: banned.until, by: banned.by } });
    const { maxUsers } = roomConfig.get();
    if (maxUsers && users.size >= maxUsers && !(account && account.admin)) return ack({ error: __('A sala está cheia (até {maxUsers} pessoas).', { maxUsers }) });

    // Uma conexão por conta (sem contas: o mesmo navegador/app, pelo clientId guardado lá, com
    // o mesmo nick), como no Discord: a nova fica e a antiga sai. Cobre a queda de rede e o F5 (o socket antigo
    // continua "vivo" aqui até o timeout de ping) e a mesma conta abrindo em outro lugar:
    // a pessoa não aparece duplicada nem com o nick trocado para "Nome (2)". A antiga recebe
    // o aviso e não tenta reconectar sozinha.
    for (const u of [...users.values()]) {
      if (!(account ? u.account === account.id : clientId && u.clientId === clientId && u.wanted === name)) continue;
      const old = io.sockets.sockets.get(u.id);
      if (!old || old.id === socket.id) continue;
      old.emit('session:replaced');
      removeUser(old, false);
      old.disconnect(true);
    }

    // A sala que a pessoa pediu (a última em que estava) ou a primeira.
    const room = typeof payload.room === 'string' && rooms.canEnter(payload.room) ? payload.room : rooms.defaultId();
    const user = { id: socket.id, name: uniqueName(name), wanted: name, sharing: false, clientId, joinedAt: Date.now(), room };
    if (account) {
      user.account = account.id;
      user.admin = Boolean(account.admin);
    }
    if (moderation.muted(keys)) user.silenced = true;
    const hue = cleanHue(payload.hue);
    if (hue !== null) user.hue = hue;
    const color = cleanColor(payload.color);
    if (color) user.color = color;
    const style = cleanStyle(payload.style);
    user.look = profileLook.normalize(payload.look);
    if (style) user.style = style;
    // Com contas, o perfil salvo no servidor vale (a página atualiza o dela com ele). Na
    // primeira vez, o que veio da página fica salvo.
    let profileRestored = false;
    if (account && profiles) {
      const saved = profiles.get(account.id);
      if (saved) { applySavedProfile(user, account.id, saved); profileRestored = true; }
      else profiles.save(account.id, profileFields(user));
    }
    users.set(socket.id, user);
    rooms.occupied(room);
    logEvent(`${user.name} entrou na sala ${rooms.get(room).name} (${clientAddress(socket)})`);
    socket.join(roomKey(room));
    socket.join(MEMBERS);
    socket.join(CHAT_WATCHERS);
    socket.to(roomKey(room)).emit('user:joined', publicUser(user));
    if (obs && user.account) obs.refreshOwners(); // o OBS dela (endereço antigo) já no ar: fica dela
    roomsChanged();
    ack({ me: { ...publicUser(user), admin: Boolean(user.admin) }, users: everyoneIn(room).map(publicUser), chat: chatOf(room), now: Date.now(), version: VERSION,
      settings: { ...publicSettings(), obs: obsOn() }, assetUpload: 1, obsPublication: obs ? 1 : 0, scenes: 1, room: rooms.get(room), rooms: roomsSummary(),
      profile: profileRestored ? 1 : 0, ...(direct && user.account ? { direct: directList(user) } : {}) });
    directChanged(user.account);
    monitor.joined(socket);
    scenes.onEnter(socket, user);
    youtube.onEnter(socket, user);
    jellyfin.onEnter(socket, user);
  });

  // Trocar de sala (ou criar uma temporária e já ir pra ela).
  socket.on('room:switch', (msg, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const user = users.get(socket.id);
    if (!user) return reply({ error: __('Você não está na sala.') });
    if (!msg || typeof msg.room !== 'string' || !rooms.has(msg.room)) return reply({ error: __('Essa sala não existe mais.') });
    if (!rooms.canEnter(msg.room)) return reply({ error: __('Canais de texto não têm voz nem transmissões.') });
    if (!allow(socket, 'room-switch', 12, 10000)) return reply({ error: __('Aguarde um instante para trocar de sala de novo.') });
    moveUser(socket, msg.room);
    reply({ ok: true, room: rooms.get(msg.room) });
  });
  socket.on('room:create', (msg, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const user = users.get(socket.id);
    if (!user) return reply({ error: __('Você não está na sala.') });
    if (!roomConfig.get().tempRooms) return reply({ error: __('Criar salas está desligado neste servidor.') });
    if (!allow(socket, 'room-create', 4, 60000)) return reply({ error: __('Aguarde um instante para criar outra sala.') });
    const made = rooms.createTemp(msg && msg.name, user.id, user.account ? `a:${user.account}` : addressKey(socket.handshake.address));
    if (made.error) return reply(made);
    logEvent(`${user.name} criou a sala temporária ${made.room.name}`);
    moveUser(socket, made.room.id, 'created');
    reply({ ok: true, room: made.room });
  });
  socket.on('obs:credentials', (previous, ack) => {
    if (typeof ack !== 'function') return;
    const user = users.get(socket.id);
    if (!obs || !user || !allow(socket, 'obs-credentials', 8, 10000)) return ack({ error: __('Publicação OBS indisponível. Entre na sala e tente novamente.') });
    const refused = obsRefusal(user);
    if (refused) return ack({ error: refused.error });
    ack(obsPublishers.issue({ user, previous }));
  });
  // Quem assiste precisa de um quadro-chave: começou a assistir ou perdeu um pedaço do vídeo.
  socket.on('obs:need-key', (msg) => {
    const user = users.get(socket.id), path = msg?.stream;
    if (!obs || !user || typeof path !== 'string' || !allow(socket, 'obs-need-key', 30, 10000)) return;
    const owner = users.get(obs.list().find((s) => s.stream === path)?.ownerId);
    if (owner && owner.room === user.room) askKeyframe(path);
  });
  // A câmera (app do PC: a do computador ou a do celular) numa publicação só dela, que fica
  // no ar junto com a da tela.
  socket.on('obs:camera-credentials', (previous, ack) => {
    if (typeof ack !== 'function') return;
    const user = users.get(socket.id);
    if (!obs || !user || !allow(socket, 'obs-credentials', 8, 10000)) return ack({ error: __('Câmera indisponível. Entre na sala e tente de novo.') });
    const refused = obsRefusal(user);
    if (refused) return ack({ error: refused.error });
    ack(obsPublishers.issue({ user, previous, slot: 'camera' }));
  });

  // startedAt: quando a pessoa começou a transmitir, pra não zerar o tempo ao vivo
  // quando ela reconecta no meio da transmissão.
  socket.on('share', (sharing, startedAt) => {
    const user = users.get(socket.id);
    if (!user) return;
    if (sharing && !user.sharing && sharingRefused(user)) {
      socket.emit('share:refused', { reason: __('Nesta sala só contas com administração transmitem.') });
      return;
    }
    user.sharing = Boolean(sharing);
    const now = Date.now();
    user.since = user.sharing
      ? (Number.isFinite(startedAt) && startedAt <= now && now - startedAt < 86400000 ? startedAt : now)
      : null;
    if (!user.sharing) remoteControl.revokeStream(user.id);
    socket.to(roomKey(user.room)).emit('user:updated', publicUser(user));
    roomsChanged();
  });

  // Perfil: a cor escolhida (null volta pra cor automática do nick) e/ou o estilo do
  // mouse e das marcações (null volta pro padrão). Só muda o que veio na mensagem.
  socket.on('profile', (msg) => {
    const user = users.get(socket.id);
    if (!user || !msg || typeof msg !== 'object' || !allow(socket, 'profile', 20, 10000)) return;
    if ('hue' in msg || 'color' in msg) {
      const hue = cleanHue(msg.hue);
      if (hue === null) delete user.hue;
      else user.hue = hue;
      const color = cleanColor(msg.color);
      if (color === null) delete user.color;
      else user.color = color;
    }
    if ('style' in msg) {
      const style = cleanStyle(msg.style);
      if (style) user.style = style;
      else delete user.style;
    }
    if ('look' in msg) user.look = profileLook.normalize(msg.look);
    if (user.account && profiles) profiles.save(user.account, profileFields(user));
    socket.to(roomKey(user.room)).emit('user:updated', publicUser(user));
    if ('hue' in msg || 'color' in msg) roomsChanged();
  });

  // Foto de perfil: os bytes da imagem (ou null pra tirar).
  const updateAvatar = (data, ack, charge = true) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const user = users.get(socket.id);
    if (!user) return reply({ error: __('Você não está na sala.') });
    if (charge && !allow(socket, 'avatar', 6, 60000)) return reply({ error: __('Aguarde um instante para trocar a foto de novo.') });
    let hash = null;
    let image = null;
    if (data != null) {
      const buf = Buffer.isBuffer(data) ? data : data instanceof ArrayBuffer ? Buffer.from(data) : null;
      if (!buf || !buf.length) return reply({ error: __('Não foi possível ler a foto.') });
      if (buf.length > AVATAR_MAX_BYTES) return reply({ error: __('A foto passa de 5 MB.') });
      const type = avatarType(buf);
      if (!type) return reply({ error: __('Use uma foto PNG, JPG, WebP ou GIF.') });
      hash = storeAvatar(buf, type);
      image = { buf, type };
    }
    if (user.account && profiles) {
      if (image) profiles.saveImage(user.account, 'avatar', image.buf, image.type);
      else profiles.removeImage(user.account, 'avatar');
    }
    if (charge) assetUploads.cancel(socket, 'avatar');
    releaseAvatar(user.avatar);
    if (hash) user.avatar = hash;
    else delete user.avatar;
    socket.to(roomKey(user.room)).emit('user:updated', publicUser(user));
    roomsChanged();
    reply({ ok: true, avatar: hash ? `/avatar/${hash}` : null });
  };
  socket.on('avatar', (data, ack) => updateAvatar(data, ack));

  // Imagens próprias (a setinha, o ping e a moldura da foto): PNG, GIF, WebP ou JPG pequenos
  // (o navegador já reduz e converte .cur/.ani). Ficam junto das fotos de perfil.
  const updateFxImage = (msg, ack, charge = true) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    const user = users.get(socket.id);
    if (!user) return reply({ error: __('Você não está na sala.') });
    const kind = msg && msg.kind;
    const own = typeof kind === 'string' && Object.hasOwn(OWN_IMAGES, kind) ? OWN_IMAGES[kind] : null;
    if (!own) return reply({ error: __('Tipo de imagem inválido.') });
    if (charge && !allow(socket, 'fx-image', 12, 60000)) return reply({ error: __('Aguarde um instante para trocar a imagem de novo.') });
    let hash = null;
    let image = null;
    if (msg.data != null) {
      const buf = Buffer.isBuffer(msg.data) ? msg.data : msg.data instanceof ArrayBuffer ? Buffer.from(msg.data) : null;
      if (!buf || !buf.length) return reply({ error: __('Não foi possível ler a imagem.') });
      if (buf.length > FX_IMAGE_MAX_BYTES) return reply({ error: __('A imagem passa de 2 MB.') });
      const type = avatarType(buf);
      if (!type) return reply({ error: __('Use PNG, GIF, WebP ou JPG.') });
      const size = imageSize(buf, type);
      if (!size || size[0] > own.side || size[1] > own.side) return reply({ error: __('A imagem pode ter até {side} px de lado.', { side: own.side }) });
      hash = storeAvatar(buf, type);
      image = { buf, type };
    }
    if (user.account && profiles) {
      if (image) profiles.saveImage(user.account, kind, image.buf, image.type);
      else profiles.removeImage(user.account, kind);
    }
    const field = own.field;
    if (charge) assetUploads.cancel(socket, kind);
    releaseAvatar(user[field]);
    if (hash) user[field] = hash;
    else delete user[field];
    socket.to(roomKey(user.room)).emit('user:updated', publicUser(user));
    reply({ ok: true, url: hash ? `/avatar/${hash}` : null });
  };
  socket.on('fx:image', (msg, ack) => updateFxImage(msg, ack));
  // "Jogando X" (o app manda o jogo na frente; null: parou): aparece na lista da sala.
  // Galeria: o app avisa se tem pasta (a lista de pessoas mostra "Ver galeria").
  socket.on('gallery:state', (raw) => {
    const user = users.get(socket.id);
    if (!user || !allow(socket, 'gallery-state', 10, 60000)) return;
    const on = Boolean(raw && raw.on === true);
    if (Boolean(user.gallery) === on) return;
    if (on) user.gallery = true; else { delete user.gallery; galleryRelay.off(socket.id); }
    toRoom(user.room).emit('user:updated', publicUser(user));
  });
  galleryRelay.attach(socket, allow);
  replay.attach(socket, allow);
  diag.attach(socket, allow);
  socket.on('presence', (raw) => {
    const user = users.get(socket.id);
    if (!user || !allow(socket, 'presence', 10, 60000)) return;
    const name = raw && typeof raw.playing === 'string' ? raw.playing.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    if ((user.playing || '') === name) return;
    if (name) user.playing = name; else delete user.playing;
    toRoom(user.room).emit('user:updated', publicUser(user));
    roomsChanged();
  });
  // Trocar transmissão: a captura do app mudou de fonte sem parar (jogo ou programa, e o nome).
  socket.on('obs:source', (raw) => {
    const user = users.get(socket.id);
    if (!user || !obs || !raw || typeof raw !== 'object' || !allow(socket, 'obs-source', 20, 60000)) return;
    const stream = obs.retitle(user.id, { source: raw.source === 'game' ? 'game' : 'app', title: typeof raw.title === 'string' ? raw.title : '' });
    const room = stream && streamRooms.get(stream.id);
    if (room) toRoom(room).emit('user:updated', publicUser(stream));
  });
  socket.on('asset:permit', (kind, ack) => {
    if (typeof ack !== 'function') return;
    // Imagem de cena: só com o editor de uma cena aberto.
    if (kind === 'scene') {
      if (!users.has(socket.id) || !scenes.editing(socket)) return ack({ error: __('Abra a cena para mandar imagens.') });
      if (!allow(socket, 'scene-image', 20, 60000)) return ack({ error: __('Aguarde um instante para mandar outra imagem.') });
      return ack(assetUploads.issue(socket, 'scene', (data) => scenes.storeAsset(data)));
    }
    // Imagem do chat: guarda e devolve { url, width, height } para mandar no chat:send.
    if (kind === 'chat') {
      if (!users.has(socket.id)) return ack({ error: __('Entre na sala primeiro.') });
      if (!allow(socket, 'chat-image', 10, 60000)) return ack({ error: __('Aguarde um instante para mandar outra imagem.') });
      return ack(assetUploads.issue(socket, 'chat', (data) => chatImages.store(data)));
    }
    if (!users.has(socket.id) || !['avatar', 'cursor', 'ping', 'frame'].includes(kind)) return ack({ error: __('Upload inválido.') });
    if (!allow(socket, kind === 'avatar' ? 'avatar' : 'fx-image', kind === 'avatar' ? 6 : 12, 60000)) return ack({ error: __('Aguarde um instante para trocar a imagem de novo.') });
    ack(assetUploads.issue(socket, kind, data => {
      let result;
      const reply = value => { result = value; };
      if (kind === 'avatar') updateAvatar(data, reply, false);
      else updateFxImage({ kind, data }, reply, false);
      return result;
    }));
  });

  chatEvents(socket);
  directEvents(socket);
  moderationEvents(socket);
  scenes.attach(socket);
  youtube.attach(socket);
  jellyfin.attach(socket);

  // Uma transmissão no ar na sala de quem mandou, um YouTube (yt:<id>) ou um Jellyfin juntos (jf:<id>).
  const isLive = (id) => {
    const me = users.get(socket.id);
    if (typeof id !== 'string' || !me) return false;
    if (id.startsWith('yt:')) return youtube.marks(id.slice(3), me.room);
    if (id.startsWith('jf:')) return jellyfin.marks(id.slice(3), me.room);
    const user = users.get(id);
    if (user) return user.sharing && user.room === me.room;
    return streamRooms.get(id) === me.room;
  };

  // Emoji que sobe por cima da transmissão, pra todo mundo que está vendo.
  socket.on('react', (msg) => {
    const user = users.get(socket.id);
    if (!user || !msg || !isLive(msg.stream)) return;
    const emoji = cleanEmoji(msg.emoji);
    if (!emoji || !allow(socket, 'react', 12, 3000)) return;
    toRoom(user.room).emit('react', { stream: msg.stream, emoji, name: user.name });
  });

  // Chat de voz: o áudio vai direto entre as pessoas (pelo relay de sinalização); aqui
  // só fica quem está na voz e se está mudo, pra todo mundo ver.
  socket.on('voice:join', (state) => {
    const user = users.get(socket.id);
    if (!user || !allow(socket, 'voice', 20, 10000)) return;
    const first = !user.voice;
    user.voice = voiceState(state);
    if (first) logEvent(`${user.name} entrou na voz`);
    socket.to(roomKey(user.room)).emit('user:updated', publicUser(user));
    roomsChanged();
  });

  socket.on('voice:state', (state) => {
    const user = users.get(socket.id);
    if (!user || !user.voice || !allow(socket, 'voice', 20, 10000)) return;
    user.voice = voiceState(state);
    socket.to(roomKey(user.room)).emit('user:updated', publicUser(user));
    roomsChanged();
  });

  socket.on('voice:leave', () => {
    const user = users.get(socket.id);
    if (!user || !user.voice) return;
    user.voice = null;
    logEvent(`${user.name} saiu da voz`);
    socket.to(roomKey(user.room)).emit('user:updated', publicUser(user));
    roomsChanged();
  });



  // Desenho ao vivo por cima da transmissão: o traço chega em pedaços (pontos de 0 a 1,
  // [x, y, x, y...]) enquanto a pessoa ainda está desenhando. Quem transmite, rabiscando
  // a própria tela pelo app, não tem limite de ritmo, escolhe a cor (color, #rrggbb; ou
  // hue de 0 a 359, -1 pra branco) e o traço fica (hold) até ela limpar ou sair do modo
  // desenho.
  socket.on('draw', (msg) => {
    const user = users.get(socket.id);
    if (!user || !msg || !isLive(msg.stream) || typeof msg.id !== 'string' || msg.id.length > 32) return;
    const { points } = msg;
    if (!Array.isArray(points) || points.length > 128 || points.length % 2) return;
    if (!points.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) return;
    const owner = ownsStream(user, msg.stream);
    if (!owner && !allow(socket, 'draw', 80, 2000)) return;
    const out = { stream: msg.stream, id: msg.id, points, end: Boolean(msg.end), name: user.name };
    // hold 'alt': quem assiste ainda segura o Alt (o traço fica até soltar). true: quem
    // transmite, no modo desenho (fica até desfazer/limpar).
    if (msg.hold === 'alt') out.hold = 'alt';
    else if (owner && msg.hold) out.hold = true;
    if (msg.arrow === true) out.arrow = true; // Alt + Shift: o traço termina numa flecha
    if (owner && Number.isInteger(msg.hue) && msg.hue >= -1 && msg.hue < 360) out.hue = msg.hue;
    if (owner && cleanColor(msg.color)) out.color = cleanColor(msg.color);
    socket.to(roomKey(user.room)).emit('draw', out);
  });

  // Desfazer um traço / limpar os traços que ficaram: só quem transmite, na própria.
  socket.on('draw:undo', (msg) => {
    const user = users.get(socket.id);
    if (!user || !msg || typeof msg.id !== 'string' || msg.id.length > 32 || !ownsStream(user, msg.stream)) return;
    socket.to(roomKey(user.room)).emit('draw:undo', { stream: msg.stream, id: msg.id, name: user.name });
  });

  socket.on('draw:clear', (msg) => {
    const user = users.get(socket.id);
    if (!user || !msg || !ownsStream(user, msg.stream)) return;
    socket.to(roomKey(user.room)).emit('draw:clear', { stream: msg.stream, name: user.name });
  });

  // Soltou o Alt: os rabiscos que a pessoa fez segurando o Alt somem, pra todo mundo.
  socket.on('draw:release', () => {
    const user = users.get(socket.id);
    if (!user || !allow(socket, 'draw-release', 20, 5000)) return;
    socket.to(roomKey(user.room)).emit('draw:release', { name: user.name });
  });

  const unit = (v) => Number.isFinite(v) && v >= 0 && v <= 1;
  // sleft/sright: rolagem pros lados (Shift + rodinha, touchpad).
  const CLICKS = new Set(['left', 'middle', 'right', 'up', 'down', 'sleft', 'sright']);

  // O mouse pelo app (here.js): o que a pessoa está vendo e onde está o mouse dela.
  socket.on('here:views', (list) => { const user = users.get(socket.id); if (user && allow(socket, 'here-views', 30, 5000)) here.views(user, list); });
  socket.on('here', (msg) => {
    const user = users.get(socket.id);
    if (!user || !msg) return;
    if (msg.gone) { here.gone(user); return; }
    if (allow(socket, 'here', 40, 1000)) here.move(user, msg);
  });

  // A data festiva (fest.js): entrar no mundo da sala e o que a pessoa faz nele.
  socket.on('fest:join', (festival) => { const user = users.get(socket.id); if (!user || !allow(socket, 'fest-join', 12, 10000)) return; if (festival) fest.join(user, festival); else fest.leave(user); });
  socket.on('fest:do', (op, ack) => { const user = users.get(socket.id); const id = user && allow(socket, 'fest', 90, 1000) ? fest.act(user, op) : null; if (typeof ack === 'function') ack(id); });

  // Mouse de quem assiste passando por cima da transmissão: vai pra sala toda (quem
  // assiste vê nos quadros; quem transmite, pelo app, vê na tela dela).
  socket.on('cursor', (msg) => {
    const user = users.get(socket.id);
    if (!user || !msg || typeof msg.stream !== 'string') return;
    if (!msg.gone && !(unit(msg.x) && unit(msg.y))) return;
    if (!allow(socket, 'cursor', 60, 1000)) return;
    const out = msg.gone
      ? { stream: msg.stream, id: socket.id, name: user.name, gone: true }
      : { stream: msg.stream, id: socket.id, name: user.name, x: msg.x, y: msg.y };
    // Clique (esquerdo, rodinha, direito) ou rolagem: vira uma animaçãozinha no mouse.
    if (!msg.gone && CLICKS.has(msg.click)) out.click = msg.click;
    socket.to(roomKey(user.room)).emit('cursor', out);
  });

  socket.on('obs:direct',msg=>{
    if(!msg || !users.has(socket.id) || !allow(socket,'obs-direct',40,10000))return;
    const ownerSide=msg.type==='offer', target=users.get(msg.to), source=users.get(socket.id);
    if(!target)return;
    const owner=ownerSide?source:target, player=ownerSide?target:source;
    const grant=owner.controls?.get(player.id);
    if(!grant?.devices.gamepad || grant.session!==msg.session || grant.stream!==msg.stream ||
      grant.stream===owner.id || !ownsStream(owner,grant.stream))return;
    if(!['offer','answer','watch','stop'].includes(msg.type))return;
    if(['offer','answer'].includes(msg.type) && (typeof msg.sdp!=='string'||msg.sdp.length>65536))return;
    io.to(target.id).emit('obs:direct',{from:socket.id,type:msg.type,stream:grant.stream,session:grant.session,
      attempt:typeof msg.attempt==='string'?msg.attempt.slice(0,60):'',sdp:['offer','answer'].includes(msg.type)?msg.sdp:undefined});
  });
  remoteControl.attach(socket);

  // A hora do servidor (ms), pra sala acertar o relógio dela descontando a ida e volta.
  socket.on('clock', (_msg, ack) => {
    if (typeof ack !== 'function' || !allow(socket, 'clock', 12, 10000)) return;
    ack(Date.now());
  });

  // "Olha aqui": um ponto na imagem (x e y de 0 a 1), pra todo mundo que está vendo.
  socket.on('ping', (msg) => {
    const user = users.get(socket.id);
    if (!user || !msg || !isLive(msg.stream)) return;
    const { x, y } = msg;
    if (![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) return;
    if (!allow(socket, 'ping', 4, 2000)) return;
    toRoom(user.room).emit('ping', { stream: msg.stream, x, y, name: user.name });
  });

  // Relay ponto a ponto da sinalização WebRTC (watch/offer/answer/candidate/...).
  socket.on('signal', (msg) => {
    if (!users.has(socket.id) || !msg || typeof msg.to !== 'string' || msg.to.length > 128 || !users.has(msg.to)
      || users.get(msg.to).room !== users.get(socket.id).room || !allow(socket, 'signal', 400, 1000)) return;
    const data = signaling.clean(msg.data);
    if (data) io.to(msg.to).emit('signal', { from: socket.id, address: clientAddress(socket), data });
  });

  socket.on('leave', () => removeUser(socket));
  socket.on('disconnect', reason => removeUser(socket, !['transport close', 'transport error', 'ping timeout'].includes(reason)));
});

// Com contas: a conta Admin, com a senha do ADMIN_PASSWORD ou, sem ele, uma senha aleatória no
// log na primeira vez (ADMIN_RESET_PASSWORD=1 dá outra).
if (accounts && obsAuth.enabled) logEvent('AVISO: com ACCOUNTS=on, o endereço antigo do OBS usa a chave de cada conta; o OBS_PUBLISH_TOKEN fica sem uso.');
if (process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length < 16)
  logEvent(accounts ? 'AVISO: o ADMIN_PASSWORD, a senha da conta Admin, tem menos de 16 caracteres. Use uma senha aleatória maior.'
    : 'AVISO: o ADMIN_PASSWORD tem menos de 16 caracteres. Use uma senha aleatória maior ou ligue as contas (ACCOUNTS=on).');
if (!accounts) logEvent('AVISO: as contas estão desligadas. Com o servidor na internet, qualquer pessoa entra na sala: ligue ACCOUNTS=on.');
if (accounts) accounts.ensureRoot({ reset: process.env.ADMIN_RESET_PASSWORD === '1', fixed: process.env.ADMIN_PASSWORD || null }).catch((err) => logEvent(`ERRO criando a conta Admin: ${err.message}`));

server.listen(PORT, HOST, () => {
  if (process.env.WSS_PUBLIC_TIME !== '0') publicTime.start();
  const scheme = useHttps ? 'https' : 'http';
  console.log(`Web Screen Share, versão ${VERSION}`);
  console.log(`Servidor rodando em ${scheme}://${HOST}:${PORT}`);
  // Sem "<...>" nas mensagens: o visualizador de logs do CasaOS some com isso.
  const certNames = certificate ? certificate.names : [];
  if (certNames.length > 0) {
    console.log(`  - Acesse por ${scheme}://${certNames[0]}:${DISPLAY_PORT}/ (o nome do certificado)`);
  } else if (process.env.IN_CONTAINER) {
    // Os IPs de dentro do container (172.x) não servem pra quem está fora.
    console.log(`  - Acesse pelo IP ou nome do servidor, na porta publicada (ex.: ${scheme}://IP-DO-NAS:${DISPLAY_PORT}/)`);
  } else {
    console.log(`  - Neste PC: ${scheme}://localhost:${PORT}/`);
    const lan = listLanAddresses();
    if (lan.length > 0) {
      console.log('  - De outros dispositivos na LAN/Tailscale, use um dos endereços abaixo:');
      for (const addr of lan) {
        console.log(`      ${scheme}://${addr}:${PORT}/`);
      }
    }
  }
  if (!useHttps) {
    console.log('  (Sem HTTPS: só quem abrir via localhost consegue compartilhar a tela. Pra');
    console.log('   outros PCs também transmitirem, veja no README como gerar um certificado');
    console.log('   com `tailscale cert`.)');
  }
  if (PUBLIC_PORT) console.log(`  (PUBLIC_PORT=${PUBLIC_PORT}: o TURN vai direto nessa porta, mesmo com a página aberta por um proxy.)`);
  if (LOCAL_TURN_SECRET) checkLocalTurn();
  if (obs) checkObs();
});

async function checkObs(attempt = 1) {
  if (await obs.ready()) {
    const host = `${certificate && certificate.names[0] ? certificate.names[0] : 'IP-DO-NAS'}:${DISPLAY_PORT}`;
    console.log('Transmissão pelo OBS ativa: entre na sala e abra OBS para copiar seu endereço e Bearer Token individuais.');
  } else if (attempt < 10) {
    setTimeout(() => checkObs(attempt + 1), 1000);
  } else {
    console.log('AVISO: o servidor de mídia do OBS (MediaMTX) não respondeu; transmitir pelo OBS não vai funcionar.');
  }
}

// Kit de bot do Web Screen Share (Node 18+). Com o token criado na administração (/admin >
// Bots), o bot:
// - entra na sala (aparece na lista com a etiqueta BOT), lê e manda mensagens no chat,
//   responde, edita as suas e reage com emoji;
// - entra na voz com áudio (todo mundo que está na voz ouve, com o volume de cada um);
// - transmite vídeo (ex.: um visualizador de áudio), como uma transmissão da sala;
// - mostra o que está tocando (capa, nome, artista e o tempo) pra todo mundo;
// - registra comandos com / (a sala completa enquanto a pessoa digita) e recebe cada uso
//   já com as opções separadas; responde pra todos ou só pra quem usou.
//
// Áudio e vídeo entram por RTP numa porta local: o ffmpeg (ou outro programa) manda pra
// 127.0.0.1:<porta> e o kit repassa pro servidor por WebRTC (WHIP), como o OBS.
//   Voz:   Opus 48 kHz, payload 111.   Vídeo: H.264 (packetization-mode 1), payload 96.
// A referência completa (eventos, formatos, limites e erros) está no API.md.
const dgram = require('node:dgram');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { createPacer } = require('./pacer');

const AUDIO_PT = 111;
const VIDEO_PT = 96;
const SILENCE = Buffer.from([0xf8, 0xff, 0xfe]); // 20 ms de silêncio (Opus)
// SPS, PPS e um quadro preto de 64x64 (H.264 baseline).
const BLACK = ['Z0LAH9kEJsBEAAADAAQAAAMACDxgySA=', 'aMuDyyA=', 'ZYiEBX///w9FAAFC3ycnJ1111111111114A='].map((b) => Buffer.from(b, 'base64'));
const CHAT_MAX = 500;

function iceForNative(list) {
  const out = [];
  for (const row of Array.isArray(list) ? list : []) {
    for (const url of [].concat(row && row.urls || [])) {
      const m = /^(stun|turn|turns):(?:\/\/)?(\[[^\]]+\]|[^:?/]+)(?::(\d+))?(?:\?transport=(udp|tcp))?$/.exec(String(url));
      if (!m) continue;
      if (m[1] === 'stun') { out.push(url); continue; }
      out.push({ hostname: m[2].replace(/^\[|\]$/g, ''), port: Number(m[3] || (m[1] === 'turns' ? 5349 : 3478)),
        username: String(row.username || ''), password: String(row.credential || ''),
        relayType: m[1] === 'turns' ? 'TurnTls' : m[4] === 'tcp' ? 'TurnTcp' : 'TurnUdp' });
    }
  }
  return out;
}

// Erro do servidor com o status HTTP (401: token inválido; 403: sessão de outro bot...).
class WssBotError extends Error {
  constructor(message, status) { super(message); this.name = 'WssBotError'; this.status = status; }
}

class WssBot extends EventEmitter {
  // server: o endereço da sala (o mesmo do navegador). token: o da administração.
  // insecure: aceita o certificado autoassinado da imagem Docker (sem o do Tailscale).
  constructor({ server, token, insecure = false } = {}) {
    super();
    if (!server || !token) throw new WssBotError('Informe server e token.');
    this.server = new URL(server).origin;
    this.token = token;
    this.insecure = insecure;
    this.socket = null;
    this.me = null;
    this.users = new Map(); // id -> pessoa da sala (o próprio bot fica de fora)
    this.serverOffset = 0; // relógio do servidor - o daqui (ms)
    this.removed = null; // motivo, depois de bot:removed
    this.sessions = { voice: null, stream: null };
    this.lastNowPlaying = null; // { info, at }: o bot reenvia ao reconectar
    this.voiceLane = null; // a trilha da voz (pra ver se o som está chegando)
    this.voiceAnchor = null; // um "tocando agora" mandado com a voz em silêncio
    this.boot = null; // id do início do servidor (bot:ready)
    this.room = null; // { id, name }: a sala do bot
    this.registered = null; // os comandos (o kit registra de novo a cada volta)
  }

  request(method, route, { body, type, json = false } = {}) {
    const url = new URL(route, this.server);
    const lib = url.protocol === 'https:' ? https : http;
    const headers = { Authorization: `Bearer ${this.token}` };
    if (body !== undefined) { headers['Content-Type'] = type; headers['Content-Length'] = Buffer.byteLength(body); }
    return new Promise((resolve, reject) => {
      const req = lib.request(url, { method, headers, rejectUnauthorized: !this.insecure, timeout: 15000 }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed = null;
          if (json || /json/.test(res.headers['content-type'] || '')) { try { parsed = JSON.parse(text); } catch { /* texto */ } }
          resolve({ status: res.statusCode, headers: res.headers, text, json: parsed });
        });
      });
      req.on('timeout', () => req.destroy(new WssBotError('O servidor não respondeu.')));
      req.on('error', reject);
      if (body !== undefined) req.write(body);
      req.end();
    });
  }

  // Entra na sala. Resolve com { id, name } quando o servidor aceitar; rejeita com o token
  // errado. Caiu a conexão, o socket.io volta sozinho (e o kit refaz voz, transmissão e o
  // "tocando agora"); 'ready' avisa cada volta.
  connect() {
    if (this.socket) return Promise.reject(new WssBotError('connect() já foi chamado.'));
    const { io } = require('socket.io-client');
    return new Promise((resolve, reject) => {
      const socket = this.socket = io(this.server, { auth: { bot: this.token }, transports: ['websocket'], rejectUnauthorized: !this.insecure });
      let first = true;
      socket.on('bot:ready', (ready) => {
        this.me = { id: ready.id, name: ready.name };
        if (Number.isFinite(ready.now)) this.serverOffset = ready.now - Date.now();
        this.users = new Map((ready.users || []).map((u) => [u.id, u]));
        this.room = ready.room || null;
        const restarted = Boolean(this.boot) && ready.boot !== this.boot;
        this.boot = ready.boot;
        if (first) {
          first = false;
          resolve(this.me);
        } else {
          // Voltou: com o servidor reiniciado, a voz e a transmissão são refeitas na hora
          // (senão, só se a conexão delas caiu); o "tocando agora" vai de novo.
          for (const kind of ['voice', 'stream']) if (this.sessions[kind]) this.sessions[kind].reconnect(restarted);
          if (this.lastNowPlaying) this.nowPlaying(this.currentNowPlaying());
        }
        // A cada entrada (a primeira e as voltas): os comandos vão de novo.
        const waiting = this.commandWaiters || [];
        this.commandWaiters = [];
        if (this.registered) {
          this.ack('bot:commands', this.registered).then((res) => {
            for (const done of waiting) done(res);
            if (res.error && !waiting.length && this.listenerCount('error')) this.emit('error', new WssBotError(res.error));
          });
        } else for (const done of waiting) done({ ok: true, commands: [] });
        this.emit('ready', this.me);
      });
      socket.on('connect_error', (err) => {
        if (/token|bot/i.test(err.message)) {
          socket.close();
          const error = new WssBotError(err.message, 401);
          if (first) { first = false; reject(error); } else this.fail(error);
          return;
        }
        // Sem ouvinte, o 'error' derrubaria o processo; o socket.io tenta de novo sozinho.
        if (this.listenerCount('error')) this.emit('error', err);
      });
      socket.on('chat:message', (msg) => { if (msg && msg.name !== (this.me && this.me.name)) this.emit('chat', msg); });
      socket.on('bot:command', (command) => { if (command && command.name) this.emit('command', command); });
      socket.on('room:moved', (snap) => {
        if (!snap || !snap.room) return;
        this.room = snap.room;
        this.users = new Map((snap.users || []).filter((u) => u && u.id !== (this.me && this.me.id)).map((u) => [u.id, u]));
        this.emit('room-moved', { room: snap.room, users: [...this.users.values()], chat: snap.chat || [] });
      });
      socket.on('chat:edited', (edit) => { if (edit) this.emit('chat-edited', edit); });
      socket.on('chat:deleted', (gone) => { if (gone) this.emit('chat-deleted', gone); });
      socket.on('chat:reaction', (reaction) => { if (reaction) this.emit('reaction', reaction); });
      socket.on('user:joined', (u) => { if (u && u.id) { this.users.set(u.id, u); this.emit('user-joined', u); } });
      socket.on('user:updated', (u) => { if (u && u.id && this.users.has(u.id)) { this.users.set(u.id, u); this.emit('user-updated', u); } });
      socket.on('user:left', ({ id } = {}) => {
        const u = this.users.get(id);
        if (!u) return;
        this.users.delete(id);
        this.emit('user-left', u);
      });
      socket.on('bot:removed', ({ reason } = {}) => { this.removed = reason || 'deleted'; });
      socket.on('disconnect', (reason) => {
        this.emit('disconnect', reason);
        if (reason !== 'io server disconnect') return; // queda: o socket.io volta sozinho
        if (this.removed) {
          // Tirado da sala (token trocado, apagado, ou o mesmo bot entrou de outro lugar):
          // não volta, e a mídia para junto.
          this.stopMedia();
          this.emit('removed', this.removed);
          return;
        }
        // O servidor fechou ao parar (reiniciando, atualizando o container): o socket.io
        // não tenta de novo nesse caso; tenta como numa queda.
        setTimeout(() => { if (!socket.connected && !this.closed) socket.connect(); }, 1000);
      });
    });
  }

  fail(error) {
    this.stopMedia();
    if (this.listenerCount('error')) this.emit('error', error);
  }

  // Quem está na voz agora (sem bots).
  voiceUsers() {
    return [...this.users.values()].filter((u) => u.voice && !u.bot);
  }

  // Manda no chat. { replyTo: id } responde a uma mensagem; { private: true } (com o replyTo
  // de um comando) mostra só pra quem usou o comando. Resolve { ok: true, id } ou { error }
  // (nunca rejeita).
  say(text, { replyTo, private: only = false } = {}) {
    if (!this.socket || !this.socket.connected) return Promise.resolve({ error: 'Sem conexão com a sala.' });
    const clean = String(text ?? '').trim().slice(0, CHAT_MAX);
    if (!clean) return Promise.resolve({ error: 'Mensagem vazia.' });
    if (only) return this.ack('chat:send', { text: clean, replyTo, private: true });
    return this.ack('chat:send', Number.isFinite(replyTo) ? { text: clean, replyTo } : clean);
  }

  // Responde à mensagem ou ao comando (o objeto do evento ou o id). { private: true }: só
  // quem usou o comando vê.
  reply(message, text, options = {}) {
    return this.say(text, { ...options, replyTo: message && typeof message === 'object' ? message.id : message });
  }

  // Registra os comandos do bot (a lista inteira; [] tira todos). Resolve { ok: true, commands }
  // ou { error } (nunca rejeita). O kit registra de novo sozinho a cada volta.
  commands(list) {
    this.registered = Array.isArray(list) && list.length ? list : null;
    // Antes de entrar (ou sem conexão): registra ao entrar e resolve com a resposta de lá.
    if (!this.socket || !this.socket.connected || !this.me) return new Promise((resolve) => (this.commandWaiters || (this.commandWaiters = [])).push(resolve));
    return this.ack('bot:commands', Array.isArray(list) ? list : []);
  }

  // Reage com um emoji. Sem on: liga ou desliga; on true/false força. Resolve { ok, on } ou { error }.
  react(message, emoji, on) {
    if (!this.socket || !this.socket.connected) return Promise.resolve({ error: 'Sem conexão com a sala.' });
    const id = message && typeof message === 'object' ? message.id : message;
    return this.ack('chat:react', typeof on === 'boolean' ? { id, emoji, on } : { id, emoji });
  }

  // Cenas de quem colocou o bot de moderador. Resolve { owners: [{ id, name, live, scenes }] } ou { error }.
  scenes() {
    if (!this.socket || !this.socket.connected) return Promise.resolve({ error: 'Sem conexão com a sala.' });
    return this.ack('scene:list', {});
  }

  // Muda uma camada da cena de alguém: owner (id ou nick), layer (id ou nome) e
  // { text, visible, src, url, scene }. Sem scene, a que está no ar. Resolve { ok, layer } ou { error }.
  sceneLayer(owner, layer, change = {}) {
    if (!this.socket || !this.socket.connected) return Promise.resolve({ error: 'Sem conexão com a sala.' });
    const ownerRef = owner && typeof owner === 'object' ? owner.id : owner;
    const layerRef = layer && typeof layer === 'object' ? layer.id : layer;
    return this.ack('scene:layer', { ...change, owner: ownerRef, layer: layerRef });
  }

  // Manda uma imagem (Buffer PNG, JPG, WebP ou GIF, até 2 MB) para usar em sceneLayer({ src }).
  // Resolve { ok, url, width, height } ou { error }.
  sceneImage(buffer) {
    if (!this.socket || !this.socket.connected) return Promise.resolve({ error: 'Sem conexão com a sala.' });
    if (!Buffer.isBuffer(buffer)) return Promise.resolve({ error: 'Mande a imagem como Buffer.' });
    return this.ack('scene:image', buffer);
  }

  // Edita uma mensagem do próprio bot. Resolve { ok: true } ou { error }.
  edit(message, text) {
    if (!this.socket || !this.socket.connected) return Promise.resolve({ error: 'Sem conexão com a sala.' });
    const clean = String(text ?? '').trim().slice(0, CHAT_MAX);
    if (!clean) return Promise.resolve({ error: 'Mensagem vazia.' });
    return this.ack('chat:edit', { id: message && typeof message === 'object' ? message.id : message, text: clean });
  }

  // Apaga uma mensagem do próprio bot. Resolve { ok: true } ou { error }.
  delete(message) {
    if (!this.socket || !this.socket.connected) return Promise.resolve({ error: 'Sem conexão com a sala.' });
    return this.ack('chat:delete', { id: message && typeof message === 'object' ? message.id : message });
  }

  // "Fulano está digitando" na sala: some sozinho em 6 s ou quando a mensagem chega. on false tira.
  typing(on = true) {
    if (this.socket && this.socket.connected) this.socket.emit('chat:typing', { on: Boolean(on) });
  }

  // O que está tocando: { title, artist, album, cover (https://... ou data:image/...),
  // duration (s), position (s), paused }. null: some o banner. Resolve { ok, nowPlaying }
  // (o que a sala mostra; cover null se a capa não serviu) ou { error } (nunca rejeita).
  // Mandado com a voz em silêncio (o ffmpeg ainda abrindo a fonte: um link demora mais que
  // um arquivo), a posição vale de quando o som começa: o kit manda de novo no primeiro
  // pacote, e a letra e o tempo não ficam adiantados.
  nowPlaying(info) {
    const before = this.lastNowPlaying;
    this.lastNowPlaying = info ? { info: { ...info }, at: Date.now() } : null;
    // Uma música nova, ou a voz em silêncio (começando, voltando da pausa): a próxima fonte
    // de som (outro ffmpeg) é a dela.
    const lane = this.voiceLane;
    const fresh = info && !info.paused && lane && (Date.now() - lane.st.realAt > 150 || !before || before.info.title !== info.title);
    this.voiceAnchor = fresh ? { at: this.lastNowPlaying.at, src: lane.st.realSrc } : null;
    if (!this.socket || !this.socket.connected) return Promise.resolve({ error: 'Sem conexão com a sala (manda de novo ao voltar).' });
    return this.ack('bot:now-playing', info || null);
  }

  // O som da voz começou (o primeiro pacote de uma fonte; src: a dela).
  audioStarted(src) {
    const anchor = this.voiceAnchor;
    if (!anchor || src === anchor.src) return; // a mesma fonte de antes (voltou de uma falha)
    this.voiceAnchor = null;
    const last = this.lastNowPlaying;
    if (!last || last.at !== anchor.at) return;
    const late = Date.now() - anchor.at;
    if (late < 80 || late > 10000) return;
    last.at = Date.now();
    if (this.socket && this.socket.connected) this.ack('bot:now-playing', last.info).catch(() => {});
  }

  // O último "tocando agora" com a posição de agora (pra reenviar ao reconectar).
  currentNowPlaying() {
    const last = this.lastNowPlaying;
    if (!last) return null;
    const info = { ...last.info };
    if (!info.paused && Number.isFinite(info.position)) {
      info.position += (Date.now() - last.at) / 1000;
      if (Number.isFinite(info.duration)) info.position = Math.min(info.duration, info.position);
    }
    return info;
  }

  ack(event, payload) {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ error: 'O servidor não respondeu.' }), 10000);
      this.socket.emit(event, payload, (res) => { clearTimeout(timer); resolve(res || { error: 'Resposta vazia.' }); });
    });
  }

  // Voz: { port, payloadType }. Mande RTP Opus pra 127.0.0.1:port. Chamar de novo com a
  // voz ligada devolve a mesma porta.
  async joinVoice() {
    const session = this.sessions.voice || (this.sessions.voice = await this.publish('voice', '/bot/voice', { audio: true, video: false }));
    return { port: session.ports.audio, payloadType: AUDIO_PT };
  }
  async leaveVoice() { await this.end('voice'); }

  // Transmissão: { videoPort, videoPayloadType, audioPort?, audioPayloadType? }. Com a
  // transmissão ligada, devolve as mesmas portas (pra mudar o áudio, pare e comece de novo).
  async startStream({ audio = false } = {}) {
    const session = this.sessions.stream || (this.sessions.stream = await this.publish('stream', '/bot/stream', { audio, video: true }));
    const out = { videoPort: session.ports.video, videoPayloadType: VIDEO_PT };
    if (session.ports.audio) Object.assign(out, { audioPort: session.ports.audio, audioPayloadType: AUDIO_PT });
    return out;
  }
  async stopStream() { await this.end('stream'); }

  async end(kind) {
    const session = this.sessions[kind];
    this.sessions[kind] = null;
    if (kind === 'voice') this.voiceLane = null;
    if (session) await session.close();
  }

  stopMedia() {
    for (const kind of ['voice', 'stream']) this.end(kind).catch(() => {});
  }

  async close() {
    this.closed = true;
    await Promise.all([this.end('voice'), this.end('stream')]);
    if (this.socket) this.socket.close();
  }

  // Uma porta UDP local por trilha (fica a mesma enquanto a voz/transmissão estiver
  // ligada) e uma conexão WHIP pro servidor, refeita sozinha se cair.
  async publish(kind, route, { audio, video }) {
    const kit = this;
    const ndc = require('node-datachannel');
    const pacer = createPacer();
    const lanes = [];
    const ports = {};
    let closed = false;
    for (const media of [audio && 'audio', video && 'video'].filter(Boolean)) {
      const lane = { media, pt: media === 'audio' ? AUDIO_PT : VIDEO_PT, clock: media === 'audio' ? 48000 : 90000,
        ssrc: crypto.randomInt(1, 0xffffffff), track: null, config: null, sock: dgram.createSocket('udp4'),
        // Numeração contínua: cada ffmpeg (uma música, um retomar) começa com números
        // aleatórios, e o kit continua os do anterior (senão o servidor descarta o começo
        // como pacote velho). src: a origem atual (null: o próximo pacote começa outra).
        st: { src: null, seqOff: 0, tsOff: 0, lastSeq: crypto.randomInt(0, 0x10000), lastTs: crypto.randomInt(0, 2 ** 31),
          lastAt: 0, started: false, realAt: 0, realSrc: null, realSinceOpen: false } };
      lanes.push(lane);
      lane.sock.on('message', (msg) => onRtp(lane, msg));
      lane.sock.on('error', () => {});
      await new Promise((resolve) => lane.sock.bind(0, '127.0.0.1', resolve));
      ports[media] = lane.sock.address().port;
    }
    if (kind === 'voice') this.voiceLane = lanes.find((l) => l.media === 'audio') || null;

    const write = (lane, out) => {
      const { track, config } = lane;
      if (!track || !track.isOpen()) return;
      config.timestamp = out.readUInt32BE(4);
      try { track.sendMessageBinary(out); } catch { /* fechou */ }
    };
    function onRtp(lane, msg) {
      if (msg.length < 12 || msg[0] >> 6 !== 2 || (msg[1] >= 192 && msg[1] <= 223)) return; // só RTP
      const { st } = lane;
      const out = Buffer.from(msg);
      const src = out.readUInt32BE(8);
      const seq = out.readUInt16BE(2);
      const ts = out.readUInt32BE(4);
      if (src !== st.src) {
        if (st.started) {
          st.seqOff = (st.lastSeq + 1 - seq) & 0xffff;
          const gap = Math.max(1, Math.round(((Date.now() - st.lastAt) / 1000) * lane.clock));
          st.tsOff = (st.lastTs + gap - ts) >>> 0;
        }
        st.src = src;
        st.started = true;
        if (kind === 'voice' && lane.media === 'audio') kit.audioStarted(src);
      }
      st.lastSeq = (seq + st.seqOff) & 0xffff;
      st.lastTs = (ts + st.tsOff) >>> 0;
      st.lastAt = st.realAt = Date.now();
      st.realSrc = src;
      st.realSinceOpen = true;
      out.writeUInt16BE(st.lastSeq, 2);
      out.writeUInt32BE(st.lastTs, 4);
      out[1] = (out[1] & 0x80) | lane.pt;
      out.writeUInt32BE(lane.ssrc, 8);
      if (lane.media === 'video') pacer.push(out.length, () => write(lane, out)); else write(lane, out);
    }
    // Pacote do próprio kit (silêncio, quadro preto), na sequência do último.
    const own = (lane, payload, tsStep, marker) => {
      const { st } = lane;
      st.lastSeq = (st.lastSeq + 1) & 0xffff;
      st.lastTs = (st.lastTs + tsStep) >>> 0;
      st.lastAt = Date.now();
      st.started = true;
      st.src = null;
      const out = Buffer.alloc(12 + payload.length);
      out[0] = 0x80;
      out[1] = (marker ? 0x80 : 0) | lane.pt;
      out.writeUInt16BE(st.lastSeq, 2);
      out.writeUInt32BE(st.lastTs, 4);
      out.writeUInt32BE(lane.ssrc, 8);
      payload.copy(out, 12);
      write(lane, out);
    };
    // Sem nada chegando na porta, o servidor fecharia a trilha (ele espera o primeiro
    // pacote só uns 2 s): a voz manda silêncio (no começo, pausado, entre músicas) e a
    // transmissão, um quadro preto até o vídeo começar (de novo a cada reconexão).
    const timers = lanes.map((lane) => setInterval(() => {
      if (!lane.track || !lane.track.isOpen()) return;
      const { st } = lane;
      const now = Date.now();
      if (lane.media === 'audio') {
        if (now - st.realAt > 100) own(lane, SILENCE, st.lastAt ? Math.max(960, Math.round((now - st.lastAt) * 48)) : 960, false);
      } else if (!st.realSinceOpen && now - st.lastAt >= 500) {
        own(lane, BLACK[0], 45000, false);
        own(lane, BLACK[1], 0, false);
        own(lane, BLACK[2], 0, true);
      }
    }, lane.media === 'audio' ? 20 : 100));

    let pc = null;
    let location = null;
    let retryTimer = null;
    let opening = false; // uma tentativa por vez
    let attempt = 0;
    const media = (state, extra = {}) => this.emit('media', { kind, state, ...extra });

    const open = async () => {
      const iceRes = await this.request('GET', '/ice-servers', { json: true });
      if (iceRes.status === 401 || iceRes.status === 403) throw new WssBotError('Token de bot inválido.', iceRes.status);
      const conn = new ndc.PeerConnection('wss-bot', { iceServers: iceForNative(iceRes.json), disableAutoNegotiation: true, forceMediaTransport: true });
      lanes.forEach((lane, i) => {
        const desc = lane.media === 'audio' ? new ndc.Audio(String(i), 'SendOnly') : new ndc.Video(String(i), 'SendOnly');
        if (lane.media === 'audio') desc.addOpusCodec(AUDIO_PT); else desc.addH264Codec(VIDEO_PT);
        desc.addSSRC(lane.ssrc, 'wss-bot', 'wss-bot', lane.media);
        const track = conn.addTrack(desc);
        const config = new ndc.RtpPacketizationConfig(lane.ssrc, 'wss-bot', lane.pt, lane.clock);
        const reporter = new ndc.RtcpSrReporter(config);
        reporter.addToChain(new ndc.RtcpNackResponder(512));
        track.setMediaHandler(reporter);
        lane.next = { track, config };
      });
      let offer;
      try {
        offer = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => { const sdp = conn.localDescription()?.sdp; if (sdp) resolve(sdp); else reject(new WssBotError('ICE sem candidatos.')); }, 6000);
          conn.onGatheringStateChange((state) => { if (state === 'complete') { clearTimeout(timer); resolve(conn.localDescription().sdp); } });
          conn.setLocalDescription('offer');
        });
      } catch (err) { conn.close(); throw err; }
      if (closed) { conn.close(); return; }
      const res = await this.request('POST', route, { body: offer, type: 'application/sdp' }).catch((err) => { conn.close(); throw err; });
      if (res.status !== 201) {
        conn.close();
        throw new WssBotError(`O servidor recusou (${res.status}): ${(res.json && res.json.error) || res.text.slice(0, 200)}`, res.status);
      }
      if (closed) { conn.close(); this.request('DELETE', res.headers.location).catch(() => {}); return; }
      // Troca pra conexão nova (a antiga, se havia, já caiu ou foi substituída).
      const old = pc;
      pc = conn;
      location = res.headers.location || null;
      for (const lane of lanes) { Object.assign(lane, lane.next); lane.next = null; lane.st.realSinceOpen = false; }
      if (old) try { old.close(); } catch { /* já fechada */ }
      conn.onStateChange((state) => {
        if (pc !== conn || closed) return;
        if (state === 'connected') { attempt = 0; media('connected'); }
        if (state === 'failed' || state === 'closed') retry();
      });
      conn.setRemoteDescription(res.text, 'answer');
    };

    // Caiu: tenta de novo (1 s, 2 s, 4 s... até 30 s). Token recusado: desiste.
    const retry = (now = false) => {
      if (closed || retryTimer || opening) return;
      media('reconnecting');
      const delay = now ? 0 : Math.min(30000, 1000 * 2 ** attempt);
      attempt += 1;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        if (closed) return;
        opening = true;
        open().then(() => { opening = false; }, (err) => {
          opening = false;
          if (err.status === 401 || err.status === 403) {
            close(err);
            this.fail(err);
          } else retry();
        });
      }, delay);
    };

    const close = async (error) => {
      if (closed) return;
      closed = true;
      clearTimeout(retryTimer);
      for (const timer of timers) clearInterval(timer);
      pacer.close();
      for (const lane of lanes) { try { lane.sock.close(); } catch { /* já fechada */ } lane.track = null; }
      const conn = pc;
      pc = null;
      if (location) await this.request('DELETE', location).catch(() => {});
      if (conn) try { conn.close(); } catch { /* já fechada */ }
      media('closed', error ? { error } : {});
    };

    try {
      await open();
    } catch (err) {
      closed = true;
      for (const timer of timers) clearInterval(timer);
      pacer.close();
      for (const lane of lanes) try { lane.sock.close(); } catch { /* já fechada */ }
      throw err;
    }
    // reconnect(): o socket da sala voltou depois de cair (o servidor pode ter
    // reiniciado): refaz já, sem esperar a conexão antiga perceber que morreu.
    const reconnect = (force) => {
      if (closed) return;
      let state = 'closed';
      try { state = pc ? pc.state() : 'closed'; } catch { /* fechada */ }
      if (opening || (!force && (state === 'connected' || state === 'connecting' || retryTimer))) return;
      attempt = 0;
      clearTimeout(retryTimer);
      retryTimer = null;
      retry(true);
    };
    return { ports, close: () => close(), reconnect };
  }
}

module.exports = { WssBot, WssBotError, AUDIO_PT, VIDEO_PT };

// Kit de bot do Web Screen Share (Node 18+). Com o token criado na administração (/admin >
// Bots), o bot:
// - entra na sala (aparece na lista com a etiqueta BOT), lê e manda mensagens no chat;
// - entra na voz com áudio (todo mundo que está na voz ouve, com o volume de cada um);
// - transmite vídeo (ex.: um visualizador de áudio), como uma transmissão da sala;
// - mostra o que está tocando (capa, nome, artista e o tempo) pra todo mundo.
//
// Áudio e vídeo entram por RTP numa porta local: o ffmpeg (ou outro programa) manda pra
// 127.0.0.1:<porta> e o kit repassa pro servidor por WebRTC (WHIP), como o OBS.
//   Voz:   Opus 48 kHz, payload 111.   Vídeo: H.264 (packetization-mode 1), payload 96.
// Veja BOTS.md e exemplos/musica.js.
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

class WssBot extends EventEmitter {
  // server: o endereço da sala (o mesmo do navegador). token: o da administração.
  // insecure: aceita o certificado autoassinado da imagem Docker (sem o do Tailscale).
  constructor({ server, token, insecure = false }) {
    super();
    if (!server || !token) throw Error('Informe server e token.');
    this.server = new URL(server).origin;
    this.token = token;
    this.insecure = insecure;
    this.socket = null;
    this.me = null;
    this.sessions = { voice: null, stream: null };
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
          resolve({ status: res.statusCode, headers: res.headers, text, json: json ? (() => { try { return JSON.parse(text); } catch { return null; } })() : null });
        });
      });
      req.on('timeout', () => req.destroy(Error('O servidor não respondeu.')));
      req.on('error', reject);
      if (body !== undefined) req.write(body);
      req.end();
    });
  }

  // Entra na sala. Resolve com { id, name } quando o servidor aceitar.
  connect() {
    const { io } = require('socket.io-client');
    return new Promise((resolve, reject) => {
      const socket = this.socket = io(this.server, { auth: { bot: this.token }, transports: ['websocket'], rejectUnauthorized: !this.insecure });
      let first = true;
      socket.on('bot:ready', (me) => {
        this.me = me;
        this.emit('ready', me);
        if (first) { first = false; resolve(me); }
      });
      socket.on('connect_error', (err) => {
        if (first && /token|bot/i.test(err.message)) { first = false; socket.close(); reject(Error(err.message)); return; }
        // Sem ouvinte, o 'error' derrubaria o processo; o socket.io tenta de novo sozinho.
        if (this.listenerCount('error')) this.emit('error', err);
      });
      socket.on('chat:message', (msg) => { if (msg && msg.name !== (this.me && this.me.name)) this.emit('chat', msg); });
      socket.on('disconnect', (reason) => this.emit('disconnect', reason));
    });
  }

  say(text) {
    return new Promise((resolve) => this.socket.emit('chat:send', String(text).slice(0, 500), (res) => resolve(res)));
  }

  // O que está tocando: { title, artist, album, cover (https://... ou data:image/...),
  // duration (s), position (s), paused }. null: some o banner.
  nowPlaying(info) {
    this.socket.emit('bot:now-playing', info || null);
  }

  // Voz: { port, payloadType }. Mande RTP Opus pra 127.0.0.1:port.
  async joinVoice() {
    const session = await this.publish('/bot/voice', { audio: true, video: false });
    this.sessions.voice = session;
    return { port: session.ports.audio, payloadType: AUDIO_PT };
  }
  async leaveVoice() { await this.end('voice'); }

  // Transmissão: { videoPort, videoPayloadType, audioPort?, audioPayloadType? }.
  async startStream({ audio = false } = {}) {
    const session = await this.publish('/bot/stream', { audio, video: true });
    this.sessions.stream = session;
    return { videoPort: session.ports.video, videoPayloadType: VIDEO_PT, ...(audio ? { audioPort: session.ports.audio, audioPayloadType: AUDIO_PT } : {}) };
  }
  async stopStream() { await this.end('stream'); }

  async end(kind) {
    const session = this.sessions[kind];
    this.sessions[kind] = null;
    if (session) await session.close();
  }

  async close() {
    await Promise.all([this.end('voice'), this.end('stream')]);
    if (this.socket) this.socket.close();
  }

  // WHIP pro servidor + uma porta UDP local por trilha (o RTP que chega lá vai pra sala).
  async publish(route, { audio, video }) {
    const ndc = require('node-datachannel');
    const iceRes = await this.request('GET', '/ice-servers', { json: true });
    const pc = new ndc.PeerConnection('wss-bot', { iceServers: iceForNative(iceRes.json), disableAutoNegotiation: true, forceMediaTransport: true });
    const tracks = [];
    const add = (kind, mid) => {
      const ssrc = crypto.randomInt(1, 0xffffffff);
      const desc = kind === 'audio' ? new ndc.Audio(mid, 'SendOnly') : new ndc.Video(mid, 'SendOnly');
      if (kind === 'audio') desc.addOpusCodec(AUDIO_PT); else desc.addH264Codec(VIDEO_PT);
      desc.addSSRC(ssrc, 'wss-bot', 'wss-bot', kind);
      const track = pc.addTrack(desc);
      const config = new ndc.RtpPacketizationConfig(ssrc, 'wss-bot', kind === 'audio' ? AUDIO_PT : VIDEO_PT, kind === 'audio' ? 48000 : 90000);
      const reporter = new ndc.RtcpSrReporter(config);
      reporter.addToChain(new ndc.RtcpNackResponder(512));
      track.setMediaHandler(reporter);
      tracks.push({ kind, track, config, ssrc, pt: kind === 'audio' ? AUDIO_PT : VIDEO_PT });
    };
    if (audio) add('audio', '0');
    if (video) add('video', audio ? '1' : '0');
    const offer = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { const sdp = pc.localDescription()?.sdp; if (sdp) resolve(sdp); else reject(Error('ICE sem candidatos.')); }, 6000);
      pc.onGatheringStateChange((state) => { if (state === 'complete') { clearTimeout(timer); resolve(pc.localDescription().sdp); } });
      pc.setLocalDescription('offer');
    });
    const res = await this.request('POST', route, { body: offer, type: 'application/sdp' });
    if (res.status !== 201) { pc.close(); throw Error(`O servidor recusou (${res.status}): ${res.text.slice(0, 200)}`); }
    pc.setRemoteDescription(res.text, 'answer');
    const location = res.headers.location;
    const pacer = createPacer();
    const sockets = [];
    const ports = {};
    const timers = [];
    for (const t of tracks) {
      const sock = dgram.createSocket('udp4');
      const clock = t.kind === 'audio' ? 48000 : 90000;
      // Numeração contínua: cada ffmpeg (uma música, um retomar) começa com números
      // aleatórios, e o kit continua os do anterior (senão o servidor descarta o começo
      // como pacote velho). src: a origem atual (null: o próximo pacote começa outra).
      const st = { src: null, seqOff: 0, tsOff: 0, lastSeq: crypto.randomInt(0, 0x10000), lastTs: crypto.randomInt(0, 2 ** 31),
        lastAt: 0, started: false, realAt: 0, real: false };
      const write = (out) => {
        if (!t.track.isOpen()) return;
        t.config.timestamp = out.readUInt32BE(4);
        try { t.track.sendMessageBinary(out); } catch { /* fechou */ }
      };
      // Pacote do próprio kit (silêncio, quadro preto), na sequência do último.
      const own = (payload, tsStep, marker) => {
        st.lastSeq = (st.lastSeq + 1) & 0xffff;
        st.lastTs = (st.lastTs + tsStep) >>> 0;
        st.lastAt = Date.now();
        st.started = true;
        st.src = null;
        const out = Buffer.alloc(12 + payload.length);
        out[0] = 0x80;
        out[1] = (marker ? 0x80 : 0) | t.pt;
        out.writeUInt16BE(st.lastSeq, 2);
        out.writeUInt32BE(st.lastTs, 4);
        out.writeUInt32BE(t.ssrc, 8);
        payload.copy(out, 12);
        write(out);
      };
      sock.on('message', (msg) => {
        if (msg.length < 12 || msg[0] >> 6 !== 2 || (msg[1] >= 192 && msg[1] <= 223)) return; // só RTP
        const out = Buffer.from(msg);
        const src = out.readUInt32BE(8);
        const seq = out.readUInt16BE(2);
        const ts = out.readUInt32BE(4);
        if (src !== st.src) {
          if (st.started) {
            st.seqOff = (st.lastSeq + 1 - seq) & 0xffff;
            const gap = Math.max(1, Math.round(((Date.now() - st.lastAt) / 1000) * clock));
            st.tsOff = (st.lastTs + gap - ts) >>> 0;
          }
          st.src = src;
          st.started = true;
        }
        st.lastSeq = (seq + st.seqOff) & 0xffff;
        st.lastTs = (ts + st.tsOff) >>> 0;
        st.lastAt = st.realAt = Date.now();
        st.real = true;
        out.writeUInt16BE(st.lastSeq, 2);
        out.writeUInt32BE(st.lastTs, 4);
        out[1] = (out[1] & 0x80) | t.pt;
        out.writeUInt32BE(t.ssrc, 8);
        if (t.kind === 'video') pacer.push(out.length, () => write(out)); else write(out);
      });
      // Sem nada chegando na porta, o servidor fecharia a trilha (ele espera o primeiro
      // pacote só uns 2 s): a voz manda silêncio (no começo, pausado, entre músicas) e
      // a transmissão, um quadro preto até o vídeo começar.
      timers.push(setInterval(() => {
        if (!t.track.isOpen()) return;
        const now = Date.now();
        if (t.kind === 'audio') {
          if (now - st.realAt > 100) own(SILENCE, st.lastAt ? Math.max(960, Math.round((now - st.lastAt) * 48)) : 960, false);
        } else if (!st.real && now - st.lastAt >= 500) {
          own(BLACK[0], 45000, false);
          own(BLACK[1], 0, false);
          own(BLACK[2], 0, true);
        }
      }, t.kind === 'audio' ? 20 : 100));
      await new Promise((resolve) => sock.bind(0, '127.0.0.1', resolve));
      ports[t.kind] = sock.address().port;
      sockets.push(sock);
    }
    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      for (const timer of timers) clearInterval(timer);
      pacer.close();
      for (const s of sockets) s.close();
      if (location) await this.request('DELETE', location).catch(() => {});
      pc.close();
    };
    pc.onStateChange((state) => { if (state === 'failed' || state === 'closed') close(); });
    return { ports, close };
  }
}

module.exports = { WssBot, AUDIO_PT, VIDEO_PT };

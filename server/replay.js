// Replay pelo servidor: o MediaMTX guarda os últimos minutos do vídeo original de cada
// transmissão que passa por ele (captura do app, jogo, câmera, OBS), sem codificar de novo, e
// recorta o clipe na hora. Só grava as transmissões em que alguém ligou o replay (a sala avisa
// com replay:want) e guarda numa pasta da memória (REPLAY_DIR, ex.: /dev/shm): o próprio
// MediaMTX apaga o que passa de alguns minutos.
//   createReplay({ apiUrl, apiAuth, playbackUrl, streamPath(id) -> caminho | null, canSee(socket, id), log })
//     -> { enabled, attach(socket, allow), serve(req, res), forget(socketId), reset() }
require('./lang'); // __ na língua de quem pediu
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const nodePath = require('node:path');

const PATH = /^(?:obs_(?:[0-9a-f]{2})+|pub_[0-9a-f]{32}|bot_[0-9a-f]{32})$/;
const MAX_SECONDS = 300;
const TOKEN_TTL = 60000;
const IDLE_TIMEOUT = 60000;
const TEMP_PREFIX = 'wss-replay-'; // os arquivos de passagem da 4.14.2 (só para apagar sobras)

function createReplay({ apiUrl, apiAuth, playbackUrl, streamPath, canSee = () => true, log = () => {}, tempDir = os.tmpdir(), idleTimeout = IDLE_TIMEOUT }) {
  const enabled = Boolean(apiUrl && playbackUrl);
  const headers = apiAuth ? { Authorization: `Basic ${Buffer.from(apiAuth).toString('base64')}` } : {};
  const wants = new Map(); // socket -> Set(caminhos)
  const recording = new Set(); // caminhos gravando agora
  const tokens = new Map(); // token -> { path, start, duration, expires }
  let chain = Promise.resolve();

  const call = (route, method, body) => fetch(apiUrl + route, {
    method, headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000),
  });

  // A gravação vai numa configuração por expressão (~^caminho$): o MediaMTX fecha sozinho um
  // caminho desses quando a transmissão acaba. Com o nome exato, o caminho ficava aberto e vazio
  // depois de apagar a configuração.
  const conf = (path) => encodeURIComponent(`~^${path}$`);
  const confPath = (name) => { const m = /^~\^(.+)\$$/.exec(name); return m && PATH.test(m[1]) ? m[1] : null; };

  // Liga a gravação dos caminhos que alguém quer e desliga a dos outros (uma vez por vez, em
  // ordem). Ligar e desligar não derruba quem está transmitindo.
  function reconcile() {
    chain = chain.then(async () => {
      const desired = new Set([...wants.values()].flatMap((set) => [...set]));
      for (const path of desired) {
        if (recording.has(path)) continue;
        try {
          let res = await call(`/v3/config/paths/add/${conf(path)}`, 'POST', { record: true });
          if (res.status === 400) res = await call(`/v3/config/paths/patch/${conf(path)}`, 'PATCH', { record: true });
          if (res.ok) { recording.add(path); log(`Replay: gravando ${path}`); }
          else log(`Replay: não foi possível gravar ${path} (${res.status})`, 'warn');
        } catch (err) { log(`Replay: não foi possível gravar ${path}: ${err.message}`, 'warn'); }
      }
      for (const path of [...recording]) {
        if (desired.has(path)) continue;
        try { await call(`/v3/config/paths/delete/${conf(path)}`, 'DELETE'); } catch {}
        recording.delete(path);
        log(`Replay: parou de gravar ${path}`);
      }
    }).catch(() => {});
    return chain;
  }

  // Sobras de um início anterior do servidor (o MediaMTX continuou rodando): desliga tudo. E
  // apaga os arquivos de passagem que uma versão anterior deixou.
  async function reset() {
    if (!enabled) return;
    try {
      for (const name of await fs.promises.readdir(tempDir)) {
        if (name.startsWith(TEMP_PREFIX)) await fs.promises.rm(nodePath.join(tempDir, name), { force: true }).catch(() => {});
      }
    } catch {}
    try {
      const res = await call('/v3/config/paths/list?itemsPerPage=1000', 'GET');
      const items = res.ok ? (await res.json()).items || [] : [];
      for (const item of items) {
        if (PATH.test(item.name) || confPath(item.name)) await call(`/v3/config/paths/delete/${encodeURIComponent(item.name)}`, 'DELETE').catch(() => {});
      }
    } catch {}
  }

  // O trecho gravado mais recente, sem buracos: { from, to } (ms) ou null. (Desligou e ligou
  // de novo: o MediaMTX lista cada trecho contínuo separado; o clipe sai só do último.)
  async function available(path) {
    const res = await fetch(`${playbackUrl}/list?path=${encodeURIComponent(path)}`, { headers, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const list = await res.json();
    if (!Array.isArray(list) || !list.length) return null;
    const spans = list.map((s) => ({ from: Date.parse(s.start), to: Date.parse(s.start) + Number(s.duration) * 1000 }))
      .filter((s) => Number.isFinite(s.from) && Number.isFinite(s.to)).sort((a, b) => b.to - a.to);
    return spans[0] || null;
  }

  function attach(socket, allow) {
    if (!enabled) return;
    // { streams: [id da transmissão] } -> { recording: [ids] }
    socket.on('replay:want', (raw, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      if (!allow(socket, 'replay-want', 30, 10000)) return reply({ error: __('Aguarde um instante.') });
      const ids = Array.isArray(raw?.streams) ? raw.streams.filter((id) => typeof id === 'string').slice(0, 20) : [];
      const paths = new Map();
      for (const id of ids) { const path = canSee(socket, id) && streamPath(id); if (path && PATH.test(path)) paths.set(id, path); }
      if (paths.size) wants.set(socket.id, new Set(paths.values())); else wants.delete(socket.id);
      reconcile().then(() => reply({ recording: [...paths].filter(([, path]) => recording.has(path)).map(([id]) => id) }));
    });
    // { stream, seconds } -> { url, seconds, start, duration } ou { error }: o clipe sai em
    // /replay/<chave>. start (ms, relógio do servidor) é o instante do tempo zero do MP4: o
    // MediaMTX recorta com uma lista de edição, então o vídeo começa nele e não no quadro-chave
    // de antes. É por ele que a sala alinha a voz da chamada com o vídeo.
    socket.on('replay:clip', async (raw, ack) => {
      if (typeof ack !== 'function') return;
      if (!allow(socket, 'replay-clip', 30, 10000)) return ack({ error: __('Aguarde um instante para salvar de novo.') });
      const id = typeof raw?.stream === 'string' ? raw.stream : '';
      const path = canSee(socket, id) ? streamPath(id) : null;
      if (!path || !recording.has(path) || !wants.get(socket.id)?.has(path)) return ack({ error: __('Essa transmissão não está gravando replay.') });
      const seconds = Math.max(2, Math.min(MAX_SECONDS, Math.round(Number(raw.seconds) || 30)));
      try {
        const span = await available(path);
        const end = span ? Math.min(span.to, Date.now()) : 0;
        // +1 ms: o começo vem em microssegundos e aqui fica em milissegundos (sem isso, cairia antes do primeiro trecho).
        const start = span ? Math.max(span.from + 1, end - seconds * 1000) : 0;
        if (!span || end - start < 2000) return ack({ error: __('Ainda não há o bastante para um clipe. Tente daqui a pouco.') });
        const token = crypto.randomBytes(18).toString('base64url');
        tokens.set(token, { path, start, duration: (end - start) / 1000, expires: Date.now() + TOKEN_TTL });
        ack({ url: `/replay/${token}`, seconds: Math.round((end - start) / 1000), start, duration: (end - start) / 1000 });
      } catch {
        ack({ error: __('Não foi possível pegar o replay agora.') });
      }
    });
  }

  function forget(socketId) {
    if (wants.delete(socketId)) reconcile();
  }

  // Pelo http do Node, não pelo fetch: no Node 20, o fetch recopia tudo o que está esperando quem baixa a
  // cada pedaço que chega. Num clipe de 5 minutos, ia a 0,8 MB/s e travava o servidor inteiro.
  const open = (url, signal) => new Promise((resolve, reject) => {
    const request = (url.startsWith('https:') ? https : http).get(url, { headers, signal, agent: false }, resolve);
    request.on('error', reject);
  });

  // /replay/:token -> o MP4 do trecho, direto do MediaMTX para quem pediu (vale uma vez, por um
  // minuto). Sem prazo para terminar: vários clipes grandes numa máquina ou conexão mais lenta
  // demoram, mas chegam. Desiste só se nada andar por um tempo (nem do MediaMTX, nem para quem
  // baixa). Cada clipe fica no log com o tamanho e o tempo: é o que mostra onde está a demora.
  async function serve(req, res) {
    const t = tokens.get(req.params.token);
    tokens.delete(req.params.token);
    if (!t || t.expires < Date.now()) return res.status(404).end();
    const url = `${playbackUrl}/get?path=${encodeURIComponent(t.path)}&start=${encodeURIComponent(new Date(t.start).toISOString())}&duration=${t.duration.toFixed(3)}&format=mp4`;
    const began = Date.now();
    const control = new AbortController();
    let idle = null;
    const touch = () => { clearTimeout(idle); idle = setTimeout(() => control.abort(new Error(`nada andou em ${Math.round(idleTimeout / 1000)} s`)), idleTimeout); }; // i18n-ok
    const secs = () => ((Date.now() - began) / 1000).toFixed(1);
    const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
    touch();
    let body;
    try {
      body = await open(url, control.signal);
      if (body.statusCode !== 200) { body.destroy(); throw new Error(`MediaMTX respondeu ${body.statusCode}`); } // i18n-ok
    } catch (err) {
      clearTimeout(idle);
      log(`Replay: não foi possível pegar o clipe de ${t.path}: ${control.signal.reason?.message || err.message}`, 'warn');
      return res.status(502).end();
    }
    const firstByte = secs();
    res.status(200);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Cache-Control', 'no-store');
    let sent = 0;
    let problem = '';
    // Quanto tempo o envio ficou parado esperando quem baixa (o resto é o MediaMTX): é o que diz
    // de que lado está a demora.
    let pausedAt = 0;
    let clientWait = 0;
    body.on('pause', () => { pausedAt = Date.now(); });
    body.on('resume', () => { if (pausedAt) clientWait += Date.now() - pausedAt; pausedAt = 0; });
    body.on('data', (chunk) => { sent += chunk.length; touch(); });
    res.on('drain', touch);
    body.on('error', (err) => { problem = control.signal.reason?.message || err.message; res.destroy(); });
    res.on('close', () => {
      clearTimeout(idle);
      body.destroy();
      const waits = `o MediaMTX respondeu em ${firstByte} s; esperando quem baixa: ${((clientWait + (pausedAt ? Date.now() - pausedAt : 0)) / 1000).toFixed(1)} s`;
      if (res.writableFinished) log(`Replay: clipe de ${t.path}: ${mb(sent)}, ${Math.round(t.duration)} s de vídeo, em ${secs()} s (${waits}).`);
      else log(`Replay: o clipe de ${t.path} parou no meio (${mb(sent)} em ${secs()} s, ${waits}): ${problem || 'a conexão de quem baixava caiu'}.`, 'warn');
    });
    body.pipe(res);
  }

  setInterval(() => { const now = Date.now(); for (const [k, t] of tokens) if (t.expires < now) tokens.delete(k); }, 60000).unref();
  return { enabled, attach, serve, forget, reset, recording };
}

module.exports = { createReplay };

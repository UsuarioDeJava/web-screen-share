// Teste de conexão (Configurações › Conexão): o que o servidor oferece para medir.
//   GET  /diag/ping                 -> 204 (latência HTTP)
//   GET  /diag/down?bytes=N         -> N bytes que não comprimem (download), até 48 MB
//   POST /diag/up                   -> { bytes, ms } (upload: quanto chegou e em quanto tempo)
//   socket diag:ping                -> { now } (latência pelo Socket.IO e relógio)
//   socket diag:permit              -> { token } (só quem está na sala; vale 2 min)
//   socket diag:server              -> o resumo do servidor (só quem está na sala)
// Download e upload exigem Authorization: Bearer <token do diag:permit>. Cada endereço IP
// (IPv6: o /64) faz uma transferência por vez e até 1 GB a cada 10 min (o que passou de
// verdade, não o que pediu); o servidor inteiro, até MAX_ACTIVE ao mesmo tempo.
//   createDiag({ summary() -> objeto, canUse(socket) -> boolean }) -> { routes(app), attach(socket, allow) }
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');

const MAX_TRANSFER = 48 * 1024 * 1024;
const WINDOW_MS = 10 * 60 * 1000;
const WINDOW_BYTES = 1024 * 1024 * 1024;
const MAX_ACTIVE = 4;
const PERMIT_TTL = 2 * 60 * 1000;
const PERMIT_USES = 8;
const MAX_PERMITS = 512;
// Bytes aleatórios repetidos: não comprimem (gzip, proxy) e não custam gerar a cada pedido.
const NOISE = crypto.randomBytes(1024 * 1024);

// O endereço que conta para a cota: IPv4 inteiro; IPv6, o /64 (uma casa recebe o /64 todo).
function addressKey(address) {
  const ip = String(address || '?').replace(/^::ffff:/, '');
  if (!require('node:net').isIPv6(ip)) return ip;
  const [head, tail = ''] = ip.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${full.slice(0, 4).map((part) => part.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

function createDiag({ summary = () => ({}), canUse = () => true } = {}) {
  const usage = new Map(); // ip -> { active, used: [{ at, bytes }] }
  const permits = new Map(); // token -> { until, uses }
  let active = 0;
  const ipOf = (req) => addressKey(req.socket?.remoteAddress);
  const crypto = require('node:crypto');
  function permitted(req) {
    const token = /^Bearer ([A-Za-z0-9_-]{32,64})$/.exec(req.get('authorization') || '')?.[1];
    const permit = token && permits.get(token);
    if (!permit || permit.until < Date.now() || permit.uses <= 0) { if (permit) permits.delete(token); return false; }
    permit.uses -= 1;
    return true;
  }
  // Uma transferência por vez e dentro da cota; devolve done(bytes que passaram).
  function take(ip) {
    const now = Date.now();
    const u = usage.get(ip) || { active: 0, used: [] };
    u.used = u.used.filter((e) => now - e.at < WINDOW_MS);
    if (active >= MAX_ACTIVE || u.active >= 1 || u.used.reduce((sum, e) => sum + e.bytes, 0) >= WINDOW_BYTES) return null;
    u.active += 1;
    active += 1;
    usage.set(ip, u);
    let closed = false;
    return (bytes) => {
      if (closed) return;
      closed = true;
      u.active = Math.max(0, u.active - 1);
      active = Math.max(0, active - 1);
      u.used.push({ at: Date.now(), bytes });
    };
  }
  setInterval(() => {
    const now = Date.now();
    for (const [ip, u] of usage) { u.used = u.used.filter((e) => now - e.at < WINDOW_MS); if (!u.active && !u.used.length) usage.delete(ip); }
    for (const [token, p] of permits) if (p.until < now || p.uses <= 0) permits.delete(token);
  }, 60000).unref();
  const refuse = (res) => res.status(401).set('Cache-Control', 'no-store').json({ error: 'Entre na sala para testar a conexão.' });

  function routes(app) {
    app.get('/diag/ping', (_req, res) => { res.set('Cache-Control', 'no-store'); res.status(204).end(); });
    app.get('/diag/down', (req, res) => {
      const bytes = Math.max(1, Math.min(MAX_TRANSFER, Math.floor(Number(req.query.bytes) || 0)));
      if (!permitted(req)) return refuse(res);
      const done = take(ipOf(req));
      if (!done) return res.status(429).set('Retry-After', '60').end();
      res.set({ 'Cache-Control': 'no-store', 'Content-Type': 'application/octet-stream', 'Content-Length': String(bytes) });
      let sent = 0;
      res.on('close', () => done(Math.min(sent, res.socket?.bytesWritten ?? sent)));
      const pump = () => {
        while (sent < bytes) {
          const chunk = NOISE.subarray(0, Math.min(NOISE.length, bytes - sent));
          sent += chunk.length;
          if (!res.write(chunk)) { res.once('drain', pump); return; }
        }
        res.end();
      };
      pump();
    });
    app.post('/diag/up', (req, res) => {
      const declared = Number(req.headers['content-length']);
      if (!Number.isFinite(declared) || declared <= 0 || declared > MAX_TRANSFER) return res.status(413).end();
      if (!permitted(req)) { req.resume(); return refuse(res.set('Connection', 'close')); }
      const done = take(ipOf(req));
      if (!done) return res.status(429).set('Retry-After', '60').end();
      let got = 0;
      let first = null;
      req.on('data', (chunk) => {
        if (first === null) first = process.hrtime.bigint();
        got += chunk.length;
        if (got > MAX_TRANSFER) req.destroy();
      });
      req.on('end', () => {
        done(got);
        const ms = first === null ? 0 : Number(process.hrtime.bigint() - first) / 1e6;
        res.set('Cache-Control', 'no-store').json({ bytes: got, ms: Math.round(ms * 10) / 10 });
      });
      req.on('error', () => done(got));
      req.on('close', () => { if (!req.complete) done(got); });
    });
  }

  function attach(socket, allow) {
    socket.on('diag:ping', (_raw, ack) => {
      if (typeof ack !== 'function') return;
      if (!allow(socket, 'diag-ping', 120, 60000)) return ack({ error: 'Aguarde um instante.' });
      ack({ now: Date.now() });
    });
    socket.on('diag:permit', (_raw, ack) => {
      if (typeof ack !== 'function') return;
      if (!canUse(socket)) return ack({ error: 'Entre na sala para testar a conexão.' });
      if (!allow(socket, 'diag-permit', 10, 60000) || permits.size >= MAX_PERMITS) return ack({ error: 'Aguarde um instante.' });
      const token = crypto.randomBytes(24).toString('base64url');
      permits.set(token, { until: Date.now() + PERMIT_TTL, uses: PERMIT_USES });
      ack({ token });
    });
    socket.on('diag:server', async (_raw, ack) => {
      if (typeof ack !== 'function') return;
      if (!canUse(socket)) return ack({ error: 'Entre na sala para testar a conexão.' });
      if (!allow(socket, 'diag-server', 10, 60000)) return ack({ error: 'Aguarde um instante.' });
      try { ack(await serverSummary(summary)); } catch { ack({ error: 'Não foi possível ler o servidor agora.' }); }
    });
  }
  return { routes, attach };
}

// O servidor visto de dentro: versão, carga, memória, quem está na sala, TURN (os limites
// de banda), MediaMTX e onde o replay grava. Nada de endereços, senhas ou nomes de arquivo.
async function serverSummary(summary) {
  const memory = { totalMiB: Math.round(os.totalmem() / 1048576), freeMiB: Math.round(os.freemem() / 1048576) };
  const shm = await space('/dev/shm');
  const tmp = await space(os.tmpdir());
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
  return {
    node: process.version,
    uptimeSec: Math.round(process.uptime()),
    cpus: os.cpus().length,
    load: os.loadavg().map((v) => Math.round(v * 100) / 100),
    memory,
    processMiB: Math.round(process.memoryUsage().rss / 1048576),
    container: Boolean(process.env.IN_CONTAINER),
    turn: {
      maxBps: num(process.env.TURN_MAX_BPS) ?? 0,
      capacityBps: num(process.env.TURN_BPS_CAPACITY) ?? 0,
      totalQuota: num(process.env.TURN_TOTAL_QUOTA),
      userQuota: num(process.env.TURN_USER_QUOTA),
    },
    // Onde o replay grava de fato (o contêiner escolhe pela /dev/shm e exporta REPLAY_DIR) e
    // se há shm_size como variável de ambiente (só aumenta a /dev/shm com o contêiner
    // privilegiado; o Docker mesmo não lê).
    storage: { shm, tmp, replay: await replayWhere(process.env.REPLAY_DIR), shmEnv: Object.keys(process.env).some((k) => /^shm_?size$/i.test(k)) },
    ...(await summary()),
  };
}
// tmpfs (como a /dev/shm) fica na memória; qualquer outro sistema de arquivos, no disco.
const TMPFS_MAGIC = 0x01021994;
async function replayWhere(dir, statfs = (d) => fs.promises.statfs(d)) {
  if (!dir) return null;
  try { return (await statfs(dir)).type === TMPFS_MAGIC ? 'memory' : 'disk'; }
  catch { return /^\/dev\/shm(\/|$)/.test(dir) ? 'memory' : 'disk'; }
}
async function space(dir) {
  try {
    const st = await fs.promises.statfs(dir);
    return { totalMiB: Math.round((st.blocks * st.bsize) / 1048576), freeMiB: Math.round((st.bavail * st.bsize) / 1048576) };
  } catch { return null; }
}

module.exports = { replayWhere, createDiag, serverSummary, addressKey };

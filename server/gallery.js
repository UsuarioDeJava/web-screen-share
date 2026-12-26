// Galeria: o servidor repassa o que vem do app de quem salvou. O índice (a lista, sem nada do
// disco) o app manda sozinho ao entrar e quando a pasta muda: fica na memória enquanto a
// pessoa está conectada, e quem abre a galeria recebe na hora, sem esperar o app dela (que
// pode estar ocupado transmitindo). As miniaturas já pedidas também ficam na memória. Os
// clipes e as fotos vêm do app só quando alguém abre um. Quem abre a galeria de
// alguém recebe uma chave (token) que vale enquanto os dois estiverem conectados; o player pede
// /gallery/<chave>/<id>/media com Range e o servidor pede ao app só aquele pedaço (até 1 MB).
//   createGalleryRelay({ io, users, log }) -> { attach(socket, allow), serve(req, res), forget(socketId), off(socketId) }
// A lista que demora ou não vem fica no log (é o que mostra se o app da pessoa está lento).
require('./lang'); // __ na língua de quem pediu
const crypto = require('node:crypto');

const CHUNK = 1024 * 1024;
const TOKEN_TTL = 6 * 3600 * 1000;
const READ_TIMEOUT = 15000;
const LIST_TIMEOUT = 10000;
const ID = /^[a-f0-9]{24}$/;
const MAX_ITEMS = 5000;
const THUMB_CACHE = 64 * 1024 * 1024;
// As miniaturas mais novas de cada galeria vêm do app assim que o índice chega: quem abre já
// recebe da memória, sem esperar o app da pessoa (ocupado transmitindo, por exemplo).
const PREFETCH = 60;
// Os tipos que a galeria tem (o que o app manda). Qualquer outro, vindo de um app mexido, não
// passa: o endereço é do domínio da sala, e um text/html ali rodaria como a própria sala.
const MEDIA_TYPES = { 'video/mp4': 'mp4', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const VOICE_TYPES = { 'audio/wav': 'wav' };
const SAFE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };
// O nome do arquivo baixado termina sempre com a extensão do tipo (nada de .exe, .html...).
function downloadName(raw, ext) {
  const base = String(raw || 'clipe').replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, '_').replace(/\.[^.]*$/, '').trim().slice(0, 140) || 'clipe';
  return `${base}.${ext}`;
}

function createGalleryRelay({ io, users, log = () => {}, listTimeout = LIST_TIMEOUT }) {
  const tokens = new Map(); // token -> { viewer, owner, expires }
  const indexes = new Map(); // dono -> itens (o que o app dele mandou)
  const thumbs = new Map(); // "dono:id" -> Buffer (as mais antigas saem primeiro)
  let thumbBytes = 0;
  const dropThumbs = (owner, keep = null) => {
    for (const [key, buf] of thumbs) {
      const [who, id] = key.split(':');
      if (who !== owner || keep?.has(id)) continue;
      thumbs.delete(key);
      thumbBytes -= buf.length;
    }
  };
  const keepThumb = (key, buf) => {
    if (thumbs.has(key)) thumbBytes -= thumbs.get(key).length;
    thumbs.delete(key);
    thumbs.set(key, buf);
    thumbBytes += buf.length;
    while (thumbBytes > THUMB_CACHE && thumbs.size) {
      const [oldest, b] = thumbs.entries().next().value;
      thumbs.delete(oldest);
      thumbBytes -= b.length;
    }
  };
  // Quem está com a galeria de alguém aberta vê a lista nova sem fazer nada.
  const tellViewers = (owner) => {
    const viewers = new Set([...tokens.values()].filter((t) => t.owner === owner).map((t) => t.viewer));
    for (const id of viewers) io.sockets.sockets.get(id)?.emit('gallery:changed', { owner });
  };
  const cleanList = (items) => items.slice(0, MAX_ITEMS).map(cleanItem).filter(Boolean);
  const prefetching = new Set();
  async function prefetch(owner) {
    if (prefetching.has(owner)) return;
    prefetching.add(owner);
    try {
      const want = (indexes.get(owner) || []).filter((i) => i.thumb && !thumbs.has(`${owner}:${i.id}`)).slice(0, PREFETCH);
      for (const item of want) {
        const socket = ownerSocket(owner);
        if (!socket || indexes.get(owner)?.every((i) => i.id !== item.id)) break;
        const key = `${owner}:${item.id}`;
        if (thumbs.has(key)) continue;
        const r = await ask(socket, 'gallery:read', { id: item.id, part: 'thumb' }, READ_TIMEOUT);
        if (r && r.data && r.data.length <= 512 * 1024 && indexes.has(owner)) keepThumb(key, Buffer.from(r.data));
      }
    } finally { prefetching.delete(owner); }
  }
  function storeIndex(owner, items) {
    indexes.set(owner, items);
    dropThumbs(owner, new Set(items.filter((i) => i.thumb).map((i) => i.id)));
    prefetch(owner).catch(() => {});
  }
  // A mesma chave para quem já abriu essa galeria: os endereços das miniaturas não mudam, e o
  // navegador usa as que já tem.
  function tokenFor(viewer, owner) {
    const now = Date.now();
    for (const [token, t] of tokens) {
      if (t.viewer === viewer && t.owner === owner && t.expires > now) { t.expires = now + TOKEN_TTL; return token; }
    }
    const token = crypto.randomBytes(18).toString('base64url');
    tokens.set(token, { viewer, owner, expires: now + TOKEN_TTL });
    return token;
  }

  const ownerSocket = (id) => {
    const socket = io.sockets.sockets.get(id);
    const user = users.get(id);
    return socket && user && user.gallery ? socket : null;
  };
  // Pede ao app de quem salvou e espera a resposta (ou desiste).
  const ask = (socket, event, data, ms) => new Promise((resolve) => {
    socket.timeout(ms).emit(event, data, (err, value) => resolve(err ? null : value));
  });

  function attach(socket, allow) {
    // O índice da sua galeria (o app manda sozinho): { items }.
    socket.on('gallery:index', (raw) => {
      const user = users.get(socket.id);
      if (!user || !user.gallery || !Array.isArray(raw?.items)) return;
      if (!allow(socket, 'gallery-index', 30, 60000)) return;
      storeIndex(socket.id, cleanList(raw.items));
      tellViewers(socket.id);
    });
    // Quem abre a galeria de alguém: { owner } -> { items, token } (owner: o id na sala).
    socket.on('gallery:list', async (raw, ack) => {
      if (typeof ack !== 'function') return;
      const viewer = users.get(socket.id);
      if (!viewer) return ack({ error: __('Entre na sala primeiro.') });
      if (!allow(socket, 'gallery-list', 20, 10000)) return ack({ error: __('Aguarde um instante.') });
      const ownerId = raw && typeof raw.owner === 'string' ? raw.owner : null;
      const owner = ownerId && ownerSocket(ownerId);
      if (!owner) return ack({ error: __('Essa galeria não está disponível agora.') });
      // Com o índice que o app já mandou: na hora.
      if (indexes.has(ownerId)) return ack({ token: tokenFor(socket.id, ownerId), items: indexes.get(ownerId) });
      const began = Date.now();
      const reply = await ask(owner, 'gallery:list', {}, listTimeout);
      const secs = ((Date.now() - began) / 1000).toFixed(1);
      const name = users.get(ownerId)?.name || ownerId;
      if (!reply || !Array.isArray(reply.items)) {
        log(reply ? `Galeria: o app de ${name} não conseguiu ler a pasta.` : `Galeria: o app de ${name} não mandou a lista em ${listTimeout / 1000} s.`);
        return ack({ error: __('Não foi possível abrir essa galeria agora.') });
      }
      if (Date.now() - began > 3000) log(`Galeria: o app de ${name} levou ${secs} s para mandar a lista (${reply.items.length} itens).`);
      const items = cleanList(reply.items);
      storeIndex(ownerId, items);
      ack({ token: tokenFor(socket.id, ownerId), items });
    });
    // Achar a galeria pelo nome (o cartão do chat guarda o nome de quem compartilhou).
    socket.on('gallery:find', (raw, ack) => {
      if (typeof ack !== 'function') return;
      if (!users.has(socket.id)) return ack({ owner: null });
      const name = raw && typeof raw.name === 'string' ? raw.name : '';
      for (const [id, user] of users) if (user.name === name && user.gallery && !user.bot && !user.kind) return ack({ owner: id });
      ack({ owner: null });
    });
  }

  function forget(socketId) {
    for (const [token, t] of tokens) if (t.viewer === socketId || t.owner === socketId) tokens.delete(token);
    off(socketId);
  }
  // Desligou a galeria (ou saiu): o índice e as miniaturas dela saem da memória.
  function off(socketId) {
    indexes.delete(socketId);
    dropThumbs(socketId);
  }

  // /gallery/:token/:id/:part  (part: media, voice ou thumb; voice?n=0 é a voz de uma pessoa no clipe, em WAV)
  async function serve(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    for (const [name, value] of Object.entries(SAFE_HEADERS)) res.setHeader(name, value);
    const t = tokens.get(req.params.token);
    if (!t || t.expires < Date.now() || !users.has(t.viewer)) { if (t) tokens.delete(req.params.token); return res.status(404).end(); }
    const owner = ownerSocket(t.owner);
    const id = req.params.id;
    if (!owner || !ID.test(id)) return res.status(404).end();
    if (req.params.part === 'thumb') {
      const key = `${t.owner}:${id}`;
      let data = thumbs.get(key);
      if (!data) {
        const r = await ask(owner, 'gallery:read', { id, part: 'thumb' }, READ_TIMEOUT);
        if (!r || !r.data) return res.status(404).end();
        data = Buffer.from(r.data);
        if (data.length <= 512 * 1024) keepThumb(key, data);
      }
      res.setHeader('Content-Type', 'image/jpeg');
      // O endereço muda quando a miniatura muda (?v=): o navegador guarda.
      if (req.query?.v) res.setHeader('Cache-Control', 'private, max-age=86400');
      return res.end(data);
    }
    if (req.params.part !== 'media' && req.params.part !== 'voice') return res.status(404).end();
    const part = req.params.part;
    const what = part === 'voice' ? { id, part, n: Math.min(99, Math.max(0, Math.floor(Number(req.query?.n) || 0))) } : { id, part };
    // Só os tipos da galeria (um app antigo não conhece a voz e mandaria o vídeo: só passa WAV).
    const types = part === 'voice' ? VOICE_TYPES : MEDIA_TYPES;
    const wrong = (r) => r && r.data && !Object.hasOwn(types, r.type);
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
    // Com Range: um pedaço só (até 1 MB); o player pede o próximo quando precisar.
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : null;
      let end = range[2] ? Number(range[2]) : null;
      let first = await ask(owner, 'gallery:read', { ...what, start: start ?? 0, end: start === null ? 0 : (end ?? start + CHUNK - 1) }, READ_TIMEOUT);
      if (!first || !first.data || !Number.isFinite(first.size) || wrong(first)) return res.status(first ? 404 : 504).end();
      const size = first.size;
      if (start === null) { // "bytes=-N": os últimos N
        start = Math.max(0, size - end);
        end = size - 1;
        first = await ask(owner, 'gallery:read', { ...what, start, end }, READ_TIMEOUT);
        if (!first || !first.data) return res.status(504).end();
        if (wrong(first)) return res.status(404).end();
      }
      if (start >= size) { res.setHeader('Content-Range', `bytes */${size}`); return res.status(416).end(); }
      const data = Buffer.from(first.data);
      const last = start + data.length - 1;
      res.status(206);
      res.setHeader('Content-Type', first.type);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Range', `bytes ${start}-${last}/${size}`);
      res.setHeader('Content-Length', String(data.length));
      return res.end(data);
    }
    // Sem Range (Baixar): o arquivo inteiro, pedaço por pedaço.
    let at = 0;
    let size = null;
    for (;;) {
      if (!users.has(t.viewer)) return res.destroy();
      const r = await ask(owner, 'gallery:read', { ...what, start: at, end: at + CHUNK - 1 }, READ_TIMEOUT);
      if (!r || !r.data || !Number.isFinite(r.size) || wrong(r)) {
        if (size === null) return res.status(r ? 404 : 504).end();
        return res.destroy();
      }
      if (size === null) {
        size = r.size;
        res.status(200);
        res.setHeader('Content-Type', r.type);
        res.setHeader('Content-Length', String(size));
        res.setHeader('Accept-Ranges', 'bytes');
        if (req.query.download === '1') res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(downloadName(r.name, types[r.type]))}`);
      }
      const data = Buffer.from(r.data);
      if (!data.length) break;
      if (!res.write(data)) await new Promise((resolve) => res.once('drain', resolve));
      at += data.length;
      if (at >= size) break;
    }
    res.end();
  }

  setInterval(() => { const now = Date.now(); for (const [token, t] of tokens) if (t.expires < now) tokens.delete(token); }, 600000).unref();
  return { attach, serve, forget, off };
}

// O que vai para quem vê: só o que a galeria mostra, sem caminho do disco.
function cleanItem(item) {
  if (!item || !ID.test(item.id) || !['clip', 'print'].includes(item.kind)) return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  const num = (v) => (Number.isFinite(v) && v >= 0 ? v : null);
  return {
    id: item.id, kind: item.kind, name: str(item.name, 200), folder: str(item.folder, 160), size: num(item.size),
    savedAt: num(item.savedAt), game: str(item.game, 80), people: Array.isArray(item.people) ? item.people.filter((p) => typeof p === 'string').map((p) => p.slice(0, 80)).slice(0, 8) : [],
    seconds: num(item.seconds), width: num(item.width), height: num(item.height), thumb: item.thumb === true,
    voice: item.voice === true, start: num(item.start),
    // De quem é cada voz (um app antigo não manda: uma só, com todos).
    voices: item.voice === true ? (Array.isArray(item.voices) && item.voices.length ? item.voices.slice(0, 40).map((n) => str(n, 80)) : ['']) : [],
  };
}

module.exports = { createGalleryRelay, cleanItem };

// Galeria: o servidor só repassa. A lista, as miniaturas e os pedaços de cada clipe vêm do app
// de quem salvou, na hora em que alguém pede; nada fica guardado aqui. Quem abre a galeria de
// alguém recebe uma chave (token) que vale enquanto os dois estiverem conectados; o player pede
// /gallery/<chave>/<id>/media com Range e o servidor pede ao app só aquele pedaço (até 1 MB).
//   createGalleryRelay({ io, users }) -> { attach(socket, allow), serve(req, res), forget(socketId) }
const crypto = require('node:crypto');

const CHUNK = 1024 * 1024;
const TOKEN_TTL = 6 * 3600 * 1000;
const READ_TIMEOUT = 15000;
const LIST_TIMEOUT = 10000;
const ID = /^[a-f0-9]{24}$/;

function createGalleryRelay({ io, users }) {
  const tokens = new Map(); // token -> { viewer, owner, expires }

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
    // Quem abre a galeria de alguém: { owner } -> { items, token } (owner: o id na sala).
    socket.on('gallery:list', async (raw, ack) => {
      if (typeof ack !== 'function') return;
      const viewer = users.get(socket.id);
      if (!viewer) return ack({ error: 'Entre na sala primeiro.' });
      if (!allow(socket, 'gallery-list', 20, 10000)) return ack({ error: 'Aguarde um instante.' });
      const ownerId = raw && typeof raw.owner === 'string' ? raw.owner : null;
      const owner = ownerId && ownerSocket(ownerId);
      if (!owner) return ack({ error: 'Essa galeria não está disponível agora.' });
      const reply = await ask(owner, 'gallery:list', {}, LIST_TIMEOUT);
      if (!reply || !Array.isArray(reply.items)) return ack({ error: 'Não foi possível abrir essa galeria agora.' });
      const token = crypto.randomBytes(18).toString('base64url');
      tokens.set(token, { viewer: socket.id, owner: ownerId, expires: Date.now() + TOKEN_TTL });
      ack({ token, items: reply.items.slice(0, 5000).map(cleanItem).filter(Boolean) });
    });
    // Achar a galeria pelo nome (o cartão do chat guarda o nome de quem compartilhou).
    socket.on('gallery:find', (raw, ack) => {
      if (typeof ack !== 'function') return;
      const name = raw && typeof raw.name === 'string' ? raw.name : '';
      for (const [id, user] of users) if (user.name === name && user.gallery && !user.bot && !user.kind) return ack({ owner: id });
      ack({ owner: null });
    });
  }

  function forget(socketId) {
    for (const [token, t] of tokens) if (t.viewer === socketId || t.owner === socketId) tokens.delete(token);
  }

  // /gallery/:token/:id/:part  (part: media ou thumb)
  async function serve(req, res) {
    res.setHeader('Cache-Control', 'private, no-store');
    const t = tokens.get(req.params.token);
    if (!t || t.expires < Date.now() || !users.has(t.viewer)) { if (t) tokens.delete(req.params.token); return res.status(404).end(); }
    const owner = ownerSocket(t.owner);
    const id = req.params.id;
    if (!owner || !ID.test(id)) return res.status(404).end();
    if (req.params.part === 'thumb') {
      const r = await ask(owner, 'gallery:read', { id, part: 'thumb' }, READ_TIMEOUT);
      if (!r || !r.data) return res.status(404).end();
      res.setHeader('Content-Type', 'image/jpeg');
      return res.end(Buffer.from(r.data));
    }
    if (req.params.part !== 'media') return res.status(404).end();
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || '').trim());
    // Com Range: um pedaço só (até 1 MB); o player pede o próximo quando precisar.
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : null;
      let end = range[2] ? Number(range[2]) : null;
      let first = await ask(owner, 'gallery:read', { id, part: 'media', start: start ?? 0, end: start === null ? 0 : (end ?? start + CHUNK - 1) }, READ_TIMEOUT);
      if (!first || !first.data || !Number.isFinite(first.size)) return res.status(first ? 404 : 504).end();
      const size = first.size;
      if (start === null) { // "bytes=-N": os últimos N
        start = Math.max(0, size - end);
        end = size - 1;
        first = await ask(owner, 'gallery:read', { id, part: 'media', start, end }, READ_TIMEOUT);
        if (!first || !first.data) return res.status(504).end();
      }
      if (start >= size) { res.setHeader('Content-Range', `bytes */${size}`); return res.status(416).end(); }
      const data = Buffer.from(first.data);
      const last = start + data.length - 1;
      res.status(206);
      res.setHeader('Content-Type', first.type || 'application/octet-stream');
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
      const r = await ask(owner, 'gallery:read', { id, part: 'media', start: at, end: at + CHUNK - 1 }, READ_TIMEOUT);
      if (!r || !r.data || !Number.isFinite(r.size)) {
        if (size === null) return res.status(r ? 404 : 504).end();
        return res.destroy();
      }
      if (size === null) {
        size = r.size;
        res.status(200);
        res.setHeader('Content-Type', r.type || 'application/octet-stream');
        res.setHeader('Content-Length', String(size));
        res.setHeader('Accept-Ranges', 'bytes');
        if (req.query.download === '1') res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(String(r.name || 'clipe.mp4').slice(0, 150))}`);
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
  return { attach, serve, forget };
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
  };
}

module.exports = { createGalleryRelay, cleanItem };

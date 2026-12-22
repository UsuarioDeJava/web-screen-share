// Arquivos do chat (vídeo curto, PDF, zip...): sobem direto para o disco, sem passar inteiros
// pela memória, e saem quando nenhuma mensagem usa mais. O endereço tem um código que só quem
// recebeu a mensagem conhece, como o das imagens. O limite de cada arquivo é do painel
// (fileLimitMb); a pasta inteira tem um teto (CHAT_FILES_MAX_MB) e nunca enche o disco.
//   permit(socket, { name, size }) -> { ok, url, token } ou { error }
//   upload: rota POST que recebe os bytes; responde { ok, file: { url, name, size, kind } }
//   clean(raw): o arquivo de uma mensagem, só se está guardado aqui
//   serve: rota GET (/chat-file/:id/:name); vídeo, som e PDF abrem, o resto só baixa
require('./lang'); // __ na língua de quem pediu
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createDiskQuota } = require('./disk-quota');

const NAME_MAX = 120;
const ID = /^[a-f0-9]{32}$/;
const URL = /^\/chat-file\/([a-f0-9]{32})\/[^/]+$/;
const FREE_MIN = 512 * 1024 * 1024; // sobra no disco, sempre
// Só estes tipos abrem na página; o resto vai como download, seja o que for.
const INLINE = { mp4: ['video', 'video/mp4'], m4v: ['video', 'video/mp4'], webm: ['video', 'video/webm'], mov: ['video', 'video/quicktime'],
  mp3: ['audio', 'audio/mpeg'], m4a: ['audio', 'audio/mp4'], aac: ['audio', 'audio/aac'], ogg: ['audio', 'audio/ogg'], oga: ['audio', 'audio/ogg'],
  opus: ['audio', 'audio/ogg'], wav: ['audio', 'audio/wav'], flac: ['audio', 'audio/flac'], pdf: ['pdf', 'application/pdf'] };
const extOf = (name) => (/\.([a-z0-9]{1,8})$/i.exec(name)?.[1] || '').toLowerCase();
const kindOf = (name) => (INLINE[extOf(name)] || ['file'])[0];
function cleanFileName(raw) {
  const name = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').split(/[\\/]/).pop().replace(/[<>:"|?*]/g, '_').trim().replace(/^\.+/, '') : '';
  if (name.length <= NAME_MAX) return name;
  const ext = extOf(name);
  return ext ? `${name.slice(0, NAME_MAX - ext.length - 1)}.${ext}` : name.slice(0, NAME_MAX);
}

function createChatFiles({ dir, limitBytes = () => 100 * 1024 * 1024, maxBytes = 4096 * 1024 * 1024, inUse = () => [], unusedMs = 3600000,
  permitMs = 60000, idleMs = 30000, maxActive = 8, maxPerSocket = 2, freeBytes = null, now = Date.now } = {}) {
  const root = path.resolve(dir);
  const quota = createDiskQuota({ dir: root, maxBytes });
  const permits = new Map(); // hash do código -> { socket, name, size, until }
  const active = new Set();
  const known = new Map(); // id -> { name, size }
  let reserved = 0; // o que está subindo agora
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  const dataOf = (id) => path.join(root, id);
  const metaOf = (id) => path.join(root, `${id}.json`);
  const pub = (id, { name, size }) => ({ url: `/chat-file/${id}/${encodeURIComponent(name)}`, name, size, kind: kindOf(name) });
  const tooBig = (limit) => __('O arquivo passa do limite de {mb} MB.', { mb: Math.floor(limit / 1048576) });

  function permit(socket, raw) {
    const limit = limitBytes();
    if (!limit) return { error: __('Mandar arquivos está desligado neste servidor.') };
    const name = cleanFileName(raw && raw.name), size = raw && raw.size;
    if (!name) return { error: __('O arquivo precisa de um nome.') };
    if (!Number.isInteger(size) || size < 1) return { error: __('O arquivo está vazio.') };
    if (size > limit) return { error: tooBig(limit) };
    for (const [key, p] of permits) if (p.until <= now() || !p.socket.connected) permits.delete(key);
    if (permits.size >= 256) return { error: __('Muitos uploads pendentes. Tente novamente.') };
    const token = crypto.randomBytes(32).toString('hex');
    permits.set(digest(token), { socket, name, size, until: now() + permitMs });
    return { ok: true, url: '/chat-file-upload', token };
  }

  // Cabe o que está subindo agora (já com este), na pasta e no disco.
  async function room() {
    if (!quota.fits(reserved)) return false;
    try {
      const free = freeBytes ? await freeBytes() : await fs.promises.statfs(root).then((s) => s.bavail * s.bsize);
      return free - reserved > FREE_MIN;
    } catch { return true; } // sistema sem essa conta: fica o teto da pasta
  }

  // Os bytes vão para um arquivo à parte; completo, ganha o nome definitivo.
  function receive(req, target, size) {
    return new Promise((resolve, reject) => {
      const out = fs.createWriteStream(target, { flags: 'wx', mode: 0o600 });
      let got = 0, ended = false, timer = null;
      const finish = (error) => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        req.off('data', data); req.off('end', end); req.off('aborted', aborted);
        if (error) { out.destroy(); req.resume(); reject(error); } else resolve();
      };
      const problem = (status, message) => Object.assign(Error(message), { status });
      const alive = () => { clearTimeout(timer); timer = setTimeout(() => finish(problem(408, __('O upload demorou demais.'))), idleMs); timer.unref?.(); };
      const data = (chunk) => {
        got += chunk.length;
        if (got > size) { finish(problem(413, __('O arquivo é maior que o informado.'))); return; }
        alive();
        if (!out.write(chunk)) { req.pause(); out.once('drain', () => req.resume()); }
      };
      const end = () => (got === size ? out.end(() => finish()) : finish(problem(400, __('Upload interrompido.'))));
      const aborted = () => finish(problem(400, __('Upload interrompido.')));
      out.on('error', () => finish(problem(500, __('Não foi possível guardar o arquivo.'))));
      req.on('data', data); req.once('end', end); req.once('aborted', aborted);
      req.on('error', aborted);
      alive();
    });
  }

  async function handle(req, res) {
    res.set('Cache-Control', 'no-store');
    const refuse = (status, error) => { req.resume(); res.set('connection', 'close').status(status).json({ error }); };
    const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
    const key = token && digest(token), item = key && permits.get(key);
    if (key) permits.delete(key);
    if (!item || item.until <= now() || !item.socket.connected) return refuse(401, __('Autorização de upload inválida ou expirada.'));
    if (Number(req.headers['content-length']) !== item.size) return refuse(400, __('Upload interrompido.'));
    if (active.size >= maxActive || [...active].filter((a) => a.socket === item.socket).length >= maxPerSocket) return refuse(429, __('Muitos uploads simultâneos. Tente novamente.'));
    active.add(item);
    reserved += item.size;
    const id = crypto.randomBytes(16).toString('hex');
    const tmp = path.join(root, `${id}.part`);
    try {
      await fs.promises.mkdir(root, { recursive: true });
      if (!await room()) return refuse(507, __('O espaço para arquivos do servidor acabou. Tente mais tarde.'));
      await receive(req, tmp, item.size);
      const meta = { name: item.name, size: item.size, at: now() };
      await fs.promises.writeFile(metaOf(id), JSON.stringify(meta), { mode: 0o600 });
      await fs.promises.rename(tmp, dataOf(id));
      quota.added(item.size);
      known.set(id, meta);
      return res.json({ ok: true, file: pub(id, meta) });
    } catch (error) {
      await fs.promises.rm(tmp, { force: true }).catch(() => {});
      await fs.promises.rm(metaOf(id), { force: true }).catch(() => {});
      if (!res.destroyed) res.set('connection', 'close').status(error.status || 500).json({ error: error.status ? error.message : __('Não foi possível guardar o arquivo.') });
      return undefined;
    } finally { active.delete(item); reserved -= item.size; }
  }

  function info(id) {
    if (!ID.test(id)) return null;
    if (known.has(id)) return known.get(id);
    try {
      const raw = JSON.parse(fs.readFileSync(metaOf(id), 'utf8'));
      const name = cleanFileName(raw.name);
      if (!name || !Number.isInteger(raw.size) || !fs.existsSync(dataOf(id))) return null;
      const meta = { name, size: raw.size, at: raw.at };
      known.set(id, meta);
      return meta;
    } catch { return null; }
  }
  function clean(raw) {
    const id = raw && typeof raw === 'object' && typeof raw.url === 'string' ? URL.exec(raw.url)?.[1] : null;
    const meta = id && info(id);
    return meta ? pub(id, meta) : null;
  }

  function serve(req, res, next) {
    const meta = info(req.params.id);
    if (!meta) return ID.test(req.params.id) ? res.status(404).end() : next();
    const type = INLINE[extOf(meta.name)];
    const attachment = !type || req.query.download !== undefined;
    res.set({ 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff',
      // Nada daqui roda como página da sala, nem um arquivo aberto direto pelo endereço.
      'Content-Security-Policy': "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
      'Content-Type': attachment ? 'application/octet-stream' : type[1],
      'Content-Disposition': `${attachment ? 'attachment' : 'inline'}; filename="${meta.name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(meta.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}` });
    // O leitor de PDF do navegador não abre com essa política (e PDF não roda como página).
    if (type && type[0] === 'pdf' && !attachment) res.set('Content-Security-Policy', "frame-ancestors 'self'");
    res.sendFile(dataOf(req.params.id), (err) => { if (err && !res.headersSent) res.status(404).end(); });
  }

  // Os que nenhuma mensagem usa (e já têm uma hora) saem, e o que ficou pela metade também.
  function collect() {
    const used = new Set();
    for (const url of inUse()) { const id = URL.exec(url || '')?.[1]; if (id) used.add(id); }
    let names = [];
    try { names = fs.readdirSync(root); } catch { return; }
    const old = now() - unusedMs;
    for (const name of names) {
      const id = name.slice(0, 32);
      if (!ID.test(id) || (used.has(id) && !name.endsWith('.part'))) continue;
      try { if (fs.statSync(path.join(root, name)).mtimeMs < old) { fs.unlinkSync(path.join(root, name)); known.delete(id); } } catch { /* já saiu */ }
    }
    quota.changed();
  }
  return { permit, upload: (req, res) => { handle(req, res).catch(() => { if (!res.headersSent) res.status(500).json({ error: __('Falha no upload.') }); }); }, clean, serve, collect };
}
module.exports = { createChatFiles, cleanFileName, kindOf };

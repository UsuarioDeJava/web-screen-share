// Imagens do chat: chegam pelo upload da sala (asset-uploads.js), ficam em arquivo pelo hash
// do conteúdo (a mesma imagem duas vezes é um arquivo só) e saem quando nenhuma mensagem usa
// mais e já têm uma hora. A pasta tem um teto (maxBytes). A mensagem leva { url, width, height }.
require('./lang'); // __ na língua de quem pediu
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createDiskQuota } = require('./disk-quota');

const FILE = /^[a-f0-9]{32}\.(png|gif|webp|jpg)$/;
const URL = /^\/chat-image\/([a-f0-9]{32}\.(?:png|gif|webp|jpg))$/;
const MAX_SIDE = 8192;
const EXT = { 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/jpeg': 'jpg' };
const TYPE = { png: 'image/png', gif: 'image/gif', webp: 'image/webp', jpg: 'image/jpeg' };

// imageInfo(buf): { type, width, height } ou null (o mesmo exame das fotos de perfil).
function createChatImages({ dir, imageInfo, inUse = () => [], maxBytes = 2048 * 1024 * 1024, unusedMs = 3600000 }) {
  const root = path.resolve(dir);
  const quota = createDiskQuota({ dir: root, maxBytes });
  function store(buf) {
    const info = imageInfo(buf);
    if (!info || !EXT[info.type]) return { error: __('Use PNG, JPG, WebP ou GIF.') };
    if (info.width > MAX_SIDE || info.height > MAX_SIDE) return { error: __('A imagem pode ter até {MAX_SIDE} px de lado.', { MAX_SIDE }) };
    const name = `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32)}.${EXT[info.type]}`;
    try {
      fs.mkdirSync(root, { recursive: true });
      const target = path.join(root, name);
      if (!fs.existsSync(target)) {
        if (!quota.fits(buf.length)) return { error: __('O espaço para imagens do servidor acabou. Tente mais tarde.') };
        fs.writeFileSync(target, buf);
        quota.added(buf.length);
      } else { const now = new Date(); fs.utimesSync(target, now, now); }
    } catch { return { error: __('Não foi possível guardar a imagem.') }; }
    return { ok: true, url: `/chat-image/${name}`, width: info.width, height: info.height };
  }
  // A imagem de uma mensagem: só as que estão guardadas aqui.
  function clean(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.url !== 'string') return null;
    const match = URL.exec(raw.url);
    const width = Number(raw.width), height = Number(raw.height);
    if (!match || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) return null;
    if (!fs.existsSync(path.join(root, match[1]))) return null;
    return { url: raw.url, width, height };
  }
  function serve(req, res, next) {
    const name = req.params.file;
    if (!FILE.test(name)) return next();
    res.set({ 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Content-Type': TYPE[name.split('.').pop()] });
    res.sendFile(path.join(root, name), (err) => { if (err && !res.headersSent) res.status(404).end(); });
  }
  // As que nenhuma mensagem usa (e já têm uma hora) saem.
  function collect() {
    const used = new Set();
    for (const url of inUse()) { const match = URL.exec(url || ''); if (match) used.add(match[1]); }
    let names = [];
    try { names = fs.readdirSync(root); } catch { return; }
    const old = Date.now() - unusedMs;
    for (const name of names) {
      if (!FILE.test(name) || used.has(name)) continue;
      try { if (fs.statSync(path.join(root, name)).mtimeMs < old) fs.unlinkSync(path.join(root, name)); } catch { /* já saiu */ }
    }
    quota.changed();
  }
  return { store, clean, serve, collect };
}
module.exports = { createChatImages };

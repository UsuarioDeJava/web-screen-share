// Galeria: o que está nas pastas dos clipes e dos prints (Configurações › Clipes e prints).
// A pasta é a galeria: quem está na sala vê o que tem nela. Lê a pasta e as subpastas de um
// nível (os momentos do Salvar todos), só vídeos MP4 e imagens. O que o app salvou guarda
// também o jogo, quem aparece, a duração e uma miniatura (gallery.json e gallery-thumbs na
// pasta do app); o resto vem do nome do arquivo e da pasta.
//   createGallery({ dirs, dataDir }) -> {
//     list() -> [{ id, kind, name, folder, size, savedAt, game, people, seconds, width, height, thumb }],
//     file(id) -> { path, size, type } | null, record(kind, absPath, meta), setThumb(id, bytes),
//     thumbFile(id) -> caminho | null, remove(id), idOf(kind, absPath) }
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const KINDS = {
  clip: { exts: ['.mp4'], types: { '.mp4': 'video/mp4' } },
  print: { exts: ['.png', '.jpg', '.jpeg', '.webp'], types: { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' } },
};
const MAX_ITEMS = 5000;
const THUMB_MAX = 400 * 1024;

// "Ana clipe 2026-12-07 10.42.15.mp4" e "Ana 2026-12-07 10.42.15.png": quem e quando.
const STAMP = /^(.*?)(?: clipe)? (\d{4})-(\d{2})-(\d{2}) (\d{2})\.(\d{2})\.(\d{2})(?: \(\d+\))?$/;
// "Fortnite_Ana_08-12-26_17-03-48.mp4" (clip-names.js): o que aparece, quem e quando.
const CLIP = /^(?:(.*)_)?([^_]+)_(\d{2})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?: \(\d+\))?$/;
// "Fortnite_07-12-26_10-42" ou "07-12-26_10-42": o jogo e o momento do Salvar todos.
const MOMENT = /^(?:(.*)_)?(\d{2})-(\d{2})-(\d{2})_(\d{2})-(\d{2})$/;

function fromName(kind, file, folder) {
  const stem = file.slice(0, file.length - path.extname(file).length);
  const out = { people: [], savedAt: null, game: '' };
  const m = STAMP.exec(stem);
  const c = m ? null : CLIP.exec(stem);
  if (m) {
    if (m[1]) out.people = [m[1]];
    out.savedAt = new Date(Number(m[2]), Number(m[3]) - 1, Number(m[4]), Number(m[5]), Number(m[6]), Number(m[7])).getTime();
  } else if (c) {
    out.people = [c[2]];
    if (c[1]) out.game = c[1];
    out.savedAt = new Date(2000 + Number(c[5]), Number(c[4]) - 1, Number(c[3]), Number(c[6]), Number(c[7]), Number(c[8])).getTime();
  }
  const f = folder ? MOMENT.exec(folder) : null;
  if (!out.game && f && f[1]) out.game = f[1];
  return out;
}

function createGallery({ dirs, dataDir }) {
  const metaFile = path.join(dataDir, 'gallery.json');
  const thumbDir = path.join(dataDir, 'gallery-thumbs');
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) || {}; } catch {}
  let saveTimer = null;
  const saveMeta = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const tmp = `${metaFile}.tmp`;
      fs.promises.writeFile(tmp, JSON.stringify(meta)).then(() => fs.promises.rename(tmp, metaFile)).catch(() => {});
    }, 300);
  };
  // O id de um arquivo: o tipo e o caminho dentro da pasta (muda se mover ou renomear).
  const relOf = (kind, abs) => {
    const root = dirs()[kind];
    if (!root) return null;
    const rel = path.relative(root, abs);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
    return rel.split(path.sep).join('/');
  };
  const idFor = (kind, rel) => crypto.createHash('sha1').update(`${kind}\0${rel}`).digest('hex').slice(0, 24);
  const idOf = (kind, abs) => { const rel = relOf(kind, abs); return rel ? idFor(kind, rel) : null; };
  let index = new Map(); // id -> { kind, abs, rel, ... } da última leitura
  let listing = null; // a leitura em andamento

  async function scanKind(kind, out) {
    const root = dirs()[kind];
    if (!root) return;
    let top;
    try { top = await fs.promises.readdir(root, { withFileTypes: true }); } catch { return; }
    const entries = [];
    for (const e of top) {
      if (e.isFile()) entries.push({ folder: '', name: e.name });
      else if (e.isDirectory() && !e.name.startsWith('.')) {
        let inner = [];
        try { inner = await fs.promises.readdir(path.join(root, e.name), { withFileTypes: true }); } catch {}
        for (const f of inner) if (f.isFile()) entries.push({ folder: e.name, name: f.name });
      }
    }
    // Só os clipes ou prints; o tamanho e a data de vários de uma vez (numa pasta grande ou
    // num HD, um por um demorava). As miniaturas prontas: uma leitura da pasta delas.
    const wanted = entries.filter(({ name }) => KINDS[kind].exts.includes(path.extname(name).toLowerCase()) && !name.startsWith('.')).slice(0, MAX_ITEMS);
    const stats = new Array(wanted.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(16, wanted.length) }, async () => {
      while (next < wanted.length) {
        const i = next++;
        try { stats[i] = await fs.promises.stat(path.join(root, wanted[i].folder, wanted[i].name)); } catch { stats[i] = null; }
      }
    }));
    let thumbs;
    try { thumbs = new Set(await fs.promises.readdir(thumbDir)); } catch { thumbs = new Set(); }
    for (let i = 0; i < wanted.length; i += 1) {
      if (out.length >= MAX_ITEMS) return;
      const { folder, name } = wanted[i];
      const ext = path.extname(name).toLowerCase();
      const abs = path.join(root, folder, name);
      const st = stats[i];
      if (!st || !st.isFile() || !st.size) continue;
      const rel = folder ? `${folder}/${name}` : name;
      const id = idFor(kind, rel);
      const known = meta[id] || {};
      const guess = fromName(kind, name, folder);
      const item = {
        id, kind, name, folder, size: st.size,
        savedAt: known.savedAt || guess.savedAt || Math.round(st.mtimeMs),
        game: known.game ?? guess.game ?? '',
        people: Array.isArray(known.people) && known.people.length ? known.people : guess.people,
        seconds: Number.isFinite(known.seconds) ? known.seconds : null,
        width: known.width || null, height: known.height || null,
        thumb: thumbs.has(`${id}.jpg`),
      };
      out.push(item);
      index.set(id, { ...item, abs, type: KINDS[kind].types[ext] });
    }
  }

  return {
    idOf,
    // Vários pedidos juntos (a sua janela e quem abriu a sua galeria) usam a mesma leitura.
    list() {
      if (listing) return listing;
      listing = (async () => {
        const fresh = new Map();
        const prev = index;
        index = fresh;
        const out = [];
        try {
          await scanKind('clip', out);
          await scanKind('print', out);
        } catch (err) { index = prev; throw err; }
        out.sort((a, b) => b.savedAt - a.savedAt);
        return out;
      })().finally(() => { listing = null; });
      return listing;
    },
    // O arquivo de um id da última leitura, conferido de novo no disco e dentro da pasta.
    async file(id) {
      if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return null;
      if (!index.has(id)) await this.list();
      const item = index.get(id);
      if (!item || relOf(item.kind, item.abs) !== (item.folder ? `${item.folder}/${item.name}` : item.name)) return null;
      try {
        const st = await fs.promises.stat(item.abs);
        return st.isFile() ? { path: item.abs, size: st.size, type: item.type, kind: item.kind, name: item.name } : null;
      } catch { return null; }
    },
    // O que o app sabe na hora de salvar: { game, people, seconds, width, height, savedAt }.
    record(kind, abs, info = {}) {
      const id = idOf(kind, abs);
      if (!id) return null;
      const clean = {};
      if (typeof info.game === 'string') clean.game = info.game.slice(0, 80);
      if (Array.isArray(info.people)) clean.people = info.people.filter((p) => typeof p === 'string').map((p) => p.slice(0, 80)).slice(0, 8);
      for (const key of ['seconds', 'width', 'height', 'savedAt']) if (Number.isFinite(info[key]) && info[key] >= 0) clean[key] = info[key];
      meta[id] = { ...(meta[id] || {}), ...clean };
      saveMeta();
      return id;
    },
    async setThumb(id, bytes) {
      if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id) || !bytes || !bytes.length || bytes.length > THUMB_MAX) return false;
      // Só JPEG (o começo do arquivo).
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
      await fs.promises.mkdir(thumbDir, { recursive: true });
      await fs.promises.writeFile(path.join(thumbDir, `${id}.jpg`), bytes);
      return true;
    },
    thumbFile(id) {
      if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return null;
      const file = path.join(thumbDir, `${id}.jpg`);
      return fs.existsSync(file) ? file : null;
    },
    // Info do que já se sabe (duração e tamanho descobertos ao tocar).
    learn(id, info = {}) {
      if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id) || !index.has(id)) return;
      const clean = {};
      for (const key of ['seconds', 'width', 'height']) if (Number.isFinite(info[key]) && info[key] > 0) clean[key] = Math.round(info[key] * 10) / 10;
      if (!Object.keys(clean).length) return;
      meta[id] = { ...(meta[id] || {}), ...clean };
      saveMeta();
    },
    // Cortado: a duração nova e a miniatura fora (a sala faz outra).
    trimmed(id, seconds) {
      if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return;
      meta[id] = { ...(meta[id] || {}), seconds: Math.round(seconds * 10) / 10 };
      saveMeta();
      fs.promises.unlink(path.join(thumbDir, `${id}.jpg`)).catch(() => {});
    },
    async remove(id, trash) {
      const item = await this.file(id);
      if (!item) throw new Error('Arquivo não encontrado.');
      await trash(item.path);
      delete meta[id];
      saveMeta();
      fs.promises.unlink(path.join(thumbDir, `${id}.jpg`)).catch(() => {});
      index.delete(id);
      return true;
    },
  };
}

module.exports = { createGallery, fromName };

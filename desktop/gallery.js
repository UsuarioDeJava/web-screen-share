// Galeria: o que está nas pastas dos clipes e dos prints (Configurações › Clipes e prints).
// A pasta é a galeria: quem está na sala vê o que tem nela. Lê a pasta e as subpastas de um
// nível (os momentos do Salvar todos), só vídeos MP4 e imagens. Um clipe com a voz da chamada
// fica numa pasta só dele, com o nome do vídeo (o vídeo e o WAV de cada pessoa dentro; nos
// antigos, um WAV com todos): essa pasta vale como o próprio clipe, na raiz ou dentro de um
// momento. O que o app salvou guarda também o
// jogo, quem aparece, a duração e uma miniatura (gallery.json e gallery-thumbs na pasta do
// app); o resto vem do nome do arquivo e da pasta.
//   createGallery({ dirs, dataDir, onChange }) -> {
//     list() -> [{ id, kind, name, folder, size, savedAt, game, people, seconds, width, height, thumb,
//       voice, voices: [nome de cada voz, '' na de todos juntos], start }],
//     invalidate() (a pasta mudou por fora: a próxima lista lê de novo),
//     file(id, part?, n?) -> { path, size, type } | null (part 'voice': o WAV de voices[n]), record(kind, absPath, meta),
//     setThumb(id, bytes),
//     makeRoom(limit, trash, keep) (os clipes salvos pelo app cabem em limit bytes: os mais antigos saem),
//     thumbFile(id) -> caminho | null, remove(id), idOf(kind, absPath) }
require('./shared/i18n'); // __ e __n (textos traduzidos)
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
// Os outros dois modelos: "2026-12-08_17-03-48_Fortnite_Ana.mp4" e "Fortnite_2026-12-08_17-03-48.mp4".
const DATED = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})_(?:(.*)_)?([^_]+?)(?: \(\d+\))?$/;
const GAME_DATED = /^(?:(.*)_)?(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?: \(\d+\))?$/;
// "Fortnite_07-12-26_10-42" ou "07-12-26_10-42": o jogo e o momento do Salvar todos.
const MOMENT = /^(?:(.*)_)?(\d{2})-(\d{2})-(\d{2})_(\d{2})-(\d{2})$/;

function fromName(kind, file, folder) {
  const stem = file.slice(0, file.length - path.extname(file).length);
  const out = { people: [], savedAt: null, game: '' };
  const m = STAMP.exec(stem);
  const c = m ? null : CLIP.exec(stem);
  const d = m || c ? null : DATED.exec(stem);
  const g = m || c || d ? null : GAME_DATED.exec(stem);
  if (m) {
    if (m[1]) out.people = [m[1]];
    out.savedAt = new Date(Number(m[2]), Number(m[3]) - 1, Number(m[4]), Number(m[5]), Number(m[6]), Number(m[7])).getTime();
  } else if (c) {
    out.people = [c[2]];
    if (c[1]) out.game = c[1];
    out.savedAt = new Date(2000 + Number(c[5]), Number(c[4]) - 1, Number(c[3]), Number(c[6]), Number(c[7]), Number(c[8])).getTime();
  } else if (d || g) {
    if (d) { out.people = [d[8]]; out.game = d[7] || ''; } else out.game = g[1] || '';
    const t = (d || g).slice(d ? 1 : 2).map(Number);
    out.savedAt = new Date(t[0], t[1] - 1, t[2], t[3], t[4], t[5]).getTime();
  }
  const f = folder ? MOMENT.exec(folder) : null;
  if (!out.game && f && f[1]) out.game = f[1];
  return out;
}

// A pasta de um clipe com voz: tem o vídeo com o mesmo nome dela.
function isClipDir(name, entries) {
  return entries.some((f) => f.isFile() && path.extname(f.name).toLowerCase() === '.mp4' && f.name.slice(0, -4) === name);
}
// Os WAV da voz de um vídeo, entre os arquivos da pasta dele: um por pessoa
// ("Fortnite_Ana_08-12-26_17-03-48_voz_Bia.wav") ou, nos clipes antigos, um com todos ("..._voz.wav").
function voicesOf(video, names) {
  const start = `${video.replace(/\.mp4$/i, '')}_voz`; // i18n-ok
  return names.filter((n) => n.startsWith(start) && /^(?:_.+)?\.wav$/i.test(n.slice(start.length))).sort((a, b) => a.localeCompare(b));
}
// O nome do WAV de uma pessoa: sem o que o Windows não aceita, e sem repetir (used: os já dados).
function voiceFor(stem, name, used = new Set()) {
  const clean = String(name || '').replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').trim().slice(0, 60).replace(/[. ]+$/, '') || '1';
  let file = `${stem}_voz_${clean}.wav`; // i18n-ok
  for (let i = 2; used.has(file.toLowerCase()); i += 1) file = `${stem}_voz_${clean} (${i}).wav`; // i18n-ok
  used.add(file.toLowerCase());
  return file;
}

// Cortou o vídeo de um clipe com voz (de from a to, em segundos): os WAV ao lado são cortados no
// mesmo trecho, e o início no comentário anda junto. false: não há voz (ou não deu para ler).
async function trimVoice(videoPath, from, to) {
  const dir = path.dirname(videoPath);
  let names = [];
  try { names = await fs.promises.readdir(dir); } catch { return false; }
  let any = false;
  for (const name of voicesOf(path.basename(videoPath), names)) any = (await trimWav(path.join(dir, name), from, to)) || any;
  return any;
}
async function trimWav(file, from, to) {
  let buf;
  try { buf = await fs.promises.readFile(file); } catch { return false; }
  if (buf.length < 12 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return false;
  let fmt = null; let data = null; const infos = [];
  for (let at = 12; at + 8 <= buf.length;) {
    const id = buf.toString('latin1', at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === 'fmt ') fmt = buf.subarray(body, body + size);
    else if (id === 'data') data = buf.subarray(body, Math.min(buf.length, body + size));
    else if (id === 'LIST' && buf.toString('latin1', body, body + 4) === 'INFO') {
      for (let q = body + 4; q + 8 <= body + size;) {
        const n = buf.readUInt32LE(q + 4);
        infos.push([buf.toString('latin1', q, q + 4), buf.toString('utf8', q + 8, q + 8 + n).replace(/\0+$/, '')]);
        q += 8 + n + (n % 2);
      }
    }
    at = body + size + (size % 2);
  }
  if (!fmt || fmt.length < 16 || !data) return false;
  const rate = fmt.readUInt32LE(4);
  const block = fmt.readUInt16LE(12);
  const a = Math.min(data.length, Math.round(from * rate) * block);
  const b = Math.min(data.length, Math.round(to * rate) * block);
  const pcm = data.subarray(a, Math.max(a, b));
  const later = (text) => text.replace(/(\d{4}-\d{2}-\d{2}T[\d:.]+Z)/, (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t + from * 1000).toISOString() : iso; });
  const chunk = (id, body) => { const head = Buffer.alloc(8); head.write(id, 0, 'latin1'); head.writeUInt32LE(body.length, 4); return Buffer.concat([head, body, Buffer.alloc(body.length % 2)]); };
  const parts = [chunk('fmt ', fmt)];
  if (infos.length) parts.push(chunk('LIST', Buffer.concat([Buffer.from('INFO', 'latin1'), ...infos.map(([id, text]) => chunk(id, Buffer.from(`${id === 'ICMT' ? later(text) : text}\0`, 'utf8')))])));
  parts.push(chunk('data', pcm));
  const body = Buffer.concat([Buffer.from('WAVE', 'latin1'), ...parts]);
  const out = Buffer.concat([chunk('RIFF', body)]);
  const tmp = `${file}.corte.tmp`;
  await fs.promises.writeFile(tmp, out);
  await fs.promises.rename(tmp, file);
  return true;
}

// A lista fica na memória: abrir a Galeria não espera o disco (um HD parado leva segundos para
// voltar a girar). As pastas ficam vigiadas: mudou algo por fora do app, a lista fica velha e
// onChange avisa na hora (a Galeria lê de novo, sem piscar). Com mais de RESCAN_MS, a lista
// ainda sai da memória, e o disco é lido por trás (o que o vigia não pegou). O que o próprio
// app muda (salvar, apagar, cortar, miniatura) lê de novo antes de responder.
const RESCAN_MS = 15000;

function createGallery({ dirs, dataDir, onChange = () => {}, rescanMs = RESCAN_MS }) {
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
  let queued = null; // a leitura de novo, depois da que está em andamento
  let freshPending = false; // a leitura em andamento foi pedida porque a lista estava velha
  let cached = null; // a última lista lida
  let cachedKey = '';
  let scannedAt = 0;
  let stale = true;
  const keyOf = (items) => JSON.stringify(items);
  // O vigia de cada pasta (a dos clipes e a dos prints), refeito quando a pasta muda.
  const watchers = new Map(); // pasta -> { close }
  let watchTimer = null;
  const changedOutside = () => {
    clearTimeout(watchTimer);
    watchTimer = setTimeout(() => { stale = true; try { onChange(); } catch { /* sem a sala */ } }, 400);
    watchTimer.unref?.();
  };
  function syncWatchers() {
    const want = new Set(Object.values(dirs()).filter(Boolean));
    for (const [dir, w] of watchers) if (!want.has(dir)) { try { w.close(); } catch {} watchers.delete(dir); }
    for (const dir of want) {
      if (watchers.has(dir)) continue;
      try {
        const w = fs.watch(dir, { recursive: true, persistent: false }, changedOutside);
        w.on('error', () => { try { w.close(); } catch {} watchers.delete(dir); });
        watchers.set(dir, w);
      } catch { /* sem vigia: fica a leitura por trás */ }
    }
  }

  async function scanKind(kind, out) {
    const root = dirs()[kind];
    if (!root) return;
    let top;
    try { top = await fs.promises.readdir(root, { withFileTypes: true }); } catch { return; }
    // dir: onde o arquivo está, dentro da pasta ('', 'Momento', 'Clipe' ou 'Momento/Clipe');
    // folder: o momento do Salvar todos, que agrupa na Galeria.
    const entries = [];
    const list = async (rel) => { try { return await fs.promises.readdir(path.join(root, rel), { withFileTypes: true }); } catch { return []; } };
    for (const e of top) {
      if (e.isFile()) entries.push({ dir: '', folder: '', name: e.name });
      else if (e.isDirectory() && !e.name.startsWith('.')) {
        const inner = await list(e.name);
        const own = kind === 'clip' && isClipDir(e.name, inner);
        for (const f of inner) {
          if (f.isFile()) entries.push({ dir: e.name, folder: own ? '' : e.name, name: f.name });
          else if (!own && kind === 'clip' && f.isDirectory() && !f.name.startsWith('.')) {
            const rel = `${e.name}/${f.name}`;
            const deeper = await list(rel);
            if (isClipDir(f.name, deeper)) for (const g of deeper) if (g.isFile()) entries.push({ dir: rel, folder: e.name, name: g.name });
          }
        }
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
        try { stats[i] = await fs.promises.stat(path.join(root, wanted[i].dir, wanted[i].name)); } catch { stats[i] = null; }
      }
    }));
    let thumbs;
    try { thumbs = new Set(await fs.promises.readdir(thumbDir)); } catch { thumbs = new Set(); }
    const sounds = new Map(); // pasta -> os WAV dela
    for (const e of entries) if (e.dir && /_voz(?:_.+)?\.wav$/i.test(e.name)) sounds.set(e.dir, [...(sounds.get(e.dir) || []), e.name]);
    for (let i = 0; i < wanted.length; i += 1) {
      if (out.length >= MAX_ITEMS) return;
      const { dir, folder, name } = wanted[i];
      const ext = path.extname(name).toLowerCase();
      const abs = path.join(root, dir, name);
      const st = stats[i];
      if (!st || !st.isFile() || !st.size) continue;
      const rel = dir ? `${dir}/${name}` : name;
      const id = idFor(kind, rel);
      const known = meta[id] || {};
      const guess = fromName(kind, name, folder);
      // Quem é cada voz: o nome guardado ao salvar, na ordem em que foram salvas; sem ele, o do arquivo.
      const told = Array.isArray(known.voices) ? known.voices : [];
      const place = (n) => { const at = told.findIndex((v) => v.file === n); return at < 0 ? told.length : at; };
      const voiceFiles = kind === 'clip' && dir !== folder ? voicesOf(name, sounds.get(dir) || []).sort((a, b) => place(a) - place(b)) : [];
      const start = name.length - ext.length + '_voz_'.length;
      const item = {
        id, kind, name, folder, size: st.size,
        savedAt: known.savedAt || guess.savedAt || Math.round(st.mtimeMs),
        game: known.game ?? guess.game ?? '',
        people: Array.isArray(known.people) && known.people.length ? known.people : guess.people,
        seconds: Number.isFinite(known.seconds) ? known.seconds : null,
        // O instante do tempo zero do vídeo (ms, relógio do servidor): alinha os clipes do momento.
        start: Number.isFinite(known.start) ? known.start : null,
        width: known.width || null, height: known.height || null,
        thumb: thumbs.has(`${id}.jpg`),
        voice: voiceFiles.length > 0,
        voices: voiceFiles.map((n) => told.find((v) => v.file === n)?.name ?? n.slice(start, -4)),
      };
      out.push(item);
      index.set(id, { ...item, abs, rel, voiceFiles, type: KINDS[kind].types[ext] });
    }
  }

  return {
    idOf,
    // Vários pedidos juntos (a sua janela e quem abriu a sua galeria) usam a mesma leitura.
    list() {
      if (stale || !cached) return this.scan();
      if (freshPending && listing) return listing;
      if (Date.now() - scannedAt > rescanMs && !listing) this.scan().catch(() => {});
      return Promise.resolve(cached);
    },
    invalidate() { stale = true; },
    scan() {
      if (listing) {
        if (!stale) return listing;
        // Mudou durante uma leitura: lê de novo depois dela.
        return (queued ||= listing.catch(() => {}).then(() => { queued = null; return this.scan(); }));
      }
      const wasStale = stale || !cached;
      freshPending = wasStale;
      stale = false;
      listing = (async () => {
        const fresh = new Map();
        const prev = index;
        index = fresh;
        const out = [];
        try {
          await scanKind('clip', out);
          await scanKind('print', out);
        } catch (err) { index = prev; stale = true; throw err; }
        out.sort((a, b) => b.savedAt - a.savedAt);
        const key = keyOf(out);
        const changed = Boolean(cached) && key !== cachedKey;
        cached = out;
        cachedKey = key;
        scannedAt = Date.now();
        syncWatchers();
        // Mudou por fora (lida por trás): quem está com a Galeria aberta lê de novo.
        if (changed && !wasStale) { try { onChange(); } catch { /* sem a sala */ } }
        return out;
      })().finally(() => { listing = null; freshPending = false; });
      return listing;
    },
    // O arquivo de um id da última leitura, conferido de novo no disco e dentro da pasta.
    // part 'voice': a voz de uma pessoa (o WAV de voices[n]) ao lado do clipe, na pasta dele.
    async file(id, part = 'media', n = 0) {
      if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return null;
      if (!index.has(id)) await this.list();
      const item = index.get(id);
      if (!item || relOf(item.kind, item.abs) !== item.rel) return null;
      const sound = part === 'voice' ? item.voiceFiles[Number(n) || 0] : null;
      if (part === 'voice' && !sound) return null;
      const abs = sound ? path.join(path.dirname(item.abs), sound) : item.abs;
      try {
        const st = await fs.promises.stat(abs);
        if (part === 'voice') return st.isFile() ? { path: abs, size: st.size, type: 'audio/wav', kind: item.kind, name: sound } : null;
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
      if (Array.isArray(info.voices) && info.voices.length) clean.voices = info.voices.filter((v) => typeof v?.file === 'string').map((v) => ({ file: v.file, name: String(v.name || '').slice(0, 80) }));
      for (const key of ['seconds', 'width', 'height', 'savedAt', 'start']) if (Number.isFinite(info[key]) && info[key] >= 0) clean[key] = info[key];
      meta[id] = { ...(meta[id] || {}), ...clean };
      saveMeta();
      stale = true;
      return id;
    },
    async setThumb(id, bytes) {
      if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id) || !bytes || !bytes.length || bytes.length > THUMB_MAX) return false;
      // Só JPEG (o começo do arquivo).
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
      await fs.promises.mkdir(thumbDir, { recursive: true });
      await fs.promises.writeFile(path.join(thumbDir, `${id}.jpg`), bytes);
      const item = cached?.find((i) => i.id === id);
      if (item) { item.thumb = true; cachedKey = keyOf(cached); }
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
      const item = cached?.find((i) => i.id === id);
      if (item) {
        if (clean.seconds && !Number.isFinite(item.seconds)) item.seconds = clean.seconds;
        if (clean.width && !item.width) { item.width = clean.width; item.height = clean.height || item.height; }
        cachedKey = keyOf(cached);
      }
    },
    // Cortado a partir de from (s): a duração nova, o começo mais tarde e a miniatura fora (a
    // sala faz outra).
    trimmed(id, seconds, from = 0) {
      if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return;
      const prev = meta[id] || {};
      meta[id] = { ...prev, seconds: Math.round(seconds * 10) / 10, ...(Number.isFinite(prev.start) && from > 0 ? { start: Math.round(prev.start + from * 1000) } : {}) };
      saveMeta();
      stale = true;
      fs.promises.unlink(path.join(thumbDir, `${id}.jpg`)).catch(() => {});
    },
    // Configurações › Clipes e prints › Espaço para os clipes. Só mexe no que o app salvou (o que
    // tem data de salvo guardada): um vídeo que a pessoa pôs na pasta não conta nem sai. keep: os
    // ids que acabaram de ser salvos, que nunca saem. Devolve quantos saíram.
    async makeRoom(limit, trash, keep = []) {
      if (!Number.isFinite(limit) || limit <= 0) return 0;
      const mine = (await this.list()).filter((i) => i.kind === 'clip' && Number.isFinite(meta[i.id]?.savedAt));
      const sizes = await Promise.all(mine.map(async (i) => {
        if (!i.voice) return i.size;
        const sounds = await Promise.all(i.voices.map((_, n) => this.file(i.id, 'voice', n)));
        return i.size + sounds.reduce((sum, v) => sum + (v?.size || 0), 0);
      }));
      let total = sizes.reduce((sum, n) => sum + n, 0);
      let gone = 0;
      const old = mine.map((item, i) => ({ item, size: sizes[i] })).filter(({ item }) => !keep.includes(item.id)).sort((a, b) => a.item.savedAt - b.item.savedAt);
      for (const { item, size } of old) {
        if (total <= limit) break;
        // Aberto em outro programa: fica para a próxima vez.
        try { await this.remove(item.id, trash); total -= size; gone += 1; } catch { /* segue para o próximo */ }
      }
      return gone;
    },
    async remove(id, trash) {
      const item = await this.file(id);
      if (!item) throw new Error(__('Arquivo não encontrado.'));
      await trash(item.path);
      // A voz vai junto e a pasta do clipe some se ficar vazia.
      if (item.kind === 'clip' && isClipDir(path.basename(path.dirname(item.path)), [{ name: item.name, isFile: () => true }])) {
        const dir = path.dirname(item.path);
        for (const n of voicesOf(item.name, await fs.promises.readdir(dir).catch(() => []))) await trash(path.join(dir, n)).catch(() => {});
        await fs.promises.rmdir(dir).catch(() => {});
      }
      delete meta[id];
      saveMeta();
      fs.promises.unlink(path.join(thumbDir, `${id}.jpg`)).catch(() => {});
      index.delete(id);
      stale = true;
      return true;
    },
  };
}

module.exports = { createGallery, fromName, isClipDir, voicesOf, voiceFor, trimVoice };

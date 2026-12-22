// O perfil de cada conta (com ACCOUNTS=on): a cor, o estilo do mouse, o estilo do nick e a
// moldura, a foto e as imagens próprias (a setinha, o ping e a moldura). Fica na pasta de
// dados (profiles/<conta>.json e um arquivo por imagem) e volta a cada entrada: trocar o link
// do servidor, o navegador ou o PC não perde nada. Sem contas, o perfil fica no navegador/app.
//
//   createProfiles({ dir, log }) -> { get(id), save(id, fields), saveImage(id, kind, buf, type),
//     removeImage(id, kind), readImage(id, kind), imageTime(id, kind), remove(id) }
//   fields: { hue, color, style, look } (null apaga); kind: 'avatar' | 'cursor' | 'ping' | 'frame'
const fs = require('fs');
const path = require('path');

const KINDS = ['avatar', 'cursor', 'ping', 'frame'];
const TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const FIELDS = ['hue', 'color', 'style', 'look'];
const ID = /^a_[a-f0-9]{16}$/;

function createProfiles({ dir, log = () => {} }) {
  const jsonOf = (id) => path.join(dir, `${id}.json`);
  const imageOf = (id, kind) => path.join(dir, `${id}.${kind}`);
  const valid = (id) => typeof id === 'string' && ID.test(id);
  function write(file, data) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    fs.renameSync(tmp, file);
  }
  function get(id) {
    if (!valid(id)) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(jsonOf(id), 'utf8'));
      if (!raw || typeof raw !== 'object') return null;
      const images = {};
      for (const kind of KINDS) if (TYPES.has(raw.images?.[kind])) images[kind] = raw.images[kind];
      const out = { images };
      for (const key of FIELDS) if (key in raw) out[key] = raw[key];
      return out;
    } catch (err) {
      if (err.code !== 'ENOENT') log(`AVISO: não foi possível ler o perfil ${id} (${err.message}).`);
      return null;
    }
  }
  function store(id, profile) {
    try { write(jsonOf(id), JSON.stringify(profile)); return true; } catch (err) {
      log(`AVISO: não foi possível salvar o perfil ${id} (${err.message}).`);
      return false;
    }
  }
  function save(id, fields) {
    if (!valid(id) || !fields || typeof fields !== 'object') return false;
    const profile = get(id) || { images: {} };
    for (const key of FIELDS) {
      if (!(key in fields)) continue;
      if (fields[key] === null || fields[key] === undefined) delete profile[key];
      else profile[key] = fields[key];
    }
    return store(id, profile);
  }
  function saveImage(id, kind, buf, type) {
    if (!valid(id) || !KINDS.includes(kind) || !Buffer.isBuffer(buf) || !TYPES.has(type)) return false;
    try { write(imageOf(id, kind), buf); } catch (err) {
      log(`AVISO: não foi possível salvar a imagem do perfil ${id} (${err.message}).`);
      return false;
    }
    const profile = get(id) || { images: {} };
    profile.images[kind] = type;
    return store(id, profile);
  }
  function removeImage(id, kind) {
    if (!valid(id) || !KINDS.includes(kind)) return false;
    try { fs.rmSync(imageOf(id, kind), { force: true }); } catch {}
    const profile = get(id) || { images: {} };
    delete profile.images[kind];
    return store(id, profile);
  }
  function readImage(id, kind) {
    const profile = get(id);
    const type = profile?.images?.[kind];
    if (!type) return null;
    try { return { buf: fs.readFileSync(imageOf(id, kind)), type }; } catch { return null; }
  }
  // Quando a imagem mudou (ms), ou 0: para saber se a que está na memória ainda vale.
  function imageTime(id, kind) {
    if (!valid(id) || !KINDS.includes(kind)) return 0;
    try { return fs.statSync(imageOf(id, kind)).mtimeMs; } catch { return 0; }
  }
  function remove(id) {
    if (!valid(id)) return;
    for (const file of [jsonOf(id), ...KINDS.map((kind) => imageOf(id, kind))]) {
      try { fs.rmSync(file, { force: true }); } catch {}
    }
  }
  return { get, save, saveImage, removeImage, readImage, imageTime, remove };
}

module.exports = { createProfiles, PROFILE_IMAGE_KINDS: KINDS };

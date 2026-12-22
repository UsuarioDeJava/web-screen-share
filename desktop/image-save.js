// Salvar imagens da sala (o menu do botão direito numa imagem): as pastas de Configurações ›
// Clipes e prints (Downloads sempre, mais as que a pessoa adicionou), as subpastas de cada uma
// (um nível) e o arquivo em si: o tipo vem do conteúdo (não do endereço), o nome sem o que o
// Windows não aceita e sem apagar outro arquivo com o mesmo nome ("nome (2).png").
//   kindOf(bytes) -> 'png' | 'jpg' | 'gif' | 'webp' | 'bmp' | 'avif' | null
//   folders(config, downloads) -> [{ id, name, path, fixed? }]
//   subfolders(dir) -> [nome] (até 40, sem as ocultas)
//   write(dir, name, bytes) -> caminho do arquivo
//   addFolder(list, path) / removeFolder(list, id) -> a lista nova (a que fica no config)
require('./shared/i18n'); // __ e __n (textos traduzidos)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_BYTES = 50 * 1024 * 1024;
function kindOf(b) {
  if (!b || b.length < 12) return null;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'bmp';
  if (b.toString('latin1', 4, 12) === 'ftypavif') return 'avif';
  return null;
}
const clean = (text, max = 80) => String(text || '').replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim()
  .slice(0, max).replace(/[. ]+$/, '');

function folders(config, downloads) {
  const own = Array.isArray(config?.imageFolders) ? config.imageFolders.filter((f) => f && typeof f.id === 'string' && typeof f.path === 'string' && path.isAbsolute(f.path)) : [];
  return [{ id: 'downloads', name: __('Downloads'), path: downloads, fixed: true },
    ...own.map((f) => ({ id: f.id, name: clean(f.name, 60) || path.basename(f.path) || f.path, path: f.path }))];
}
function addFolder(list, dir) {
  const current = Array.isArray(list) ? list : [];
  if (current.some((f) => path.resolve(f.path) === path.resolve(dir))) return current;
  return [...current, { id: crypto.randomBytes(6).toString('hex'), name: path.basename(dir) || dir, path: dir }].slice(0, 30);
}
const removeFolder = (list, id) => (Array.isArray(list) ? list.filter((f) => f.id !== id) : []);

function subfolders(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !e.name.startsWith('$'))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }))
      .slice(0, 40);
  } catch { return []; }
}

// Grava sem apagar nada: com o nome ocupado, "nome (2).ext", "nome (3).ext"...
function write(dir, name, bytes) {
  const kind = kindOf(bytes);
  if (!kind || bytes.length > MAX_BYTES) throw new Error(__('Arquivo inválido.'));
  const stem = clean(name, 80) || __('imagem');
  fs.mkdirSync(dir, { recursive: true });
  for (let n = 1; n < 1000; n += 1) {
    const file = path.join(dir, `${stem}${n > 1 ? ` (${n})` : ''}.${kind}`);
    try {
      fs.writeFileSync(file, bytes, { flag: 'wx' });
      return file;
    } catch (err) { if (err.code !== 'EEXIST') throw err; }
  }
  throw new Error(__('Não foi possível salvar a imagem.'));
}

module.exports = { kindOf, clean, folders, addFolder, removeFolder, subfolders, write, MAX_BYTES };

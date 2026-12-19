// Wallpapers do app (Configurações › Aparência › Wallpaper), como o motor do CasaOS Plus: a
// pasta fixa <dados do app>/wallpapers. Cada coisa dentro dela é um wallpaper:
//   - uma pasta com project.json: um wallpaper do Wallpaper Engine, copiado como está da pasta
//     da Workshop (web e video rodam; scene e application aparecem, sem rodar, com o motivo);
//   - uma pasta com index.html (uma página), ou senão com um vídeo dentro;
//   - um vídeo solto (.mp4, .webm, .m4v, .ogv, .mov).
// Os que rodam vêm primeiro, cada grupo em ordem de nome (números pelo valor).
//
// A sala carrega os arquivos por wss-wallpaper://local/<pasta>/<arquivo> (com Range, só de
// dentro da pasta dos wallpapers) e, nas opções de arquivo e de pasta dos wallpapers,
// wss-wallpaper://pick/<caminho>: só o que você escolheu na janela do Windows (o arquivo, ou
// as imagens e vídeos direto dentro da pasta escolhida).
// A página de um wallpaper web abre num iframe por wss-wallpaper://frame/local/... (ou
// frame/builtin/...): os mesmos arquivos, e no HTML a API do Wallpaper Engine
// (pages/wallpaper-shim.js) logo no começo. Assim ele roda fora da página da sala e das
// regras de script dela.
//
//   catalog(dir) -> [{ id, title, type, supported, reason, file, base, preview, size, project }]
//   createWallpapers({ dir, builtinDir, picks: { get(), set(list) } }) -> { dir, catalog(), protocol(request),
//     addPick(path, kind), folder(path), pickUrl(path) }
//
// Os que vêm com o app (desktop/wallpapers-builtin) entram na lista com id "wss:<pasta>" e
// carregam por wss-wallpaper://builtin/<pasta>/<arquivo>; não ficam na pasta de dados.
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

const PREFIX = 'wss-wallpaper://local/';
const PICK = 'wss-wallpaper://pick/';
// Os que vêm com o app (desktop/wallpapers-builtin/<pasta>): id "wss:<pasta>", só leitura.
const BUILTIN = 'wss-wallpaper://builtin/';
const BUILTIN_DIR = path.join(__dirname, 'wallpapers-builtin');
const SHIM_FILE = path.join(__dirname, 'pages', 'wallpaper-shim.js');
const HTML_MAX = 20 * 1024 * 1024;
const VIDEO = /\.(mp4|webm|m4v|ogv|mov)$/i;
const IMAGE = /\.(jpe?g|png|gif|webp|bmp)$/i;
const HTML = /^index\.html?$/i;
const PREVIEW = /^preview\./i;
const PICKS_MAX = 100;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp',
  '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.ogv': 'video/ogg',
  '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
  '.flac': 'audio/flac', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.wasm': 'application/wasm', '.glsl': 'text/plain; charset=utf-8', '.frag': 'text/plain; charset=utf-8',
  '.vert': 'text/plain; charset=utf-8',
};

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const byName = (a, b) => collator.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
const pretty = (name) => name.replace(VIDEO, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const stringOf = (v) => (typeof v === 'string' ? v.trim() : '');
// O endereço de um arquivo de um wallpaper, cada parte escapada.
function urlOf(id, file = '') {
  const parts = String(file).split('/').filter(Boolean).map(encodeURIComponent);
  return `${PREFIX}${encodeURIComponent(id)}/${parts.join('/')}${file.endsWith('/') && parts.length ? '/' : ''}`;
}

function listFiles(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort(byName);
  } catch { return []; }
}
function sizeOf(file) { try { return fs.statSync(file).size; } catch { return 0; } }
// project.json: null sem ele ou quando não é um objeto JSON (salvo no Windows, pode começar com BOM).
function readProject(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, 'project.json'), 'utf8'); } catch { return null; }
  try {
    const p = JSON.parse(text.replace(/^﻿/, ''));
    return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
  } catch { return null; }
}
// A imagem que o project.json indica, senão um preview.* da pasta.
function previewOf(id, named, files) {
  if (named && !named.includes('..')) return urlOf(id, named.replace(/\\/g, '/').replace(/^\/+/, ''));
  const found = files.find((f) => PREVIEW.test(f) && IMAGE.test(f));
  return found ? urlOf(id, found) : null;
}

function fromProject(dir, id, p, files) {
  const type = stringOf(p.type).toLowerCase();
  let file = stringOf(p.file) || (type === 'web' ? 'index.html' : '');
  file = path.posix.normalize(`/${file.replace(/\\/g, '/')}`).replace(/^\/+/, '');
  if (file === '.' || file.split('/').includes('..')) file = '';
  const folder = file.includes('/') ? `${file.slice(0, file.lastIndexOf('/'))}/` : '';
  const supported = (type === 'web' || type === 'video') && Boolean(file);
  return {
    id, title: stringOf(p.title) || id, type: type || 'unknown', supported,
    reason: supported ? '' : type === 'scene' ? 'scene' : type === 'application' ? 'application' : 'unsupported',
    file: supported ? urlOf(id, file) : null, base: urlOf(id, folder), preview: previewOf(id, stringOf(p.preview), files),
    size: supported && type === 'video' ? sizeOf(path.join(dir, ...file.split('/'))) : 0, project: p,
  };
}

function describeFolder(dir, id) {
  const files = listFiles(dir);
  const project = readProject(dir);
  if (project) return fromProject(dir, id, project, files);
  const html = files.find((f) => HTML.test(f));
  const video = files.find((f) => VIDEO.test(f));
  const item = { id, title: pretty(id), type: 'unknown', supported: false, reason: 'unsupported', file: null, base: urlOf(id), preview: previewOf(id, '', files), size: 0, project: null };
  if (html) Object.assign(item, { type: 'web', supported: true, reason: '', file: urlOf(id, html) });
  else if (video) Object.assign(item, { type: 'video', supported: true, reason: '', file: urlOf(id, video), size: sizeOf(path.join(dir, video)) });
  return item;
}

function catalog(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const items = [];
  for (const e of entries.map((x) => x.name).sort(byName)) {
    if (e.startsWith('.')) continue;
    const full = path.join(dir, e);
    let info;
    try { info = fs.statSync(full); } catch { continue; } // pelo atalho, se for um
    if (info.isDirectory()) items.push(describeFolder(full, e));
    else if (info.isFile() && VIDEO.test(e)) {
      items.push({ id: e, title: pretty(e), type: 'video', supported: true, reason: '', file: `${PREFIX}${encodeURIComponent(e)}`, base: PREFIX, preview: null, size: info.size, project: null });
    }
  }
  // Os que rodam primeiro (cada grupo mantém a ordem de nome).
  return [...items.filter((i) => i.supported), ...items.filter((i) => !i.supported)];
}

// "bytes=a-b" -> [a, b] dentro do arquivo; sem Range: null; fora do arquivo: false.
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m) return null;
  let start; let end;
  if (m[1]) { start = Number(m[1]); end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; } else if (m[2]) { start = Math.max(0, size - Number(m[2])); end = size - 1; } else return null;
  return start <= end && start < size ? [start, end] : false;
}

// O caminho de um arquivo como a sala e os wallpapers usam: com /, sem / no fim.
const slashed = (p) => String(p).replace(/\\/g, '/').replace(/\/+$/, '');
const sameFile = process.platform === 'win32' ? (a, b) => a.toLowerCase() === b.toLowerCase() : (a, b) => a === b;
const inside = (root, file) => {
  const rel = path.relative(root, file);
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
};

// Os que vêm com o app: as pastas de builtinDir, com os endereços em wss-wallpaper://builtin/.
function builtinCatalog(builtinDir) {
  const local = (id) => `${PREFIX}${encodeURIComponent(id)}/`;
  const isFolder = (id) => { try { return fs.statSync(path.join(builtinDir, id)).isDirectory(); } catch { return false; } };
  return catalog(builtinDir).filter((w) => isFolder(w.id)).map((w) => {
    const swap = (u) => (typeof u === 'string' && u.startsWith(local(w.id)) ? `${BUILTIN}${encodeURIComponent(w.id)}/${u.slice(local(w.id).length)}` : u);
    return { ...w, id: `wss:${w.id}`, builtin: true, file: swap(w.file), base: swap(w.base), preview: swap(w.preview) };
  });
}

// O <script> da API do Wallpaper Engine, só com ASCII (a página pode ter outra codificação).
let shimTag = null;
function shimScript() {
  if (shimTag === null) {
    const src = fs.readFileSync(SHIM_FILE, 'utf8')
      .replace(/<\/(script)/gi, '<\\/$1')
      .replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
    shimTag = `<script>${src}</script>`;
  }
  return shimTag;
}
// Onde o script entra: logo depois de <head>, senão de <html>, senão do doctype (sem tirar
// a página do modo padrão), senão no começo (depois da marca de UTF-8).
function topIndex(text) {
  for (const re of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const m = re.exec(text);
    if (m) return m.index + m[0].length;
  }
  return text.startsWith('\xef\xbb\xbf') ? 3 : 0;
}
// O HTML com o script, mexendo nos bytes só onde ele entra. UTF-16: pelo texto; big-endian
// fica sem o script.
function withShim(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) {
    const text = buf.toString('utf16le', 2);
    const at = topIndex(text);
    return Buffer.concat([buf.subarray(0, 2), Buffer.from(text.slice(0, at) + shimScript() + text.slice(at), 'utf16le')]);
  }
  if (buf[0] === 0xfe && buf[1] === 0xff) return buf;
  const at = topIndex(buf.toString('latin1'));
  return Buffer.concat([buf.subarray(0, at), Buffer.from(shimScript(), 'latin1'), buf.subarray(at)]);
}

function createWallpapers({ dir, builtinDir = BUILTIN_DIR, picks = { get: () => [], set: () => {} } }) {
  const realDir = () => { try { return fs.realpathSync(dir); } catch { return path.resolve(dir); } };
  const realBuiltin = () => { try { return fs.realpathSync(builtinDir); } catch { return path.resolve(builtinDir); } };

  // wss-wallpaper://local/<pasta>/<arquivo>: o arquivo, se ficar dentro da pasta dos wallpapers
  // (builtin: dentro da pasta dos que vêm com o app).
  function localFile(pathname, builtin = false) {
    let parts;
    try { parts = pathname.split('/').filter(Boolean).map(decodeURIComponent); } catch { return null; }
    if (!parts.length || parts.some((p) => p === '.' || p === '..' || /[\\/\0:]/.test(p))) return null;
    if (builtin && parts.length < 2) return null; // dos que vêm com o app, só o que está dentro de um deles
    const root = builtin ? realBuiltin() : realDir();
    let full;
    try { full = fs.realpathSync(path.join(root, ...parts)); } catch { return null; }
    return inside(root, full) ? full : null;
  }

  // O que você escolheu nas opções dos wallpapers: { path, kind: 'file' | 'directory' }.
  const pickList = () => (Array.isArray(picks.get()) ? picks.get().filter((p) => p && typeof p.path === 'string' && (p.kind === 'file' || p.kind === 'directory')) : []);
  function addPick(file, kind) {
    const clean = slashed(path.resolve(file));
    const list = [{ path: clean, kind }, ...pickList().filter((p) => !(sameFile(p.path, clean) && p.kind === kind))].slice(0, PICKS_MAX);
    picks.set(list);
    return clean;
  }
  // Um arquivo escolhido, ou uma imagem ou vídeo direto dentro de uma pasta escolhida.
  function allowed(file) {
    const clean = slashed(path.resolve(file));
    const media = IMAGE.test(clean) || VIDEO.test(clean);
    return media && pickList().some((p) => (p.kind === 'file' ? sameFile(p.path, clean) : sameFile(slashed(path.dirname(clean)), p.path)));
  }
  // As imagens e vídeos direto dentro de uma pasta escolhida (os caminhos, com /).
  function folder(dirPath) {
    const clean = slashed(path.resolve(String(dirPath || '')));
    if (!pickList().some((p) => p.kind === 'directory' && sameFile(p.path, clean))) return null;
    return listFiles(clean).filter((f) => IMAGE.test(f) || VIDEO.test(f)).map((f) => `${clean}/${f}`);
  }
  const pickUrl = (file) => `${PICK}${encodeURIComponent(slashed(file))}`;

  async function serve(file, request) {
    const size = sizeOf(file);
    const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' };
    const range = parseRange(request.headers.get('range'), size);
    if (range === false) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } });
    const [start, end] = range || [0, Math.max(0, size - 1)];
    Object.assign(headers, { 'Accept-Ranges': 'bytes', 'Content-Length': String(size ? end - start + 1 : 0) });
    if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    if (request.method === 'HEAD' || !size) return new Response(null, { status: range ? 206 : 200, headers });
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), { status: range ? 206 : 200, headers });
  }

  // A página do wallpaper (iframe): o HTML com a API do Wallpaper Engine.
  async function serveFrame(file, request) {
    const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': TYPES[path.extname(file).toLowerCase()], 'Cache-Control': 'no-cache' };
    if (sizeOf(file) > HTML_MAX) return serve(file, request);
    let body;
    try { body = withShim(await fs.promises.readFile(file)); } catch { return new Response(null, { status: 404, headers }); }
    headers['Content-Length'] = String(body.length);
    return new Response(request.method === 'HEAD' ? null : body, { status: 200, headers });
  }

  async function protocol(request) {
    const missing = () => new Response(null, { status: 404, headers: { 'Access-Control-Allow-Origin': '*' } });
    let url;
    try { url = new URL(request.url); } catch { return missing(); }
    if (url.host === 'local' || url.host === 'builtin') {
      const file = localFile(url.pathname, url.host === 'builtin');
      if (!file) return missing();
      let stat;
      try { stat = fs.statSync(file); } catch { return missing(); }
      return stat.isFile() ? serve(file, request) : missing();
    }
    if (url.host === 'frame') {
      const m = /^\/(local|builtin)(\/.+)$/.exec(url.pathname);
      const file = m && localFile(m[2], m[1] === 'builtin');
      if (!file) return missing();
      let stat;
      try { stat = fs.statSync(file); } catch { return missing(); }
      if (!stat.isFile()) return missing();
      return /\.html?$/i.test(file) ? serveFrame(file, request) : serve(file, request);
    }
    if (url.host === 'pick') {
      let file;
      try { file = decodeURIComponent(url.pathname.slice(1)); } catch { return missing(); }
      if (!file || !path.isAbsolute(file) || !allowed(file)) return missing();
      try { if (!fs.statSync(file).isFile()) return missing(); } catch { return missing(); }
      return serve(file, request);
    }
    return missing();
  }

  return {
    dir,
    // Os seus que rodam, os que vêm com o app, e os seus que não rodam.
    catalog: () => {
      const own = catalog(dir);
      return [...own.filter((w) => w.supported), ...builtinCatalog(builtinDir), ...own.filter((w) => !w.supported)];
    },
    protocol,
    addPick,
    allowed,
    folder,
    pickUrl,
    ensure() { try { fs.mkdirSync(dir, { recursive: true }); } catch {} return dir; },
  };
}

module.exports = { createWallpapers, catalog, parseRange, withShim, PREFIX, BUILTIN };

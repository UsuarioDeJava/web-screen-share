// Os arquivos de texto da página (js, css, html, svg, json, e o wasm do leitor de códigos) comprimidos com gzip para quem aceita.
// A sala tem uns 1,5 MB de código e estilo; num servidor de casa com o upload ocupado repassando
// vídeo, isso pesa para abrir a sala e as janelas dela (Galeria, cenas). Cada arquivo é
// comprimido uma vez por versão (tamanho e data) e fica na memória. O resto, e quem não aceita
// gzip, segue para o express.static como antes.
//   createStaticGzip({ resolve(urlPath) -> caminho do arquivo | null }) -> middleware do Express
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { promisify } = require('node:util');

const gzip = promisify(zlib.gzip);
const TEXT = new Set(['.js', '.css', '.html', '.svg', '.json', '.txt', '.map', '.wasm']);
const MAX_FILE = 4 * 1024 * 1024;
const MAX_CACHE = 48 * 1024 * 1024;

// Um caminho de URL dentro de uma pasta, sem sair dela nem pegar arquivos ocultos.
function inside(root, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (rel.includes('\0') || rel.split('/').some((part) => part.startsWith('.'))) return null;
  const abs = path.resolve(root, `.${rel}`);
  return abs.startsWith(root + path.sep) ? abs : null;
}

function createStaticGzip({ resolve }) {
  const cache = new Map(); // arquivo -> { size, mtimeMs, gz }
  let cached = 0;
  async function compressed(file, st) {
    const hit = cache.get(file);
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.gz;
    const gz = await gzip(await fs.promises.readFile(file), { level: 6 });
    if (hit) cached -= hit.gz.length;
    while (cached + gz.length > MAX_CACHE && cache.size) {
      const [oldest, entry] = cache.entries().next().value;
      cache.delete(oldest);
      cached -= entry.gz.length;
    }
    cache.delete(file);
    cache.set(file, { size: st.size, mtimeMs: st.mtimeMs, gz });
    cached += gz.length;
    return gz;
  }

  return async function staticGzip(req, res, next) {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || !/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) return next();
    const file = resolve(req.path);
    if (!file || !TEXT.has(path.extname(file).toLowerCase())) return next();
    let st;
    try { st = await fs.promises.stat(file); } catch { return next(); }
    if (!st.isFile() || st.size > MAX_FILE) return next();
    let gz;
    try { gz = await compressed(file, st); } catch { return next(); }
    const etag = `W/"gz-${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    res.type(path.extname(file));
    res.setHeader('Vary', 'Accept-Encoding');
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', st.mtime.toUTCString());
    if (!res.getHeader('Cache-Control')) res.setHeader('Cache-Control', 'public, max-age=0');
    if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(etag)) return res.status(304).end();
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(gz.length));
    if (req.method === 'HEAD') return res.end();
    return res.end(gz);
  };
}

module.exports = { createStaticGzip, inside };

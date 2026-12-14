const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const express = require('express');
const { createStaticGzip, inside } = require('../../server/static-gzip');

// Um servidor com a pasta public de mentira: o gzip na frente e o express.static atrás.
async function serve() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gzip-'));
  fs.mkdirSync(path.join(root, 'js'));
  fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><p>sala</p>'.repeat(50));
  fs.writeFileSync(path.join(root, 'js', 'app.js'), 'console.log("oi");\n'.repeat(500));
  fs.writeFileSync(path.join(root, 'logo.png'), Buffer.alloc(100, 1));
  fs.writeFileSync(path.join(root, '.env'), 'SEGREDO=1');
  const app = express();
  app.use(createStaticGzip({ resolve: (url) => inside(root, url === '/' ? '/index.html' : url) }));
  app.use(express.static(root));
  const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  // http.get direto: o fetch do Node descomprime sozinho e esconde o cabeçalho.
  const get = (p, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
    const req = http.request(`${base}${p}`, { method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
  return { root, get, close: () => server.close() };
}

test('gzip: o texto da página vai comprimido para quem aceita, igual ao arquivo', async () => {
  const s = await serve();
  const r = await s.get('/js/app.js', { 'accept-encoding': 'gzip, deflate, br' });
  assert.equal(r.status, 200);
  assert.equal(r.headers['content-encoding'], 'gzip');
  assert.match(r.headers['content-type'], /javascript/);
  assert.equal(r.headers.vary, 'Accept-Encoding');
  assert.equal(zlib.gunzipSync(r.body).toString(), fs.readFileSync(path.join(s.root, 'js', 'app.js'), 'utf8'));
  assert.ok(r.body.length < fs.statSync(path.join(s.root, 'js', 'app.js')).size / 5, 'bem menor');
  const home = await s.get('/', { 'accept-encoding': 'gzip' });
  assert.equal(home.headers['content-encoding'], 'gzip');
  assert.match(zlib.gunzipSync(home.body).toString(), /<p>sala<\/p>/);
  s.close();
});

test('gzip: o navegador com o arquivo guardado recebe 304, e o HEAD só os cabeçalhos', async () => {
  const s = await serve();
  const first = await s.get('/js/app.js', { 'accept-encoding': 'gzip' });
  const again = await s.get('/js/app.js', { 'accept-encoding': 'gzip', 'if-none-match': first.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);
  const head = await s.get('/js/app.js', { 'accept-encoding': 'gzip' }, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.headers['content-length'], String(first.body.length));
  assert.equal(head.body.length, 0);
  s.close();
});

test('gzip: arquivo mudou, vai a versão nova (e outra chave de cache)', async () => {
  const s = await serve();
  const first = await s.get('/js/app.js', { 'accept-encoding': 'gzip' });
  const file = path.join(s.root, 'js', 'app.js');
  fs.writeFileSync(file, 'console.log("nova");\n'.repeat(400));
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  const second = await s.get('/js/app.js', { 'accept-encoding': 'gzip', 'if-none-match': first.headers.etag });
  assert.equal(second.status, 200);
  assert.notEqual(second.headers.etag, first.headers.etag);
  assert.match(zlib.gunzipSync(second.body).toString(), /nova/);
  s.close();
});

test('gzip: sem aceitar gzip, imagem, oculto ou fora da pasta, segue como antes', async () => {
  const s = await serve();
  const plain = await s.get('/js/app.js');
  assert.equal(plain.status, 200);
  assert.equal(plain.headers['content-encoding'], undefined);
  const png = await s.get('/logo.png', { 'accept-encoding': 'gzip' });
  assert.equal(png.headers['content-encoding'], undefined);
  const hidden = await s.get('/.env', { 'accept-encoding': 'gzip' });
  assert.equal(hidden.status, 404);
  const out = await s.get('/..%2f..%2fetc%2fpasswd', { 'accept-encoding': 'gzip' });
  assert.notEqual(out.status, 200);
  assert.equal(inside(s.root, '/../x.js'), null);
  assert.equal(inside(s.root, '/a/.git/config'), null);
  s.close();
});

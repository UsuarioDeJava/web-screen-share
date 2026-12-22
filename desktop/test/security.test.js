// Segurança do servidor exposto na internet: limites de conexão, cabeçalhos, teto de disco das
// imagens, tentativas de senha e o que quem não entrou na sala consegue pedir.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ioClient = require('../../node_modules/socket.io/client-dist/socket.io.js');
const { createConnectionLimit } = require('../../server/socket-limits');
const { createDiskQuota, quotaFromEnv } = require('../../server/disk-quota');
const { createChatImages } = require('../../server/chat-images');
const { createAccounts } = require('../../server/accounts');
const { addressKey } = require('../../server/address-key');

const ROOT = path.resolve(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wss-sec-'));

test('conexões: limite por endereço (IPv6 pelo /64) e no total, e a vaga volta quando a conexão cai', () => {
  const limit = createConnectionLimit({ perAddress: 2, total: 3 });
  const sock = (address) => Object.assign(new EventEmitter(), { handshake: { address } });
  const a1 = sock('192.0.2.1'), a2 = sock('::ffff:192.0.2.1');
  assert.equal(limit.accept(a1), true);
  assert.equal(limit.accept(a2), true);
  assert.equal(limit.accept(sock('192.0.2.1')), false, 'terceira do mesmo endereço');
  assert.equal(limit.accept(sock('2001:db8:1:2::1')), true);
  assert.equal(limit.accept(sock('2001:db8:9:9::1')), false, 'total');
  a1.emit('disconnect');
  assert.equal(limit.accept(sock('192.0.2.1')), true, 'a vaga voltou');
  assert.equal(addressKey('2001:db8:1:2:ffff::7'), addressKey('2001:db8:1:2::1'));
});

test('imagens do chat: a pasta tem teto, e as que nenhuma mensagem usa saem depois de uma hora', () => {
  const dir = tmp();
  const info = (buf) => ({ type: 'image/png', width: 10, height: 10, size: buf.length });
  const images = createChatImages({ dir, imageInfo: info, maxBytes: 2500, unusedMs: 3600000 });
  const a = images.store(Buffer.alloc(1000, 1));
  const b = images.store(Buffer.alloc(1000, 2));
  assert.ok(a.ok && b.ok);
  assert.ok(images.store(Buffer.alloc(1000, 1)).ok, 'a mesma imagem de novo não ocupa mais');
  assert.match(images.store(Buffer.alloc(1000, 3)).error, /espaço para imagens/);
  const old = new Date(Date.now() - 2 * 3600000);
  for (const name of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, name), old, old);
  const keep = images.store(Buffer.alloc(10, 9));
  fs.utimesSync(path.join(dir, keep.url.split('/').pop()), old, old);
  // A primeira continua numa mensagem; as outras duas, não.
  const usedOnly = createChatImages({ dir, imageInfo: info, maxBytes: 2500, inUse: () => [a.url, keep.url] });
  usedOnly.collect();
  assert.deepEqual(fs.readdirSync(dir).sort(), [a.url, keep.url].map((u) => u.split('/').pop()).sort());
  assert.ok(usedOnly.store(Buffer.alloc(1000, 4)).ok, 'liberou espaço');
  assert.equal(quotaFromEnv('X', 2048, {}), 2048 * 1024 * 1024);
  assert.equal(quotaFromEnv('X', 2048, { X: '100' }), 100 * 1024 * 1024);
  assert.throws(() => quotaFromEnv('X', 2048, { X: 'muito' }));
  assert.ok(createDiskQuota({ dir: path.join(dir, 'nao-existe'), maxBytes: 10 }).fits(10));
});

test('contas: senhas erradas de muitos endereços numa conta param no limite, e o IPv6 conta pelo /64', async () => {
  const acc = createAccounts({ file: path.join(tmp(), 'accounts.json'), log: () => {} });
  await acc.create({ nick: 'Dani', password: 'senha-certa' });
  for (let i = 0; i < 30; i += 1) assert.equal((await acc.login('dani', 'errada', `198.51.100.${i}`)).error, 'Nick ou senha errados.');
  assert.match((await acc.login('Dani', 'senha-certa', '203.0.113.9')).error, /Muitas tentativas/, 'trava a conta, não só o endereço');
  await acc.create({ nick: 'Eva', password: 'senha-eva' });
  for (let i = 0; i < 10; i += 1) await acc.login('Eva', 'errada', `2001:db8:5:5::${i + 1}`);
  assert.match((await acc.login('Eva', 'senha-eva', '2001:db8:5:5:abcd::1')).error, /Muitas tentativas/, 'outro endereço do mesmo /64');
  assert.equal((await acc.login('Eva', 'senha-eva', '2001:db8:6:6::1')).ok, true);
});

test('contas: muitas conferências de senha ao mesmo tempo esperam numa fila curta', async () => {
  const acc = createAccounts({ file: path.join(tmp(), 'accounts.json'), log: () => {} });
  const all = await Promise.all(Array.from({ length: 80 }, (_, i) => acc.login('ninguem', 'x', `192.0.2.${i}`)));
  assert.ok(all.some((r) => /Muitas tentativas/.test(r.error || '')), 'a fila encheu');
  assert.ok(all.filter((r) => r.error === 'Nick ou senha errados.').length >= 60, 'as que couberam foram conferidas');
});

// ---------- o servidor de verdade (contas ligadas) ----------
let server, base, sockets = [];
before(async () => {
  const port = 39000 + Math.floor(Math.random() * 500);
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: tmp(), ACCOUNTS: 'on', ROOM_COOKIE_SECURE: '0', SOCKET_MAX_PER_ADDRESS: '6',
      MEDIAMTX_WEBRTC_URL: '', MEDIAMTX_API_URL: '', LOCAL_TURN_SECRET: '', WSS_PUBLIC_TIME: '0' } });
  let out = '';
  server.stdout.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !/Servidor rodando/.test(out); i++) await sleep(50);
  assert.match(out, /Servidor rodando/);
});
after(async () => {
  for (const c of sockets) c.close();
  const exited = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await exited;
});
const connect = () => new Promise((resolve) => {
  const c = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
  sockets.push(c);
  c.on('connect', () => resolve(c));
  c.on('connect_error', () => resolve(c));
});
const ask = (c, event, data) => new Promise((resolve) => c.emit(event, data, resolve));

test('servidor: cabeçalhos de segurança, sem X-Powered-By', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'self'/);
  assert.match(res.headers.get('content-security-policy'), /(^|; )script-src 'self'(;|$)/, 'só os scripts da sala, sem script no HTML');
  assert.match(res.headers.get('content-security-policy'), /base-uri 'self'(;|$)/);
  assert.equal(res.headers.get('referrer-policy'), 'same-origin');
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('strict-transport-security'), null, 'sem certificado de verdade, sem HSTS');
  assert.equal((await fetch(`${base}/admin/`)).headers.get('x-frame-options'), 'DENY');
});

test('servidor: só o leitor de códigos pode rodar WebAssembly', async () => {
  const policy = async (at) => (await fetch(`${base}${at}`)).headers.get('content-security-policy');
  assert.match(await policy('/js/code-worker.js'), /(^|; )script-src 'self' 'wasm-unsafe-eval'(;|$)/);
  for (const at of ['/', '/js/app.js', '/js/code-lens.js', '/admin/']) assert.doesNotMatch(await policy(at), /unsafe/, at);
  const wasm = await fetch(`${base}/vendor/zxing/zxing_reader.wasm`);
  assert.equal(wasm.status, 200);
  assert.match(wasm.headers.get('content-type'), /application\/wasm/);
  assert.equal(Buffer.from(await wasm.arrayBuffer()).subarray(0, 4).toString('latin1'), '\0asm');
});

test('servidor: sem entrar na sala, nada de teste de conexão nem resumo do servidor', async () => {
  assert.equal((await fetch(`${base}/diag/down?bytes=1000000`)).status, 401);
  assert.equal((await fetch(`${base}/diag/up`, { method: 'POST', body: Buffer.alloc(1000) })).status, 401);
  assert.equal((await fetch(`${base}/diag/ping`)).status, 204, 'o ping continua aberto');
  const c = await connect();
  assert.ok((await ask(c, 'diag:server', {})).error);
  assert.ok((await ask(c, 'diag:permit', {})).error);
  assert.deepEqual(await ask(c, 'gallery:find', { name: 'Admin' }), { owner: null });
  c.close();
});

test('servidor: mensagem maior que 3 MB derruba a conexão; conexões demais do mesmo endereço caem', async () => {
  const c = await connect();
  assert.equal(c.connected, true);
  const closed = new Promise((r) => c.once('disconnect', r));
  c.emit('qualquer', 'x'.repeat(3.2 * 1024 * 1024));
  assert.match(String(await Promise.race([closed, sleep(3000).then(() => 'continuou')])), /transport close|transport error|parse error/);
  for (const s of sockets.splice(0)) s.close();
  await sleep(200);
  const many = [];
  for (let i = 0; i < 8; i++) many.push(await connect());
  await sleep(300);
  assert.equal(many.filter((s) => s.connected).length, 6);
});

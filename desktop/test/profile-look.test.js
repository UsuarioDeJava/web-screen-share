// Estilo do nick e moldura da foto: as opções (desktop/shared/profile-look.js) e, num servidor
// de verdade, o perfil chegando para os outros e a moldura personalizada (imagem).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Look = require('../shared/profile-look');
const ioClient = require('../../node_modules/socket.io/client-dist/socket.io.js');

const ROOT = path.resolve(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, base, dataDir;
const sockets = [];

// Só o começo de um PNG: o servidor confere a assinatura e o tamanho no cabeçalho.
function pngHeader(width, height) {
  const out = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(out, 0);
  out.writeUInt32BE(13, 8);
  out.write('IHDR', 12, 'latin1');
  out.writeUInt32BE(width, 16);
  out.writeUInt32BE(height, 20);
  out[24] = 8; out[25] = 6;
  return out;
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-look-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, CHAT_FILE: path.join(dataDir, 'chat.json'),
      ROOM_COOKIE_SECURE: '0', MEDIAMTX_WEBRTC_URL: '', MEDIAMTX_API_URL: '', LOCAL_TURN_SECRET: '' } });
  let out = '';
  server.stdout.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !/Servidor rodando/.test(out); i++) await sleep(50);
  assert.match(out, /Servidor rodando/);
});
after(async () => {
  for (const c of sockets) c.close();
  server?.kill();
  await sleep(100);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

function client() {
  const c = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
  c.events = [];
  c.onAny((event, ...args) => c.events.push({ event, data: args[0] }));
  sockets.push(c);
  return c;
}
const ask = (c, event, data) => new Promise((resolve) => c.emit(event, data, resolve));
async function join(name, extra = {}) {
  const c = client();
  await new Promise((r) => c.on('connect', r));
  const res = await ask(c, 'join', { name, clientId: `${name}-id`, ...extra });
  assert.ok(res && res.me, JSON.stringify(res));
  c.me = res.me;
  return c;
}
const until = async (check, label, ms = 3000) => {
  for (let t = 0; t < ms; t += 25) { if (check()) return; await sleep(25); }
  assert.fail(`esperando: ${label}`);
};
const updatesOf = (c, id) => c.events.filter((e) => e.event === 'user:updated' && e.data.id === id).map((e) => e.data);

test('opções: ids únicos, rótulo em todas e valor desconhecido vira o padrão', () => {
  for (const list of [Look.NICK_STYLES, Look.FRAMES]) {
    assert.equal(new Set(list.map((item) => item.id)).size, list.length);
    for (const item of list) assert.ok(item.label && !/[()]/.test(item.label), item.id);
  }
  assert.ok(Look.NICK_STYLES.length >= 10 && Look.FRAMES.length >= 15);
  for (const item of Look.NICK_STYLES) assert.equal(Look.normalize({ nick: item.id }).nick, item.id);
  for (const item of Look.FRAMES) assert.equal(Look.normalize({ frame: item.id }).frame, item.id);
  assert.deepEqual(Look.normalize({ nick: 'piscando', frame: 'fogo' }), { nick: 'normal', frame: 'none' });
  assert.deepEqual(Look.normalize(null), { nick: 'normal', frame: 'none' });
  assert.deepEqual(Look.normalize({ nick: ['bold'], frame: { id: 'gold' } }), { nick: 'normal', frame: 'none' });
});

test('o estilo e a moldura chegam para quem está na sala', async () => {
  const ana = await join('Ana', { look: { nick: 'neon', frame: 'crown' } });
  assert.deepEqual(ana.me.look, { nick: 'neon', frame: 'crown' });
  const bia = await join('Bia');
  ana.emit('profile', { look: { nick: 'rainbow', frame: 'custom' } });
  await until(() => updatesOf(bia, ana.me.id).some((u) => u.look?.nick === 'rainbow'), 'perfil novo da Ana');
  assert.deepEqual(updatesOf(bia, ana.me.id).at(-1).look, { nick: 'rainbow', frame: 'custom' });
  ana.emit('profile', { look: { nick: 'piscando', frame: 'fogo' } });
  await until(() => updatesOf(bia, ana.me.id).at(-1)?.look?.nick === 'normal', 'valor desconhecido vira o padrão');
  assert.deepEqual(updatesOf(bia, ana.me.id).at(-1).look, { nick: 'normal', frame: 'none' });
});

test('moldura personalizada: até 512 px, chega para os outros e some quando a pessoa sai', async () => {
  const caio = await join('Caio');
  const davi = await join('Davi');
  const big = await ask(caio, 'fx:image', { kind: 'frame', data: pngHeader(600, 600) });
  assert.equal(big.error, 'A imagem pode ter até 512 px de lado.');
  const wrong = await ask(caio, 'fx:image', { kind: 'moldura', data: pngHeader(100, 100) });
  assert.equal(wrong.error, 'Tipo de imagem inválido.');
  const ok = await ask(caio, 'fx:image', { kind: 'frame', data: pngHeader(500, 500) });
  assert.ok(ok.ok && /^\/avatar\/[0-9a-f]{32}$/.test(ok.url), JSON.stringify(ok));
  await until(() => updatesOf(davi, caio.me.id).some((u) => u.frameImg === ok.url), 'a moldura do Caio');
  const file = await fetch(base + ok.url);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'image/png');
  // A setinha continua com o limite de 256.
  const cursor = await ask(caio, 'fx:image', { kind: 'cursor', data: pngHeader(300, 300) });
  assert.equal(cursor.error, 'A imagem pode ter até 256 px de lado.');
  // Tirar a moldura.
  const removed = await ask(caio, 'fx:image', { kind: 'frame', data: null });
  assert.ok(removed.ok && removed.url === null);
  await until(() => updatesOf(davi, caio.me.id).at(-1) && !('frameImg' in updatesOf(davi, caio.me.id).at(-1)), 'sem moldura');
  assert.equal((await fetch(base + ok.url)).status, 404);
  // De novo, pelo upload por HTTP, e saindo da sala a imagem é liberada.
  const permit = await ask(caio, 'asset:permit', 'frame');
  assert.ok(permit.ok && permit.url === '/asset-upload', JSON.stringify(permit));
  const res = await fetch(base + permit.url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer ' + permit.token }, body: pngHeader(256, 256) });
  const uploaded = await res.json();
  assert.ok(res.ok && uploaded.ok && uploaded.url, JSON.stringify(uploaded));
  await until(() => updatesOf(davi, caio.me.id).some((u) => u.frameImg === uploaded.url), 'a moldura pelo HTTP');
  caio.close();
  await until(() => davi.events.some((e) => e.event === 'user:left' && e.data.id === caio.me.id), 'o Caio saiu');
  assert.equal((await fetch(base + uploaded.url)).status, 404);
});

test('erros de excesso no tom da interface', async () => {
  const eva = await join('Eva');
  let last;
  for (let i = 0; i < 14; i++) last = await ask(eva, 'fx:image', { kind: 'ping', data: pngHeader(64, 64) });
  assert.equal(last.error, 'Aguarde um instante para trocar a imagem de novo.');
});

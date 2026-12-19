// Segurança do OBS e do TURN com o servidor na internet: o endereço antigo do OBS fechado sem
// contas e sem token, a sessão antiga só com a chave da conta, o /ice-servers com login (quando
// ligado) e o limite de salas temporárias por dono.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createRooms } = require('../../server/rooms');

const ROOT = path.resolve(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wss-sec-obs-'));
const running = [];

// Um MediaMTX de mentira: aceita a publicação (201) e conta quantas chegaram.
let mtxPosts = 0;
const mtx = http.createServer((req, res) => {
  if (req.method === 'POST') mtxPosts += 1;
  req.resume();
  req.on('end', () => {
    if (req.method === 'POST') res.writeHead(201, { 'Content-Type': 'application/sdp', Location: '/x/whip/11111111-1111-1111-1111-111111111111' }).end('v=0\r\n');
    else res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"items":[]}');
  });
});
const mtxReady = new Promise((r) => mtx.listen(0, '127.0.0.1', r));

async function start(env) {
  await mtxReady;
  const mtxUrl = `http://127.0.0.1:${mtx.address().port}`;
  const port = 39600 + Math.floor(Math.random() * 300);
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: tmp(), ROOM_COOKIE_SECURE: '0', WSS_PUBLIC_TIME: '0',
      MEDIAMTX_WEBRTC_URL: mtxUrl, MEDIAMTX_API_URL: mtxUrl, LOCAL_TURN_SECRET: 'segredo-de-teste',
      ACCOUNTS: '', OBS_PUBLISH_TOKEN: '', OBS_OPEN_PUBLISH: '', ICE_REQUIRE_LOGIN: '', ...env } });
  running.push(server);
  let out = '';
  server.stdout.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !/Servidor rodando/.test(out); i++) await sleep(50);
  assert.match(out, /Servidor rodando/);
  return { base: `http://127.0.0.1:${port}`, log: () => out };
}
after(async () => {
  // Um servidor que já saiu não avisa de novo: só espera quem ainda está rodando (com prazo).
  for (const s of running) {
    if (s.exitCode !== null || s.signalCode !== null) continue;
    const exited = new Promise((r) => s.once('exit', r));
    s.kill('SIGTERM');
    await Promise.race([exited, sleep(3000).then(() => s.kill('SIGKILL'))]);
  }
  mtx.closeAllConnections();
  mtx.close();
});
const publish = (base, nick, headers = {}) => fetch(`${base}/obs/${encodeURIComponent(nick)}`, { method: 'POST', body: 'v=0\r\n',
  headers: { 'Content-Type': 'application/sdp', ...headers } });

test('OBS: sem contas e sem token, o endereço antigo fica fechado (e o log avisa das contas)', async () => {
  const { base, log } = await start({});
  const before = mtxPosts;
  const res = await publish(base, 'Fulano');
  assert.equal(res.status, 403);
  assert.match(await res.text(), /Configurações > Conexão e testes/);
  assert.equal(mtxPosts, before, 'nem chegou ao MediaMTX');
  assert.match(log(), /as contas estão desligadas/);
});

test('OBS: com OBS_OPEN_PUBLISH=1 o endereço antigo abre; com OBS_PUBLISH_TOKEN, só com o token', async () => {
  const open = await start({ OBS_OPEN_PUBLISH: '1' });
  assert.equal((await publish(open.base, 'Fulano')).status, 201);
  const token = 'a'.repeat(40);
  const closed = await start({ OBS_PUBLISH_TOKEN: token });
  assert.equal((await publish(closed.base, 'Fulano')).status, 401);
  assert.equal((await publish(closed.base, 'Fulano', { Authorization: `Bearer ${token}` })).status, 201);
});

test('OBS: com contas, encerrar a sessão do endereço antigo exige a chave da conta', async () => {
  const { base } = await start({ ACCOUNTS: 'on' });
  const hex = Buffer.from('Admin').toString('hex');
  const res = await fetch(`${base}/mtx/obs_${hex}/whip/11111111-1111-1111-1111-111111111111`, { method: 'DELETE' });
  assert.equal(res.status, 401);
});

test('TURN: com contas e ICE_REQUIRE_LOGIN=1, /ice-servers só com sessão; sem a variável, como antes', async () => {
  const strict = await start({ ACCOUNTS: 'on', ICE_REQUIRE_LOGIN: '1' });
  assert.equal((await fetch(`${strict.base}/ice-servers`)).status, 401);
  assert.equal((await fetch(`${strict.base}/ice-servers`, { headers: { Authorization: 'Bearer inventado' } })).status, 401);
  const relaxed = await start({ ACCOUNTS: 'on' });
  const res = await fetch(`${relaxed.base}/ice-servers`);
  assert.equal(res.status, 200);
  assert.match(JSON.stringify(await res.json()), /turn:/);
});

test('salas temporárias: cada dono segura no máximo duas', () => {
  const rooms = createRooms({ file: path.join(tmp(), 'rooms.json'), members: () => 1 });
  assert.ok(rooms.createTemp('Uma', 'x', '192.0.2.1').ok);
  assert.ok(rooms.createTemp('Duas', 'y', '192.0.2.1').ok);
  assert.match(rooms.createTemp('Três', 'z', '192.0.2.1').error, /Limite de salas temporárias/);
  assert.ok(rooms.createTemp('De outro', 'w', 'a:conta').ok);
  assert.ok(rooms.createTemp('Sem dono', 'v').ok, 'sem dono (chamada antiga), sem limite');
  assert.equal(JSON.stringify(rooms.list()).includes('192.0.2.1'), false, 'o endereço não vai para a lista');
});

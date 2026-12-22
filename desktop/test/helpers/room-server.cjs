// Um servidor da sala de verdade para os testes: sobe numa porta livre com a pasta de dados à
// parte, entra gente (com ou sem contas), fala com o painel /admin e reinicia.
//   const room = await createRoomServer({ accounts: true, env: {} })
//   room.join(nome) -> socket com .events, room.ask(socket, evento, dados), room.admin(ação, dados)
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ioClient = require('../../../node_modules/socket.io/client-dist/socket.io.js');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const PASSWORD = 'senha-do-teste-0001';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function createRoomServer({ accounts = false, env = {} } = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-room-'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const base = `http://127.0.0.1:${port}`;
  const sockets = [];
  const secrets = new Map(); // nick -> senha
  let server = null, cookie = '', log = '';

  async function start() {
    log = '';
    server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, CHAT_FILE: path.join(dataDir, 'chat.json'), ADMIN_PASSWORD: PASSWORD, ACCOUNTS: accounts ? 'on' : '',
        ROOM_COOKIE_SECURE: '0', MEDIAMTX_WEBRTC_URL: '', MEDIAMTX_API_URL: '', LOCAL_TURN_SECRET: '', WSS_PUBLIC_TIME: '0', ...env } });
    server.stdout.on('data', (d) => { log += d; });
    server.stderr.on('data', (d) => { log += d; });
    for (let i = 0; i < 200 && !/Servidor rodando/.test(log); i++) await sleep(50);
    assert.match(log, /Servidor rodando/);
  }
  async function stop() {
    for (const c of sockets.splice(0)) c.close();
    if (!server || server.exitCode !== null) return;
    const exited = new Promise((r) => server.once('exit', r));
    server.kill('SIGTERM');
    await exited;
  }
  // Quem faz o papel do Docker: o processo saiu sozinho, sobe de novo.
  const restartOnExit = () => new Promise((resolve) => server.once('exit', () => { cookie = ''; resolve(start()); }));
  const ask = (c, event, data) => new Promise((resolve) => c.emit(event, data, resolve));
  async function connect() {
    const c = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
    c.events = [];
    c.onAny((event, ...args) => c.events.push({ event, data: args[0] }));
    sockets.push(c);
    await new Promise((resolve, reject) => { c.on('connect', resolve); c.on('connect_error', reject); });
    return c;
  }
  // Entra (com contas, com a senha da conta criada por account()). res fica em .joined.
  async function join(name, options = {}) {
    const c = await connect();
    if (accounts) {
      const login = await ask(c, 'auth:login', { nick: name, password: secrets.get(name) });
      assert.ok(login.ok, JSON.stringify(login));
    }
    c.joined = await ask(c, 'join', { name, clientId: `${name}-id`, ...options });
    if (!options.mayFail) assert.ok(c.joined && c.joined.me, JSON.stringify(c.joined));
    return c;
  }
  async function admin(action, body, raw = false) {
    // A conta Admin nasce logo depois de o servidor abrir: as primeiras tentativas podem perder.
    for (let i = 0; !cookie && action !== 'login'; i += 1) {
      const res = await admin('login', accounts ? { nick: 'Admin', password: PASSWORD } : { password: PASSWORD });
      if (!res.ok && i > 8) assert.fail(JSON.stringify(res));
      if (!res.ok) await sleep(250);
    }
    const res = await fetch(`${base}/admin/api/${action}`, body === undefined ? { headers: { cookie } }
      : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1', cookie }, body: JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    if (raw) return res;
    return res.json();
  }
  // Cria a conta e a senha dela (a provisória já trocada).
  async function account(nick, { admin: isAdmin = false } = {}) {
    const made = await admin('account-create', { nick, password: 'provisoria1', admin: isAdmin });
    assert.ok(made.ok, JSON.stringify(made));
    const c = await connect();
    await ask(c, 'auth:login', { nick, password: 'provisoria1' });
    const changed = await ask(c, 'auth:password', { current: 'provisoria1', next: `senha-${nick}` });
    assert.ok(changed.ok, JSON.stringify(changed));
    secrets.set(nick, `senha-${nick}`);
    c.close();
    return made.account;
  }
  const got = (c, event) => c.events.filter((e) => e.event === event).map((e) => e.data);
  async function until(check, label, ms = 3000) {
    for (let t = 0; t < ms; t += 25) { const v = await check(); if (v) return v; await sleep(25); }
    return assert.fail(`esperando: ${label}`);
  }
  async function close() {
    await stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  await start();
  return { base, dataDir, start, restartOnExit, join, connect, ask, admin, account, got, until, sleep, stop, close, restart: async () => { await stop(); cookie = ''; await start(); }, log: () => log, cookie: () => cookie, forget: () => { cookie = ''; } };
}
module.exports = { createRoomServer };

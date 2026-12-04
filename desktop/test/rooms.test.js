// Salas de ponta a ponta no servidor: um servidor de verdade (porta aleatória, pasta de
// dados temporária) e clientes Socket.IO de verdade (o mesmo cliente que a página usa).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRooms } = require('../../server/rooms');
const ioClient = require('../../node_modules/socket.io/client-dist/socket.io.js');

const ROOT = path.resolve(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, base, dataDir, cookie = '';
const sockets = [];

async function start() {
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, CHAT_FILE: path.join(dataDir, 'chat.json'), ADMIN_PASSWORD: 'segredo123',
      ROOM_COOKIE_SECURE: '0', MEDIAMTX_WEBRTC_URL: '', MEDIAMTX_API_URL: '', LOCAL_TURN_SECRET: '' } });
  let out = '';
  server.stdout.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !/Servidor rodando/.test(out); i++) await sleep(50);
  assert.match(out, /Servidor rodando/);
}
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
  c.joined = res;
  return c;
}
const until = async (check, label, ms = 3000) => {
  for (let t = 0; t < ms; t += 25) { if (check()) return; await sleep(25); }
  assert.fail(`esperando: ${label}`);
};
const got = (c, event, test = () => true) => c.events.filter((e) => e.event === event && test(e.data));
const lastRooms = (c) => got(c, 'rooms:list').at(-1)?.data;
async function admin(action, body) {
  const res = await fetch(`${base}/admin/api/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1', cookie }, body: JSON.stringify(body) });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  return res.json();
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-rooms-'));
  // O chat de antes das salas (uma lista só) vira o da primeira sala.
  fs.writeFileSync(path.join(dataDir, 'chat.json'), JSON.stringify([{ id: 1, name: 'Velho', text: 'mensagem antiga', at: 1 }]));
  await start();
});
after(async () => {
  for (const c of sockets) c.close();
  server?.kill();
  await sleep(100);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('registro: temporária some vazia (com espera na queda), fixas ficam no arquivo', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wss-reg-')), 'rooms.json');
  const counts = new Map(), timers = [];
  const changes = [];
  const r = createRooms({ file, members: (id) => counts.get(id) || 0, onChange: (i) => changes.push(i),
    schedule: (f) => { timers.push(f); return f; }, cancel: () => {} });
  assert.deepEqual(r.list(), [{ id: 'sala', name: 'Geral' }]);
  const made = r.create('  Jogos   de   sexta ');
  assert.equal(made.room.name, 'Jogos de sexta');
  assert.equal(r.create('').error, 'Dê um nome para a sala.');
  assert.ok(r.move(made.room.id, -1).ok);
  assert.equal(r.defaultId(), made.room.id);
  const again = createRooms({ file });
  assert.deepEqual(again.list().map((x) => x.name), ['Jogos de sexta', 'Geral']);
  const t = r.createTemp('Rapidinha', 'x');
  assert.equal(t.room.temp, true);
  counts.set(t.room.id, 0);
  r.vacated(t.room.id, { grace: true });
  assert.ok(r.has(t.room.id), 'na queda, espera');
  counts.set(t.room.id, 1); r.occupied(t.room.id); counts.set(t.room.id, 0);
  timers.shift()();
  assert.ok(!r.has(t.room.id), 'acabou a espera vazia: some');
  const t2 = r.createTemp('Outra', 'x');
  r.vacated(t2.room.id);
  assert.ok(!r.has(t2.room.id));
  assert.deepEqual(changes.filter((c) => c && c.removed).map((c) => c.removed), [t.room.id, t2.room.id]);
  assert.ok(r.remove('sala').ok);
  assert.equal(r.remove(made.room.id).error, 'Precisa ter pelo menos uma sala fixa.');
});

test('salas no servidor: lista, chat e transmissões separados, temporária some', async () => {
  const ana = await join('Ana'), bia = await join('Bia');
  assert.equal(ana.joined.room.id, 'sala');
  assert.deepEqual(ana.joined.chat.map((m) => m.text), ['mensagem antiga'], 'o chat antigo foi pra primeira sala');
  assert.ok(ana.joined.rooms[0].members.some((m) => m.name === 'Ana'));

  // A Ana cria uma temporária e vai pra ela.
  const made = await ask(ana, 'room:create', { name: 'Jogatina' });
  assert.ok(made.ok, JSON.stringify(made));
  const tid = made.room.id;
  assert.match(tid, /^t_/);
  await until(() => got(ana, 'room:moved').length, 'a Ana recebe a sala nova');
  const moved = got(ana, 'room:moved')[0].data;
  assert.equal(moved.room.name, 'Jogatina');
  assert.equal(moved.how, 'created');
  assert.deepEqual(moved.users.map((u) => u.name), ['Ana']);
  assert.deepEqual(moved.chat, []);
  await until(() => got(bia, 'user:left', (d) => d.id === ana.me.id).length, 'a Bia vê a Ana sair');
  await until(() => lastRooms(bia)?.find((r) => r.id === tid)?.members.some((m) => m.name === 'Ana'), 'a lista de salas mostra a Ana na temporária');
  assert.equal(lastRooms(bia).find((r) => r.id === tid).temp, true);

  // Sinal e transmissão não passam de uma sala pra outra; o chat de cada sala chega a todo
  // mundo, com a sala (cada um lê e escreve no de outra sala).
  await ask(ana, 'chat:send', 'só na jogatina');
  await ask(bia, 'chat:send', 'só na geral');
  bia.emit('signal', { to: ana.me.id, data: { type: 'watch', stream: ana.me.id } });
  bia.emit('share', true, Date.now());
  await sleep(300);
  assert.deepEqual(got(ana, 'chat:message').map((e) => [e.data.room, e.data.text]), [[tid, 'só na jogatina'], ['sala', 'só na geral']]);
  assert.deepEqual(got(bia, 'chat:message').map((e) => [e.data.room, e.data.text]), [[tid, 'só na jogatina'], ['sala', 'só na geral']]);
  assert.equal(got(ana, 'signal').length, 0, 'sinal entre salas diferentes não passa');
  assert.equal(got(ana, 'user:updated', (d) => d.id === bia.me.id).length, 0, 'a transmissão da Bia fica na sala dela');
  await until(() => lastRooms(ana)?.find((r) => r.id === 'sala')?.members.find((m) => m.name === 'Bia')?.live, 'a lista mostra a Bia ao vivo');
  assert.equal(lastRooms(ana).find((r) => r.id === 'sala').live, 1);

  // A Bia vai pra temporária: vê a Ana e o chat de lá; a Ana vê a Bia (transmitindo) chegar.
  const sw = await ask(bia, 'room:switch', { room: tid });
  assert.ok(sw.ok);
  await until(() => got(bia, 'room:moved').length, 'a Bia recebe a sala');
  const biaMoved = got(bia, 'room:moved')[0].data;
  assert.deepEqual(biaMoved.users.map((u) => u.name).sort(), ['Ana', 'Bia']);
  assert.deepEqual(biaMoved.chat.map((m) => m.text), ['só na jogatina']);
  await until(() => got(ana, 'user:joined', (d) => d.id === bia.me.id && d.sharing).length, 'a Ana vê a Bia chegar transmitindo');
  ana.emit('signal', { to: bia.me.id, data: { type: 'watch', stream: bia.me.id } });
  await until(() => got(bia, 'signal').length, 'na mesma sala o sinal passa');

  // Sala que não existe.
  assert.equal((await ask(bia, 'room:switch', { room: 't_0000000000000000' })).error, 'Essa sala não existe mais.');

  // As duas saem: a temporária some.
  await ask(ana, 'room:switch', { room: 'sala' });
  await ask(bia, 'room:switch', { room: 'sala' });
  await until(() => lastRooms(ana) && !lastRooms(ana).some((r) => r.id === tid), 'a temporária vazia some');
  assert.equal((await ask(ana, 'room:switch', { room: tid })).error, 'Essa sala não existe mais.');
});

test('queda de conexão: a temporária espera a pessoa voltar', async () => {
  const cid = await join('Cid');
  const made = await ask(cid, 'room:create', { name: 'Volto já' });
  cid.io.engine.close(); // cai a conexão (não é sair)
  await sleep(400);
  const dan = await join('Dan');
  assert.ok(dan.joined.rooms.some((r) => r.id === made.room.id), 'a sala ainda existe');
  const back = await join('Cid', { clientId: 'Cid-id', room: made.room.id });
  assert.equal(back.joined.room.id, made.room.id, 'voltou pra mesma sala');
  assert.deepEqual(back.joined.users.map((u) => u.name), ['Cid']);
  back.emit('leave');
  await until(() => lastRooms(dan) && !lastRooms(dan).some((r) => r.id === made.room.id), 'saiu de vez: some');
});

test('administração: salas fixas, levar alguém, apagar leva pra entrada; chat das fixas fica salvo', async () => {
  assert.ok((await admin('login', { password: 'segredo123' })).ok);
  const eva = await join('Eva');
  const made = await admin('room-create', { name: 'Filmes' });
  assert.ok(made.ok, JSON.stringify(made));
  const fid = made.room.id;
  await until(() => lastRooms(eva)?.some((r) => r.id === fid), 'a sala nova aparece pra todo mundo');
  assert.ok((await admin('user-move', { id: eva.me.id, room: fid })).ok);
  await until(() => got(eva, 'room:moved', (d) => d.room.id === fid && d.how === 'admin').length, 'a Eva foi levada');
  await ask(eva, 'chat:send', 'pipoca');
  assert.ok((await admin('room-rename', { id: fid, name: 'Cinema' })).ok);
  await until(() => lastRooms(eva)?.find((r) => r.id === fid)?.name === 'Cinema', 'o nome novo chega');
  const state = await (await fetch(`${base}/admin/api/state`, { headers: { cookie } })).json();
  assert.equal(state.rooms.find((r) => r.id === fid).people, 1);
  assert.equal(state.online.find((u) => u.name === 'Eva').room, fid);
  // O chat das fixas vai pro arquivo (por sala).
  await sleep(2600);
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'chat.json'), 'utf8'));
  assert.equal(saved.v, 2);
  assert.deepEqual(saved.rooms[fid].map((m) => m.text), ['pipoca']);
  assert.ok(saved.rooms.sala.some((m) => m.text === 'só na geral'));
  assert.ok(!Object.keys(saved.rooms).some((id) => id.startsWith('t_')), 'temporária não vai pro arquivo');
  // Apagar: a Eva volta pra entrada.
  assert.ok((await admin('room-delete', { id: fid })).ok);
  await until(() => got(eva, 'room:moved', (d) => d.room.id === 'sala' && d.how === 'removed').length, 'apagou: a Eva vai pra entrada');
  assert.equal((await admin('room-delete', { id: 'sala' })).error, 'Precisa ter pelo menos uma sala fixa.');
  // Desligar as temporárias.
  assert.ok((await admin('settings', { settings: { tempRooms: false } })).ok);
  assert.equal((await ask(eva, 'room:create', { name: 'Nope' })).error, 'Criar salas está desligado neste servidor.');
  await admin('settings', { settings: { tempRooms: true } });
});

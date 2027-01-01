// Canais de texto: o histórico em blocos (chat-archive.js), que guarda tudo, e o servidor de
// ponta a ponta: criar o canal na administração, ninguém entra nele, o chat dele vai para todo
// mundo, "carregar mais" pagina até a primeira mensagem, editar e reagir numa mensagem antiga,
// apagar o chat apaga o arquivo, e tudo continua depois de reiniciar.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ioClient = require('../../node_modules/socket.io/client-dist/socket.io.js');
const { createChatArchive } = require('../../server/chat-archive');

const ROOT = path.resolve(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const msg = (id, extra = {}) => ({ id, name: 'Ana', text: `m${id}`, at: id, author: 'n:ana', ...extra });

test('histórico em blocos: página, mais antigas, editar, reabrir e apagar', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-archive-'));
  try {
    const a = createChatArchive({ dir, chunkSize: 100, writeDelayMs: 10 });
    const ids = Array.from({ length: 250 }, (_, i) => 1000 + i);
    a.append('f_aaaaaaaaaaaa', ids.slice(0, 120).map((id) => msg(id)));
    a.append('f_aaaaaaaaaaaa', ids.slice(120).map((id) => msg(id, id === 1200 ? { image: { url: '/chat-image/x.png' } } : {})));
    a.append('f_aaaaaaaaaaaa', [msg(1100)]); // repetida: fica de fora
    assert.equal(a.count('f_aaaaaaaaaaaa'), 250);
    assert.equal(a.lastId('f_aaaaaaaaaaaa'), 1249);
    assert.deepEqual(a.images(), ['/chat-image/x.png']);

    let page = await a.page('f_aaaaaaaaaaaa', Infinity, 30);
    assert.deepEqual(page.messages.map((m) => m.id), ids.slice(-30));
    assert.equal(page.more, true);
    page = await a.page('f_aaaaaaaaaaaa', 1105, 30); // atravessa dois blocos
    assert.deepEqual(page.messages.map((m) => m.id), ids.slice(75, 105));
    page = await a.page('f_aaaaaaaaaaaa', 1010, 30);
    assert.deepEqual(page.messages.map((m) => m.id), ids.slice(0, 10));
    assert.equal(page.more, false);

    assert.equal((await a.get('f_aaaaaaaaaaaa', 1050)).text, 'm1050');
    assert.equal(await a.get('f_aaaaaaaaaaaa', 999), null);
    await a.update('f_aaaaaaaaaaaa', 1050, (m) => { m.text = 'editada'; return true; });
    await a.update('f_aaaaaaaaaaaa', 1240, (m) => { m.reactions = [{ emoji: '🔥', names: ['Bia'] }]; return true; });
    // A citação acompanha a edição, no mesmo bloco e nos de depois (fechado e aberto).
    const quote = { replyTo: { id: 2010, name: 'Ana', text: 'antes' } };
    a.append('f_cccccccccccc', Array.from({ length: 250 }, (_, i) => msg(2000 + i, [20, 150, 240].includes(i) ? structuredClone(quote) : {})));
    await a.update('f_cccccccccccc', 2010, (m) => { m.text = 'depois'; return true; }, (reply, m) => { reply.text = m.text; });
    await a.flush();
    const quoted = createChatArchive({ dir, chunkSize: 100 });
    for (const id of [2020, 2150, 2240]) assert.equal((await quoted.get('f_cccccccccccc', id)).replyTo.text, 'depois', String(id));

    const b = createChatArchive({ dir, chunkSize: 100 });
    assert.equal(b.count('f_aaaaaaaaaaaa'), 250);
    assert.equal((await b.get('f_aaaaaaaaaaaa', 1050)).text, 'editada');
    assert.deepEqual((await b.get('f_aaaaaaaaaaaa', 1240)).reactions, [{ emoji: '🔥', names: ['Bia'] }]);
    b.append('f_aaaaaaaaaaaa', [msg(1300)]);
    assert.equal(b.lastId('f_aaaaaaaaaaaa'), 1300);
    await b.clear('f_aaaaaaaaaaaa');
    assert.equal(b.count('f_aaaaaaaaaaaa'), 0);
    assert.deepEqual(b.images(), []);
    assert.equal(fs.existsSync(path.join(dir, 'f_aaaaaaaaaaaa')), false);
    b.append('f_aaaaaaaaaaaa', [msg(2000)]); // depois de apagar, começa de novo
    await b.flush();
    assert.deepEqual((await createChatArchive({ dir }).page('f_aaaaaaaaaaaa')).messages.map((m) => m.id), [2000]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

let server, base, port, dataDir, cookie = '';
const sockets = [];
async function start() {
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, CHAT_FILE: path.join(dataDir, 'chat.json'), CHAT_ARCHIVE_DIR: path.join(dataDir, 'hd', 'arquivo'),
      ADMIN_PASSWORD: 'segredo123', ROOM_COOKIE_SECURE: '0', MEDIAMTX_WEBRTC_URL: '', MEDIAMTX_API_URL: '', LOCAL_TURN_SECRET: '', WSS_PUBLIC_TIME: '0' } });
  let out = '';
  server.stdout.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !/Servidor rodando/.test(out); i++) await sleep(50);
  assert.match(out, /Servidor rodando/);
}
async function stop() {
  for (const c of sockets.splice(0)) c.close();
  const exited = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await exited;
}
function client() {
  const c = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
  c.events = [];
  c.onAny((event, ...args) => c.events.push({ event, data: args[0] }));
  sockets.push(c);
  return c;
}
const ask = (c, event, data) => new Promise((resolve) => c.emit(event, data, resolve));
async function join(name, room) {
  const c = client();
  await new Promise((r) => c.on('connect', r));
  const res = await ask(c, 'join', { name, clientId: `${name}-id`, ...(room ? { room } : {}) });
  assert.ok(res && res.me, JSON.stringify(res));
  c.joined = res;
  return c;
}
const until = async (check, label, ms = 3000) => {
  for (let t = 0; t < ms; t += 25) { const v = check(); if (v) return v; await sleep(25); }
  assert.fail(`esperando: ${label}`);
};
const got = (c, event) => c.events.filter((e) => e.event === event).map((e) => e.data);
async function admin(action, body) {
  const res = await fetch(`${base}/admin/api/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1', cookie }, body: JSON.stringify(body) });
  const setCookie = res.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  return res.json();
}

before(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-text-'));
  port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
});
after(async () => {
  for (const c of sockets) c.close();
  server?.kill();
  await sleep(100);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('canal de texto no servidor: ninguém entra, chat para todos, carregar mais, editar e reagir no arquivo', async () => {
  // Um canal com 260 mensagens antigas (já no arquivo) e 100 recentes (no chat.json).
  const roomId = 'f_bbbbbbbbbbbb';
  fs.writeFileSync(path.join(dataDir, 'rooms.json'), JSON.stringify({ rooms: [{ id: 'sala', name: 'Geral' }, { id: roomId, name: 'memes', kind: 'text' }] }));
  const t0 = Date.now() - 1e6;
  const old = Array.from({ length: 260 }, (_, i) => msg(t0 + i, { name: i % 2 ? 'Bia' : 'Ana', author: i % 2 ? 'n:bia' : 'n:ana' }));
  old[3].replyTo = { id: t0, name: 'Ana', text: `m${t0}` }; // resposta que também já está no arquivo
  const seed = createChatArchive({ dir: path.join(dataDir, 'hd', 'arquivo') });
  seed.append(roomId, old);
  await seed.flush();
  const recent = Array.from({ length: 100 }, (_, i) => msg(t0 + 1000 + i));
  recent[9].replyTo = { id: t0, name: 'Ana', text: `m${t0}` }; // e uma nas recentes
  // Uma mensagem só com imagem, e a resposta a ela.
  const image = { url: `/chat-image/${'a'.repeat(32)}.png`, width: 10, height: 10 };
  fs.mkdirSync(path.join(dataDir, 'chat-images'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'chat-images', `${'a'.repeat(32)}.png`), 'x');
  Object.assign(recent[10], { text: '', image });
  recent[11].replyTo = { id: recent[10].id, name: 'Ana', text: 'Imagem', media: { kind: 'image' } };
  fs.writeFileSync(path.join(dataDir, 'chat.json'), JSON.stringify({ v: 2, rooms: { [roomId]: recent } }));
  await start();

  const ana = await join('Ana', roomId);
  assert.equal(ana.joined.room.id, 'sala', 'pedir o canal de texto na entrada: vai para a sala de voz');
  const memes = ana.joined.rooms.find((r) => r.id === roomId);
  assert.equal(memes.kind, 'text');
  assert.deepEqual(memes.members, []);
  assert.equal((await ask(ana, 'room:switch', { room: roomId })).error, 'Canais de texto não têm voz nem transmissões.');

  // As últimas 50, depois páginas de 50 até a primeira.
  let page = await ask(ana, 'chat:history', { room: roomId });
  assert.equal(page.chat.length, 50);
  assert.equal(page.chat.at(-1).id, t0 + 1099);
  assert.equal(page.more, true);
  assert.equal(page.chat[0].author, undefined, 'o autor não vai para a sala');
  const all = [...page.chat];
  while (page.more) {
    page = await ask(ana, 'chat:history', { room: roomId, before: all[0].id });
    assert.equal(page.before, all[0].id);
    all.unshift(...page.chat);
  }
  assert.equal(all.length, 360);
  assert.deepEqual(all.map((m) => m.id), [...old, ...recent].map((m) => m.id));

  // Editar a própria mensagem antiga (a Ana escreveu a primeira) e reagir numa antiga.
  const edit = await ask(ana, 'chat:edit', { room: roomId, id: t0, text: 'primeira editada' });
  assert.deepEqual(edit, { ok: true });
  assert.equal((await ask(ana, 'chat:edit', { room: roomId, id: t0 + 1, text: 'não é minha' })).error, 'Você só pode editar as suas mensagens.');
  assert.deepEqual(await ask(ana, 'chat:edit', { room: roomId, id: recent[10].id, text: 'agora com legenda' }), { ok: true });
  const bia = await join('Bia');
  assert.deepEqual(await ask(bia, 'chat:react', { room: roomId, id: t0 + 5, emoji: '🔥' }), { ok: true, on: true });
  const reaction = await until(() => got(ana, 'chat:reaction').find((r) => r.id === t0 + 5), 'a Ana vê a reação');
  assert.equal(reaction.room, roomId);
  assert.deepEqual(reaction.reactions, [{ emoji: '🔥', names: ['Bia'] }]);
  // Responder uma antiga: a citação vem do arquivo.
  const answer = await ask(bia, 'chat:send', { room: roomId, text: 'lembro disso', replyTo: t0 });
  const line = await until(() => got(ana, 'chat:message').find((m) => m.id === answer.id), 'a Ana recebe a resposta');
  assert.equal(line.room, roomId);
  assert.deepEqual(line.replyTo, { id: t0, name: 'Ana', text: 'primeira editada' });

  // Mensagens novas empurram as mais antigas das recentes para o arquivo; nada se perde.
  for (let i = 0; i < 4; i++) assert.ok((await ask(ana, 'chat:send', { room: roomId, text: `nova ${i}` })).ok);
  await stop();
  await start();
  const cleo = await join('Cleo');
  const first = await ask(cleo, 'chat:history', { room: roomId, before: t0 + 2 });
  assert.deepEqual(first.chat.map((m) => m.text), ['primeira editada', 'm' + (t0 + 1)]);
  assert.equal(first.more, false);
  // As respostas guardam o trecho novo: no arquivo, nas recentes e na que citava a imagem.
  const quoteOf = async (id) => (await ask(cleo, 'chat:history', { room: roomId, before: id + 1 })).chat.at(-1).replyTo;
  for (const id of [old[3].id, recent[9].id]) assert.deepEqual(await quoteOf(id), { id: t0, name: 'Ana', text: 'primeira editada' });
  assert.deepEqual(await quoteOf(recent[11].id), { id: recent[10].id, name: 'Ana', text: 'agora com legenda' });
  const latest = await ask(cleo, 'chat:history', { room: roomId });
  assert.deepEqual(latest.chat.slice(-5).map((m) => m.text), ['lembro disso', 'nova 0', 'nova 1', 'nova 2', 'nova 3']);
  const reacted = (await ask(cleo, 'chat:history', { room: roomId, before: t0 + 6 })).chat.at(-1);
  assert.deepEqual(reacted.reactions, [{ emoji: '🔥', names: ['Bia'] }]);

  // Administração: o canal não recebe pessoas; apagar o chat apaga o arquivo.
  assert.ok((await admin('login', { password: 'segredo123' })).ok);
  assert.equal((await admin('user-move', { id: cleo.id, room: roomId })).error, 'Canais de texto não recebem pessoas.');
  const created = await admin('room-create', { name: 'avisos', kind: 'text' });
  assert.equal(created.room.kind, 'text');
  assert.equal((await admin('room-delete', { id: 'sala' })).error, 'Precisa ter pelo menos uma sala de voz.');
  assert.ok((await admin('chat-clear', { room: roomId })).ok);
  await until(() => got(cleo, 'chat:cleared').some((e) => e.room === roomId), 'a Cleo vê o chat apagado');
  const empty = await ask(cleo, 'chat:history', { room: roomId });
  assert.deepEqual(empty.chat, []);
  assert.equal(empty.more, false);
  await sleep(100);
  assert.equal(fs.existsSync(path.join(dataDir, 'hd', 'arquivo', roomId)), false);
});

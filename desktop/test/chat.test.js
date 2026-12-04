// Chat de ponta a ponta no servidor: responder, editar a própria mensagem, reagir (gente e
// bot) e o histórico com tudo isso depois de reiniciar o servidor.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ioClient = require('../../node_modules/socket.io/client-dist/socket.io.js');

const ROOT = path.resolve(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, base, port, dataDir, cookie = '';
const sockets = [];

async function start() {
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, CHAT_FILE: path.join(dataDir, 'chat.json'), ADMIN_PASSWORD: 'segredo123',
      ROOM_COOKIE_SECURE: '0', MEDIAMTX_WEBRTC_URL: '', MEDIAMTX_API_URL: '', LOCAL_TURN_SECRET: '', WSS_PUBLIC_TIME: '0' } });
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
function client(auth) {
  const c = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false, auth });
  c.events = [];
  c.onAny((event, ...args) => c.events.push({ event, data: args[0] }));
  sockets.push(c);
  return c;
}
const ask = (c, event, data) => new Promise((resolve) => c.emit(event, data, resolve));
async function join(name) {
  const c = client();
  await new Promise((r) => c.on('connect', r));
  const res = await ask(c, 'join', { name, clientId: `${name}-id` });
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
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-chat-'));
  port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  await start();
});
after(async () => {
  for (const c of sockets) c.close();
  server?.kill();
  await sleep(100);
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('responder, editar, reagir e o histórico depois de reiniciar', async () => {
  const ana = await join('Ana');
  const bruno = await join('Bruno');

  const first = await ask(ana, 'chat:send', 'oi, alguém aí?');
  assert.ok(first.ok && Number.isFinite(first.id));
  // Resposta: leva o nome e um trecho da mensagem respondida.
  const answer = await ask(bruno, 'chat:send', { text: 'eu! @Ana', replyTo: first.id });
  assert.ok(answer.ok);
  const replied = await until(() => got(ana, 'chat:message').find((m) => m.id === answer.id), 'a resposta');
  assert.deepEqual(replied.replyTo, { id: first.id, name: 'Ana', text: 'oi, alguém aí?' });
  // Resposta a uma mensagem que não existe: vai sem a citação.
  const lost = await ask(bruno, 'chat:send', { text: 'perdida', replyTo: 123 });
  assert.equal((await until(() => got(ana, 'chat:message').find((m) => m.id === lost.id), 'sem citação')).replyTo, undefined);
  // Quem escreveu fica só no servidor.
  assert.equal(replied.author, undefined);

  // Editar: só a própria; a citação da resposta acompanha.
  assert.equal((await ask(bruno, 'chat:edit', { id: first.id, text: 'hackeado' })).error, 'Você só pode editar as suas mensagens.');
  assert.equal((await ask(ana, 'chat:edit', { id: first.id, text: '   ' })).error, 'Mensagem vazia.');
  assert.equal((await ask(ana, 'chat:edit', { id: 1, text: 'x' })).error, 'Essa mensagem não está mais no chat.');
  assert.ok((await ask(ana, 'chat:edit', { id: first.id, text: 'oi, alguém na sala?' })).ok);
  const edit = await until(() => got(bruno, 'chat:edited')[0], 'a edição');
  assert.equal(edit.id, first.id);
  assert.equal(edit.text, 'oi, alguém na sala?');
  assert.ok(Number.isFinite(edit.edited));

  // Reagir: liga, desliga, vários emojis e um só emoji por vez.
  assert.equal((await ask(bruno, 'chat:react', { id: first.id, emoji: 'oi' })).error, 'Use um emoji.');
  assert.equal((await ask(bruno, 'chat:react', { id: first.id, emoji: '👍👍' })).error, 'Use um emoji.');
  assert.deepEqual(await ask(bruno, 'chat:react', { id: first.id, emoji: '👍' }), { ok: true, on: true });
  assert.deepEqual(await ask(ana, 'chat:react', { id: first.id, emoji: '👍' }), { ok: true, on: true });
  assert.deepEqual(await ask(ana, 'chat:react', { id: first.id, emoji: '🇧🇷' }), { ok: true, on: true });
  assert.deepEqual(await ask(ana, 'chat:react', { id: first.id, emoji: '👍🏽' }), { ok: true, on: true });
  assert.deepEqual(await ask(ana, 'chat:react', { id: first.id, emoji: '👍🏽' }), { ok: true, on: false });
  assert.deepEqual(await ask(ana, 'chat:react', { id: first.id, emoji: '🇧🇷', on: true }), { ok: true, on: true }); // já estava
  const last = await until(() => got(bruno, 'chat:reaction').at(-1)?.emoji === '👍🏽' && got(bruno, 'chat:reaction').at(-1), 'as reações');
  assert.equal(last.on, false);
  assert.deepEqual(last.reactions, [{ emoji: '👍', names: ['Bruno', 'Ana'] }, { emoji: '🇧🇷', names: ['Ana'] }]);

  // Bot: reage, responde e edita a própria mensagem pelo kit.
  assert.ok((await admin('login', { password: 'segredo123' })).ok);
  const { token } = await admin('bot-create', { name: 'DJ' });
  const { WssBot } = require('../../bots/wss-bot');
  const bot = new WssBot({ server: base, token });
  await bot.connect();
  const seen = [];
  bot.on('reaction', (r) => seen.push(r));
  assert.deepEqual(await bot.react(first.id, '🎵'), { ok: true, on: true });
  const said = await bot.reply({ id: answer.id }, 'tocando agora');
  assert.ok(said.ok);
  assert.ok((await bot.edit(said.id, 'tocando agora: música')).ok);
  assert.equal((await bot.edit(first.id, 'não é minha')).error, 'Você só pode editar as suas mensagens.');
  const botMsg = await until(() => got(ana, 'chat:message').find((m) => m.id === said.id), 'a resposta do bot');
  assert.equal(botMsg.bot, true);
  assert.equal(botMsg.replyTo.name, 'Bruno');
  await until(() => seen.some((r) => r.emoji === '🎵' && r.name === 'DJ'), 'o bot vê a própria reação');
  await bot.close();

  // Reiniciou: o histórico volta com resposta, edição e reações; editar continua só pra quem escreveu.
  await stop();
  await start();
  const again = await join('Ana');
  const history = again.joined.chat;
  const saved = history.find((m) => m.id === first.id);
  assert.equal(saved.text, 'oi, alguém na sala?');
  assert.ok(Number.isFinite(saved.edited));
  assert.deepEqual(saved.reactions.map((r) => r.emoji), ['👍', '🇧🇷', '🎵']);
  assert.equal(saved.author, undefined);
  assert.equal(history.find((m) => m.id === answer.id).replyTo.text, 'oi, alguém na sala?');
  assert.ok((await ask(again, 'chat:edit', { id: first.id, text: 'editada depois de reiniciar' })).ok);
  const bruno2 = await join('Bruno');
  assert.equal((await ask(bruno2, 'chat:edit', { id: first.id, text: 'não' })).error, 'Você só pode editar as suas mensagens.');
  assert.ok((await ask(bruno2, 'chat:edit', { id: answer.id, text: 'eu! @Ana (editado)' })).ok);
});

test('chat de outra sala: lê o histórico, manda, responde e reage; o bot só vê a sala dele', async () => {
  const ana = await join('Ana2');
  const bia = await join('Bia2');
  const created = await ask(bia, 'room:create', { name: 'Jogatina' });
  assert.ok(created && !created.error, JSON.stringify(created));
  const tid = await until(() => got(bia, 'room:moved').at(-1)?.room?.id, 'a Bia na sala nova');
  const home = ana.joined.room.id;
  cookie = ''; // o servidor reiniciou no outro teste
  assert.ok((await admin('login', { password: 'segredo123' })).ok);
  const { token } = await admin('bot-create', { name: 'Radio' });
  const { WssBot } = require('../../bots/wss-bot');
  const bot = new WssBot({ server: base, token });
  await bot.connect();
  const botSaw = [];
  bot.on('chat', (m) => botSaw.push(m.text));

  // A Bia (na Jogatina) escreve no chat da sala da Ana: a Ana recebe, com a sala.
  const sent = await ask(bia, 'chat:send', { text: 'oi da jogatina', room: home });
  assert.ok(sent.ok);
  const msg = await until(() => got(ana, 'chat:message').find((m) => m.id === sent.id), 'a Ana recebe');
  assert.equal(msg.room, home);
  assert.equal(msg.name, 'Bia2');
  // A Ana responde lá na Jogatina e reage; a Bia edita a dela.
  const reply = await ask(ana, 'chat:send', { text: 'oi!', room: tid, replyTo: sent.id });
  assert.ok(reply.ok);
  const there = await until(() => got(bia, 'chat:message').find((m) => m.id === reply.id), 'a Bia recebe');
  assert.equal(there.room, tid);
  assert.equal(there.replyTo, undefined, 'a respondida é de outra sala: vai sem citação');
  assert.deepEqual(await ask(ana, 'chat:react', { id: sent.id, emoji: '👋', room: home }), { ok: true, on: true });
  assert.ok((await ask(bia, 'chat:edit', { id: sent.id, text: 'oi da jogatina!', room: home })).ok);
  assert.equal((await ask(bia, 'chat:edit', { id: sent.id, text: 'x' })).error, 'Essa mensagem não está mais no chat.', 'sem room: a sala dela');
  assert.equal((await ask(bia, 'chat:send', { text: 'x', room: 'nao-existe' })).error, 'Essa sala não existe mais.');

  // O histórico de outra sala.
  const history = await ask(ana, 'chat:history', { room: tid });
  assert.equal(history.room, tid);
  assert.deepEqual(history.chat.map((m) => m.text), ['oi!']);
  assert.equal((await ask(ana, 'chat:history', { room: 'nao-existe' })).error, 'Essa sala não existe mais.');
  const homeHistory = (await ask(bia, 'chat:history', { room: home })).chat.find((m) => m.id === sent.id);
  assert.equal(homeHistory.text, 'oi da jogatina!');
  assert.deepEqual(homeHistory.reactions, [{ emoji: '👋', names: ['Ana2'] }]);

  // O bot (na sala da Ana) vê a mensagem de lá, não a da Jogatina; e não escolhe outra sala.
  await until(() => botSaw.includes('oi da jogatina'), 'o bot vê a da sala dele');
  assert.equal(botSaw.includes('oi!'), false);
  const fromBot = await bot.say('tocando');
  const botMsg = await until(() => got(ana, 'chat:message').find((m) => m.id === fromBot.id), 'o bot fala');
  assert.equal(botMsg.room, home);
  await bot.close();
});

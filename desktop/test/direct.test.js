// Mensagens diretas no servidor: só as duas contas, com histórico, não lidas e quem está fora.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createRoomServer } = require('./helpers/room-server.cjs');

let room, ana, bia, caio, talk;
before(async () => {
  room = await createRoomServer({ accounts: true });
  for (const nick of ['Ana', 'Bia', 'Caio']) await room.account(nick);
  await room.account('Chefe', { admin: true });
  [ana, bia, caio] = await Promise.all(['Ana', 'Bia', 'Caio'].map((n) => room.join(n)));
});
after(() => room.close());
const view = (c, id = talk) => room.got(c, 'direct:update').filter((t) => t.id === id).at(-1);

test('abrir a conversa e mandar: chega só para as duas', async () => {
  assert.deepEqual(ana.joined.direct, []);
  const people = (await room.ask(ana, 'direct:people', {})).people.map((p) => [p.name, p.online]);
  assert.deepEqual(people, [['Bia', true], ['Caio', true], ['Chefe', false]], 'sem a própria e sem a conta Admin');
  const opened = await room.ask(ana, 'direct:open', { name: 'Bia' });
  talk = opened.talk.id;
  assert.deepEqual([opened.talk.name, opened.talk.online, opened.talk.unread], ['Bia', true, 0]);
  assert.match((await room.ask(ana, 'direct:open', { name: 'Ana' })).error, /outra pessoa/);
  assert.match((await room.ask(ana, 'direct:open', { name: 'Admin' })).error, /não existe/);
  const sent = await room.ask(ana, 'chat:send', { room: talk, text: 'oi, só nós' });
  assert.ok(sent.ok, JSON.stringify(sent));
  const msg = await room.until(() => room.got(bia, 'chat:message').find((m) => m.room === talk), 'a mensagem');
  assert.deepEqual([msg.name, msg.text], ['Ana', 'oi, só nós']);
  assert.deepEqual([view(bia).name, view(bia).unread], ['Ana', 1]);
  assert.equal(view(ana).unread, 0);
  await room.sleep(150);
  assert.equal(caio.events.some((e) => e.data?.room === talk || e.data?.id === talk), false, 'o Caio não recebe nada');
});

test('quem não é da conversa não lê, não escreve, não busca, não apaga, nem administrador', async () => {
  const chefe = await room.join('Chefe');
  const id = room.got(bia, 'chat:message').find((m) => m.room === talk).id;
  for (const c of [caio, chefe]) {
    assert.ok((await room.ask(c, 'chat:history', { room: talk })).error);
    assert.ok((await room.ask(c, 'chat:send', { room: talk, text: 'entrei' })).error);
    assert.ok((await room.ask(c, 'chat:search', { room: talk, q: 'oi' })).error);
    assert.ok((await room.ask(c, 'chat:delete', { room: talk, id })).error);
    assert.ok((await room.ask(c, 'chat:react', { room: talk, id, emoji: '👍' })).error);
    assert.deepEqual((await room.ask(c, 'chat:images', { room: talk })).images, []);
  }
  assert.equal((await room.ask(chefe, 'chat:search', { room: 'sala', q: 'oi' })).results.length, 0, 'a busca da sala não traz a conversa');
  chefe.close();
});

test('lida, reagir, editar, digitando e apagar valem na conversa', async () => {
  const id = room.got(bia, 'chat:message').find((m) => m.room === talk).id;
  bia.emit('direct:seen', { room: talk, id });
  assert.ok((await room.ask(bia, 'chat:react', { room: talk, id, emoji: '👍' })).ok);
  assert.ok((await room.ask(ana, 'chat:edit', { room: talk, id, text: 'oi, editada' })).ok);
  await room.until(() => room.got(bia, 'chat:edited').find((m) => m.room === talk), 'editada');
  bia.emit('chat:typing', { room: talk });
  await room.until(() => room.got(ana, 'chat:typing').find((t) => t.room === talk && t.name === 'Bia'), 'digitando');
  assert.equal((await room.ask(bia, 'chat:search', { room: talk, q: 'editada' })).results.length, 1);
  assert.match((await room.ask(bia, 'chat:delete', { room: talk, id })).error, /suas mensagens/);
});

test('com a outra pessoa fora: a mensagem espera, com a não lida, depois de reiniciar também', async () => {
  bia.close();
  await room.until(() => view(ana)?.online === false, 'a Bia saiu');
  assert.ok((await room.ask(ana, 'chat:send', { room: talk, text: 'te vejo amanhã' })).ok);
  await room.restart();
  ana = await room.join('Ana');
  assert.deepEqual(ana.joined.direct.map((t) => [t.name, t.online, t.unread]), [['Bia', false, 0]]);
  bia = await room.join('Bia');
  assert.deepEqual(bia.joined.direct.map((t) => [t.name, t.online, t.unread]), [['Ana', true, 1]]);
  const { chat } = await room.ask(bia, 'chat:history', { room: talk });
  assert.deepEqual(chat.map((m) => m.text), ['oi, editada', 'te vejo amanhã']);
  await room.until(() => view(ana)?.online === true, 'a Bia voltou');
});

test('apagar o histórico das salas pelo painel não apaga as conversas', async () => {
  assert.ok((await room.admin('chat-clear', {})).ok);
  assert.equal((await room.ask(bia, 'chat:history', { room: talk })).chat.length, 2);
});

test('conta apagada: a conversa fica para ler, sem mandar', async () => {
  const { accounts } = await room.admin('state');
  bia.close();
  assert.ok((await room.admin('account-delete', { id: accounts.find((a) => a.nick === 'Bia').id })).ok);
  const list = await room.until(() => room.got(ana, 'direct:list').at(-1), 'a lista nova');
  assert.deepEqual([list[0].name, list[0].gone], ['Bia', true]);
  assert.equal((await room.ask(ana, 'chat:history', { room: talk })).chat.length, 2);
  assert.match((await room.ask(ana, 'chat:send', { room: talk, text: 'oi?' })).error, /não existe mais/);
});

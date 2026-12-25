// Moderação da sala no servidor: silenciar, parar a transmissão e expulsar por um tempo.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createRoomServer } = require('./helpers/room-server.cjs');
const { createModeration, keysOf } = require('../../server/moderation');

let room, ana, bia, chefe, outro;
before(async () => {
  room = await createRoomServer({ accounts: true });
  await room.account('Ana'); await room.account('Bia');
  await room.account('Chefe', { admin: true }); await room.account('Outro', { admin: true });
  [ana, bia, chefe, outro] = [await room.join('Ana'), await room.join('Bia'), await room.join('Chefe'), await room.join('Outro')];
});
after(() => room.close());
const last = (c, name) => room.got(c, 'user:updated').filter((u) => u.name === name).at(-1);

test('só quem tem administração modera, e não outra conta com administração', async () => {
  assert.match((await room.ask(ana, 'mod:silence', { id: bia.id, on: true })).error, /administração/);
  assert.match((await room.ask(ana, 'mod:kick', { id: bia.id, minutes: 5 })).error, /administração/);
  assert.match((await room.ask(chefe, 'mod:kick', { id: outro.id, minutes: 5 })).error, /conta Admin/);
  assert.match((await room.ask(chefe, 'mod:silence', { id: chefe.id, on: true })).error, /outra pessoa/);
});

test('silenciar: aparece para a sala, trava o microfone e volta depois de sair e entrar', async () => {
  ana.emit('voice:join', { muted: false, deafened: false });
  await room.until(() => last(bia, 'Ana')?.voice, 'Ana na voz');
  assert.ok((await room.ask(chefe, 'mod:silence', { id: ana.id, on: true })).ok);
  await room.until(() => last(bia, 'Ana')?.silenced, 'silenciada');
  assert.equal(last(bia, 'Ana').voice.muted, true);
  assert.deepEqual(await room.until(() => room.got(ana, 'voice:silenced')[0], 'o aviso'), { on: true });
  ana.emit('voice:state', { muted: false, deafened: false });
  await room.sleep(150);
  assert.equal(last(bia, 'Ana').voice.muted, true, 'não adianta dizer que ligou');
  // Liberar devolve o microfone como estava, sem esperar um aviso de quem foi silenciado (um bot não manda).
  assert.ok((await room.ask(chefe, 'mod:silence', { id: ana.id, on: false })).ok);
  await room.until(() => !last(bia, 'Ana').silenced, 'liberada');
  assert.equal(last(bia, 'Ana').voice.muted, false, 'liberada, o microfone aparece ligado');
  ana.emit('voice:state', { muted: true, deafened: false });
  await room.until(() => last(bia, 'Ana').voice.muted, 'desligou por conta própria');
  assert.ok((await room.ask(chefe, 'mod:silence', { id: ana.id, on: true })).ok);
  assert.ok((await room.ask(chefe, 'mod:silence', { id: ana.id, on: false })).ok);
  await room.until(() => !last(bia, 'Ana').silenced, 'liberada de novo');
  assert.equal(last(bia, 'Ana').voice.muted, true, 'quem já estava mudo continua mudo');
  assert.ok((await room.ask(chefe, 'mod:silence', { id: ana.id, on: true })).ok);
  ana.close();
  ana = await room.join('Ana');
  assert.equal(ana.joined.me.silenced, true);
  assert.ok((await room.ask(chefe, 'mod:silence', { id: ana.id, on: false })).ok);
  await room.until(() => last(bia, 'Ana') && !last(bia, 'Ana').silenced, 'liberada');
});

test('parar a transmissão: a sala vê na hora e quem transmitia recebe o aviso', async () => {
  assert.match((await room.ask(chefe, 'mod:stop', { id: ana.id })).error, /não está transmitindo/);
  ana.emit('share', true);
  await room.until(() => last(bia, 'Ana')?.sharing, 'no ar');
  assert.ok((await room.ask(chefe, 'mod:stop', { id: ana.id })).ok);
  await room.until(() => last(bia, 'Ana')?.sharing === false, 'fora do ar');
  assert.deepEqual(await room.until(() => room.got(ana, 'share:stopped')[0], 'o aviso'), { by: 'Chefe' });
});

test('expulsar por um tempo: não volta, nem depois de reiniciar, até alguém liberar', async () => {
  assert.match((await room.ask(chefe, 'mod:kick', { id: ana.id, minutes: 99999999 })).error, /quanto tempo/);
  assert.ok((await room.ask(chefe, 'mod:kick', { id: ana.id, minutes: 60 })).ok);
  const kicked = await room.until(() => room.got(ana, 'room:kicked')[0], 'o aviso');
  assert.equal(kicked.by, 'Chefe');
  assert.ok(kicked.until > Date.now() + 59 * 60000 && kicked.until <= Date.now() + 60 * 60000);
  ana = await room.join('Ana', { mayFail: true });
  assert.equal(ana.joined.banned.by, 'Chefe');
  assert.equal(ana.joined.banned.until, kicked.until);
  await room.restart();
  assert.ok((await room.join('Ana', { mayFail: true })).joined.banned);
  const state = await room.admin('state');
  assert.deepEqual(state.moderation.bans.map((b) => [b.name, b.by]), [['Ana', 'Chefe']]);
  assert.ok((await room.admin('lift', { id: state.moderation.bans[0].id })).ok);
  assert.match((await room.admin('lift', { id: state.moderation.bans[0].id })).error, /já foi desfeito/);
  ana = await room.join('Ana');
  // Pelo painel, sem tempo: só desconecta. A conta Admin modera também quem tem administração.
  chefe = await room.join('Chefe');
  assert.ok((await room.admin('kick', { id: chefe.id })).ok);
  await room.until(() => room.got(chefe, 'room:kicked')[0], 'Chefe desconectado');
  assert.ok((await room.join('Chefe')).joined.me);
});

test('prazo e chaves: vence sozinho; sem contas, vale para o navegador ou o nick', () => {
  let now = 1000;
  const m = createModeration({ now: () => now });
  const ana1 = keysOf({ clientId: 'navegador-1', name: 'Ana' });
  m.ban(ana1, { name: 'Ana', minutes: 5, by: 'X' });
  assert.ok(m.banned(keysOf({ clientId: 'navegador-1', name: 'Outra' })), 'mesmo navegador, outro nick');
  assert.ok(m.banned(keysOf({ clientId: 'navegador-2', name: 'ana' })), 'outro navegador, mesmo nick');
  assert.equal(m.banned(keysOf({ clientId: 'navegador-2', name: 'Bia' })), null);
  now += 5 * 60000;
  assert.equal(m.banned(ana1), null);
  assert.deepEqual(m.list().bans, []);
  assert.deepEqual(keysOf({ account: 'a_1', clientId: 'x', name: 'Ana' }), ['a:a_1'], 'com contas, só a conta');
});

// O mouse de cada pessoa pelo app (server/here.js): quem recebe, por lugar e por sala.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHere, clean } = require('../../server/here');

function setup(allowed) {
  const users = new Map(), sent = [];
  const here = createHere({ users, allowed, send: (id, data) => sent.push([id, data]) });
  const add = (id, room = 'geral', extra = {}) => { const user = { id, room, ...extra }; users.set(id, user); return user; };
  const take = () => sent.splice(0);
  return { here, add, take, users };
}
const at = (place, k = '#x', x = 0.5, y = 0.25) => ({ at: place, k, x, y, fx: 0.1, fy: 0.2 });

test('só recebe quem está vendo o mesmo lugar, na mesma sala', () => {
  const { here, add, take } = setup();
  const ana = add('ana'), bia = add('bia'), caio = add('caio'), dora = add('dora', 'outra');
  here.views(bia, ['sala', 'chat/geral']); here.views(caio, ['config', 'config/voice']); here.views(dora, ['sala']);
  here.move(ana, at('sala'));
  assert.deepEqual(take(), [['bia', { id: 'ana', ...at('sala') }]]);
  // Foi para as Configurações: some para quem está na sala, aparece para quem também está lá.
  here.move(ana, at('config/voice', '#tab'));
  assert.deepEqual(take(), [['bia', { id: 'ana', gone: true }], ['caio', { id: 'ana', ...at('config/voice', '#tab') }]]);
  // Na parte das abas, vale para qualquer aba; noutra aba, não.
  here.move(ana, at('config')); assert.equal(take()[0][0], 'caio');
  here.move(ana, at('config/profile')); assert.deepEqual(take(), [['caio', { id: 'ana', gone: true }]]);
  here.move(ana, at('config/profile')); assert.deepEqual(take(), []);
});

test('abrir um lugar mostra quem já está lá; sair dele esconde', () => {
  const { here, add, take } = setup();
  const ana = add('ana'), bia = add('bia');
  here.move(ana, at('galeria/caio/print', 'item:7')); assert.deepEqual(take(), []);
  here.views(bia, ['galeria/caio', 'galeria/caio/print']); assert.deepEqual(take(), [['bia', { id: 'ana', ...at('galeria/caio/print', 'item:7') }]]);
  here.views(bia, ['galeria/caio', 'galeria/caio/clip']); assert.deepEqual(take(), [['bia', { id: 'ana', gone: true }]]);
  here.views(bia, ['galeria/caio', 'galeria/caio/print']); take();
  here.gone(ana); assert.deepEqual(take(), [['bia', { id: 'ana', gone: true }]]);
  here.gone(ana); assert.deepEqual(take(), [], 'uma vez só');
});

test('trocar de sala e sair: some para quem ficou e vê quem está na nova', () => {
  const { here, add, take, users } = setup();
  const ana = add('ana'), bia = add('bia'), caio = add('caio', 'jogos');
  for (const u of [ana, bia, caio]) here.views(u, ['sala']);
  here.move(ana, at('sala')); here.move(caio, at('sala')); take();
  here.leave(ana, 'geral'); ana.room = 'jogos'; here.enter(ana);
  assert.deepEqual(take(), [['bia', { id: 'ana', gone: true }], ['ana', { id: 'caio', ...at('sala') }]]);
  here.move(ana, at('sala')); take();
  here.forget(ana); users.delete('ana'); assert.deepEqual(take(), [['caio', { id: 'ana', gone: true }]]);
});

test('conversa direta: só quem é dela, dos dois lados', () => {
  const talk = 'chat/d_0123456789abcdef01234567', { here, add, take } = setup((user, place) => place !== talk || user.friend === true);
  const ana = add('ana', 'geral', { friend: true }), bia = add('bia', 'geral', { friend: true }), curioso = add('caio');
  here.views(bia, [talk]); here.views(curioso, [talk]);
  here.move(ana, at(talk)); assert.deepEqual(take().map(([id]) => id), ['bia']);
  here.views(curioso, []); here.views(curioso, [talk]); assert.deepEqual(take(), []);
  assert.equal(here.move(curioso, at(talk)), false); assert.deepEqual(take(), []);
});

test('mensagem estranha é ignorada, e a posição fica no limite', () => {
  assert.equal(clean(null), null);
  for (const bad of [{}, { ...at('sala'), at: 'SALA' }, { ...at('sala'), at: 'a/b/c/d/e' }, { ...at('sala'), at: 'sala/com espaço' }, { ...at('sala'), k: 'x'.repeat(121) }, { ...at('sala'), x: NaN }, { ...at('sala'), y: '1' }]) assert.equal(clean(bad), null);
  assert.deepEqual(clean({ ...at('sala'), x: 99, y: -99, fx: 5, extra: 1 }), { at: 'sala', k: '#x', x: 10, y: -9, fx: 1, fy: 0.2 });
  const { here, add, take } = setup(), ana = add('ana'), bia = add('bia');
  here.views(bia, 'sala'); here.views(bia, [1, null, 'sala', ...Array(40).fill('config')]); here.move(ana, at('sala')); assert.equal(take().length, 1);
});

test('na tela: trocar de sala tira os mouses da antiga, e os da nova aparecem', () => {
  const window = {}, on = {}, got = [];
  require('node:vm').runInNewContext(require('node:fs').readFileSync(require.resolve('../shared/here.js'), 'utf8'), { window, setTimeout: () => 1, clearTimeout() {} });
  const people = new Map([['bia', { name: 'Bia' }]]);
  const hub = window.WssHere.hub({ socket: { on: (name, fn) => { on[name] = fn; }, emit() {} }, who: (id) => people.get(id) || null, prefs: () => ({ share: true, see: true }) });
  hub.port('room', (msg) => got.push([msg.t, msg.id])).post({ t: 'views', list: ['sala'] });
  on.here({ id: 'bia', ...at('sala') });
  people.clear(); people.set('caio', { name: 'Caio' });
  on['room:moved']({});
  on.here({ id: 'caio', ...at('sala') });
  assert.deepEqual(got, [['mouse', 'bia'], ['gone', 'bia'], ['mouse', 'caio']]);
  assert.deepEqual([...hub.state().mice].map((m) => m.id), ['caio']);
});

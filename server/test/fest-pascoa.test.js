// A Páscoa de todos (public/js/fest/pascoa.js): os mesmos ovos e o mesmo coelho, e cada ovo é de uma pessoa só.
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, DANCE, many } = require('../../public/js/fest/pascoa.js');
const { fakeWorld } = require('./fest-helper');

test('quem chega vê os mesmos ovos, espalhados, e o coelho no mesmo lugar', () => {
  const { w, run, got } = fakeWorld(create);
  w.join('ana'); run(5); w.join('bia');
  const a = got.get('ana')[0], b = got.get('bia')[0];
  assert.equal(b.f, 'pascoa'); assert.deepEqual(a.e, b.e); assert.ok(a.e.length >= 10);
  const xs = a.e.map((e) => e[1]).sort((p, q) => p - q); assert.ok(xs.every((x) => x >= 200 && x <= 1410)); assert.ok(xs.at(-1) - xs[0] > 800);
  assert.equal(b.b.length, 5);
});

test('o ovo é de quem achou primeiro, e só dele', () => {
  const { w, run, events, got } = fakeWorld(create);
  w.join('ana'); w.join('bia'); run(1);
  const [id] = got.get('ana')[0].e[0];
  w.act('bia', { t: 'take', e: id }); w.act('ana', { t: 'take', e: id }); run(0.05);
  const takes = (who) => events(who).filter((r) => r[0] === 'take');
  assert.equal(takes('ana').length, 1); assert.equal(takes('ana')[0][2], 'bia'); assert.deepEqual(takes('ana'), takes('bia'));
  w.join('caio'); const full = got.get('caio')[0]; assert.deepEqual(full.g.map((g) => g[0]), ['bia']); assert.ok(!full.e.some((e) => e[0] === id));
});

test('todos achados: a coroa é de quem achou mais, a festa acaba e ele esconde de novo', () => {
  const { w, run, events, got } = fakeWorld(create);
  w.join('ana'); w.join('bia'); run(1);
  const ids = got.get('ana')[0].e.map((e) => e[0]);
  ids.forEach((id, i) => { w.act(i < 3 ? 'ana' : 'bia', { t: 'take', e: id }); run(0.3); });
  for (let i = 0; i < 20 && w.state().mode !== 'dance'; i += 1) run(0.2);
  assert.equal(w.state().mode, 'dance'); assert.deepEqual(events('ana').find((r) => r[0] === 'win'), ['win', ['bia'], DANCE]);
  w.join('caio'); const full = got.get('caio')[0]; assert.deepEqual(full.w, ['bia']); assert.ok(full.d > 0 && full.d <= DANCE);
  run(DANCE + 1); assert.equal(w.state().mode, 'hide'); assert.equal(w.state().found, 0); assert.ok(events('ana').some((r) => r[0] === 'hide'));
  run(20); assert.equal(w.state().mode, 'roam'); assert.equal(w.state().eggs.length, many(3)); assert.equal(w.state().rounds, 1);
  assert.deepEqual(w.state().kings, ['bia'], 'a coroa fica até a próxima'); w.leave('bia'); assert.deepEqual(w.state().kings, []);
});

test('o coelho: cada pulo começa onde o outro acabou, igual para todos, e carinho dá um ovo de vez em quando', () => {
  const { w, run, events } = fakeWorld(create);
  w.join('ana'); w.join('bia');
  // Ele para e anda quando quer: espera os pulos, sem contar com a sorte.
  const seen = () => events('ana').filter((r) => r[0] === 'hop'); for (let i = 0; i < 60 && seen().length < 6; i += 1) run(5);
  const hops = seen(); assert.ok(hops.length > 5); assert.deepEqual(hops, events('bia').filter((r) => r[0] === 'hop'));
  for (let i = 1; i < hops.length; i += 1) assert.equal(hops[i][1], hops[i - 1][1] + hops[i - 1][2]);
  const n = w.state().eggs.length; run(1); for (let i = 0; i < 8; i += 1) { w.act('ana', { t: 'pet' }); run(0.5); }
  assert.equal(w.state().eggs.length, n + 1);
});

test('entrada ruim não derruba', () => {
  const { w, run } = fakeWorld(create); w.join('ana'); run(1);
  for (const op of [null, 'x', {}, { t: 'take' }, { t: 'take', e: 'a' }, { t: 'take', e: 9999 }, { t: 'take', e: {} }]) assert.equal(w.act('ana', op), null);
  assert.equal(w.act('ninguém', { t: 'pet' }), null); assert.equal(w.state().found, 0);
});

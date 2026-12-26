// O São João de todos (public/js/fest/sao-joao.js): os balões, a fogueira e a cobra, iguais para quem está na sala.
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, where, crawl, PEAK } = require('../../public/js/fest/sao-joao.js');
const { fakeWorld } = require('./fest-helper');

test('quem chega vê os mesmos balões, pela mesma conta', () => {
  const { w, run, got } = fakeWorld(create); w.join('ana'); run(6); w.join('bia');
  const full = got.get('bia')[0]; assert.equal(full.f, 'sao-joao'); assert.ok(full.b.length >= 3); assert.equal(full.n, null); assert.ok(full.h > 0);
  for (const [id, x, y, vx, vy, s, at] of full.b) { const here = where({ x, y, vx, vy, s, at }, full.c), real = w.state().balloons.find((b) => b.id === id); assert.ok(Math.hypot(here.x - real.x, here.y - real.y) < 1.5); }
});

test('o balão é de quem pegou primeiro, vai com a mão e segue com a força de quem soltou', () => {
  const { w, run, events, last } = fakeWorld(create); w.join('ana'); w.join('bia'); run(0.1);
  const id = w.state().balloons[0].id;
  w.act('ana', { t: 'grab', b: id }); w.act('bia', { t: 'grab', b: id }); w.act('ana', { t: 'aim', x: 600, y: 400, s: 1 }); run(0.05);
  assert.deepEqual(events('bia').filter((r) => r[0] === 'grab'), [['grab', id, 'ana']]); assert.deepEqual(last('bia', 'a')[0].slice(0, 3), ['ana', 600, 400]);
  assert.deepEqual(w.state().balloons.find((b) => b.id === id), { id, by: 'ana', x: 600, y: 400 });
  w.act('ana', { t: 'grab', b: w.state().balloons[1].id }); run(0.05); assert.equal(events('bia').filter((r) => r[0] === 'grab').length, 1, 'um por vez');
  w.act('ana', { t: 'toss', x: 620, y: 390, vx: 300, vy: -100 }); run(1);
  const b = w.state().balloons.find((o) => o.id === id); assert.equal(b.by, null); assert.ok(b.x > 760 && b.y < 330, `${b.x}, ${b.y}`); assert.deepEqual(last('bia', 'a'), [['ana']]);
});

test('quem sai ou segura demais solta o balão', () => {
  const { w, run, events } = fakeWorld(create); w.join('ana'); w.join('bia'); run(0.1);
  const [a, b] = w.state().balloons; w.act('ana', { t: 'grab', b: a.id }); w.act('ana', { t: 'aim', x: 500, y: 300, s: 1 }); w.act('bia', { t: 'grab', b: b.id }); run(0.1);
  w.leave('ana'); run(0.05); assert.ok(events('bia').some((r) => r[0] === 'toss' && r[1] === a.id && r[2] === 500));
  run(26); assert.ok(events('bia').some((r) => r[0] === 'toss' && r[1] === b.id));
});

test('a lenha faz a fogueira crescer até o auge, que é de todos e acaba', () => {
  const { w, run, events, last } = fakeWorld(create); w.join('ana'); w.join('bia'); let n = 0;
  while (!w.state().peak && n < 60) { w.act(n % 2 ? 'ana' : 'bia', { t: 'log', s: n }); n += 1; run(0.3); }
  assert.ok(n >= 7 && n < 20, `${n} de lenha`); assert.equal(last('ana', 'h'), 1); assert.deepEqual(events('ana').filter((r) => r[0] === 'peak'), events('bia').filter((r) => r[0] === 'peak'));
  run(PEAK + 0.2); assert.equal(w.state().peak, false); run(60); assert.ok(last('ana', 'h') < 0.1, 'sem lenha, ela baixa');
});

test('a cobra atravessa, e espantada volta correndo', () => {
  const { w, run, events } = fakeWorld(create); w.join('ana'); w.join('bia'); run(17);
  const [, x, d, at] = events('bia').find((r) => r[0] === 'snake'); assert.ok(x < 0 || x > 1600); run(3);
  const here = w.state().snake; assert.ok(Math.abs(here - crawl({ x, d, at }, 20)) < 15, String(here));
  w.act('ana', { t: 'boo' }); w.act('ana', { t: 'boo' }); run(0.05); const back = events('bia').filter((r) => r[0] === 'snake'); assert.equal(back.length, 2); assert.equal(back[1][2], -d);
  run(3); assert.equal(w.state().snake, null);
});

test('entrada ruim não derruba, e ninguém enche o arraial sozinho', () => {
  const { w, run, events } = fakeWorld(create); w.join('ana'); w.join('bia'); run(0.1);
  for (const op of [null, 'x', {}, { t: 'corn' }, { t: 'corn', x: 1, y: 'b', s: 1 }, { t: 'log' }, { t: 'grab' }, { t: 'grab', b: {} }, { t: 'toss' }, { t: 'toss', x: 1, y: 1, vx: 1, vy: 1 }, { t: 'boo' }]) assert.equal(w.act('ana', op), null);
  for (let i = 0; i < 300; i += 1) w.act('ana', { t: 'corn', x: 500, y: 300, s: i });
  run(0.05); assert.ok(events('bia').filter((r) => r[0] === 'corn').length <= 8); assert.equal(events('ana').filter((r) => r[0] === 'corn').length, 0);
});

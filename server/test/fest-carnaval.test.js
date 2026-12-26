// O Carnaval de todos (public/js/fest/carnaval.js): o mesmo confete para quem está na sala, e a apoteose junta.
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, PEAK, goal } = require('../../public/js/fest/carnaval.js');
const { fakeWorld } = require('./fest-helper');

test('confete e serpentina chegam aos outros, iguais, e não voltam para quem jogou', () => {
  const { w, run, events, last } = fakeWorld(create);
  w.join('ana'); w.join('bia'); w.join('caio');
  w.act('ana', { t: 'pop', x: 400.4, y: 200, s: 77 }); run(0.05);
  const by = (id) => events(id).filter((r) => r[4] === 'ana');
  assert.deepEqual(by('bia'), [['pop', 400, 200, 77, 'ana']]);
  assert.deepEqual(by('caio'), by('bia')); assert.deepEqual(by('ana'), []);
  w.act('bia', { t: 'aim', x: 700, y: 500, s: 5 }); run(0.05); assert.deepEqual(last('ana', 'a')[0].slice(0, 4), ['bia', 700, 500, 5]);
  w.act('bia', { t: 'rib', x: 720, y: 480, vx: 300.6, vy: -9999, s: 5 }); run(0.05);
  assert.deepEqual(events('ana').filter((r) => r[4] === 'bia'), [['rib', 720, 480, 5, 'bia', 301, -1400]]);
  assert.deepEqual(last('ana', 'a'), [['bia']], 'e a mão dela desce');
});

test('o relógio do mundo é o mesmo para quem chega depois', () => {
  const { w, run, got } = fakeWorld(create);
  w.join('ana'); run(12); w.join('bia');
  assert.equal(got.get('ana')[0].c, 0); assert.ok(Math.abs(got.get('bia')[0].c - 12) < 0.01);
  assert.equal(got.get('bia')[0].f, 'carnaval');
});

test('do alto das casas jogam sozinhos, o mesmo para todos', () => {
  const { w, run, events } = fakeWorld(create);
  w.join('ana'); w.join('bia'); run(40);
  assert.ok(events('ana').length >= 4 && events('ana').length <= 11, String(events('ana').length));
  assert.deepEqual(events('ana'), events('bia'));
});

test('a sala jogando junta chega à apoteose, que acaba; sozinho e devagar, não', () => {
  const { w, run, events, last, got } = fakeWorld(create);
  w.join('ana'); w.join('bia');
  for (let i = 0; i < 40; i += 1) { w.act('ana', { t: 'pop', x: 500, y: 300, s: i }); run(1); }
  assert.equal(w.state().peak, false, 'um por segundo quase não aquece');
  let throws = 0;
  while (!w.state().peak && throws < 60) { for (const id of ['ana', 'bia']) { w.act(id, { t: 'pop', x: 500, y: 300, s: 1 }); throws += 1; } run(0.25); }
  assert.ok(throws >= goal(2) - 2 && throws < goal(2) * 2, `${throws} jogadas`);
  assert.equal(events('ana').filter((r) => r[0] === 'peak').length, 1);
  assert.deepEqual(events('ana').filter((r) => r[0] === 'peak'), events('bia').filter((r) => r[0] === 'peak'));
  assert.equal(last('ana', 'h'), 1);
  run(3); w.join('caio'); const full = got.get('caio')[0]; assert.ok(full.peak > 2.5 && full.peak < 3.5, String(full.peak));
  run(PEAK); assert.equal(w.state().peak, false); assert.ok(last('ana', 'h') < 0.2);
});

test('entrada ruim não derruba, e ninguém enche a rua sozinho', () => {
  const { w, run, events } = fakeWorld(create);
  w.join('ana'); w.join('bia');
  for (const op of [null, 'x', {}, { t: 'pop' }, { t: 'pop', x: 1, y: 2 }, { t: 'rib', x: 5, y: 5, s: 1 }, { t: 'rib', x: 5, y: 5, s: 1, vx: 'a', vy: 1 }, { t: 'xyz', x: 5, y: 5, s: 1 }]) assert.equal(w.act('ana', op), null);
  assert.equal(w.act('ninguém', { t: 'pop', x: 1, y: 1, s: 1 }), null);
  run(3); assert.deepEqual(events('bia').filter((r) => r[4] === 'ana'), []);
  for (let i = 0; i < 300; i += 1) w.act('ana', { t: 'pop', x: 500, y: 300, s: i });
  run(0.05); assert.ok(events('bia').filter((r) => r[4] === 'ana').length <= 9);
});

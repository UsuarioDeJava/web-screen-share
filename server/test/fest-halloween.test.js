// O Halloween de todos (public/js/fest/halloween.js): as lanternas de cada um, os mesmos fantasmas e o baile junto.
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, drift, feast, BALL } = require('../../public/js/fest/halloween.js');
const { fakeWorld } = require('./fest-helper');

test('quem chega vê os mesmos fantasmas e as lanternas de quem já está', () => {
  const { w, run, got } = fakeWorld(create); w.join('ana'); w.act('ana', { t: 'light', x: 500, y: 600 }); run(3); w.join('bia');
  const full = got.get('bia')[0]; assert.equal(full.f, 'halloween'); assert.ok(full.g.length >= 5); assert.deepEqual(full.l, [['ana', 500, 600]]);
  w.act('ana', { t: 'light', x: 20, y: 20 }); // longe de todos: um susto novo só chega no próximo aviso
  // Entre um aviso e outro, a conta da tela dá no mesmo lugar do servidor; na borda, onde ele dá a volta, não se mede.
  const [id, x, y, v, scare, gone, , p] = full.g.find((g) => !g[5] && g[1] > 150 && g[1] < 1450), q = { x, y, v, scare, gone, p }; let t = full.c; for (let i = 0; i < 12; i += 1) { t += 0.05; drift(q, 0.05, t); } run(0.6);
  const real = w.state().ghosts.find((o) => o.id === id); assert.ok(Math.hypot(real.x - q.x, real.y - q.y) < 3, `${real.x},${real.y} e ${q.x},${q.y}`);
});

test('a fuga acaba no mesmo lugar em toda tela, rápida ou lenta', () => {
  const end = (dt, steps) => { const q = { x: 800, y: 700, v: 20, scare: 0.52, gone: 0, p: 1 }; for (let i = 1; i <= steps; i += 1) drift(q, dt, i * dt); return q; };
  const slow = end(0.05, 20), fast = end(1 / 144, 144); assert.ok(Math.hypot(slow.x - fast.x, slow.y - fast.y) < 1, `${slow.x},${slow.y} e ${fast.x},${fast.y}`);
});

test('a lanterna de um chega aos outros, e o fantasma foge da luz', () => {
  const { w, run, last } = fakeWorld(create); w.join('ana'); w.join('bia'); run(0.1);
  const g = w.state().ghosts.find((q) => q.x > 300 && q.x < 1300) || w.state().ghosts[0]; let ran = false;
  for (let i = 0; i < 60 && !ran; i += 1) { const q = w.state().ghosts.find((o) => o.id === g.id); w.act('ana', { t: 'light', x: q.x - 20, y: q.y }); run(0.05); ran = w.state().ghosts.find((o) => o.id === g.id).scare > 0; }
  assert.ok(ran, 'fugiu'); assert.ok(w.state().ghosts.find((o) => o.id === g.id).v > 0, 'para o lado contrário da luz'); assert.equal(last('bia', 'l')[0][0], 'ana');
});

test('a luz sai do fantasma no meio do susto, e o mundo continua', () => {
  const { w, run } = fakeWorld(create); w.join('ana'); run(0.1);
  for (let k = 0; k < 12; k += 1) {
    const id = w.state().ghosts[k % 5].id, at = () => w.state().ghosts.find((q) => q.id === id);
    for (let i = 0; i < 70; i += 1) { const q = at(); w.act('ana', { t: 'light', x: q.x, y: q.y }); run(0.05); } // na luz durante a fuga inteira
    w.act('ana', { t: 'light', x: at().x > 800 ? 20 : 1580, y: 20 }); run(3);
  }
  assert.ok(w.state().ghosts.length >= 5);
});

test('o fantasma é de quem pegou primeiro, e volta depois', () => {
  const { w, run, events } = fakeWorld(create); w.join('ana'); w.join('bia'); run(0.1); const id = w.state().ghosts[0].id;
  w.act('bia', { t: 'boo', g: id }); w.act('ana', { t: 'boo', g: id }); run(0.05);
  const boo = (who) => events(who).filter((r) => r[0] === 'boo'); assert.equal(boo('ana').length, 1); assert.equal(boo('ana')[0][5], 'bia'); assert.deepEqual(boo('ana'), boo('bia'));
  assert.ok(w.state().ghosts.find((q) => q.id === id).gone > 3); run(9); assert.equal(w.state().ghosts.find((q) => q.id === id).gone, 0);
});

test('a sala alimenta a abóbora até o baile, que acaba', () => {
  const { w, run, events, last, got } = fakeWorld(create); w.join('ana'); w.join('bia'); run(0.1); let n = 0;
  while (!w.state().ball && n < 30) { const q = w.state().ghosts.find((o) => !o.gone); if (q) { w.act(n % 2 ? 'ana' : 'bia', { t: 'boo', g: q.id }); n += 1; } run(1); }
  assert.ok(w.state().ball, 'baile'); assert.ok(n >= Math.ceil(feast(2) / 6), `${n} fantasmas`); assert.deepEqual(events('ana').filter((r) => r[0] === 'ball'), [['ball', BALL]]); assert.equal(last('bia', 'h'), 1);
  assert.ok(w.state().ghosts.every((q) => !q.gone), 'todos os fantasmas vêm'); w.join('caio'); assert.ok(got.get('caio')[0].d > 0); run(BALL + 0.1); assert.equal(w.state().ball, false); assert.ok(last('ana', 'h') < 1);
});

test('entrada ruim não derruba, e quem sai leva a lanterna', () => {
  const { w, run } = fakeWorld(create); w.join('ana'); w.join('bia'); run(0.1);
  for (const op of [null, 'x', {}, { t: 'light' }, { t: 'light', x: 'a', y: 1 }, { t: 'boo' }, { t: 'boo', g: {} }, { t: 'jack' }, { t: 'spider' }, { t: 'spider', k: 'a' }, { t: 'puff', x: 1 }]) assert.equal(w.act('ana', op), null);
  w.act('ana', { t: 'light', x: 99999, y: -5 }); run(0.05); assert.equal(w.state().lights, 1); w.leave('ana'); run(0.05); assert.equal(w.state().lights, 0);
});

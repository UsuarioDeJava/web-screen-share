// O Dia dos Namorados de todos (public/js/fest/namorados.js): os mesmos balões e flechas, e os gatos juntos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { create, where, flight, bond, KISS, GIFT } = require('../../public/js/fest/namorados.js');
const { fakeWorld } = require('./fest-helper');

// Um balão que dá para acertar, e o tiro nele.
const target = (w) => w.state().balloons.filter((b) => b.y > 120 && b.y < 640).sort((a, b) => b.y - a.y)[0];
function hit(t, who) { const b = target(t.w); if (b) t.w.act(who, { t: 'fire', x: b.x, y: b.y, s: 1 }); return b; }

test('quem chega vê os mesmos balões e os gatos na mesma distância', () => {
  const { w, run, got } = fakeWorld(create);
  w.join('ana'); run(9); w.join('bia'); const full = got.get('bia')[0];
  assert.equal(full.f, 'namorados'); assert.deepEqual(full.b.map((b) => b[0]).sort(), w.state().balloons.map((b) => b.id).sort()); assert.ok(full.b.length >= 4);
  const [id, x, s, at] = full.b[0], here = where({ x, s, at }, full.c), real = w.state().balloons.find((b) => b.id === id);
  assert.ok(Math.hypot(here.x - real.x, here.y - real.y) < 1, 'pela conta, ele está onde o servidor diz');
  assert.equal(full.l.length, 3);
});

test('a flecha acerta o balão mirado, na hora dita, e todos sabem o mesmo', () => {
  const t = fakeWorld(create), { w, run, events } = t;
  w.join('ana'); w.join('bia'); run(3);
  const b = hit(t, 'ana'); run(0.05);
  const fire = (who) => events(who).filter((r) => r[0] === 'fire' && r[1] === 'ana'); assert.equal(fire('ana').length, 1); assert.deepEqual(fire('ana'), fire('bia'));
  const [, , x, y, vx, vy, hits, at] = fire('ana')[0], mine = hits.find(([id]) => id === b.id); assert.ok(mine, 'acertou');
  const [, bx, s, born] = [...t.got.get('ana')[0].b, ...events('ana').filter((r) => r[0] === 'up').map((r) => r.slice(1))].find((q) => q[0] === b.id);
  const p = flight({ x, y, vx, vy }, mine[1]), q = where({ x: bx, s, at: born }, at + mine[1]); assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 30, 'no caminho dela');
  run(1.2); assert.ok(!w.state().balloons.some((o) => o.id === b.id)); assert.equal(w.state().popped >= 1, true);
});

test('dois no mesmo balão: só um estoura', () => {
  const t = fakeWorld(create), { w, run, events } = t; w.join('ana'); w.join('bia'); run(3);
  const b = target(w); w.act('ana', { t: 'fire', x: b.x, y: b.y, s: 1 }); w.act('bia', { t: 'fire', x: b.x, y: b.y, s: 2 }); run(0.05);
  const hits = events('ana').filter((r) => r[0] === 'fire').flatMap((r) => r[6].map(([id]) => id)); assert.equal(hits.filter((id) => id === b.id).length, 1);
});

test('com balões bastantes, os gatos se beijam, e depois voltam cada um para o seu canto', () => {
  const t = fakeWorld(create), { w, run, last } = t; w.join('ana'); w.join('bia');
  for (let i = 0; i < 200 && w.state().kiss < 0; i += 1) { hit(t, i % 2 ? 'ana' : 'bia'); run(0.6); }
  assert.ok(w.state().kiss >= 0, 'beijo'); assert.equal(w.state().kisses, 1); assert.ok(last('bia', 'l')[2] >= 0);
  run(KISS + 0.5); assert.equal(w.state().kiss, -1); assert.equal(last('bia', 'l')[2], -1); run(8);
  // O Cupido também atira: os corações dele podem juntar os gatos de novo, mas nunca além do carinho.
  const { near, love } = w.state(); assert.ok(near <= love + 0.001, `perto ${near}, carinho ${love}`);
});

test('depois do beijo, sem mais corações, cada gato volta para o seu canto', () => {
  const cats = { love: 1, near: 1, kiss: 0 }, run = (seconds) => { const turns = []; for (let i = 0; i < seconds * 20; i += 1) { const turn = bond(cats, 0.05); if (turn) turns.push(turn); } return turns; };
  assert.deepEqual(run(KISS + 0.5), ['end']); assert.equal(cats.kiss, -1); assert.deepEqual(run(8), []); assert.ok(cats.near < 0.1, `perto ${cats.near}`);
});

test('o carinho chega quando o coração chega, e um coração vai de uma pessoa para outra', () => {
  const t = fakeWorld(create), { w, run, events } = t; w.join('ana'); w.join('bia'); run(2); const before = w.state().love;
  hit(t, 'ana'); run(0.3); assert.ok(w.state().love < before + 0.05); run(1 + GIFT); assert.ok(w.state().love > before + 0.1);
  w.act('ana', { t: 'love', to: 'bia' }); w.act('ana', { t: 'love', to: 'ana' }); w.act('ana', { t: 'love', to: 'ninguém' }); run(0.05); assert.deepEqual(events('bia').filter((r) => r[0] === 'love'), [['love', 'ana', 'bia']]);
});

test('entrada ruim não derruba, e ninguém atira sem parar', () => {
  const { w, run, events } = fakeWorld(create); w.join('ana'); w.join('bia'); run(1);
  for (const op of [null, 'x', {}, { t: 'fire' }, { t: 'fire', x: 'a', y: 1 }, { t: 'love' }, { t: 'love', to: {} }, { t: 'aim', x: 1 }]) assert.equal(w.act('ana', op), null);
  for (let i = 0; i < 300; i += 1) w.act('ana', { t: 'fire', x: 500, y: 300, s: i });
  run(0.05); assert.ok(events('bia').filter((r) => r[0] === 'fire' && r[1] === 'ana').length <= 5);
});

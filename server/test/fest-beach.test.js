// O Ano Novo de todos (server/fest-beach.js): os mesmos foguetes para quem está na sala, e a virada na hora.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBeachWorld, W, SKY } = require('../fest-beach');
const { createFest } = require('../fest');

// Um mundo com o relógio na mão, e tudo o que cada pessoa recebeu.
function world(start = Date.UTC(2026, 7, 5, 15)) {
  const got = new Map(), clock = { t: start };
  const w = createBeachWorld({ now: () => clock.t, send(id, msg) { if (!got.has(id)) got.set(id, []); got.get(id).push(msg); } });
  const run = (seconds) => { for (let i = 0; i < seconds * 20; i += 1) { clock.t += 50; w.tick(); } };
  const rockets = (id) => (got.get(id) || []).flatMap((m) => m.r || []);
  return { w, got, run, rockets, clock, last: (id, key) => (got.get(id) || []).filter((m) => key in m).at(-1)?.[key] };
}
const midnight = Date.UTC(2027, 0, 1, 3); // meia-noite em Brasília

test('o foguete de um chega aos outros, igual, e não volta para quem soltou', () => {
  const { w, run, rockets, last } = world();
  w.join('ana'); w.join('bia'); w.join('caio');
  w.act('ana', { t: 'aim', x: 400, y: 200, s: 77 }); run(0.05);
  assert.deepEqual(last('bia', 'a')[0].slice(0, 4), ['ana', 400, 200, 77]);
  w.act('ana', { t: 'fire', x: 420, y: 210, v: 1.95, big: 1, s: 77 }); run(0.05);
  const mine = (id) => rockets(id).filter((r) => r[5] === 'ana');
  assert.deepEqual(mine('bia'), [[420, 210, 1.95, 1, 77, 'ana']]);
  assert.deepEqual(mine('caio'), mine('bia'));
  assert.deepEqual(mine('ana'), []);
  assert.deepEqual(last('bia', 'a'), [['ana']], 'e a mão dela desce');
});

test('os fogos das balsas são os mesmos para todos', () => {
  const { w, run, rockets } = world();
  w.join('ana'); w.join('bia'); run(8);
  const barges = (id) => rockets(id).filter((r) => r[5] === 0);
  assert.ok(barges('ana').length >= 1);
  assert.deepEqual(barges('ana'), barges('bia'));
});

test('quem chega vê quem já está, onde está e o que segura; quem sai some', () => {
  const { w, run, got } = world();
  w.join('ana'); w.act('ana', { t: 'go', x: 900 }); w.act('ana', { t: 'aim', x: 500, y: 100, s: 5 }); run(4);
  w.join('bia');
  const full = got.get('bia')[0];
  assert.equal(full.full, true); assert.equal(full.f, 'ano-novo');
  const ana = full.p.find((p) => p[0] === 'ana');
  assert.ok(Math.abs(ana[1] - 900) < 5, `a Ana está em ${ana[1]}`);
  assert.deepEqual(full.a, [['ana', 500, 100, 5, 4]]);
  w.leave('ana');
  assert.equal(got.get('bia').at(-1).bye, 'ana');
});

test('a virada: a contagem é da hora certa, e os fogos duram um minuto e meio', () => {
  const { w, run, rockets, got } = world(midnight - 5000);
  w.join('ana');
  assert.ok(Math.abs(w.state().turned + 5000) < 1100, String(w.state().turned));
  assert.equal(w.state().party, false);
  run(5.2); assert.equal(w.state().party, true);
  const before = rockets('ana').length; run(20);
  const party = rockets('ana').length - before;
  assert.ok(party > 30 && party < 110, `${party} em 20 s`);
  w.join('bia'); assert.ok(got.get('bia')[0].full);
  run(70); assert.equal(w.state().party, false);
  const calm = rockets('ana').length; run(20);
  assert.ok(rockets('ana').length - calm < 10, 'depois, só um ou outro');
  assert.ok(w.state().turned > 110000, 'quem chega depois não recomeça a contagem de verdade');
});

test('com a data ligada antes da hora, a contagem é de dez segundos e a mesma para todos', () => {
  const { w, run, got } = world();
  w.join('ana'); assert.equal(got.get('ana')[0].left, 10000);
  run(4); w.join('bia'); assert.equal(got.get('bia')[0].left, 6000);
  run(7); assert.equal(w.state().party, true);
  // Depois da festa, quem chega ganha outra, junto com quem já estava.
  run(90); w.join('caio'); run(0.05);
  assert.equal(got.get('caio')[0].left, 10000);
  assert.equal(got.get('ana').at(-1).left, 9950);
});

test('entrada ruim não derruba, e ninguém enche o céu sozinho', () => {
  const { w, run, rockets } = world();
  w.join('ana'); w.join('bia');
  for (const op of [null, 'x', {}, { t: 'go' }, { t: 'go', x: 'a' }, { t: 'aim', x: 1 }, { t: 'fire', x: NaN, y: 1, s: 1 }, { t: 'fire', x: 5, y: 5 }, { t: 'fire', x: 1, y: 1, s: Infinity }]) assert.equal(w.act('ana', op), null);
  assert.equal(w.act('ninguém', { t: 'go', x: 1 }), null);
  w.act('ana', { t: 'fire', x: -9999, y: 9999, v: 50, big: 'sim', s: 3.7 }); run(0.05);
  assert.deepEqual(rockets('bia').find((r) => r[5] === 'ana'), [10, SKY - 46, 2, 1, 3, 'ana']);
  run(3);
  const n = rockets('bia').length;
  for (let i = 0; i < 200; i += 1) w.act('ana', { t: 'fire', x: 500, y: 300, v: 1, s: i });
  run(0.05);
  assert.ok(rockets('bia').length - n <= 9, `${rockets('bia').length - n} de uma vez`);
  w.act('ana', { t: 'go', x: 99999 }); run(8);
  assert.ok(w.people.get('ana').x <= W - 20);
});

test('o Natal e o Ano Novo da mesma sala são mundos separados', () => {
  const got = [], fest = createFest({ send: (id, msg) => got.push([id, msg]) });
  const ana = { id: 'ana', room: 'geral' }, bia = { id: 'bia', room: 'geral' };
  assert.equal(fest.join(ana, 'natal'), true); assert.equal(fest.join(bia, 'ano-novo'), true);
  assert.deepEqual(got.filter(([, m]) => m.full).map(([id, m]) => [id, m.f, m.p.length]), [['ana', 'natal', 1], ['bia', 'ano-novo', 1]]);
  fest.join(ana, 'ano-novo');
  assert.equal(got.at(-1)[1].f, 'ano-novo'); assert.equal(got.at(-1)[1].p.length, 2);
  assert.equal(fest.join(ana, 'constructor'), false);
  fest.close();
});

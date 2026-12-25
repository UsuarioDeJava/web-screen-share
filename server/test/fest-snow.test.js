// A altura da neve de todos (server/fest-snow.js) com o passar dos minutos: o elfo aparece, e a neve não some
// nem sobe sem controle com gente brincando.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSnowWorld, W } = require('../fest-snow');
const Core = require('../../public/js/snow-core.js');

function world() {
  const w = createSnowWorld({});
  return { w, run: (seconds) => { for (let i = 0; i < seconds * 20; i += 1) w.tick(); } };
}

test('o elfo aparece em poucos minutos, com a sala parada ou com gente brincando sem parar', () => {
  for (const playing of [false, true]) {
    const { w, run } = world();
    w.join('ana');
    const out = []; let was = 'home', top = 0;
    for (let s = 0; s < 30 * 60; s += 0.25) {
      if (playing) { const x = 700 + 300 * Math.sin(s); w.act('ana', { t: 'plow', p: [x, 878, x + 40, 878], v: [300, 0] }); }
      run(0.25);
      const { elf, avg } = w.state(); top = Math.max(top, avg);
      if (elf.mode === 'push' && was === 'home') out.push(s / 60);
      was = elf.mode;
    }
    const gaps = out.map((at, i) => at - (out[i - 1] || 0));
    assert.ok(out.length >= 4 && Math.max(...gaps) < 8, `${playing ? 'brincando' : 'parada'}: ${out.map((v) => v.toFixed(1))}`);
    assert.ok(top < 50, `e a neve não sobe sem controle (${top.toFixed(0)})`);
  }
});

test('empurrar só muda a neve de lugar', () => {
  const core = Core.create({ W, H: 900, cell: 3.2, chunk(x, y, m) { core.put(core.floor, Math.min(W - 1, Math.max(0, x)), m, 2); } });
  core.floor = core.bed(0, W, 900, 60); core.floor.h.fill(30); core.floor.avg = 30;
  let x = 500;
  for (let t = 0; t < 2400; t += 1) { const to = 760 + 260 * Math.sin(t / 26); core.plow(to, 878, to - x, 0, 300, 0); x = to; core.rest(core.floor); }
  assert.ok(Math.abs(core.floor.avg - 30) < 0.6, `${core.floor.avg}`);
});

test('a neve que caiu com a sala vazia está lá quando alguém volta', () => {
  const { w } = world();
  const before = w.core.floor.avg; w.away(120);
  assert.ok(w.core.floor.avg > before + 5);
  w.away(1e6);
  assert.ok(w.core.floor.avg < 40, 'sem passar da altura que chama o elfo');
});

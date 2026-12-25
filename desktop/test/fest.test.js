// O Natal de todos (server/fest.js, server/fest-snow.js): o mesmo chão, as mesmas bolas e a bolada, para
// quem está na mesma sala.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSnowWorld, W } = require('../../server/fest-snow');
const { createFest } = require('../../server/fest');
const Core = require('../../public/js/snow-core.js');

// Um mundo com a tela de cada pessoa: o último chão, as bolas e tudo o que chegou.
function world() {
  const got = new Map();
  const w = createSnowWorld({ send(id, msg) {
    const s = got.get(id) || { hits: [], byes: [], all: 0 }; got.set(id, s); s.all += 1;
    if (msg.full) s.people = new Map();
    if (msg.h) s.h = [...msg.h];
    if (msg.b) s.b = msg.b;
    for (const p of msg.p || []) s.people.set(p[0], p);
    if (msg.e) s.e = msg.e;
    if (msg.bye) { s.byes.push(msg.bye); s.people.delete(msg.bye); }
    s.hits.push(...(msg.hit || []));
  } });
  const run = (seconds) => { for (let i = 0; i < seconds * 20; i += 1) w.tick(); };
  return { w, got, run, see: (id) => got.get(id) };
}
const LOW = 884;

test('a neve empurrada por um aparece igual para todos, e quem chega depois vê o mesmo chão', () => {
  const { w, run, see } = world();
  w.join('ana'); w.join('bia');
  const before = see('bia').h.slice();
  for (let x = 400; x < 640; x += 8) { w.act('ana', { t: 'plow', p: [x, LOW, x + 8, LOW], v: [300, 0] }); run(0.05); }
  run(1);
  assert.deepEqual(see('ana').h, see('bia').h);
  const at = (h, x) => h[Math.round(x / 3.2)] / 2;
  assert.ok(at(see('bia').h, 520) < at(before, 520) - 4, 'o caminho fica raso');
  assert.ok(Math.max(...see('bia').h) / 2 > 28, 'e a neve vira um monte');
  w.join('caio');
  assert.deepEqual(see('caio').h, see('ana').h);
  assert.equal(see('caio').people.size, 3);
});

test('uma bola é de quem pegou; empilhadas, viram um boneco que fica', () => {
  const { w, run, see } = world();
  w.join('ana'); w.join('bia');
  const big = w.act('ana', { t: 'grab', x: 700, y: LOW });
  assert.ok(big > 0);
  assert.equal(w.act('ana', { t: 'grab', x: 900, y: LOW }), null, 'uma por vez');
  for (let i = 0; i < 60; i += 1) { w.act('ana', { t: 'hold', x: 700 + (i % 20) * 12, y: 872 }); run(0.05); }
  const [ball] = w.core.balls;
  assert.ok(ball.r > 20, `rolando, cresce (${ball.r})`);
  assert.equal(w.act('bia', { t: 'grab', x: ball.x, y: ball.y }), null, 'na mão da Ana, a Bia não pega');
  w.act('ana', { t: 'drop', x: 800 - 0, y: 850, vx: 0, vy: 0 }); run(1);
  const top = w.act('bia', { t: 'grab', x: 1100, y: LOW });
  for (let i = 0; i < 20; i += 1) { w.act('bia', { t: 'hold', x: ball.x, y: ball.y - 90 }); run(0.05); }
  w.act('bia', { t: 'drop', x: ball.x, y: ball.y - 90, vx: 0, vy: 0 }); run(1.5);
  const wire = see('ana').b.find((b) => b[0] === top);
  assert.equal(wire[5], big, 'a da Bia ficou em cima da da Ana');
  w.join('caio');
  assert.deepEqual(see('caio').b.map((b) => b[5]).sort((a, b) => a - b), [-1, big]);
});

test('a bola jogada acerta o rosto de quem está no caminho; quem anda escapa', () => {
  const play = (dodge) => {
    const { w, run, see } = world();
    w.join('ana'); w.join('bia');
    w.act('ana', { t: 'go', x: 500 }); w.act('bia', { t: 'go', x: 900 }); run(4);
    w.act('ana', { t: 'grab', x: 500, y: LOW });
    for (let i = 0; i < 12; i += 1) { w.act('ana', { t: 'hold', x: 500, y: 740 }); run(0.05); }
    const b = w.core.balls[0]; b.vx = 700; b.vy = -60;
    assert.equal(w.core.aim(b, [{ id: 'bia', x: 900, y: w.core.top(900) - Core.HEAD.y }]), 'bia');
    w.act('ana', { t: 'drop', x: 500, y: 740, vx: b.vx, vy: b.vy });
    if (dodge) w.act('bia', { t: 'go', x: 1300 });
    run(1.5);
    return see('ana').hits;
  };
  const hits = play(false);
  assert.equal(hits.length, 1);
  assert.deepEqual([hits[0].id, hits[0].by, hits[0].at, hits[0].dir], ['bia', 'ana', 'face', 1]);
  assert.equal(play(true).length, 0);
});

test('quem sai com uma bola na mão a deixa cair, e some para os outros', () => {
  const { w, run, see } = world();
  w.join('ana'); w.join('bia');
  w.act('ana', { t: 'grab', x: 700, y: LOW }); w.act('ana', { t: 'hold', x: 700, y: 700 }); run(0.5);
  w.leave('ana'); run(1.5);
  assert.deepEqual(see('bia').byes, ['ana']);
  assert.equal(see('bia').b[0][7], 0);
  assert.equal(see('bia').b[0][5], -1, 'a bola parou no chão');
});

test('com neve demais, o elfo limpa para todos', () => {
  const { w, run, see } = world();
  w.join('ana'); w.join('bia');
  w.core.floor.h.fill(44); run(6);
  assert.equal(see('bia').e.mode, 'push');
  run(40);
  assert.ok(w.core.floor.avg < 16, `limpou (${w.core.floor.avg})`);
  assert.equal(see('ana').e.mode, 'home');
});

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

test('mensagem estranha não muda nada nem derruba', () => {
  const { w, run } = world();
  w.join('ana');
  for (const op of [null, 7, {}, { t: 'go' }, { t: 'go', x: NaN }, { t: 'plow', p: 'x' }, { t: 'plow', p: Array(500).fill(1) }, { t: 'plow', p: [1, 2, Infinity, 3] }, { t: 'plow', p: [-1e9, 1e9, 1e9, -1e9], v: ['a'] }, { t: 'grab', x: 'a', y: 1 }, { t: 'drop', x: 1, y: 1 }, { t: 'hold', x: 1e99, y: -1e99 }]) assert.equal(w.act('ana', op), null);
  assert.equal(w.act('ninguém', { t: 'go', x: 5 }), null);
  for (let i = 0; i < 200; i += 1) { w.act('ana', { t: 'grab', x: Math.random() * W, y: LOW, r: 900 }); w.act('ana', { t: 'drop', x: 800, y: 300, vx: 1e9, vy: -1e9 }); run(0.2); }
  run(3);
  assert.ok(w.core.balls.length <= 24);
  assert.ok([...w.core.floor.h].every((v) => Number.isFinite(v) && v >= 0 && v < 200));
  for (const p of w.people.values()) assert.ok(p.x >= 0 && p.x <= W);
});

test('cada sala tem o seu mundo; trocar de sala muda de mundo e o de antes fica guardado', () => {
  const sent = [], fest = createFest({ send: (id, msg) => sent.push([id, msg]) });
  const ana = { id: 'ana', room: 'geral' }, bia = { id: 'bia', room: 'jogos' };
  assert.equal(fest.join(ana, 'outra'), false);
  assert.equal(fest.join({ id: 'bot', room: 'geral', bot: true }, 'natal'), false);
  fest.join(ana, 'natal'); fest.join(bia, 'natal');
  assert.notEqual(fest.world(ana), fest.world(bia));
  assert.ok(fest.act(ana, { t: 'grab', x: 700, y: LOW }));
  const first = fest.world(ana);
  ana.room = 'jogos'; fest.move(ana);
  assert.equal(fest.world(ana), fest.world(bia));
  assert.equal(fest.world(ana).people.size, 2);
  assert.ok(sent.at(-1)[1].full && sent.at(-1)[0] === 'ana');
  ana.room = 'geral'; fest.move(ana);
  assert.equal(fest.world(ana), first);
  assert.equal(first.core.balls.length, 1, 'a bola continua lá');
  fest.leave(ana); fest.leave(ana); fest.close();
  assert.equal(fest.act(ana, { t: 'go', x: 3 }), null);
});

// Gente entrando, saindo e fazendo de tudo ao mesmo tempo, em cima das coisas de cada mundo e com valores ruins no
// meio: nenhuma data pode cair, e o que vai pela rede continua pequeno.
const test = require('node:test');
const assert = require('node:assert/strict');
const { fakeWorld } = require('./fest-helper');

const OPS = { carnaval: ['pop', 'rib', 'aim', 'drop'], pascoa: ['take', 'pet', 'puff'], namorados: ['fire', 'love', 'aim'], 'sao-joao': ['corn', 'log', 'grab', 'toss', 'boo', 'aim'], halloween: ['light', 'light', 'light', 'boo', 'jack', 'spider', 'puff'] };
const IDS = ['ana', 'bia', 'caio', 'duda'];
const rand = (a, b) => a + Math.random() * (b - a), pick = (list) => list[Math.floor(Math.random() * list.length)];

for (const [id, ops] of Object.entries(OPS)) test(`${id}: aguenta a bagunça`, () => {
  const { create } = require(`../../public/js/fest/${id}.js`); let big = 0;
  for (let round = 0; round < 3; round += 1) {
    const { w, run, got } = fakeWorld(create), inside = new Set();
    for (let i = 0; i < 2500; i += 1) {
      const who = pick(IDS); if (Math.random() < 0.015) { if (inside.has(who)) { w.leave(who); inside.delete(who); } else { w.join(who); inside.add(who); } }
      // Quase sempre em cima de uma coisa que existe, e insistindo nela por um tempo.
      const s = w.state(), things = s.ghosts || s.balloons || s.eggs || [], it = things[Math.floor(i / 60) % (things.length || 1)] || {}, near = Math.random() < 0.8 && Number.isFinite(it.x);
      const op = { t: Math.random() < 0.15 ? 'go' : pick(ops), x: near ? it.x + rand(-30, 30) : rand(-90, 1700), y: near ? (it.y ?? 850) + rand(-30, 30) : rand(-90, 990), vx: rand(-2000, 2000), vy: rand(-2000, 2000), s: Math.floor(rand(0, 1e9)), e: it.id, g: it.id, b: it.id, k: pick([0, 1, 9]), d: rand(-1, 1), to: pick(IDS) };
      if (Math.random() < 0.03) op[pick(Object.keys(op))] = pick([null, NaN, 'x', {}, [], Infinity]);
      w.act(who, op); run(0.05);
    }
    for (const list of got.values()) for (const msg of list) big = Math.max(big, JSON.stringify(msg).length);
  }
  assert.ok(big < 3000, `a maior mensagem tem ${big} bytes`);
});

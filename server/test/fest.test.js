// As datas de todos (server/fest.js): um erro nas regras de uma delas não congela a sala.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createFest } = require('../fest');

test('um mundo que cai recomeça com quem estava nele; caindo de novo logo, para', async () => {
  const quiet = console.error; console.error = () => {};
  const real = Date.now; let shift = 0; Date.now = () => real() + shift;
  let born = 0, broken = true; const got = [];
  const make = ({ send }) => { born += 1; const people = new Map(), n = born; return { people, join(id) { people.set(id, 1); send(id, { full: true, world: n }); }, leave(id) { people.delete(id); }, act: (id, op) => `${n}:${op}`, tick() { if (broken) throw new Error('quebrou'); } }; };
  const fest = createFest({ send: (id, msg) => got.push([id, msg.world]), now: Date.now, worlds: { teste: make } });
  try {
    const ana = { id: 'ana', room: 'geral' }, bia = { id: 'bia', room: 'geral' }; fest.join(ana, 'teste'); fest.join(bia, 'teste'); shift = 60000;
    await new Promise((r) => setTimeout(r, 80)); broken = false; await new Promise((r) => setTimeout(r, 120));
    assert.deepEqual(got.slice(0, 4), [['ana', 1], ['bia', 1], ['ana', 2], ['bia', 2]]); assert.equal(fest.act(ana, 'x'), '2:x', 'e o que a pessoa faz vale no novo');
    broken = true; await new Promise((r) => setTimeout(r, 120)); assert.equal(born, 2); assert.equal(fest.act(ana, 'x'), null);
    broken = false; assert.equal(fest.join(ana, 'teste'), true, 'entrando de novo, abre outro'); assert.equal(born, 3);
  } finally { fest.close(); Date.now = real; console.error = quiet; }
});

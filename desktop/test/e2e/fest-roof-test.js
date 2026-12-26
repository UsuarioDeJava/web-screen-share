// O Dia dos Namorados de todos (js/fest/namorados.js, js/festive/namorados.js): os mesmos balões no mesmo lugar, a
// flecha de um acerta o balão em todas as telas, os corações juntam os gatos até o beijo, e clicar em alguém manda
// um coração.
const { run, check, until, sleep } = require('./fest-room.cjs');
run('namorados', async ({ ana, bia, caio, states, same, open }) => {
  const world = async (w) => { const b = await w.page.evaluate(() => window.WssFestiveRoom.stage().ground()), s = await w.st(); return s.balloons.map((q) => [q.id, ((q.x - b.left) / b.width) * 1600, ((q.y - b.top) / b.height) * 900]); };
  const [a, b] = await Promise.all([world(ana), world(bia)]); const far = a.map(([id, x, y]) => { const o = b.find((q) => q[0] === id); return o ? Math.hypot(o[1] - x, o[2] - y) : 0; }); check(a.length >= 4 && b.length === a.length && Math.max(...far) < 9, `os mesmos balões, no mesmo ponto do céu (${a.length}, até ${Math.max(...far).toFixed(1)} de diferença)`);
  await ana.go(420, 860); await bia.go(700, 860); await caio.go(1200, 850);
  check(await until(async () => (await states()).every((s) => [['Ana', 420], ['Bia', 700], ['Caio', 1200]].every(([n, x]) => Math.abs(s.people.find((p) => p.name === n).x - x) < 8)), 7000), 'cada personagem anda até debaixo do mouse da pessoa');

  // Uma flecha: a Bia vê a Ana puxar o arco, e o balão estoura para todos.
  const pick = async (w) => (await w.st()).balloons.filter((q) => q.y > 110 && q.y < 420).sort((p, q) => q.y - p.y)[0];
  const aim = async (w, hold = 0) => { const q = await until(() => pick(w)); await w.page.mouse.move(q.x, q.y); await w.page.mouse.down(); if (hold) await sleep(hold); return q.id; };
  await aim(ana, 500); check(await until(async () => (await bia.person('Ana')).holding), 'a Bia vê a Ana puxando a corda'); await bia.shot('mira');
  const stay = (await bia.person('Ana')).x; check(Math.abs(stay - 420) < 40, `que mira parada (${Math.round(stay)})`);
  await ana.page.mouse.up(); await sleep(60); const id = await aim(ana); const love = (await caio.st()).love; await ana.page.mouse.up();
  check(await until(async () => (await states()).every((s) => !s.balloons.some((q) => q.id === id) && s.popped >= 1)), 'o balão estoura em todas as telas'); await ana.shot('estouro');
  check(await until(async () => (await states()).every((s) => s.love > love + 0.06)), 'e o coração chega aos gatos'); check(same(await states(), (s) => s.popped), 'os três contam os mesmos estouros');

  // Um coração de uma pessoa para outra.
  await caio.page.mouse.move(...(await caio.at((await caio.person('Bia')).x, 860))); await caio.page.mouse.down(); await caio.page.mouse.up();
  check(await until(async () => (await Promise.all([ana.person('Bia'), bia.person('Bia')])).every((p) => p.joy)), 'clicar em alguém manda um coração, e a pessoa pula');
  const before = (await ana.st()).hearts; await caio.say('oi amores'); check(await until(async () => (await ana.st()).hearts > before + 6), 'uma mensagem solta corações de quem escreveu');

  // O beijo.
  for (let i = 0; i < 70 && !(await ana.st()).kissing; i += 1) { const w = i % 2 ? ana : bia, q = await pick(w); if (q) { await w.page.mouse.move(q.x, q.y); await w.page.mouse.down(); await w.page.mouse.up(); } await sleep(150); }
  check(await until(async () => (await states()).every((s) => s.kissing && s.kisses === 1), 9000), `com balões bastantes, os gatos se beijam em todas as telas (${(await ana.st()).popped})`);
  await sleep(2500); await ana.shot('beijo'); const gap = (await states()).map((s) => s.near); check(Math.min(...gap) > 0.98, 'bem juntinhos');
  const duda = await open('Duda', 1200, 760); check(await until(async () => { const s = await duda.st(); return s.shared && s.kissing && s.gap < 60; }), 'quem chega agora também vê o beijo'); await duda.page.context().close();
});

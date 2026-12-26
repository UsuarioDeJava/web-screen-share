// O São João de todos (js/fest/sao-joao.js, js/festive/sao-joao.js): os mesmos balões no mesmo lugar, um pega e
// solta e os outros veem; a pipoca sai igual; a lenha de todos faz a fogueira crescer até o auge; a cobra passa ao
// mesmo tempo, as pessoas pulam, e quem clica nela a espanta.
const { run, check, until, sleep } = require('./fest-room.cjs');
run('sao-joao', async ({ ana, bia, caio, states, same, open }) => {
  const world = async (w, q) => { const b = await w.page.evaluate(() => window.WssFestiveRoom.stage().ground()); return [((q.x - b.left) / b.width) * 1600, ((q.y - b.top) / b.height) * 900]; };
  const apart = async (id) => { const [p, q] = await Promise.all([ana, bia].map(async (w) => world(w, (await w.st()).balloons.find((o) => o.id === id)))); return Math.hypot(p[0] - q[0], p[1] - q[1]); };
  const ids = (await ana.st()).balloons.map((b) => b.id); check(ids.length >= 3 && Math.max(...await Promise.all(ids.map(apart))) < 14, `os mesmos balões, no mesmo ponto do céu (${ids.length})`);
  await ana.go(420, 860); await bia.go(900, 860); await caio.go(1200, 850);
  check(await until(async () => (await states()).every((s) => [['Ana', 420], ['Bia', 900], ['Caio', 1200]].every(([n, x]) => Math.abs(s.people.find((p) => p.name === n).x - x) < 8)), 7000), 'cada personagem anda até debaixo do mouse da pessoa');

  // Um balão: na mão da Bia, os outros veem; dois no mesmo, é de quem pegou primeiro.
  const free = (await bia.st()).balloons.filter((b) => b.y > 90 && b.y < 520), it = free[0], me = (await bia.person('Bia')).id;
  await bia.page.mouse.move(it.x, it.y); await bia.page.mouse.down(); await bia.go(700, 420, 10);
  check(await until(async () => { const s = await ana.st(), b = s.balloons.find((o) => o.id === it.id), [x, y] = await world(ana, b); return b.by === me && Math.hypot(x - 700, y - 420) < 14 && s.people.find((p) => p.name === 'Bia').holding; }), 'a Ana vê a Bia levando o balão, no mesmo ponto'); await ana.shot('balao');
  const seen = (await ana.st()).balloons.find((o) => o.id === it.id); await ana.page.mouse.move(seen.x, seen.y); await ana.page.mouse.down(); await sleep(200); await ana.page.mouse.up(); check((await caio.st()).balloons.find((o) => o.id === it.id).by === me, 'e ninguém tira da mão dela');
  await bia.go(860, 380, 4); await bia.page.mouse.up(); check(await until(async () => (await states()).every((s) => s.balloons.find((o) => o.id === it.id)?.by === null)), 'solto, ele é de ninguém para todos'); await sleep(700); let off = 99; await until(async () => { off = await apart(it.id); return off < 16; }, 2000); check(off < 16, `e segue o mesmo caminho em todas as telas (${off.toFixed(1)})`);

  // Pipoca e mensagem.
  await ana.click(500, 420); const corn = (s) => s.bursts.find((b) => b.by && Math.abs(b.x - 500) < 3); check(await until(async () => same(await states(), (s) => { const b = corn(s); return b && [b.x, b.mark]; })), 'a pipoca de um estoura igual para todos');
  const id = (await caio.person('Caio')).id; await caio.say('viva são joão'); check(await until(async () => (await states()).every((s) => s.bursts.some((b) => b.by === id))), 'uma mensagem estoura pipoca em cima de quem escreveu');

  // A fogueira.
  const f = (await ana.st()).fire, g = (await bia.st()).fire, low = (await caio.st()).heat; await ana.page.mouse.click(f.x, f.y); await bia.page.mouse.click(g.x, g.y);
  check(await until(async () => (await states()).every((s) => s.heat > low + 0.1 && s.flare > 0.2)), 'a lenha de cada um aviva a fogueira de todos');
  for (let i = 0; i < 40 && !(await ana.st()).peak; i += 1) { await ana.page.mouse.click(f.x, f.y); await bia.page.mouse.click(g.x, g.y); await sleep(140); }
  check(await until(async () => (await states()).every((s) => s.peak && s.people.some((p) => p.joy))), 'e no auge, o arraial inteiro pula, em todas as telas'); await sleep(1500); await ana.shot('auge'); check((await ana.person('Ana')).x < 1262, 'sem ninguém dentro do fogo');

  // A cobra.
  const s = await until(async () => { const q = await ana.st(); return q.snakeAt > 200 && q.snakeAt < 1400 && q; }, 24000); check(Boolean(s), 'a cobra passa'); const at = (await states()).map((q) => q.snakeAt); check(Math.max(...at) - Math.min(...at) < 25, `no mesmo lugar para todos (${at.map(Math.round)})`);
  const before = (await ana.st()).snakeAt; await sleep(300); const dir = Math.sign((await ana.st()).snakeAt - before); let hit = false; for (let i = 0; i < 6 && !hit; i += 1) { const q = await ana.st(); if (q.snake === null) break; await ana.page.mouse.click(q.snake - dir * 14, q.fire.y + 34); hit = Boolean(await until(async () => { const a = (await bia.st()).snakeAt; await sleep(120); const b = (await bia.st()).snakeAt; return b === null || Math.sign(b - a) === -dir; }, 700)); } check(hit, 'espantada, ela volta correndo, e a Bia vê'); await ana.shot('cobra');
});

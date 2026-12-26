// O Halloween de todos (js/fest/halloween.js, js/festive/halloween.js): a lanterna de cada um ilumina a tela de todos, os
// fantasmas são os mesmos, o que um pega vira doce em todas as telas, a mão do túmulo sai na luz de qualquer um, e a
// abóbora, alimentada pela sala, chama para o baile.
const { run, check, until, sleep } = require('./fest-room.cjs');
run('halloween', async ({ ana, bia, caio, states, open }) => {
  const world = async (w, q) => { const b = await w.page.evaluate(() => window.WssFestiveRoom.stage().ground()); return [((q.x - b.left) / b.width) * 1600, ((q.y - b.top) / b.height) * 900]; };
  const apart = async () => { const [a, b] = await Promise.all([ana.st(), bia.st()]), out = []; for (const q of a.ghosts) { const o = b.ghosts.find((g) => g.id === q.id); if (o) { const [p, r] = [await world(ana, q), await world(bia, o)]; out.push(Math.hypot(p[0] - r[0], p[1] - r[1])); } } return out; };
  const far = await until(async () => { const d = await apart(); return d.length >= 4 && Math.max(...d) < 26 && d; }); check(Boolean(far), `os mesmos fantasmas, no mesmo lugar (${far && far.map(Math.round)})`);

  // A lanterna de um, na tela dos outros.
  const id = (await ana.person('Ana')).id; await ana.go(420, 640, 4);
  check(await until(async () => { const l = (await bia.st()).lamps.find((o) => o.id === id); if (!l?.awake) return false; const [x, y] = await world(bia, l); return Math.hypot(x - 420, y - 640) < 14; }), 'a lanterna da Ana ilumina o mesmo ponto na tela da Bia');
  check(await until(async () => { const [a, b] = [await bia.person('Ana'), await ana.person('Ana')]; return Math.abs(Math.abs(a.x - 420) - 120) < 40 && Math.abs(a.x - b.x) < 10 && a.holding; }, 6000), 'e a pessoa fica ao lado do facho, com a lanterna na mão');
  const ghost = (await bia.st()).ghosts.find((q) => q.at > 250 && q.at < 1300), [gx, gy] = await world(bia, ghost); await ana.go(gx, gy); check(await until(async () => { const s = await caio.st(), q = s.ghosts.find((o) => o.id === ghost.id); return q && q.a > 0.5; }, 3000), 'o fantasma aparece para o Caio na luz da Ana'); await caio.shot('luz');
  const grave = (await ana.st()).grave; await ana.page.mouse.move(grave.x + 8, grave.y - 24); check(await until(async () => (await bia.st()).hand > 0.7), 'e a mão sai do túmulo para a Bia também'); await bia.shot('mao');

  // Um fantasma, dois ao mesmo tempo: é de quem pegou primeiro, e os doces são de todos.
  const take = async (w, q) => { const s = (await w.st()).ghosts.find((o) => o.id === q); if (!s) return; await w.page.mouse.move(s.x, s.y); await until(async () => { const o = (await w.st()).ghosts.find((k) => k.id === q); return !o || o.a > 0.2; }, 900); const o = (await w.st()).ghosts.find((k) => k.id === q); if (o) await w.page.mouse.click(o.x, o.y); };
  const reachable = async () => (await ana.st()).ghosts.find((q) => q.at > 150 && q.at < 1250);
  const one = await until(reachable); await take(ana, one.id); check(await until(async () => (await states()).every((s) => s.candies >= 3 && !s.ghosts.some((q) => q.id === one.id))), 'pego, ele vira doce em todas as telas'); await bia.shot('doces');
  check(await until(async () => (await states()).every((s) => s.hunger > 0.1)), 'e a abóbora de todos come'); const h = (await states()).map((s) => s.hunger); check(new Set(h).size === 1, `na mesma conta (${h})`);
  await caio.say('buuu'); check(await until(async () => (await bia.st()).candies > 0 && (await bia.st()).bats > 0), 'uma mensagem solta doces de quem escreveu e acorda morcegos');

  // O baile.
  for (let i = 0; i < 30 && !(await ana.st()).party; i += 1) { const q = await reachable(); if (q) await take(i % 2 ? ana : bia, q.id); await sleep(200); }
  check(await until(async () => (await states()).every((s) => s.party && s.people.some((p) => p.joy)), 6000), 'bem alimentada, ela chama todos para o baile'); await sleep(1500); await ana.shot('baile');
  const duda = await open('Duda', 1200, 760); check(await until(async () => { const s = await duda.st(); return s.shared && s.party; }), 'quem chega no meio também dança'); await duda.page.context().close();
  check(await until(async () => (await states()).every((s) => !s.party), 14000), 'e o baile acaba para todos');
});

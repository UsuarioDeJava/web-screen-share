// A Páscoa de todos (js/fest/pascoa.js, js/festive/pascoa.js): os mesmos ovos e o mesmo coelho para os três; o
// ovo é de quem achou primeiro e vai para a cestinha da pessoa; com todos achados, a coroa e a festa, e ele
// esconde de novo. O capim se abre onde cada personagem está, em todas as telas.
const { run, check, until, sleep } = require('./fest-room.cjs');
run('pascoa', async ({ ana, bia, caio, all, states, same, open }) => {
  const ids = (s) => s.eggs.map((e) => [e.id, e.at]).sort((a, b) => a[0] - b[0]);
  check(same(await states(), ids) && (await ana.st()).eggs.length >= 10, `os mesmos ovos nos mesmos lugares (${(await ana.st()).eggs.length})`);
  check(await until(async () => same(await states(), (s) => [Math.round(s.bunny.at), s.bunny.mode])), 'o coelho está no mesmo lugar para todos');
  await ana.go(520, 860); await bia.go(900, 860); await caio.go(1200, 850);
  check(await until(async () => (await states()).every((s) => [['Ana', 520], ['Bia', 900], ['Caio', 1200]].every(([n, x]) => Math.abs(s.people.find((p) => p.name === n).x - x) < 8)), 7000), 'cada personagem anda até debaixo do mouse da pessoa');
  await sleep(500); check((await caio.st()).lean > 0.6, 'e o capim se abre em volta de cada um'); await ana.shot('capim');

  const press = async (who, id) => { const e = (await who.st()).eggs.find((o) => o.id === id); if (!e) return; await who.page.mouse.move(e.x, e.y); await who.page.mouse.down(); await who.page.mouse.up(); };
  const id = {}; for (const w of all) id[w.name] = (await w.person(w.name)).id;
  const eggs = (await ana.st()).eggs.map((e) => e.id), bag = (s, who) => s.bags.find((b) => b.id === id[who])?.n || 0;
  // Os dois no mesmo ovo, ao mesmo tempo: só um fica com ele.
  await Promise.all([press(ana, eggs[0]), press(bia, eggs[0])]);
  check(await until(async () => (await states()).every((s) => bag(s, 'Ana') + bag(s, 'Bia') === 1 && !s.eggs.some((e) => e.id === eggs[0]))) && same(await states(), (s) => [bag(s, 'Ana'), bag(s, 'Bia')]), 'dois no mesmo ovo: é de quem chegou primeiro, e todos veem na cestinha');
  for (const [i, e] of eggs.slice(1).entries()) { await press(i < 3 ? bia : ana, e); await sleep(i % 4 ? 90 : 260); }
  const rest = await until(async () => { const s = await caio.st(); return s.bunny.mode === 'dance' && s; }, 6000); check(Boolean(rest), 'todos achados: começa a festa');
  check(await until(async () => (await states()).every((s) => s.kings.join() === id.Ana && s.basket === s.found && s.found >= eggs.length)), 'a coroa é da Ana, e os ovos vão para a cesta grande, em todas as telas'); await ana.shot('festa');
  check(await until(async () => (await states()).every((s) => s.people.some((p) => p.joy))), 'e os personagens pulam');
  // Quem chega no meio da festa vê a mesma coisa.
  const duda = await open('Duda', 1200, 760); check(await until(async () => { const s = await duda.st(); return s.shared && s.kings.join() === id.Ana && s.basket === (await ana.st()).basket; }), 'quem chega depois vê a mesma cesta e a mesma coroa'); await duda.page.context().close();
  check(await until(async () => { const s = await ana.st(); return s.bunny.mode === 'roam' && s.eggs.length >= 10 && !s.basket; }, 26000), 'e o coelho esconde tudo de novo'); check(await until(async () => same(await states(), ids)), 'com os mesmos ovos para todos');
  // Uma mensagem solta pétalas em volta de quem escreveu.
  const before = (await ana.st()).petals; await caio.say('feliz páscoa'); check(await until(async () => (await ana.st()).petals > before + 8), 'uma mensagem solta pétalas em volta de quem escreveu');
});

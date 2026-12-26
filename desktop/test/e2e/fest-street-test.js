// O Carnaval de todos (server/fest-street.js, js/festive/carnaval.js): o bloco passa no mesmo lugar, o confete e
// a serpentina de um saem iguais para todos, e a sala jogando junta acende os cordões até a apoteose.
const { run, check, until, sleep } = require('./fest-room.cjs');
run('carnaval', async ({ ana, bia, caio, states, same }) => {
  const fronts = (await states()).map((s) => s.at); check(Math.max(...fronts) - Math.min(...fronts) < 14, `o bloco está no mesmo ponto da ladeira para todos (${fronts.map(Math.round)})`);
  await ana.go(420, 600); await bia.go(1150, 600); await caio.go(800, 860);
  check(await until(async () => (await states()).every((s) => [['Ana', 420], ['Bia', 1150], ['Caio', 800]].every(([n, x]) => Math.abs(s.people.find((p) => p.name === n).x - x) < 8)), 7000), 'cada personagem anda até debaixo do mouse da pessoa');
  await ana.click(520, 420);
  const pop = (s) => s.bursts.find((b) => b.by && Math.abs(b.x - 520) < 3); check(await until(async () => same(await states(), (s) => { const b = pop(s); return b && [b.x, b.mark]; })), `o confete de um estoura igual para todos (${JSON.stringify(pop(await bia.st()))})`);
  // A serpentina: na mão, os outros já veem; solta, ela voa.
  await bia.page.mouse.down(); for (let i = 0; i < 16; i += 1) { await bia.go(1150 - i * 16, 600 - Math.sin(i / 3) * 80); await sleep(25); }
  check(await until(async () => { const s = await ana.st(); return s.rolls[0]?.nodes > 12 && s.people.find((p) => p.name === 'Bia').holding; }), 'a Ana vê a Bia desenrolando a serpentina'); await ana.shot('serpentina');
  const before = (await ana.st()).ribbons; await bia.go(860, 420, 3); await bia.page.mouse.up();
  check(await until(async () => { const s = await ana.st(); return !s.rolls.length && s.ribbons > before && !s.people.find((p) => p.name === 'Bia').holding; }), 'e solta, ela voa e a mão desce');
  // Uma mensagem estoura confete em cima de quem escreveu.
  const id = (await caio.person('Caio')).id; await caio.say('olha o bloco'); check(await until(async () => (await states()).every((s) => s.bursts.some((b) => b.by === id))), 'uma mensagem estoura confete em cima de quem escreveu, em todas as telas');
  // A apoteose, junta.
  for (let i = 0; i < 60 && !(await ana.st()).peak; i += 1) { await ana.click(300 + (i % 10) * 60, 420); await bia.click(900 + (i % 10) * 30, 400); if (i === 4) check(await until(async () => { const [a, b, c] = (await states()).map((s) => s.lit); return a > 0.15 && Math.abs(a - b) < 0.12 && Math.abs(a - c) < 0.12; }), 'os cordões acendem conforme a sala joga'); await sleep(60); }
  check(await until(async () => (await states()).every((s) => s.peak && s.lit === 1)), 'e cheios, a apoteose chega para todos'); await sleep(2600); await ana.shot('apoteose');
  const mine = (await ana.st()).bursts.filter((b) => !b.by).slice(-8, -1).map((b) => b.mark); let both = 0; await until(async () => { const [b, c] = (await Promise.all([bia.st(), caio.st()])).map((s) => s.bursts.map((q) => q.mark)); both = Math.max(both, mine.filter((m) => b.includes(m) && c.includes(m)).length); return both >= 6; }, 3000); check(both >= 6, `com a mesma chuva de papel (${both} de 7)`);
  check(await until(async () => (await states()).every((s) => s.people.some((p) => p.joy))), 'e os personagens pulam');
});

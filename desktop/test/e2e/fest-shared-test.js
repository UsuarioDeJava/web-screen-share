// O Natal de todos (server/fest.js, js/snow.js, js/fest-people.js): três janelas de tamanhos diferentes, uma
// delas com o chat no meio, mostram o mesmo mundo inteiro. A neve empurrada, as bolas, o boneco feito a
// quatro mãos, os personagens com o nome de cada um e a bola na cara são iguais para todos. Quem chega
// depois vê o que já está lá; outra sala é outro mundo; sem os efeitos, a pessoa sai; o servidor reinicia e
// todos voltam. Servidor próprio. SHOTS=pasta: fotos.
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(50); } };

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  try {
    const open = async (name, width, height, chat = '0') => {
      const ctx = await browser.newContext({ viewport: { width, height } }); ctx.setDefaultTimeout(8000);
      await ctx.addInitScript(require('./fake-capture.js')); await ctx.addInitScript((c) => { localStorage.setItem('wss-chat', c); localStorage.setItem('wss-sidebar-docked', '1'); if (!localStorage.getItem('wss-prefs')) localStorage.setItem('wss-prefs', JSON.stringify({ festival: 'natal' })); }, chat);
      const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await page.goto(room.base); await page.fill('#nick', name); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])');
      await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
      return page;
    };
    const st = (page) => page.evaluate(() => { const { floor, shelves, highest, ...rest } = window.WssFestiveRoom.snow().state(); return { ...rest, floor }; });
    const at = async (page, x, y) => { const { view: v } = await st(page); return [x * v.s + v.ox, y * v.s + v.oy]; };
    const go = async (page, x, y, steps = 1) => { const [a, b] = await at(page, x, y); await page.mouse.move(a, b, { steps }); };
    const person = async (page, name) => (await st(page)).people.find((p) => p.name === name);
    const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/todos-${n}.png` }); };
    const ana = await open('Ana', 1500, 850), bia = await open('Bia', 1040, 620), caio = await open('Caio', 1300, 800, '1'), all = [ana, bia, caio];

    // ---------- o mesmo mundo em cada janela ----------
    check(await until(async () => (await Promise.all(all.map(st))).every((s) => s.shared && s.people.filter((p) => p.name).length === 3)), 'os três entram no mesmo mundo, cada um com o seu personagem');
    const fits = await Promise.all(all.map((page) => page.evaluate(() => { const v = window.WssFestiveRoom.snow().state().view, m = document.querySelector('.main').getBoundingClientRect(); return { s: v.s, left: Math.abs(v.ox - m.left), right: Math.abs(v.ox + 1600 * v.s - m.right) }; })));
    check(fits.slice(0, 1).concat(fits.slice(2)).every((f) => f.left < 2 && f.right < 2), `o mundo inteiro cabe de lado a lado, no tamanho da janela (${fits.map((f) => f.s.toFixed(2))})`);
    check(await caio.evaluate(() => { const v = window.WssFestiveRoom.snow().state().view, f = document.getElementById('chat-field').getBoundingClientRect(); return Math.abs(v.oy + 900 * v.s - f.top) < 8; }), 'com o chat no meio, o chão fica em cima do campo de digitar');

    // ---------- cada um anda até debaixo do mouse ----------
    await go(ana, 300, 500); await go(bia, 1150, 500); await go(caio, 760, 500);
    check(await until(async () => { const s = await st(caio); const x = (n) => s.people.find((p) => p.name === n)?.x; return Math.abs(x('Ana') - 300) < 8 && Math.abs(x('Bia') - 1150) < 8 && Math.abs(x('Caio') - 760) < 8; }), 'cada personagem anda até debaixo do mouse da pessoa, em todas as telas');

    // ---------- a neve ----------
    await go(ana, 300, 830); await go(ana, 300, 884, 5); await go(ana, 560, 884, 40);
    // A setinha, perto do chão, fica no mesmo ponto do mundo.
    const arrow = await until(async () => { const m = await bia.evaluate(() => { const n = [...document.querySelectorAll('.here-mouse')].find((o) => o.dataset.name === 'Ana' && !o.hidden); const t = n && /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(n.style.transform); return t && [Number(t[1]), Number(t[2])]; }); const w = await at(bia, 560, 884); return m && Math.hypot(m[0] - w[0], m[1] - w[1]) < 4 ? m : null; });
    check(Boolean(arrow), 'e a setinha dela, no chão, fica no mesmo ponto da neve');
    const same = await until(async () => { const [a, b, c] = (await Promise.all(all.map(st))).map((s) => s.floor); const off = Math.max(...a.map((v, i) => Math.max(Math.abs(v - b[i]), Math.abs(v - c[i])))); return off < 1.5 && Math.max(...b) > 34 ? [off, Math.max(...b)] : null; });
    check(Boolean(same), `o monte que a Ana empurrou é o mesmo para todos (diferença de ${same?.[0].toFixed(1)}, monte de ${same?.[1].toFixed(0)})`);

    // ---------- um boneco a quatro mãos ----------
    const roll = async (page, x0, x1, times) => { await go(page, x0, 800); await go(page, x0, 878, 4); await page.mouse.down(); await sleep(120); for (let i = 0; i < times; i += 1) await go(page, i % 2 ? x0 : x1, 872, 22); };
    await roll(ana, 700, 930, 3); await go(ana, 900, 850, 6); const held = await until(async () => { const s = await st(bia); return s.people.find((p) => p.name === 'Ana')?.holding && s.balls[0]; });
    check(held && held.r > 24, `a Bia vê a Ana segurando a bola, que cresce rolando (${held?.r.toFixed(0)})`);
    { const b = (await st(bia)).balls[0]; const [x, y] = await at(bia, b.x, b.y); await bia.mouse.move(x, y); await bia.mouse.down(); await sleep(150); check(!(await st(bia)).people.find((p) => p.name === 'Bia').holding || (await until(async () => !(await st(bia)).holding, 1500)), 'na mão da Ana, a Bia não consegue pegar'); await bia.mouse.up(); }
    await ana.mouse.up(); await until(async () => (await st(bia)).balls[0]?.resting);
    await roll(bia, 1120, 1240, 1); const base = (await st(bia)).balls.find((b) => b.id === held.id); await go(bia, base.x, 640, 14); await go(bia, base.x, 700, 5); await sleep(250); await bia.mouse.up();
    check(await until(async () => (await Promise.all(all.map(st))).every((s) => s.balls.length === 2 && s.balls.some((b) => b.up && b.dressed))), 'a Bia põe a dela em cima: o boneco aparece para os três');
    await go(bia, 1250, 500); await go(ana, 420, 500); await sleep(900); await shot(ana, 'boneco'); await shot(bia, 'boneco-menor'); await shot(caio, 'boneco-chat');

    // ---------- bola na cara ----------
    await go(caio, 700, 420); await until(async () => Math.abs((await person(ana, 'Caio')).x - 700) < 8);
    const toss = async () => { await go(ana, 200, 800); await go(ana, 200, 884, 4); await ana.mouse.down(); await sleep(120); await go(ana, 200, 740, 6); await sleep(150); const [x, y] = await at(ana, 200, 740); for (let i = 1; i <= 6; i += 1) { await ana.mouse.move(x + 24 * i, y - 2 * i); await sleep(12); } await ana.mouse.up(); };
    await toss();
    const faces = await until(async () => { const s = await Promise.all(all.map((p) => person(p, 'Caio'))); return s.every((p) => p.snowy) && s; });
    check(Boolean(faces), 'a Ana joga e a bola acerta a cara do Caio, nas três telas'); await sleep(120); await shot(bia, 'bolada'); check(await until(async () => !(await person(caio, 'Caio')).snowy, 7000), 'a neve escorre e o rosto volta');

    // ---------- quem chega, quem troca de sala, quem desliga ----------
    const duda = await open('Duda', 1200, 760);
    check(await until(async () => { const s = await st(duda); return s.shared && s.balls.some((b) => b.up && b.dressed) && s.people.length === 4; }), 'quem chega depois já vê o boneco e todo mundo');
    await duda.click('#btn-room-new'); await duda.fill('#room-new-name', 'Jogatina'); await duda.press('#room-new-name', 'Enter');
    check(await until(async () => { const s = await st(duda); return s.shared && !s.balls.length && s.people.length === 1 && (await st(ana)).people.length === 3; }), 'outra sala é outro mundo, e o personagem sai daqui');
    await duda.close();
    const prefs = (page, change) => page.evaluate((c) => window.wssRoomSettings.action({ type: 'prefs-set', prefs: c }), change);
    await prefs(bia, { festive: false }); check(await until(async () => (await st(ana)).people.length === 2 && !(await bia.evaluate(() => document.querySelector('canvas.festive-fx')))), 'sem os efeitos, a Bia sai do mundo'); await prefs(bia, { festive: true });
    check(await until(async () => (await st(bia)).shared && (await st(bia)).balls.length === 2 && (await st(ana)).people.length === 3), 'e volta com o boneco no lugar');
    // Um temporal: o servidor reinicia no meio de tudo.
    await room.restart(); check(await until(async () => (await Promise.all(all.map(st))).every((s) => s.shared && s.people.filter((p) => p.name).length === 3 && !s.balls.length), 15000), 'o servidor reiniciou: todos voltam para um mundo novo');
    // Com uma transmissão, a neve em cima do quadro também se desenha em qualquer tamanho de janela.
    await bia.evaluate(() => document.getElementById('btn-share').click()); await ana.waitForSelector('.tile video', { timeout: 10000 }); await sleep(600); errors.length = 0;
    // O pior caso é o topo do quadro bem no topo do mundo: ali um arredondamento já quebrou o desenho inteiro.
    for (const width of [1240, 1371, 1490]) { await ana.setViewportSize({ width, height: 800 }); await sleep(350); const { s, top } = await ana.evaluate(() => ({ s: window.WssFestiveRoom.snow().state().view.s, top: document.querySelector('.tile').getBoundingClientRect().top })); for (let k = -5; k <= 5; k += 1) { await ana.setViewportSize({ width, height: Math.round(900 * s + top + k * 1.6) }); await sleep(80); } } check(!errors.length, `com um quadro na tela, desenha em todos os tamanhos ${[...new Set(errors)].join('; ')}`);
    check(!errors.length, `sem erros nas páginas ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

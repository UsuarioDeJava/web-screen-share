// O elfo no Natal de todos: com a neve alta, ele sai do lado da árvore e limpa o chão, no mesmo lugar nas
// duas telas, mesmo com gente brincando na neve; a neve baixa e ele volta. O servidor começa com a neve
// quase na altura que chama o elfo (fest-deep.cjs). SHOTS=pasta: fotos.
const path = require('path');
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(60); } };

(async () => {
  const room = await createRoomServer({ env: { NODE_OPTIONS: `--require ${path.join(__dirname, 'fest-deep.cjs')}` } });
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  try {
    const open = async (name, width, height) => {
      const ctx = await browser.newContext({ viewport: { width, height } }); ctx.setDefaultTimeout(8000);
      await ctx.addInitScript(() => { localStorage.setItem('wss-chat', '0'); localStorage.setItem('wss-sidebar-docked', '1'); localStorage.setItem('wss-prefs', JSON.stringify({ festival: 'natal' })); });
      const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await page.goto(room.base); await page.fill('#nick', name); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])');
      await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
      return page;
    };
    const st = (page) => page.evaluate(() => { const s = window.WssFestiveRoom.snow().state(); return { shared: s.shared, view: s.view, elf: s.elf, avg: s.floor.reduce((a, v) => a + v, 0) / s.floor.length }; });
    const ana = await open('Ana', 1500, 850), bia = await open('Bia', 1100, 700);
    await until(async () => (await st(ana)).shared && (await st(bia)).shared); await sleep(1200);
    const before = (await st(ana)).avg; check(before > 34, `a neve está alta para todos (${before.toFixed(0)} px)`);
    // A Ana não para de mexer na neve: ele espera um pouco, mas vem.
    let playing = true;
    const play = (async () => { const { view: v } = await st(ana); let i = 0; while (playing) { const x = 500 + 260 * Math.sin(i / 9); await ana.mouse.move(x * v.s + v.ox, 872 * v.s + v.oy).catch(() => {}); i += 1; await sleep(70); } })();
    const out = await until(async () => (await st(bia)).elf.mode === 'push', 75000); check(out, 'com a neve alta, o elfo sai com a pá, mesmo com a Ana brincando');
    await until(async () => (await st(bia)).elf.x < 1000, 8000); const [a, b] = await Promise.all([st(ana), st(bia)]);
    check(a.elf.mode === 'push' && Math.abs(a.elf.x - b.elf.x) < 60, `limpando no mesmo lugar nas duas telas (${Math.round(a.elf.x)} e ${Math.round(b.elf.x)})`);
    if (SHOTS) { await ana.screenshot({ path: `${SHOTS}/elfo-ana.png` }); await bia.screenshot({ path: `${SHOTS}/elfo-bia.png` }); }
    playing = false; await play;
    check(await until(async () => (await st(ana)).elf.mode === 'home' && (await st(bia)).elf.mode === 'home', 50000), 'e volta para o lado da árvore'); const after = await Promise.all([st(ana), st(bia)]);
    check(after.every((s) => s.avg < before * 0.55) && Math.abs(after[0].avg - after[1].avg) < 1.5, `a neve baixou para os dois (${after.map((s) => s.avg.toFixed(0))} px)`); if (SHOTS) await ana.screenshot({ path: `${SHOTS}/elfo-depois.png` });
    check(!errors.length, `sem erros nas páginas ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

// Os quadros não tremem: ao começar ou voltar a assistir, com a barra de rolagem à vista (o
// navegador de testes a esconde, por isso ela é ligada aqui). Mede cada quadro da animação. Também
// varre tamanhos de janela, com e sem transmissão fixada: cada um cabe inteiro, ou dá para rolar
// até ele, e nada fica mudando sozinho. Servidor próprio.
const { chromium } = require('./playwright.cjs');
const fakeCapture = require('./fake-capture.js');
const { createRoomServer } = require('../helpers/room-server.cjs');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'], args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const open = async (nick, viewport, share) => {
    const ctx = await browser.newContext({ viewport });
    if (share) await ctx.addInitScript(fakeCapture);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.goto(room.base);
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    return page;
  };
  const ana = await open('Ana', { width: 1920, height: 1048 });
  const tiles = (n) => ana.waitForFunction((k) => document.querySelectorAll('.tile:not([hidden])').length === k, n, { timeout: 20000 });
  // Grava cada quadro da tela enquanto act muda os quadros, e resume.
  const watch = async (act) => {
    await ana.evaluate(() => {
      const grid = document.getElementById('grid');
      window.frames = [];
      const until = performance.now() + 1800;
      const tick = () => {
        const area = grid.getBoundingClientRect();
        window.frames.push({ bar: grid.offsetWidth - grid.clientWidth, down: grid.offsetHeight - grid.clientHeight,
          out: Math.max(0, ...[...grid.querySelectorAll('.tile:not([hidden])')].map((t) => { const r = t.getBoundingClientRect(); return Math.max(area.left - r.left, r.right - area.right); })),
          at: [...grid.querySelectorAll('.tile:not([hidden])')].map((t) => t.offsetLeft + ',' + t.offsetTop + ',' + t.offsetWidth).join(' ') });
        if (performance.now() < until) requestAnimationFrame(tick);
      };
      tick();
    });
    await act();
    await sleep(2000);
    return ana.evaluate(() => {
      const changes = (key) => window.frames.slice(1).filter((f, i) => f[key] !== window.frames[i][key]).length;
      return { frames: window.frames.length, bar: Math.max(...window.frames.map((f) => Math.max(f.bar, f.down))), barChanges: changes('bar') + changes('down'), moves: changes('at'), out: Math.round(Math.max(...window.frames.map((f) => f.out))) };
    });
  };
  const steady = (r, label) => check(r.bar === 0 && r.moves <= 1 && r.out <= 2, `${label}: sem barra, um rearranjo só, nenhum quadro fora da área (${JSON.stringify(r)})`);

  const bruno = await open('Bruno', { width: 800, height: 500 }, true), carla = await open('Carla', { width: 800, height: 500 }, true), davi = await open('Davi', { width: 800, height: 500 }, true);
  await bruno.click('#btn-share');
  await tiles(1); await sleep(900);
  steady(await watch(() => carla.click('#btn-share')), 'outra transmissão começa');
  await tiles(2);
  steady(await watch(() => ana.evaluate(() => document.querySelector('.tile:not([hidden]) .close-btn').click())), 'para de assistir uma');
  await tiles(1);
  steady(await watch(() => ana.evaluate(() => [...document.querySelectorAll('#sidebar button')].find((b) => /^Assistir/.test(b.getAttribute('aria-label') || b.textContent.trim())).click())), 'volta pelo Assistir');
  await tiles(2);

  await davi.click('#btn-share');
  await tiles(3); await sleep(700);
  // Cada tamanho: o que aparece cabe na área, ou rola até o fim; e fica parado.
  const look = () => ana.evaluate(async () => {
    const grid = document.getElementById('grid'), list = [...grid.querySelectorAll('.tile:not([hidden])')];
    const shape = () => [grid.clientWidth, grid.clientHeight, ...list.map((t) => `${t.offsetLeft},${t.offsetTop},${t.offsetWidth},${t.offsetHeight}`)].join(' ');
    // A janela acabou de mudar: espera assentar (três quadros iguais seguidos).
    for (let same = 0, last = '', until = performance.now() + 2000; same < 3 && performance.now() < until;) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = shape();
      same = now === last ? same + 1 : 0;
      last = now;
    }
    const first = shape();
    let changed = 0;
    for (let i = 0; i < 8; i += 1) { await new Promise((r) => requestAnimationFrame(r)); if (shape() !== first) changed += 1; }
    const scrolls = grid.classList.contains('scrolls');
    const over = Math.max(...list.map((t) => Math.max(t.offsetTop + t.offsetHeight - grid.offsetTop - grid.offsetHeight, grid.offsetTop - t.offsetTop, t.offsetLeft + t.offsetWidth - grid.offsetLeft - grid.clientWidth, grid.offsetLeft - t.offsetLeft)));
    grid.scrollTop = 1e6;
    const last = Math.max(...list.map((t) => t.getBoundingClientRect().bottom)) - grid.getBoundingClientRect().bottom;
    grid.scrollTop = 0;
    return { changed, scrolls, over, last };
  });
  for (const pinned of [false, true]) {
    if (pinned) { await ana.evaluate(() => document.querySelector('.tile:not([hidden]) .pin-btn').click()); await sleep(500); }
    const bad = [];
    let scrolled = 0, fits = 0;
    for (const height of [330, 420, 560, 720, 1048]) {
      for (const width of [780, 903, 1024, 1181, 1366, 1507, 1920]) {
        await ana.setViewportSize({ width, height });
        await sleep(60);
        const r = await look();
        if (r.scrolls) scrolled += 1; else fits += 1;
        if (r.changed || (r.scrolls ? r.last > 1.5 : r.over > 1.5)) bad.push(`${width}x${height} ${JSON.stringify(r)}`);
      }
    }
    check(!bad.length, `35 tamanhos de janela${pinned ? ', com uma fixada' : ''}: parado e tudo à vista (${fits} cabem, ${scrolled} rolam) ${bad.slice(0, 3).join(' | ')}`);
    if (!pinned) check(scrolled > 0 && fits > 0, 'os dois casos apareceram');
  }
  await ana.evaluate(() => document.querySelector('.tile.is-pinned .pin-btn').click());

  // Janela baixa, com rolagem: voltar a assistir a última rola até ela.
  await ana.setViewportSize({ width: 780, height: 330 });
  await sleep(300);
  await ana.evaluate(() => { window.last = [...document.querySelectorAll('.tile:not([hidden])')].at(-1); window.last.querySelector('.close-btn').click(); });
  await tiles(2); await sleep(500);
  await ana.evaluate(() => [...document.querySelectorAll('#sidebar button')].find((b) => /^Assistir/.test(b.getAttribute('aria-label') || b.textContent.trim())).click());
  await tiles(3); await sleep(1300);
  const seen = await ana.evaluate(() => { const g = document.getElementById('grid'), a = g.getBoundingClientRect(), r = window.last.getBoundingClientRect(); return { scrolls: g.classList.contains('scrolls'), top: Math.round(r.top - a.top), bottom: Math.round(r.bottom - a.bottom) }; });
  check(seen.scrolls && seen.top >= -1 && seen.bottom <= 1, `com rolagem, o Assistir leva até o quadro (${JSON.stringify(seen)})`);

  check(!errors.length, `sem erros nas páginas (${errors.slice(0, 3).join('; ')})`);
  await browser.close();
  await room.close?.();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

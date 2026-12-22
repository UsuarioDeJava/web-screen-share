// As animações do chat não fazem a janela rolar: abrindo e fechando no meio da tela, com o chat
// indo para o lado quando uma transmissão começa, na busca e no celular. Mede a cada quadro se
// algo passou da janela (era a barra de rolagem que piscava e empurrava tudo). Servidor próprio.
const { chromium } = require('./playwright.cjs');
const fakeCapture = require('./fake-capture.js');
const { createRoomServer } = require('../helpers/room-server.cjs');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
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
    await sleep(400);
    // O pior estouro de cada eixo e quantos quadros mediu com o chat se mexendo.
    await page.evaluate(() => {
      window.over = { x: 0, y: 0, moving: 0 };
      const tick = () => {
        const d = document.documentElement, o = window.over;
        o.x = Math.max(o.x, d.scrollWidth - d.clientWidth); o.y = Math.max(o.y, d.scrollHeight - d.clientHeight);
        if (document.getElementById('chat').getAnimations().length) o.moving += 1;
        requestAnimationFrame(tick);
      };
      tick();
    });
    return page;
  };
  const read = (page) => page.evaluate(() => { const o = window.over; window.over = { x: 0, y: 0, moving: 0 }; return o; });
  const report = async (page, label, needsMotion = true) => {
    const o = await read(page);
    check(o.x <= 0 && o.y <= 0 && (!needsMotion || o.moving > 0), `${label}: nada passa da janela (${JSON.stringify(o)})`);
  };
  try {
    for (const [name, viewport] of [['no computador', { width: 1280, height: 800 }], ['no celular', { width: 390, height: 760 }]]) {
      const page = await open(name === 'no celular' ? 'Dan' : 'Ana', viewport);
      const toggle = async () => { await page.evaluate(() => (document.querySelector('.room.is-current .room-chat') || document.getElementById('btn-chat')).click()); await sleep(450); };
      const shown = () => page.evaluate(() => document.getElementById('chat').checkVisibility({ visibilityProperty: true }));
      if (await shown()) { await page.click('#btn-chat-close'); await sleep(450); }
      check(!(await shown()), `${name}, o chat fechou`);
      await report(page, `${name}, fechando`);
      await toggle();
      check(await shown(), `${name}, o chat abriu`);
      await report(page, `${name}, abrindo`);
      await page.click('#btn-chat-search'); await sleep(350);
      await report(page, `${name}, buscando`, false);
      await page.keyboard.press('Escape');
      if (name === 'no computador') {
        const bia = await open('Bia', viewport, true);
        await bia.click('#btn-share');
        await page.waitForSelector('.tile', { timeout: 10000 }); await sleep(800);
        await report(page, 'começou uma transmissão, o chat vai para o lado');
        await bia.click('#btn-share'); await sleep(200);
        await bia.locator('.img-menu-item, [role=menuitem]').filter({ hasText: 'Parar' }).first().click({ timeout: 2000 }).catch(() => {});
        await page.waitForSelector('.tile', { state: 'detached', timeout: 10000 }).catch(() => {}); await sleep(800);
        await report(page, 'a transmissão acabou, o chat volta para o meio', false);
        await bia.context().close();
      }
      await page.context().close();
    }
    check(!errors.length, `sem erros nas páginas (${errors.join(' ; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK'); process.exit(failures ? 1 : 0);
})();

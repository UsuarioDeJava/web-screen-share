// Reorganizar as transmissões arrastando pelo pegador (public/js/tile-order.js): os pontinhos e
// o cursor de mover no espaço livre da barra, a miniatura que acompanha o mouse, a prévia no
// lugar e as outras abrindo espaço, Esc cancela, as setas no pegador, a ordem guardada (volta
// igual ao entrar de novo) e a fixada que não se arrasta. Precisa do servidor (sh obs-env.sh).
// SHOTS=pasta tira a captura do meio do arrasto.
const path = require('path');
const { chromium } = require('./playwright.cjs');
const BASE = `http://localhost:${process.env.WSS_PORT || '3002'}`;
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const tag = Date.now() % 1000;
  const names = ['Ana', 'Bia', 'Caio'].map((n) => `${n}${tag}`);
  async function join(nick, { share = false, ctx = null, viewport = { width: 1280, height: 800 } } = {}) {
    const context = ctx || await browser.newContext({ viewport });
    if (share) await context.addInitScript(require('./fake-capture.js'));
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
    if (share) { await page.click('#btn-share'); await page.waitForSelector('.tile-self', { timeout: 10000 }); }
    return page;
  }
  try {
    for (const n of names) await join(n, { share: true });
    const viewerCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    let duda = await join(`Duda${tag}`, { ctx: viewerCtx });
    const order = () => duda.evaluate(() => [...document.querySelectorAll('#grid-inner > .tile:not([hidden]) .tile-name')].map((n) => n.textContent));
    await duda.waitForFunction((n) => document.querySelectorAll('#grid-inner > .tile:not([hidden])').length === n, 3, { timeout: 20000 }).catch(() => {});
    await sleep(1500);
    const first = await order();
    check(first.length === 3, `três transmissões (${first.join(', ')})`);

    // O pegador: pontinhos e o cursor de mover no espaço livre da barra.
    const grip = (i) => duda.locator('#grid-inner > .tile:not([hidden]) .tile-grip').nth(i);
    const look = await grip(0).evaluate((g) => ({ cursor: getComputedStyle(g).cursor, dots: getComputedStyle(g, '::before').content, w: g.getBoundingClientRect().width }));
    check(look.cursor === 'move' && look.dots !== 'none' && look.w > 60, `o pegador: pontinhos e o cursor de mover (${JSON.stringify(look)})`);

    // Arrastar a primeira até o lado direito da terceira.
    const center = async (loc) => { const b = await loc.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
    const tile = (i) => duda.locator('#grid-inner > .tile:not([hidden])').nth(i);
    const from = await center(grip(0));
    const third = await tile(2).boundingBox();
    await duda.mouse.move(from.x, from.y);
    await duda.mouse.down();
    await duda.mouse.move(from.x + 30, from.y - 20, { steps: 4 });
    await duda.mouse.move(third.x + third.width * 0.8, third.y + third.height * 0.5, { steps: 18 });
    await sleep(350);
    const mid = await duda.evaluate(() => ({
      ghost: Boolean(document.querySelector('.tile-ghost')),
      source: document.querySelector('.tile.is-drag-source .tile-name')?.textContent || '',
      cursor: getComputedStyle(document.body).cursor,
      order: [...document.querySelectorAll('#grid-inner > .tile:not([hidden]) .tile-name')].map((n) => n.textContent),
    }));
    check(mid.ghost && mid.source === first[0], `arrastando: a miniatura acompanha o mouse e o quadro vira a prévia (${JSON.stringify(mid)})`);
    check(mid.order.join() === [first[1], first[2], first[0]].join(), 'as outras abrem espaço na hora');
    check(mid.cursor === 'move', 'o cursor de mover em toda a tela');
    if (SHOTS) await duda.screenshot({ path: path.join(SHOTS, 'tile-drag.png') });
    await duda.mouse.up();
    await sleep(500);
    const after = await order();
    check(after.join() === [first[1], first[2], first[0]].join(), `soltou: fica no lugar novo (${after.join(', ')})`);
    await duda.waitForFunction(() => !document.querySelector('.tile-ghost') && !document.querySelector('.is-drag-source'), null, { timeout: 2000 }).catch(() => {});
    check(await duda.evaluate(() => !document.querySelector('.tile-ghost') && !document.querySelector('.is-drag-source')), 'a miniatura some e o quadro volta ao normal');

    // Esc cancela no meio do arrasto.
    const g0 = await center(grip(0));
    const t1 = await tile(1).boundingBox();
    await duda.mouse.move(g0.x, g0.y);
    await duda.mouse.down();
    await duda.mouse.move(t1.x + t1.width * 0.8, t1.y + t1.height * 0.5, { steps: 14 });
    await sleep(300);
    const moved = await order();
    await duda.keyboard.press('Escape');
    await duda.mouse.up();
    await sleep(500);
    check(moved.join() !== after.join() && (await order()).join() === after.join(), `Esc: volta para onde estava (${(await order()).join(', ')})`);

    // As setas no pegador.
    await grip(0).focus();
    await duda.keyboard.press('ArrowRight');
    await sleep(400);
    const keyed = await order();
    check(keyed.join() === [after[1], after[0], after[2]].join(), `as setas no pegador trocam com a vizinha (${keyed.join(', ')})`);

    // A ordem fica guardada: entrando de novo, volta igual.
    await duda.close();
    duda = await join(`Duda${tag}b`, { ctx: viewerCtx });
    await duda.waitForFunction((n) => document.querySelectorAll('#grid-inner > .tile:not([hidden])').length === n, 3, { timeout: 20000 }).catch(() => {});
    await sleep(1000);
    check((await order()).join() === keyed.join(), `entrando de novo: a mesma ordem (${(await order()).join(', ')})`);

    // A fixada em destaque não se arrasta (o pegador fica sem pontinhos).
    await tile(1).hover();
    await tile(1).locator('.pin-btn').click();
    await sleep(500);
    const pinned = await duda.evaluate(() => { const g = document.querySelector('.tile.is-pinned .tile-grip'); return g && { cursor: getComputedStyle(g).cursor, dots: getComputedStyle(g, '::before').content }; });
    check(pinned && pinned.cursor !== 'move' && pinned.dots === 'none', `a fixada não se arrasta (${JSON.stringify(pinned)})`);
    // Com uma fixada, as outras (miniaturas em coluna do lado) trocam de lugar entre si.
    const thumbs = () => duda.evaluate(() => [...document.querySelectorAll('#grid-inner > .tile:not([hidden]):not(.is-pinned) .tile-name')].map((n) => n.textContent));
    const before = await thumbs();
    const side = await duda.evaluate(() => document.getElementById('grid-inner').className);
    const thumbGrip = duda.locator('#grid-inner > .tile:not([hidden]):not(.is-pinned) .tile-grip');
    const thumbTile = duda.locator('#grid-inner > .tile:not([hidden]):not(.is-pinned)');
    const tg = await center(thumbGrip.nth(0));
    const second = await thumbTile.nth(1).boundingBox();
    await duda.mouse.move(tg.x, tg.y);
    await duda.mouse.down();
    await duda.mouse.move(second.x + second.width / 2, second.y + second.height * 0.85, { steps: 14 });
    await sleep(300);
    await duda.mouse.up();
    await sleep(500);
    check((await thumbs()).join() === [before[1], before[0]].join(), `com uma fixada (${side}): as miniaturas trocam de lugar (${(await thumbs()).join(', ')})`);
    check(!errors.length, `sem erros (${errors.join(' | ')})`);
  } finally {
    await browser.close();
  }
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

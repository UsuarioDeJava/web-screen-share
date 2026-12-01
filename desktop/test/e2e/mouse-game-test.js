// Modo Jogo de ponta a ponta no navegador: a Ana transmite e libera o mouse "como o app
// novo" (features: mrel); o Bruno escolhe Jogo, clica (prende o mouse), mexe e clica.
// O que chega na Ana (control:input) tem que ser o total andado, sem posição.
const E2E = __dirname;
const { chromium } = require(`${E2E}/playwright.cjs`);
const fakeCapture = require(`${E2E}/fake-capture.js`);
const SHOTS = process.env.SHOTS || '/tmp';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const grabSockets = () => {
  window.__sockets = [];
  let real;
  Object.defineProperty(window, 'io', { configurable: true,
    get: () => real && ((...a) => { const s = real(...a); window.__sockets.push(s); return s; }),
    set: (v) => { real = v; } });
};
async function join(ctx, nick) {
  const page = await ctx.newPage();
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', nick);
  await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  return page;
}

(async () => {
  const errors = [];
  const browser = await chromium.launch({ headless: false, args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const anaCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await anaCtx.addInitScript(fakeCapture); await anaCtx.addInitScript(grabSockets);
  const ana = await join(anaCtx, 'Ana');
  ana.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  const brunoCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await brunoCtx.addInitScript(grabSockets);
  const bruno = await join(brunoCtx, 'Bruno');
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await ana.click('#btn-share');
  await ana.waitForSelector('.tile-self', { timeout: 10000 });
  await bruno.waitForFunction(() => [...document.querySelectorAll('.tile')].some((t) => t.querySelector('.tile-name')?.textContent.includes('Ana') && t.querySelector('video')?.videoWidth > 0), null, { timeout: 20000 });
  const brunoId = await bruno.evaluate(() => window.__sockets[0].id);
  await ana.evaluate(() => { window.__inputs = []; window.__sockets[0].on('control:input', (m) => window.__inputs.push(m)); });
  const res = await ana.evaluate((to) => new Promise((r) => window.__sockets[0].emit('control:grant',
    { stream: window.__sockets[0].id, to, devices: { mouse: true, keyboard: true }, features: ['mrel'] }, r)), brunoId);
  check(res && res.ok, `a Ana libera mouse e teclado (${JSON.stringify(res && (res.error || res.ok))})`);
  const tile = '.tile:not(.tile-self)';
  await bruno.hover(`${tile} .tile-media`);
  await bruno.waitForSelector(`${tile} .control-btn:not([hidden])`, { timeout: 5000 });
  await bruno.click(`${tile} .control-btn`);
  await bruno.hover(`${tile} .tile-media`);
  check(await bruno.isVisible(`${tile} .mouse-btn`), 'controlando: aparece o botão do mouse');
  await bruno.click(`${tile} .mouse-btn`);
  check(await bruno.isVisible(`${tile} .mouse-pop`), 'abre as opções do mouse');
  await bruno.click(`${tile} .mouse-pop [data-mode="game"]`);
  const popInfo = await bruno.evaluate((t) => { const p = document.querySelector(`${t} .mouse-pop`);
    return { game: p.querySelector('[data-mode="game"]').getAttribute('aria-pressed'), sens: !p.querySelector('.mouse-sens').hidden }; }, tile);
  check(popInfo.game === 'true' && popInfo.sens, `Jogo marcado, com a sensibilidade (${JSON.stringify(popInfo)})`);
  await bruno.locator(`${tile} .mouse-pop`).screenshot({ path: `${SHOTS}/mouse-pop.png` });
  await bruno.evaluate(() => localStorage.setItem('wss.mouseSens', '2'));
  // Sensibilidade 2× (pelo controle deslizante).
  await bruno.evaluate((t) => { const r = document.querySelector(`${t} .mouse-pop input`); r.value = '2'; r.dispatchEvent(new Event('input')); }, tile);
  // O primeiro clique só prende.
  const box = await bruno.locator(`${tile} .tile-media`).boundingBox();
  await bruno.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await bruno.mouse.down(); await bruno.mouse.up();
  await sleep(400);
  const lockedNow = await bruno.evaluate(() => Boolean(document.pointerLockElement));
  check(lockedNow, 'o clique prende o mouse na transmissão');
  check(await bruno.evaluate((t) => document.querySelector(`${t} .mouse-pop`).hidden, tile), 'as opções fecham');
  const before = await ana.evaluate(() => window.__inputs.length);
  check(!(await ana.evaluate(() => window.__inputs.some((m) => m.kind === 'button'))), 'o clique que prende não vai pra lá');
  // Movimento: o Playwright move o mouse do sistema; preso, chega como movementX/Y.
  for (let i = 1; i <= 10; i++) { await bruno.mouse.move(box.x + box.width / 2 + i * 5, box.y + box.height / 2 + i * 2); await sleep(20); }
  await bruno.mouse.down(); await bruno.mouse.up();
  await sleep(600);
  const got = await ana.evaluate((n) => window.__inputs.slice(n), before);
  const rels = got.filter((m) => m.kind === 'mrel');
  const buttons = got.filter((m) => m.kind === 'button');
  console.log('chegou:', JSON.stringify(got.slice(-6)));
  check(rels.length > 0 && rels.every((m) => Number.isInteger(m.rx) && Number.isInteger(m.ry)), `chegam totais do movimento (${rels.length})`);
  const last = rels.at(-1) || {};
  check(last.rx > 0 && last.ry > 0, `andou pra direita e pra baixo (${last.rx}, ${last.ry})`);
  check(!got.some((m) => m.kind === 'move'), 'preso: nenhuma posição absoluta');
  check(buttons.length === 2 && buttons.every((b) => b.x === undefined), `clique preso vai sem posição (${JSON.stringify(buttons)})`);
  await bruno.screenshot({ path: `${SHOTS}/mouse-locked.png` });
  // Esc solta.
  await bruno.keyboard.press('Escape'); await sleep(400);
  check(!(await bruno.evaluate(() => Boolean(document.pointerLockElement))), 'Esc solta o mouse');
  // Apontar de novo: volta a mandar posição.
  await bruno.hover(`${tile} .tile-media`);
  await bruno.click(`${tile} .mouse-btn`);
  await bruno.click(`${tile} .mouse-pop [data-mode="point"]`);
  const n2 = await ana.evaluate(() => window.__inputs.length);
  await bruno.mouse.move(box.x + 200, box.y + 200); await bruno.mouse.move(box.x + 260, box.y + 230); await sleep(400);
  const after = await ana.evaluate((n) => window.__inputs.slice(n), n2);
  check(after.some((m) => m.kind === 'move' && m.x >= 0 && m.x <= 1), 'Apontar: volta a mandar a posição');
  check(await bruno.evaluate(() => localStorage.getItem('wss.mouseMode')) === 'point', 'o modo fica lembrado');
  // App antigo (sem features): nada de botão do mouse.
  await ana.evaluate(() => window.__sockets[0].emit('control:revoke', { to: window.__brunoId }));
  await ana.evaluate((to) => new Promise((r) => window.__sockets[0].emit('control:grant',
    { stream: window.__sockets[0].id, to, devices: { mouse: true } }, r)), brunoId);
  await sleep(500);
  await bruno.hover(`${tile} .tile-media`);
  await bruno.click(`${tile} .control-btn`).catch(() => {});
  await sleep(300);
  check(!(await bruno.isVisible(`${tile} .mouse-btn`)), 'quem transmite com app antigo: sem modo Jogo');
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

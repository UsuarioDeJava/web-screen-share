// Mouse por movimento de ponta a ponta no navegador: a Ana e o Caio transmitem e liberam o
// mouse "como o app novo" (features: mrel). O Bruno escolhe, no botão de cada transmissão,
// coordenada ou movimento; na da Ana, por movimento, clica (prende o mouse), mexe e clica.
// O que chega na Ana (control:input) tem que ser o total andado, sem posição. A escolha é
// de cada transmissão: a do Caio continua por coordenada.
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
  const streamer = async (nick) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(fakeCapture); await ctx.addInitScript(grabSockets);
    const page = await join(ctx, nick);
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    return page;
  };
  const ana = await streamer('Ana');
  const caio = await streamer('Caio');
  const brunoCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await brunoCtx.addInitScript(grabSockets);
  const bruno = await join(brunoCtx, 'Bruno');
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  for (const page of [ana, caio]) {
    await page.click('#btn-share');
    await page.waitForSelector('.tile-self', { timeout: 10000 });
  }
  for (const nick of ['Ana', 'Caio']) {
    await bruno.waitForFunction((n) => [...document.querySelectorAll('.tile')].some((t) => t.querySelector('.tile-name')?.textContent.includes(n) && t.querySelector('video')?.videoWidth > 0), nick, { timeout: 20000 });
  }
  const brunoId = await bruno.evaluate(() => window.__sockets[0].id);
  await ana.evaluate(() => { window.__inputs = []; window.__sockets[0].on('control:input', (m) => window.__inputs.push(m)); });
  const grant = (page, features) => page.evaluate(({ to, features }) => new Promise((r) => window.__sockets[0].emit('control:grant',
    { stream: window.__sockets[0].id, to, devices: { mouse: true, keyboard: true }, ...(features ? { features } : {}) }, r)), { to: brunoId, features });
  const res = await grant(ana, ['mrel']);
  check(res && res.ok, `a Ana libera mouse e teclado (${JSON.stringify(res && (res.error || res.ok))})`);
  check((await grant(caio, ['mrel']))?.ok, 'o Caio também libera');
  const tileOf = (nick) => bruno.locator('.tile:not(.tile-self)', { has: bruno.locator('.tile-name', { hasText: nick }) });
  const tile = tileOf('Ana'), caioTile = tileOf('Caio');
  const mouseInfo = (t) => t.evaluate((node) => { const b = node.querySelector('.mouse-btn'), sens = node.querySelector('.sens-btn');
    return { shown: !b.hidden, moving: b.classList.contains('active'), label: b.getAttribute('aria-label'), tip: b.dataset.tip, title: b.hasAttribute('title'), sens: !sens.hidden }; });
  await tile.locator('.tile-media').hover();
  await tile.locator('.control-btn:not([hidden])').waitFor({ timeout: 5000 });
  let info = await mouseInfo(tile);
  check(info.shown && !info.moving && info.label === 'Mouse automático' && info.tip === info.label && !info.title && !info.sens,
    `liberado: o botão do mouse aparece junto do controle, no automático (${JSON.stringify(info)})`);
  await tile.locator('.control-btn').click();
  await tile.locator('.tile-media').hover();
  // O botão percorre automático, coordenada e movimento.
  await tile.locator('.mouse-btn').click();
  info = await mouseInfo(tile);
  check(!info.moving && info.label === 'Mouse por coordenada' && !info.sens, `um clique: por coordenada (${JSON.stringify(info)})`);
  await tile.locator('.mouse-btn').click();
  info = await mouseInfo(tile);
  check(info.moving && info.label === 'Mouse por movimento' && info.sens, `outro: por movimento, com a sensibilidade (${JSON.stringify(info)})`);
  check(await tile.evaluate((n) => n.classList.contains('mouse-game') && getComputedStyle(n.querySelector('.tile-media'), '::after').content.includes('clique para prender')), 'o aviso em cima do vídeo diz para clicar');
  const caioInfo = await mouseInfo(caioTile);
  check(caioInfo.shown && !caioInfo.moving && !caioInfo.sens && caioInfo.label === 'Mouse automático', `a transmissão do Caio continua no automático (${JSON.stringify(caioInfo)})`);
  await tile.locator('.sens-btn').click();
  check(await tile.locator('.mouse-pop').isVisible(), 'o botão da sensibilidade abre o controle deslizante');
  await bruno.screenshot({ path: `${SHOTS}/mouse-buttons.png` });
  // Sensibilidade 2× (pelo controle deslizante).
  await tile.evaluate((n) => { const r = n.querySelector('.mouse-pop input'); r.value = '2'; r.dispatchEvent(new Event('input')); });
  check((await tile.locator('.mouse-pop output').textContent()) === '2.00×', 'a sensibilidade aparece ao lado');
  // O primeiro clique só prende.
  const box = await tile.locator('.tile-media').boundingBox();
  await bruno.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await bruno.mouse.down(); await bruno.mouse.up();
  await sleep(400);
  const lockedNow = await bruno.evaluate(() => Boolean(document.pointerLockElement));
  check(lockedNow, 'o clique prende o mouse na transmissão');
  check(await tile.evaluate((n) => n.querySelector('.mouse-pop').hidden), 'a sensibilidade fecha');
  const before = await ana.evaluate(() => window.__inputs.length);
  check(!(await ana.evaluate(() => window.__inputs.some((m) => m.kind === 'button'))), 'o clique que prende não vai para lá');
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
  check(last.rx >= 90 && last.ry >= 36, `andou para a direita e para baixo, com a sensibilidade 2× (${last.rx}, ${last.ry})`);
  check(!got.some((m) => m.kind === 'move'), 'preso: nenhuma posição absoluta');
  check(buttons.length === 2 && buttons.every((b) => b.x === undefined), `clique preso vai sem posição (${JSON.stringify(buttons)})`);
  await bruno.screenshot({ path: `${SHOTS}/mouse-locked.png` });
  // Esc solta.
  await bruno.keyboard.press('Escape'); await sleep(400);
  check(!(await bruno.evaluate(() => Boolean(document.pointerLockElement))), 'Esc solta o mouse');
  // Por coordenada de novo: volta a mandar posição.
  await tile.locator('.tile-media').hover();
  await tile.locator('.mouse-btn').click();
  info = await mouseInfo(tile);
  check(!info.moving && !info.sens && info.label === 'Mouse automático', 'outro clique: automático, por coordenada');
  const n2 = await ana.evaluate(() => window.__inputs.length);
  await bruno.mouse.move(box.x + 200, box.y + 200); await bruno.mouse.move(box.x + 260, box.y + 230); await sleep(400);
  const after = await ana.evaluate((n) => window.__inputs.slice(n), n2);
  check(after.some((m) => m.kind === 'move' && m.x >= 0 && m.x <= 1), 'por coordenada: volta a mandar a posição');
  // Lembrado por transmissão.
  await tile.locator('.mouse-btn').click();
  const saved = await bruno.evaluate(() => JSON.parse(localStorage.getItem('wss.mouseModes') || '{}'));
  check(saved['web:Ana']?.mode === 'point' && saved['web:Ana']?.sens === 2 && !saved['web:Caio'], `fica guardado só para a transmissão da Ana (${JSON.stringify(saved)})`);
  // App antigo (sem features): nada de botão do mouse.
  await ana.evaluate((to) => window.__sockets[0].emit('control:revoke', { to }), brunoId);
  await sleep(300);
  await grant(ana, null);
  await sleep(500);
  await tile.locator('.tile-media').hover();
  await tile.locator('.control-btn').click().catch(() => {});
  await sleep(300);
  check(!(await tile.locator('.mouse-btn').isVisible()), 'quem transmite com app antigo: sem o botão do mouse');
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

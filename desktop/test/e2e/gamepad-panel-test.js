// Meu gamepad (Configurações › Aplicativo): sem controle, só um aviso curto (sem o controle
// desenhado, o preset e os detalhes); com um controle (de mentira, pelo getGamepads), tudo
// aparece; desconectou, volta o aviso.
const { chromium } = require('./playwright.cjs');
const { webSettings } = require('./settings-helper.js');
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 });
  // Um controle de mentira: aparece quando a página põe window.__pad.
  await ctx.addInitScript(() => {
    window.__pad = null;
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.__pad], configurable: true });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', `Pad${Date.now() % 1000}`); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  const frame = await webSettings(page, 'settings');
  frame.on?.('pageerror', (e) => errors.push(e.message));
  const panel = frame.locator('#gamepad-config');
  await panel.scrollIntoViewIfNeeded();
  await sleep(600);
  const visible = (sel) => panel.locator(sel).first().isVisible();
  check(await visible('.gamepad-empty') && (await panel.locator('.gamepad-empty strong').textContent()) === 'Nenhum controle conectado', 'sem controle: o aviso curto');
  check(!(await visible('.gamepad-profile-controls')) && !(await visible('.gpad-device')) && !(await visible('.gamepad-diagnostic')) && !(await visible('select')), 'sem controle: nada do controle desenhado, do preset nem dos detalhes');
  const height = await panel.evaluate((n) => n.getBoundingClientRect().height);
  check(height < 120, `o cartão fica pequeno (${Math.round(height)} px)`);
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/gamepad-empty.png` });
  // Conecta.
  await frame.evaluate(() => {
    window.__pad = { index: 0, id: 'Xbox Wireless Controller (STANDARD GAMEPAD)', mapping: 'standard', connected: true, timestamp: performance.now(),
      axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
  });
  await sleep(800);
  check(!(await visible('.gamepad-empty')) && await visible('.gamepad-profile-controls') && await visible('.gpad-device'), 'com controle: aparece o controle desenhado e o preset');
  check((await panel.locator('.gpad-device').textContent()).startsWith('Xbox Wireless Controller'), 'com o nome do controle');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/gamepad-on.png` });
  // Desconecta.
  await frame.evaluate(() => { window.__pad = null; });
  await sleep(800);
  check(await visible('.gamepad-empty') && !(await visible('.gpad-device')), 'desconectou: volta o aviso');
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

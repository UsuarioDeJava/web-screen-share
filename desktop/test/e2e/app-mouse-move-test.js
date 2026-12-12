// Mouse por movimento com quem controla dentro do app: a janela do app tem que deixar a
// sala prender o mouse (a permissão pointerLock). A Ana transmite pelo navegador e libera
// o mouse; o Bruno, no app, troca para movimento, clica no vídeo (prende), mexe e solta
// com Esc. O que chega na Ana tem que ser o total andado, sem posição.
const E2E = __dirname;
const { _electron: electron, chromium } = require(`${E2E}/playwright.cjs`);
const fakeCapture = require(`${E2E}/fake-capture.js`);
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = process.env.WSS_E2E_OUT || '/tmp/wss-e2e';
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

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(fakeCapture); await ctx.addInitScript(grabSockets);
  const ana = await ctx.newPage();
  ana.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  await ana.goto('http://localhost:3002/');
  await ana.fill('#nick', 'Ana'); await ana.click('#login-btn');
  await ana.waitForSelector('#app:not([hidden])');
  await ana.evaluate(() => {
    window.__inputs = []; window.__people = {};
    window.__sockets[0].on('control:input', (m) => window.__inputs.push(m));
    window.__sockets[0].on('user:joined', (u) => { if (u && u.name) window.__people[u.name] = u.id; });
  });
  await ana.click('#btn-share');
  await ana.waitForSelector('.tile-self', { timeout: 10000 });

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-mouse-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Bruno'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  check(await win.evaluate(() => window.wssDesktop?.pointerLock === true), 'o app avisa a sala que pode prender o mouse');
  await win.waitForFunction(() => [...document.querySelectorAll('.tile')].some((t) => t.querySelector('.tile-name')?.textContent.includes('Ana') && t.querySelector('video')?.videoWidth > 0), null, { timeout: 20000 });
  const brunoId = await ana.evaluate(() => window.__people.Bruno);
  const res = await ana.evaluate((to) => new Promise((r) => window.__sockets[0].emit('control:grant',
    { stream: window.__sockets[0].id, to, devices: { mouse: true, keyboard: true }, features: ['mrel'] }, r)), brunoId);
  check(res && res.ok, `a Ana libera mouse e teclado (${JSON.stringify(res && (res.error || res.ok))})`);

  const tile = win.locator('.tile:not(.tile-self)', { has: win.locator('.tile-name', { hasText: 'Ana' }) });
  await tile.locator('.tile-media').hover();
  await tile.locator('.control-btn:not([hidden])').waitFor({ timeout: 5000 });
  await tile.locator('.control-btn').click();
  await tile.locator('.tile-media').hover();
  await tile.locator('.mouse-btn').click(); // automático → coordenada
  await tile.locator('.mouse-btn').click(); // → movimento
  check(await tile.evaluate((n) => n.querySelector('.mouse-btn').getAttribute('aria-label')) === 'Mouse por movimento', 'por movimento');
  const box = await tile.locator('.tile-media').boundingBox();
  await win.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await win.mouse.down(); await win.mouse.up();
  await sleep(500);
  check(await win.evaluate(() => Boolean(document.pointerLockElement)), 'no app, o clique prende o mouse na transmissão');
  const toast = await win.evaluate(() => [...document.querySelectorAll('#notices .notice-text')].map((t) => t.textContent).join(' | '));
  check(!/Não foi possível|Atualize/.test(toast), `sem aviso de falha (${toast})`);
  const before = await ana.evaluate(() => window.__inputs.length);
  for (let i = 1; i <= 10; i++) { await win.mouse.move(box.x + box.width / 2 + i * 6, box.y + box.height / 2 + i * 3); await sleep(20); }
  await sleep(600);
  const got = await ana.evaluate((n) => window.__inputs.slice(n), before);
  const rels = got.filter((m) => m.kind === 'mrel');
  check(rels.length > 0 && rels.at(-1).rx > 0 && rels.at(-1).ry > 0, `chega o movimento (${JSON.stringify(rels.at(-1))})`);
  check(!got.some((m) => m.kind === 'move'), 'preso: nenhuma posição absoluta');
  await win.screenshot({ path: path.join(OUT, 'app-mouse-locked.png') });
  await win.keyboard.press('Escape'); await sleep(500);
  check(!(await win.evaluate(() => Boolean(document.pointerLockElement))), 'Esc solta o mouse, mesmo com o teclado indo para lá');

  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await app.close();
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// Marcações em cima do jogo e o monitor das marcações do OBS.
// 1. Com o monitor do OBS em "Desligado", a captura nativa de jogo abre a camada de marcações
//    mesmo assim (no monitor do jogo) e o mouse do Bruno chega nela.
// 2. O monitor do OBS guardado com outro id (o Windows renumera as telas entre aberturas) é
//    achado pelo nome e pelo lugar, e a configuração fica com o id novo.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(userData, login = true) {
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', WSS_FORCE_OVERLAY: '1', WSS_FAKE_WINDOW_AUDIO: '1',
      WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste' } });
  const win = await app.firstWindow();
  await win.waitForSelector('#login-form', { timeout: 20000 });
  if (!login) { await win.waitForTimeout(1500); return { app, win }; }
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await win.waitForTimeout(1200);
  return { app, win };
}

(async () => {
  // A "janela do jogo" (um Chromium com janela, no mesmo Xvfb).
  const other = await chromium.launch({ headless: false, args: ['--no-proxy-server'] });
  await (await other.newPage()).setContent('<title>Jogo de teste</title><body style="background:#36a">jogo</body>');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-go-'));
  const configFile = path.join(userData, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify({ server: 'http://localhost:3002', desktop: {}, obsDisplay: 'off' }));
  let { app, win } = await launch(userData);
  check((await win.evaluate(() => window.wssDesktop.displays())).obsDisplay === 'off', 'monitor do OBS: Desligado');

  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const bruno = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const errors = [];
  bruno.on('pageerror', (e) => errors.push(e.message)); win.on('pageerror', (e) => errors.push(e.message));
  await bruno.goto('http://localhost:3002/'); await bruno.fill('#nick', 'Bruno'); await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');

  // A Ana transmite o jogo pela captura nativa.
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.group[data-kind="game"] .source', { timeout: 20000 });
  await picker.locator('.group[data-kind="game"] .source', { hasText: 'Jogo de teste' }).click();
  await picker.click('#share');
  await bruno.waitForFunction(() => [...document.querySelectorAll('.tile')].some((t) => t.dataset.route === 'relay' && t.querySelector('video')?.videoWidth > 0), null, { timeout: 30000 });
  await sleep(1500);
  const overlay = app.windows().find((w) => /overlay\.html/.test(w.url()));
  check(Boolean(overlay), 'jogo com o monitor do OBS desligado: a camada de marcações abre');
  const box = await bruno.locator('.tile[data-route="relay"] video').first().boundingBox();
  await bruno.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5); await sleep(300);
  for (let i = 0; i < 12; i++) { await bruno.mouse.move(box.x + box.width * (0.4 + i * 0.02), box.y + box.height * 0.5); await sleep(60); }
  await sleep(600);
  const cursors = overlay ? await overlay.evaluate(() => document.querySelectorAll('.cursor').length) : 0;
  check(cursors === 1, `o mouse do Bruno aparece em cima do jogo (${cursors})`);
  check(JSON.parse(fs.readFileSync(configFile, 'utf8')).obsDisplay === 'off', 'o monitor do OBS continua Desligado');
  await win.click('#btn-share').catch(() => {});
  await app.close();

  // O id guardado mudou (o Windows renumerou as telas): o mesmo monitor pelo nome e pelo lugar.
  const probe = await launch(userData, false);
  const primary = await probe.app.evaluate(({ screen }) => { const d = screen.getPrimaryDisplay(); return { id: String(d.id), label: d.label || '', bounds: d.bounds }; });
  await probe.app.close();
  fs.writeFileSync(configFile, JSON.stringify({ server: 'http://localhost:3002', desktop: {}, obsDisplay: { id: '987654321', label: primary.label, bounds: primary.bounds, scaleFactor: 1 } }));
  ({ app, win } = await launch(userData, false));
  const info = await win.evaluate(() => window.wssDesktop.displays());
  check(info.obsDisplay === primary.id, `monitor do OBS renumerado: achado de novo (${info.obsDisplay})`);
  const saved = JSON.parse(fs.readFileSync(configFile, 'utf8')).obsDisplay;
  check(saved && saved.id === primary.id, `a configuração guarda o id novo (${JSON.stringify(saved)})`);
  const result = await win.evaluate((id) => window.wssDesktop.setObsDisplay(id), primary.id);
  const chosen = JSON.parse(fs.readFileSync(configFile, 'utf8')).obsDisplay;
  check(!result.error && chosen.id === primary.id && Boolean(chosen.bounds), 'escolher o monitor guarda nome e lugar');
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await app.close();
  await browser.close();
  await other.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

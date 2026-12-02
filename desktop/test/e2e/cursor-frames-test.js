// O ponteiro de quem assiste com a moldura do perfil: na sala de quem transmite e na camada de
// marcações do app (captura nativa). Coroa, depois a personalizada (WSS_FRAME_PNG).
const { _electron: electron, chromium } = require('./playwright.cjs');
const { webSettings } = require('./settings-helper');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
const FRAME = process.env.WSS_FRAME_PNG;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-cf-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', WSS_FORCE_OVERLAY: '1', WSS_FAKE_WINDOW_AUDIO: '1',
      WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste' } });
  const win = await app.firstWindow();
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await win.waitForTimeout(1200);
  const browser = await chromium.launch();
  const bruno = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const errors = [];
  bruno.on('pageerror', (e) => errors.push(e.message)); win.on('pageerror', (e) => errors.push(e.message));
  await bruno.goto('http://localhost:3002/'); await bruno.fill('#nick', 'Bruno'); await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');
  const s = await webSettings(bruno, 'profile');
  await s.click('#photo-frames [data-value="crown"]'); await sleep(500);
  await bruno.evaluate(() => window.WssSettings.close()); await sleep(400);

  // A Ana transmite a tela pela captura nativa (a camada de marcações abre).
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.group[data-kind="screen"] .source', { timeout: 20000 });
  await picker.locator('.group[data-kind="screen"] .source').first().click();
  await picker.click('#share');
  await bruno.waitForFunction(() => [...document.querySelectorAll('.tile')].some((t) => t.dataset.route === 'relay' && t.querySelector('video')?.videoWidth > 0), null, { timeout: 25000 });
  // O Bruno clica na transmissão (fica ativa) e passa o mouse.
  const move = async () => {
    const box = await bruno.locator('.tile[data-route="relay"] video').first().boundingBox();
    await bruno.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.5); await sleep(300);
    for (let i = 0; i < 12; i++) { await bruno.mouse.move(box.x + box.width * (0.3 + i * 0.02), box.y + box.height * 0.5); await sleep(60); }
    await sleep(500);
  };
  await move();
  const overlay = app.windows().find((w) => /overlay\.html/.test(w.url()));
  check(Boolean(overlay), 'a camada de marcações abriu');
  const read = async () => ({
    overlay: overlay ? await overlay.evaluate(() => [...document.querySelectorAll('.cursor .cursor-badge')].map((b) => ({ frame: b.dataset.photoFrame, img: Boolean(b.style.getPropertyValue('--frame-img')), pos: getComputedStyle(b).position }))) : [],
    room: await win.evaluate(() => [...document.querySelectorAll('.tile .mouse-cursor:not(.my-badge) .cursor-badge')].map((b) => ({ frame: b.dataset.photoFrame, img: Boolean(b.style.getPropertyValue('--frame-img')) }))),
  });
  let got = await read();
  check(got.overlay.length === 1 && got.overlay[0].frame === 'crown' && got.overlay[0].pos === 'absolute', `captura nativa: o mouse do Bruno chega na camada da Ana, com a coroa ${JSON.stringify(got.overlay)}`);
  check(got.room.some((b) => b.frame === 'crown'), `e na sala da Ana ${JSON.stringify(got.room)}`);
  if (FRAME) {
    const s2 = await webSettings(bruno, 'profile');
    await s2.click('#photo-frames [data-value="custom"]');
    await s2.setInputFiles('#frame-file', FRAME); await sleep(1500);
    await bruno.evaluate(() => window.WssSettings.close()); await sleep(400);
    await move();
    got = await read();
    check(got.overlay.length === 1 && got.overlay[0].frame === 'custom' && got.overlay[0].img, `a moldura personalizada também, na camada ${JSON.stringify(got.overlay)}`);
    check(got.room.some((b) => b.frame === 'custom' && b.img), `e na sala ${JSON.stringify(got.room)}`);
  } else console.log('(sem WSS_FRAME_PNG: pulei a moldura personalizada)');
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close(); await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

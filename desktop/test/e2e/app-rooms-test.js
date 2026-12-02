// Salas com o app: a Ana transmite pela captura nativa (vai pelo servidor de mídia) e troca
// de sala; a transmissão vai junto, sem parar, e a prévia dela (do próprio PC) continua.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
const SHOTS = process.env.SHOTS || '/tmp';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function browserUser(browser, nick) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(`${nick}: ${e.message}`));
  await page.goto('http://localhost:3002/');
  await page.evaluate(() => localStorage.removeItem('wss-room'));
  await page.fill('#nick', nick);
  await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  return page;
}
const relayTile = (page, ms = 25000) => page.waitForFunction(() => {
  const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay' && x.querySelector('.tile-name')?.textContent.includes('Ana') && !x.hidden);
  const v = t && t.querySelector('video');
  return v && v.readyState >= 2 && v.currentTime > 0.3 && v.videoWidth > 0;
}, null, { timeout: ms }).then(() => true, () => false);
const noTile = (page) => page.waitForFunction(() => ![...document.querySelectorAll('.tile')].some((x) => x.dataset.route === 'relay' && x.querySelector('.tile-name')?.textContent.includes('Ana')), null, { timeout: 8000 }).then(() => true, () => false);
const goRoom = (page, name) => page.evaluate((n) => [...document.querySelectorAll('#rooms .room-head')].find((h) => h.textContent.includes(n))?.click(), name);
const roomTitle = (page) => page.evaluate(() => document.getElementById('room-title').textContent);

(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const bruno = await browserUser(browser, 'Bruno');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-approoms-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: { captureQuality: '720p30' } }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', WSS_FORCE_OVERLAY: '1', WSS_FAKE_WINDOW_AUDIO: '1',
      WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste' } });
  const win = await app.firstWindow();
  const appErrors = [];
  win.on('pageerror', (e) => appErrors.push(`app: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.evaluate(() => localStorage.removeItem('wss-room'));
  await win.fill('#nick', 'Ana');
  await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.waitForTimeout(1500);
  // Tela inteira pela captura nativa.
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.group[data-kind="screen"] .source', { timeout: 20000 });
  await picker.locator('.group[data-kind="screen"] .source').first().click();
  await picker.click('#share');
  check(await relayTile(bruno), 'o Bruno (na Geral) vê a captura nativa da Ana');

  // A Ana cria uma temporária: a transmissão vai junto.
  await win.evaluate(() => {
    document.getElementById('btn-room-new').click();
    document.getElementById('room-new-name').value = 'Só nós';
    document.getElementById('room-new').requestSubmit();
  });
  await win.waitForFunction(() => document.getElementById('room-title').textContent === 'Só nós', null, { timeout: 8000 }).catch(() => {});
  check(await roomTitle(win) === 'Só nós', 'a Ana foi pra sala nova');
  check(await noTile(bruno), 'a transmissão saiu da Geral');
  const liveThere = await bruno.waitForFunction(() => [...document.querySelectorAll('#rooms .room')].some((r) => r.textContent.includes('Só nós') && r.querySelector('.room-live')?.textContent === '1'), null, { timeout: 8000 }).then(() => true, () => false);
  check(liveThere, 'a lista do Bruno mostra a sala nova com 1 ao vivo');
  const preview = await win.waitForFunction(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const v = tile && tile.querySelector('video');
    return tile && tile.dataset.obsRoute === 'captura' && v && v.readyState >= 2 && v.videoWidth > 0;
  }, null, { timeout: 10000 }).then(() => true, () => false);
  check(preview, 'a prévia da Ana (direto da tela) continua depois de trocar de sala');
  const t0 = await win.evaluate(() => [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay')?.querySelector('video')?.currentTime || 0);
  await sleep(1200);
  const t1 = await win.evaluate(() => [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay')?.querySelector('video')?.currentTime || 0);
  check(t1 - t0 > 0.8, `e a imagem anda (${(t1 - t0).toFixed(2)} s)`);
  const sharing = await win.evaluate(() => document.getElementById('btn-share').textContent);
  check(!/Compartilhar/.test(sharing), `continua transmitindo (${sharing.trim()})`);

  // O Cid entra na sala nova e assiste.
  const cid = await browserUser(browser, 'Cid');
  await goRoom(cid, 'Só nós');
  await cid.waitForFunction(() => document.getElementById('room-title').textContent === 'Só nós', null, { timeout: 8000 }).catch(() => {});
  check(await relayTile(cid), 'o Cid entrou na sala da Ana e assiste a captura nativa');
  await win.screenshot({ path: `${SHOTS}/app-rooms.png` });

  // A Ana volta pra Geral: o Bruno vê de novo, o Cid não.
  await goRoom(win, 'Geral');
  await win.waitForFunction(() => document.getElementById('room-title').textContent === 'Geral', null, { timeout: 8000 }).catch(() => {});
  check(await relayTile(bruno), 'a Ana voltou pra Geral: o Bruno vê de novo');
  check(await noTile(cid), 'e o Cid (que ficou) não vê mais');
  const empty = await bruno.waitForFunction(() => ![...document.querySelectorAll('#rooms .room')].some((r) => r.textContent.includes('Só nós') && r.querySelector('.room-live')), null, { timeout: 8000 }).then(() => true, () => false);
  check(empty, 'a sala do Cid ficou sem transmissão na lista');
  const errors = [...appErrors, ...bruno.errors, ...cid.errors];
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await app.close();
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

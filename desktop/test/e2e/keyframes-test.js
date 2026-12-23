// Quadro-chave só quando alguém precisa (captura nativa): sem ninguém entrando, a transmissão fica
// muitos segundos sem um (o servidor de mídia pede de 2 em 2 s e o app ignora), e quem entra recebe
// a imagem logo. E o Salvar diagnóstico do menu do quadro, que mede e baixa o arquivo.
// Precisa do obs-env.sh. O vídeo de teste tem quadros-chave dele: conta só os que o app pediu.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://localhost:3002';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Um vídeo com um quadro-chave só, no começo: os outros vêm de pedido (o worker de mentira volta ao começo).
function onlyFirstKey(source, target) {
  const bytes = fs.readFileSync(source), marks = [];
  for (let i = 0; i + 4 < bytes.length; i += 1) if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) { marks.push(i > 0 && bytes[i - 1] === 0 ? i - 1 : i); i += 2; }
  const type = (at) => bytes[at + (bytes[at + 2] === 1 ? 3 : 4)] & 31;
  let keys = 0, end = bytes.length;
  for (const at of marks) if (type(at) === 9) { const next = marks.filter((m) => m > at).slice(0, 5).find((m) => [1, 5].includes(type(m))); if (next && type(next) === 5) { keys += 1; if (keys === 2) { end = at; break; } } }
  fs.writeFileSync(target, bytes.subarray(0, end));
  return keys;
}

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-keys-'));
  const video = path.join(dir, 'um.h264');
  onlyFirstKey(path.join(__dirname, 'game/test.h264'), video);
  const log = path.join(dir, 'worker.log');
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const join = async (nick) => {
    const page = await (await browser.newContext({ viewport: { width: 1300, height: 800 } })).newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.addInitScript(() => { const old = RTCPeerConnection.prototype.setRemoteDescription; RTCPeerConnection.prototype.setRemoteDescription = function (d) { window.pc = this; window.answered ||= performance.now(); return old.call(this, d); }; });
    await page.goto(BASE); await page.fill('#nick', nick); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])');
    return page;
  };
  const shown = (page) => page.waitForFunction(() => { const v = document.querySelector('.tile video'); return v && v.videoWidth > 0 && v.currentTime > 0 && performance.now() - window.answered; }, null, { timeout: 20000, polling: 30 }).then((h) => h.jsonValue());
  const asked = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).length : 0);
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ server: BASE, desktop: { captureQuality: '720p60' } }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: dir, WSS_SERVER: BASE, WSS_FORCE_OVERLAY: '1', WSS_FAKE_WINDOW_AUDIO: '1', WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: video, WSS_FAKE_GAME_KEYS: log, WSS_FAKE_GAMES: 'Jogo de teste' } });
  try {
    const win = await app.firstWindow();
    await win.waitForSelector('#login-form', { timeout: 20000 }); await win.fill('#nick', 'Ana'); await win.click('#login-btn'); await win.waitForSelector('#app:not([hidden])'); await sleep(800);
    const pending = app.waitForEvent('window'); await win.click('#btn-share'); const picker = await pending;
    await picker.waitForSelector('.group[data-kind="screen"] .source', { timeout: 20000 }); await picker.locator('.group[data-kind="screen"] .source').first().click(); await picker.click('#share');
    const bruno = await join('Bruno');
    await shown(bruno); await sleep(1500);
    const before = asked(); await sleep(8000); const quiet = asked() - before;
    check(quiet <= 1, `8 s sem ninguém entrar: ${quiet} quadro-chave pedido à captura (eram 4)`);
    const cid = await join('Cid'), took = await shown(cid);
    check(took < 1600, `quem entra vê a imagem logo depois de conectar (${Math.round(took)} ms)`);
    check(asked() > before + quiet, 'porque o app pediu um quadro-chave na hora');

    // O diagnóstico, pelo menu do quadro.
    await cid.locator('.tile').first().hover();
    await cid.locator('.tile .more-btn').first().click();
    const pendingFile = cid.waitForEvent('download', { timeout: 45000 });
    await cid.locator('.img-menu-item', { hasText: 'Salvar diagnóstico' }).click();
    await cid.getByText('Medindo por 30 segundos. Deixe a transmissão visível.').first().waitFor({ timeout: 3000 });
    const file = await pendingFile, report = JSON.parse(fs.readFileSync(await file.path(), 'utf8'));
    check(/^wss-diagnostico-.*\.json$/.test(file.suggestedFilename()) && report.summary.seconds > 25 && report.samples.length > 150 && report.frames.length > 300, `o diagnóstico mede e baixa (${file.suggestedFilename()}, ${report.samples.length} amostras, ${report.frames.length} quadros)`);
    check(!/Ana|Bruno|Cid|localhost|127\.0/.test(JSON.stringify(report)), 'sem nomes nem endereços');
    check(!errors.length, `sem erros nas páginas (${errors.join(' ; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await app.close().catch(() => {}); await browser.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK'); process.exit(failures ? 1 : 0);
})();

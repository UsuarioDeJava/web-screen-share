// Log que sobrevive a um travamento: a Ana transmite (captura de jogo de mentira, vai como
// OBS), o Bruno assiste pelo app. O log do Bruno diz o decodificador. O app do Bruno é
// derrubado à força; reaberto, avisa e a exportação leva a sessão anterior.
const { _electron: electron, chromium } = require('./playwright.cjs');
const { stopShare, shareMenu } = require('./share-helper.js');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { appSettings } = require('./settings-helper');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openApp(userData, extraEnv = {}, extraArgs = null) {
  const app = await electron.launch({
    executablePath: `${ROOT}/node_modules/electron/dist/electron`,
    args: ['--no-sandbox', ...(extraArgs || []), ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002',
      WSS_FAKE_WINDOW_AUDIO: '1', WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste', ...extraEnv },
  });
  const win = await app.firstWindow();
  return { app, win };
}
async function login(win, nick) {
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', nick);
  await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
}
const readLog = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'activity-log.json'), 'utf8')); } catch { return null; } };

(async () => {
  const errors = [];
  const other = await chromium.launch({ headless: false, args: ['--no-proxy-server'] });
  const gamePage = await other.newPage();
  await gamePage.setContent('<title>Jogo de teste</title><body style="background:#36a">jogo</body>');

  const anaData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-ana-'));
  const brunoData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-bruno-'));
  const ana = await openApp(anaData);
  ana.win.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  await login(ana.win, 'Ana');
  await ana.win.waitForTimeout(1500);
  const pickerP = ana.app.waitForEvent('window');
  await ana.win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.group[data-kind="game"] .source', { timeout: 20000 });
  await picker.locator('.group[data-kind="game"] .source', { hasText: 'Jogo de teste' }).click();
  await picker.click('#share');

  const FAKE_MEDIA = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  let bruno = await openApp(brunoData, {}, FAKE_MEDIA);
  bruno.win.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await login(bruno.win, 'Bruno');
  const playing = await bruno.win.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'));
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.currentTime > 0.5 && v.videoWidth > 0;
  }, null, { timeout: 25000 }).then(() => true, () => false);
  check(playing, 'o Bruno (no app) assiste a transmissão da Ana');
  let line = null;
  for (let i = 0; i < 20 && !line; i++) {
    await sleep(500);
    line = (readLog(brunoData)?.rows || []).map((r) => r.message).find((m) => /^Transmissão de Ana: /.test(m));
  }
  console.log('linha:', line);
  check(line && /H264 1280x720(, decodificador .+)?\.$/.test(line), 'o log do Bruno (já no disco) diz codec, tamanho e decodificador');
  // Na voz (microfone em uso), o Chromium passa a dizer o decodificador.
  await bruno.win.click('#btn-voice');
  let decoderLine = null;
  for (let i = 0; i < 20 && !decoderLine; i++) {
    await sleep(500);
    decoderLine = (readLog(brunoData)?.rows || []).map((r) => r.message).find((m) => /^Transmissão de Ana: decodificador /.test(m) || /^Transmissão de Ana: H264 1280x720, decodificador /.test(m));
  }
  console.log('na voz:', decoderLine);
  check(Boolean(decoderLine), 'na voz, o log diz o decodificador');
  const startLog = (readLog(brunoData)?.rows || []).map((r) => r.message);
  console.log(startLog.filter((m) => /^Placa de vídeo|^App /.test(m)).join('\n'));
  check(startLog.some((m) => /^Placa de vídeo: .* · decodificação de vídeo /.test(m)), 'e a placa de vídeo no início');

  // Derruba o app do Bruno à força (como um travamento).
  const pid = bruno.app.process().pid;
  process.kill(pid, 'SIGKILL');
  await sleep(1500);
  const saved = readLog(brunoData);
  check(saved && saved.closed === false, 'a sessão derrubada ficou marcada como não fechada');

  bruno = await openApp(brunoData, {}, FAKE_MEDIA);
  bruno.win.on('pageerror', (e) => errors.push(`bruno2: ${e.message}`));
  await bruno.win.waitForSelector('#login-form, #app:not([hidden])', { timeout: 20000 });
  await sleep(4000);
  const second = (readLog(brunoData)?.rows || []).map((r) => r.message);
  check(second.some((m) => /^Da última vez o app não foi fechado normalmente/.test(m)), 'reaberto, o log avisa que da última vez travou');
  // Exportar (o diálogo de salvar responde sozinho).
  const out = path.join(brunoData, 'export.json');
  await bruno.app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, out);
  const panel = await appSettings(bruno.app, bruno.win, 'log');
  await panel.click('#export');
  for (let i = 0; i < 20 && !fs.existsSync(out); i++) await sleep(250);
  let exported = null;
  try { exported = JSON.parse(fs.readFileSync(out, 'utf8')); } catch {}
  check(exported && exported.previous && exported.previous.closed === false
    && exported.previous.rows.some((r) => /^Transmissão de Ana/.test(r.message)), 'a exportação leva a sessão anterior, com a linha do decodificador');
  const hint = await panel.evaluate(() => document.querySelector('#panel-log .hint').textContent);
  console.log('texto:', hint);
  await bruno.app.close();
  const third = readLog(brunoData);
  check(third && third.closed === true, 'fechado normalmente: marcado como fechado');

  await stopShare(ana.win).catch(() => {});
  await ana.app.close();
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await other.close();
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

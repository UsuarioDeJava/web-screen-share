// "Só o som deste programa": transmitindo uma janela pelo app, o som vem do processo
// separado (aqui, com WSS_FAKE_WINDOW_AUDIO=1, um tom de 440 Hz) e chega em quem assiste.
const { _electron: electron, chromium } = require('./playwright.cjs');
const { stopShare, shareMenu } = require('./share-helper.js');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

(async () => {
  const errors = [];
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-wa-'));
  // Uma janela de verdade pra transmitir (um Chromium com janela, no mesmo Xvfb).
  const other = await chromium.launch({ headless: false, args: ['--no-proxy-server'] });
  const otherPage = await other.newPage();
  await otherPage.setContent('<title>Janela de teste</title><body style="background:#2a6">janela</body>');

  const app = await electron.launch({
    // WA_EXE: o app empacotado (pra ver que o processo do som acha tudo dentro do pacote).
    executablePath: process.env.WA_EXE || `${ROOT}/node_modules/electron/dist/electron`,
    args: process.env.WA_EXE ? ['--no-sandbox'] : ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: data, WSS_SERVER: 'http://localhost:3002', WSS_FAKE_WINDOW_AUDIO: '1', WSS_FAKE_AUDIO_BREAKS: '500' },
  });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana');
  await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');

  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const bruno = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await bruno.goto('http://localhost:3002/');
  await bruno.fill('#nick', 'Bruno');
  await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');

  // Seletor: na aba Telas a opção não aparece; na janela, aparece.
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.source', { timeout: 20000 });
  check(await picker.evaluate(() => document.getElementById('window-audio-row').hidden), 'tela inteira: sem a opção "só o som deste programa"');
  const card = picker.locator('.source', { hasText: 'Janela de teste' });
  await card.waitFor({ timeout: 20000 });
  await card.click();
  const row = await picker.evaluate(() => ({ hidden: document.getElementById('window-audio-row').hidden, text: document.getElementById('window-audio-row').textContent.trim().replace(/\s+/g, ' ') }));
  check(!row.hidden && /Só o som deste programa/.test(row.text), `janela: aparece "Só o som deste programa" ${JSON.stringify(row)}`);
  check(await picker.evaluate(() => !document.getElementById('window-audio').checked), 'começa desligada (o jeito de sempre continua o padrão)');
  await picker.check('#window-audio');
  await picker.click('#share');

  // Bruno assiste e mede o som: tom de 440 Hz.
  await bruno.waitForFunction(() => { const v = document.querySelector('.tile video'); return v && v.readyState >= 2 && v.srcObject && v.srcObject.getAudioTracks().length > 0; }, null, { timeout: 25000 }).catch(() => {});
  const sound = await bruno.evaluate(async () => {
    const v = document.querySelector('.tile video');
    if (!v || !v.srcObject || !v.srcObject.getAudioTracks().length) return { tracks: 0 };
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(new MediaStream(v.srcObject.getAudioTracks()));
    const an = ctx.createAnalyser();
    an.fftSize = 8192;
    src.connect(an);
    await new Promise((r) => setTimeout(r, 1500));
    const bins = new Float32Array(an.frequencyBinCount);
    an.getFloatFrequencyData(bins);
    let best = 0;
    for (let i = 1; i < bins.length; i += 1) if (bins[i] > bins[best]) best = i;
    const time = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(time);
    const rms = Math.sqrt(time.reduce((a, x) => a + x * x, 0) / time.length);
    return { tracks: v.srcObject.getAudioTracks().length, peakHz: Math.round((best * ctx.sampleRate) / an.fftSize), rms: Math.round(rms * 1000) / 1000 };
  });
  check(sound.tracks === 1 && Math.abs(sound.peakHz - 440) < 15 && sound.rms > 0.05, `o Bruno ouve o som que veio do programa (o tom de 440 Hz) ${JSON.stringify(sound)}`);
  const utility = async () => require('child_process').execSync('ps -eo args').toString().split('\n').filter((l) => /^\S*electron\S* \S*window-audio-worker\.js/.test(l));
  check((await utility()).length === 1, `o som vem de um processo separado ${JSON.stringify(await utility())}`);

  // Parou de transmitir: o processo do som para junto.
  await stopShare(win);
  await win.waitForTimeout(2000);
  check(!(await utility()).length, `parou de transmitir: o processo do som também para ${JSON.stringify(await utility())}`);

  // De novo, sem a opção: nada de processo de som.
  const pickerP2 = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker2 = await pickerP2;
  await picker2.waitForSelector('.source', { timeout: 20000 });

  await picker2.locator('.source', { hasText: 'Janela de teste' }).click();
  check(await picker2.evaluate(() => document.getElementById('window-audio').checked), 'a escolha fica lembrada');
  await picker2.uncheck('#window-audio');
  await picker2.click('#share');
  await win.waitForTimeout(1500);
  check(!(await utility()).length, 'sem a opção: o som não vem do programa (como sempre)');

  await app.close();
  // A captura de mentira estraga depois de meio segundo, como a do Windows: o app troca por outra.
  const log = JSON.parse(fs.readFileSync(path.join(data, 'activity-log.json'), 'utf8')).rows.map((r) => r.message).filter((m) => /Captura refeita/.test(m));
  check(log.length === 1 && /5 falhas em 10 s\. Captura refeita 1×/.test(log[0]), `o som com buracos: a captura foi refeita uma vez (${JSON.stringify(log)})`);
  await browser.close();
  await other.close();
  check(errors.length === 0, `sem erros nas páginas: ${JSON.stringify(errors.slice(0, 3))}`);
  console.log(failures ? `${failures} falha(s)` : 'Tudo certo');
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});

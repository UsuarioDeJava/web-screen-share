// Captura de jogo, de ponta a ponta no Linux: o worker de mentira (test/helpers/fake-game-worker.cjs)
// manda H.264 de um arquivo; o app publica pelo repasse do OBS com o som da janela (tom de 440 Hz).
// O Bruno assiste. Depois: o gancho "não pega" e o app vai pela captura normal da mesma janela.
const { _electron: electron, chromium } = require('./playwright.cjs');
const { stopShare, shareMenu } = require('./share-helper.js');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

async function openApp(extraEnv) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-game-'));
  const app = await electron.launch({
    executablePath: `${ROOT}/node_modules/electron/dist/electron`,
    args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002',
      WSS_FAKE_WINDOW_AUDIO: '1', WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste', ...extraEnv },
  });
  const win = await app.firstWindow();
  return { app, win, userData };
}

async function pickGame(app, win) {
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.group[data-kind="game"] .source', { timeout: 20000 });
  const sounds = () => picker.evaluate(() => [...document.querySelectorAll('#audio-row span')].filter((s) => !s.hidden).map((s) => s.textContent.trim()).join('|'));
  const layout = await picker.evaluate(() => ({
    tabs: document.querySelectorAll('.tab, [role="tablist"]').length,
    groups: [...document.querySelectorAll('.group')].filter((g) => !g.hidden).map((g) => g.querySelector('h2').textContent),
    games: [...document.querySelectorAll('.group[data-kind="game"] .label span')].map((s) => s.textContent),
    windows: [...document.querySelectorAll('.group[data-kind="window"] .label span')].map((s) => s.textContent),
  }));
  await picker.locator('.group[data-kind="window"] .source', { hasText: 'Janela comum' }).click();
  const soundOff = await sounds();
  const windowAudioOnWindow = await picker.evaluate(() => !document.getElementById('window-audio-row').hidden);
  await picker.locator('.group[data-kind="game"] .source', { hasText: 'Jogo de teste' }).click();
  const soundLabel = await sounds();
  const windowAudioHidden = await picker.evaluate(() => document.getElementById('window-audio-row').hidden);
  await picker.click('#share');
  return { layout, soundLabel, soundOff, windowAudioHidden, windowAudioOnWindow };
}

// "É jogo" / "Não é jogo" no cartão da janela comum: muda de seção e fica lembrado.
async function markRoundTrip(app, win) {
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  const item = (kind) => picker.locator(`.group[data-kind="${kind}"] .item`, { hasText: 'Janela comum' });
  await item('window').waitFor({ timeout: 20000 });
  await item('window').hover();
  const label1 = await item('window').locator('.mark').textContent();
  await item('window').locator('.mark').click();
  const moved = await item('game').waitFor({ timeout: 3000 }).then(() => true, () => false);
  await item('game').hover();
  const label2 = await item('game').locator('.mark').textContent();
  await item('game').locator('.mark').click();
  const back = await item('window').waitFor({ timeout: 3000 }).then(() => true, () => false);
  await picker.click('#cancel');
  return { label1, moved, label2, back };
}

async function measure(page, selector) {
  return page.evaluate(async (sel) => {
    const v = [...document.querySelectorAll('.tile')].map((t) => t.querySelector(sel)).find(Boolean);
    if (!v) return null;
    const t0 = v.currentTime;
    await new Promise((r) => setTimeout(r, 1000));
    const out = { width: v.videoWidth, height: v.videoHeight, advanced: v.currentTime - t0, audio: v.srcObject ? v.srcObject.getAudioTracks().length : 0 };
    if (out.audio) {
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(new MediaStream(v.srcObject.getAudioTracks()));
      const an = ctx.createAnalyser(); an.fftSize = 8192; src.connect(an);
      await new Promise((r) => setTimeout(r, 1500));
      const bins = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(bins);
      let best = 0; for (let i = 1; i < bins.length; i += 1) if (bins[i] > bins[best]) best = i;
      const time = new Float32Array(an.fftSize); an.getFloatTimeDomainData(time);
      out.peakHz = Math.round((best * ctx.sampleRate) / an.fftSize);
      out.rms = Math.round(Math.sqrt(time.reduce((a, x) => a + x * x, 0) / time.length) * 1000) / 1000;
    }
    return out;
  }, selector);
}

(async () => {
  const errors = [];
  // A "janela do jogo" (um Chromium com janela, no mesmo Xvfb).
  const other = await chromium.launch({ headless: false, args: ['--no-proxy-server'] });
  const otherPage = await other.newPage();
  await otherPage.setContent('<title>Jogo de teste</title><body style="background:#36a">jogo</body>');
  const plainPage = await other.newPage();
  await plainPage.setContent('<title>Janela comum</title><body style="background:#a63">janela</body>');

  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const bruno = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await bruno.goto('http://localhost:3002/');
  await bruno.fill('#nick', 'Bruno');
  await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');

  // ---- 1) captura de jogo ao vivo
  let { app, win, userData } = await openApp({});
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  const toasts = [];
  await win.exposeFunction('__toast', (t) => toasts.push(t)).catch(() => {});
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana');
  await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.evaluate(() => { new MutationObserver(() => { for (const t of document.querySelectorAll('#notices .notice-text')) window.__toast(t.textContent); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
  await win.waitForTimeout(1500); // o repasse do OBS configura ao entrar
  const picked = await pickGame(app, win);
  check(picked.layout.tabs === 0 && JSON.stringify(picked.layout.groups) === '["Telas","Janelas","Jogos"]', `seletor sem abas: Telas, Janelas, Jogos ${JSON.stringify(picked.layout)}`);
  check(picked.layout.games.some((n) => n.includes('Jogo de teste')) && picked.layout.windows.some((n) => n.includes('Janela comum')) && !picked.layout.windows.some((n) => n.includes('Jogo de teste')), 'o jogo aparece em Jogos e a janela comum em Janelas');
  check(picked.soundLabel === 'Compartilhar o som do jogo' && /^Compartilhar o som do PC/.test(picked.soundOff), `o som diz "do jogo" num jogo e "do PC" numa janela ${JSON.stringify([picked.soundLabel, picked.soundOff])}`);
  check(picked.windowAudioHidden && picked.windowAudioOnWindow, 'num jogo some o "só o som deste programa" (vai o som do jogo); numa janela aparece');
  await win.waitForFunction(() => document.getElementById('btn-share').dataset.state === 'on', null, { timeout: 5000 }).catch(() => {});
  check(await win.evaluate(() => document.getElementById('btn-share').textContent.includes('Ao vivo')), 'o botão vira "Ao vivo"');
  const playing = await bruno.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'));
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.currentTime > 0.5 && v.videoWidth > 0;
  }, null, { timeout: 25000 }).then(() => true, () => false);
  check(playing, 'o Bruno assiste a captura de jogo da Ana');
  const gameTag = await bruno.evaluate(() => [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'))?.querySelector('.tag-obs')?.textContent);
  check(gameTag === 'Jogo', `a transmissão aparece com a etiqueta Jogo (${gameTag})`);
  const stats = await bruno.evaluate(async () => {
    const v = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs')).querySelector('video');
    let frames = 0; const gaps = []; let last = 0;
    await new Promise((resolve) => {
      const end = performance.now() + 4000;
      const tick = (now) => { frames += 1; if (last) gaps.push(now - last); last = now; if (now < end) v.requestVideoFrameCallback(tick); else resolve(); };
      v.requestVideoFrameCallback(tick);
    });
    gaps.sort((a, b) => b - a);
    return { fps: frames / 4, worstGaps: gaps.slice(0, 5).map(Math.round) };
  });
  console.log('Bruno frames:', JSON.stringify(stats));
  const m = await measure(bruno, 'video');
  check(m && m.width === 1280 && m.height === 720 && m.advanced > 0.7, `imagem do jogo, 1280x720, andando ${JSON.stringify(m)}`);
  check(m && m.audio === 1 && Math.abs(m.peakHz - 440) < 15 && m.rms > 0.05, `e o som do jogo (o tom de 440 Hz) ${JSON.stringify(m)}`);
  // Quem entra depois recebe quadro-chave logo (pedido vai até o worker).
  const late = await (await browser.newContext()).newPage();
  await late.goto('http://localhost:3002/');
  await late.fill('#nick', 'Carla');
  await late.click('#login-btn');
  await late.waitForSelector('#app:not([hidden])');
  const t0 = Date.now();
  const lateOk = await late.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'));
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.videoWidth > 0;
  }, null, { timeout: 15000 }).then(() => true, () => false);
  check(lateOk && Date.now() - t0 < 6000, `a Carla entra depois e vê a imagem em ${Date.now() - t0} ms`);
  await late.close();
  // Parar
  await stopShare(win);
  const gone = await bruno.waitForFunction(() => ![...document.querySelectorAll('.tile')].some((x) => x.querySelector('.tag-obs') && !x.hidden), null, { timeout: 15000 }).then(() => true, () => false);
  check(gone, 'Parar: a transmissão some pro Bruno');
  check(await win.evaluate(() => document.getElementById('btn-share').textContent.includes('Compartilhar')), 'e o botão volta pra "Compartilhar tela"');
  const hosts = async () => require('child_process').execSync('ps -eo args').toString().split('\n').filter((l) => /^\S*(node|electron) \S*(game-capture-host|fake-game-worker)\.cjs/.test(l)).join('\n');
  await win.waitForTimeout(1500);
  const left = await hosts();
  check(!left, `o processo da captura para junto ${left}`);
  const marked = await markRoundTrip(app, win);
  check(marked.label1 === 'É jogo' && marked.moved && marked.label2 === 'Não é jogo' && marked.back, `"É jogo" leva a janela pra Jogos e "Não é jogo" traz de volta ${JSON.stringify(marked)}`);
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8')); } catch (e) { saved = { error: String(e) }; }
  check(Array.isArray(saved.notGameExes) && saved.notGameExes.some((p) => p.includes('janela comum')) && Array.isArray(saved.gameExes) && saved.gameExes.some((p) => p.includes('jogo de teste')), 'fica lembrado: a janela comum como "não é jogo" e o jogo que deu certo como jogo');
  console.log('config:', JSON.stringify({ gameExes: saved.gameExes, notGameExes: saved.notGameExes, error: saved.error }));
  await app.close();

  // ---- 2) o gancho não pega: vai pela captura normal da mesma janela, sem abrir o seletor de novo
  ({ app, win } = await openApp({ WSS_FAKE_GAME_FAIL: 'hook' }));
  win.on('pageerror', (e) => errors.push(`app2: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana');
  await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.waitForTimeout(1500);
  let windows = 0;
  app.on('window', (page) => { if (/picker\.html/.test(page.url())) windows += 1; });
  await pickGame(app, win);
  const fallback = await bruno.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => !x.querySelector('.tag-obs') && x.querySelector('video') && x.querySelector('.tile-name')?.textContent.includes('Ana'));
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.videoWidth > 0;
  }, null, { timeout: 25000 }).then(() => true, () => false);
  check(fallback, 'o gancho não pegou: a Ana transmite pela captura normal e o Bruno vê');
  check(windows === 1, `sem abrir o seletor de novo (seletores abertos: ${windows})`);
  const toast = await win.evaluate(() => [...document.querySelectorAll('#notices .notice-text')].map((t) => t.textContent).join(' | '));
  console.log('toast:', toast);
  await app.close();

  // ---- 3) o jogo muda de tamanho (o worker sai com 4): liga de novo e a transmissão continua
  ({ app, win } = await openApp({ WSS_FAKE_GAME_RESIZE_MS: '3000' }));
  win.on('pageerror', (e) => errors.push(`app3: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana');
  await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.waitForTimeout(1500);
  await pickGame(app, win);
  await bruno.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'));
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.currentTime > 0.5;
  }, null, { timeout: 25000 }).catch(() => {});
  // Com o replay gravando no servidor: o worker novo recomeça o relógio dele, e o vídeo não pode
  // voltar no tempo (a gravação descartava o vídeo como atrasado e o clipe saía cinza).
  const mtxLog = path.join(process.env.WSS_E2E_OUT || '/tmp/wss-e2e', 'mtx.log');
  const logFrom = fs.existsSync(mtxLog) ? fs.statSync(mtxLog).size : 0;
  const auth = { Authorization: 'Basic ' + Buffer.from('web-screen-share:testpass').toString('base64') };
  const pub = ((await (await fetch('http://127.0.0.1:9997/v3/paths/list', { headers: auth })).json()).items || []).find((p) => p.name.startsWith('pub_') && p.ready)?.name;
  const recConf = pub && encodeURIComponent(`~^${pub}$`);
  if (recConf) await fetch(`http://127.0.0.1:9997/v3/config/paths/add/${recConf}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: '{"record":true}' });
  await bruno.waitForTimeout(4000); // passa por um recomeço
  const after = await measure(bruno, 'video');
  check(after && after.advanced > 0.7 && await win.evaluate(() => document.getElementById('btn-share').dataset.state === 'on'), `o jogo mudou de tamanho: o app liga de novo e a imagem continua ${JSON.stringify(after)}`);
  check(after && after.rms > 0.05 && Math.abs(after.peakHz - 440) < 15, `e quem assiste continua ouvindo o som (${after && after.peakHz} Hz)`);
  const tooLate = fs.readFileSync(mtxLog).subarray(logFrom).toString().split('\n').filter((l) => /too late|resetting/.test(l));
  check(Boolean(recConf) && tooLate.length === 0, `gravando, o recomeço não atrasa o vídeo no servidor (${pub}: ${tooLate.length} avisos ${tooLate[0] || ''})`);
  if (recConf) await fetch(`http://127.0.0.1:9997/v3/config/paths/delete/${recConf}`, { method: 'DELETE', headers: auth });
  await stopShare(win).catch(() => {});
  await app.close();

  // ---- 4) a captura para no meio (o PC engasgou, a placa reiniciou): liga de novo, sem encerrar
  const count = path.join(os.tmpdir(), `wss-plan-${process.pid}`);
  ({ app, win } = await openApp({ WSS_FAKE_GAME_PLAN: JSON.stringify([{ after: 7000, code: 1, stage: 'live', error: 'IOException: native frame pipe' }, {}]), WSS_FAKE_GAME_PLAN_COUNT: count }));
  win.on('pageerror', (e) => errors.push(`app4: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana');
  await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.waitForTimeout(1500);
  await pickGame(app, win);
  const path4 = () => bruno.evaluate(() => [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'))?.querySelector('video')?.currentTime || 0);
  await bruno.waitForFunction(() => { const v = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'))?.querySelector('video'); return v && v.readyState >= 2 && v.currentTime > 0.5; }, null, { timeout: 25000 }).catch(() => {});
  for (let i = 0; i < 120 && fs.readFileSync(count, 'utf8').trim().split('\n').length < 2; i += 1) await bruno.waitForTimeout(250);
  await bruno.waitForTimeout(1500);
  const again = await measure(bruno, 'video');
  check(await path4() > 0.5 && again && again.advanced > 0.7, `a captura parou no meio: o app liga de novo e o Bruno continua vendo ${JSON.stringify(again)}`);
  check(await win.evaluate(() => document.getElementById('btn-share').dataset.state === 'on'), 'e a transmissão da Ana não encerrou');
  const said = await win.evaluate(() => [...document.querySelectorAll('#notices .notice-text')].map((t) => t.textContent).join(' | '));
  check(!/encerrada|parou/.test(said), `sem aviso de fim (${said})`);
  fs.rmSync(count, { force: true });
  await stopShare(win).catch(() => {});
  await app.close();

  console.log('toasts:', JSON.stringify(toasts));
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  await other.close();
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

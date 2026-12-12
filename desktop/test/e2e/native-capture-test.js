// Captura nativa de tela e janela, de ponta a ponta no Linux (worker de mentira). A Ana
// escolhe a tela inteira e depois uma janela: vão pelo worker (screen:x,y / window:hwnd), com
// o som do PC menos o app (tom de 440 Hz de mentira). Qualidade das Configurações chega no
// worker. Plano B: o worker não liga -> captura do navegador. Experimental "captura do
// navegador" ligado -> nem tenta. A camada de marcações abre na tela capturada.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const { io } = require(path.resolve(ROOT, '..', 'bots', 'node_modules', 'socket.io-client'));
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openApp(desktop = {}, extraEnv = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-native-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop }));
  const app = await electron.launch({
    executablePath: `${ROOT}/node_modules/electron/dist/electron`,
    args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', WSS_FORCE_OVERLAY: '1',
      WSS_FAKE_WINDOW_AUDIO: '1', WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste', ...extraEnv },
  });
  const win = await app.firstWindow();
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana');
  await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.waitForTimeout(1500);
  return { app, win, userData };
}

async function pick(app, win, group, text, { sound = true } = {}) {
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector(`.group[data-kind="${group}"] .source`, { timeout: 20000 });
  const card = text ? picker.locator(`.group[data-kind="${group}"] .source`, { hasText: text }) : picker.locator(`.group[data-kind="${group}"] .source`).first();
  await card.click();
  const echoHint = await picker.evaluate(() => { const s = document.querySelector('#audio-pc small'); return s ? !s.hidden : null; });
  await picker.evaluate((on) => { const box = document.getElementById('audio'); if (box.checked !== on) box.click(); }, sound);
  await picker.click('#share');
  return { echoHint };
}

const tileOf = (page, obs) => page.waitForFunction((wantObs) => {
  const t = [...document.querySelectorAll('.tile')].find((x) => (x.dataset.route === 'relay') === wantObs && x.querySelector('.tile-name')?.textContent.includes('Ana') && !x.hidden);
  const v = t && t.querySelector('video');
  return v && v.readyState >= 2 && v.currentTime > 0.3 && v.videoWidth > 0;
}, obs, { timeout: 25000 }).then(() => true, () => false);

async function tone(page) {
  return page.evaluate(async () => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay' && !x.hidden);
    const v = t && t.querySelector('video');
    if (!v || !v.srcObject || !v.srcObject.getAudioTracks().length) return null;
    const ctx = new AudioContext();
    const src = ctx.createMediaStreamSource(new MediaStream(v.srcObject.getAudioTracks()));
    const an = ctx.createAnalyser(); an.fftSize = 8192; src.connect(an);
    await new Promise((r) => setTimeout(r, 1500));
    const bins = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(bins);
    let best = 1; for (let i = 1; i < bins.length; i += 1) if (bins[i] > bins[best]) best = i;
    const time = new Float32Array(an.fftSize); an.getFloatTimeDomainData(time);
    return { hz: Math.round((best * ctx.sampleRate) / an.fftSize), rms: Math.round(Math.sqrt(time.reduce((a, x) => a + x * x, 0) / time.length) * 1000) / 1000 };
  });
}

// O que o worker recebeu (o host manda o relatório do worker, que vai pro log do app).
async function workerArgs(userData, kind) {
  for (let i = 0; i < 30; i++) {
    try {
      const rows = JSON.parse(fs.readFileSync(path.join(userData, 'activity-log.json'), 'utf8')).rows;
      const line = rows.map((r) => r.message).reverse().find((m) => m.startsWith(`Captura nativa, ${kind} (`));
      const json = line && line.slice(line.indexOf(': ') + 2);
      if (json) return JSON.parse(json).args;
    } catch {}
    await sleep(300);
  }
  return null;
}

async function stop(win) {
  await win.click('#btn-share');
  await win.waitForFunction(() => document.getElementById('btn-share').textContent.includes('Compartilhar'), null, { timeout: 8000 }).catch(() => {});
}

(async () => {
  const errors = [];
  const other = await chromium.launch({ headless: false, args: ['--no-proxy-server'] });
  const plain = await other.newPage();
  await plain.setContent('<title>Janela comum</title><body style="background:#a63">janela</body>');
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const bruno = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await bruno.goto('http://localhost:3002/');
  await bruno.fill('#nick', 'Bruno');
  await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');

  // A Cris, por fora (um cliente da sala): o nome que vai escondido em cada transmissão (o dos
  // clipes de quem assiste). A sala não mostra.
  const cris = io('http://localhost:3002', { transports: ['websocket'] });
  const relays = new Map();
  const track = (u) => { if (u && u.kind === 'obs') relays.set(u.id, u); };
  cris.on('user:joined', track); cris.on('user:updated', track); cris.on('user:left', ({ id }) => relays.delete(id));
  await new Promise((r) => cris.on('connect', r));
  const crisIn = await new Promise((r) => cris.emit('join', { name: 'Cris' }, r));
  for (const u of crisIn?.users || []) track(u);
  const relayTitles = () => [...relays.values()].filter((u) => u.source === 'app' || u.source === 'game').map((u) => u.title ?? null);

  // ---- 1) tela inteira pela captura nativa, qualidade 720p30, som do PC menos o app
  let { app, win, userData } = await openApp({ captureQuality: '720p30' });
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  const screen1 = await pick(app, win, 'screen');
  check(screen1.echoHint === false, 'na captura nativa, o "som do PC" não fala de eco (vai sem a voz da sala)');
  check(await tileOf(bruno, true), 'tela: o Bruno vê a transmissão (pelo repasse)');
  const labels = await bruno.evaluate(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay' && !x.hidden);
    return { tile: [...t.querySelectorAll('.tag')].map((x) => x.textContent), source: t.dataset.source || null,
      list: [...document.querySelectorAll('.tag-obs')].map((x) => x.textContent) };
  });
  check(labels.source === 'app' && labels.tile.length === 0 && labels.list.length === 0, `tela: aparece como a transmissão da Ana, sem a etiqueta OBS ${JSON.stringify(labels)}`);
  check(JSON.stringify(relayTitles()) === '["Tela-1"]', `tela: vai escondido o nome "Tela-1" (${JSON.stringify(relayTitles())})`);
  check(!(await bruno.evaluate(() => document.body.innerText.includes('Tela-1'))), 'e a sala não mostra');
  const t1 = await tone(bruno);
  check(t1 && Math.abs(t1.hz - 440) < 15 && t1.rms > 0.05, `tela: e ouve o som do PC (o tom de 440 Hz) ${JSON.stringify(t1)}`);
  // A prévia da própria transmissão vem direto da tela (o navegador captura a mesma fonte, sem
  // codificar, como a prévia do OBS), começa sozinha e não lê do servidor: no MediaMTX, o único
  // leitor é o Bruno.
  const own = () => win.evaluate(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const v = tile && tile.querySelector('video');
    const mine = [...document.querySelectorAll('#user-list li')].find((li) => li.querySelector('.user-you'));
    return { tile: Boolean(tile), hidden: tile ? tile.hidden : null, route: tile ? tile.dataset.obsRoute || null : null,
      playing: Boolean(v && v.readyState >= 2 && v.videoWidth > 0), time: v ? v.currentTime : 0,
      watchBtn: Boolean(mine && mine.querySelector('.watch-btn')),
      emptyTitle: document.getElementById('empty').hidden ? '' : document.getElementById('empty-title').textContent };
  });
  const readers = async () => {
    const res = await fetch('http://127.0.0.1:9997/v3/paths/list', { headers: { Authorization: 'Basic ' + Buffer.from('web-screen-share:testpass').toString('base64') } });
    const list = (await res.json()).items || [];
    const path = list.find((p) => p.name.startsWith('pub_'));
    return path ? path.readers.length : -1;
  };
  const previewOk = await win.waitForFunction(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const v = tile && tile.querySelector('video');
    return tile && !tile.hidden && tile.dataset.obsRoute === 'captura' && v && v.readyState >= 2 && v.currentTime > 0.5;
  }, null, { timeout: 15000 }).then(() => true, () => false);
  let o = await own();
  check(previewOk, `a prévia da sua transmissão toca sozinha, direto da tela ${JSON.stringify(o)}`);
  const t0 = o.time; await win.waitForTimeout(1000); o = await own();
  check(o.time - t0 > 0.7, `e a imagem anda (${(o.time - t0).toFixed(2)} s)`);
  check(await readers() === 1, `no servidor, o único leitor é o Bruno (${await readers()})`);
  await win.evaluate(() => [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay').querySelector('.tile-tools .icon-btn[aria-label="Parar de assistir"]').click());
  await win.waitForTimeout(500);
  o = await own();
  check(o.hidden && o.watchBtn && o.emptyTitle === 'A sua transmissão está no ar', `o × esconde a prévia ${JSON.stringify(o)}`);
  const released = await win.evaluate(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    return tile.querySelector('video').srcObject === null;
  });
  check(released, 'e para de capturar a tela');
  check(await readers() === 1, 'e o Bruno continua lendo do servidor');
  await win.evaluate(() => [...document.querySelectorAll('#user-list li')].find((li) => li.querySelector('.user-you')).querySelector('.watch-btn').click());
  const back = await win.waitForFunction(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const v = tile && tile.querySelector('video');
    return tile && !tile.hidden && tile.dataset.obsRoute === 'captura' && v && v.readyState >= 2 && v.videoWidth > 0;
  }, null, { timeout: 15000 }).then(() => true, () => false);
  check(back, '"Assistir" traz a prévia de volta, direto da tela');
  // Esconde de novo: vale pra próxima transmissão (a da janela, mais embaixo).
  await win.evaluate(() => [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay').querySelector('.tile-tools .icon-btn[aria-label="Parar de assistir"]').click());
  const overlayOpen = app.windows().some((w) => /overlay\.html/.test(w.url()));
  check(overlayOpen, 'tela: a camada de marcações abre');
  await stop(win);
  const args1 = await workerArgs(userData, 'screen');
  console.log('args tela:', JSON.stringify(args1));
  check(args1 && /^screen:-?\d+,-?\d+$/.test(args1[1]) && args1.slice(4).join(' ') === '30 1280 720 2500000', 'tela: o worker recebe screen:x,y e a qualidade 720p30 (30 fps, 1280x720, 2,5 Mb/s)');
  await sleep(1000);
  check(!app.windows().some((w) => /overlay\.html/.test(w.url())), 'parou: a camada fecha');

  // ---- 2) uma janela comum, sem o "só o som deste programa": window:<hwnd>, som do PC menos o app
  await pick(app, win, 'window', 'Janela comum');
  check(await tileOf(bruno, true), 'janela: o Bruno vê a transmissão (pelo repasse)');
  // O programa da janela (o de mentira fica em C:\Jogos\<título>.exe, sem versão: o nome do .exe).
  check(relayTitles().length === 1 && /^Janela comum/.test(relayTitles()[0] || ''), `janela: vai escondido o nome do programa (${JSON.stringify(relayTitles())})`);
  await win.waitForTimeout(2500);
  const hiddenStart = await win.evaluate(() => { const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay'); return t ? t.hidden : null; });
  check(hiddenStart === true, `com as prévias escondidas, a próxima transmissão começa sem a prévia (${hiddenStart})`);
  await win.evaluate(() => [...document.querySelectorAll('#user-list li')].find((li) => li.querySelector('.user-you')).querySelector('.watch-btn').click());
  await stop(win);
  const args2 = await workerArgs(userData, 'window');
  check(args2 && /^window:\d+$/.test(args2[1]) && args2.slice(4).join(' ') === '30 1280 720 2500000', `janela: o worker recebe window:<hwnd> ${JSON.stringify(args2 && args2[1])}`);
  await app.close();

  // ---- 3) o worker não liga: vai pela captura do navegador, sem abrir o seletor de novo
  ({ app, win, userData } = await openApp({}, { WSS_FAKE_GAME_FAIL: 'hook' }));
  win.on('pageerror', (e) => errors.push(`app3: ${e.message}`));
  let pickers = 0;
  app.on('window', (page) => { if (/picker\.html/.test(page.url())) pickers += 1; });
  const toasts = [];
  await win.exposeFunction('__toast', (t) => toasts.push(t)).catch(() => {});
  await win.evaluate(() => { new MutationObserver(() => { for (const t of document.querySelectorAll('#notices .notice-text')) window.__toast(t.textContent); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
  await pick(app, win, 'screen');
  check(await tileOf(bruno, false), 'não ligou: a Ana transmite a tela pela captura do navegador e o Bruno vê');
  check(pickers === 1, `sem abrir o seletor de novo (${pickers})`);
  check(toasts.some((t) => /Usando a captura do navegador/.test(t)), `avisa curto ${JSON.stringify([...new Set(toasts)])}`);
  await stop(win);
  await app.close();

  // ---- 3b) sem codificador na placa: a primeira cai pro navegador; a segunda já vai direto
  ({ app, win, userData } = await openApp({}, { WSS_FAKE_GAME_FAIL: 'encoder' }));
  win.on('pageerror', (e) => errors.push(`app3b: ${e.message}`));
  const toasts3 = [];
  await win.exposeFunction('__toast', (t) => toasts3.push(t)).catch(() => {});
  await win.evaluate(() => { new MutationObserver(() => { for (const t of document.querySelectorAll('#notices .notice-text')) window.__toast(t.textContent); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
  await pick(app, win, 'screen');
  check(await tileOf(bruno, false), 'sem codificador: vai pela captura do navegador');
  check(toasts3.some((t) => /A placa de vídeo não aceitou a captura\. Usando a captura do navegador/.test(t)), `e avisa que é a placa ${JSON.stringify([...new Set(toasts3)])}`);
  await stop(win);
  toasts3.length = 0;
  let spawned = false;
  const watcher = setInterval(() => { if (require('child_process').execSync('ps -eo args').toString().split('\n').some((l) => /^\S*(node|electron) \S*game-capture-host\.cjs/.test(l))) spawned = true; }, 100);
  const second = await pick(app, win, 'screen');
  check(await tileOf(bruno, false), 'na segunda vez: direto pela captura do navegador');
  clearInterval(watcher);
  check(!spawned && second.echoHint === true, `sem tentar a captura nativa de novo (processo: ${spawned}, seletor no modo do navegador: ${second.echoHint})`);
  await stop(win);
  await app.close();

  // ---- 4) experimental "captura do navegador": tela vai pelo jeito antigo
  ({ app, win, userData } = await openApp({ browserCapture: true }));
  win.on('pageerror', (e) => errors.push(`app4: ${e.message}`));
  const screen4 = await pick(app, win, 'screen');
  check(await tileOf(bruno, false), 'captura do navegador ligada: a tela vai pelo jeito antigo');
  check(screen4.echoHint === true, 'e aí o aviso do eco volta');
  const hosts = require('child_process').execSync('ps -eo args').toString().split('\n').filter((l) => /^\S*(node|electron) \S*(game-capture-host|fake-game-worker)\.cjs/.test(l));
  check(hosts.length === 0, 'e não liga o processo da captura nativa');
  await stop(win);
  await app.close();

  cris.close();
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  await other.close();
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

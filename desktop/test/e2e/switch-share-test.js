// Trocar transmissão sem encerrar (menu do Ao vivo). A Ana transmite a tela
// pela captura nativa e troca para uma janela: a publicação continua a mesma (o Bruno não perde
// o quadro) e o nome escondido muda. Uma fonte que não liga não derruba a atual. Pela captura
// do navegador, a troca é na mesma conexão com quem assiste (replaceTrack).
const { _electron: electron, chromium } = require('./playwright.cjs');
const { stopShare, shareMenu } = require('./share-helper.js');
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
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-switch-'));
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
  const toasts = [];
  await win.exposeFunction('__toast', (t) => toasts.push(t)).catch(() => {});
  await win.evaluate(() => { new MutationObserver(() => { for (const t of document.querySelectorAll('#notices .notice-text')) window.__toast(t.textContent); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
  return { app, win, userData, toasts };
}

async function choose(picker, group, text) {
  await picker.waitForSelector(`.group[data-kind="${group}"] .source`, { timeout: 20000 });
  const card = text ? picker.locator(`.group[data-kind="${group}"] .source`, { hasText: text }) : picker.locator(`.group[data-kind="${group}"] .source`).first();
  await card.click();
  await picker.click('#share');
}

async function pick(app, win, group, text) {
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  await choose(await pickerP, group, text);
}

// O menu do Ao vivo > Trocar transmissão: o seletor no modo troca.
async function openSwitch(app, win) {
  await win.click('#btn-share-more');
  const menu = await win.waitForSelector('.img-menu', { timeout: 3000 }).then(() => win.evaluate(() =>
    [...document.querySelectorAll('.img-menu .img-menu-label')].map((x) => x.textContent)), () => null);
  const pickerP = app.waitForEvent('window');
  await win.evaluate(() => [...document.querySelectorAll('.img-menu .img-menu-item')].find((b) => b.textContent.includes('Trocar transmissão'))?.click());
  const picker = await pickerP;
  await picker.waitForSelector('#share');
  await picker.waitForFunction(() => document.getElementById('share').textContent === 'Trocar', null, { timeout: 5000 }).catch(() => {});
  const labels = await picker.evaluate(() => ({ title: document.getElementById('picker-title').textContent, button: document.getElementById('share').textContent }));
  return { menu, picker, labels };
}

const relayTile = (page) => page.evaluate(() => {
  const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay' && !x.hidden);
  const v = t && t.querySelector('video');
  return t ? { id: t.dataset.id || t.id || '', time: v ? v.currentTime : 0, width: v ? v.videoWidth : 0, playing: Boolean(v && v.readyState >= 2) } : null;
});
const directTile = (page) => page.evaluate(() => {
  const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route !== 'relay' && x.querySelector('.tile-name')?.textContent.includes('Ana') && !x.hidden);
  const v = t && t.querySelector('video');
  return t ? { time: v ? v.currentTime : 0, width: v ? v.videoWidth : 0, height: v ? v.videoHeight : 0, playing: Boolean(v && v.readyState >= 2) } : null;
});

(async () => {
  const errors = [];
  const other = await chromium.launch({ headless: false, args: ['--no-proxy-server'] });
  const plain = await other.newPage();
  await plain.setViewportSize({ width: 640, height: 400 });
  await plain.setContent('<title>Janela comum</title><body style="background:#a63">janela</body>');
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const bruno = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await bruno.goto('http://localhost:3002/');
  await bruno.fill('#nick', 'Bruno');
  await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');

  // A Cris, por fora: a transmissão que entra e sai (e o nome escondido dela).
  const cris = io('http://localhost:3002', { transports: ['websocket'] });
  const relays = new Map();
  let relayJoins = 0, relayLefts = 0;
  const track = (u) => { if (u && u.kind === 'obs') relays.set(u.id, u); };
  cris.on('user:joined', (u) => { if (u?.kind === 'obs') relayJoins += 1; track(u); });
  cris.on('user:updated', track);
  cris.on('user:left', ({ id }) => { if (relays.delete(id)) relayLefts += 1; });
  await new Promise((r) => cris.on('connect', r));
  const crisIn = await new Promise((r) => cris.emit('join', { name: 'Cris' }, r));
  for (const u of crisIn?.users || []) track(u);
  const relayInfo = () => [...relays.values()].filter((u) => u.source === 'app' || u.source === 'game').map((u) => ({ source: u.source, title: u.title ?? null }));

  // ---- 1) captura nativa: tela -> janela, na mesma publicação
  let { app, win, toasts } = await openApp();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  const hiddenBefore = await win.evaluate(() => document.getElementById('btn-share-more').hidden);
  check(!hiddenBefore, 'sem transmitir, a setinha aparece (Assistir YouTube)');
  await pick(app, win, 'screen');
  const live = await bruno.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay' && !x.hidden);
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.currentTime > 0.3;
  }, null, { timeout: 25000 }).then(() => true, () => false);
  check(live, 'tela: o Bruno vê a transmissão');
  const split = await win.evaluate(() => {
    const more = document.getElementById('btn-share-more'), share = document.getElementById('btn-share');
    const a = share.getBoundingClientRect(), b = more.getBoundingClientRect();
    return { hidden: more.hidden, glued: Math.abs(b.left - a.right) <= 2 && Math.abs(b.top - a.top) <= 1, label: share.textContent };
  });
  check(!split.hidden && split.glued && /Ao vivo/.test(split.label), `transmitindo, a setinha fica grudada no Ao vivo ${JSON.stringify(split)}`);
  check(JSON.stringify(relayInfo()) === '[{"source":"app","title":"Tela-1"}]', `começa como "Tela-1" ${JSON.stringify(relayInfo())}`);
  const joinsBefore = relayJoins, leftsBefore = relayLefts;
  const before = await relayTile(bruno);

  const { menu, picker, labels } = await openSwitch(app, win);
  check(menu && menu[0] === 'Trocar transmissão' && menu.includes('Controle') && menu.includes('Assistir YouTube') && menu.at(-1) === 'Parar transmissão'
    && !menu.includes('Qualidade') && !menu.includes('Transmitir pelo OBS'), `o menu tem Trocar, Controle, YouTube e Parar; no app, Qualidade e OBS ficam no seletor e nas Configurações ${JSON.stringify(menu)}`);
  check(labels.title === 'Trocar transmissão' && labels.button === 'Trocar', `o seletor abre no modo troca ${JSON.stringify(labels)}`);
  await choose(picker, 'window', 'Janela comum');
  const switched = await win.waitForFunction(() => document.querySelector('#btn-share')?.dataset.state === 'on', null, { timeout: 5000 }).then(() => true, () => false);
  let titled = false;
  for (let i = 0; i < 40 && !titled; i++) { titled = /^Janela comum/.test(relayInfo()[0]?.title || ''); if (!titled) await sleep(250); }
  check(switched && titled, `trocou para a janela: o nome escondido muda ${JSON.stringify(relayInfo())}`);
  check(relayJoins === joinsBefore && relayLefts === leftsBefore, `na mesma publicação: a transmissão não sai nem entra de novo (entrou ${relayJoins - joinsBefore}, saiu ${relayLefts - leftsBefore})`);
  await sleep(1500);
  const after = await relayTile(bruno);
  check(after && before && after.playing && after.time > before.time + 1, `o Bruno continua vendo, sem recomeçar ${JSON.stringify({ before, after })}`);
  const workers = require('child_process').execSync('ps -eo args').toString().split('\n').filter((l) => /fake-game-worker\.cjs --run/.test(l)).map((l) => /--run (\S+)/.exec(l)[1]);
  check(workers.length === 1 && /^window:\d+$/.test(workers[0]), `só o worker da janela continua ${JSON.stringify(workers)}`);

  // ---- 2) a fonte nova não liga: a anterior continua
  await app.close();
  ({ app, win, toasts } = await openApp({}, { WSS_FAKE_GAME_FAIL_SOURCE: '^window:' }));
  win.on('pageerror', (e) => errors.push(`app2: ${e.message}`));
  await pick(app, win, 'screen');
  await win.waitForFunction(() => document.querySelector('#btn-share')?.dataset.state === 'on', null, { timeout: 10000 });
  for (let i = 0; i < 60 && relayInfo()[0]?.title !== 'Tela-1'; i++) await sleep(250);
  const joins2 = relayJoins, lefts2 = relayLefts;
  const second = await openSwitch(app, win);
  await choose(second.picker, 'window', 'Janela comum');
  let warned = false;
  for (let i = 0; i < 30 && !warned; i++) { warned = toasts.some((t) => t === 'Não foi possível trocar a transmissão; a anterior continua no ar.'); if (!warned) await sleep(200); }
  check(warned, `não ligou: avisa e a anterior continua ${JSON.stringify([...new Set(toasts)])}`);
  const still = await win.evaluate(() => document.querySelector('#btn-share').textContent);
  check(/Ao vivo/.test(still) && relayLefts === lefts2 && relayJoins === joins2 && relayInfo()[0]?.title === 'Tela-1', `ainda no ar, com a tela ${JSON.stringify({ relays: relayInfo(), joins: relayJoins - joins2, lefts: relayLefts - lefts2 })}`);
  await stopShare(win);
  await app.close();

  // ---- 3) captura do navegador: tela -> janela na mesma conexão com o Bruno
  ({ app, win, toasts } = await openApp({ browserCapture: true }));
  win.on('pageerror', (e) => errors.push(`app3: ${e.message}`));
  await pick(app, win, 'screen');
  const direct = await bruno.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route !== 'relay' && x.querySelector('.tile-name')?.textContent.includes('Ana') && !x.hidden);
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.currentTime > 0.3 && v.videoWidth > 0;
  }, null, { timeout: 25000 }).then(() => true, () => false);
  check(direct, 'navegador: o Bruno vê a tela');
  const pcsBefore = await win.evaluate(() => window.__wssDebug?.outgoing?.() ?? null);
  const screenSize = await directTile(bruno);
  const third = await openSwitch(app, win);
  check(third.labels.button === 'Trocar', 'navegador: o seletor também abre no modo troca');
  await choose(third.picker, 'window', 'Janela comum');
  let windowSize = null;
  for (let i = 0; i < 40; i++) {
    windowSize = await directTile(bruno);
    if (windowSize && windowSize.width && screenSize && (windowSize.width !== screenSize.width || windowSize.height !== screenSize.height)) break;
    await sleep(250);
  }
  check(windowSize && screenSize && windowSize.playing && (windowSize.width !== screenSize.width || windowSize.height !== screenSize.height),
    `a imagem do Bruno vira a janela ${JSON.stringify({ screenSize, windowSize })}`);
  const sharing = await win.evaluate(() => document.querySelector('#btn-share').textContent);
  check(/Ao vivo/.test(sharing), 'e a transmissão continua');
  const sameConnection = await bruno.evaluate(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route !== 'relay' && x.querySelector('.tile-name')?.textContent.includes('Ana'));
    return t ? !/conectando|reconectando/i.test(t.textContent) : false;
  });
  check(sameConnection, 'sem reconectar');
  if (pcsBefore !== null) console.log('conexões antes:', pcsBefore);
  await stopShare(win);
  await app.close();

  cris.close();
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  await other.close();
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

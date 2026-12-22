// Ativa e Monitor virtual no app (Linux, worker e monitor de mentira): os cartões aparecem no
// seletor, a Ativa liga a captura que segue o mouse (o worker avisa as trocas de tela) e o
// monitor virtual instala, liga na resolução escolhida, transmite com a prévia sempre ligada
// (sem "Parar de assistir") e desliga quando a transmissão para. Numa placa que não codifica
// (Intel antiga), o monitor virtual vai pela captura do navegador, também com a prévia fixa, e
// continua no seletor.
const { _electron: electron, chromium } = require('./playwright.cjs');
const { stopShare, shareMenu } = require('./share-helper.js');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
const SHOTS = process.env.SHOTS || '/tmp';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function logLines(userData) {
  try { return JSON.parse(fs.readFileSync(path.join(userData, 'activity-log.json'), 'utf8')).rows.map((r) => r.message); } catch { return []; }
}
async function waitLog(userData, re, ms = 10000, from = 0) {
  for (let t = 0; t < ms; t += 300) { const hit = logLines(userData).slice(from).find((m) => re.test(m)); if (hit) return hit; await sleep(300); }
  return null;
}
// Ana pela captura do navegador (não pelo repasse), tocando.
const browserTile = (page, ms = 25000) => page.waitForFunction(() => {
  const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route !== 'relay' && x.querySelector('.tile-name')?.textContent.includes('Ana') && !x.hidden);
  const v = t && t.querySelector('video');
  return v && v.readyState >= 2 && v.currentTime > 0.3 && v.videoWidth > 0;
}, null, { timeout: ms }).then(() => true, () => false);
const ownPreview = (win) => win.waitForFunction(() => {
  const t = document.querySelector('.tile-self'); const v = t && t.querySelector('video');
  return t && !t.hidden && v && v.readyState >= 2 && v.videoWidth > 0;
}, null, { timeout: 15000 }).then(() => true, () => false);
const ownClose = (win) => win.evaluate(() => { const b = document.querySelector('.tile-self .close-btn[aria-label="Parar de assistir"]'); return b ? b.hidden : null; });
const relayTile = (page, ms = 25000) => page.waitForFunction(() => {
  const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay' && x.querySelector('.tile-name')?.textContent.includes('Ana') && !x.hidden);
  const v = t && t.querySelector('video');
  return v && v.readyState >= 2 && v.currentTime > 0.3 && v.videoWidth > 0;
}, null, { timeout: ms }).then(() => true, () => false);

async function pickSpecial(app, win, id, mode) {
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector(`.group[data-kind="screen"] .source.special-${id}`, { timeout: 20000 });
  const cards = await picker.evaluate(() => [...document.querySelectorAll('.group[data-kind="screen"] .source')].map((c) => c.textContent.trim()));
  await picker.click(`.source.special-${id}`);
  let row = null;
  if (mode) {
    row = await picker.evaluate(() => ({ hidden: document.getElementById('virtual-row').hidden,
      res: [...document.querySelectorAll('#virtual-res option')].map((o) => o.value), rate: [...document.querySelectorAll('#virtual-rate option')].map((o) => o.value) }));
    await picker.selectOption('#virtual-res', mode.res);
    await picker.selectOption('#virtual-rate', mode.rate);
  }
  const hint = await picker.evaluate(() => document.getElementById('hint').textContent);
  await picker.screenshot({ path: `${SHOTS}/picker-${id}.png` });
  await picker.click('#share');
  return { cards, row, hint };
}
async function stop(win) {
  await stopShare(win);
  await win.waitForFunction(() => document.getElementById('btn-share').textContent.includes('Compartilhar'), null, { timeout: 8000 }).catch(() => {});
}

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const bruno = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await bruno.goto('http://localhost:3002/');
  await bruno.evaluate(() => localStorage.removeItem('wss-room'));
  await bruno.fill('#nick', 'Bruno'); await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-vf-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: { captureQuality: '720p30' } }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', WSS_FORCE_OVERLAY: '1', WSS_FAKE_WINDOW_AUDIO: '1',
      WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste',
      WSS_FAKE_FOLLOW_RECTS: JSON.stringify([[0, 0, 1920, 1080], [1920, 0, 1920, 1080]]), WSS_FAKE_FOLLOW_SWITCH_MS: '1500', WSS_FAKE_VDISPLAY: '1' } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.evaluate(() => localStorage.removeItem('wss-room'));
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.waitForTimeout(1500);
  const enabled = await win.waitForFunction(() => !document.getElementById('btn-share').disabled, null, { timeout: 10000 }).then(() => true, () => false);
  if (!enabled) { console.log('ERROS:', JSON.stringify(errors), await win.evaluate(() => document.getElementById('btn-share').outerHTML)); }
  // Os avisos da sala, todos os que aparecerem (somem sozinhos depois de uns segundos).
  const toasts = [];
  await win.exposeFunction('__toast', (t) => toasts.push(t)).catch(() => {});
  await win.evaluate(() => { new MutationObserver(() => { for (const t of document.querySelectorAll('#notices .notice-text')) window.__toast(t.textContent); }).observe(document.body, { childList: true, subtree: true, characterData: true }); });

  // ---- Ativa
  const follow = await pickSpecial(app, win, 'follow');
  check(/Ativa/.test(follow.cards[0] || '') && /Monitor virtual/.test(follow.cards[1] || ''), `os cartões Ativa e Monitor virtual vêm primeiro nas Telas (${JSON.stringify(follow.cards.slice(0, 3))})`);
  check(/segue o mouse/.test(follow.hint), `a dica explica a Ativa (${follow.hint})`);
  const args = await waitLog(userData, /Captura nativa · follow/);
  check(Boolean(await waitLog(userData, /Captura Ativa: foi para a tela/)), 'o app recebe o aviso de troca de tela do worker');
  check(await relayTile(bruno), 'o Bruno vê a captura Ativa');
  check(toasts.some((t) => /segue o mouse/.test(t)), `aviso na sala ${JSON.stringify([...new Set(toasts)])}`);
  await sleep(3500);
  const switches = logLines(userData).filter((m) => /Captura Ativa: foi para a tela/.test(m)).length;
  check(switches >= 2, `as trocas de tela seguem chegando (${switches})`);
  const followPreview = await win.evaluate(async () => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const v = tile && tile.querySelector('video');
    if (!v) return null;
    // Conta os quadros mostrados: a prévia recomeça a cada troca de tela, então o tempo do vídeo volta.
    let frames = 0;
    const tick = () => { frames += 1; v.requestVideoFrameCallback(tick); };
    v.requestVideoFrameCallback(tick);
    await new Promise((r) => setTimeout(r, 800));
    return { route: tile.dataset.obsRoute || null, moving: frames >= 8, frames, live: v.srcObject?.getVideoTracks()[0]?.readyState || null };
  });
  check(followPreview?.route === 'captura' && followPreview.moving && followPreview.live === 'live', `Ativa: depois das trocas de tela, a prévia segue direto da tela ${JSON.stringify(followPreview)}`);
  await stop(win);
  void args;
  await sleep(1500);

  // ---- Monitor virtual: instala (de mentira), liga em 2560x1440 a 144 Hz, prévia fixa
  const virtual = await pickSpecial(app, win, 'virtual', { res: '2560x1440', rate: '144' });
  check(virtual.row && !virtual.row.hidden && virtual.row.res.includes('1920x1080') && virtual.row.rate.includes('144'), `resolução e taxa pra escolher (${JSON.stringify(virtual.row)})`);
  check(/tela extra/.test(virtual.hint), `a dica explica o monitor virtual`);
  check(Boolean(await waitLog(userData, /Monitor virtual: ligar 2560x1440@144/)), 'liga na resolução e na taxa escolhidas');
  check(await relayTile(bruno), 'o Bruno vê o monitor virtual');
  const preview = await win.waitForFunction(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const v = tile && tile.querySelector('video');
    return tile && !tile.hidden && tile.dataset.obsRoute === 'captura' && v && v.readyState >= 2 && v.videoWidth > 0;
  }, null, { timeout: 15000 }).then(() => true, () => false);
  check(preview, 'a prévia do monitor virtual aparece sozinha, direto da tela');
  const closeBtn = await win.evaluate(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const close = tile && tile.querySelector('.close-btn[aria-label="Parar de assistir"]');
    return close ? !close.hidden : null;
  });
  check(closeBtn === false, `sem "Parar de assistir" na prévia do monitor virtual (${closeBtn})`);
  await win.screenshot({ path: `${SHOTS}/virtual-preview.png` });
  await stop(win);
  check(Boolean(await waitLog(userData, /Monitor virtual: desligar/)), 'parou: o monitor virtual desliga');
  await sleep(1000);

  // ---- Placa que não codifica (o Quick Sync antigo recusou o formato): o monitor virtual vai
  // pela captura do navegador do próprio monitor, ligado até a transmissão parar.
  toasts.length = 0;
  await app.evaluate(() => { process.env.WSS_FAKE_GAME_FAIL = 'encoder'; });
  // A sala do Bruno (a prévia no navegador é a captura local; ele assiste pelo WebRTC direto).
  let from = logLines(userData).length;
  const viaBrowser = await pickSpecial(app, win, 'virtual', { res: '1366x768', rate: '60' });
  check(/Monitor virtual/.test(viaBrowser.cards[1] || ''), 'o monitor virtual está no seletor');
  check(Boolean(await waitLog(userData, /não ligou .*Usando a captura do navegador/, 15000, from)), 'a placa recusou: vai pela captura do navegador');
  check(await ownPreview(win), 'a prévia (local) aparece sozinha');
  check(await ownClose(win) === true, `sem "Parar de assistir" na prévia (${await ownClose(win)})`);
  check(await browserTile(bruno), 'o Bruno vê o monitor virtual pela captura do navegador');
  check(toasts.some((t) => /Usando a captura do navegador/.test(t)), `aviso na sala ${JSON.stringify([...new Set(toasts)])}`);
  check(!logLines(userData).slice(from).some((m) => /Monitor virtual: desligar/.test(m)), 'o monitor fica ligado durante a transmissão');
  await win.screenshot({ path: `${SHOTS}/virtual-browser-preview.png` });
  await stop(win);
  check(Boolean(await waitLog(userData, /Monitor virtual: desligar/, 10000, from)), 'parou: o monitor virtual desliga');
  await sleep(1000);

  // A tela comum também cai (a placa fica marcada sem codificador): a Ativa sai do seletor, o
  // monitor virtual não, e vai direto pela captura do navegador.
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const plain = await pickerP;
  await plain.waitForSelector('.group[data-kind="screen"] .source:not(.special)', { timeout: 20000 });
  await plain.locator('.group[data-kind="screen"] .source:not(.special)').first().click();
  await plain.click('#share');
  check(await browserTile(bruno), 'a tela comum cai pra captura do navegador');
  await stop(win);
  await sleep(1000);
  from = logLines(userData).length;
  const direct = await pickSpecial(app, win, 'virtual', { res: '1280x720', rate: '60' });
  check(!direct.cards.some((c) => /Ativa/.test(c)) && direct.cards.some((c) => /Monitor virtual/.test(c)), `a Ativa sai, o monitor virtual fica (${JSON.stringify(direct.cards.slice(0, 2))})`);
  check(Boolean(await waitLog(userData, /Monitor virtual pela captura do navegador/, 15000, from)), 'vai direto pela captura do navegador');
  check(await ownPreview(win) && await ownClose(win) === true, 'com a prévia fixa');
  check(await browserTile(bruno), 'e o Bruno vê');
  await stop(win);
  check(Boolean(await waitLog(userData, /Monitor virtual: desligar/, 10000, from)), 'parou: desliga');
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await app.close();
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

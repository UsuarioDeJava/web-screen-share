// Atalhos remapeáveis e apertar para falar. No navegador: trocar a tecla da voz em
// Configurações › Atalhos (gravando a próxima tecla), a sala usa a nova e a lista mostra ela,
// conflitos dão erro, tirar a tecla e restaurar os padrões; apertar para falar com a tecla na
// página (o microfone só abre segurando). No app: os atalhos globais (Ctrl ou Alt, ou uma F),
// os da voz valendo só na voz, o de revogar aparecendo na sala com a tecla nova, e o
// microfone ligado e desligado pelo atalho global.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { webSettings, appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://localhost:3002';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rowKey = (frame, id) => frame.locator(`#room-keys .key-row[data-key-id="${id}"] .key-bind`).textContent();
const globalKey = (panel, id) => panel.locator(`#global-shortcuts .key-row[data-key-id="${id}"] .key-bind`).textContent();
// Grava a tecla: clica no botão da linha e aperta a combinação.
async function record(frame, page, selector, keys) {
  await frame.locator(selector).click();
  await frame.waitForFunction((sel) => document.querySelector(sel)?.classList.contains('is-recording'), selector);
  await page.keyboard.press(keys);
  await sleep(400);
}
const speaking = (page) => page.evaluate(() => Boolean(document.querySelector('[data-voice-id].speaking')));

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ permissions: ['microphone'], viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${BASE}/`);
  await page.fill('#nick', `Teclas${Date.now() % 1000}`); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});

  let frame = await webSettings(page, 'shortcuts');
  check(await frame.locator('#room-keys .key-row').count() === 10, 'Atalhos da sala: as linhas que dá para trocar');
  check(await rowKey(frame, 'voice') === 'V' && await rowKey(frame, 'ptt') === 'Nenhuma', 'voz no V e apertar para falar sem tecla');
  check(!(await frame.locator('#room-shortcuts').textContent()).includes('Entrar na voz'), 'os fixos não repetem os que dá para trocar');
  await record(frame, page, '#room-keys .key-row[data-key-id="voice"] .key-bind', 'KeyB');
  check(await rowKey(frame, 'voice') === 'B', 'a voz passa para o B');
  // Conflitos.
  await record(frame, page, '#room-keys .key-row[data-key-id="chat"] .key-bind', 'KeyB');
  check(/^Essa tecla já é de Entrar na voz ou alternar o microfone\.$/.test(await frame.locator('#room-keys-status').textContent()), 'a mesma tecla em dois atalhos dá erro');
  check(await rowKey(frame, 'chat') === 'C', 'e o chat continua no C');
  await record(frame, page, '#room-keys .key-row[data-key-id="pin"] .key-bind', 'Digit1');
  check(/^Essa tecla já é de Reagir\.$/.test(await frame.locator('#room-keys-status').textContent()), 'uma tecla fixa da sala dá erro');
  // Esc cancela.
  await record(frame, page, '#room-keys .key-row[data-key-id="pin"] .key-bind', 'Escape');
  check(await rowKey(frame, 'pin') === 'P', 'Esc cancela a gravação');
  // Tirar a tecla.
  await frame.locator('#room-keys .key-row[data-key-id="capture"] .key-clear').click();
  await sleep(300);
  check(await rowKey(frame, 'capture') === 'Nenhuma', 'tirar a tecla de um atalho');
  // Apertar para falar no T.
  await record(frame, page, '#room-keys .key-row[data-key-id="ptt"] .key-bind', 'KeyT');
  check(await rowKey(frame, 'ptt') === 'T', 'apertar para falar no T');
  await page.evaluate(() => window.WssSettings.close()); await sleep(500);

  // A sala usa as teclas novas.
  await page.keyboard.press('KeyV'); await sleep(800);
  check(!(await page.evaluate(() => document.getElementById('voice-bar').classList.contains('is-joined'))), 'o V não entra mais na voz');
  await page.keyboard.press('KeyB');
  const joined = await page.waitForFunction(() => document.getElementById('voice-bar').classList.contains('is-joined'), null, { timeout: 10000 }).then(() => true, () => false);
  check(joined, 'o B entra na voz');
  check(await page.evaluate(() => document.querySelector('#keys-dialog dt[data-key-id="voice"]').textContent === 'B'
    && !document.querySelector('#keys-dialog dt[data-key-id="capture"]').checkVisibility?.()), 'a lista de atalhos mostra o B e esconde o que ficou sem tecla');
  // Apertar para falar: o microfone (um bipe de teste) só abre segurando o T.
  await sleep(1500);
  check(!(await speaking(page)), 'com apertar para falar, sem segurar a tecla, o microfone fica fechado');
  await page.keyboard.down('KeyT');
  const opened = await page.waitForFunction(() => Boolean(document.querySelector('[data-voice-id].speaking')), null, { timeout: 4000 }).then(() => true, () => false);
  check(opened, 'segurando o T, o microfone abre');
  await page.keyboard.up('KeyT');
  const closed = await page.waitForFunction(() => !document.querySelector('[data-voice-id].speaking'), null, { timeout: 4000 }).then(() => true, () => false);
  check(closed, 'soltou, fecha');
  // Restaurar os padrões.
  frame = await webSettings(page, 'shortcuts');
  await frame.locator('#room-keys-reset').click(); await sleep(400);
  check(await rowKey(frame, 'voice') === 'V' && await rowKey(frame, 'capture') === 'S' && await rowKey(frame, 'ptt') === 'Nenhuma', 'restaurar os padrões');
  await page.evaluate(() => window.WssSettings.close());
  await browser.close();

  // ---- App: atalhos globais ----
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-keys-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', `TeclasApp${Date.now() % 1000}`); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1200);
  await win.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
  let panel = await appSettings(app, win, 'shortcuts');
  await panel.waitForSelector('#global-shortcuts .key-row');
  check(await globalKey(panel, 'draw') === 'Ctrl+Shift+D' && await globalKey(panel, 'revoke') === 'Ctrl+Shift+X', 'globais: desenhar e revogar com as teclas de sempre');
  check(await globalKey(panel, 'mic') === 'Nenhuma' && await globalKey(panel, 'deafen') === 'Nenhuma', 'os da voz começam sem tecla');
  await record(panel, panel, '#global-shortcuts .key-row[data-key-id="mic"] .key-bind', 'KeyM');
  check(/^Use Ctrl ou Alt junto com a tecla, ou uma tecla F\.$/.test(await panel.locator('#shortcut-status').textContent()), 'uma letra sozinha não serve para atalho global');
  await record(panel, panel, '#global-shortcuts .key-row[data-key-id="mic"] .key-bind', 'Control+Alt+KeyM');
  check(await globalKey(panel, 'mic') === 'Ctrl+Alt+M', 'o microfone no Ctrl+Alt+M');
  check(/Com você na voz/.test(await panel.locator('#global-shortcuts .key-row[data-key-id="mic"] .key-note').textContent()), 'vale com você na voz');
  await record(panel, panel, '#global-shortcuts .key-row[data-key-id="deafen"] .key-bind', 'Control+Alt+KeyM');
  check(/^Esse atalho já é de Ligar ou desligar o microfone\.$/.test(await panel.locator('#shortcut-status').textContent()), 'o mesmo atalho em dois globais dá erro');
  await record(panel, panel, '#global-shortcuts .key-row[data-key-id="revoke"] .key-bind', 'Control+Alt+KeyR');
  check(await globalKey(panel, 'revoke') === 'Ctrl+Alt+R', 'revogar no Ctrl+Alt+R');
  const saved = JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8'));
  check(saved.shortcuts?.mic === 'Ctrl+Alt+KeyM' && saved.shortcuts?.revoke === 'Ctrl+Alt+KeyR', `fica salvo (${JSON.stringify(saved.shortcuts)})`);
  await panel.keyboard.press('Escape'); await sleep(600);
  const shown = await win.evaluate(() => ({ list: document.querySelector('#keys-dialog dt[data-key-global="revoke"]').textContent, hint: document.getElementById('revoke-keys-hint').textContent }));
  check(shown.list === 'Ctrl+Alt+R' && /Ctrl\+Alt\+R revoga tudo na hora/.test(shown.hint), `a sala mostra a tecla nova de revogar (${JSON.stringify(shown)})`);
  // Na voz: o atalho global do microfone vale (a sala recebe do app).
  await win.click('#btn-voice');
  await win.waitForFunction(() => document.getElementById('voice-bar').classList.contains('is-joined'), null, { timeout: 15000 });
  panel = await appSettings(app, win, 'shortcuts');
  await panel.waitForFunction(() => document.querySelector('#global-shortcuts .key-row[data-key-id="mic"] .key-note')?.textContent !== '', null, { timeout: 3000 }).catch(() => {});
  const state = await panel.evaluate(() => window.desktopSettings.readShortcuts());
  const mic = state.entries.find((e) => e.id === 'mic');
  check(mic && ['registered', 'unavailable'].includes(mic.status), `na voz, o atalho do microfone passa a valer (${mic && mic.status})`);
  await panel.keyboard.press('Escape'); await sleep(500);
  const before = await win.evaluate(() => document.getElementById('btn-mic').classList.contains('is-off'));
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((x) => /^http[^?#]*\/$/.test(x.webContents.getURL())).webContents.send('desktop:voice-key', { type: 'mic' }); });
  await sleep(400);
  const after = await win.evaluate(() => document.getElementById('btn-mic').classList.contains('is-off'));
  check(before !== after, 'o atalho global liga e desliga o microfone');
  // Restaurar.
  panel = await appSettings(app, win, 'shortcuts');
  await panel.locator('#global-keys-reset').click(); await sleep(400);
  check(await globalKey(panel, 'revoke') === 'Ctrl+Shift+X' && await globalKey(panel, 'mic') === 'Nenhuma', 'restaurar os padrões globais');
  await app.close();

  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

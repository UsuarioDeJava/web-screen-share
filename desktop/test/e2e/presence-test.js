// "Jogando X" na lista: o app avisa o jogo na frente (aqui, de mentira: a detecção é do
// Windows), a sala manda ao servidor e quem está na sala vê "Jogando <jogo>" embaixo do nick.
// Saiu do jogo: some. Configurações › Aplicativo › Jogo na lista desliga (e volta).
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://localhost:3002';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const errors = [];
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-presence-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(e.message));
  const nick = `Ana${Date.now() % 1000}`;
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', nick); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(800);
  await win.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const bia = await (await browser.newContext()).newPage();
  bia.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
  await bia.goto(`${BASE}/`); await bia.fill('#nick', `Bia${Date.now() % 1000}`); await bia.click('#login-btn');
  await bia.waitForSelector('#app:not([hidden])');
  await bia.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
  await bia.evaluate(() => { if (!document.getElementById('app').classList.contains('show-sidebar')) document.getElementById('btn-people')?.click(); });
  const playingOf = (page) => page.evaluate((name) => {
    const row = [...document.querySelectorAll('.user')].find((li) => li.querySelector('.user-name')?.textContent === name);
    return row?.querySelector('.user-playing')?.textContent || null;
  }, nick);
  const presence = (value) => app.evaluate(({ BrowserWindow }, v) => { BrowserWindow.getAllWindows().find((x) => /^http[^?#]*\/$/.test(x.webContents.getURL())).webContents.send('desktop:game-presence', v); }, value);

  check(await playingOf(bia) === null, 'sem jogo, nada embaixo do nick');
  await presence({ name: 'Jogo de teste' });
  await bia.waitForFunction((name) => [...document.querySelectorAll('.user')].some((li) => li.querySelector('.user-name')?.textContent === name && li.querySelector('.user-playing')), nick, { timeout: 5000 }).catch(() => {});
  check(await playingOf(bia) === 'Jogando Jogo de teste', `a Bia vê "Jogando Jogo de teste" (${await playingOf(bia)})`);
  check(await playingOf(win) === 'Jogando Jogo de teste', 'a própria Ana também');
  await presence(null);
  await sleep(800);
  check(await playingOf(bia) === null, 'saiu do jogo: some');

  // Esconder nas Configurações.
  await presence({ name: 'Outro jogo' });
  await sleep(800);
  check(await playingOf(bia) === 'Jogando Outro jogo', 'outro jogo');
  const panel = await appSettings(app, win, 'profile');
  check(await panel.isVisible('#presence-card') && await panel.isChecked('#presence-on'), 'Configurações › Perfil › Atividade, ligado');
  await panel.locator('label:has(#presence-on)').click(); await sleep(800);
  check(await playingOf(bia) === null, 'desligou: some para os outros');
  // A chave no fim de uma aba comprida não faz o cartão inteiro rolar e sumir.
  const top = await panel.evaluate(() => ({ header: document.querySelector('header').getBoundingClientRect().top, sheet: document.querySelector('.sheet').scrollTop }));
  check(top.header >= 0 && top.sheet === 0, `as Configurações continuam no lugar (${JSON.stringify(top)})`);
  await panel.locator('label:has(#presence-on)').click(); await sleep(800);
  check(await playingOf(bia) === 'Jogando Outro jogo', 'ligou de novo: volta');
  await panel.keyboard.press('Escape');

  await browser.close();
  await app.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

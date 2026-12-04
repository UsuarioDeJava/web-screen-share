// O microfone da voz nas Configurações (Aplicativo > Voz), no navegador (o popup) e no app (a
// janela dele, pela ponte com a sala): a lista com os nomes, a escolha salva na sala, a voz
// entrando com ele, a janela Câmera e microfone mostrando o mesmo e a volta ao padrão.
// Microfones de mentira do Chromium (--use-fake-device-for-media-stream).
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FAKE = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

(async () => {
  const errors = [];
  // Navegador: as Configurações num popup por cima da sala.
  const browser = await chromium.launch({ args: ['--no-proxy-server', ...FAKE] });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 860 }, permissions: ['microphone'] })).newPage();
  page.on('pageerror', (e) => errors.push(`navegador: ${e.message}`));
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', 'Ana'); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.keyboard.press('Control+Comma');
  const frame = page.frameLocator('.settings-layer iframe');
  await frame.locator('#tab-settings').click();
  const select = frame.locator('#mic-device');
  await select.waitFor(); await sleep(500);
  await select.click().catch(() => {}); await sleep(700); await page.keyboard.press('Escape').catch(() => {});
  const options = await select.evaluate((s) => [...s.options].map((o) => o.textContent));
  check(options[0] === 'Padrão do sistema' && options.length >= 2 && options.slice(1).every((o) => o && !/^Microfone \d+$/.test(o)), `navegador: a lista com os nomes ${JSON.stringify(options)}`);
  const last = await select.evaluate((s) => s.options[s.options.length - 1].value);
  await select.selectOption(last); await sleep(500);
  check((await page.evaluate(() => localStorage.getItem('wss-voice-mic'))) === last, 'navegador: a escolha fica salva na sala');
  await page.keyboard.press('Escape'); await sleep(300);
  await page.click('#btn-voice');
  await page.waitForSelector('#voice-controls:not([hidden])'); await sleep(600);
  await page.click('#btn-voice-devices'); await sleep(600);
  check((await page.inputValue('#mic-select')) === last, 'navegador: a voz entra com ele (a janela Câmera e microfone mostra o mesmo)');
  await page.keyboard.press('Escape'); await sleep(200);
  await page.keyboard.press('Control+Comma');
  await frame.locator('#tab-settings').click();
  await select.selectOption(''); await sleep(800);
  check((await page.evaluate(() => localStorage.getItem('wss-voice-mic'))) === '', 'navegador: de volta ao padrão do sistema');
  await browser.close();

  // App: a janela de Configurações dele, que fala com a sala pelo processo principal.
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-mic-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ...FAKE, ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Bia'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1200);
  await win.keyboard.press('Control+Comma'); await sleep(1500);
  const settings = (js) => app.evaluate(async ({ webContents }, js) => {
    const wc = webContents.getAllWebContents().find((w) => /settings\.html/.test(w.getURL()));
    return wc ? wc.executeJavaScript(js) : null;
  }, js);
  await settings("document.getElementById('tab-settings').click()"); await sleep(800);
  await settings("document.getElementById('mic-device').dispatchEvent(new Event('focus'))"); await sleep(1000);
  const appOptions = await settings("[...document.getElementById('mic-device').options].map((o) => [o.value, o.textContent])");
  check(Array.isArray(appOptions) && appOptions.length >= 2 && appOptions.slice(1).every(([, t]) => t && !/^Microfone \d+$/.test(t)), `app: a lista com os nomes ${JSON.stringify((appOptions || []).map(([, t]) => t))}`);
  const appLast = appOptions && appOptions[appOptions.length - 1][0];
  await settings(`(() => { const s = document.getElementById('mic-device'); s.value = ${JSON.stringify(appLast)}; s.dispatchEvent(new Event('change')); })()`);
  await sleep(1200);
  check((await win.evaluate(() => localStorage.getItem('wss-voice-mic'))) === appLast, 'app: a escolha chega na sala e fica salva');
  const status = await settings("document.getElementById('status')?.textContent || ''");
  check(status === 'Configuração da sala aplicada.', `app: a sala aplicou (${status})`);
  await app.close();
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

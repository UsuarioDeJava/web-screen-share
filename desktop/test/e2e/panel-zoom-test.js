// O tamanho das Configurações: cresce com a tela, o ajuste na Aparência e o Ctrl + / - / 0.
// Numa tela 2560x1440: rode num Xvfb desse tamanho (DISPLAY).
const { _electron: electron } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = process.env.SHOTS || os.tmpdir();
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-zoom-'));
  const file = path.join(userData, 'config.json');
  fs.writeFileSync(file, JSON.stringify({ server: 'http://localhost:3002', desktop: {}, maximized: true, changelogSeen: require(`${ROOT}/package.json`).version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const win = await app.firstWindow();
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await win.waitForTimeout(1200);
  // As Configurações são uma camada (WebContentsView): falo com ela pelo processo principal.
  const panel = (code) => app.evaluate(async ({ webContents }, source) => {
    const wc = webContents.getAllWebContents().find((c) => /settings\.html$/.test(c.getURL()));
    return wc ? wc.executeJavaScript(source, true) : null;
  }, code);
  const zoomOf = (page) => app.evaluate(({ webContents }, name) => webContents.getAllWebContents().find((c) => c.getURL().split('?')[0].endsWith(name))?.getZoomFactor(), page);
  const press = (key) => app.evaluate(async ({ webContents }, keyCode) => {
    const wc = webContents.getAllWebContents().find((c) => /settings\.html$/.test(c.getURL()));
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['control'] }); wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['control'] });
  }, key);
  const shot = async (name) => { const data = await app.evaluate(async ({ BrowserWindow, webContents }) => {
    const wc = webContents.getAllWebContents().find((c) => /settings\.html$/.test(c.getURL())) || BrowserWindow.getAllWindows()[0].webContents;
    return (await wc.capturePage()).toPNG().toString('base64'); }); fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64')); };
  await win.keyboard.press('Control+Comma');
  for (let i = 0; i < 40 && !(await panel('Boolean(window.desktopSettings && document.getElementById("environment")?.textContent)')); i++) await win.waitForTimeout(150);
  await win.waitForTimeout(400);
  const area = await app.evaluate(({ BrowserWindow, screen }) => ({ w: BrowserWindow.getAllWindows()[0].getContentSize(), d: screen.getPrimaryDisplay().size }));
  const want = require(`${ROOT}/panel-zoom`).panelZoom({ window: area.w, display: area.d });
  const auto = await zoomOf('settings.html');
  check(Math.abs(auto - want) < 0.01 && (area.d.width < 2560 || auto > 1.25), `automático: ${JSON.stringify(area)} → ${auto}`);
  check(Math.abs((await win.evaluate(() => window.devicePixelRatio)) - 1) < 0.01, 'a sala não muda');
  await panel('document.getElementById("tab-appearance").click()'); await win.waitForTimeout(400);
  check(await panel('document.getElementById("panel-zoom").value') === 'auto', 'na Aparência: Automático');
  await shot('config-auto');
  await panel('(()=>{const s=document.getElementById("panel-zoom");s.value="1.75";s.dispatchEvent(new Event("change",{bubbles:true}));})()'); await win.waitForTimeout(600);
  check(Math.abs((await zoomOf('settings.html')) - 1.75) < 0.01 && JSON.parse(fs.readFileSync(file)).panelZoom === 1.75, 'escolher 175% muda na hora e fica guardado');
  const fit = await panel('(()=>{const r=document.querySelector(".sheet").getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;})()');
  check(fit, 'o cartão cabe na janela');
  await press('-'); await win.waitForTimeout(500);
  check(Math.abs((await zoomOf('settings.html')) - 1.5) < 0.01 && await panel('document.getElementById("panel-zoom").value') === '1.5', 'Ctrl - diminui e a lista acompanha');
  await press('0'); await win.waitForTimeout(500);
  check(Math.abs((await zoomOf('settings.html')) - want) < 0.01 && await panel('document.getElementById("panel-zoom").value') === 'auto', 'Ctrl 0 volta ao automático');
  await panel('window.desktopSettings.close()').catch(() => {}); await win.waitForTimeout(500);
  const picking = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await picking;
  await picker.waitForSelector('#settings'); await picker.waitForTimeout(500);
  check(Math.abs((await zoomOf('picker.html')) - want) < 0.01, 'a escolha do que compartilhar também cresce');
  await picker.screenshot({ path: path.join(SHOTS, 'picker-auto.png') });
  await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

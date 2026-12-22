// Arquivos do chat no app do PC (Electron): o Bruno manda um zip e um PDF pelo
// navegador; no app, o zip baixa (inteiro) e o PDF abre no navegador do sistema.
// Mandar pelo app também chega.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://localhost:3002';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-appfiles-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ server: BASE, desktop: {} }));
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const bruno = await (await browser.newContext()).newPage();
  await bruno.goto(BASE); await bruno.fill('#nick', 'Bruno'); await bruno.click('#login-btn'); await bruno.waitForSelector('#app:not([hidden])');
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT], env: { ...process.env, WSS_USER_DATA: dir, WSS_SERVER: BASE } });
  try {
    const win = await app.firstWindow();
    const errors = []; win.on('pageerror', (e) => errors.push(e.message));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', 'Ana'); await win.click('#login-btn'); await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    const saved = path.join(dir, 'salvo.zip');
    await app.evaluate(({ shell, session }, target) => {
      globalThis.opened = []; shell.openExternal = async (url) => { globalThis.opened.push(url); };
      globalThis.done = null;
      session.defaultSession.on('will-download', (event, item) => { item.setSavePath(target); item.once('done', (e, state) => { globalThis.done = { state, name: item.getFilename() }; }); });
    }, saved);
    await bruno.setInputFiles('#chat-image-file', [
      { name: 'mapas.zip', mimeType: 'application/zip', buffer: Buffer.alloc(250000, 7) },
      { name: 'manual.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%fim') }]);
    await bruno.press('#chat-input', 'Enter');
    if (!(await win.evaluate(() => document.getElementById('app').classList.contains('show-chat')))) await win.keyboard.press('c');
    await win.locator('.chat-file', { hasText: 'mapas.zip' }).waitFor({ timeout: 10000 });
    await win.locator('.chat-file', { hasText: 'mapas.zip' }).locator('.chat-file-get').click();
    let done = null; for (let i = 0; i < 40 && !done; i += 1) { await sleep(150); done = await app.evaluate(() => globalThis.done); }
    check(done?.state === 'completed' && done.name === 'mapas.zip' && fs.statSync(saved).size === 250000, `o zip baixa inteiro, com o nome (${JSON.stringify(done)})`);
    await win.locator('.chat-file', { hasText: 'manual.pdf' }).locator('.chat-file-main').click(); await sleep(500);
    const opened = await app.evaluate(() => globalThis.opened);
    check(opened.length === 1 && /^http:\/\/localhost:3002\/chat-file\/[a-f0-9]{32}\/manual\.pdf$/.test(opened[0]), `o PDF abre no navegador do sistema (${opened})`);
    const res = await fetch(opened[0].replace('localhost', '127.0.0.1')); check(res.status === 200 && /pdf/.test(res.headers.get('content-type')), 'e o endereço abre lá, sem a sessão do app');
    check(await win.isVisible('#app') && app.windows().length >= 1, 'a sala continua na janela');
    await win.setInputFiles('#chat-image-file', { name: 'do app.txt', mimeType: 'text/plain', buffer: Buffer.from('oi') });
    await win.press('#chat-input', 'Enter');
    await bruno.locator('.chat-file', { hasText: 'do app.txt' }).waitFor({ timeout: 10000 });
    check(true, 'mandar pelo app chega no navegador');
    check(!errors.length, `sem erros (${errors.join(' ; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await app.close(); await browser.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK'); process.exit(failures ? 1 : 0);
})();

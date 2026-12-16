// A janela da Galeria no app: fica pronta (escondida) logo depois de entrar e o botão só mostra;
// fechar só esconde, e o que tocava para. Abre dentro da tela mesmo com o lugar salvo fora dela
// (fechada minimizada, o Windows diz -32000; ou um monitor que saiu), volta da minimizada pelo
// botão e abre de novo depois de fechada minimizada. Precisa do servidor (sh obs-env.sh).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('./playwright.cjs');
const ROOT = path.resolve(__dirname, '../..');
const BASE = `http://localhost:${process.env.WSS_PORT || '3002'}`;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, timeout = 8000) => { const end = Date.now() + timeout; for (;;) { const v = await fn().catch(() => null); if (v || Date.now() > end) return v; await sleep(150); } };

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gallery-win-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const errors = [];
  try {
    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(e.message));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    // O lugar salvo de quando foi fechada minimizada (no Windows, -32000).
    await win.evaluate(() => localStorage.setItem('wss-gallery-window', JSON.stringify({ w: 1000, h: 700, x: -32000, y: -32000 })));
    await win.fill('#nick', `Ana${Date.now() % 1000}`); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 3000 }).catch(() => {});
    const gallery = () => app.evaluate(({ BrowserWindow, screen }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && /\/gallery\.html(?:\?|$)/.test(x.webContents.getURL()));
      if (!w) return null;
      const b = w.getBounds();
      const inside = screen.getAllDisplays().some(({ workArea: a }) => b.x >= a.x - 10 && b.y >= a.y - 10 && b.x + b.width <= a.x + a.width + 10 && b.y + b.height <= a.y + a.height + 10);
      return { id: w.webContents.id, bounds: b, inside, minimized: w.isMinimized(), visible: w.isVisible(), focused: w.isFocused() };
    });
    const galleryDo = (fn) => app.evaluate(({ BrowserWindow }, f) => { BrowserWindow.getAllWindows().find((x) => !x.isDestroyed() && /\/gallery\.html(?:\?|$)/.test(x.webContents.getURL()))[f](); }, fn);

    // Pronta de antemão: escondida, sem aparecer sozinha.
    const ready = await until(async () => { const v = await gallery(); return v && !v.visible ? v : null; }, 10000);
    check(Boolean(ready), `logo depois de entrar, a Galeria fica pronta e escondida (${JSON.stringify(ready)})`);
    const page = app.windows().find((w) => /\/gallery\.html/.test(w.url()));
    const listed = page ? await page.waitForSelector('.gallery-body', { timeout: 5000 }).then(() => true, () => false) : false;
    check(listed, 'com a tela da Galeria já montada');
    await win.click('#btn-gallery');
    let g = await until(async () => { const v = await gallery(); return v && v.visible ? v : null; });
    check(g && ready && g.id === ready.id, 'o botão mostra a mesma janela, sem abrir outra');
    check(await win.getAttribute('#btn-gallery', 'aria-expanded') === 'true', 'e o botão fica aceso');
    check(g && g.inside, `lugar salvo fora da tela: abre no meio da tela (${JSON.stringify(g && g.bounds)})`);
    check(g && g.bounds.width === 1000 && g.bounds.height === 700, 'com o tamanho salvo');

    // Fechar só esconde: abre de novo na hora, a mesma janela.
    await galleryDo('close');
    const hiddenG = await until(async () => { const v = await gallery(); return v && !v.visible ? v : null; });
    check(hiddenG && hiddenG.id === g.id, 'fechar esconde a janela, sem destruir');
    check(await until(async () => (await win.getAttribute('#btn-gallery', 'aria-expanded')) === 'false'), 'e o botão apaga');
    await win.click('#btn-gallery');
    g = await until(async () => { const v = await gallery(); return v && v.visible ? v : null; });
    check(g && g.id === hiddenG.id, 'e o botão mostra de novo');

    // Minimizada: o botão traz de volta.
    await galleryDo('minimize');
    await until(async () => (await gallery())?.minimized);
    await win.bringToFront();
    await win.click('#btn-gallery');
    g = await until(async () => { const v = await gallery(); return v && !v.minimized ? v : null; });
    check(g && !g.minimized && g.visible, `minimizada: o botão traz a Galeria de volta (${JSON.stringify(g)})`);

    // Fechada minimizada: abre de novo, dentro da tela.
    await galleryDo('minimize');
    await until(async () => (await gallery())?.minimized);
    await galleryDo('close');
    await until(async () => !(await gallery())?.visible);
    const saved = await win.evaluate(() => localStorage.getItem('wss-gallery-window'));
    check(!/-32000/.test(saved || ''), `fechada minimizada: não guarda o lugar fora da tela (${saved})`);
    await win.click('#btn-gallery');
    // O gerenciador de janelas pode passar por outro lugar enquanto ela volta.
    g = await until(async () => { const v = await gallery(); return v && v.visible && v.inside ? v : null; });
    check(g && g.inside && !g.minimized, `e abre de novo pelo botão (${JSON.stringify(g && g.bounds)})`);
    check(!errors.length, `sem erros (${errors.join(' | ')})`);
  } finally {
    await Promise.race([app.close(), sleep(5000)]);
  }
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

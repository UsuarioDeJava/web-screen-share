// O aviso dos clipes por cima do jogo (desktop/clip-toast.js): com o app atrás, o atalho de
// clipe mostra no canto da tela o que acontece (salvando, salvo, erro), numa janelinha que não
// pega o foco nem o mouse; com a sala na frente, o aviso fica só na sala. Precisa do servidor
// (sh obs-env.sh). SHOTS=pasta tira a captura do aviso.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('./playwright.cjs');
const ROOT = path.resolve(__dirname, '../..');
const BASE = `http://localhost:${process.env.WSS_PORT || '3002'}`;
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, timeout = 8000) => { const end = Date.now() + timeout; for (;;) { const v = await fn().catch(() => null); if (v || Date.now() > end) return v; await sleep(120); } };

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-clip-toast-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const errors = [];
  try {
    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(e.message));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', `Ana${Date.now() % 1000}`); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 3000 }).catch(() => {});
    const room = (fn) => app.evaluate(({ BrowserWindow }, f) => { const w = BrowserWindow.getAllWindows().find((x) => /localhost:\d+\/$/.test(x.webContents.getURL())); w[f](); }, fn);
    // O atalho global de clipe (o app manda à sala como manda ao apertar a tecla).
    const clipKey = () => app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((x) => /localhost:\d+\/$/.test(x.webContents.getURL())).webContents.send('desktop:clip-key', { type: 'all' }); });
    const toastWin = async () => {
      const w = app.windows().find((p) => /clip-toast\.html$/.test(p.url()));
      if (!w) return null;
      const visible = await app.evaluate(({ BrowserWindow }) => { const t = BrowserWindow.getAllWindows().find((x) => /clip-toast\.html$/.test(x.webContents.getURL())); return t ? { visible: t.isVisible(), focusable: t.isFocusable(), top: t.isAlwaysOnTop(), bounds: t.getBounds() } : null; });
      const content = await w.evaluate(() => { const t = document.getElementById('toast'); return { hidden: t.hidden, state: t.dataset.state || '', text: document.getElementById('toast-text').textContent }; });
      return { page: w, ...visible, ...content };
    };

    // App atrás (minimizado): o atalho sem nada gravando avisa no canto da tela.
    await room('minimize');
    await sleep(500);
    await clipKey();
    let t = await until(async () => { const v = await toastWin(); return v && v.visible && !v.hidden ? v : null; });
    check(Boolean(t), 'app atrás: o aviso aparece no canto da tela');
    check(t && t.state === 'error' && t.text === 'Ligue o replay de uma transmissão para salvar clipes.', `com o erro de agora (${JSON.stringify(t && { state: t.state, text: t.text })})`);
    check(t && t.focusable === false && t.top, 'não pega o foco e fica por cima');
    const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().workArea);
    check(t && t.bounds.x + t.bounds.width <= area.x + area.width && t.bounds.x > area.x + area.width / 2 && t.bounds.y < area.y + 60, `no canto de cima, à direita (${JSON.stringify(t && t.bounds)})`);
    if (SHOTS && t) await t.page.screenshot({ path: path.join(SHOTS, 'clip-toast-error.png') });

    // Salvando e depois salvo: a janela troca o estado e some sozinha.
    await win.evaluate(() => window.wssDesktop.clipStatus({ state: 'saving', text: 'Salvando clipe…' }));
    t = await until(async () => { const v = await toastWin(); return v && v.state === 'saving' ? v : null; });
    check(t && t.text === 'Salvando clipe…' && t.visible, 'salvando: o aviso com a roda girando');
    if (SHOTS && t) await t.page.screenshot({ path: path.join(SHOTS, 'clip-toast-saving.png') });
    await win.evaluate(() => window.wssDesktop.clipStatus({ state: 'saving', text: 'Salvando clipe… 42%', progress: 42 }));
    t = await until(async () => { const v = await toastWin(); return v && v.text === 'Salvando clipe… 42%' ? v : null; });
    const bar = t && await t.page.evaluate(() => { const b = document.getElementById('toast-bar'); return { hidden: b.hidden, width: b.firstElementChild.style.width }; });
    check(bar && !bar.hidden && bar.width === '42%', `com quanto já foi: a frase e a barrinha (${JSON.stringify(bar)})`);
    if (SHOTS && t) await t.page.screenshot({ path: path.join(SHOTS, 'clip-toast-progress.png') });
    await win.evaluate(() => window.wssDesktop.clipStatus({ state: 'saved', text: 'Clipe de 30 s salvo.' }));
    t = await until(async () => { const v = await toastWin(); return v && v.state === 'saved' ? v : null; });
    check(t && t.text === 'Clipe de 30 s salvo.', 'salvo: troca no mesmo aviso');
    check(t && await t.page.evaluate(() => document.getElementById('toast-bar').hidden), 'sem a barrinha');
    if (SHOTS && t) await t.page.screenshot({ path: path.join(SHOTS, 'clip-toast-saved.png') });
    check(await until(async () => { const v = await toastWin(); return v && !v.visible; }, 6000), 'some sozinho');

    // Sala na frente: o aviso fica só na sala.
    await room('restore');
    await room('focus');
    await sleep(500);
    await clipKey();
    const notice = await until(() => win.evaluate(() => [...document.querySelectorAll('#notices .notice-error .notice-text')].map((n) => n.textContent).join('|')));
    check(/Ligue o replay de uma transmissão/.test(notice || ''), `sala na frente: o aviso na sala (${notice})`);
    await sleep(500);
    t = await toastWin();
    check(!t || !t.visible, 'e nada no canto da tela');
    check(!errors.length, `sem erros (${errors.join(' | ')})`);
  } finally {
    await Promise.race([app.close(), sleep(5000)]);
  }
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

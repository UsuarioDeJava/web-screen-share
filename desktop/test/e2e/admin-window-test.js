// A administração no app do PC: abre numa janela dele, já com a conta de quem clicou e na língua
// do app, sem a ponte da sala; clicar de novo traz a mesma janela; o backup baixa por ela; a
// conta Admin, entrando pela sala, vai direto para o painel. E o rodapé da lista: a bolinha da
// conexão na foto, sem nada por cima dos botões, até com a lista estreita. Servidor próprio.
//   SHOTS=/pasta guarda as fotos.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createRoomServer } = require('../helpers/room-server.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(100); } return v; };
// O rodapé: a bolinha encostada na foto, e o nome e os botões sem encostar um no outro.
const foot = (page) => page.evaluate(() => {
  const r = (id) => document.getElementById(id).getBoundingClientRect();
  const face = r('me-avatar'), dot = r('conn-dot'), name = r('me-name'), box = document.querySelector('.me').getBoundingClientRect();
  const btns = [...document.querySelectorAll('.me .icon-btn')].filter((b) => b.getClientRects().length).map((b) => b.getBoundingClientRect());
  return { ok: document.getElementById('conn-dot').classList.contains('ok'), color: getComputedStyle(document.getElementById('conn-dot')).backgroundColor,
    onFace: dot.left >= face.left + face.width / 2 && dot.left < face.right && dot.top < face.bottom && dot.bottom >= face.bottom - 2,
    text: document.getElementById('conn-text').getBoundingClientRect().width, name: Math.round(name.width), gap: Math.round(btns[0].left - name.right), out: btns.some((b) => b.right > box.right), width: Math.round(box.width) };
});

(async () => {
  const room = await createRoomServer({ accounts: true });
  await room.account('UsuarioDeNomeComprido', { admin: true });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-adm-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ server: room.base, language: 'es', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT], env: { ...process.env, WSS_USER_DATA: dir, WSS_SERVER: room.base } });
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  try {
    const win = await app.firstWindow();
    const errors = []; win.on('pageerror', (e) => errors.push(`sala: ${e.message}`));
    const login = async (nick, password) => { await win.waitForSelector('#login-form', { timeout: 20000 }); await win.fill('#nick', nick); await win.fill('#password', password); await win.click('#login-btn'); };
    await login('UsuarioDeNomeComprido', 'senha-UsuarioDeNomeComprido');
    await win.waitForSelector('#app:not([hidden])'); await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await app.evaluate(({ shell }) => { globalThis.opened = []; shell.openExternal = async (url) => { globalThis.opened.push(url); }; });
    if (!(await win.evaluate(() => document.getElementById('app').classList.contains('sidebar-docked')))) { await win.click('#btn-people'); await win.click('.sidebar .sidebar-close').catch(() => {}); }
    await sleep(500);
    let f = await foot(win);
    check(f.ok && f.onFace && f.text <= 1 && f.gap >= 0 && !f.out, `rodapé: a bolinha na foto, sem texto e sem nada por cima (${JSON.stringify(f)})`);
    if (SHOTS) await win.locator('.me').screenshot({ path: `${SHOTS}/rodape.png` });
    await win.evaluate(() => document.getElementById('app').style.setProperty('--sidebar-w', '200px')); await sleep(300);
    f = await foot(win);
    check(f.gap >= 0 && !f.out && f.name > 20, `com a lista estreita também (${JSON.stringify(f)})`);
    if (SHOTS) await win.locator('.me').screenshot({ path: `${SHOTS}/rodape-estreito.png` });

    // O painel.
    const [panel] = await Promise.all([app.waitForEvent('window', { timeout: 10000 }), win.click('#btn-admin')]);
    panel.on('pageerror', (e) => errors.push(`painel: ${e.message}`));
    await panel.waitForSelector('[role=tab]', { timeout: 10000 });
    check(new URL(panel.url()).pathname.replace(/\/$/, '') === '/admin' && !(await app.evaluate(() => globalThis.opened.length)), `o painel abre numa janela do app (${panel.url()})`);
    check(await panel.locator('#admin').innerText().then((t) => t.includes('UsuarioDeNomeComprido')), 'e já entra com a conta de quem clicou');
    check(await panel.evaluate(() => typeof window.wssDesktop === 'undefined' && window.opener === null), 'sem a ponte da sala');
    check(await panel.locator('#admin h1, .admin-title').first().innerText() === 'Administración', `na língua do app (${await panel.locator('#admin h1, .admin-title').first().innerText()})`);
    if (SHOTS) await panel.screenshot({ path: `${SHOTS}/painel.png` });
    const count = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => /\/admin/.test(w.webContents.getURL())).length);
    await win.evaluate(() => document.getElementById('btn-admin').click()); await sleep(700);
    check(await count() === 1, 'clicar de novo traz a mesma janela');
    await panel.close(); await until(async () => await count() === 0);

    // A conta Admin entra pela sala e vai para o painel, já dentro.
    await win.evaluate(() => document.getElementById('btn-leave').click());
    await win.locator('.img-menu-item, dialog[open] .btn').first().click({ timeout: 1200 }).catch(() => {});
    const [root] = await Promise.all([app.waitForEvent('window', { timeout: 15000 }), login('Admin', 'senha-do-teste-0001')]);
    root.on('pageerror', (e) => errors.push(`painel: ${e.message}`));
    await root.waitForSelector('[role=tab]', { timeout: 10000 });
    const who = await root.locator('#admin').innerText();
    check(/: Admin/.test(who) && !who.includes('Cuenta: UsuarioDeNomeComprido') && !root.url().includes('#'), `a conta Admin entra pela sala e o painel já abre com ela (${who.match(/Cuenta: .*/)?.[0]})`);
    check(await until(() => win.evaluate(() => localStorage.getItem('wss-session') === null && !document.getElementById('login').hidden)), 'a sessão dela não fica na sala');
    check(/otra ventana/.test(await win.locator('#login-error').innerText()), `e a sala diz onde abriu (${await win.locator('#login-error').innerText()})`);
    const saved = path.join(dir, 'b.tar.gz');
    await app.evaluate(({ session }, target) => { globalThis.done = null; session.defaultSession.on('will-download', (e, item) => { item.setSavePath(target); item.once('done', (x, state) => { globalThis.done = state; }); }); }, saved);
    await root.getByRole('tab').nth(6).click();
    await root.getByRole('button', { name: 'Descargar copia' }).click();
    check(await until(() => app.evaluate(() => globalThis.done)) === 'completed' && fs.statSync(saved).size > 300, 'o backup baixa por essa janela');
    check(!errors.length, `sem erros (${errors.join(' ; ')})`);

    // No navegador: a conexão cai e volta, no computador e no celular.
    const pages = [];
    for (const [nick, viewport] of [['Bia', { width: 1280, height: 800 }], ['Dan', { width: 390, height: 760 }]]) {
      await room.account(nick);
      const page = await (await browser.newContext({ viewport })).newPage(); await page.addInitScript(() => localStorage.setItem('wss-sidebar-docked', '1'));
      await page.goto(room.base); await page.fill('#nick', nick); await page.fill('#password', `senha-${nick}`); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])');
      await page.locator('#consent-no').click({ timeout: 1200 }).catch(() => {});
      pages.push(page);
    }
    const [bia, dan] = pages;
    const phone = () => dan.evaluate(() => { const d = document.getElementById('conn-dot').getBoundingClientRect(), t = document.getElementById('conn-text'); return { dot: d.width, ok: document.getElementById('conn-dot').classList.contains('ok'), text: t.getBoundingClientRect().width > 5 ? t.textContent : '', over: document.documentElement.scrollWidth - innerWidth }; });
    const up = await phone();
    check(up.dot === 8 && up.ok && !up.text && up.over <= 0, `celular: só o ponto (${JSON.stringify(up)})`);
    await room.stop();
    await until(() => bia.evaluate(() => document.getElementById('conn-dot').classList.contains('err')), 8000);
    const down = await bia.evaluate(() => ({ dot: document.getElementById('conn-dot').className, top: !document.getElementById('topbar-conn').hidden }));
    check(/err/.test(down.dot) && down.top, `caiu: a bolinha muda e o topo avisa (${JSON.stringify(down)})`);
    if (SHOTS) await bia.locator('.me').screenshot({ path: `${SHOTS}/rodape-caiu.png` });
    await until(async () => !(await phone()).ok, 8000);
    const off = await phone();
    check(off.text === 'Reconectando…' && off.over <= 0, `celular: o texto aparece quando cai (${JSON.stringify(off)})`);
    if (SHOTS) await dan.screenshot({ path: `${SHOTS}/celular-caiu.png`, clip: { x: 0, y: 0, width: 390, height: 110 } });
    await room.start();
    check(await until(() => bia.evaluate(() => document.getElementById('conn-dot').classList.contains('ok')), 12000), 'voltou: a bolinha fica verde');
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await app.close().catch(() => {}); await browser.close(); await room.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK'); process.exit(failures ? 1 : 0);
})();

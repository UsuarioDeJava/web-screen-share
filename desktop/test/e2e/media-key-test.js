// A tecla de mídia (tocar/pausar) no app: pausa e continua o YouTube para a sala inteira, também com
// o app atrás de outra janela. A tecla chega pelo controle de mídia do sistema, como no Windows: aqui,
// o MPRIS do Linux (rodar com dbus-run-session, que abre um só para o teste). O player é de mentira,
// mas toca som, para o Chromium abrir a sessão de mídia. ANTES=<commit> usa os arquivos da sala de
// outra versão: a tecla ia para o iframe, que pausava só aqui, e a sala o fazia tocar de novo.
// Servidor próprio.
const fs = require('fs'); const os = require('os'); const path = require('path');
const { execFileSync } = require('child_process');
const { _electron: electron, chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const FAKE = fs.readFileSync(path.join(__dirname, 'youtube-fake.html'), 'utf8');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(80); } };

(async () => {
  const room = await createRoomServer();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-tecla-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: room.base, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ROOT], env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: room.base } });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    const setup = async (ctx, sound) => {
      await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: sound ? FAKE.replace('<script>', '<script>window.__som = true;</script><script>') : FAKE }));
      await ctx.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    };
    if (process.env.ANTES) for (const f of ['app.js', 'media-session.js', 'youtube-together.js', 'notices.js', 'festive.js', 'sounds.js', 'clip-names.js']) {
      const body = execFileSync('git', ['show', `${process.env.ANTES}:public/js/${f}`], { cwd: ROOT, maxBuffer: 1e8 });
      await app.context().route(`**/js/${f}*`, (route) => route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body }));
    }
    await setup(app.context(), true);
    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(e.message));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    if (process.env.ANTES) { await win.reload(); await win.waitForSelector('#login-form'); }
    await win.fill('#nick', 'Ana'); await win.click('#login-btn'); await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 760 } }); await setup(ctx, false);
    const bia = await ctx.newPage(); await bia.goto(room.base); await bia.fill('#nick', 'Bia'); await bia.click('#login-btn'); await bia.waitForSelector('#app:not([hidden])');
    await bia.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});

    await win.click('#btn-share-more'); await win.locator('.img-menu button', { hasText: 'YouTube' }).click();
    await win.waitForSelector('.tile-yt'); await win.fill('.tile-yt input', 'https://youtu.be/aaaaaaaaaa1'); await win.press('.tile-yt input', 'Enter');
    await win.waitForSelector('.tile-yt iframe'); await bia.waitForSelector('.tile-yt iframe');
    const fake = async (page) => { const f = page.frames().find((x) => /embed/.test(x.url())); return f ? f.evaluate(() => ({ state: window.__fake.state, external: window.__fake.external || 0 })) : null; };
    await until(async () => (await fake(win))?.state === 1 && (await fake(bia))?.state === 1);
    await sleep(2500);
    const paused = (page) => page.evaluate(() => document.querySelector('.tile-yt').classList.contains('is-paused'));
    const bus = (...args) => execFileSync('gdbus', ['call', '--session', ...args]).toString();
    const player = () => (/org\.mpris\.MediaPlayer2\.chromium[^']*/.exec(bus('--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.ListNames')) || [])[0];
    check(await until(() => player(), 8000), 'o app aparece no controle de mídia do sistema');
    const key = () => bus('--dest', player(), '--object-path', '/org/mpris/MediaPlayer2', '--method', 'org.mpris.MediaPlayer2.Player.PlayPause');
    key();
    const stopped = await until(async () => (await paused(win)) && (await paused(bia)) && (await fake(bia)).state === 2);
    const mine = await fake(win);
    check(stopped && mine.state === 2, `a tecla pausa para a sala inteira (${JSON.stringify(mine)}, pausado: ${await paused(win)})`);
    if (process.env.ANTES) { await sleep(3500); console.log('     antes: depois de 3,5 s', JSON.stringify(await fake(win)), 'na sala, pausado:', await paused(bia)); throw new Error('fim do ANTES'); }
    await sleep(3500);
    check((await fake(win)).state === 2 && await paused(bia), 'e continua pausado');
    key();
    check(await until(async () => !(await paused(win)) && !(await paused(bia)) && (await fake(win)).state === 1 && (await fake(bia)).state === 1), 'a tecla de novo continua para todos');
    // Com outra janela na frente (a sala sem foco).
    await app.evaluate(({ BrowserWindow }) => { const w = new BrowserWindow({ width: 500, height: 400 }); w.loadURL('data:text/html,outra'); w.focus(); });
    await sleep(1200);
    check(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => /^data:/.test(w.webContents.getURL()) && w.isFocused())), 'com outra janela na frente');
    key(); check(await until(async () => (await paused(bia)) && (await fake(win)).state === 2), 'a tecla pausa');
    key(); check(await until(async () => !(await paused(bia)) && (await fake(win)).state === 1), 'e continua');
    const shown = await win.evaluate(() => ({ title: navigator.mediaSession.metadata?.title, state: navigator.mediaSession.playbackState }));
    check(/Vídeo aaaaaaaaaa1/.test(shown.title || '') && shown.state === 'playing', `o Windows mostra o vídeo (${JSON.stringify(shown)})`);
    // Fechou o YouTube: a tecla não faz nada e nada fica no controle de mídia.
    await win.locator('.tile-yt').hover(); await win.locator('.tile-yt .close-btn').click(); await win.waitForSelector('.tile-yt', { state: 'detached' });
    check(await until(() => win.evaluate(() => navigator.mediaSession.metadata === null)), 'fechado, sai do controle de mídia');
    check(!errors.length, `sem erros na página (${errors.join('; ')})`);
  } catch (e) { check(Boolean(process.env.ANTES), `erro: ${e.stack}`); }
  await app.close().catch(() => {}); await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

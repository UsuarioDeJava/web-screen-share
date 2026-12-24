// O YouTube no app do PC (Electron), com o teclado e o mouse do sistema (xdotool): Ctrl+V sem campo
// nenhum em foco e uma miniatura arrastada da janela de um navegador para dentro da do app, como do
// site do YouTube. O player é o falso (youtube-fake.html). Roda com with-wm.sh; servidor próprio.
const { execFileSync } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { _electron: electron, chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const FAKE = fs.readFileSync(path.join(__dirname, 'youtube-fake.html'), 'utf8');
const SHOTS = process.env.SHOTS || null;
const V = ['aaaaaaaaaa1', 'bbbbbbbbbb2', 'cccccccccc3', 'dddddddddd4'];
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(80); } return v; };
const x = (...args) => execFileSync('xdotool', args.map(String)).toString().trim();
// Uma página com miniaturas como as do site: um link com uma imagem dentro.
const SITE = `<!doctype html><title>Site de vídeos</title><body style="margin:0;background:#fff">${[V[2], V[3]].map((id) => `<a href="https://www.youtube.com/watch?v=${id}&pp=ygUEdGVzdA%3D%3D"><img alt="Um vídeo" width="300" height="168" style="display:block;margin:20px" src="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='300' height='168'><rect width='300' height='168' fill='teal'/></svg>"></a>`).join('')}<a href="https://exemplo.com/a" style="display:block;margin:20px;font:24px sans-serif">Outro link</a>`;

(async () => {
  const room = await createRoomServer();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-ytapp-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ server: room.base, desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT], env: { ...process.env, WSS_USER_DATA: dir, WSS_SERVER: room.base } });
  const site = await chromium.launch({ headless: false, args: ['--no-proxy-server', '--window-position=0,0', '--window-size=420,640'] });
  const errors = [];
  try {
    await app.context().route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
    await app.context().route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    const win = await app.firstWindow(); win.on('pageerror', (e) => errors.push(e.message));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', 'Ana'); await win.click('#login-btn'); await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    const page = await (await site.newContext({ viewport: null })).newPage();
    await page.setContent(SITE);
    // Lado a lado: o site na esquerda, o app na direita.
    const [sw, sh] = x('getdisplaygeometry').split(' ').map(Number);
    await app.evaluate(({ BrowserWindow }, b) => { const w = BrowserWindow.getAllWindows().find((n) => n.isVisible()); w.unmaximize(); w.setBounds(b); w.focus(); }, { x: 440, y: 0, width: sw - 440, height: sh });
    await sleep(800);
    const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((n) => n.isVisible()).getContentBounds());
    const yt = () => win.evaluate(() => { const t = document.querySelector('.tile-yt:not([hidden])'); return t && { video: /embed\/([\w-]{11})/.exec(t.querySelector('iframe')?.src || '')?.[1] || null, queue: Number(t.querySelector('.yt-queue-count').textContent) || 0 }; });
    const from = async (n) => page.evaluate((i) => { const r = document.querySelectorAll('a')[i].getBoundingClientRect(); return { x: Math.round(screenX + r.left + 60), y: Math.round(screenY + (outerHeight - innerHeight) + r.top + r.height / 2) }; }, n);
    // Segura no site, anda até o meio do app e, com hold, só solta depois da foto.
    const drag = async (n, shot) => {
      const a = await from(n), b = { x: bounds.x + Math.round(bounds.width / 2), y: bounds.y + Math.round(bounds.height / 2) };
      x('mousemove', a.x, a.y); await sleep(150); x('mousedown', 1); await sleep(150);
      for (let i = 1; i <= 14; i += 1) { x('mousemove', Math.round(a.x + (b.x - a.x) * i / 14), Math.round(a.y + (b.y - a.y) * i / 14)); await sleep(45); }
      const over = await until(() => win.evaluate(() => document.querySelector('.yt-drop.is-on')?.textContent || (document.querySelector('#chat.drop-target') ? 'chat' : null)), 2500);
      if (shot && SHOTS) await win.screenshot({ path: `${SHOTS}/${shot}.png` });
      x('mousemove', b.x + 4, b.y + 4); await sleep(80); x('mouseup', 1);
      return over;
    };
    const toast = (text) => until(() => win.evaluate((t) => [...document.querySelectorAll('#notices .notice-text')].some((n) => n.textContent === t), text), 4000);

    // Sem YouTube aberto, o chat fica no meio da sala: largar em cima dele também abre um.
    const first = await drag(0);
    check(first === 'chat', `sem nada na tela, o chat no meio acende com a miniatura em cima (${first})`);
    check((await until(async () => { const s = await yt(); return s?.video ? s : null; }))?.video === V[2], 'largado, abre o YouTube com o vídeo');

    // Ctrl+V do teclado do sistema, com o foco em nada.
    await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), `https://youtu.be/${V[0]}?si=abc`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((n) => n.isVisible()).focus());
    await win.evaluate(() => document.activeElement?.blur()); await sleep(300);
    x('key', 'ctrl+v');
    check((await until(async () => { const s = await yt(); return s?.queue === 1 ? s : null; }))?.video === V[2] && await toast('Vídeo adicionado à fila.'), 'Ctrl+V sem campo em foco põe na fila, sem trocar o vídeo');
    // Depois de clicar no vídeo (o foco vai para o quadro).
    await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), `https://www.youtube.com/watch?v=${V[1]}`);
    await win.locator('.tile-yt .yt-shield').click(); await sleep(300);
    x('key', 'ctrl+v');
    check((await until(async () => { const s = await yt(); return s?.queue === 2 ? s : null; }))?.queue === 2, 'e depois de clicar no vídeo');

    check(await drag(1, 'yt-app-largar') === 'Solte para adicionar à fila', 'vendo um YouTube, o aviso é o da fila');
    check((await until(async () => { const s = await yt(); return s?.queue === 3 ? s : null; }))?.video === V[2], 'largado, vai para a fila');
    check(await drag(2) === 'Solte para adicionar à fila', 'um link qualquer só dá para conhecer ao largar');
    check(await toast('Esse não é um link de vídeo do YouTube.'), 'outro link só avisa');
    check((await yt())?.queue === 3 && await win.evaluate(() => location.pathname === '/' && Boolean(document.querySelector('#app:not([hidden])'))), 'e a janela continua na sala');
    check(!(await win.evaluate(() => Boolean(document.querySelector('.yt-drop.is-on')))), 'o aviso some');
    check(!errors.length, `sem erros (${errors.join(' ; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await site.close(); await app.close(); await room.close(); fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK'); process.exit(failures ? 1 : 0);
})();

// Mouse automático e passagem de monitor por coordenada, com o app dos dois lados: a Ana
// transmite a Ativa num PC com dois monitores (de mentira: WSS_FAKE_DISPLAYS numa tela larga
// do Xvfb) e libera mouse e teclado; o Bruno controla pelo app, em outra tela (o app dele
// mexe no mouse dele pelo xdotool).
//  - O botão começa no automático; por coordenada, encostar na borda e esperar passa o mouse
//    da Ana para o monitor vizinho (a camada vai junto) e o mouse do Bruno vai para o mesmo
//    lugar da imagem.
//  - Um jogo da Ana prende o mouse: o Bruno fica preso sozinho e manda movimento; o jogo
//    solta: volta para coordenada sozinho.
//  - O botão ainda escolhe à mão (coordenada não passa de monitor).
// Rode com DISPLAY numa tela de 3520×1080 (a da Ana) e WSS_VIEWER_DISPLAY na do Bruno.
const { _electron: electron } = require('./playwright.cjs');
const { execFileSync, spawn } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
const OUT = process.env.WSS_E2E_OUT || '/tmp/wss-e2e';
const VIEWER = process.env.WSS_VIEWER_DISPLAY || ':98';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pointerOn = (display) => {
  const out = execFileSync('xdotool', ['getmouselocation', '--shell'], { encoding: 'utf8', env: { ...process.env, DISPLAY: display } });
  return { x: Number(/X=(-?\d+)/.exec(out)[1]), y: Number(/Y=(-?\d+)/.exec(out)[1]) };
};
const DISPLAYS = [
  { id: 101, bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
  { id: 777, bounds: { x: 1920, y: 0, width: 1600, height: 900 } }, // mesma proporção: sem faixas pretas
];
async function until(fn, ms = 5000) {
  for (let t = 0; t < ms; t += 100) { if (await fn()) return true; await sleep(100); }
  return false;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const wm = spawn('openbox', [], { env: { ...process.env, DISPLAY: VIEWER }, stdio: 'ignore' });
  await sleep(800);
  const launch = async (nick, display, extra = {}) => {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), `wss-${nick}-`));
    fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
    const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
      env: { ...process.env, DISPLAY: display, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', ...extra } });
    const win = await app.firstWindow();
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', nick); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])');
    return { app, win, userData };
  };
  const errors = [];
  const ana = await launch('Ana', process.env.DISPLAY, { WSS_FORCE_OVERLAY: '1', WSS_FAKE_SYSTEM_CURSOR: '1', WSS_FAKE_CURSOR_SHAPE: 'default',
    WSS_FAKE_WINDOW_AUDIO: '1', WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264,
    WSS_FAKE_GAMES: 'Jogo de teste', WSS_FAKE_FOLLOW_RECTS: '[[0,0,1920,1080]]', WSS_FAKE_DISPLAYS: JSON.stringify(DISPLAYS) });
  const bruno = await launch('Bruno', VIEWER);
  ana.win.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  bruno.win.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await ana.win.waitForTimeout(800);

  // A Ana transmite a Ativa.
  const pickerP = ana.app.waitForEvent('window');
  await ana.win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.group[data-kind="screen"] .source.special-follow', { timeout: 20000 });
  await picker.click('.source.special-follow');
  await picker.click('#share');
  await bruno.win.waitForFunction(() => [...document.querySelectorAll('.tile')].some((t) => t.dataset.route === 'relay' && t.querySelector('video')?.videoWidth > 0), null, { timeout: 25000 });
  const overlayBounds = () => ana.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()
    .filter((w) => /marcações/.test(w.getTitle())).map((w) => w.getBounds())[0] || null);
  check(Boolean(await until(async () => (await overlayBounds())?.width === 1920)), `a camada da Ana cobre o monitor da esquerda (${JSON.stringify(await overlayBounds())})`);

  // A Ana libera mouse e teclado.
  await ana.win.locator('#user-list li', { hasText: 'Bruno' }).locator('.grant-btn').evaluate((b) => b.click());
  const person = ana.win.locator('#control-list .control-person', { hasText: 'Bruno' });
  await person.waitFor({ timeout: 5000 });
  for (const label of ['Teclado', 'Mouse']) {
    const box = person.locator('label', { hasText: label }).locator('input');
    if (!(await box.isChecked())) await box.check();
  }
  await person.locator('button', { hasText: 'Permitir' }).click();
  await sleep(800);
  await ana.win.keyboard.press('Escape');

  // O Bruno controla: o botão começa no automático, por coordenada.
  const win = bruno.win;
  const tile = win.locator('.tile[data-route="relay"]').first();
  await tile.locator('.tile-media').hover();
  await tile.locator('.control-btn:not([hidden])').waitFor({ timeout: 8000 });
  await tile.locator('.control-btn').click();
  await tile.locator('.tile-media').hover();
  await tile.locator('.mouse-btn:not([hidden])').waitFor({ timeout: 5000 });
  const label = () => tile.evaluate((n) => n.querySelector('.mouse-btn').getAttribute('aria-label'));
  check(await label() === 'Mouse automático', `o botão começa no automático (${await label()})`);
  const content = await tile.evaluate((n) => {
    const v = n.querySelector('video'), r = v.getBoundingClientRect();
    const scale = Math.min(r.width / (v.videoWidth || 16), r.height / (v.videoHeight || 9));
    const w = (v.videoWidth || 16) * scale, h = (v.videoHeight || 9) * scale;
    return { x: r.left + (r.width - w) / 2, y: r.top + (r.height - h) / 2, w, h };
  });
  const at = (fx, fy) => ({ x: content.x + fx * content.w, y: content.y + fy * content.h });
  let p = at(0.3, 0.4); await win.mouse.move(p.x, p.y); await sleep(100);
  p = at(0.5, 0.5); await win.mouse.move(p.x, p.y); await sleep(500);
  const mid = pointerOn(process.env.DISPLAY);
  check(Math.abs(mid.x - 960) <= 4 && Math.abs(mid.y - 540) <= 4, `por coordenada, o mouse da Ana vai para o meio do monitor (${mid.x},${mid.y})`);

  // Encosta na borda direita e espera: passa para o monitor da direita.
  await win.evaluate(() => { window.__moves = []; document.addEventListener('pointermove', (e) => window.__moves.push({ x: e.clientX, y: e.clientY })); });
  for (const fx of [0.8, 0.9, 0.97]) { p = at(fx, 0.5); await win.mouse.move(p.x, p.y); await sleep(30); }
  await win.mouse.move(content.x + content.w - 0.5, content.y + content.h * 0.5);
  check(await until(async () => (await overlayBounds())?.x === 1920, 3000), `a camada da Ana vai para o monitor da direita (${JSON.stringify(await overlayBounds())})`);
  const crossed = pointerOn(process.env.DISPLAY);
  check(crossed.x === 1936 && Math.abs(crossed.y - 540) <= 4, `o mouse da Ana passou para o monitor da direita, na mesma altura (${crossed.x},${crossed.y})`);
  // O mouse do Bruno foi para o mesmo lugar da imagem nova (perto da esquerda do vídeo).
  const expectX = content.x + (16 / 1599) * content.w;
  const warped = await until(async () => (await win.evaluate(() => window.__moves.at(-1))).x < content.x + content.w * 0.5, 2000);
  const last = await win.evaluate(() => window.__moves.at(-1));
  check(warped && Math.abs(last.x - expectX) <= 4, `o mouse do Bruno vai para o mesmo lugar da imagem nova (${last.x.toFixed(1)} × ${expectX.toFixed(1)})`);
  await sleep(700);
  const settled = pointerOn(process.env.DISPLAY);
  check(Math.abs(settled.x - 1936) <= 3, `e o mouse da Ana fica lá, sem voltar para a borda (${settled.x},${settled.y})`);
  await win.screenshot({ path: path.join(OUT, 'auto-crossed.png') });

  // Um jogo da Ana prende o mouse logo depois de um clique do Bruno nele: o Bruno fica preso
  // sozinho (o clique é o gesto que o navegador exige) e manda movimento.
  const c = at(0.5, 0.5);
  await win.mouse.click(c.x, c.y); await sleep(200);
  await ana.app.evaluate(() => { process.env.WSS_FAKE_CURSOR_CAPTURED = '1'; process.env.WSS_FAKE_CURSOR_SHAPE = 'none'; });
  check(await until(() => win.evaluate(() => Boolean(document.pointerLockElement)), 3000), 'um jogo prende o mouse da Ana: o do Bruno fica preso sozinho');
  check(await tile.evaluate((n) => n.querySelector('.mouse-btn').classList.contains('active') && n.classList.contains('mouse-game')), 'e o automático está por movimento');
  const beforeGame = pointerOn(process.env.DISPLAY);
  for (let i = 1; i <= 20; i++) { await win.mouse.move(c.x + i * 5, c.y + i * 2); await sleep(16); }
  await sleep(500);
  const inGame = pointerOn(process.env.DISPLAY);
  check(inGame.x - beforeGame.x >= 50 && inGame.y - beforeGame.y >= 20, `no jogo, o movimento vai (${beforeGame.x},${beforeGame.y} → ${inGame.x},${inGame.y})`);

  // O jogo solta: volta para coordenada sozinho.
  await ana.app.evaluate(() => { process.env.WSS_FAKE_CURSOR_CAPTURED = '0'; process.env.WSS_FAKE_CURSOR_SHAPE = 'default'; });
  check(await until(async () => !(await win.evaluate(() => Boolean(document.pointerLockElement))), 3000), 'o jogo solta o mouse: o do Bruno é solto sozinho');
  check(!(await tile.evaluate((n) => n.querySelector('.mouse-btn').classList.contains('active'))) && await label() === 'Mouse automático', 'e o automático volta para coordenada');

  // À mão: coordenada não passa de monitor; o botão percorre os três.
  await tile.locator('.tile-media').hover();
  await tile.locator('.mouse-btn').click();
  check(await label() === 'Mouse por coordenada', 'um clique: coordenada');
  for (const fx of [0.2, 0.1, 0.03]) { p = at(fx, 0.5); await win.mouse.move(p.x, p.y); await sleep(30); }
  await win.mouse.move(content.x + 0.5, content.y + content.h * 0.5);
  await sleep(900);
  check((await overlayBounds())?.x === 1920, `por coordenada à mão, a borda não passa de monitor (${JSON.stringify(await overlayBounds())})`);
  await tile.locator('.tile-media').hover();
  await tile.locator('.mouse-btn').click();
  check(await label() === 'Mouse por movimento', 'outro: movimento');
  await tile.locator('.mouse-btn').click();
  check(await label() === 'Mouse automático', 'e de volta ao automático');
  // No automático, a borda da esquerda volta para o monitor da esquerda.
  for (const fx of [0.2, 0.1, 0.03]) { p = at(fx, 0.5); await win.mouse.move(p.x, p.y); await sleep(30); }
  await win.mouse.move(content.x + 0.5, content.y + content.h * 0.5);
  check(await until(async () => (await overlayBounds())?.x === 0, 3000), `e a borda da esquerda volta para o monitor da esquerda (${JSON.stringify(await overlayBounds())})`);
  const back = pointerOn(process.env.DISPLAY);
  check(back.x === 1903, `com o mouse da Ana perto da direita do monitor da esquerda (${back.x},${back.y})`);

  const log = fs.readFileSync(path.join(ana.userData, 'activity-log.json'), 'utf8');
  check(/o mouse passou para a tela 777/.test(log) && !/bloqueada por excesso/.test(log), 'o log da Ana registra a passagem, sem bloqueio');
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await bruno.app.close();
  await ana.app.close();
  wm.kill();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

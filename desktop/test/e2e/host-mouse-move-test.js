// Mouse por movimento com o app de quem transmite recebendo o controle de verdade: a Ana
// transmite pelo app (captura nativa, com a camada) e libera mouse e teclado; o Bruno, no
// navegador, controla por movimento. O mouse da Ana tem que andar, sem pausa por engano e
// sem o controle cair; o do Bruno é desenhado na sala onde o da Ana está, sem esperar o
// vídeo (nem a posição voltar de lá); de volta para coordenada, continua visível.
// Precisa do xdotool (no Linux é ele que mexe no mouse) e de dois displays: o app no
// DISPLAY e o navegador do Bruno em WSS_VIEWER_DISPLAY (senão o mouse preso do Bruno e o
// xdotool brigam pelo mesmo ponteiro).
const { _electron: electron, chromium } = require('./playwright.cjs');
const { execFileSync } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
const OUT = process.env.WSS_E2E_OUT || '/tmp/wss-e2e';
const VIEWER_DISPLAY = process.env.WSS_VIEWER_DISPLAY || ':98';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pointer = () => {
  const out = execFileSync('xdotool', ['getmouselocation', '--shell'], { encoding: 'utf8' });
  return { x: Number(/X=(\d+)/.exec(out)[1]), y: Number(/Y=(\d+)/.exec(out)[1]) };
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  execFileSync('xdotool', ['mousemove', '400', '300']);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-host-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', WSS_FORCE_OVERLAY: '1', WSS_FAKE_SYSTEM_CURSOR: '1',
      WSS_FAKE_CURSOR_SHAPE: 'default', WSS_FAKE_WINDOW_AUDIO: '1',
      WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste' } });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await win.waitForTimeout(1200);

  const browser = await chromium.launch({ headless: false, env: { ...process.env, DISPLAY: VIEWER_DISPLAY },
    args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const bruno = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await bruno.goto('http://localhost:3002/'); await bruno.fill('#nick', 'Bruno'); await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');

  // A Ana transmite a tela pela captura nativa.
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.group[data-kind="screen"] .source', { timeout: 20000 });
  await picker.locator('.group[data-kind="screen"] .source').first().click();
  await picker.click('#share');
  await bruno.waitForFunction(() => [...document.querySelectorAll('.tile')].some((t) => t.dataset.route === 'relay' && t.querySelector('video')?.videoWidth > 0), null, { timeout: 25000 });

  // A Ana libera mouse e teclado para o Bruno, pelo painel.
  const brunoRow = win.locator('#user-list li', { hasText: 'Bruno' });
  await brunoRow.locator('.grant-btn').evaluate((b) => b.click());
  const person = win.locator('#control-list .control-person', { hasText: 'Bruno' });
  await person.waitFor({ timeout: 5000 });
  for (const label of ['Teclado', 'Mouse']) {
    const box = person.locator('label', { hasText: label }).locator('input');
    if (!(await box.isChecked())) await box.check();
  }
  await person.locator('button', { hasText: 'Permitir' }).click();
  await sleep(800);
  await win.keyboard.press('Escape');
  const toasts = [];
  await win.exposeFunction('__toast', (t) => toasts.push(t));
  await win.evaluate(() => new MutationObserver(() => { const t = document.getElementById('toast'); if (t && !t.hidden) window.__toast(t.textContent); })
    .observe(document.getElementById('toast'), { childList: true, characterData: true, subtree: true, attributes: true }));

  const overlay = app.windows().find((w) => /overlay\.html/.test(w.url()));
  // A camada da Ana desenha o mouse dela quando o do Windows sai da captura (um mouse só).
  const oneMouse = () => overlay.evaluate(() => Boolean(document.querySelector('.local-cursor:not([hidden]), .cursor.local')));
  const tile = bruno.locator('.tile[data-route="relay"]').first();
  await tile.locator('.tile-media').hover();
  await tile.locator('.control-btn:not([hidden])').waitFor({ timeout: 8000 });
  await tile.locator('.control-btn').click();
  await tile.locator('.tile-media').hover();
  await tile.locator('.mouse-btn:not([hidden])').waitFor({ timeout: 5000 });
  await sleep(400);
  check(await oneMouse(), 'por coordenada, o mouse da Ana sai da captura e fica só o do Bruno');
  await tile.locator('.mouse-btn').click(); // automático → coordenada
  await tile.locator('.mouse-btn').click(); // → movimento
  check(await tile.evaluate((n) => n.querySelector('.mouse-btn').getAttribute('aria-label')) === 'Mouse por movimento', 'o Bruno escolhe mouse por movimento');
  await sleep(400);
  check(await oneMouse(), 'por movimento, o mouse da Ana continua fora da captura');

  // Prende e mexe: o mouse da Ana anda.
  const box = await tile.locator('.tile-media').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await bruno.mouse.move(cx, cy);
  await bruno.mouse.down(); await bruno.mouse.up();
  await sleep(500);
  check(await bruno.evaluate(() => Boolean(document.pointerLockElement)), 'o clique prende o mouse do Bruno');
  const start = pointer();
  for (let i = 1; i <= 40; i++) { await bruno.mouse.move(cx + i * 4, cy + i * 2); await sleep(16); }
  await sleep(600);
  const moved = pointer();
  check(moved.x - start.x >= 100 && moved.y - start.y >= 50, `o mouse da Ana anda para a direita e para baixo (${start.x},${start.y} → ${moved.x},${moved.y})`);
  // O mouse do Bruno desenhado na sala: onde está e quantos pixels da tela por pixel de lá.
  const drawnAt = () => tile.evaluate((n) => {
    const node = n.querySelector('.lock-pointer');
    const m = node && !node.hidden && /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(node.style.transform);
    const v = n.querySelector('video'), r = v.getBoundingClientRect();
    const scale = Math.min(r.width / (v.videoWidth || 16), r.height / (v.videoHeight || 9));
    return m ? { x: Number(m[1]), y: Number(m[2]), perPixel: ((v.videoWidth || 16) * scale) / 1919 } : null;
  });
  const drawn1 = await drawnAt(), hostA = pointer();
  check(Boolean(drawn1), 'preso, o mouse do Bruno é desenhado em cima da transmissão');
  // Mais 100 × 50: o desenho anda o mesmo que o mouse da Ana, na escala do vídeo.
  for (let i = 1; i <= 10; i++) { await bruno.mouse.move(cx + 160 + i * 10, cy + 80 + i * 5); await sleep(16); }
  await sleep(600);
  const drawn2 = await drawnAt(), hostB = pointer();
  const expectX = (hostB.x - hostA.x) * (drawn2?.perPixel || 0), expectY = (hostB.y - hostA.y) * (drawn2?.perPixel || 0);
  check(drawn2 && Math.abs(drawn2.x - drawn1.x - expectX) <= 3 && Math.abs(drawn2.y - drawn1.y - expectY) <= 3,
    `o desenho fica onde o mouse da Ana está (${drawn2 && (drawn2.x - drawn1.x).toFixed(1)} × ${expectX.toFixed(1)}, ${drawn2 && (drawn2.y - drawn1.y).toFixed(1)} × ${expectY.toFixed(1)})`);
  // Com o app da Ana travado, o desenho já acompanha o mouse do Bruno: não espera a volta.
  const stall = app.evaluate(() => { const end = Date.now() + 700; while (Date.now() < end) { /* travado */ } });
  await sleep(60);
  const frozenHost = pointer();
  for (let i = 1; i <= 10; i++) { await bruno.mouse.move(cx + 260 - i * 10, cy + 130); await sleep(16); }
  const duringDrawn = await drawnAt(), duringHost = pointer();
  await stall;
  check(duringHost.x === frozenHost.x && duringDrawn && drawn2.x - duringDrawn.x >= 0.5 * 100 * drawn2.perPixel,
    `com o app da Ana travado, o desenho já anda ${duringDrawn && (drawn2.x - duringDrawn.x).toFixed(1)} px (o mouse de lá parado)`);
  await sleep(800);
  // Movimento contínuo por 3 s: nada de pausa por engano nem de controle revogado.
  let pausedSeen = false;
  const t0 = Date.now();
  let x = cx + 160, dir = -1, last = pointer();
  let steps = 0, stuck = 0;
  while (Date.now() - t0 < 3000) {
    x += dir * 6; if (x < cx - 160 || x > cx + 160) dir = -dir;
    await bruno.mouse.move(x, cy + 80 + (steps % 7)); await sleep(8);
    steps += 1;
    if (steps % 25 === 0) {
      const now = pointer(); if (now.x === last.x) stuck += 1; last = now;
      if (overlay && await overlay.evaluate(() => document.getElementById('control')?.classList.contains('paused')).catch(() => false)) pausedSeen = true;
    }
  }
  await sleep(500);
  check(!pausedSeen, 'a camada da Ana não entra em "Você está no mouse" por engano');
  check(stuck <= 1, `o mouse da Ana acompanha o tempo todo (${stuck} paradas em ${Math.floor(steps / 25)} olhadas)`);
  const stillControlling = await tile.evaluate((n) => n.classList.contains('is-controlling'));
  check(stillControlling && !toasts.some((t) => /revogado/i.test(t)), `o controle continua liberado (${JSON.stringify(toasts)})`);
  const log = fs.existsSync(path.join(userData, 'activity-log.json')) ? fs.readFileSync(path.join(userData, 'activity-log.json'), 'utf8') : '';
  check(!/bloqueada por excesso/.test(log), 'o app da Ana não bloqueou a concessão');
  await bruno.screenshot({ path: path.join(OUT, 'host-mouse-locked.png') });
  // O app da Ana fica ocupado por um instante (repassando o vídeo, por exemplo) enquanto o
  // Bruno mexe e clica: o que atrasou é descartado, mas o controle não cai.
  const busy = app.evaluate(() => { const end = Date.now() + 400; while (Date.now() < end) { /* ocupado */ } });
  for (let i = 0; i < 20; i++) { await bruno.mouse.move(cx + (i % 10) * 8, cy + 60); await sleep(10); }
  await bruno.mouse.down(); await bruno.mouse.up();
  await busy;
  await sleep(800);
  const beforeAgain = pointer();
  for (let i = 0; i < 20; i++) { await bruno.mouse.move(cx - 40 + i * 5, cy + 40); await sleep(16); }
  await sleep(400);
  const movedAgain = pointer();
  check(await tile.evaluate((n) => n.classList.contains('is-controlling')) && !toasts.some((t) => /revogado/i.test(t)),
    `com o app da Ana ocupado por um instante, o controle continua (${JSON.stringify(toasts)})`);
  check(movedAgain.x !== beforeAgain.x, `e o mouse da Ana volta a andar (${beforeAgain.x} → ${movedAgain.x})`);
  // Parou de mexer: a Ana mexendo no mouse dela ainda pausa o controle.
  await sleep(400);
  for (let i = 0; i < 5; i++) { execFileSync('xdotool', ['mousemove_relative', '--', '30', '0']); await sleep(30); }
  let paused = false;
  for (let i = 0; i < 10 && !paused; i++) { await sleep(60); paused = await overlay.evaluate(() => document.getElementById('control')?.classList.contains('paused')); }
  check(paused, 'a Ana mexendo no mouse dela ainda tem prioridade');
  await sleep(1800);

  // Esc solta; de volta para coordenada, o mouse do Bruno aparece e manda a posição.
  await bruno.keyboard.press('Escape'); await sleep(500);
  check(!(await bruno.evaluate(() => Boolean(document.pointerLockElement))), 'Esc solta o mouse do Bruno');
  check(!(await drawnAt()), 'solto, o desenho some');
  await tile.locator('.tile-media').hover();
  await tile.locator('.mouse-btn').click();
  check(await tile.evaluate((n) => n.querySelector('.mouse-btn').getAttribute('aria-label')) === 'Mouse automático', 'de volta para o automático, por coordenada');
  await bruno.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2); await sleep(500);
  check(await oneMouse(), 'e o mouse da Ana sai da captura de novo');
  await bruno.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25); await sleep(100);
  await bruno.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3); await sleep(500);
  const cursor = await tile.evaluate((n) => getComputedStyle(n.querySelector('.tile-media')).cursor);
  check(cursor && cursor !== 'none', `o mouse do Bruno aparece em cima da transmissão (${cursor.slice(0, 40)})`);
  // Um programa da Ana esconde o mouse dela: o do Bruno continua aparecendo.
  await app.evaluate(() => { process.env.WSS_FAKE_CURSOR_SHAPE = 'none'; });
  await sleep(400);
  await bruno.mouse.move(box.x + box.width * 0.35, box.y + box.height * 0.35); await sleep(400);
  const hiddenThere = await tile.evaluate((n) => getComputedStyle(n.querySelector('.tile-media')).cursor);
  check(hiddenThere && hiddenThere !== 'none', `com o mouse de lá escondido, o do Bruno continua aparecendo (${hiddenThere.slice(0, 30)})`);
  await app.evaluate(() => { process.env.WSS_FAKE_CURSOR_SHAPE = 'default'; });
  const at = pointer();
  await bruno.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6); await sleep(600);
  const after = pointer();
  check(after.x > at.x && after.y > at.y, `por coordenada, o mouse da Ana vai para o ponto (${at.x},${at.y} → ${after.x},${after.y})`);

  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// Prévia direta da captura nativa: quanto ela demora para mostrar uma mudança na tela. Um
// quadrado na sala troca de cor e a prévia (que mostra a tela) é lida quadro a quadro até a cor
// nova aparecer. Sem a camada de marcações forçada: no Xvfb, sem compositor, ela cobre a tela.
const { _electron: electron } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

async function openApp() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-lag-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const env = { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', WSS_FAKE_WINDOW_AUDIO: '1',
    WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste' };
  delete env.WSS_FORCE_OVERLAY;
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT], env });
  const win = await app.firstWindow();
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.waitForTimeout(1200);
  return { app, win };
}
async function pick(app, win, group) {
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector(`.group[data-kind="${group}"] .source`, { timeout: 20000 });
  await picker.locator(`.group[data-kind="${group}"] .source`).first().click();
  await picker.click('#share');
}
const ownPreview = (win, route) => win.waitForFunction((want) => {
  const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
  const v = tile && tile.querySelector('video');
  return tile && !tile.hidden && tile.dataset.obsRoute === want && v && v.readyState >= 2 && v.videoWidth > 0;
}, route, { timeout: 20000 }).then(() => true, () => false);

(async () => {
  const { app, win } = await openApp();
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await pick(app, win, 'screen');
  check(await ownPreview(win, 'captura'), 'tela: a prévia vem direto da tela');
  const lag = await win.evaluate(async () => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const v = tile.querySelector('video');
    const mark = document.createElement('div');
    mark.style.cssText = 'position:fixed;left:0;top:0;width:240px;height:240px;z-index:2147483647;background:#f0f';
    document.body.append(mark);
    // Acha o quadrado na imagem: o ponto magenta mais em cima e à esquerda (a cópia dentro da
    // própria prévia fica mais para dentro).
    await new Promise((r) => setTimeout(r, 400));
    const scan = document.createElement('canvas'); scan.width = v.videoWidth / 4; scan.height = v.videoHeight / 4;
    const sctx = scan.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(v, 0, 0, scan.width, scan.height);
    const px = sctx.getImageData(0, 0, scan.width, scan.height).data;
    let best = null;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i] > 200 && px[i + 1] < 80 && px[i + 2] > 200) { const x = (i / 4) % scan.width, y = Math.floor(i / 4 / scan.width); if (!best || x + y < best.x + best.y) best = { x, y }; }
    }
    if (!best) { mark.remove(); return { error: 'quadrado não encontrado na prévia' }; }
    const sx = best.x * 4 + 30, sy = best.y * 4 + 30;
    const canvas = document.createElement('canvas'); canvas.width = 1; canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const bright = () => { ctx.drawImage(v, sx, sy, 1, 1, 0, 0, 1, 1); return ctx.getImageData(0, 0, 1, 1).data[1] > 128; };
    mark.style.background = '#000';
    await new Promise((r) => setTimeout(r, 300));
    const once = (white) => new Promise((resolve) => {
      requestAnimationFrame(() => {
        mark.style.background = white ? '#fff' : '#000';
        const changed = performance.now();
        const done = setTimeout(() => resolve(null), 2000);
        const look = (now, meta) => {
          if (bright() === white) { clearTimeout(done); resolve((meta.expectedDisplayTime || now) - changed); return; }
          v.requestVideoFrameCallback(look);
        };
        v.requestVideoFrameCallback(look);
      });
    });
    const times = [];
    for (let i = 0; i < 20; i += 1) { const t = await once(i % 2 === 0); if (t != null) times.push(t); await new Promise((r) => setTimeout(r, 120)); }
    mark.remove();
    times.sort((a, b) => a - b);
    return { n: times.length, median: times[Math.floor(times.length / 2)] ?? null, max: times.at(-1) ?? null, min: times[0] ?? null };
  });
  check(!lag.error && lag.n >= 18 && lag.median < 100,
    `a prévia mostra a mudança da tela em ${lag.median?.toFixed(0)} ms (mediana de ${lag.n} trocas; ${lag.min?.toFixed(0)} a ${lag.max?.toFixed(0)} ms)${lag.error ? ' ' + lag.error : ''}`);
  // Igual ao teste com cronômetro: fotos da tela inteira com um contador na sala (8 blocos,
  // um bit cada, sobe a cada quadro) e o mesmo contador dentro da prévia. A diferença é quantos
  // quadros a prévia está atrás da tela.
  const frameMs = await win.evaluate(async () => {
    const box = document.createElement('div');
    box.id = 'lag-counter';
    box.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;display:flex;gap:0;padding:12px;background:#f0f';
    const bits = [];
    for (let i = 0; i < 8; i += 1) { const b = document.createElement('div'); b.style.cssText = 'width:48px;height:48px;background:#000'; box.append(b); bits.push(b); }
    document.body.append(box);
    let n = 0;
    const times = [];
    const tick = (t) => { n = (n + 1) & 255; bits.forEach((b, i) => { b.style.background = (n >> (7 - i)) & 1 ? '#fff' : '#000'; }); times.push(t); window.__lagRaf = requestAnimationFrame(tick); };
    window.__lagRaf = requestAnimationFrame(tick);
    await new Promise((r) => setTimeout(r, 1000));
    return (times.at(-1) - times[0]) / (times.length - 1);
  });
  const geometry = await win.evaluate(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const v = tile.querySelector('video');
    const r = v.getBoundingClientRect();
    return { video: { x: r.left, y: r.top, w: r.width, h: r.height }, vw: v.videoWidth, vh: v.videoHeight };
  });
  const { execFileSync } = require('child_process');
  const W = 1920, H = 1080;
  const magenta = (buf, i) => buf[i] > 200 && buf[i + 1] < 80 && buf[i + 2] > 200;
  const findBox = (buf, x0, y0, x1, y1) => {
    let best = null;
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y += 1) for (let x = Math.max(0, x0); x < Math.min(W, x1); x += 1) {
      if (magenta(buf, (y * W + x) * 3) && (!best || x + y < best.x + best.y)) best = { x, y };
    }
    return best;
  };
  const readCounter = (buf, origin, scale) => {
    let n = 0;
    for (let i = 0; i < 8; i += 1) {
      const x = Math.round(origin.x + (12 + 48 * i + 24) * scale), y = Math.round(origin.y + (12 + 24) * scale);
      n = (n << 1) | (buf[(y * W + x) * 3 + 1] > 128 ? 1 : 0);
    }
    return n;
  };
  const lags = [];
  for (let k = 0; k < 15; k += 1) {
    const buf = execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'x11grab', '-video_size', `${W}x${H}`, '-i', process.env.DISPLAY || ':99', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 16 * 1024 * 1024 });
    const real = findBox(buf, 0, 0, W, H);
    if (!real) continue;
    // A prévia: o vídeo na tela, com a imagem da tela inteira dentro (contain).
    const scale = Math.min(geometry.video.w / geometry.vw, geometry.video.h / geometry.vh);
    const vx = real.x + geometry.video.x + (geometry.video.w - geometry.vw * scale) / 2;
    const vy = real.y + geometry.video.y + (geometry.video.h - geometry.vh * scale) / 2;
    const copy = findBox(buf, Math.floor(vx), Math.floor(vy), Math.ceil(vx + geometry.vw * scale), Math.ceil(vy + geometry.vh * scale));
    if (!copy) continue;
    const a = readCounter(buf, real, 1), b = readCounter(buf, copy, scale);
    lags.push((a - b + 256) & 255);
    await new Promise((r) => setTimeout(r, 137));
  }
  await win.evaluate(() => { cancelAnimationFrame(window.__lagRaf); document.getElementById('lag-counter')?.remove(); });
  lags.sort((x, y) => x - y);
  const median = lags[Math.floor(lags.length / 2)];
  check(lags.length >= 10 && median <= 3, `foto da tela: a prévia está ${median} quadro(s) atrás da tela, ${(median * frameMs).toFixed(0)} ms (mediana de ${lags.length} fotos: ${lags.join(', ')})`);
  const menuLabels = await win.evaluate(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    return ((tile) => { tile.querySelector('.more-btn').click(); const labels = [...document.querySelectorAll('.img-menu:not(.is-leaving) .img-menu-label')].map((n) => n.textContent); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return labels; })(tile);
  });
  check(Array.isArray(menuLabels) && menuLabels.length > 0 && !menuLabels.includes('Estatísticas da conexão'), `sem estatísticas no menu da prévia direta (${menuLabels})`);
  check(errors.length === 0, `sem erros na página ${JSON.stringify(errors)}`);
  await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

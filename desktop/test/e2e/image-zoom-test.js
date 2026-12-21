// Zoom do visualizador de imagens (5.0.2). A Ana manda uma imagem grande no chat e abre: ela vem
// ajustada à janela, com a porcentagem na barra. A rodinha aproxima no ponto do mouse (o ponto
// fica parado), + e − nos botões e nas teclas, 0 volta, arrastar anda pela imagem ampliada, o
// zoom para nos 800%, e o clique na imagem ainda alterna entre ajustada e o tamanho original.
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('./playwright.cjs');
const BASE = 'http://localhost:3002';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  try { execFileSync('curl', ['-s', '-o', '/dev/null', '--noproxy', 'localhost', `${BASE}/`]); } catch { execFileSync('sh', [path.join(__dirname, 'obs-env.sh')], { stdio: 'ignore' }); }
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1360, height: 860 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', `Ana${Date.now() % 1000}`); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
    // Uma imagem de 1600 × 1000 com uma grade (para ver onde está o ponto).
    const b64 = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 1600; c.height = 1000;
      const g = c.getContext('2d');
      for (let x = 0; x < 16; x += 1) for (let y = 0; y < 10; y += 1) { g.fillStyle = `hsl(${(x * 22 + y * 9) % 360} 60% 45%)`; g.fillRect(x * 100, y * 100, 100, 100); }
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.setInputFiles('#chat-image-file', { name: 'grade.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
    await page.press('#chat-input', 'Enter');
    // A que acabou de mandar (o chat da sala pode ter imagens de antes).
    await page.waitForFunction(() => [...document.querySelectorAll('#chat-list .chat-image img')].at(-1)?.naturalWidth > 0, null, { timeout: 8000 });
    await sleep(500);
    await page.locator('#chat-list .chat-image img').last().click();
    await page.waitForFunction(() => document.getElementById('image-view').open && document.getElementById('image-view').dataset.mode && !document.getElementById('image-view').classList.contains('is-zooming'), null, { timeout: 8000 });
    await sleep(500);
    const st = () => page.evaluate(() => {
      const img = document.getElementById('image-view-img'), stage = document.querySelector('.iv-stage'), r = img.getBoundingClientRect();
      return { mode: document.getElementById('image-view').dataset.mode, label: document.querySelector('.iv-zoom').textContent, w: Math.round(r.width), left: r.left, top: r.top, rw: r.width, rh: r.height,
        sx: stage.scrollLeft, sy: stage.scrollTop, out: document.querySelector('.iv-zoom-out').disabled, in: document.querySelector('.iv-zoom-in').disabled, real: stage.classList.contains('is-real') };
    });
    const pct = (v) => Number(v.label.replace('%', ''));
    let v = await st();
    const fitPct = pct(v);
    check(v.mode === 'fit' && fitPct > 20 && fitPct < 100 && v.out && !v.in, `abre ajustada, com a porcentagem (${v.label}) e sem poder diminuir`);

    // Rodinha num ponto da imagem: aproxima e o ponto fica embaixo do mouse.
    const p = { x: v.left + v.rw * 0.3, y: v.top + v.rh * 0.4 };
    await page.mouse.move(p.x, p.y);
    for (let i = 0; i < 3; i += 1) { await page.mouse.wheel(0, -100); await sleep(80); }
    await sleep(200);
    v = await st();
    const fx = (p.x - v.left) / v.rw, fy = (p.y - v.top) / v.rh;
    check(pct(v) > fitPct * 1.5 && v.mode === 'zoom' && v.real, `a rodinha aproxima (${fitPct}% → ${v.label})`);
    check(Math.abs(fx - 0.3) < 0.02 && Math.abs(fy - 0.4) < 0.02, `o ponto do mouse fica parado (${fx.toFixed(3)}, ${fy.toFixed(3)})`);
    await page.mouse.wheel(0, 100); await sleep(150);
    check(pct(await st()) < pct(v), 'rodinha para baixo afasta');

    // Arrastar anda pela imagem ampliada.
    v = await st();
    await page.mouse.move(680, 400); await page.mouse.down();
    for (let i = 1; i <= 5; i += 1) { await page.mouse.move(680 - i * 30, 400 - i * 12); await sleep(20); }
    await page.mouse.up(); await sleep(150);
    let w = await st();
    check(w.sx > v.sx + 100 && w.sy > v.sy + 30 && w.label === v.label, `arrastar anda pela imagem (${Math.round(v.sx)},${Math.round(v.sy)} → ${Math.round(w.sx)},${Math.round(w.sy)}) sem mudar o zoom`);

    // 0 volta; + e − nos botões e nas teclas.
    await page.keyboard.press('0'); await sleep(100);
    v = await st();
    check(v.mode === 'fit' && pct(v) === fitPct, `0 volta a ajustar (${v.label})`);
    await page.click('.iv-zoom-in'); await sleep(100);
    v = await st();
    check(Math.abs(pct(v) - fitPct * 1.25) <= 1.5, `+ aumenta 25% (${fitPct}% → ${v.label})`);
    await page.click('.iv-zoom-out'); await sleep(100);
    check((await st()).mode === 'fit', '− volta');
    await page.keyboard.press('+'); await page.keyboard.press('+'); await sleep(100);
    v = await st();
    await page.keyboard.press('-'); await sleep(100);
    check(pct(v) > fitPct * 1.4 && pct(await st()) < pct(v), `as teclas + e − também (${v.label})`);
    for (let i = 0; i < 20; i += 1) await page.keyboard.press('+');
    v = await st();
    check(v.label === '800%' && v.in && !v.out, `para nos 800% (${v.label})`);
    await page.keyboard.press('0'); await sleep(100);

    // O clique ainda alterna: ajustada → tamanho original → ajustada.
    v = await st();
    await page.mouse.click(v.left + v.rw / 2, v.top + v.rh / 2); await sleep(150);
    w = await st();
    check(w.mode === 'real' && w.label === '100%' && w.w === 1600, `clique: tamanho original (${w.label})`);
    await page.mouse.click(680, 400); await sleep(150);
    check((await st()).mode === 'fit', 'outro clique volta a ajustar');
    const tips = await page.$$eval('.iv-zoom-in, .iv-zoom-out', (els) => els.map((e) => `${e.dataset.tip}|${e.getAttribute('aria-label')}|${e.hasAttribute('title')}`));
    check(tips.join(',') === 'Diminuir o zoom|Diminuir o zoom|false,Aumentar o zoom|Aumentar o zoom|false', `os botões têm o balão do tema (${tips})`);
    await page.keyboard.press('Escape');
    check(!errors.length, `sem erros na página (${errors.join(' | ')})`);
  } catch (e) {
    console.error(e);
    failures += 1;
  } finally {
    await browser.close();
  }
  console.log(failures ? `\n${failures} falha(s)` : '\nTudo certo');
  process.exit(failures ? 1 : 0);
})();

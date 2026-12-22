// O efeito animado na sua própria setinha: o Bruno, com "Pulsando", assiste a Ana; em cima da
// transmissão, o mouse dele é o cursor do sistema trocando de quadro (o mesmo tamanho e a
// mesma ponta em todos). Com "reduzir movimento", fica parado. E o "Arco-íris" dos outros
// muda de cor (antes pulsava).
const { chromium } = require('./playwright.cjs');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fakeCapture = require('./fake-capture.js');

async function join(ctx, nick) {
  const page = await ctx.newPage();
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', nick);
  await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  return page;
}

// Os cursores que passam no vídeo da Ana em ~1,3 s: o CSS, o tamanho da imagem e a ponta.
const sample = (page) => page.evaluate(async () => {
  const media = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes('Ana'))?.querySelector('.tile-media, .media') || null;
  const node = media || [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes('Ana'));
  const seen = new Set();
  for (let i = 0; i < 26; i += 1) {
    for (const el of node.querySelectorAll('*')) if (el.style.cursor) seen.add(el.style.cursor);
    if (node.style.cursor) seen.add(node.style.cursor);
    await new Promise((r) => setTimeout(r, 50));
  }
  const out = [];
  for (const css of seen) {
    if (!css.includes('image-set')) continue;
    const url = /url\("([^"]+)"\)/.exec(css)?.[1];
    const hot = /\)\s+(\d+)\s+(\d+),/.exec(css);
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => {});
    out.push({ w: img.naturalWidth, h: img.naturalHeight, hot: hot ? `${hot[1]},${hot[2]}` : null });
  }
  return out;
});

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const anaCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await anaCtx.addInitScript(fakeCapture);
  const ana = await join(anaCtx, 'Ana');
  ana.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  const brunoCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await brunoCtx.addInitScript(() => { try { if (!localStorage.getItem('wss-style')) localStorage.setItem('wss-style', JSON.stringify({ aura: 'pulse' })); } catch {} });
  const bruno = await join(brunoCtx, 'Bruno');
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));

  await ana.click('#btn-share');
  await bruno.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes('Ana') && !x.hidden);
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.videoWidth > 0;
  }, null, { timeout: 20000 });
  // O quadro parado no lugar, sem nada por cima do meio dele: a sala ainda se arruma quando a
  // transmissão começa (o chat sai do meio e vai para o lado).
  const spot = () => bruno.evaluate(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes('Ana') && !x.hidden);
    const r = t.querySelector('video').getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
    return { x, y, on: t.contains(top), top: top ? `${top.tagName}.${top.className}` : null };
  });
  let box = await spot();
  for (let i = 0, same = 0; i < 40 && same < 4; i += 1) { await sleep(100); const now = await spot(); same = now.on && now.x === box.x && now.y === box.y ? same + 1 : 0; box = now; }
  check(box.on, `o meio do quadro está livre (${JSON.stringify(box)})`);
  await bruno.mouse.move(box.x, box.y);
  await bruno.mouse.click(box.x, box.y);
  await bruno.mouse.move(box.x + 20, box.y + 10, { steps: 3 });

  // Pulsando: vários quadros, todos do mesmo tamanho e com a ponta no mesmo lugar.
  let frames = await sample(bruno);
  const sizes = new Set(frames.map((f) => `${f.w}x${f.h}`));
  const hots = new Set(frames.map((f) => f.hot));
  check(frames.length >= 8, `com "Pulsando", a sua setinha troca de quadro sozinha (${frames.length} quadros em 1,3 s)`);
  check(sizes.size === 1 && hots.size === 1 && frames[0].w > 32, `todos do mesmo tamanho e com a ponta no mesmo lugar (${[...sizes]} ${[...hots]})`);

  // Reduzir movimento: a setinha fica parada.
  await bruno.emulateMedia({ reducedMotion: 'reduce' });
  await bruno.mouse.move(box.x + 30, box.y + 20, { steps: 3 });
  frames = await sample(bruno);
  check(frames.length === 1, `com "reduzir movimento", a setinha fica parada (${frames.length})`);
  await bruno.emulateMedia({ reducedMotion: 'no-preference' });

  // Os efeitos: só os que mexem na setinha viram quadros; sem efeito, a setinha de sempre.
  const fx = await bruno.evaluate(() => ({
    rainbow: window.WssFx.cursorAnim({ aura: 'rainbow' }), pulse: window.WssFx.cursorAnim({ aura: 'pulse' }),
    glow: window.WssFx.cursorAnim({ aura: 'glow' }), twinkle: window.WssFx.cursorAnim({ aura: 'twinkle' }), none: window.WssFx.cursorAnim({}),
    plain: window.WssFx.cursorImage({ aura: 'pulse' }, '#ff4d5e', 1).w, still: window.WssFx.cursorImage({ aura: 'none' }, '#ff4d5e', 1).w,
    hue: window.WssFx.cursorImage({ aura: 'rainbow' }, '#ff4d5e', 1, null, 0).url !== window.WssFx.cursorImage({ aura: 'rainbow' }, '#ff4d5e', 1, null, 0.5).url,
  }));
  check(fx.rainbow && fx.pulse && !fx.glow && !fx.twinkle && !fx.none, `quadros só para arco-íris, pulsando, pulinho e balançando ${JSON.stringify(fx)}`);
  check(fx.plain === fx.still && fx.hue, 'sem o instante, a setinha parada de sempre; o arco-íris muda de cor no ciclo');

  // O "Arco-íris" na setinha dos outros: muda de cor (antes pulsava).
  const anim = await ana.evaluate(() => {
    const node = document.createElement('div');
    node.className = 'wfx-cursor wfx-aura-rainbow';
    const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    arrow.classList.add('wfx-arrow');
    node.append(arrow);
    document.body.append(node);
    const name = getComputedStyle(arrow).animationName;
    node.remove();
    return name;
  });
  check(anim === 'wfx-hue', `o Arco-íris dos outros muda de cor (${anim})`);

  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

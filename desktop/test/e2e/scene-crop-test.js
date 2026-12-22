// Cenas 5.0: Alt + arrastar uma alça corta a imagem (o que sobra fica do mesmo tamanho na
// tela), Ctrl + canto estica, "Tirar o corte" volta a imagem inteira; a camada Página da web
// aceita só https, fica isolada e sem receber o mouse, e chega para quem assiste. Com pouco
// espaço, as ferramentas ficam só com o ícone e o balão.
const { chromium } = require('./playwright.cjs');
const { shareMenu } = require('./share-helper.js');
const fakeCapture = require('./fake-capture.js');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = String(Date.now() % 100000);

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const art = await (await browser.newContext({ viewport: { width: 600, height: 300 } })).newPage();
  await art.setContent('<div id="l" style="width:420px;height:140px;background:linear-gradient(90deg,#ff3b5c,#ffb03b)"></div>');
  const logo = await art.locator('#l').screenshot();
  const join = async (nick, share) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    if (share) await ctx.addInitScript(fakeCapture);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.goto('http://localhost:3002/');
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    return page;
  };
  try {
    const ana = await join(`Ana${tag}`, true);
    const bruno = await join(`Bruno${tag}`, false);
    await ana.click('#btn-share'); await ana.waitForSelector('.tile-self', { timeout: 10000 });
    await sleep(800);
    const [ed] = await Promise.all([ana.waitForEvent('popup'), shareMenu(ana, 'Cena')]);
    ed.on('pageerror', (e) => errors.push(`editor: ${e.message}`));
    await ed.waitForSelector('.sce-win .sce-layers', { timeout: 10000 });
    await ed.setViewportSize({ width: 1400, height: 860 });
    await sleep(300);
    const tips = await ed.evaluate(() => [...document.querySelectorAll('.sce-add .sce-tool')].map((b) => b.dataset.tip || ''));
    check(tips.length === 7 && tips.every(Boolean) && tips.includes('Página da web'), `ferramentas só com ícone ganham o balão (${tips.join(', ')})`);
    check(await ed.evaluate(() => { const bar = document.querySelector('.sce-toolbar').getBoundingClientRect(); return bar.height < 70; }), 'a barra fica numa linha');

    const [chooser] = await Promise.all([ed.waitForEvent('filechooser'), ed.locator('.sce-tool', { hasText: 'Imagem' }).click()]);
    await chooser.setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo });
    await ed.waitForSelector('.sce-stage .scn-t-image img', { timeout: 8000 });
    await sleep(500);
    const geo = () => ed.evaluate(() => {
      const n = document.querySelector('.sce-stage .scn-t-image');
      const r = n.getBoundingClientRect(); const img = n.querySelector('img').getBoundingClientRect();
      return { l: r.left, w: r.width, h: r.height, imgW: img.width, imgL: img.left };
    });
    const g0 = await geo();
    check(Math.abs(g0.imgW - g0.w) < 1, 'sem corte, a imagem enche a caixa');
    // Alt + alça da direita: corta.
    const e = await ed.locator('.sce-h-e').boundingBox();
    await ed.keyboard.down('Alt');
    await ed.mouse.move(e.x + e.width / 2, e.y + e.height / 2); await ed.mouse.down();
    await ed.mouse.move(e.x - g0.w * 0.4, e.y + e.height / 2, { steps: 8 }); await ed.mouse.up();
    await ed.keyboard.up('Alt');
    await sleep(400);
    const g1 = await geo();
    check(g1.w < g0.w * 0.75 && Math.abs(g1.imgW - g0.imgW) < 2 && Math.abs(g1.l - g0.l) < 2,
      `Alt corta: a caixa encolhe, a imagem fica do mesmo tamanho e a borda esquerda não sai do lugar (${Math.round(g0.w)} → ${Math.round(g1.w)}, imagem ${Math.round(g1.imgW)})`);
    check(await ed.locator('.sce-btn', { hasText: 'Tirar o corte' }).isVisible(), 'aparece "Tirar o corte"');
    // Ctrl + canto: estica (a altura muda, a largura não precisa acompanhar).
    const se = await ed.locator('.sce-h-se').boundingBox();
    await ed.keyboard.down('Control');
    await ed.mouse.move(se.x + 4, se.y + 4); await ed.mouse.down(); await ed.mouse.move(se.x + 4, se.y + 80, { steps: 6 }); await ed.mouse.up();
    await ed.keyboard.up('Control');
    await sleep(300);
    const g2 = await geo();
    check(Math.abs(g2.w - g1.w) < 3 && g2.h > g1.h + 40, `Ctrl + canto estica (${Math.round(g1.w)}×${Math.round(g1.h)} → ${Math.round(g2.w)}×${Math.round(g2.h)})`);
    await ed.locator('.sce-btn', { hasText: 'Tirar o corte' }).click();
    await sleep(300);
    const g3 = await geo();
    check(Math.abs(g3.w - g0.w) < 3 && Math.abs(g3.imgW - g3.w) < 1 && Math.abs(g3.l - g0.l) < 3, `"Tirar o corte" volta a imagem inteira no lugar (${Math.round(g3.w)})`);
    check(!(await ed.locator('.sce-btn', { hasText: 'Tirar o corte' }).isVisible()), 'e o botão some');

    // Página da web: só https.
    await ed.locator('.sce-tool', { hasText: 'Página da web' }).click();
    await sleep(400);
    await ed.fill('.sce-url', 'http://exemplo.com');
    await ed.press('.sce-url', 'Enter');
    await sleep(200);
    check(await ed.locator('.sce-url-error').isVisible(), 'http: pede https');
    check(await ed.evaluate(() => document.querySelector('.sce-stage .scn-t-web iframe').hidden), 'e não abre nada');
    await ed.fill('.sce-url', 'https://exemplo.com/chat');
    await ed.press('.sce-url', 'Enter');
    await sleep(500);
    const frame = await ed.evaluate(() => { const f = document.querySelector('.sce-stage .scn-t-web iframe'); return { src: f.getAttribute('src'), sandbox: f.getAttribute('sandbox'), ref: f.getAttribute('referrerpolicy'), events: getComputedStyle(f).pointerEvents, hidden: f.hidden }; });
    check(frame.src === 'https://exemplo.com/chat' && frame.sandbox === 'allow-scripts allow-same-origin' && frame.ref === 'no-referrer' && frame.events === 'none' && !frame.hidden,
      `https: a página isolada, sem o endereço da sala e sem receber o mouse (${JSON.stringify(frame)})`);
    check(await ed.locator('.sce-layer', { hasText: 'Página da web' }).count() === 1, 'a camada aparece na lista');
    // No ar: chega para quem assiste.
    await ed.locator('.sce-golive').click();
    await bruno.waitForFunction(() => Boolean(document.querySelector('.tile .scn-t-web iframe[src="https://exemplo.com/chat"]')), null, { timeout: 10000 }).catch(() => {});
    check(await bruno.evaluate(() => Boolean(document.querySelector('.tile .scn-t-web iframe[src="https://exemplo.com/chat"]'))), 'no ar: a página chega na transmissão para o Bruno');
    check(!errors.length, `sem erros (${errors.join(' | ')})`);
  } finally {
    await browser.close();
  }
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

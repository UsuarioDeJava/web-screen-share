// O print leva a cena da transmissão por cima. A Ana transmite (captura de mentira) e monta a
// cena: uma forma azul no meio e, por cima dela, uma imagem verde mais estreita; põe no ar. O
// Caio tira o print da transmissão dela: o PNG tem o tamanho do vídeo, a imagem verde no meio
// (por cima), as pontas da forma azul dos lados e o vídeo em volta. Sem cena, o print é só o
// vídeo. Precisa do servidor (sh obs-env.sh).
const path = require('path');
const { chromium } = require('./playwright.cjs');
const { shareMenu } = require('./share-helper.js');
const fakeCapture = require('./fake-capture.js');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = String(Date.now() % 100000);
const ANA = `Ana${tag}`; const CAIO = `Caio${tag}`;

async function join(ctx, nick) {
  const page = await ctx.newPage();
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', nick); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
  return page;
}
const tileOf = (page, nick) => page.locator('.tile', { has: page.locator('.tile-name', { hasText: nick }) }).first();

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  try {
    // Uma imagem verde de 400 × 200 (a camada de imagem).
    const art = await (await browser.newContext({ viewport: { width: 600, height: 300 } })).newPage();
    await art.setContent('<div id="g" style="width:400px;height:200px;background:#00ff00"></div>');
    const green = await art.locator('#g').screenshot();
    const anaCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await anaCtx.addInitScript(fakeCapture);
    const ana = await join(anaCtx, ANA);
    const caio = await join(await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true }), CAIO);
    for (const [n, p] of [['ana', ana], ['caio', caio]]) p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
    await ana.click('#btn-share');
    await ana.waitForSelector('.tile-self', { timeout: 10000 });
    await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); const v = t && t.querySelector('video'); return v && v.videoWidth > 0; }, ANA, { timeout: 20000 });

    // Os pontos para conferir, de 0 a 1 no quadro: o meio da imagem e um ponto da forma fora
    // da imagem, pelo que a tela do Caio mostra (onde o editor pôs cada camada).
    let spots = { center: [0.5, 0.5], side: [0.365, 0.5], outside: [0.5, 0.06] };
    async function readSpots() {
      return caio.evaluate((nick) => {
        const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick));
        const root = t.querySelector('.scn').getBoundingClientRect();
        const rel = (r) => ({ l: (r.left - root.left) / root.width, r: (r.right - root.left) / root.width, t: (r.top - root.top) / root.height, b: (r.bottom - root.top) / root.height });
        const img = rel(t.querySelector('.scn-t-image').getBoundingClientRect());
        const shape = rel(t.querySelector('.scn-t-shape').getBoundingClientRect());
        const inImg = (x, y) => x > img.l && x < img.r && y > img.t && y < img.b;
        const cand = [];
        for (let i = 1; i < 20; i += 1) for (let j = 1; j < 20; j += 1) cand.push([shape.l + ((shape.r - shape.l) * i) / 20, shape.t + ((shape.b - shape.t) * j) / 20]);
        const side = cand.find(([x, y]) => !inImg(x, y) && Math.abs(x - shape.l) > 0.02 && Math.abs(x - shape.r) > 0.02);
        const outside = [[0.5, 0.04], [0.04, 0.5], [0.96, 0.5], [0.5, 0.96]].find(([x, y]) => !inImg(x, y) && !(x > shape.l && x < shape.r && y > shape.t && y < shape.b));
        return { center: [(img.l + img.r) / 2, (img.t + img.b) / 2], side, outside };
      }, ANA);
    }
    // O PNG de um print do Caio: as cores nos pontos.
    let lastFile = null;
    async function print() {
      const [download] = await Promise.all([caio.waitForEvent('download', { timeout: 15000 }), tileOf(caio, ANA).locator('.shot-btn').click({ force: true })]);
      const file = await download.path();
      lastFile = file;
      const bytes = require('fs').readFileSync(file).toString('base64');
      return caio.evaluate(async ([b64, at]) => {
        const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
        const ctx = c.getContext('2d'); ctx.drawImage(bmp, 0, 0);
        const px = ([x, y]) => [...ctx.getImageData(Math.round(x * (bmp.width - 1)), Math.round(y * (bmp.height - 1)), 1, 1).data].slice(0, 3);
        return { width: bmp.width, height: bmp.height, center: px(at.center), side: px(at.side), outside: px(at.outside) };
      }, [bytes, spots]);
    }
    const near = (a, b, tol = 40) => a && b && a.every((v, i) => Math.abs(v - b[i]) <= tol);
    const video = await caio.evaluate((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); const v = t.querySelector('video'); return [v.videoWidth, v.videoHeight]; }, ANA);
    const plain = await print();
    check(plain.width === video[0] && plain.height === video[1], `sem cena: o print tem o tamanho do vídeo (${plain.width} × ${plain.height})`);
    check(!near(plain.center, [0, 255, 0]) && !near(plain.side, [0x5b, 0x6c, 0xff]), `sem cena: só o vídeo (${plain.center} · ${plain.side})`);

    // A cena: forma e, por cima, a imagem; no ar.
    const [editor] = await Promise.all([ana.waitForEvent('popup'), shareMenu(ana, 'Cena')]);
    editor.on('pageerror', (e) => errors.push(`editor: ${e.message}`));
    await editor.waitForSelector('.sce-win .sce-layers', { timeout: 10000 });
    await editor.locator('.sce-tool', { hasText: 'Forma' }).click(); await sleep(400);
    const [chooser] = await Promise.all([editor.waitForEvent('filechooser'), editor.locator('.sce-tool', { hasText: 'Imagem' }).click()]);
    await chooser.setFiles({ name: 'verde.png', mimeType: 'image/png', buffer: green });
    await editor.waitForFunction(() => document.querySelectorAll('.sce-stage .scn-t-image img').length === 1, null, { timeout: 10000 });
    await editor.locator('.sce-golive').click();
    await editor.waitForSelector('.sce-onair.on');
    await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t && t.querySelectorAll('.scn .scn-l').length === 2; }, ANA, { timeout: 8000 });
    await sleep(1200); // a entrada (aparecer) termina
    spots = await readSpots();
    const withScene = await print();
    if (process.env.SHOTS) require('fs').copyFileSync(lastFile, path.join(process.env.SHOTS, 'print-com-cena.png'));
    check(withScene.width === video[0] && withScene.height === video[1], `com cena: o mesmo tamanho (${withScene.width} × ${withScene.height})`);
    check(near(withScene.center, [0, 255, 0]), `a imagem verde no meio, por cima da forma (${withScene.center})`);
    check(near(withScene.side, [0x5b, 0x6c, 0xff]), `a ponta da forma azul do lado (${withScene.side})`);
    check(!near(withScene.outside, [0, 255, 0]) && !near(withScene.outside, [0x5b, 0x6c, 0xff]), `fora das camadas, o vídeo (${withScene.outside} em ${spots.outside.map((v) => v.toFixed(2))})`);
    await editor.close().catch(() => {});
  } finally {
    await browser.close();
  }
  check(!errors.length, `sem erros nas páginas (${errors.join(' | ')})`);
  console.log(failures ? `\n${failures} falha(s)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

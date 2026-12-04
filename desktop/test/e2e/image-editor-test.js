// Os editores de imagem das Configurações (navegador): a foto abre o enquadramento (arrastar,
// aproximar, aplicar chega na sala; cancelar não envia) e a setinha PNG abre sozinha o ponto do
// clique (clicar e a seta do teclado marcam, fica no estilo; a miniatura abre de novo e Centro
// leva ao meio).
const { chromium } = require('./playwright.cjs');
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  // As imagens de teste: uma foto (retrato) e uma setinha de 32 px, desenhadas e fotografadas.
  const art = await (await browser.newContext({ viewport: { width: 700, height: 900 } })).newPage();
  await art.setContent(`<body style="margin:0"><div id="p" style="width:400px;height:600px;background:linear-gradient(160deg,#ff7a59,#5b6cff 50%,#2fc2ff);position:relative"><div style="position:absolute;left:150px;top:120px;width:100px;height:100px;border-radius:50%;background:#ffe08a"></div></div>
    <svg id="c" width="32" height="32" style="display:block"><polygon points="2,2 2,26 9,19 14,30 18,28 13,17 23,17" fill="#fff" stroke="#000" stroke-width="2"/></svg></body>`);
  const photo = await art.locator('#p').screenshot();
  const cursor = await art.locator('#c').screenshot({ omitBackground: true });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', 'Ana'); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.keyboard.press('Control+Comma');
  const frame = page.frameLocator('.settings-layer iframe');
  await frame.locator('#choose-photo').waitFor();
  await sleep(600);
  // Foto: o editor abre; arrasta, aproxima e aplica.
  await frame.locator('#profile-file').setInputFiles({ name: 'retrato.png', mimeType: 'image/png', buffer: photo });
  const crop = frame.locator('.wie-crop');
  await crop.waitFor();
  check(true, 'escolher a foto abre o editor');
  const box = await crop.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 80, { steps: 6 }); await page.mouse.up();
  await frame.locator('.wie-zoom').fill('180');
  await sleep(200);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-photo.png` });
  await frame.locator('.wie .btn-primary').click();
  await page.waitForFunction(() => { const a = document.getElementById('me-avatar'); return a && /url\(/.test(a.style.backgroundImage || '') || a?.querySelector('img'); }, null, { timeout: 8000 }).catch(() => {});
  await sleep(800);
  const avatar = await page.evaluate(() => { const a = document.getElementById('me-avatar'); return a ? (a.style.backgroundImage || a.querySelector('img')?.src || '') : ''; });
  check(/avatar/.test(avatar), `a foto enquadrada chega na sala (${avatar.slice(0, 40)})`);
  // Cancelar não envia nada.
  await frame.locator('#profile-file').setInputFiles({ name: 'retrato.png', mimeType: 'image/png', buffer: photo });
  await frame.locator('.wie-crop').waitFor();
  await frame.locator('.wie .btn', { hasText: 'Cancelar' }).click();
  await sleep(300);
  check(await frame.locator('.wie').count() === 0, 'cancelar fecha sem enviar');
  // Setinha PNG: o ponto do clique abre sozinho; clica perto da ponta e aplica.
  await frame.locator('#fx-editor [data-key="skin"][data-value="custom"]').click();
  await frame.locator('#fx-editor input[type="file"]').setInputFiles({ name: 'seta.png', mimeType: 'image/png', buffer: cursor });
  const stage = frame.locator('.wie-point-stage');
  await stage.waitFor({ timeout: 8000 });
  check(true, 'setinha PNG: o ponto do clique abre sozinho');
  const sb = await stage.boundingBox();
  await page.mouse.click(sb.x + sb.width * 0.1, sb.y + sb.height * 0.1);
  await stage.press('ArrowRight');
  const coords = await frame.locator('.wie-coords').textContent();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-point.png` });
  await frame.locator('.wie .btn-primary').click();
  await sleep(800);
  const style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style.skin === 'custom' && style.hx > 0 && style.hx < 20 && style.hy > 0 && style.hy < 20, `a ponta escolhida fica no estilo (hx ${style.hx}, hy ${style.hy}; ${coords})`);
  // O quadrinho continua; clicar nele abre o editor de novo, e Centro leva ao meio.
  await frame.locator('.wfx-ed-hot').click();
  await frame.locator('.wie-point-stage').waitFor();
  await frame.locator('.wie .btn', { hasText: 'Centro' }).click();
  await frame.locator('.wie .btn-primary').click();
  await sleep(800);
  const centered = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(centered.hx === 50 && centered.hy === 50, `Centro (hx ${centered.hx}, hy ${centered.hy})`);
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// A cena da transmissão (estilo OBS) e os moderadores, com três pessoas no navegador: a Ana
// transmite e monta a cena (texto arrastado grudando no meio, forma, relógio, contagem
// regressiva, imagem mandada ao servidor e o chat), põe no ar e o Caio vê tudo por cima do
// vídeo (com a mensagem do chat aparecendo); a Ana põe o Bruno de moderador, ele ganha o botão
// e edita junto (a Ana e o Caio veem na hora); apagar e Ctrl+Z; tirar o Bruno fecha o editor
// dele; parar e transmitir de novo traz a cena de volta.
const { chromium } = require('./playwright.cjs');
const fakeCapture = require('./fake-capture.js');
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = String(Date.now() % 100000);
const ANA = `Ana${tag}`, BRUNO = `Bruno${tag}`, CAIO = `Caio${tag}`;
async function join(ctx, nick) {
  const page = await ctx.newPage();
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', nick); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  return page;
}
const tileOf = (page, nick) => page.locator('.tile', { has: page.locator('.tile-name', { hasText: nick }) }).first();
(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const art = await (await browser.newContext({ viewport: { width: 600, height: 300 } })).newPage();
  await art.setContent('<div id="l" style="width:420px;height:140px;border-radius:30px;background:linear-gradient(90deg,#ff3b5c,#ffb03b);display:grid;place-items:center;font:900 64px sans-serif;color:#fff">LOGO</div>');
  const logo = await art.locator('#l').screenshot();
  const anaCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await anaCtx.addInitScript(fakeCapture);
  const ana = await join(anaCtx, ANA);
  const brunoCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await brunoCtx.addInitScript(() => { localStorage.setItem('wss-chat', '1'); localStorage.setItem('wss-chat-docked', '1'); });
  const bruno = await join(brunoCtx, BRUNO);
  const caio = await join(await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }), CAIO);
  for (const [n, p] of [['ana', ana], ['bruno', bruno], ['caio', caio]]) p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
  await ana.click('#btn-share');
  await ana.waitForSelector('.tile-self', { timeout: 10000 });
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); const v = t && t.querySelector('video'); return v && v.videoWidth > 0; }, ANA, { timeout: 20000 });
  check(await ana.locator('#btn-scene').isVisible(), 'o botão Cena aparece');
  check(!(await bruno.locator('.tile .tile-tools [aria-label="Editar a cena"]').count()), 'quem não é moderador não tem o botão na transmissão');
  // O editor.
  await ana.click('#btn-scene');
  await ana.waitForSelector('.sce[open]');
  await sleep(600);
  check((await ana.locator('.sce-sub').textContent()) === 'Sua transmissão', 'editor: a sua transmissão');
  check(await ana.locator('.sce-scene').count() === 1 && await ana.locator('.sce-layer').count() === 0, 'começa com uma cena vazia');
  check(await ana.locator('.sce-video').evaluate((v) => Boolean(v.srcObject)), 'o fundo é a própria transmissão');
  // Texto.
  await ana.locator('.sce-tool', { hasText: 'Texto' }).click();
  await ana.waitForSelector('.sce-textarea');
  await ana.locator('.sce-textarea').fill('Bem-vindos!');
  await ana.locator('.sce-textarea').blur();
  await sleep(300);
  check(await ana.locator('.sce-stage .scn-l .scn-text', { hasText: 'Bem-vindos!' }).count() === 1, 'o texto aparece no quadro');
  // Arrastar o texto pra cima (gruda no meio).
  const node = ana.locator('.sce-stage .scn-l').first();
  const nb = await node.boundingBox();
  await ana.mouse.move(nb.x + nb.width / 2 + 3, nb.y + nb.height / 2); await ana.mouse.down();
  await ana.mouse.move(nb.x + nb.width / 2 + 5, nb.y + nb.height / 2 - 150, { steps: 10 });
  const guide = await ana.locator('.sce-guide-x').count();
  await ana.mouse.up();
  const xy = await ana.evaluate(() => [...document.querySelectorAll('.sce-row')].find((r) => r.querySelector('.sce-row-name')?.textContent === 'X e Y').querySelectorAll('.sce-num').length && [...[...document.querySelectorAll('.sce-row')].find((r) => r.querySelector('.sce-row-name')?.textContent === 'X e Y').querySelectorAll('.sce-num')].map((i) => Number(i.value)));
  check(guide > 0 && xy[0] === 960 && xy[1] < 540, `arrastar move e gruda no meio (${xy}, guia ${guide})`);
  // Forma, relógio, cronômetro e imagem.
  await ana.locator('.sce-tool', { hasText: 'Forma' }).click(); await sleep(300);
  await ana.locator('.sce-tool', { hasText: 'Relógio' }).click(); await sleep(300);
  await ana.locator('.sce-tool', { hasText: 'Cronômetro' }).click(); await sleep(300);
  await ana.locator('.sce-segbtn', { hasText: 'Contagem regressiva' }).click(); await sleep(200);
  await ana.locator('.sce-btn', { hasText: '5 min' }).click(); await sleep(200);
  const [chooser] = await Promise.all([ana.waitForEvent('filechooser'), ana.locator('.sce-tool', { hasText: 'Imagem' }).click()]);
  await chooser.setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo });
  await ana.waitForFunction(() => document.querySelectorAll('.sce-layer').length === 5, null, { timeout: 8000 });
  await ana.locator('.sce-tool', { hasText: 'Chat' }).click();
  await ana.waitForFunction(() => document.querySelectorAll('.sce-layer').length === 6, null, { timeout: 8000 });
  check(await ana.locator('.sce-stage .scn-t-chat .scn-chat-line').count() >= 1, 'o chat aparece no editor (as mensagens da sala ou um exemplo)');
  check(await ana.locator('.sce-stage .scn-t-image img').evaluate((i) => /^\/scene-asset\/[a-f0-9]{32}\.png$/.test(i.getAttribute('src'))), 'a imagem vai pro servidor');
  await sleep(500);
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/sce-editor.png` });
  // Pôr no ar: quem assiste vê.
  await ana.locator('.sce-golive').click();
  await ana.waitForSelector('.sce-onair.on');
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t && t.querySelectorAll('.scn .scn-l').length === 6; }, ANA, { timeout: 8000 });
  check(true, 'quem assiste vê as 6 camadas');
  // O chat da sala aparece na transmissão.
  await bruno.fill('#chat-input', 'gg wp');
  await bruno.press('#chat-input', 'Enter');
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t && [...t.querySelectorAll('.scn-chat-line')].some((l) => l.textContent.includes('gg wp')); }, ANA, { timeout: 8000 });
  check(true, 'a mensagem do chat aparece na transmissão');
  const caioText = await tileOf(caio, ANA).locator('.scn-t-text .scn-text').textContent();
  check(caioText === 'Bem-vindos!', `o texto chega (${caioText})`);
  const count = await tileOf(caio, ANA).locator('.scn-t-timer .scn-text').textContent();
  check(/^0[45]:\d\d$/.test(count), `a contagem regressiva anda (${count})`);
  await sleep(700);
  if (SHOTS) await caio.screenshot({ path: `${SHOTS}/sce-viewer.png` });
  // Moderador: a Ana põe o Bruno.
  await ana.locator('.sce-head .sce-btn-soft', { hasText: 'Moderadores' }).click();
  await ana.waitForSelector('.sce-mods[open]');
  await ana.locator('.sce-person', { hasText: BRUNO }).locator('button', { hasText: 'Pôr' }).click();
  await ana.waitForFunction((nick) => [...document.querySelectorAll('.sce-mods .sce-person')].some((p) => p.textContent.includes(nick) && p.textContent.includes('Tirar')), BRUNO, { timeout: 5000 });
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/sce-mods.png` });
  await ana.locator('.sce-mods .sce-x').click();
  await bruno.waitForSelector('.tile .tile-tools [aria-label="Editar a cena"]', { state: 'attached', timeout: 8000 });
  check(true, 'o Bruno ganha o botão Cena na transmissão da Ana');
  check(!(await caio.locator('.tile .tile-tools [aria-label="Editar a cena"]').count()), 'o Caio não');
  // O Bruno edita junto: o texto muda pra Ana e pro Caio.
  await bruno.hover(`.tile:has(.tile-name:text("${ANA}"))`);
  await bruno.locator('.tile .tile-tools [aria-label="Editar a cena"]').click();
  await bruno.waitForSelector('.sce[open]');
  check((await bruno.locator('.sce-sub').textContent()) === `Transmissão de ${ANA}`, 'o editor do Bruno é o da Ana');
  check(!(await bruno.locator('.sce-head .sce-btn-soft', { hasText: 'Moderadores' }).count()), 'moderador não escolhe moderadores');
  await bruno.locator('.sce-layer', { hasText: 'Bem-vindos' }).click();
  await bruno.locator('.sce-textarea').fill('Oi do Bruno');
  await bruno.locator('.sce-textarea').blur();
  await ana.waitForFunction(() => [...document.querySelectorAll('.sce-stage .scn-text')].some((t) => t.textContent === 'Oi do Bruno'), null, { timeout: 5000 });
  check(true, 'a Ana vê a mudança do Bruno na hora');
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t && [...t.querySelectorAll('.scn-text')].some((s) => s.textContent === 'Oi do Bruno'); }, ANA, { timeout: 5000 });
  check(true, 'e o Caio também (no ar)');
  // Uma imagem na tela toda não cobre os botões da transmissão.
  await ana.locator('.sce-layer', { hasText: 'logo' }).click();
  await ana.locator('.sce-btn', { hasText: 'Tela toda' }).click();
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); const img = t && t.querySelector('.scn-t-image'); return img && img.getBoundingClientRect().width > t.getBoundingClientRect().width * 0.9; }, ANA, { timeout: 5000 });
  await tileOf(caio, ANA).hover();
  await sleep(300);
  const covered = await caio.evaluate((nick) => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick));
    return [...t.querySelectorAll('.tile-tools .icon-btn, .tile-tools select')].filter((b) => !b.hidden && b.offsetWidth).filter((b) => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !(hit && (hit === b || b.contains(hit)));
    }).map((b) => b.getAttribute('aria-label') || b.tagName);
  }, ANA);
  check(covered.length === 0, `a imagem da cena fica embaixo dos botões da transmissão ${JSON.stringify(covered)}`);
  await ana.locator('.sce-stage').focus();
  await ana.keyboard.press('Control+z');
  await sleep(300);
  // Desfazer na Ana: apaga a forma e volta.
  await ana.locator('.sce-layer', { hasText: 'Retângulo' }).click();
  await sleep(200);
  await ana.keyboard.press('Delete');
  await sleep(500);
  await ana.waitForFunction(() => document.querySelectorAll('.sce-layer').length === 5);
  await ana.locator('.sce-stage').focus();
  await ana.keyboard.press('Control+z');
  await sleep(500);
  await ana.waitForFunction(() => document.querySelectorAll('.sce-layer').length === 6, null, { timeout: 5000 });
  check(true, 'apagar e desfazer');
  // Tirar o Bruno: o editor dele fecha e o botão some.
  await ana.locator('.sce-head .sce-btn-soft', { hasText: 'Moderadores' }).click();
  await ana.locator('.sce-mods .sce-person', { hasText: BRUNO }).locator('button', { hasText: 'Tirar' }).click();
  await bruno.waitForSelector('.sce', { state: 'detached', timeout: 5000 });
  await bruno.waitForFunction(() => [...document.querySelectorAll('.tile .tile-tools [aria-label="Editar a cena"]')].every((b) => b.hidden), null, { timeout: 5000 });
  check(true, 'tirar o moderador fecha o editor dele e o botão some');
  await ana.locator('.sce-mods .sce-x').click();
  await ana.locator('.sce-x').last().click();
  await ana.waitForSelector('.sce', { state: 'detached' });
  // Parar e transmitir de novo: a cena volta.
  await ana.click('#btn-share');
  await ana.waitForFunction(() => !document.querySelector('.tile-self'), null, { timeout: 8000 });
  await sleep(600);
  await ana.click('#btn-share');
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t && t.querySelectorAll('.scn .scn-l').length === 6; }, ANA, { timeout: 15000 });
  check(true, 'transmitindo de novo, a cena volta');
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

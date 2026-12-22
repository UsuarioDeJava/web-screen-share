// A cena da transmissão (estilo OBS) e os moderadores, com três pessoas no navegador: a Ana
// transmite e monta a cena (texto arrastado grudando no meio, forma, relógio, contagem
// regressiva, imagem mandada ao servidor e o chat), põe no ar e o Caio vê tudo por cima do
// vídeo (com a mensagem do chat aparecendo); a Ana põe o Bruno de moderador, ele ganha o botão
// e edita junto (a Ana e o Caio veem na hora); apagar e Ctrl+Z; tirar o Bruno fecha o editor
// dele; parar e transmitir de novo traz a cena de volta. O editor abre numa janela própria
// (pop-up no navegador, janela do app no Electron), com margem em volta do quadro para guardar
// camadas fora dele; sem pop-up, abre por cima da sala.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron, chromium } = require('./playwright.cjs');
const { shareMenu, shareMenuLabels } = require('./share-helper.js');
const ROOT = path.resolve(__dirname, '../..');
const fakeCapture = require('./fake-capture.js');
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// O menu do quadro (o "Mais opções" da barra): os itens, e esperar um aparecer ou sumir.
const tileMenuLabels = (page, nick) => page.evaluate((n) => {
  const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(n));
  if (!t) return [];
  t.querySelector('.more-btn').click();
  const labels = [...document.querySelectorAll('.img-menu:not(.is-leaving) .img-menu-label')].map((x) => x.textContent);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return labels;
}, nick);
const waitMenu = async (page, nick, label, want) => {
  for (let i = 0; i < 40; i += 1) { if ((await tileMenuLabels(page, nick)).includes(label) === want) return true; await sleep(200); }
  return false;
};
const tag = String(Date.now() % 100000);
const ANA = `Ana${tag}`, BRUNO = `Bruno${tag}`, CAIO = `Caio${tag}`;
async function join(ctx, nick) {
  const page = await ctx.newPage();
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', nick); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  return page;
}
// Abre o editor (a janela própria) pelo botão e espera ele montar.
async function openEditor(page, click) {
  const [popup] = await Promise.all([page.waitForEvent('popup'), click()]);
  await popup.waitForSelector('.sce-win .sce-layers', { timeout: 10000 });
  return popup;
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
  check((await shareMenuLabels(ana)).includes('Cena'), 'a Cena aparece no menu da setinha');
  check(!(await tileMenuLabels(bruno, ANA)).includes('Editar a cena'), 'quem não é moderador não tem Editar a cena na transmissão');
  // O editor, na janela própria.
  const anaEd = await openEditor(ana, () => shareMenu(ana, 'Cena'));
  anaEd.on('pageerror', (e) => errors.push(`ana (editor): ${e.message}`));
  await sleep(600);
  check(!(await ana.locator('.sce').count()), 'o editor não abre por cima da sala');
  check(await anaEd.title() === 'Cenas · Sua transmissão', `a janela tem o nome da cena (${await anaEd.title()})`);
  check(!(await anaEd.locator('.sce-x').count()), 'sem botão de fechar dentro da janela');
  check((await anaEd.locator('.sce-sub').textContent()) === 'Sua transmissão', 'editor: a sua transmissão');
  check(await anaEd.locator('.sce-scene').count() === 1 && await anaEd.locator('.sce-layer').count() === 0, 'começa com uma cena vazia');
  await anaEd.waitForFunction(() => document.querySelector('.sce-video').videoWidth > 0, null, { timeout: 8000 });
  check(true, 'o fundo é a própria transmissão, tocando na janela');
  const fit = await anaEd.evaluate(() => { const w = document.querySelector('.sce-stagewrap').getBoundingClientRect(); const f = document.querySelector('.sce-stage').getBoundingClientRect(); return { l: f.left - w.left, t: f.top - w.top, fw: f.width, ww: w.width }; });
  check(fit.l >= 60 && fit.t >= 60, `o quadro tem margem em volta (${Math.round(fit.l)} × ${Math.round(fit.t)} px)`);
  // Texto.
  await anaEd.locator('.sce-tool', { hasText: 'Texto' }).click();
  await anaEd.waitForSelector('.sce-textarea');
  await anaEd.locator('.sce-textarea').fill('Bem-vindos!');
  await anaEd.locator('.sce-textarea').blur();
  await sleep(300);
  check(await anaEd.locator('.sce-stage .scn-l .scn-text', { hasText: 'Bem-vindos!' }).count() === 1, 'o texto aparece no quadro');
  // A rodinha nas barrinhas das propriedades: um passo por vez, e dá para desfazer de uma vez.
  const sceRange = anaEd.locator('.sce-right .sce-range').first();
  const sceBefore = Number(await sceRange.inputValue());
  const sceStep = Number(await sceRange.getAttribute('step')) || 1;
  const srb = await sceRange.boundingBox();
  await anaEd.mouse.move(srb.x + srb.width / 2, srb.y + srb.height / 2);
  await sleep(400);
  await anaEd.mouse.wheel(0, -100); await sleep(60); await anaEd.mouse.wheel(0, -100);
  await sleep(500);
  const sceAfter = Number(await sceRange.inputValue());
  check(Math.abs(sceAfter - (sceBefore + 2 * sceStep)) < 1e-9, `rodinha na barrinha da cena (${sceBefore} → ${sceAfter})`);
  await anaEd.locator('.sce-stage').focus();
  await anaEd.keyboard.press('Control+z');
  await sleep(400);
  check(Number(await sceRange.inputValue()) === sceBefore, 'Ctrl+Z desfaz a rodinha de uma vez');
  // Arrastar o texto pra cima (gruda no meio).
  const node = anaEd.locator('.sce-stage .scn-l').first();
  const nb = await node.boundingBox();
  await anaEd.mouse.move(nb.x + nb.width / 2 + 3, nb.y + nb.height / 2); await anaEd.mouse.down();
  await anaEd.mouse.move(nb.x + nb.width / 2 + 5, nb.y + nb.height / 2 - 150, { steps: 10 });
  const guide = await anaEd.locator('.sce-guide-x').count();
  await anaEd.mouse.up();
  const xy = await anaEd.evaluate(() => [...document.querySelectorAll('.sce-row')].find((r) => r.querySelector('.sce-row-name')?.textContent === 'X e Y').querySelectorAll('.sce-num').length && [...[...document.querySelectorAll('.sce-row')].find((r) => r.querySelector('.sce-row-name')?.textContent === 'X e Y').querySelectorAll('.sce-num')].map((i) => Number(i.value)));
  check(guide > 0 && xy[0] === 960 && xy[1] < 540, `arrastar move e gruda no meio (${xy}, guia ${guide})`);
  // Forma, relógio, cronômetro e imagem.
  await anaEd.locator('.sce-tool', { hasText: 'Forma' }).click(); await sleep(300);
  await anaEd.locator('.sce-tool', { hasText: 'Relógio' }).click(); await sleep(300);
  await anaEd.locator('.sce-tool', { hasText: 'Cronômetro' }).click(); await sleep(300);
  await anaEd.locator('.sce-segbtn', { hasText: 'Contagem regressiva' }).click(); await sleep(200);
  await anaEd.locator('.sce-btn', { hasText: '5 min' }).click(); await sleep(200);
  const [chooser] = await Promise.all([anaEd.waitForEvent('filechooser'), anaEd.locator('.sce-tool', { hasText: 'Imagem' }).click()]);
  await chooser.setFiles({ name: 'logo.png', mimeType: 'image/png', buffer: logo });
  await anaEd.waitForFunction(() => document.querySelectorAll('.sce-layer').length === 5, null, { timeout: 8000 });
  await anaEd.locator('.sce-tool', { hasText: 'Chat' }).click();
  await anaEd.waitForFunction(() => document.querySelectorAll('.sce-layer').length === 6, null, { timeout: 8000 });
  check(await anaEd.locator('.sce-stage .scn-t-chat .scn-chat-line').count() >= 1, 'o chat aparece no editor (as mensagens da sala ou um exemplo)');
  check(await anaEd.locator('.sce-stage .scn-t-image img').evaluate((i) => /^\/scene-asset\/[a-f0-9]{32}\.png$/.test(i.getAttribute('src'))), 'a imagem vai pro servidor');
  await sleep(500);
  // Guardar uma camada fora do quadro: ela continua à vista na margem e dá para pegar de novo.
  await anaEd.locator('.sce-layer', { hasText: 'Relógio' }).click();
  const clockNode = anaEd.locator('.sce-stage .scn-t-clock');
  const cb = await clockNode.boundingBox();
  const sb = await anaEd.locator('.sce-stage').boundingBox();
  await anaEd.mouse.move(cb.x + cb.width / 2, cb.y + cb.height / 2); await anaEd.mouse.down();
  await anaEd.mouse.move(sb.x - 80, cb.y + cb.height / 2 + 40, { steps: 12 });
  await anaEd.mouse.up();
  await sleep(300);
  const parked = await anaEd.evaluate(() => {
    const row = [...document.querySelectorAll('.sce-row')].find((r) => r.querySelector('.sce-row-name')?.textContent === 'X e Y');
    const n = document.querySelector('.sce-stage .scn-t-clock').getBoundingClientRect();
    const f = document.querySelector('.sce-stage').getBoundingClientRect();
    const w = document.querySelector('.sce-stagewrap').getBoundingClientRect();
    return { x: Number(row.querySelectorAll('.sce-num')[0].value), out: n.right <= f.left + 2, seen: n.left + n.width / 2 > w.left, cx: n.left + n.width / 2, cy: n.top + n.height / 2 };
  });
  check(parked.x < 0 && parked.out && parked.seen, `a camada sai do quadro e fica à mão na margem (X ${parked.x})`);
  await anaEd.locator('.sce-layer', { hasText: 'Bem-vindos' }).click();
  await anaEd.mouse.click(parked.cx, parked.cy);
  await sleep(200);
  check(/Relógio/.test(await anaEd.locator('.sce-layer.active').textContent()), 'clicar na camada guardada fora do quadro escolhe ela');
  await anaEd.keyboard.press('Escape');
  await sleep(150);
  check(!(await anaEd.locator('.sce-layer.active').count()), 'Esc tira a seleção');
  if (SHOTS) await anaEd.screenshot({ path: `${SHOTS}/sce-editor.png` });
  // Pôr no ar: quem assiste vê.
  await anaEd.locator('.sce-golive').click();
  await anaEd.waitForSelector('.sce-onair.on');
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t && t.querySelectorAll('.scn .scn-l').length === 6; }, ANA, { timeout: 8000 });
  check(true, 'quem assiste vê as 6 camadas');
  // O chat da sala aparece na transmissão.
  await bruno.fill('#chat-input', 'gg wp');
  await bruno.press('#chat-input', 'Enter');
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t && [...t.querySelectorAll('.scn-chat-line')].some((l) => l.textContent.includes('gg wp')); }, ANA, { timeout: 8000 });
  check(true, 'a mensagem do chat aparece na transmissão');
  await anaEd.waitForFunction(() => [...document.querySelectorAll('.sce-stage .scn-chat-line')].some((l) => l.textContent.includes('gg wp')), null, { timeout: 5000 });
  check(true, 'e no chat da cena dentro da janela do editor');
  const caioClock = await caio.evaluate((nick) => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick));
    const root = t.querySelector('.scn');
    const r = root.getBoundingClientRect();
    const c = t.querySelector('.scn-t-clock').getBoundingClientRect();
    return getComputedStyle(root).overflow === 'hidden' && c.right <= r.left + 2;
  }, ANA);
  check(caioClock, 'quem assiste não vê a camada guardada fora do quadro');
  const caioText = await tileOf(caio, ANA).locator('.scn-t-text .scn-text').textContent();
  check(caioText === 'Bem-vindos!', `o texto chega (${caioText})`);
  const count = await tileOf(caio, ANA).locator('.scn-t-timer .scn-text').textContent();
  check(/^0[45]:\d\d$/.test(count), `a contagem regressiva anda (${count})`);
  await sleep(700);
  if (SHOTS) await caio.screenshot({ path: `${SHOTS}/sce-viewer.png` });
  // Moderador: a Ana põe o Bruno.
  await anaEd.locator('.sce-head .sce-btn-soft', { hasText: 'Moderadores' }).click();
  await anaEd.waitForSelector('.sce-mods[open]');
  await anaEd.locator('.sce-person', { hasText: BRUNO }).locator('button', { hasText: 'Pôr' }).click();
  await anaEd.waitForFunction((nick) => [...document.querySelectorAll('.sce-mods .sce-person')].some((p) => p.textContent.includes(nick) && p.textContent.includes('Tirar')), BRUNO, { timeout: 5000 });
  if (SHOTS) await anaEd.screenshot({ path: `${SHOTS}/sce-mods.png` });
  await anaEd.locator('.sce-mods .sce-x').click();
  check(await waitMenu(bruno, ANA, 'Editar a cena', true), 'o Bruno ganha Editar a cena na transmissão da Ana');
  check(!(await tileMenuLabels(caio, ANA)).includes('Editar a cena'), 'o Caio não');
  // O Bruno edita junto: o texto muda pra Ana e pro Caio.
  await bruno.hover(`.tile:has(.tile-name:text("${ANA}"))`);
  const brunoEd = await openEditor(bruno, async () => {
    await bruno.locator(`.tile:has(.tile-name:text("${ANA}")) .more-btn`).click();
    await bruno.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: 'Editar a cena' }).click();
  });
  brunoEd.on('pageerror', (e) => errors.push(`bruno (editor): ${e.message}`));
  check((await brunoEd.locator('.sce-sub').textContent()) === `Transmissão de ${ANA}`, 'o editor do Bruno é o da Ana');
  check(!(await brunoEd.locator('.sce-head .sce-btn-soft', { hasText: 'Moderadores' }).count()), 'moderador não escolhe moderadores');
  await brunoEd.locator('.sce-layer', { hasText: 'Bem-vindos' }).click();
  await brunoEd.locator('.sce-textarea').fill('Oi do Bruno');
  await brunoEd.locator('.sce-textarea').blur();
  await anaEd.waitForFunction(() => [...document.querySelectorAll('.sce-stage .scn-text')].some((t) => t.textContent === 'Oi do Bruno'), null, { timeout: 5000 });
  check(true, 'a Ana vê a mudança do Bruno na hora');
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t && [...t.querySelectorAll('.scn-text')].some((s) => s.textContent === 'Oi do Bruno'); }, ANA, { timeout: 5000 });
  check(true, 'e o Caio também (no ar)');
  // Uma imagem na tela toda não cobre os botões da transmissão.
  await anaEd.locator('.sce-layer', { hasText: 'logo' }).click();
  await anaEd.locator('.sce-btn', { hasText: 'Tela toda' }).click();
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); const img = t && t.querySelector('.scn-t-image'); return img && img.getBoundingClientRect().width > t.getBoundingClientRect().width * 0.9; }, ANA, { timeout: 5000 });
  // A prévia do chat (os avisos no canto) passa por cima de tudo: fecha antes de medir.
  await caio.evaluate(() => document.querySelectorAll('#notices .notice-close').forEach((b) => b.click()));
  await sleep(300);
  await tileOf(caio, ANA).hover();
  await sleep(300);
  const covered = await caio.evaluate((nick) => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick));
    return [...t.querySelectorAll('.tile-bar .icon-btn')].filter((b) => !b.hidden && b.offsetWidth).filter((b) => {
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return !(hit && (hit === b || b.contains(hit)));
    }).map((b) => b.getAttribute('aria-label') || b.tagName);
  }, ANA);
  check(covered.length === 0, `a imagem da cena fica embaixo dos botões da transmissão ${JSON.stringify(covered)}`);
  await anaEd.locator('.sce-stage').focus();
  await anaEd.keyboard.press('Control+z');
  await sleep(300);
  // Desfazer na Ana: apaga a forma e volta.
  await anaEd.locator('.sce-layer', { hasText: 'Retângulo' }).click();
  await sleep(200);
  await anaEd.keyboard.press('Delete');
  await sleep(500);
  await anaEd.waitForFunction(() => document.querySelectorAll('.sce-layer').length === 5);
  await anaEd.locator('.sce-stage').focus();
  await anaEd.keyboard.press('Control+z');
  await sleep(500);
  await anaEd.waitForFunction(() => document.querySelectorAll('.sce-layer').length === 6, null, { timeout: 5000 });
  check(true, 'apagar e desfazer');
  // Tirar o Bruno: o editor dele fecha e o botão some.
  await anaEd.locator('.sce-head .sce-btn-soft', { hasText: 'Moderadores' }).click();
  const brunoClosed = brunoEd.waitForEvent('close', { timeout: 5000 });
  await anaEd.locator('.sce-mods .sce-person', { hasText: BRUNO }).locator('button', { hasText: 'Tirar' }).click();
  await brunoClosed;
  check(await waitMenu(bruno, ANA, 'Editar a cena', false), 'tirar o moderador fecha a janela do editor dele e Editar a cena some');
  await anaEd.locator('.sce-mods .sce-x').click();
  // Fechar a janela e abrir de novo: abre outra vez, com tudo lá.
  const anaClosed = anaEd.waitForEvent('close');
  await anaEd.evaluate(() => window.close());
  await anaClosed;
  const anaEd2 = await openEditor(ana, () => shareMenu(ana, 'Cena'));
  check(await anaEd2.locator('.sce-layer').count() === 6, 'fechar e abrir a janela de novo traz a cena');
  // A sala sai (recarrega): a janela do editor fecha junto.
  const ed2Closed = anaEd2.waitForEvent('close', { timeout: 8000 }).then(() => true, () => false);
  await ana.reload();
  check(await ed2Closed, 'a sala recarregando fecha a janela do editor');
  await sleep(800);
  await ana.fill('#nick', ANA); await ana.click('#login-btn');
  await ana.waitForSelector('#app:not([hidden])');
  // Sem pop-up (bloqueado): o editor abre por cima da sala.
  await caio.evaluate(() => { window.open = () => null; });
  await shareMenu(caio, 'Cena');
  await caio.waitForSelector('.sce[open] .sce-layers', { timeout: 8000 });
  check(true, 'sem pop-up, o editor abre por cima da sala');
  await caio.locator('.sce-x').last().click();
  await caio.waitForSelector('.sce', { state: 'detached' });
  // A transmissão parou com a sala recarregando: transmitir de novo traz a cena de volta.
  await ana.click('#btn-share');
  await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t && t.querySelectorAll('.scn .scn-l').length === 6; }, ANA, { timeout: 15000 });
  check(true, 'transmitindo de novo, a cena volta');
  await browser.close();

  // ---- App: o editor abre numa janela do app, sem a ponte da sala ----
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-scene-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', `Dani${tag}`); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1000);
  const [edWin] = await Promise.all([app.waitForEvent('window'), shareMenu(win, 'Cena')]);
  edWin.on('pageerror', (e) => errors.push(`app (editor): ${e.message}`));
  await edWin.waitForSelector('.sce-win .sce-layers', { timeout: 10000 });
  check(await edWin.evaluate(() => typeof window.wssDesktop === 'undefined'), 'app: a janela do editor não recebe a ponte da sala');
  const wins = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible()).map((w) => ({ title: w.getTitle(), ...w.getBounds() })));
  const edBounds = wins.find((w) => /^Cenas/.test(w.title));
  check(wins.length === 2 && edBounds && edBounds.width >= 900 && edBounds.height >= 560, `app: o editor é uma janela própria do app ${JSON.stringify(wins)}`);
  await edWin.locator('.sce-tool', { hasText: 'Texto' }).click();
  await edWin.waitForSelector('.sce-textarea');
  await sleep(300);
  check(await edWin.locator('.sce-stage .scn-t-text').count() === 1, 'app: o editor funciona na janela');
  if (SHOTS) await edWin.screenshot({ path: `${SHOTS}/sce-app.png` });
  const appClosed = edWin.waitForEvent('close', { timeout: 8000 }).then(() => true, () => false);
  await win.reload();
  check(await appClosed, 'app: recarregar a sala fecha a janela do editor');
  await app.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

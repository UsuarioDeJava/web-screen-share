// Os painéis que aparecem encostando o mouse na borda (a lista de pessoas e o chat) recolhem quando ele sai,
// mesmo com o botão apertado: clicado no fundo, com outra coisa segurando o mouse, ou indo para fora da
// janela. Arrastar algo do próprio painel (a largura) não recolhe. E o texto: o da interface não se
// seleciona, em nenhuma página; mensagens, campos, registros e relatórios, sim. Servidor próprio.
const path = require('path'); const { pathToFileURL } = require('url');
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { webSettings, closeWebSettings } = require('./settings-helper.js');
const fakeCapture = require('./fake-capture.js');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(50); } };

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 } }); ctx.setDefaultTimeout(8000);
    await ctx.addInitScript(fakeCapture); await ctx.addInitScript(() => { if (localStorage.getItem('wss-chat') === null) { localStorage.setItem('wss-chat', '1'); localStorage.setItem('wss-sidebar-docked', '0'); } });
    const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(room.base); await page.fill('#nick', 'Ana'); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});
    await page.fill('#chat-input', 'mensagem para copiar'); await page.press('#chat-input', 'Enter'); await page.waitForSelector('.chat-text');
    const has = (c) => page.evaluate((k) => document.getElementById('app').classList.contains(k), c), list = () => has('show-sidebar'), chat = () => has('chat-shown');
    const go = (x, y = 420, steps = 8) => page.mouse.move(x, y, { steps });
    await page.evaluate(() => document.activeElement?.blur());

    // ---------- a lista de pessoas ----------
    await go(650); await page.mouse.down(); await go(3); check(await until(list), 'com o botão apertado, encostar na borda mostra a lista'); await go(120); await sleep(600); check(await list(), 'em cima dela, fica');
    await go(650); check(await until(async () => !(await list()), 1500), 'saiu de cima, ainda com o botão apertado: recolhe'); await page.mouse.up();
    await go(3); await until(list); await go(650); check(await until(async () => !(await list()), 1500), 'sem o botão, recolhe como antes');
    await go(3); await until(list); await sleep(350); const edge = await page.locator('#sidebar-resize').boundingBox(); await go(edge.x + edge.width / 2, 420); await page.mouse.down(); await go(330); await go(420); await sleep(700); check(await list(), 'arrastando a largura dela, não recolhe'); await page.mouse.up();
    await go(700); await until(async () => !(await list())); await page.mouse.down(); await go(-60, 420, 1); await sleep(200); check(!(await list()), 'apertado e já fora da janela, não abre'); await page.mouse.up();

    // ---------- o chat, do lado da transmissão ----------
    await page.evaluate(() => document.getElementById('btn-share').click()); await page.waitForSelector('.tile'); await until(async () => !(await has('chat-stage'))); await sleep(400);
    await go(650, 740); await until(async () => !(await chat()), 9000); await page.mouse.down(); await go(1297); check(await until(chat), 'com o botão apertado, encostar na borda mostra o chat'); await go(1200); await sleep(1600); check(await chat(), 'em cima dele, fica');
    await go(500); check(await until(async () => !(await chat()), 4000), 'saiu de cima, ainda com o botão apertado: recolhe'); await page.mouse.up();
    // Outra coisa segurando o mouse (a alça da lista, fixada): o chat nem recebe o pointerleave.
    await page.evaluate(() => { document.getElementById('btn-people').click(); }); await until(list); await page.click('#btn-sidebar-close'); await until(() => has('sidebar-docked')); await sleep(300);
    const grip = await page.locator('#sidebar-resize').boundingBox(); await go(grip.x + grip.width / 2, 420); await page.mouse.down(); await go(1297); check(await until(chat), 'com a alça da lista segurando o mouse, o chat aparece'); await go(600); check(await until(async () => !(await chat()), 4000), 'e recolhe quando ele sai'); await page.mouse.up();

    // ---------- o que dá para selecionar ----------
    const picks = (where, sels) => where.evaluate((list) => list.map((s) => { const n = document.querySelector(s); return [s, n ? getComputedStyle(n).userSelect : 'falta']; }), sels);
    const same = (got, want, label) => check(got.every(([, v]) => v === want), `${label} ${got.filter(([, v]) => v !== want).map((v) => v.join(': ')).join(', ')}`);
    await go(1297); await until(chat);
    same(await picks(page, ['#room-title', '.chat-name', '.tile-name', 'li[data-person]', '#btn-share', '.chat-head']), 'none', 'na sala, títulos, nomes e botões não se selecionam'); same(await picks(page, ['.chat-text', '#chat-input']), 'text', 'a mensagem e o campo, sim');
    await page.evaluate(() => getSelection().selectAllChildren(document.body)); const copied = await page.evaluate(() => { document.execCommand('selectAll'); return String(getSelection()); }); check(copied.includes('mensagem para copiar') && !/Compartilhar|Geral/.test(copied), `selecionar tudo pega só as mensagens (${JSON.stringify(copied.trim().slice(0, 60))})`);
    // O clique do Playwright espera o painel parar de deslizar.
    await page.locator('.chat-text').last().dblclick({ position: { x: 20, y: 9 } }); const word = await page.evaluate(() => String(getSelection()).trim()); check(word === 'mensagem', `dois cliques numa mensagem selecionam a palavra (${JSON.stringify(word)})`);
    const settings = await webSettings(page, 'log'); same(await picks(settings, ['h2', '.nav-label', '.hint']), 'none', 'nas Configurações, os textos não'); same(await picks(settings, ['#report-preview', '#report-description', '#conn-steps', '#log-wrap', '#clip-dir', '#environment']), 'text', 'relatórios, registro, pastas e versões, sim'); await closeWebSettings(page);
    const other = await ctx.newPage();
    for (const file of ['changelog', 'picker', 'setup']) { await other.goto(pathToFileURL(path.resolve(__dirname, `../../pages/${file}.html`)).href); same(await picks(other, ['body']), 'none', `${file}: a página não`); }
    for (const url of ['admin', 'gallery.html', 'scene-editor.html']) { await other.goto(`${room.base}/${url}`); same(await picks(other, ['body']), 'none', `${url}: a página não`); }
    check(!errors.length, `sem erros na página ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

// Galeria › Imagens do chat (5.0). Sobe o servidor com um canal de texto #memes que tem uma
// imagem antiga no histórico em arquivo. A Ana e a Bia (navegador) mandam imagens no chat da
// sala. Sem ninguém com galeria, o botão Galeria continua no navegador e abre direto na aba
// Imagens do chat: as imagens de todas as salas, com quem mandou, a sala e a hora, do canal
// de texto também. Filtra por pessoa e data, abre no visualizador e o botão direito dá o menu.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('./playwright.cjs');
const { createChatArchive } = require('../../../server/chat-archive');
const BASE = 'http://localhost:3002';
const ROOT = path.resolve(__dirname, '..', '..');
const ICON = fs.readFileSync(path.join(ROOT, 'pages', 'icon.png'));
const DATA = path.join(process.env.WSS_E2E_OUT || '/tmp/wss-e2e', 'data');
const ROOM = 'f_aaaaaaaaaaa2';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const restart = () => execFileSync('sh', [path.join(__dirname, 'obs-env.sh')], { stdio: 'ignore' });

(async () => {
  fs.mkdirSync(DATA, { recursive: true });
  const roomsFile = path.join(DATA, 'rooms.json');
  const hadRooms = fs.existsSync(roomsFile) ? fs.readFileSync(roomsFile, 'utf8') : null;
  fs.writeFileSync(roomsFile, JSON.stringify({ rooms: [{ id: 'sala', name: 'Geral' }, { id: ROOM, name: 'memes', kind: 'text' }] }));
  const archiveDir = path.join(DATA, 'chat-archive');
  fs.rmSync(path.join(archiveDir, ROOM), { recursive: true, force: true });
  // Uma imagem de 40 dias atrás no histórico do canal, no meio de 150 mensagens.
  const old = Date.now() - 40 * 86400000;
  const seed = createChatArchive({ dir: archiveDir });
  seed.append(ROOM, Array.from({ length: 150 }, (_, i) => (i === 20
    ? { id: old + i, name: 'Duda', text: '', image: { url: `/chat-image/${'d'.repeat(32)}.png`, width: 64, height: 64 }, at: old + i * 1000, author: 'n:x' }
    : { id: old + i, name: 'Duda', text: `meme antigo ${i}`, at: old + i * 1000, author: 'n:x' })));
  await seed.flush();
  restart();

  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  const stamp = Date.now() % 1000;
  async function join(nick) {
    const context = await browser.newContext({ viewport: { width: 1360, height: 860 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
    return page;
  }
  const sendImage = async (page, text) => {
    await page.setInputFiles('#chat-image-file', { name: 'icone.png', mimeType: 'image/png', buffer: ICON });
    await page.fill('#chat-input', text);
    await page.press('#chat-input', 'Enter');
    await sleep(600);
  };
  try {
    const ana = await join(`Ana${stamp}`);
    const bia = await join(`Bia${stamp}`);
    await sendImage(ana, 'da Ana');
    await sendImage(bia, 'da Bia');

    // O botão continua com ninguém com galeria e abre nas imagens do chat.
    check(await bia.isVisible('#btn-gallery'), 'sem ninguém com galeria, o botão Galeria aparece no navegador');
    const [gw] = await Promise.all([bia.waitForEvent('popup'), bia.click('#btn-gallery')]);
    gw.on('pageerror', (e) => errors.push(`galeria: ${e.message}`));
    await gw.waitForSelector('.is-chat-image', { timeout: 10000 }).catch(() => {});
    check(await gw.getAttribute('.gallery-tabs [data-kind=chat]', 'aria-selected') === 'true', 'abre na aba Imagens do chat');
    const cards = await gw.$$eval('.is-chat-image', (els) => els.map((b) => ({ who: b.querySelector('b')?.textContent, meta: b.querySelector('small')?.textContent, img: b.querySelector('img')?.naturalWidth || 0 })));
    check(cards.length === 3, `as 3 imagens: 2 da sala e 1 do histórico do canal (${JSON.stringify(cards)})`);
    check(cards[0]?.who === `Bia${stamp}` && cards[1]?.who === `Ana${stamp}` && cards[2]?.who === 'Duda', 'as mais novas primeiro, com quem mandou');
    check(/^Geral · \d\d:\d\d$/.test(cards[0]?.meta || '') && /^memes · \d\d:\d\d$/.test(cards[2]?.meta || ''), `com a sala e a hora (${cards.map((c) => c.meta).join(' | ')})`);
    check(cards[0]?.img > 0 && cards[1]?.img > 0, 'as miniaturas carregam');
    check(await gw.textContent('.gallery-tabs [data-kind=chat] .gallery-count') === '3', 'a aba conta as imagens');
    const heads = await gw.$$eval('.gallery-group-label', (els) => els.map((e) => e.textContent));
    check(heads.length === 2 && heads[0] === 'Hoje', `separadas por dia (${heads.join(' | ')})`);
    check(await gw.isHidden('#gallery-game') && await gw.isHidden('#gallery-owner'), 'sem o filtro de jogo nem a escolha de galeria');

    // Filtros.
    const personSel = gw.locator('#gallery-person');
    await personSel.selectOption(`Ana${stamp}`);
    check(await gw.locator('.is-chat-image').count() === 1, 'filtra por pessoa');
    await personSel.selectOption('');
    const dateSel = gw.locator('#gallery-date');
    await dateSel.selectOption('today');
    check(await gw.locator('.is-chat-image').count() === 2, 'filtra por data');
    await dateSel.selectOption('');

    // Visualizador e menu.
    await gw.locator('.is-chat-image').first().click();
    await gw.waitForFunction(() => document.querySelector('dialog.image-view')?.open, null, { timeout: 3000 }).catch(() => {});
    check(await gw.evaluate(() => document.querySelector('dialog.image-view')?.open && /\/chat-image\//.test(document.querySelector('dialog.image-view img')?.getAttribute('src') || '')), 'clicar abre a imagem no visualizador');
    await gw.keyboard.press('Escape');
    await gw.waitForFunction(() => !document.querySelector('dialog.image-view')?.open, null, { timeout: 2000 }).catch(() => {});
    check(await gw.evaluate(() => !document.querySelector('dialog.image-view')?.open), 'Esc fecha o visualizador');
    await gw.locator('.is-chat-image').nth(1).click({ button: 'right' });
    await sleep(300);
    const menu = await gw.$$eval('[role=menuitem]', (els) => els.filter((e) => e.offsetParent).map((e) => e.textContent.trim()).filter(Boolean));
    check(menu.length > 0, `botão direito: o menu da imagem (${menu.join(' | ')})`);
    await gw.keyboard.press('Escape');

    // Imagem nova aparece ao abrir de novo.
    await sendImage(ana, 'mais uma');
    await gw.click('.gallery-tabs [data-kind=clip]');
    await gw.click('.gallery-tabs [data-kind=chat]');
    await gw.waitForFunction(() => document.querySelectorAll('.is-chat-image').length === 4, null, { timeout: 5000 }).catch(() => {});
    check(await gw.locator('.is-chat-image').count() === 4, 'voltar para a aba mostra a imagem nova');
    if (process.env.WSS_SHOTS) await gw.screenshot({ path: path.join(process.env.WSS_SHOTS, 'gallery-chat.png') });
    check(!errors.length, `sem erros (${errors.join(' | ')})`);
  } finally {
    await browser.close();
    if (hadRooms === null) fs.rmSync(roomsFile, { force: true }); else fs.writeFileSync(roomsFile, hadRooms);
    fs.rmSync(path.join(archiveDir, ROOM), { recursive: true, force: true });
    restart();
  }
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

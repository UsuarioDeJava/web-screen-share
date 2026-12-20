// Imagens da conversa (5.0.2). Sobe o servidor com um canal de texto #memes que tem uma imagem
// antiga no histórico em arquivo. A Ana e a Bia (navegador) mandam imagens no chat da sala. O
// botão de imagens no topo do chat troca as mensagens pela grade das imagens daquela conversa,
// por dia: as da sala, e no canal só as dele (a do histórico também). Abre no visualizador, o
// botão direito dá o menu, imagem nova aparece na hora, Esc volta às mensagens. A Galeria não
// tem mais a aba de imagens e, no navegador, o botão dela só aparece com alguém com galeria.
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
  const grid = (page) => page.$$eval('#chat-media .chat-media-item', (els) => els.map((b) => ({ tip: b.dataset.tip, img: b.querySelector('img')?.naturalWidth || 0 })));
  try {
    const ana = await join(`Ana${stamp}`);
    const bia = await join(`Bia${stamp}`);
    await sendImage(ana, 'da Ana');
    await sendImage(bia, 'da Bia');

    // O botão no topo do chat: a grade no lugar das mensagens.
    check(await bia.isVisible('#btn-chat-images'), 'o botão de imagens fica no topo do chat');
    await bia.click('#btn-chat-images');
    await bia.waitForFunction(() => document.querySelectorAll('#chat-media .chat-media-item').length === 2, null, { timeout: 8000 }).catch(() => {});
    let cards = await grid(bia);
    check(cards.length === 2, `as 2 imagens da sala, sem a do canal (${JSON.stringify(cards)})`);
    check(cards[0]?.tip?.startsWith(`Bia${stamp} · `) && cards[1]?.tip?.startsWith(`Ana${stamp} · `), 'as mais novas primeiro, com quem mandou e a hora');
    check(await bia.evaluate(() => document.getElementById('chat-list').offsetParent === null && document.getElementById('chat-input').offsetParent === null), 'as mensagens e o campo saem enquanto a grade está aberta');
    check(await bia.getAttribute('#btn-chat-images', 'aria-pressed') === 'true', 'o botão fica marcado');
    check(await bia.textContent('#chat-media .chat-media-day') === 'Hoje', 'separadas por dia');
    await bia.waitForFunction(() => [...document.querySelectorAll('#chat-media img')].every((i) => i.naturalWidth > 0), null, { timeout: 5000 }).catch(() => {});
    cards = await grid(bia);
    check(cards.every((c) => c.img > 0), 'as miniaturas carregam');

    // Visualizador e menu.
    await bia.locator('#chat-media .chat-media-item').first().click();
    await bia.waitForFunction(() => document.getElementById('image-view')?.open, null, { timeout: 3000 }).catch(() => {});
    check(await bia.evaluate(() => document.getElementById('image-view').open && /\/chat-image\//.test(document.getElementById('image-view-img')?.getAttribute('src') || '')), 'clicar abre a imagem no visualizador');
    await bia.keyboard.press('Escape');
    await bia.waitForFunction(() => !document.getElementById('image-view').open, null, { timeout: 2000 }).catch(() => {});
    check(await bia.isVisible('#chat-media'), 'fechar o visualizador volta para a grade');
    await bia.locator('#chat-media .chat-media-item').nth(1).click({ button: 'right' });
    await sleep(300);
    const menu = await bia.$$eval('[role=menuitem]', (els) => els.filter((e) => e.offsetParent).map((e) => e.textContent.trim()).filter(Boolean));
    check(menu.includes('Ver imagem') && menu.includes('Salvar imagem'), `botão direito: o menu da imagem (${menu.join(' | ')})`);
    await bia.keyboard.press('Escape');

    // Imagem nova na conversa aparece na grade aberta.
    await sendImage(ana, 'mais uma');
    await bia.waitForFunction(() => document.querySelectorAll('#chat-media .chat-media-item').length === 3, null, { timeout: 5000 }).catch(() => {});
    check((await grid(bia)).length === 3, 'imagem nova aparece na grade aberta');
    if (process.env.WSS_SHOTS) await bia.screenshot({ path: path.join(process.env.WSS_SHOTS, 'chat-images.png') });

    // Esc volta às mensagens.
    await bia.locator('#chat-media').focus();
    await bia.keyboard.press('Escape');
    check(await bia.isHidden('#chat-media') && await bia.isVisible('#chat-list'), 'Esc volta para as mensagens');

    // No canal de texto: só as dele, com a do histórico.
    await bia.evaluate((id) => document.querySelector(`.text-channel[data-room="${id}"]`).click(), ROOM);
    await bia.waitForFunction(() => document.querySelector('.chat-title')?.textContent === '# memes', null, { timeout: 5000 }).catch(() => {});
    await bia.click('#btn-chat-images');
    await bia.waitForFunction(() => document.querySelectorAll('#chat-media .chat-media-item').length === 1, null, { timeout: 8000 }).catch(() => {});
    cards = await grid(bia);
    check(cards.length === 1 && cards[0].tip?.startsWith('Duda · '), `no canal, só a dele, do histórico (${JSON.stringify(cards)})`);
    const day = await bia.textContent('#chat-media .chat-media-day');
    check(day && day !== 'Hoje' && day !== 'Ontem', `com o dia dela (${day})`);
    if (process.env.WSS_SHOTS) await bia.screenshot({ path: path.join(process.env.WSS_SHOTS, 'chat-images-channel.png') });

    // A Galeria sem a aba e, no navegador, sem o botão (ninguém com galeria).
    check(!(await bia.isVisible('#btn-gallery')), 'sem ninguém com galeria, o botão Galeria some no navegador');
    check(!(await bia.$('.gallery-tabs [data-kind=chat]')), 'a Galeria não tem mais a aba de imagens do chat');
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

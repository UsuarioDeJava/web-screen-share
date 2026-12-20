// Coluna das transmissões ao lado do canal de texto (5.0.2). O Paolinho transmite e a Bia abre o
// canal #memes: as transmissões vão para a coluna do lado. A borda entre o chat e a coluna
// arrasta (mínimo de 240px, o chat fica com ao menos 360px), guarda a largura, volta a 340px
// com dois cliques. Num quadro estreito a barra de baixo não embola: o nome encolhe, o selo do
// replay vira bolinha e os botões que não cabem vão para o menu do "⋯".
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('./playwright.cjs');
const BASE = 'http://localhost:3002';
const DATA = path.join(process.env.WSS_E2E_OUT || '/tmp/wss-e2e', 'data');
const ROOM = 'f_aaaaaaaaaaa4';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const restart = () => execFileSync('sh', [path.join(__dirname, 'obs-env.sh')], { stdio: 'ignore' });

(async () => {
  fs.mkdirSync(DATA, { recursive: true });
  const roomsFile = path.join(DATA, 'rooms.json');
  const hadRooms = fs.existsSync(roomsFile) ? fs.readFileSync(roomsFile, 'utf8') : null;
  fs.writeFileSync(roomsFile, JSON.stringify({ rooms: [{ id: 'sala', name: 'Geral' }, { id: ROOM, name: 'memes', kind: 'text' }] }));
  restart();

  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const errors = [];
  const stamp = Date.now() % 1000;
  async function join(nick, share) {
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    if (share) await context.addInitScript(require('./fake-capture.js'));
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
    return page;
  }
  // Larguras: o chat, a coluna e onde fica a alça.
  const sizes = (page) => page.evaluate(() => {
    const r = (sel) => document.querySelector(sel)?.getBoundingClientRect();
    const chat = r('#chat'), stage = r('.stage'), grip = r('#stage-resize'), tile = r('.tile');
    return { chat: Math.round(chat.width), chatRight: Math.round(chat.right), stage: Math.round(stage.width), stageLeft: Math.round(stage.left),
      grip: grip.width ? Math.round(grip.left + grip.width / 2) : null, tile: tile ? Math.round(tile.width) : 0,
      saved: localStorage.getItem('wss-tile-col') };
  });
  // A barra do primeiro quadro: nada passa por cima de nada.
  const bar = (page) => page.evaluate(() => {
    const t = document.querySelector('.tile');
    const shown = (e) => e.getClientRects().length && e.getBoundingClientRect().width > 0;
    const who = t.querySelector('.tile-who').getBoundingClientRect();
    const inWho = [...t.querySelectorAll('.tile-who > *')].filter(shown).map((e) => ({ n: e.className.split(' ')[0], r: e.getBoundingClientRect() }));
    const btns = [...t.querySelectorAll('.tile-actions > *, .tile-audio > *, .tile-end > *')].filter(shown).map((e) => ({ n: e.dataset.icon || e.className.split(' ')[0], r: e.getBoundingClientRect() }));
    const bad = [];
    for (const x of inWho) if (x.r.right > who.right + 1) bad.push(`${x.n} sai do nome`);
    for (const b of btns) if (b.r.left < who.right - 1) bad.push(`${b.n} em cima do nome`);
    for (let i = 1; i < btns.length; i += 1) if (btns[i].r.left < btns[i - 1].r.right - 1) bad.push(`${btns[i].n} em cima de ${btns[i - 1].n}`);
    const barBox = t.querySelector('.tile-bar').getBoundingClientRect();
    if (btns.length && btns[btns.length - 1].r.right > barBox.right + 1) bad.push('botão fora da barra');
    return { w: Math.round(t.getBoundingClientRect().width), bad, shown: btns.map((b) => b.n).join(','), who: inWho.map((x) => x.n).join(',') };
  });
  const drag = async (page, dx) => {
    const g = await page.locator('#stage-resize').boundingBox();
    const x = g.x + g.width / 2, y = g.y + g.height / 2;
    await page.mouse.move(x, y); await page.mouse.down();
    for (let i = 1; i <= 6; i += 1) { await page.mouse.move(x + (dx * i) / 6, y); await sleep(20); }
    await page.mouse.up(); await sleep(400);
  };
  try {
    const ana = await join(`Paolinho${stamp}`, true);
    await ana.click('#btn-share'); await sleep(2000);
    const bia = await join(`Bia${stamp}`);
    await bia.waitForSelector('.tile video', { timeout: 15000 });
    await bia.evaluate((id) => document.querySelector(`.text-channel[data-room="${id}"]`).click(), ROOM);
    await bia.waitForFunction(() => document.querySelector('.app.chat-stage.stage-tiles'), null, { timeout: 5000 });
    await sleep(600);
    // O replay gravando e o botão de clipe à vista (a transmissão do navegador não passa pelo
    // servidor de mídia, então liga só o visual).
    const fakeReplay = () => bia.evaluate(() => { const t = document.querySelector('.tile'); t.querySelector('.tag-replay').hidden = false; t.querySelector('.clip-btn').hidden = false; t.querySelector('.replay-tile-btn').hidden = false; });
    await fakeReplay();

    let s = await sizes(bia);
    check(s.stage === 340 && s.grip !== null && Math.abs(s.grip - s.chatRight) <= 1 && Math.abs(s.stageLeft - s.chatRight) <= 1, `a alça fica entre o chat e a coluna de 340px (${JSON.stringify(s)})`);
    let b = await bia.evaluate(() => getComputedStyle(document.getElementById('stage-resize')).cursor);
    check(b === 'col-resize', `o cursor de arrastar na alça (${b})`);
    let r = await bar(bia);
    check(!r.bad.length && r.who.includes('tag-replay'), `quadro de ${r.w}px: a barra não embola, a bolinha do replay aparece (${r.who} | ${r.shown} ${r.bad.join('; ')})`);
    check(!r.shown.includes('pin') && !r.shown.includes('rec') && !r.shown.includes('maximize'), `quadro de ${r.w}px: fixar, replay e tela cheia saem da barra (${r.shown})`);
    await bia.locator('.tile').first().hover();
    await bia.locator('.tile .more-btn').first().click(); await sleep(300);
    const menu = await bia.$$eval('.img-menu-item', (els) => els.map((e) => e.textContent.trim()));
    check(['Reagir', 'Gravar replay', 'Fixar em destaque'].every((x) => menu.some((m) => m.startsWith(x))) && !menu.some((m) => m.startsWith('Capturar imagem')),
      `o menu do "⋯" tem o que saiu da barra, e o print segue na barra (${menu.join(' | ')})`);
    await bia.locator('.img-menu-item', { hasText: 'Reagir' }).click(); await sleep(200);
    check(await bia.isVisible('.tile .react-pop'), 'Reagir pelo menu abre as reações');
    await bia.keyboard.press('Escape'); await bia.mouse.click(400, 400); await sleep(200);

    const before = s.tile;
    await drag(bia, -200);
    s = await sizes(bia);
    check(Math.abs(s.stage - 540) <= 2 && Math.abs(s.stageLeft - s.chatRight) <= 1 && s.saved === String(s.stage), `arrastando 200px: a coluna fica com 540px e guarda (${JSON.stringify(s)})`);
    check(s.tile > before + 150, `o quadro cresce com a coluna (${before} → ${s.tile}px)`);
    await fakeReplay();
    r = await bar(bia);
    check(!r.bad.length && r.shown.includes('pin') && r.shown.includes('rec'), `quadro de ${r.w}px: fixar e replay voltam para a barra (${r.shown} ${r.bad.join('; ')})`);

    await drag(bia, 900);
    await fakeReplay();
    s = await sizes(bia);
    check(s.stage === 240, `arrastando para a direita: para nos 240px (${s.stage})`);
    r = await bar(bia);
    check(!r.bad.length && r.who.includes('avatar'), `quadro de ${r.w}px: a barra ainda não embola (${r.who} | ${r.shown} ${r.bad.join('; ')})`);

    await drag(bia, -2000);
    s = await sizes(bia);
    check(s.chat >= 359 && s.chat <= 362, `arrastando para a esquerda: o chat fica com 360px (${JSON.stringify(s)})`);
    await bia.setViewportSize({ width: 1100, height: 800 }); await sleep(500);
    s = await sizes(bia);
    check(s.chat >= 359 && Math.abs(s.stageLeft - s.chatRight) <= 1, `janela menor: o chat não fica menor que 360px (${JSON.stringify(s)})`);
    await bia.setViewportSize({ width: 1600, height: 900 }); await sleep(400);

    await drag(bia, 500);
    const kept = (await sizes(bia)).stage;
    await bia.reload();
    await bia.waitForSelector('#login-form, #app:not([hidden])');
    if (await bia.isVisible('#login-form')) { await bia.fill('#nick', `Bia${stamp}`); await bia.click('#login-btn'); }
    await bia.waitForSelector('#app:not([hidden])');
    await bia.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
    await bia.waitForSelector('.tile video', { timeout: 15000 });
    await bia.evaluate((id) => document.querySelector(`.text-channel[data-room="${id}"]`).click(), ROOM);
    await sleep(800);
    s = await sizes(bia);
    check(Math.abs(s.stage - kept) <= 1, `depois de recarregar, a largura volta (${kept} → ${s.stage})`);
    await bia.dblclick('#stage-resize'); await sleep(300);
    s = await sizes(bia);
    check(s.stage === 340 && s.saved === '340', `dois cliques na alça: volta para 340px (${JSON.stringify(s)})`);

    await bia.locator('#btn-chat-close').click(); await sleep(400);
    check(!(await bia.isVisible('#stage-resize')), 'fechando o canal, a alça some');
    check(!errors.length, `sem erros na página (${errors.join(' | ')})`);
  } catch (e) {
    console.error(e);
    failures += 1;
  } finally {
    await browser.close();
    if (hadRooms === null) fs.rmSync(roomsFile, { force: true }); else fs.writeFileSync(roomsFile, hadRooms);
    restart();
  }
  console.log(failures ? `\n${failures} falha(s)` : '\nTudo certo');
  process.exit(failures ? 1 : 0);
})();

// Canais de texto e o chat no meio da tela (5.0). Sobe o servidor com um canal #memes que já
// tem 120 mensagens antigas no histórico em arquivo. Sem transmissões, o chat da sala fica no
// meio da tela; o canal aparece na lista com as não lidas e abre no meio, com as transmissões
// numa coluna do lado; rolando para cima, carrega as antigas até o início do canal sem pular
// o que está na tela. Trocar de sala já entra na voz.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('./playwright.cjs');
const { createChatArchive } = require('../../../server/chat-archive');
const BASE = 'http://localhost:3002';
const DATA = path.join(process.env.WSS_E2E_OUT || '/tmp/wss-e2e', 'data');
const ROOM = 'f_aaaaaaaaaaa1';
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
  const t0 = Date.now() - 1e7;
  const seed = createChatArchive({ dir: archiveDir });
  seed.append(ROOM, Array.from({ length: 120 }, (_, i) => ({ id: t0 + i, name: i % 2 ? 'Bia' : 'Duda', text: `meme antigo ${i}`, at: t0 + i * 1000, author: 'n:x' })));
  await seed.flush();
  restart();

  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const errors = [];
  async function join(nick, { share = false } = {}) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, permissions: ['microphone'] });
    if (share) await context.addInitScript(require('./fake-capture.js'));
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
    return page;
  }
  const say = async (page, text) => { await page.fill('#chat-input', text); await page.press('#chat-input', 'Enter'); await sleep(200); };
  const cls = (page) => page.evaluate(() => document.getElementById('app').className);
  const openChannel = (page) => page.evaluate((id) => document.querySelector(`.text-channel[data-room="${id}"]`).click(), ROOM);
  try {
    const ana = await join('Ana');
    await sleep(500);
    // Sem transmissões: o chat da sala no meio, no lugar do aviso.
    let c = await cls(ana);
    check(c.includes('chat-stage') && !c.includes('text-view'), `sem transmissões, o chat fica no meio (${c})`);
    check(await ana.locator('#empty').isHidden(), 'o aviso "Ninguém está transmitindo" sai');
    check(await ana.locator('.chat-title').textContent() === 'Chat · Geral', 'o título diz de que sala é o chat');
    await say(ana, 'oi sala');
    check(await ana.locator('.chat-msg', { hasText: 'oi sala' }).isVisible(), 'a mensagem aparece no meio');

    // O canal na lista, com as não lidas.
    const bia = await join('Bia');
    await openChannel(bia);
    await bia.waitForFunction(() => document.getElementById('app').classList.contains('text-view'));
    await say(bia, 'oi memes');
    await ana.waitForFunction((id) => document.querySelector(`.text-channel[data-room="${id}"] .room-unread`)?.textContent === '1', ROOM, { timeout: 5000 }).catch(() => {});
    const badge = await ana.locator(`.text-channel[data-room="${ROOM}"] .room-unread`).evaluate((n) => ({ hidden: n.hidden, text: n.textContent }));
    check(!badge.hidden && badge.text === '1', `#memes conta a não lida (${JSON.stringify(badge)})`);
    check(!(await ana.locator('.chat-msg', { hasText: 'oi memes' }).count()), 'a mensagem do canal não entra no chat da sala');

    // Abre o canal: no meio, com # no título e as últimas 50.
    await openChannel(ana);
    await ana.waitForFunction(() => document.querySelectorAll('#chat-list .chat-msg').length >= 50, null, { timeout: 5000 }).catch(() => {});
    c = await cls(ana);
    check(c.includes('text-view') && c.includes('chat-stage'), `o canal abre no meio (${c})`);
    check(await ana.locator('.chat-title').textContent() === '# memes', 'título # memes');
    check(await ana.locator('#chat-input').getAttribute('placeholder') === 'Mensagem para #memes', 'o campo diz para onde vai');
    const lines = () => ana.evaluate(() => [...document.querySelectorAll('#chat-list .chat-msg')].map((li) => li.querySelector('.chat-text').textContent));
    let shown = await lines();
    check(shown.length === 50 && shown.at(-1) === 'oi memes' && shown[0] === 'meme antigo 71', `as últimas 50 (${shown.length}: ${shown[0]} … ${shown.at(-1)})`);
    const unread = await ana.locator(`.text-channel[data-room="${ROOM}"] .room-unread`).isHidden();
    check(unread, 'aberto, a não lida some');

    // Rolando para cima: carrega as antigas sem pular o que está na tela.
    const anchor = await ana.evaluate(() => {
      document.getElementById('chat-list').scrollTop = 0;
      const li = document.querySelector('#chat-list .chat-msg');
      return { id: li.dataset.id, top: li.getBoundingClientRect().top };
    });
    await ana.waitForFunction(() => document.querySelectorAll('#chat-list .chat-msg').length >= 100, null, { timeout: 5000 }).catch(() => {});
    const after = await ana.evaluate((id) => { const li = document.querySelector(`#chat-list .chat-msg[data-id="${id}"]`); return { top: li.getBoundingClientRect().top, count: document.querySelectorAll('#chat-list .chat-msg').length }; }, anchor.id);
    check(after.count >= 100, `carregou mais (${after.count})`);
    check(Math.abs(after.top - anchor.top) < 120, `a que estava em cima continua no lugar (${Math.round(anchor.top)} → ${Math.round(after.top)})`);
    for (let i = 0; i < 6; i++) { await ana.evaluate(() => { document.getElementById('chat-list').scrollTop = 0; }); await sleep(400); }
    shown = await lines();
    const start = await ana.locator('.chat-top-start').textContent().catch(() => '');
    check(shown.length === 121 && shown[0] === 'meme antigo 0', `chegou na primeira (${shown.length}: ${shown[0]})`);
    check(start === 'Início de #memes', `e mostra o início do canal (${start})`);

    // Alguém transmite: no canal, a transmissão fica numa coluna do lado.
    const caio = await join('Caio', { share: true });
    await caio.click('#btn-share');
    await caio.waitForSelector('.tile-self', { timeout: 10000 });
    await ana.waitForSelector('#grid-inner > .tile:not([hidden])', { timeout: 20000 });
    await sleep(800);
    c = await cls(ana);
    const col = await ana.evaluate(() => { const st = document.querySelector('.stage').getBoundingClientRect(); const chat = document.getElementById('chat').getBoundingClientRect(); return { stage: Math.round(st.width), right: Math.round(st.right), chatRight: Math.round(chat.right) }; });
    check(c.includes('text-view') && c.includes('stage-tiles'), `canal aberto com transmissão (${c})`);
    check(col.stage > 250 && col.stage < 420 && col.right >= 1430 && col.chatRight <= 1440 - col.stage + 2, `a transmissão numa coluna do lado (${JSON.stringify(col)})`);
    // Fecha o canal: volta para a sala, com a transmissão grande.
    await ana.click('#btn-chat-close');
    await sleep(500);
    c = await cls(ana);
    check(!c.includes('chat-stage') && !c.includes('text-view'), `fechou o canal: a sala com a transmissão (${c})`);
    check(await ana.locator('.chat-title').textContent() === 'Chat · Geral', 'o chat volta para o lado');
    // A transmissão acaba: o chat volta para o meio; desligando o chat, o aviso volta.
    await caio.close();
    await ana.waitForFunction(() => document.getElementById('app').classList.contains('chat-stage'), null, { timeout: 15000 }).catch(() => {});
    check((await cls(ana)).includes('chat-stage'), 'sem transmissões de novo: o chat no meio');
    const roomChat = () => ana.evaluate(() => document.querySelector('#rooms .room.is-current .room-chat').click());
    await roomChat();
    await sleep(400);
    check(!(await cls(ana)).includes('chat-stage') && await ana.locator('#empty').isVisible(), 'chat desligado no botão da sala: o aviso volta');
    await roomChat();

    // Trocar de sala já entra na voz (com o aviso de como silenciar).
    await ana.click('#btn-people');
    await ana.evaluate(() => document.getElementById('btn-room-new').click());
    await ana.fill('#room-new-name', 'Jogatina');
    await ana.press('#room-new-name', 'Enter');
    await ana.waitForFunction(() => !document.getElementById('voice-controls').hidden, null, { timeout: 10000 }).catch(() => {});
    check(!(await ana.locator('#voice-controls').isHidden()), 'trocou de sala: já está na voz');
    const toast = await ana.locator('.notice').allTextContents().catch(() => []);
    check(toast.some((t) => t.includes('Você entrou na voz.') && t.includes('liga e desliga o microfone')), `o aviso diz como silenciar (${toast.join(' | ')})`);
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

// Salas de ponta a ponta no navegador: a Ana cria uma sala temporária e transmite lá; a Bia
// (na voz) vê a sala na lista, entra, assiste e conversa; o Cid fica na Geral e não vê nada
// disso; quando todo mundo sai, a temporária some.
const { chromium } = require('./playwright.cjs');
const fakeCapture = require('./fake-capture.js');
const SHOTS = process.env.SHOTS || '/tmp';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function join(browser, nick, capture = false) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 }, permissions: ['microphone'] });
  if (capture) await ctx.addInitScript(fakeCapture);
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto('http://localhost:3002/');
  await page.evaluate(() => localStorage.removeItem('wss-room'));
  await page.fill('#nick', nick);
  await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  // A lista do lado fica recolhida: abre e fixa.
  await page.click('#btn-people');
  await page.waitForTimeout(300);
  await page.click('#btn-sidebar-close');
  await page.waitForTimeout(300);
  return page;
}
const rooms = (page) => page.evaluate(() => [...document.querySelectorAll('#rooms .room')].map((r) => ({
  id: r.dataset.room, current: r.classList.contains('is-current'), name: r.querySelector('.room-name-text')?.textContent,
  temp: Boolean(r.querySelector('.room-icon.is-temp')), live: r.querySelector('.room-live')?.textContent || '',
  members: r.classList.contains('is-current') ? [...r.querySelectorAll('#user-list .user-name')].map((n) => n.textContent)
    : [...r.querySelectorAll('.room-member-name')].map((n) => n.textContent) })));
const title = (page) => page.evaluate(() => document.getElementById('room-title').textContent);
const waitRooms = async (page, test, label, ms = 8000) => {
  const check = eval(test);
  for (let t = 0; t < ms; t += 200) {
    const list = await rooms(page);
    if (check(list)) return true;
    await sleep(200);
  }
  console.log('  (', label, JSON.stringify(await rooms(page)), ')');
  return false;
};
const tileOf = (page, name) => page.evaluate((n) => {
  const t = [...document.querySelectorAll('.tile:not(.tile-self)')].find((x) => x.querySelector('.tile-name')?.textContent.includes(n) && !x.hidden);
  const v = t && t.querySelector('video');
  return v ? { ready: v.readyState, w: v.videoWidth } : null;
}, name);

(async () => {
  const browser = await chromium.launch({ headless: false, args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ana = await join(browser, 'Ana', true);
  const bia = await join(browser, 'Bia');
  const cid = await join(browser, 'Cid');
  let r = await rooms(cid);
  const geral = r.find((x) => x.name === 'Geral');
  check(geral && geral.current && ['Ana', 'Bia', 'Cid'].every((n) => geral.members.includes(n)), `todo mundo na Geral (${JSON.stringify(r)})`);
  check(await title(cid) === 'Geral', 'o título em cima é o nome da sala');

  // A Bia e o Cid na voz da Geral.
  await bia.click('#btn-voice'); await cid.click('#btn-voice');
  await bia.waitForFunction(() => document.querySelector('#voice-controls') && !document.querySelector('#voice-controls').hidden, null, { timeout: 8000 });
  await sleep(1500);

  // A Ana cria a temporária pelo +.
  await ana.click('#btn-room-new');
  check(await ana.isVisible('#room-new'), 'o + abre o campo da sala nova');
  check(await ana.inputValue('#room-new-name') === 'Sala do Ana', 'com um nome sugerido');
  await ana.fill('#room-new-name', 'Jogatina');
  await ana.press('#room-new-name', 'Enter');
  await ana.waitForFunction(() => document.getElementById('room-title').textContent === 'Jogatina', null, { timeout: 5000 }).catch(() => {});
  check(await title(ana) === 'Jogatina', 'a Ana foi pra sala nova');
  r = await rooms(ana);
  const jog = r.find((x) => x.name === 'Jogatina');
  check(jog && jog.current && jog.temp && jog.members.join() === 'Ana', `a sala nova é temporária e só tem a Ana (${JSON.stringify(jog)})`);
  check(await ana.isVisible('#room-title .room-icon.is-temp'), 'o título tem o ícone da temporária');
  check(await waitRooms(cid, `(list) => list.some((x) => x.name === 'Jogatina' && x.temp && x.members.join() === 'Ana')`, 'cid vê a sala'), 'o Cid vê a temporária na lista com a Ana');
  // O balãozinho do ícone.
  await cid.hover('#rooms .room-icon.is-temp');
  await sleep(600);
  const tip = await cid.evaluate(() => { const t = document.querySelector('.wss-tip'); return t && !t.hidden ? t.textContent : null; });
  check(/Temporária/.test(tip || ''), `passando o mouse no ícone: "${tip}"`);
  await cid.locator('#sidebar').screenshot({ path: `${SHOTS}/rooms-sidebar.png` });

  // A Ana transmite na temporária: o Cid (na Geral) não recebe.
  await ana.click('#btn-share');
  await ana.waitForSelector('.tile-self', { timeout: 10000 });
  await sleep(1500);
  check(!(await tileOf(cid, 'Ana')), 'o Cid não vê a transmissão de outra sala');
  check(await waitRooms(cid, `(list) => list.some((x) => x.name === 'Jogatina' && x.live === '1')`, 'live'), 'mas a lista mostra a sala com 1 ao vivo');

  // A Bia entra na Jogatina (clicando na sala): vê e assiste a Ana; a voz vai junto.
  await bia.click('#rooms .room:not(.is-current) .room-head >> text=Jogatina');
  await bia.waitForFunction(() => document.getElementById('room-title').textContent === 'Jogatina', null, { timeout: 5000 }).catch(() => {});
  check(await title(bia) === 'Jogatina', 'a Bia trocou de sala');
  const seen = await bia.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile:not(.tile-self)')].find((x) => x.querySelector('.tile-name')?.textContent.includes('Ana'));
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.videoWidth > 0;
  }, null, { timeout: 20000 }).then(() => true, () => false);
  check(seen, 'a Bia assiste a transmissão da Ana na sala nova');
  check(await waitRooms(cid, `(list) => { const g = list.find((x) => x.name === 'Geral'); const j = list.find((x) => x.name === 'Jogatina'); return g && j && !g.members.includes('Bia') && j.members.includes('Bia'); }`, 'cid vê bia mudar'), 'o Cid vê a Bia sair da Geral pra Jogatina');
  const biaVoice = await bia.evaluate(() => !document.getElementById('voice-controls').hidden);
  check(biaVoice, 'a Bia continua na voz');
  const voiceShown = await cid.waitForFunction(() => Boolean(document.querySelector('#rooms .room:not(.is-current) .room-member-voice')), null, { timeout: 5000 }).then(() => true, () => false);
  check(voiceShown, 'a lista mostra a Bia na voz da outra sala');
  const cidVoicePeers = await cid.evaluate(() => [...document.querySelectorAll('#user-list .user')].filter((li) => li.querySelector('.voice-indicator, [data-voice-id]')).length);
  check(cidVoicePeers <= 1, `na voz da Geral, o Cid ficou sozinho (${cidVoicePeers})`);

  // Chat: o de cada sala; quem está em outra vê a não lida no botão do chat dela.
  await bia.click('#rooms .room.is-current .room-chat');
  await bia.fill('#chat-input', 'oi jogatina');
  await bia.press('#chat-input', 'Enter');
  await sleep(800);
  const anaChat = await ana.evaluate(() => document.getElementById('chat-list').textContent);
  const cidChat = await cid.evaluate(() => document.getElementById('chat-list').textContent);
  check(/oi jogatina/.test(anaChat) && !/oi jogatina/.test(cidChat), 'a mensagem fica no chat da sala');
  const cidUnread = await cid.evaluate(() => [...document.querySelectorAll('#rooms .room')].find((r) => r.querySelector('.room-name-text')?.textContent === 'Jogatina')?.querySelector('.room-unread')?.textContent);
  check(cidUnread === '1', `o Cid, na Geral, vê a não lida no chat da Jogatina (${cidUnread})`);
  await bia.screenshot({ path: `${SHOTS}/rooms-bia.png` });

  // A Ana para e todo mundo volta pra Geral: a temporária some.
  await ana.click('#rooms .room:not(.is-current) .room-head >> text=Geral');
  await bia.click('#rooms .room:not(.is-current) .room-head >> text=Geral');
  check(await waitRooms(cid, `(list) => !list.some((x) => x.name === 'Jogatina')`, 'sumiu'), 'todo mundo saiu: a temporária sumiu');
  const anaBack = await tileOf(cid, 'Ana');
  check(Boolean(anaBack), 'a transmissão da Ana veio junto pra Geral');
  // O menu das salas pelo nome em cima: cria uma sala por ele.
  await cid.click('#room-title');
  check(await cid.isVisible('.room-menu'), 'clicar no nome da sala abre o menu das salas');
  await cid.fill('.room-menu-new input', 'Pelo menu');
  await cid.screenshot({ path: `${SHOTS}/rooms-menu.png` });
  await cid.press('.room-menu-new input', 'Enter');
  await cid.waitForFunction(() => document.getElementById('room-title').textContent.includes('Pelo menu'), null, { timeout: 5000 }).catch(() => {});
  await cid.waitForSelector('.room-menu', { state: 'hidden', timeout: 2000 }).catch(() => {});
  check((await title(cid)).includes('Pelo menu') && await cid.isHidden('.room-menu'), 'criou pelo menu e entrou');
  // Celular: a sala atual vira um chip na faixa de cima, que abre o menu.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 1 });
  const dan = await ctx.newPage();
  dan.errors = [];
  dan.on('pageerror', (e) => dan.errors.push(e.message));
  await dan.goto('http://localhost:3002/');
  await dan.evaluate(() => localStorage.removeItem('wss-room'));
  await dan.fill('#nick', 'Dan'); await dan.click('#login-btn');
  await dan.waitForSelector('#app:not([hidden])');
  await sleep(800);
  check(await dan.isVisible('#rooms .room-head.is-current'), 'no celular, a sala atual aparece na faixa de cima');
  await dan.screenshot({ path: `${SHOTS}/rooms-phone.png` });
  await dan.click('#rooms .room-head.is-current');
  check(await dan.isVisible('.room-menu'), 'e abre o menu das salas');
  await dan.screenshot({ path: `${SHOTS}/rooms-phone-menu.png` });
  await dan.click('.room-menu .room-menu-item >> text=Pelo menu');
  await dan.waitForFunction(() => document.querySelector('#rooms .room-head.is-current')?.textContent.includes('Pelo menu'), null, { timeout: 5000 }).catch(() => {});
  check((await dan.evaluate(() => document.querySelector('#rooms .room-head.is-current').textContent)).includes('Pelo menu'), 'trocou de sala pelo celular');
  // Quem passa da borda, para o registro dizer.
  const overflow = await dan.evaluate(() => (document.documentElement.scrollWidth <= innerWidth ? null : [document.documentElement.scrollWidth, innerWidth, ...[...document.body.querySelectorAll('*')].filter((n) => n.getBoundingClientRect().right > innerWidth + 0.5)
    .map((n) => `${n.tagName}#${n.id}.${n.className.baseVal ?? n.className} ${Math.round(n.getBoundingClientRect().left)}-${Math.round(n.getBoundingClientRect().right)}`)].slice(0, 14).join(' ; ')));
  check(!overflow, `sem rolagem pro lado no celular (${overflow || 'ok'})`);
  const errors = [...ana.errors, ...bia.errors, ...cid.errors, ...dan.errors];
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

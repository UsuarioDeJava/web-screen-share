// Chat de cada sala (navegador): o botão do chat em cada sala da lista (sem o botão único no
// computador), a não lida no botão da outra sala, abrir o chat de outra sala pela lista
// (título, campo, aceso), responder com @ de quem está lá, reagir e editar chegando para quem
// está nela, o chat da sua sala continuando só com o dela, e clicar de novo fechando.
const { chromium } = require('./playwright.cjs');
const SHOTS = process.env.SHOTS || '';
const RUN = Date.now().toString(36).slice(-4); // a Geral guarda o histórico entre uma rodada e outra
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  async function person(name, docked = '1') {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.addInitScript((d) => { localStorage.setItem('wss-chat', '0'); localStorage.setItem('wss-chat-docked', d); localStorage.removeItem('wss-room'); }, docked);
    await page.goto('http://localhost:3002/');
    await page.fill('#nick', name); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.click('#btn-people'); await sleep(300); await page.click('#btn-sidebar-close'); await sleep(300); // fixa a lista
    return page;
  }
  const ana = await person('Ana');
  const bia = await person('Bia');
  check(await ana.isHidden('#btn-chat'), 'no computador, sem o botão de chat único');
  // A Bia cria a Sala 2 e vai pra lá.
  await bia.click('#btn-room-new'); await bia.fill('#room-new-name', 'Sala 2'); await bia.press('#room-new-name', 'Enter');
  const inSala2 = () => [...document.querySelectorAll('#rooms .room')].find((r) => r.querySelector('.room-name-text')?.textContent === 'Sala 2' && r.textContent.includes('Bia'));
  await ana.waitForFunction(inSala2);
  const sala2 = await ana.evaluate((fn) => eval(fn)().dataset.room, `(${inSala2})`);
  const chatBtn = (page, room) => page.locator(`#rooms .room[data-room="${room}"] .room-chat`);
  check(await chatBtn(ana, 'sala').isVisible() && await chatBtn(ana, sala2).isVisible(), 'cada sala tem o botão do chat');
  // A Bia fala na Sala 2: a Ana (na Geral) vê a não lida no botão da Sala 2.
  await bia.click(`#rooms .room[data-room="${sala2}"] .room-chat`);
  await bia.fill('#chat-input', 'alguém aí na sala 2?'); await bia.press('#chat-input', 'Enter');
  await ana.waitForFunction((r) => document.querySelector(`#rooms .room[data-room="${r}"] .room-unread`)?.textContent === '1', sala2);
  check(true, 'a não lida aparece no botão da Sala 2');
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/room-chat-unread.png` });
  // A Ana abre o chat da Sala 2 pela lista, responde e reage.
  await chatBtn(ana, sala2).click();
  await ana.locator('.chat-msg', { hasText: 'alguém aí na sala 2?' }).waitFor();
  check((await ana.textContent('.chat-title')) === 'Chat · Sala 2', `título: ${await ana.textContent('.chat-title')}`);
  check((await ana.getAttribute('#chat-input', 'placeholder')) === 'Mensagem para Sala 2', 'o campo diz pra onde vai');
  check(await ana.isHidden(`#rooms .room[data-room="${sala2}"] .room-unread`), 'abriu: lida');
  check(await chatBtn(ana, sala2).evaluate((b) => b.classList.contains('active')), 'o botão da Sala 2 aceso');
  const msg = ana.locator('.chat-msg', { hasText: 'alguém aí na sala 2?' }).first();
  await msg.hover(); await msg.locator('[aria-label="Responder"]').click();
  await ana.fill('#chat-input', 'eu, da Geral! @'); 
  await ana.type('#chat-input', 'B');
  await ana.waitForSelector('.chat-form .mention-list:not([hidden])');
  const opts = await ana.$$eval('.chat-form .mention-name', (els) => els.map((e) => e.textContent));
  check(JSON.stringify(opts) === '["Bia"]', `@ no chat da Sala 2: quem está lá ${JSON.stringify(opts)}`);
  await ana.press('#chat-input', 'Enter'); await ana.press('#chat-input', 'Enter');
  const got = bia.locator('.chat-msg', { hasText: 'eu, da Geral!' });
  await got.waitFor();
  check((await got.locator('.chat-reply-name').textContent()) === 'Bia' && await got.evaluate((li) => li.classList.contains('mention')), 'a Bia recebe na Sala 2 a resposta da Ana, como menção');
  await msg.hover(); await msg.locator('[aria-label="Reagir"]').click();
  await ana.locator('.chat-picker-emoji', { hasText: '👍' }).click();
  await bia.locator('.chat-msg', { hasText: 'alguém aí na sala 2?' }).first().locator('.chat-reaction', { hasText: '👍' }).waitFor();
  check(true, 'a reação da Ana chega na Sala 2');
  const mine = ana.locator('.chat-msg', { hasText: 'eu, da Geral!' });
  await mine.hover(); await mine.locator('[aria-label="Editar"]').click();
  await ana.fill('#chat-input', 'eu, da Geral! editado'); await ana.press('#chat-input', 'Enter');
  await bia.locator('.chat-msg .chat-text', { hasText: 'eu, da Geral! editado' }).waitFor();
  check(true, 'a edição da Ana chega na Sala 2');
  // A Geral continua com o chat dela.
  await bia.locator('.chat-msg', { hasText: 'alguém aí na sala 2?' }).first().waitFor();
  await chatBtn(ana, 'sala').click();
  await sleep(400);
  check((await ana.textContent('.chat-title')) === 'Chat · Geral', `de volta: ${await ana.textContent('.chat-title')}`);
  check(!(await ana.textContent('#chat-list')).includes('alguém aí na sala 2?'), 'o chat da Geral não tem as mensagens da Sala 2');
  await ana.fill('#chat-input', `oi geral ${RUN}`); await ana.press('#chat-input', 'Enter');
  await ana.locator('.chat-msg', { hasText: `oi geral ${RUN}` }).waitFor();
  await bia.waitForFunction(() => document.querySelector('#rooms .room[data-room="sala"] .room-unread')?.textContent === '1');
  check(true, 'a Bia vê a não lida da Geral');
  if (SHOTS) await bia.screenshot({ path: `${SHOTS}/room-chat-bia.png` });
  // Clicar de novo no botão da sala aberta fecha o chat.
  await chatBtn(ana, 'sala').click(); await sleep(300);
  check(!(await ana.evaluate(() => document.getElementById('app').classList.contains('show-chat'))), 'clicar de novo fecha');
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

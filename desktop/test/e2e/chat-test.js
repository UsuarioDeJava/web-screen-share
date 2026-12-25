// Chat na sala (navegador): responder pela ação da mensagem, o @ com a lista da sala
// (teclado e clique), a menção destacada pra quem foi citado, editar (pela ação, pela seta
// pra cima e Esc cancelando), reagir pelo seletor e pela reação dos outros, a citação
// levando à mensagem e, no celular, tocar na mensagem mostrando as ações.
const { chromium, devices } = require('./playwright.cjs');
const SHOTS = process.env.SHOTS || '';
const RUN = Date.now().toString(36).slice(-4); // o histórico fica no servidor entre uma rodada e outra
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  async function person(name) {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.addInitScript(() => { localStorage.setItem('wss-chat', '1'); localStorage.setItem('wss-chat-docked', '1'); });
    await page.goto('http://localhost:3002/');
    await page.fill('#nick', name);
    await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    return page;
  }
  const ana = await person('Ana');
  const bruno = await person('Bruno');
  const carla = await person('Carla Souza');
  await sleep(500);

  // Ana manda; Bruno responde pela ação da mensagem.
  await ana.fill('#chat-input', `Bora jogar hoje? ${RUN}`);
  await ana.press('#chat-input', 'Enter');
  const msg = bruno.locator('.chat-msg', { hasText: `Bora jogar hoje? ${RUN}` });
  await msg.waitFor();
  await msg.hover();
  check(await msg.locator('.chat-actions').isVisible(), 'passar o mouse mostra as ações');
  check(!(await msg.locator('.chat-actions [aria-label="Editar"]').isVisible()), 'mensagem de outra pessoa: sem Editar');
  await msg.locator('[aria-label="Responder"]').click();
  check((await bruno.textContent('#chat-compose-text')) === 'Respondendo a Ana', 'barra: Respondendo a Ana');
  await bruno.fill('#chat-input', `Bora! Chama ${RUN} a `);
  await bruno.type('#chat-input', '@ca');
  await bruno.waitForSelector('.chat-form .mention-list:not([hidden])');
  const options = await bruno.$$eval('.chat-form .mention-name', (els) => els.map((e) => e.textContent));
  check(options.length === 1 && options[0] === 'Carla Souza', `@ca: lista ${JSON.stringify(options)}`);
  if (SHOTS) await bruno.screenshot({ path: `${SHOTS}/chat-mention.png` });
  await bruno.press('#chat-input', 'Enter');
  check((await bruno.inputValue('#chat-input')) === `Bora! Chama ${RUN} a @Carla Souza `, `Enter completa o nick (${await bruno.inputValue('#chat-input')})`);
  await bruno.waitForSelector('.chat-form .mention-list', { state: 'hidden', timeout: 2000 }).catch(() => {});
  check(await bruno.isHidden('.chat-form .mention-list'), 'a lista fecha');
  await bruno.press('#chat-input', 'Enter');
  await bruno.waitForSelector('#chat-compose', { state: 'hidden' });
  const reply = ana.locator('.chat-msg', { hasText: `Bora! Chama ${RUN}` });
  await reply.waitFor();
  check((await reply.locator('.chat-reply').textContent()) === `AnaBora jogar hoje? ${RUN}`, 'a resposta mostra a mensagem respondida');
  check(await reply.evaluate((li) => li.classList.contains('mention')), 'resposta à Ana: destacada pra ela');
  const carlaLine = carla.locator('.chat-msg', { hasText: `Bora! Chama ${RUN}` });
  await carlaLine.waitFor();
  check(await carlaLine.evaluate((li) => li.classList.contains('mention') && li.querySelector('.chat-mention.is-me')?.textContent === '@Carla Souza'), '@Carla Souza: destaque pra Carla');

  // Clicar no @ com o mouse; @ no meio da frase; sem ninguém: sem lista.
  await ana.click('#chat-input');
  await ana.type('#chat-input', '@zz');
  await sleep(150);
  // A lista some com uma animação curta.
  check(await ana.waitForSelector('.chat-form .mention-list', { state: 'hidden', timeout: 1000 }).then(() => true, () => false), 'ninguém com esse nome: sem lista');
  await ana.fill('#chat-input', '');
  await ana.type('#chat-input', 'valeu @');
  await ana.waitForSelector('.chat-form .mention-list:not([hidden])');
  const all = await ana.$$eval('.chat-form .mention-name', (els) => els.map((e) => e.textContent));
  check(JSON.stringify(all) === JSON.stringify(['Bruno', 'Carla Souza']), `@: todo mundo da sala menos você ${JSON.stringify(all)}`);
  await ana.locator('.chat-form .mention-item', { hasText: 'Bruno' }).click();
  check((await ana.inputValue('#chat-input')) === 'valeu @Bruno ', 'clicar completa o nick');
  await ana.press('#chat-input', 'Enter');

  // Ana edita a própria mensagem: pela ação e pela seta pra cima.
  const own = ana.locator('.chat-msg', { hasText: `Bora jogar hoje? ${RUN}` }).first();
  await own.hover();
  await own.locator('[aria-label="Editar"]').click();
  check((await ana.textContent('#chat-compose-text')) === 'Editando mensagem' && (await ana.inputValue('#chat-input')) === `Bora jogar hoje? ${RUN}`, 'Editar: o texto no campo');
  await ana.fill('#chat-input', `Bora jogar hoje às 21h? ${RUN}`);
  await ana.press('#chat-input', 'Enter');
  const edited = bruno.locator('.chat-msg', { hasText: `Bora jogar hoje às 21h? ${RUN}` }).first();
  await edited.waitFor();
  check((await edited.locator('.chat-edited').textContent()) === 'editado', 'a edição aparece pra todos, com "editado"');
  await bruno.locator('.chat-reply-text', { hasText: `Bora jogar hoje às 21h? ${RUN}` }).waitFor();
  check(true, 'a citação da resposta acompanha a edição');
  await ana.click('#chat-input');
  await ana.press('#chat-input', 'ArrowUp');
  check((await ana.inputValue('#chat-input')) === 'valeu @Bruno', 'seta pra cima: edita a última mensagem sua');
  await ana.press('#chat-input', 'Escape');
  check((await ana.inputValue('#chat-input')) === '' && await ana.isHidden('#chat-compose'), 'Esc cancela a edição');

  // Reações: pelo seletor e clicando na reação de outra pessoa.
  await edited.hover();
  await edited.locator('[aria-label="Reagir"]').click();
  await bruno.waitForSelector('.chat-picker:not([hidden])');
  if (SHOTS) await bruno.screenshot({ path: `${SHOTS}/chat-picker.png` });
  await bruno.locator('.chat-picker-emoji', { hasText: '🔥' }).click();
  const chipAna = ana.locator('.chat-msg', { hasText: `Bora jogar hoje às 21h? ${RUN}` }).first().locator('.chat-reaction');
  await chipAna.waitFor();
  check((await chipAna.textContent()) === '🔥1', 'a reação chega pra Ana');
  const chipIs = async (text, mine) => {
    for (let i = 0; i < 120; i++) {
      if ((await chipAna.textContent()) === text && (await chipAna.evaluate((c) => c.classList.contains('mine'))) === mine) return true;
      await sleep(25);
    }
    return false;
  };
  await chipAna.click();
  check(await chipIs('🔥2', true), 'clicar na reação soma a sua');
  await chipAna.click();
  check(await chipIs('🔥1', false), 'clicar de novo tira a sua');

  // Clicar na citação leva até a mensagem.
  await ana.locator('.chat-reply').last().click();
  await sleep(300);
  check(await ana.locator('.chat-msg', { hasText: `Bora jogar hoje às 21h? ${RUN}` }).first().evaluate((li) => li.classList.contains('flash')), 'clicar na citação destaca a mensagem');

  // Chat recolhível (não fixado): escolhendo a reação, ele não recolhe.
  const peekCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await peekCtx.addInitScript(() => { localStorage.setItem('wss-chat', '1'); localStorage.setItem('wss-chat-docked', '0'); });
  const eva = await peekCtx.newPage();
  eva.on('pageerror', (e) => errors.push(`Eva: ${e.message}`));
  await eva.goto('http://localhost:3002/');
  await eva.fill('#nick', 'Eva'); await eva.click('#login-btn');
  await eva.waitForSelector('#app:not([hidden])');
  await eva.mouse.move(1279, 400); await sleep(400);
  const evaMsg = eva.locator('.chat-msg', { hasText: `Bora! Chama ${RUN}` });
  await evaMsg.hover(); await evaMsg.locator('[aria-label="Reagir"]').click();
  await eva.waitForSelector('.chat-picker:not([hidden])');
  const pick = await eva.locator('.chat-picker-emoji').nth(4).boundingBox();
  await eva.mouse.move(pick.x + 10, pick.y + 10, { steps: 5 });
  await sleep(2500);
  check(await eva.evaluate(() => document.getElementById('app').classList.contains('chat-shown')), 'chat recolhível: não some escolhendo a reação');
  await eva.mouse.click(pick.x + 10, pick.y + 10);
  await evaMsg.locator('.chat-reaction', { hasText: '😢' }).waitFor();
  check(true, 'e a reação entra');

  // Celular: tocar na mensagem mostra as ações.
  const phoneCtx = await browser.newContext({ ...devices['Pixel 7'] });
  await phoneCtx.addInitScript(() => localStorage.setItem('wss-chat', '1'));
  const phone = await phoneCtx.newPage();
  phone.on('pageerror', (e) => errors.push(`Duda: ${e.message}`));
  await phone.goto('http://localhost:3002/');
  await phone.fill('#nick', 'Duda');
  await phone.click('#login-btn');
  await phone.waitForSelector('#app:not([hidden])');
  const tapped = phone.locator('.chat-msg', { hasText: `Bora! Chama ${RUN}` });
  await tapped.locator('.chat-text').tap();
  check(await tapped.locator('.chat-actions').isVisible(), 'celular: tocar na mensagem mostra as ações');
  await tapped.locator('[aria-label="Responder"]').tap();
  check((await phone.textContent('#chat-compose-text')) === 'Respondendo a Bruno', 'celular: Responder');
  if (SHOTS) await phone.screenshot({ path: `${SHOTS}/chat-phone.png` });

  await bruno.mouse.move(600, 400);
  await sleep(200);
  if (SHOTS) await bruno.screenshot({ path: `${SHOTS}/chat-bruno.png` });
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/chat-ana.png` });
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// Comandos de bot na sala: o bot (bots/wss-bot.js) registra os comandos; a Ana digita / e
// completa pela lista (setas, Tab, clique), com as opções e as escolhas de cada uma; o bot
// recebe tudo separado e responde só para ela. Sobe um servidor próprio (com a senha da
// administração, para criar o bot); não precisa do obs-env.sh.
//   DISPLAY=:99 node bot-commands-test.js
const { chromium } = require('./playwright.cjs');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..', '..');
const SHOTS = process.env.WSS_SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-cmd-'));
  const port = 21000 + Math.floor(Math.random() * 9000);
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ADMIN_PASSWORD: 'segredo123', ROOM_COOKIE_SECURE: '0',
      MEDIAMTX_WEBRTC_URL: '', MEDIAMTX_API_URL: '', LOCAL_TURN_SECRET: '', WSS_PUBLIC_TIME: '0' } });
  let out = '';
  server.stdout.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !/Servidor rodando/.test(out); i++) await sleep(50);
  let cookie = '';
  const admin = async (action, body) => {
    const res = await fetch(`${base}/admin/api/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1', cookie }, body: JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return res.json();
  };
  await admin('login', { password: 'segredo123' });
  const { token } = await admin('bot-create', { name: 'DJ' });
  const { WssBot } = require(path.join(ROOT, 'bots', 'wss-bot'));
  const bot = new WssBot({ server: base, token });
  const calls = [];
  bot.on('command', (c) => calls.push(c));

  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const open = async (name) => {
    const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(`${base}/`);
    await page.fill('#nick', name); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await page.evaluate(() => { if (document.getElementById('chat').hidden || !document.getElementById('chat').classList.contains('open')) document.getElementById('btn-chat')?.click(); });
    await sleep(400);
    return page;
  };
  const ana = await open('Ana');
  const bia = await open('Bia');
  await ana.click('#chat-input');
  await ana.keyboard.type('/');
  await sleep(500);
  check(await ana.isHidden('.command-list'), 'sem bot com comandos: o / não abre lista');
  await ana.fill('#chat-input', '');

  await bot.connect();
  const reg = await bot.commands([
    { name: 'tocar', description: 'Toca uma música ou link', options: [{ name: 'musica', description: 'Nome ou link', required: true }] },
    { name: 'volume', description: 'Muda o volume', options: [{ name: 'nivel', description: 'De 0 a 100', type: 'integer', required: true, min: 0, max: 100 }] },
    { name: 'modo', description: 'Escolhe o modo', options: [
      { name: 'qual', description: 'O modo de tocar', required: true, choices: [{ name: 'Lo-fi', value: 'lofi' }, { name: 'Rock pesado', value: 'rock' }] },
      { name: 'para', description: 'Para quem', type: 'user' }] },
    { name: 'fila', description: 'Mostra a fila' },
  ]);
  check(reg.ok, `o bot registra os comandos ${JSON.stringify(reg.error || '')}`);
  await sleep(300);

  const listState = (page) => page.evaluate(() => {
    const list = document.querySelector('#chat-form .command-list');
    const items = [...list.querySelectorAll('.command-item')];
    return { hidden: list.hidden, items: items.map((li) => li.querySelector('.mention-name')?.textContent ?? li.textContent), active: items.findIndex((li) => li.classList.contains('active')),
      usage: list.querySelector('.command-usage-line')?.textContent || null, current: list.querySelector('.command-opt.current')?.textContent || null,
      desc: list.querySelector('.command-usage .command-desc')?.textContent || null, value: document.getElementById('chat-input').value };
  });

  // Digitou /: os comandos, com a descrição e o bot.
  await ana.click('#chat-input');
  await ana.keyboard.type('/');
  await ana.waitForSelector('#chat-form .command-list:not([hidden])', { timeout: 3000 }).catch(() => {});
  let st = await listState(ana);
  check(!st.hidden && st.items.length === 4 && st.items[0] === '/filaMostra a filaDJ' && st.active === 0, `/ mostra os comandos dos bots ${JSON.stringify(st.items)}`);
  if (SHOTS) await ana.screenshot({ path: path.join(SHOTS, 'comandos-lista.png'), clip: { x: 1000, y: 500, width: 360, height: 400 } });
  // Filtra e completa com Tab.
  await ana.keyboard.type('vo');
  st = await listState(ana);
  check(st.items.length === 1 && st.items[0].startsWith('/volume'), `filtra pelo que digitou (${st.items})`);
  await ana.keyboard.press('Tab');
  st = await listState(ana);
  check(st.value === '/volume ' && st.usage === '/volumenivel' && st.current === 'nivel' && st.desc === 'De 0 a 100', `Tab completa e mostra a opção (${JSON.stringify(st)})`);
  // Valor fora do limite: não manda e diz o porquê.
  await ana.keyboard.type('300');
  await ana.keyboard.press('Enter');
  await sleep(400);
  check(await ana.textContent('#chat-error') === 'nivel vai de 0 a 100.' && await ana.inputValue('#chat-input') === '/volume 300', `valor inválido: avisa e o texto fica (${await ana.textContent('#chat-error')})`);
  check(calls.length === 0, 'e o bot não recebe');

  // Setas e escolhas: /modo, "Rock pesado" com as setas, e a pessoa pela lista.
  await ana.fill('#chat-input', '');
  await ana.keyboard.type('/mo');
  await ana.keyboard.press('Enter');
  st = await listState(ana);
  check(st.value === '/modo ' && st.items.join('|') === 'Lo-fi|Rock pesado' && st.current === 'qual', `Enter completa o comando e mostra as escolhas (${JSON.stringify(st)})`);
  await ana.keyboard.press('ArrowDown');
  st = await listState(ana);
  check(st.active === 1, 'a seta desce na lista');
  await ana.keyboard.press('Tab');
  st = await listState(ana);
  check(st.value === '/modo "Rock pesado" ' && st.current === 'para' && st.items.includes('Bia'), `escolha com espaço vai entre aspas; depois, quem está na sala (${JSON.stringify(st)})`);
  if (SHOTS) await ana.screenshot({ path: path.join(SHOTS, 'comandos-opcoes.png'), clip: { x: 1000, y: 500, width: 360, height: 400 } });
  await ana.locator('#chat-form .command-list .command-item', { hasText: 'Bia' }).click();
  st = await listState(ana);
  check(st.value === '/modo "Rock pesado" @Bia ', `clique escolhe a pessoa (${st.value})`);
  await ana.keyboard.press('Enter');
  await ana.keyboard.press('Enter');
  for (let i = 0; i < 40 && !calls.length; i++) await sleep(100);
  const call = calls[0];
  check(call && call.name === 'modo' && call.options.qual === 'rock' && call.options.para?.name === 'Bia' && call.user.name === 'Ana', `o bot recebe as opções separadas ${JSON.stringify(call && call.options)}`);
  const chip = await bia.waitForFunction(() => [...document.querySelectorAll('#chat-list .chat-msg')].at(-1)?.querySelector('.chat-command')?.textContent, null, { timeout: 5000 }).then((h) => h.jsonValue()).catch(() => null);
  check(chip === '/modo', `a Bia vê o comando destacado no chat (${chip})`);

  // Comando sem opção: Enter com o nome inteiro manda direto.
  await ana.fill('#chat-input', '');
  await ana.keyboard.type('/fila');
  await ana.keyboard.press('Enter');
  for (let i = 0; i < 40 && calls.length < 2; i++) await sleep(100);
  check(calls[1]?.name === 'fila', 'comando sem opção: Enter manda');

  // Resposta só para quem usou.
  const secret = await bot.reply(calls[1], 'Na fila: nada', { private: true });
  check(secret.ok, `o bot responde só para a Ana ${JSON.stringify(secret.error || '')}`);
  const privateMsg = await ana.waitForFunction((id) => document.querySelector(`#chat-list .chat-msg[data-id="${id}"]`), secret.id, { timeout: 5000 }).then(() => true).catch(() => false);
  const tag = await ana.evaluate((id) => document.querySelector(`#chat-list .chat-msg[data-id="${id}"] .chat-private`)?.textContent || '', secret.id);
  check(privateMsg && tag === 'Só você vê', `a Ana vê, marcado (${tag})`);
  await ana.hover(`#chat-list .chat-msg[data-id="${secret.id}"]`);
  check(!(await ana.isVisible(`#chat-list .chat-msg[data-id="${secret.id}"] .chat-actions`)), 'sem ações na resposta só para você');
  await sleep(300);
  check(!(await bia.evaluate((id) => Boolean(document.querySelector(`#chat-list .chat-msg[data-id="${id}"]`)), secret.id)), 'a Bia não vê');
  if (SHOTS) await ana.screenshot({ path: path.join(SHOTS, 'comandos-chat.png'), clip: { x: 1000, y: 0, width: 360, height: 420 } });

  // Esc fecha; o bot saiu: a lista some.
  await ana.fill('#chat-input', '');
  await ana.keyboard.type('/');
  await ana.keyboard.press('Escape');
  check(await ana.isHidden('#chat-form .command-list'), 'Esc fecha a lista');
  await ana.fill('#chat-input', '');
  await bot.close();
  await sleep(600);
  await ana.keyboard.type('/');
  await sleep(500);
  check(await ana.isHidden('#chat-form .command-list'), 'o bot saiu: os comandos somem');
  const titles = await ana.evaluate(() => document.querySelectorAll('#chat [title], .command-list [title]').length);
  check(titles === 0, 'sem balão nativo');

  await browser.close();
  server.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

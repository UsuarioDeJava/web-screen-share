// Avisos dentro da sala (notices.js), no app: o toast de antes vira um aviso que some sozinho,
// fica com o mouse em cima e fecha no X; com o chat fechado, a prévia das mensagens (até 3,
// "N mensagens novas", clicar abre o chat); a menção em outra sala; com o app na frente o
// aviso aparece nele e não no Windows, em segundo plano vai pro Windows; a versão nova do app
// fica até fechar (fechada, vira o link do rodapé e volta quando fica pronta); desligar a
// prévia nas Configurações. Com SHOTS=pasta, tira as capturas.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron, chromium } = require('./playwright.cjs');
const { appSettings, webSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '../..');
const { io } = require(path.resolve(ROOT, '..', 'bots', 'node_modules', 'socket.io-client'));
const BASE = 'http://localhost:3002';
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, timeout = 8000) => { const end = Date.now() + timeout; for (;;) { const v = await fn().catch(() => null); if (v || Date.now() > end) return v; await sleep(120); } };

let app = null;
(async () => {
  const errors = [];
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-notices-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  // As notificações do Windows: contadas no processo do app
  // (o que a sala pede ao app; no Linux de teste o Windows não mostra nada)
  await app.evaluate(({ ipcMain }) => {
    global.__shown = [];
    ipcMain.on('desktop:notify', (_event, value) => global.__shown.push(value && value.title));
  });
  const shown = () => app.evaluate(() => global.__shown.slice());
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(e.message));
  await win.setViewportSize({ width: 1500, height: 880 }).catch(() => {});
  await win.waitForSelector('#login-form', { timeout: 20000 });
  const nick = `Ana${Date.now() % 1000}`; // único: um app de teste que ficou aberto não rouba as menções
  await win.fill('#nick', nick); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.locator('#consent-no').click({ timeout: 3000 }).catch(() => {});
  const cards = () => win.evaluate(() => [...document.querySelectorAll('#notices .notice:not(.is-leaving)')].map((n) => ({
    kind: [...n.classList].find((c) => c.startsWith('notice-')).slice(7), title: n.querySelector('.notice-title').textContent,
    text: n.querySelector('.notice-text').textContent, lines: [...n.querySelectorAll('.notice-lines li')].map((l) => l.textContent),
    actions: [...n.querySelectorAll('.notice-actions button')].map((b) => b.textContent), sticky: n.classList.contains('is-sticky') })));
  const find = async (fn) => (await cards()).find(fn);
  const focusRoom = () => app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => /localhost:3002\/$/.test(x.webContents.getURL())); w.show(); w.focus(); });
  await focusRoom();

  // O toast de antes: Verificar atualização (pelo código-fonte: indisponível).
  await win.evaluate(() => document.getElementById('btn-check-update').click());
  let toast = await until(() => find((c) => /Atualização automática indisponível/.test(c.text)));
  check(toast && toast.kind === 'info' && !toast.sticky, `o toast vira aviso (${JSON.stringify(toast)})`);
  // Onde fica: no canto de cima, à direita, das transmissões ou do chat no meio (o aviso em si; a pilha tem uma
  // folga em volta para a sombra).
  const place = await win.evaluate(async () => {
    const card = document.querySelector('#notices .notice');
    await Promise.all(card.getAnimations().map((a) => a.finished.catch(() => {}))); // entra deslizando
    // Com o chat no meio (sem transmissões), o canto é o da área de baixo da barra.
    const app = document.getElementById('app');
    const area = app.classList.contains('chat-stage') && !app.classList.contains('stage-tiles') ? '.content' : '.stage';
    const n = card.getBoundingClientRect(), s = document.querySelector(area).getBoundingClientRect();
    return { top: Math.round(n.top - s.top), right: Math.round(s.right - n.right) };
  });
  check(place.top === 12 && place.right === 12, `no canto das transmissões (${JSON.stringify(place)})`);

  // Com o mouse em cima, não some.
  await win.hover('#notices .notice');
  await sleep(6500);
  check(Boolean(await find((c) => /Atualização automática/.test(c.text))), 'com o mouse em cima, fica');
  await win.mouse.move(400, 500);
  check(await until(async () => !(await find((c) => /Atualização automática/.test(c.text))), 4000), 'tirou o mouse: some logo depois');
  // O X fecha na hora.
  await win.evaluate(() => document.getElementById('btn-check-update').click());
  await until(() => find((c) => /Atualização automática/.test(c.text)));
  const tips = await win.$$eval('#notices [title]', (els) => els.length);
  check(tips === 0, 'sem balão nativo');
  await win.click('#notices .notice-close');
  check(await until(async () => !(await find((c) => /Atualização automática/.test(c.text))), 1000), 'o X fecha na hora');

  // Prévia do chat: a Cris (de fora) manda mensagens com o chat da Ana fechado.
  const chatOn = () => win.evaluate(() => document.getElementById('app').classList.contains('show-chat'));
  if (await chatOn()) await win.evaluate(() => document.getElementById('btn-chat').click());
  check(!(await chatOn()), 'chat fechado');
  const cris = io(BASE, { transports: ['websocket'] });
  await new Promise((r) => cris.on('connect', r));
  const joined = await new Promise((r) => cris.emit('join', { name: 'Cris' }, r));
  await sleep(800);
  // O servidor limita as mensagens seguidas: espera e manda de novo.
  const say = async (text) => {
    for (let i = 0; i < 20; i += 1) {
      const res = await new Promise((r) => cris.emit('chat:send', text, r));
      if (!res || !res.error) return res;
      await sleep(1000);
    }
    throw new Error(`a Cris não conseguiu mandar: ${text}`);
  };
  await say('oi, Ana');
  let preview = await until(() => find((c) => c.kind === 'chat'));
  check(preview && preview.lines[0] === 'Cris oi, Ana' && !preview.title, `a prévia da mensagem (${JSON.stringify(preview)})`);
  await say('tudo bem?');
  await say('vamos jogar');
  await say('agora');
  preview = await until(async () => { const c = await find((x) => x.kind === 'chat'); return c && c.lines.length === 3 && /4 mensagens/.test(c.title) ? c : null; });
  check(Boolean(preview), `as 3 últimas e "4 mensagens novas" (${JSON.stringify(await find((x) => x.kind === 'chat'))})`);
  check((await shown()).length === 0, 'com o app na frente, nada no Windows');
  if (SHOTS) { await sleep(400); await win.screenshot({ path: path.join(SHOTS, 'notices-chat.png') }); }
  // Clicar abre o chat e a prévia sai.
  await win.click('#notices .notice-chat .notice-body');
  check(await until(() => chatOn()), 'clicar na prévia abre o chat');
  check(await until(async () => !(await find((c) => c.kind === 'chat')), 2000), 'e a prévia sai');
  await say('com o chat aberto');
  await sleep(800);
  check(!(await find((c) => c.kind === 'chat')), 'com o chat aberto, sem prévia');
  await win.evaluate(() => document.getElementById('btn-chat').click());
  await sleep(400);

  // Menção na mesma sala com o chat fechado: a prévia, como menção.
  await say(`@${nick} olha isso`);
  preview = await until(() => find((c) => c.kind === 'mention' && c.lines.some((l) => /olha isso/.test(l))));
  check(Boolean(preview), `menção com o chat fechado: a prévia em destaque (${JSON.stringify(await cards())})`);
  await win.click('#notices .notice-mention .notice-close');

  // Menção em outra sala: o aviso "marcou você em ..." e clicar leva ao chat de lá.
  const made = await new Promise((r) => cris.emit('room:create', { name: 'Fundos' }, r));
  check(made && made.ok, `a Cris criou outra sala (${JSON.stringify(made && (made.error || made.room?.name))})`);
  await sleep(600);
  await say(`@${nick} vem pra cá`);
  const mention = await until(() => find((c) => c.kind === 'mention' && /marcou você em/.test(c.title)));
  check(mention && /Cris marcou você em Fundos/.test(mention.title) && /vem pra cá/.test(mention.text), `menção em outra sala (${JSON.stringify(mention)})`);
  check((await shown()).length === 0, 'ainda nada no Windows');
  if (SHOTS) { await sleep(400); await win.screenshot({ path: path.join(SHOTS, 'notices-mention.png') }); }
  await win.click('#notices .notice-mention .notice-body');
  check(await until(() => win.evaluate(() => document.getElementById('app').classList.contains('show-chat') && /Fundos/.test(document.querySelector('.chat-title, #chat-title')?.textContent || ''))), 'clicar abre o chat da outra sala');
  await win.evaluate(() => document.getElementById('btn-chat').click());

  // Em segundo plano (minimizado): a menção vai pro Windows, não para a sala.
  const roomWin = (fn) => app.evaluate(({ BrowserWindow }, f) => { const w = BrowserWindow.getAllWindows().find((x) => /localhost:3002\/$/.test(x.webContents.getURL())); w[f](); }, fn);
  await roomWin('minimize');
  await until(() => win.evaluate(() => !document.hasFocus()), 4000);
  await say(`@${nick} de novo`);
  check(await until(async () => (await shown()).some((t) => /Cris marcou você em Fundos/.test(t))), `em segundo plano: no Windows (${JSON.stringify(await shown())})`);
  check(!(await find((c) => /de novo/.test(c.text) || c.lines.some((l) => /de novo/.test(l)))), 'e não dentro do app');
  await roomWin('restore');
  await focusRoom();
  const settings = await appSettings(app, win, 'notifications');

  // Configurações › Notificações: o card vale no app, com a prévia; desligar a prévia.
  const card = await settings.evaluate(() => ({ title: document.querySelector('#notify-card h2').textContent, hidden: document.getElementById('notify-card').hidden,
    rows: [...document.querySelectorAll('#notify-card .switch')].filter((r) => !r.hidden).map((r) => r.textContent.trim()) }));
  check(!card.hidden && card.title === 'Avisos' && card.rows.includes('Prévia das mensagens com o chat fechado') && card.rows.includes('Mensagens do chat no Windows'), `o card (${JSON.stringify(card)})`);
  if (SHOTS) await settings.locator('#notify-card').screenshot({ path: path.join(SHOTS, 'notices-settings.png') });
  await settings.locator('#notify-preview').evaluate((c) => c.click());
  await until(() => settings.evaluate(() => !document.getElementById('notify-preview').checked));
  await settings.evaluate(() => window.close());
  await focusRoom();
  await sleep(500);
  await new Promise((r) => cris.emit('room:switch', { room: joined.room?.id || 'sala' }, r));
  await sleep(600);
  await say('sem prévia');
  await sleep(1200);
  check(!(await find((c) => c.lines.some((l) => /sem prévia/.test(l)))), 'prévia desligada: nada');

  // Versão nova do app: fica até fechar; fechada, vira o link do rodapé; pronta, volta.
  const update = (state) => app.evaluate(({ BrowserWindow }, s) => { BrowserWindow.getAllWindows().find((x) => /localhost:3002\/$/.test(x.webContents.getURL())).webContents.send('desktop:update', s); }, state);
  await update({ state: 'available', version: '9.9.0', current: version, mode: 'install' });
  let up = await until(() => find((c) => c.kind === 'update'));
  check(up && up.sticky && up.text === `Versão 9.9.0 disponível. Você está na ${version}.` && up.actions.join() === 'Atualizar', `versão nova: o aviso com Atualizar (${JSON.stringify(up)})`);
  await sleep(6000);
  check(Boolean(await find((c) => c.kind === 'update')), 'não some sozinho');
  await update({ state: 'downloading', version: '9.9.0', percent: 40 });
  const bar = await until(() => win.evaluate(() => { const b = document.querySelector('#notices .notice-update .notice-progress'); return b && !b.hidden ? b.firstElementChild.style.width : null; }));
  check(bar === '40%', `baixando: a barra (${bar})`);
  await update({ state: 'available', version: '9.9.0', current: version, mode: 'install' });
  if (SHOTS) await win.screenshot({ path: path.join(SHOTS, 'notices-update.png') });
  await win.click('#notices .notice-update .notice-close');
  check(await until(async () => !(await find((c) => c.kind === 'update')) && await win.evaluate(() => !document.getElementById('btn-app-update-link').hidden)), 'fechou: some e fica o link no rodapé');
  await update({ state: 'available', version: '9.9.0', current: version, mode: 'install' });
  await sleep(500);
  check(!(await find((c) => c.kind === 'update')), 'a mesma versão não volta');
  await update({ state: 'ready', version: '9.9.0' });
  up = await until(() => find((c) => c.kind === 'update'));
  check(up && /está pronta/.test(up.text) && up.actions.join() === 'Reiniciar', `pronta: volta com Reiniciar (${JSON.stringify(up)})`);

  // No navegador: o card só com os avisos dentro da sala, e a menção aparece na sala.
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 860 } });
  page.on('pageerror', (e) => errors.push(`navegador: ${e.message}`));
  await page.goto(BASE);
  const bia = `Bia${Date.now() % 1000}`;
  await page.fill('#nick', bia); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.locator('#consent-no').click({ timeout: 3000 }).catch(() => {});
  const web = await webSettings(page, 'notifications');
  const webCard = await web.evaluate(() => ({ hidden: document.getElementById('notify-card').hidden,
    rows: [...document.querySelectorAll('#notify-card .switch')].filter((r) => !r.hidden).map((r) => r.textContent.trim()),
    hint: [...document.querySelectorAll('#notify-card .hint')].some((h) => !h.hidden && h.textContent.trim()) }));
  check(!webCard.hidden && webCard.rows.join('|') === 'Quando alguém me marcar no chat|Quando alguém começar a transmitir|Prévia das mensagens com o chat fechado' && !webCard.hint,
    `no navegador: só os avisos da sala (${JSON.stringify(webCard)})`);
  await page.keyboard.press('Escape');
  await page.bringToFront();
  await page.evaluate(() => window.focus());
  const fundos = await new Promise((r) => cris.emit('room:create', { name: 'Quintal' }, r));
  await sleep(500);
  await say(`@${bia} oi do Quintal`);
  const webMention = await until(() => page.evaluate(() => [...document.querySelectorAll('#notices .notice-mention .notice-title')].map((t) => t.textContent).join(' | ')));
  check(fundos && fundos.ok && /Cris marcou você em Quintal/.test(webMention || ''), `no navegador: a menção aparece na sala (${webMention})`);
  await browser.close();

  check(!errors.length, `sem erros (${errors.join(' | ')})`);
  cris.close();
  await Promise.race([app.close(), sleep(5000)]);
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch(async (e) => { console.error(e); await app?.close().catch(() => {}); process.exit(1); });

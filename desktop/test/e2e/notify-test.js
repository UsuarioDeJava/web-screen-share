// Notificações do Windows com o app em segundo plano: alguém marca você no chat (na sua sala
// ou em outra) e alguém começa a transmitir. Com o app em foco, nada; cada aviso dá para
// desligar em Configurações › Aplicativo › Notificações; clicar numa menção abre o chat
// daquela sala. A "Bia" é um cliente do Socket.IO.
const { _electron: electron } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '..', '..');
const { io } = require(path.resolve(ROOT, '..', 'bots', 'node_modules', 'socket.io-client'));
const BASE = 'http://localhost:3002';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const errors = [];
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-notify-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  // O que a sala manda para virar notificação.
  await app.evaluate(({ ipcMain }) => { global.__notes = []; ipcMain.on('desktop:notify', (_e, v) => global.__notes.push(v)); });
  const notes = () => app.evaluate(() => global.__notes.slice());
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(e.message));
  const nick = `Ana${Date.now() % 1000}`;
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', nick); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1000);
  await win.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});

  const bia = io(BASE, { transports: ['websocket'] });
  await new Promise((r) => bia.on('connect', r));
  const joined = await new Promise((r) => bia.emit('join', { name: `Bia${Date.now() % 1000}` }, r));
  const say = (text, room) => new Promise((r) => bia.emit('chat:send', room ? { text, room } : { text }, r));
  await sleep(800);

  // Em foco: nada.
  await say(`@${nick} oi`);
  await sleep(800);
  check((await notes()).length === 0, 'com o app em foco, sem notificação');
  // Em segundo plano.
  await win.evaluate(() => { document.hasFocus = () => false; });
  await say(`@${nick} bora jogar?`);
  await sleep(800);
  let list = await notes();
  check(list.length === 1 && list[0].kind === 'mention' && list[0].title === `${joined.me.name} marcou você` && list[0].body === `@${nick} bora jogar?`, `menção: notificação (${JSON.stringify(list[0])})`);
  // Uma mensagem sem menção: nada.
  await say('mensagem comum');
  await sleep(600);
  check((await notes()).length === 1, 'mensagem sem menção, sem notificação');
  // Alguém começa a transmitir.
  bia.emit('share', true, Date.now());
  await sleep(1200);
  list = await notes();
  check(list.length === 2 && list[1].kind === 'live' && list[1].title === `${joined.me.name} começou a transmitir`, `transmissão: notificação (${JSON.stringify(list[1])})`);
  // A mesma pessoa de novo logo depois: não repete.
  bia.emit('share', false); await sleep(400); bia.emit('share', true, Date.now()); await sleep(1200);
  check((await notes()).length === 2, 'a mesma pessoa de novo em menos de 2 min: não repete');

  // Desligar as menções nas Configurações.
  await win.evaluate(() => { delete document.hasFocus; });
  const panel = await appSettings(app, win, 'notifications');
  check(await panel.isVisible('#notify-card') && await panel.isChecked('#notify-mentions') && await panel.isChecked('#notify-live'), 'Configurações › Notificações, as duas ligadas');
  await panel.locator('label:has(#notify-mentions)').click();
  await sleep(500);
  check(!(await panel.isChecked('#notify-mentions')), 'desligou as menções');
  await panel.keyboard.press('Escape'); await sleep(500);
  await win.evaluate(() => { document.hasFocus = () => false; });
  await say(`@${nick} e agora?`);
  await sleep(800);
  check((await notes()).length === 2, 'menções desligadas: sem notificação');
  check(await win.evaluate(() => JSON.parse(localStorage.getItem('wss-notify')).mentions === false), 'fica salvo');

  // Clicar numa menção de outra sala abre o chat dela.
  const rooms = await win.evaluate(() => [...document.querySelectorAll('[data-room-id]')].map((n) => n.dataset.roomId));
  const made = await new Promise((r) => bia.emit('room:create', { name: 'Outra' }, r));
  const other = made?.room?.id;
  await sleep(600);
  if (other) {
    await app.evaluate(({ BrowserWindow }, room) => { BrowserWindow.getAllWindows().find((x) => /^http[^?#]*\/$/.test(x.webContents.getURL())).webContents.send('desktop:notification-click', { kind: 'mention', room }); }, other);
    await sleep(1000);
    const title = await win.evaluate(() => document.querySelector('.chat-title, #chat-title')?.textContent || '');
    check(/Outra/.test(title), `clicar na menção abre o chat daquela sala (${title})`);
  } else check(false, `criar a outra sala (${JSON.stringify(made)} ${rooms})`);

  bia.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// O que a sala guarda fica no app (5.0.3). O app abre a sala em localhost, a Duda entra, muda o
// plano de fundo e os atalhos, entra na voz e fecha o app assim.
// - room-store.json, na pasta do app, tem as preferências, mas não a chamada nem a sessão.
// - Abrindo com outro link (127.0.0.1, outra origem): as preferências estão lá.
// - Abrindo de novo em localhost: entra sozinha e volta para a voz em que estava.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('./playwright.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const version = require(path.join(ROOT, 'package.json')).version;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(userData, server) {
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`,
    args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: server } });
  let win = null;
  for (let i = 0; i < 100 && !win; i += 1) {
    win = app.windows().find((w) => w.url().startsWith(server));
    if (!win) await sleep(200);
  }
  await win.waitForSelector('#login:not([hidden]), #app:not([hidden])', { timeout: 15000 });
  return { app, win };
}
const enter = async (win, nick) => {
  if (await win.isVisible('#login')) {
    await win.fill('#nick', nick);
    await win.click('#login-btn');
  }
  await win.waitForSelector('#app:not([hidden])', { timeout: 15000 });
  await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
};

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-store-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {}, lastVersion: version, changelogSeen: version }));
  const nick = `Duda${Date.now() % 1000}`;
  let app = null;
  try {
    let win;
    ({ app, win } = await launch(userData, 'http://localhost:3002'));
    await enter(win, nick);
    await win.evaluate(() => {
      localStorage.setItem('wss-wallpaper', JSON.stringify({ chosen: 'meu-fundo', wallpapers: { 'meu-fundo': { dim: 0.5 } } }));
      localStorage.setItem('wss-tile-col', '512');
    });
    await win.click('#btn-voice');
    await win.waitForFunction(() => !document.getElementById('voice-controls').hidden, null, { timeout: 10000 }).catch(() => {});
    check(await win.isVisible('#voice-controls'), 'a Duda entra na voz');
    await sleep(2600); // o app recolhe o que mudou a cada 2 s
    await app.close();
    app = null;
    const stored = JSON.parse(fs.readFileSync(path.join(userData, 'room-store.json'), 'utf8'));
    check(JSON.parse(stored['wss-wallpaper'] || '{}').chosen === 'meu-fundo' && stored['wss-tile-col'] === '512' && stored['wss-nick'] === nick,
      `o app guarda as preferências da sala (${Object.keys(stored).join(', ')})`);
    check(!('wss-voice-in' in stored) && !('wss-session' in stored) && !('wss-room' in stored) && !('wss-client-id' in stored), 'a chamada, a sala e a sessão ficam de fora');

    // Outro link (outra origem): as preferências estão lá.
    ({ app, win } = await launch(userData, 'http://127.0.0.1:3002'));
    const there = await win.evaluate(() => ({ wallpaper: localStorage.getItem('wss-wallpaper'), col: localStorage.getItem('wss-tile-col'), nick: document.getElementById('nick').value,
      voiceIn: localStorage.getItem('wss-voice-in') }));
    check(JSON.parse(there.wallpaper || '{}').chosen === 'meu-fundo' && there.col === '512' && there.nick === nick, `outro link: o plano de fundo, o layout e o nick continuam (${JSON.stringify(there)})`);
    check(there.voiceIn === null, 'e não entra na voz de outro servidor');
    await app.close();
    app = null;

    // De volta a localhost: entra sozinha e volta para a voz.
    ({ app, win } = await launch(userData, 'http://localhost:3002'));
    await win.waitForSelector('#app:not([hidden])', { timeout: 15000 }).catch(() => {});
    await win.waitForFunction(() => !document.getElementById('voice-controls').hidden, null, { timeout: 10000 }).catch(() => {});
    check(await win.isVisible('#app') && await win.isVisible('#voice-controls'), 'reabrindo: entra sozinha e volta para a voz em que estava');
  } catch (e) {
    console.error(e);
    failures += 1;
  } finally {
    if (app) await app.close().catch(() => {});
    fs.rmSync(userData, { recursive: true, force: true });
  }
  console.log(failures ? `\n${failures} falha(s)` : '\nTudo certo');
  process.exit(failures ? 1 : 0);
})();

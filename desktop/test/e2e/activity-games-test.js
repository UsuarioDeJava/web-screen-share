// Configurações › Perfil › Atividade (5.0.3): os jogos que o app reconheceu sozinho ("Jogando
// X") aparecem na lista com "Não é jogo", junto dos marcados no seletor. O app começa com o
// Lightshot reconhecido e o Fortnite marcado como jogo. "Não é jogo" no Lightshot: vira "Não é
// jogo" (com "É jogo" e "Esquecer") e fica salvo no app.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('./playwright.cjs');
const { appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '..', '..');
const version = require(path.join(ROOT, 'package.json')).version;
const LIGHTSHOT = 'c:\\program files (x86)\\skillbrains\\lightshot\\5.5.0.7\\lightshot.exe';
const FORTNITE = 'c:\\games\\fortnite\\fortniteclient-win64-shipping.exe';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-games-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {}, lastVersion: version, changelogSeen: version,
    gameExes: [FORTNITE], notGameExes: [], seenGames: [LIGHTSHOT, FORTNITE] }));
  let app = null;
  try {
    app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
      env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
    let win = null;
    for (let i = 0; i < 100 && !win; i += 1) { win = app.windows().find((w) => w.url().startsWith('http://localhost:3002')); if (!win) await sleep(200); }
    await win.waitForSelector('#login:not([hidden])', { timeout: 15000 });
    await win.fill('#nick', `Gui${Date.now() % 1000}`);
    await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])', { timeout: 15000 });
    const panel = await appSettings(app, win, 'profile');
    const rows = () => panel.$$eval('#games-list .game-row', (els) => els.map((li) => `${li.querySelector('b').textContent}: ${li.querySelector('.game-text span').textContent} [${[...li.querySelectorAll('button')].map((b) => b.textContent).join(', ')}]`));
    let list = await rows();
    check(list.join(' | ') === 'lightshot: Reconhecido como jogo [Não é jogo] | fortniteclient-win64-shipping: Jogo [Não é jogo, Esquecer]',
      `o reconhecido sozinho aparece com "Não é jogo", e o marcado só uma vez (${list.join(' | ')})`);
    check(await panel.isHidden('#games-empty'), 'sem o aviso de lista vazia');
    await panel.locator('#games-list .game-row', { hasText: 'lightshot' }).locator('button', { hasText: 'Não é jogo' }).click();
    await sleep(400);
    list = await rows();
    check(list.includes('lightshot: Não é jogo [É jogo, Esquecer]'), `"Não é jogo": muda na lista (${list.join(' | ')})`);
    const saved = JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8'));
    check(saved.notGameExes.includes(LIGHTSHOT) && !saved.gameExes.includes(LIGHTSHOT), 'e fica salvo no app: o Lightshot não conta mais como jogo');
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

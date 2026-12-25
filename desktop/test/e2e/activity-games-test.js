// Configurações › Atividade: os jogos que o app reconheceu sozinho ("Jogando X") e os marcados no
// seletor, com o ícone e o nome tirados do .exe (de verdade, do electron-winstaller), em ordem.
// "Não é jogo" no Lightshot: vai para "Não são jogos" (com "É jogo" e "Esquecer") e fica salvo no
// app. Dois Java: cada um com o título da última janela e o caminho no balão. Com muitos, a busca.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('./playwright.cjs');
const { appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '..', '..');
const version = require(path.join(ROOT, 'package.json')).version;
const LIGHTSHOT = 'c:\\program files (x86)\\skillbrains\\lightshot\\5.5.0.7\\lightshot.exe';
const JAVA = ['c:\\java\\jre-17\\bin\\javaw.exe', 'c:\\java\\jre-21\\bin\\javaw.exe'];
const VENDOR = path.join(ROOT, 'node_modules', 'electron-winstaller', 'vendor');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-games-'));
  // O app guarda os caminhos em minúsculas (no Windows tanto faz).
  const fortnite = path.join(userData.toLowerCase(), 'fortniteclient-win64-shipping.exe'), plain = path.join(userData.toLowerCase(), 'semicone.exe');
  fs.mkdirSync(userData.toLowerCase(), { recursive: true });
  fs.copyFileSync(path.join(VENDOR, 'Setup.exe'), fortnite); fs.copyFileSync(path.join(VENDOR, '7z.exe'), plain);
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {}, lastVersion: version, changelogSeen: version,
    gameExes: [fortnite, plain, ...JAVA], notGameExes: [], seenGames: [LIGHTSHOT, fortnite], gameTitles: { [JAVA[1]]: 'Minecraft 1.21' } }));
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
    check(!(await panel.locator('#panel-profile').locator('text=Jogos reconhecidos').count()), 'saiu do Perfil');
    await panel.click('#tab-activity');
    check(await panel.isVisible('#panel-activity') && await panel.textContent('#settings-hint') === 'Atividade', 'tem a aba dela');
    const rows = (list) => panel.$$eval(`#${list} .game-row`, (els) => els.map((li) => `${li.querySelector('b').textContent} (${li.querySelector('.game-text span').textContent}) [${[...li.querySelectorAll('button')].map((b) => b.textContent).join(', ')}]`));
    const sleepUntil = async (fn, ms = 5000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(80); } return v; };
    await sleepUntil(async () => (await rows('games-list')).some((r) => /^Installer/.test(r)));
    let list = await rows('games-list');
    check(list.join(' | ') === '7-Zip Console (semicone.exe) [Não é jogo, Esquecer] | Installer for Squirrel-based applications (fortniteclient-win64-shipping.exe) [Não é jogo, Esquecer] | javaw (javaw.exe) [Não é jogo, Esquecer] | lightshot (lightshot.exe) [Não é jogo] | Minecraft 1.21 (javaw.exe) [Não é jogo, Esquecer]',
      `em ordem, com o nome do .exe e o título da janela no Java (${list.join(' | ')})`);
    const icons = await panel.$$eval('#games-list .game-row', (els) => Promise.all(els.map(async (li) => { const img = li.querySelector('.game-icon img'); if (!img) return li.querySelector('.game-icon svg') ? 'desenho' : 'nada'; await img.decode().catch(() => {}); return img.naturalWidth; })));
    check(icons.join() === 'desenho,32,desenho,desenho,desenho', `o ícone de verdade no que tem, o controle nos outros (${icons})`);
    if (SHOTS) await panel.screenshot({ path: `${SHOTS}/atividade.png` });
    await panel.locator('#games-list .game-row', { hasText: 'Minecraft' }).locator('.game-text').hover(); await sleep(600);
    check(await panel.locator('.wss-tip').textContent() === JAVA[1], 'o caminho inteiro no balão');
    check(await panel.isHidden('#games-empty') && await panel.isHidden('#games-search') && await panel.isHidden('#games-not'), 'poucos jogos: sem busca nem a lista dos que não são');
    await panel.locator('#games-list .game-row', { hasText: 'lightshot' }).locator('button', { hasText: 'Não é jogo' }).click();
    await sleep(400);
    check((await rows('games-not-list')).join() === 'lightshot (lightshot.exe) [É jogo, Esquecer]' && !(await rows('games-list')).some((r) => /lightshot/.test(r)), `"Não é jogo": vai para a outra lista (${await rows('games-not-list')})`);
    const saved = JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8'));
    check(saved.notGameExes.includes(LIGHTSHOT) && !saved.gameExes.includes(LIGHTSHOT), 'e fica salvo no app: o Lightshot não conta mais como jogo');
    // Com muitos, a busca (pelo nome ou pelo arquivo).
    await app.evaluate(({ webContents }, more) => { const wc = webContents.getAllWebContents().find((w) => /settings\.html$/.test(w.getURL())); wc.send('settings:games', more); },
      { yes: [fortnite, plain, ...JAVA, ...Array.from({ length: 30 }, (_, i) => `c:\\jogos\\aventura ${i + 1}\\aventura ${i + 1}.exe`)], no: [LIGHTSHOT], seen: [] });
    await panel.waitForSelector('#games-search:not([hidden])');
    list = await rows('games-list');
    check(list.length === 34 && list.findIndex((r) => /^aventura 2 /.test(r)) < list.findIndex((r) => /^aventura 10 /.test(r)), `muitos jogos: aparece a busca, e os números em ordem (${list.length})`);
    await panel.fill('#games-search', 'FORTNITE');
    check((await rows('games-list')).length === 1 && await panel.isHidden('#games-not'), 'busca pelo nome do arquivo');
    if (SHOTS) { await panel.fill('#games-search', ''); await sleep(300); await panel.screenshot({ path: `${SHOTS}/atividade-muitos.png` }); }
    await panel.fill('#games-search', 'zzz');
    check(await panel.isVisible('#games-none') && await panel.isHidden('#games-empty'), 'sem resultado, o aviso');
  } catch (e) {
    console.error(e);
    failures += 1;
  } finally {
    if (app) await app.close().catch(() => {});
    for (const d of new Set([userData, userData.toLowerCase()])) fs.rmSync(d, { recursive: true, force: true });
  }
  console.log(failures ? `\n${failures} falha(s)` : '\nTudo certo');
  process.exit(failures ? 1 : 0);
})();

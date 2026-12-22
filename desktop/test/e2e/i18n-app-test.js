// Idiomas no app do PC: Configurações (todas as abas, com os cartões só do app), a escolha do
// que compartilhar, as novidades, o editor de cenas, a Galeria e a tela do servidor, em cada língua.
//   LANGS=de,ru SHOTS=/pasta node i18n-app-test.js   (com o servidor de obs-env.sh)
const { _electron: electron } = require('./playwright.cjs');
const { appSettings } = require('./settings-helper.js');
const { createScan } = require('./i18n-scan.js');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const VERSION = require(`${ROOT}/package.json`).version;
const SHOTS = process.env.SHOTS || null;
const LANGS = (process.env.LANGS || 'en,es,fr,de,it,ru,ja,zh-CN').split(',');
const TABS = ['profile', 'appearance', 'voice', 'notifications', 'stream', 'watch', 'control', 'clips', 'shortcuts', 'settings', 'connection', 'log', 'experimental'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

async function run(lang) {
  const scan = createScan(lang, { ignore: [/^Ana /] });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-lang-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {}, maximized: true, language: lang, changelogSeen: '5.1.0' }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `app-${lang}-${name}.png`) }).catch(() => {}); };
  const find = async (re) => { for (let i = 0; i < 60; i++) { const w = app.windows().find((x) => re.test(x.url())); if (w) return w; await sleep(100); } return null; };
  try {
    const win = await app.firstWindow();
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', `Ana ${lang}`); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    // As novidades desta versão abrem sozinhas, traduzidas.
    const news = await find(/changelog\.html$/);
    check(Boolean(news), `${lang}: as novidades abriram`);
    if (news) {
      await news.waitForSelector('.release', { timeout: 5000 }).catch(() => {});
      await sleep(500); await scan.page(news, 'novidades'); await shot(news, 'novidades');
      await news.evaluate(() => window.wssNews.close()).catch(() => {}); await sleep(300);
    }
    await scan.page(win, 'sala no app'); await shot(win, 'sala');
    const panel = await appSettings(app, win, 'profile');
    for (const tab of TABS) {
      await panel.evaluate((x) => document.getElementById(`tab-${x}`)?.click(), tab);
      await sleep(250); await scan.page(panel, `config ${tab}`); await shot(panel, `config-${tab}`);
    }
    await panel.evaluate(() => window.desktopSettings.close()).catch(() => {}); await sleep(300);
    if (lang === LANGS[0]) await change(app, win, lang);
    await win.click('#btn-share');
    const picker = await find(/picker\.html$/);
    check(Boolean(picker), `${lang}: a escolha do que compartilhar abriu`);
    if (picker) { await picker.waitForSelector('#settings'); await sleep(600); await scan.page(picker, 'seletor'); await shot(picker, 'seletor'); await picker.click('#backdrop', { position: { x: 5, y: 5 } }).catch(() => {}); }
    // O menu da bandeja e o título das janelas.
    const native = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.getTitle()));
    for (const title of native) if (/[ãõ]|\bsala\b/i.test(title)) scan.left.set(title, 'título de janela');
    // Sem servidor: a tela do endereço, com o erro.
    await app.evaluate(({ BrowserWindow }, root) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === 'http://localhost:3002/').loadFile(`${root}/pages/setup.html`, { query: { server: 'http://localhost:1', error: '', wait: '1' } }), ROOT);
    const setup = await find(/setup\.html/);
    await setup.waitForSelector('#server'); await sleep(200); await scan.page(setup, 'servidor');
    await setup.fill('#server', 'nada disso'); await setup.evaluate(() => document.getElementById('form').requestSubmit()); await sleep(500); await scan.page(setup, 'servidor com erro'); await shot(setup, 'servidor');
  } finally { await app.close().catch(() => {}); fs.rmSync(userData, { recursive: true, force: true }); }
  return scan;
}

// Trocar a língua nas Configurações: a sala recarrega e elas voltam abertas na língua nova.
async function change(app, win, lang) {
  const next = lang === 'en' ? 'de' : 'en';
  const words = { en: ['Language', 'Settings', 'Revoke remote control'], de: ['Sprache', 'Einstellungen', 'Fernsteuerung entziehen'] };
  for (const to of [next, lang]) {
    const panel = await appSettings(app, win, 'appearance');
    await panel.selectOption('#language', to).catch(() => {});
    await sleep(2500);
    const again = await appSettings(app, win, 'appearance');
    const seen = await again.evaluate(() => ({ lang: document.documentElement.lang, title: document.querySelector('#language-card h2').textContent, keys: document.getElementById('global-shortcuts').textContent }));
    check(seen.lang === to && (!words[to] || (seen.title === words[to][0] && seen.keys.includes(words[to][2]))), `trocar para ${to}: as Configurações mudam junto, com os atalhos (${seen.lang}, ${seen.title})`);
    check(await win.evaluate(() => document.documentElement.lang) === to, `trocar para ${to}: a sala também`);
    await again.evaluate(() => window.desktopSettings.close()).catch(() => {}); await sleep(300);
  }
  // A sala recarregou: entra de novo.
  if (await win.locator('#login-form').isVisible().catch(() => false)) { await win.fill('#nick', `Ana ${lang}`); await win.click('#login-btn'); }
  await win.waitForSelector('#app:not([hidden])');
}

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const known = process.env.CUTS === 'all' ? new Map() : (await run('pt-BR')).cuts; // o que já não cabia em português
  for (const lang of LANGS) {
    const scan = await run(lang);
    check(scan.texts > 1500 && scan.left.size === 0, `${lang}: ${scan.texts} textos, ${scan.left.size} em português`);
    for (const [text, where] of [...scan.left].slice(0, 60)) console.log(`       ${JSON.stringify(text.slice(0, 110))}  ${where}`);
    const cut = [...scan.cuts].filter(([id]) => !known.has(id));
    check(cut.length === 0, `${lang}: ${cut.length} textos que não cabem`);
    for (const [id, c] of cut.slice(0, 40)) console.log(`       ${c.by}px ${JSON.stringify(c.text)}  ${id}`);
  }
  console.log(failures ? `${failures} falha(s)` : `TUDO OK (${VERSION})`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

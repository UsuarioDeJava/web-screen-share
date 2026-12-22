// Idiomas: abre a sala, todas as abas das Configurações e a administração em cada língua e
// procura texto que ficou em português. Também anota texto que não cabe só nessa língua.
//   LANGS=de,ru SHOTS=/pasta node i18n-test.js     (servidor próprio, na porta I18N_PORT)
const { chromium } = require('./playwright.cjs');
const { spawn } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path');
const fakeCapture = require('./fake-capture.js');
const { webSettings, closeWebSettings } = require('./settings-helper.js');
const { createScan } = require('./i18n-scan.js');
const REPO = process.env.WSS_REPO || path.resolve(__dirname, '..', '..', '..');
const PORT = Number(process.env.I18N_PORT || 3031);
const BASE = `http://localhost:${PORT}`;
const PASS = 'senha-de-teste-bem-comprida';
const SHOTS = process.env.SHOTS || null;
const LANGS = (process.env.LANGS || 'en,es,fr,de,it,ru,ja,zh-CN').split(',');
const TABS = ['profile', 'appearance', 'voice', 'notifications', 'stream', 'watch', 'control', 'clips', 'shortcuts', 'settings', 'connection', 'log', 'experimental'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

async function run(browser, lang, errors) {
  const scan = createScan(lang, { ignore: [/^(?:Ana|Bia) /, /^Português \(Brasil\)$/] });
  const t0 = Date.now(); const lap = (name) => { if (process.env.LAPS) console.log(`       ${lang} ${name}: ${Date.now() - t0} ms`); };
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${lang}-${name}.png`) }).catch(() => {}); };
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: lang, reducedMotion: 'reduce' });
  await ctx.addInitScript(fakeCapture);
  // O chat aberto ao lado; 'auto': a língua do navegador.
  await ctx.addInitScript(() => { try { localStorage.setItem('wss-lang', 'auto'); localStorage.setItem('wss-chat', '1'); localStorage.setItem('wss-chat-docked', '1'); } catch { /* página sem armazenamento */ } });
  const open = async (name) => {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${lang} ${name}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.waitForSelector('#nick');
    if (name === 'Ana') { await scan.page(page, 'entrada'); await shot(page, 'entrada'); }
    await page.fill('#nick', `${name} ${lang}`); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    return page;
  };
  try {
    const ana = await open('Ana');
    lap('entrou'); await sleep(700);
    await scan.page(ana, 'sala'); await shot(ana, 'aviso');
    await ana.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    const bia = await open('Bia');
    await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await ana.bringToFront();
    await ana.click('#btn-share'); await ana.waitForSelector('.tile', { timeout: 10000 }).catch(() => {});
    await bia.bringToFront();
    await bia.waitForFunction(() => document.querySelector('.tile video')?.videoWidth > 0, null, { timeout: 15000 }).catch(() => {});
    await bia.locator('.tile .tile-media').first().hover().catch(() => {});
    await bia.locator('.tile .more-btn').first().click({ timeout: 3000 }).catch(() => {});
    lap('quadro'); await sleep(500); await scan.page(bia, 'quadro'); await shot(bia, 'quadro');
    await bia.keyboard.press('Escape');
    await ana.close(); // sem o vídeo, o resto anda leve
    await bia.click('#btn-share-more', { timeout: 3000 }).catch((e) => check(false, `${lang}: o menu de transmitir não abriu (${e.message.split('\n')[0]})`)); await sleep(400); await scan.page(bia, 'menu transmitir'); await shot(bia, 'transmitir'); await bia.keyboard.press('Escape');
    // O chat da sala, com um comando errado e uma mensagem.
    await bia.evaluate(() => document.body.focus());
    await bia.mouse.click(700, 760); await sleep(200); // fecha o menu
    await bia.fill('#chat-input', 'oi', { timeout: 3000 }).then(() => bia.press('#chat-input', 'Enter'))
      .catch((e) => check(false, `${lang}: o chat não abriu (${e.message.split('\n')[0]})`));
    await sleep(300);
    await scan.page(bia, 'chat'); await shot(bia, 'chat');
    lap('chat');
    // Cada janela da sala.
    for (const id of await bia.evaluate(() => [...document.querySelectorAll('dialog[id]')].map((d) => d.id))) {
      if (id === 'image-view') continue;
      const ok = await bia.evaluate((x) => { const d = document.getElementById(x); if (d.open) return false; for (const o of document.querySelectorAll('dialog[open]')) o.close(); try { d.showModal(); return true; } catch { return false; } }, id);
      if (!ok) continue;
      await sleep(250); await scan.page(bia, id); await shot(bia, id);
      await bia.evaluate((x) => document.getElementById(x).close(), id);
    }
    lap('janelas');
    // As Configurações, aba por aba.
    const frame = await webSettings(bia, TABS[0]);
    for (const tab of TABS) {
      await frame.evaluate((x) => document.getElementById(`tab-${x}`).click(), tab);
      await sleep(220); await scan.page(frame, `config ${tab}`); await shot(bia, `config-${tab}`);
    }
    await closeWebSettings(bia).catch(() => {});
    lap('config');
    // A administração.
    const admin = await ctx.newPage();
    admin.on('pageerror', (e) => errors.push(`${lang} admin: ${e.message}`));
    await admin.goto(`${BASE}/admin`); await admin.waitForSelector('#password');
    await scan.page(admin, 'admin entrada');
    // Só numa língua: o servidor limita as tentativas.
    if (lang === LANGS[0]) { await admin.fill('#password', 'errada'); await admin.keyboard.press('Enter'); await sleep(500); await scan.page(admin, 'admin senha errada'); }
    await admin.fill('#password', PASS); await admin.keyboard.press('Enter');
    await admin.waitForSelector('#login', { state: 'hidden', timeout: 5000 }).catch(() => {});
    await sleep(900); await scan.page(admin, 'admin'); await shot(admin, 'admin');
    const tabs = await admin.locator('[role="tab"]:visible, nav button:visible, nav a:visible').all();
    check(tabs.length >= 5, `${lang}: a administração abriu (${tabs.length} abas)`);
    for (const [k, b] of tabs.entries()) { await b.click({ timeout: 1500 }).catch(() => {}); await sleep(350); await scan.page(admin, `admin aba ${k + 1}`); await shot(admin, `admin-${k + 1}`); }
    lap('admin');
  } finally { await ctx.close(); }
  return scan;
}

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-i18n-'));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const server = spawn('node', ['server/index.js'], { cwd: REPO, env: { ...process.env, PORT: String(PORT), DATA_DIR: data, ADMIN_PASSWORD: PASS, ACCOUNTS: '' }, stdio: 'ignore' });
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (let i = 0; i < 50; i++) { if (await fetch(BASE).then((r) => r.ok, () => false)) break; await sleep(200); }
    // Em português só para saber o que já não cabia antes. Duas línguas por vez.
    const queue = ['pt-BR', ...LANGS], done = {};
    await Promise.all([1, 2].map(async () => { while (queue.length) { const lang = queue.shift(); done[lang] = await run(browser, lang, errors); } }));
    const base = done['pt-BR'];
    for (const lang of LANGS) {
      const scan = done[lang];
      check(scan.texts > 1500 && scan.left.size === 0, `${lang}: ${scan.texts} textos, ${scan.left.size} em português`);
      for (const [text, where] of [...scan.left].slice(0, 60)) console.log(`       ${JSON.stringify(text.slice(0, 110))}  ${where}`);
      const cut = [...scan.cuts].filter(([id]) => !base.cuts.has(id));
      check(cut.length === 0, `${lang}: ${cut.length} textos que não cabem`);
      for (const [id, c] of cut.slice(0, 40)) console.log(`       ${c.by}px ${JSON.stringify(c.text)}  ${id}`);
    }
    check(errors.length === 0, `sem erros nas páginas ${errors.slice(0, 5).join(' | ')}`);
  } finally { await browser.close(); server.kill(); fs.rmSync(data, { recursive: true, force: true }); }
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

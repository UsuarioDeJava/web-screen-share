// Temas: importar um .css nas Configurações (Aplicativo › Tema), usar, trocar e remover. No
// navegador e no app: a sala, as Configurações, o editor de cenas (janela própria), o popup do
// ponteiro, o editor de imagem, o seletor de tela, as novidades, a janela de início e a tela do
// servidor do app seguem o tema inteiro (as variáveis e as regras); o tema fica depois de
// recarregar e arquivos que não são tema dão erro. Com SHOTS=pasta, tira as capturas de cada parte.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron, chromium } = require('./playwright.cjs');
const { shareMenu } = require('./share-helper.js');
const { webSettings, appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '../..');
const BASE = `http://localhost:${process.env.WSS_PORT || '3002'}`;
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = String(Date.now() % 100000);

const PINK = `/**
 * @name Rosa neon
 * @author Teste
 */
:root {
  --accent-rgb: 236 72 153;
  --accent-2-rgb: 251 146 60;
  --accent-3-rgb: 244 114 182;
  --violet-rgb: 168 85 247;
  --accent: #ec4899;
  --accent-2: #fb923c;
  --accent-hover: #f472b6;
  --accent-text: #fbcfe8;
  --accent-2-text: #fed7aa;
  --grad-1: #be185d;
  --grad-2: #c2410c;
  --grad-3: #9a3412;
  --bg: #12060d;
  --main: #1a0a14;
  --panel: #2a1020;
  --panel-hover: #3a1630;
  --surface-rgb: 30 10 22;
  --radius-scale: 0.5;
}
`;
const LIGHT = `/* @name Claro */
:root {
  color-scheme: light;
  --ink-rgb: 20 24 40;
  --shade-rgb: 70 80 110;
  --surface-rgb: 250 251 254;
  --bg: #eef1f7;
  --main: #f6f7fb;
  --sidebar: rgb(255 255 255 / 0.92);
  --panel: #ffffff;
  --panel-hover: #f0f2f8;
  --tile-bg: linear-gradient(180deg, #ffffff, #f2f4f9);
  --video-bg: #1a1d29;
  --text: #141828;
  --text-soft: #2a3045;
  --muted: #4c5370;
  --faint: #5b627c;
  --accent-text: #3340c0;
  --accent-2-text: #0a6a94;
  --violet-text: #5b3cc4;
  --live-text: #b4122f;
  --ok-text: #0f7a45;
  --warn-text: #8a5a00;
}
`;

async function importTheme(frame, page, name, css) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), frame.click('#theme-import')]);
  await chooser.setFiles({ name, mimeType: 'text/css', buffer: Buffer.from(css) });
}
// O cartão das janelas do app (Configurações, seletor, novidades): o fundo e o papel de parede
// desenhado por baixo dele.
const windowGlass = (target) => target.evaluate(() => {
  const card = document.querySelector('.wss-window');
  const wall = getComputedStyle(card, '::before').backgroundImage;
  return { page: document.documentElement.dataset.wssPage, bg: getComputedStyle(card).backgroundColor, wall: /url\(/.test(wall) ? wall.match(/url\("?([^")]+)/)[1] : 'none' };
});
const tokens = (target) => target.evaluate(() => {
  const cs = getComputedStyle(document.documentElement);
  return { accent: cs.getPropertyValue('--accent').trim(), text: cs.getPropertyValue('--text').trim(), radius: cs.getPropertyValue('--radius-scale').trim() };
});

// O chat do lado tem o mesmo vidro da lista de pessoas: aberto por cima e fixado.
const sameGlass = async (page, theme) => {
  const seen = await page.evaluate(() => {
    const app = document.getElementById('app'), before = app.className, out = {};
    const read = (id) => { const s = getComputedStyle(document.getElementById(id)); return `${s.backgroundColor} ${s.backgroundImage} ${s.backdropFilter}`; };
    app.classList.remove('chat-stage', 'sidebar-docked', 'chat-docked');
    app.classList.add('show-sidebar', 'show-chat', 'chat-shown');
    out.open = [read('sidebar'), read('chat')];
    app.classList.remove('chat-shown');
    app.classList.add('sidebar-docked', 'chat-docked');
    out.docked = [read('sidebar'), read('chat')];
    app.className = before;
    return out;
  });
  check(seen.open[0] === seen.open[1] && /blur\(/.test(seen.open[1]), `${theme}: o chat aberto desfoca igual à lista (${seen.open[1]})`);
  check(seen.docked[0] === seen.docked[1] && /blur\(/.test(seen.docked[1]), `${theme}: o chat fixado também (${seen.docked[1]})`);
};

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`sala: ${e.message}`));
  await page.goto(`${BASE}/`);
  await page.fill('#nick', `Tema${tag}`); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await sleep(800);

  // Importar o rosa: a sala e as Configurações mudam na hora.
  let frame = await webSettings(page, 'appearance');
  check(await frame.locator('.theme-option').count() === 2, 'começa com o Padrão e o Vidro, que vem com o app');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-default-settings.png` });
  // O Vidro vem com o app: está na lista, não tem como remover, e usar busca o CSS dele (com o
  // papel de parede).
  const vidro = frame.locator('.theme-item', { hasText: 'Vidro' });
  check(await vidro.count() === 1 && await vidro.locator('.theme-remove').count() === 0, 'o Vidro está na lista, sem botão de remover');
  await vidro.locator('.theme-option').click();
  await frame.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#2075f3', null, { timeout: 5000 });
  const glass = await page.evaluate(() => ({ accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), wall: getComputedStyle(document.body, '::before').backgroundImage }));
  check(glass.accent === '#2075f3' && /themes\/vidro\.jpg/.test(glass.wall), `usar o Vidro: o azul e o papel de parede (${glass.accent})`);
  const wallOk = await page.evaluate(() => fetch('/themes/vidro.jpg').then((r) => r.ok && r.headers.get('content-type').startsWith('image/')));
  check(wallOk, 'o papel de parede do Vidro vem do servidor');
  await sameGlass(page, 'Vidro');
  // O tema vale inteiro nas Configurações também (as regras de seletor, não só as cores): o
  // cartão de vidro com o papel de parede desfocado por baixo.
  const webWin = await windowGlass(frame);
  check(webWin.page === 'settings' && webWin.bg === 'rgba(38, 39, 43, 0.45)' && /themes\/vidro\.jpg/.test(webWin.wall), `as Configurações ficam de vidro (${JSON.stringify(webWin)})`);
  check(await page.evaluate(() => getComputedStyle(document.querySelector('.topbar')).backgroundColor) === 'rgba(53, 54, 58, 0.4)', 'a barra de cima da sala também');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-vidro-settings.png` });
  await frame.locator('.theme-option', { hasText: 'Padrão' }).click();
  await frame.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#5b6cff', null, { timeout: 5000 });
  check(await frame.locator('.theme-option[aria-checked="true"] .theme-name').textContent() === 'Padrão', 'o Padrão está marcado');
  await sameGlass(page, 'Padrão');
  const webPlain = await windowGlass(frame);
  check(webPlain.bg !== 'rgba(38, 39, 43, 0.45)' && webPlain.wall === 'none', `voltar ao Padrão tira o vidro das Configurações (${JSON.stringify(webPlain)})`);
  await importTheme(frame, page, 'qualquer-nome.css', PINK);
  await frame.waitForFunction(() => document.querySelectorAll('.theme-option').length === 3, null, { timeout: 5000 });
  check(await frame.locator('#theme-status').textContent() === 'Tema Rosa neon aplicado.', `importar aplica e usa o nome do arquivo (${await frame.locator('#theme-status').textContent()})`);
  check(await frame.locator('.theme-option[aria-checked="true"] .theme-name').textContent() === 'Rosa neon', 'o tema novo fica marcado');
  check(await frame.locator('.theme-option[aria-checked="true"] .theme-author').textContent() === 'Teste', 'com o autor');
  const roomPink = await tokens(page);
  check(roomPink.accent === '#ec4899' && roomPink.radius === '0.5', `a sala segue o tema (${JSON.stringify(roomPink)})`);
  await sameGlass(page, 'tema importado');
  const setPink = await tokens(frame);
  check(setPink.accent === '#ec4899' && setPink.radius === '0.5', `as Configurações seguem o tema (${JSON.stringify(setPink)})`);
  const sampleBar = await frame.locator('.theme-option[aria-checked="true"] .theme-sample-bar').evaluate((n) => n.style.background);
  check(/236, 72, 153/.test(sampleBar), `a miniatura mostra as cores do tema (${sampleBar})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-pink-settings.png` });

  // Um arquivo que não é tema.
  await importTheme(frame, page, 'nada.css', 'isto não é css');
  await frame.waitForFunction(() => document.getElementById('theme-status').classList.contains('error'), null, { timeout: 5000 });
  check(await frame.locator('#theme-status').textContent() === 'O arquivo não parece um tema CSS.', 'um arquivo que não é tema dá erro');

  // O claro: tudo legível (texto escuro) na sala, nas Configurações e nos editores.
  await importTheme(frame, page, 'claro.css', LIGHT);
  await frame.waitForFunction(() => document.querySelectorAll('.theme-option').length === 4, null, { timeout: 5000 });
  check((await tokens(page)).text === '#141828', 'o claro vale na sala');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-light-settings.png` });
  await frame.click('#tab-profile');
  await sleep(500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-light-profile.png` });
  // Ponteiro e marcações, na aba Ping.
  await frame.locator('#fx-editor .wfx-ed-tab[data-tab="ping"]').click();
  await sleep(400);
  const ppText = await frame.locator('.wfx-ed-panel[data-panel="ping"] .wfx-ed-label').first().evaluate((n) => getComputedStyle(n).color);
  check(ppText === 'rgb(76, 83, 112)', `o ponteiro e marcações segue o tema (${ppText})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-light-ping.png` });
  // O editor de imagem (a foto).
  const art = await (await browser.newContext()).newPage();
  await art.setContent('<div id="p" style="width:300px;height:200px;background:linear-gradient(135deg,#3b82f6,#f59e0b)"></div>');
  const photo = await art.locator('#p').screenshot();
  await frame.setInputFiles('#profile-file', { name: 'foto.png', mimeType: 'image/png', buffer: photo });
  await frame.waitForSelector('.wie-stage', { timeout: 8000 });
  await sleep(400);
  const wieBg = await frame.locator('.wie-card, .wie > *').first().evaluate((n) => getComputedStyle(n).backgroundImage);
  check(/255, 255, 255/.test(wieBg), `o editor de imagem segue o tema (${wieBg.slice(0, 60)})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-light-image.png` });
  await frame.locator('.wie-foot .wie-btn', { hasText: 'Cancelar' }).click();
  await page.evaluate(() => window.WssSettings.close());
  await sleep(300);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-light-room.png` });

  // O editor de cenas, na janela própria, com o tema.
  const [ed] = await Promise.all([page.waitForEvent('popup'), shareMenu(page, 'Cena')]);
  ed.on('pageerror', (e) => errors.push(`editor: ${e.message}`));
  await ed.waitForSelector('.sce-win .sce-layers', { timeout: 10000 });
  await ed.locator('.sce-tool', { hasText: 'Texto' }).click();
  await sleep(500);
  const edTokens = await tokens(ed);
  check(edTokens.text === '#141828', 'o editor de cenas segue o tema');
  const edLabel = await ed.locator('.sce-label').first().evaluate((n) => getComputedStyle(n).color);
  check(edLabel === 'rgb(76, 83, 112)', `com o texto do tema (${edLabel})`);
  if (SHOTS) await ed.screenshot({ path: `${SHOTS}/theme-light-scene.png` });
  // Trocar o tema com o editor aberto: ele acompanha.
  frame = await webSettings(page, 'appearance');
  await frame.locator('.theme-option', { hasText: 'Rosa neon' }).click();
  await ed.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#ec4899', null, { timeout: 5000 }).then(() => check(true, 'trocar o tema com o editor de cenas aberto: ele acompanha'), () => check(false, 'o editor de cenas acompanha a troca'));
  await ed.close();

  // Recarregar: o tema continua.
  await page.reload();
  check((await tokens(page)).accent === '#ec4899', 'depois de recarregar, o tema continua');
  await page.fill('#nick', `Tema${tag}`); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await sleep(800);
  // Remover o ativo: volta o Padrão.
  frame = await webSettings(page, 'appearance');
  await frame.locator('.theme-item', { hasText: 'Rosa neon' }).hover();
  await frame.locator('.theme-item', { hasText: 'Rosa neon' }).locator('.theme-remove').click();
  await frame.waitForFunction(() => document.querySelectorAll('.theme-option').length === 3, null, { timeout: 5000 });
  check(await frame.locator('.theme-option[aria-checked="true"] .theme-name').textContent() === 'Padrão', 'remover o tema ativo volta para o Padrão');
  check((await tokens(page)).accent === '#5b6cff' && (await tokens(frame)).accent === '#5b6cff', 'a sala e as Configurações voltam ao padrão');
  // O exemplo do repositório (themes/example.css, com tudo): importa e vale inteiro.
  await importTheme(frame, page, 'example.css', fs.readFileSync(path.join(ROOT, '..', 'themes', 'example.css'), 'utf8'));
  await frame.waitForFunction(() => document.querySelectorAll('.theme-option').length === 4, null, { timeout: 5000 });
  check(await frame.locator('.theme-option[aria-checked="true"] .theme-name').textContent() === 'Aurora (exemplo)', 'o example.css importa com o nome do cabeçalho');
  const aurora = await tokens(page);
  check(aurora.accent === '#2dd4bf' && aurora.radius === '1.2' && (await tokens(frame)).accent === '#2dd4bf', `o example.css vale na sala e nas Configurações (${JSON.stringify(aurora)})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-example-settings.png` });
  await page.evaluate(() => window.WssSettings.close());
  await sleep(300);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/theme-example-room.png` });
  await browser.close();

  // ---- App: a janela de Configurações (outra página) importa e segue o tema ----
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-theme-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', `TemaApp${tag}`); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1200);
  const panel = await appSettings(app, win, 'appearance');
  panel.on('pageerror', (e) => errors.push(`app (Configurações): ${e.message}`));
  const [chooser] = await Promise.all([panel.waitForEvent('filechooser'), panel.click('#theme-import')]);
  await chooser.setFiles({ name: 'rosa.css', mimeType: 'text/css', buffer: Buffer.from(PINK) });
  await panel.waitForFunction(() => document.querySelectorAll('.theme-option').length === 3, null, { timeout: 8000 });
  check((await tokens(win)).accent === '#ec4899', 'app: a sala segue o tema importado');
  check((await tokens(panel)).accent === '#ec4899', 'app: a janela de Configurações também');
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/theme-app-settings.png` });
  // O seletor de tela também segue as variáveis do tema.
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('#settings', { timeout: 10000 });
  await picker.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#ec4899', null, { timeout: 5000 })
    .then(() => check(true, 'app: o seletor de tela segue o tema'), () => check(false, 'app: o seletor de tela segue o tema'));
  if (SHOTS) await picker.screenshot({ path: `${SHOTS}/theme-app-picker.png` });
  await picker.click('#backdrop', { position: { x: 5, y: 5 } });
  await sleep(500);
  await panel.locator('.theme-option', { hasText: 'Padrão' }).click();
  await panel.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#5b6cff', null, { timeout: 5000 });
  check((await tokens(win)).accent === '#5b6cff', 'app: voltar ao Padrão');
  // O Vidro no app: as Configurações, o seletor de tela e as novidades ficam de vidro, com o
  // papel de parede que vem da sala (estas páginas abrem do disco, não do servidor).
  await panel.locator('.theme-item', { hasText: 'Vidro' }).locator('.theme-option').click();
  await panel.waitForFunction(() => getComputedStyle(document.querySelector('.wss-window')).backgroundColor === 'rgba(38, 39, 43, 0.45)', null, { timeout: 5000 }).catch(() => {});
  const appWin = await windowGlass(panel);
  check(appWin.page === 'settings' && appWin.bg === 'rgba(38, 39, 43, 0.45)' && appWin.wall === `${BASE}/themes/vidro.jpg`, `app: as Configurações ficam de vidro (${JSON.stringify(appWin)})`);
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/theme-app-vidro-settings.png` });
  const pickerP2 = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker2 = await pickerP2;
  await picker2.waitForSelector('#settings', { timeout: 10000 });
  await picker2.waitForFunction(() => getComputedStyle(document.querySelector('.wss-window')).backgroundColor === 'rgba(38, 39, 43, 0.45)', null, { timeout: 5000 }).catch(() => {});
  const pickWin = await windowGlass(picker2);
  check(pickWin.page === 'picker' && pickWin.bg === 'rgba(38, 39, 43, 0.45)' && pickWin.wall === `${BASE}/themes/vidro.jpg`, `app: o seletor de tela também (${JSON.stringify(pickWin)})`);
  // Sem transform no cartão: o papel de parede "fixed" fica alinhado com o da sala.
  await picker2.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {});
  const pickTransform = await picker2.evaluate(() => getComputedStyle(document.querySelector('.picker')).transform);
  check(pickTransform === 'none', `app: o cartão do seletor sem transform (${pickTransform})`);
  await picker2.click('#backdrop', { position: { x: 5, y: 5 } });
  await sleep(500);
  await panel.evaluate(() => document.getElementById('open-changelog').click());
  let newsWin = null;
  for (let i = 0; i < 30 && !newsWin; i += 1) {
    await sleep(300);
    newsWin = await app.evaluate(async ({ webContents }) => {
      const wc = webContents.getAllWebContents().find((w) => /changelog\.html/.test(w.getURL()));
      return wc ? wc.executeJavaScript(`(() => { const c = document.querySelector('.wss-window'); const w = getComputedStyle(c, '::before').backgroundImage;
        return c && document.querySelector('.release') ? { page: document.documentElement.dataset.wssPage, bg: getComputedStyle(c).backgroundColor, wall: (w.match(/url\\("?([^")]+)/) || [])[1] || 'none' } : null; })()`) : null;
    });
  }
  check(newsWin && newsWin.page === 'changelog' && newsWin.bg === 'rgba(38, 39, 43, 0.45)' && newsWin.wall === `${BASE}/themes/vidro.jpg`, `app: as novidades também (${JSON.stringify(newsWin)})`);
  await sleep(800);
  await app.close();

  // A janela de início e a tela do servidor abrem antes da sala: usam o tema guardado.
  const savedPath = path.join(userData, 'theme.json');
  const saved = fs.existsSync(savedPath) ? JSON.parse(fs.readFileSync(savedPath, 'utf8')) : null;
  check(saved && saved.base === `${BASE}/` && /@name Vidro/.test(saved.css), 'app: o tema fica guardado para abrir o app');
  const config = JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8'));
  config.lastVersion = '4.0.0'; // "Atualizado": a janela de início fica um pouco mais
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify(config));
  const relaunch = (extra) => electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE, ...extra } });
  const app2 = await relaunch({ WSS_SPLASH: '1' });
  let splash = null;
  for (let i = 0; i < 50 && !splash; i += 1) { splash = app2.windows().find((w) => /splash\.html/.test(w.url())); if (!splash) await sleep(100); }
  const splashWin = splash ? await splash.waitForFunction(() => document.querySelector('.splash') && getComputedStyle(document.querySelector('.splash')).backgroundColor === 'rgba(38, 39, 43, 0.45)', null, { timeout: 1000 })
    .then(() => windowGlass(splash), () => windowGlass(splash)).catch(() => null) : null;
  check(splashWin && splashWin.page === 'splash' && splashWin.bg === 'rgba(38, 39, 43, 0.45)' && splashWin.wall === `${BASE}/themes/vidro.jpg`, `app: a janela de início também (${JSON.stringify(splashWin)})`);
  if (SHOTS && splash) await splash.screenshot({ path: `${SHOTS}/theme-app-vidro-splash.png` }).catch(() => {});
  await app2.close();
  const app3 = await relaunch({ WSS_SERVER: 'http://localhost:1' });
  const setup = await app3.firstWindow();
  await setup.waitForSelector('#form', { timeout: 20000 });
  await setup.waitForFunction(() => getComputedStyle(document.querySelector('.card')).backgroundColor === 'rgba(38, 39, 43, 0.45)', null, { timeout: 5000 }).catch(() => {});
  const setupWin = await windowGlass(setup);
  const setupWall = await setup.evaluate(() => (getComputedStyle(document.body, '::before').backgroundImage.match(/url\("?([^")]+)/) || [])[1] || 'none');
  check(setupWin.page === 'setup' && setupWin.bg === 'rgba(38, 39, 43, 0.45)' && setupWall === `${BASE}/themes/vidro.jpg`, `app: a tela do servidor também (${JSON.stringify(setupWin)})`);
  if (SHOTS) await setup.screenshot({ path: `${SHOTS}/theme-app-vidro-setup.png` });
  await app3.close();

  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

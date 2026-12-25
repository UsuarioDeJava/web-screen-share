// O editor de imagem das Configurações (foto de perfil, setinha própria e imagem do ping), no
// navegador e no app. Navegador: a foto abre num quadrado, a alça recorta, girar, endireitar e
// os ajustes, aplicar chega na sala e Editar foto abre a de agora; a setinha PNG recorta em
// pixels inteiros, marca a aba Clique, o clique e a seta do teclado marcam o ponto, a miniatura
// abre de novo na aba Clique e Centro muda só o ponto; a animada continua animada (APNG); o
// ping sem a aba Clique. App: o editor na janela de Configurações e a imagem de agora vindo da
// sala pela ponte (Editar foto e a miniatura da setinha).
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const fxImage = require('../../shared/fx-image.js');
const { appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = process.env.SHOTS || '';
const PORT = process.env.WSS_PORT || '3002';
const BASE = `http://localhost:${PORT}`;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  // Imagens de teste: uma foto (paisagem), uma setinha PNG de 48 px e uma setinha animada (APNG).
  const art = await (await browser.newContext({ viewport: { width: 900, height: 700 } })).newPage();
  await art.setContent(`<body style="margin:0;background:transparent">
    <div id="p" style="width:800px;height:500px;position:relative;background:linear-gradient(120deg,#0f2027,#2c5364 45%,#f7b733)">
      <div style="position:absolute;left:330px;top:90px;width:180px;height:180px;border-radius:50%;background:#ffd8a8;box-shadow:0 0 0 10px #c2410c"></div>
      <div style="position:absolute;left:300px;top:300px;width:240px;height:200px;border-radius:120px 120px 0 0;background:#1e3a8a"></div>
      <div style="position:absolute;left:40px;top:40px;font:700 48px sans-serif;color:#fff">WSS</div></div>
    <svg id="c" width="48" height="48" style="display:block"><polygon points="4,4 4,38 14,28 21,44 27,41 20,25 34,25" fill="#7c3aed" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg>
    <div id="f0" style="width:40px;height:40px;background:#ef4444;border-radius:8px"></div><div id="f1" style="width:40px;height:40px;background:#22c55e;border-radius:20px"></div><div id="f2" style="width:40px;height:40px;background:#3b82f6;border-radius:2px"></div></body>`);
  const photo = await art.locator('#p').screenshot();
  const cursor = await art.locator('#c').screenshot({ omitBackground: true });
  const frames = [];
  for (const id of ['f0', 'f1', 'f2']) frames.push(new Uint8Array(await art.locator(`#${id}`).screenshot({ omitBackground: true })));
  const apng = Buffer.from(fxImage.assembleApng(frames, [200, 200, 200]));

  const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${BASE}/`);
  await page.fill('#nick', 'Ana'); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.keyboard.press('Control+Comma');
  const frame = page.frameLocator('.settings-layer iframe');
  await frame.locator('#profile-avatar:not([disabled])').waitFor(); await sleep(600);
  const stageBox = async () => frame.locator('.wie-stage').boundingBox();
  const cropRect = () => frame.locator('.wie-stage').evaluate((c) => c.__wie && c.__wie());

  // ---- Foto ----
  await frame.locator('#profile-file').setInputFiles({ name: 'paisagem.png', mimeType: 'image/png', buffer: photo });
  await frame.locator('.wie-stage').waitFor();
  await sleep(400);
  check((await frame.locator('.wie-title').textContent()) === 'Editar foto', 'foto: o editor abre');
  check(JSON.stringify(await frame.locator('.wie-tab').allTextContents()) === '["Cortar","Ajustes"]', 'foto: abas Cortar e Ajustes');
  check(/800 × 500 px/.test(await frame.locator('.wie-sub').textContent()), 'foto: o tamanho no cabeçalho');
  const sizeText = async () => frame.locator('.wie-panel:not([hidden]) .wie-note').first().textContent();
  const cropData = async () => (await frame.locator('.wie-stage').getAttribute('data-crop')).split(' ').map(Number);
  // Geometria do palco: folga de 28 px, 76 embaixo (barra do zoom).
  const stageGeo = (sb, W, H) => {
    const k = Math.min((sb.width - 56) / W, (sb.height - 104) / H);
    return { k, cx: sb.x + sb.width / 2, cy: sb.y + 28 + (sb.height - 104) / 2 };
  };
  check((await cropData()).slice(2).join() === '500,500', `foto: começa num quadrado (${await cropData()})`);
  check(await frame.locator('.wie-panel:not([hidden]) .wie-note').count() === 0, 'foto: sem o tamanho do recorte');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ed-photo-1.png` });
  // Alça de baixo à direita: diminui o quadrado.
  const sb = await stageBox();
  const handle = await page.evaluate(() => null);
  // A caixa ocupa a altura da imagem: o canto de baixo à direita fica em (centro + metade).
  const { k, cx, cy } = stageGeo(sb, 800, 500);
  const se = { x: cx + 250 * k, y: cy + 250 * k };
  await page.mouse.move(se.x - 2, se.y - 2); await page.mouse.down();
  await page.mouse.move(se.x - 80, se.y - 80, { steps: 8 }); await page.mouse.up();
  const after = await cropData();
  const side = after[2];
  check(side < 450 && side > 300 && after[2] === after[3], `foto: a alça recorta, quadrado (${after})`);
  // Arrastar dentro move a caixa.
  await page.mouse.move(cx - 20, cy - 20); await page.mouse.down(); await page.mouse.move(cx - 120, cy - 20, { steps: 8 }); await page.mouse.up();
  // Girar à direita: a imagem vira em pé (500 x 800 no espaço girado).
  await frame.locator('[aria-label="Girar para a direita"]').click();
  await frame.locator('.wie-slider .wie-range').first().fill('8');
  await sleep(200);
  check((await frame.locator('.wie-slider-val').first().textContent()) === '+8°', 'foto: endireitar mostra o ângulo');
  await frame.locator('.wie-tab', { hasText: 'Ajustes' }).click();
  await frame.locator('.wie-panel:not([hidden]) .wie-range').first().fill('35');
  await frame.locator('.wie-panel:not([hidden]) .wie-range').nth(2).fill('-40');
  await sleep(200);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ed-photo-2.png` });
  check(await frame.locator('.wie-foot .wie-ghost').isEnabled(), 'foto: Redefinir liga depois de mexer');
  await frame.locator('.wie-primary').click();
  await frame.locator('.wie').waitFor({ state: 'detached', timeout: 8000 });
  await page.waitForFunction(() => /avatar/.test(document.getElementById('me-avatar')?.style.backgroundImage || ''), null, { timeout: 8000 });
  check(true, 'foto: aplicada, chega na sala');
  // Editar a foto de agora: abre com ela.
  await frame.locator('#profile-avatar[aria-haspopup]:not([disabled])').click();
  await frame.locator('#edit-photo').click();
  await frame.locator('.wie-stage').waitFor();
  check(/256 × 256 px/.test(await frame.locator('.wie-sub').textContent()), `Editar foto: a de agora (${await frame.locator('.wie-sub').textContent()})`);
  await frame.locator('.wie-foot .wie-btn', { hasText: 'Cancelar' }).click();
  await frame.locator('.wie').waitFor({ state: 'detached' });

  // ---- Setinha PNG ----
  await frame.locator('#fx-editor .wfx-ed-tab[data-tab="pointer"]').click();
  await frame.locator('#fx-editor [data-key="skin"][data-value="custom"]').click();
  await frame.locator('#fx-editor input[type="file"]').setInputFiles({ name: 'seta.png', mimeType: 'image/png', buffer: cursor });
  await frame.locator('.wie-stage').waitFor();
  await sleep(300);
  check((await frame.locator('.wie-title').textContent()) === 'Editar setinha', 'setinha: o editor abre');
  check(JSON.stringify(await frame.locator('.wie-tab').allTextContents()) === '["Cortar","Ajustes","Clique"]', 'setinha: abas Cortar, Ajustes e Clique');
  check(await frame.locator('.wie-tab .wie-dot').count() === 1, 'setinha sem ponto do clique: a aba Clique marcada');
  await frame.locator('.wie-segbtn', { hasText: '1:1' }).click();
  // Recorta um pouco pela borda de baixo à direita (a setinha tem sobra embaixo).
  const sb2 = await stageBox();
  const g2 = stageGeo(sb2, 48, 48);
  const k2 = g2.k;
  const c2 = { x: g2.cx, y: g2.cy };
  await page.mouse.move(c2.x + 24 * k2 - 2, c2.y + 24 * k2 - 2); await page.mouse.down(); await page.mouse.move(c2.x + 24 * k2 - 2 - 2 * k2, c2.y + 24 * k2 - 2 - 2 * k2, { steps: 6 }); await page.mouse.up();
  const cropTxt = await sizeText();
  check(/Recorte de 46 × 46 px/.test(cropTxt), `setinha: recorte em pixels inteiros (${cropTxt})`);
  await frame.locator('.wie-tab', { hasText: 'Clique' }).click();
  check(await frame.locator('.wie-tab .wie-dot').count() === 0, 'abriu a aba Clique: a marca some');
  // Clica perto da ponta (4, 4) da setinha.
  await page.mouse.click(c2.x + (4 - 24) * k2 + k2 / 2, c2.y + (4 - 24) * k2 + k2 / 2);
  await frame.locator('.wie-stage').press('ArrowRight');
  const coords = await frame.locator('.wie-coords').textContent();
  check(coords === 'x 5 · y 4 px', `setinha: o ponto do clique em pixels (${coords})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ed-cursor-1.png` });
  await frame.locator('.wie-primary').click();
  await frame.locator('.wie').waitFor({ state: 'detached', timeout: 8000 });
  await sleep(600);
  let style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style.skin === 'custom' && /\/avatar\//.test(style.img || '') && style.hx === 12 && style.hy === 10, `setinha: aplicada com o ponto (hx ${style.hx}, hy ${style.hy})`);
  const img1 = style.img;
  const dims = await page.evaluate((u) => new Promise((r) => { const i = new Image(); i.onload = () => r([i.naturalWidth, i.naturalHeight]); i.src = u; }), img1);
  check(dims[0] === 46 && dims[1] === 46, `setinha: a imagem recortada (${dims})`);
  // Clicar na miniatura: o editor com a setinha de agora, na aba Clique; Centro e aplicar só muda o ponto.
  await frame.locator('.wfx-ed-hot').click();
  await frame.locator('.wie-stage').waitFor();
  check(await frame.locator('.wie-tab.active').textContent() === 'Clique', 'miniatura: abre na aba Clique');
  await frame.locator('.wie-chip', { hasText: 'Centro' }).click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ed-cursor-2.png` });
  await frame.locator('.wie-primary').click();
  await frame.locator('.wie').waitFor({ state: 'detached', timeout: 8000 });
  await sleep(600);
  style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style.hx === 50 && style.hy === 50 && style.img === img1, `só o ponto mudou: a imagem não foi de novo (hx ${style.hx})`);

  // ---- Setinha animada (APNG) ----
  await frame.locator('#fx-editor .wfx-ed-imgcard-cursor .wfx-ed-btn', { hasText: 'Trocar imagem' }).click().catch(() => {});
  await frame.locator('#fx-editor input[type="file"]').setInputFiles({ name: 'anim.png', mimeType: 'image/png', buffer: apng });
  await frame.locator('.wie-stage').waitFor();
  check(/animada, 3 quadros/.test(await frame.locator('.wie-sub').textContent()), 'animada: o cabeçalho diz os quadros');
  await frame.locator('[aria-label="Espelhar na horizontal"]').click();
  await sleep(500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ed-cursor-anim.png` });
  await frame.locator('.wie-primary').click();
  await frame.locator('.wie').waitFor({ state: 'detached', timeout: 8000 });
  await sleep(600);
  style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  const animated = await page.evaluate((u) => fetch(u).then((r) => r.arrayBuffer()).then((b) => { const a = new Uint8Array(b); for (let i = 0; i < a.length - 4; i++) if (a[i] === 0x61 && a[i + 1] === 0x63 && a[i + 2] === 0x54 && a[i + 3] === 0x4c) return true; return false; }), style.img);
  check(animated, 'animada: continua animada (APNG) depois de editar');

  // ---- Ping ----
  // A aba Ping; a imagem abre o editor na aba Posição.
  await frame.locator('#fx-editor .wfx-ed-tab[data-tab="ping"]').click();
  const [pingChooser] = await Promise.all([page.waitForEvent('filechooser'), frame.locator('.wfx-ed-tile[data-key="ping"][data-value="image"]').click()]);
  await pingChooser.setFiles({ name: 'ping.png', mimeType: 'image/png', buffer: photo });
  await frame.locator('.wie-stage').waitFor();
  check((await frame.locator('.wie-title').textContent()) === 'Editar imagem do ping' && JSON.stringify(await frame.locator('.wie-tab').allTextContents()) === '["Posição","Cortar","Ajustes"]', 'ping: o editor, com a aba Posição e sem a Clique');
  await frame.locator('.wie-tab', { hasText: 'Cortar' }).click();
  await frame.locator('.wie-segbtn', { hasText: '1:1' }).click();
  await sleep(300);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/ed-ping.png` });
  await frame.locator('.wie-primary').click();
  await frame.locator('.wie').waitFor({ state: 'detached', timeout: 8000 });
  await sleep(600);
  style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style.ping === 'image' && /\/avatar\//.test(style.pingImg || ''), 'ping: aplicado');
  await browser.close();

  // ---- App: a janela de Configurações (file://); a imagem de agora vem da sala pela ponte ----
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-editor-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Bia'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1200);
  const panel = await appSettings(app, win, 'profile');
  panel.on('pageerror', (e) => errors.push(`app (Configurações): ${e.message}`));
  await panel.setInputFiles('#profile-file', { name: 'paisagem.png', mimeType: 'image/png', buffer: photo });
  await panel.waitForSelector('.wie-stage', { timeout: 8000 });
  check((await panel.locator('.wie-title').textContent()) === 'Editar foto', 'app: escolher a foto abre o editor');
  await panel.waitForFunction(() => document.querySelector('.wie')?.getAnimations().length === 0, null, { timeout: 3000 }).catch(() => {});
  const appStage = await panel.locator('.wie-stage').boundingBox();
  const wrap = await panel.locator('.wie-stage-wrap').boundingBox();
  check(Math.abs(appStage.width - wrap.width) < 1 && Math.abs(appStage.height - wrap.height) < 1, `app: o palco ocupa o espaço todo (${Math.round(appStage.width)}×${Math.round(appStage.height)} em ${Math.round(wrap.width)}×${Math.round(wrap.height)})`);
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/ed-app-photo.png` });
  await panel.click('.wie-primary');
  await panel.waitForSelector('.wie', { state: 'detached', timeout: 8000 });
  await win.waitForFunction(() => /avatar/.test(document.getElementById('me-avatar')?.style.backgroundImage || ''), null, { timeout: 8000 });
  check(true, 'app: a foto chega na sala');
  await panel.click('#profile-avatar[aria-haspopup]:not([disabled])', { timeout: 8000 });
  await panel.click('#edit-photo');
  await panel.waitForSelector('.wie-stage', { timeout: 8000 });
  const appSub = await panel.locator('.wie-sub').textContent();
  check(appSub === '256 × 256 px', `app: Editar foto abre a de agora, vinda da sala (${appSub})`);
  await panel.locator('.wie-foot .wie-btn', { hasText: 'Cancelar' }).click();
  await panel.waitForSelector('.wie', { state: 'detached' });
  // Setinha: escolher (pelo seletor de arquivo, sem a janela do sistema), aplicar e abrir de novo pela miniatura.
  const [chooser] = await Promise.all([panel.waitForEvent('filechooser'), panel.click('#fx-editor [data-key="skin"][data-value="custom"]')]);
  await chooser.setFiles({ name: 'seta.png', mimeType: 'image/png', buffer: cursor });
  await panel.waitForSelector('.wie-stage', { timeout: 8000 });
  await panel.click('.wie-primary');
  await panel.waitForSelector('.wie', { state: 'detached', timeout: 8000 });
  await sleep(800);
  await panel.click('.wfx-ed-hot');
  await panel.waitForSelector('.wie-stage', { timeout: 8000 });
  check((await panel.locator('.wie-tab.active').textContent()) === 'Clique', 'app: a miniatura abre a setinha de agora na aba Clique');
  check((await panel.locator('.wie-sub').textContent()) === '48 × 48 px', 'app: a setinha de agora, vinda da sala');
  await panel.locator('.wie-chip', { hasText: 'Centro' }).click();
  if (SHOTS) await panel.screenshot({ path: `${SHOTS}/ed-app-cursor.png` });
  await panel.click('.wie-primary');
  await panel.waitForSelector('.wie', { state: 'detached', timeout: 8000 });
  await sleep(800);
  const appStyle = await win.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(appStyle.skin === 'custom' && appStyle.hx === 50 && appStyle.hy === 50, `app: o ponto chega na sala (hx ${appStyle.hx}, hy ${appStyle.hy})`);
  await app.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

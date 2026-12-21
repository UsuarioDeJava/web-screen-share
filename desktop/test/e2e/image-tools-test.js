// Imagens na sala (image-tools.js). A Bia (navegador) manda três imagens no chat: pequena, média e
// grande; o Dan tem foto de perfil. A Ana (app), com uma pasta "Imagens" (com a subpasta Memes):
// botão direito numa imagem: Ver, Copiar imagem e Salvar em › Downloads / Imagens › Nesta pasta,
// Memes / Escolher onde salvar…; salvar em Memes (o tipo certo, sem apagar nada) com o aviso e
// "Mostrar na pasta"; copiar a imagem. O
// visualizador passa pelas três (← →, "2 de 3"), mostra o tamanho em pixels, alterna ajustar à
// janela e o tamanho original, e Ctrl+S salva onde salvou da última vez. A foto do Dan tem o
// mesmo menu. Configurações › Clipes e prints › Imagens: tirar e adicionar pasta. Na Galeria, o
// print tem Copiar imagem. A Bia, no navegador: Salvar imagem baixa.
// Precisa do servidor (sh obs-env.sh) e do ffmpeg.
const { chromium, _electron: electron } = require('./playwright.cjs');
const { appSettings } = require('./settings-helper.js');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { execFileSync } = require('child_process');
const { io } = require(path.resolve(__dirname, '..', '..', '..', 'bots', 'node_modules', 'socket.io-client'));
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://localhost:3002';
const SHOTS = process.env.SHOTS || null;
const kindOf = require(path.join(ROOT, 'image-save.js')).kindOf;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
// A Galeria do app fica pronta (escondida) logo depois de entrar na sala: o clique só mostra.
// Devolve a página dela, já visível (pronta de antes ou aberta agora).
async function galleryPage(app, click) {
  await click();
  for (let i = 0; i < 150; i += 1) {
    const page = app.windows().find((w) => /\/gallery\.html/.test(w.url()));
    const shown = page && await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((b) => !b.isDestroyed() && /\/gallery\.html/.test(b.webContents.getURL()) && b.isVisible())).catch(() => false);
    if (shown) return page;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('a Galeria não abriu');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A imagem na área de transferência (o clipboard novo do Electron, assíncrono): largura e altura do PNG.
const clipImage = (app) => app.evaluate(async ({ clipboard }) => {
  const item = (await clipboard.read()).find((i) => i.types.includes('image/png'));
  if (!item) return null;
  const b = new Uint8Array(await (await item.getType('image/png')).arrayBuffer());
  const dv = new DataView(b.buffer);
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
});
const until = async (fn, timeout = 8000) => { const end = Date.now() + timeout; for (;;) { const v = await fn().catch(() => null); if (v || Date.now() > end) return v; await sleep(150); } };
const png = (file, size, color) => { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=${size},hue=h=${color}`, '-frames:v', '1', file]); return fs.readFileSync(file); };

(async () => {
  const errors = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-imgtools-'));
  const small = png(path.join(tmp, 'pequena.png'), '160x120', 0);
  const medium = png(path.join(tmp, 'media.png'), '800x500', 120);
  const big = png(path.join(tmp, 'grande.png'), '2400x1600', 240);
  const images = path.join(tmp, 'Imagens');
  fs.mkdirSync(path.join(images, 'Memes'), { recursive: true });
  const printDir = path.join(tmp, 'prints');
  fs.mkdirSync(printDir);
  fs.copyFileSync(path.join(tmp, 'media.png'), path.join(printDir, 'Tela_15-12-26_14-00-00.png'));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-imgtools-data-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version,
    captureDirs: { print: printDir }, imageFolders: [{ id: 'img1', name: 'Imagens', path: images }] }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT], env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  let dan = null;
  try {
    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', `Ana${Date.now() % 1000}`); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])'); await sleep(800);
    await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await win.evaluate(() => { if (!document.getElementById('app').classList.contains('show-chat')) document.getElementById('btn-chat')?.click(); if (document.getElementById('btn-chat-pin').getAttribute('aria-pressed') !== 'true') document.getElementById('btn-chat-pin').click(); });
    // O Dan, com foto.
    dan = io(BASE, { transports: ['websocket'] });
    await new Promise((r) => dan.on('connect', r));
    await new Promise((r) => dan.emit('join', { name: `Dan${Date.now() % 1000}` }, r));
    const avatarOk = await new Promise((r) => dan.emit('avatar', small, r));
    check(avatarOk && !avatarOk.error, `o Dan põe uma foto (${JSON.stringify(avatarOk)})`);
    // A Bia manda as três imagens.
    const bia = await (await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true })).newPage();
    bia.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
    await bia.goto(`${BASE}/`);
    const biaNick = `Bia${Date.now() % 1000}`;
    await bia.fill('#nick', biaNick); await bia.click('#login-btn');
    await bia.waitForSelector('#app:not([hidden])');
    await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await bia.evaluate(() => { if (!document.getElementById('app').classList.contains('show-chat')) document.getElementById('btn-chat')?.click(); if (document.getElementById('btn-chat-pin').getAttribute('aria-pressed') !== 'true') document.getElementById('btn-chat-pin').click(); });
    for (const [name, buffer] of [['pequena.png', small], ['media.png', medium], ['grande.png', big]]) {
      await bia.setInputFiles('#chat-image-file', { name, mimeType: 'image/png', buffer });
      await bia.press('#chat-input', 'Enter');
      await sleep(900);
    }
    // O chat guarda as conversas: as três da Bia são as últimas.
    const loaded = await until(() => win.evaluate((n) => { const imgs = [...document.querySelectorAll('#chat-list .chat-image')].filter((b) => b.imageData?.author === n).map((b) => b.querySelector('img')); return imgs.length === 3 && imgs.every((i) => i.complete && i.naturalWidth > 0); }, biaNick), 15000);
    check(loaded, 'a Ana recebe as três imagens');
    const total = await win.locator('#chat-list .chat-image').count();
    const nth = (page, k) => page.locator('#chat-list .chat-image').nth(total - 3 + k);
    const menuLabels = (page, level = 0) => page.evaluate((l) => [...(document.querySelectorAll('.img-menu:not(.is-leaving)')[l]?.querySelectorAll('.img-menu-label') || [])].map((s) => s.textContent), level);

    // ---------- botão direito numa imagem ----------
    await nth(win, 1).click({ button: 'right' });
    check(JSON.stringify(await menuLabels(win)) === JSON.stringify(['Ver imagem', 'Copiar imagem', 'Salvar em']), `o menu da imagem (${await menuLabels(win)})`);
    await win.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: 'Salvar em' }).hover();
    await until(() => win.evaluate(() => document.querySelectorAll('.img-menu:not(.is-leaving)').length === 2));
    check(JSON.stringify(await menuLabels(win, 1)) === JSON.stringify(['Downloads', 'Imagens', 'Escolher onde salvar…']), `Salvar em: as pastas (${await menuLabels(win, 1)})`);
    await win.locator('.img-menu:not(.is-leaving)').nth(1).locator('.img-menu-item', { hasText: 'Imagens' }).hover();
    await until(() => win.evaluate(() => document.querySelectorAll('.img-menu:not(.is-leaving)').length === 3));
    check(JSON.stringify(await menuLabels(win, 2)) === JSON.stringify(['Nesta pasta', 'Memes']), `e as subpastas dela (${await menuLabels(win, 2)})`);
    // Cada nível ao lado do anterior, sem cobrir.
    const boxes = await win.evaluate(() => [...document.querySelectorAll('.img-menu:not(.is-leaving)')].map((m) => { const r = m.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }));
    // Para a esquerda (chat do lado) ou para a direita (chat no meio), sempre para o mesmo lado.
    const toLeft = boxes[1][1] <= boxes[0][0] + 12 && boxes[2][1] <= boxes[1][0] + 12;
    const toRight = boxes[1][0] >= boxes[0][1] - 12 && boxes[2][0] >= boxes[1][1] - 12;
    check(toLeft || toRight, `os submenus abrem para o lado sem cobrir o de trás (${JSON.stringify(boxes)})`);
    if (SHOTS) { await sleep(300); await win.screenshot({ path: path.join(SHOTS, 'imagem-menu.png') }); }
    await win.locator('.img-menu:not(.is-leaving)').nth(2).locator('.img-menu-item', { hasText: 'Memes' }).click();
    const memes = path.join(images, 'Memes');
    const saved = await until(() => Promise.resolve(fs.readdirSync(memes).length ? fs.readdirSync(memes) : null));
    const first = saved?.[0] || '';
    const ext = path.extname(first).slice(1);
    check(new RegExp(`^${biaNick}_\\d\\d-\\d\\d-\\d\\d_\\d\\d-\\d\\d-\\d\\d\\.(png|webp|jpg)$`).test(first) && kindOf(fs.readFileSync(path.join(memes, first))) === ext, `salva em Memes, com quem mandou, quando e o tipo certo (${first})`);
    const notice = await until(() => win.evaluate(() => [...document.querySelectorAll('.notice')].map((n) => ({ text: n.querySelector('.notice-text')?.textContent, actions: [...n.querySelectorAll('.notice-actions button')].map((b) => b.textContent) })).find((n) => /salva em/.test(n.text || ''))));
    check(notice && notice.text === 'Imagem salva em Memes.' && notice.actions.includes('Mostrar na pasta'), `o aviso, com Mostrar na pasta (${JSON.stringify(notice)})`);
    check(await win.evaluate(() => document.querySelectorAll('.img-menu:not(.is-leaving)').length === 0), 'o menu fecha');
    // E some de vez depois da animação de saída.
    check(await until(() => win.evaluate(() => document.querySelectorAll('.img-menu').length === 0), 1500), 'e sai da página depois de animar');
    // Copiar a imagem (pequena).
    await nth(win, 0).click({ button: 'right' });
    await win.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: 'Copiar imagem' }).click();
    const clip = await until(() => clipImage(app));
    check(clip && clip.width === 160 && clip.height === 120, `Copiar imagem: vai para a área de transferência (${JSON.stringify(clip)})`);

    // ---------- o visualizador ----------
    await nth(win, 1).click();
    await win.waitForFunction(() => document.getElementById('image-view').open && document.getElementById('image-view-img').naturalWidth > 0 && document.getElementById('image-view').dataset.mode, null, { timeout: 8000 });
    const info = () => win.evaluate(() => ({ title: document.querySelector('.iv-title').textContent, meta: document.querySelector('.iv-meta').textContent, mode: document.getElementById('image-view').dataset.mode,
      w: document.getElementById('image-view-img').offsetWidth, nw: document.getElementById('image-view-img').naturalWidth, prev: document.querySelector('.iv-prev').disabled, next: document.querySelector('.iv-next').disabled }));
    let v = await info();
    check(v.title === biaNick && /800 × 500 px/.test(v.meta) && v.meta.includes(`${total - 1} de ${total}`) && /KB/.test(v.meta), `quem mandou, quando, pixels, tamanho e "${total - 1} de ${total}" (${v.title} · ${v.meta})`);
    await win.keyboard.press('ArrowRight');
    await win.waitForFunction((t) => document.querySelector('.iv-meta').textContent.includes(`${t} de ${t}`) && document.getElementById('image-view-img').naturalWidth > 1000 && document.getElementById('image-view').dataset.mode, total, { timeout: 8000 }).catch(() => {});
    v = await info();
    check(v.meta.includes(`${total} de ${total}`) && v.next && !v.prev, '→ vai para a próxima; na última, sem próxima');
    check(v.mode === 'fit' && v.w < v.nw, `a grande abre ajustada à janela (${v.w} de ${v.nw} px)`);
    if (SHOTS) await win.screenshot({ path: path.join(SHOTS, 'imagem-visualizador.png') });
    await win.locator('#image-view-img').click();
    v = await info();
    check(v.mode === 'real' && v.w === v.nw && await win.evaluate(() => document.querySelector('.iv-stage').classList.contains('is-real')), `clique: tamanho original, dá para arrastar (${v.w} px)`);
    await win.locator('.iv-size').click();
    v = await info();
    check(v.mode === 'fit' && v.w < v.nw, 'o botão volta a ajustar à janela');
    await win.keyboard.press('ArrowLeft'); await win.keyboard.press('ArrowLeft');
    await win.waitForFunction((t) => document.querySelector('.iv-meta').textContent.includes(`${t - 2} de ${t}`) && document.getElementById('image-view-img').naturalWidth === 160 && document.getElementById('image-view').dataset.mode, total, { timeout: 8000 }).catch(() => {});
    v = await info();
    check(v.meta.includes(`${total - 2} de ${total}`) && v.mode === 'real' && v.w === 160, `← volta; a pequena abre no tamanho dela (${v.w} px)`);
    await win.locator('.iv-size').click();
    v = await info();
    check(v.mode === 'fit' && v.w > 400, `Ajustar à janela aumenta a pequena (${v.w} px)`);
    await win.keyboard.press('Control+s');
    check(await until(() => Promise.resolve(fs.readdirSync(memes).length === 2)), `Ctrl+S salva onde salvou da última vez (${fs.readdirSync(memes)})`);
    await win.keyboard.press('Escape');
    check(await until(() => win.evaluate(() => !document.getElementById('image-view').open)), 'Esc fecha');

    // ---------- a foto do Dan ----------
    await new Promise((r) => dan.emit('chat:send', { text: 'oi' }, r));
    const face = win.locator('#chat-list .avatar.has-photo').last();
    await face.waitFor({ timeout: 8000 }).catch(() => {});
    await face.click({ button: 'right' });
    check(JSON.stringify(await menuLabels(win)) === JSON.stringify(['Ver foto', 'Copiar foto', 'Salvar em']), `a foto de perfil tem o mesmo menu (${await menuLabels(win)})`);
    await win.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: 'Ver foto' }).click();
    await win.waitForFunction(() => document.getElementById('image-view').open, null, { timeout: 5000 }).catch(() => {});
    v = await info();
    check(/^Dan/.test(v.title) && /Foto de perfil/.test(v.meta), `Ver foto abre no visualizador (${v.title} · ${v.meta})`);
    await win.keyboard.press('Escape');

    // ---------- Configurações › Clipes e prints › Imagens ----------
    const panel = await appSettings(app, win, 'clips');
    const rows = () => panel.evaluate(() => [...document.querySelectorAll('#image-folders .folder-row')].map((r) => ({ name: r.querySelector('b').textContent, remove: Boolean(r.querySelector('button')) })));
    let r = await rows();
    check(await panel.isVisible('#image-folders-card') && r.length === 2 && r[0].name === 'Downloads' && !r[0].remove && r[1].name === 'Imagens' && r[1].remove, `Imagens: Downloads (fixa) e a pasta adicionada (${JSON.stringify(r)})`);
    if (SHOTS) await panel.locator('#image-folders-card').screenshot({ path: path.join(SHOTS, 'imagem-configuracoes.png') });
    await panel.locator('#image-folders .folder-row', { hasText: 'Imagens' }).locator('button').click();
    r = await until(async () => { const x = await rows(); return x.length === 1 ? x : null; });
    const cfg = () => JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8'));
    check(r && cfg().imageFolders.length === 0, 'Remover tira a pasta');
    await app.evaluate(({ dialog }, dir) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] }); }, images);
    await panel.click('#image-folder-add');
    r = await until(async () => { const x = await rows(); return x.length === 2 ? x : null; });
    check(r && r[1].name === 'Imagens' && cfg().imageFolders[0].path === images, 'Adicionar pasta põe de volta');
    await panel.keyboard.press('Escape');

    // ---------- o print na Galeria ----------
    const gw = await galleryPage(app, () => win.click('#btn-gallery'));
    gw.on('pageerror', (e) => errors.push(`galeria: ${e.message}`));
    await gw.waitForSelector('.gallery-tabs [data-kind="print"]', { timeout: 10000 });
    await gw.click('.gallery-tabs [data-kind="print"]');
    await gw.locator('.gallery-item').first().click();
    await gw.waitForFunction(() => document.querySelector('#gallery-image-view[open] .iv-img')?.naturalWidth > 0, null, { timeout: 8000 }).catch(() => {});
    await sleep(400);
    const copyBtn = gw.locator('#gallery-image-view .iv-copy');
    check(await copyBtn.isVisible(), 'o print abre no visualizador, com Copiar imagem');
    await app.evaluate(async ({ clipboard }) => { await clipboard.writeText('x'); });
    await copyBtn.click();
    const printClip = await until(() => clipImage(app));
    check(printClip && printClip.width === 800, `e copia (${JSON.stringify(printClip)})`);
    await gw.locator('#gallery-image-view .iv-img').click({ button: 'right' });
    check(JSON.stringify(await menuLabels(gw)) === JSON.stringify(['Copiar imagem', 'Salvar em']), `botão direito no print: copiar e salvar (${await menuLabels(gw)})`);
    await gw.keyboard.press('Escape');

    // ---------- a Bia, no navegador: Salvar imagem baixa ----------
    await nth(bia, 1).click({ button: 'right' });
    const biaLabels = await menuLabels(bia);
    check(JSON.stringify(biaLabels) === JSON.stringify(['Ver imagem', 'Copiar imagem', 'Salvar imagem']), `no navegador, Salvar imagem (${biaLabels})`);
    check(await win.locator('.iv-open').count() === 0, 'o visualizador sem Abrir no navegador');
    const [dl] = await Promise.all([bia.waitForEvent('download', { timeout: 8000 }), bia.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: 'Salvar imagem' }).click()]);
    check(new RegExp(`^${biaNick}_\\d\\d-\\d\\d-\\d\\d_\\d\\d-\\d\\d-\\d\\d\\.(png|webp|jpg)$`).test(dl.suggestedFilename()), `baixa com o nome certo (${dl.suggestedFilename()})`);
  } finally {
    dan?.close();
    await Promise.race([app.close(), sleep(5000)]);
    await browser.close();
  }
  check(!errors.length, `sem erros nas páginas (${errors.join(' | ')})`);
  console.log(failures ? `\n${failures} falha(s)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

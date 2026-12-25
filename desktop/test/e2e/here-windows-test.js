// O mouse das pessoas nas outras janelas (shared/here.js; precisa do com-wm.sh, servidor próprio). A Ana
// está no app, com clipes e prints; a Bia e o Caio, no navegador. Galeria: cada pessoa filtrada é um lugar,
// com os clipes e os prints separados, preso ao item com colunas e rolagens diferentes. Cenas: só quem está
// na mesma cena, no mesmo ponto do quadro com janelas de tamanhos diferentes. Configurações do app: vê e é
// visto. A Galeria do app, pronta e escondida, não conta como aberta. SHOTS=pasta: fotos.
const fs = require('fs'); const os = require('os'); const path = require('path');
const { chromium, _electron: electron } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { webSettings, closeWebSettings, appSettings } = require('./settings-helper.js');
const { shareMenu } = require('./share-helper.js');
const fakeCapture = require('./fake-capture.js');
const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(70); } };

(async () => {
  const room = await createRoomServer();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-mouse-')), clips = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-mouse-c-')), prints = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-mouse-p-'));
  const icon = fs.readFileSync(path.join(ROOT, 'pages', 'icon.png')), two = (n) => String(n).padStart(2, '0');
  for (let i = 0; i < 36; i += 1) fs.writeFileSync(path.join(prints, `Ana 2026-12-${two(1 + (i % 9))} 10.${two(i)}.00.png`), icon);
  for (let i = 0; i < 4; i += 1) fs.writeFileSync(path.join(clips, `Ana clipe 2026-12-07 11.${two(i)}.00.mp4`), Buffer.alloc(4096, 1));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: room.base, desktop: {}, lastVersion: version, changelogSeen: version, captureDirs: { clip: clips, print: prints } }));
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ROOT], env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: room.base } });
  const errors = [];
  try {
    const watch = (page, name) => { page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`)); return page; };
    const enter = async (page, name) => { await page.waitForSelector('#login-form', { timeout: 20000 }); await page.fill('#nick', name); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])'); await page.locator('#consent-no').click({ timeout: 2500 }).catch(() => {}); return page; };
    const open = async (name, width, height) => {
      const ctx = await browser.newContext({ viewport: { width, height } }); ctx.setDefaultTimeout(10000);
      await ctx.addInitScript(fakeCapture); await ctx.addInitScript(() => localStorage.setItem('wss-sidebar-docked', '1'));
      const page = watch(await ctx.newPage(), name); await page.goto(room.base); return enter(page, name);
    };
    const ana = await enter(watch(await app.firstWindow(), 'ana'), 'Ana');
    const bia = await open('Bia', 1400, 860), caio = await open('Caio', 1280, 720);
    const seen = (where, name) => where.evaluate((n) => { const at = (sel) => { const el = [...document.querySelectorAll(sel)].find((o) => o.dataset.name === n && !o.hidden); const m = el && /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(el.style.transform); return m && [Number(m[1]), Number(m[2])]; }; return { mouse: at('.here-mouse'), dot: at('.here-dot') }; }, name);
    const none = async (where, name) => { const s = await seen(where, name); return !s.mouse && !s.dot; };
    const settled = async (where, name, what = 'mouse') => { let before = null; return until(async () => { const v = (await seen(where, name))[what]; const ok = v && before && Math.hypot(v[0] - before[0], v[1] - before[1]) < 0.6; before = v; return ok ? v : null; }); };
    const move = async (page, x, y) => { await page.mouse.move(x - 6, y - 3); await sleep(80); await page.mouse.move(x, y); };
    const box = (where, sel, id) => where.evaluate(([s, i]) => { const el = [...document.querySelectorAll(s)].find((n) => !i || n.dataset.id === i); const r = el.getBoundingClientRect(); return { id: el.dataset.id, x: r.left, y: r.top, w: r.width, h: r.height }; }, [sel, id]);
    const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/janela-${n}.png` }); };
    const near = (m, b, fx, fy, tol = 5) => Boolean(m && Math.hypot(m[0] - (b.x + b.w * fx), m[1] - (b.y + b.h * fy)) < tol);

    // ---------- na sala, entre o app e o navegador; a Galeria do app, escondida, não conta ----------
    await until(() => app.windows().some((w) => /\/gallery\.html/.test(w.url())), 12000); await sleep(1500);
    const ports = await ana.evaluate(() => window.wssHere.state().ports);
    check(!ports.some((p) => p.kind === 'galeria' && p.views.length), `a Galeria pronta e escondida não conta como aberta (${JSON.stringify(ports.map((p) => [p.kind, p.views]))})`);
    let b = await box(bia, '#btn-gallery'); await move(bia, b.x + b.w / 2, b.y + b.h / 2);
    check(await until(async () => near(await settled(ana, 'Bia'), await box(ana, '#btn-gallery'), 0.5, 0.5)), 'o app vê o mouse de quem está no navegador');
    let a = await box(ana, '#btn-gallery'); await move(ana, a.x + a.w / 2, a.y + a.h / 2);
    check(await until(async () => near(await settled(bia, 'Ana'), b, 0.5, 0.5)), 'e o navegador vê o de quem está no app');

    // ---------- Configurações do app ----------
    const panel = watch(await appSettings(app, ana, 'voice'), 'configurações');
    check(await until(() => none(bia, 'Ana')), 'a Ana abriu as Configurações do app: some da sala');
    check(await until(() => none(ana, 'Bia')), 'e a sala embaixo para de mostrar os outros');
    const setB = await webSettings(bia, 'voice'); await sleep(300);
    a = await box(panel, '#tab-watch'); await move(panel, a.x + a.w / 2, a.y + a.h / 2);
    check(await until(async () => near(await settled(setB, 'Ana'), await box(setB, '#tab-watch'), 0.5, 0.5)), 'com a Bia nas dela, aparece na mesma aba da lista');
    const frame = await bia.evaluate(() => { const r = document.querySelector('.settings-layer iframe').getBoundingClientRect(); return { x: r.left, y: r.top }; });
    b = await box(setB, '#tab-clips'); await move(bia, frame.x + b.x + b.w / 2, frame.y + b.y + b.h / 2);
    check(await until(async () => near(await settled(panel, 'Bia'), await box(panel, '#tab-clips'), 0.5, 0.5)), 'e a Ana vê o da Bia nas Configurações do app');
    await shot(panel, 'config-app');
    await closeWebSettings(bia); await panel.evaluate(() => window.desktopSettings.close()).catch(() => {});
    await move(ana, 500, 200); check(await until(async () => !(await none(bia, 'Ana'))), 'fecharam: de volta à sala');

    // ---------- Galeria: a da Ana, no app e em dois navegadores ----------
    const gallery = async (page) => {
      const [win] = await Promise.all([page.waitForEvent('popup'), page.locator('.user', { hasText: 'Ana' }).locator('.user-gallery-btn').click()]);
      watch(win, 'galeria'); await win.waitForSelector('.gallery-item', { timeout: 15000 }); return win;
    };
    await bia.waitForSelector('.user-gallery-btn', { timeout: 15000 });
    const gb = await gallery(bia), gc = await gallery(caio); await gb.setViewportSize({ width: 1300, height: 820 }); await gc.setViewportSize({ width: 860, height: 560 });
    await move(gc, 400, 20); check(await until(() => none(bia, 'Caio')), 'com o mouse na Galeria, some da sala');
    b = await box(gb, '.gallery-tabs [data-kind=print]'); await move(gb, b.x + b.w / 2, b.y + b.h / 2);
    check(await until(async () => near(await settled(gc, 'Bia'), await box(gc, '.gallery-tabs [data-kind=print]'), 0.5, 0.5)), 'nas abas da mesma galeria, os dois se veem');
    await gb.click('.gallery-tabs [data-kind=print]'); await gb.waitForFunction(() => document.querySelectorAll('.gallery-item').length === 36);
    b = await box(gb, '.gallery-item'); await move(gb, b.x + b.w * 0.4, b.y + b.h * 0.5);
    check(await until(() => none(gc, 'Bia')), 'um nos prints e o outro nos clipes: não se veem no conteúdo');
    await gc.click('.gallery-tabs [data-kind=print]'); await gc.waitForFunction(() => document.querySelectorAll('.gallery-item').length === 36);
    check(await until(async () => near(await settled(gc, 'Bia'), await box(gc, '.gallery-item', b.id), 0.4, 0.5)), 'os dois nos prints: no mesmo print');
    // A Bia rola a dela e fica no meio da tela; na do Caio, o mesmo print está em outra altura.
    const target = await gb.evaluate(() => { const el = [...document.querySelectorAll('.gallery-item')][20]; el.scrollIntoView({ block: 'center' }); return el.dataset.id; }); await sleep(300);
    b = await box(gb, '.gallery-item', target); await move(gb, b.x + b.w * 0.7, b.y + b.h * 0.3);
    check(Boolean(await settled(gc, 'Bia', 'dot')) && !(await seen(gc, 'Bia')).mouse, 'o print está mais para baixo na do Caio: só o pontinho'); await shot(gc, 'galeria-pontinho');
    await gc.evaluate((id) => [...document.querySelectorAll('.gallery-item')].find((n) => n.dataset.id === id).scrollIntoView({ block: 'start' }), target); await sleep(300);
    const c = await box(gc, '.gallery-item', target), m = await settled(gc, 'Bia');
    check(near(m, c, 0.7, 0.3), `rolou até lá: no mesmo ponto do mesmo print, em outra altura da janela (${Math.round(b.y)} e ${Math.round(c.y)})`); await shot(gc, 'galeria');
    // O item aberto é outro lugar.
    const openPrint = async (page) => { await page.locator(`.gallery-item[data-id="${target}"]`).click(); await page.waitForSelector('.image-view[open] .iv-img[style*=width]'); await sleep(500); };
    await openPrint(gb); b = await box(gb, '.image-view .iv-img'); await move(gb, b.x + b.w * 0.3, b.y + b.h * 0.6);
    check(await until(() => none(gc, 'Bia')), 'a Bia abriu o print: quem ficou na lista não vê');
    await openPrint(gc); check(await until(async () => near(await settled(gc, 'Bia'), await box(gc, '.image-view .iv-img'), 0.3, 0.6)), 'com o mesmo print aberto, no mesmo ponto da imagem'); await shot(gc, 'print');
    await gc.keyboard.press('ArrowRight'); check(await until(() => none(gc, 'Bia')), 'e passou para o próximo print: some');
    await gb.keyboard.press('Escape'); await gc.keyboard.press('Escape'); await sleep(500);
    // A Ana na galeria dela, no app: a mesma galeria.
    await gb.keyboard.press('Escape'); await sleep(400);
    await ana.click('#btn-gallery'); const ga = await until(() => app.windows().find((w) => /\/gallery\.html/.test(w.url()))); watch(ga, 'galeria da ana');
    await ga.waitForSelector('.gallery-item', { timeout: 15000 }); await sleep(500);
    b = await box(gb, '.gallery-tabs [data-kind=clip]'); await move(gb, b.x + b.w / 2, b.y + b.h / 2);
    check(await until(async () => near(await settled(ga, 'Bia'), await box(ga, '.gallery-tabs [data-kind=clip]'), 0.5, 0.5)), 'a dona, na própria galeria do app, vê quem está nela');
    await ga.click('.gallery-tabs [data-kind=print]'); await ga.waitForFunction(() => document.querySelectorAll('.gallery-item').length === 36); await gb.evaluate(() => { document.querySelector('.gallery-item').scrollIntoView({ block: 'center' }); }); await sleep(300);
    b = await box(gb, '.gallery-item'); await move(gb, b.x + b.w * 0.5, b.y + b.h * 0.5); await ga.evaluate((id) => [...document.querySelectorAll('.gallery-item')].find((n) => n.dataset.id === id)?.scrollIntoView({ block: 'center' }), b.id); await sleep(300);
    check(await until(async () => near(await settled(ga, 'Bia'), await box(ga, '.gallery-item', b.id), 0.5, 0.5)), 'e nos prints, no mesmo print'); await shot(ga, 'galeria-app');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => /\/gallery\.html/.test(w.webContents.getURL())).close());
    check(await until(async () => !(await ana.evaluate(() => window.wssHere.state().ports)).some((p) => p.kind === 'galeria' && p.views.length)), 'fechou a Galeria do app: deixa de contar');
    await gb.close(); await gc.close();
    await move(bia, 600, 300); check(await until(async () => !(await none(caio, 'Bia'))), 'fecharam as galerias: de volta à sala');

    // ---------- Cenas ----------
    const editor = async (page, click) => { const [win] = await Promise.all([page.waitForEvent('popup'), click()]); watch(win, 'cenas'); await win.waitForSelector('.sce-win .sce-layers'); return win; };
    await bia.click('#btn-share'); await bia.waitForSelector('.tile-self');
    const eb = await editor(bia, () => shareMenu(bia, 'Cena')); await eb.setViewportSize({ width: 1360, height: 840 });
    await eb.locator('.sce-head .sce-btn-soft', { hasText: 'Moderadores' }).click(); await eb.locator('.sce-person', { hasText: 'Caio' }).locator('button', { hasText: 'Pôr' }).click(); await sleep(400); await eb.locator('.sce-mods .sce-x').click();
    const tile = caio.locator('.tile', { hasText: 'Bia' }).first(); await tile.waitFor();
    const ec = await editor(caio, async () => { for (let i = 0; i < 20; i += 1) { await tile.hover(); await tile.locator('.more-btn').click(); const item = caio.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: 'Editar a cena' }); if (await item.count()) { await item.click(); return; } await caio.keyboard.press('Escape'); await sleep(250); } });
    await ec.setViewportSize({ width: 1020, height: 640 }); await sleep(500);
    b = await box(eb, '.sce-stage'); await move(eb, b.x + b.w * 0.25, b.y + b.h * 0.75);
    check(await until(async () => near(await settled(ec, 'Bia'), await box(ec, '.sce-stage'), 0.25, 0.75)), 'no quadro da cena, no mesmo ponto do quadro com a janela menor'); await shot(ec, 'cena');
    await move(eb, b.x - 30, b.y + b.h * 0.5); const s = await box(ec, '.sce-stage'), out = await settled(ec, 'Bia');
    check(out && out[0] < s.x && Math.abs(out[1] - (s.y + s.h / 2)) < 5, 'e na margem em volta dele também');
    await eb.click('.sce-left [aria-label="Nova cena"]');
    await until(() => eb.evaluate(() => document.querySelectorAll('.sce-scene').length === 2)); const scenes = await eb.evaluate(() => [...document.querySelectorAll('.sce-scene')].map((n) => n.classList.contains('active')));
    check(scenes.length === 2, `a Bia fez outra cena (${scenes})`);
    b = await box(eb, '.sce-stage'); await move(eb, b.x + b.w * 0.5, b.y + b.h * 0.5);
    const curB = await eb.evaluate(() => document.querySelector('.sce-scene.active').dataset.id), curC = await ec.evaluate(() => document.querySelector('.sce-scene.active').dataset.id);
    check(curB !== curC && await until(() => none(ec, 'Bia')), 'cada um numa cena: não se veem no quadro');
    const row = await box(eb, '.sce-scene', curC); await move(eb, row.x + row.w * 0.5, row.y + row.h * 0.5);
    check(await until(async () => near(await settled(ec, 'Bia'), await box(ec, '.sce-scene', curC), 0.5, 0.5)), 'mas na lista de cenas, sim');
    await ec.locator(`.sce-scene[data-id="${curB}"]`).click(); b = await box(eb, '.sce-stage'); await move(eb, b.x + b.w * 0.6, b.y + b.h * 0.4);
    check(await until(async () => near(await settled(ec, 'Bia'), await box(ec, '.sce-stage'), 0.6, 0.4)), 'o Caio foi para a mesma cena: aparece');
    await eb.close(); check(await until(() => none(ec, 'Bia')), 'a Bia fechou as Cenas: some');
    check(!errors.length, `sem erros nas páginas ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await app.close().catch(() => {}); await browser.close(); await room.close();
  for (const dir of [userData, clips, prints]) fs.rmSync(dir, { recursive: true, force: true });
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

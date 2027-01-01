// As marcações por cima do YouTube juntos: o mouse dos outros (sem clicar), o ping, o desenho e as
// reações, no mesmo ponto da imagem em quadros de formatos diferentes; e o clique, que continua do
// player. Também no toque (segurar aponta) e em tela cheia. Servidor próprio, com um oEmbed de mentira.
//   SHOTS=/pasta guarda as fotos.
const { chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createRoomServer } = require('../helpers/room-server.cjs');
const FAKE = fs.readFileSync(path.join(__dirname, 'youtube-fake.html'), 'utf8');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(60); } return v; };
const RATIO = 4 / 3; // o vídeo é 4:3: o quadro sobra dos lados ou em cima

(async () => {
  const stub = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wss-ytm-')), 'oembed.cjs');
  fs.writeFileSync(stub, "const real = globalThis.fetch; globalThis.fetch = (url, o) => (String(url).startsWith('https://www.youtube.com/oembed') ? Promise.resolve(new Response(JSON.stringify({ title: 'Um vídeo 4:3', width: 200, height: 150 }))) : real(url, o));");
  const room = await createRoomServer({ env: { NODE_OPTIONS: `--require ${stub}` } });
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const open = async (name, viewport, extra = {}) => {
    const ctx = await browser.newContext({ viewport, ...extra });
    await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
    await ctx.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(room.base);
    await page.fill('#nick', name); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    return page;
  };
  const ana = await open('Ana', { width: 1600, height: 900 });
  const bia = await open('Bia', { width: 760, height: 1100 }); // o quadro dela tem outro formato
  await ana.click('#btn-share-more');
  await ana.locator('.img-menu-item', { hasText: 'Assistir YouTube' }).click();
  await ana.fill('.tile-yt .yt-empty input', 'https://youtu.be/abcdefghijk'); await ana.press('.tile-yt .yt-empty input', 'Enter');
  for (const page of [ana, bia]) {
    await page.waitForFunction(() => document.querySelector('.tile-yt .yt-title')?.textContent === 'Um vídeo 4:3', null, { timeout: 8000 });
    await page.evaluate(() => { if (document.getElementById('app').classList.contains('chat-shown')) document.getElementById('btn-chat-close').click(); });
  }
  await sleep(600);
  const playing = async () => (await Promise.all([ana, bia].map((page) => page.evaluate(() => !document.querySelector('.tile-yt').classList.contains('is-paused'))))).every(Boolean);

  // A imagem dentro do quadro (4:3, no meio), e um ponto dela em px da janela.
  const image = (page) => page.evaluate((ratio) => {
    const r = document.querySelector('.tile-yt .yt-frame').getBoundingClientRect(), h = Math.min(r.height, r.width / ratio), w = h * ratio;
    return { x: r.left + (r.width - w) / 2, y: r.top + (r.height - h) / 2, w, h, frame: [Math.round(r.width), Math.round(r.height)] };
  }, RATIO);
  const at = async (page, x, y) => { const i = await image(page); return [i.x + i.w * x, i.y + i.h * y]; };
  // Onde um elemento da camada caiu, de 0 a 1 da imagem.
  const where = async (page, sel) => {
    const i = await image(page);
    const p = await page.evaluate((s) => { const n = [...document.querySelectorAll(`.tile-yt .tile-fx ${s}`)].at(-1); if (!n) return null; const r = n.getBoundingClientRect(); return [r.left, r.top]; }, sel);
    return p && [(p[0] - i.x) / i.w, (p[1] - i.y) / i.h].map((v) => Math.round(v * 1000) / 1000);
  };
  const near = (p, x, y, d = 0.012) => Boolean(p) && Math.abs(p[0] - x) < d && Math.abs(p[1] - y) < d;

  // O mouse: aparece só de passar por cima, no mesmo ponto da imagem.
  await bia.mouse.move(...await at(bia, 0.3, 0.6)); await bia.mouse.move(...await at(bia, 0.25, 0.75), { steps: 4 });
  const seen = await until(async () => { const p = await where(ana, '.peer-cursor'); return near(p, 0.25, 0.75) && p; });
  check(Boolean(seen), `o mouse da Bia aparece para a Ana no mesmo ponto da imagem, sem clicar (${seen || await where(ana, '.peer-cursor')}; quadros ${(await image(ana)).frame} e ${(await image(bia)).frame})`);
  const own = await bia.evaluate(() => { const m = document.querySelector('.tile-yt .tile-media'); return { on: m.classList.contains('mirror-cursor'), cursor: getComputedStyle(m.querySelector('.yt-shield')).cursor.slice(0, 9) }; });
  check(own.on && own.cursor === 'image-set', `e na tela dela o cursor vira o ponteiro dela (${JSON.stringify(own)})`);
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/yt-mouse.png` });

  // Ping: Alt + clique. O vídeo não pausa.
  await bia.keyboard.down('Alt');
  await bia.mouse.click(...await at(bia, 0.6, 0.4));
  const pinged = await until(async () => { const p = await where(ana, '.fx-ping, .tile-fx > [class*=wfx-ping]'); return near(p, 0.6, 0.4, 0.05) && p; });
  check(Boolean(pinged), `Alt + clique aponta (${pinged || await ana.evaluate(() => document.querySelector('.tile-yt .tile-fx').innerHTML.slice(0, 300))})`);
  // Desenho: Alt + arrastar, e fica enquanto o Alt está apertado.
  await bia.mouse.move(...await at(bia, 0.2, 0.2)); await bia.mouse.down();
  await bia.mouse.move(...await at(bia, 0.5, 0.3), { steps: 8 }); await bia.mouse.move(...await at(bia, 0.8, 0.2), { steps: 8 }); await bia.mouse.up();
  const drawn = await until(() => ana.evaluate(() => { const s = document.querySelector('.tile-yt .fx-draw'); if (!s) return null; const r = s.getBoundingClientRect(); return { box: [r.left, r.top, r.width, r.height].map(Math.round), d: s.querySelector('path').getAttribute('d') || '' }; }));
  const i = await image(ana);
  check(drawn && Math.abs(drawn.box[0] - i.x) < 2 && Math.abs(drawn.box[2] - i.w) < 2 && Math.abs(drawn.box[3] - i.h) < 2, `Alt + arrastar desenha, preso à imagem (${JSON.stringify(drawn?.box)})`);
  check(await bia.locator('.tile-yt .fx-draw').count() === 1, 'e aparece para quem desenha também');
  if (SHOTS) { await ana.screenshot({ path: `${SHOTS}/yt-desenho-ana.png` }); await bia.screenshot({ path: `${SHOTS}/yt-desenho-bia.png` }); }
  await sleep(500);
  check(await playing(), 'apontar e desenhar não pausam o vídeo');
  await bia.keyboard.up('Alt');
  check(await until(() => ana.evaluate(() => !document.querySelector('.tile-yt .fx-draw')), 6000), 'soltou o Alt: o desenho some');

  // O clique é do player: pausa para todos e não vira efeito.
  await bia.mouse.click(...await at(bia, 0.5, 0.5));
  check(await until(async () => !(await playing())), 'o clique pausa');
  check(await ana.evaluate(() => !document.querySelector('.tile-yt .wfx-click')) && await bia.evaluate(() => !document.querySelector('.tile-yt .wfx-click')), 'sem animação de clique');
  // Pausado também dá para marcar.
  await bia.keyboard.down('Alt'); await bia.mouse.click(...await at(bia, 0.4, 0.4)); await bia.keyboard.up('Alt'); await sleep(400);
  check(!(await playing()), 'com o vídeo pausado, apontar não faz ele voltar');
  await bia.mouse.click(...await at(bia, 0.5, 0.5));
  check(await until(playing), 'o clique retoma');

  // Reações.
  await bia.click('.tile-yt .react-btn');
  await bia.locator('.tile-yt .react-choice').first().click();
  check(await until(() => ana.evaluate(() => document.querySelector('.tile-yt .fx-reaction .fx-who')?.textContent === 'Bia')), 'a reação da Bia sobe por cima do vídeo');
  await bia.mouse.click(...await at(bia, 0.5, 0.97)); // fora da caixinha: fecha
  await until(async () => !(await playing())); await bia.keyboard.press('Space'); await until(playing);

  // O menu: esconder o meu ponteiro.
  const menuItem = (page) => page.locator('.img-menu-item', { hasText: 'Meu ponteiro nesta transmissão' });
  await bia.click('.tile-yt .more-btn'); await menuItem(bia).click();
  await bia.mouse.move(...await at(bia, 0.4, 0.4)); await bia.mouse.move(...await at(bia, 0.45, 0.45), { steps: 5 }); await sleep(500);
  check(await ana.locator('.tile-yt .peer-cursor').count() === 0, 'desligado no menu, a Ana não vê mais o ponteiro da Bia');
  await bia.click('.tile-yt .more-btn'); await menuItem(bia).click();
  await bia.mouse.move(...await at(bia, 0.5, 0.45), { steps: 5 });
  check(await until(async () => await ana.locator('.tile-yt .peer-cursor').count() === 1), 'ligado de novo, volta');
  // Saiu do vídeo: some na hora.
  await bia.mouse.move(380, 20, { steps: 3 });
  check(await until(async () => await ana.locator('.tile-yt .peer-cursor').count() === 0, 1500), 'saiu do vídeo: o ponteiro some');

  // Tela cheia.
  await ana.click('.tile-yt .full-btn'); await sleep(700);
  await bia.mouse.move(...await at(bia, 0.7, 0.3), { steps: 4 });
  const full = await until(async () => { const p = await where(ana, '.peer-cursor'); return near(p, 0.7, 0.3) && p; });
  check(Boolean(full), `em tela cheia, no mesmo ponto (${full})`);
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/yt-cheia.png` });
  await ana.keyboard.press('Escape'); await ana.evaluate(() => document.exitFullscreen?.().catch(() => {}));

  await until(() => ana.evaluate(() => !document.fullscreenElement));
  // A tela cheia da Bia é em pé: a imagem 4:3 fica no meio, com faixas em cima e embaixo.
  await bia.locator('.tile-yt .full-btn').click(); await sleep(700);
  await ana.mouse.move(...await at(ana, 0.4, 0.5)); await ana.mouse.move(...await at(ana, 0.5, 0.08), { steps: 4 });
  const tall = await until(async () => { const p = await where(bia, '.peer-cursor'); return near(p, 0.5, 0.08) && p; });
  check(Boolean(tall), `num quadro em pé também (${tall || await where(bia, '.peer-cursor')}; quadro ${(await image(bia)).frame})`);
  await bia.evaluate(() => document.exitFullscreen?.().catch(() => {})); await until(() => bia.evaluate(() => !document.fullscreenElement));

  // No toque: segurar aponta; não pausa nem abre o menu.
  const caio = await open('Caio', { width: 900, height: 600 }, { hasTouch: true, isMobile: true });
  await caio.waitForFunction(() => document.querySelector('.tile-yt .yt-title')?.textContent);
  await caio.evaluate(() => { if (document.getElementById('app').classList.contains('chat-shown')) document.getElementById('btn-chat-close').click(); }); await sleep(500);
  const cdp = await caio.context().newCDPSession(caio), [tx, ty] = await at(caio, 0.3, 0.3);
  await ana.evaluate(() => { for (const n of document.querySelectorAll('.tile-yt .tile-fx > *')) n.remove(); });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: tx, y: ty }] }); await sleep(700);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const touched = await until(async () => { const p = await where(ana, '.fx-ping, .tile-fx > [class*=wfx-ping]'); return near(p, 0.3, 0.3, 0.05) && p; });
  await sleep(500);
  check(Boolean(touched) && await playing() && await caio.locator('.img-menu-item').count() === 0, `no toque, segurar aponta, sem pausar (${touched})`);

  // Encerrou: nada fica para trás.
  await ana.click('#btn-share-more'); await ana.locator('.img-menu-item', { hasText: 'Encerrar o YouTube' }).click();
  check(await until(async () => await bia.locator('.tile-yt').count() === 0), 'encerrado');
  await bia.mouse.move(300, 500, { steps: 4 });
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

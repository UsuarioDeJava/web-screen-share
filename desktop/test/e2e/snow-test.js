// A neve do Natal: cai atrás da sala (não cobre transmissão nem texto), acumula no topo dos quadros,
// das imagens, das fotos e do campo do chat, e reage ao mouse. Empurrar faz um monte; segurar pega
// uma bola, que cresce rolando; três empilhadas viram um boneco. Rolar a conversa e abrir os anexos
// joga a neve para cima. A hora é de mentira. Servidor próprio, player falso.
const fs = require('fs');
const path = require('path');
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const FAKE = fs.readFileSync(path.join(__dirname, 'youtube-fake.html'), 'utf8');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 } });
    await ctx.route('**/api/time', (route) => route.fulfill({ json: { now: Date.UTC(2026, 11, 24, 15) } }));
    await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
    await ctx.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript(() => { localStorage.setItem('wss-chat', '1'); localStorage.setItem('wss-sidebar-docked', '1'); });
    // Sem o elfo, que limparia a neve no meio das contas (ele tem o teste dele: snow-elf-test.js).
    await ctx.addInitScript(() => Object.defineProperty(window, 'WssSnowElf', { get: () => undefined, set() {} }));
    // Sem os personagens, a neve é só desta tela (a de todos tem o teste dela: fest-shared-test.js).
    await ctx.addInitScript(() => Object.defineProperty(window, 'WssFestPeople', { get: () => undefined, set() {} }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(room.base);
    await page.fill('#nick', 'Ana'); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});
    await page.waitForSelector('canvas.festive-fx');
    const shot = async (name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/neve-${name}.png` }); };
    const ahead = (seconds) => page.evaluate((s) => { const snow = window.WssFestiveRoom.snow(); for (let i = 0; i < s * 40; i += 1) snow.step(1 / 40); }, seconds);
    const state = () => page.evaluate(() => { const { floor, ...rest } = window.WssFestiveRoom.snow().state(); return { ...rest, highest: Number.isFinite(rest.highest) ? rest.highest : null, floor: floor.reduce((a, v) => a + v, 0) / floor.length, top: Math.max(...floor) }; });
    const slide = async (x0, y0, x1, y1, step = 7) => { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / step); for (let i = 0; i <= n; i += 1) { await page.mouse.move(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n); await page.waitForTimeout(7); } };

    check(await page.evaluate(() => { const c = document.querySelector('canvas.festive-fx'), s = getComputedStyle(c); return Number(s.zIndex) < 0 && s.pointerEvents === 'none'; }), 'a neve fica atrás da sala, sem pegar cliques');

    // O chat no meio da sala, com imagens.
    const art = await (await browser.newContext({ viewport: { width: 420, height: 230 } })).newPage();
    const picture = async (color) => { await art.setContent(`<body style="margin:0;height:100vh;background:linear-gradient(120deg,${color},#101426)">`); return { name: 'foto.png', mimeType: 'image/png', buffer: await art.screenshot() }; };
    for (const color of ['#c2410c', '#0f766e', '#7c3aed', '#1d4ed8']) {
      await page.fill('#chat-input', 'olha essa');
      await page.setInputFiles('#chat-image-file', await picture(color));
      await page.waitForSelector('.chat-tray-item');
      await page.press('#chat-input', 'Enter');
      await page.waitForSelector('#chat-tray', { state: 'hidden' });
    }
    await page.waitForFunction(() => document.querySelectorAll('.chat-image.is-loaded').length === 4, null, { timeout: 8000 }).catch(() => {});
    await page.mouse.move(700, 100);
    await ahead(70);
    let now = await state();
    const of = (s, name) => s.shelves.filter((x) => x.name === name);
    check(of(now, 'chat-image').length >= 2 && of(now, 'chat-image').every((s) => s.avg > 4), `acumula em cima das imagens (${of(now, 'chat-image').map((s) => s.avg.toFixed(1))})`);
    check(of(now, 'chat-field')[0]?.avg > 9, `e do campo de digitar (${of(now, 'chat-field')[0]?.avg.toFixed(1)})`);
    await shot('chat');

    // Nas laterais do chat, fora da conversa, a neve do chão também responde ao mouse.
    const floorAt = (x) => page.evaluate((v) => window.WssFestiveRoom.snow().depthAt(v), x);
    const box = await page.locator('#chat-form').boundingBox(), sides = [];
    for (const x of [Math.round((248 + box.x) / 2), Math.round((box.x + box.width + 1400) / 2)]) {
      await page.mouse.move(x - 20, 700); const h0 = await floorAt(x); await slide(x - 24, 852, x + 24, 852); sides.push([h0, await floorAt(x)]);
    }
    check(sides.every(([a, b]) => a > 5 && b < a * 0.5), `dos dois lados do chat, o mouse mexe na neve do chão (${sides.map((s) => s.map((v) => v.toFixed(1)).join(' → ')).join(', ')})`);

    // Rolar a conversa joga a neve para cima, nos dois sentidos.
    await page.mouse.move(900, 400);
    for (const [dy, label] of [[-260, 'para cima'], [260, 'para baixo']]) {
      await page.waitForTimeout(1500); await ahead(20);
      const before = (await state()).chunks;
      await page.mouse.wheel(0, dy);
      const flew = await page.waitForFunction(() => window.WssFestiveRoom.snow().state().chunks > 25, null, { timeout: 2500 }).then(() => true, () => false);
      await page.waitForTimeout(90);
      await shot(`rolando-${dy < 0 ? 'cima' : 'baixo'}`);
      if (dy < 0) check((await state()).shelves.some((s) => s.round), 'as fotos de perfil também seguram neve');
      check(flew, `rolar ${label} joga a neve das imagens no ar (${before} → ${(await state()).chunks} torrões)`);
    }
    const flying = Date.now();
    const fell = await page.waitForFunction(() => window.WssFestiveRoom.snow().state().chunks < 25, null, { timeout: 3000 }).then(() => true, () => false);
    check(fell, `e ela cai de novo (${Date.now() - flying} ms)`);

    // No campo também dá para pegar neve e montar um boneco.
    await ahead(40);
    const fieldTop = (await state()).shelves.find((s) => s.name === 'chat-field').y;
    const ballOn = async (from, to, x, y) => { await page.mouse.move(from, fieldTop - 12); await page.mouse.down(); await slide(from, fieldTop - 8, to, fieldTop - 8); const b = (await state()).balls.at(-1); if (b) { await slide(b.x, b.y, b.x, y - 60, 14); await slide(b.x, y - 60, x, y, 14); } await page.waitForTimeout(200); await page.mouse.up(); await page.waitForTimeout(600); return (await state()).balls.at(-1); };
    const low = await ballOn(1080, 900, 1000, fieldTop - 60);
    const high = await ballOn(620, 632, (low?.x || 1000) + 3, (low?.y || 700) - 70);
    check(low?.resting && low.y < fieldTop && high?.up && high.dressed, `com o chat no meio, um boneco em cima do campo (${Math.round(low?.r)}, ${Math.round(high?.r)} px)`);
    await page.waitForTimeout(400); await shot('boneco-campo');

    // Anexar: o campo sobe e joga a neve.
    await ahead(30);
    const field = async () => (await state()).shelves.find((s) => s.name === 'chat-field');
    const f0 = await field();
    await page.setInputFiles('#chat-image-file', await picture('#be123c'));
    let peak = f0.y, thrown = 0;
    for (let i = 0; i < 40; i += 1) { const s = await state(); thrown = Math.max(thrown, s.chunks); if (s.highest !== null) peak = Math.min(peak, s.highest); if (i === 11) await shot('anexo'); await page.waitForTimeout(25); }
    const f1 = await field();
    const jumped = (await state()).balls[0];
    check(jumped && jumped.y < f1.y, 'e o boneco sobe junto com o campo');
    check(f1.y < f0.y - 50 && thrown > 25 && peak < f1.y - 25, `anexar uma imagem sobe o campo e joga a neve para cima (campo ${Math.round(f0.y)} → ${Math.round(f1.y)}, torrões ${thrown}, até ${Math.round(peak)})`);
    await page.click('.chat-tray-remove');
    await page.waitForSelector('#chat-tray', { state: 'hidden' });
    check(await page.evaluate(() => document.querySelectorAll('.chat-image').length) === 4, 'e o chat segue funcionando');

    await page.evaluate(() => { const snow = window.WssFestiveRoom.snow(); snow.stop(); snow.start(); });

    // Com um YouTube no ar, os montes e o boneco no chão da sala.
    await page.fill('#chat-input', 'https://youtu.be/aaaaaaaaaa1'); await page.press('#chat-input', 'Enter');
    await page.waitForTimeout(600); await page.locator('a[data-yt]').last().hover(); await page.locator('.link-pop-item').first().click();
    await page.waitForSelector('.tile-yt iframe'); await page.waitForTimeout(500);
    await page.mouse.move(1100, 100);
    await ahead(100);
    now = await state();
    check(of(now, 'tile').length === 1 && of(now, 'tile')[0].avg > 5 && now.floor > 22, `no topo do quadro e no chão (${of(now, 'tile')[0]?.avg.toFixed(1)}, ${now.floor.toFixed(1)})`);
    const at = (x) => page.evaluate((v) => window.WssFestiveRoom.snow().depthAt(v), x);
    await slide(330, 838, 620, 838);
    await page.mouse.move(640, 770); await page.waitForTimeout(350);
    const heap = await at(645), path0 = await at(430);
    check(heap > path0 + 25, `empurrar com o mouse faz um monte (${Math.round(path0)} no caminho, ${Math.round(heap)} no fim)`);
    await shot('monte');

    // Empurrando sem parar, o monte anda para onde a mão vai e não vira uma torre.
    let tallest = 0;
    for (let k = 0; k < 5; k += 1) { for (const [a, b] of [[320, 560], [860, 600]]) { await page.mouse.move(a, 700); await slide(a, 838, b, 838, 9); tallest = Math.max(tallest, (await state()).top); await page.mouse.move(b, 700); } }
    check(tallest > 60 && tallest < 155, `empurrar sem parar não faz uma torre (${Math.round(tallest)} px)`);
    const peakAt = () => page.evaluate(() => { const f = window.WssFestiveRoom.snow().state().floor; return f.indexOf(Math.max(...f)) * 3; });
    await page.mouse.move(480, 700); await ahead(2); await slide(480, 838, 760, 838, 9); await page.mouse.move(760, 700); const walked = await peakAt();
    check(walked > 740, `o monte anda junto com a mão (pico em ${walked})`);
    // Empurrando a tela inteira, o monte fica perto da mão, sem topo cortado nem uma mesa reta lá longe.
    const profile = () => page.evaluate(() => { const f = window.WssFestiveRoom.snow().state().floor, top = Math.max(...f); let run = 0, flat = 0; for (let i = 1; i < f.length; i += 1) { run = f[i] > 45 && Math.abs(f[i] - f[i - 1]) < 0.12 ? run + 3 : 0; flat = Math.max(flat, run); } return { top, at: f.indexOf(top) * 3, flat, far: Math.max(...f.slice(330)), was: 0 }; });
    await page.evaluate(() => { const snow = window.WssFestiveRoom.snow(); snow.stop(); snow.start(); }); await page.mouse.move(700, 100); await ahead(100);
    const before = await profile(); await page.mouse.move(20, 640); await slide(20, 842, 720, 842, 9); const hill = await profile();
    check(hill.at > 690 && hill.at < 860 && hill.top > 70 && hill.top < 140, `o monte se forma perto da mão (${Math.round(hill.top)} px em ${hill.at}, mão em 720)`);
    check(hill.flat < 30, `sem corte reto no topo nem no meio (${hill.flat} px)`);
    check(hill.far < before.far + 14, `e a neve lá longe fica como estava (${before.far.toFixed(0)} → ${hill.far.toFixed(0)} px)`);
    for (let k = 0; k < 3; k += 1) { await page.mouse.move(1380, 640); await slide(1380, 846, 760, 846, 9); await page.mouse.move(20, 640); await slide(20, 846, 720, 846, 9); }
    const again = await profile(); check(again.flat < 30 && again.top < 160, `nem depois de juntar a neve toda (${Math.round(again.top)} px, ${again.flat} px retos)`);
    await page.evaluate(() => { const snow = window.WssFestiveRoom.snow(); snow.stop(); snow.start(); }); await page.mouse.move(1100, 100); await ahead(100);

    // Pega, rola e empilha três.
    const make = async (x0, x1, laps) => { await page.mouse.move(x0, 860 - await at(x0) + 6); await page.mouse.down(); for (let k = 0; k < laps; k += 1) { await slide(x0, 836, x1, 836); await slide(x1, 836, x0, 836); } };
    const letGo = async (x, y) => { const b = (await state()).balls.at(-1); await slide(b.x, b.y, x, y, 16); await page.waitForTimeout(250); await page.mouse.up(); await page.waitForTimeout(700); };
    await page.mouse.move(800, 860 - await at(800) + 5); await page.waitForTimeout(60);
    check(await page.evaluate(() => document.documentElement.classList.contains('snow-grab')), 'em cima da neve, o mouse vira a mão');
    await make(800, 1040, 1);
    const rolled = (await state()).balls[0];
    check((await state()).holding && rolled.r > 30, `segurar pega neve, e ela cresce rolando (${Math.round(rolled.r)} px)`);
    await letGo(1150, 790);
    const first = (await state()).balls[0];
    check(first.resting && first.y > 780, 'solta, ela para no chão');
    await ahead(70);
    await make(660, 860, 1); await letGo(first.x + 4, first.y - first.r - 40);
    const second = (await state()).balls.at(-1);
    check(second.up && second.y < first.y - first.r * 0.6, 'solta em cima de outra, gruda');
    await ahead(60);
    await make(500, 512, 1); await letGo(second.x - 3, second.y - second.r - 36);
    now = await state();
    check(now.balls.length === 3 && now.balls[2].up && now.balls[2].y < second.y && now.balls[2].dressed, `três empilhadas viram um boneco (${now.balls.map((b) => Math.round(b.r)).join(', ')} px)`);
    await page.waitForTimeout(500); await shot('boneco');
    // Pegando pela de baixo, o boneco vem inteiro.
    const base = now.balls[0];
    await page.mouse.move(base.x, base.y + 10); await page.mouse.down(); await slide(base.x, base.y + 10, base.x - 120, base.y - 10); await page.waitForTimeout(200);
    const moved = (await state()).balls;
    check(moved.every((b, i) => Math.abs(b.x - (now.balls[i].x - 120)) < 25), 'pegando pela de baixo, ele vem inteiro');
    await page.mouse.up(); await page.waitForTimeout(500);

    // A sala continua igual: o clique num botão é do botão.
    await page.locator('.tile-yt [data-icon^=volume]').first().click();
    check(await page.locator('.tile-yt [data-icon=volumeX]').count() === 1 && !(await state()).holding, 'os botões continuam funcionando');
    const cost = await page.evaluate(() => { const snow = window.WssFestiveRoom.snow(), t = performance.now(); for (let i = 0; i < 400; i += 1) snow.step(1 / 40); return (performance.now() - t) / 400; });
    check(cost < 2, `leve: ${cost.toFixed(2)} ms por passo`);
    check(!errors.length, `sem erros (${errors.join('; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

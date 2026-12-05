// Ponteiro e marcações (Configurações › Perfil): as abas (Setinha, Efeitos, Clique, Ping,
// Pincel) com a aba lembrada, os pacotes que rolam de lado, os quadradinhos, o seletor de
// tamanho e as bolinhas de contorno chegando na sala. Na aba Ping: os estilos, o emoji, o som e
// a imagem própria no editor de imagem na aba Posição (arrastar, girar pelo botão, tamanho,
// Direita, animação, sem anel), o lugar chegando na sala, Editar abrindo com o lugar salvo (só o
// lugar muda, sem mandar a imagem de novo) e a sala desenhando a imagem no lugar escolhido.
const { chromium } = require('./playwright.cjs');
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const art = await (await browser.newContext({ viewport: { width: 400, height: 400 } })).newPage();
  await art.setContent(`<body style="margin:0;background:transparent"><svg id="s" width="96" height="64" viewBox="0 0 96 64"><path d="M8 32h60" stroke="#ffcf3d" stroke-width="14" stroke-linecap="round"/><path d="M58 12l30 20-30 20z" fill="#ff5a3d" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg></body>`);
  const arrow = await art.locator('#s').screenshot({ omitBackground: true });
  const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 })).newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', 'Ping' + Date.now() % 1000); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.keyboard.press('Control+Comma');
  const frame = page.frameLocator('.settings-layer iframe');
  await frame.locator('#fx-editor .wfx-ed-tabs').waitFor(); await sleep(500);
  const tab = (id) => frame.locator(`.wfx-ed-tab[data-tab="${id}"]`);
  const panel = (id) => frame.locator(`.wfx-ed-panel[data-panel="${id}"]`);
  // As abas: a primeira é a Setinha; só a aba escolhida aparece.
  check(JSON.stringify(await frame.locator('.wfx-ed-tab').allTextContents()) === '["Setinha","Efeitos","Clique","Ping","Pincel"]', 'as cinco abas');
  check(await tab('pointer').getAttribute('aria-selected') === 'true' && await panel('pointer').isVisible() && !(await panel('effects').isVisible()), 'começa na Setinha');
  check(await panel('pointer').locator('.wfx-ed-tile').count() >= 15, 'Setinha: os modelos em quadradinhos');
  // Tamanho e contorno: o seletor e as bolinhas (o nome no balão, sem texto).
  await panel('pointer').locator('.wfx-ed-segbtn', { hasText: 'Grande' }).click();
  await panel('pointer').locator('.wfx-ed-swatch[data-value="b15cff"]').click();
  await sleep(500);
  let style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style.size === 'l' && style.outline === 'b15cff', `tamanho e contorno chegam na sala (${style.size}, ${style.outline})`);
  check(await panel('pointer').locator('.wfx-ed-swatch[data-value="b15cff"]').getAttribute('aria-label') === 'Roxo', 'a bolinha tem o nome da cor');
  check(await panel('pointer').locator('.wfx-ed-swatch.active').count() === 1, 'uma bolinha marcada');
  // Os pacotes: rolam para o lado pela seta.
  const packs = frame.locator('.wfx-ed-packs');
  check(await frame.locator('.wfx-ed-scroll-next').isVisible() && !(await frame.locator('.wfx-ed-scroll-prev').isVisible()), 'pacotes: a seta da direita');
  await frame.locator('.wfx-ed-scroll-next').click();
  await sleep(700);
  check(await packs.evaluate((n) => n.scrollLeft) > 50 && await frame.locator('.wfx-ed-scroll-prev').isVisible(), 'a seta rola os pacotes e aparece a da esquerda');
  await frame.locator('.wfx-ed-pack[data-pack="cute"]').click();
  await sleep(500);
  style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style.skin === 'heart' && style.trail === 'hearts' && await frame.locator('.wfx-ed-pack[data-pack="cute"]').getAttribute('aria-pressed') === 'true', 'um pacote aplica tudo e fica marcado');
  // Efeitos, Clique e Pincel.
  await tab('effects').click();
  check(await panel('effects').isVisible() && !(await panel('pointer').isVisible()), 'trocar de aba');
  check(JSON.stringify(await panel('effects').locator('.wfx-ed-label').allTextContents()) === '["Efeito","Rastro","Reação à voz"]', 'Efeitos: efeito, rastro e reação à voz');
  await panel('effects').locator('.wfx-ed-tile[data-key="trail"][data-value="snow"]').click();
  await tab('click').click();
  await panel('click').locator('.wfx-ed-tile[data-key="click"][data-value="rays"]').click();
  await tab('brush').click();
  await panel('brush').locator('.wfx-ed-tile[data-key="brush"][data-value="glitter"]').click();
  await panel('brush').locator('.wfx-ed-segbtn', { hasText: 'Grossa' }).click();
  await sleep(500);
  style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style.trail === 'snow' && style.click === 'rays' && style.brush === 'glitter' && style.width === 'l', `as escolhas das abas chegam na sala (${style.trail}, ${style.click}, ${style.brush}, ${style.width})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fx-brush.png` });
  // Ping: estilos, emoji e som.
  await tab('ping').click();
  await sleep(400);
  check(await panel('ping').locator('.wfx-ed-tile[data-key="ping"]').count() === 8, 'Ping: os 8 estilos');
  await panel('ping').locator('.wfx-ed-tile[data-key="ping"][data-value="emoji"]').click();
  await sleep(300);
  check(await panel('ping').locator('.wfx-ed-emojis').isVisible(), 'emoji: aparece a escolha do emoji');
  await panel('ping').locator('.wfx-ed-emoji', { hasText: '🔥' }).click();
  await panel('ping').locator('.wfx-ed-tile[data-key="pingSound"][data-value="bell"]').click();
  await sleep(500);
  style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style.ping === 'emoji' && style.emoji === 'fire' && style.pingSound === 'bell', `ping, emoji e som chegam na sala (${style.ping}, ${style.emoji}, ${style.pingSound})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/fx-ping.png` });
  // A aba fica lembrada: abrir as Configurações de novo volta no Ping.
  await page.evaluate(() => window.WssSettings.close());
  await page.reload();
  await page.fill('#nick', 'Ping' + Date.now() % 1000); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.keyboard.press('Control+Comma');
  await frame.locator('#fx-editor .wfx-ed-tabs').waitFor(); await sleep(500);
  check(await tab('ping').getAttribute('aria-selected') === 'true', 'a aba escolhida fica lembrada');
  // Imagem própria: o seletor de arquivo e o editor na aba Posição.
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), frame.locator('.wfx-ed-tile[data-key="ping"][data-value="image"]').click()]);
  await chooser.setFiles({ name: 'seta.png', mimeType: 'image/png', buffer: arrow });
  await frame.locator('.wie-stage').waitFor();
  await sleep(600);
  check((await frame.locator('.wie-tab.active').textContent()) === 'Posição', 'imagem: o editor abre na aba Posição');
  check(JSON.stringify(await frame.locator('.wie-tab').allTextContents()) === '["Posição","Cortar","Ajustes"]', 'abas Posição, Cortar e Ajustes');
  const place = async () => (await frame.locator('.wie-stage').getAttribute('data-place')).split(' ').map(Number);
  check(JSON.stringify(await place()) === '[0,-34,44,0]', `começa em cima do ponto (${await place()})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pp-place-1.png` });
  // Arrastar a imagem para a direita e para baixo.
  const sb = await frame.locator('.wie-stage').boundingBox();
  const K = Math.max(0.4, Math.min(sb.width - 56, sb.height - 104) / 340);
  const ox = sb.x + sb.width / 2, oy = sb.y + 28 + (sb.height - 104) / 2;
  await page.mouse.move(ox, oy - 34 * K); await page.mouse.down();
  await page.mouse.move(ox + 60 * K, oy + 10 * K, { steps: 10 }); await page.mouse.up();
  const p1 = await place();
  check(Math.abs(p1[0] - 60) <= 2 && Math.abs(p1[1] - 10) <= 2, `arrastar muda o lugar (${p1})`);
  // Girar pelo botão de cima: 90° (gruda no reto).
  const cx = ox + p1[0] * K, cy = oy + p1[1] * K;
  const knobY = cy - (44 * (64 / 96)) * K / 2 - 28;
  await page.mouse.move(cx, knobY); await page.mouse.down();
  await page.mouse.move(cx + 80, cy, { steps: 12 }); await page.mouse.up();
  const p2 = await place();
  check(p2[3] === 90, `girar pelo botão (${p2[3]}°)`);
  // Tamanho pelo controle, animação e sem anel.
  // A rodinha em cima da barrinha: de um em um (para cima aumenta); rolando a página por
  // fora e passando por ela, a barrinha não muda.
  const sizeRange = frame.locator('.wie-panel:not([hidden]) .wie-slider .wie-range').first();
  const sizeBefore = Number(await sizeRange.inputValue());
  const rb = await sizeRange.boundingBox();
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await sleep(400);
  for (let i = 0; i < 3; i += 1) { await page.mouse.wheel(0, -100); await sleep(60); }
  await page.mouse.wheel(0, 100);
  await sleep(400);
  const sizeWheel = Number(await sizeRange.inputValue());
  check(sizeWheel === sizeBefore + 2, `rodinha: ajuste de um em um (${sizeBefore} → ${sizeWheel})`);
  check((await frame.locator('.wie-panel:not([hidden]) .wie-slider-val').first().textContent()) === `${sizeWheel} px`, 'o número ao lado acompanha');
  const side = await frame.locator('.wie-panels').boundingBox();
  await page.mouse.move(side.x + side.width / 2, side.y + side.height - 10);
  await page.mouse.wheel(0, 100);
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await page.mouse.wheel(0, 100);
  await sleep(300);
  check(Number(await sizeRange.inputValue()) === sizeWheel, 'rolando a página por cima dela, a barrinha não muda');
  await sizeRange.fill('72');
  await frame.locator('.wie-chip[data-anim="spin"]').click();
  await frame.locator('.wie-panel:not([hidden]) .wie-segbtn', { hasText: 'Sem anel' }).click();
  await frame.locator('.wie-tool[data-place="right"]').click();
  await sleep(700);
  const p3 = await place();
  check(p3[2] === 72 && p3[1] === 0 && p3[0] === 28, `tamanho e Direita (${p3})`);
  check(await frame.locator('.wie-ping-layer .wfx-pimg.wfx-pa-spin').count() >= 1, 'a prévia toca o ping com a animação');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pp-place-2.png` });
  await frame.locator('.wie-primary').click();
  await frame.locator('.wie').waitFor({ state: 'detached', timeout: 8000 });
  await sleep(800);
  style = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style.ping === 'image' && style.pingSize === 72 && style.pingRot === 90 && style.pingAnim === 'spin' && style.pingRing === 'off' && style.pingY === 0, `chega na sala (${JSON.stringify({ x: style.pingX, y: style.pingY, s: style.pingSize, r: style.pingRot, a: style.pingAnim, ring: style.pingRing })})`);
  check(await frame.locator('.wfx-ed-panel[data-panel="ping"] .wfx-ed-imgcard').isVisible(), 'aba Ping: a imagem com Editar, Trocar e Tirar');
  check(!(await frame.locator('.wfx-ed-panel[data-panel="ping"] .wfx-ed-emojis').isVisible()), 'com imagem, os emojis somem');
  await sleep(600);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pp-image.png` });
  // Editar de novo: abre com o lugar salvo; mudar só a posição não manda a imagem.
  const before = style.pingImg;
  await frame.locator('.wfx-ed-panel[data-panel="ping"] .wfx-ed-btn-main').click();
  await frame.locator('.wie-stage').waitFor();
  await sleep(400);
  check(JSON.stringify((await place()).slice(1)) === '[0,72,90]', `Editar abre com o lugar salvo (${await place()})`);
  await frame.locator('.wie-tool[data-place="up"]').click();
  await frame.locator('.wie-primary').click();
  await frame.locator('.wie').waitFor({ state: 'detached', timeout: 8000 });
  await sleep(800);
  const style2 = await page.evaluate(() => window.wssRoomSettings.read().then((r) => r.style));
  check(style2.pingY < 0 && style2.pingX === 0 && style2.pingImg === before, `só o lugar mudou (y ${style2.pingY}, mesma imagem)`);
  // Na sala: o ping desenhado com o lugar (o que os outros veem).
  const drawn = await page.evaluate(() => {
    const layer = document.createElement('div'); document.body.append(layer);
    const st = window.WssFx.normalize({ ping: 'image', pingImg: '/avatar/0123456789abcdef0123456789abcdef', pingX: 20, pingY: -50, pingSize: 60, pingRot: 30, pingAnim: 'swing', pingRing: 'off' });
    window.WssFx.ping(layer, '100px', '100px', st, '#ff0000');
    const h = layer.querySelector('.wfx-pimg');
    return h && { cls: h.className, x: h.style.getPropertyValue('--x'), r: h.style.getPropertyValue('--r'), ring: layer.querySelectorAll('.wfx-ring-static').length };
  });
  check(drawn && /wfx-pa-swing/.test(drawn.cls) && drawn.x === '20px' && drawn.r === '30deg' && drawn.ring === 0, `a sala desenha no lugar ${JSON.stringify(drawn)}`);
  // O 404 é a imagem de mentira do último teste.
  check(errors.filter((m) => !/404/.test(m)).length === 0, `sem erros ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// Galeria. A Ana (app) tem as pastas de clipes e prints com um momento do Salvar todos
// (Fortnite), um clipe solto antigo (sem informações nem miniatura) e um print. A Bia
// (navegador) vê o botão Galeria e o da Ana na lista, abre a galeria dela pela sala e assiste
// um clipe vindo do PC da Ana (pulando para o fim sem baixar tudo), filtra por jogo,
// compartilha no chat e baixa, e manda o print no chat como imagem. A Ana vê a própria
// galeria (com as miniaturas que faltavam feitas na hora), abre o cartão do chat, apaga um
// print. Com a Ana fora, o cartão avisa.
const { chromium, _electron: electron } = require('./playwright.cjs');
const { appSettings } = require('./settings-helper.js');
const fs = require('fs'); const os = require('os'); const path = require('path');
const BASE = 'http://localhost:3002';
const SHOTS = process.env.WSS_SHOTS || null;
const ROOT = path.resolve(__dirname, '..', '..');
const ICON = fs.readFileSync(path.join(ROOT, 'pages', 'icon.png'));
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

// Um clipe de verdade, feito pelo mesmo gravador da sala (com o índice para pular).
async function makeClip(browser, seconds) {
  const page = await browser.newPage();
  await page.setContent('<canvas id="c" width="640" height="360"></canvas>');
  await page.addScriptTag({ content: fs.readFileSync(path.resolve(ROOT, '..', 'public', 'js', 'clip-buffer.js'), 'utf8') });
  const b64 = await page.evaluate(async (secs) => {
    const c = document.getElementById('c'); const ctx = c.getContext('2d'); let t = 0;
    setInterval(() => { ctx.fillStyle = `hsl(${t * 7 % 360} 60% 40%)`; ctx.fillRect(0, 0, 640, 360); for (let i = 0; i < 150; i++) { ctx.fillStyle = `rgb(${Math.random() * 255},${Math.random() * 255},90)`; ctx.fillRect(Math.random() * 640, Math.random() * 360, 18, 18); } ctx.fillStyle = '#fff'; ctx.font = '64px sans-serif'; ctx.fillText(String(t++), 30, 90); }, 33);
    const rec = WssClip.start(c.captureStream(30), { seconds: secs, videoBitsPerSecond: 4_000_000 });
    await new Promise((r) => setTimeout(r, (secs + 3) * 1000));
    const clip = rec.clip(); rec.stop();
    const buf = new Uint8Array(await clip.blob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, seconds);
  await page.close();
  return Buffer.from(b64, 'base64');
}

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const clip = await makeClip(browser, 16);
  check(clip.length > 1024 * 1024, `clipe de teste (${Math.round(clip.length / 1024)} KB)`);

  // As pastas da Ana.
  const clipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-clips-'));
  const printDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-prints-'));
  const moment = 'Fortnite_07-12-26_10-42';
  fs.mkdirSync(path.join(clipDir, moment));
  fs.writeFileSync(path.join(clipDir, moment, 'Ana clipe 2026-12-07 10.42.05.mp4'), clip);
  fs.writeFileSync(path.join(clipDir, moment, 'Bia clipe 2026-12-07 10.42.05.mp4'), clip);
  fs.writeFileSync(path.join(clipDir, 'Cid clipe 2026-11-20 21.10.00.mp4'), clip);
  fs.writeFileSync(path.join(printDir, 'Ana 2026-12-07 10.43.00.png'), ICON);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version, captureDirs: { clip: clipDir, print: printDir } }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const ana = await app.firstWindow();
  ana.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  const anaNick = `Ana${Date.now() % 1000}`;
  await ana.waitForSelector('#login-form', { timeout: 20000 });
  await ana.fill('#nick', anaNick); await ana.click('#login-btn');
  await ana.waitForSelector('#app:not([hidden])'); await sleep(1000);
  await ana.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});

  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const bia = await ctx.newPage();
  bia.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
  await bia.goto(`${BASE}/`);
  await bia.fill('#nick', `Bia${Date.now() % 1000}`); await bia.click('#login-btn');
  await bia.waitForSelector('#app:not([hidden])');
  await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
  await bia.evaluate(() => { if (!document.getElementById('app').classList.contains('show-sidebar')) document.getElementById('btn-people')?.click(); });
  await bia.waitForSelector('#btn-gallery:not([hidden])', { timeout: 8000 }).catch(() => {});
  check(await bia.isVisible('#btn-gallery'), 'Bia (navegador): o botão Galeria aparece com alguém com galeria na sala');
  const anaRowBtn = bia.locator('.user', { hasText: anaNick }).locator('.user-gallery-btn');
  check(await anaRowBtn.count() === 1, 'e a Ana tem o botão da galeria na lista');

  // ---------- a Bia abre a galeria da Ana: numa janela própria ----------
  const media = []; // o que a Bia baixou da Ana
  ctx.on('response', async (r) => {
    if (!/\/gallery\/[^/]+\/[a-f0-9]{24}\/media/.test(r.url())) return;
    const len = Number(r.headers()['content-length'] || 0);
    media.push({ status: r.status(), len, range: r.headers()['content-range'] || '' });
  });
  const [gw] = await Promise.all([bia.waitForEvent('popup', { timeout: 10000 }), anaRowBtn.click()]);
  gw.on('pageerror', (e) => errors.push(`bia galeria: ${e.message}`));
  await gw.waitForSelector('.gallery-page .gallery-item', { timeout: 15000 }).catch(() => {});
  check(/\/gallery\.html$/.test(gw.url()) && await gw.title() === 'Galeria' && await bia.getAttribute('#btn-gallery', 'aria-expanded') === 'true', `a galeria abre numa janela própria (${gw.url()})`);
  const listed = await gw.evaluate(() => ({
    tabs: [...document.querySelectorAll('.gallery-tabs [role=tab]')].map((t) => t.textContent.replace(/\s+/g, ' ').trim()),
    groups: [...document.querySelectorAll('.gallery-group-label')].map((s) => s.textContent),
    items: document.querySelectorAll('.gallery-item').length,
    owner: document.getElementById('gallery-owner').selectedOptions[0]?.textContent,
  }));
  check(listed.tabs.join('|') === 'Clipes 3|Prints 1' && listed.items === 3, `a galeria da Ana: 3 clipes e 1 print (${JSON.stringify(listed)})`);
  check(listed.groups[0] === 'Fortnite · 07/12/26 10:42' && listed.groups.length === 2, `o momento do Salvar todos junto, o resto por dia (${listed.groups})`);
  // As miniaturas que faltavam: o app da Ana faz na hora em que alguém abre.
  await sleep(6000);
  await gw.evaluate(() => document.getElementById('gallery-owner').dispatchEvent(new Event('change')));
  await gw.waitForFunction(() => [...document.querySelectorAll('.gallery-item img')].filter((i) => i.complete && i.naturalWidth > 0).length >= 3, null, { timeout: 15000 }).catch(() => {});
  const thumbs = await gw.evaluate(() => [...document.querySelectorAll('.gallery-item img')].filter((i) => i.complete && i.naturalWidth > 0).length);
  check(thumbs >= 3, `miniaturas feitas no app da Ana e vistas pela Bia (${thumbs})`);
  if (SHOTS) await gw.screenshot({ path: path.join(SHOTS, 'galeria-janela.png') });
  // A pasta da Ana muda: o app dela manda o índice novo ao servidor e a galeria aberta na Bia
  // atualiza sozinha (e volta quando o print sai).
  const extra = path.join(printDir, 'Ana 2026-12-07 10.50.00.png');
  const anaChanged = () => app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows().find((w) => /^http[^?#]*\/$/.test(w.webContents.getURL())).webContents.send('desktop:gallery-changed', {}); });
  const printsTab = (n) => gw.waitForFunction((want) => [...document.querySelectorAll('.gallery-tabs [role=tab]')].some((t) => t.textContent.replace(/\s+/g, ' ').trim() === `Prints ${want}`), n, { timeout: 8000 }).then(() => true).catch(() => false);
  fs.writeFileSync(extra, ICON);
  await anaChanged();
  check(await printsTab(2), 'a Ana salvou mais um: a galeria aberta na Bia atualiza sozinha');
  fs.rmSync(extra);
  await anaChanged();
  check(await printsTab(1), 'e tirou: a da Bia acompanha');
  // Filtro por jogo.
  await gw.selectOption('#gallery-game', 'Fortnite');
  check(await gw.locator('.gallery-item').count() === 2, 'filtro Fortnite: só os do momento');
  await gw.selectOption('#gallery-game', '');
  await gw.selectOption('#gallery-person', 'Cid');
  check(await gw.locator('.gallery-item').count() === 1, 'filtro de quem aparece: o Cid');
  await gw.selectOption('#gallery-person', '');

  // Assistir, vindo do PC da Ana; pular para o fim.
  await gw.locator('.gallery-group').first().locator('.gallery-item').first().click();
  await gw.waitForFunction(() => { const v = document.querySelector('.gallery-media video'); return v && v.readyState >= 2 && v.currentTime > 0.5; }, null, { timeout: 20000 }).catch(() => {});
  let v = await gw.evaluate(() => { const x = document.querySelector('.gallery-media video'); return x ? { t: x.currentTime, d: x.duration, rs: x.readyState, err: x.error?.code || null, controls: x.controls } : null; });
  check(v && v.t > 0.5 && v.d > 10 && !v.err, `toca o clipe da Ana pela sala (${JSON.stringify(v)})`);
  check(v && !v.controls && await gw.isVisible('.vp-bar .vp-seek') && await gw.evaluate(() => document.activeElement?.classList.contains('vp')), 'com o player próprio, já com o foco');
  const before = media.reduce((a, m) => a + m.len, 0);
  await gw.evaluate(() => { const x = document.querySelector('.gallery-media video'); x.currentTime = x.duration - 1.5; });
  await gw.waitForFunction(() => { const x = document.querySelector('.gallery-media video'); return x.currentTime > x.duration - 1.6 && x.readyState >= 2; }, null, { timeout: 15000 }).catch(() => {});
  v = await gw.evaluate(() => { const x = document.querySelector('.gallery-media video'); return { t: x.currentTime, d: x.duration }; });
  const total = media.reduce((a, m) => a + m.len, 0);
  check(v.t > v.d - 1.6, `pulou para o fim (${v.t.toFixed(1)} de ${v.d.toFixed(1)} s)`);
  check(media.every((m) => m.status === 206 && m.len <= 1024 * 1024), `só pedaços de até 1 MB (${media.length} pedidos)`);
  console.log(`baixado: ${Math.round(before / 1024)} KB antes de pular, ${Math.round(total / 1024)} KB no total, clipe de ${Math.round(clip.length / 1024)} KB`);

  // ---------- o player ----------
  const pv = () => gw.evaluate(() => { const x = document.querySelector('.gallery-media video'); const cp = document.querySelector('.vp');
    return { t: x.currentTime, paused: x.paused, rate: x.playbackRate, muted: x.muted, loop: x.loop, time: cp.querySelector('.vp-time').textContent,
      play: cp.querySelector('.vp-play').getAttribute('aria-label'), speed: cp.querySelector('.vp-speed').textContent }; });
  await gw.keyboard.press('Home');
  await sleep(400);
  await gw.keyboard.press('k');
  await sleep(300);
  let st = await pv();
  check(st.paused && st.play === 'Reproduzir', `K pausa (${JSON.stringify(st)})`);
  await gw.keyboard.press('k');
  await sleep(1500);
  await gw.keyboard.press('k');
  await sleep(300);
  // Quadro a quadro: cada . vai para o quadro seguinte (o clipe de teste tem quadros de 33 e
  // 66 ms: nenhum pulado nem repetido); a , volta exatamente para o anterior.
  const frameAt = () => gw.evaluate(() => Number(document.querySelector('.vp').dataset.frame));
  const stepped = [];
  for (let i = 0; i < 3; i += 1) { await gw.keyboard.press('.'); await gw.waitForFunction((n) => document.querySelector('.vp').dataset.frame && !document.querySelector('.vp').classList.contains('is-stepping'), i, { timeout: 5000 }).catch(() => {}); await sleep(450); stepped.push(await frameAt()); }
  st = await pv();
  const gaps = stepped.slice(1).map((f, i) => f - stepped[i]);
  check(st.paused && gaps.every((g) => g > 0.012 && g < 0.075) && /^\d+:\d\d,\d\d \/ /.test(st.time), `. avança um quadro por vez (${gaps.map((g) => `${(g * 1000).toFixed(0)} ms`).join(', ')}), com centésimos (${st.time})`);
  await gw.keyboard.press(',');
  await sleep(600);
  const backTo = await frameAt();
  check(Math.abs(backTo - stepped[1]) < 0.002, `, volta exatamente um quadro (${stepped[2].toFixed(3)} -> ${backTo.toFixed(3)}, o anterior era ${stepped[1].toFixed(3)})`);
  await gw.keyboard.press('>');
  await gw.keyboard.press('>');
  st = await pv();
  check(st.rate === 1.5 && st.speed === '1,5x', `> acelera (${st.rate}, ${st.speed})`);
  await gw.keyboard.press('<'); await gw.keyboard.press('<');
  check((await pv()).rate === 1, '< volta ao normal');
  await gw.click('.vp-speed');
  await gw.click('.vp-speed-item[data-rate="0.5"]');
  check((await pv()).rate === 0.5, 'o menu da velocidade escolhe 0,5x');
  await gw.click('.vp-speed'); await gw.click('.vp-speed-item[data-rate="1"]');
  const t1 = (await pv()).t;
  await gw.keyboard.press('ArrowRight');
  await sleep(300);
  check(Math.abs((await pv()).t - t1 - 5) < 0.3, '→ pula 5 s');
  await gw.keyboard.press('m');
  check((await pv()).muted, 'M tira o som');
  await gw.keyboard.press('m');
  await gw.click('.vp-btn[aria-label="Repetir"]');
  check((await pv()).loop, 'Repetir liga');
  await gw.click('.vp-btn[aria-label="Repetir"]');
  // A prévia na barra: o tempo e o quadro daquele ponto.
  const bar = await gw.locator('.vp-seek').boundingBox();
  await gw.mouse.move(bar.x + bar.width * 0.3, bar.y + bar.height / 2);
  await gw.waitForFunction(() => document.querySelector('.vp-preview.has-frame') && !document.querySelector('.vp-preview').hidden, null, { timeout: 8000 }).catch(() => {});
  const prev = await gw.evaluate(() => ({ shown: !document.querySelector('.vp-preview').hidden, frame: document.querySelector('.vp-preview').classList.contains('has-frame'), time: document.querySelector('.vp-preview-time').textContent }));
  check(prev.shown && prev.frame && /^0:0\d$/.test(prev.time), `passar o mouse na barra mostra o quadro e o tempo (${JSON.stringify(prev)})`);
  if (SHOTS) await gw.screenshot({ path: path.join(SHOTS, 'galeria-player.png') });
  await gw.mouse.move(10, 10);
  // Tela cheia (F) e de volta. Na janela pop-up de teste a tela cheia de verdade não tem
  // permissão: o player enche a janela.
  await gw.locator('.vp').focus();
  await gw.keyboard.press('f');
  await gw.waitForFunction(() => document.querySelector('.vp').classList.contains('is-full'), null, { timeout: 3000 }).catch(() => {});
  const full = await gw.evaluate(() => { const r = document.querySelector('.vp').getBoundingClientRect(); return { on: document.querySelector('.vp').classList.contains('is-full'), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight }; });
  if (SHOTS) await gw.screenshot({ path: path.join(SHOTS, 'galeria-tela-cheia.png') });
  await gw.keyboard.press('f');
  await sleep(400);
  const left = await gw.evaluate(() => document.querySelector('.vp').classList.contains('is-full'));
  check(full.on && full.w === full.vw && full.h === full.vh && !left, `F enche a tela e volta (${JSON.stringify(full)} -> ${left})`);
  // Salvar o quadro: no navegador, baixa o PNG.
  const [frameDl] = await Promise.all([gw.waitForEvent('download', { timeout: 8000 }).catch(() => null), gw.click('.vp-btn[aria-label="Salvar quadro"]')]);
  check(frameDl && /\.png$/.test(frameDl.suggestedFilename()), `Salvar quadro no navegador baixa o PNG (${frameDl && frameDl.suggestedFilename()})`);
  // Shift+N: o próximo clipe; Shift+P: volta.
  const firstTitle = await gw.textContent('.gallery-viewer-title span');
  await gw.keyboard.press('Shift+N');
  await sleep(500);
  const secondTitle = await gw.textContent('.gallery-viewer-title span');
  await gw.keyboard.press('Shift+P');
  await sleep(500);
  check(secondTitle !== firstTitle && await gw.textContent('.gallery-viewer-title span') === firstTitle, 'Shift+N e Shift+P passam de clipe');

  // O viewer: título, ações.
  const viewer = await gw.evaluate(() => ({ title: document.querySelector('.gallery-viewer-title b').textContent, sub: document.querySelector('.gallery-viewer-title span').textContent,
    actions: [...document.querySelectorAll('.gallery-viewer-actions .gallery-action:not([hidden])')].map((a) => a.textContent.trim()) }));
  check(viewer.title === 'Fortnite' && viewer.actions.join('|') === 'Compartilhar no chat|Baixar', `o clipe aberto: jogo e ações de quem vê (${JSON.stringify(viewer)})`);
  // Baixar: o arquivo inteiro.
  const href = await gw.getAttribute('.gallery-viewer-actions a', 'href');
  const got = await gw.evaluate(async (url) => { const r = await fetch(url); const b = await r.arrayBuffer(); return { status: r.status, size: b.byteLength, disp: r.headers.get('content-disposition') }; }, href);
  check(got.status === 200 && got.size === clip.length && /attachment/.test(got.disp || ''), `Baixar: o arquivo inteiro (${JSON.stringify(got)})`);
  // Compartilhar no chat (pela conexão da sala).
  await bia.evaluate(() => { const btn = document.getElementById('btn-chat'); if (document.getElementById('app').classList.contains('show-chat')) btn.click(); btn.click(); });
  // Deste momento: vai para 50% (0:07) e compartilha a partir dali.
  await gw.locator('.vp').focus();
  await gw.keyboard.press('5');
  await gw.keyboard.press('k');
  await sleep(500);
  await gw.click('.gallery-viewer-actions .gallery-action:has-text("Compartilhar no chat")');
  const menu = await gw.evaluate(() => [...document.querySelectorAll('.gallery-share-menu .gallery-share-item')].map((b) => b.textContent));
  check(menu.join('|') === 'Do começo|A partir de 0:07', `compartilhar: do começo ou deste momento (${menu})`);
  await gw.click('.gallery-share-item:has-text("A partir de")');
  await gw.waitForFunction(() => /Compartilhado/.test(document.querySelector('.gallery-viewer-status').textContent), null, { timeout: 10000 }).catch(() => {});
  check(/Compartilhado no chat a partir de 0:07/.test(await gw.textContent('.gallery-viewer-status')), `compartilhou no chat a partir do momento (${await gw.textContent('.gallery-viewer-status')})`);

  // ---------- o trecho: A e B ----------
  await gw.locator('.vp').focus();
  await gw.keyboard.press('2'); await sleep(400); await gw.keyboard.press('a');
  await gw.keyboard.press('4'); await sleep(400); await gw.keyboard.press('b');
  const marked = await gw.evaluate(() => ({ chip: document.querySelector('.vp-range-label')?.textContent, bar: !document.querySelector('.vp-range').hidden,
    action: [...document.querySelectorAll('.gallery-viewer-actions .gallery-action:not([hidden])')].map((a) => a.textContent.trim()) }));
  check(marked.chip === '0:03 – 0:06' && marked.bar && marked.action.includes('Baixar trecho'), `A e B marcam o trecho na barra, com o tempo e Baixar trecho (${JSON.stringify(marked)})`);
  if (SHOTS) await gw.screenshot({ path: path.join(SHOTS, 'galeria-trecho.png') });
  // Tocando: começa no A e para no B.
  await gw.keyboard.press('k');
  await gw.waitForFunction(() => { const v = document.querySelector('.gallery-media video'); return v.paused && v.currentTime > 5; }, null, { timeout: 8000 }).catch(() => {});
  const stopAt = await gw.evaluate(() => { const v = document.querySelector('.gallery-media video'); return { paused: v.paused, t: v.currentTime }; });
  check(stopAt.paused && Math.abs(stopAt.t - 6.28) < 0.2, `tocando, para no B (${stopAt.t.toFixed(2)} s)`);
  // Baixar só o trecho (no navegador): um MP4 menor, que toca do A ao B.
  const [cutDl] = await Promise.all([gw.waitForEvent('download', { timeout: 20000 }).catch(() => null), gw.click('.gallery-action:has-text("Baixar trecho")')]);
  const cutFile = cutDl && await cutDl.path();
  const cutSize = cutFile ? fs.statSync(cutFile).size : 0;
  let cutPlay = null;
  if (cutFile) {
    await gw.route('**/teste-trecho.mp4', (r) => r.fulfill({ status: 200, contentType: 'video/mp4', body: fs.readFileSync(cutFile) }));
    cutPlay = await gw.evaluate(() => new Promise((ok) => { const v = document.createElement('video'); v.muted = true; v.src = '/teste-trecho.mp4';
      v.onloadeddata = () => { v.play(); setTimeout(() => ok({ d: v.duration, t: v.currentTime, w: v.videoWidth }), 800); }; v.onerror = () => ok({ err: v.error?.code }); }));
  }
  check(cutDl && /^Fortnite_Ana\S*_\d\d-\d\d-\d\d_\d\d-\d\d-\d\d\.mp4$/.test(cutDl.suggestedFilename()) && cutSize > 50000 && cutSize < clip.length * 0.4 && cutPlay && Math.abs(cutPlay.d - 3.2) < 0.25 && cutPlay.t > 0.3 && cutPlay.w > 0,
    `Baixar trecho: só o trecho, que toca (${cutDl && cutDl.suggestedFilename()}, ${Math.round(cutSize / 1024)} KB de ${Math.round(clip.length / 1024)} KB, ${JSON.stringify(cutPlay)})`);
  // Compartilhar o trecho.
  await gw.click('.gallery-viewer-actions .gallery-action:has-text("Compartilhar no chat")');
  const menu2 = await gw.evaluate(() => [...document.querySelectorAll('.gallery-share-menu .gallery-share-item')].map((b) => b.textContent));
  check(menu2.includes('Trecho 0:03 – 0:06'), `com o trecho marcado, dá para compartilhar o trecho (${menu2})`);
  await gw.click('.gallery-share-item:has-text("Trecho")');
  await gw.waitForFunction(() => /Compartilhado no chat: /.test(document.querySelector('.gallery-viewer-status').textContent), null, { timeout: 10000 }).catch(() => {});
  check(/Compartilhado no chat: 0:03 – 0:06\./.test(await gw.textContent('.gallery-viewer-status')), `compartilhou o trecho (${await gw.textContent('.gallery-viewer-status')})`);
  // Delete tira o trecho.
  await gw.locator('.vp').focus();
  await gw.keyboard.press('Delete');
  check(await gw.isHidden('.vp-range-chip') && await gw.isHidden('.gallery-action:has-text("Baixar trecho")'), 'Delete tira o trecho');
  await gw.keyboard.press('Escape'); await sleep(300);
  check(await gw.isHidden('.gallery-viewer') && await gw.isVisible('.gallery-body'), 'Esc volta para a lista');
  // Um print de outra pessoa: Enviar no chat manda a imagem de verdade (não o cartão).
  await gw.click('.gallery-tabs [data-kind=print]'); await sleep(300);
  await gw.locator('.gallery-item').first().click();
  await gw.waitForFunction(() => document.querySelector('#gallery-image-view[open] .iv-img')?.naturalWidth > 0, null, { timeout: 8000 }).catch(() => {});
  await sleep(400);
  const printView = await gw.evaluate(() => ({ extra: [...document.querySelectorAll('#gallery-image-view .iv-extra-btn')].map((b) => b.getAttribute('aria-label')),
    zoom: document.querySelector('#gallery-image-view .iv-zoom')?.textContent || '', save: Boolean(document.querySelector('#gallery-image-view .iv-save')), list: !document.querySelector('.gallery-body').hidden }));
  if (SHOTS) await gw.screenshot({ path: path.join(SHOTS, 'galeria-print.png') });
  check(printView.extra.join('|') === 'Enviar no chat' && /^\d+%$/.test(printView.zoom) && printView.save && printView.list, `o print abre no visualizador de imagens, com zoom, salvar e Enviar no chat (${JSON.stringify(printView)})`);
  const imagesBefore = await bia.locator('#chat-list .chat-image').count();
  await gw.click('#gallery-image-view .iv-extra-btn[aria-label="Enviar no chat"]');
  await gw.waitForFunction(() => /Enviado no chat|Não foi possível/.test(document.querySelector('#gallery-image-view .iv-meta').textContent), null, { timeout: 10000 }).catch(() => {});
  const sentStatus = await gw.textContent('#gallery-image-view .iv-meta');
  await bia.waitForFunction((n) => document.querySelectorAll('#chat-list .chat-image').length > n && [...document.querySelectorAll('#chat-list .chat-image img')].at(-1)?.naturalWidth > 0, imagesBefore, { timeout: 8000 }).catch(() => {});
  const sentImg = await bia.evaluate(() => { const i = [...document.querySelectorAll('#chat-list .chat-image img')].at(-1); return i ? { w: i.naturalWidth, src: i.getAttribute('src') } : null; });
  check(sentStatus === 'Enviado no chat.' && sentImg && sentImg.w > 0 && /\/chat-image\//.test(sentImg.src), `Enviar no chat: o print vira imagem do chat (${sentStatus} ${JSON.stringify(sentImg)})`);
  await gw.keyboard.press('Escape'); await sleep(500);
  check(!(await gw.evaluate(() => document.getElementById('gallery-image-view').open)) && await gw.isVisible('.gallery-body'), 'Esc fecha o visualizador e fica na lista');
  await gw.click('.gallery-tabs [data-kind=clip]'); await sleep(200);
  // De novo pela sala: a mesma janela, na galeria pedida.
  await bia.click('#btn-gallery');
  await sleep(300);
  check(ctx.pages().filter((p) => /gallery\.html/.test(p.url())).length === 1, 'o botão de novo usa a mesma janela');
  await gw.close();
  await sleep(300);
  check(await bia.getAttribute('#btn-gallery', 'aria-expanded') === 'false', 'fechou a janela: o botão volta');

  // ---------- no app da Ana: a janela da Galeria no app ----------
  await ana.evaluate(() => { const btn = document.getElementById('btn-chat'); if (document.getElementById('app').classList.contains('show-chat')) btn.click(); btn.click(); });
  await ana.waitForSelector('#chat-list .chat-share', { timeout: 8000 }).catch(() => {});
  await ana.waitForFunction(() => [...document.querySelectorAll('#chat-list .chat-share')].at(-1)?.querySelector('img')?.naturalWidth > 0, null, { timeout: 8000 }).catch(() => {});
  const cardInfo = await ana.evaluate(() => { const c = [...document.querySelectorAll('#chat-list .chat-share')].at(-2); return c ? { text: c.textContent, img: c.querySelector('img')?.naturalWidth || 0, src: c.querySelector('img')?.getAttribute('src') || null } : null; });
  const rangeCard = await ana.evaluate(() => [...document.querySelectorAll('#chat-list .chat-share')].at(-1)?.textContent || '');
  check(/Clipe de Ana\S* · trecho 0:03–0:06/.test(rangeCard) && /^▶0:03–0:06/.test(rangeCard), `e o cartão do trecho, com o começo e o fim (${rangeCard})`);
  check(cardInfo && /Fortnite/.test(cardInfo.text) && /Clipe de Ana\S* · a partir de 0:07/.test(cardInfo.text) && /^▶0:07/.test(cardInfo.text) && cardInfo.img > 0,
    `a Ana vê o cartão no chat, com o quadro do momento e o tempo (${JSON.stringify(cardInfo)})`);
  if (SHOTS) await ana.screenshot({ path: path.join(SHOTS, 'galeria-cartao.png') });
  const ag = await galleryPage(app, () => ana.locator('#chat-list .chat-share').nth(-2).click());
  ag.on('pageerror', (e) => errors.push(`ana galeria: ${e.message}`));
  await ag.waitForFunction(() => { const v = document.querySelector('.gallery-media video'); return v && v.readyState >= 2 && v.currentTime > 0; }, null, { timeout: 15000 }).catch(() => {});
  const startedAt = await ag.evaluate(() => document.querySelector('.gallery-media video')?.currentTime || 0);
  check(startedAt >= 6.9 && startedAt < 9.5, `o cartão abre o clipe no momento compartilhado (${startedAt.toFixed(2)} s)`);
  const own = await ag.evaluate(() => ({ owner: document.getElementById('gallery-owner').value, src: document.querySelector('.gallery-media video')?.getAttribute('src') || '',
    actions: [...document.querySelectorAll('.gallery-viewer-actions .gallery-action:not([hidden])')].map((a) => a.textContent.trim()) }));
  check(/gallery\.html(?:\?|$)/.test(ag.url()) && own.owner === 'self' && own.src.startsWith('wss-gallery://media/') && own.actions.join('|') === 'Compartilhar no chat|Abrir na pasta|Apagar',
    `no app, o cartão abre a janela da própria galeria naquele clipe, direto do disco (${JSON.stringify(own)})`);
  // Arrastar um cartão da própria Galeria para fora: o app começa o arrastar com o arquivo dela.
  // (o arrastar de verdade espera o mouse soltar: aqui o app só registra o pedido)
  await app.evaluate(({ ipcMain }) => { global.__drags = []; ipcMain.removeAllListeners('desktop:drag-start'); ipcMain.on('desktop:drag-start', (_e, v) => global.__drags.push(v)); });
  const dragged = await ag.evaluate(() => { const c = document.querySelector('.gallery-item:not(.is-incoming)'); c.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true })); return { id: c.dataset.id, draggable: c.draggable }; });
  let drags = null;
  for (let i = 0; i < 30 && !drags; i += 1) { const d = await app.evaluate(() => global.__drags); if (d && d.length) drags = d; else await sleep(100); }
  check(dragged.draggable && drags && drags[0].gallery === dragged.id && drags[0].where === 'gallery', `arrastar o cartão para fora leva o arquivo da pasta (${JSON.stringify(drags)})`);
  // O cartão do trecho: abre na mesma janela, com o trecho marcado, e para no B.
  await ana.locator('#chat-list .chat-share').last().click();
  await ag.waitForFunction(() => document.querySelector('.vp-range-label')?.textContent === '0:03 – 0:06', null, { timeout: 10000 }).catch(() => {});
  await ag.waitForFunction(() => { const v = document.querySelector('.gallery-media video'); return v && v.paused && v.currentTime > 5; }, null, { timeout: 12000 }).catch(() => {});
  const fromCard = await ag.evaluate(() => { const v = document.querySelector('.gallery-media video'); return { chip: document.querySelector('.vp-range-label')?.textContent, paused: v.paused, t: v.currentTime }; });
  check(fromCard.chip === '0:03 – 0:06' && fromCard.paused && Math.abs(fromCard.t - 6.3) < 0.25, `o cartão do trecho abre com o trecho marcado e para no fim (${JSON.stringify(fromCard)})`);
  // Cortar o próprio clipe para o trecho: confirma e o arquivo fica menor.
  const ownFile = path.join(clipDir, moment, 'Ana clipe 2026-12-07 10.42.05.mp4');
  const ownBefore = fs.statSync(ownFile).size;
  await ag.click('.gallery-action:has-text("Cortar")');
  const confirmLabel = await ag.textContent('.gallery-range-action');
  await ag.click('.gallery-range-action');
  await ag.waitForFunction(() => /Cortado/.test(document.querySelector('.gallery-viewer-status').textContent), null, { timeout: 20000 }).catch(() => {});
  const cutStatus = await ag.textContent('.gallery-viewer-status');
  const ownAfter = fs.statSync(ownFile).size;
  const { inspect } = require(path.join(ROOT, 'shared', 'mp4-trim.js'));
  const fd = fs.openSync(ownFile, 'r');
  const cutInfo = await inspect({ size: ownAfter, read: async (o, n) => { const b = Buffer.alloc(n); const r = fs.readSync(fd, b, 0, n, o); return new Uint8Array(b.buffer, 0, r); } });
  fs.closeSync(fd);
  check(confirmLabel.trim() === 'Cortar para 0:03' && /^Cortado: 0:03, \d+ (KB|MB)\.$/.test(cutStatus) && ownAfter < ownBefore * 0.4 && Math.abs(cutInfo.duration - 3.2) < 0.25,
    `Cortar: confirma e troca o arquivo pelo trecho (${confirmLabel.trim()}; ${cutStatus} ${Math.round(ownBefore / 1024)} KB -> ${Math.round(ownAfter / 1024)} KB, ${cutInfo.duration.toFixed(2)} s)`);
  await ag.waitForFunction(() => { const v = document.querySelector('.gallery-media video'); return v && v.readyState >= 2 && v.duration > 0; }, null, { timeout: 10000 }).catch(() => {});
  const replay = await ag.evaluate(() => { const v = document.querySelector('.gallery-media video'); return { d: v?.duration || 0, sub: document.querySelector('.gallery-viewer-title span').textContent }; });
  check(Math.abs(replay.d - 3.2) < 0.25 && /· 0:03 ·/.test(replay.sub), `e toca o clipe cortado, com a duração nova (${JSON.stringify(replay)})`);
  if (SHOTS) await ag.screenshot({ path: path.join(SHOTS, 'galeria-cortado.png') });
  // Apagar um print: segurar o botão. Um clique só não apaga.
  await ag.click('.gallery-viewer-close');
  await ag.click('.gallery-tabs [data-kind=print]');
  await ag.locator('.gallery-item').first().click();
  await ag.waitForSelector('#gallery-image-view[open] .iv-extra-btn', { timeout: 8000 }).catch(() => {});
  const ownExtra = await ag.$$eval('#gallery-image-view .iv-extra-btn', (els) => els.map((b) => b.getAttribute('aria-label')));
  check(ownExtra.join('|') === 'Enviar no chat|Abrir na pasta|Apagar', `o seu print no visualizador: enviar, abrir na pasta e apagar (${ownExtra.join('|')})`);
  await ag.click('#gallery-image-view .iv-extra-btn[aria-label="Apagar"]');
  await sleep(600);
  check(fs.readdirSync(printDir).length === 1, 'um clique em Apagar não apaga');
  const delBox = await ag.locator('#gallery-image-view .iv-extra-btn[aria-label="Apagar"]').boundingBox();
  await ag.mouse.move(delBox.x + delBox.width / 2, delBox.y + delBox.height / 2);
  await ag.mouse.down(); await sleep(1300); await ag.mouse.up();
  await sleep(1000);
  check(fs.readdirSync(printDir).length === 0, `apagou o print (${fs.readdirSync(printDir)})`);
  check(/Nenhum print ainda/.test(await ag.textContent('.gallery-body')), 'a aba fica vazia');
  // Salvar o quadro de um clipe: vira um print na pasta, e a galeria mostra.
  await ag.click('.gallery-tabs [data-kind=clip]');
  await ag.locator('.gallery-item').first().click();
  await ag.waitForFunction(() => { const v = document.querySelector('.gallery-media video'); return v && v.readyState >= 2 && v.videoWidth > 0; }, null, { timeout: 15000 }).catch(() => {});
  await ag.click('.vp-btn[aria-label="Salvar quadro"]');
  for (let i = 0; i < 30 && !fs.readdirSync(printDir).length; i += 1) await sleep(200);
  const frames = fs.readdirSync(printDir);
  check(frames.length === 1 && /^Ana\S* \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/.test(frames[0]), `Salvar quadro no app: um print na pasta (${frames})`);
  await ag.click('.gallery-viewer-close');
  await ag.click('.gallery-tabs [data-kind=print]');
  await ag.waitForFunction(() => document.querySelectorAll('.gallery-item').length === 1, null, { timeout: 8000 }).catch(() => {});
  check(await ag.locator('.gallery-item').count() === 1, 'e aparece nos prints da galeria');
  // A Ana sai: o cartão avisa.
  await app.close();
  await sleep(1500);
  // O chat recolhe sozinho com o mouse fora: liga de novo (aparece uns segundos).
  await bia.evaluate(() => { const btn = document.getElementById('btn-chat'); if (document.getElementById('app').classList.contains('show-chat')) btn.click(); btn.click(); });
  await sleep(300);
  await bia.locator('#chat-list .chat-share').last().click();
  await sleep(1200);
  check(/não está na sala agora/.test(await bia.evaluate(() => [...document.querySelectorAll('#notices .notice-text')].map((t) => t.textContent).join(' | '))), `com a Ana fora, o cartão avisa (${await bia.evaluate(() => [...document.querySelectorAll('#notices .notice-text')].map((t) => t.textContent).join(' | '))})`);
  check(!(await bia.isVisible('#btn-gallery')), 'sem ninguém com galeria, o botão some no navegador');
  await browser.close();

  check(errors.length === 0, `sem erros nas páginas (${JSON.stringify(errors)})`);
  console.log(failures ? `\n${failures} falha(s)` : '\nTudo certo.');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

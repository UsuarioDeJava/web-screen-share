// Print para a área de transferência, marcar a imagem antes de mandar e arrastar a imagem do
// chat para fora (app). A Bia transmite (captura de mentira) e a Ana, no app, assiste: Shift+
// clique na câmera do quadro copia o print; o botão direito tem Salvar e Copiar; Shift+S copia.
// A Ana anexa uma imagem, marca uma seta vermelha e manda: a Bia recebe com a seta. Arrastar:
// o app prepara o arquivo com o nome de quando salva. Precisa do servidor (sh obs-env.sh).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { _electron: electron, chromium } = require('./playwright.cjs');
const fakeCapture = require('./fake-capture');
const ROOT = path.resolve(__dirname, '../..');
const BASE = `http://localhost:${process.env.WSS_PORT || '3002'}`;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, timeout = 8000) => { const end = Date.now() + timeout; for (;;) { const v = await fn().catch(() => null); if (v || Date.now() > end) return v; await sleep(150); } };
// A imagem na área de transferência: largura e altura do PNG (e um contador para saber se mudou).
const clipImage = (app) => app.evaluate(async ({ clipboard }) => {
  const item = (await clipboard.read()).find((i) => i.types.includes('image/png'));
  if (!item) return null;
  const b = new Uint8Array(await (await item.getType('image/png')).arrayBuffer());
  const dv = new DataView(b.buffer);
  return { width: dv.getUint32(16), height: dv.getUint32(20), bytes: b.length };
});
const clearClip = (app) => app.evaluate(({ clipboard }) => clipboard.writeText('nada'));

(async () => {
  const errors = [];
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-imgx-'));
  const photo = path.join(tmp, 'foto.png');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x204060:size=640x400', '-frames:v', '1', photo]);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-imgx-data-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT], env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const bia = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    bia.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
    await bia.addInitScript(fakeCapture);
    await bia.goto(`${BASE}/`);
    const biaNick = `Bia${Date.now() % 1000}`;
    await bia.fill('#nick', biaNick); await bia.click('#login-btn');
    await bia.waitForSelector('#app:not([hidden])');
    await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await bia.click('#btn-share');

    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', `Ana${Date.now() % 1000}`); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    const tile = win.locator('.tile', { hasText: biaNick });
    const playing = await win.waitForFunction((n) => {
      const t = [...document.querySelectorAll('.tile')].find((x) => x.textContent.includes(n));
      const v = t && t.querySelector('video');
      return v && v.readyState >= 2 && v.videoWidth > 0;
    }, biaNick, { timeout: 20000 }).then(() => true, () => false);
    check(playing, 'a Ana vê a transmissão da Bia');

    // ---------- print para a área de transferência ----------
    await clearClip(app);
    await tile.hover();
    await tile.locator('.shot-btn').click({ modifiers: ['Shift'] });
    let shot = await until(() => clipImage(app));
    check(shot && shot.width === 1280 && shot.height === 720, `Shift+clique na câmera copia o print, no tamanho da transmissão (${JSON.stringify(shot)})`);
    const saved = fs.existsSync(path.join(os.homedir(), 'Downloads')) ? fs.readdirSync(path.join(os.homedir(), 'Downloads')).filter((f) => f.includes(biaNick)).length : 0;
    check(saved === 0, 'e não salva arquivo');
    await tile.locator('.shot-btn').click({ button: 'right' });
    const labels = await win.evaluate(() => [...document.querySelectorAll('.img-menu .img-menu-label')].map((s) => s.textContent));
    check(JSON.stringify(labels) === JSON.stringify(['Salvar print', 'Copiar print']), `botão direito na câmera: salvar e copiar (${labels})`);
    await clearClip(app);
    await win.locator('.img-menu-item', { hasText: 'Copiar print' }).click();
    shot = await until(() => clipImage(app));
    check(shot && shot.width === 1280, `"Copiar print" copia (${JSON.stringify(shot)})`);
    const tip = await tile.locator('.shot-btn').getAttribute('data-tip-sub');
    check(tip === 'Shift: copiar', `a dica da câmera fala do Shift (${tip})`);
    // Shift+S: a tecla da sala para copiar.
    await clearClip(app);
    await tile.hover();
    await win.keyboard.press('Shift+KeyS');
    shot = await until(() => clipImage(app));
    check(shot && shot.width === 1280, `Shift+S copia o print do quadro (${JSON.stringify(shot)})`);

    // ---------- marcar a imagem antes de mandar ----------
    await win.evaluate(() => { if (!document.getElementById('app').classList.contains('show-chat')) document.getElementById('btn-chat')?.click(); if (document.getElementById('btn-chat-pin').getAttribute('aria-pressed') !== 'true') document.getElementById('btn-chat-pin').click(); });
    await bia.evaluate(() => { if (!document.getElementById('app').classList.contains('show-chat')) document.getElementById('btn-chat')?.click(); if (document.getElementById('btn-chat-pin').getAttribute('aria-pressed') !== 'true') document.getElementById('btn-chat-pin').click(); });
    await win.setInputFiles('#chat-image-file', photo);
    await win.waitForSelector('#chat-tray .chat-tray-open', { timeout: 5000 });
    check(/^Editar /.test(await win.getAttribute('#chat-tray .chat-tray-open', 'aria-label') || ''), 'a imagem anexada abre o editor ao clicar');
    await win.click('#chat-tray .chat-tray-open');
    await win.waitForSelector('dialog.mk[open] .mk-canvas', { timeout: 5000 });
    const tools = await win.evaluate(() => [...document.querySelectorAll('.mk-tool')].map((b) => b.getAttribute('aria-label')));
    check(JSON.stringify(tools) === JSON.stringify(['Seta', 'Caixa', 'Círculo', 'Texto', 'Caneta', 'Recortar']), `as ferramentas (${tools})`);
    await win.click('.mk-tool[data-tool="arrow"]');
    await win.click('.mk-color[data-color="#ff3b30"]');
    const box = await win.locator('.mk-canvas').boundingBox();
    await win.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await win.mouse.down();
    await win.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 5 });
    await win.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 5 });
    await win.mouse.up();
    // Texto: um clique abre o campo, Enter coloca.
    await win.click('.mk-tool[data-tool="text"]');
    await win.mouse.click(box.x + box.width * 0.1, box.y + box.height * 0.15);
    const typing = await win.evaluate(() => document.activeElement?.classList.contains('mk-text'));
    await win.keyboard.type('Olha');
    await win.keyboard.press('Enter');
    const text = await win.evaluate(() => ({ hidden: document.querySelector('.mk-text').hidden, tool: document.querySelector('.mk-tool[aria-pressed="true"]')?.dataset.tool, undo: !document.querySelector('.mk-undo').disabled }));
    check(typing && text.hidden && text.tool === 'text', `o texto: o clique abre o campo com o foco, e as letras não trocam de ferramenta (${JSON.stringify({ typing, ...text })})`);
    // Desfazer e refazer.
    await win.keyboard.press('Control+z');
    await win.keyboard.press('Control+y');
    await win.click('.mk-done');
    await win.waitForFunction(() => !document.querySelector('dialog.mk[open]'), null, { timeout: 5000 });
    // A imagem nova (a conversa já tem as de antes).
    const biaBefore = await bia.evaluate(() => document.querySelectorAll('#chat-list .chat-image img').length);
    await win.press('#chat-input', 'Enter');
    const red = await until(() => bia.evaluate(async (n) => {
      const imgs = [...document.querySelectorAll('#chat-list .chat-image img')];
      if (imgs.length <= n) return null;
      const img = imgs[imgs.length - 1];
      if (!img || !img.complete || !img.naturalWidth) return null;
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
      const [r, g, b] = ctx.getImageData(Math.round(c.width / 2), Math.round(c.height / 2), 1, 1).data;
      const [r0, g0, b0] = ctx.getImageData(8, 8, 1, 1).data;
      // O texto (vermelho, contornado) perto de onde clicou: algum pixel vermelho na faixa.
      const band = ctx.getImageData(Math.round(c.width * 0.1), Math.round(c.height * 0.15), Math.round(c.width * 0.15), Math.round(c.height * 0.08)).data;
      let textRed = 0; for (let i = 0; i < band.length; i += 4) if (band[i] > 200 && band[i + 1] < 120 && band[i + 2] < 120) textRed += 1;
      return { w: c.width, h: c.height, mid: [r, g, b], corner: [r0, g0, b0], textRed };
    }, biaBefore), 15000);
    check(red && red.w === 640 && red.h === 400 && red.mid[0] > 200 && red.mid[1] < 120 && red.corner[2] > red.corner[0] && red.textRed > 20,
      `a Bia recebe a imagem com a seta e o texto, no tamanho original (${JSON.stringify(red)})`);
    // Cancelar não muda nada (o botão de imagem limpa o campo antes de escolher).
    await win.evaluate(() => { document.getElementById('chat-image-file').value = ''; });
    await win.waitForFunction(() => document.getElementById('chat-tray').hidden, null, { timeout: 5000 }).catch(() => {});
    await win.setInputFiles('#chat-image-file', photo);
    await win.click('#chat-tray .chat-tray-open');
    await win.waitForSelector('dialog.mk[open]');
    const before = await win.getAttribute('#chat-tray .chat-tray-open img', 'src');
    await win.click('.mk-cancel');
    await win.waitForFunction(() => !document.querySelector('dialog.mk[open]'));
    check(await win.getAttribute('#chat-tray .chat-tray-open img', 'src') === before, 'Cancelar deixa a imagem como estava');
    await win.click('#chat-tray .chat-tray-remove');

    // ---------- arrastar para fora ----------
    const dragged = await win.evaluate(async () => {
      const buttons = [...document.querySelectorAll('#chat-list .chat-image')];
      const b = buttons[buttons.length - 1];
      const r = await fetch(b.querySelector('img').src);
      const file = await window.wssDesktop.prepareDrag({ data: new Uint8Array(await r.arrayBuffer()), name: 'Ana 16-12-26 10-00' });
      return { draggable: b.draggable, file };
    });
    const ok = dragged.file && fs.existsSync(dragged.file) && path.basename(dragged.file) === 'Ana 16-12-26 10-00.png';
    check(dragged.draggable && ok, `a imagem do chat arrasta: o app prepara o arquivo com o nome de salvar (${JSON.stringify(dragged)})`);
    const refused = await win.evaluate(() => window.wssDesktop.prepareDrag({ data: new TextEncoder().encode('não é imagem'), name: 'x' }));
    check(refused === null, 'o que não é imagem não vira arquivo');
    check(errors.length === 0, `sem erros (${errors.join(' | ')})`);
  } finally {
    await browser.close().catch(() => {});
    await Promise.race([app.close(), sleep(5000)]);
  }
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

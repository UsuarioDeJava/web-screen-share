// Configurações novas: o nome da aba embaixo do título; na sala (navegador) o tamanho do
// texto do chat, imagens só ao clicar, GIF animando ao passar o mouse, sons por evento e
// volume, filtros do microfone na voz, abrir transmissões sozinho, começar sem som e a
// qualidade padrão; no app, o tamanho da interface (salvo e mantido ao recarregar), avisos
// de mensagem, piscar o ícone, print em JPG e "Abrir com o Windows" escondido fora dele.
const { chromium, _electron: electron } = require('./playwright.cjs');
const fakeCapture = require('./fake-capture.js');
const { webSettings, appSettings } = require('./settings-helper.js');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { io } = require(path.resolve(__dirname, '..', '..', '..', 'bots', 'node_modules', 'socket.io-client'));
const BASE = 'http://localhost:3002';
const SHOTS = process.env.SHOTS;
const ROOT = path.resolve(__dirname, '..', '..');
const ICON = fs.readFileSync(path.join(ROOT, 'pages', 'icon.png'));
// GIF 2×1 de dois quadros (o primeiro preto, o segundo branco).
const GIF = Buffer.from('R0lGODlhAgABAPAAAAAAAP///yH/C05FVFNDQVBFMi4wAwEAAAAh+QQACgAAACwAAAAAAgABAAACAkQBACH5BAAKAAAALAAAAAACAAEAAAICjAEAOw==', 'base64');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const open = async (name) => {
    const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    await context.addInitScript(fakeCapture);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', `${name}${Date.now() % 1000}`); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await page.evaluate(() => { const btn = document.getElementById('btn-chat'); if (document.getElementById('app').classList.contains('show-chat')) btn.click(); btn.click(); });
    await sleep(400);
    return page;
  };
  const ana = await open('Ana');
  const bia = await open('Bia');
  const lastMsg = () => bia.evaluate(() => {
    const b = [...document.querySelectorAll('#chat-list .chat-msg')].at(-1)?.querySelector('.chat-image');
    const img = b?.querySelector('img');
    return b ? { hidden: b.classList.contains('is-hidden'), veil: b.querySelector('.chat-image-veil')?.textContent || '', src: img?.getAttribute('src') || '', imgHidden: img?.hidden, still: Boolean(b.querySelector('canvas.chat-image-still')) } : null;
  });
  // As Configurações ficam abertas por cima (modal): o clique e o mouse vão direto no elemento.
  const onImage = (type) => bia.evaluate((t) => { const b = [...document.querySelectorAll('#chat-list .chat-image')].at(-1); if (t === 'click') b.click(); else b.dispatchEvent(new PointerEvent(t)); }, type);
  const send = async (file) => {
    await ana.setInputFiles('#chat-image-file', file);
    await ana.press('#chat-input', 'Enter');
    await bia.waitForFunction((n) => [...document.querySelectorAll('#chat-list .chat-msg')].at(-1)?.querySelector('.chat-image') && document.querySelectorAll('#chat-list .chat-image').length >= n, file.n, { timeout: 8000 }).catch(() => {});
    await sleep(300);
  };

  // ---------- o nome da aba embaixo do título ----------
  let frame = await webSettings(bia, 'appearance');
  check(await frame.textContent('#settings-hint') === 'Aparência', `subtítulo: a aba aberta (${await frame.textContent('#settings-hint')})`);
  await frame.click('#tab-voice'); await sleep(200);
  check(await frame.textContent('#settings-hint') === 'Voz e vídeo', 'trocando de aba, o subtítulo acompanha');
  await frame.click('#tab-appearance'); await sleep(300);

  // ---------- chat ----------
  check(await frame.isVisible('#chat-card') && await frame.inputValue('#pref-chat-text') === 'normal' && await frame.inputValue('#pref-chat-images') === 'show' && await frame.inputValue('#pref-chat-gifs') === 'always', 'Aparência › Chat: normal, mostrar imagens, animar GIFs');
  const textSize = () => bia.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#chat-list .chat-text') || document.body).fontSize));
  await ana.fill('#chat-input', 'texto de teste'); await ana.press('#chat-input', 'Enter'); await sleep(600);
  const before = await textSize();
  await frame.selectOption('#pref-chat-text', 'large'); await sleep(300);
  check(await bia.evaluate(() => document.documentElement.dataset.chatText) === 'large' && await textSize() > before, `texto grande no chat (${before}px → ${await textSize()}px)`);
  await frame.selectOption('#pref-chat-images', 'click'); await sleep(300);
  await send({ name: 'icone.png', mimeType: 'image/png', buffer: ICON, n: 1 });
  let got = await lastMsg();
  check(got && got.hidden && got.veil === 'Imagem' && !got.src, `imagem só ao clicar: chega escondida e sem baixar (${JSON.stringify(got)})`);
  await onImage('click'); await sleep(400);
  got = await lastMsg();
  check(got && !got.hidden && /^\/chat-image\//.test(got.src) && !(await bia.evaluate(() => document.getElementById('image-view').open)), 'o primeiro clique mostra a imagem ali mesmo');
  await onImage('click'); await sleep(300);
  check(await bia.evaluate(() => document.getElementById('image-view').open), 'o segundo clique abre ela inteira');
  await bia.evaluate(() => document.getElementById('image-view').close());
  await frame.selectOption('#pref-chat-images', 'show');
  await frame.selectOption('#pref-chat-gifs', 'hover'); await sleep(300);
  await send({ name: 'anima.gif', mimeType: 'image/gif', buffer: GIF, n: 2 });
  got = await lastMsg();
  check(got && got.still && got.imgHidden && !got.src, `GIF ao passar o mouse: parado num quadro (${JSON.stringify(got)})`);
  await onImage('pointerenter'); await sleep(300);
  got = await lastMsg();
  check(got && !got.imgHidden && /\.gif$/.test(got.src), 'com o mouse em cima, anima');
  await onImage('pointerleave'); await sleep(200);
  check((await lastMsg()).imgHidden, 'tirou o mouse, para de novo');
  check(await bia.evaluate(() => JSON.parse(localStorage.getItem('wss-prefs')).chatGifs) === 'hover', 'fica salvo na sala');

  // ---------- sons ----------
  await frame.click('#tab-notifications'); await sleep(400);
  const groups = await frame.evaluate(() => [...document.querySelectorAll('#sound-events .switch')].map((l) => `${l.textContent}:${l.querySelector('input').checked}`));
  check(groups.length === 7 && groups.every((g) => g.endsWith(':true')), `Sons da sala: cada evento, todos ligados (${groups.length})`);
  await frame.locator('#sound-events .switch', { hasText: 'Chega mensagem no chat' }).click(); await sleep(300);
  await frame.locator('#sound-volume').evaluate((el) => { el.value = '40'; el.dispatchEvent(new Event('change')); }); await sleep(300);
  let sp = await bia.evaluate(() => window.RoomSounds.prefs());
  check(sp.volume === 0.4 && sp.off.join() === 'message', `volume 40% e sem o som de mensagem (${JSON.stringify(sp)})`);
  const played = await bia.evaluate(() => {
    const out = []; const ctx = window.RoomSounds.unlock();
    const orig = ctx.createOscillator.bind(ctx); ctx.createOscillator = () => { out.push(1); return orig(); };
    window.RoomSounds.play('message'); const msg = out.length; window.RoomSounds.play('join');
    ctx.createOscillator = orig; return { msg, join: out.length - msg, state: ctx.state };
  });
  check(played.msg === 0 && (played.join > 0 || played.state !== 'running'), `o som desligado não toca, os outros sim (${JSON.stringify(played)})`);
  await frame.locator('label:has(#room-sounds)').click(); await sleep(300);
  check(!(await bia.evaluate(() => window.RoomSounds.enabled)) && await frame.isDisabled('#sound-volume'), 'desligar os sons trava o volume e os eventos');
  await frame.locator('label:has(#room-sounds)').click(); await sleep(300);

  // ---------- assistir ----------
  await frame.click('#tab-watch'); await sleep(400);
  const qualities = await frame.evaluate(() => [...document.getElementById('pref-watch-quality').options].map((o) => o.value));
  check(await frame.isChecked('#pref-auto-watch') && await frame.isChecked('#pref-start-muted') && qualities.includes('media'), `Assistir › Transmissões: abre sozinho, sem som, ${qualities.length} qualidades`);
  await frame.locator('label:has(#pref-auto-watch)').click();
  await frame.locator('label:has(#pref-start-muted)').click();
  await frame.selectOption('#pref-watch-quality', 'media'); await sleep(300);
  await ana.click('#btn-share');
  await ana.waitForSelector('.tile-self', { timeout: 10000 });
  await sleep(2000);
  const anaTile = () => bia.evaluate(() => { const t = [...document.querySelectorAll('.tile:not(.tile-self)')].find((x) => /Ana/.test(x.querySelector('.tile-name')?.textContent || '')); return t ? { hidden: t.hidden, muted: t.querySelector('video')?.muted, quality: (() => { t.querySelector('.more-btn').click(); const item = [...document.querySelectorAll('.img-menu:not(.is-leaving) .img-menu-item')].find((b) => b.querySelector('.img-menu-label')?.textContent === 'Qualidade'); const q = item?.querySelector('.img-menu-hint')?.textContent; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return q === 'Média' ? 'media' : q; })() } : null; });
  let tile = await anaTile();
  check(!tile || tile.hidden, `transmissão nova não abre sozinha (${JSON.stringify(tile)})`);
  await bia.evaluate(() => [...document.querySelectorAll('#user-list button')].find((b) => b.textContent.includes('Assistir'))?.click()); await sleep(2500);
  tile = await anaTile();
  check(tile && !tile.hidden && tile.muted === false && tile.quality === 'media', `abrindo: com som e na qualidade média (${JSON.stringify(tile)})`);

  // ---------- filtros do microfone na voz ----------
  await bia.evaluate(() => {
    window.__mic = [];
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = (c) => { if (c && c.audio) window.__mic.push(c.audio); return orig(c); };
  });
  await bia.evaluate(() => document.getElementById('btn-voice').click());
  await bia.waitForFunction(() => window.__mic.length > 0, null, { timeout: 8000 }).catch(() => {});
  await sleep(800);
  let mic = await bia.evaluate(() => window.__mic.at(-1));
  check(mic && mic.echoCancellation === true && mic.noiseSuppression === true && mic.autoGainControl === true, 'na voz: microfone com os três filtros');
  await frame.click('#tab-voice'); await sleep(400);
  check(await frame.isVisible('#voice-filters') && await frame.isChecked('#pref-echo'), 'Voz e vídeo › filtros do microfone');
  await frame.locator('label:has(#pref-noise)').click(); await sleep(1500);
  mic = await bia.evaluate(() => ({ n: window.__mic.length, last: window.__mic.at(-1) }));
  check(mic.n >= 2 && mic.last.noiseSuppression === false && mic.last.echoCancellation === true, `desligar a supressão de ruído pega o microfone de novo sem ela (${JSON.stringify(mic)})`);

  // ---------- controle e prints: só a escolha ----------
  await frame.click('#tab-control'); await sleep(300);
  await frame.selectOption('#pref-gamepad-limit', '2');
  await frame.locator('label:has(#pref-system-keys)').click();
  await frame.click('#tab-clips'); await sleep(300);
  check(!(await frame.isVisible('#pref-save-notify')), 'no navegador, sem o aviso do Windows');
  await frame.selectOption('#pref-print-format', 'jpg'); await sleep(300);
  const prefs = await bia.evaluate(() => JSON.parse(localStorage.getItem('wss-prefs')));
  check(prefs.gamepadLimit === 2 && prefs.systemKeys === false && prefs.printFormat === 'jpg' && prefs.noise === false, `controle e prints salvos (${JSON.stringify(prefs)})`);
  // Valor que não existe: a sala recusa.
  const bad = await bia.evaluate(() => window.wssRoomSettings.action({ type: 'prefs-set', prefs: { camera: '8k' } }).then(() => 'aceitou', (e) => e.message));
  check(bad === 'Configuração inválida.', `valor inválido recusado (${bad})`);
  await browser.close();

  // ---------- no app ----------
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-prefs-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  const printDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-jpg-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version, captureDirs: { print: printDir } }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--use-fake-device-for-media-stream', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  await app.evaluate(({ ipcMain }) => { global.__notes = []; global.__flash = 0; ipcMain.on('desktop:notify', (_e, v) => global.__notes.push(v)); });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  const nick = `Cid${Date.now() % 1000}`;
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', nick); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1000);
  await win.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
  const zoom = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => /^http/.test(w.webContents.getURL())).webContents.getZoomFactor());
  let panel = await appSettings(app, win, 'appearance');
  check(await panel.textContent('#settings-hint') === 'Aparência', 'no app, o subtítulo também');
  check(await panel.inputValue('#ui-zoom') === '1' && await zoom() === 1, 'Aparência › Interface: 100%');
  await panel.selectOption('#ui-zoom', '1.25'); await sleep(400);
  const cfg = () => JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8'));
  check(Math.abs(await zoom() - 1.25) < 0.001 && cfg().zoom === 1.25, `125%: a sala aumenta e fica salvo (${await zoom()})`);
  await panel.click('#tab-settings'); await sleep(300);
  check(await panel.isHidden('#login-options') && await panel.isVisible('#auto-join'), 'fora do Windows, sem "Abrir com o Windows"');
  await panel.click('#tab-notifications'); await sleep(400);
  check(await panel.isVisible('#notify-messages') && !(await panel.isChecked('#notify-messages')) && await panel.isChecked('#notify-flash'), 'Notificações: mensagens desligado, piscar ligado');
  await panel.locator('label:has(#notify-messages)').click(); await sleep(300);
  await panel.click('#tab-clips'); await sleep(300);
  check(await panel.isVisible('#pref-save-notify') && await panel.isChecked('#pref-save-notify'), 'Clipes e prints: aviso ao salvar, ligado');
  await panel.selectOption('#pref-print-format', 'jpg'); await sleep(300);
  // Voz nos clipes: desligar e religar as duas opções passa no filtro do app.
  const roomPrefs = () => win.evaluate(() => JSON.parse(localStorage.getItem('wss-prefs') || '{}'));
  await panel.locator('label:has(#pref-clip-voice)').click(); await sleep(400);
  check(await panel.isChecked('#pref-clip-voice') === false && (await roomPrefs()).clipVoice === false && await panel.textContent('#clip-prefs-status') !== 'Configuração inválida.', `Clipes: desligar a voz da chamada (${await panel.textContent('#clip-prefs-status')})`);
  await panel.locator('label:has(#pref-clip-voice)').click(); await sleep(400);
  check((await roomPrefs()).clipVoice === true, 'e religar');
  await panel.click('#tab-voice'); await sleep(400);
  const gap = await panel.evaluate(() => document.querySelector('#voice-in-clips-field .switch').getBoundingClientRect().top - document.querySelector('label:has(#pref-agc)').getBoundingClientRect().bottom);
  check(await panel.isVisible('#pref-voice-in-clips') && await panel.textContent('#voice-in-clips-field h3') === 'Clipes' && gap > 30, `Voz e vídeo › Clipes: com título e espaço próprio (${Math.round(gap)}px)`);
  await panel.locator('label:has(#pref-voice-in-clips)').click(); await sleep(400);
  check(await panel.isChecked('#pref-voice-in-clips') === false && (await roomPrefs()).voiceInClips === false && await panel.textContent('#voice-prefs-status') !== 'Configuração inválida.', `desligar a minha voz nos clipes dos outros (${await panel.textContent('#voice-prefs-status')})`);
  if (SHOTS) await panel.screenshot({ path: path.join(SHOTS, 'prefs-voice-clips.png') });
  await panel.locator('label:has(#pref-voice-in-clips)').click(); await sleep(400);
  check((await roomPrefs()).voiceInClips === true, 'e religar');
  await panel.keyboard.press('Escape'); await sleep(500);
  await win.reload(); await win.waitForSelector('#app:not([hidden])', { timeout: 20000 }); await sleep(800);
  check(Math.abs(await zoom() - 1.25) < 0.001, 'recarregou: continua em 125%');
  // Mensagem com o app atrás: avisa.
  const dan = io(BASE, { transports: ['websocket'] });
  await new Promise((r) => dan.on('connect', r));
  const joined = await new Promise((r) => dan.emit('join', { name: `Dan${Date.now() % 1000}` }, r));
  await sleep(600);
  await win.evaluate(() => { document.hasFocus = () => false; });
  await new Promise((r) => dan.emit('chat:send', { text: 'mensagem comum' }, r));
  await sleep(800);
  const notes = await app.evaluate(() => global.__notes.slice());
  check(notes.length === 1 && notes[0].title === joined.me.name && notes[0].body === 'mensagem comum', `mensagem comum: notificação (${JSON.stringify(notes)})`);
  dan.close();
  // Print em JPG na pasta.
  const saved = await win.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64;
    canvas.getContext('2d').fillRect(0, 0, 64, 64);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    return { type: blob.type };
  });
  await win.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64;
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    await window.wssDesktop.saveCaptures({ kind: 'print', files: [{ name: 'tela 1.jpg', data: await blob.arrayBuffer() }], notify: false });
  });
  const files = fs.readdirSync(printDir);
  check(saved.type === 'image/jpeg' && files.join() === 'tela 1.jpg', `print em JPG salvo como .jpg na pasta (${files})`);
  await app.close();

  check(errors.length === 0, `sem erros nas páginas (${JSON.stringify(errors)})`);
  console.log(failures ? `\n${failures} falha(s)` : '\nTudo certo.');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// Wallpapers (só no app): a pasta no AppData com um wallpaper web do Wallpaper Engine, um vídeo
// solto e uma cena (não roda). Nas Configurações › Aparência: a lista com as miniaturas, escolher,
// Personalizar. Na sala: o web atrás de tudo, isolado (sem acesso à sala nem ao app, com acesso à
// web), recebendo as opções, o limite de FPS, o som do app (WSS_FAKE_WINDOW_AUDIO=1: um tom) só
// enquanto ouve, a música do bot só com você na voz, o mouse, a pausa (modo econômico) e o vídeo.
// Precisa do servidor com a administração: ADMIN_PASSWORD=teste sh obs-env.sh.
// Com SHOTS=pasta, tira as capturas.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { _electron: electron } = require('./playwright.cjs');
const { appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '../..');
const { WssBot } = require(path.resolve(ROOT, '..', 'bots', 'wss-bot.js'));
const BASE = 'http://localhost:3002';
const ADMIN = process.env.ADMIN_PASSWORD || 'teste';
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, timeout = 8000) => { const end = Date.now() + timeout; for (;;) { const v = await fn().catch(() => null); if (v || Date.now() > end) return v; await sleep(150); } };

async function createBot(name) {
  const login = await fetch(`${BASE}/admin/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1' }, body: JSON.stringify({ password: ADMIN }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  const res = await fetch(`${BASE}/admin/api/bot-create`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1', Cookie: cookie }, body: JSON.stringify({ name }) });
  const json = await res.json();
  if (!json.token) throw Error(`bot: ${JSON.stringify(json)}`);
  return json.token;
}

// O wallpaper web: ondas na cor da opção, barras com o som, o nome da música; guarda o que
// recebeu em window.__t para o teste ler.
const PROJECT = {
  title: 'Ondas', type: 'web', file: 'index.html', preview: 'preview.png',
  general: { properties: {
    cor: { order: 0, type: 'color', text: 'Cor', value: '0.2 0.6 1' },
    velocidade: { order: 1, type: 'slider', text: 'Velocidade', min: 1, max: 10, value: 5 },
    titulo: { order: 2, type: 'bool', text: 'Mostrar a música', value: true },
    estilo: { order: 3, type: 'combo', text: 'Estilo', value: 1, options: [{ label: 'Linhas', value: 1 }, { label: 'Pontos', value: 2 }] },
  } },
};
const INDEX = `<!doctype html><html><head><meta charset="utf-8"><title>Ondas</title>
<style>html,body{margin:0;height:100%;overflow:hidden;background:#06101f}canvas{display:block;width:100vw;height:100vh}</style></head>
<body><canvas id="c"></canvas><script src="app.js"></script><script src="http://localhost:3999/lib.js"></script></body></html>`;
const APP = `window.__t = { props: {}, general: [], paused: [], audio: 0, peak: 0, len: 0, media: {}, frames: 0, mouse: 0, clicks: 0 };
let bands = new Array(128).fill(0), rgb = [0.2, 0.6, 1], speed = 5, showTitle = true;
window.wallpaperPropertyListener = {
  applyUserProperties(p) {
    for (const k in p) __t.props[k] = p[k].value;
    if (p.cor) rgb = p.cor.value.split(' ').map(Number);
    if (p.velocidade) speed = p.velocidade.value;
    if (p.titulo) showTitle = p.titulo.value;
  },
  applyGeneralProperties(p) { __t.general.push(p); },
  setPaused(v) { __t.paused.push(v); },
};
window.wallpaperRegisterAudioListener((a) => { __t.audio++; __t.len = a.length; bands = a; for (const v of a) if (v > __t.peak) __t.peak = v; });
window.wallpaperRegisterMediaStatusListener((e) => { __t.media.status = e; });
window.wallpaperRegisterMediaPropertiesListener((e) => { __t.media.props = e; });
window.wallpaperRegisterMediaThumbnailListener((e) => { __t.media.thumb = e; });
window.wallpaperRegisterMediaPlaybackListener((e) => { __t.media.playback = e; });
window.wallpaperRegisterMediaTimelineListener((e) => { __t.media.timeline = e; });
document.addEventListener('mousemove', () => { __t.mouse++; });
__t.wssHost = window.wssHost ? window.wssHost.version : 0;
if (window.wssRegisterLayoutListener) window.wssRegisterLayoutListener((l) => { __t.layout = l; __t.layoutCount = (__t.layoutCount || 0) + 1; });
document.addEventListener('click', () => { __t.clicks++; });
const c = document.getElementById('c'), g = c.getContext('2d');
function draw(t) {
  __t.frames++;
  const w = c.width = innerWidth, h = c.height = innerHeight;
  const col = (a) => 'rgba(' + rgb.map((v) => Math.round(v * 255)).join(',') + ',' + a + ')';
  const bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#06101f'); bg.addColorStop(1, '#14082a');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 4; k++) {
    g.beginPath();
    for (let x = 0; x <= w; x += 8) g.lineTo(x, h * (0.45 + k * 0.08) + Math.sin(x / (140 + k * 40) + t / 1000 * speed * 0.3 + k) * (30 + k * 12));
    g.strokeStyle = col(0.5 - k * 0.1); g.lineWidth = 3; g.stroke();
  }
  const bw = w / 64;
  for (let i = 0; i < 64; i++) { const v = bands[i] || 0; g.fillStyle = col(0.35); g.fillRect(i * bw + 2, h - v * h * 0.35, bw - 4, v * h * 0.35); }
  if (showTitle && __t.media.props && __t.media.props.title) { g.fillStyle = col(0.9); g.font = '600 28px sans-serif'; g.fillText(__t.media.props.title + ' · ' + __t.media.props.artist, 40, h - 60); }
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
// Isolado: nem a sala nem o app.
try { __t.parent = typeof parent.wssDesktop; } catch (e) { __t.parent = 'bloqueado'; }
try { __t.storage = typeof localStorage.getItem('x'); } catch (e) { __t.storage = 'bloqueado'; }
__t.own = typeof window.wssDesktop;
fetch('wss-gallery://media/x').then((r) => { __t.gallery = r.status; }, () => { __t.gallery = 'bloqueado'; });
// Um worker (o Chromium não passa os pedidos dele pelo filtro do app): também sem a galeria.
const wk = new Worker(URL.createObjectURL(new Blob(['fetch("wss-gallery://media/x").then((r) => postMessage(r.status), () => postMessage("bloqueado"))'])));
wk.onmessage = (e) => { __t.galleryWorker = e.data; };
`;

(async () => {
  const errors = [];
  // Um site de fora (como uma biblioteca de um CDN): o wallpaper carrega.
  const lib = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' }); res.end('window.__t.lib = 1;'); });
  await new Promise((r) => lib.listen(3999, r));

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-wallpaper-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const dir = path.join(userData, 'wallpapers');
  fs.mkdirSync(path.join(dir, 'Ondas'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Ondas', 'project.json'), `﻿${JSON.stringify(PROJECT)}`);
  fs.writeFileSync(path.join(dir, 'Ondas', 'index.html'), INDEX);
  fs.writeFileSync(path.join(dir, 'Ondas', 'app.js'), APP);
  const ff = (args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
  ff(['-f', 'lavfi', '-i', 'gradients=s=480x270:c0=0x0b3d91:c1=0x7c3aed:x0=0:y0=0:x1=480:y1=270', '-frames:v', '1', path.join(dir, 'Ondas', 'preview.png')]);
  ff(['-f', 'lavfi', '-i', 'gradients=s=640x360:speed=0.05:c0=0x0e7490:c1=0x1e3a8a:c2=0x9333ea:n=3,format=yuv420p', '-t', '4', '-r', '30', '-c:v', 'libx264', '-movflags', '+faststart', path.join(dir, 'Mar.mp4')]);
  fs.mkdirSync(path.join(dir, 'Cena'));
  fs.writeFileSync(path.join(dir, 'Cena', 'project.json'), JSON.stringify({ title: 'Cidade', type: 'scene', file: 'scene.json' }));

  const bot = new WssBot({ server: BASE, token: await createBot(`DJ${Date.now() % 1000}`) });
  bot.on('error', (e) => errors.push(`bot: ${e.message}`));
  await bot.connect();
  await bot.joinVoice();
  const song = { title: 'Música de teste', artist: 'Banda', album: 'Disco', duration: 200, position: 42 };
  check(!(await bot.nowPlaying(song)).error, 'o bot toca uma música');

  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE, WSS_FAKE_WINDOW_AUDIO: '1' } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(e.message));
  win.on('console', (m) => { if (/Wallpaper/.test(m.text())) console.log('   ', m.text()); });
  await win.setViewportSize({ width: 1600, height: 900 }).catch(() => {});
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  await win.locator('#consent-no').click({ timeout: 4000 }).catch(() => {});
  // O som do app: conta o PCM que chega da captura (só chega com ela ligada).
  await win.evaluate(() => { window.__pcm = 0; window.wssDesktop.onAppAudio(() => { window.__pcm += 1; }); });

  // Configurações › Aparência: a lista.
  let settings = await appSettings(app, win, 'appearance');
  settings.on('pageerror', (e) => errors.push(`settings: ${e.message}`));
  await settings.waitForSelector('#wallpaper-card:not([hidden]) .wallpaper-option:nth-child(5)', { timeout: 10000 });
  const options = await settings.$$eval('.wallpaper-option', (els) => els.map((e) => ({
    name: e.querySelector('.wallpaper-name').textContent, why: e.querySelector('.wallpaper-why')?.textContent || '',
    disabled: e.disabled, checked: e.getAttribute('aria-checked'), img: Boolean(e.querySelector('img')), video: Boolean(e.querySelector('video')) })));
  check(options.map((o) => o.name).join(',') === 'Nenhum,Mar,Ondas,Lyric Stage WSS,Cidade', `a lista, com o que vem com o app: ${options.map((o) => o.name).join(', ')}`);
  check(options[3].img && !options[3].disabled && options[3].checked === 'false', 'o Lyric Stage WSS vem com o app, desligado');
  check(options[0].checked === 'true' && options.slice(1).every((o) => o.checked === 'false'), 'nenhum escolhido no começo');
  check(options[1].video && options[2].img, 'miniaturas: um quadro do vídeo e a prévia do web');
  check(options[4].disabled && options[4].why === 'Cena: não roda aqui', `a cena aparece, sem rodar: "${options[4].why}"`);
  check(await settings.$eval('#wallpaper-customize', (b) => b.disabled), 'Personalizar desligado sem wallpaper');
  const thumbsLoaded = await until(() => settings.evaluate(() => {
    const img = document.querySelector('.wallpaper-option img'), v = document.querySelector('.wallpaper-option video');
    return img && img.naturalWidth > 0 && v && v.readyState >= 1;
  }));
  check(thumbsLoaded, 'as miniaturas carregam pelo wss-wallpaper://');
  if (SHOTS) await settings.locator('#wallpaper-card').screenshot({ path: path.join(SHOTS, 'wallpaper-settings.png') });

  // Escolher o web.
  await settings.click('.wallpaper-option:nth-child(3)');
  await settings.waitForSelector('.wallpaper-option:nth-child(3)[aria-checked="true"]', { timeout: 8000 });
  check(!(await settings.$eval('#wallpaper-customize', (b) => b.disabled)), 'escolhido: Personalizar ligado');
  await win.waitForSelector('#wp-layer.wp-ready iframe', { timeout: 10000 });
  check(await until(() => win.evaluate(() => document.documentElement.classList.contains('wp-on'))), 'na sala: o wallpaper no lugar do fundo do tema');
  // O iframe do wallpaper (o que tem o __t do app.js de teste).
  const t = async () => {
    for (const f of win.frames()) {
      if (f === win.mainFrame()) continue;
      const v = await f.evaluate(() => (window.__t ? JSON.parse(JSON.stringify(window.__t)) : null)).catch(() => null);
      if (v) return v;
    }
    return null;
  };
  if (process.env.DEBUG_FRAMES) console.log(win.frames().map((f) => f.url()));
  const ready = await until(async () => { const s = await t(); return s && s.frames > 10 && s.props.cor && s.lib ? s : null; });
  check(Boolean(ready), 'o wallpaper web roda');
  check(ready && ready.props.cor === '0.2 0.6 1' && ready.props.velocidade === 5 && ready.props.titulo === true && ready.props.estilo === 1, `recebe as opções do project.json: ${JSON.stringify(ready && ready.props)}`);
  check(ready && ready.general.some((g) => g.language), 'recebe as opções gerais (idioma)');
  check(ready && ready.lib === 1, 'carrega scripts de fora (web liberada)');
  check(ready && ready.parent === 'bloqueado', `não alcança a sala nem o app (${ready && ready.parent})`);
  const gallery = await until(async () => { const s = await t(); return s && s.gallery !== undefined && s.galleryWorker !== undefined ? s : null; });
  check(gallery && ready.own === 'undefined' && [403, 'bloqueado'].includes(gallery.gallery) && [403, 'bloqueado'].includes(gallery.galleryWorker),
    `a galeria do app fechada para ele e para um worker dele (${gallery && `${gallery.gallery}, ${gallery.galleryWorker}`})`);
  const layer = await win.evaluate(() => {
    const l = document.getElementById('wp-layer'), cs = getComputedStyle(l), f = l.querySelector('iframe');
    return { z: cs.zIndex, pos: cs.position, sandbox: f.getAttribute('sandbox'), events: getComputedStyle(f).pointerEvents };
  });
  check(await win.evaluate(() => document.documentElement.style.getPropertyValue('--wp-dim')) === '0.3', 'escurece 30% por padrão');
  check(layer.sandbox === 'allow-scripts' && layer.pos === 'fixed' && Number(layer.z) < 0, `camada atrás da sala, isolada (${JSON.stringify(layer)})`);

  // O espaço da sala (só no WSS): a área das transmissões e o que cobre o wallpaper.
  const stageBox = () => win.evaluate(() => { const r = document.querySelector('.stage').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }; });
  const lay = await until(async () => { const v = await t(); return v && v.layout ? v : null; });
  const sb = await stageBox();
  check(lay && lay.wssHost === 1 && JSON.stringify(lay.layout.free) === JSON.stringify(sb), `o espaço livre é a área das transmissões (${JSON.stringify(lay && lay.layout.free)} = ${JSON.stringify(sb)})`);
  check(lay && lay.layout.avoid.some((a) => a.kind === 'text'), `desvia do "ninguém transmitindo" (${JSON.stringify(lay && lay.layout.avoid)})`);
  await win.evaluate(() => { document.getElementById('btn-chat').click(); });
  // Aberto sem fixar (desliza por cima da sala): vira algo a evitar.
  // (a posição final, depois da animação de entrada)
  const over = await until(async () => {
    const v = await t();
    const left = await win.evaluate(() => Math.round(document.getElementById('chat').getBoundingClientRect().left));
    const panel = v && v.layout && v.layout.avoid.find((a) => a.kind === 'panel');
    return panel && panel.x === left && v.layout.free.width === sb.width ? v.layout : null;
  });
  check(Boolean(over), `chat aberto sem fixar: desvia dele (${JSON.stringify(over ? over.avoid : (await t()).layout.avoid)})`);
  await win.evaluate(() => { const pin = document.getElementById('btn-chat-pin'); if (pin && !document.getElementById('app').classList.contains('chat-docked')) pin.click(); });
  const docked = await until(async () => { const v = await t(); const s2 = await stageBox(); return v && v.layout && v.layout.free.width < sb.width - 100 && JSON.stringify(v.layout.free) === JSON.stringify(s2) ? v.layout : null; });
  check(Boolean(docked) && !docked.avoid.some((a) => a.kind === 'panel'), `chat fixado: a área livre encolhe e ele sai do que evitar (${JSON.stringify(docked && docked.free)})`);
  await win.evaluate(() => { const pin = document.getElementById('btn-chat-pin'); if (pin && document.getElementById('app').classList.contains('chat-docked')) pin.click(); document.getElementById('btn-chat').click(); });
  check(Boolean(await until(async () => { const v = await t(); return v && v.layout.free.width === sb.width; })), 'desfixado: volta');

  // O som do app: com o wallpaper ouvindo, o tom chega como as 128 barras.
  const heard = await until(async () => { const s = await t(); return s && s.audio > 20 && s.peak > 0.05 ? s : null; }, 10000);
  check(Boolean(heard), `o som do app chega (${heard ? `${heard.audio} quadros, pico ${heard.peak.toFixed(2)}` : 'nada'})`);
  check(heard && heard.len === 128, 'em 128 valores, como no Wallpaper Engine');
  const pcmOn = await until(() => win.evaluate(() => window.__pcm > 0));
  check(pcmOn, 'o app captura o próprio som enquanto o wallpaper ouve');

  // A música do bot: fora da voz, nada.
  await sleep(800);
  let s = await t();
  check(s && s.media.status && s.media.status.enabled === true && !(s.media.props && s.media.props.title), `fora da voz: sem a música (${JSON.stringify(s && s.media.props)})`);
  await win.click('#btn-voice');
  await win.waitForFunction(() => document.getElementById('voice-bar')?.classList.contains('is-joined'), null, { timeout: 15000 });
  s = await until(async () => { const v = await t(); return v && v.media.props && v.media.props.title === 'Música de teste' ? v : null; });
  check(Boolean(s), 'na voz com o bot: a música chega');
  check(s && s.media.props.artist === 'Banda' && s.media.props.albumTitle === 'Disco' && s.media.playback.state === 1, `título, artista, disco e tocando (${JSON.stringify(s && { p: s.media.props, pb: s.media.playback })})`);
  check(s && s.media.timeline && s.media.timeline.duration === 200 && s.media.timeline.position >= 42, `o tempo da música (${JSON.stringify(s && s.media.timeline)})`);
  await bot.nowPlaying({ ...song, position: 60, paused: true });
  check(await until(async () => { const v = await t(); return v && v.media.playback.state === 2; }), 'o bot pausou: pausado no wallpaper');
  await bot.nowPlaying({ ...song, position: 60 });
  check(await until(async () => { const v = await t(); return v && v.media.playback.state === 1; }), 'voltou a tocar');

  // O mouse: o movimento chega; o clique só no fundo vazio.
  const before = (await t()).mouse;
  await win.mouse.move(700, 500); await win.mouse.move(760, 540, { steps: 5 });
  check(await until(async () => (await t()).mouse > before), 'o movimento do mouse chega ao wallpaper');
  if (SHOTS) await win.screenshot({ path: path.join(SHOTS, 'wallpaper-room.png') });

  // Personalizar: fecha as Configurações e abre o painel na sala.
  await settings.click('#wallpaper-customize');
  await win.waitForSelector('#wp-panel', { timeout: 8000 });
  check(await until(async () => !app.windows().some((w) => /settings\.html$/.test(w.url()))), 'Personalizar fecha as Configurações');
  const rows = await win.$$eval('#wp-panel .wp-row label', (ls) => ls.filter((l) => l.offsetParent).map((l) => l.textContent));
  check(['Cor', 'Velocidade', 'Mostrar a música', 'Estilo'].every((n) => rows.includes(n)), `as opções do wallpaper: ${rows.join(', ')}`);
  const tips = await win.$$eval('#wp-panel [title]', (els) => els.length);
  check(tips === 0, 'sem balão nativo no painel');
  const speed = win.locator('#wp-panel .wp-row', { hasText: 'Velocidade' }).locator('input[type=range]');
  await speed.evaluate((r) => { r.value = '9'; r.dispatchEvent(new Event('input', { bubbles: true })); });
  check(await until(async () => (await t()).props.velocidade === 9), 'mexer na opção chega na hora');
  await win.locator('#wp-panel .wp-row', { hasText: 'Mostrar a música' }).locator('input[type=checkbox]').click();
  check(await until(async () => (await t()).props.titulo === false), 'liga e desliga');
  await win.locator('#wp-panel .wp-row', { hasText: 'Estilo' }).locator('select').selectOption('2');
  check(await until(async () => (await t()).props.estilo === 2), 'o combo manda o número');
  if (SHOTS) await win.screenshot({ path: path.join(SHOTS, 'wallpaper-panel.png') });

  // Limite de FPS (em Geral).
  const rate = async () => { const a = (await t()).frames; await sleep(2000); return ((await t()).frames - a) / 2; };
  const free = await rate();
  await win.click('#wp-panel .wp-group-head:has-text("Geral")');
  const dimmer = win.locator('#wp-panel .wp-row', { hasText: 'Escurecer' }).locator('input[type=range]');
  await dimmer.evaluate((r) => { r.value = '50'; r.dispatchEvent(new Event('input', { bubbles: true })); });
  check(await until(() => win.evaluate(() => document.documentElement.style.getPropertyValue('--wp-dim') === '0.5' && getComputedStyle(document.body, '::before').backgroundImage.includes('0.5'))), 'Escurecer muda o escurecido por cima');
  await win.locator('#wp-panel .wp-row', { hasText: 'Limite de FPS' }).locator('select').selectOption('30');
  check(await until(async () => (await t()).general.some((g) => g.fps === 30)), 'o limite vai para o wallpaper');
  await sleep(500);
  const capped = await rate();
  check(capped <= 34 && capped < free, `30 FPS: ${capped.toFixed(0)} quadros/s (sem limite: ${free.toFixed(0)})`);
  await win.locator('#wp-panel .wp-row', { hasText: 'Limite de FPS' }).locator('select').selectOption('0');
  await sleep(500);
  const back = await rate();
  check(back > capped + 5 || free <= 34, `sem limite de novo: ${back.toFixed(0)} quadros/s`);
  await win.keyboard.press('Escape');
  check(await until(() => win.evaluate(() => !document.getElementById('wp-panel'))), 'Esc fecha o painel');
  const saved = await win.evaluate(() => JSON.parse(localStorage.getItem('wss-wallpaper')));
  check(saved.chosen === 'Ondas' && saved.wallpapers.Ondas.props.velocidade === 9, 'a escolha e as opções ficam salvas');

  // Pausa (modo econômico): para de desenhar e de capturar o som.
  await win.evaluate(() => document.documentElement.setAttribute('data-wss-economy', ''));
  check(await until(async () => { const v = await t(); return v.paused[v.paused.length - 1] === true; }), 'modo econômico: o wallpaper pausa');
  await sleep(600);
  const pcm1 = await win.evaluate(() => window.__pcm); const fr1 = (await t()).frames;
  await sleep(1500);
  const pcm2 = await win.evaluate(() => window.__pcm); const fr2 = (await t()).frames;
  check(pcm2 === pcm1, `pausado: o app para de capturar o som (${pcm2 - pcm1} pacotes)`);
  check(fr2 - fr1 <= 3, `pausado: para de desenhar (${fr2 - fr1} quadros)`);
  await win.evaluate(() => document.documentElement.removeAttribute('data-wss-economy'));
  check(await until(async () => { const v = await t(); return v.paused[v.paused.length - 1] === false; }), 'voltou: roda de novo');
  check(await until(() => win.evaluate((n) => window.__pcm > n, pcm2)), 'e o som volta');

  // Na bandeja e minimizado: pausa também (a página não fica "hidden" sozinha no app).
  const room = (fn) => app.evaluate(({ BrowserWindow }, f) => { const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith('http://localhost:3002/') && !/\.html$/.test(x.webContents.getURL())); w[f](); }, fn);
  const lastPaused = async () => { const v = await t(); return v.paused[v.paused.length - 1]; };
  await room('hide');
  check(await until(async () => (await lastPaused()) === true), 'na bandeja: pausa');
  await room('show');
  check(await until(async () => (await lastPaused()) === false), 'aberto de novo: volta');
  await room('minimize');
  const minimized = await until(async () => (await lastPaused()) === true);
  await room('restore');
  check(minimized && await until(async () => (await lastPaused()) === false), 'minimizado: pausa; restaurado: volta');

  // O vídeo.
  settings = await appSettings(app, win, 'appearance');
  await settings.waitForSelector('.wallpaper-option:nth-child(2)', { timeout: 10000 });
  await settings.click('.wallpaper-option:nth-child(2)');
  await win.waitForSelector('#wp-layer.wp-ready video', { timeout: 10000 });
  const video = await until(() => win.evaluate(async () => {
    const v = document.querySelector('#wp-layer video');
    const t0 = v.currentTime; await new Promise((r) => setTimeout(r, 600));
    return v.currentTime > t0 ? { src: v.src, muted: v.muted, loop: v.loop } : null;
  }));
  check(video && /^wss-wallpaper:\/\/local\/Mar\.mp4$/.test(video.src) && video.muted && video.loop, `o vídeo roda mudo e em loop (${JSON.stringify(video)})`);
  check(!(await win.$('#wp-layer iframe')), 'o web saiu');
  await sleep(800);
  const pcm3 = await win.evaluate(() => window.__pcm); await sleep(1200);
  check(await win.evaluate((n) => window.__pcm === n, pcm3), 'sem wallpaper ouvindo: sem captura do som');
  if (SHOTS) await win.screenshot({ path: path.join(SHOTS, 'wallpaper-video.png') });

  // Nenhum.
  await settings.click('.wallpaper-option:nth-child(1)');
  check(await until(() => win.evaluate(() => !document.querySelector('#wp-layer video, #wp-layer iframe') && !document.documentElement.classList.contains('wp-on'))), 'Nenhum: volta o fundo do tema');
  check(await settings.$eval('#wallpaper-customize', (b) => b.disabled), 'e Personalizar desliga');

  // Fora da pasta, nada.
  const outside = await win.evaluate(async () => {
    const one = (u) => fetch(u).then((r) => r.status, () => 'erro');
    return [await one('wss-wallpaper://local/%2e%2e/config.json'), await one(`wss-wallpaper://pick/${encodeURIComponent('/etc/hostname')}`)];
  });
  check(outside.every((x) => x === 403 || x === 404 || x === 'erro'), `fora da pasta e do que você escolheu: nada (${outside.join(', ')})`);

  check(!errors.length, `sem erros (${errors.join(' | ')})`);
  await app.close();
  await bot.leaveVoice().catch(() => {});
  bot.close?.();
  lib.close();
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

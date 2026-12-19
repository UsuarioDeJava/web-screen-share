// Câmera e microfone no app do PC, de ponta a ponta: a Ana (app, câmera e microfone de mentira
// do Chromium) liga a câmera do PC e o Bruno (navegador) vê, com a etiqueta Câmera; a tela
// (captura nativa) e a câmera no ar juntas; troca o microfone com a voz ligada; e a câmera do
// celular (WSS Mobile de mentira, que abre a câmera sem perguntar), que gira no meio: de
// 1280 × 720 para 720 × 1280 pelo replaceTrack, como o celular de verdade.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const ROOT = path.resolve(__dirname, '..', '..');
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PC = 'http://127.0.0.1:38218';
const SHOTS = process.env.SHOTS || '/tmp';

function call(pathname, { method = 'GET', body, token, client } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (client) headers['X-Client'] = client;
  return fetch(PC + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }).then(async (r) => ({ status: r.status, text: await r.text() }));
}
function events(token, onMsg) {
  return new Promise((resolve, reject) => {
    const req = http.get(PC + '/mobile/events', { headers: { Authorization: `Bearer ${token}` } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`events ${res.statusCode}`)); return; }
      let buf = ''; res.setEncoding('utf8');
      res.on('data', (chunk) => { buf += chunk; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const b = buf.slice(0, i); buf = buf.slice(i + 2); if (b.startsWith('data: ')) onMsg(JSON.parse(b.slice(6))); } });
      resolve(req);
    });
    req.on('error', reject);
  });
}
// Quadros do Bruno: [{ name, tag, playing }].
const brunoTiles = (bruno) => bruno.evaluate(() => [...document.querySelectorAll('.tile')].filter((t) => !t.hidden).map((t) => {
  const v = t.querySelector('video');
  return { name: t.querySelector('.tile-name')?.textContent || '', tags: [...t.querySelectorAll('.tag')].map((x) => x.textContent).join(','), playing: Boolean(v && v.readyState >= 2 && v.videoWidth > 0 && v.currentTime > 0.2) };
}));
const waitTiles = async (bruno, fn, ms = 25000) => { const t = Date.now(); let last; while (Date.now() - t < ms) { last = await brunoTiles(bruno); if (fn(last)) return last; await sleep(400); } return last; };

(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const bruno = await (await browser.newContext()).newPage();
  await bruno.goto('http://localhost:3002/'); await bruno.fill('#nick', 'Bruno'); await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-cam-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--use-fake-device-for-media-stream', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', WSS_FORCE_OVERLAY: '1', WSS_FAKE_WINDOW_AUDIO: '1',
      WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste' } });
  const win = await app.firstWindow();
  const errors = []; win.on('pageerror', (e) => errors.push(e.message));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1500);

  // Câmera do PC.
  check(await win.isVisible('#btn-camera'), 'botão Câmera na barra (app)');
  check(!(await bruno.isVisible('#btn-camera')), 'no navegador, sem o botão Câmera');
  await win.click('#btn-camera');
  await win.waitForFunction(() => document.querySelectorAll('#camera-select option').length > 0 && document.getElementById('camera-select').value);
  const cams = await win.evaluate(() => [...document.querySelectorAll('#camera-select option')].map((o) => o.textContent));
  check(cams.length >= 1 && !/Nenhuma/.test(cams[0]), `câmeras do PC na lista (${cams})`);
  const mics = await win.evaluate(() => [...document.querySelectorAll('#mic-select option')].map((o) => o.textContent));
  check(mics.length >= 2, `microfones na lista (${mics})`);
  await win.screenshot({ path: path.join(SHOTS, 'camera-dialog.png') });
  await win.click('#camera-toggle');
  await win.waitForFunction(() => !document.getElementById('media-dialog').open, null, { timeout: 15000 }).catch(() => {});
  check(await win.evaluate(() => document.getElementById('btn-camera').classList.contains('active')), 'câmera ligada (botão aceso)');
  let tiles = await waitTiles(bruno, (t) => t.some((x) => x.name.includes('Ana') && /Câmera/.test(x.tags) && x.playing));
  check(tiles.some((x) => x.name.includes('Ana') && /Câmera/.test(x.tags) && x.playing), `o Bruno vê a câmera da Ana, com a etiqueta Câmera (${JSON.stringify(tiles)})`);
  const own = await win.waitForFunction(() => [...document.querySelectorAll('.tile')].some((t) => t.dataset.obsRoute === 'local' && t.querySelector('video')?.videoWidth > 0), null, { timeout: 10000 }).then(() => true, () => false);
  const ownStats = await win.evaluate(() => { const t = [...document.querySelectorAll('.tile')].find((x) => x.dataset.obsRoute === 'local'); return t ? !((tile) => { tile.querySelector('.more-btn').click(); const labels = [...document.querySelectorAll('.img-menu:not(.is-leaving) .img-menu-label')].map((n) => n.textContent); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return labels; })(t).includes('Estatísticas da conexão') : null; });
  check(ownStats === true, 'a prévia da própria câmera não tem o botão de estatísticas');
  check(own, 'a prévia da própria câmera vem direto dela');

  // A tela junto (captura nativa, pelo outro repasse).
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.group[data-kind="screen"] .source', { timeout: 20000 });
  await picker.locator('.group[data-kind="screen"] .source').first().click();
  await picker.click('#share');
  tiles = await waitTiles(bruno, (t) => t.filter((x) => x.name.includes('Ana') && x.playing).length >= 2, 30000);
  check(tiles.filter((x) => x.name.includes('Ana') && x.playing).length >= 2, `câmera e tela da Ana no ar juntas (${JSON.stringify(tiles)})`);
  await bruno.screenshot({ path: path.join(SHOTS, 'camera-bruno.png') });

  // Microfone: entra na voz e troca.
  await win.click('#btn-voice'); await sleep(1500);
  await win.click('#btn-voice-devices');
  await win.waitForFunction(() => document.querySelectorAll('#mic-select option').length >= 2);
  const second = await win.evaluate(() => document.querySelectorAll('#mic-select option')[2]?.value || document.querySelectorAll('#mic-select option')[1].value);
  await win.selectOption('#mic-select', second); await sleep(1200);
  check(await win.evaluate(() => localStorage.getItem('wss-voice-mic')), 'microfone escolhido fica salvo');
  check(!(await win.evaluate(() => [...document.querySelectorAll('#notices .notice')].some((t) => /microfone/i.test(t.textContent)))), 'trocou sem erro');
  await win.keyboard.press('Escape');

  // Desliga a câmera do PC: some pro Bruno.
  await win.click('#btn-camera'); await win.click('#camera-toggle');
  tiles = await waitTiles(bruno, (t) => !t.some((x) => /Câmera/.test(x.tags)), 15000);
  check(!tiles.some((x) => /Câmera/.test(x.tags)), 'desligou: a câmera some pro Bruno (a tela continua)');
  check(tiles.some((x) => x.name.includes('Ana')), 'a tela da Ana continua no ar');
  await win.keyboard.press('Escape').catch(() => {});

  // Câmera do celular: pareia e liga pelo PC, sem confirmar nada no celular.
  await win.keyboard.press('Control+Comma'); await sleep(1500);
  const pairing = await app.evaluate(async ({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => /settings\.html/.test(w.getURL()));
    return wc.executeJavaScript('window.desktopSettings.mobilePairing().then((v) => v.url)');
  });
  await app.evaluate(async ({ webContents }) => { const wc = webContents.getAllWebContents().find((w) => /settings\.html/.test(w.getURL())); return wc.executeJavaScript('window.desktopSettings.close && window.desktopSettings.close()'); }).catch(() => {});
  await win.keyboard.press('Escape').catch(() => {});
  const code = new URL(pairing.replace('wssmobile://', 'http://x/')).searchParams.get('c');
  const { token } = JSON.parse((await call('/mobile/pair', { method: 'POST', body: { device: 'Moto G', code } })).text);
  const phone = await (await browser.newContext()).newPage();
  await phone.goto('http://localhost:3002/health').catch(() => {});
  let client = null; const got = [];
  await phone.exposeFunction('toPc', (msg) => call('/mobile/send', { method: 'POST', token, client, body: msg }));
  await phone.evaluate(() => {
    window.peers = {}; window.facing = null;
    window.onCamera = async (m) => { window.facing = m.on ? m.facing : null; if (!m.on && window.cam) { window.cam.getTracks().forEach((t) => t.stop()); window.cam = null; } };
    window.onRtc = async (m) => {
      let pc = window.peers[m.id];
      if (m.close) { if (pc) pc.close(); delete window.peers[m.id]; return; }
      if (m.sdp) {
        pc = window.peers[m.id] = new RTCPeerConnection({ iceServers: [] });
        pc.onicecandidate = (e) => { if (e.candidate) { const c = e.candidate.toJSON(); c.candidate = c.candidate.replace(/[0-9a-z-]+\.local/i, '127.0.0.1'); window.toPc({ type: 'rtc', id: m.id, candidate: c }); } };
        await pc.setRemoteDescription(m.sdp);
        if (m.id === 'camera') {
          // O celular abre a câmera sozinho (a permissão já foi dada no app).
          window.cam = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
          const tr = pc.getTransceivers().find((t) => t.receiver.track.kind === 'video');
          await tr.sender.replaceTrack(window.cam.getVideoTracks()[0]); tr.direction = 'sendonly';
        }
        await pc.setLocalDescription(await pc.createAnswer());
        window.toPc({ type: 'rtc', id: m.id, sdp: pc.localDescription.toJSON() });
      } else if (m.candidate && pc) await pc.addIceCandidate(m.candidate).catch(() => {});
    };
  });
  const stream = await events(token, (msg) => {
    got.push(msg);
    if (msg.type === 'hello') client = msg.client;
    if (msg.type === 'rtc') phone.evaluate((m) => window.onRtc(m), msg).catch(() => {});
    if (msg.type === 'camera') phone.evaluate((m) => window.onCamera(m), msg).catch(() => {});
  });
  while (!client) await sleep(100);
  await call('/mobile/send', { method: 'POST', token, client, body: { type: 'hello', features: ['camera'] } });
  await sleep(800);
  await win.click('#btn-camera');
  await win.waitForFunction(() => [...document.querySelectorAll('#camera-select option')].some((o) => o.textContent.includes('Moto G')), null, { timeout: 8000 }).catch(() => {});
  const phoneOptions = await win.evaluate(() => [...document.querySelectorAll('#camera-select option')].filter((o) => o.value.startsWith('phone:')).map((o) => o.textContent));
  check(phoneOptions.length === 2, `câmera do celular na lista, de frente e de trás (${phoneOptions})`);
  const backValue = await win.evaluate(() => [...document.querySelectorAll('#camera-select option')].find((o) => o.value.endsWith(':environment'))?.value);
  await win.selectOption('#camera-select', backValue);
  await win.click('#camera-toggle');
  tiles = await waitTiles(bruno, (t) => t.some((x) => /Câmera/.test(x.tags) && x.playing));
  check(tiles.some((x) => x.name.includes('Ana') && /Câmera/.test(x.tags) && x.playing), 'o Bruno vê a câmera do celular da Ana');
  check(await phone.evaluate(() => window.facing) === 'environment', 'o celular abriu a câmera de trás, sem perguntar');
  // O celular gira: troca a faixa por outra de outro tamanho, no meio da conexão.
  const rotate = (w, h) => phone.evaluate(async ([w, h]) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    let n = 0; clearInterval(window.paint);
    window.paint = setInterval(() => { n += 1; g.fillStyle = `hsl(${(n * 7) % 360} 70% 45%)`; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.fillRect((n * 9) % (w - 40), h / 2 - 20, 40, 40); }, 33);
    const tr = window.peers.camera.getTransceivers().find((t) => t.receiver.track.kind === 'video');
    await tr.sender.replaceTrack(c.captureStream(30).getVideoTracks()[0]);
  }, [w, h]);
  // A câmera num quadro da página: o tamanho, se anda e como encaixa.
  const camSize = (page) => page.evaluate(async () => {
    const t = [...document.querySelectorAll('.tile')].find((x) => !x.hidden && /Câmera/.test([...x.querySelectorAll('.tag')].map((y) => y.textContent).join(',')));
    const v = t && t.querySelector('video');
    if (!v) return null;
    const t0 = v.currentTime;
    await new Promise((r) => setTimeout(r, 1200));
    return { w: v.videoWidth, h: v.videoHeight, moving: v.currentTime - t0 > 0.5, fit: getComputedStyle(v).objectFit };
  });
  const camWait = async (page, fn, ms = 20000) => { const t = Date.now(); let last = null; while (Date.now() - t < ms) { last = await camSize(page); if (last && fn(last)) return last; await sleep(300); } return last; };
  await rotate(1280, 720);
  let size = await camWait(bruno, (x) => x.w === 1280 && x.moving);
  check(size && size.w === 1280 && size.h === 720 && size.moving, `celular deitado: o Bruno vê 1280 × 720, andando (${JSON.stringify(size)})`);
  await rotate(720, 1280);
  size = await camWait(bruno, (x) => x.h > x.w && x.moving);
  check(size && size.w === 720 && size.h === 1280 && size.moving, `celular em pé: a imagem gira no meio e continua andando (${JSON.stringify(size)})`);
  check(size && size.fit === 'contain', `e cabe no quadro sem esticar (${size && size.fit})`);
  const ownCam = await camWait(win, (x) => x.h > x.w && x.moving, 8000);
  if (ownCam) check(ownCam.h > ownCam.w && ownCam.fit === 'contain', `no PC da Ana, a câmera em pé, sem esticar (${JSON.stringify(ownCam)})`);
  else console.log('(sem quadro da própria câmera no PC da Ana)');
  await rotate(1280, 720);
  size = await camWait(bruno, (x) => x.w > x.h && x.moving);
  check(size && size.w === 1280 && size.moving, `deitou de novo: volta a 1280 × 720 (${JSON.stringify(size)})`);
  const state = got.filter((m) => m.type === 'state').at(-1);
  check(state && state.camera && state.camera.on && state.camera.phone === client, 'estado pro celular: câmera dele no ar');
  // O celular desliga a câmera: a do PC para junto.
  await call('/mobile/send', { method: 'POST', token, client, body: { type: 'camera', on: false } });
  tiles = await waitTiles(bruno, (t) => !t.some((x) => /Câmera/.test(x.tags)), 15000);
  check(!tiles.some((x) => /Câmera/.test(x.tags)), 'o celular desligou: a câmera sai da sala');
  check(!(await win.evaluate(() => document.getElementById('btn-camera').classList.contains('active'))), 'botão da câmera apagado');
  check(errors.length === 0, `sem erro na sala (${errors})`);

  stream.destroy();
  await app.close(); await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

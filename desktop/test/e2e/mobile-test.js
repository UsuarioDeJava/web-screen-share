// WSS Mobile de ponta a ponta: o app do PC (Electron) na sala com a Ana, o Bruno transmitindo
// pelo navegador, e um "celular" de mentira: o lado nativo é este Node (HTTP na porta 38218,
// como o PcLink.kt) e o WebView é uma página do Chromium (WebRTC). Pareia pelo QR, recebe o
// estado e o chat, manda mensagem (sai como a Ana), responde o Bruno, recebe os erros de editar
// e reagir, assiste a transmissão do Bruno e põe a voz no celular (com "Apertar para falar"
// configurado no PC: o celular não tem tecla, a voz passa mesmo assim).
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const fakeCapture = require('./fake-capture.js');
const ROOT = path.resolve(__dirname, '..', '..');
const { io } = require(path.resolve(ROOT, '..', 'bots', 'node_modules', 'socket.io-client'));
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PC = 'http://127.0.0.1:38218';

function call(pathname, { method = 'GET', body, token, client } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (client) headers['X-Client'] = client;
  return fetch(PC + pathname, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
    .then(async (r) => ({ status: r.status, text: await r.text() }));
}
function events(token, onMsg) {
  return new Promise((resolve, reject) => {
    const req = http.get(PC + '/mobile/events', { headers: { Authorization: `Bearer ${token}` } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); reject(new Error(`events ${res.statusCode}`)); return; }
      let buf = ''; res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buf += chunk; let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          if (block.startsWith('data: ')) onMsg(JSON.parse(block.slice(6)));
        }
      });
      resolve(req);
    });
    req.on('error', reject);
  });
}

(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  // Bruno transmite pelo navegador.
  const brunoCtx = await browser.newContext(); await brunoCtx.addInitScript(fakeCapture);
  const bruno = await brunoCtx.newPage();
  await bruno.goto('http://localhost:3002/'); await bruno.fill('#nick', 'Bruno'); await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');
  await bruno.click('#btn-share'); await sleep(1500);
  await bruno.click('#btn-voice'); await sleep(1500);

  // Ana no app do PC.
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-mobile-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--use-fake-device-for-media-stream', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const win = await app.firstWindow();
  await win.waitForSelector('#login-form', { timeout: 20000 });
  // Apertar para falar no T, no PC.
  await win.evaluate(() => localStorage.setItem('wss-keys', JSON.stringify({ ptt: 'KeyT' })));
  await win.reload(); await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1500);
  check((await call('/mobile').catch(() => ({ status: 0 }))).status === 0, 'sem celular pareado nem QR, a porta fica fechada');

  // Configurações > Conexão: o QR (o código vem no endereço).
  await win.keyboard.press('Control+Comma'); await sleep(1500);
  const pairing = await app.evaluate(async ({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => /settings\.html/.test(w.getURL()));
    return wc ? wc.executeJavaScript('window.desktopSettings.mobilePairing().then((v) => ({ url: v.url, inRoom: v.inRoom, qr: Boolean(v.qr) }))') : null;
  });
  check(pairing && pairing.inRoom && pairing.qr, `QR na tela (${pairing && pairing.url})`);
  const code = new URL(pairing.url.replace('wssmobile://', 'http://x/')).searchParams.get('c');
  const found = await call('/mobile');
  check(found.status === 200 && JSON.parse(found.text).app === 'wss-mobile', 'GET /mobile acha o PC');
  const paired = await call('/mobile/pair', { method: 'POST', body: { device: 'Moto G', code } });
  check(paired.status === 200, `pareou pelo QR (${paired.status})`);
  const { token } = JSON.parse(paired.text);

  // O "WebView": WebRTC numa página; a sinalização passa por este Node.
  const phone = await (await browser.newContext()).newPage();
  await phone.goto('http://localhost:3002/health').catch(() => {});
  const got = [];
  let client = null;
  const toPc = (msg) => call('/mobile/send', { method: 'POST', token, client, body: msg });
  await phone.exposeFunction('toPc', (msg) => toPc(msg));
  await phone.evaluate(() => {
    window.peers = {}; window.media = {};
    window.onRtc = async (m) => {
      let pc = window.peers[m.id];
      if (m.close) { if (pc) pc.close(); delete window.peers[m.id]; return; }
      if (m.sdp) {
        pc = window.peers[m.id] = new RTCPeerConnection({ iceServers: [] });
        pc.onicecandidate = (e) => { if (e.candidate) { const c = e.candidate.toJSON(); c.candidate = c.candidate.replace(/[0-9a-z-]+\.local/i, '127.0.0.1'); window.toPc({ type: 'rtc', id: m.id, candidate: c }); } };
        pc.ontrack = (e) => { window.media[m.id] = window.media[m.id] || new MediaStream(); window.media[m.id].addTrack(e.track); };
        if (m.id === 'voice') pc.ontrack = (e) => { window.media.voice = new MediaStream([e.track]); };
        await pc.setRemoteDescription(m.sdp);
        if (m.id === 'voice') {
          // O microfone do celular: um tom.
          const ac = new AudioContext(); const osc = ac.createOscillator(); const dest = ac.createMediaStreamDestination(); osc.connect(dest); osc.start();
          const tr = pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio');
          await tr.sender.replaceTrack(dest.stream.getAudioTracks()[0]); tr.direction = 'sendrecv';
        }
        const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
        window.toPc({ type: 'rtc', id: m.id, sdp: pc.localDescription.toJSON() });
      } else if (m.candidate && pc) await pc.addIceCandidate(m.candidate).catch(() => {});
    };
    window.videoSize = (id) => new Promise((resolve) => {
      const v = document.createElement('video'); v.muted = true; v.srcObject = window.media[id]; document.body.append(v); v.play();
      setTimeout(() => resolve([v.videoWidth, v.videoHeight, v.currentTime]), 2500);
    });
  });
  const stream = await events(token, (msg) => {
    got.push(msg);
    if (msg.type === 'hello') client = msg.client;
    if (msg.type === 'rtc') phone.evaluate((m) => window.onRtc(m), msg).catch(() => {});
  });
  const wait = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(100); } return null; };
  check(await wait(() => client), 'hello com o id da conexão');
  await toPc({ type: 'hello' });
  const state = await wait(() => got.find((m) => m.type === 'state'));
  check(state && state.me && state.me.name === 'Ana', 'estado: é a Ana');
  check(state && state.room && state.room.name && (state.features || []).includes('chat-reply'),
    `estado: a sala e o responder (${JSON.stringify(state && { room: state.room, features: state.features })})`);
  const brunoStream = state && state.streams.find((s) => s.name === 'Bruno');
  check(Boolean(brunoStream), `estado: a transmissão do Bruno (${JSON.stringify(state && state.streams)})`);
  check(Boolean(await wait(() => got.find((m) => m.type === 'chat'))), 'chat: o histórico');
  const settingsDevices = await app.evaluate(async ({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => /settings\.html/.test(w.getURL()));
    return wc.executeJavaScript('window.desktopSettings.mobileDevices()');
  });
  check(settingsDevices.length === 1 && settingsDevices[0].connected, 'Configurações: "Moto G · conectado"');

  // Chat pelo celular: sai como a Ana.
  const sent = await toPc({ type: 'emit', event: 'chat:send', data: 'oi do celular', ref: 'r1' });
  check(sent.status === 204, 'mandou o chat');
  check(Boolean(await wait(() => got.find((m) => m.type === 'reply' && m.ref === 'r1' && !m.error))), 'resposta do chat');
  check(Boolean(await wait(() => got.find((m) => m.type === 'room' && m.event === 'chat:message' && m.data.text === 'oi do celular' && m.data.name === 'Ana'))), 'o celular recebe a mensagem da sala');
  check(await bruno.waitForFunction(() => [...document.querySelectorAll('#chat-list li')].some((li) => li.textContent.includes('oi do celular') && li.textContent.includes('Ana')), null, { timeout: 8000 }).then(() => true, () => false),
    'o Bruno vê a mensagem como da Ana');

  // Responder pelo celular; os erros de editar e reagir chegam a ele. A Cris (um cliente da
  // sala por fora) pergunta.
  const cris = io('http://localhost:3002', { transports: ['websocket'] });
  await new Promise((r) => cris.on('connect', r));
  await new Promise((r) => cris.emit('join', { name: 'Cris' }, r));
  await new Promise((r) => cris.emit('chat:send', 'pergunta da Cris', r));
  const asked = await wait(() => got.find((m) => m.type === 'room' && m.event === 'chat:message' && m.data.text === 'pergunta da Cris'));
  check(Boolean(asked), 'o celular recebe a mensagem da Cris');
  if (asked) {
    await toPc({ type: 'emit', event: 'chat:send', data: { text: 'resposta do celular', replyTo: asked.data.id }, ref: 'r2' });
    const answered = await wait(() => got.find((m) => m.type === 'room' && m.event === 'chat:message' && m.data.text === 'resposta do celular'));
    check(answered && answered.data.replyTo && answered.data.replyTo.id === asked.data.id, `responder: a resposta sai presa à mensagem da Cris (${JSON.stringify(answered && answered.data.replyTo)})`);
    await toPc({ type: 'emit', event: 'chat:edit', data: { id: asked.data.id, text: 'mudei' }, ref: 'r3' });
    const edit = await wait(() => got.find((m) => m.type === 'reply' && m.ref === 'r3'));
    check(edit && edit.error === 'Você só pode editar as suas mensagens.', `editar a mensagem da Cris: o erro chega ao celular (${JSON.stringify(edit)})`);
    await toPc({ type: 'emit', event: 'chat:react', data: { id: asked.data.id, emoji: '👍' }, ref: 'r4' });
    const react = await wait(() => got.find((m) => m.type === 'reply' && m.ref === 'r4'));
    check(react && react.ok === true && react.on === true, `reagir: a resposta do servidor chega ao celular (${JSON.stringify(react)})`);
    await toPc({ type: 'emit', event: 'chat:react', data: { id: 999999999, emoji: '👍' }, ref: 'r5' });
    const gone = await wait(() => got.find((m) => m.type === 'reply' && m.ref === 'r5'));
    check(gone && gone.error === 'Essa mensagem não está mais no chat.', `reagir numa mensagem que não existe: o erro chega ao celular (${JSON.stringify(gone)})`);
  }
  cris.close();

  // Assistir a transmissão do Bruno pelo celular.
  if (brunoStream) {
    await toPc({ type: 'watch', stream: brunoStream.id, on: true });
    const ok = await phone.waitForFunction((id) => window.peers[`stream:${id}`]?.connectionState === 'connected', brunoStream.id, { timeout: 15000 }).then(() => true, () => false);
    check(ok, 'WebRTC com o PC conectado');
    const size = await phone.evaluate((id) => window.videoSize(`stream:${id}`), brunoStream.id);
    check(size[0] > 0 && size[2] > 0.5, `vídeo chegando no celular (${size})`);
    check(await phone.evaluate((id) => window.media[`stream:${id}`].getAudioTracks().length > 0, brunoStream.id), 'com o som');
    await toPc({ type: 'watch', stream: brunoStream.id, on: false });
  }

  // Voz no celular (o Bruno também na voz, com o microfone de mentira do Chromium).
  await toPc({ type: 'voice', action: 'join' });
  check(Boolean(await wait(() => got.filter((m) => m.type === 'state').some((m) => m.voice.joined))), 'entrou na voz pelo celular');
  await sleep(2500);
  console.log('antes do celular: bruno', JSON.stringify(await bruno.evaluate(() => [...document.querySelectorAll('audio')].map((x) => x.srcObject ? x.srcObject.getTracks().map((t) => t.kind + ':' + t.readyState + ':' + t.muted) : null))));
  await toPc({ type: 'voice', action: 'phone', on: true });
  const voiceOk = await phone.waitForFunction(() => window.peers.voice?.connectionState === 'connected' && window.media.voice, null, { timeout: 15000 }).then(() => true, () => false);
  check(voiceOk, 'voz: conexão com o celular');
  check(Boolean(await wait(() => got.filter((m) => m.type === 'state').some((m) => m.voice.phone))), 'estado: voz no celular');
  // O tom de 440 Hz do "microfone do celular" chega no Bruno como voz da Ana.
  await sleep(3000);
  const heard = await bruno.evaluate(async () => {
    const a = [...document.querySelectorAll('audio')].find((x) => x.srcObject && x.srcObject.getAudioTracks().length);
    if (!a) return null;
    const ctx = new AudioContext(); const src = ctx.createMediaStreamSource(a.srcObject); const an = ctx.createAnalyser(); an.fftSize = 8192; src.connect(an);
    await new Promise((r) => setTimeout(r, 1500));
    const bins = new Float32Array(an.frequencyBinCount); an.getFloatFrequencyData(bins);
    let best = 1; for (let i = 1; i < bins.length; i += 1) if (bins[i] > bins[best]) best = i;
    return Math.round((best * ctx.sampleRate) / an.fftSize);
  });
  check(heard && Math.abs(heard - 440) < 15, `com "Apertar para falar" no PC, o Bruno ouve o microfone do celular (${heard} Hz)`);
  if (!heard) console.log('debug bruno', JSON.stringify(await bruno.evaluate(() => ({ audios: [...document.querySelectorAll('audio')].map((x) => ({ src: Boolean(x.srcObject), tracks: x.srcObject ? x.srcObject.getTracks().map((t) => t.kind + ':' + t.readyState) : [] })), voiceUsers: [...document.querySelectorAll('#user-list li')].map((li) => li.textContent.trim().slice(0, 40)) }))),
    'ana', JSON.stringify(await win.evaluate(() => ({ audios: document.querySelectorAll('audio').length, voiceBtn: document.getElementById('btn-voice').textContent }))));
  const pcQuiet = await win.evaluate(() => [...document.querySelectorAll('audio')].filter((a) => a.srcObject).every((a) => a.muted));
  check(pcQuiet, 'com a voz no celular, o PC não toca a voz');
  const phoneHears = await phone.evaluate(async () => {
    const ctx = new AudioContext(); const src = ctx.createMediaStreamSource(window.media.voice); const an = ctx.createAnalyser(); src.connect(an);
    // O microfone de mentira do Chromium dá bipes curtos: mede várias vezes em 2,5 s e fica
    // com o maior (uma medida só, de ~43 ms, pode cair entre dois bipes).
    let best = 0;
    for (let i = 0; i < 50; i += 1) {
      await new Promise((r) => setTimeout(r, 50));
      const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d);
      best = Math.max(best, Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length));
    }
    return best;
  });
  check(phoneHears > 0.001, `o celular ouve a voz do Bruno (rms ${phoneHears.toFixed(4)})`);
  if (!(phoneHears > 0.001)) console.log('debug ana', JSON.stringify(await win.evaluate(() => [...document.querySelectorAll('audio')].map((x) => ({ paused: x.paused, muted: x.muted, ready: x.readyState, tracks: x.srcObject ? x.srcObject.getAudioTracks().map((t) => t.readyState + ':' + t.muted + ':' + t.enabled) : null })))),
    'bruno', JSON.stringify(await bruno.evaluate(() => ({ voice: document.getElementById('btn-voice').textContent, mic: document.getElementById('btn-mic')?.getAttribute('aria-label') }))));
  await toPc({ type: 'voice', action: 'phone', on: false });
  await toPc({ type: 'voice', action: 'leave' });
  check(Boolean(await wait(() => { const s = got.filter((m) => m.type === 'state').at(-1); return s && !s.voice.joined && !s.voice.phone; })), 'saiu da voz');

  // Remover nas Configurações derruba o celular.
  await app.evaluate(async ({ webContents }, id) => {
    const wc = webContents.getAllWebContents().find((w) => /settings\.html/.test(w.getURL()));
    return wc.executeJavaScript(`window.desktopSettings.mobileRemove(${JSON.stringify(id)})`);
  }, settingsDevices[0].id);
  check(Boolean(await wait(() => got.find((m) => m.type === 'bye' && /removido/.test(m.reason)))), 'Remover: o celular recebe bye');
  const after = await call('/mobile/events', { token }).catch(() => ({ status: 'fechada' }));
  check(after.status === 401 || after.status === 'fechada', `removido: o token não vale mais (${after.status})`);

  stream.destroy();
  await app.close(); await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// O repasse do app (OBS e captura nativa) aguenta quedas: (1) o servidor de mídia derruba a
// sessão do repasse: o app publica de novo sozinho, avisa no log, e quem assiste volta a ver;
// (2) o servidor da sala reinicia (o socket cai e a credencial muda): o OBS continua ligado no
// app e a transmissão volta, agora no caminho novo. Em nenhum dos dois o OBS desconecta.
// (3) com a câmera do PC no ar, o servidor reinicia de novo: a câmera continua ligada e volta.
// Precisa do obs-env.sh (MediaMTX e o servidor na porta 3002).
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { execSync, spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const REPO = path.resolve(ROOT, '..');
const rtc = require(path.join(ROOT, 'node_modules/node-datachannel'));
const { H264Packetizer } = require(path.join(ROOT, 'shared/native-video/rtp-repair.cjs'));
const H264 = path.join(__dirname, 'game/test.h264');
const OUT = process.env.WSS_E2E_OUT || '/tmp/wss-e2e';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readLog = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'activity-log.json'), 'utf8')).rows.map((r) => r.message); } catch { return []; } };
const API = { Authorization: 'Basic ' + Buffer.from('web-screen-share:testpass').toString('base64') };
const livePaths = async () => { try { const j = await (await fetch('http://127.0.0.1:9997/v3/paths/list', { headers: API })).json(); return j.items.filter((p) => p.available).map((p) => p.name); } catch { return []; } };

function annexB(bytes) { const s = []; for (let i = 0; i + 2 < bytes.length; i += 1) if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) { s.push(i + 3); i += 2; } return s.map((at, k) => { let end = k + 1 < s.length ? s[k + 1] - 3 : bytes.length; while (end > at && bytes[end - 1] === 0) end -= 1; return bytes.subarray(at, end); }); }
function frames(file) { const out = []; let p = []; for (const nal of annexB(fs.readFileSync(file))) { p.push(Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from(nal)])); const t = nal[0] & 31; if (t === 1 || t === 5) { out.push(Buffer.concat(p)); p = []; } } return out; }

// Reinicia só o servidor da sala (o MediaMTX continua), com a mesma linha do obs-env.sh.
function restartRoomServer() {
  try { execSync('pkill -f "^node server/index.js"'); } catch {}
  const env = { ...process.env, ACCOUNTS: process.env.WSS_ACCOUNTS || '', DATA_DIR: process.env.WSS_DATA_DIR || `${OUT}/data`, PORT: '3002',
    MEDIAMTX_WEBRTC_URL: 'http://127.0.0.1:8889', MEDIAMTX_API_URL: 'http://127.0.0.1:9997', MEDIAMTX_API_AUTH: 'web-screen-share:testpass', LOCAL_TURN_SECRET: 'test' };
  const log = fs.openSync(`${OUT}/server.log`, 'a');
  spawn('node', ['server/index.js'], { cwd: REPO, env, detached: true, stdio: ['ignore', log, log] }).unref();
}
// A Bia vê o quadro da Ana tocando (o vídeo andando)?
const biaPlaying = (bia, timeout) => bia.waitForFunction(() => [...document.querySelectorAll('.tile')].some((t) => {
  const v = t.querySelector('video');
  if (!v || v.readyState < 2 || !v.videoWidth) return false;
  const mark = Number(t.dataset.e2eMark || '-1');
  t.dataset.e2eMark = String(v.currentTime);
  return mark >= 0 && v.currentTime > mark;
}), null, { timeout, polling: 700 }).then(() => true, () => false);

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-relay-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--use-fake-device-for-media-stream', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1500);
  const obs = await win.evaluate(() => window.wssRoomSettings.read('obs'));

  // O "OBS" no repasse do app.
  const pc = new rtc.PeerConnection('obs', { iceServers: [], disableAutoNegotiation: true, forceMediaTransport: true });
  const v = new rtc.Video('video', 'SendOnly'); v.addH264Codec(96, 'level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f'); v.addSSRC(1111, 'obs', 'obs', 'video');
  const video = pc.addTrack(v); const vcfg = new rtc.RtpPacketizationConfig(1111, 'obs', 96, 90000); video.setMediaHandler(new rtc.RtcpSrReporter(vcfg));
  const obsStates = [];
  pc.onStateChange((s) => obsStates.push(s));
  const offer = await new Promise((resolve) => { pc.onGatheringStateChange((s) => { if (s === 'complete') resolve(pc.localDescription().sdp); }); pc.setLocalDescription('offer'); });
  const res = await fetch(obs.url, { method: 'POST', headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${obs.token}` }, body: offer });
  check(res.status === 201, `o OBS publica no repasse (${res.status})`);
  pc.setRemoteDescription(await res.text(), 'answer');
  const list = frames(H264); const packer = new H264Packetizer(1111, 100, { aggregate: true, maxBytes: 4194304, maxPackets: 8192 });
  let n = 0;
  const timer = setInterval(() => { const f = list[n % list.length]; const ts = (n * 3000) >>> 0; n += 1; vcfg.timestamp = ts; for (const p of packer.pack(f, ts)) { try { video.sendMessageBinary(p); } catch {} } }, 1000 / 30);

  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const bia = await (await browser.newContext()).newPage();
  await bia.goto('http://localhost:3002/');
  await bia.fill('#nick', 'Bia'); await bia.click('#login-btn');
  await bia.waitForSelector('#app:not([hidden])');
  check(await biaPlaying(bia, 25000), 'a Bia assiste à transmissão da Ana');
  const firstPath = (await livePaths()).find((p) => p.startsWith('pub_'));
  check(Boolean(firstPath), `no ar no servidor de mídia (${firstPath})`);

  // (1) O servidor de mídia derruba a sessão do repasse.
  const info = await (await fetch(`http://127.0.0.1:9997/v3/paths/get/${firstPath}`, { headers: API })).json();
  const kick = await fetch(`http://127.0.0.1:9997/v3/webrtcsessions/kick/${info.source.id}`, { method: 'POST', headers: API });
  check(kick.ok, `a sessão do repasse caiu no servidor (${kick.status})`);
  let back = false;
  for (let i = 0; i < 40 && !back; i += 1) {
    await sleep(500);
    const paths = await livePaths();
    const now = await (await fetch(`http://127.0.0.1:9997/v3/paths/get/${firstPath}`, { headers: API })).json().catch(() => null);
    back = paths.includes(firstPath) && now?.source?.id && now.source.id !== info.source.id;
  }
  check(back, 'o app publicou de novo, no mesmo caminho');
  check(await biaPlaying(bia, 25000), 'e a Bia volta a ver a transmissão');
  let rows = [];
  for (let i = 0; i < 20; i += 1) { rows = readLog(userData); if (rows.some((m) => /transmissão reconectada em \d+ s/.test(m))) break; await sleep(300); }
  check(rows.some((m) => /^OBS: a conexão com o servidor caiu \(o servidor fechou\)\. Reconectando a transmissão\.$/.test(m)), 'o log registra a queda');
  check(rows.some((m) => /^OBS: transmissão reconectada em \d+ s\.$/.test(m)), 'e a volta');
  check(!obsStates.includes('failed') && !obsStates.includes('closed'), `o OBS não desconectou do app (${obsStates.join(' > ')})`);

  // (2) O servidor da sala reinicia: o socket cai, a credencial antiga some e a sala pede outra.
  restartRoomServer();
  let moved = null;
  for (let i = 0; i < 60 && !moved; i += 1) {
    await sleep(500);
    const paths = (await livePaths()).filter((p) => p.startsWith('pub_'));
    if (process.env.DEBUG) console.log(i, paths.join(','));
    moved = paths.find((p) => p !== firstPath) || null;
  }
  check(Boolean(moved), `depois de o servidor reiniciar, a transmissão continua num caminho novo (${moved})`);
  // Aqui só o servidor da sala reiniciou (no container, o MediaMTX reinicia junto): o servidor
  // novo não reconhece a credencial antiga, e a sessão antiga sai quando o MediaMTX percebe
  // que a conexão fechou (até uns 30 s).
  let oldGone = false;
  for (let i = 0; i < 90 && !oldGone; i += 1) { oldGone = !(await livePaths()).includes(firstPath); if (!oldGone) await sleep(500); }
  check(oldGone, 'e o caminho antigo sai do ar');
  check(await biaPlaying(bia, 30000), 'e a Bia vê de novo');
  check(!obsStates.includes('failed') && !obsStates.includes('closed'), `o OBS continua ligado no app (${obsStates.join(' > ')})`);
  rows = readLog(userData);
  if (process.env.DEBUG) console.log(rows.slice(-25).join('\n'));
  check(rows.some((m) => /^Socket desconectado: /.test(m)), 'o log registra a queda da sala');
  check(await win.evaluate(() => [...document.querySelectorAll('#notices .notice')].some((t) => /Transmissão reconectada/.test(t.textContent))) || rows.some((m) => /reconectada/.test(m)), 'a Ana fica sabendo que reconectou');

  // (3) A câmera do PC no ar e o servidor reinicia de novo: a câmera continua, no caminho novo.
  await win.click('#btn-camera');
  await win.waitForFunction(() => document.querySelectorAll('#camera-select option').length > 0 && document.getElementById('camera-select').value, null, { timeout: 10000 });
  await win.click('#camera-toggle');
  await win.waitForFunction(() => !document.getElementById('media-dialog').open, null, { timeout: 15000 }).catch(() => {});
  let cameraPath = null;
  const before = new Set(await livePaths());
  for (let i = 0; i < 40 && !cameraPath; i += 1) { await sleep(500); cameraPath = (await livePaths()).find((p) => p.startsWith('pub_') && !before.has(p)) || null; }
  check(Boolean(cameraPath), `a câmera da Ana no ar (${cameraPath})`);
  const camTile = () => bia.waitForFunction(() => [...document.querySelectorAll('.tile')].some((t) => /Câmera/.test(t.textContent) && t.querySelector('video')?.videoWidth > 0), null, { timeout: 30000 }).then(() => true, () => false);
  check(await camTile(), 'a Bia vê a câmera da Ana');
  const onAir = new Set(await livePaths());
  restartRoomServer();
  let cameraMoved = null;
  for (let i = 0; i < 80 && !cameraMoved; i += 1) {
    await sleep(500);
    const now = (await livePaths()).filter((p) => p.startsWith('pub_') && !onAir.has(p));
    if (now.length >= 2) cameraMoved = now;
  }
  check(Boolean(cameraMoved), `depois de reiniciar, a tela e a câmera continuam em caminhos novos (${cameraMoved})`);
  check(await win.evaluate(() => document.getElementById('btn-camera').classList.contains('active')), 'a câmera continua ligada no app');
  check(await camTile(), 'e a Bia vê a câmera de novo');
  rows = readLog(userData);
  check(rows.some((m) => /^Câmera: a conexão com o servidor caiu \(a sala renovou a publicação\)\. Reconectando a transmissão\.$/.test(m)) && rows.some((m) => /^Câmera: reconectada em \d+ s\.$/.test(m)), 'o log registra a câmera voltando');

  clearInterval(timer);
  check(errors.length === 0, `sem erros na página ${JSON.stringify(errors)}`);
  pc.close();
  await browser.close();
  await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

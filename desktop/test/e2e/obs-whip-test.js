// O OBS publicando pelo repasse do app (WHIP em 127.0.0.1): um publicador que faz como o OBS
// (manda cada quadro de uma vez, sem espaçar), com o vídeo de teste do x264, que segura uns 45
// quadros (rc_lookahead=40, 6 threads de quadro). A sala avisa para usar o Tune zerolatency, o
// log registra o x264 e a prévia da Ana (pelo repasse) toca.
const { _electron: electron } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const rtc = require(path.join(ROOT, 'node_modules/node-datachannel'));
const { H264Packetizer } = require(path.join(ROOT, 'shared/native-video/rtp-repair.cjs'));
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readLog = (dir) => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'activity-log.json'), 'utf8')); } catch { return null; } };

// Os quadros do arquivo: SPS/PPS/SEI vão junto do slice seguinte (um slice por quadro).
function annexB(bytes) {
  const starts = [];
  for (let i = 0; i + 2 < bytes.length; i += 1) if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) { starts.push(i + 3); i += 2; }
  return starts.map((at, k) => { let end = k + 1 < starts.length ? starts[k + 1] - 3 : bytes.length; while (end > at && bytes[end - 1] === 0) end -= 1; return bytes.subarray(at, end); });
}
function frames(file) {
  const out = []; let pending = [];
  for (const nal of annexB(fs.readFileSync(file))) {
    pending.push(Buffer.concat([Buffer.from([0, 0, 0, 1]), Buffer.from(nal)]));
    const type = nal[0] & 31;
    if (type === 1 || type === 5) { out.push(Buffer.concat(pending)); pending = []; }
  }
  return out;
}

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-obs-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const win = await app.firstWindow();
  const errors = [];
  win.on('pageerror', (e) => errors.push(e.message));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await win.waitForTimeout(1500);
  const obs = await win.evaluate(() => window.wssRoomSettings.read('obs'));
  check(obs.local && /^http:\/\/127\.0\.0\.1:\d+\/whip$/.test(obs.url) && /^[a-f0-9]{64}$/.test(obs.token || ''), `o app mostra o endereço local para o OBS (${obs.url})`);

  // O "OBS": vídeo H.264 e áudio Opus, oferta por WHIP.
  const pc = new rtc.PeerConnection('obs', { iceServers: [], disableAutoNegotiation: true, forceMediaTransport: true });
  const v = new rtc.Video('video', 'SendOnly'); v.addH264Codec(96, 'level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f'); v.addSSRC(1111, 'obs', 'obs', 'video');
  const video = pc.addTrack(v);
  const vcfg = new rtc.RtpPacketizationConfig(1111, 'obs', 96, 90000); video.setMediaHandler(new rtc.RtcpSrReporter(vcfg));
  const a = new rtc.Audio('audio', 'SendOnly'); a.addOpusCodec(111, 'minptime=10;useinbandfec=1'); a.addSSRC(2222, 'obs', 'obs', 'audio');
  const audio = pc.addTrack(a);
  const acfg = new rtc.RtpPacketizationConfig(2222, 'obs', 111, 48000); audio.setMediaHandler(new rtc.RtcpSrReporter(acfg));
  let connected = false;
  pc.onStateChange((s) => { if (s === 'connected') connected = true; });
  const offer = await new Promise((resolve) => { pc.onGatheringStateChange((s) => { if (s === 'complete') resolve(pc.localDescription().sdp); }); pc.setLocalDescription('offer'); });
  const res = await fetch(obs.url, { method: 'POST', headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${obs.token}` }, body: offer });
  check(res.status === 201, `WHIP aceito (${res.status})`);
  pc.setRemoteDescription(await res.text(), 'answer');
  for (let i = 0; i < 100 && !connected; i += 1) await sleep(100);
  check(connected, 'o OBS conectou no repasse');

  const list = frames(H264);
  const packer = new H264Packetizer(1111, 100, { aggregate: true, maxBytes: 4194304, maxPackets: 8192 });
  let n = 0, aseq = 0, ats = 0, drop = 0, paused = false;
  const silence = Buffer.from([0xf8, 0xff, 0xfe]);
  const timer = setInterval(() => {
    const frame = list[n % list.length]; const ts = (n * 1500) >>> 0; n += 1;
    vcfg.timestamp = ts;
    if (paused) return;
    for (const p of packer.pack(frame, ts)) { if (drop > 0 && Math.random() < 0.02) { drop -= 1; continue; } try { video.sendMessageBinary(p); } catch {} }
    // Áudio: 20 ms de silêncio a cada quadro e pouco.
    if (n % 1 === 0) { const p = Buffer.alloc(15); p[0] = 0x80; p[1] = 111; p.writeUInt16BE(aseq & 65535, 2); p.writeUInt32BE(ats >>> 0, 4); p.writeUInt32BE(2222, 8); silence.copy(p, 12); acfg.timestamp = ats >>> 0; try { audio.sendMessageBinary(p); } catch {} aseq += 1; ats += 800; }
  }, 1000 / 60);

  const preview = await win.waitForFunction(() => {
    const tile = [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay');
    const vEl = tile && tile.querySelector('video');
    return tile && !tile.hidden && vEl && vEl.readyState >= 2 && vEl.videoWidth > 0 && vEl.currentTime > 0.5;
  }, null, { timeout: 25000 }).then(() => true, () => false);
  const route = await win.evaluate(() => [...document.querySelectorAll('.tile')].find((x) => x.dataset.route === 'relay')?.dataset.obsRoute || null);
  check(preview && route === 'local', `a prévia do OBS toca na sala da Ana, pelo repasse (${route})`);
  const toast = await win.waitForFunction(() => [...document.querySelectorAll('#notices .notice')].some((t) => /zerolatency/.test(t.textContent)), null, { timeout: 10000 }).then(() => true, () => false);
  check(toast, 'a sala avisa: o x264 do OBS está atrasando a imagem, use Tune zerolatency');
  let x264 = null, lines = [];
  for (let i = 0; i < 30 && !x264; i += 1) { await sleep(500); lines = (readLog(userData)?.rows || []).map((r) => r.message); x264 = lines.find((m) => /x264 segura cerca de \d+ quadros/.test(m)); }
  check(Boolean(x264), `e o log registra: ${x264 || JSON.stringify(lines.slice(-5))}`);
  check(/cerca de 45 quadros/.test(x264 || ''), 'com a conta certa: rc_lookahead 40 e 5 threads de quadro a mais');
  // Perda e pausa entre o OBS e o app: vão pro log no resumo de 10 s.
  drop = 12; await sleep(3000);
  paused = true; await sleep(900); paused = false;
  let ingress = [];
  const lostOf = (m) => Number(/(\d+) pacotes perdidos/.exec(m)?.[1] || 0), gapOf = (m) => Number(/e (\d+) ms sem chegar/.exec(m)?.[1] || 0);
  for (let i = 0; i < 50; i += 1) {
    await sleep(500);
    ingress = (readLog(userData)?.rows || []).map((r) => r.message).filter((m) => /^OBS até o app: \d+ pacotes perdidos e \d+ ms sem chegar nada/.test(m));
    if (ingress.some((m) => lostOf(m) >= 1) && ingress.some((m) => gapOf(m) >= 800)) break;
  }
  check(ingress.some((m) => lostOf(m) >= 1) && ingress.some((m) => gapOf(m) >= 800), `perda e pausa entre o OBS e o app vão pro log: ${JSON.stringify(ingress)}`);
  clearInterval(timer);
  check(errors.length === 0, `sem erros na página ${JSON.stringify(errors)}`);
  pc.close();
  await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

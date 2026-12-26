// Um publicador WHIP que faz como o OBS (manda cada quadro de uma vez), com o vídeo de teste do
// x264, para os testes que precisam de uma transmissão pelo repasse do app.
//   publisher({ url, token }) -> { drop(n): perde n pacotes, pause(on), close() }
const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const rtc = require(path.join(ROOT, 'node_modules/node-datachannel'));
const { H264Packetizer } = require(path.join(ROOT, 'shared/native-video/rtp-repair.cjs'));
const H264 = path.join(__dirname, 'game/test.h264');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function publisher({ url, token }) {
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
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/sdp', Authorization: `Bearer ${token}` }, body: offer });
  if (res.status !== 201) throw Error(`WHIP ${res.status}`);
  pc.setRemoteDescription(await res.text(), 'answer');
  for (let i = 0; i < 100 && !connected; i += 1) await sleep(100);
  if (!connected) throw Error('não conectou');
  const list = frames(H264), packer = new H264Packetizer(1111, 100, { aggregate: true, maxBytes: 4194304, maxPackets: 8192 });
  let n = 0, aseq = 0, ats = 0, drop = 0, paused = false;
  const silence = Buffer.from([0xf8, 0xff, 0xfe]);
  const timer = setInterval(() => {
    const frame = list[n % list.length], ts = (n * 1500) >>> 0; n += 1;
    vcfg.timestamp = ts;
    if (paused) return;
    for (const p of packer.pack(frame, ts)) { if (drop > 0 && Math.random() < 0.3) { drop -= 1; continue; } try { video.sendMessageBinary(p); } catch { /* fechou */ } }
    const p = Buffer.alloc(15); p[0] = 0x80; p[1] = 111; p.writeUInt16BE(aseq & 65535, 2); p.writeUInt32BE(ats >>> 0, 4); p.writeUInt32BE(2222, 8); silence.copy(p, 12); acfg.timestamp = ats >>> 0;
    try { audio.sendMessageBinary(p); } catch { /* fechou */ }
    aseq += 1; ats += 960;
  }, 1000 / 60);
  return { drop(count) { drop = count; }, pause(on) { paused = on; }, close() { clearInterval(timer); pc.close(); } };
}
module.exports = { publisher };

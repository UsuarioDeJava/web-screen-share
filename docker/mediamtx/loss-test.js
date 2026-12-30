#!/usr/bin/env node
// Perda no caminho entre o app e o servidor de mídia: o repasse de verdade do app (obs-local.js)
// publica no MediaMTX por um intermediário UDP que atrasa e joga pacotes fora, e quem assiste conta
// o que chegou inteiro e com quanto atraso.
//   node docker/mediamtx/loss-test.js <mediamtx> [caso ...]     (sem caso: todos, ao mesmo tempo)
// Precisa do node-datachannel (npm ci --prefix desktop --ignore-scripts).
const dgram = require('node:dgram');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
// Limites folgados: o MediaMTX original quebra 1,5% dos quadros no primeiro, 15% no segundo, e segura o som por mais de 1 s em todos.
const CASES = {
  // Rajadas curtas a cada ~2 s, com o servidor perto: o que foi visto num monitoramento.
  rajadas: { rtt: 2, mbps: 14.3, bursts: true, loss: 0.0002, broken: 0.5 },
  // Rede ruim o tempo todo.
  constante: { rtt: 30, mbps: 6, bursts: false, loss: 0.02, broken: 1 },
  // Servidor longe.
  longe: { rtt: 100, mbps: 8, bursts: true, loss: 0.001, broken: 1 },
};
const SECONDS = 16;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = (list, p) => { const l = [...list].sort((a, b) => a - b); return l.length ? Math.round(l[Math.min(l.length - 1, Math.floor(l.length * p))]) : null; };

const isRtp = (b) => b.length > 12 && b[0] >> 6 === 2 && (b[1] < 192 || b[1] > 223);
const bodyAt = (b) => { const s = 12 + 4 * (b[0] & 15); return b[0] & 16 ? s + 4 + 4 * b.readUInt16BE(s + 2) : s; };
function rtp(pt, seq, ts, ssrc, marker, body) {
  const h = Buffer.alloc(12);
  h[0] = 128; h[1] = pt | (marker ? 128 : 0); h.writeUInt16BE(seq & 65535, 2); h.writeUInt32BE(ts >>> 0, 4); h.writeUInt32BE(ssrc, 8);
  return Buffer.concat([h, body]);
}

async function run(bin, name, port) {
  const ndc = require(path.join(ROOT, 'desktop/node_modules/node-datachannel'));
  const { createObsLocal } = require(path.join(ROOT, 'desktop/obs-local.js'));
  const { rtt, mbps, bursts, loss } = CASES[name];
  let seed = 7;
  const random = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const cuts = [];
  if (bursts) for (let t = 4000; t < SECONDS * 1000; t += 1700 + random() * 600) cuts.push([t, t + 2 + random() * 18]);
  let begin = 0;
  const falls = () => { if (!begin) return false; const t = performance.now() - begin; return cuts.some(([a, b]) => t >= a && t < b) || random() < loss; };

  // ---- o servidor de mídia e o caminho até ele ----
  const [http, api, media, local, front] = [port, port + 1, port + 2, port + 3, port + 4];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-perda-')), conf = path.join(dir, 'mediamtx.yml');
  fs.writeFileSync(conf, `logLevel: info
logDestinations: [stdout]
authMethod: internal
authInternalUsers:
  - user: any
    pass:
    ips: ["127.0.0.1"]
    permissions: [{ action: publish }, { action: read }]
api: true
apiAddress: 127.0.0.1:${api}
rtsp: false
rtmp: false
hls: false
srt: false
moq: false
webrtc: true
webrtcAddress: 127.0.0.1:${http}
webrtcLocalUDPAddress: 127.0.0.1:${media}
webrtcLocalTCPAddress: ""
webrtcIPsFromInterfaces: false
webrtcAdditionalHosts: [127.0.0.1]
paths:
  all_others:
`);
  const server = spawn(bin, [conf], { stdio: ['ignore', 'pipe', 'inherit'] });
  process.on('exit', () => { server.kill(); fs.rmSync(dir, { recursive: true, force: true }); });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  for (let i = 0; i < 100 && !/WebRTC.*listener/.test(log); i += 1) await sleep(100);

  const lost = { video: 0, audio: 0 };
  const entry = dgram.createSocket('udp4'), exits = new Map();
  const later = (fn) => (rtt > 5 ? setTimeout(fn, rtt / 2) : fn());
  entry.on('message', (b, from) => {
    const key = `${from.address}:${from.port}`;
    let exit = exits.get(key);
    if (!exit) {
      exits.set(key, exit = dgram.createSocket('udp4'));
      exit.on('message', (r) => later(() => entry.send(r, from.port, from.address)));
    }
    if (isRtp(b) && falls()) { lost[(b[1] & 127) === 96 ? 'video' : 'audio'] += 1; return; }
    later(() => exit.send(b, media, '127.0.0.1'));
  });
  await new Promise((r) => entry.bind(front, '127.0.0.1', r));

  // ---- o repasse do app ----
  const relay = createObsLocal({ rtc: ndc, port: local, fetch: async (url, options = {}) => {
    const { pathname } = new URL(url);
    if (pathname === '/ice-servers') return Response.json([]);
    // Sem os endereços do app, o servidor só o alcança pelo intermediário.
    const body = typeof options.body === 'string' ? options.body.replace(/a=candidate:.*\r\n/g, '') : undefined;
    const res = await fetch(`http://127.0.0.1:${http}${pathname.replace(/^\/mtx/, '')}`, { method: options.method, headers: { 'Content-Type': 'application/sdp' }, body });
    const text = (await res.text()).replaceAll(` 127.0.0.1 ${media} `, ` 127.0.0.1 ${front} `), headers = new Headers();
    if (res.headers.get('location')) headers.set('location', `http://sala/mtx${res.headers.get('location')}`);
    return new Response(text || null, { status: res.status, headers });
  } });
  await relay.configure({ url: 'http://sala/mtx/pub_teste/whip', token: 't', path: 'pub_teste', localToken: 'l', expiresAt: Date.now() + 3600000 });

  // ---- quem transmite: 60 quadros por segundo, cada um com o número dele ----
  const H264 = 'level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f', OPUS = 'minptime=10;useinbandfec=1';
  const offerOf = (pc) => new Promise((resolve) => { pc.onGatheringStateChange((s) => { if (s === 'complete') resolve(pc.localDescription().sdp); }); pc.setLocalDescription('offer'); });
  const options = { iceServers: [], disableAutoNegotiation: true, forceMediaTransport: true };
  const source = new ndc.PeerConnection('origem', options);
  const v = new ndc.Video('video', 'SendOnly'); v.addH264Codec(96, H264); v.addSSRC(1111, 'o', 'o', 'video');
  const a = new ndc.Audio('audio', 'SendOnly'); a.addOpusCodec(111, OPUS); a.addSSRC(2222, 'o', 'o', 'audio');
  const video = source.addTrack(v), audio = source.addTrack(a);
  const vc = new ndc.RtpPacketizationConfig(1111, 'o', 96, 90000), ac = new ndc.RtpPacketizationConfig(2222, 'o', 111, 48000);
  video.setMediaHandler(new ndc.RtcpSrReporter(vc)); audio.setMediaHandler(new ndc.RtcpSrReporter(ac));
  let up = false;
  source.onStateChange((s) => { up = s === 'connected'; });
  source.setRemoteDescription((await relay.game(await offerOf(source))).answer, 'answer');
  for (let i = 0; i < 100 && !up; i += 1) await sleep(100);
  await sleep(1000);

  const SPS = Buffer.from('6742e01fda014016ec0440000003004000001e23c60c92', 'hex'), PPS = Buffer.from('68ce3c80', 'hex');
  const params = Buffer.concat([Buffer.from([0x78, 0, SPS.length]), SPS, Buffer.from([0, PPS.length]), PPS]);
  const parts = Math.max(1, Math.round((mbps * 1e6) / 60 / 8 / 1020)), MARK = 0x40000000;
  const frames = [], sounds = [];
  let vseq = 100, aseq = 100;
  function frame() {
    const n = frames.length, ts = n * 1500, key = n % 120 === 0;
    vc.timestamp = ts >>> 0;
    if (key) video.sendMessageBinary(rtp(96, vseq++, ts, 1111, false, params));
    frames.push(performance.now());
    for (let i = 0; i < parts; i += 1) {
      const p = Buffer.alloc(1020, 0x55);
      p[0] = 0x7c; p[1] = (key ? 5 : 1) | (i === 0 ? 128 : 0) | (i === parts - 1 ? 64 : 0); p.writeUInt32BE(n + MARK, 2);
      video.sendMessageBinary(rtp(96, vseq++, ts, 1111, i === parts - 1, p));
    }
  }
  function sound() {
    const n = sounds.length, p = Buffer.alloc(700, 0x55);
    p[0] = 0xfc; p.writeUInt32BE(n + MARK, 1);
    sounds.push(performance.now());
    ac.timestamp = (n * 960) >>> 0;
    audio.sendMessageBinary(rtp(111, aseq++, n * 960, 2222, false, p));
  }
  begin = performance.now();
  const pump = setInterval(() => { const t = performance.now() - begin; while (frames.length * 1000 / 60 < t) frame(); while (sounds.length * 20 < t) sound(); }, 2);
  await sleep(1200);

  // ---- quem assiste, sem perda nenhuma ----
  const viewer = new ndc.PeerConnection('assiste', options);
  const wv = new ndc.Video('0', 'RecvOnly'); wv.addH264Codec(96, H264);
  const wa = new ndc.Audio('1', 'RecvOnly'); wa.addOpusCodec(111, OPUS);
  const seenVideo = viewer.addTrack(wv), seenAudio = viewer.addTrack(wa);
  seenVideo.setMediaHandler(new ndc.RtcpReceivingSession()); seenAudio.setMediaHandler(new ndc.RtcpReceivingSession());
  const got = new Map(), heard = new Map();
  let zero = null;
  seenVideo.onMessage((b) => {
    if (!isRtp(b)) return;
    const s = bodyAt(b), ts = b.readUInt32BE(4);
    if ((b[s] & 31) !== 28) return;
    // O servidor refaz os fragmentos: o quadro é o do horário, e está inteiro se tem todos os bytes.
    if (zero === null && b[s + 1] & 128) zero = (ts - (b.readUInt32BE(s + 2) - MARK) * 1500) >>> 0;
    if (zero === null) return;
    const n = Math.round(((ts - zero) >>> 0) / 1500), f = got.get(n) || { bytes: 0, at: 0 };
    f.bytes += b.length - s - 2; f.at = performance.now(); got.set(n, f);
  });
  seenAudio.onMessage((b) => { if (!isRtp(b)) return; const n = b.readUInt32BE(bodyAt(b) + 1) - MARK; if (!heard.has(n)) heard.set(n, performance.now()); });
  const reply = await fetch(`http://127.0.0.1:${http}/pub_teste/whep`, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: await offerOf(viewer) });
  if (reply.status !== 201) throw new Error(`Quem assiste não entrou: HTTP ${reply.status}`);
  viewer.setRemoteDescription(await reply.text(), 'answer');
  await sleep(SECONDS * 1000 - 1200);
  const end = [frames.length - 30, sounds.length - 30];
  await sleep(1000);
  clearInterval(pump);

  const r = { frames: 0, broken: 0, sounds: 0, silent: 0, vms: [], ams: [] };
  for (let n = 200; n < end[0]; n += 1) { const f = got.get(n); r.frames += 1; if (!f || f.bytes < parts * 1018) r.broken += 1; else r.vms.push(f.at - frames[n]); }
  for (let n = 170; n < end[1]; n += 1) { const t = heard.get(n); r.sounds += 1; if (t === undefined) r.silent += 1; else r.ams.push(t - sounds[n]); }
  viewer.close(); source.close(); relay.stop();
  return { name, lost, ...r };
}

function report({ name, lost, frames, broken, sounds, silent, vms, ams }) {
  const limit = CASES[name], late = ams.filter((ms) => ms > 300).length;
  console.log(`\n${name}: ${lost.video} pacotes de vídeo e ${lost.audio} de áudio jogados fora`);
  console.log(`  vídeo: ${broken} de ${frames} quadros quebrados, atraso ${at(vms, 0.5)} ms, no máximo ${at(vms, 1)} ms`);
  console.log(`  áudio: ${silent} de ${sounds} pacotes sem chegar, atraso ${at(ams, 0.5)} ms, no máximo ${at(ams, 1)} ms`);
  let ok = true;
  const check = (pass, label) => { console.log(`  ${pass ? 'OK  ' : 'FAIL'} ${label}`); if (!pass) ok = false; };
  check(lost.video > 30 && lost.audio > 1, 'houve perda no caminho');
  check((broken * 100) / frames <= limit.broken, `no máximo ${limit.broken}% dos quadros quebrados`);
  check(silent <= Math.max(1, sounds * 0.003), 'o áudio perdido voltou');
  check(late === 0, 'e não segurou o som');
  return ok;
}

(async () => {
  const [bin, ...chosen] = process.argv.slice(2);
  if (!bin) { console.error('Uso: node loss-test.js <mediamtx> [caso ...]'); process.exit(2); }
  if (chosen.length === 1) {
    const ok = report(await run(path.resolve(bin), chosen[0], 19100 + Object.keys(CASES).indexOf(chosen[0]) * 10));
    process.exit(ok ? 0 : 1);
  }
  // Um processo para cada caso, para um não atrasar o relógio do outro.
  const codes = await Promise.all((chosen.length ? chosen : Object.keys(CASES)).map((name) => new Promise((resolve) => {
    let out = '';
    const child = spawn(process.execPath, [__filename, bin, name]);
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
    child.on('exit', (code) => { process.stdout.write(out); resolve(code); });
  })));
  const failed = codes.filter(Boolean).length;
  console.log(failed ? `\n${failed} caso(s) com falha` : '\nTUDO OK');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

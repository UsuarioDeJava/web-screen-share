// A captura parou no meio (o PC engasgou, a placa reiniciou): o processo da captura
// (game-capture-host.cjs) liga de novo na mesma publicação. Roda com o worker de mentira, e uma
// conexão de verdade recebe o vídeo.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork } = require('node:child_process');
const rtc = require('node-datachannel');
const { formats, media, negotiate } = require('../obs-rtp');
const { cleanLine } = require('../monitor');

const ROOT = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, label, ms = 6000) { for (let t = 0; t < ms; t += 20) { const v = check(); if (v) return v; await sleep(20); } return assert.fail(`demorou: ${label}`); }

function fakeH264() {
  const aud = Buffer.from([0, 0, 0, 1, 0x09, 0xf0]);
  const nal = (type, size) => { const b = Buffer.alloc(size + 4, 0x5a); b.writeUInt32BE(1, 0); b[4] = 0x60 | type; return b; };
  const parts = [aud, nal(7, 12), nal(8, 4), nal(5, 900)];
  for (let i = 0; i < 9; i++) parts.push(aud, nal(1, 200));
  return Buffer.concat(parts);
}

// plan: como cada worker termina (ver fake-game-worker.cjs).
async function live(plan, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-recover-')), h264 = path.join(dir, 'test.h264'), count = path.join(dir, 'count');
  fs.writeFileSync(h264, fakeH264());
  const host = fork(path.join(ROOT, 'game-capture-host.cjs'), [], {
    env: { ...process.env, WSS_FAKE_GAME_H264: h264, WSS_FAKE_GAME_PLAN: JSON.stringify(plan), WSS_FAKE_GAME_PLAN_COUNT: count },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'], serialization: 'advanced' });
  const messages = [], packets = [];
  let pc = null;
  host.on('message', async (msg) => {
    messages.push(msg);
    if (msg.type !== 'offer') return;
    pc = new rtc.PeerConnection('teste', { iceServers: [], disableAutoNegotiation: true, forceMediaTransport: true });
    for (const f of formats(msg.sdp)) {
      const { track } = media(rtc, pc, f, false);
      if (f.kind === 'video') track.onMessage((b) => { if (b[1] < 192 || b[1] > 223) packets.push({ at: Date.now(), seq: b.readUInt16BE(2), ssrc: b.readUInt32BE(8), ts: b.readUInt32BE(4) }); });
    }
    host.send({ type: 'answer', sdp: await negotiate(pc, 'answer', msg.sdp) });
  });
  host.send({ type: 'initialize', executable: path.join(ROOT, 'test/helpers/fake-game-worker.cjs'), hookDir: dir, source: 'game:1', fps: 60, maxWidth: 1280, maxHeight: 720, bitrate: 2500000, ...options });
  return { host, messages, packets,
    types: () => messages.map((m) => m.type),
    runs: () => (fs.existsSync(count) ? fs.readFileSync(count, 'utf8').trim().split('\n') : []),
    async close() {
      if (host.connected) host.send({ type: 'stop' }, () => {});
      if (host.exitCode === null) await Promise.race([new Promise((r) => host.once('exit', r)), sleep(7000)]);
      if (host.exitCode === null) host.kill('SIGKILL');
      pc?.close();
      fs.rmSync(dir, { recursive: true, force: true });
    } };
}
const skip = process.platform === 'win32';
test.after(() => rtc.cleanup());

test('a captura cai no meio: liga de novo e o vídeo segue na mesma conexão', { skip, timeout: 30000 }, async () => {
  const r = await live([{ after: 1500, code: 1, stage: 'live', error: 'IOException: native frame pipe' }, { after: 600, code: 1 }, {}]);
  try {
    await until(() => r.packets.length > 20, 'o primeiro vídeo', 10000);
    await until(() => r.types().filter((t) => t === 'restarting').length === 2, 'religar duas vezes', 10000);
    const from = r.packets.length;
    await until(() => r.packets.length > from + 60, 'o vídeo de volta');
    assert.equal(r.messages.find((m) => m.type === 'restarting').error, 'IOException: native frame pipe');
    // O motivo chega inteiro no registro que sai pela administração (o que está entre aspas é apagado).
    const { reason, report } = r.messages.find((m) => m.type === 'restarting');
    assert.equal(cleanLine(`Captura nativa · game (restarting) · ${reason}`), 'Captura nativa · game (restarting) · live · IOException: native frame pipe');
    assert.doesNotMatch(cleanLine(JSON.stringify(report)), /native frame pipe/);
    assert.deepEqual(r.runs(), ['game:1 0', 'game:1 1', 'game:1 1'], 'religando, o worker sabe que já estava no ar');
    assert.equal(new Set(r.packets.map((p) => p.ssrc)).size, 1);
    const seqs = r.packets.map((p) => p.seq);
    assert.ok(seqs.every((n, i) => !i || ((n - seqs[i - 1]) & 0xffff) === 1), 'a numeração não pula');
    const times = r.packets.map((p) => p.ts);
    assert.ok(times.every((n, i) => !i || ((n - times[i - 1]) >>> 0) < 90000 * 5), 'nem o relógio volta');
    assert.equal(r.types().filter((t) => ['ended', 'error', 'fallback', 'stopped'].includes(t)).length, 0);
  } finally { await r.close(); }
  assert.equal(r.types().at(-1), 'stopped');
});

test('o PC engasga por mais de um segundo: a captura nem cai', { skip, timeout: 30000 }, async () => {
  const r = await live([{}]);
  try {
    await until(() => r.packets.length > 20, 'o primeiro vídeo', 10000);
    for (let i = 0; i < 2; i++) {
      r.host.kill('SIGSTOP');
      await sleep(1300);
      r.host.kill('SIGCONT');
      const from = r.packets.length;
      await until(() => r.packets.length > from + 30, 'o vídeo depois do engasgo');
    }
    assert.deepEqual(r.runs(), ['game:1 0']);
    assert.equal(r.types().includes('restarting'), false);
  } finally { await r.close(); }
});

test('o jogo fechou: encerra na hora, ou ao tentar religar', { skip, timeout: 30000 }, async () => {
  const closed = await live([{ after: 700, code: 0, stage: 'exit', error: 'O jogo fechou.' }]);
  const gone = await live([{ after: 700, code: 1, stage: 'live', error: 'x' }, { code: 3, stage: 'window', error: 'A janela fechou.' }]);
  try {
    await until(() => closed.types().includes('ended'), 'encerrar', 10000);
    assert.deepEqual(closed.runs(), ['game:1 0']);
    await until(() => gone.types().includes('ended'), 'encerrar ao religar', 10000);
    assert.equal(gone.runs().length, 2);
  } finally { await Promise.all([closed.close(), gone.close()]); }
});

test('não voltou: desiste com o motivo; trocar de fonte no meio funciona', { skip, timeout: 30000 }, async () => {
  const dead = await live([{ after: 700, code: 1, stage: 'live', error: 'a' }, { code: 1, error: 'a placa parou' }], { recoverFor: 1000 });
  const swap = await live([{ after: 900, code: 1, stage: 'live', error: 'a' }, { code: 1 }, { code: 1 }, {}]);
  try {
    await until(() => dead.types().includes('error'), 'desistir', 10000);
    assert.equal(dead.messages.find((m) => m.type === 'error').error, 'a placa parou');
    await until(() => swap.types().filter((t) => t === 'restarting').length >= 3, 'religar três vezes', 10000);
    swap.host.send({ type: 'switch', source: 'window:42' });
    await until(() => swap.types().includes('switched'), 'trocar');
    const from = swap.packets.length;
    await until(() => swap.packets.length > from + 30, 'o vídeo da fonte nova');
    assert.match(swap.runs().at(-1), /^window:42/);
    assert.equal(swap.types().includes('error'), false);
  } finally { await Promise.all([dead.close(), swap.close()]); }
});

// Trocar transmissão pela captura nativa: o processo da captura (game-capture-host.cjs) liga o
// worker da fonte nova ao lado do antigo e troca no primeiro quadro, na mesma publicação. Se a
// fonte nova não ligar, a antiga continua. Roda com o worker de mentira.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fork, execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const FAKE = path.join(ROOT, 'test/helpers/fake-game-worker.cjs');

// H.264 de mentira (Annex B com AUD): um quadro-chave e alguns quadros comuns.
function fakeH264() {
  const aud = Buffer.from([0, 0, 0, 1, 0x09, 0xf0]);
  const nal = (type, size) => { const b = Buffer.alloc(size + 4, 0x5a); b.writeUInt32BE(1, 0); b[4] = 0x60 | type; return b; };
  const parts = [aud, nal(7, 12), nal(8, 4), nal(5, 900)];
  for (let i = 0; i < 9; i++) parts.push(aud, nal(1, 200));
  return Buffer.concat(parts);
}

// Os workers vivos deste processo (pelo argumento da fonte).
const workers = (pid) => {
  try {
    return execFileSync('ps', ['-o', 'args=', '--ppid', String(pid)], { encoding: 'utf8' })
      .split('\n').map((line) => /--run (\S+)/.exec(line)?.[1]).filter(Boolean);
  } catch { return []; }
};

test('trocar transmissão: a fonte nova entra no lugar, e a que não liga não derruba a atual', { skip: process.platform === 'win32', timeout: 20000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-switch-'));
  const h264 = path.join(dir, 'test.h264');
  fs.writeFileSync(h264, fakeH264());
  const host = fork(path.join(ROOT, 'game-capture-host.cjs'), [], {
    env: { ...process.env, WSS_FAKE_GAME_H264: h264, WSS_FAKE_GAME_FAIL_SOURCE: '^window:999$' },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'], serialization: 'advanced' });
  const messages = [];
  const waiters = [];
  host.on('message', (msg) => {
    messages.push(msg);
    for (const w of [...waiters]) if (w.type === msg.type) { waiters.splice(waiters.indexOf(w), 1); w.resolve(msg); }
  });
  const next = (type, ms = 5000) => new Promise((resolve, reject) => {
    const w = { type, resolve };
    waiters.push(w);
    setTimeout(() => reject(new Error(`sem "${type}" em ${ms} ms (recebeu: ${messages.map((m) => m.type).join(', ')})`)), ms).unref();
  });
  try {
    host.send({ type: 'initialize', executable: FAKE, hookDir: dir, source: 'game:1', fps: 30, maxWidth: 1280, maxHeight: 720, bitrate: 2500000 });
    await next('offer');
    assert.deepEqual(workers(host.pid), ['game:1']);

    host.send({ type: 'switch', source: 'window:42' });
    await next('switched');
    // A antiga para logo depois que a nova entra.
    let left = [];
    for (let i = 0; i < 30; i++) { left = workers(host.pid); if (left.length === 1) break; await new Promise((r) => setTimeout(r, 100)); }
    assert.deepEqual(left, ['window:42']);

    host.send({ type: 'switch', source: 'window:999' });
    const failed = await next('switch-failed');
    assert.match(failed.error, /gancho/);
    assert.deepEqual(workers(host.pid), ['window:42']);

    // Fonte inválida: a transmissão continua.
    host.send({ type: 'switch', source: 'abc' });
    assert.equal((await next('switch-failed')).error, 'Fonte inválida.');
    assert.deepEqual(workers(host.pid), ['window:42']);
  } finally {
    host.send({ type: 'stop' }, () => {});
    await new Promise((resolve) => { if (host.exitCode !== null) resolve(); else host.once('exit', resolve); setTimeout(resolve, 6000).unref(); });
    if (host.exitCode === null) host.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.equal(messages.filter((m) => ['fallback', 'error'].includes(m.type)).length, 0);
  assert.equal(messages.at(-1)?.type, 'stopped');
});

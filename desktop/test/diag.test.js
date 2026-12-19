const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const express = require('express');
const { createDiag } = require('../../server/diag');

async function serve(summary, canUse) {
  const app = express();
  const diag = createDiag({ summary, canUse });
  diag.routes(app);
  const server = await new Promise((resolve) => { const s = http.createServer(app).listen(0, '127.0.0.1', () => resolve(s)); });
  // Uma conexão da sala que pede a autorização do teste (diag:permit).
  const bus = new EventEmitter();
  diag.attach({ id: 'sala', on: (e, fn) => bus.on(e, fn) }, () => true);
  const permit = () => new Promise((resolve) => bus.emit('diag:permit', {}, resolve));
  const auth = async () => ({ authorization: `Bearer ${(await permit()).token}` });
  return { base: `http://127.0.0.1:${server.address().port}`, diag, permit, auth, close: () => server.close() };
}

test('teste de conexão: ping, download do tamanho pedido (sem comprimir) e upload medido', async () => {
  const s = await serve();
  const ping = await fetch(`${s.base}/diag/ping`);
  assert.equal(ping.status, 204);
  assert.equal(ping.headers.get('cache-control'), 'no-store');
  const down = await fetch(`${s.base}/diag/down?bytes=3000000`, { headers: { 'accept-encoding': 'gzip', ...(await s.auth()) } });
  const body = Buffer.from(await down.arrayBuffer());
  assert.equal(body.length, 3000000);
  assert.equal(down.headers.get('content-encoding'), null);
  assert.ok(require('node:zlib').gzipSync(body.subarray(0, 1048576)).length > 1000000, 'não comprime');
  const up = await fetch(`${s.base}/diag/up`, { method: 'POST', body: Buffer.alloc(2 * 1024 * 1024, 1), headers: { 'content-type': 'application/octet-stream', ...(await s.auth()) } });
  const r = await up.json();
  assert.equal(r.bytes, 2 * 1024 * 1024);
  assert.ok(Number.isFinite(r.ms) && r.ms >= 0);
  s.close();
});

test('teste de conexão: uma transferência por vez por endereço, e grande demais é recusada', async () => {
  const s = await serve();
  const headers = await s.auth();
  const big = fetch(`${s.base}/diag/down?bytes=${40 * 1024 * 1024}`, { headers });
  const first = await big;
  const second = await fetch(`${s.base}/diag/down?bytes=1000`, { headers });
  assert.equal(second.status, 429);
  await first.arrayBuffer();
  const third = await fetch(`${s.base}/diag/down?bytes=1000`, { headers });
  assert.equal(third.status, 200);
  await third.arrayBuffer();
  const tooBig = await fetch(`${s.base}/diag/up`, { method: 'POST', headers: { 'content-length': String(100 * 1024 * 1024) }, body: Buffer.alloc(10), duplex: 'half' }).catch(() => ({ status: 413 }));
  assert.equal(tooBig.status, 413);
  s.close();
});

test('teste de conexão: download e upload só com a autorização de quem está na sala', async () => {
  const s = await serve(undefined, (socket) => socket.id === 'sala');
  assert.equal((await fetch(`${s.base}/diag/down?bytes=1000`)).status, 401);
  assert.equal((await fetch(`${s.base}/diag/down?bytes=1000`, { headers: { authorization: 'Bearer ' + 'a'.repeat(32) } })).status, 401);
  assert.equal((await fetch(`${s.base}/diag/up`, { method: 'POST', body: Buffer.alloc(1000) })).status, 401);
  const ok = await fetch(`${s.base}/diag/down?bytes=1000`, { headers: await s.auth() });
  assert.equal(ok.status, 200);
  await ok.arrayBuffer();
  // Quem não entrou na sala não recebe autorização nem o resumo do servidor.
  const bus = new EventEmitter();
  s.diag.attach({ id: 'anonimo', on: (e, fn) => bus.on(e, fn) }, () => true);
  const ask = (e) => new Promise((resolve) => bus.emit(e, {}, resolve));
  assert.ok((await ask('diag:permit')).error);
  assert.ok((await ask('diag:server')).error);
  s.close();
});

test('teste de conexão: a cota do IPv6 é do /64 inteiro', () => {
  const { addressKey } = require('../../server/diag');
  assert.equal(addressKey('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
  assert.equal(addressKey('2001:db8:1:2:bbbb:cccc:dddd:eeee'), '2001:db8:1:2::/64');
  assert.equal(addressKey('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(addressKey('::ffff:192.0.2.7'), '192.0.2.7');
  assert.equal(addressKey('192.0.2.7'), '192.0.2.7');
});

test('teste de conexão: o resumo do servidor tem a carga, os limites do TURN e o que a sala passou', async () => {
  process.env.TURN_MAX_BPS = '1250000';
  const s = await serve(async () => ({ version: '9.9.9', people: 3 }));
  const bus = new EventEmitter();
  const socket = { id: 'a', on: (e, fn) => bus.on(e, fn) };
  s.diag.attach(socket, () => true);
  const ask = (e) => new Promise((resolve) => bus.emit(e, {}, resolve));
  const pong = await ask('diag:ping');
  assert.ok(Math.abs(pong.now - Date.now()) < 1000);
  const sum = await ask('diag:server');
  assert.equal(sum.version, '9.9.9');
  assert.equal(sum.people, 3);
  assert.equal(sum.turn.maxBps, 1250000);
  assert.ok(sum.cpus > 0 && Array.isArray(sum.load) && sum.memory.totalMiB > 0);
  assert.ok(!JSON.stringify(sum).includes(process.env.HOME || '/root'), 'sem caminhos do disco');
  delete process.env.TURN_MAX_BPS;
  s.close();
});

test('replay: tmpfs fica na memória, o resto no disco; sem REPLAY_DIR, sem resposta', async () => {
  const { replayWhere } = require('../../server/diag');
  assert.equal(await replayWhere(null), null);
  assert.equal(await replayWhere('/dev/shm/wss-replay', async () => ({ type: 0x01021994 })), 'memory');
  assert.equal(await replayWhere('/tmp/wss-replay', async () => ({ type: 0xef53 })), 'disk');
  assert.equal(await replayWhere('/replay', async () => ({ type: 0x01021994 })), 'memory', 'outra pasta em tmpfs também conta');
  assert.equal(await replayWhere('/dev/shm/x', async () => { throw new Error('sem statfs'); }), 'memory');
  assert.equal(await replayWhere('/tmp/x', async () => { throw new Error('sem statfs'); }), 'disk');
  // De verdade: a /dev/shm deste sistema é tmpfs.
  if (require('node:fs').existsSync('/dev/shm')) assert.equal(await replayWhere('/dev/shm'), 'memory');
});

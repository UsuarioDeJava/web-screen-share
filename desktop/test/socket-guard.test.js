// server/socket-guard.js: um erro de quem trata uma mensagem do socket não derruba o servidor.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { guardSocket } = require('../../server/socket-guard');

const fakeSocket = () => guardSocket(new EventEmitter(), (line) => fakeSocket.logs.push(line));
fakeSocket.logs = [];

test('erro síncrono: vai pro log, quem esperava resposta recebe { error } e o socket segue', () => {
  fakeSocket.logs = [];
  const socket = fakeSocket();
  socket.on('quebra', () => { throw new Error('bug de teste'); });
  let ok = 0;
  socket.on('ok', () => { ok += 1; });
  let reply = null;
  assert.doesNotThrow(() => socket.emit('quebra', { x: 1 }, (res) => { reply = res; }));
  assert.deepEqual(reply, { error: 'Não foi possível concluir. Tente de novo.' });
  assert.match(fakeSocket.logs[0], /ERRO na mensagem quebra .*bug de teste/s);
  socket.emit('ok');
  assert.equal(ok, 1);
});

test('erro numa função async também vai pro log', async () => {
  fakeSocket.logs = [];
  const socket = fakeSocket();
  socket.on('async', async () => { throw new Error('async de teste'); });
  let reply = null;
  socket.emit('async', (res) => { reply = res; });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(reply, { error: 'Não foi possível concluir. Tente de novo.' });
  assert.match(fakeSocket.logs[0], /ERRO na mensagem async .*async de teste/s);
});

test('sem erro, nada muda: o handler recebe tudo e responde', () => {
  fakeSocket.logs = [];
  const socket = fakeSocket();
  socket.on('soma', (a, b, ack) => ack(a + b));
  let reply = null;
  socket.emit('soma', 2, 3, (res) => { reply = res; });
  assert.equal(reply, 5);
  assert.equal(fakeSocket.logs.length, 0);
});

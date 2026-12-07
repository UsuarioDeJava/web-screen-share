const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const { createReplay } = require('../../server/replay');

// Um MediaMTX de mentira: a API de configuração e o playback (list e get).
function fakeMediamtx() {
  const calls = [];
  const configs = new Set();
  let segments = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    calls.push(`${req.method} ${url.pathname}${url.search}`);
    if (url.pathname.startsWith('/v3/config/paths/add/')) { const name = decodeURIComponent(url.pathname.split('/').pop()); if (configs.has(name)) { res.statusCode = 400; return res.end(); } configs.add(name); return res.end('{}'); }
    if (url.pathname.startsWith('/v3/config/paths/delete/')) { configs.delete(decodeURIComponent(url.pathname.split('/').pop())); return res.end('{}'); }
    if (url.pathname === '/v3/config/paths/list') return res.end(JSON.stringify({ items: [...configs].map((name) => ({ name })) }));
    if (url.pathname === '/list') return res.end(JSON.stringify(segments));
    if (url.pathname === '/get') { res.setHeader('Content-Type', 'video/mp4'); return res.end(Buffer.from('MP4!')); }
    res.statusCode = 404; res.end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${server.address().port}`;
    resolve({ base, calls, configs, setSegments: (s) => { segments = s; }, close: () => server.close() });
  }));
}
// Um socket de mentira: on(evento, fn) e emit(evento, dados) com resposta.
function fakeSocket(id) {
  const bus = new EventEmitter();
  return { id, on: (e, fn) => bus.on(e, fn), ask: (e, data) => new Promise((resolve) => bus.emit(e, data, resolve)) };
}
const allow = () => true;

test('replay pelo servidor: grava só o que alguém quer e para quando ninguém quer', async () => {
  const m = await fakeMediamtx();
  const paths = { 'obs:pub_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa': 'pub_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' };
  const replay = createReplay({ apiUrl: m.base, playbackUrl: m.base, streamPath: (id) => paths[id] || null });
  const a = fakeSocket('a'); const b = fakeSocket('b');
  replay.attach(a, allow); replay.attach(b, allow);
  let r = await a.ask('replay:want', { streams: ['obs:pub_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'obs:desconhecida'] });
  assert.deepEqual(r.recording, ['obs:pub_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa']);
  assert.ok(m.configs.has('~^pub_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa$'));
  r = await b.ask('replay:want', { streams: ['obs:pub_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'] });
  assert.equal(m.calls.filter((c) => c.startsWith('POST')).length, 1, 'o segundo não liga de novo');
  await a.ask('replay:want', { streams: [] });
  assert.ok(m.configs.has('~^pub_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa$'), 'a B ainda quer');
  replay.forget('b');
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(!m.configs.has('~^pub_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa$'), 'ninguém quer: para de gravar');
  m.close();
});

test('replay pelo servidor: o clipe sai do último trecho contínuo, começando dentro dele', async () => {
  const m = await fakeMediamtx();
  const path = 'pub_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const replay = createReplay({ apiUrl: m.base, playbackUrl: m.base, streamPath: (id) => (id === 'obs:x' ? path : null) });
  const a = fakeSocket('a'); const other = fakeSocket('c');
  replay.attach(a, allow); replay.attach(other, allow);
  await a.ask('replay:want', { streams: ['obs:x'] });
  // Um trecho antigo (antes de desligar e ligar de novo) e o atual, de 7 s.
  const now = Date.now();
  const current = new Date(now - 7000).toISOString().replace('Z', '938Z'); // em microssegundos, como o MediaMTX
  m.setSegments([{ start: new Date(now - 120000).toISOString(), duration: 30 }, { start: current, duration: 7 }]);
  const r = await a.ask('replay:clip', { stream: 'obs:x', seconds: 30 });
  assert.ok(r.url && r.url.startsWith('/replay/'), JSON.stringify(r));
  assert.ok(r.seconds >= 6 && r.seconds <= 7, `só o trecho atual (${r.seconds} s)`);
  // Quem não ligou o replay dessa transmissão não pede o clipe.
  const denied = await other.ask('replay:clip', { stream: 'obs:x', seconds: 30 });
  assert.match(denied.error, /não está gravando replay/);
  // O MP4 vem do MediaMTX, com o começo dentro do trecho.
  const res = { headers: {}, statusCode: 0, chunks: [], status(code) { this.statusCode = code; return this; }, setHeader(k, v) { this.headers[k] = v; }, end() { this.done = true; } };
  const { PassThrough } = require('node:stream');
  const out = new PassThrough(); const got = [];
  out.on('data', (c) => got.push(c));
  Object.assign(out, { status: res.status, setHeader: res.setHeader, headers: {} });
  await replay.serve({ params: { token: r.url.split('/').pop() } }, out);
  await new Promise((resolve) => out.on('finish', resolve));
  assert.equal(Buffer.concat(got).toString(), 'MP4!');
  const get = m.calls.find((c) => c.startsWith('GET /get'));
  const start = Date.parse(new URL(`http://x${get.slice(4)}`).searchParams.get('start'));
  assert.ok(start > Date.parse(current.replace('938Z', 'Z')), 'começa depois do início do trecho (os microssegundos)');
  // A chave vale uma vez só.
  const again = { status(code) { this.statusCode = code; return this; }, end() {} };
  await replay.serve({ params: { token: r.url.split('/').pop() } }, again);
  assert.equal(again.statusCode, 404);
  m.close();
});

test('replay pelo servidor: pouco gravado ainda avisa', async () => {
  const m = await fakeMediamtx();
  const replay = createReplay({ apiUrl: m.base, playbackUrl: m.base, streamPath: () => 'pub_cccccccccccccccccccccccccccccccc' });
  const a = fakeSocket('a');
  replay.attach(a, allow);
  await a.ask('replay:want', { streams: ['obs:y'] });
  m.setSegments([{ start: new Date(Date.now() - 1000).toISOString(), duration: 1 }]);
  const r = await a.ask('replay:clip', { stream: 'obs:y', seconds: 30 });
  assert.match(r.error, /Ainda não há o bastante/);
  m.close();
});

test('replay pelo servidor: ao iniciar, apaga só as gravações que sobraram', async () => {
  const m = await fakeMediamtx();
  for (const name of ['all_others', '~^pub_dddddddddddddddddddddddddddddddd$', 'pub_eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', 'camera_sala', '~^outro$']) m.configs.add(name);
  const replay = createReplay({ apiUrl: m.base, playbackUrl: m.base, streamPath: () => null });
  await replay.reset();
  assert.deepEqual([...m.configs].sort(), ['all_others', 'camera_sala', '~^outro$']);
  m.close();
});

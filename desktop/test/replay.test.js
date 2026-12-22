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
  let body = Buffer.from('MP4!');
  let getStatus = 200;
  const gets = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    calls.push(`${req.method} ${url.pathname}${url.search}`);
    if (url.pathname.startsWith('/v3/config/paths/add/')) { const name = decodeURIComponent(url.pathname.split('/').pop()); if (configs.has(name)) { res.statusCode = 400; return res.end(); } configs.add(name); return res.end('{}'); }
    if (url.pathname.startsWith('/v3/config/paths/delete/')) { configs.delete(decodeURIComponent(url.pathname.split('/').pop())); return res.end('{}'); }
    if (url.pathname === '/v3/config/paths/list') return res.end(JSON.stringify({ items: [...configs].map((name) => ({ name })) }));
    if (url.pathname === '/list') return res.end(JSON.stringify(segments));
    if (url.pathname === '/get') {
      const done = { finished: false };
      gets.push(done);
      res.on('finish', () => { done.finished = true; });
      if (getStatus !== 200) { res.statusCode = getStatus; return res.end(); }
      res.setHeader('Content-Type', 'video/mp4');
      return res.end(body);
    }
    res.statusCode = 404; res.end();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${server.address().port}`;
    resolve({ base, calls, configs, gets, setSegments: (s) => { segments = s; }, setBody: (b) => { body = b; }, setGetStatus: (code) => { getStatus = code; }, close: () => { server.close(); server.closeAllConnections(); } });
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
  // A sala recebe o mesmo instante que vai para o MediaMTX (o tempo zero do MP4) e a duração.
  assert.equal(r.start, start, 'o início devolvido é o pedido ao MediaMTX');
  assert.equal(Number(new URL(`http://x${get.slice(4)}`).searchParams.get('duration')), Number(r.duration.toFixed(3)));
  // A chave vale uma vez só.
  const again = { status(code) { this.statusCode = code; return this; }, end() {} };
  await replay.serve({ params: { token: r.url.split('/').pop() } }, again);
  assert.equal(again.statusCode, 404);
  m.close();
});

// Um clipe pedido e pronto para baixar: { replay, m, token, dir, logs }.
async function clipReady(m, opts = {}) {
  const fs = require('node:fs');
  const os = require('node:os');
  const dir = fs.mkdtempSync(require('node:path').join(os.tmpdir(), 'wss-replay-test-'));
  const logs = [];
  const replay = createReplay({ apiUrl: m.base, playbackUrl: m.base, streamPath: () => 'pub_dddddddddddddddddddddddddddddddd', tempDir: dir, log: (t) => logs.push(t), ...opts });
  const a = fakeSocket('a');
  replay.attach(a, allow);
  await a.ask('replay:want', { streams: ['obs:z'] });
  m.setSegments([{ start: new Date(Date.now() - 20000).toISOString(), duration: 20 }]);
  const r = await a.ask('replay:clip', { stream: 'obs:z', seconds: 30 });
  return { replay, token: r.url.split('/').pop(), dir, logs };
}

// Quem baixa, de mentira: lê um pedaço e espera (gap ms); gap null: não lê nada.
function slowReader(gap) {
  const { PassThrough } = require('node:stream');
  const out = new PassThrough({ highWaterMark: 64 * 1024 });
  Object.assign(out, { status() { return out; }, setHeader(k, v) { out.headers[k] = v; }, headers: {} });
  const got = [];
  const done = new Promise((resolve) => out.on('close', () => resolve(Buffer.concat(got))));
  if (gap != null) (async () => { try { for await (const chunk of out) { got.push(chunk); await new Promise((r) => setTimeout(r, gap)); } } catch {} })();
  return { out, done };
}

test('replay pelo servidor: devagar mas andando, o clipe chega inteiro (sem prazo para terminar)', async () => {
  const fs = require('node:fs');
  const m = await fakeMediamtx();
  const big = Buffer.alloc(1024 * 1024, 7);
  m.setBody(big);
  const { replay, token, dir, logs } = await clipReady(m, { idleTimeout: 250 });
  const { out, done } = slowReader(60);
  const t0 = Date.now();
  await replay.serve({ params: { token } }, out);
  const got = await done;
  assert.ok(Date.now() - t0 > 500, 'demorou mais que o tempo sem andar');
  assert.equal(got.length, big.length, 'chegou inteiro');
  // Leitor lento: o log diz que a demora foi esperando quem baixa, não o MediaMTX.
  const line = logs.find((l) => /clipe de pub_d+: 1\.0 MB, \d+ s de vídeo, em/.test(l)) || '';
  assert.ok(line, JSON.stringify(logs));
  assert.ok(Number(/esperando quem baixa: ([\d.]+) s/.exec(line)?.[1]) >= 0.3, line);
  assert.deepEqual(fs.readdirSync(dir), [], 'nada no disco');
  m.close();
});

test('replay pelo servidor: nada andando, desiste e fica no log', async () => {
  const m = await fakeMediamtx();
  m.setBody(Buffer.alloc(4 * 1024 * 1024, 7));
  const { replay, token, logs } = await clipReady(m, { idleTimeout: 200 });
  const { out, done } = slowReader(null);
  await replay.serve({ params: { token } }, out);
  await done;
  assert.ok(logs.some((l) => /parou no meio .*nada andou/.test(l)), JSON.stringify(logs));
  m.close();
});

test('replay pelo servidor: o MediaMTX falhou, responde 502 e fica no log', async () => {
  const fs = require('node:fs');
  const m = await fakeMediamtx();
  m.setGetStatus(500);
  const { replay, token, dir, logs } = await clipReady(m);
  const res = { status(code) { this.statusCode = code; return this; }, end() { this.ended = true; } };
  await replay.serve({ params: { token } }, res);
  assert.equal(res.statusCode, 502);
  assert.ok(logs.some((l) => /não foi possível pegar o clipe/.test(l)), JSON.stringify(logs));
  assert.deepEqual(fs.readdirSync(dir), []);
  m.close();
});

test('replay pelo servidor: ao iniciar, apaga os arquivos de passagem que sobraram', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const m = await fakeMediamtx();
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'wss-replay-test-'));
  fs.writeFileSync(path.join(dir, 'wss-replay-abc.mp4'), 'x');
  fs.writeFileSync(path.join(dir, 'outro.txt'), 'x');
  const replay = createReplay({ apiUrl: m.base, playbackUrl: m.base, streamPath: () => null, tempDir: dir });
  await replay.reset();
  assert.deepEqual(fs.readdirSync(dir), ['outro.txt']);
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

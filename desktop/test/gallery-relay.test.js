const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createGalleryRelay } = require('../../server/gallery');

const ITEM = (n, thumb = false) => ({ id: String(n).repeat(24).slice(0, 24), kind: 'clip', name: `${n}.mp4`, size: 10, savedAt: n, thumb });

// Um socket de mentira: o que o servidor escuta (send), o que ele manda (emitted) e o que ele
// pergunta ao app (reply: a resposta; undefined: não responde).
function fakeSocket(id, reply) {
  const bus = new EventEmitter();
  const s = {
    id, emitted: [], asked: 0, reply,
    on: (e, fn) => bus.on(e, fn),
    send: (e, data) => new Promise((resolve) => { bus.emit(e, data, resolve); if (e === 'gallery:index') setTimeout(resolve, 20); }),
    emit: (e, data) => s.emitted.push([e, data]),
    timeout: (ms) => ({ emit: (_e, data, cb) => {
      s.asked += 1;
      const r = typeof s.reply === 'function' ? s.reply(data) : s.reply;
      if (r === undefined) setTimeout(() => cb(new Error('timeout')), ms); else setTimeout(() => cb(null, r), 5);
    } }),
  };
  return s;
}
function room(ownerReply, opts = {}) {
  const sockets = new Map();
  const users = new Map([['v', { name: 'Ana' }], ['o', { name: 'Bia', gallery: true }]]);
  const owner = fakeSocket('o', ownerReply);
  const viewer = fakeSocket('v');
  sockets.set('o', owner); sockets.set('v', viewer);
  const logs = [];
  const relay = createGalleryRelay({ io: { sockets: { sockets } }, users, log: (t) => logs.push(t), ...opts });
  relay.attach(viewer, () => true);
  relay.attach(owner, () => true);
  return { viewer, owner, logs, relay, users };
}
// Uma resposta HTTP de mentira para /gallery/<chave>/<id>/thumb.
function fakeRes() {
  return { headers: {}, status(c) { this.statusCode = c; return this; }, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; this.done = true; } };
}

test('galeria dos outros: sem índice, pergunta ao app; a lista chega com a chave', async () => {
  const { viewer, owner, logs } = room({ items: [ITEM(1)] });
  const r = await viewer.send('gallery:list', { owner: 'o' });
  assert.ok(r.token && r.items.length === 1, JSON.stringify(r));
  assert.equal(owner.asked, 1);
  assert.deepEqual(logs, []);
});

test('galeria dos outros: com o índice que o app mandou, a lista vem na hora, sem perguntar ao app', async () => {
  const { viewer, owner } = room(undefined);
  await owner.send('gallery:index', { items: [ITEM(1), ITEM(2), { id: 'ruim' }] });
  const t0 = Date.now();
  const r = await viewer.send('gallery:list', { owner: 'o' });
  assert.ok(Date.now() - t0 < 50, 'na hora');
  assert.equal(owner.asked, 0, 'o app não foi perguntado');
  assert.deepEqual(r.items.map((i) => i.name), ['1.mp4', '2.mp4']);
});

test('galeria dos outros: índice novo, quem está com ela aberta é avisado', async () => {
  const { viewer, owner } = room(undefined);
  await owner.send('gallery:index', { items: [ITEM(1)] });
  await viewer.send('gallery:list', { owner: 'o' });
  await owner.send('gallery:index', { items: [ITEM(1), ITEM(2)] });
  assert.deepEqual(viewer.emitted.filter(([e]) => e === 'gallery:changed'), [['gallery:changed', { owner: 'o' }]]);
  const r = await viewer.send('gallery:list', { owner: 'o' });
  assert.equal(r.items.length, 2);
});

test('galeria dos outros: a miniatura já pedida vem da memória; desligar a galeria apaga índice e miniaturas', async () => {
  const { viewer, owner, relay, users } = room((req) => (req.part === 'thumb' ? { data: Buffer.from('jpg') } : undefined));
  await owner.send('gallery:index', { items: [ITEM(1, true)] });
  const { token } = await viewer.send('gallery:list', { owner: 'o' });
  const ask = { params: { token, id: ITEM(1).id, part: 'thumb' }, headers: {}, query: {} };
  const a = fakeRes(); await relay.serve(ask, a);
  const b = fakeRes(); await relay.serve(ask, b);
  assert.equal(String(a.body), 'jpg');
  assert.equal(String(b.body), 'jpg');
  assert.equal(owner.asked, 1, 'a segunda veio da memória');
  relay.off('o');
  users.get('o').gallery = true;
  owner.reply = { items: [] };
  await viewer.send('gallery:list', { owner: 'o' });
  assert.equal(owner.asked, 2, 'sem índice: pergunta ao app de novo');
});

test('galeria dos outros: o app não conseguiu ler a pasta, aparece o erro (não uma galeria vazia) e fica no log', async () => {
  const { viewer, logs } = room({ error: 'unavailable' });
  const r = await viewer.send('gallery:list', { owner: 'o' });
  assert.equal(r.error, 'Não foi possível abrir essa galeria agora.');
  assert.ok(logs.some((l) => /app de Bia não conseguiu ler a pasta/.test(l)), JSON.stringify(logs));
});

test('galeria dos outros: o app não respondeu, erro e log', async () => {
  const { viewer, logs } = room(undefined, { listTimeout: 50 });
  const r = await viewer.send('gallery:list', { owner: 'o' });
  assert.equal(r.error, 'Não foi possível abrir essa galeria agora.');
  assert.ok(logs.some((l) => /app de Bia não mandou a lista/.test(l)), JSON.stringify(logs));
});

test('galeria dos outros: a voz do clipe passa pelo servidor só em WAV, e o índice leva a voz e o início', async () => {
  const wav = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(40)]);
  let type = 'audio/wav';
  const { viewer, owner, relay } = room((req) => (req.part === 'voice' ? { data: wav, size: wav.length, type, name: 'a_voz.wav', start: req.start } : undefined));
  await owner.send('gallery:index', { items: [{ ...ITEM(1), voice: true, start: 1765805402000 }, ITEM(2)] });
  const { token, items } = await viewer.send('gallery:list', { owner: 'o' });
  assert.deepEqual(items.map((i) => [i.voice, i.start]), [[true, 1765805402000], [false, null]]);
  assert.deepEqual(items.map((i) => i.voices), [[''], []], 'um app antigo não diz de quem é: uma voz só, com todos');
  const ask = { params: { token, id: ITEM(1).id, part: 'voice' }, headers: { range: 'bytes=0-' }, query: {} };
  const a = fakeRes(); await relay.serve(ask, a);
  assert.deepEqual([a.statusCode, a.headers['Content-Type'], a.headers['Content-Range'], a.body.length], [206, 'audio/wav', `bytes 0-${wav.length - 1}/${wav.length}`, wav.length]);
  // Um app antigo manda o vídeo no lugar da voz: não passa.
  type = 'video/mp4';
  const b = fakeRes(); await relay.serve(ask, b);
  assert.equal(b.statusCode, 404);
  const c = fakeRes(); await relay.serve({ ...ask, params: { ...ask.params, part: 'outra' } }, c);
  assert.equal(c.statusCode, 404, 'só media, voice e thumb');
});

test('galeria dos outros: a voz de cada pessoa, pelo número dela na lista', async () => {
  const asked = [], voice = (n) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(8, n)]);
  const { viewer, owner, relay } = room((req) => { asked.push(req.n); return req.part === 'voice' ? { data: voice(req.n), size: 12, type: 'audio/wav', name: 'a.wav', start: req.start } : undefined; });
  await owner.send('gallery:index', { items: [{ ...ITEM(1), voice: true, voices: ['Ana', 'Bia', 7, 'x'.repeat(300)] }, { ...ITEM(2), voices: ['Ana'] }] });
  const { token, items } = await viewer.send('gallery:list', { owner: 'o' });
  assert.deepEqual(items.map((i) => i.voices), [['Ana', 'Bia', '', 'x'.repeat(80)], []]);
  for (const [n, want] of [['1', 1], [undefined, 0], ['-3', 0], ['abc', 0], ['1e9', 99]]) {
    const res = fakeRes(); await relay.serve({ params: { token, id: ITEM(1).id, part: 'voice' }, headers: { range: 'bytes=0-' }, query: { n } }, res);
    assert.deepEqual([res.statusCode, res.body[11], asked.at(-1)], [206, want, want]);
  }
});

test('galeria dos outros: tipo fora da galeria (um app mexido mandando HTML) não passa, e o nome baixado é do tipo', async () => {
  let reply = { data: Buffer.from('<script>alert(1)</script>'), size: 25, type: 'text/html', name: 'x.html' };
  const { viewer, owner, relay } = room((req) => (req.part === 'media' ? reply : undefined));
  await owner.send('gallery:index', { items: [ITEM(1)] });
  const { token } = await viewer.send('gallery:list', { owner: 'o' });
  for (const headers of [{}, { range: 'bytes=0-' }, { range: 'bytes=-10' }]) {
    const res = fakeRes();
    await relay.serve({ params: { token, id: ITEM(1).id, part: 'media' }, headers, query: {} }, res);
    assert.equal(res.statusCode, 404, JSON.stringify(headers));
    assert.equal(res.headers['X-Content-Type-Options'], 'nosniff');
    assert.match(res.headers['Content-Security-Policy'], /sandbox/);
  }
  reply = { data: Buffer.from('mp4'), size: 3, type: 'video/mp4', name: 'clipe.exe' };
  const chunks = [];
  const res = { ...fakeRes(), write(b) { chunks.push(b); return true; } };
  await relay.serve({ params: { token, id: ITEM(1).id, part: 'media' }, headers: {}, query: { download: '1' } }, res);
  assert.equal(res.headers['Content-Type'], 'video/mp4');
  assert.equal(res.headers['Content-Disposition'], "attachment; filename*=UTF-8''clipe.mp4");
});

test('galeria dos outros: as miniaturas mais novas vêm do app assim que o índice chega, e a chave é a mesma ao abrir de novo', async () => {
  const asked = [];
  const { viewer, owner, relay } = room((data) => { asked.push(data.id); return { data: Buffer.from([0xff, 0xd8, 1, 2]), type: 'image/jpeg' }; });
  await owner.send('gallery:index', { items: [ITEM(1, true), ITEM(2, true), ITEM(3, false)] });
  for (let i = 0; i < 50 && asked.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(asked.sort(), [ITEM(1).id, ITEM(2).id], 'só as que têm miniatura');
  const first = await viewer.send('gallery:list', { owner: 'o' });
  const again = await viewer.send('gallery:list', { owner: 'o' });
  assert.equal(first.token, again.token, 'a mesma chave');
  const before = owner.asked;
  const res = fakeRes();
  await relay.serve({ params: { token: first.token, id: ITEM(1).id, part: 'thumb' }, query: { v: '10' }, headers: {} }, res);
  assert.equal(owner.asked, before, 'da memória, sem perguntar ao app');
  assert.equal(res.headers['Content-Type'], 'image/jpeg');
  assert.match(res.headers['Cache-Control'], /max-age=86400/);
});

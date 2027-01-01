// Continuar de onde parou e as filas guardadas: o arquivo (youtube-saved.js) e o caminho inteiro
// pela sala (youtube.js), com sockets de mentira e um relógio que a gente anda.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createYouTube } = require('../../server/youtube');
const { createYouTubeSaved, finished } = require('../../server/youtube-saved');

const A = 'aaaaaaaaaa1', B = 'bbbbbbbbbb2', C = 'cccccccccc3', D = 'dddddddddd4';
const items = (...ids) => ids.map((id) => ({ id, title: `Título ${id}` }));
const tmp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-yt-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return path.join(dir, 'youtube.json'); };

test('guardado: o ponto do vídeo vale a partir de 30 s e some perto do fim', () => {
  const s = createYouTubeSaved();
  const see = (pos, seconds = 30, duration = 600) => s.watched('a:1', A, { pos, seconds, duration });
  see(20); assert.equal(s.point('a:1', A), null, 'no comecinho não há o que continuar');
  see(200, 5); assert.equal(s.point('a:1', A), null, 'passou rápido: não vale');
  see(200.8); assert.deepEqual(s.point('a:1', A), { pos: 200, duration: 600 });
  assert.equal(s.point('a:2', A), null, 'outra pessoa não vê');
  see(40, 60); assert.equal(s.point('a:1', A).pos, 200, 'reabriu do começo e saiu: fica o de antes');
  see(150, 130); assert.equal(s.point('a:1', A).pos, 150, 'viu 2 minutos de novo: vale o novo');
  see(590); assert.equal(s.point('a:1', A), null, 'terminou');
  s.watched('a:1', 'não é id', { pos: 100, seconds: 50 });
  assert.equal(s.point('a:1', 'não é id'), null);
  assert.deepEqual([finished(570, 600), finished(581, 600), finished(7100, 7200), finished(7111, 7200), finished(9999, 0)], [false, true, false, true, false]);
});

test('guardado: filas com nome ficam, recentes são as 5 últimas e somem ao terminar', () => {
  let clock = 1e12;
  const s = createYouTubeSaved({ now: () => (clock += 1000), maxQueues: 2 });
  const named = s.keep('a:1', null, { name: '  Aulas\n ', items: items(A, B), index: 1, pos: 70.9 });
  const [q] = s.list('a:1');
  assert.deepEqual([q.id, q.name, q.video, q.index, q.total, q.pos], [named, 'Aulas', B, 1, 2, 70]);
  const recent = [];
  for (let i = 0; i < 7; i += 1) recent.push(s.keep('a:1', null, { items: items(C, D, `videonumer${i}`), index: 0, pos: 40 }));
  assert.deepEqual(s.list('a:1').map((x) => x.id), [...recent.slice(2).reverse(), named], 'as 5 últimas e a que tem nome');
  assert.equal(s.keep('a:1', recent[0], { items: items(C, D), index: 1, pos: 1 }), null, 'a que saiu da lista não volta');
  assert.equal(s.keep('a:1', recent[6], { items: items(C, D), index: 2, pos: 0 }), null, 'recente que termina some');
  assert.equal(s.queue('a:1', recent[6]), null);
  assert.equal(s.keep('a:1', named, { items: items(A, B), index: 2, pos: 0 }), named, 'com nome, fica');
  assert.deepEqual([s.list('a:1').find((x) => x.id === named).index, s.list('a:1').find((x) => x.id === named).video], [2, A]);
  // Um vídeo só, aberto de novo, não repete na lista.
  s.keep('b', null, { items: items(A), index: 0, pos: 50 });
  s.keep('b', null, { items: items(A), index: 0, pos: 90 });
  assert.deepEqual(s.list('b').map((x) => x.pos), [90]);
  // O limite das com nome.
  assert.ok(s.keep('a:1', null, { name: 'Dois', items: items(A), index: 0, pos: 0 }));
  assert.equal(s.full('a:1'), true);
  assert.equal(s.keep('a:1', null, { name: 'Três', items: items(A), index: 0, pos: 0 }), null);
  assert.equal(s.keep('a:1', named, { name: 'Novo nome', items: items(A, B), index: 0, pos: 0 }), named, 'mudar o nome ainda pode');
  assert.equal(s.removeQueue('b', named), false, 'ninguém apaga a de outra pessoa');
  assert.equal(s.removeQueue('a:1', named), true);
  assert.equal(s.full('a:1'), false);
});

test('guardado: volta do arquivo, ignora o que estiver estragado, e a conta apagada some', async (t) => {
  const file = tmp(t);
  const s = createYouTubeSaved({ file });
  s.watched('a:1', A, { pos: 754, seconds: 30, duration: 3600 });
  const id = s.keep('a:1', null, { name: 'Aulas', items: [{ id: A, title: 'Um', start: 12 }, ...items(B)], index: 1, pos: 33 });
  s.watched('c:abc', B, { pos: 100, seconds: 30, duration: 600 });
  assert.equal(await s.close(), true);
  const back = createYouTubeSaved({ file });
  assert.deepEqual(back.point('a:1', A), { pos: 754, duration: 3600 });
  assert.deepEqual(back.queue('a:1', id), s.queue('a:1', id));
  back.removePerson('a:1');
  back.watched('a:1', A, { pos: 800, seconds: 30, duration: 3600 });
  assert.equal(back.keep('a:1', null, { items: items(A, B), index: 0, pos: 50 }), null, 'sair da sala depois não guarda de novo');
  assert.equal(await back.close(), true);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).people), ['c:abc']);

  const now = Date.now();
  fs.writeFileSync(file, JSON.stringify({ v: 1, people: { x: null, y: { videos: { [A]: 'oi', ruim: [50, 60, now], [B]: [50, 60, now], [C]: [50, 60, 1] }, queues: [null, { id: 'x' }, { id: 'abcdefabcdef', items: [{ id: 'ruim' }, { id: D }], index: 9 }] } } }));
  const odd = createYouTubeSaved({ file });
  assert.deepEqual([odd.point('y', A), odd.point('y', B)?.pos, odd.point('y', C)], [null, 50, null], 'o de mais de um ano sai');
  assert.deepEqual(odd.queue('y', 'abcdefabcdef').items, [{ id: D, title: '' }]);
  fs.writeFileSync(file, '{ quebrado');
  let failed = 0;
  assert.deepEqual(createYouTubeSaved({ file, onError: () => { failed += 1; } }).list('y'), []);
  assert.equal(failed, 1);
});

// ---------- pela sala ----------
function harness({ saved, ...options } = {}) {
  const users = new Map(), handlers = new Map(), sent = [];
  let clock = 1e12;
  const now = () => clock;
  const keep = saved || createYouTubeSaved({ now });
  const io = { to: () => ({ emit: (event, data) => sent.push({ event, data }) }) };
  const yt = createYouTube({ io, users, roomKey: (r) => r, allow: () => true, now, saved: keep, graceMs: 1000, ...options });
  const join = (id, name, extra = {}) => {
    const user = { id, name, room: 'sala', account: `conta${name}`, ...extra };
    const socket = { id, on: (event, fn) => handlers.set(`${id}:${event}`, fn), emit() {} };
    users.set(id, user);
    yt.attach(socket);
    yt.onEnter(socket, user);
    return { user, ask: (event, msg) => new Promise((resolve) => handlers.get(`${id}:${event}`)(msg, resolve)), leave: () => { users.delete(id); yt.onLeave(user); } };
  };
  const last = () => [...sent].reverse().find((m) => m.event === 'yt:state')?.data;
  // Assistindo: cada pessoa avisa a cada 10 s, como a página faz.
  const watch = async (id, seconds, ...who) => {
    for (let t = 0; t <= seconds; t += 10) {
      for (const p of who) await p.ask('yt:seen', { id, video: last().video.uid });
      if (t < seconds) clock += 10000;
    }
  };
  return { yt, join, last, watch, saved: keep, sent, tick: (ms) => { clock += ms; } };
}

test('sala: pôr de novo um vídeo que já começou pergunta, e Continuar leva todos ao ponto', async () => {
  const h = harness();
  const ana = h.join('s1', 'Ana'), bia = h.join('s2', 'Bia'), caio = h.join('s3', 'Caio');
  const first = await ana.ask('yt:start', { url: A });
  assert.equal(first.resume, undefined, 'nunca visto: não pergunta');
  await ana.ask('yt:meta', { id: first.id, video: A, duration: 3600 });
  await h.watch(first.id, 300, ana, bia); // o Caio está na sala, mas não vê
  await ana.ask('yt:stop', { id: first.id });

  const again = await ana.ask('yt:start', { url: `https://youtu.be/${A}` });
  assert.equal(again.resume.pos, 300);
  assert.equal(h.last().pos, 0, 'enquanto não responde, toca do começo');
  assert.ok(!JSON.stringify(h.sent).includes('resume') && !JSON.stringify(h.last()).includes('offer'), 'a sala não recebe o ponto de ninguém');
  assert.match((await bia.ask('yt:resume', { id: again.id, uid: again.resume.uid })).error, /não está mais na fila/, 'só quem pôs responde');
  assert.ok((await ana.ask('yt:resume', { id: again.id, uid: again.resume.uid })).ok);
  assert.deepEqual([h.last().pos, h.last().playing], [300, true]);
  assert.match((await ana.ask('yt:resume', { id: again.id, uid: again.resume.uid })).error, /./, 'uma vez só');
  await ana.ask('yt:stop', { id: again.id });

  // Quem assistia com ela também tem o ponto; quem só estava na sala, não.
  const b = await bia.ask('yt:start', { url: A });
  assert.equal(b.resume.pos, 300);
  const c = await caio.ask('yt:start', { url: A });
  assert.equal(c.resume, undefined);
  // O link com o momento já diz de onde.
  const timed = await bia.ask('yt:load', { id: b.id, url: `https://youtu.be/${A}?t=45` });
  assert.deepEqual([timed.resume, h.last().pos], [undefined, 45]);
});

test('sala: na fila, Continuar marca de onde o vídeo começa', async () => {
  const h = harness();
  h.saved.watched('a:contaAna', B, { pos: 500, seconds: 60, duration: 3600 });
  const ana = h.join('s1', 'Ana');
  const { id } = await ana.ask('yt:start', { url: A });
  const res = await ana.ask('yt:load', { id, url: B, queue: true });
  assert.equal(res.resume.pos, 500);
  assert.equal(h.last().queue[0].start, undefined);
  await ana.ask('yt:resume', { id, uid: res.resume.uid });
  assert.equal(h.last().queue[0].start, 500);
  await ana.ask('yt:next', { id });
  assert.deepEqual([h.last().video.id, h.last().pos], [B, 500]);
  const same = await ana.ask('yt:load', { id, url: B, queue: true });
  assert.equal(same.resume, undefined, 'o mesmo que já toca não pergunta');
});

test('sala: salvar a fila com nome, abrir outra e voltar para ela no mesmo ponto', async () => {
  const h = harness();
  const ana = h.join('s1', 'Ana'), bia = h.join('s2', 'Bia');
  const { id } = await ana.ask('yt:start', {});
  assert.match((await ana.ask('yt:save', { id, name: 'Aulas' })).error, /Escolha um vídeo/);
  for (const url of [A, B, C]) await ana.ask('yt:load', { id, url, queue: true });
  assert.match((await ana.ask('yt:save', { id, name: '  ' })).error, /nome/);
  const named = await ana.ask('yt:save', { id, name: 'Aulas' });
  assert.deepEqual(named.queues.map((q) => [q.name, q.total]), [['Aulas', 3]]);
  assert.equal(named.current, named.queues[0].id);
  await ana.ask('yt:next', { id });
  await h.watch(id, 120, ana);
  assert.deepEqual((await bia.ask('yt:saved', { id })).queues, [], 'a Bia não vê as da Ana');
  assert.match((await bia.ask('yt:saved-play', { id, saved: named.current })).error, /Só quem abriu/);
  await ana.ask('yt:stop', { id });

  // Outro YouTube, com outra fila: continua a salva, e a que estava tocando fica nas recentes.
  const two = await ana.ask('yt:start', { url: D });
  await h.watch(two.id, 60, ana);
  const back = await ana.ask('yt:saved-play', { id: two.id, saved: named.current });
  const st = h.last();
  assert.deepEqual([st.video.id, st.pos, st.playing, st.queue.map((q) => q.id), st.last.what], [B, 120, true, [C], 'saved']);
  assert.equal(back.current, named.current);
  assert.deepEqual(back.queues.filter((q) => !q.name).map((q) => [q.video, q.pos]), [[D, 60]]);
  // O que muda daqui em diante vai para a mesma fila.
  await ana.ask('yt:load', { id: two.id, url: D, queue: true });
  const grown = await ana.ask('yt:saved', { id: two.id });
  assert.deepEqual(grown.queues.filter((q) => q.name).map((q) => [q.name, q.index, q.total]), [['Aulas', 1, 4]]);
  // Nome novo, sem duplicar; apagar.
  const renamed = await ana.ask('yt:save', { id: two.id, name: 'Curso' });
  assert.deepEqual(renamed.queues.filter((q) => q.name).map((q) => q.name), ['Curso']);
  assert.match((await bia.ask('yt:saved-remove', { id: two.id, saved: named.current })).error, /não existe mais/);
  const gone = await ana.ask('yt:saved-remove', { id: two.id, saved: named.current });
  assert.deepEqual([gone.queues.some((q) => q.name), gone.current], [false, null]);
  assert.match((await ana.ask('yt:saved-play', { id: two.id, saved: named.current })).error, /não existe mais/);
});

test('sala: a fila que termina sai das recentes; a com nome recomeça', async () => {
  const h = harness();
  const ana = h.join('s1', 'Ana');
  const { id } = await ana.ask('yt:start', { url: A });
  await ana.ask('yt:load', { id, url: B, queue: true });
  assert.equal((await ana.ask('yt:saved', { id })).queues.length, 1, 'a recente se guarda sozinha');
  const finish = async (video) => { await ana.ask('yt:meta', { id, video, duration: 100 }); h.tick(100000); await ana.ask('yt:ended', { id, video }); };
  await finish(A); await finish(B);
  assert.deepEqual((await ana.ask('yt:saved', { id })).queues, []);
  const named = await ana.ask('yt:save', { id, name: 'Clipes' });
  assert.deepEqual([named.queues[0].index, named.queues[0].total], [2, 2], 'salva depois de acabar');
  await ana.ask('yt:saved-play', { id, saved: named.current });
  assert.deepEqual([h.last().video.id, h.last().pos, h.last().queue.map((q) => q.id)], [A, 0, [B]]);
});

test('sala: sair guarda o ponto, a conta apagada não, e o reinício continua do arquivo', async (t) => {
  const file = tmp(t);
  const before = harness({ saved: createYouTubeSaved({ file }) });
  const ana = before.join('s1', 'Ana'), bia = before.join('s2', 'Bia');
  const { id } = await ana.ask('yt:start', { url: A });
  await ana.ask('yt:load', { id, url: B, queue: true });
  await before.watch(id, 90, ana, bia);
  before.tick(5000);
  before.saved.removePerson('a:contaBia');
  bia.leave();
  ana.leave();
  assert.equal(before.saved.point('a:contaAna', A).pos, 95, 'o ponto da hora em que saiu');
  assert.equal(before.saved.point('a:contaBia', A), null);
  await before.saved.close();

  const after = harness({ saved: createYouTubeSaved({ file }) });
  const ana2 = after.join('z1', 'Ana');
  const open = await ana2.ask('yt:start', {});
  const { queues } = await ana2.ask('yt:saved', { id: open.id });
  assert.deepEqual(queues.map((q) => [q.video, q.pos, q.total]), [[A, 95, 2]]);
  await ana2.ask('yt:saved-play', { id: open.id, saved: queues[0].id });
  assert.deepEqual([after.last().video.id, after.last().pos, after.last().queue.map((q) => q.id)], [A, 95, [B]]);
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createYouTube, parseVideo, parseTime } = require('../../server/youtube');
const { link } = require('../../public/js/youtube-link');

test('youtube: links aceitos e recusados', () => {
  const id = 'dQw4w9WgXcQ';
  for (const link of [id, `https://www.youtube.com/watch?v=${id}`, `youtube.com/watch?v=${id}&list=PL1`, `https://youtu.be/${id}`,
    `https://m.youtube.com/watch?v=${id}`, `https://music.youtube.com/watch?v=${id}`, `https://www.youtube.com/shorts/${id}`,
    `https://www.youtube.com/live/${id}`, `https://www.youtube-nocookie.com/embed/${id}`]) {
    assert.deepEqual(parseVideo(link), { id, start: 0 }, link);
  }
  assert.deepEqual(parseVideo(`https://youtu.be/${id}?t=90`), { id, start: 90 });
  assert.deepEqual(parseVideo(`https://www.youtube.com/watch?v=${id}&t=1m30s`), { id, start: 90 });
  assert.equal(parseTime('1h2m3s'), 3723);
  for (const bad of ['', 'abc', `https://evil.com/watch?v=${id}`, `https://youtube.com.evil.com/watch?v=${id}`, 'javascript:alert(1)',
    `https://www.youtube.com/watch?v=${id}x`, `https://www.youtube.com/channel/${id}`, 'x'.repeat(3000)]) {
    assert.equal(parseVideo(bad), null, bad);
  }
});

test('youtube: no chat, no Ctrl+V e no arraste, só vale um endereço inteiro, e ele sai limpo', () => {
  const id = 'dQw4w9WgXcQ';
  assert.deepEqual(link(`https://www.youtube.com/watch?v=${id}&list=RD${id}&pp=ygUEdGVzdA%3D%3D`), { id, start: 0, url: `https://youtu.be/${id}` });
  assert.deepEqual(link(`  https://youtu.be/${id}?si=abc&t=1m30s\n`), { id, start: 90, url: `https://youtu.be/${id}?t=90` });
  assert.equal(link(`youtube.com/shorts/${id}`).url, `https://youtu.be/${id}`);
  // Uma palavra de 11 letras é texto, não um vídeo.
  for (const other of [id, `olha https://youtu.be/${id}`, `https://youtu.be/${id} muito bom`, 'https://www.youtube.com/', `https://www.youtube.com/@canal`, `https://exemplo.com/watch?v=${id}`, '', null, undefined]) {
    assert.equal(link(other), null, String(other));
  }
  assert.equal(parseVideo(link(`https://youtu.be/${id}?t=90`).url).start, 90, 'o servidor aceita o endereço limpo');
});

// Uma sala de mentira: sockets que guardam o que receberam e um relógio que a gente anda.
function harness({ canStart = () => null, graceMs = 30000 } = {}) {
  const users = new Map();
  const sent = [];
  let clock = 1_000_000;
  const io = { to: (target) => ({ emit: (event, data) => sent.push({ target, event, data }) }) };
  const handlers = new Map();
  const yt = createYouTube({ io, users, roomKey: (r) => `room:${r}`, allow: () => true, canStart, now: () => clock, graceMs,
    fetchTitle: async (id) => `Título ${id}` });
  const join = (id, name, room = 'sala', extra = {}) => {
    const user = { id, name, room, ...extra };
    users.set(id, user);
    const socket = { id, emitted: [], on: (event, fn) => handlers.set(`${id}:${event}`, fn), emit(event, data) { this.emitted.push({ event, data }); } };
    yt.attach(socket);
    yt.onEnter(socket, user);
    return { user, socket, ask: (event, msg) => new Promise((resolve) => handlers.get(`${id}:${event}`)(msg, resolve)) };
  };
  const last = () => [...sent].reverse().find((m) => m.event === 'yt:state')?.data;
  return { yt, users, sent, join, last, tick: (ms) => { clock += ms; }, now: () => clock };
}

test('youtube: o dono abre, escolhe o vídeo e todos pausam e retomam', async () => {
  const h = harness();
  const ana = h.join('s1', 'Ana');
  const bia = h.join('s2', 'Bia');
  const start = await ana.ask('yt:start', {});
  assert.ok(start.ok && start.id);
  assert.equal((await ana.ask('yt:start', {})).id, start.id, 'uma por pessoa');
  let st = h.last();
  assert.equal(st.owner, 's1');
  assert.equal(st.video, null);
  assert.match((await bia.ask('yt:load', { id: start.id, url: 'dQw4w9WgXcQ' })).error, /Só quem abriu/);
  assert.ok((await ana.ask('yt:load', { id: start.id, url: 'https://youtu.be/dQw4w9WgXcQ?t=10' })).ok);
  st = h.last();
  assert.deepEqual([st.video.id, st.playing, st.pos], ['dQw4w9WgXcQ', true, 10]);
  await new Promise((r) => setImmediate(r));
  assert.equal(h.last().video.title, 'Título dQw4w9WgXcQ', 'o título chega depois');
  h.tick(5000);
  assert.ok((await bia.ask('yt:pause', { id: start.id })).ok, 'qualquer um pausa');
  st = h.last();
  assert.equal(st.playing, false);
  assert.equal(st.pos, 15);
  h.tick(3000);
  assert.ok((await bia.ask('yt:play', { id: start.id })).ok, 'qualquer um retoma');
  st = h.last();
  assert.deepEqual([st.playing, st.pos], [true, 15]);
  assert.match((await bia.ask('yt:seek', { id: start.id, pos: 100 })).error, /Só quem abriu/);
  assert.ok((await ana.ask('yt:seek', { id: start.id, pos: 100 })).ok);
  assert.equal(h.last().pos, 100);
});

test('youtube: quem controla, fila, fim do vídeo', async () => {
  const h = harness();
  const ana = h.join('s1', 'Ana');
  const bia = h.join('s2', 'Bia');
  const { id } = await ana.ask('yt:start', { url: 'dQw4w9WgXcQ' });
  assert.match((await bia.ask('yt:controllers', { id, user: 's2', on: true })).error, /Só quem abriu/);
  assert.ok((await ana.ask('yt:controllers', { id, user: 's2', on: true })).ok);
  assert.deepEqual(h.last().controllers, ['s2']);
  assert.ok((await bia.ask('yt:load', { id, url: 'jNQXAC9IVRw', queue: true })).ok, 'quem controla põe na fila');
  assert.ok((await bia.ask('yt:load', { id, url: 'https://youtu.be/9bZkp7q19f0', queue: true })).ok);
  assert.deepEqual(h.last().queue.map((q) => q.id), ['jNQXAC9IVRw', '9bZkp7q19f0']);
  await ana.ask('yt:meta', { id, video: 'dQw4w9WgXcQ', title: 'Rick', duration: 200 });
  assert.equal(h.last().video.duration, 200);
  // Fim antes da hora (um player adiantado não pula o vídeo dos outros).
  await bia.ask('yt:ended', { id, video: 'dQw4w9WgXcQ' });
  assert.equal(h.last().video.id, 'dQw4w9WgXcQ');
  h.tick(199000);
  await bia.ask('yt:ended', { id, video: 'dQw4w9WgXcQ' });
  await ana.ask('yt:ended', { id, video: 'dQw4w9WgXcQ' });
  let st = h.last();
  assert.deepEqual([st.video.id, st.pos, st.playing, st.queue.length], ['jNQXAC9IVRw', 0, true, 1], 'passa para o próximo uma vez só');
  const uid = st.queue[0].uid;
  assert.ok((await bia.ask('yt:queue', { id, op: 'play', uid })).ok);
  st = h.last();
  assert.deepEqual([st.video.id, st.queue.length], ['9bZkp7q19f0', 0]);
  assert.match((await bia.ask('yt:next', { id })).error, /vazia/);
  await ana.ask('yt:meta', { id, video: '9bZkp7q19f0', duration: 60 });
  h.tick(61000);
  await ana.ask('yt:ended', { id, video: '9bZkp7q19f0' });
  st = h.last();
  assert.deepEqual([st.playing, st.pos], [false, 60], 'sem fila: para no fim');
  await bia.ask('yt:play', { id });
  assert.deepEqual([h.last().playing, h.last().pos], [true, 0], 'play no fim recomeça');
  assert.ok((await ana.ask('yt:controllers', { id, user: 's2', on: false })).ok);
  assert.match((await bia.ask('yt:seek', { id, pos: 5 })).error, /Só quem abriu/);
});

test('youtube: com a fila aberta a todos, quem não controla só adiciona', async () => {
  const h = harness();
  const ana = h.join('s1', 'Ana');
  const bia = h.join('s2', 'Bia');
  const { id } = await ana.ask('yt:start', { url: 'dQw4w9WgXcQ' });
  assert.equal(h.last().openQueue, false, 'começa desligada');
  assert.match((await bia.ask('yt:load', { id, url: 'jNQXAC9IVRw', queue: true })).error, /Só quem abriu/);
  assert.match((await bia.ask('yt:options', { id, openQueue: true })).error, /Só quem abriu/);
  assert.match((await ana.ask('yt:options', { id, openQueue: 'sim' })).error, /inválida/);
  assert.ok((await ana.ask('yt:options', { id, openQueue: true })).ok);
  assert.equal(h.last().openQueue, true);
  assert.ok((await bia.ask('yt:load', { id, url: 'jNQXAC9IVRw', queue: true })).ok);
  let st = h.last();
  assert.deepEqual([st.video.id, st.queue.map((q) => q.id), st.last.what, st.last.name], ['dQw4w9WgXcQ', ['jNQXAC9IVRw'], 'queue', 'Bia']);
  // O resto continua só de quem controla.
  const uid = st.queue[0].uid;
  for (const [event, msg] of [['yt:load', { url: '9bZkp7q19f0' }], ['yt:next', {}], ['yt:seek', { pos: 5 }], ['yt:queue', { op: 'play', uid }], ['yt:queue', { op: 'remove', uid }]]) {
    assert.match((await bia.ask(event, { id, ...msg })).error, /Só quem abriu/, event);
  }
  // A fila acabou e o vídeo parou no fim: o próximo adicionado toca já.
  await ana.ask('yt:next', { id });
  await ana.ask('yt:meta', { id, video: 'jNQXAC9IVRw', duration: 19 });
  h.tick(20000);
  await ana.ask('yt:ended', { id, video: 'jNQXAC9IVRw' });
  assert.equal(h.last().playing, false);
  assert.ok((await bia.ask('yt:load', { id, url: '9bZkp7q19f0', queue: true })).ok);
  st = h.last();
  assert.deepEqual([st.video.id, st.playing, st.queue.length], ['9bZkp7q19f0', true, 0]);
  assert.ok((await ana.ask('yt:options', { id, openQueue: false })).ok);
  assert.match((await bia.ask('yt:load', { id, url: 'jNQXAC9IVRw', queue: true })).error, /Só quem abriu/);
  // Abrir já com ela ligada; num YouTube sem vídeo, o primeiro da fila toca.
  await ana.ask('yt:stop', { id });
  const again = await ana.ask('yt:start', { openQueue: true });
  assert.ok((await bia.ask('yt:load', { id: again.id, url: 'jNQXAC9IVRw', queue: true })).ok);
  assert.deepEqual([h.last().openQueue, h.last().video.id, h.last().playing], [true, 'jNQXAC9IVRw', true]);
});

test('youtube: dono sai, cai e volta, troca de sala; permissão e limite', async () => {
  const h = harness({ graceMs: 1000 });
  const ana = h.join('s1', 'Ana', 'sala', { account: 'a_1' });
  h.join('s2', 'Bia');
  const { id } = await ana.ask('yt:start', { url: 'dQw4w9WgXcQ' });
  // Caiu: continua para os outros, sem dono, e volta com a conexão nova.
  h.users.delete('s1');
  h.yt.onLeave(ana.user, { dropped: true });
  assert.deepEqual([h.last().away, h.last().owner], [true, null]);
  const ana2 = h.join('s3', 'Ana', 'sala', { account: 'a_1' });
  assert.deepEqual([h.last().away, h.last().owner], [false, 's3']);
  assert.ok(ana2.socket.emitted.some((m) => m.event === 'yt:list' && m.data.sessions.length === 1));
  // Trocou de sala: acaba.
  h.users.get('s3').room = 'outra';
  h.yt.onMove(ana2.socket, h.users.get('s3'), 'sala');
  assert.ok(h.sent.some((m) => m.event === 'yt:closed' && m.data.id === id));
  assert.equal(h.yt.sessions.size, 0);
  // Saiu de vez: acaba na hora.
  const { id: id2 } = await ana2.ask('yt:start', {});
  h.users.delete('s3');
  h.yt.onLeave(ana2.user, { dropped: false });
  assert.ok(h.sent.some((m) => m.event === 'yt:closed' && m.data.id === id2));
  // Sem permissão para transmitir.
  const h2 = harness({ canStart: (u) => (u.admin ? null : 'Nesta sala só contas com administração transmitem.') });
  const carla = h2.join('c1', 'Carla');
  assert.match((await carla.ask('yt:start', {})).error, /administração/);
  const people = ['d1', 'd2', 'd3', 'd4', 'd5'].map((sid, i) => h2.join(sid, `P${i}`, 'sala', { admin: true }));
  for (const p of people.slice(0, 4)) assert.ok((await p.ask('yt:start', {})).ok);
  assert.match((await people[4].ask('yt:start', {})).error, /4 YouTubes/);
  // Link ruim e bot.
  assert.match((await people[0].ask('yt:load', { id: [...h2.yt.sessions.keys()][0], url: 'https://vimeo.com/1' })).error, /link de vídeo/);
  const bot = h2.join('b1', 'Robo', 'sala', { bot: true });
  assert.match((await bot.ask('yt:start', {})).error, /Só pessoas/);
});

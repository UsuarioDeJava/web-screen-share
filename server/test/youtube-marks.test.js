// As marcações por cima do YouTube juntos: o formato do vídeo (para cair no mesmo ponto da imagem em
// quadros de tamanhos diferentes) e quem pode marcar.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createYouTube, cleanRatio } = require('../youtube');
const { createRoomServer } = require('../../desktop/test/helpers/room-server.cjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function room(fetchTitle) {
  const states = [], users = new Map([['a', { id: 'a', name: 'Ana', room: 'sala' }]]), on = new Map();
  const yt = createYouTube({ io: { to: () => ({ emit: (event, data) => { if (event === 'yt:state') states.push(data); } }) }, users, roomKey: (r) => r, allow: () => true, fetchTitle });
  yt.attach({ id: 'a', on: (event, fn) => on.set(event, fn), emit() {} });
  const ask = (event, msg) => new Promise((resolve) => on.get(event)(msg, resolve));
  return { yt, ask, last: () => states.at(-1) };
}

test('o formato vem do oEmbed, com os comuns exatos', async () => {
  assert.equal(cleanRatio(200 / 113), 16 / 9);
  assert.equal(cleanRatio(113 / 200), 9 / 16);
  assert.equal(cleanRatio(200 / 150), 4 / 3);
  assert.equal(cleanRatio(200 / 84), 200 / 84);
  for (const bad of [NaN, undefined, 0, -1, 90, Infinity]) assert.equal(cleanRatio(bad), 0);

  const r = room(async (id) => ({ title: `Título ${id}`, ratio: id.startsWith('zoo') ? 200 / 150 : 113 / 200 }));
  const { id } = await r.ask('yt:start', { url: 'https://youtu.be/zooooooooo1' });
  await sleep(5);
  assert.deepEqual([r.last().video.title, r.last().video.ratio], ['Título zooooooooo1', 4 / 3]);
  await r.ask('yt:load', { id, url: 'https://youtu.be/vertical001', queue: true });
  await sleep(5);
  await r.ask('yt:next', { id });
  assert.equal(r.last().video.ratio, 9 / 16, 'o da fila já chega com o formato dele');
});

test('o título que o player contou antes fica, e o formato entra mesmo assim', async () => {
  let answer;
  const r = room(() => new Promise((resolve) => { answer = resolve; }));
  const { id } = await r.ask('yt:start', { url: 'https://youtu.be/zooooooooo1' });
  await sleep(1);
  await r.ask('yt:meta', { id, video: 'zooooooooo1', title: 'Do player', duration: 20 });
  assert.equal('ratio' in r.last().video, false, 'sem o formato, a página usa 16:9');
  answer({ title: 'Do servidor', ratio: 200 / 150 });
  await sleep(5);
  assert.deepEqual([r.last().video.title, r.last().video.ratio], ['Do player', 4 / 3]);
});

test('ping, desenho, reação e mouse no YouTube: só com vídeo e só para a sala dele', async () => {
  const s = await createRoomServer();
  try {
    const ana = await s.join('Ana'), bia = await s.join('Bia'), caio = await s.join('Caio');
    const made = await s.ask(caio, 'room:create', { name: 'Outra' });
    assert.ok(made.ok, JSON.stringify(made));
    const { id } = await s.ask(ana, 'yt:start', {});
    const stream = `yt:${id}`;
    const mark = (c) => { c.emit('ping', { stream, x: 0.5, y: 0.25 }); c.emit('draw', { stream, id: '1', points: [0.1, 0.1, 0.2, 0.2], end: true, hold: true, color: '#ff0000' }); c.emit('react', { stream, emoji: '🔥' }); };
    mark(bia);
    await sleep(150);
    for (const event of ['ping', 'draw', 'react']) assert.equal(s.got(ana, event).length, 0, `${event} sem vídeo não vale`);
    assert.ok((await s.ask(ana, 'yt:load', { id, url: 'https://youtu.be/dQw4w9WgXcQ' })).ok);
    mark(caio); // de outra sala
    mark(bia);
    bia.emit('cursor', { stream, x: 0.5, y: 0.5 });
    await s.until(() => s.got(ana, 'cursor').length, 'o mouse da Bia');
    assert.deepEqual(s.got(ana, 'ping'), [{ stream, x: 0.5, y: 0.25, name: 'Bia' }]);
    assert.deepEqual(s.got(ana, 'react').map((r) => [r.stream, r.emoji, r.name]), [[stream, '🔥', 'Bia']]);
    const [draw] = s.got(ana, 'draw');
    assert.equal(s.got(ana, 'draw').length, 1);
    assert.deepEqual([draw.name, draw.hold, draw.color], ['Bia', undefined, undefined], 'ninguém é dono: o traço some sozinho, na cor da pessoa');
    assert.equal(s.got(caio, 'ping').length, 0);
    await s.ask(ana, 'yt:stop', { id });
    mark(bia);
    await sleep(150);
    assert.equal(s.got(ana, 'ping').length, 1, 'encerrado, não vale mais');
  } finally { await s.close(); }
});

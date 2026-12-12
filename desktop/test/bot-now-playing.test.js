// O kit dos bots: o "tocando agora" mandado antes de o som começar (o ffmpeg abrindo a
// fonte) é mandado de novo no primeiro pacote de som da fonte nova, pra posição valer dali.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { WssBot } = require(path.join(__dirname, '..', '..', 'bots', 'wss-bot.js'));

function fakeBot() {
  const bot = new WssBot({ server: 'http://localhost:1', token: 't' });
  const sent = [];
  bot.socket = { connected: true };
  bot.ack = (event, payload) => { sent.push({ event, payload, at: Date.now() }); return Promise.resolve({ ok: true }); };
  bot.voiceLane = { st: { realAt: 0, realSrc: null } };
  return { bot, sent };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const playing = (bot, src) => { bot.voiceLane.st.realAt = Date.now(); bot.voiceLane.st.realSrc = src; };

test('a música começa depois do aviso: manda de novo no primeiro som', async () => {
  const { bot, sent } = fakeBot();
  await bot.nowPlaying({ title: 'A', position: 0 });
  await sleep(200);
  bot.audioStarted(111);
  playing(bot, 111);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1].payload, sent[0].payload);
  assert.ok(Math.abs(bot.lastNowPlaying.at - Date.now()) < 50, 'a posição vale a partir do som');
  // Uma falha no meio (o kit pôs silêncio): a mesma fonte não manda de novo.
  bot.audioStarted(111);
  assert.equal(sent.length, 2);
});

test('som começando na hora: não manda de novo', async () => {
  const { bot, sent } = fakeBot();
  await bot.nowPlaying({ title: 'A', position: 0 });
  bot.audioStarted(111);
  assert.equal(sent.length, 1);
});

test('atualização no meio da música não espera fonte nova', async () => {
  const { bot, sent } = fakeBot();
  playing(bot, 111);
  bot.lastNowPlaying = { info: { title: 'A', position: 10 }, at: Date.now() };
  await bot.nowPlaying({ title: 'A', position: 30 });
  await sleep(150);
  bot.audioStarted(222); // outra fonte (a próxima música sem aviso antes): não reenvia a A
  assert.equal(sent.length, 1);
});

test('música nova com a anterior ainda tocando, e voltar da pausa', async () => {
  const { bot, sent } = fakeBot();
  playing(bot, 111);
  bot.lastNowPlaying = { info: { title: 'A', position: 100 }, at: Date.now() };
  await bot.nowPlaying({ title: 'B', position: 0 });
  await sleep(150);
  bot.audioStarted(222);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].payload.title, 'B');
  playing(bot, 222);
  await bot.nowPlaying({ title: 'B', position: 40, paused: true });
  bot.voiceLane.st.realAt = Date.now() - 1000; // pausado: silêncio
  await bot.nowPlaying({ title: 'B', position: 40 });
  await sleep(150);
  bot.audioStarted(333);
  assert.equal(sent.length, 5);
  assert.equal(sent[4].payload.position, 40);
});

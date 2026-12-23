// A captura de som que estraga (buracos de zeros no meio do som) é percebida e trocada por uma
// nova, sem o som parar; som com pausas de verdade não troca nada.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHoleWatch, createSteadyCapture } = require('../steady-capture');
const RATE = 48000;

// Blocos de 10 ms de um tom contínuo; silent(bloco) diz quais vêm zerados.
function block(n, { silent = () => false, volume = 600, noise = 0 } = {}) {
  const pcm = Buffer.alloc(480 * 4);
  if (silent(n)) {
    if (noise) for (let i = 0; i < 960; i += 1) pcm.writeInt16LE((i * 7) % 3 - 1, i * 2);
    return pcm;
  }
  for (let i = 0; i < 480; i += 1) {
    const v = Math.round(Math.sin((2 * Math.PI * 440 * (n * 480 + i + 0.5)) / RATE) * volume);
    pcm.writeInt16LE(v, i * 4); pcm.writeInt16LE(v, i * 4 + 2);
  }
  return pcm;
}
const samples = (chunk) => new Int16Array(new Uint8Array(chunk).buffer);
function holes(options, blocks = 500) {
  const watch = createHoleWatch();
  let broken = 0;
  for (let n = 0; n < blocks; n += 1) if (watch.feed(samples(block(n, options)), n * 10)) broken += 1;
  return { total: watch.total(), broken };
}

test('conta os buracos de 10 a 100 ms, até com o som baixo', () => {
  assert.deepEqual(holes({}), { total: 0, broken: 0 });
  assert.equal(holes({ silent: (n) => n % 22 === 5 }).total, 23);
  assert.equal(holes({ silent: (n) => n % 50 < 10, volume: 400 }).total, 9); // o primeiro não tem som antes
  assert.ok(holes({ silent: (n) => n % 22 === 5 }).broken > 0);
  assert.equal(holes({ silent: (n) => n % 22 === 5, noise: 1 }).total, 23); // com um resto de ruído
});

test('pausa longa, som que some aos poucos e buraco raro não contam como defeito', () => {
  assert.equal(holes({ silent: (n) => n % 100 < 50 }).total, 0); // meio segundo parado
  assert.equal(holes({ volume: 40 }).total, 0); // quase mudo
  assert.equal(holes({ silent: (n) => n % 240 === 5 }).broken, 0); // um a cada 2,4 s
});

// Um Windows de mentira: a primeira captura estraga depois de um tempo; as novas, não.
function bench({ breakAt = 1000, bad = () => false, fail = () => false, mute = () => false } = {}) {
  let clock = 0;
  const opened = [], out = [], notes = [], retries = [];
  const capture = createSteadyCapture({
    now: () => clock,
    open: async () => {
      const id = opened.length;
      if (fail(id)) { opened.push(null); throw new Error('recusado'); }
      const item = { id, sent: Math.floor(clock / 10), closed: false, since: clock };
      opened.push(item);
      return {
        read() {
          assert.equal(item.closed, false, 'não lê captura fechada');
          const list = [];
          for (; item.sent < clock / 10; item.sent += 1) {
            const broken = (id === 0 && clock > breakAt) || bad(id);
            if (!mute(id)) list.push(Object.assign(block(item.sent, { silent: (n) => broken && n % 20 === 0 }), { n: item.sent }));
          }
          return list;
        },
        close() { item.closed = true; },
      };
    },
    onPcm: (chunk) => out.push(chunk.n),
    onReopen: (note) => notes.push({ at: clock, ...note }),
    onRetry: (error) => retries.push({ at: clock, error: error.message }),
  });
  const run = async (ms) => { for (const end = clock + ms; clock < end;) { clock += 10; capture.tick(); await null; await null; await null; } };
  return { capture, run, opened, out, notes, retries, clock: () => clock };
}

test('estragou: abre outra, troca sem perder nem repetir som, e fecha a velha', async () => {
  const b = bench();
  await b.capture.start();
  await b.run(10000);
  assert.equal(b.notes.length, 1);
  assert.equal(b.notes[0].times, 1);
  assert.ok(b.notes[0].at < 2300, `troca em pouco tempo (${b.notes[0].at} ms)`);
  assert.equal(b.opened.length, 2);
  assert.deepEqual([b.opened[0].closed, b.opened[1].closed], [true, false]);
  assert.ok(b.out.length > 990 && b.out.every((n, i) => n === b.out[0] + i), 'os blocos saem em ordem, um de cada');
  b.capture.stop();
  assert.equal(b.opened[1].closed, true);
});

test('trocar não resolveu: tenta cada vez menos', async () => {
  const b = bench({ bad: () => true });
  await b.capture.start();
  await b.run(400000);
  const gaps = b.notes.slice(1).map((note, i) => Math.round((note.at - b.notes[i].at) / 1000));
  assert.ok(gaps.length >= 2 && gaps.length <= 5, `poucas trocas (${gaps})`);
  assert.ok(gaps.every((gap, i) => gap >= 30 && (!i || gap > gaps[i - 1])), `cada vez mais longe (${gaps})`);
});

test('a nova não abre ou não manda som: fica com a que tem e tenta depois', async () => {
  const refused = bench({ fail: (id) => id === 1 });
  await refused.capture.start();
  await refused.run(40000);
  assert.equal(refused.retries[0].error, 'recusado');
  assert.equal(refused.notes.length, 1);
  const mute = bench({ mute: (id) => id === 1 });
  await mute.capture.start();
  await mute.run(40000);
  assert.equal(mute.retries.length, 1);
  assert.equal(mute.opened[1].closed, true);
  assert.equal(mute.notes.length, 1);
  assert.ok(mute.out.every((n, i) => n === mute.out[0] + i));
});

test('parar no meio da troca fecha tudo', async () => {
  const b = bench();
  await b.capture.start();
  while (b.opened.length < 2) await b.run(10);
  b.capture.stop();
  await null;
  assert.deepEqual(b.opened.map((o) => o.closed), [true, true]);
  await b.run(100); // sem leitura depois de parar
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { place, wav, RATE } = require('../../public/js/voice-clip');

// Um bloco de n amostras, todas com o mesmo valor, começando na hora at (ms).
const chunk = (at, n, value) => ({ at, pcm: new Int16Array(n).fill(value) });

test('voz dos clipes: cada bloco vai para o lugar da hora dele, com silêncio nos buracos', () => {
  const start = 1_000_000;
  // 1 s de clipe: um bloco antes do começo (só o fim dele entra), um buraco, um no meio e um
  // que passa do fim.
  const chunks = [chunk(start - 50, 4800, 1), chunk(start + 500, 4800, 2), chunk(start + 950, 4800, 3)];
  const { samples, covered } = place(chunks, start, 1, RATE);
  assert.equal(samples.length, RATE, 'o trecho tem exatamente a duração pedida');
  assert.equal(samples[0], 1, 'o começo vem do bloco que começou antes');
  assert.equal(samples[2399], 1);
  assert.equal(samples[2400], 0, 'depois dele, silêncio até o próximo');
  assert.equal(samples[23999], 0);
  assert.equal(samples[24000], 2, '500 ms depois do começo = amostra 24000');
  assert.equal(samples[45600], 3, '950 ms = amostra 45600');
  assert.equal(samples[RATE - 1], 3, 'o último que passa do fim é cortado');
  assert.ok(Math.abs(covered - (2400 + 4800 + 2400) / RATE) < 1e-9, `quanto do trecho tem voz (${covered})`);
  // Nada no trecho: nada coberto.
  assert.equal(place([chunk(start + 5000, 4800, 1)], start, 1, RATE).covered, 0);
});

test('voz dos clipes: WAV PCM 16 bits mono, 48 kHz, com o início no comentário', () => {
  const samples = new Int16Array([0, 1000, -1000, 32767, -32768]);
  const bytes = wav(samples, RATE, { comment: 'Início: 2026-12-15T13:24:19.361Z' });
  const buf = Buffer.from(bytes);
  assert.equal(buf.toString('latin1', 0, 4), 'RIFF');
  assert.equal(buf.readUInt32LE(4), buf.length - 8);
  assert.equal(buf.toString('latin1', 8, 12), 'WAVE');
  assert.equal(buf.toString('latin1', 12, 16), 'fmt ');
  assert.equal(buf.readUInt16LE(20), 1, 'PCM');
  assert.equal(buf.readUInt16LE(22), 1, 'mono');
  assert.equal(buf.readUInt32LE(24), RATE);
  assert.equal(buf.readUInt16LE(34), 16);
  const list = buf.indexOf('LIST');
  assert.ok(list > 0 && buf.toString('utf8', list + 20).startsWith('Início: 2026-12-15T13:24:19.361Z'), 'o comentário com o início');
  const data = buf.indexOf('data');
  assert.equal(buf.readUInt32LE(data + 4), samples.length * 2);
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => buf.readInt16LE(data + 8 + i * 2)), [0, 1000, -1000, 32767, -32768]);
  assert.equal(data + 8 + samples.length * 2, buf.length, 'nada depois dos dados');
  // Sem comentário, sem LIST.
  assert.equal(Buffer.from(wav(samples, RATE)).indexOf('LIST'), -1);
});

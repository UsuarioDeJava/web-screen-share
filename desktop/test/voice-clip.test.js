const test = require('node:test');
const assert = require('node:assert/strict');
const { place, mix, loud, wav, RATE } = require('../../public/js/voice-clip');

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

test('voz dos clipes: o silêncio não ocupa memória, mas conta no tempo', () => {
  const start = 1_000_000;
  const chunks = [chunk(start, 4800, 5), { at: start + 100, n: 4800, pcm: null }, chunk(start + 200, 4800, 7)];
  const { samples, covered } = place(chunks, start, 0.3, RATE);
  assert.deepEqual([samples[4799], samples[4800], samples[9599], samples[9600]], [5, 0, 0, 7]);
  assert.equal(covered, 1);
  assert.equal(loud(new Int16Array(100).fill(30)), false, 'o chiado do microfone não é voz');
  assert.equal(loud(new Int16Array(100).fill(-200)), true);
});

test('voz dos clipes: várias faixas numa só, sem estourar, e o nome de quem fala no arquivo', () => {
  assert.deepEqual([...mix([new Int16Array([1, 2, 30000, -30000]), new Int16Array([10, 0, 9000, -9000])])], [11, 2, 32767, -32768]);
  const buf = Buffer.from(wav(new Int16Array(3), RATE, { comment: 'Início', artist: 'Zé' }));
  const at = buf.indexOf('IART');
  assert.ok(at > 0 && buf.toString('utf8', at + 8, at + 8 + buf.readUInt32LE(at + 4)) === 'Zé\0');
  assert.equal(buf.readUInt32LE(4), buf.length - 8);
  assert.equal(buf.readUInt32LE(buf.indexOf('data') + 4), 6);
});

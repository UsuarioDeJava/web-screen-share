// Cortar MP4 sem codificar (desktop/shared/mp4-trim.js), com um MP4 fragmentado de mentira:
// vídeo de 30 quadros/s com quadro-chave a cada 1 s e áudio de 20 ms. O conteúdo de cada
// amostra é o número dela, para conferir o que foi copiado.
const test = require('node:test');
const assert = require('node:assert/strict');
const { trim, inspect } = require('../shared/mp4-trim');

const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32BE(v >>> 0); return b; };
const box = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(type), body]); };
const full = (type, v, flags, ...parts) => box(type, Buffer.from([v, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...parts);

// Um MP4 fragmentado: um moof por segundo (vídeo e áudio).
function fragmented({ seconds = 6 } = {}) {
  const trak = (id, ts, handler, w, h) => box('trak',
    full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(0), Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(36), u32(w << 16), u32(h << 16)),
    box('mdia', full('mdhd', 0, 0, u32(0), u32(0), u32(ts), u32(0), Buffer.from([0x55, 0xc4, 0, 0])),
      full('hdlr', 0, 0, u32(0), Buffer.from(handler), Buffer.alloc(12), Buffer.from('x\0')),
      box('minf', handler === 'vide' ? full('vmhd', 0, 1, Buffer.alloc(8)) : full('smhd', 0, 0, Buffer.alloc(4)),
        box('stbl', full('stsd', 0, 0, u32(1), box(handler === 'vide' ? 'avc1' : 'Opus', Buffer.alloc(8))),
          full('stts', 0, 0, u32(0)), full('stsc', 0, 0, u32(0)), full('stsz', 0, 0, u32(0), u32(0)), full('stco', 0, 0, u32(0))))));
  const moov = box('moov', full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(0), Buffer.alloc(80)),
    trak(1, 30000, 'vide', 640, 360), trak(2, 48000, 'soun', 0, 0),
    box('mvex', full('trex', 0, 0, u32(1), u32(1), u32(1000), u32(0), u32(0x10000)), full('trex', 0, 0, u32(2), u32(1), u32(960), u32(0), u32(0))));
  const parts = [box('ftyp', Buffer.from('isom'), u32(0), Buffer.from('isom')), moov];
  let vi = 0, ai = 0;
  for (let s = 0; s < seconds; s += 1) {
    const vSamples = Array.from({ length: 30 }, () => { const b = Buffer.alloc(100); b.writeUInt32BE(vi += 1); return b; });
    const aSamples = Array.from({ length: 50 }, () => { const b = Buffer.alloc(40); b.writeUInt32BE(100000 + (ai += 1)); return b; });
    const trafV = (dataOffset) => box('traf', full('tfhd', 0, 0x20000, u32(1)), full('tfdt', 0, 0, u32(s * 30000)),
      full('trun', 0, 0x1 | 0x4 | 0x200, u32(30), u32(dataOffset), u32(0x02000000), ...vSamples.map(() => u32(100))));
    const trafA = (dataOffset) => box('traf', full('tfhd', 0, 0x20000, u32(2)), full('tfdt', 0, 0, u32(s * 48000)),
      full('trun', 0, 0x1 | 0x200, u32(50), u32(dataOffset), ...aSamples.map(() => u32(40))));
    // Os quadros que não são chave: sample_is_non_sync_sample nos padrões do trex (0x10000).
    const make = (vo, ao) => box('moof', full('mfhd', 0, 0, u32(s + 1)), trafV(vo), trafA(ao));
    const size = make(0, 0).length;
    const moof = make(size + 8, size + 8 + 3000);
    parts.push(moof, box('mdat', ...vSamples, ...aSamples));
  }
  return Buffer.concat(parts);
}
const reader = (buf) => ({ size: buf.length, read: async (off, len) => new Uint8Array(buf.buffer, buf.byteOffset + off, Math.min(len, buf.length - off)) });
async function cut(buf, from, to) {
  const out = [];
  const res = await trim({ ...reader(buf), from, to, write: async (c) => { out.push(Buffer.from(c)); } });
  return { res, file: Buffer.concat(out) };
}
// As amostras de uma trilha do MP4 comum que o corte escreve: [número de cada uma].
function samplesOf(file, kind) {
  const find = (b, start, end, type) => { for (let at = start; at < end;) { const size = b.readUInt32BE(at); if (b.toString('latin1', at + 4, at + 8) === type) return [at, at + size]; at += size; } return null; };
  const moov = find(file, 0, file.length, 'moov');
  const out = [];
  for (let at = moov[0] + 8; at < moov[1];) {
    const size = file.readUInt32BE(at);
    if (file.toString('latin1', at + 4, at + 8) === 'trak') {
      const trak = [at, at + size];
      const mdia = find(file, trak[0] + 8, trak[1], 'mdia');
      const hdlr = find(file, mdia[0] + 8, mdia[1], 'hdlr');
      const isVideo = file.toString('latin1', hdlr[0] + 16, hdlr[0] + 20) === 'vide';
      if (isVideo === (kind === 'video')) {
        const minf = find(file, mdia[0] + 8, mdia[1], 'minf');
        const stbl = find(file, minf[0] + 8, minf[1], 'stbl');
        const stsz = find(file, stbl[0] + 8, stbl[1], 'stsz');
        const stco = find(file, stbl[0] + 8, stbl[1], 'stco');
        const stsc = find(file, stbl[0] + 8, stbl[1], 'stsc');
        const n = file.readUInt32BE(stsz[0] + 16);
        const sizes = Array.from({ length: n }, (_, i) => file.readUInt32BE(stsz[0] + 20 + i * 4));
        const chunks = Array.from({ length: file.readUInt32BE(stco[0] + 12) }, (_, i) => file.readUInt32BE(stco[0] + 16 + i * 4));
        const runs = Array.from({ length: file.readUInt32BE(stsc[0] + 12) }, (_, i) => [file.readUInt32BE(stsc[0] + 16 + i * 12) - 1, file.readUInt32BE(stsc[0] + 20 + i * 12)]);
        let i = 0;
        runs.forEach(([first, per], r) => {
          const last = r + 1 < runs.length ? runs[r + 1][0] : chunks.length;
          for (let c = first; c < last; c += 1) { let off = chunks[c]; for (let k = 0; k < per; k += 1, i += 1) { out.push(file.readUInt32BE(off)); off += sizes[i]; } }
        });
      }
    }
    at += size;
  }
  return out;
}

test('MP4 fragmentado: lê as duas trilhas, com os quadros-chave', async () => {
  const info = await inspect(reader(fragmented()));
  const v = info.tracks.find((t) => t.kind === 'video');
  const a = info.tracks.find((t) => t.kind === 'audio');
  assert.deepEqual([v.samples, v.sync, a.samples], [180, 6, 300]);
  assert.ok(Math.abs(info.duration - 6) < 0.01);
});

test('corta de 2,5 s a 4 s: começa no quadro-chave de 2 s e a edição esconde até 2,5 s', async () => {
  const { res, file } = await cut(fragmented(), 2.5, 4);
  assert.equal(res.duration, 1.5);
  const info = await inspect(reader(file));
  const v = info.tracks.find((t) => t.kind === 'video');
  const a = info.tracks.find((t) => t.kind === 'audio');
  // Vídeo: do quadro 61 (o chave de 2 s) até o 120 (o último antes de 4 s).
  const vs = samplesOf(file, 'video');
  assert.deepEqual([vs[0], vs.at(-1), vs.length], [61, 120, 60]);
  assert.equal(v.sync, 2, 'os quadros-chave de 2 s e 3 s');
  assert.equal(v.edit, 15000, 'a edição pula 0,5 s (15000 na escala de 30000)');
  assert.ok(Math.abs(v.start + 0.5) < 1e-6 && Math.abs(v.end - 1.5) < 1e-6);
  // Áudio: da amostra que contém 2,5 s até a última antes de 4 s.
  const as = samplesOf(file, 'audio');
  assert.deepEqual([as[0] - 100000, as.at(-1) - 100000], [126, 200]);
  assert.ok(Math.abs(a.start) < 0.021 && a.edit >= 0);
  // O arquivo novo: MP4 comum, moov antes do mdat, bem menor.
  assert.equal(file.toString('latin1', 4, 8), 'ftyp');
  assert.ok(file.indexOf('moov') < file.indexOf('mdat'));
});

test('A no meio de um quadro: começa no começo dele (o que está na tela em A)', async () => {
  const { file } = await cut(fragmented(), 2.51, 3);
  const v = (await inspect(reader(file))).tracks.find((t) => t.kind === 'video');
  assert.equal(v.edit, 15000, 'o quadro de 2,5 s, não 2,51');
});

test('corte de um corte: continua certo (MP4 comum na entrada)', async () => {
  const first = (await cut(fragmented(), 1.2, 5.5)).file;
  const { file } = await cut(first, 1, 2);
  const vs = samplesOf(file, 'video');
  // 1,2 s + 1 s = 2,2 s no original: o quadro-chave de 2 s (61) até antes de 3,2 s (o 96).
  assert.deepEqual([vs[0], vs.at(-1)], [61, 96]);
  const v = (await inspect(reader(file))).tracks.find((t) => t.kind === 'video');
  assert.ok(Math.abs(v.end - 1) < 0.04);
});

test('trecho inválido ou sem vídeo: erro', async () => {
  await assert.rejects(cut(fragmented(), 3, 2), /Trecho inválido/);
  await assert.rejects(trim({ ...reader(Buffer.from('não é mp4 nenhum')), from: 0, to: 1, write: async () => {} }), /não pode ser cortado/);
});

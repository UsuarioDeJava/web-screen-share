// GIF da janela da instalação (build/gif.cjs): lê de volta o que foi gravado (um leitor
// mínimo de GIF aqui) e confere os quadros, o tempo e a repetição.
const test = require('node:test');
const assert = require('node:assert/strict');
const { encodeGif } = require('../build/gif.cjs');

function decodeLzw(bytes, minCodeSize, count) {
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let size = minCodeSize + 1, dict = [], pos = 0, prev = null;
  const reset = () => { dict = []; for (let i = 0; i < clear; i++) dict.push([i]); dict.push(null, null); size = minCodeSize + 1; prev = null; };
  const out = [];
  const read = () => { let v = 0; for (let i = 0; i < size; i++, pos++) v |= ((bytes[pos >> 3] >> (pos & 7)) & 1) << i; return v; };
  reset();
  while (out.length < count) {
    const code = read();
    if (code === clear) { reset(); continue; }
    if (code === eoi) break;
    let entry;
    if (code < dict.length && dict[code]) entry = dict[code];
    else entry = [...prev, prev[0]];
    out.push(...entry);
    if (prev) dict.push([...prev, entry[0]]);
    prev = entry;
    if (dict.length === (1 << size) && size < 12) size += 1;
  }
  return out;
}

function decodeGif(buf) {
  let p = 6;
  const u16 = () => { const v = buf[p] | (buf[p + 1] << 8); p += 2; return v; };
  const width = u16(), height = u16();
  const flags = buf[p]; p += 3;
  const colors = [];
  if (flags & 0x80) for (let i = 0; i < 2 << (flags & 7); i++, p += 3) colors.push([buf[p], buf[p + 1], buf[p + 2]]);
  const canvas = new Array(width * height).fill(0);
  const frames = [];
  let delay = 0, loop = null;
  while (buf[p] !== 0x3b) {
    if (buf[p] === 0x21) {
      const label = buf[p + 1];
      p += 2;
      if (label === 0xf9) delay = buf[p + 2] | (buf[p + 3] << 8);
      if (label === 0xff && buf.slice(p + 1, p + 12).toString() === 'NETSCAPE2.0') loop = buf[p + 14] | (buf[p + 15] << 8);
      while (buf[p] !== 0) p += buf[p] + 1;
      p += 1;
      continue;
    }
    assert.equal(buf[p], 0x2c);
    p += 1;
    const x = u16(), y = u16(), w = u16(), h = u16();
    p += 1;
    const min = buf[p++];
    const data = [];
    while (buf[p] !== 0) { data.push(...buf.slice(p + 1, p + 1 + buf[p])); p += buf[p] + 1; }
    p += 1;
    const idx = decodeLzw(data, min, w * h);
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) canvas[(y + r) * width + x + c] = idx[r * w + c];
    frames.push({ pixels: canvas.map((i) => colors[i]), delay });
  }
  return { width, height, frames, loop };
}

test('GIF: quadros, tempo e repetição; só o pedaço que muda é regravado', () => {
  const w = 40, h = 30;
  const frames = [];
  for (let f = 0; f < 4; f++) {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const bar = y >= 20 && y < 24 && x >= f * 8 && x < f * 8 + 10;
        data.set(bar ? [107, 72, 240, 255] : [7 + x, 8 + y, 13, 255], i);
      }
    }
    frames.push({ data, width: w, height: h });
  }
  const buf = encodeGif(frames, { delay: 50, dither: 0 });
  assert.equal(buf.slice(0, 6).toString(), 'GIF89a');
  const gif = decodeGif(buf);
  assert.deepEqual([gif.width, gif.height, gif.frames.length, gif.loop], [w, h, 4, 0]);
  gif.frames.forEach((frame, f) => {
    assert.equal(frame.delay, 5);
    let worst = 0;
    frame.pixels.forEach((rgb, i) => {
      const src = frames[f].data.subarray(i * 4, i * 4 + 3);
      worst = Math.max(worst, ...rgb.map((v, k) => Math.abs(v - src[k])));
    });
    assert.ok(worst <= 12, `quadro ${f}: diferença ${worst}`);
  });
  const single = encodeGif([frames[0]], { delay: 50, dither: 0 });
  assert.ok(buf.length < single.length * 2.5, 'os quadros seguintes regravam só a barra');
});

// GIF animado sem dependência: a janela da instalação do Velopack (Setup.exe) só mostra uma
// imagem, então o build desenha a janela de início do app quadro a quadro (splash-gif.cjs)
// e monta o GIF aqui. Uma paleta para todos os quadros (corte pela mediana), um pontilhado
// leve e fixo (não cintila de um quadro para o outro) e, a partir do segundo quadro, só o
// retângulo que mudou.

// Paleta de até 256 cores pelas cores mais usadas (histograma com 5 bits por canal).
function palette(frames, size = 256) {
  const counts = new Map();
  for (const { data } of frames) {
    for (let i = 0; i < data.length; i += 4) {
      const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  const colors = [...counts].map(([key, n]) => ({ r: ((key >> 10) & 31) * 8 + 4, g: ((key >> 5) & 31) * 8 + 4, b: (key & 31) * 8 + 4, n }));
  const boxes = [colors];
  const range = (box) => {
    let lo = [255, 255, 255], hi = [0, 0, 0];
    for (const c of box) {
      const v = [c.r, c.g, c.b];
      for (let k = 0; k < 3; k++) { if (v[k] < lo[k]) lo[k] = v[k]; if (v[k] > hi[k]) hi[k] = v[k]; }
    }
    return hi.map((h, k) => h - lo[k]);
  };
  while (boxes.length < size) {
    let best = -1, bestScore = 0, bestAxis = 0;
    boxes.forEach((box, i) => {
      if (box.length < 2) return;
      const r = range(box);
      const axis = r.indexOf(Math.max(...r));
      const weight = box.reduce((s, c) => s + c.n, 0);
      const score = r[axis] * Math.sqrt(weight);
      if (score > bestScore) { best = i; bestScore = score; bestAxis = axis; }
    });
    if (best < 0) break;
    const key = ['r', 'g', 'b'][bestAxis];
    const box = boxes[best].sort((a, b) => a[key] - b[key]);
    const half = box.reduce((s, c) => s + c.n, 0) / 2;
    let acc = 0, cut = 1;
    for (let i = 0; i < box.length - 1; i++) { acc += box[i].n; if (acc >= half) { cut = i + 1; break; } cut = i + 1; }
    boxes.splice(best, 1, box.slice(0, cut), box.slice(cut));
  }
  return boxes.map((box) => {
    const n = box.reduce((s, c) => s + c.n, 0) || 1;
    return [0, 1, 2].map((k) => Math.round(box.reduce((s, c) => s + [c.r, c.g, c.b][k] * c.n, 0) / n));
  });
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function indexer(colors, dither) {
  const cache = new Map();
  const nearest = (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    let hit = cache.get(key);
    if (hit !== undefined) return hit;
    let best = 0, dist = Infinity;
    for (let i = 0; i < colors.length; i++) {
      const [cr, cg, cb] = colors[i];
      const d = (r - cr) * (r - cr) * 3 + (g - cg) * (g - cg) * 4 + (b - cb) * (b - cb) * 2;
      if (d < dist) { dist = d; best = i; }
    }
    cache.set(key, best);
    return best;
  };
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  return ({ data, width, height }) => {
    const out = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4;
        const d = dither ? (BAYER[(y & 3) * 4 + (x & 3)] - 7.5) * dither / 16 : 0;
        out[y * width + x] = nearest(clamp(Math.round(data[p] + d)), clamp(Math.round(data[p + 1] + d)), clamp(Math.round(data[p + 2] + d)));
      }
    }
    return out;
  };
}

// LZW do GIF (como o omggif): códigos de 9 a 12 bits, limpa a tabela quando enche.
function lzw(indices, minCodeSize = 8) {
  const clear = 1 << minCodeSize, eoi = clear + 1;
  const bytes = [];
  let cur = 0, shift = 0, codeSize = minCodeSize + 1, next = eoi + 1;
  let table = new Map();
  const emit = (code) => {
    cur |= code << shift;
    shift += codeSize;
    while (shift >= 8) { bytes.push(cur & 255); cur >>>= 8; shift -= 8; }
  };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const code = table.get(key);
    if (code !== undefined) { prefix = code; continue; }
    emit(prefix);
    if (next === 4096) {
      emit(clear);
      next = eoi + 1; codeSize = minCodeSize + 1; table = new Map();
    } else {
      if (next >= (1 << codeSize)) codeSize += 1;
      table.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (shift > 0) bytes.push(cur & 255);
  return bytes;
}

// frames: [{ data: RGBA, width, height }] (todos do mesmo tamanho); delay em ms.
function encodeGif(frames, { delay = 50, dither = 6 } = {}) {
  if (!frames.length) throw new Error('nenhum quadro');
  const { width, height } = frames[0];
  const colors = palette(frames);
  while (colors.length < 256) colors.push([0, 0, 0]);
  const toIndex = indexer(colors, dither);
  const out = [];
  const u16 = (v) => out.push(v & 255, (v >> 8) & 255);
  out.push(...Buffer.from('GIF89a'));
  u16(width); u16(height);
  out.push(0xf7, 0, 0);
  for (const [r, g, b] of colors) out.push(r, g, b);
  out.push(0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0'), 0x03, 0x01, 0, 0, 0); // repete sempre
  const centis = Math.max(2, Math.round(delay / 10));
  let previous = null;
  for (const frame of frames) {
    const index = toIndex(frame);
    let x0 = 0, y0 = 0, x1 = width - 1, y1 = height - 1;
    if (previous) {
      x0 = width; y0 = height; x1 = -1; y1 = -1;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (index[y * width + x] === previous[y * width + x]) continue;
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      if (x1 < 0) { x0 = 0; y0 = 0; x1 = 0; y1 = 0; } // igual ao anterior: um ponto só
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const part = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) part.set(index.subarray((y0 + y) * width + x0, (y0 + y) * width + x0 + w), y * w);
    out.push(0x21, 0xf9, 0x04, 1 << 2); // não apaga: o próximo quadro desenha por cima
    u16(centis);
    out.push(0, 0);
    out.push(0x2c);
    u16(x0); u16(y0); u16(w); u16(h);
    out.push(0, 8);
    const data = lzw(part, 8);
    for (let i = 0; i < data.length; i += 255) {
      const chunk = data.slice(i, i + 255);
      out.push(chunk.length, ...chunk);
    }
    out.push(0);
    previous = index;
  }
  out.push(0x3b);
  return Buffer.from(out);
}

module.exports = { encodeGif, lzw, palette };

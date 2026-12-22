// Cortar um clipe MP4 de A até B sem codificar de novo: lê o índice do arquivo (MP4 comum, como
// o do replay pelo servidor, ou fragmentado, como o do replay antigo), escolhe as amostras do
// trecho e escreve um MP4 comum (moov antes do mdat) com elas, copiadas como estão. O vídeo
// começa no quadro-chave antes de A; a lista de edição (elst) esconde o que vem antes de A, e
// o clipe começa exatamente em A. Funciona no app (Node, lendo o arquivo) e na sala (lendo por
// pedaços, com Range).
//   trim({ read(offset, length) -> Promise<Uint8Array>, size, from, to, write(chunk) -> Promise })
//     -> { duration, bytes }
//   inspect({ read, size }) -> { duration, tracks: [{ id, kind, timescale, samples, sync, start, end }] }
// No Node (servidor, testes, app), a tradução (__) vem de shared/i18n.js; no navegador ela já carregou.
if (typeof __ === 'undefined' && typeof require === 'function') require('./i18n.js');
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssMp4Trim = api;
})(typeof self !== 'undefined' ? self : this, () => {
  const u16 = (b, at) => (b[at] << 8) | b[at + 1];
  const u32 = (b, at) => b[at] * 0x1000000 + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
  const i32 = (b, at) => { const v = u32(b, at); return v >= 0x80000000 ? v - 0x100000000 : v; };
  const u64 = (b, at) => u32(b, at) * 0x100000000 + u32(b, at + 4);
  const i64 = (b, at) => { const hi = i32(b, at); return hi * 0x100000000 + u32(b, at + 4); };
  const fourcc = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
  const fail = (message) => { throw Object.assign(new Error(message), { userText: true }); };
  const bad = () => __('Esse clipe não pode ser cortado.');

  // ---------- ler ----------
  function boxAt(b, at, end) {
    if (at + 8 > end) return null;
    let size = u32(b, at);
    let head = 8;
    if (size === 1) { if (at + 16 > end) return null; size = u64(b, at + 8); head = 16; } else if (size === 0) size = end - at;
    if (size < head || at + size > end) return null;
    return { type: fourcc(b, at + 4), at, size, head, body: at + head, end: at + size };
  }
  function children(b, parent) {
    const out = [];
    for (let at = parent.body; at < parent.end;) {
      const c = boxAt(b, at, parent.end);
      if (!c) break;
      out.push(c);
      at += c.size;
    }
    return out;
  }
  const child = (b, parent, type) => (parent ? children(b, parent).find((c) => c.type === type) || null : null);
  const kids = (b, parent, type) => (parent ? children(b, parent).filter((c) => c.type === type) : []);
  const raw = (b, box) => b.slice(box.at, box.end);

  // As caixas do topo do arquivo (lê só os cabeçalhos).
  async function topBoxes(read, size) {
    const out = [];
    for (let at = 0; at + 8 <= size;) {
      const h = await read(at, Math.min(16, size - at));
      let len = u32(h, 0);
      let head = 8;
      const type = fourcc(h, 4);
      if (len === 1) { len = u64(h, 8); head = 16; } else if (len === 0) len = size - at;
      if (len < head) break;
      if (at + len > size) { if (type === 'mdat') len = size - at; else break; }
      out.push({ type, at, size: len, head });
      at += len;
    }
    return out;
  }

  // A lista de edição de entrada: o atraso no começo (escala do filme) e onde a mídia começa.
  function readEdits(b, trak) {
    const elst = child(b, child(b, trak, 'edts'), 'elst');
    const out = { delay: 0, mediaTime: 0 };
    if (!elst) return out;
    const v = b[elst.body];
    const n = u32(b, elst.body + 4);
    let p = elst.body + 8;
    for (let i = 0; i < n; i += 1) {
      const dur = v === 1 ? u64(b, p) : u32(b, p);
      const mt = v === 1 ? i64(b, p + 8) : i32(b, p + 4);
      p += v === 1 ? 20 : 12;
      if (mt === -1) { out.delay += dur; continue; }
      out.mediaTime = mt;
      break;
    }
    return out;
  }

  function readTrack(b, trak) {
    const tkhd = child(b, trak, 'tkhd');
    const mdia = child(b, trak, 'mdia');
    const mdhd = child(b, mdia, 'mdhd');
    const hdlr = child(b, mdia, 'hdlr');
    const minf = child(b, mdia, 'minf');
    const stbl = child(b, minf, 'stbl');
    const stsd = child(b, stbl, 'stsd');
    if (!tkhd || !mdhd || !hdlr || !minf || !stbl || !stsd) return null;
    const tv = b[tkhd.body];
    const mv = b[mdhd.body];
    const handler = fourcc(b, hdlr.body + 8);
    const mediaHeader = children(b, minf).find((c) => ['vmhd', 'smhd', 'nmhd', 'sthd'].includes(c.type));
    const wAt = tkhd.body + (tv === 1 ? 88 : 76);
    return {
      id: u32(b, tkhd.body + (tv === 1 ? 20 : 12)),
      kind: handler === 'vide' ? 'video' : handler === 'soun' ? 'audio' : 'other',
      timescale: u32(b, mdhd.body + (mv === 1 ? 20 : 12)),
      language: u16(b, mdhd.body + (mv === 1 ? 32 : 20)),
      width: wAt + 8 <= tkhd.end ? u32(b, wAt) : 0,
      height: wAt + 8 <= tkhd.end ? u32(b, wAt + 4) : 0,
      hdlr: raw(b, hdlr),
      mediaHeader: mediaHeader ? raw(b, mediaHeader) : null,
      stsd: raw(b, stsd),
      edits: readEdits(b, trak),
      stbl,
      samples: [],
    };
  }

  // As amostras de um MP4 comum (stts, ctts, stss, stsz, stsc, stco/co64).
  function readSampleTables(b, t) {
    const stbl = t.stbl;
    const stts = child(b, stbl, 'stts');
    const ctts = child(b, stbl, 'ctts');
    const stss = child(b, stbl, 'stss');
    const stsz = child(b, stbl, 'stsz');
    const stsc = child(b, stbl, 'stsc');
    const stco = child(b, stbl, 'stco') || child(b, stbl, 'co64');
    if (!stts || !stsz || !stsc || !stco) return;
    const count = u32(b, stsz.body + 8);
    if (!count) return;
    const fixed = u32(b, stsz.body + 4);
    const samples = new Array(count);
    for (let i = 0; i < count; i += 1) samples[i] = { off: 0, size: fixed || u32(b, stsz.body + 12 + i * 4), dts: 0, dur: 0, cto: 0, sync: !stss };
    let i = 0;
    let dts = 0;
    for (let e = 0, n = u32(b, stts.body + 4); e < n; e += 1) {
      const c = u32(b, stts.body + 8 + e * 8);
      const d = u32(b, stts.body + 12 + e * 8);
      for (let k = 0; k < c && i < count; k += 1, i += 1) { samples[i].dts = dts; samples[i].dur = d; dts += d; }
    }
    if (ctts) {
      const signed = b[ctts.body] === 1;
      i = 0;
      for (let e = 0, n = u32(b, ctts.body + 4); e < n; e += 1) {
        const c = u32(b, ctts.body + 8 + e * 8);
        const o = signed ? i32(b, ctts.body + 12 + e * 8) : u32(b, ctts.body + 12 + e * 8);
        for (let k = 0; k < c && i < count; k += 1, i += 1) samples[i].cto = o;
      }
    }
    if (stss) for (let e = 0, n = u32(b, stss.body + 4); e < n; e += 1) { const s = samples[u32(b, stss.body + 8 + e * 4) - 1]; if (s) s.sync = true; }
    const wide = stco.type === 'co64';
    const chunks = u32(b, stco.body + 4);
    const chunkOff = (c) => (wide ? u64(b, stco.body + 8 + c * 8) : u32(b, stco.body + 8 + c * 4));
    const runs = [];
    for (let e = 0, n = u32(b, stsc.body + 4); e < n; e += 1) runs.push({ first: u32(b, stsc.body + 8 + e * 12) - 1, per: u32(b, stsc.body + 12 + e * 12) });
    i = 0;
    for (let r = 0; r < runs.length; r += 1) {
      const last = r + 1 < runs.length ? runs[r + 1].first : chunks;
      for (let c = runs[r].first; c < last && i < count; c += 1) {
        let off = chunkOff(c);
        for (let k = 0; k < runs[r].per && i < count; k += 1, i += 1) { samples[i].off = off; off += samples[i].size; }
      }
    }
    t.samples = samples;
  }

  // As amostras de um MP4 fragmentado (moof/traf/trun, com os padrões do trex).
  function readFragment(b, moofAt, tracks, defaults, next) {
    const moof = boxAt(b, 0, b.length);
    if (!moof) return;
    for (const traf of kids(b, moof, 'traf')) {
      const tfhd = child(b, traf, 'tfhd');
      if (!tfhd) continue;
      const flags = u32(b, tfhd.body) & 0xffffff;
      const id = u32(b, tfhd.body + 4);
      const t = tracks.find((x) => x.id === id);
      if (!t) continue;
      const def = defaults.get(id) || { dur: 0, size: 0, flags: 0 };
      let q = tfhd.body + 8;
      let base = moofAt;
      if (flags & 0x1) { base = u64(b, q); q += 8; }
      if (flags & 0x2) q += 4;
      let dDur = def.dur; let dSize = def.size; let dFlags = def.flags;
      if (flags & 0x8) { dDur = u32(b, q); q += 4; }
      if (flags & 0x10) { dSize = u32(b, q); q += 4; }
      if (flags & 0x20) { dFlags = u32(b, q); q += 4; }
      const tfdt = child(b, traf, 'tfdt');
      let dts = tfdt ? (b[tfdt.body] === 1 ? u64(b, tfdt.body + 4) : u32(b, tfdt.body + 4)) : (next.get(id) || 0);
      let dataAt = null;
      for (const trun of kids(b, traf, 'trun')) {
        const v = b[trun.body];
        const tf = u32(b, trun.body) & 0xffffff;
        const n = u32(b, trun.body + 4);
        let p = trun.body + 8;
        if (tf & 0x1) { dataAt = base + i32(b, p); p += 4; } else if (dataAt == null) dataAt = base;
        let first = null;
        if (tf & 0x4) { first = u32(b, p); p += 4; }
        for (let k = 0; k < n; k += 1) {
          const dur = tf & 0x100 ? u32(b, p) : dDur; if (tf & 0x100) p += 4;
          const size = tf & 0x200 ? u32(b, p) : dSize; if (tf & 0x200) p += 4;
          let sf = tf & 0x400 ? u32(b, p) : dFlags; if (tf & 0x400) p += 4;
          if (k === 0 && first != null) sf = first;
          const cto = tf & 0x800 ? (v === 1 ? i32(b, p) : u32(b, p)) : 0; if (tf & 0x800) p += 4;
          t.samples.push({ off: dataAt, size, dts, dur, cto, sync: t.kind !== 'video' || !((sf >>> 16) & 1) });
          dataAt += size;
          dts += dur;
        }
      }
      next.set(id, dts);
    }
  }

  async function parse(read, size) {
    const top = await topBoxes(read, size);
    const moovBox = top.find((x) => x.type === 'moov');
    if (!moovBox || moovBox.size > 64 * 1024 * 1024) fail(bad());
    const b = await read(moovBox.at, moovBox.size);
    const moov = boxAt(b, 0, b.length);
    const mvhd = child(b, moov, 'mvhd');
    if (!mvhd) fail(bad());
    const movieTimescale = u32(b, mvhd.body + (b[mvhd.body] === 1 ? 20 : 12));
    const tracks = kids(b, moov, 'trak').map((trak) => readTrack(b, trak)).filter((t) => t && t.kind !== 'other' && t.timescale);
    const mvex = child(b, moov, 'mvex');
    if (!mvex) for (const t of tracks) readSampleTables(b, t);
    else {
      const defaults = new Map();
      for (const trex of kids(b, mvex, 'trex')) defaults.set(u32(b, trex.body + 4), { dur: u32(b, trex.body + 12), size: u32(b, trex.body + 16), flags: u32(b, trex.body + 20) });
      const next = new Map();
      for (const m of top.filter((x) => x.type === 'moof')) {
        if (m.size > 16 * 1024 * 1024) fail(bad());
        readFragment(await read(m.at, m.size), m.at, tracks, defaults, next);
      }
    }
    for (const t of tracks) { delete t.stbl; t.samples.sort((a, c) => a.dts - c.dts); }
    const usable = tracks.filter((t) => t.samples.length);
    if (!usable.some((t) => t.kind === 'video')) fail(bad());
    return { movieTimescale: movieTimescale || 1000, tracks: usable, size };
  }

  // O tempo na tela (s) de uma amostra, como o player mostra (com a lista de edição).
  const presOf = (t, s, movieTs) => (s.dts + s.cto - t.edits.mediaTime) / t.timescale + t.edits.delay / movieTs;

  async function inspect({ read, size }) {
    const info = await parse(read, size);
    const tracks = info.tracks.map((t) => ({
      id: t.id, kind: t.kind, timescale: t.timescale, samples: t.samples.length, sync: t.samples.filter((s) => s.sync).length,
      start: presOf(t, t.samples[0], info.movieTimescale),
      end: presOf(t, t.samples[t.samples.length - 1], info.movieTimescale) + t.samples[t.samples.length - 1].dur / t.timescale,
      edit: t.edits.mediaTime, delay: t.edits.delay / info.movieTimescale,
    }));
    return { duration: Math.max(...tracks.map((t) => t.end)), tracks };
  }

  // ---------- escrever ----------
  function concat(parts) {
    const n = parts.reduce((a, p) => a + p.length, 0);
    const out = new Uint8Array(n);
    let at = 0;
    for (const p of parts) { out.set(p, at); at += p.length; }
    return out;
  }
  function bytes(n) { return new Uint8Array(n); }
  function put32(b, at, v) { b[at] = (v >>> 24) & 0xff; b[at + 1] = (v >>> 16) & 0xff; b[at + 2] = (v >>> 8) & 0xff; b[at + 3] = v & 0xff; }
  function put64(b, at, v) { put32(b, at, Math.floor(v / 0x100000000)); put32(b, at + 4, v % 0x100000000); }
  const num32 = (v) => { const b = bytes(4); put32(b, 0, v >>> 0); return b; };
  const num64 = (v) => { const b = bytes(8); put64(b, 0, v); return b; };
  const num16 = (v) => new Uint8Array([(v >>> 8) & 0xff, v & 0xff]);
  const text = (s) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
  function box(type, ...parts) {
    const body = concat(parts);
    const head = bytes(8);
    put32(head, 0, body.length + 8);
    head.set(text(type), 4);
    return concat([head, body]);
  }
  const full = (type, version, flags, ...parts) => box(type, new Uint8Array([version, (flags >>> 16) & 0xff, (flags >>> 8) & 0xff, flags & 0xff]), ...parts);
  const MATRIX = concat([0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(num32));

  // Os pedaços (chunks) do mdat: até ~1 s e 4 MB cada, de todas as trilhas na ordem do tempo.
  function chunksOf(plans) {
    const out = [];
    for (const p of plans) {
      let cur = null;
      for (const s of p.samples) {
        const t = s.when;
        if (!cur || t - cur.start >= 1 || cur.bytes + s.size > 4 * 1024 * 1024) { cur = { plan: p, start: t, bytes: 0, samples: [] }; out.push(cur); }
        cur.samples.push(s);
        cur.bytes += s.size;
      }
    }
    return out.sort((a, c) => a.start - c.start || (a.plan.track.kind === 'video' ? -1 : 1));
  }

  function stblOf(p, offsets, wide) {
    const s = p.samples;
    const stts = [];
    for (const x of s) { const last = stts[stts.length - 1]; if (last && last[1] === x.dur) last[0] += 1; else stts.push([1, x.dur]); }
    const parts = [p.track.stsd, full('stts', 0, 0, num32(stts.length), ...stts.flatMap(([c, d]) => [num32(c), num32(d)]))];
    if (s.some((x) => x.cto)) {
      const neg = s.some((x) => x.cto < 0);
      const runs = [];
      for (const x of s) { const last = runs[runs.length - 1]; if (last && last[1] === x.cto) last[0] += 1; else runs.push([1, x.cto]); }
      parts.push(full('ctts', neg ? 1 : 0, 0, num32(runs.length), ...runs.flatMap(([c, o]) => [num32(c), num32(o)])));
    }
    if (s.some((x) => !x.sync)) {
      const sync = [];
      s.forEach((x, i) => { if (x.sync) sync.push(i + 1); });
      parts.push(full('stss', 0, 0, num32(sync.length), ...sync.map(num32)));
    }
    parts.push(full('stsz', 0, 0, num32(0), num32(s.length), ...s.map((x) => num32(x.size))));
    const per = p.chunks.map((c) => c.samples.length);
    const stsc = [];
    per.forEach((n, i) => { if (!stsc.length || stsc[stsc.length - 1][1] !== n) stsc.push([i + 1, n]); });
    parts.push(full('stsc', 0, 0, num32(stsc.length), ...stsc.flatMap(([f, n]) => [num32(f), num32(n), num32(1)])));
    parts.push(wide ? full('co64', 0, 0, num32(offsets.length), ...offsets.map(num64)) : full('stco', 0, 0, num32(offsets.length), ...offsets.map(num32)));
    return box('stbl', ...parts);
  }

  function trakOf(p, movieTs, span, offsets, wide) {
    const t = p.track;
    const mediaDur = p.samples.reduce((a, x) => a + x.dur, 0);
    const movieDur = Math.round(span * movieTs);
    const tkhd = full('tkhd', 0, 3, num32(0), num32(0), num32(t.id), num32(0), num32(movieDur), bytes(8),
      num16(0), num16(0), num16(t.kind === 'audio' ? 0x0100 : 0), num16(0), MATRIX, num32(t.width), num32(t.height));
    const edits = [];
    if (p.empty > 0) edits.push([Math.round(p.empty * movieTs), -1]);
    edits.push([Math.max(0, movieDur - (edits[0] ? edits[0][0] : 0)), p.mediaTime]);
    const elst = full('elst', 0, 0, num32(edits.length), ...edits.flatMap(([d, m]) => [num32(d), num32(m), num32(0x00010000)]));
    const mdhd = full('mdhd', mediaDur > 0xffffffff ? 1 : 0, 0, ...(mediaDur > 0xffffffff
      ? [num64(0), num64(0), num32(t.timescale), num64(mediaDur)] : [num32(0), num32(0), num32(t.timescale), num32(mediaDur)]), num16(t.language || 0x55c4), num16(0));
    const dinf = box('dinf', full('dref', 0, 0, num32(1), full('url ', 0, 1)));
    const minf = box('minf', ...(t.mediaHeader ? [t.mediaHeader] : []), dinf, stblOf(p, offsets, wide));
    return box('trak', tkhd, box('edts', elst), box('mdia', mdhd, t.hdlr, minf));
  }

  function planTrack(t, from, to, movieTs) {
    const pres = (s) => presOf(t, s, movieTs);
    const eps = 1e-6;
    const n = t.samples.length;
    let first = 0;
    for (let i = 0; i < n; i += 1) {
      const s = t.samples[i];
      if (pres(s) > from + eps) break;
      if (t.kind !== 'video' || s.sync) first = i;
    }
    let last = -1;
    for (let i = 0; i < n; i += 1) if (pres(t.samples[i]) < to - eps) last = i;
    if (last < first) return null;
    const samples = t.samples.slice(first, last + 1);
    const zero = samples[0].dts;
    // Onde "from" cai na mídia nova (com o deslocamento da edição de entrada).
    const m = (from - t.edits.delay / movieTs) * t.timescale + t.edits.mediaTime - zero;
    // when: o tempo na tela de cada amostra, para intercalar as trilhas no mdat.
    const out = samples.map((s) => ({ ...s, dts: s.dts - zero, when: pres(s) }));
    return { track: t, samples: out, mediaTime: Math.max(0, Math.round(m)), empty: m < 0 ? -m / t.timescale : 0 };
  }

  async function trim({ read, size, from, to, write }) {
    if (!(Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to > from)) fail(__('Trecho inválido.'));
    const info = await parse(read, size);
    const movieTs = 1000;
    // Começa no começo do quadro que está na tela em "from" (uma edição no meio de um quadro
    // faz o player pular esse quadro e começar no seguinte).
    const video = info.tracks.find((t) => t.kind === 'video');
    let start = from;
    for (const s of video.samples) {
      const p = presOf(video, s, info.movieTimescale);
      if (p > from + 1e-6) break;
      start = Math.max(0, p);
    }
    from = Math.min(from, start);
    const plans = info.tracks.map((t) => planTrack(t, from, to, info.movieTimescale)).filter(Boolean);
    if (!plans.some((p) => p.track.kind === 'video')) fail(__('Nenhum quadro nesse trecho.'));
    const span = to - from;
    const chunks = chunksOf(plans);
    for (const p of plans) p.chunks = chunks.filter((c) => c.plan === p);
    const payload = chunks.reduce((a, c) => a + c.bytes, 0);
    const wide = payload > 0xffff0000;
    const ftyp = box('ftyp', text('isom'), num32(0x200), text('isom'), text('iso2'), text('avc1'), text('mp41'));
    const build = (offsets) => {
      const mvhd = full('mvhd', 0, 0, num32(0), num32(0), num32(movieTs), num32(Math.round(span * movieTs)), num32(0x00010000), num16(0x0100), bytes(10), MATRIX, bytes(24),
        num32(Math.max(...plans.map((p) => p.track.id)) + 1));
      return box('moov', mvhd, ...plans.map((p) => trakOf(p, movieTs, span, offsets.get(p), wide)));
    };
    // O moov tem o mesmo tamanho com qualquer posição: mede com zeros e escreve com as certas.
    const zeros = new Map(plans.map((p) => [p, p.chunks.map(() => 0)]));
    const moovSize = build(zeros).length;
    const mdatHead = wide ? 16 : 8;
    let at = ftyp.length + moovSize + mdatHead;
    const offsets = new Map(plans.map((p) => [p, []]));
    for (const c of chunks) { offsets.get(c.plan).push(at); at += c.bytes; }
    const moov = build(offsets);
    await write(ftyp);
    await write(moov);
    const head = bytes(mdatHead);
    if (wide) { put32(head, 0, 1); head.set(text('mdat'), 4); put64(head, 8, payload + 16); } else { put32(head, 0, payload + 8); head.set(text('mdat'), 4); }
    await write(head);
    // As amostras, juntando as que estão lado a lado no arquivo (leituras de até 8 MB).
    const ranges = [];
    for (const c of chunks) for (const s of c.samples) {
      const last = ranges[ranges.length - 1];
      if (last && last.off + last.len === s.off && last.len + s.size <= 8 * 1024 * 1024) last.len += s.size;
      else ranges.push({ off: s.off, len: s.size });
    }
    for (const r of ranges) {
      if (r.off + r.len > size) fail(bad());
      const data = await read(r.off, r.len);
      if (data.length !== r.len) fail(bad());
      await write(data);
    }
    return { duration: span, bytes: ftyp.length + moov.length + mdatHead + payload };
  }

  return { trim, inspect };
});

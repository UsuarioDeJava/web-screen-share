// Clipe: os últimos 30 s de uma transmissão assistida, em MP4. Um MediaRecorder grava em MP4
// fragmentado: o cabeçalho (ftyp e moov) e depois pedaços (moof e mdat) que começam num
// quadro-chave. Dá para guardar só os pedaços dos últimos segundos e, no clipe, juntar o
// cabeçalho com eles, com o tempo de cada trilha recomeçando do zero. Sem gravar de novo, sem
// servidor.
//   WssClip.supported -> o navegador grava MP4
//   WssClip.start(mediaStream, { seconds, videoBitsPerSecond }) -> { stream, tracks, clip() -> { blob, seconds } | null, alive(), stop() }
//   (grava as faixas que a transmissão tem agora; se mudarem, ou se o gravador parar sozinho,
//   quem chamou começa outro: tracks é a assinatura delas)
//   WssClip.tracks(mediaStream) -> a assinatura das faixas ao vivo
//   WssClip.createRing(keepMs) -> { push(bytes), clip(seconds) } (o miolo, para os testes)
(() => {
  const KEEP_EXTRA_S = 3;
  const MIME = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4;codecs=avc1', 'video/mp4'];
  const VIDEO_ONLY = ['video/mp4;codecs=avc1', 'video/mp4'];
  const supported = typeof MediaRecorder === 'function' && typeof MediaRecorder.isTypeSupported === 'function'
    && MIME.some((t) => MediaRecorder.isTypeSupported(t));

  const u32 = (b, at) => b[at] * 0x1000000 + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
  const u64 = (b, at) => u32(b, at) * 0x100000000 + u32(b, at + 4);
  function setU32(b, at, v) { b[at] = (v >>> 24) & 0xff; b[at + 1] = (v >>> 16) & 0xff; b[at + 2] = (v >>> 8) & 0xff; b[at + 3] = v & 0xff; }
  function setU64(b, at, v) { setU32(b, at, Math.floor(v / 0x100000000)); setU32(b, at + 4, v % 0x100000000); }
  const fourcc = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

  // A caixa em at: { type, at, size, head } ou null se o cabeçalho ainda não chegou.
  function box(b, at, end) {
    if (at + 8 > end) return null;
    let size = u32(b, at);
    let head = 8;
    if (size === 1) {
      if (at + 16 > end) return null;
      size = u64(b, at + 8);
      head = 16;
    }
    if (size < head) return null;
    return { type: fourcc(b, at + 4), at, size, head };
  }
  function children(b, parent) {
    const out = [];
    const end = parent.at + parent.size;
    for (let at = parent.at + parent.head; at < end;) {
      const child = box(b, at, end);
      if (!child || at + child.size > end) break;
      out.push(child);
      at += child.size;
    }
    return out;
  }
  const find = (b, parent, type) => children(b, parent).find((c) => c.type === type) || null;

  // As trilhas do moov: id -> { timescale, video, defaultFlags, defaultDuration }.
  function readTracks(b, moov) {
    const tracks = new Map();
    for (const trak of children(b, moov).filter((c) => c.type === 'trak')) {
      const tkhd = find(b, trak, 'tkhd');
      const mdia = find(b, trak, 'mdia');
      const mdhd = mdia && find(b, mdia, 'mdhd');
      const hdlr = mdia && find(b, mdia, 'hdlr');
      if (!tkhd || !mdhd) continue;
      const id = u32(b, tkhd.at + tkhd.head + (b[tkhd.at + tkhd.head] === 1 ? 20 : 12));
      const timescale = u32(b, mdhd.at + mdhd.head + (b[mdhd.at + mdhd.head] === 1 ? 20 : 12));
      tracks.set(id, { timescale, video: Boolean(hdlr) && fourcc(b, hdlr.at + hdlr.head + 8) === 'vide', defaultFlags: null, defaultDuration: 0 });
    }
    const mvex = find(b, moov, 'mvex');
    for (const trex of mvex ? children(b, mvex).filter((c) => c.type === 'trex') : []) {
      const t = tracks.get(u32(b, trex.at + trex.head + 4));
      if (t) { t.defaultDuration = u32(b, trex.at + trex.head + 12); t.defaultFlags = u32(b, trex.at + trex.head + 20); }
    }
    return tracks;
  }

  // Um moof: { seqAt, trafs: [{ track, tfdtAt, tfdtWide, base, duration, key }] } (posições
  // relativas ao começo do moof).
  function readMoof(b, moof, tracks) {
    const mfhd = find(b, moof, 'mfhd');
    const out = { seqAt: mfhd ? mfhd.at + mfhd.head + 4 - moof.at : -1, trafs: [] };
    for (const traf of children(b, moof).filter((c) => c.type === 'traf')) {
      const tfhd = find(b, traf, 'tfhd');
      const tfdt = find(b, traf, 'tfdt');
      if (!tfhd || !tfdt) continue;
      const track = u32(b, tfhd.at + tfhd.head + 4);
      const info = tracks.get(track) || { defaultFlags: null, defaultDuration: 0 };
      const tfhdFlags = u32(b, tfhd.at + tfhd.head) & 0xffffff;
      let q = tfhd.at + tfhd.head + 8;
      if (tfhdFlags & 0x1) q += 8;
      if (tfhdFlags & 0x2) q += 4;
      let defaultDuration = info.defaultDuration;
      if (tfhdFlags & 0x8) { defaultDuration = u32(b, q); q += 4; }
      if (tfhdFlags & 0x10) q += 4;
      let defaultFlags = info.defaultFlags;
      if (tfhdFlags & 0x20) defaultFlags = u32(b, q);
      const wide = b[tfdt.at + tfdt.head] === 1;
      const tfdtAt = tfdt.at + tfdt.head + 4;
      let duration = 0;
      let firstFlags = defaultFlags;
      let firstSeen = false;
      for (const trun of children(b, traf).filter((c) => c.type === 'trun')) {
        const flags = u32(b, trun.at + trun.head) & 0xffffff;
        const count = u32(b, trun.at + trun.head + 4);
        let p = trun.at + trun.head + 8;
        if (flags & 0x1) p += 4;
        if (flags & 0x4) { if (!firstSeen) firstFlags = u32(b, p); p += 4; }
        const per = ((flags & 0x100) ? 4 : 0) + ((flags & 0x200) ? 4 : 0) + ((flags & 0x400) ? 4 : 0) + ((flags & 0x800) ? 4 : 0);
        for (let i = 0; i < count; i += 1) {
          let s = p + i * per;
          let d = defaultDuration;
          if (flags & 0x100) { d = u32(b, s); s += 4; }
          if (flags & 0x200) s += 4;
          if (!firstSeen && (flags & 0x400) && !(flags & 0x4)) firstFlags = u32(b, s);
          firstSeen = true;
          duration += d;
        }
      }
      // sample_is_non_sync_sample desligado: quadro-chave. Sem informação, também.
      const key = firstFlags === null || !((firstFlags >>> 16) & 1);
      out.trafs.push({ track, tfdtAt: tfdtAt - moof.at, tfdtWide: wide, base: wide ? u64(b, tfdtAt) : u32(b, tfdtAt), duration, key });
    }
    return out;
  }

  const join = (a, b) => { const out = new Uint8Array(a.length + b.length); out.set(a); out.set(b, a.length); return out; };

  // O índice (sidx) logo depois do cabeçalho: onde começa cada trecho que abre num quadro-chave
  // e quanto ele dura. Com ele, o player pula direto para qualquer ponto (pedindo só aquele
  // pedaço do arquivo), em vez de ler tudo até lá. parts: [{ size, duration, key }] na escala
  // da trilha de vídeo.
  function sidxBox(trackId, timescale, parts) {
    const refs = [];
    for (const p of parts) {
      if (!refs.length || p.key) refs.push({ size: 0, duration: 0, key: p.key });
      const r = refs.at(-1);
      r.size += p.size;
      r.duration += p.duration;
    }
    const wide = refs.some((r) => r.size >= 0x80000000 || r.duration >= 0x100000000);
    if (wide || refs.length > 0xffff) return null;
    const out = new Uint8Array(32 + refs.length * 12);
    setU32(out, 0, out.length);
    out.set([0x73, 0x69, 0x64, 0x78], 4); // sidx, versão 0
    setU32(out, 12, trackId);
    setU32(out, 16, timescale);
    // earliest_presentation_time e first_offset: 0; reserved: 0
    out[30] = (refs.length >> 8) & 0xff; out[31] = refs.length & 0xff;
    refs.forEach((r, i) => {
      const at = 32 + i * 12;
      setU32(out, at, r.size);
      setU32(out, at + 4, r.duration);
      setU32(out, at + 8, r.key ? 0x90000000 : 0); // starts_with_SAP, SAP tipo 1
    });
    return out;
  }

  function createRing(keepMs) {
    let pending = new Uint8Array(0);
    let header = null; // ftyp + moov
    let ftyp = null;
    let tracks = new Map();
    let moof = null; // { bytes, info } esperando o mdat
    const fragments = []; // { bytes, info, start, end, key } (start e end em segundos, do vídeo)
    const videoTraf = (info) => info.trafs.find((t) => tracks.get(t.track)?.video) || null;
    function parse() {
      let at = 0;
      for (;;) {
        const b = box(pending, at, pending.length);
        if (!b || at + b.size > pending.length) break;
        const bytes = pending.slice(at, at + b.size);
        const self = { type: b.type, at: 0, size: b.size, head: b.head };
        if (b.type === 'ftyp') ftyp = bytes;
        else if (b.type === 'moov') {
          tracks = readTracks(bytes, self);
          header = ftyp ? join(ftyp, bytes) : bytes;
        } else if (b.type === 'moof' && header) {
          moof = { bytes, info: readMoof(bytes, self, tracks) };
        } else if (b.type === 'mdat' && moof) {
          const v = videoTraf(moof.info);
          if (v) {
            const scale = tracks.get(v.track).timescale || 1;
            const start = v.base / scale;
            fragments.push({ bytes: join(moof.bytes, bytes), info: moof.info, start, end: start + v.duration / scale, key: v.key });
          }
          moof = null;
        }
        at += b.size;
      }
      if (at > 0) pending = pending.slice(at);
      const last = fragments.at(-1);
      while (last && fragments.length > 1 && last.end - fragments[0].start > keepMs / 1000 + KEEP_EXTRA_S) fragments.shift();
    }
    function clip(seconds) {
      if (!header || !fragments.length) return null;
      const lastEnd = fragments.at(-1).end;
      // O primeiro pedaço com quadro-chave dentro dos últimos segundos; sem nenhum, o último antes.
      let first = fragments.findIndex((f) => f.key && f.start >= lastEnd - seconds);
      if (first < 0) first = fragments.findLastIndex((f) => f.key);
      if (first < 0) return null;
      const chosen = fragments.slice(first);
      const t0 = chosen[0].start;
      const parts = chosen.map((f, i) => {
        const bytes = f.bytes.slice();
        if (f.info.seqAt >= 0) setU32(bytes, f.info.seqAt, i + 1);
        for (const t of f.info.trafs) {
          const scale = tracks.get(t.track)?.timescale || 1;
          const base = Math.max(0, t.base - Math.round(t0 * scale));
          if (t.tfdtWide) setU64(bytes, t.tfdtAt, base); else setU32(bytes, t.tfdtAt, base);
        }
        return bytes;
      });
      const video = [...tracks.entries()].find(([, t]) => t.video);
      const sidx = video ? sidxBox(video[0], video[1].timescale || 1, chosen.map((f, i) => ({
        size: parts[i].length, duration: f.info.trafs.find((t) => t.track === video[0])?.duration || 0, key: f.key }))) : null;
      return { blob: new Blob(sidx ? [header, sidx, ...parts] : [header, ...parts], { type: 'video/mp4' }), seconds: Math.max(1, Math.round(lastEnd - t0)) };
    }
    let received = 0;
    return {
      push(bytes) { received += bytes.length; pending = join(pending, bytes); parse(); },
      clip,
      // Para o log: quanto chegou do gravador e o que virou pedaço.
      stats: () => ({ received, header: Boolean(header), fragments: fragments.length, keys: fragments.filter((f) => f.key).length,
        seconds: fragments.length ? Math.round((fragments.at(-1).end - fragments[0].start) * 10) / 10 : 0 }),
    };
  }

  const liveTracks = (stream) => stream.getTracks().filter((t) => t.readyState === 'live');
  const tracksOf = (stream) => liveTracks(stream).map((t) => t.id).sort().join(',');

  function start(source, { seconds = 30, videoBitsPerSecond = 6_000_000 } = {}) {
    if (!supported || !source || !source.getVideoTracks().length) return null;
    // Uma cópia com as faixas de agora: faixa que chega depois na original não derruba o gravador.
    const stream = new MediaStream(liveTracks(source));
    const options = stream.getAudioTracks().length ? MIME : VIDEO_ONLY;
    const mimeType = options.find((t) => MediaRecorder.isTypeSupported(t));
    if (!mimeType) return null;
    const ring = createRing(seconds * 1000);
    let recorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond, audioBitsPerSecond: 128_000, videoKeyFrameIntervalDuration: 1000 });
    } catch { return null; }
    let chain = Promise.resolve();
    let stopped = false;
    let dead = null; // por que o gravador parou sozinho
    recorder.onerror = (e) => { dead = dead || __('erro: {error}', { error: `${e?.error?.name || __('desconhecido')} ${e?.error?.message || ''}`.trim() }); };
    recorder.onstop = () => { if (!stopped) dead = dead || __('parou sozinho'); };
    recorder.ondataavailable = (e) => {
      if (!e.data || !e.data.size) return;
      chain = chain.then(() => e.data.arrayBuffer()).then((buf) => ring.push(new Uint8Array(buf))).catch(() => {});
    };
    try { recorder.start(1000); } catch { return null; }
    const startedAt = Date.now();
    return {
      stream: source,
      tracks: tracksOf(source),
      clip: () => ring.clip(seconds),
      alive: () => !dead && recorder.state === 'recording',
      why: () => dead || (recorder.state !== 'recording' ? __('estado {state}', { state: recorder.state }) : null),
      stats: () => ({ ...ring.stats(), since: Math.round((Date.now() - startedAt) / 1000), mimeType }),
      mimeType,
      stop() { stopped = true; try { if (recorder.state !== 'inactive') recorder.stop(); } catch {} },
    };
  }

  window.WssClip = Object.freeze({ supported, start, createRing, tracks: tracksOf });
})();

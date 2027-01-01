// O player do Jellyfin juntos (jellyfin-together.js): põe num <video> o que o servidor da sala manda
// (server/jellyfin.js). Um arquivo que o navegador toca vai direto; o resto chega em trechos de
// alguns segundos (HLS em fMP4), que entram no vídeo pela MediaSource.
//
// Um trecho copiado sem conversão nem sempre começa onde a lista diz: o tempo que vale é o de dentro
// dele. Depois de cada um, o player confere onde caiu e busca o anterior ou o seguinte se faltou.
//   WssJellyfinPlayer.caps()                    o que este navegador toca
//   WssJellyfinPlayer.create(video, { onFail }) -> { open(stream, start), seek(t), destroy() }
(() => {
  const AHEAD = 40; // segundos buscados à frente
  const BEHIND = 30; // e guardados para trás
  const host = typeof window === 'undefined' ? {} : window; // os testes leem os trechos no Node
  const Source = host.ManagedMediaSource || host.MediaSource || null;
  const supports = (type) => Boolean(Source?.isTypeSupported(type));
  const mp4 = (codec) => supports(`video/mp4; codecs="${codec}"`);
  function caps() {
    return [['hevc', 'hvc1.2.4.L153.B0'], ['av1', 'av01.0.08M.08'], ['vp9', 'vp09.00.40.08'], ['ac3', 'ac-3'], ['eac3', 'ec-3'], ['opus', 'opus'], ['flac', 'flac']]
      .filter(([, codec]) => mp4(codec)).map(([name]) => name);
  }

  // ---------- o que há dentro de um trecho ----------
  function* boxes(view, from, to) {
    for (let at = from; at + 8 <= to;) {
      const size = view.getUint32(at);
      if (size < 8 || at + size > to) return;
      yield { type: String.fromCharCode(view.getUint8(at + 4), view.getUint8(at + 5), view.getUint8(at + 6), view.getUint8(at + 7)), from: at + 8, to: at + size };
      at += size;
    }
  }
  const inside = (view, box, type) => [...boxes(view, box.from, box.to)].filter((b) => b.type === type);
  // O começo: a escala de tempo de cada faixa e qual é a do vídeo.
  function readInit(buffer) {
    const view = new DataView(buffer);
    const tracks = new Map();
    for (const moov of inside(view, { from: 0, to: buffer.byteLength }, 'moov')) {
      for (const trak of inside(view, moov, 'trak')) {
        const tkhd = inside(view, trak, 'tkhd')[0], mdia = inside(view, trak, 'mdia')[0];
        const mdhd = mdia && inside(view, mdia, 'mdhd')[0], hdlr = mdia && inside(view, mdia, 'hdlr')[0];
        if (!tkhd || !mdhd || !hdlr) continue;
        const id = view.getUint32(tkhd.from + (view.getUint8(tkhd.from) ? 20 : 12));
        tracks.set(id, { scale: view.getUint32(mdhd.from + (view.getUint8(mdhd.from) ? 20 : 12)) || 1, video: view.getUint32(hdlr.from + 8) === 0x76696465 });
      }
    }
    return tracks;
  }
  // Onde o trecho começa, em segundos. O som do primeiro pode começar um pouco antes do zero, e o
  // navegador leria esse número negativo como um enorme: vira zero.
  function readStart(buffer, tracks) {
    const view = new DataView(buffer);
    let start = null;
    for (const moof of inside(view, { from: 0, to: buffer.byteLength }, 'moof')) {
      for (const traf of inside(view, moof, 'traf')) {
        const tfhd = inside(view, traf, 'tfhd')[0], tfdt = inside(view, traf, 'tfdt')[0];
        if (!tfhd || !tfdt) continue;
        const long = view.getUint8(tfdt.from) === 1;
        if (long && view.getUint8(tfdt.from + 4) & 0x80) { view.setUint32(tfdt.from + 4, 0); view.setUint32(tfdt.from + 8, 0); }
        const track = tracks.get(view.getUint32(tfhd.from + 4));
        const time = (long ? view.getUint32(tfdt.from + 4) * 2 ** 32 + view.getUint32(tfdt.from + 8) : view.getUint32(tfdt.from + 4)) / (track?.scale || 1);
        if (track?.video && start === null) start = time;
      }
    }
    return start;
  }
  // O trecho da lista em que cai um tempo.
  function segmentAt(starts, time) {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (starts[mid] <= time + 0.01) lo = mid; else hi = mid - 1; }
    return lo;
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function createSegments(video, stream, { onFail }) {
    const source = new Source();
    const mime = `video/mp4; codecs="${stream.codecs}"`;
    const starts = [];
    stream.durations.reduce((at, d) => { starts.push(at); return at + d; }, 0);
    let buffer = null, tracks = null, closed = false, running = false;
    let next = 0; // o próximo trecho a buscar
    let fixes = 0; // voltas dadas procurando o trecho certo
    let abort = null;
    const url = URL.createObjectURL(source);
    if (window.ManagedMediaSource) video.disableRemotePlayback = true;

    const settled = () => new Promise((resolve, reject) => {
      if (!buffer.updating) { resolve(); return; }
      buffer.addEventListener('updateend', resolve, { once: true });
      buffer.addEventListener('error', () => reject(new Error('trecho recusado')), { once: true }); // só no console, i18n-ok
    });
    async function trim(keep) {
      const edge = video.currentTime - keep;
      if (edge <= 1 || !buffer.buffered.length || buffer.buffered.start(0) >= edge - 1) return;
      buffer.remove(0, edge);
      await settled();
    }
    async function append(data) {
      for (const keep of [BEHIND, 5, 1]) {
        try { buffer.appendBuffer(data); await settled(); return; } catch (err) {
          if (err.name !== 'QuotaExceededError') throw err;
          await trim(keep);
        }
      }
      // Cheio só com o que falta ver: espera o vídeo andar.
      await sleep(2000);
    }
    async function load(name, signal) {
      for (let tries = 0; ; tries += 1) {
        try {
          const res = await fetch(`${stream.url}/${name}`, { signal });
          if (res.ok) return await res.arrayBuffer();
          if (res.status === 404 || tries >= 4) throw Object.assign(new Error(`HTTP ${res.status}`), { final: true });
        } catch (err) {
          if (signal.aborted || err.final || tries >= 4) throw err;
        }
        await sleep(400 * 2 ** tries);
        if (signal.aborted) throw new DOMException('', 'AbortError');
      }
    }
    // Até onde há vídeo sem falha a partir de um tempo (ou null, se não há nada nele).
    function loadedUntil(time) {
      for (let i = 0; i < buffer.buffered.length; i += 1) if (buffer.buffered.start(i) <= time + 0.3 && buffer.buffered.end(i) > time) return buffer.buffered.end(i);
      return null;
    }
    async function pump() {
      if (running || closed || !buffer) return;
      running = true;
      try {
        while (!closed) {
          const time = video.currentTime;
          const until = loadedUntil(time);
          if (until !== null && until - time > AHEAD) break;
          if (next >= starts.length) {
            if (until !== null || time >= stream.duration - 1) { if (source.readyState === 'open' && !buffer.updating) source.endOfStream(); break; }
            next = segmentAt(starts, time);
          }
          const wanted = until ?? time;
          abort = new AbortController();
          const { signal } = abort;
          let data;
          try { data = await load(`${next}.mp4`, signal); } catch (err) { if (signal.aborted) continue; throw err; }
          if (closed) return;
          if (signal.aborted) continue;
          const start = readStart(data, tracks);
          // Caiu depois do que falta: o que falta está no anterior.
          if (start !== null && start > wanted + 0.5 && next > 0 && fixes < 6) { fixes += 1; next -= 1; continue; }
          await append(data);
          next += 1;
          const reached = loadedUntil(time);
          if (reached !== null && reached > wanted) fixes = 0;
          await trim(BEHIND);
        }
      } catch (err) {
        if (!closed && err.name !== 'AbortError') onFail(err);
      } finally { running = false; }
    }
    source.addEventListener('sourceopen', async () => {
      if (buffer || closed) return;
      try {
        URL.revokeObjectURL(url);
        source.duration = stream.duration;
        buffer = source.addSourceBuffer(mime);
        abort = new AbortController();
        const init = await load('init.mp4', abort.signal);
        tracks = readInit(init);
        await append(init);
        pump();
      } catch (err) { if (!closed) onFail(err); }
    });
    // Um buraco pequeno na frente (o começo de um trecho depois de um pulo): passa por cima dele.
    const nudge = () => {
      if (closed || !buffer || video.seeking === false && video.readyState > 2) return;
      const time = video.currentTime;
      for (let i = 0; i < buffer.buffered.length; i += 1) {
        const from = buffer.buffered.start(i);
        if (from > time && from - time < (fixes >= 6 ? 15 : 0.6)) { video.currentTime = from + 0.01; return; }
      }
    };
    const timer = setInterval(() => { pump(); nudge(); }, 500);
    video.src = url;
    return {
      seek(time) {
        if (buffer && loadedUntil(time) !== null) { video.currentTime = time; pump(); return; }
        next = segmentAt(starts, time);
        fixes = 0;
        video.currentTime = time;
        abort?.abort();
        pump();
      },
      start(time) { next = segmentAt(starts, time); video.currentTime = time; },
      destroy() { closed = true; clearInterval(timer); abort?.abort(); URL.revokeObjectURL(url); },
    };
  }

  function create(video, { onFail }) {
    let engine = null;
    let opening = 0;
    const clear = () => { engine?.destroy(); engine = null; };
    const failed = () => { if (!engine && video.getAttribute('src')) onFail(new Error(`vídeo ${video.error?.code || ''}`)); else if (video.error) onFail(video.error); }; // só no console, i18n-ok
    video.addEventListener('error', failed);
    return {
      open(stream, start) {
        clear();
        opening += 1;
        if (stream.mode === 'hls' && supports(`video/mp4; codecs="${stream.codecs}"`)) {
          engine = createSegments(video, stream, { onFail });
          engine.start(start);
          return;
        }
        const mine = opening;
        video.src = stream.mode === 'hls' ? `${stream.url}/index.m3u8` : `${stream.url}/file`;
        if (start > 0.2) video.addEventListener('loadedmetadata', () => { if (mine === opening) video.currentTime = start; }, { once: true });
      },
      seek(time) { if (engine) engine.seek(time); else video.currentTime = time; },
      destroy() {
        opening += 1;
        clear();
        video.removeEventListener('error', failed);
        video.removeAttribute('src');
        video.load();
      },
    };
  }

  const api = { create, caps, readInit, readStart, segmentAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else window.WssJellyfinPlayer = Object.freeze(api);
})();

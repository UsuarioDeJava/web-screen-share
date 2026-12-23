// Diagnóstico de uma transmissão: mede por um tempo o que chega (de 100 em 100 ms) e cada quadro
// mostrado, e devolve um relatório para salvar. Serve para achar o que as estatísticas por segundo
// não mostram: quadros-chave demais, picos de banda, quedas rápidas de nitidez.
//   WssStreamProbe.record({ pc, video, seconds, info, onTick(restam) }) -> relatório (sem imagem e sem nomes)
//   WssStreamProbe.summary(relatório) -> { chave, nitidez, ... } (já vai dentro dele)
// A nitidez é medida em três recortes do quadro, no tamanho real: a soma das diferenças entre
// pontos vizinhos. Quando a qualidade cai, o detalhe fino some e ela cai junto.
(() => {
  const CROP_W = 192, CROP_H = 108, STEP_MS = 100;
  const round = (n, d = 2) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
  const median = (list) => { if (!list.length) return null; const s = [...list].sort((a, b) => a - b); return s[s.length >> 1]; };

  // [nitidez, movimento]: o detalhe dos recortes e quanto eles mudaram desde o quadro anterior.
  function measure(pixels, before) {
    let edges = 0, moved = 0;
    const row = CROP_W * 4, n = pixels.length;
    for (let i = 0; i < n - row; i += 4) {
      const g = pixels[i + 1];
      if ((i / 4) % CROP_W !== CROP_W - 1) edges += Math.abs(g - pixels[i + 5]);
      edges += Math.abs(g - pixels[i + row + 1]);
      if (before) moved += Math.abs(g - before[i + 1]);
    }
    const points = n / 4;
    return [edges / points / 2, before ? moved / points : 0];
  }

  function summary(report) {
    const { samples, frames } = report;
    const keys = [];
    for (let i = 1; i < samples.length; i += 1) if (samples[i].key > samples[i - 1].key) keys.push({ t: samples[i].t, n: samples[i].key - samples[i - 1].key, bytes: samples[i].bytes - samples[i - 1].bytes });
    const gaps = keys.slice(1).map((k, i) => k.t - keys[i].t);
    const rates = samples.slice(1).map((s, i) => ((s.bytes - samples[i].bytes) * 8) / Math.max(1, s.t - samples[i].t) / 1000);
    // A nitidez de cada quadro contra a do meio segundo em volta: tira o efeito da cena.
    const rel = frames.map((f, i) => {
      const near = [];
      for (let j = i; j >= 0 && f.t - frames[j].t <= 250; j -= 1) near.push(frames[j].sharp);
      for (let j = i + 1; j < frames.length && frames[j].t - f.t <= 250; j += 1) near.push(frames[j].sharp);
      const mid = median(near);
      return mid > 0 ? f.sharp / mid : 1;
    });
    // Quanto cai em cada faixa depois do quadro-chave (o tempo da amostra tem até 100 ms de folga).
    const after = {};
    for (let from = -200; from < 1000; from += 100) {
      const list = [];
      frames.forEach((f, i) => { if (keys.some((k) => f.t - k.t >= from && f.t - k.t < from + 100)) list.push(rel[i]); });
      after[`${from}ms`] = list.length ? round(list.reduce((a, b) => a + b, 0) / list.length, 3) : null;
    }
    const dips = [];
    rel.forEach((r, i) => { if (r < 0.85 && (!dips.length || frames[i].t - dips.at(-1) > 200)) dips.push(frames[i].t); });
    // O ritmo da nitidez: o intervalo em que ela mais se repete, de 0,3 a 4 s.
    let best = null;
    if (rel.length > 120) {
      const step = 50, grid = [];
      let j = 0;
      for (let t = frames[0].t; t <= frames.at(-1).t; t += step) { while (j < frames.length - 1 && frames[j + 1].t <= t) j += 1; grid.push(rel[j] - 1); }
      const tries = [];
      const power = grid.reduce((a, b) => a + b * b, 0) || 1;
      for (let lag = 6; lag <= 80 && lag < grid.length / 2; lag += 1) {
        let c = 0;
        for (let i = lag; i < grid.length; i += 1) c += grid[i] * grid[i - lag];
        c = (c / power) * (grid.length / (grid.length - lag));
        tries.push({ ms: lag * step, force: round(c, 3) });
      }
      // O menor intervalo que se repete quase tanto quanto o melhor (os múltiplos dele também dão alto).
      const top = Math.max(...tries.map((x) => x.force));
      best = tries.find((x, i) => x.force >= top * 0.8 && x.force >= (tries[i - 1]?.force ?? -1) && x.force >= (tries[i + 1]?.force ?? -1)) || null;
    }
    const first = samples[0], last = samples.at(-1), seconds = (last.t - first.t) / 1000 || 1;
    return {
      seconds: round(seconds, 1), fps: round((last.decoded - first.decoded) / seconds, 1), mbps: round(((last.bytes - first.bytes) * 8) / seconds / 1e6),
      keyframes: last.key - first.key, keyframeGapMs: { median: median(gaps), min: gaps.length ? Math.min(...gaps) : null, max: gaps.length ? Math.max(...gaps) : null },
      peakMbps: round(Math.max(0, ...rates)), lost: last.lost - first.lost, nacks: last.nack - first.nack, plis: last.pli - first.pli, freezes: last.freezes - first.freezes, dropped: last.dropped - first.dropped,
      sharpnessAfterKeyframe: after, sharpnessDips: { count: dips.length, gapMs: median(dips.slice(1).map((t, i) => t - dips[i])) }, sharpnessRhythm: best,
    };
  }

  async function record({ pc, video, seconds = 30, info = {}, onTick = () => {} }) {
    const canvas = document.createElement('canvas');
    canvas.width = CROP_W; canvas.height = CROP_H * 3;
    const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
    const samples = [], frames = [], started = performance.now();
    let running = true, before = null, spent = 0, codec = null, size = null, decoder = null, route = null;
    const onFrame = (now, meta) => {
      if (!running) return;
      video.requestVideoFrameCallback(onFrame);
      const at = performance.now(), w = video.videoWidth, h = video.videoHeight;
      // Medir não pode pesar: se passar de 6 ms por quadro, mede um sim, um não.
      if (!w || !h || (frames.length > 20 && spent / frames.length > 6 && meta.presentedFrames % 2)) return;
      const cw = Math.min(CROP_W, w), ch = Math.min(CROP_H, h);
      [[0.5, 0.35], [0.28, 0.6], [0.72, 0.6]].forEach(([x, y], i) => ctx.drawImage(video, Math.round(w * x - cw / 2), Math.round(h * y - ch / 2), cw, ch, 0, i * CROP_H, CROP_W, CROP_H));
      const { data } = ctx.getImageData(0, 0, CROP_W, CROP_H * 3);
      const [sharp, moved] = measure(data, before);
      before = data;
      frames.push({ t: Math.round(now - started), n: meta.presentedFrames, sharp: round(sharp, 3), moved: round(moved, 2) });
      spent += performance.now() - at;
    };
    if (video?.requestVideoFrameCallback) video.requestVideoFrameCallback(onFrame);
    while (performance.now() - started < seconds * 1000) {
      const stats = await pc.getStats();
      let r = null, pair = null;
      stats.forEach((x) => { if (x.type === 'inbound-rtp' && x.kind === 'video') r = x; if (x.type === 'transport' && x.selectedCandidatePairId) pair = stats.get(x.selectedCandidatePairId); });
      if (r) {
        codec = stats.get(r.codecId) || codec; size = [r.frameWidth, r.frameHeight]; decoder = r.decoderImplementation || decoder;
        route = pair ? [stats.get(pair.localCandidateId)?.candidateType, stats.get(pair.remoteCandidateId)?.candidateType, stats.get(pair.localCandidateId)?.protocol] : route;
        samples.push({ t: Math.round(performance.now() - started), bytes: r.bytesReceived || 0, packets: r.packetsReceived || 0, decoded: r.framesDecoded || 0, key: r.keyFramesDecoded || 0, qp: r.qpSum ?? null,
          lost: r.packetsLost || 0, nack: r.nackCount || 0, pli: r.pliCount || 0, freezes: r.freezeCount || 0, dropped: r.framesDropped || 0,
          decodeMs: round((r.totalDecodeTime || 0) * 1000, 1), bufferMs: round((r.jitterBufferDelay || 0) * 1000, 0), emitted: r.jitterBufferEmittedCount || 0 });
      }
      onTick(Math.max(0, Math.ceil(seconds - (performance.now() - started) / 1000)));
      await new Promise((resolve) => setTimeout(resolve, STEP_MS));
    }
    running = false;
    if (samples.length < 5) throw new Error('sem amostras'); // i18n-ok
    const report = { kind: 'wss-stream-probe', version: 1, at: new Date().toISOString(), userAgent: navigator.userAgent, ...info, codec: codec && { mime: codec.mimeType, fmtp: codec.sdpFmtpLine || null }, size, decoder, route,
      measureMs: frames.length ? round(spent / frames.length) : null, summary: null, samples, frames };
    report.summary = summary(report);
    return report;
  }

  function save(report, name = `wss-diagnostico-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.json`) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return name;
  }
  globalThis.WssStreamProbe = Object.freeze({ record, summary, save });
})();

// A voz da chamada nos clipes: a sala guarda os últimos minutos da voz que você ouve (cada
// pessoa na chamada, cada uma com o volume original, e o seu microfone) como áudio sem
// compressão. No clipe, corta o mesmo trecho do vídeo pela hora e salva em WAV ao lado dele.
//
// O vídeo do replay começa no instante que o servidor pediu ao MediaMTX (o tempo zero do MP4).
// Aqui cada bloco de áudio leva a hora em que foi ouvido, e o clipe da voz é montado de
// start até start + seconds, com silêncio onde não havia voz: os dois arquivos começam juntos
// e têm a mesma duração.
//   WssVoiceClip.create({ keepSeconds, worklet }) -> {
//     setSources([{ key, stream, delay }]), keep(seconds), start(), stop(), running,
//     (delay, em segundos: o microfone de quem grava espera o mesmo que a voz dos outros leva
//     para chegar, e assim todo mundo fica alinhado no mesmo instante)
//     covers(fromMs, toMs) -> fração do trecho com voz gravada,
//     clip(startMs, seconds, { comment }) -> { blob, covered } | null }
//   (as horas em ms no relógio deste PC, como Date.now(); quem chama converte a do servidor)
//   WssVoiceClip.place(chunks, startMs, seconds, rate) -> { samples, covered } e
//   WssVoiceClip.wav(samples, rate, { comment }) -> Uint8Array: o miolo, para os testes.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssVoiceClip = api;
})(globalThis, () => {
  const RATE = 48000;
  const EXTRA_S = 20; // além da duração do clipe: o tempo de pedir e de o servidor responder

  // Os blocos ({ at: hora da primeira amostra em ms, pcm: Int16Array }) no lugar certo de um
  // trecho de start a start + seconds. Bloco que cai fora fica de fora; buraco, silêncio.
  function place(chunks, startMs, seconds, rate = RATE) {
    const total = Math.max(0, Math.round(seconds * rate));
    const samples = new Int16Array(total);
    let covered = 0;
    for (const c of chunks) {
      const first = Math.round(((c.at - startMs) * rate) / 1000);
      const from = Math.max(0, -first);
      const to = Math.min(c.pcm.length, total - first);
      if (to <= from) continue;
      samples.set(c.pcm.subarray(from, to), first + from);
      covered += to - from;
    }
    return { samples, covered: total ? Math.min(1, covered / total) : 0 };
  }

  // WAV PCM 16 bits mono, com um comentário (o início, para quem for alinhar à mão).
  function wav(samples, rate = RATE, { comment = '' } = {}) {
    const text = new TextEncoder().encode(comment ? `${comment}\0` : '');
    const icmt = text.length ? 8 + text.length + (text.length % 2) : 0;
    const list = icmt ? 12 + icmt : 0;
    const dataBytes = samples.length * 2;
    const size = 12 + 24 + list + 8 + dataBytes;
    const out = new Uint8Array(size);
    const view = new DataView(out.buffer);
    let at = 0;
    const tag = (s) => { for (let i = 0; i < 4; i += 1) out[at + i] = s.charCodeAt(i); at += 4; };
    const u32 = (v) => { view.setUint32(at, v, true); at += 4; };
    const u16 = (v) => { view.setUint16(at, v, true); at += 2; };
    tag('RIFF'); u32(size - 8); tag('WAVE');
    tag('fmt '); u32(16); u16(1); u16(1); u32(rate); u32(rate * 2); u16(2); u16(16);
    if (list) {
      tag('LIST'); u32(4 + icmt); tag('INFO');
      tag('ICMT'); u32(text.length); out.set(text, at); at += text.length + (text.length % 2);
    }
    tag('data'); u32(dataBytes);
    for (let i = 0; i < samples.length; i += 1) { view.setInt16(at, samples[i], true); at += 2; }
    return out;
  }

  function create({ keepSeconds = 30, worklet = 'js/voice-clip-worklet.js' } = {}) {
    let chunks = [];
    let keepMs = (keepSeconds + EXTRA_S) * 1000;
    let ctx = null;
    let mix = null;
    let tap = null;
    let starting = null;
    const sources = new Map(); // key -> { id, node, wait, gain }
    let wanted = [];
    // A hora (ms) da amostra 0 do relógio do áudio: a mediana das últimas leituras, para o
    // relógio do áudio e o do sistema não ficarem tremendo um contra o outro.
    const offsets = [];
    const nowMs = () => performance.timeOrigin + performance.now();

    function epochOf(frame, length) {
      const rate = ctx.sampleRate;
      const ts = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null;
      // O áudio sai pelo alto-falante uns milissegundos depois de passar por aqui: a hora em
      // que foi ouvido é a da saída menos essa espera.
      const lag = ((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000;
      let offset;
      if (ts && ts.performanceTime > 0) offset = performance.timeOrigin + ts.performanceTime - ts.contextTime * 1000 - lag;
      else offset = nowMs() - ((frame + length) / rate) * 1000 - lag;
      offsets.push(offset);
      if (offsets.length > 41) offsets.shift();
      const sorted = [...offsets].sort((a, b) => a - b);
      return sorted[sorted.length >> 1] + (frame / rate) * 1000;
    }
    function prune() {
      const limit = nowMs() - keepMs;
      let drop = 0;
      while (drop < chunks.length && chunks[drop].at + (chunks[drop].pcm.length / RATE) * 1000 < limit) drop += 1;
      if (drop) chunks = chunks.slice(drop);
    }
    function connect() {
      if (!ctx || !mix) return;
      const keys = new Set(wanted.map((s) => s.key));
      for (const [key, s] of sources) {
        const now = wanted.find((w) => w.key === key);
        if (keys.has(key) && now && sig(now.stream) === s.id) {
          // O atraso muda devagar (sem estalo no áudio).
          const delay = Math.max(0, Math.min(0.5, Number(now.delay) || 0));
          if (Math.abs(s.wait.delayTime.value - delay) > 0.002) s.wait.delayTime.setTargetAtTime(delay, ctx.currentTime, 0.5);
          continue;
        }
        try { s.node.disconnect(); s.wait.disconnect(); s.gain.disconnect(); } catch { /* já desligado */ }
        sources.delete(key);
      }
      for (const w of wanted) {
        if (sources.has(w.key) || !w.stream?.getAudioTracks?.().length) continue;
        try {
          const node = ctx.createMediaStreamSource(w.stream);
          const wait = ctx.createDelay(1);
          wait.delayTime.value = Math.max(0, Math.min(0.5, Number(w.delay) || 0));
          const gain = ctx.createGain();
          node.connect(wait).connect(gain).connect(mix);
          sources.set(w.key, { id: sig(w.stream), node, wait, gain });
        } catch { /* faixa encerrada */ }
      }
    }
    const sig = (stream) => `${stream.id}:${stream.getAudioTracks().map((t) => t.id).join(',')}`;

    async function start() {
      if (ctx || starting) return starting;
      starting = (async () => {
        const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AudioCtx || !globalThis.AudioWorkletNode) return;
        let c;
        try { c = new AudioCtx({ sampleRate: RATE, latencyHint: 'interactive' }); } catch { c = new AudioCtx(); }
        try { await c.audioWorklet.addModule(worklet); } catch { c.close().catch(() => {}); return; }
        if (c.sampleRate !== RATE) { c.close().catch(() => {}); return; } // o WAV e os blocos são de 48 kHz
        ctx = c;
        mix = ctx.createGain();
        tap = new AudioWorkletNode(ctx, 'wss-voice-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
        // O processador só roda ligado à saída: com volume zero, não toca nada.
        const silent = ctx.createGain();
        silent.gain.value = 0;
        mix.connect(tap).connect(silent).connect(ctx.destination);
        tap.port.onmessage = (e) => {
          const { frame, pcm } = e.data || {};
          if (!(pcm instanceof Int16Array) || !ctx) return;
          chunks.push({ at: epochOf(frame, pcm.length), pcm });
          prune();
        };
        connect();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      })().finally(() => { starting = null; });
      return starting;
    }
    function stop() {
      // O que já foi gravado fica (dá para salvar o clipe logo depois de sair da chamada) e
      // sai sozinho com o tempo.
      for (const s of sources.values()) { try { s.node.disconnect(); s.wait.disconnect(); s.gain.disconnect(); } catch { /* já desligado */ } }
      sources.clear();
      if (ctx) ctx.close().catch(() => {});
      ctx = null; mix = null; tap = null; offsets.length = 0;
    }
    function covers(fromMs, toMs) {
      prune();
      let got = 0;
      for (const c of chunks) {
        const a = Math.max(fromMs, c.at); const b = Math.min(toMs, c.at + (c.pcm.length / RATE) * 1000);
        if (b > a) got += b - a;
      }
      return toMs > fromMs ? Math.min(1, got / (toMs - fromMs)) : 0;
    }
    function clip(startMs, seconds, { comment = '' } = {}) {
      prune();
      if (!chunks.length || !(seconds > 0)) return null;
      const { samples, covered } = place(chunks, startMs, seconds, RATE);
      if (!covered) return null;
      return { blob: new Blob([wav(samples, RATE, { comment })], { type: 'audio/wav' }), covered };
    }
    return {
      setSources(list) { wanted = (list || []).filter((s) => s && s.key && s.stream); connect(); },
      keep(seconds) { keepMs = (Math.max(5, Number(seconds) || 30) + EXTRA_S) * 1000; },
      start, stop, covers, clip,
      get running() { return Boolean(ctx); },
    };
  }

  return { create, place, wav, RATE };
});

// A voz da chamada nos clipes: a sala guarda os últimos minutos da voz que você ouve (cada
// pessoa na chamada, cada uma com o volume original, e o seu microfone) como áudio sem
// compressão, cada pessoa na faixa dela. No clipe, corta o mesmo trecho do vídeo pela hora e
// salva um WAV por pessoa ao lado dele: quem assiste escolhe o volume de cada uma.
//
// O vídeo do replay começa no instante que o servidor pediu ao MediaMTX (o tempo zero do MP4).
// Aqui cada bloco de áudio leva a hora em que foi ouvido, e a voz do clipe é montada de
// start até start + seconds, com silêncio onde não havia voz: os arquivos começam juntos
// e têm a mesma duração. O silêncio não ocupa memória: só a hora dele fica guardada.
//   WssVoiceClip.create({ keepSeconds, worklet }) -> {
//     setSources([{ key, name, stream, delay }]), keep(seconds), start(), stop(), running,
//     (delay, em segundos: o microfone de quem grava espera o mesmo que a voz dos outros leva
//     para chegar, e assim todo mundo fica alinhado no mesmo instante)
//     covers(fromMs, toMs) -> fração do trecho com a chamada gravada,
//     tracks(startMs, seconds, { comment }) -> [{ name, blob }], só de quem falou no trecho,
//     clip(startMs, seconds, { comment }) -> { blob, covered } | null: todos num arquivo só (no
//     navegador e nos apps que ainda não guardam um por pessoa) }
//   (as horas em ms no relógio deste PC, como Date.now(); quem chama converte a do servidor)
//   WssVoiceClip.place(chunks, startMs, seconds, rate) -> { samples, covered },
//   WssVoiceClip.mix([samples]) -> samples, WssVoiceClip.loud(pcm) -> tem voz? e
//   WssVoiceClip.wav(samples, rate, { comment, artist }) -> Uint8Array: o miolo, para os testes.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssVoiceClip = api;
})(globalThis, () => {
  const RATE = 48000;
  const EXTRA_S = 20; // além da duração do clipe: o tempo de pedir e de o servidor responder
  const QUIET = 40; // de 32767: um bloco que não passa disso (-58 dB) é silêncio

  const loud = (pcm) => { for (let i = 0; i < pcm.length; i += 1) if (pcm[i] > QUIET || pcm[i] < -QUIET) return true; return false; };
  // Os blocos ({ at: hora da primeira amostra em ms, n: amostras, pcm: Int16Array, ou null no
  // silêncio }) no lugar certo de um trecho de start a start + seconds. Bloco que cai fora fica
  // de fora; buraco, silêncio.
  function place(chunks, startMs, seconds, rate = RATE) {
    const total = Math.max(0, Math.round(seconds * rate));
    const samples = new Int16Array(total);
    let covered = 0;
    for (const c of chunks) {
      const first = Math.round(((c.at - startMs) * rate) / 1000);
      const from = Math.max(0, -first);
      const to = Math.min(c.n ?? c.pcm.length, total - first);
      if (to <= from) continue;
      if (c.pcm) samples.set(c.pcm.subarray(from, to), first + from);
      covered += to - from;
    }
    return { samples, covered: total ? Math.min(1, covered / total) : 0 };
  }

  // Várias faixas do mesmo trecho numa só.
  function mix(list) {
    const out = new Int16Array(Math.max(0, ...list.map((s) => s.length)));
    for (const s of list) for (let i = 0; i < s.length; i += 1) if (s[i]) { const v = out[i] + s[i]; out[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v; }
    return out;
  }

  // WAV PCM 16 bits mono, com um comentário (o início, para quem for alinhar à mão) e de quem é.
  function wav(samples, rate = RATE, { comment = '', artist = '' } = {}) {
    const infos = [['ICMT', comment], ['IART', artist]].filter(([, v]) => v).map(([id, v]) => [id, new TextEncoder().encode(`${v}\0`)]);
    const info = infos.reduce((sum, [, text]) => sum + 8 + text.length + (text.length % 2), 0);
    const list = info ? 12 + info : 0;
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
      tag('LIST'); u32(4 + info); tag('INFO');
      for (const [id, text] of infos) { tag(id); u32(text.length); out.set(text, at); at += text.length + (text.length % 2); }
    }
    tag('data'); u32(dataBytes);
    new Int16Array(out.buffer, at, samples.length).set(samples); // de uma vez: 5 minutos são 14 milhões de amostras
    return out;
  }

  function create({ keepSeconds = 30, worklet = 'js/voice-clip-worklet.js' } = {}) {
    let recs = []; // { name, live, chunks }: uma gravação por fonte; a mesma pessoa pode ter mais de uma
    let keepMs = (keepSeconds + EXTRA_S) * 1000;
    let ctx = null;
    let silent = null;
    let starting = null;
    const sources = new Map(); // key -> { id, name, node, wait, tap, rec }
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
    const endOf = (c) => c.at + (c.n / RATE) * 1000;
    function prune() {
      const limit = nowMs() - keepMs;
      for (const rec of recs) {
        let drop = 0;
        while (drop < rec.chunks.length && endOf(rec.chunks[drop]) < limit) drop += 1;
        if (drop) rec.chunks = rec.chunks.slice(drop);
      }
      recs = recs.filter((rec) => rec.live || rec.chunks.length);
    }
    function drop(key) {
      const s = sources.get(key);
      if (!s) return;
      sources.delete(key);
      s.rec.live = false;
      try { s.tap.port.onmessage = null; s.tap.port.postMessage('fim'); s.node.disconnect(); s.wait.disconnect(); s.tap.disconnect(); } catch { /* já desligado */ }
    }
    function connect() {
      if (!ctx || !silent) return;
      for (const [key, s] of sources) {
        const now = wanted.find((w) => w.key === key);
        if (now && sig(now.stream) === s.id && (now.name || '') === s.name) {
          // O atraso muda devagar (sem estalo no áudio).
          const delay = Math.max(0, Math.min(0.5, Number(now.delay) || 0));
          if (Math.abs(s.wait.delayTime.value - delay) > 0.002) s.wait.delayTime.setTargetAtTime(delay, ctx.currentTime, 0.5);
          continue;
        }
        drop(key);
      }
      for (const w of wanted) {
        if (sources.has(w.key) || !w.stream?.getAudioTracks?.().length) continue;
        try {
          const node = ctx.createMediaStreamSource(w.stream);
          const wait = ctx.createDelay(1);
          wait.delayTime.value = Math.max(0, Math.min(0.5, Number(w.delay) || 0));
          const tap = new AudioWorkletNode(ctx, 'wss-voice-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
          const rec = { name: w.name || '', live: true, chunks: [] };
          tap.port.onmessage = (e) => {
            const { frame, pcm } = e.data || {};
            if (!(pcm instanceof Int16Array) || !ctx) return;
            rec.chunks.push({ at: epochOf(frame, pcm.length), n: pcm.length, pcm: loud(pcm) ? pcm : null });
            prune();
          };
          node.connect(wait).connect(tap).connect(silent);
          recs.push(rec);
          sources.set(w.key, { id: sig(w.stream), name: rec.name, node, wait, tap, rec });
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
        // Os processadores só rodam ligados à saída: com volume zero, não toca nada.
        silent = ctx.createGain();
        silent.gain.value = 0;
        silent.connect(ctx.destination);
        connect();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      })().finally(() => { starting = null; });
      return starting;
    }
    function stop() {
      // O que já foi gravado fica (dá para salvar o clipe logo depois de sair da chamada) e
      // sai sozinho com o tempo.
      for (const key of [...sources.keys()]) drop(key);
      if (ctx) ctx.close().catch(() => {});
      ctx = null; silent = null; offsets.length = 0;
    }
    function covers(fromMs, toMs) {
      prune();
      let best = 0;
      for (const rec of recs) {
        let got = 0;
        for (const c of rec.chunks) { const a = Math.max(fromMs, c.at), b = Math.min(toMs, endOf(c)); if (b > a) got += b - a; }
        best = Math.max(best, got);
      }
      return toMs > fromMs ? Math.min(1, best / (toMs - fromMs)) : 0;
    }
    // Quem falou no trecho: nome -> as gravações com voz nele (saiu e voltou, trocou de microfone).
    function speaking(startMs, seconds) {
      prune();
      const out = new Map(), end = startMs + seconds * 1000;
      for (const rec of recs) if (rec.chunks.some((c) => c.pcm && c.at < end && endOf(c) > startMs)) out.set(rec.name, [...(out.get(rec.name) || []), rec]);
      return out;
    }
    const cut = (list, startMs, seconds) => list.reduce((sum, rec) => { const { samples } = place(rec.chunks, startMs, seconds, RATE); return sum ? mix([sum, samples]) : samples; }, null);
    const file = (samples, info) => new Blob([wav(samples, RATE, info)], { type: 'audio/wav' });
    function tracks(startMs, seconds, { comment = '' } = {}) {
      if (!(seconds > 0)) return [];
      return [...speaking(startMs, seconds)].map(([name, list]) => ({ name, blob: file(cut(list, startMs, seconds), { comment, artist: name }) }));
    }
    function clip(startMs, seconds, { comment = '' } = {}) {
      const who = seconds > 0 ? [...speaking(startMs, seconds).values()].flat() : [];
      return who.length ? { blob: file(cut(who, startMs, seconds), { comment }), covered: covers(startMs, startMs + seconds * 1000) } : null;
    }
    return {
      setSources(list) { wanted = (list || []).filter((s) => s && s.key && s.stream); connect(); },
      keep(seconds) { keepMs = (Math.max(5, Number(seconds) || 30) + EXTRA_S) * 1000; },
      start, stop, covers, tracks, clip,
      get running() { return Boolean(ctx); },
    };
  }

  return { create, place, mix, loud, wav, RATE };
});

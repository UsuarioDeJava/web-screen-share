// A captura de som por programa do Windows estraga depois de um tempo: começa a trocar pedaços do
// som por silêncio, em blocos de 10 ms (defeito do Windows, que o OBS também tem). Uma captura
// nova volta limpa. Aqui: percebe os buracos e troca a captura por uma nova, com as duas abertas
// por um instante, para o som não parar.
const LOUD = 60; // de 32768: abaixo disso não conta como som
const HUSH = 2; // até aqui é silêncio: a conversão do Windows pode deixar um resto de ruído

// Buraco: som, de minMs a maxMs de silêncio total, e som de novo em até 10 ms.
function createHoleWatch({ rate = 48000, channels = 2, minMs = 4, maxMs = 120, limit = 5, windowMs = 10000 } = {}) {
  const min = (rate * minMs) / 1000, max = (rate * maxMs) / 1000, near = rate / 100;
  let level = 0, before = 0, zeros = 0, waiting = 0, total = 0;
  let found = []; // quando cada buraco apareceu
  return {
    // Um pedaço de PCM de 16 bits intercalado. Devolve true quando há buracos demais.
    feed(pcm, now) {
      for (let i = 0; i + channels <= pcm.length; i += channels) {
        let peak = 0;
        for (let c = 0; c < channels; c += 1) peak = Math.max(peak, Math.abs(pcm[i + c]));
        if (peak <= HUSH) {
          if (zeros === 0) before = level;
          zeros += 1;
        } else {
          if (zeros >= min && zeros <= max && before > LOUD) waiting = near;
          zeros = 0;
        }
        if (waiting > 0) {
          waiting -= 1;
          if (peak > LOUD) { waiting = 0; total += 1; found.push(now); }
        }
        level = Math.max(peak, level * (1 - 1 / near));
      }
      found = found.filter((at) => now - at < windowMs);
      return found.length >= limit;
    },
    recent: () => found.length,
    total: () => total,
    clear() { found = []; zeros = 0; waiting = 0; level = 0; before = 0; },
  };
}

// open(): Promise de { read(): [Buffer], close() }, uma captura já ligada.
// tick() lê o que chegou (chame a cada ~10 ms) e entrega em onPcm(Buffer).
// onReopen({ holes, times }) a cada troca; onRetry(erro) quando a nova não abriu.
function createSteadyCapture({ open, onPcm, onReopen = () => {}, onRetry = () => {}, now = () => performance.now(), watch = createHoleWatch(),
  warmMs = 80, giveUpMs = 1500, restMs = 30000, maxRestMs = 600000 }) {
  let current = null, next = null, opening = false, stopped = false;
  let rest = restMs, last = -Infinity, times = 0, useless = false;

  async function reopen() {
    if (opening || next || stopped || !current) return;
    opening = true;
    // Estragou de novo logo depois da troca: trocar não resolve, então tenta cada vez menos.
    rest = useless ? Math.min(rest * 2, maxRestMs) : restMs;
    useless = false;
    last = now();
    try {
      const fresh = await open();
      if (stopped) fresh.close();
      else next = { capture: fresh, since: now(), heard: 0 };
    } catch (error) { onRetry(error); } finally { opening = false; }
  }

  // A nova já está entregando som: a velha entrega o que falta e sai. O que a nova juntou até aqui
  // é o mesmo som da velha, então não vai.
  function change() {
    const old = current;
    for (const chunk of old.read()) onPcm(chunk);
    next.capture.read();
    current = next.capture;
    next = null;
    old.close();
    times += 1;
    onReopen({ holes: watch.recent(), times });
    watch.clear();
  }

  return {
    async start() { current = await open(); if (stopped) current.close(); },
    tick() {
      if (stopped || !current) return;
      let broken = false;
      for (const chunk of current.read()) {
        onPcm(chunk);
        const copy = new Uint8Array(chunk);
        broken = watch.feed(new Int16Array(copy.buffer, 0, copy.length >> 1), now()) || broken;
      }
      if (next) {
        next.heard += next.capture.read().length;
        if (next.heard && now() - next.since >= warmMs) change();
        else if (now() - next.since >= giveUpMs) { next.capture.close(); next = null; onRetry(new Error('a captura nova não mandou som')); } // i18n-ok
      } else if (broken) {
        if (now() - last < restMs) useless = true;
        if (now() - last >= rest) reopen();
      }
    },
    reopen,
    stop() {
      stopped = true;
      current?.close();
      next?.capture.close();
      current = null; next = null;
    },
  };
}

module.exports = { createHoleWatch, createSteadyCapture };

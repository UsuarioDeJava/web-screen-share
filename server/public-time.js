// Hora certa para as datas festivas e a contagem do Ano Novo na sala: o relógio do servidor
// acertado por uma hora pública (Cloudflare; sem ela, o cabeçalho Date do Google). Sem
// nenhuma das duas, vale o relógio do servidor. A sala pede em /api/time e desconta a ida e
// volta, então todo mundo vê a mesma hora, seja qual for o relógio do PC.
const SOURCES = [
  { url: 'https://cloudflare.com/cdn-cgi/trace', read: async (res) => { const m = /^ts=(\d+(?:\.\d+)?)$/m.exec(await res.text()); return m ? Number(m[1]) * 1000 : NaN; } },
  // O Date vem em segundos inteiros: o meio do segundo.
  { url: 'https://www.google.com/generate_204', read: async (res) => Date.parse(res.headers.get('date') || '') + 500 },
];

function createPublicTime({ fetch = globalThis.fetch, now = Date.now, every = 30 * 60 * 1000, timeout = 5000, sources = SOURCES } = {}) {
  let offset = 0;
  let source = 'servidor';
  let timer = null;
  async function sync() {
    for (const s of sources) {
      try {
        const t0 = now();
        const res = await fetch(s.url, { signal: AbortSignal.timeout(timeout), cache: 'no-store', redirect: 'follow' });
        const t1 = now();
        if (!res.ok) continue;
        const remote = await s.read(res);
        if (!Number.isFinite(remote)) continue;
        offset = Math.round(remote + (t1 - t0) / 2 - t1);
        source = new URL(s.url).hostname;
        return true;
      } catch {}
    }
    return false;
  }
  return {
    sync,
    start() {
      if (timer || typeof fetch !== 'function') return;
      sync();
      timer = setInterval(sync, every);
      if (timer.unref) timer.unref();
    },
    stop() { clearInterval(timer); timer = null; },
    now: () => now() + offset,
    state: () => ({ offset, source }),
  };
}

module.exports = { createPublicTime, SOURCES };

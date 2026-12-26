// O que as datas de todos têm em comum: quem está, onde anda, o que mira, o relógio do mundo e o que vai pela
// rede. Cada data (carnaval.js, pascoa.js...) põe em cima as regras dela. O mesmo arquivo no servidor
// (server/fest.js), que cuida do mundo de cada sala, e na página, que cuida de um só dela quando não há sala.
//   WssFestCrowd.create({ f, send(id, dados), now(), sky, shots, reload, about() }) -> { people, clock(), join(id), leave(id), act(id, op), say(chave, valor),
//     tell(evento, menos), spend(p), aimless(p), step(), flush(), snapshot() }
//     f: o id da data; sky: até onde vai o céu; shots e reload: jogadas seguidas de uma pessoa, e quantas voltam por segundo
//     to: até onde se anda, do lado direito; about(): o que mais vai para quem chega; say: o valor de agora de uma coisa, para todos; tell: um acontecimento, menos para quem já viu
//     O mundo tem 1600 de largura e 900 de altura, do alto da janela até o chão.
//     act trata { t: 'go', x } (andar até ali), { t: 'aim', x, y, s } (segurando algo, mirando ali; s: o número sorteado) e { t: 'drop' } (largou);
//       do resto, devolve { p, op, x, y, s } já conferido, ou null
//     dados: { full, f, c, p, a, r, bye }; c: segundos do mundo; p: [id, x, indo para, velocidade]; a: [id, x, y, s, segundos] ou [id], que largou; r: acontecimentos
(function (root) {
  const { walk } = typeof module === 'object' && module.exports ? require('../snow-core.js') : root.WssSnowCore;

  const W = 1600, H = 900;
  const SEEDS = 0x7fffffff;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, a, b) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : null);
  const rand = (a, b) => a + Math.random() * (b - a);
  const seed = () => Math.floor(Math.random() * SEEDS);

  function create({ f, send = () => {}, now = Date.now, sky = H, to = W - 24, shots = 8, reload = 5, about = () => ({}) }) {
    const people = new Map(); // id -> { id, x, to, v, aim, shots, shotAt }
    const born = now();
    let moved = new Set(), aimed = new Set(), events = [], facts = {};
    const clock = () => (now() - born) / 1000;

    const wirePerson = (p) => [p.id, Math.round(p.x), Math.round(p.to), Math.round(p.v)];
    const wireAim = (p) => (p.aim ? [p.id, p.aim.x, p.aim.y, p.aim.s, Math.round((now() - p.aim.since) / 100) / 10] : [p.id]);
    const snapshot = () => ({ full: true, f, c: clock(), p: [...people.values()].map(wirePerson), a: [...people.values()].filter((p) => p.aim).map(wireAim), ...about() });
    const say = (key, value) => { facts[key] = value; };
    const tell = (event, except = null) => { if (people.size) events.push([event, except]); };
    function flush() {
      const still = (set) => [...set].map((id) => people.get(id)).filter(Boolean), out = facts, all = events;
      if (moved.size) out.p = still(moved).map(wirePerson);
      if (aimed.size) out.a = still(aimed).map(wireAim);
      moved = new Set(); aimed = new Set(); events = []; facts = {};
      const quiet = !Object.keys(out).length;
      for (const id of people.keys()) {
        const r = all.filter(([, except]) => except !== id).map(([event]) => event);
        if (r.length) send(id, { ...out, r }); else if (!quiet) send(id, out);
      }
    }

    function join(id) {
      if (!people.has(id)) { const x = Math.round(rand(140, Math.min(W - 140, to))); people.set(id, { id, x, to: x, v: 0, aim: null, shots, shotAt: now() }); moved.add(id); }
      send(id, snapshot());
    }
    function leave(id) { if (!people.delete(id)) return false; for (const other of people.keys()) send(other, { bye: id }); return true; }
    function aimless(p) { if (p.aim) { p.aim = null; aimed.add(p.id); } }
    // Uma jogada a menos; sem nenhuma, não pode.
    function spend(p) {
      const t = now();
      p.shots = Math.min(shots, p.shots + Math.max(0, t - p.shotAt) * reload / 1000); p.shotAt = t;
      if (p.shots < 1) return false;
      p.shots -= 1;
      return true;
    }
    function act(id, op) {
      const p = people.get(id);
      if (!p || !op || typeof op !== 'object') return null;
      const x = num(op.x, 10, W - 10), y = num(op.y, 10, sky), s = num(op.s, 0, SEEDS);
      if (op.t === 'go') { if (x !== null) { p.to = clamp(x, 24, to); moved.add(id); } return null; }
      if (op.t === 'drop') { aimless(p); return null; }
      if (op.t !== 'aim') return { p, op, x: x === null ? null : Math.round(x), y: y === null ? null : Math.round(y), s: s === null ? null : Math.floor(s) };
      if (x === null || y === null || s === null) return null;
      p.aim = { x: Math.round(x), y: Math.round(y), s: Math.floor(s), since: p.aim?.since ?? now() };
      aimed.add(id);
      return null;
    }
    // Chamado 20 vezes por segundo.
    const step = () => { for (const p of people.values()) walk(p, 0.05); };
    return { people, clock, join, leave, act, say, tell, spend, aimless, step, flush, snapshot };
  }

  // Sorteios que saem iguais em todas as telas: o mesmo número, a mesma sequência.
  function seeded(seed) {
    let a = seed >>> 0;
    const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { next, rand: (from, to) => from + next() * (to - from), pick: (list) => list[Math.floor(next() * list.length)] };
  }

  const api = Object.freeze({ create, seeded, W, H, clamp, num, rand, seed });
  if (typeof module === 'object' && module.exports) module.exports = api; else { root.WssFestCrowd = api; root.WssFestWorlds = {}; }
})(typeof window === 'undefined' ? globalThis : window);

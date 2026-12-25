// Datas festivas, sempre no horário de Brasília (o mesmo para todo mundo na sala): cada uma
// tem uma moldura que só aparece na data (profile-look.js) e um efeito na sala. A sala usa
// a hora do servidor (que acerta pela hora pública), não a do PC de cada um.
(function (root) {
  const ZONE = 'America/Sao_Paulo';
  const DAY = 86400000;

  // Domingo de Páscoa (calendário gregoriano, algoritmo de Meeus/Jones/Butcher).
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31);
    return { m: month, d: ((h + l - 7 * m + 114) % 31) + 1 };
  }
  const dayNumber = (y, m, d) => Math.round(Date.UTC(y, m - 1, d) / DAY);
  const fromEaster = (y, m, d) => { const e = easter(y); return dayNumber(y, e.m, e.d) - dayNumber(y, m, d); };

  // season: o ano da temporada (o Ano Novo vai de 31/12 a 1/1 e conta como o ano que chega).
  const FESTIVALS = [
    { id: 'natal', frame: 'santa', effect: 'snow', on: (y, m, d) => m === 12 && (d === 24 || d === 25) },
    { id: 'ano-novo', frame: 'party', effect: 'sparkles', on: (y, m, d) => (m === 12 && d === 31) || (m === 1 && d === 1), season: (y, m) => (m === 12 ? y + 1 : y) },
    { id: 'carnaval', frame: 'carnival', effect: 'confetti', on: (y, m, d) => { const n = fromEaster(y, m, d); return n >= 47 && n <= 50; } }, // sábado a terça
    { id: 'pascoa', frame: 'bunny', effect: 'eggs', on: (y, m, d) => fromEaster(y, m, d) === 0 },
    { id: 'namorados', frame: 'cupid', effect: 'hearts', on: (y, m, d) => m === 6 && d === 12 },
    { id: 'sao-joao', frame: 'straw', effect: 'flags', on: (y, m, d) => m === 6 && (d === 23 || d === 24) },
    { id: 'halloween', frame: 'witch', effect: 'bats', on: (y, m, d) => m === 10 && d === 31 },
  ];
  const FRAMES = new Set(FESTIVALS.map((f) => f.frame));

  let format = null;
  // Data e hora em Brasília de um instante (ms). Sem Intl com fuso: UTC-3.
  function parts(ms) {
    try {
      format = format || new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
      const o = {};
      for (const p of format.formatToParts(new Date(ms))) o[p.type] = p.value;
      return { y: Number(o.year), m: Number(o.month), d: Number(o.day), h: Number(o.hour) % 24, min: Number(o.minute), s: Number(o.second) };
    } catch {
      const t = new Date(ms - 3 * 3600000);
      return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), min: t.getUTCMinutes(), s: t.getUTCSeconds() };
    }
  }

  function active(ms) {
    const p = parts(ms);
    const festival = FESTIVALS.find((f) => f.on(p.y, p.m, p.d));
    return festival ? { ...festival, key: `${festival.id}-${festival.season ? festival.season(p.y, p.m) : p.y}` } : null;
  }

  // Ano Novo: no dia 31, quanto falta para a meia-noite em Brasília; no dia 1, o ano que chegou.
  function newYear(ms) {
    const p = parts(ms);
    if (p.m === 1 && p.d === 1) return { year: p.y, left: 0 };
    if (!(p.m === 12 && p.d === 31)) return null;
    const wall = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
    const offset = wall - Math.floor(ms / 1000) * 1000; // Brasília - UTC, agora
    return { year: p.y + 1, left: Math.max(0, Date.UTC(p.y + 1, 0, 1) - offset - ms) };
  }

  // A moldura da data na primeira abertura da temporada; fora das datas, a moldura de data
  // festiva volta para a que a pessoa tinha. saved: { key, previous } (do armazenamento).
  // Devolve { frame, saved } quando algo muda, senão null.
  function decide(frame, saved, ms) {
    const festival = active(ms);
    if (festival) {
      if (saved && saved.key === festival.key) return null;
      const next = { key: festival.key, previous: FRAMES.has(frame) ? (saved && saved.previous) || 'none' : frame };
      return { frame: festival.frame, saved: next };
    }
    if (!FRAMES.has(frame)) return null;
    const previous = saved && saved.previous && !FRAMES.has(saved.previous) ? saved.previous : 'none';
    return { frame: previous, saved: saved ? { ...saved, previous } : null };
  }

  // Uma data ligada antes da hora (Configurações › Aparência): vale até desligar. A moldura dela entra
  // uma vez e, ao desligar, volta a de antes, a não ser que a pessoa tenha posto outra no meio.
  // saved: { id, before }, à parte do das datas de verdade.
  function early(id) {
    const festival = FESTIVALS.find((f) => f.id === id);
    return festival ? { ...festival, key: `${id}-antes`, early: true } : null;
  }
  function decideEarly(frame, saved, id) {
    const last = early(saved?.id), next = early(id);
    if (last?.id === next?.id) return null;
    const before = last && frame === last.frame ? saved.before || 'none' : frame;
    return next ? { frame: next.frame, saved: { id, before } } : { frame: before, saved: null };
  }

  // Moldura de data festiva que pode aparecer na lista agora: a da data ou a que está em uso.
  function frameVisible(id, current, ms) {
    if (!FRAMES.has(id)) return true;
    const festival = active(ms);
    return id === current || Boolean(festival && festival.frame === id);
  }

  const api = { ZONE, FESTIVALS, easter, parts, active, newYear, decide, early, decideEarly, frameVisible, isFestiveFrame: (id) => FRAMES.has(id) };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssFestive = api;
})(globalThis);

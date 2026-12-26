// O Ano Novo de uma sala: os personagens na areia, os foguetes de cada um e os fogos da virada, iguais para
// todo mundo. Cada foguete vai com um número sorteado, e dele saem a cor, o tipo e cada faísca: a tela de
// cada um faz a conta (public/js/festive/ano-novo.js) e o estouro sai igual.
//   createBeachWorld({ send(id, dados), now() }) -> { join(id), leave(id), act(id, op), away(s), tick(), snapshot(), state(), people }
//     O mundo tem 1600 de largura e 826 de céu, do alto da janela até o mar.
//     op: { t: 'go', x } andar até ali; { t: 'aim', x, y, s } está segurando um foguete, mirando ali;
//       { t: 'fire', x, y, v, big, s } soltou (v: a força; big: abre em desenho; s: o número sorteado)
//     dados: { full, f, p, a, r, left, bye }; a: [id, x, y, s, segundos segurando] ou [id], que parou;
//       r: [x, y, v, big, s, quem], sem o de quem recebe, que já viu; left: ms até a virada, com a data ligada antes da hora
const { walk } = require('../public/js/snow-core.js');
const { newYear, parts } = require('../desktop/shared/festive.js');

const W = 1600, SKY = 826;
const EARLY = 10000; // ms de contagem com a data ligada antes da hora
const PARTY = 90000; // ms de fogos na virada
const SHOTS = 8, RELOAD = 5; // foguetes seguidos de uma pessoa, e quantos voltam por segundo
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, a, b) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : null);
const rand = (a, b) => a + Math.random() * (b - a);
const seed = () => Math.floor(Math.random() * 0x7fffffff);

function createBeachWorld({ send = () => {}, now = Date.now } = {}) {
  const people = new Map(); // id -> { id, x, to, v, aim, shots, shotAt }
  let earlyAt = now() + EARLY, next = now() + 2500, launched = 0;
  let news = { p: new Set(), a: new Set(), r: [], at: false };

  // ms desde a virada; antes dela, negativo.
  function turned(t = now()) {
    const ny = newYear(t);
    if (!ny) return t - earlyAt;
    if (ny.left > 0) return -ny.left;
    const p = parts(t);
    return ((p.h * 60 + p.min) * 60 + p.s) * 1000 + (t % 1000);
  }

  // ---------- o que vai pela rede ----------
  const wirePerson = (p) => [p.id, Math.round(p.x), Math.round(p.to), Math.round(p.v)];
  const wireAim = (p) => (p.aim ? [p.id, p.aim.x, p.aim.y, p.aim.s, Math.round((now() - p.aim.since) / 100) / 10] : [p.id]);
  const snapshot = () => ({ full: true, f: 'ano-novo', left: earlyAt - now(), p: [...people.values()].map(wirePerson), a: [...people.values()].filter((p) => p.aim).map(wireAim) }); // i18n-ok
  function flush() {
    const out = {}, still = (set) => [...set].map((id) => people.get(id)).filter(Boolean), { r } = news;
    if (news.p.size) out.p = still(news.p).map(wirePerson);
    if (news.a.size) out.a = still(news.a).map(wireAim);
    if (news.at) out.left = earlyAt - now();
    news = { p: new Set(), a: new Set(), r: [], at: false };
    for (const id of people.keys()) {
      const theirs = r.filter((o) => o[5] !== id);
      if (theirs.length) send(id, { ...out, r: theirs }); else if (Object.keys(out).length) send(id, out);
    }
  }

  // ---------- quem está aqui ----------
  function join(id) {
    // Antes da hora, quem chega depois da festa ganha outra contagem, junto com todos.
    if (!newYear(now()) && turned() > PARTY) { earlyAt = now() + EARLY; news.at = true; }
    if (!people.has(id)) { const x = Math.round(rand(140, W - 140)); people.set(id, { id, x, to: x, v: 0, aim: null, shots: SHOTS, shotAt: now() }); news.p.add(id); }
    send(id, snapshot());
  }
  function leave(id) { if (people.delete(id)) for (const other of people.keys()) send(other, { bye: id }); }

  function act(id, op) {
    const p = people.get(id);
    if (!p || !op || typeof op !== 'object') return null;
    const x = num(op.x, 10, W - 10), y = num(op.y, 10, SKY - 46), s = num(op.s, 0, 0x7fffffff);
    if (op.t === 'go') { if (x !== null) { p.to = clamp(x, 24, W - 24); news.p.add(id); } return null; }
    if (x === null || y === null || s === null) return null;
    if (op.t === 'aim') {
      p.aim = { x: Math.round(x), y: Math.round(y), s: Math.floor(s), since: p.aim?.since ?? now() };
      news.a.add(id);
    } else if (op.t === 'fire') {
      if (p.aim) { p.aim = null; news.a.add(id); }
      const t = now(); p.shots = Math.min(SHOTS, p.shots + Math.max(0, t - p.shotAt) * RELOAD / 1000); p.shotAt = t;
      if (p.shots < 1) return null;
      p.shots -= 1; launched += 1;
      news.r.push([Math.round(x), Math.round(y), Math.round((num(op.v, 0.5, 2) ?? 1) * 100) / 100, op.big ? 1 : 0, Math.floor(s), id]);
    }
    return null;
  }

  // ---------- os fogos das balsas ----------
  const barge = (power) => { launched += 1; news.r.push([Math.round(rand(W * 0.08, W * 0.92)), Math.round(rand(SKY * 0.14, SKY * 0.5)), Math.round(power * 100) / 100, 0, seed(), 0]); };
  const party = () => { const t = turned(); return t >= 0 && t < PARTY; };
  // Chamado 20 vezes por segundo.
  function tick() {
    const t = now();
    for (const p of people.values()) walk(p, 0.05);
    if (t >= next || next - t > 20000) { // o relógio do servidor pode ter sido acertado
      const on = party();
      barge(on ? rand(0.9, 1.7) : rand(0.65, 1.1));
      if (on && Math.random() < 0.4) barge(rand(0.7, 1.2));
      next = t + (on ? rand(220, 750) : rand(2600, 6500));
      const left = -turned(t); if (left > 0) next = Math.min(next, t + left); // a festa começa na hora
    }
    flush();
  }
  // Ficou sem ninguém e alguém voltou: antes da hora, a contagem recomeça.
  function away() { earlyAt = now() + EARLY; next = now() + 1500; }
  return { join, leave, act, away, tick, flush, snapshot, people, state: () => ({ launched, turned: turned(), party: party() }) };
}

module.exports = { createBeachWorld, W, SKY };

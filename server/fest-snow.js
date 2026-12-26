// A neve do Natal de uma sala: o chão, as bolas e os bonecos, o elfo e os personagens, iguais para todo
// mundo. A física é a mesma da tela (public/js/snow-core.js); aqui fica a que vale. Quem empurra, segura e
// joga manda o que fez; todos recebem o que mudou.
//   createSnowWorld({ send(id, dados) }) -> { join(id), leave(id), act(id, op) -> resposta, away(s), tick(), snapshot(), state(), people }
//     op: { t: 'go', x } andar até ali; { t: 'plow', p: [x, y, ...], v: [vx, vy] } empurrar a neve por esse
//       caminho; { t: 'grab', x, y, r } pegar (r: o punhado veio de cima de um quadro só dela);
//       { t: 'hold', x, y } mexer com ela na mão; { t: 'drop', x, y, vx, vy } soltar ou jogar
//     dados: { full, h, b, p, e, v, hit }
const Core = require('../public/js/snow-core.js');
const Elf = require('../public/js/snow-elf.js');

const W = 1600, H = 900, CELL = 3.2;
const START = 24; // px de neve num mundo novo
const AIM = 60, MOST = 40; // px: até onde a neve subiria sozinha e a média que chama o elfo
const FALL = 48; // px² de neve por segundo caindo no mundo: do limpo ao elfo, uns 5 minutos
const TALL = 126; // px: nada passa disso (o que cabe na mensagem)
const REFILL = 0.08; // por segundo, quanto do buraco a neve em volta cobre
const PATIENCE = 25; // s que o elfo espera quem está brincando; depois limpa assim mesmo
const STEP = 1 / 40;
const FAR = 260; // px: quanto a posição mandada pode diferir da daqui
const round = (v) => Math.round(v * 10) / 10;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, a, b) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : null);

function createSnowWorld({ send = () => {} } = {}) {
  const people = new Map(); // id -> { id, x, to, v, held, went }
  // Um torrão no ar: aqui ele já conta onde vai cair.
  const core = Core.create({ W, H, cell: CELL, balls: 24, chunk(x, y, m, vx, vy) {
    if (m <= 0) return;
    const drop = Math.max(0, core.top(x) - y), g = Core.GRAVITY * 0.62, t = (vy + Math.sqrt(vy * vy + 2 * g * drop)) / g || 0;
    core.put(core.floor, clamp(x + vx * t * 0.8, 0, W - 1), m, 2);
  } });
  core.floor = core.bed(0, W, H, AIM);
  for (let i = 0; i < core.floor.h.length; i += 1) core.floor.h[i] = START + Math.sin(i * 0.05) * 4 + Math.sin(i * 0.021 + 2) * 5;
  core.floor.avg = core.mean(core.floor);
  const elf = Elf.create();
  let nextId = 1, playedAt = -99, deepAt = null, sent = null, idle = 0, elfSeen = '', elfAt = 0;
  let news = { b: false, p: new Set(), v: [], hit: [] };

  // ---------- o que vai pela rede ----------
  const heights = () => { const { h } = core.floor, out = Buffer.alloc(h.length); for (let i = 0; i < h.length; i += 1) out[i] = clamp(Math.round(h[i] * 2), 0, 255); return out; };
  const wireBall = (b) => [b.id, round(b.x), round(b.y), round(b.r), Math.round(b.turn * 100) / 100, b.on === core.floor ? -1 : b.on ? b.on.id : 0, round(b.leanTo || 0), b.by || 0, Math.round(b.vx), Math.round(b.vy), b.from || 0];
  const wirePerson = (p) => [p.id, round(p.x), round(p.to), Math.round(p.v)];
  const wireElf = () => { const s = elf.state(); return { mode: s.mode, pass: s.pass, passes: s.passes, from: round(s.from), x: round(s.x), dir: s.dir, visits: s.visits }; };
  const snapshot = () => ({ full: true, f: 'natal', h: heights(), b: core.balls.map(wireBall), p: [...people.values()].map(wirePerson), e: wireElf() });
  function flush() {
    const out = {};
    const h = heights();
    if (!sent || !h.equals(sent)) { out.h = h; sent = h; }
    if (news.b) out.b = core.balls.map(wireBall);
    if (news.p.size) out.p = [...news.p].map((id) => people.get(id)).filter(Boolean).map(wirePerson);
    const e = elf.state(), key = `${e.mode}|${e.pass}|${e.dir}`;
    if (key !== elfSeen || (e.mode !== 'home' && core.clock - elfAt > 0.5)) { elfSeen = key; elfAt = core.clock; out.e = wireElf(); }
    if (news.v.length) out.v = news.v;
    if (news.hit.length) out.hit = news.hit;
    news = { b: false, p: new Set(), v: [], hit: [] };
    if (Object.keys(out).length) for (const id of people.keys()) send(id, out);
  }

  // ---------- quem está aqui ----------
  function join(id) {
    if (!people.has(id)) { const x = Math.round(140 + Math.random() * (W - 480)); people.set(id, { id, x, to: x, v: 0, held: null }); news.p.add(id); idle = 0; }
    send(id, snapshot());
  }
  function leave(id) {
    const p = people.get(id);
    if (!p) return;
    release(p);
    people.delete(id);
    for (const other of people.keys()) send(other, { bye: id });
  }
  function release(p) { if (!p.held) return; if (!p.held.b.gone) { p.held.b.vx = 0; p.held.b.vy = 0; p.held.b.by = null; } p.held = null; news.b = true; }

  function act(id, op) {
    const p = people.get(id);
    if (!p || !op || typeof op !== 'object') return null;
    const x = num(op.x, -200, W + 200), y = num(op.y, -1500, H + 40);
    idle = 0;
    if (op.t === 'go') { if (x !== null) { p.to = clamp(x, 24, W - 24); news.p.add(id); } return null; }
    if (op.t === 'plow') {
      if (!Array.isArray(op.p) || op.p.length < 4 || op.p.length > 64 || !op.p.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
      const vx = num(op.v?.[0], -4000, 4000) || 0, vy = num(op.v?.[1], -4000, 4000) || 0;
      let last = null;
      for (let i = 2; i < op.p.length; i += 2) {
        const x0 = clamp(op.p[i - 2], -50, W + 50), y0 = clamp(op.p[i - 1], 0, H + 40), x1 = clamp(op.p[i], -50, W + 50), y1 = clamp(op.p[i + 1], 0, H + 40);
        const n = Math.min(30, Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 6)));
        for (let k = 1; k <= n; k += 1) if (!core.ballAt(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n) && core.plow(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n, (x1 - x0) / n, (y1 - y0) / n, vx, vy)) last = [round(x1), round(y1), Math.round(vx), id];
      }
      if (last) { playedAt = core.clock; news.v.push(last); }
      return null;
    }
    if (op.t === 'grab') {
      if (x === null || y === null || p.held) return null;
      const r = num(op.r, 8, 24);
      p.held = core.grab(x, y, id) || (r ? core.hold(core.add(core.newBall(x, y, r)), x, y, id) : null);
      if (!p.held) return null;
      p.held.b.id ||= nextId++;
      playedAt = core.clock; news.b = true;
      return p.held.b.id;
    }
    if (!p.held || x === null || y === null) return null;
    p.held.x = x; p.held.y = y;
    if (op.t === 'drop') {
      const { b } = p.held;
      if (Math.hypot(x + p.held.dx - b.x, y + p.held.dy - b.y) < FAR) { b.x = x + p.held.dx; b.y = Math.min(y + p.held.dy, H - b.r * 0.8); }
      const vx = num(op.vx, -1900, 1900) || 0, vy = num(op.vy, -1900, 1900) || 0;
      core.drop(p.held); b.vx = vx; b.vy = vy; b.thrown = Core.thrown(b);
      p.held = null; news.b = true;
    }
    return null;
  }

  // Uma bola jogada (só solta, por cima de alguém, passa) acertou alguém? O caminho deste passo contra a cabeça e o corpo.
  function struck(b, x0, y0) {
    if (b.by || b.on || !b.thrown) return false;
    const near = (x, y, r) => {
      const dx = b.x - x0, dy = b.y - y0, len = dx * dx + dy * dy || 1, t = clamp(((x - x0) * dx + (y - y0) * dy) / len, 0, 1);
      return Math.hypot(x0 + dx * t - x, y0 + dy * t - y) < r + b.r * 0.8;
    };
    for (const p of people.values()) {
      if (p.id === b.from && core.clock - b.threw < 0.5) continue;
      const feet = core.top(p.x), face = near(p.x, feet - Core.HEAD.y, Core.HEAD.r);
      if (!face && !near(p.x, feet - Core.HEAD.body, 15)) continue;
      news.hit.push({ id: p.id, by: b.from || 0, at: face ? 'face' : 'body', dir: Math.sign(b.vx) || 1, r: round(b.r), ball: b.id });
      core.burst(b); news.b = true;
      return true;
    }
    const at = elf.state();
    if (!near(at.x, core.top(at.x) - 40, 17)) return false;
    news.hit.push({ id: 'elf', by: b.from || 0, at: 'face', dir: Math.sign(b.vx) || 1, r: round(b.r), ball: b.id });
    core.burst(b); news.b = true;
    return true;
  }

  // O buraco de onde tiraram neve enche aos poucos com a que está sobrando em volta, para sempre ter de onde
  // pegar. A neve só muda de lugar: criada do nada, o chão subia sem parar com gente brincando.
  function drift(dt) {
    const { h, avg } = core.floor, low = avg * 0.7, k = Math.min(1, dt * REFILL);
    let need = 0, spare = 0;
    for (const v of h) if (v < low) need += (low - v) * k; else if (v > avg) spare += v - avg;
    if (!need || !spare) return;
    const give = Math.min(1, need / spare), get = (give * spare) / need;
    for (let i = 0; i < h.length; i += 1) if (h[i] < low) h[i] += (low - h[i]) * k * get; else if (h[i] > avg) h[i] -= (h[i] - avg) * give;
  }
  // A neve que caiu enquanto não tinha ninguém olhando.
  function away(seconds) {
    const { floor } = core, more = Math.min(MOST - 4 - floor.avg, (seconds * FALL * 3.5) / W);
    if (more > 0) { for (let i = 0; i < floor.h.length; i += 1) floor.h[i] += more; floor.avg += more; }
  }

  function step(dt) {
    core.clock += dt;
    const { floor } = core;
    if (floor.avg < AIM) core.put(floor, Math.random() * W, FALL * dt * (1 + 5 * (1 - floor.avg / AIM)), 4);
    drift(dt);
    for (const p of people.values()) Core.walk(p, dt);
    core.rest(floor);
    for (let i = 0; i < floor.h.length; i += 1) if (floor.h[i] > TALL) floor.h[i] = TALL;
    for (const p of people.values()) if (p.held) { if (p.held.b.gone) { p.held = null; continue; } playedAt = core.clock; core.carry(p.held, dt); news.b = true; }
    for (const b of core.order()) {
      if (b.by || b.gone) continue;
      const free = !b.on, x0 = b.x, y0 = b.y;
      core.moveBall(b, dt);
      if (free) { news.b = true; if (!b.gone) struck(b, x0, y0); }
    }
    // Espera um pouco quem está brincando, mas não para sempre. Passou do limite uma vez, ele vem: mexendo na
    // neve, a média oscila em volta dele.
    if (floor.avg > MOST) deepAt ??= core.clock; else if (floor.avg < MOST - 6) deepAt = null;
    elf.step(dt, { W, H, right: W, avg: deepAt === null ? floor.avg : Math.max(floor.avg, MOST + 0.1), max: MOST, high: floor.h.reduce((a, v) => Math.max(a, v), 0), busy: core.clock - playedAt < 8 && core.clock - deepAt < PATIENCE, top: core.top, clear: core.clear, powder() {} });
  }
  const moving = () => elf.state().mode !== 'home' || core.balls.some((b) => b.by || !b.on) || [...people.values()].some((p) => p.v || Math.abs(p.to - p.x) > 3);

  // Chamado 20 vezes por segundo: com gente mexendo, anda junto; parado, só a neve caindo, uma vez por segundo.
  let beat = 0;
  function tick() {
    beat += 1;
    if (moving()) idle = 0; else idle += 1;
    if (idle < 40) { step(STEP); step(STEP); if (news.b || news.hit.length || beat % 2 === 0) flush(); return; }
    if (beat % 20) return;
    step(1);
    if (beat % 200 === 0) flush();
  }
  return { join, leave, act, away, step, tick, flush, snapshot, core, people, state: () => ({ avg: core.floor.avg, elf: elf.state(), balls: core.balls.length }) };
}

module.exports = { createSnowWorld, W, H };

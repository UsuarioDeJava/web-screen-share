// O São João de uma sala: a fogueira cresce com a lenha que cada pessoa joga, e no auge o arraial inteiro pula; os
// balões sobem no mesmo caminho para todos, e quem pega um leva na mão até soltar; de vez em quando passa a cobra.
//   create({ send(id, dados), now() }) -> { join(id), leave(id), act(id, op), tick(), snapshot(), state(), people }
//     As pessoas, a mira (o balão na mão) e o que vai pela rede são de crowd.js.
//     op: { t: 'corn', x, y, s } estourou pipoca ali; { t: 'log', s } jogou lenha; { t: 'grab', b } pegou o balão b;
//       { t: 'toss', x, y, vx, vy } soltou, com essa força; { t: 'boo' } espantou a cobra
//     dados: r: ['corn', x, y, s, quem], ['log', quem, s], ['up', ...balão], ['grab', id, quem], ['toss', ...balão], ['snake', x, lado, segundos do mundo], ['peak', s]
//       balão: [id, x, y, vx, vy, s, segundos do mundo]; b: os balões, com quem segura no fim; n: a cobra [x, lado, segundos] ou null; h: a fogueira, de 0 a 1; peak: segundos do auge
(function (root) {
  const node = typeof module === 'object' && module.exports, Crowd = node ? require('./crowd.js') : root.WssFestCrowd;
  const { W, H, num, rand, seed, clamp } = Crowd;

  const PEAK = 13; // s de auge
  const COOL = 0.014; // quanto a fogueira baixa por segundo
  const CRAWL = 122, EDGE = 110; // a cobra: px por segundo, e o quanto ela começa fora da tela
  const SLOW = 0.8, RISE = 24; // o balão: o empurrão acaba aos poucos, e ele sempre sobe
  const MANY = 6;
  const STAND = 1250; // dali para a direita, o sanfoneiro e a fogueira

  // Onde está um balão solto: o empurrão de quem soltou, a subida e o vento.
  function where(b, t) {
    const a = Math.max(0, t - b.at), k = (1 - Math.exp(-SLOW * a)) / SLOW, p = (b.s % 628) / 100, wind = (q) => 24 * Math.sin(q * 0.5 + p);
    return { x: clamp(b.x + b.vx * k + wind(t) - wind(b.at), 34, W - 34), y: b.y - RISE * a + (b.vy + RISE) * k };
  }
  const crawl = (snake, t) => snake.x + snake.d * CRAWL * (snake.fast || 1) * (t - snake.at);

  function create({ send = () => {}, now = Date.now } = {}) {
    const balloons = new Map(); // id -> { id, x, y, vx, vy, s, at, by, since }
    let last = 0, before = 0, nextUp = 4, nextSnake = 16, snake = null, heat = 0.25, shown = 0.25, peakAt = null, logs = 0;
    const cents = (v) => Math.round(v * 100) / 100, wire = (b) => [b.id, Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy), b.s, cents(b.at)];
    const peaking = () => peakAt !== null && crowd.clock() - peakAt < PEAK;
    const wireSnake = () => (snake ? [Math.round(snake.x), snake.d, cents(snake.at), snake.fast] : null);
    const crowd = Crowd.create({ f: 'sao-joao', send, now, to: STAND, shots: 8, reload: 5, about: () => ({ b: [...balloons.values()].map((b) => [...wire(b), b.by]), n: wireSnake(), h: shown, ...(peaking() ? { peak: cents(crowd.clock() - peakAt) } : {}) }) });

    function up(y = H - 60, x = rand(90, W - 200)) { if (balloons.size >= MANY) return; last += 1; const b = { id: last, x: Math.round(x), y: Math.round(y), vx: 0, vy: -26, s: seed(), at: cents(crowd.clock()), by: null }; balloons.set(b.id, b); crowd.tell(['up', ...wire(b)]); }
    up(520, 330); up(300, 980); up(660, 1240);
    // Solta o balão, de onde ele está na mão ou de um ponto.
    function toss(b, x, y, vx = 0, vy = 0) { Object.assign(b, { x, y, vx, vy, by: null, at: cents(crowd.clock()) }); crowd.tell(['toss', ...wire(b)]); }
    const inHand = (id) => [...balloons.values()].find((b) => b.by === id);
    function letGo(p) { const b = inHand(p.id); if (b) toss(b, p.aim?.x ?? b.x, p.aim?.y ?? b.y); crowd.aimless(p); }

    function act(id, sent) {
      const did = crowd.act(id, sent); if (!did) return null;
      const { p, op, x, y, s } = did, t = crowd.clock();
      if (op.t === 'corn') { if (x !== null && y !== null && s !== null && crowd.spend(p)) crowd.tell(['corn', x, y, s, id], id); }
      else if (op.t === 'log') {
        if (s === null || !crowd.spend(p)) return null;
        logs += 1; crowd.tell(['log', id, s]); if (peaking()) return null;
        heat = Math.min(1, heat + 0.11 / (1 + 0.2 * (crowd.people.size - 1)));
        if (heat >= 1) { heat = 0.3; peakAt = t; crowd.tell(['peak', seed()]); for (let i = 0; i < 3; i += 1) up(); }
      } else if (op.t === 'grab') {
        const b = balloons.get(op.b); if (!b || b.by || inHand(id)) return null;
        const q = where(b, t); Object.assign(b, { x: q.x, y: q.y, by: id, since: t }); crowd.tell(['grab', b.id, id]);
      } else if (op.t === 'toss') {
        const b = inHand(id), vx = num(op.vx, -900, 900), vy = num(op.vy, -900, 900); if (!b || x === null || y === null || vx === null || vy === null) return null;
        crowd.aimless(p); toss(b, x, y, vx, vy);
      } else if (op.t === 'boo' && snake && !snake.fast) { // "É mentira!": ela volta, correndo
        snake = { x: crawl(snake, t), d: -snake.d, at: t, fast: 2.6 }; crowd.tell(['snake', ...wireSnake()]);
      }
      return null;
    }
    function tick() {
      crowd.step();
      const t = crowd.clock(), dt = clamp(t - before, 0, 1); before = t;
      for (const [id, b] of balloons) { if (b.by) { const p = crowd.people.get(b.by); if (!p) toss(b, b.x, b.y); else if (t - b.since > 25) letGo(p); else if (p.aim) { b.x = p.aim.x; b.y = p.aim.y; } } else if (where(b, t).y < -80) balloons.delete(id); }
      if (t >= nextUp) { up(); nextUp = t + rand(7, 13); }
      if (!snake && t >= nextSnake) { const d = Math.random() < 0.5 ? 1 : -1; snake = { x: d > 0 ? -EDGE : W + EDGE, d, at: cents(t), fast: 0 }; crowd.tell(['snake', ...wireSnake()]); }
      if (snake) { const x = crawl(snake, t); if (snake.d > 0 ? x > W + EDGE + 40 : x < -EDGE - 40) { snake = null; nextSnake = t + rand(24, 42); } }
      heat = Math.max(0, heat - COOL * dt);
      const lit = peaking() ? 1 : Math.round(heat * 50) / 50; if (lit !== shown) { shown = lit; crowd.say('h', lit); }
      crowd.flush();
    }
    function leave(id) { const b = inHand(id); crowd.leave(id); if (b) toss(b, b.x, b.y); }
    return { join: crowd.join, leave, act, tick, snapshot: crowd.snapshot, people: crowd.people, state: () => ({ balloons: [...balloons.values()].map((b) => ({ id: b.id, by: b.by, ...(b.by ? { x: b.x, y: b.y } : where(b, crowd.clock())) })), snake: snake && crawl(snake, crowd.clock()), heat, peak: peaking(), logs }) };
  }

  const api = Object.freeze({ create, where, crawl, PEAK, STAND });
  if (node) module.exports = api; else root.WssFestWorlds['sao-joao'] = api;
})(typeof window === 'undefined' ? globalThis : window);

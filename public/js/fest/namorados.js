// O Dia dos Namorados de uma sala: balões de coração sobem da cidade, cada pessoa atira neles com o arco dela, e
// cada um que estoura junta mais os dois gatos do telhado, até o beijo. O caminho dos balões, das flechas e do
// Cupido é uma conta só (where, flight, cupid), igual aqui e em todas as telas: o servidor diz na hora do tiro o
// que a flecha vai acertar, e quando.
//   create({ send(id, dados), now() }) -> { join(id), leave(id), act(id, op), tick(), snapshot(), state(), people }
//     As pessoas, a mira (o arco puxado) e o que vai pela rede são de crowd.js.
//     op: { t: 'fire', x, y, s, c } atirou ali (c: quem atira é o Cupido); { t: 'love', to } mandou um coração para alguém
//     dados: r: ['up', id, x, s, segundos do mundo] um balão, ['fire', quem, x, y, vx, vy, [[balão, segundos]], segundos do mundo] (quem 0: o Cupido), ['love', quem, para quem]
//       b: os balões [id, x, s, segundos do mundo]; l: os gatos [carinho, perto, segundos de beijo ou -1]
(function (root) {
  const node = typeof module === 'object' && module.exports, Crowd = node ? require('./crowd.js') : root.WssFestCrowd;
  const { W, H, rand, seed, clamp, seeded } = Crowd;

  const FALL = 300; // a flecha cai
  const HIT = 27; // o quanto ela pega em volta
  const GIFT = 1.15; // s do coração voando do balão até os gatos
  const KISS = 15; // s de beijo
  const BOW = 66; // a altura do arco, acima do chão
  const MANY = 14; // balões no céu

  // Onde o balão está num instante do mundo.
  function where(b, t) { const R = b.path ||= (({ rand }) => ({ v: rand(32, 54), swing: rand(10, 24), beat: rand(0.6, 1.1), p: rand(0, 6.28) }))(seeded(b.s)), a = t - b.at; return { x: b.x + Math.sin(a * R.beat + R.p) * R.swing, y: H - 40 - a * R.v }; }
  // Onde a flecha está, tantos segundos depois de sair.
  const flight = (a, t) => ({ x: a.x + a.vx * t, y: a.y + a.vy * t + 0.5 * FALL * t * t });
  const cupid = (t) => ({ x: W / 2 + Math.sin(t * 0.21 + 2.2) * 600, y: H * 0.27 + Math.sin(t * 0.53) * 62 });
  // Os gatos chegando perto. Devolve 'kiss' quando se beijam e 'end' quando acaba.
  function bond(c, dt) {
    if (c.kiss >= 0) { c.kiss += dt; if (c.kiss > KISS) { c.kiss = -1; c.love = 0; return 'end'; } } else c.love = Math.min(1, c.love + dt * 0.0035);
    c.near += clamp((c.kiss >= 0 ? 1 : c.love) - c.near, -dt * 0.17, dt * 0.17);
    if (c.kiss < 0 && c.near > 0.995) { c.kiss = 0; return 'kiss'; }
    return null;
  }

  function create({ send = () => {}, now = Date.now } = {}) {
    const balloons = new Map(), cats = { love: 0, near: 0, kiss: -1 }, gifts = []; // gifts: quando cada coração chega aos gatos
    let last = 0, before = 0, nextUp = 0.6, nextShot = 9, nextSay = 5, kisses = 0, popped = 0;
    const wireCats = () => [Math.round(cats.love * 1000) / 1000, Math.round(cats.near * 1000) / 1000, Math.round(cats.kiss * 100) / 100];
    const wire = (b) => [b.id, b.x, b.s, Math.round(b.at * 100) / 100];
    const crowd = Crowd.create({ f: 'namorados', send, now, shots: 5, reload: 2.5, about: () => ({ b: [...balloons.values()].filter((b) => !(b.gone <= crowd.clock())).map(wire), l: wireCats() }) }); // i18n-ok

    function up(at = crowd.clock()) {
      if (balloons.size >= MANY) return;
      last += 1; const b = { id: last, x: Math.round(rand(60, W - 60)), s: seed(), at: Math.round(at * 100) / 100, gone: Infinity }; balloons.set(b.id, b);
      if (crowd.people.size) crowd.tell(['up', ...wire(b)]);
    }
    for (let i = 0; i < 6; i += 1) up(-3 - i * 2.4); // quem chega já encontra balões no céu

    // Atira de (x, y) para o ponto, já contando a queda; perto de um balão, a mira é ele.
    function shoot(by, from, x, y) {
      const t = crowd.clock(), alive = [...balloons.values()].filter((b) => b.gone > t);
      const near = alive.map((b) => { const p = where(b, t); return { b, d: Math.hypot(p.x - x, p.y - y) }; }).sort((p, q) => p.d - q.d)[0];
      const dur = clamp(Math.hypot(x - from.x, y - from.y) / 900, 0.16, 1), to = near?.d < 48 ? where(near.b, t + dur) : { x, y };
      const a = { x: Math.round(from.x), y: Math.round(from.y) }; a.vx = Math.round((to.x - a.x) / dur); a.vy = Math.round((to.y - a.y) / dur - 0.5 * FALL * dur);
      const hits = []; // um balão que já é de outra flecha não conta
      for (let s = 0.06; s < 4 && hits.length < 4; s += 0.02) {
        const p = flight(a, s); if (p.y > H || p.x < -40 || p.x > W + 40) break;
        for (const b of alive) { if (b.gone < Infinity) continue; const q = where(b, t + s); if (q.y > -30 && q.y < H * 0.86 && Math.hypot(q.x - p.x, q.y - p.y) < HIT) { b.gone = t + s; hits.push([b.id, Math.round(s * 100) / 100]); gifts.push(t + s + GIFT); popped += 1; } }
      }
      crowd.tell(['fire', by, a.x, a.y, a.vx, a.vy, hits, Math.round(t * 100) / 100]);
    }
    function act(id, sent) {
      const did = crowd.act(id, sent); if (!did) return null;
      const { p, op, x, y } = did;
      if (op.t === 'fire') { if (x === null || y === null) return null; crowd.aimless(p); if (crowd.spend(p)) { if (op.c) shoot(0, cupid(crowd.clock()), x, y); else shoot(id, { x: p.x, y: H - BOW }, x, y); } } else if (op.t === 'love' && typeof op.to === 'string' && op.to !== id && crowd.people.has(op.to) && crowd.spend(p)) crowd.tell(['love', id, op.to]);
      return null;
    }
    function tick() {
      crowd.step();
      const t = crowd.clock(), dt = clamp(t - before, 0, 1); before = t;
      for (const [id, b] of balloons) if (b.gone < t - 1 || where(b, t).y < -70) balloons.delete(id);
      if (t >= nextUp) { up(); nextUp = t + rand(1.3, 3); }
      // O Cupido também acerta um, de vez em quando.
      if (t >= nextShot) { nextShot = t + rand(10, 18); const b = [...balloons.values()].filter((q) => q.gone > t).map((q) => where(q, t)).filter((q) => q.y > 90 && q.y < H * 0.62); if (b.length) { const q = b[Math.floor(Math.random() * b.length)]; shoot(0, cupid(t), q.x, q.y); } }
      let news = t >= nextSay;
      while (gifts.length && Math.min(...gifts) <= t) { gifts.splice(gifts.indexOf(Math.min(...gifts)), 1); if (cats.kiss < 0) { cats.love = Math.min(1, cats.love + 0.16 / (1 + 0.25 * (crowd.people.size - 1))); news = true; } }
      const turn = bond(cats, dt); if (turn) news = true;
      if (turn === 'kiss') { kisses += 1; for (let i = 0; i < 6; i += 1) up(); }
      if (news) { nextSay = t + 5; crowd.say('l', wireCats()); }
      crowd.flush();
    }
    return { join: crowd.join, leave: crowd.leave, act, tick, snapshot: crowd.snapshot, people: crowd.people, state: () => ({ ...cats, balloons: [...balloons.values()].filter((b) => b.gone > crowd.clock()).map((b) => ({ id: b.id, ...where(b, crowd.clock()) })), kisses, popped }) };
  }

  const api = Object.freeze({ create, where, flight, cupid, bond, GIFT, KISS, BOW });
  if (node) module.exports = api; else root.WssFestWorlds.namorados = api; // i18n-ok
})(typeof window === 'undefined' ? globalThis : window);

// O Halloween de uma sala: no escuro, cada pessoa tem uma lanterna, e todos veem o facho de cada uma. Os fantasmas são
// os mesmos para todos e fogem de qualquer luz; clicar num deles estoura ele em doces, que a abóbora engole. Bem
// alimentada pela sala inteira, ela chama todos para o baile.
//   create({ send(id, dados), now() }) -> { join(id), leave(id), act(id, op), tick(), snapshot(), state(), people }
//     As pessoas e o que vai pela rede são de crowd.js.
//     op: { t: 'light', x, y } a lanterna aponta ali; { t: 'boo', g } pegou o fantasma g; { t: 'jack', s } cutucou a abóbora;
//       { t: 'spider', k, d } empurrou a aranha k para o lado d; { t: 'puff', x, y, s } clicou no escuro
//     dados: g: os fantasmas que mudaram [id, x, y, v, segundos de susto, segundos sumido, tamanho, fase]; l: as lanternas que mudaram [quem, x, y];
//       r: ['boo', id, x, y, s, quem], ['jack', s, quem], ['spider', k, d], ['puff', x, y, s, quem], ['ball', segundos]; h: o quanto a abóbora já comeu, de 0 a 1; d: segundos de baile que faltam
(function (root) {
  const node = typeof module === 'object' && module.exports, Crowd = node ? require('./crowd.js') : root.WssFestCrowd;
  const { W, H, num, rand, seed, clamp } = Crowd;

  const BALL = 11; // s de baile
  const SWEETS = 6; // doces de um fantasma
  const EATEN = 2.7; // s até a abóbora engolir os doces
  const REACH = 195; // até onde uma lanterna ilumina
  const TIRED = 14; // s com o mouse parado, e a lanterna não assusta mais
  const STAND = 1330; // dali para a direita, as abóboras
  const feast = (people) => 14 + 6 * Math.min(5, Math.max(0, people - 1));

  const lit = (light, x, y) => clamp(1.15 - Math.hypot(x - light.x, y - light.y) / REACH, 0, 1);
  // O passeio de um fantasma, igual aqui e nas telas; assustado, ele corre e sobe só pelo tempo do susto, de quanto em quanto for a conta.
  function drift(q, dt, t) {
    if (q.gone > 0) { q.gone = Math.max(0, q.gone - dt); return; }
    const run = Math.min(q.scare, dt); q.scare = Math.max(0, q.scare - dt);
    q.x += q.v * (dt + 10 * run); q.y = clamp(q.y + Math.sin(t * 1.3 + q.p) * 13 * dt - 34 * run, 300, 830);
    if (q.x < -70) q.x = W + 60; else if (q.x > W + 70) q.x = -60;
  }

  function create({ send = () => {}, now = Date.now } = {}) {
    const lights = new Map(), ghosts = new Map(), meals = []; // meals: quando cada punhado de doces chega
    let last = 0, before = 0, nextAll = 0, fed = 0, shown = 0, ballEnd = -1, caught = 0, lamps = new Set(), moved = new Set();
    const tenth = (v) => Math.round(v * 10) / 10, cent = (v) => Math.round(v * 100) / 100, wire = (q) => [q.id, Math.round(q.x), Math.round(q.y), tenth(q.v), cent(q.scare), tenth(q.gone), q.size, q.p];
    const wireLight = ([id, l]) => [id, l.x, l.y], ball = () => crowd.clock() < ballEnd;
    const crowd = Crowd.create({ f: 'halloween', send, now, to: STAND, shots: 7, reload: 5, about: () => ({ g: [...ghosts.values()].map(wire), l: [...lights].map(wireLight), h: shown, ...(ball() ? { d: tenth(ballEnd - crowd.clock()) } : {}) }) });

    function place(q) { return Object.assign(q, { x: Math.round(rand(80, W - 240)), y: Math.round(rand(520, 800)), v: tenth(rand(12, 26) * (Math.random() < 0.5 ? -1 : 1)), scare: 0, gone: 0, seen: 0, size: Math.round(rand(85, 120)) / 100, p: tenth(rand(0, 6.2)) }); }
    function haunt() { while (ghosts.size < 5 + Math.min(3, crowd.people.size - 1)) { last += 1; ghosts.set(last, place({ id: last })); moved.add(last); } }
    for (let i = 0; i < 5; i += 1) { last += 1; ghosts.set(last, place({ id: last })); }

    function act(id, sent) {
      const did = crowd.act(id, sent); if (!did) return null;
      const { p, op, x, y, s } = did, t = crowd.clock();
      if (op.t === 'light') { if (x !== null && y !== null) { lights.set(id, { x, y, at: t }); lamps.add(id); } return null; }
      if (op.t === 'boo') {
        const q = ghosts.get(op.g); if (!q || q.gone > 0 || !crowd.spend(p)) return null;
        crowd.tell(['boo', q.id, Math.round(q.x), Math.round(q.y), seed(), id]); q.gone = tenth(ball() ? rand(0.8, 1.6) : rand(4, 8)); moved.add(q.id); caught += 1; if (!ball()) meals.push(t + EATEN);
      } else if (op.t === 'jack') { if (s !== null && crowd.spend(p)) crowd.tell(['jack', s, id]); }
      else if (op.t === 'spider') { const k = num(op.k, 0, 1); if (k !== null && crowd.spend(p)) crowd.tell(['spider', Math.round(k), op.d > 0 ? 1 : -1]); }
      else if (op.t === 'puff' && x !== null && y !== null && s !== null && crowd.spend(p)) crowd.tell(['puff', x, y, s, id], id);
      return null;
    }
    function tick() {
      crowd.step(); haunt();
      const t = crowd.clock(), dt = clamp(t - before, 0, 1), party = ball(); before = t;
      for (const q of ghosts.values()) {
        const was = q.gone; drift(q, dt, t);
        if (was > 0) { if (!q.gone) { place(q); moved.add(q.id); } continue; }
        if (party) { q.seen = 0; q.scare = 0; continue; }
        // Um tempo na luz de alguém, e ele foge dela.
        let bright = null, best = 0.35; for (const l of lights.values()) { const k = t - l.at < TIRED ? lit(l, q.x, q.y) : 0; if (k > best) { best = k; bright = l; } }
        q.seen = bright ? q.seen + dt : Math.max(0, q.seen - dt * 0.6);
        if (bright && q.seen > 1.15 && q.scare <= 0) { q.scare = 1.5; q.seen = 0; q.v = tenth((Math.sign(q.x - bright.x) || 1) * rand(16, 26)); moved.add(q.id); }
      }
      while (meals.length && meals[0] <= t) {
        meals.shift(); if (party) continue; fed += SWEETS;
        if (fed >= feast(crowd.people.size)) { fed = 0; meals.length = 0; ballEnd = t + BALL; crowd.tell(['ball', BALL]); for (const q of ghosts.values()) if (q.gone > 0) { place(q); moved.add(q.id); } }
      }
      const hunger = ball() ? 1 : Math.round((fed / feast(crowd.people.size)) * 100) / 100; if (hunger !== shown) { shown = hunger; crowd.say('h', hunger); }
      if (t >= nextAll) { nextAll = t + 0.7; for (const id of ghosts.keys()) moved.add(id); }
      if (moved.size) { crowd.say('g', [...moved].map((id) => wire(ghosts.get(id)))); moved = new Set(); }
      if (lamps.size) { crowd.say('l', [...lamps].filter((id) => lights.has(id)).map((id) => wireLight([id, lights.get(id)]))); lamps = new Set(); }
      crowd.flush();
    }
    function leave(id) { crowd.leave(id); lights.delete(id); }
    return { join: crowd.join, leave, act, tick, snapshot: crowd.snapshot, people: crowd.people, state: () => ({ ghosts: [...ghosts.values()].map((q) => ({ id: q.id, x: q.x, y: q.y, v: q.v, scare: q.scare, gone: q.gone })), fed, caught, ball: ball(), lights: lights.size }) };
  }

  const api = Object.freeze({ create, drift, lit, feast, BALL, REACH, SWEETS, STAND });
  if (node) module.exports = api; else root.WssFestWorlds.halloween = api;
})(typeof window === 'undefined' ? globalThis : window);

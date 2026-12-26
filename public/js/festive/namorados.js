// Dia dos Namorados: dois gatos num telhado, em frente à lua. Balões de coração sobem da cidade, e cada um que
// estoura manda um coração para os gatos, que chegam mais perto; juntos, encostam as cabeças e os rabos viram
// um coração.
// Os balões, as flechas e os gatos são do mundo da sala (js/fest/namorados.js), os mesmos para todos: cada pessoa
// tem um personagem de cupido no terraço, com arco, asas e antenas de coração. Clicar atira ali; segurar puxa a
// corda e mostra o caminho; clicar em alguém manda um coração. Fora da sala, quem atira é o Cupido.
WssFestiveScenes.define('namorados', (S) => { // i18n-ok: o id da data
  const { rand, pick, clamp, lerp, dot, glow, line, shape, heart, layer, seeded, TAU } = S;
  const { where, flight, cupid: roam, bond, KISS, GIFT, BOW } = window.WssFestWorlds.namorados;
  const REDS = ['#ff4d6d', '#ff7aa2', '#e8315b', '#ff9ebb', '#c9184a'], INK = '#160a1f';
  const balloons = new Map(), pair = { love: 0, near: 0, kiss: -1 }; // os gatos: carinho, o quanto estão perto e os segundos de beijo
  let town = null, windows = [], stars = [], arrows = [], hearts = [], petals = [], pots = [], bow = null, kisses = 0, popped = 0;
  const cats = [{ side: -1, x: null, walk: 0, turn: 0, collar: '#ff7aa2' }, { side: 1, x: null, walk: 0, turn: 0, collar: '#6fc3ff' }];
  const cupid = { x: 0, y: 0, dir: 1, shot: -9, aim: 0 };
  const newSeed = () => Math.floor(Math.random() * 0x7fffffff);

  const wide = () => S.R - S.L, mid = () => (S.L + S.R) / 2, ridge = () => S.B - 118 * S.Z, moon = () => ({ x: mid(), y: S.B - 188 * S.Z, r: 98 * S.Z }); // a lua não chega no texto do meio da sala
  const feet = () => S.B - 5 * S.Z, scale = () => wide() / 1600, U = () => clamp(scale(), 0.6, 1.3), X = (x) => S.L + x * scale(), Y = (y) => (y / 900) * feet();
  const named = (id) => { const p = S.room?.people.state().find((o) => o.id === id); return p?.name ? p : null; };
  // Com o mesmo sorteio em todas as telas: os mesmos telhados.
  function resize() {
    const { next: chance, rand, pick } = seeded(126);
    const Z = S.Z, h = 420 * Z, w = S.W, y0 = S.B - h, m = moon(), my = m.y - y0; windows = [];
    town = layer(w, h, (g) => {
      const air = g.createLinearGradient(0, 0, 0, h); air.addColorStop(0, 'rgb(190 40 100 / 0)'); air.addColorStop(1, 'rgb(214 60 120 / 0.36)'); g.fillStyle = air; g.fillRect(0, 0, w, h);
      glow(g, m.x, my, m.r * 2.1, '#ff9ab5', 0.6);
      const face = g.createRadialGradient(m.x - m.r * 0.3, my - m.r * 0.35, m.r * 0.1, m.x, my, m.r); face.addColorStop(0, '#fff6ee'); face.addColorStop(0.7, '#ffdcd6'); face.addColorStop(1, '#f7b3bd'); dot(g, m.x, my, m.r, face);
      for (const [a, b, r] of [[-0.42, -0.3, 0.17], [0.3, -0.46, 0.11], [0.46, 0.06, 0.2], [-0.12, 0.1, 0.09], [-0.55, 0.18, 0.1], [0.06, -0.62, 0.07]]) { dot(g, m.x + a * m.r, my + b * m.r, r * m.r, 'rgb(226 130 150 / 0.32)'); dot(g, m.x + a * m.r + r * m.r * 0.14, my + b * m.r + r * m.r * 0.14, r * m.r * 0.86, 'rgb(255 222 214 / 0.6)'); }
      // Os telhados de trás e os da frente.
      const roofs = (tone, low, high, lit) => { for (let x = -30; x < w; ) { const bw = rand(74, 150) * Z, tall = rand(low, high) * Z * (Math.abs(x + 56 * Z - mid()) < 190 * Z ? 0.62 : 1), y = h - tall, kind = chance(); g.fillStyle = tone; g.beginPath(); g.moveTo(x, h); g.lineTo(x, y); if (kind < 0.55) { g.lineTo(x + bw / 2, y - rand(20, 42) * Z); g.lineTo(x + bw, y); } else { g.lineTo(x + bw * 0.16, y - 17 * Z); g.lineTo(x + bw * 0.84, y - 17 * Z); g.lineTo(x + bw, y); } g.lineTo(x + bw, h); g.fill();
        if (chance() < 0.6) { const c = x + bw * pick([0.24, 0.72]); g.fillRect(c - 5 * Z, y - 36 * Z, 10 * Z, 34 * Z); g.fillRect(c - 7 * Z, y - 38 * Z, 14 * Z, 4 * Z); }
        if (chance() < 0.35) { const c = x + bw * 0.5; g.strokeStyle = tone; g.lineWidth = 1.6 * Z; line(g, [[c, y - 20 * Z], [c, y - 62 * Z]]); for (const k of [0, 1, 2]) line(g, [[c - (13 - k * 3) * Z, y - (46 + k * 6) * Z], [c + (13 - k * 3) * Z, y - (46 + k * 6) * Z]]); }
        for (let i = 0; i < lit; i += 1) if (chance() < 0.7) windows.push({ x: x + bw * rand(0.2, 0.8), y: S.B - tall * rand(0.35, 0.8), w: rand(5, 8) * Z, p: rand(0, 40), c: pick(['#ffc46b', '#ffd98a', '#ff9e7a']) }); x += bw * 0.96; } };
      roofs('#4a1c46', 84, 138, 1); roofs('#331238', 50, 96, 2);
    });
    stars = Array.from({ length: Math.round(wide() / 22) }, () => ({ x: rand(S.L, S.R), y: rand(60, S.H * 0.62), r: rand(0.6, 1.7), p: rand(0, TAU) }));
    if (cats[0].x === null) for (const c of cats) c.x = place(c);
    pots = Array.from({ length: 9 }, (_, i) => ({ x: S.L + wide() * ((i + rand(0.25, 0.75)) / 9), c: pick(REDS), n: 3 + Math.floor(rand(0, 3)), p: rand(0, 6) }));
    if (!petals.length) petals = Array.from({ length: 20 }, () => petal(rand(0, S.H)));
  }
  const petal = (y) => ({ x: rand(S.L, S.R), y, vy: rand(16, 34), r: rand(3, 5.4), p: rand(0, TAU), c: pick(['#ff7aa2', '#e8315b', '#ffb3c6']) });
  // Do lado de cada um até encostar, conforme o amor cresce.
  const place = (c) => mid() + c.side * lerp(214, 18, pair.near) * S.Z;
  // Um balão: o caminho dele é conta do mundo; do número sorteado saem o tamanho e a cor.
  const placed = (b) => { const q = where(b, S.clock()); b.px = X(q.x); b.py = Y(q.y); return b; };
  function up(id, x, seed, at) { if (balloons.has(id)) return; const R = seeded(seed + 5); balloons.set(id, placed({ id, x, s: seed, at, r: R.rand(15, 22) * S.K, c: R.pick(REDS), p: R.rand(0, TAU) })); }
  function pop(b, by) {
    popped += 1; balloons.delete(b.id); placed(b); const R = seeded(b.s + 9);
    for (let i = 0; i < 12; i += 1) { const a = (i / 12) * TAU, v = R.rand(60, 170); hearts.push({ x: b.px, y: b.py, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: R.rand(0.5, 1), r: R.rand(2.4, 5), c: b.c }); }
    hearts.push({ x: b.px, y: b.py, x0: b.px, y0: b.py, t: 0, life: GIFT, r: 8 * S.K, c: b.c, gift: true }); if (by) S.room?.people.jump(by);
  }
  // Uma flecha: sai do arco de quem atirou e entra no caminho do mundo, que é igual para todos.
  function shoot(by, x, y, vx, vy, hits, at) {
    const p = by ? named(by) : null, a = { x, y, vx, vy, hits: [...hits], at, by, from: null };
    if (p) { const k = flight(a, 0.35), to = [X(k.x), Y(k.y)]; S.hold(by, ...to, { lit: 0, pull: 0, since: undefined, until: S.t + 0.35 }); a.from = S.tip(by, ...to, 8); }
    else { cupid.dir = Math.sign(vx) || 1; cupid.shot = S.t; cupid.aim = Math.atan2(vy * 0.95, Math.abs(vx)); }
    if (a.from) { a.dx = a.from.x - X(x); a.dy = a.from.y - Y(y); }
    arrows.push(a); if (arrows.length > 24) arrows.shift();
  }
  const along = (a, t) => { const q = flight(a, t), k = Math.max(0, 1 - t / 0.22); return { x: X(q.x) + (a.dx || 0) * k, y: Y(q.y) + (a.dy || 0) * k }; };
  // Um coração de uma pessoa para outra.
  function send(by, to) { const a = named(by), b = named(to); if (!a || !b) return; S.room.people.fling(by, b.x); hearts.push({ x: X(a.x), y: feet() - 60 * U(), x0: X(a.x), y0: feet() - 60 * U(), t: 0, life: 0.8, r: 10 * U(), c: '#ff4d6d', gift: true, to }); }

  // Para quem um gato olha: a pessoa andando mais perto dele; sem ninguém na tela, o mouse.
  function watched(x) {
    const moving = S.room ? S.room.people.state().filter((p) => p.name && Math.abs(p.to - p.x) > 4).map((p) => X(p.x)).sort((a, b) => Math.abs(a - x) - Math.abs(b - x))[0] : undefined;
    return moving ?? (S.mouse.free && S.t - S.mouse.at < 3 && !named(S.me()) ? S.mouse.x : null);
  }
  const burst = (x, y, n, R = S) => { for (let i = 0; i < n; i += 1) hearts.push({ x: x + R.rand(-14, 14) * U(), y, vx: R.rand(-46, 46), vy: -R.rand(24, 90), t: 0, life: R.rand(1, 2.1), r: R.rand(3, 6.5) * U(), c: R.pick(REDS) }); };

  function step(dt) {
    // Os gatos.
    if (bond(pair, dt) === 'kiss') kisses += 1;
    const kissing = pair.kiss >= 0, T = S.clock();
    for (const c of cats) { const to = place(c), d = to - c.x, v = clamp(d, -46 * S.Z * dt, 46 * S.Z * dt); c.x += v; c.moving = Math.abs(d) > 1.5; c.dir = Math.sign(d) || -c.side; c.walk += Math.abs(v) / (6.4 * S.Z); const seen = watched(c.x), look = kissing ? -c.side * 1.6 : seen !== null ? clamp((seen - c.x) / 170, -1, 1) : Math.sin(S.t * 0.4 + c.side) * 0.5 - c.side * 0.35; c.turn += (look - c.turn) * Math.min(1, dt * 4); }
    // O Cupido passeia no alto.
    const air = roam(T), ax = X(air.x); if (S.t - cupid.shot > 0.6) cupid.dir = roam(T + 0.2).x > air.x ? 1 : -1; cupid.x = ax; cupid.y = Y(air.y);
    for (const b of balloons.values()) { placed(b); if (b.py < -70) balloons.delete(b.id); }
    arrows = arrows.filter((a) => {
      const t = T - a.at; while (a.hits.length && a.hits[0][1] <= t) { const b = balloons.get(a.hits.shift()[0]); if (b) pop(b, a.by); }
      const p = along(a, Math.max(0, t)), q = along(a, Math.max(0, t) + 0.02); a.px = p.x; a.py = p.y; a.turn = Math.atan2(q.y - p.y, q.x - p.x);
      return t < 5 && p.y < S.B + 40 && p.x > S.L - 60 && p.x < S.R + 60;
    });
    // O arco puxado, o meu e o de cada um.
    if (bow) { bow.k = Math.min(1, (S.t - bow.t0) / 0.5); const me = S.me(); if (named(me)) { S.hold(me, S.mouse.x, S.mouse.y, { lit: bow.k, pull: 5 + bow.k * 12 }); S.aim(S.mouse.x, S.mouse.y, bow.seed); } }
    if (S.room) for (const h of S.room.holds.values()) if (h.since !== undefined) { h.lit = clamp((S.t - h.since) / 0.5, 0, 1); h.pull = 5 + h.lit * 12; }
    hearts = hearts.filter((h) => {
      h.t += dt;
      if (h.gift) {
        const k = S.ease(Math.min(1, h.t / h.life)), p = h.to && named(h.to), to = p ? { x: X(p.x), y: feet() - 60 * U() } : { x: mid(), y: ridge() - 52 * S.Z };
        h.x = lerp(h.x0, to.x, k); h.y = lerp(h.y0, to.y, k) - Math.sin(k * Math.PI) * 70;
        if (h.t >= h.life && h.to) { S.room?.people.jump(h.to); burst(to.x, to.y - 40 * U(), 9); }
        return h.t < h.life;
      }
      h.vx *= 1 - dt * 1.8; h.vy = h.vy * (1 - dt * 1.8) - 34 * dt; h.x += h.vx * dt; h.y += h.vy * dt; return h.t < h.life;
    });
    if (kissing && Math.random() < dt * 7) hearts.push({ x: mid() + rand(-26, 26) * S.Z, y: ridge() - 40 * S.Z, vx: rand(-18, 18), vy: -rand(30, 66), t: 0, life: rand(1.6, 2.8), r: rand(3, 7) * S.Z, c: pick(REDS) });
    petals.forEach((p, i) => { p.y += p.vy * dt; p.x += Math.sin(S.t * 1.4 + p.p) * 16 * dt; if (p.y > S.B + 8) petals[i] = petal(-8); });
  }

  // ---------- desenho ----------
  // De costas, sentado olhando a lua; andando, de lado.
  function cat(g, c) {
    const kissing = pair.kiss >= 0 && !c.moving, z = S.Z * 1.42, y = ridge() + 1; g.save(); g.translate(c.x, y); g.lineCap = 'round'; g.lineJoin = 'round';
    if (c.moving) {
      g.scale(z * c.dir, z); const bob = Math.abs(Math.sin(c.walk)) * 1.2; g.translate(0, -bob);
      g.strokeStyle = INK; g.lineWidth = 3.6; for (const [x, p] of [[-11, 0], [-8, 2.6], [8, 1.6], [11, 4.2]]) { const s = Math.sin(c.walk + p) * 4.4; line(g, [[x, -11], [x + s * 0.4, -5], [x + s, bob]]); }
      g.fillStyle = INK; g.beginPath(); g.ellipse(0, -14.5, 15, 6.4, 0, 0, TAU); g.fill(); g.lineWidth = 3.4; g.beginPath(); g.moveTo(-13.5, -16); g.bezierCurveTo(-22, -20, -20, -32, -27 + Math.sin(S.t * 3) * 3, -35); g.stroke();
      dot(g, 16, -22, 7.2, INK); shape(g, [[10.6, -26], [11.4, -34], [16, -28.4]], INK); shape(g, [[16.6, -28.4], [21.6, -34], [21.6, -25]], INK); line(g, [[10.5, -17.5], [17.5, -15.6]], c.collar, 2); dot(g, 18.8, -22.6, 1.1, '#ffe08a');
    } else {
      g.scale(z, z); const lean = kissing ? -c.side * 0.17 : 0, breath = Math.sin(S.t * 1.7 + c.side) * 0.5;
      // O rabo desce pelo telhado; juntos, os dois formam um coração.
      g.beginPath(); const inside = -c.side;
      if (kissing) { const k = clamp((pair.kiss - 0.4) / 1.4, 0, 1), s = Math.sin(S.t * 1.6) * 0.8; g.moveTo(c.side * 1, -3); g.bezierCurveTo(c.side * lerp(12, 13, k), 6, c.side * lerp(18, 9.5, k), lerp(24, 27, k) + s, inside * 14.5 * k + c.side * 12 * (1 - k), lerp(20, 34, k) + s); } else { const s = Math.sin(S.t * 1.9 + c.side * 2) * 5; g.moveTo(c.side * 7, -3); g.bezierCurveTo(c.side * 17, 2, c.side * (13 + s * 0.4), 15, c.side * (19 + s), 21); }
      g.strokeStyle = 'rgb(255 176 196 / 0.75)'; g.lineWidth = 5.2; g.stroke(); g.strokeStyle = INK; g.lineWidth = 3.7; g.stroke();
      g.rotate(lean);
      g.fillStyle = INK; g.beginPath(); g.moveTo(-11.5, 1); g.bezierCurveTo(-14, -13, -8, -21, -6, -27 - breath); g.lineTo(6, -27 - breath); g.bezierCurveTo(8, -21, 14, -13, 11.5, 1); g.fill();
      const t = c.turn * 2.2; g.save(); g.translate(t * 0.6, -33 - breath); g.rotate(c.turn * 0.13 + lean * 1.5); g.beginPath(); g.ellipse(0, 0, 10, 8.6, 0, 0, TAU); g.fill(); shape(g, [[-9.4, -2.6], [-8.6, -14.6 + Math.max(0, Math.sin(S.t * 0.9 + c.side * 3) - 0.93) * 34], [-1.6, -7.4]], INK); shape(g, [[9.4, -2.6], [8.6, -14.6], [1.6, -7.4]], INK);
      if (Math.abs(c.turn) > 0.62 && !kissing) { const d = Math.sign(c.turn); dot(g, d * 7.2, -1.4, 1.2, '#ffe08a'); line(g, [[d * 9, 1], [d * 15, 0]], 'rgb(22 10 31 / 0.8)', 0.7); line(g, [[d * 9, 2.4], [d * 15, 3.2]], 'rgb(22 10 31 / 0.8)', 0.7); }
      g.restore(); line(g, [[-6.6 + t * 0.3, -25.6 - breath], [6.6 + t * 0.3, -25.6 - breath]], c.collar, 2.4);
      // A luz da lua contorna o pelo.
      g.strokeStyle = 'rgb(255 214 214 / 0.6)'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(-12, -4); g.bezierCurveTo(-13.4, -13, -8, -20, -6.8, -25); g.moveTo(12, -4); g.bezierCurveTo(13.4, -13, 8, -20, 6.8, -25); g.stroke();
    }
    g.restore();
  }
  function roof(g) {
    const Z = S.Z, y = ridge(), a = mid() - 292 * Z, b = mid() + 292 * Z, foot = S.B; g.fillStyle = '#23102b'; g.beginPath(); g.moveTo(a, y); g.lineTo(b, y); g.lineTo(b + 137 * Z, foot); g.lineTo(a - 137 * Z, foot); g.fill();
    g.strokeStyle = 'rgb(150 60 110 / 0.34)'; g.lineWidth = 1.2 * Z; for (let r = 1; r < 9; r += 1) { const ry = y + r * 14 * Z, ex = r * 14 * 1.16 * Z, n = Math.round((b - a + ex * 2) / (15 * Z)); g.beginPath(); for (let i = 0; i < n; i += 1) { const x = a - ex + i * 15 * Z + (r % 2) * 7 * Z; g.moveTo(x, ry); g.quadraticCurveTo(x + 7.5 * Z, ry + 7 * Z, x + 15 * Z, ry); } g.stroke(); }
    g.strokeStyle = 'rgb(255 170 190 / 0.6)'; g.lineWidth = 1.6 * Z; line(g, [[a, y], [b, y]]); g.fillStyle = '#23102b'; for (const [cx, w, h] of [[a + 40 * Z, 24, 44], [b - 30 * Z, 18, 30]]) { g.fillRect(cx - (w / 2) * Z, y - h * Z, w * Z, h * Z); g.fillRect(cx - (w / 2 + 3) * Z, y - (h + 4) * Z, (w + 6) * Z, 6 * Z); }
    // A chaminé solta corações de fumaça.
    for (let i = 0; i < 3; i += 1) { const k = (S.t * 0.13 + i / 3) % 1; g.globalAlpha = (1 - k) * 0.5 * Math.min(1, k * 6); heart(g, a + (40 + Math.sin(k * 7 + i * 2) * 9) * Z, y - (54 + k * 84) * Z, (4 + k * 6) * Z, '#ff9ebb'); } g.globalAlpha = 1;
  }
  function drawBalloon(g, b) {
    const s = Math.sin(S.t * 1.1 + b.p); g.save(); g.translate(b.px, b.py); g.rotate(s * 0.09); g.strokeStyle = 'rgb(255 214 224 / 0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, b.r); g.bezierCurveTo(s * 7, b.r + 14, -s * 8, b.r + 26, s * 4, b.r + 40); g.stroke();
    heart(g, 0, 0, b.r, b.c); shape(g, [[-3, b.r + 4], [3, b.r + 4], [0, b.r - 2]], b.c); g.fillStyle = 'rgb(255 255 255 / 0.5)'; g.beginPath(); g.ellipse(-b.r * 0.52, -b.r * 0.42, b.r * 0.16, b.r * 0.32, 0.6, 0, TAU); g.fill(); g.fillStyle = 'rgb(90 0 40 / 0.18)'; g.beginPath(); g.ellipse(b.r * 0.42, b.r * 0.1, b.r * 0.34, b.r * 0.5, 0.7, 0, TAU); g.fill(); g.restore();
  }
  function drawArrow(g, x, y, a, len = 34) { g.save(); g.translate(x, y); g.rotate(a); line(g, [[-len, 0], [0, 0]], '#ffe6c2', 2.2); heart(g, 1, 0, 0.1, '#ff4d6d'); g.save(); g.translate(3, 0); g.rotate(-Math.PI / 2); heart(g, 0, 0, 5, '#ff4d6d'); g.restore(); for (const k of [0, 4, 8]) { line(g, [[-len + k, 0], [-len + k - 6, -5]], '#ff9ebb', 1.6); line(g, [[-len + k, 0], [-len + k - 6, 5]], '#ff9ebb', 1.6); } g.restore(); }
  function drawCupid(g) {
    const c = cupid, u = S.K * 1.05, flap = Math.sin(S.t * 11), t = S.t - c.shot, aim = t < 0.7 ? c.aim : -0.1; g.save(); g.translate(c.x, c.y + Math.sin(S.t * 2.6) * 3); glow(g, 0, 0, 52 * u, '#ffb3c6', 0.4); g.scale(u * c.dir, u); g.rotate(-0.1); g.lineCap = 'round';
    for (const [k, col] of [[-0.3, '#ffe3ea'], [0.1, '#ffffff']]) { g.save(); g.translate(-7, -8); g.rotate(-0.7 + flap * 0.38 + k); g.fillStyle = col; g.beginPath(); g.moveTo(0, 3); g.bezierCurveTo(-8, -20, -24, -24, -29, -17); g.quadraticCurveTo(-24, -13, -26, -9); g.quadraticCurveTo(-19, -7, -20, -2); g.quadraticCurveTo(-11, 0, -10, 5); g.fill(); g.restore(); }
    const skin = '#ffcfb0'; line(g, [[-5, 8], [-14, 12], [-19, 7 + flap]], skin, 6); line(g, [[0, 10], [-7, 17], [-15, 17 - flap]], skin, 6); g.fillStyle = skin; g.beginPath(); g.ellipse(0, 1, 9, 11.6, 0.5, 0, TAU); g.fill(); g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(-3, 9, 8.4, 5.6, 0.7, 0, TAU); g.fill(); line(g, [[-6, -5], [6, 7]], '#ff5c86', 3.4);
    dot(g, 6, -15, 9.2, skin); for (const [x, y, r] of [[-1.5, -20, 4.6], [3, -23.4, 4.8], [8.6, -23, 4], [-3, -14.6, 3.8], [12, -20.6, 3]]) dot(g, x, y, r, '#f2c14e'); dot(g, 9, -15.6, 1.25, '#4a2430'); dot(g, 13.4, -15.6, 1.1, '#4a2430'); dot(g, 8, -12, 2.1, 'rgb(255 110 130 / 0.5)'); g.strokeStyle = '#b8465a'; g.lineWidth = 1.2; g.beginPath(); g.arc(11.2, -12.6, 2, 0.2, 2.6); g.stroke();
    g.save(); g.translate(4, -3); g.rotate(aim); const pulled = t < 0.25 ? 0 : clamp((t - 0.9) * 2, 0, 1) * 7; line(g, [[0, 0], [15, 0]], skin, 4.6); g.strokeStyle = '#c98d3f'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(10, -15); g.quadraticCurveTo(24, -7, 18, 0); g.quadraticCurveTo(24, 7, 10, 15); g.stroke(); line(g, [[10, -15], [9 - pulled, 0], [10, 15]], '#fff1f4', 1); line(g, [[-2, 1], [6 - pulled, 1]], skin, 4.2); if (pulled > 1) { line(g, [[8 - pulled, 0], [22, 0]], '#ffe6c2', 1.7); g.save(); g.translate(24, 0); g.rotate(-Math.PI / 2); heart(g, 0, 0, 3.6, '#ff4d6d'); g.restore(); } g.restore();
    g.restore();
  }
  // O terraço de quem está na sala: a mureta com vasos de coração.
  function terrace(g) {
    const Z = S.Z, y = S.B - 13 * Z; g.fillStyle = '#5b2350'; g.fillRect(0, y, S.W, 13 * Z); g.fillStyle = '#7c3566'; g.fillRect(0, y, S.W, 2.6 * Z); g.strokeStyle = 'rgb(255 180 200 / 0.18)'; g.lineWidth = 1; for (let x = 0, i = 0; x < S.W; x += 24 * Z, i += 1) line(g, [[x, y + 2.6 * Z], [x, S.B]]);
    for (const p of pots) { const s = Math.sin(S.t * 1.2 + p.p) * 1.6; g.fillStyle = '#c4633f'; g.beginPath(); g.moveTo(p.x - 7 * Z, y - 10 * Z); g.lineTo(p.x + 7 * Z, y - 10 * Z); g.lineTo(p.x + 5 * Z, y + 2 * Z); g.lineTo(p.x - 5 * Z, y + 2 * Z); g.fill(); g.fillStyle = '#e08258'; g.fillRect(p.x - 8 * Z, y - 12 * Z, 16 * Z, 3.6 * Z); for (let i = 0; i < p.n; i += 1) { const k = i - (p.n - 1) / 2, tx = p.x + (k * 7 + s) * Z, ty = y - (24 + (i % 2) * 7) * Z; g.strokeStyle = '#4f8a52'; g.lineWidth = 1.7 * Z; g.beginPath(); g.moveTo(p.x + k * 2 * Z, y - 11 * Z); g.quadraticCurveTo(p.x + k * 3 * Z, y - 18 * Z, tx, ty); g.stroke(); heart(g, tx, ty, 4.4 * Z, p.c); } }
    if (S.B < S.H - 8) { const deep = g.createLinearGradient(0, S.B, 0, S.B + 46); deep.addColorStop(0, 'rgb(91 35 80 / 0.9)'); deep.addColorStop(1, 'rgb(91 35 80 / 0)'); g.fillStyle = deep; g.fillRect(0, S.B - 0.5, S.W, 47); }
  }
  // O caminho da minha flecha, enquanto puxo a corda.
  function drawAim(g) {
    const p = named(S.me()), o = p ? S.tip(p.id, S.mouse.x, S.mouse.y, 14) : { x: cupid.x, y: cupid.y }, from = p ? { x: p.x, y: 900 - BOW } : roam(S.clock()), x = S.fromX(S.mouse.x), y = S.fromY(S.mouse.y), dur = clamp(Math.hypot(x - from.x, y - from.y) / 900, 0.16, 1), a = { ...from, vx: (x - from.x) / dur, vy: (y - from.y) / dur - 150 * dur, dx: o.x - X(from.x), dy: o.y - Y(from.y) };
    for (let i = 1; i < 18; i += 1) { const q = along(a, (dur * i) / 17); g.globalAlpha = 0.85 * bow.k * (0.35 + (i / 17) * 0.65); heart(g, q.x, q.y, 2.2 + (i / 17) * 2.4, '#ffd6e0'); } g.globalAlpha = 1;
  }

  // ---------- os personagens ----------
  // De cupido: túnica branca com a faixa na cor da pessoa, asas, arco na mão e antenas de coração que balançam.
  const wear = {
    cheers: true, tall: 21,
    dance: (p) => ({ hop: 0, tilt: Math.sin(S.t * 1.5 + p.seed) * 0.035, up: 0.22 }),
    sleeve: (_c, front) => (front ? '#fff7f4' : '#e6d3da'),
    hand: (_c, front) => (front ? '#ffffff' : '#ecdde4'),
    back(g, { side, clock, p }) {
      const flap = Math.sin(clock * 6 + p.seed) * (0.1 + p.moving * 0.12) + (p.up || 0) * Math.sin(clock * 22) * 0.24;
      for (const [k, col] of [[-1, '#f3dbe4'], [1, '#ffffff']]) { g.save(); g.translate(-side * 4 + k * 2, -31); g.scale(k * 0.92, 0.92); g.rotate(-0.12 + flap * k); g.fillStyle = col; g.beginPath(); g.moveTo(0, 4); g.bezierCurveTo(8, -17, 24, -22, 31, -14); g.quadraticCurveTo(26, -10, 28, -5); g.quadraticCurveTo(21, -4, 22, 2); g.quadraticCurveTo(14, 2, 13, 8); g.quadraticCurveTo(6, 7, 0, 4); g.fill(); g.strokeStyle = 'rgb(214 140 166 / 0.55)'; g.lineWidth = 0.9; for (const [x, y] of [[25, -9], [19, -2], [11, 4]]) { g.beginPath(); g.moveTo(5, 0); g.quadraticCurveTo(x * 0.6, y - 4, x, y); g.stroke(); } g.restore(); }
    },
    leg(g, c, k, fx, fy) { const front = k * c.side > 0; line(g, [[k * 4, -16], [fx, fy - 1]], front ? '#ffd9c2' : '#dfb29c', 5.6); g.strokeStyle = '#ffcf6b'; g.lineWidth = 1.4; for (const q of [0.45, 0.65, 0.85]) line(g, [[lerp(k * 4, fx, q) - 2.8, lerp(-16, fy, q) - 0.8], [lerp(k * 4, fx, q) + 2.8, lerp(-16, fy, q) + 0.8]]); g.fillStyle = front ? '#ffcf6b' : '#d9a83e'; g.beginPath(); g.ellipse(fx + c.side * 2, fy + 1.4, 5.8, 2.6, 0, 0, TAU); g.fill(); },
    torso(g, { side, color, dark, light, breath }) {
      const top = -37 + breath * 0.3, cloth = g.createLinearGradient(-12, 0, 12, 0); cloth.addColorStop(side > 0 ? 0 : 1, '#e3cdd7'); cloth.addColorStop(0.55, '#fff7f4'); cloth.addColorStop(side > 0 ? 1 : 0, '#ffffff'); g.fillStyle = cloth;
      g.beginPath(); g.moveTo(-8, top); g.quadraticCurveTo(0, -41, 8, top); g.quadraticCurveTo(12, -27, 10, -22); g.quadraticCurveTo(12.6, -16, 14, -9.6); for (let i = 0; i < 4; i += 1) { const x = 14 - (i + 1) * 7; g.quadraticCurveTo(x + 3.5, -6.6, x, -9.6); } g.quadraticCurveTo(-12.6, -16, -10, -22); g.quadraticCurveTo(-12, -27, -8, top); g.fill();
      g.strokeStyle = 'rgb(200 140 165 / 0.5)'; g.lineWidth = 0.9; for (const x of [-6, 0, 6]) line(g, [[x * 0.8, -20], [x * 1.3, -9]]);
      line(g, [[-side * 8.4, -36], [side * 9.4, -20]], dark, 6.4); line(g, [[-side * 8.4, -36.6], [side * 9.4, -20.8]], color, 4.4); line(g, [[-9.8, -21], [9.8, -21]], color, 3.2); heart(g, side * 1.4, -28, 3.4, light); heart(g, side * 1.4, -28.2, 1.7, '#ffffff');
    },
    neck(g, { color }) { g.strokeStyle = '#ffcf6b'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-9, 15); g.quadraticCurveTo(0, 21.6, 9, 15); g.stroke(); heart(g, 0, 21.4, 2.9, color); },
    // A tiara com dois corações em molas.
    hat(g, { p, clock, side }) {
      const bob = Math.sin(clock * 5 + p.seed) * 0.08 + Math.sin(p.stride * 2) * p.moving * 0.22 - p.moving * side * 0.2;
      for (const k of [-1, 1]) { g.save(); g.translate(k * 7, -15.6); g.rotate(k * 0.3 + bob); g.strokeStyle = '#ffd6e0'; g.lineWidth = 1.5; g.beginPath(); for (let i = 0; i <= 12; i += 1) g.lineTo(Math.sin(i * 1.3) * 1.7, -i * 1.05); g.stroke(); heart(g, 0, -17.6, 6.6, '#ff4d6d'); g.fillStyle = 'rgb(255 255 255 / 0.6)'; g.beginPath(); g.ellipse(-2.6, -20.2, 1, 1.9, 0.6, 0, TAU); g.fill(); g.restore(); }
      g.strokeStyle = '#ffffff'; g.lineWidth = 3; g.beginPath(); g.moveTo(-15.6, -10.6); g.quadraticCurveTo(0, -23, 15.6, -10.6); g.stroke(); g.strokeStyle = '#ff8fab'; g.lineWidth = 1.2; g.stroke();
    },
    // O arco: baixo, na mão; mirando, na frente, com a corda puxada e a flecha pronta.
    prop(g, c) {
      const { p, front: h, side, clock } = c, held = p.reach || p.last, on = p.arms > 0.35 && held, k = on ? p.arms : 0, pull = on ? held.pull || 0 : 0;
      g.save(); if (on) { const { dx, dy, far } = window.WssFestPeople.arms(p, held, c.big); g.translate(dx * far * k, -30 + dy * far * k); g.rotate(Math.atan2(dy, dx)); } else { g.translate(h.x, h.y); g.scale(side, 1); g.rotate(0.55); }
      g.strokeStyle = '#8f5a24'; g.lineWidth = 3.6; const bend = () => { g.beginPath(); g.moveTo(-5 - pull * 0.16, -17); g.bezierCurveTo(5, -13, 7, -5, 2.6, 0); g.bezierCurveTo(7, 5, 5, 13, -5 - pull * 0.16, 17); g.stroke(); }; bend(); g.strokeStyle = '#ffcf6b'; g.lineWidth = 2; bend();
      g.strokeStyle = '#fff1f4'; g.lineWidth = 0.9; line(g, [[-5 - pull * 0.16, -17], [-5 - pull, 0], [-5 - pull * 0.16, 17]]); dot(g, 2.6, 0, 2.6, c.color);
      if (on && pull) { drawArrow(g, 15 - pull, 0, 0, 20); if (held.lit > 0.95) glow(g, 17 - pull, 0, 13 + Math.sin(clock * 20) * 2, '#ff8fab', 0.7); }
      g.restore(); if (!on) dot(g, h.x, h.y, 4.1, '#ffffff');
    },
  };
  function enter(msg) { balloons.clear(); arrows = []; for (const b of msg.b || []) up(...b); if (msg.l) { pair.near = msg.l[1]; for (const c of cats) c.x = place(c); } }
  function hear(msg) {
    if (msg.l) { const [love, near, kiss] = msg.l; if (kiss >= 0 && pair.kiss < 0) kisses += msg.full ? 0 : 1; Object.assign(pair, { love, kiss, near: Math.abs(near - pair.near) > 0.08 || msg.full ? near : pair.near }); }
    for (const [kind, ...v] of msg.r || []) { if (kind === 'up') up(...v); else if (kind === 'fire') shoot(...v); else if (kind === 'love') send(...v); }
  }
  // Quem está embaixo do mouse, sem ser eu.
  const personAt = (x, y) => (S.room ? S.room.people.state().find((p) => p.name && p.id !== S.me() && Math.abs(X(p.x) - x) < 24 * U() && y > feet() - 96 * U() && y < S.B) : null);

  function draw(g) {
    for (const s of stars) { g.globalAlpha = 0.25 + 0.6 * Math.abs(Math.sin(S.t * 0.8 + s.p)); dot(g, s.x, s.y, s.r, '#ffe3ec'); } g.globalAlpha = 1;
    town.draw(g, 0, S.B - town.h);
    const m = moon(), k = pair.kiss >= 0 ? clamp((pair.kiss - 0.8) / 1.6, 0, 1) * clamp((KISS - pair.kiss) / 1.2, 0, 1) : 0;
    // Juntos: a lua acende um coração.
    if (k > 0) { const beat = 1 + Math.max(0, Math.sin(S.t * 3.4)) * 0.05; glow(g, m.x, m.y - 14 * S.Z, 142 * S.Z * beat, '#ff4d7a', 0.5 * k); g.globalAlpha = k * 0.9; heart(g, m.x, m.y - 12 * S.Z, 55 * S.Z * beat * S.ease(k), '#ff5c86'); g.globalAlpha = 1; }
    for (const w of windows) { const on = Math.sin(S.t * 0.12 + w.p) > -0.35; g.globalAlpha = on ? 0.9 : 0.12; g.fillStyle = w.c; g.fillRect(w.x - w.w / 2, w.y, w.w, w.w * 1.3); g.fillStyle = '#331238'; g.fillRect(w.x - 0.6, w.y, 1.2, w.w * 1.3); } g.globalAlpha = 1;
    for (const p of petals) { g.save(); g.translate(p.x, p.y); g.rotate(S.t * 0.9 + p.p); g.scale(1, 0.35 + 0.6 * Math.abs(Math.sin(S.t * 1.3 + p.p))); g.fillStyle = p.c; g.globalAlpha = 0.8; g.beginPath(); g.moveTo(0, p.r); g.quadraticCurveTo(p.r * 1.3, 0, 0, -p.r); g.quadraticCurveTo(-p.r * 1.3, 0, 0, p.r); g.fill(); g.restore(); }
    for (const b of balloons.values()) if (b.py < S.B - 60 * S.Z) drawBalloon(g, b);
    roof(g); for (const c of cats) cat(g, c);
    drawCupid(g); terrace(g); S.cast(g, 'draw');
    for (const a of arrows) drawArrow(g, a.px, a.py, a.turn);
    for (const h of hearts) { g.globalAlpha = h.gift ? 1 : Math.min(1, (h.life - h.t) * 2.2); if (h.gift) glow(g, h.x, h.y, h.r * 3.4, h.c, 0.7); heart(g, h.x, h.y, h.r, h.c); } g.globalAlpha = 1;
    if (bow) drawAim(g);
    S.cast(g, 'names');
  }

  resize();
  return {
    step, draw, resize, over: (x, y) => (personAt(x, y) ? 'pointer' : 'crosshair'),
    down(x, y) {
      const p = personAt(x, y); if (p) { S.act({ t: 'love', to: p.id }); return true; }
      bow = { t0: S.t, k: 0, seed: newSeed() }; const me = S.room?.people.me(); if (me) me.to = me.x; // mira parado
      return true;
    },
    up(x, y) { if (!bow) return; const s = bow.seed; bow = null; S.act({ t: 'fire', x: S.fromX(x), y: S.fromY(y), s, ...(named(S.me()) ? {} : { c: 1 }) }); },
    // Uma mensagem solta corações de quem escreveu; alguém que chega ou entra ao vivo, do Cupido e dos gatos.
    cheer(kind, name, key) {
      const R = seeded(key === undefined ? newSeed() : S.hash(`${kind}|${key}`)), by = kind === 'message' && name && S.room?.people.named(name);
      if (by) { burst(X(by.x), feet() - 92 * U(), 12, R); return; }
      burst(cupid.x, cupid.y - 14, kind === 'message' ? 6 : 16, R); if (kind !== 'message') burst(mid(), ridge() - 50 * S.Z, 14, R);
    },
    crowd: {
      wear, feet, enter, hear,
      box: () => ({ left: S.L, top: 0, width: wide(), height: feet() }),
      // Com o chat no meio, o alto tem mensagens: só vale perto dos telhados.
      near: (y) => !S.calm || y > ridge() - 60 * S.Z,
      leave() { bow = null; balloons.clear(); arrows = []; },
    },
    state: () => ({ balloons: [...balloons.values()].map((b) => ({ id: b.id, x: b.px, y: b.py, r: b.r })), arrows: arrows.length, love: pair.love, near: pair.near, popped, kisses, kissing: pair.kiss >= 0, cats: cats.map((c) => c.x), gap: Math.abs(cats[1].x - cats[0].x), cupid: { x: cupid.x, y: cupid.y }, hearts: hearts.length }),
  };
});

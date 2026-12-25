// Dia dos Namorados: dois gatos num telhado, em frente à lua. Balões de coração sobem da cidade: puxar e
// soltar o mouse atira uma flecha; um clique, e é o Cupido que atira ali. Cada balão estourado manda um
// coração para os gatos, que chegam mais perto; juntos, encostam as cabeças e os rabos viram um coração.
WssFestiveScenes.define('namorados', (S) => { // i18n-ok: o id da data
  const { rand, pick, clamp, lerp, dot, glow, line, shape, heart, layer, TAU } = S;
  const REDS = ['#ff4d6d', '#ff7aa2', '#e8315b', '#ff9ebb', '#c9184a'], INK = '#160a1f';
  let town = null, windows = [], stars = [], balloons = [], arrows = [], hearts = [], petals = [], bow = null, love = 0, near = 0, kissAt = -1, kisses = 0, popped = 0, nextBalloon = 0.6;
  const cats = [{ side: -1, x: null, walk: 0, turn: 0, collar: '#ff7aa2' }, { side: 1, x: null, walk: 0, turn: 0, collar: '#6fc3ff' }];
  const cupid = { x: 0, y: 0, dir: 1, shot: -9, aim: 0 };

  const wide = () => S.R - S.L, mid = () => (S.L + S.R) / 2, ridge = () => S.H - 74 * S.Z, moon = () => ({ x: mid(), y: S.H - 158 * S.Z, r: 122 * S.Z });
  function resize() {
    const Z = S.Z, h = 420 * Z, w = S.W, y0 = S.H - h, m = moon(), my = m.y - y0; windows = [];
    town = layer(w, h, (g) => {
      const air = g.createLinearGradient(0, 0, 0, h); air.addColorStop(0, 'rgb(190 40 100 / 0)'); air.addColorStop(1, 'rgb(214 60 120 / 0.36)'); g.fillStyle = air; g.fillRect(0, 0, w, h);
      glow(g, m.x, my, m.r * 2.1, '#ff9ab5', 0.6);
      const face = g.createRadialGradient(m.x - m.r * 0.3, my - m.r * 0.35, m.r * 0.1, m.x, my, m.r); face.addColorStop(0, '#fff6ee'); face.addColorStop(0.7, '#ffdcd6'); face.addColorStop(1, '#f7b3bd'); dot(g, m.x, my, m.r, face);
      for (const [a, b, r] of [[-0.42, -0.3, 0.17], [0.3, -0.46, 0.11], [0.46, 0.06, 0.2], [-0.12, 0.1, 0.09], [-0.55, 0.18, 0.1], [0.06, -0.62, 0.07]]) { dot(g, m.x + a * m.r, my + b * m.r, r * m.r, 'rgb(226 130 150 / 0.32)'); dot(g, m.x + a * m.r + r * m.r * 0.14, my + b * m.r + r * m.r * 0.14, r * m.r * 0.86, 'rgb(255 222 214 / 0.6)'); }
      // Os telhados de trás e os da frente.
      const roofs = (tone, low, high, lit) => { for (let x = -30; x < w; ) { const bw = rand(74, 150) * Z, tall = rand(low, high) * Z * (Math.abs(x + 56 * Z - mid()) < 190 * Z ? 0.62 : 1), y = h - tall, kind = Math.random(); g.fillStyle = tone; g.beginPath(); g.moveTo(x, h); g.lineTo(x, y); if (kind < 0.55) { g.lineTo(x + bw / 2, y - rand(20, 42) * Z); g.lineTo(x + bw, y); } else { g.lineTo(x + bw * 0.16, y - 17 * Z); g.lineTo(x + bw * 0.84, y - 17 * Z); g.lineTo(x + bw, y); } g.lineTo(x + bw, h); g.fill();
        if (Math.random() < 0.6) { const c = x + bw * pick([0.24, 0.72]); g.fillRect(c - 5 * Z, y - 36 * Z, 10 * Z, 34 * Z); g.fillRect(c - 7 * Z, y - 38 * Z, 14 * Z, 4 * Z); }
        if (Math.random() < 0.35) { const c = x + bw * 0.5; g.strokeStyle = tone; g.lineWidth = 1.6 * Z; line(g, [[c, y - 20 * Z], [c, y - 62 * Z]]); for (const k of [0, 1, 2]) line(g, [[c - (13 - k * 3) * Z, y - (46 + k * 6) * Z], [c + (13 - k * 3) * Z, y - (46 + k * 6) * Z]]); }
        for (let i = 0; i < lit; i += 1) if (Math.random() < 0.7) windows.push({ x: x + bw * rand(0.2, 0.8), y: S.H - tall * rand(0.35, 0.8), w: rand(5, 8) * Z, p: rand(0, 40), c: pick(['#ffc46b', '#ffd98a', '#ff9e7a']) }); x += bw * 0.96; } };
      roofs('#4a1c46', 78, 128, 1); roofs('#331238', 44, 86, 2);
    });
    stars = Array.from({ length: Math.round(wide() / 22) }, () => ({ x: rand(S.L, S.R), y: rand(60, S.H * 0.62), r: rand(0.6, 1.7), p: rand(0, TAU) }));
    if (cats[0].x === null) for (const c of cats) c.x = place(c);
    if (!petals.length) petals = Array.from({ length: 20 }, () => petal(rand(0, S.H)));
    if (!cupid.x) { cupid.x = S.L + wide() * 0.2; cupid.y = S.H * 0.32; }
  }
  const petal = (y) => ({ x: rand(S.L, S.R), y, vy: rand(16, 34), r: rand(3, 5.4), p: rand(0, TAU), c: pick(['#ff7aa2', '#e8315b', '#ffb3c6']) });
  // Do lado de cada um até encostar, conforme o amor cresce.
  const place = (c) => mid() + c.side * lerp(214, 18, near) * S.Z;
  function balloon(x = rand(S.L + 40, S.R - 40)) { if (balloons.length < 14) balloons.push({ x, y: S.H - 40 * S.Z, r: rand(14, 21) * S.K, vy: rand(30, 52), vx: 0, p: rand(0, TAU), c: pick(REDS), born: S.t }); }
  function pop(b) {
    popped += 1; b.gone = true;
    for (let i = 0; i < 12; i += 1) { const a = (i / 12) * TAU, v = rand(60, 170); hearts.push({ x: b.x, y: b.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: rand(0.5, 1), r: rand(2.4, 5), c: b.c }); }
    hearts.push({ x: b.x, y: b.y, x0: b.x, y0: b.y, t: 0, life: 1.15, r: 8 * S.K, c: b.c, gift: true });
  }
  function shoot(x, y, vx, vy, extra) { arrows.push({ x, y, vx, vy, t: 0, ...extra }); if (arrows.length > 12) arrows.shift(); }
  // O Cupido mira no ponto, já contando a queda da flecha; num balão, ela vai atrás dele.
  function cupidShoots(x, y) { const dx = x - cupid.x, dy = y - cupid.y, t = clamp(Math.hypot(dx, dy) / 780, 0.12, 1.2); cupid.dir = Math.sign(dx) || 1; cupid.shot = S.t; cupid.aim = Math.atan2(dy, Math.abs(dx)); shoot(cupid.x + cupid.dir * 14 * S.K, cupid.y, (dx - cupid.dir * 14 * S.K) / t, dy / t - 0.5 * 300 * t, { dur: t, to: balloons.find((b) => Math.hypot(b.x - x, b.y - y) < b.r * 1.7) }); }
  const pull = () => { const dx = bow.x0 - S.mouse.x, dy = bow.y0 - S.mouse.y, d = Math.hypot(dx, dy); return { d, a: Math.atan2(dy, dx), k: Math.min(1, d / 130) }; };

  function step(dt) {
    if (S.t > nextBalloon) { balloon(); nextBalloon = S.t + rand(1.4, 3.4); }
    // Os gatos.
    const kissing = kissAt >= 0;
    if (kissing && S.t - kissAt > 15) { kissAt = -1; love = 0; }
    else if (!kissing) love = Math.min(1, love + dt * 0.0035);
    near += clamp((kissing ? 1 : love) - near, -dt * 0.17, dt * 0.17);
    if (!kissing && near > 0.995) { kissAt = S.t; kisses += 1; for (let i = 0; i < 6; i += 1) balloon(); }
    for (const c of cats) { const to = place(c), d = to - c.x, v = clamp(d, -46 * S.Z * dt, 46 * S.Z * dt); c.x += v; c.moving = Math.abs(d) > 1.5; c.dir = Math.sign(d) || -c.side; c.walk += Math.abs(v) / (6.4 * S.Z); const m = S.mouse, look = kissing ? -c.side * 1.6 : m.free && S.t - m.at < 3 ? clamp((m.x - c.x) / 170, -1, 1) : Math.sin(S.t * 0.4 + c.side) * 0.5 - c.side * 0.35; c.turn += (look - c.turn) * Math.min(1, dt * 4); }
    // O Cupido passeia no alto.
    const ax = mid() + Math.sin(S.t * 0.21 + 2.2) * wide() * 0.38, ay = S.H * 0.27 + Math.sin(S.t * 0.53) * S.H * 0.07; if (S.t - cupid.shot > 0.6) { cupid.dir = ax > cupid.x + 0.2 ? 1 : ax < cupid.x - 0.2 ? -1 : cupid.dir; cupid.x += (ax - cupid.x) * dt * 0.9; } cupid.y += (ay - cupid.y) * dt * 0.9;
    for (const b of balloons) { const m = S.mouse, dx = b.x - m.x, dy = b.y - m.y, d = Math.hypot(dx, dy); if (m.free && d < 60 && !bow) b.vx += (dx / (d + 1)) * 90 * dt + m.vx * dt * 0.5; b.vx *= 1 - dt * 1.4; b.x += (b.vx + Math.sin(S.t * 1.1 + b.p) * 11) * dt; b.y -= b.vy * dt; }
    for (const a of arrows) {
      a.t += dt; a.vy += 300 * dt; if (a.to && !a.to.gone && a.t < a.dur) { const left = Math.max(0.03, a.dur - a.t); a.vx = (a.to.x - a.x) / left; a.vy = (a.to.y - a.y) / left - 150 * left; } const x0 = a.x, y0 = a.y; a.x += a.vx * dt; a.y += a.vy * dt;
      for (const b of balloons) { if (b.gone) continue; const lx = a.x - x0, ly = a.y - y0, q = clamp(((b.x - x0) * lx + (b.y - y0) * ly) / (lx * lx + ly * ly || 1), 0, 1); if (Math.hypot(x0 + lx * q - b.x, y0 + ly * q - b.y) < b.r * 1.15) pop(b); }
    }
    arrows = arrows.filter((a) => a.y < S.H + 40 && a.x > -60 && a.x < S.W + 60 && a.t < 5);
    balloons = balloons.filter((b) => !b.gone && b.y > -60);
    hearts = hearts.filter((h) => {
      h.t += dt;
      if (h.gift) { const k = S.ease(Math.min(1, h.t / h.life)); h.x = lerp(h.x0, mid(), k); h.y = lerp(h.y0, ridge() - 52 * S.Z, k) - Math.sin(k * Math.PI) * 70; if (h.t >= h.life && kissAt < 0) love = Math.min(1, love + 0.15); return h.t < h.life; }
      h.vx *= 1 - dt * 1.8; h.vy = h.vy * (1 - dt * 1.8) - 34 * dt; h.x += h.vx * dt; h.y += h.vy * dt; return h.t < h.life;
    });
    if (kissing && Math.random() < dt * 7) hearts.push({ x: mid() + rand(-26, 26) * S.Z, y: ridge() - 40 * S.Z, vx: rand(-18, 18), vy: -rand(30, 66), t: 0, life: rand(1.6, 2.8), r: rand(3, 7) * S.Z, c: pick(REDS) });
    petals.forEach((p, i) => { p.y += p.vy * dt; p.x += Math.sin(S.t * 1.4 + p.p) * 16 * dt; if (p.y > S.H + 8) petals[i] = petal(-8); });
  }

  // ---------- desenho ----------
  // De costas, sentado olhando a lua; andando, de lado.
  function cat(g, c) {
    const kissing = kissAt >= 0 && !c.moving, z = S.Z * 1.42, y = ridge() + 1; g.save(); g.translate(c.x, y); g.lineCap = 'round'; g.lineJoin = 'round';
    if (c.moving) {
      g.scale(z * c.dir, z); const bob = Math.abs(Math.sin(c.walk)) * 1.2; g.translate(0, -bob);
      g.strokeStyle = INK; g.lineWidth = 3.6; for (const [x, p] of [[-11, 0], [-8, 2.6], [8, 1.6], [11, 4.2]]) { const s = Math.sin(c.walk + p) * 4.4; line(g, [[x, -11], [x + s * 0.4, -5], [x + s, bob]]); }
      g.fillStyle = INK; g.beginPath(); g.ellipse(0, -14.5, 15, 6.4, 0, 0, TAU); g.fill(); g.lineWidth = 3.4; g.beginPath(); g.moveTo(-13.5, -16); g.bezierCurveTo(-22, -20, -20, -32, -27 + Math.sin(S.t * 3) * 3, -35); g.stroke();
      dot(g, 16, -22, 7.2, INK); shape(g, [[10.6, -26], [11.4, -34], [16, -28.4]], INK); shape(g, [[16.6, -28.4], [21.6, -34], [21.6, -25]], INK); line(g, [[10.5, -17.5], [17.5, -15.6]], c.collar, 2); dot(g, 18.8, -22.6, 1.1, '#ffe08a');
    } else {
      g.scale(z, z); const lean = kissing ? -c.side * 0.17 : 0, breath = Math.sin(S.t * 1.7 + c.side) * 0.5;
      // O rabo desce pelo telhado; juntos, os dois formam um coração.
      g.beginPath(); const inside = -c.side;
      if (kissing) { const k = clamp((S.t - kissAt - 0.4) / 1.4, 0, 1), s = Math.sin(S.t * 1.6) * 0.8; g.moveTo(c.side * 1, -3); g.bezierCurveTo(c.side * lerp(12, 13, k), 6, c.side * lerp(18, 9.5, k), lerp(24, 27, k) + s, inside * 14.5 * k + c.side * 12 * (1 - k), lerp(20, 34, k) + s); } else { const s = Math.sin(S.t * 1.9 + c.side * 2) * 5; g.moveTo(c.side * 7, -3); g.bezierCurveTo(c.side * 17, 2, c.side * (13 + s * 0.4), 15, c.side * (19 + s), 21); }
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
    const Z = S.Z, y = ridge(), a = mid() - 292 * Z, b = mid() + 292 * Z, foot = S.H; g.fillStyle = '#23102b'; g.beginPath(); g.moveTo(a, y); g.lineTo(b, y); g.lineTo(b + 86 * Z, foot); g.lineTo(a - 86 * Z, foot); g.fill();
    g.strokeStyle = 'rgb(150 60 110 / 0.34)'; g.lineWidth = 1.2 * Z; for (let r = 1; r < 6; r += 1) { const ry = y + r * 14 * Z, ex = r * 14 * 1.16 * Z, n = Math.round((b - a + ex * 2) / (15 * Z)); g.beginPath(); for (let i = 0; i < n; i += 1) { const x = a - ex + i * 15 * Z + (r % 2) * 7 * Z; g.moveTo(x, ry); g.quadraticCurveTo(x + 7.5 * Z, ry + 7 * Z, x + 15 * Z, ry); } g.stroke(); }
    g.strokeStyle = 'rgb(255 170 190 / 0.6)'; g.lineWidth = 1.6 * Z; line(g, [[a, y], [b, y]]); g.fillStyle = '#23102b'; for (const [cx, w, h] of [[a + 40 * Z, 24, 44], [b - 30 * Z, 18, 30]]) { g.fillRect(cx - (w / 2) * Z, y - h * Z, w * Z, h * Z); g.fillRect(cx - (w / 2 + 3) * Z, y - (h + 4) * Z, (w + 6) * Z, 6 * Z); }
    // A chaminé solta corações de fumaça.
    for (let i = 0; i < 3; i += 1) { const k = (S.t * 0.13 + i / 3) % 1; g.globalAlpha = (1 - k) * 0.5 * Math.min(1, k * 6); heart(g, a + (40 + Math.sin(k * 7 + i * 2) * 9) * Z, y - (54 + k * 84) * Z, (4 + k * 6) * Z, '#ff9ebb'); } g.globalAlpha = 1;
  }
  function drawBalloon(g, b) {
    const s = Math.sin(S.t * 1.1 + b.p); g.save(); g.translate(b.x, b.y); g.rotate(s * 0.09); g.globalAlpha = Math.min(1, (S.t - b.born) * 2); g.strokeStyle = 'rgb(255 214 224 / 0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, b.r); g.bezierCurveTo(s * 7, b.r + 14, -s * 8, b.r + 26, s * 4, b.r + 40); g.stroke();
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
  function drawBow(g) {
    const p = pull(); if (p.d < 14) return; const { x0, y0 } = bow, back = p.k * 34;
    // O caminho da flecha.
    const v = 380 + p.k * 720; g.fillStyle = '#ffd6e0'; for (let i = 1; i < 15; i += 1) { const t = i * 0.055, x = x0 + Math.cos(p.a) * v * t, y = y0 + Math.sin(p.a) * v * t + 150 * t * t; g.globalAlpha = 0.75 * (1 - i / 15); dot(g, x, y, 2.6 - i * 0.12); } g.globalAlpha = 1;
    g.save(); g.translate(x0, y0); g.rotate(p.a); g.lineCap = 'round'; g.strokeStyle = '#e2a24b'; g.lineWidth = 5; g.beginPath(); g.moveTo(-8 - p.k * 8, -44 + p.k * 5); g.bezierCurveTo(14, -34, 20, -12, 10, 0); g.bezierCurveTo(20, 12, 14, 34, -8 - p.k * 8, 44 - p.k * 5); g.stroke(); g.strokeStyle = '#ffd9a0'; g.lineWidth = 1.5; g.stroke(); dot(g, 10, 0, 4, '#ff4d6d'); line(g, [[-8 - p.k * 8, -44 + p.k * 5], [-10 - back, 0], [-8 - p.k * 8, 44 - p.k * 5]], '#fff1f4', 1.4); g.restore();
    drawArrow(g, x0 + Math.cos(p.a) * (26 - back), y0 + Math.sin(p.a) * (26 - back), p.a, 38);
  }
  function draw(g) {
    for (const s of stars) { g.globalAlpha = 0.25 + 0.6 * Math.abs(Math.sin(S.t * 0.8 + s.p)); dot(g, s.x, s.y, s.r, '#ffe3ec'); } g.globalAlpha = 1;
    town.draw(g, 0, S.H - town.h);
    const m = moon(), k = kissAt >= 0 ? clamp((S.t - kissAt - 0.8) / 1.6, 0, 1) * clamp((15 - (S.t - kissAt)) / 1.2, 0, 1) : 0;
    // Juntos: a lua acende um coração.
    if (k > 0) { const beat = 1 + Math.max(0, Math.sin(S.t * 3.4)) * 0.05; glow(g, m.x, m.y - 18 * S.Z, 175 * S.Z * beat, '#ff4d7a', 0.5 * k); g.globalAlpha = k * 0.9; heart(g, m.x, m.y - 14 * S.Z, 68 * S.Z * beat * S.ease(k), '#ff5c86'); g.globalAlpha = 1; }
    for (const w of windows) { const on = Math.sin(S.t * 0.12 + w.p) > -0.35; g.globalAlpha = on ? 0.9 : 0.12; g.fillStyle = w.c; g.fillRect(w.x - w.w / 2, w.y, w.w, w.w * 1.3); g.fillStyle = '#331238'; g.fillRect(w.x - 0.6, w.y, 1.2, w.w * 1.3); } g.globalAlpha = 1;
    for (const p of petals) { g.save(); g.translate(p.x, p.y); g.rotate(S.t * 0.9 + p.p); g.scale(1, 0.35 + 0.6 * Math.abs(Math.sin(S.t * 1.3 + p.p))); g.fillStyle = p.c; g.globalAlpha = 0.8; g.beginPath(); g.moveTo(0, p.r); g.quadraticCurveTo(p.r * 1.3, 0, 0, -p.r); g.quadraticCurveTo(-p.r * 1.3, 0, 0, p.r); g.fill(); g.restore(); }
    for (const b of balloons) if (b.y < ridge() - 10) drawBalloon(g, b);
    roof(g); for (const c of cats) cat(g, c);
    drawCupid(g);
    for (const a of arrows) drawArrow(g, a.x, a.y, Math.atan2(a.vy, a.vx));
    for (const h of hearts) { g.globalAlpha = h.gift ? 1 : Math.min(1, (h.life - h.t) * 2.2); if (h.gift) glow(g, h.x, h.y, h.r * 3.4, h.c, 0.7); heart(g, h.x, h.y, h.r, h.c); } g.globalAlpha = 1;
    if (bow) drawBow(g);
  }

  resize();
  return {
    step, draw, resize, over: () => 'crosshair',
    down(x, y) { bow = { x0: x, y0: y }; return true; },
    up(x, y) { if (!bow) return; const p = pull(), { x0, y0 } = bow; bow = null; if (p.d < 14) { cupidShoots(x, y); return; } const v = 380 + p.k * 720; shoot(x0 + Math.cos(p.a) * 20, y0 + Math.sin(p.a) * 20, Math.cos(p.a) * v, Math.sin(p.a) * v); },
    cheer(kind) { const n = kind === 'message' ? 1 : 4; if (balloons.length > 9) for (const b of balloons.slice(0, n > 1 ? 3 : 1)) pop(b); for (let i = 0; i < n; i += 1) balloon(); if (kind === 'live' && kissAt < 0) love = Math.min(1, love + 0.3); },
    state: () => ({ balloons: balloons.map((b) => ({ x: b.x, y: b.y, r: b.r })), arrows: arrows.length, love, popped, kisses, kissing: kissAt >= 0, cats: cats.map((c) => c.x), gap: Math.abs(cats[1].x - cats[0].x), cupid: { x: cupid.x, y: cupid.y } }),
  };
});

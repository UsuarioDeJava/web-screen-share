// Halloween: a casa na colina, no escuro. O mouse é a lanterna: fantasmas e olhos só aparecem na luz, e
// fogem dela. Clicar num fantasma estoura ele em doces, que a abóbora do canto engole; bem alimentada, ela
// chama todos para o baile. Morcegos dormem no alto e voam quando a luz chega, as aranhas sobem na teia,
// uma mão sai do túmulo e, às vezes, a bruxa cruza a lua.
WssFestiveScenes.define('halloween', (S) => {
  const { rand, pick, clamp, lerp, dot, glow, line, shape, layer, TAU } = S;
  const CANDY = ['#ff7a2e', '#b45cff', '#5fe08a', '#ff4d8d', '#ffd23f'], NIGHT = '#130a20', FEAST = 14;
  let land = null, windows = [], graves = [], ghosts = [], bats = [], eyes = [], spiders = [], candies = [], motes = [], fog = [], witch = null, nextWitch = 9, bolt = null, eaten = 0, total = 0, party = -99, laugh = 0, mouth = 0, hand = 0;
  const light = { x: 0, y: 0 };

  const wide = () => S.R - S.L, at = (k) => S.L + wide() * k, soil = () => S.H - 8 * S.Z, big = () => ({ x: S.R - 74 * S.Z, y: soil() - 34 * S.Z, r: 44 * S.Z }), moon = () => ({ x: at(0.7), y: S.H - 236 * S.Z, r: 84 * S.Z });
  const reach = () => 175 * S.K, dancing = () => S.t - party < 11;
  const lit = (x, y) => clamp(1.15 - Math.hypot(x - light.x, y - light.y) / reach(), 0, 1);

  // A mão do zumbi, com o pulso em 0, 0: cada dedo tem duas juntas de tamanho fixo e fecha como garra, um
  // depois do outro.
  const FINGERS = [[-6.4, -25, -0.5, 6.4, 5], [-2.4, -28, -0.2, 7.6, 6], [1.8, -28.4, 0.06, 8, 6.2], [5.8, -26, 0.32, 7, 5.2]]; // [x, y, ângulo, 1ª junta, 2ª junta]
  function zombie(g) {
    const bones = FINGERS.map(([x, y, a, l1, l2], i) => {
      const bend = (0.5 + 0.5 * Math.sin(S.t * 3.4 - i * 0.75)) * 0.95, a1 = a + bend * 0.45, a2 = a1 + 0.12 + bend * 0.85, kx = x + Math.sin(a1) * l1, ky = y - Math.cos(a1) * l1;
      return [[x, y + 3], [kx, ky], [kx + Math.sin(a2) * l2, ky - Math.cos(a2) * l2]];
    });
    const t = 0.25 * Math.sin(S.t * 3.4 - 2.6); bones.push([[5, -17], [10.6, -20.5], [13 + t * 3, -25.5 - t]]);
    const palm = (c, r) => { g.fillStyle = c; g.beginPath(); g.ellipse(0, -20.5, 8 + r, 8.6 + r, 0, 0, TAU); g.fill(); };
    g.lineCap = 'round';
    // O contorno escuro, a pele e, por cima, as juntas e as unhas.
    line(g, [[0.4, 9], [0, -15]], '#40662f', 10.6); palm('#40662f', 1.3); for (const f of bones) line(g, f, '#40662f', 6);
    line(g, [[0.4, 9], [0, -15]], '#7fae5f', 8); palm('#8fbf6d', 0); for (const f of bones) line(g, f, '#8fbf6d', 3.7);
    line(g, [[-3.6, -21], [-0.6, -17.4], [3.4, -18.6]], 'rgb(64 102 47 / 0.6)', 1.1); line(g, [[-2.6, -2], [2.4, -4.2]], 'rgb(64 102 47 / 0.6)', 1.1);
    for (const [, k, tip] of bones) { dot(g, k[0], k[1], 0.95, 'rgb(64 102 47 / 0.65)'); dot(g, tip[0], tip[1], 1.25, '#e6efc4'); }
  }

  function resize() {
    const Z = S.Z, h = 446 * Z, w = S.W, m = moon(), my = m.y - (S.H - h), hx = at(0.62); windows = [];
    land = layer(w, h, (g) => {
      const air = g.createLinearGradient(0, 0, 0, h); air.addColorStop(0, 'rgb(88 40 160 / 0)'); air.addColorStop(0.6, 'rgb(98 44 170 / 0.26)'); air.addColorStop(1, 'rgb(92 170 90 / 0.24)'); g.fillStyle = air; g.fillRect(0, 0, w, h);
      glow(g, m.x, my, m.r * 2.3, '#c9f08a', 0.42); const face = g.createRadialGradient(m.x - m.r * 0.3, my - m.r * 0.3, 4, m.x, my, m.r); face.addColorStop(0, '#fbffdf'); face.addColorStop(1, '#cfe08f'); dot(g, m.x, my, m.r, face); for (const [a, b, r] of [[-0.35, -0.2, 0.2], [0.35, -0.42, 0.13], [0.2, 0.3, 0.17], [-0.5, 0.35, 0.1]]) dot(g, m.x + a * m.r, my + b * m.r, r * m.r, 'rgb(150 170 90 / 0.35)');
      const hill = (c, f) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 8) g.lineTo(x, h - f(x) * Z); g.lineTo(w, h); g.fill(); };
      hill('#2b1a47', (x) => 48 + 88 * Math.exp(-(((x - hx) / (250 * Z)) ** 2)) + Math.sin(x * 0.009 / Z) * 7);
      // A casa torta.
      const y = h - 130 * Z, C = '#170c28', E = '#3c2762', p = (pts, c) => shape(g, pts.map(([a, b]) => [hx + a * Z, y + b * Z]), c), win = (a, b, ww, hh) => { p([[a - ww / 2 - 1.6, b + hh / 2 + 1.6], [a - ww / 2 - 1.6, b - hh / 2], [a, b - hh / 2 - ww * 0.55], [a + ww / 2 + 1.6, b - hh / 2], [a + ww / 2 + 1.6, b + hh / 2 + 1.6]], E); windows.push({ x: hx + a * Z, y: S.H - h + y + b * Z, w: ww * Z, h: hh * Z, p: rand(0, 30), who: windows.length === 2 }); };
      p([[-44, 6], [-41, -44], [34, -47], [38, 6]], C); p([[-52, -41], [-22, -76], [14, -80], [44, -44]], E); p([[-49, -43], [-21, -73], [13, -77], [40, -46]], '#241339');
      p([[20, 6], [22, -84], [49, -86], [53, 6]], C); p([[15, -82], [34, -132], [56, -85]], E); p([[19, -84], [34, -126], [52, -87]], '#241339'); line(g, [[hx + 34 * Z, y - 130 * Z], [hx + 35 * Z, y - 146 * Z]], C, 2 * Z); dot(g, hx + 35 * Z, y - 147 * Z, 2.4 * Z, C);
      p([[-40, -62], [-42, -94], [-30, -95], [-28, -70]], C); p([[-44, -92], [-44, -97], [-28, -98], [-28, -93]], E); p([[-58, 6], [-57, -15], [-20, -17], [-19, 6]], '#1d1032'); p([[-63, -14], [-39, -27], [-15, -16]], E);
      win(-27, -30, 10, 14); win(-3, -31, 10, 14); win(35, -61, 11, 18); win(36, -24, 10, 14); win(-6, -59, 7, 8); p([[-10, 6], [-9, -14], [5, -14], [6, 6]], E); p([[-7.6, 6], [-7, -11.6], [3, -11.6], [3.6, 6]], '#0c0617');
      for (let i = 0; i < 6; i += 1) line(g, [[hx + (-34 + i * 11) * Z, y + 4 * Z], [hx + (-33 + i * 11) * Z, y - 38 * Z]], 'rgb(90 60 140 / 0.25)', 1); g.strokeStyle = 'rgb(210 240 150 / 0.4)'; g.lineWidth = 1.3 * Z; line(g, [[hx + 52 * Z, y - 85 * Z], [hx + 35 * Z, y - 130 * Z]]); line(g, [[hx + 53 * Z, y + 4 * Z], [hx + 49.6 * Z, y - 84 * Z]]);
      // O caminho e a cerca.
      g.fillStyle = 'rgb(150 120 200 / 0.18)'; g.beginPath(); g.moveTo(hx - 6 * Z, y + 6 * Z); g.bezierCurveTo(hx + 40 * Z, y + 44 * Z, hx - 80 * Z, y + 66 * Z, hx - 40 * Z, h); g.lineTo(hx + 16 * Z, h); g.bezierCurveTo(hx - 34 * Z, y + 70 * Z, hx + 70 * Z, y + 42 * Z, hx + 2 * Z, y + 6 * Z); g.fill();
      hill('#1c1030', (x) => 27 + Math.sin(x * 0.007 / Z + 2) * 8 + Math.sin(x * 0.021 / Z) * 2);
      // A árvore seca, onde mora a coruja.
      const tx = at(0.1), branch = (x0, y0, a, len, lw, n) => { const x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len; g.strokeStyle = NIGHT; g.lineWidth = lw; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + rand(-6, 6) * Z, (y0 + y1) / 2 + rand(-5, 5) * Z, x1, y1); g.stroke(); if (n) for (const d of [-0.5, 0.42]) branch(x1, y1, a + d + rand(-0.16, 0.16), len * rand(0.62, 0.8), lw * 0.62, n - 1); };
      branch(tx, h - 18 * Z, -1.5, 74 * Z, 17 * Z, 5); g.strokeStyle = NIGHT; g.lineWidth = 7 * Z; g.beginPath(); g.moveTo(tx, h - 82 * Z); g.quadraticCurveTo(tx + 40 * Z, h - 104 * Z, tx + 92 * Z, h - 100 * Z); g.stroke();
      // Os túmulos.
      graves = []; const n = clamp(Math.round(wide() / 190), 3, 9); for (let i = 0; i < n; i += 1) { const k = 0.18 + (i / n) * 0.66 + rand(-0.02, 0.02), x = at(k), gy = h - rand(17, 24) * Z, q = rand(0.85, 1.15) * Z, a = rand(-0.12, 0.12); graves.push({ x, y: S.H - h + gy }); g.save(); g.translate(x, gy); g.rotate(a); g.scale(q, q); if (i % 3 === 1) { g.fillStyle = '#4c4468'; g.fillRect(-4, -46, 8, 48); g.fillRect(-15, -36, 30, 8); g.fillStyle = 'rgb(200 190 240 / 0.24)'; g.fillRect(-4, -46, 2, 48); g.fillRect(-15, -36, 30, 1.8); } else { g.fillStyle = '#3e3759'; g.beginPath(); g.moveTo(-16, 3); g.lineTo(-16, -26); g.quadraticCurveTo(-16, -42, 0, -42); g.quadraticCurveTo(16, -42, 16, -26); g.lineTo(16, 3); g.fill(); g.fillStyle = '#544b75'; g.beginPath(); g.moveTo(-16, 3); g.lineTo(-16, -26); g.quadraticCurveTo(-16, -42, 0, -42); g.quadraticCurveTo(10, -42, 13, -34); g.quadraticCurveTo(-8, -38, -11, -24); g.lineTo(-11, 3); g.fill(); g.fillStyle = '#2a2342'; g.font = '800 10px Georgia, serif'; g.textAlign = 'center'; g.fillText('RIP', 1, -20); line(g, [[6, -8], [2, -3], [6, 2]], '#2a2342', 1.4); } g.restore(); }
      hill(NIGHT, (x) => 11 + Math.sin(x * 0.012 / Z) * 3); g.strokeStyle = NIGHT; g.lineWidth = 1.7 * Z; for (let x = 0; x < w; x += 6 * Z) { const y0 = h - (10 + Math.sin(x * 0.012 / Z) * 3) * Z; line(g, [[x, y0], [x + rand(-4, 4) * Z, y0 - rand(4, 13) * Z]]); }
    });
    const nb = clamp(Math.round(wide() / 130), 5, 13); if (bats.length !== nb) bats = Array.from({ length: nb }, () => ({ mode: 'sleep', ...perch(), p: rand(0, TAU), t: 0, vx: 0, vy: 0, s: rand(0.8, 1.15) })); else for (const b of bats) if (b.mode === 'sleep') Object.assign(b, perch());
    if (!ghosts.length) ghosts = Array.from({ length: 5 }, () => ghost());
    if (!eyes.length) eyes = Array.from({ length: 7 }, () => pair());
    spiders = [0.3, 0.86].map((k, i) => ({ x: at(k), len: (90 + i * 60) * S.K, a: 0, v: 0, up: 0, p: i * 2 }));
    if (!fog.length) fog = Array.from({ length: 11 }, (_, i) => ({ k: i / 11, y: rand(0, 34), r: rand(90, 170), v: rand(5, 13) * (i % 2 ? 1 : -1), c: i % 3 ? '#8f7cc4' : '#7fae86' }));
    if (!light.x) { light.x = at(0.35); light.y = S.H * 0.6; }
  }
  const top = () => (S.calm ? 106 : 57);
  const perch = () => ({ x: rand(S.L + 30, S.R - 30), y: top() + 1 });
  const ghost = () => ({ x: rand(S.L + 60, S.R - 160), y: S.H - rand(90, 330) * S.Z, p: rand(0, TAU), v: rand(12, 26) * pick([-1, 1]), seen: 0, scare: 0, gone: 0, s: rand(0.85, 1.2), a: 0 });
  const pair = () => ({ x: rand(S.L + 30, S.R - 130), y: S.H - rand(16, 74) * S.Z, open: 0, s: rand(0.7, 1.3), c: pick(['#ffd23f', '#ff7a2e', '#a6ff6b']), t: rand(0, 4), wait: rand(0, 3), p: rand(3, 6) });

  function boo(x, y, n, own) { for (let i = 0; i < n; i += 1) candies.push({ x, y, vx: rand(-190, 190), vy: -rand(120, 360), a: rand(0, TAU), s: rand(-8, 8), c: pick(CANDY), k: Math.floor(rand(0, 3)), t: 0, wait: rand(0.9, 1.9), own }); for (let i = 0; i < 16; i += 1) { const a = (i / 16) * TAU, v = rand(40, 150); motes.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: rand(0.5, 1.1), r: rand(4, 11), c: '#e9e4ff' }); } }
  function fly(b) { if (b.mode === 'fly') return; b.mode = 'fly'; b.t = 0; b.vx = rand(90, 230) * pick([-1, 1]); b.vy = rand(60, 200); }
  function storm() { const x = at(rand(0.2, 0.9)); let bx = x; const pts = [[x, 0]]; for (let y = 0; y < S.H * 0.62; ) { y += rand(24, 58); bx += rand(-34, 34); pts.push([bx, y]); } bolt = { pts, t: 0 }; }
  const caught = (x, y) => ghosts.find((q) => q.gone <= 0 && Math.hypot(q.x - x, q.y - y) < 34 * S.K && q.a > 0.12);

  function step(dt) {
    const m = S.mouse, far = !m.free || S.t - m.at > 14, tx = far ? S.L + wide() * (0.5 + Math.sin(S.t * 0.23) * 0.4) : m.x, ty = far ? S.H * 0.62 + Math.sin(S.t * 0.61) * S.H * 0.16 : m.y, k = Math.min(1, dt * (far ? 1.2 : 16)); light.x += (tx - light.x) * k; light.y += (ty - light.y) * k; light.mine = !far;
    const ball = dancing();
    for (const q of ghosts) {
      if (q.gone > 0) { q.gone -= dt; if (q.gone <= 0) Object.assign(q, ghost()); continue; }
      const l = lit(q.x, q.y); q.a += ((ball ? 0.95 : l * 0.95 + 0.035) - q.a) * Math.min(1, dt * 5);
      if (ball) { const i = ghosts.indexOf(q), a = S.t * 0.9 + (i / ghosts.length) * TAU, b = big(); q.x += (lerp(S.L, S.R, 0.5) + Math.cos(a) * wide() * 0.26 - q.x) * dt * 2.4; q.y += (S.H - 128 * S.Z + Math.sin(a) * 34 * S.Z - Math.abs(Math.sin(S.t * 5 + i)) * 20 - q.y) * dt * 5; q.seen = 0; q.scare = 0; continue; }
      if (l > 0.35 && light.mine) q.seen += dt; else q.seen = Math.max(0, q.seen - dt * 0.6);
      if (q.seen > 1.15 && q.scare <= 0) { q.scare = 1.5; q.seen = 0; const d = Math.sign(q.x - light.x) || 1; q.v = d * rand(16, 26); }
      const run = q.scare > 0 ? 11 : 1; q.scare = Math.max(0, q.scare - dt); q.x += q.v * run * dt; q.y += Math.sin(S.t * 1.3 + q.p) * 13 * dt - (q.scare > 0 ? 34 * dt : 0); if (q.x < S.L - 50) { q.x = S.R + 40; q.y = S.H - rand(90, 330) * S.Z; } if (q.x > S.R + 50) { q.x = S.L - 40; q.y = S.H - rand(90, 330) * S.Z; }
    }
    for (const e of eyes) { e.t += dt; const l = lit(e.x, e.y); if (e.wait > 0) { e.wait -= dt; continue; } if (l > 0.42 || e.t > 11) { e.open -= dt * 7; if (e.open <= 0) { Object.assign(e, pair()); e.t = 0; e.wait = rand(0.8, 3.4); e.open = 0; } } else e.open = Math.min(1, e.open + dt * 2.4); }
    for (const b of bats) {
      b.t += dt; if (b.mode === 'sleep') { if (light.mine && Math.hypot(b.x - light.x, b.y - light.y) < 92 * S.K) { fly(b); for (const o of bats) if (o !== b && Math.abs(o.x - b.x) < 120) fly(o); } continue; }
      b.vx += (Math.sin(S.t * 2.3 + b.p) * 260 - b.vx * 0.5) * dt; b.vy += (Math.cos(S.t * 3.1 + b.p * 2) * 260 - b.vy * 0.8) * dt; if (light.mine) { const dx = b.x - light.x, dy = b.y - light.y, d = Math.hypot(dx, dy); if (d < 130) { b.vx += (dx / d) * 620 * dt; b.vy += (dy / d) * 620 * dt; } }
      if (b.t > 6 && !ball) { const to = b.to || (b.to = perch()), dx = to.x - b.x, dy = to.y - b.y, d = Math.hypot(dx, dy); b.vx += ((dx / (d + 1)) * 230 - b.vx) * dt * 2.6; b.vy += ((dy / (d + 1)) * 230 - b.vy) * dt * 2.6; if (d < 9) { b.mode = 'sleep'; b.x = to.x; b.y = to.y; b.to = null; b.t = 0; } }
      b.x = clamp(b.x + b.vx * dt, S.L + 4, S.R - 4); b.y = clamp(b.y + b.vy * dt, top(), S.H - 60);
    }
    for (const s of spiders) { const l = lit(s.x + Math.sin(s.a) * s.len * (1 - s.up), top() + s.len * (1 - s.up)); s.up += ((l > 0.4 && light.mine ? 0.86 : 0.06 + 0.06 * Math.sin(S.t * 0.7 + s.p)) - s.up) * Math.min(1, dt * (l > 0.4 ? 5 : 0.8)); s.v += (-s.a * 7 - s.v * 0.5 + Math.sin(S.t * 0.8 + s.p) * 0.12) * dt; s.a += s.v * dt; }
    // Os doces quicam um pouco e a abóbora puxa. O passo nunca passa da boca: pulando por cima dela, o doce
    // ia e voltava para sempre.
    const jack = big(), my = jack.y + jack.r * 0.3; let near = 0;
    candies = candies.filter((c) => { c.t += dt; c.a += c.s * dt; if (c.t < c.wait) { c.vy += 720 * dt; c.x += c.vx * dt; c.y += c.vy * dt; if (c.y > soil() && c.vy > 0) { c.y = soil(); c.vy *= -0.45; c.vx *= 0.7; c.s *= 0.6; } return true; } const dx = jack.x - c.x, dy = my - c.y, d = Math.hypot(dx, dy), go = Math.min(d, Math.min(1700, 260 + (c.t - c.wait) * 900) * dt); near = Math.max(near, 1 - d / 420); if (d - go > 20 * S.Z) { c.x += (dx / d) * go; c.y += (dy / d) * go - Math.sin(Math.min(1, d / 200) * Math.PI) * 60 * dt; return true; } eaten += 1; total += 1; laugh = Math.max(laugh, 0.35); if (eaten >= FEAST) { eaten = 0; party = S.t; laugh = 3; for (const b of bats) fly(b); for (const q of ghosts) if (q.gone > 0) { Object.assign(q, ghost()); q.gone = 0; } } return false; });
    laugh = Math.max(0, laugh - dt); mouth += ((laugh > 0 ? 0.55 + 0.45 * Math.abs(Math.sin(S.t * 13)) : near > 0 ? 0.5 + near * 0.5 : 0.12) - mouth) * Math.min(1, dt * 14);
    motes = motes.filter((q) => { q.t += dt; q.vx *= 1 - dt * 2.4; q.vy = q.vy * (1 - dt * 2.4) - 20 * dt; q.x += q.vx * dt; q.y += q.vy * dt; return q.t < q.life; });
    if (graves[1]) { const l = lit(graves[1].x, graves[1].y - 10) > 0.45 && light.mine; hand += ((l ? 1 : 0) - hand) * Math.min(1, dt * (l ? 3.4 : 5)); }
    if (!witch && S.t > nextWitch) witch = { x: S.R + 80, y: S.H - rand(230, 300) * S.Z }; if (witch) { witch.x -= 132 * S.K * dt; if (Math.random() < dt * 34) motes.push({ x: witch.x + 34 * S.K, y: witch.y + 5, vx: rand(10, 50), vy: rand(-10, 26), t: 0, life: rand(0.6, 1.5), r: rand(1.4, 3.2), c: pick(['#ffd23f', '#ff7a2e', '#a6ff6b']) }); if (witch.x < S.L - 90) { witch = null; nextWitch = S.t + rand(24, 44); } }
    if (bolt && (bolt.t += dt) > 0.65) bolt = null;
    for (const f of fog) { f.k += (f.v / Math.max(400, wide())) * dt; if (f.k > 1.12) f.k = -0.12; if (f.k < -0.12) f.k = 1.12; }
  }

  // ---------- desenho ----------
  function drawGhost(g, q) {
    if (q.gone > 0 || q.a < 0.02) return; const u = S.K * q.s, shock = clamp(q.seen * 1.6, 0, 1), run = q.scare > 0, w = S.t * 4 + q.p, ball = dancing(); g.save(); g.translate(q.x, q.y); g.globalAlpha = q.a; glow(g, 0, -4, 54 * u, '#cbbcff', 0.4); g.scale(u * (run ? 1 + 0.14 * Math.sin(S.t * 20) : 1), u * (run ? 0.92 : 1)); g.rotate(run ? clamp(q.v * 0.012, -0.4, 0.4) : ball ? Math.sin(S.t * 5 + q.p) * 0.2 : Math.sin(w * 0.3) * 0.06);
    const body = g.createLinearGradient(0, -28, 0, 28); body.addColorStop(0, '#ffffff'); body.addColorStop(1, 'rgb(190 178 255 / 0.55)'); g.fillStyle = body; g.beginPath(); g.moveTo(-18, 22); g.bezierCurveTo(-23, -6, -19, -29, 0, -29); g.bezierCurveTo(19, -29, 23, -6, 18, 22); for (let i = 0; i < 4; i += 1) { const x = 18 - (i + 1) * 9; g.quadraticCurveTo(x + 4.5, 22 + (i % 2 ? -5 : 9) + Math.sin(w + i * 1.6) * 3.4, x, 22 + Math.sin(w + i) * 1.6); } g.fill();
    for (const d of [-1, 1]) { g.beginPath(); g.ellipse(d * (19 + shock * 3), -2 - shock * 11 - (ball ? Math.abs(Math.sin(S.t * 5 + d)) * 9 : 0), 6.4, 4.4, d * (-0.5 - shock * 0.7), 0, TAU); g.fill(); }
    const look = clamp((light.x - q.x) / 90, -1, 1) * 2.4; dot(g, -5.4 + look, -12, 2.6 + shock * 1.6, '#241540'); dot(g, 5.4 + look, -12, 2.6 + shock * 1.6, '#241540'); dot(g, -4.6 + look, -13, 0.9, '#fff'); dot(g, 6.2 + look, -13, 0.9, '#fff'); dot(g, -10 + look, -7, 2.4, 'rgb(255 140 190 / 0.45)'); dot(g, 10 + look, -7, 2.4, 'rgb(255 140 190 / 0.45)'); g.fillStyle = '#241540'; g.beginPath(); if (shock > 0.2 || run) g.ellipse(look, -3.6, 2.6 + shock * 1.4, 2.6 + shock * 3.4, 0, 0, TAU); else g.arc(look, -6, 3.4, 0.15, Math.PI - 0.15); g.fill(); g.restore(); g.globalAlpha = 1;
  }
  function drawBat(g, b) {
    const u = S.K * b.s; g.save(); g.translate(b.x, b.y); g.scale(u, u); const C = '#5b3b8c', D = '#3a2560';
    if (b.mode === 'sleep') { const s = Math.sin(S.t * 1.1 + b.p) * 0.07; g.rotate(s); line(g, [[-2, 0], [-2, 4]], D, 1.4); line(g, [[2, 0], [2, 4]], D, 1.4); g.fillStyle = D; g.beginPath(); g.ellipse(0, 11, 6.6, 9, 0, 0, TAU); g.fill(); shape(g, [[-6.4, 6], [0, 24], [-1, 5]], C); shape(g, [[6.4, 6], [0, 24], [1, 5]], C); dot(g, 0, 21.5, 4.4, D); shape(g, [[-4, 23], [-4.4, 29], [-0.8, 25]], D); shape(g, [[4, 23], [4.4, 29], [0.8, 25]], D); if (Math.sin(S.t * 0.7 + b.p) > 0.8) { dot(g, -1.6, 21, 0.9, '#ffd23f'); dot(g, 1.6, 21, 0.9, '#ffd23f'); } }
    else { const f = Math.sin(S.t * 19 + b.p); g.rotate(clamp(b.vx * 0.0016, -0.4, 0.4)); g.fillStyle = C; for (const d of [-1, 1]) { g.beginPath(); g.moveTo(0, -3); g.quadraticCurveTo(d * 9, -9 - f * 9, d * 24, -4 - f * 12); g.quadraticCurveTo(d * 20, 1 - f * 5, d * 17, 5 - f * 5); g.quadraticCurveTo(d * 13, 1 - f * 2, d * 9, 6 - f * 2); g.quadraticCurveTo(d * 5, 3, 0, 6); g.fill(); } g.fillStyle = D; g.beginPath(); g.ellipse(0, 1, 4.4, 6.4, 0, 0, TAU); g.fill(); dot(g, 0, -6, 4.2, D); shape(g, [[-4, -7], [-3.6, -13], [-0.6, -9]], D); shape(g, [[4, -7], [3.6, -13], [0.6, -9]], D); dot(g, -1.5, -6.4, 0.95, '#ffd23f'); dot(g, 1.5, -6.4, 0.95, '#ffd23f'); }
    g.restore();
  }
  // A abóbora: os olhos seguem a lanterna e a boca abre para os doces.
  function pumpkin(g, x, y, r, kind, open) {
    const flick = 0.82 + 0.1 * Math.sin(S.t * 9 + x) + 0.08 * Math.sin(S.t * 23 + x), ball = dancing(), hop = ball ? Math.abs(Math.sin(S.t * 6 + kind)) * 9 * S.Z : 0; glow(g, x, y + r * 0.2, r * 3.1, ball ? CANDY[Math.floor(S.t * 4 + kind) % 5] : '#ff8a2e', 0.36 * flick); g.save(); g.translate(x, y - hop); g.scale(r / 40, r / 40); if (kind === 0 && laugh > 0) g.rotate(Math.sin(S.t * 17) * 0.05);
    g.fillStyle = 'rgb(0 0 0 / 0.35)'; g.beginPath(); g.ellipse(0, 33 + (hop / r) * 40, 42, 6, 0, 0, TAU); g.fill();
    for (const [cx, w, c] of [[-24, 17, '#c9551a'], [24, 17, '#c9551a'], [-13, 18, '#e06a1f'], [13, 18, '#e06a1f'], [0, 17, '#f2802b']]) { g.fillStyle = c; g.beginPath(); g.ellipse(cx, 2, w, 31, 0, 0, TAU); g.fill(); } g.strokeStyle = 'rgb(120 40 10 / 0.4)'; g.lineWidth = 1.6; for (const k of [-19, -7.5, 7.5, 19]) { g.beginPath(); g.moveTo(k * 0.6, -28); g.quadraticCurveTo(k * 1.35, 2, k * 0.7, 32); g.stroke(); }
    g.strokeStyle = '#4f7a35'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.moveTo(0, -27); g.quadraticCurveTo(1, -37, 9, -40); g.stroke(); g.strokeStyle = '#6fa04a'; g.lineWidth = 2; g.beginPath(); g.moveTo(9, -33); g.bezierCurveTo(20, -42, 25, -26, 17, -26); g.stroke();
    const inside = `rgb(255 ${Math.round(205 * flick)} 70)`, dx = clamp((light.x - x) / 170, -1, 1) * 3.6, dy = clamp((light.y - y) / 170, -1, 1) * 2.8, eye = (ex) => { g.fillStyle = '#5a1d08'; const t = kind === 1 ? [[ex - 8, -6], [ex + 8, -6], [ex, -17]] : kind === 2 ? [[ex - 7, -15], [ex + 7, -13], [ex + 6, -4], [ex - 6, -4]] : [[ex - 10, -3], [ex + 10, -3], [ex + (ex < 0 ? 5 : -5), -19]]; shape(g, t.map(([a, b]) => [a * 1.05 - ex * 0.05, b - 0.8]), '#5a1d08'); shape(g, t, inside); dot(g, ex + dx, -8 + dy, 2.7, '#3a1206'); }; eye(-14); eye(14); shape(g, [[-3.4, 4], [3.4, 4], [0, -2]], inside);
    const o = 5 + open * 15; g.beginPath(); g.moveTo(-24, 8); g.lineTo(-15, 11); g.lineTo(-11, 16); g.lineTo(-6, 12); g.lineTo(6, 12); g.lineTo(11, 16); g.lineTo(15, 11); g.lineTo(24, 8); g.quadraticCurveTo(17, 13 + o, 8, 14 + o); g.lineTo(4, 10 + o); g.lineTo(-4, 10 + o); g.lineTo(-8, 14 + o); g.quadraticCurveTo(-17, 13 + o, -24, 8); g.fillStyle = inside; g.fill(); g.strokeStyle = '#5a1d08'; g.lineWidth = 1.7; g.stroke(); g.restore();
  }
  function drawWitch(g) {
    const u = S.K * 1.05, y = witch.y + Math.sin(S.t * 1.9) * 9; g.save(); g.translate(witch.x, y); g.rotate(-0.07 + Math.sin(S.t * 1.9 + 1) * 0.05); g.scale(-u, u); const C = '#1a0d2c', R = '#ff7a2e'; g.lineCap = 'round'; line(g, [[-30, 8], [36, 2]], '#8a5a34', 3); shape(g, [[-28, 4], [-28, 13], [-50, 18 + Math.sin(S.t * 9) * 2], [-46, 8], [-52, 3], [-44, 2]], '#c98d3f'); g.fillStyle = C; g.beginPath(); g.moveTo(-14, 8); g.quadraticCurveTo(-13, -13, 2, -18); g.lineTo(9, -14); g.quadraticCurveTo(12, 0, 9, 7); g.fill(); shape(g, [[-10, -4], [-34, -8 + Math.sin(S.t * 8) * 4], [-29, 4], [-12, 7]], '#4b2b7a'); line(g, [[7, -10], [16, -2], [22, 3]], C, 4); dot(g, 22, 3, 2.4, '#a7d67a'); line(g, [[4, 6], [12, 13], [10, 19]], C, 4); shape(g, [[8, 17], [17, 19], [8, 21]], C); dot(g, 8, -21, 6.4, '#a7d67a'); shape(g, [[13, -22], [20.5, -19], [13, -18]], '#a7d67a'); dot(g, 10.4, -22.6, 1, '#1a0d2c'); shape(g, [[2, -20], [-13, -16 + Math.sin(S.t * 7) * 3], [2, -25]], R); shape(g, [[-4, -25], [18, -27.6], [17, -25]], C); shape(g, [[1, -26], [13.6, -27], [2, -44], [-6, -46]], C); line(g, [[1.4, -27.4], [13.4, -28.6]], R, 2.4);
    dot(g, -22, -1, 4.4, '#120820'); dot(g, -17, -7, 3.6, '#120820'); shape(g, [[-20, -9], [-19.4, -14], [-17, -10]], '#120820'); shape(g, [[-16.6, -10], [-14.4, -14], [-14, -8]], '#120820'); dot(g, -15.8, -7.4, 0.8, '#a6ff6b'); line(g, [[-26, 0], [-32, -8 + Math.sin(S.t * 6) * 2]], '#120820', 2); g.restore();
  }
  function sweet(g, c) { g.save(); g.translate(c.x, c.y - 5 * S.K); g.rotate(c.a); g.scale(S.K, S.K); if (c.k === 0) { shape(g, [[-6, 0], [-12, -5], [-12, 5]], c.c); shape(g, [[6, 0], [12, -5], [12, 5]], c.c); dot(g, 0, 0, 6.4, c.c); line(g, [[-3, -4], [3, 4]], 'rgb(255 255 255 / 0.65)', 2); } else if (c.k === 1) { line(g, [[0, 3], [0, 15]], '#fff', 2); dot(g, 0, 0, 7, c.c); g.strokeStyle = 'rgb(255 255 255 / 0.75)'; g.lineWidth = 1.7; g.beginPath(); for (let i = 0; i < 18; i += 1) g.lineTo(Math.cos(i * 0.6) * i * 0.33, Math.sin(i * 0.6) * i * 0.33); g.stroke(); } else { shape(g, [[-6.6, 6], [6.6, 6], [0, -8]], '#ffd23f'); shape(g, [[-4.4, 1.4], [4.4, 1.4], [0, -8]], '#ff7a2e'); shape(g, [[-2, -3.8], [2, -3.8], [0, -8]], '#fff'); } g.restore(); }
  function draw(g) {
    const Z = S.Z; if (bolt) { const k = 1 - bolt.t / 0.65, on = bolt.t < 0.1 || (bolt.t > 0.17 && bolt.t < 0.4); g.fillStyle = `rgb(190 170 255 / ${on ? 0.2 * k : 0})`; g.fillRect(0, 0, S.W, S.H); if (on) { line(g, bolt.pts, 'rgb(190 160 255 / 0.5)', 9); line(g, bolt.pts, '#ffffff', 2.6); } }
    land.draw(g, 0, S.H - land.h);
    if (witch) drawWitch(g);
    for (const w of windows) { const ball = dancing(), on = ball || Math.sin(S.t * 0.5 + w.p) + Math.sin(S.t * 7.3 + w.p * 3) * 0.24 > -0.45; g.fillStyle = ball ? CANDY[Math.floor(S.t * 5 + w.p) % 5] : on ? '#ffb13d' : '#0c0617'; g.beginPath(); g.moveTo(w.x - w.w / 2, w.y + w.h / 2); g.lineTo(w.x - w.w / 2, w.y - w.h / 2); g.quadraticCurveTo(w.x, w.y - w.h / 2 - w.w * 0.7, w.x + w.w / 2, w.y - w.h / 2); g.lineTo(w.x + w.w / 2, w.y + w.h / 2); g.fill(); if (on) glow(g, w.x, w.y, w.w * 2.3, g.fillStyle, 0.4); if (w.who && on) { const k = Math.sin(S.t * 0.35) * w.w * 0.7; g.save(); g.clip(); dot(g, w.x + k, w.y - 1 * Z, 3.4 * Z, '#1a0d2c'); g.fillRect(w.x + k - 3.6 * Z, w.y + 1.6 * Z, 7.2 * Z, 12 * Z); g.restore(); } line(g, [[w.x, w.y - w.h / 2 - w.w * 0.3], [w.x, w.y + w.h / 2]], '#170c28', 1.2 * Z); line(g, [[w.x - w.w / 2, w.y], [w.x + w.w / 2, w.y]], '#170c28', 1.2 * Z); }
    // A coruja no galho.
    const ox = at(0.1) + 74 * Z, oy = S.H - 104 * Z, look = [clamp((light.x - ox) / 200, -1, 1), clamp((light.y - oy) / 200, -1, 1)], blink = S.t % 5 > 4.86; g.save(); g.translate(ox, oy); g.scale(Z, Z); g.fillStyle = '#3a2758'; g.beginPath(); g.ellipse(0, -14, 11, 16, 0, 0, TAU); g.fill(); shape(g, [[-10, -24], [-11, -34], [-3, -28]], '#3a2758'); shape(g, [[10, -24], [11, -34], [3, -28]], '#3a2758'); g.fillStyle = '#5a4384'; g.beginPath(); g.ellipse(0, -8, 6.6, 9, 0, 0, TAU); g.fill(); for (const d of [-1, 1]) { dot(g, d * 4.8, -21, 5.4, '#5a4384'); if (blink) line(g, [[d * 4.8 - 3, -21], [d * 4.8 + 3, -21]], '#ffd23f', 1.5); else { dot(g, d * 4.8, -21, 4, '#ffd23f'); dot(g, d * 4.8 + look[0] * 1.6, -21 + look[1] * 1.6, 1.9, '#1a0d2c'); } } shape(g, [[-1.6, -18], [1.6, -18], [0, -14]], '#ff9a3c'); line(g, [[-4, 1], [-4, 4]], '#ff9a3c', 1.6); line(g, [[4, 1], [4, 4]], '#ff9a3c', 1.6); g.restore();
    // A mão que sai do túmulo.
    if (graves[1] && hand > 0.03) { const q = graves[1], u = Z; g.save(); g.beginPath(); g.rect(q.x - 60 * u, q.y - 120 * u, 130 * u, 121 * u); g.clip(); g.translate(q.x + 27 * u, q.y + 3 * u + (1 - hand) * 38 * u); g.rotate(Math.sin(S.t * 6) * 0.09 * hand); g.scale(u, u); zombie(g); g.restore(); g.fillStyle = '#2a1636'; g.beginPath(); g.moveTo(q.x + 10 * u, q.y + 3 * u); for (const [a, b] of [[15, 3], [19, 6], [24, 4.4], [29, 6.8], [34, 5], [39, 3.2], [44, 0]]) g.lineTo(q.x + a * u, q.y + (3 - b * hand) * u); g.fill(); }
    for (const e of eyes) if (e.open > 0.02) { const s = 3.4 * S.K * e.s, h = e.t % e.p > e.p - 0.13 ? 0.1 : e.open; for (const d of [-1, 1]) { glow(g, e.x + d * s * 1.7, e.y, s * 2.6, e.c, 0.42 * e.open); g.fillStyle = e.c; g.beginPath(); g.ellipse(e.x + d * s * 1.7, e.y, s, s * 0.8 * h, d * 0.25, 0, TAU); g.fill(); dot(g, e.x + d * s * 1.7 + clamp((light.x - e.x) / 260, -1, 1) * s * 0.4, e.y, s * 0.34 * h, '#120820'); } }
    // A luz da lanterna.
    const flick = 1 + Math.sin(S.t * 8.3) * 0.025 + Math.sin(S.t * 21) * 0.015; g.save(); g.globalCompositeOperation = 'lighter'; glow(g, light.x, light.y, reach() * 1.25 * flick, '#ff9b3d', light.mine ? 0.34 : 0.16); glow(g, light.x, light.y, reach() * 0.5 * flick, '#ffe0a0', light.mine ? 0.4 : 0.22); g.restore(); if (!light.mine) { dot(g, light.x, light.y, 3.4 * S.K, '#fff2cf'); }
    for (const q of ghosts) drawGhost(g, q);
    for (const s of spiders) { const l = s.len * (1 - s.up), x = s.x + Math.sin(s.a) * l, y = top() + Math.cos(s.a) * l; line(g, [[s.x, top()], [x, y - 6]], 'rgb(220 210 255 / 0.5)', 1); g.save(); g.translate(x, y); g.scale(S.K, S.K); g.strokeStyle = '#7a5fb0'; g.lineWidth = 1.6; for (const d of [-1, 1]) for (let i = 0; i < 4; i += 1) { const a = -0.7 + i * 0.46, w = Math.sin(S.t * 6 + i * 1.7 + d) * 1.6 * (0.4 + s.up); line(g, [[d * 3, i * 1.4 - 2], [d * 11, -7 + i * 4.4 + w], [d * 14, 1 + i * 4.6 + w]]); } dot(g, 0, 3, 6.6, '#4a3278'); dot(g, 0, -4, 4.4, '#5f4396'); dot(g, -1.7, -4, 1.3, '#a6ff6b'); dot(g, 1.7, -4, 1.3, '#a6ff6b'); g.restore(); }
    for (const b of bats) drawBat(g, b);
    for (const f of fog) glow(g, S.L + f.k * wide(), S.H - (14 + f.y) * Z, f.r * 1.5 * Z, f.c, 0.17, f.r * 0.36 * Z);
    const j = big(); pumpkin(g, j.x - 74 * Z, soil() - 17 * Z, 22 * Z, 1, 0.15); pumpkin(g, j.x + 48 * Z, soil() - 14 * Z, 18 * Z, 2, 0.1); pumpkin(g, j.x, j.y, j.r, 0, mouth);
    for (const c of candies) sweet(g, c);
    for (const q of motes) { g.globalAlpha = Math.max(0, 1 - q.t / q.life) * 0.8; dot(g, q.x, q.y, q.r, q.c); } g.globalAlpha = 1;
  }

  resize();
  const onJack = (x, y) => { const j = big(); return Math.hypot(x - j.x, y - j.y) < j.r * 1.05; };
  return {
    step, draw, resize, over: (x, y) => (caught(x, y) || onJack(x, y) ? 'pointer' : 'crosshair'),
    down(x, y) {
      light.x = x; light.y = y; light.mine = true;
      const q = caught(x, y); if (q) { boo(q.x, q.y, 6); q.gone = rand(4, 8); return true; }
      if (onJack(x, y)) { laugh = 1.6; const j = big(); for (let i = 0; i < 5; i += 1) { const b = bats[i % bats.length]; if (b.mode === 'sleep') { b.x = j.x; b.y = j.y; } fly(b); b.vy = -rand(180, 330); b.vx = -rand(60, 260); b.t = 0; } return true; }
      const s = spiders.find((o) => Math.hypot(x - o.x, y - top() - o.len * (1 - o.up)) < 34); if (s) { s.v += 2.6 * (Math.random() < 0.5 ? -1 : 1); return true; }
      for (let i = 0; i < 6; i += 1) motes.push({ x, y, vx: rand(-60, 60), vy: rand(-80, 10), t: 0, life: rand(0.4, 0.9), r: rand(1.4, 3), c: '#ffd98a' }); return true;
    },
    cheer(kind) { if (kind === 'message') { const b = bats.filter((q) => q.mode === 'sleep').slice(0, 3); for (const q of b) fly(q); laugh = Math.max(laugh, 0.5); } else { storm(); laugh = 1.4; for (const b of bats) fly(b); } },
    state: () => ({ light: { ...light }, ghosts: ghosts.filter((q) => q.gone <= 0).map((q) => ({ x: q.x, y: q.y, a: q.a })), candies: candies.length, sweets: candies.map((c) => ({ x: c.x, y: c.y })), eaten, total, party: dancing(), storm: Boolean(bolt), bats: bats.filter((b) => b.mode === 'fly').length, sleeping: bats.filter((b) => b.mode === 'sleep').map((b) => ({ x: b.x, y: b.y })), hand, witch: witch?.x ?? null, eyes: eyes.filter((e) => e.open > 0.5).length, jack: big(), grave: graves[1] || null }),
  };
});

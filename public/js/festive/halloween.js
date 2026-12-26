// Halloween: a casa na colina, no escuro. O mouse é a lanterna: fantasmas e olhos só aparecem na luz, e
// fogem dela. Clicar num fantasma estoura ele em doces, que a abóbora do canto engole; bem alimentada, ela
// chama todos para o baile. Morcegos dormem no alto e voam quando a luz chega, as aranhas sobem na teia,
// uma mão sai do túmulo e, às vezes, a bruxa cruza a lua.
// Os fantasmas e a fome da abóbora são do mundo da sala (js/fest/halloween.js), os mesmos para todos: cada pessoa
// tem um personagem fantasiado com a lanterna na mão, e o facho de cada um ilumina a cena de todos.
WssFestiveScenes.define('halloween', (S) => {
  const { rand, pick, clamp, lerp, dot, glow, line, shape, layer, seeded, TAU } = S;
  const { drift, SWEETS, STAND } = window.WssFestWorlds.halloween;
  const CANDY = ['#ff7a2e', '#b45cff', '#5fe08a', '#ff4d8d', '#ffd23f'], NIGHT = '#130a20', TIRED = 14;
  let land = null, windows = [], graves = [], bats = [], eyes = [], spiders = [], candies = [], motes = [], fog = [], witch = null, bolt = null, hunger = 0, fat = 0, total = 0, ballEnd = -99, laugh = 0, mouth = 0, hand = 0;
  const light = { x: 0, y: 0 }; // a minha lanterna
  const ghosts = new Map(), beams = new Map(); // os fantasmas, e as lanternas dos outros
  let lamps = [], sent = { t: 0, x: 0, y: 0 }; // lamps: todas as acesas agora
  const newSeed = () => Math.floor(Math.random() * 0x7fffffff);

  const wide = () => S.R - S.L, at = (k) => S.L + wide() * k, soil = () => S.B - 8 * S.Z, feet = () => S.B - 3 * S.Z, moon = () => ({ x: at(0.7), y: S.B - 236 * S.Z, r: 84 * S.Z });
  const big = () => { const r = 44 * (1 + fat * 0.16); return { x: S.R - 74 * S.Z, y: soil() - (r - 10) * S.Z, r: r * S.Z }; }; // a abóbora engorda com os doces
  const scale = () => wide() / 1600, U = () => clamp(scale(), 0.6, 1.3), X = (x) => S.L + x * scale(), Y = (y) => (y / 900) * soil(); // do mundo de todos para a janela
  const named = (id) => { const p = S.room?.people.state().find((o) => o.id === id); return p?.name ? p : null; };
  const reach = () => 175 * S.K, dancing = () => S.clock() < ballEnd; // pelo relógio da sala: num computador lento, acaba junto com os outros
  // O quanto um ponto está na luz de alguém. awake: só as que assustam, de quem está mexendo.
  const lit = (x, y, awake) => { let most = 0; for (const l of lamps) if (!awake || l.awake) most = Math.max(most, 1.15 - Math.hypot(x - l.x, y - l.y) / reach()); return clamp(most, 0, 1); };
  const nearest = (x, y) => lamps.reduce((a, l) => (Math.hypot(l.x - x, l.y - y) < Math.hypot(a.x - x, a.y - y) ? l : a), light);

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

  // Com o mesmo sorteio em todas as telas: a mesma casa, a mesma árvore e os mesmos túmulos.
  function resize() {
    const { rand } = seeded(1031);
    const Z = S.Z, h = 446 * Z, w = S.W, m = moon(), my = m.y - (S.B - h), hx = at(0.62); windows = [];
    land = layer(w, h, (g) => {
      const air = g.createLinearGradient(0, 0, 0, h); air.addColorStop(0, 'rgb(88 40 160 / 0)'); air.addColorStop(0.6, 'rgb(98 44 170 / 0.26)'); air.addColorStop(1, 'rgb(92 170 90 / 0.24)'); g.fillStyle = air; g.fillRect(0, 0, w, h);
      glow(g, m.x, my, m.r * 2.3, '#c9f08a', 0.42); const face = g.createRadialGradient(m.x - m.r * 0.3, my - m.r * 0.3, 4, m.x, my, m.r); face.addColorStop(0, '#fbffdf'); face.addColorStop(1, '#cfe08f'); dot(g, m.x, my, m.r, face); for (const [a, b, r] of [[-0.35, -0.2, 0.2], [0.35, -0.42, 0.13], [0.2, 0.3, 0.17], [-0.5, 0.35, 0.1]]) dot(g, m.x + a * m.r, my + b * m.r, r * m.r, 'rgb(150 170 90 / 0.35)');
      const hill = (c, f) => { g.fillStyle = c; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 8) g.lineTo(x, h - f(x) * Z); g.lineTo(w, h); g.fill(); };
      hill('#2b1a47', (x) => 48 + 88 * Math.exp(-(((x - hx) / (250 * Z)) ** 2)) + Math.sin(x * 0.009 / Z) * 7);
      // A casa torta.
      const y = h - 130 * Z, C = '#170c28', E = '#3c2762', p = (pts, c) => shape(g, pts.map(([a, b]) => [hx + a * Z, y + b * Z]), c), win = (a, b, ww, hh) => { p([[a - ww / 2 - 1.6, b + hh / 2 + 1.6], [a - ww / 2 - 1.6, b - hh / 2], [a, b - hh / 2 - ww * 0.55], [a + ww / 2 + 1.6, b - hh / 2], [a + ww / 2 + 1.6, b + hh / 2 + 1.6]], E); windows.push({ x: hx + a * Z, y: S.B - h + y + b * Z, w: ww * Z, h: hh * Z, p: rand(0, 30), who: windows.length === 2 }); };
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
      graves = []; const n = clamp(Math.round(wide() / 190), 3, 9); for (let i = 0; i < n; i += 1) { const k = 0.18 + (i / n) * 0.66 + rand(-0.02, 0.02), x = at(k), gy = h - rand(17, 24) * Z, q = rand(0.85, 1.15) * Z, a = rand(-0.12, 0.12); graves.push({ x, y: S.B - h + gy }); g.save(); g.translate(x, gy); g.rotate(a); g.scale(q, q); if (i % 3 === 1) { g.fillStyle = '#4c4468'; g.fillRect(-4, -46, 8, 48); g.fillRect(-15, -36, 30, 8); g.fillStyle = 'rgb(200 190 240 / 0.24)'; g.fillRect(-4, -46, 2, 48); g.fillRect(-15, -36, 30, 1.8); } else { g.fillStyle = '#3e3759'; g.beginPath(); g.moveTo(-16, 3); g.lineTo(-16, -26); g.quadraticCurveTo(-16, -42, 0, -42); g.quadraticCurveTo(16, -42, 16, -26); g.lineTo(16, 3); g.fill(); g.fillStyle = '#544b75'; g.beginPath(); g.moveTo(-16, 3); g.lineTo(-16, -26); g.quadraticCurveTo(-16, -42, 0, -42); g.quadraticCurveTo(10, -42, 13, -34); g.quadraticCurveTo(-8, -38, -11, -24); g.lineTo(-11, 3); g.fill(); g.fillStyle = '#2a2342'; g.font = '800 10px Georgia, serif'; g.textAlign = 'center'; g.fillText('RIP', 1, -20); line(g, [[6, -8], [2, -3], [6, 2]], '#2a2342', 1.4); } g.restore(); }
      hill(NIGHT, (x) => 11 + Math.sin(x * 0.012 / Z) * 3); g.strokeStyle = NIGHT; g.lineWidth = 1.7 * Z; for (let x = 0; x < w; x += 6 * Z) { const y0 = h - (10 + Math.sin(x * 0.012 / Z) * 3) * Z; line(g, [[x, y0], [x + rand(-4, 4) * Z, y0 - rand(4, 13) * Z]]); }
    });
    if (!bats.length) bats = Array.from({ length: 11 }, (_, i) => ({ i, n: 0, mode: 'sleep', x: 0, y: 0, p: rand(0, TAU), t: 0, vx: 0, vy: 0, s: rand(0.8, 1.15) })); for (const b of bats) if (b.mode === 'sleep') Object.assign(b, perch(b));
    if (!eyes.length) eyes = Array.from({ length: 7 }, (_, i) => ({ i, epoch: -1, open: 0, x: 0, y: 0, s: 1, c: CANDY[0], p: 4, t: 0 }));
    spiders = [0.3, 0.86].map((k, i) => ({ x: at(k), len: (90 + i * 60) * S.K, a: 0, v: 0, up: 0, p: i * 2 }));
    if (!fog.length) fog = Array.from({ length: 11 }, (_, i) => ({ k: i / 11, y: rand(0, 34), r: rand(90, 170), v: rand(5, 13) * (i % 2 ? 1 : -1), c: i % 3 ? '#8f7cc4' : '#7fae86' }));
    if (!light.x) { light.x = at(0.35); light.y = S.B * 0.6; }
  }
  const top = () => (S.calm ? 106 : 57);
  // Onde o morcego dorme da próxima vez, e os olhos de cada hora: iguais em todas as telas.
  const perch = (b) => ({ x: X(seeded(b.i * 977 + b.n * 131 + 5).rand(40, 1560)), y: top() + 1 });
  function look(e, epoch) { const R = seeded(epoch * 71 + e.i * 7 + 3); Object.assign(e, { epoch, shut: false, open: 0, wx: R.rand(40, 1420), wy: R.rand(16, 74), s: R.rand(0.7, 1.3), c: R.pick(['#ffd23f', '#ff7a2e', '#a6ff6b']), p: R.rand(3, 6) }); }

  // Um fantasma estoura em doces: do número sorteado saem as cores e o caminho de cada um.
  function boo(x, y, n, seed) {
    const R = seeded(seed), u = S.K; for (let i = 0; i < n; i += 1) candies.push({ x, y, vx: R.rand(-190, 190) * u, vy: -R.rand(120, 360) * u, a: R.rand(0, TAU), s: R.rand(-8, 8), c: R.pick(CANDY), k: Math.floor(R.rand(0, 3)), t: 0, wait: R.rand(0.9, 1.9) });
    for (let i = 0; i < 16; i += 1) { const a = (i / 16) * TAU, v = R.rand(40, 150); motes.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: R.rand(0.5, 1.1), r: R.rand(4, 11), c: '#e9e4ff' }); }
  }
  function fly(b, R = S) { if (b.mode === 'fly') return; b.mode = 'fly'; b.t = 0; b.vx = R.rand(90, 230) * (R.rand(0, 1) < 0.5 ? -1 : 1); b.vy = R.rand(60, 200); }
  function storm({ rand } = S) { const x = at(rand(0.2, 0.9)); let bx = x; const pts = [[x, 0]]; for (let y = 0; y < S.H * 0.62; ) { y += rand(24, 58); bx += rand(-34, 34); pts.push([bx, y]); } bolt = { pts, t: 0 }; }
  const caught = (x, y) => [...ghosts.values()].find((q) => q.gone <= 0 && Math.hypot(q.px - x, q.py - y) < 38 * U() && q.a > 0.12);
  // O que o servidor diz de um fantasma: perto do que a conta daqui já dava, ele só é puxado de leve.
  function haunt(id, x, y, v, scare, gone, size, p) {
    const q = ghosts.get(id), fresh = !q || Math.abs(q.x - x) > 160 || Math.abs(q.y - y) > 120 || (q.gone > 0 && !gone);
    if (fresh) ghosts.set(id, { id, x, y, v, scare, gone, s: size, p, a: q && !q.gone ? q.a : 0, seen: 0, px: X(x), py: Y(y) }); else Object.assign(q, { v, scare, gone, x: lerp(q.x, x, 0.4), y: lerp(q.y, y, 0.4) });
  }
  // As lanternas: a minha vai com o mouse; as dos outros chegam da sala; quem ainda não mexeu ilumina o chão na frente.
  function shine(dt) {
    const m = S.mouse, me = S.me(), mine = named(me), idle = !m.free && S.t - m.at > 0.4 || S.t - m.at > TIRED, T = S.t;
    if (mine) { if (m.free) { const k = Math.min(1, dt * 16); light.x += (m.x - light.x) * k; light.y += (m.y - light.y) * k; } light.mine = m.free && T - m.at < TIRED; }
    else { const far = idle, tx = far ? S.L + wide() * (0.5 + Math.sin(S.clock() * 0.23) * 0.4) : m.x, ty = far ? S.B * 0.62 + Math.sin(S.clock() * 0.61) * S.B * 0.16 : m.y, k = Math.min(1, dt * (far ? 1.2 : 16)); light.x += (tx - light.x) * k; light.y += (ty - light.y) * k; light.mine = !far; }
    if (light.mine) { const now = performance.now(), x = Math.round(S.fromX(light.x)), y = Math.round(S.fromY(light.y)); if (now - sent.t > 90 && Math.abs(x - sent.x) + Math.abs(y - sent.y) > 3) { sent = { t: now, x, y }; S.act({ t: 'light', x, y }); } }
    lamps = [{ x: light.x, y: light.y, id: me, awake: light.mine, me: true }];
    if (!S.room) return;
    if (mine) S.hold(me, light.x, light.y);
    for (const p of S.room.people.state()) {
      if (!p.name || p.id === me) continue;
      const b = beams.get(p.id), to = b ? { x: X(b.x), y: Y(b.y) } : { x: X(p.x) + (S.room.people.get(p.id).turn || 1) * 100 * U(), y: feet() - 46 * U() }, l = b || {}, k = l.px === undefined ? 1 : Math.min(1, dt * 12);
      l.px = lerp(l.px ?? to.x, to.x, k); l.py = lerp(l.py ?? to.y, to.y, k); lamps.push({ x: l.px, y: l.py, id: p.id, awake: Boolean(b) && T - b.at < TIRED }); S.hold(p.id, l.px, l.py);
    }
  }

  function step(dt) {
    shine(dt); const ball = dancing(), T = S.clock(), many = [...ghosts.keys()].sort((a, b) => a - b); fat += (hunger - fat) * Math.min(1, dt * 2);
    for (const q of ghosts.values()) {
      drift(q, dt, T); if (q.gone > 0) continue;
      const l = lit(q.px, q.py); q.a += ((ball ? 0.95 : l * 0.95 + 0.035) - q.a) * Math.min(1, dt * 5);
      if (ball) { const i = many.indexOf(q.id), a = T * 0.9 + (i / many.length) * TAU; q.px += (S.L + wide() / 2 + Math.cos(a) * wide() * 0.26 - q.px) * dt * 2.4; q.py += (S.B - 168 * S.Z + Math.sin(a) * 34 * S.Z - Math.abs(Math.sin(T * 5 + i)) * 20 - q.py) * dt * 5; q.seen = 0; continue; }
      q.seen = lit(q.px, q.py, true) > 0.35 ? q.seen + dt : Math.max(0, q.seen - dt * 0.6); const k = Math.min(1, dt * 11), hop = Math.abs(X(q.x) - q.px) > 300 * U(); q.px = hop ? X(q.x) : lerp(q.px, X(q.x), k); q.py = lerp(q.py, Y(q.y), k);
    }
    if (ball) S.room?.people.party();
    for (const e of eyes) {
      const at = T + e.i * 1.7, epoch = Math.floor(at / 9), phase = at - epoch * 9; if (epoch !== e.epoch) look(e, epoch);
      e.t += dt; e.x = X(e.wx); e.y = S.B - e.wy * S.Z; if (lit(e.x, e.y) > 0.42) e.shut = true; e.open = clamp(e.open + (phase > 0.8 && phase < 7.8 && !e.shut ? dt * 2.4 : -dt * 7), 0, 1);
    }
    for (const b of bats) {
      b.t += dt; if (b.mode === 'sleep') { if (lamps.some((l) => l.awake && Math.hypot(b.x - l.x, b.y - l.y) < 92 * S.K)) { const R = seeded(b.i * 31 + b.n); fly(b, R); for (const o of bats) if (o !== b && Math.abs(o.x - b.x) < 120) fly(o, seeded(o.i * 31 + o.n)); } continue; }
      b.vx += (Math.sin(T * 2.3 + b.p) * 260 - b.vx * 0.5) * dt; b.vy += (Math.cos(T * 3.1 + b.p * 2) * 260 - b.vy * 0.8) * dt; const l = nearest(b.x, b.y); { const dx = b.x - l.x, dy = b.y - l.y, d = Math.hypot(dx, dy) || 1; if (l.awake && d < 130) { b.vx += (dx / d) * 620 * dt; b.vy += (dy / d) * 620 * dt; } }
      if (b.t > 6 && !ball) { if (!b.to) { b.n += 1; b.to = perch(b); } const dx = b.to.x - b.x, dy = b.to.y - b.y, d = Math.hypot(dx, dy); b.vx += ((dx / (d + 1)) * 230 - b.vx) * dt * 2.6; b.vy += ((dy / (d + 1)) * 230 - b.vy) * dt * 2.6; if (d < 9) { b.mode = 'sleep'; b.x = b.to.x; b.y = b.to.y; b.to = null; b.t = 0; } }
      b.x = clamp(b.x + b.vx * dt, S.L + 4, S.R - 4); b.y = clamp(b.y + b.vy * dt, top(), S.B - 60);
    }
    for (const s of spiders) { const l = lit(s.x + Math.sin(s.a) * s.len * (1 - s.up), top() + s.len * (1 - s.up)); s.up += ((l > 0.4 ? 0.86 : 0.06 + 0.06 * Math.sin(S.t * 0.7 + s.p)) - s.up) * Math.min(1, dt * (l > 0.4 ? 5 : 0.8)); s.v += (-s.a * 7 - s.v * 0.5 + Math.sin(S.t * 0.8 + s.p) * 0.12) * dt; s.a += s.v * dt; }
    // Os doces quicam um pouco e a abóbora puxa. O passo nunca passa da boca: pulando por cima dela, o doce
    // ia e voltava para sempre.
    const jack = big(), my = jack.y + jack.r * 0.3; let near = 0;
    candies = candies.filter((c) => { c.t += dt; c.a += c.s * dt; if (c.t < c.wait) { c.vy += 720 * dt; c.x += c.vx * dt; c.y += c.vy * dt; if (c.y > soil() && c.vy > 0) { c.y = soil(); c.vy *= -0.45; c.vx *= 0.7; c.s *= 0.6; } return true; } const dx = jack.x - c.x, dy = my - c.y, d = Math.hypot(dx, dy), go = Math.min(d, Math.min(1700, 260 + (c.t - c.wait) * 900) * dt); near = Math.max(near, 1 - d / 420); if (d - go > 20 * S.Z) { c.x += (dx / d) * go; c.y += (dy / d) * go - Math.sin(Math.min(1, d / 200) * Math.PI) * 60 * dt; return true; } total += 1; laugh = Math.max(laugh, 0.35); return false; });
    laugh = Math.max(0, laugh - dt); mouth += ((laugh > 0 ? 0.55 + 0.45 * Math.abs(Math.sin(S.t * 13)) : near > 0 ? 0.5 + near * 0.5 : 0.12) - mouth) * Math.min(1, dt * 14);
    motes = motes.filter((q) => { q.t += dt; q.vx *= 1 - dt * 2.4; q.vy = q.vy * (1 - dt * 2.4) - 20 * dt; q.x += q.vx * dt; q.y += q.vy * dt; return q.t < q.life; });
    if (graves[1]) { const l = lit(graves[1].x, graves[1].y - 10, true) > 0.45; hand += ((l ? 1 : 0) - hand) * Math.min(1, dt * (l ? 3.4 : 5)); }
    // A bruxa passa pela hora do mundo.
    const round = Math.floor(T / 40), late = T - round * 40 - 9; witch = late > 0 && late < 12.4 ? { x: X(1700 - 150 * late), y: S.B - seeded(round * 53 + 11).rand(230, 300) * S.Z } : null;
    if (witch && Math.random() < dt * 34) motes.push({ x: witch.x + 34 * U(), y: witch.y + 5, vx: rand(10, 50), vy: rand(-10, 26), t: 0, life: rand(0.6, 1.5), r: rand(1.4, 3.2), c: pick(['#ffd23f', '#ff7a2e', '#a6ff6b']) });
    if (bolt && (bolt.t += dt) > 0.65) bolt = null;
    for (const f of fog) { f.k += (f.v / Math.max(400, wide())) * dt; if (f.k > 1.12) f.k = -0.12; if (f.k < -0.12) f.k = 1.12; }
  }

  // ---------- desenho ----------
  function drawGhost(g, q) {
    if (q.gone > 0 || q.a < 0.02) return; const u = U() * 1.2 * q.s, shock = clamp(q.seen * 1.6, 0, 1), run = q.scare > 0, w = S.t * 4 + q.p, ball = dancing(); g.save(); g.translate(q.px, q.py); g.globalAlpha = q.a; glow(g, 0, -4, 54 * u, '#cbbcff', 0.4); g.scale(u * (run ? 1 + 0.14 * Math.sin(S.t * 20) : 1), u * (run ? 0.92 : 1)); g.rotate(run ? clamp(q.v * 0.012, -0.4, 0.4) : ball ? Math.sin(S.t * 5 + q.p) * 0.2 : Math.sin(w * 0.3) * 0.06);
    const body = g.createLinearGradient(0, -28, 0, 28); body.addColorStop(0, '#ffffff'); body.addColorStop(1, 'rgb(190 178 255 / 0.55)'); g.fillStyle = body; g.beginPath(); g.moveTo(-18, 22); g.bezierCurveTo(-23, -6, -19, -29, 0, -29); g.bezierCurveTo(19, -29, 23, -6, 18, 22); for (let i = 0; i < 4; i += 1) { const x = 18 - (i + 1) * 9; g.quadraticCurveTo(x + 4.5, 22 + (i % 2 ? -5 : 9) + Math.sin(w + i * 1.6) * 3.4, x, 22 + Math.sin(w + i) * 1.6); } g.fill();
    for (const d of [-1, 1]) { g.beginPath(); g.ellipse(d * (19 + shock * 3), -2 - shock * 11 - (ball ? Math.abs(Math.sin(S.t * 5 + d)) * 9 : 0), 6.4, 4.4, d * (-0.5 - shock * 0.7), 0, TAU); g.fill(); }
    const look = clamp((nearest(q.px, q.py).x - q.px) / 90, -1, 1) * 2.4; dot(g, -5.4 + look, -12, 2.6 + shock * 1.6, '#241540'); dot(g, 5.4 + look, -12, 2.6 + shock * 1.6, '#241540'); dot(g, -4.6 + look, -13, 0.9, '#fff'); dot(g, 6.2 + look, -13, 0.9, '#fff'); dot(g, -10 + look, -7, 2.4, 'rgb(255 140 190 / 0.45)'); dot(g, 10 + look, -7, 2.4, 'rgb(255 140 190 / 0.45)'); g.fillStyle = '#241540'; g.beginPath(); if (shock > 0.2 || run) g.ellipse(look, -3.6, 2.6 + shock * 1.4, 2.6 + shock * 3.4, 0, 0, TAU); else g.arc(look, -6, 3.4, 0.15, Math.PI - 0.15); g.fill(); g.restore(); g.globalAlpha = 1;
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
    const inside = `rgb(255 ${Math.round(205 * flick)} 70)`, who = nearest(x, y), dx = clamp((who.x - x) / 170, -1, 1) * 3.6, dy = clamp((who.y - y) / 170, -1, 1) * 2.8, eye = (ex) => { g.fillStyle = '#5a1d08'; const t = kind === 1 ? [[ex - 8, -6], [ex + 8, -6], [ex, -17]] : kind === 2 ? [[ex - 7, -15], [ex + 7, -13], [ex + 6, -4], [ex - 6, -4]] : [[ex - 10, -3], [ex + 10, -3], [ex + (ex < 0 ? 5 : -5), -19]]; shape(g, t.map(([a, b]) => [a * 1.05 - ex * 0.05, b - 0.8]), '#5a1d08'); shape(g, t, inside); dot(g, ex + dx, -8 + dy, 2.7, '#3a1206'); }; eye(-14); eye(14); shape(g, [[-3.4, 4], [3.4, 4], [0, -2]], inside);
    const o = 5 + open * 15; g.beginPath(); g.moveTo(-24, 8); g.lineTo(-15, 11); g.lineTo(-11, 16); g.lineTo(-6, 12); g.lineTo(6, 12); g.lineTo(11, 16); g.lineTo(15, 11); g.lineTo(24, 8); g.quadraticCurveTo(17, 13 + o, 8, 14 + o); g.lineTo(4, 10 + o); g.lineTo(-4, 10 + o); g.lineTo(-8, 14 + o); g.quadraticCurveTo(-17, 13 + o, -24, 8); g.fillStyle = inside; g.fill(); g.strokeStyle = '#5a1d08'; g.lineWidth = 1.7; g.stroke(); g.restore();
  }
  function drawWitch(g) {
    const u = U() * 1.15, y = witch.y + Math.sin(S.t * 1.9) * 9; g.save(); g.translate(witch.x, y); g.rotate(-0.07 + Math.sin(S.t * 1.9 + 1) * 0.05); g.scale(-u, u); const C = '#1a0d2c', R = '#ff7a2e'; g.lineCap = 'round'; line(g, [[-30, 8], [36, 2]], '#8a5a34', 3); shape(g, [[-28, 4], [-28, 13], [-50, 18 + Math.sin(S.t * 9) * 2], [-46, 8], [-52, 3], [-44, 2]], '#c98d3f'); g.fillStyle = C; g.beginPath(); g.moveTo(-14, 8); g.quadraticCurveTo(-13, -13, 2, -18); g.lineTo(9, -14); g.quadraticCurveTo(12, 0, 9, 7); g.fill(); shape(g, [[-10, -4], [-34, -8 + Math.sin(S.t * 8) * 4], [-29, 4], [-12, 7]], '#4b2b7a'); line(g, [[7, -10], [16, -2], [22, 3]], C, 4); dot(g, 22, 3, 2.4, '#a7d67a'); line(g, [[4, 6], [12, 13], [10, 19]], C, 4); shape(g, [[8, 17], [17, 19], [8, 21]], C); dot(g, 8, -21, 6.4, '#a7d67a'); shape(g, [[13, -22], [20.5, -19], [13, -18]], '#a7d67a'); dot(g, 10.4, -22.6, 1, '#1a0d2c'); shape(g, [[2, -20], [-13, -16 + Math.sin(S.t * 7) * 3], [2, -25]], R); shape(g, [[-4, -25], [18, -27.6], [17, -25]], C); shape(g, [[1, -26], [13.6, -27], [2, -44], [-6, -46]], C); line(g, [[1.4, -27.4], [13.4, -28.6]], R, 2.4);
    dot(g, -22, -1, 4.4, '#120820'); dot(g, -17, -7, 3.6, '#120820'); shape(g, [[-20, -9], [-19.4, -14], [-17, -10]], '#120820'); shape(g, [[-16.6, -10], [-14.4, -14], [-14, -8]], '#120820'); dot(g, -15.8, -7.4, 0.8, '#a6ff6b'); line(g, [[-26, 0], [-32, -8 + Math.sin(S.t * 6) * 2]], '#120820', 2); g.restore();
  }
  function sweet(g, c) { g.save(); g.translate(c.x, c.y - 5 * S.K); g.rotate(c.a); g.scale(S.K, S.K); if (c.k === 0) { shape(g, [[-6, 0], [-12, -5], [-12, 5]], c.c); shape(g, [[6, 0], [12, -5], [12, 5]], c.c); dot(g, 0, 0, 6.4, c.c); line(g, [[-3, -4], [3, 4]], 'rgb(255 255 255 / 0.65)', 2); } else if (c.k === 1) { line(g, [[0, 3], [0, 15]], '#fff', 2); dot(g, 0, 0, 7, c.c); g.strokeStyle = 'rgb(255 255 255 / 0.75)'; g.lineWidth = 1.7; g.beginPath(); for (let i = 0; i < 18; i += 1) g.lineTo(Math.cos(i * 0.6) * i * 0.33, Math.sin(i * 0.6) * i * 0.33); g.stroke(); } else { shape(g, [[-6.6, 6], [6.6, 6], [0, -8]], '#ffd23f'); shape(g, [[-4.4, 1.4], [4.4, 1.4], [0, -8]], '#ff7a2e'); shape(g, [[-2, -3.8], [2, -3.8], [0, -8]], '#fff'); } g.restore(); }
  function draw(g) {
    const Z = S.Z; if (bolt) { const k = 1 - bolt.t / 0.65, on = bolt.t < 0.1 || (bolt.t > 0.17 && bolt.t < 0.4); g.fillStyle = `rgb(190 170 255 / ${on ? 0.2 * k : 0})`; g.fillRect(0, 0, S.W, S.H); if (on) { line(g, bolt.pts, 'rgb(190 160 255 / 0.5)', 9); line(g, bolt.pts, '#ffffff', 2.6); } }
    land.draw(g, 0, S.B - land.h);
    // Com o chat no meio, o chão fica em cima do campo de digitar e some por trás dele.
    if (S.B < S.H - 8) { const deep = g.createLinearGradient(0, S.B, 0, S.B + 46); deep.addColorStop(0, 'rgb(19 10 32 / 0.95)'); deep.addColorStop(1, 'rgb(19 10 32 / 0)'); g.fillStyle = deep; g.fillRect(0, S.B - 0.5, S.W, 47); }
    if (witch) drawWitch(g);
    for (const w of windows) { const ball = dancing(), on = ball || Math.sin(S.t * 0.5 + w.p) + Math.sin(S.t * 7.3 + w.p * 3) * 0.24 > -0.45; g.fillStyle = ball ? CANDY[Math.floor(S.t * 5 + w.p) % 5] : on ? '#ffb13d' : '#0c0617'; g.beginPath(); g.moveTo(w.x - w.w / 2, w.y + w.h / 2); g.lineTo(w.x - w.w / 2, w.y - w.h / 2); g.quadraticCurveTo(w.x, w.y - w.h / 2 - w.w * 0.7, w.x + w.w / 2, w.y - w.h / 2); g.lineTo(w.x + w.w / 2, w.y + w.h / 2); g.fill(); if (on) glow(g, w.x, w.y, w.w * 2.3, g.fillStyle, 0.4); if (w.who && on) { const k = Math.sin(S.t * 0.35) * w.w * 0.7; g.save(); g.clip(); dot(g, w.x + k, w.y - 1 * Z, 3.4 * Z, '#1a0d2c'); g.fillRect(w.x + k - 3.6 * Z, w.y + 1.6 * Z, 7.2 * Z, 12 * Z); g.restore(); } line(g, [[w.x, w.y - w.h / 2 - w.w * 0.3], [w.x, w.y + w.h / 2]], '#170c28', 1.2 * Z); line(g, [[w.x - w.w / 2, w.y], [w.x + w.w / 2, w.y]], '#170c28', 1.2 * Z); }
    // A coruja no galho.
    const ox = at(0.1) + 74 * Z, oy = S.B - 104 * Z, seen = nearest(ox, oy), look = [clamp((seen.x - ox) / 200, -1, 1), clamp((seen.y - oy) / 200, -1, 1)], blink = S.t % 5 > 4.86; g.save(); g.translate(ox, oy); g.scale(Z, Z); g.fillStyle = '#3a2758'; g.beginPath(); g.ellipse(0, -14, 11, 16, 0, 0, TAU); g.fill(); shape(g, [[-10, -24], [-11, -34], [-3, -28]], '#3a2758'); shape(g, [[10, -24], [11, -34], [3, -28]], '#3a2758'); g.fillStyle = '#5a4384'; g.beginPath(); g.ellipse(0, -8, 6.6, 9, 0, 0, TAU); g.fill(); for (const d of [-1, 1]) { dot(g, d * 4.8, -21, 5.4, '#5a4384'); if (blink) line(g, [[d * 4.8 - 3, -21], [d * 4.8 + 3, -21]], '#ffd23f', 1.5); else { dot(g, d * 4.8, -21, 4, '#ffd23f'); dot(g, d * 4.8 + look[0] * 1.6, -21 + look[1] * 1.6, 1.9, '#1a0d2c'); } } shape(g, [[-1.6, -18], [1.6, -18], [0, -14]], '#ff9a3c'); line(g, [[-4, 1], [-4, 4]], '#ff9a3c', 1.6); line(g, [[4, 1], [4, 4]], '#ff9a3c', 1.6); g.restore();
    // A mão que sai do túmulo.
    if (graves[1] && hand > 0.03) { const q = graves[1], u = Z; g.save(); g.beginPath(); g.rect(q.x - 60 * u, q.y - 120 * u, 130 * u, 121 * u); g.clip(); g.translate(q.x + 27 * u, q.y + 3 * u + (1 - hand) * 38 * u); g.rotate(Math.sin(S.t * 6) * 0.09 * hand); g.scale(u, u); zombie(g); g.restore(); g.fillStyle = '#2a1636'; g.beginPath(); g.moveTo(q.x + 10 * u, q.y + 3 * u); for (const [a, b] of [[15, 3], [19, 6], [24, 4.4], [29, 6.8], [34, 5], [39, 3.2], [44, 0]]) g.lineTo(q.x + a * u, q.y + (3 - b * hand) * u); g.fill(); }
    for (const e of eyes) if (e.open > 0.02) { const s = 3.4 * U() * 1.15 * e.s, h = e.t % e.p > e.p - 0.13 ? 0.1 : e.open; for (const d of [-1, 1]) { glow(g, e.x + d * s * 1.7, e.y, s * 2.6, e.c, 0.42 * e.open); g.fillStyle = e.c; g.beginPath(); g.ellipse(e.x + d * s * 1.7, e.y, s, s * 0.8 * h, d * 0.25, 0, TAU); g.fill(); dot(g, e.x + d * s * 1.7 + clamp((nearest(e.x, e.y).x - e.x) / 260, -1, 1) * s * 0.4, e.y, s * 0.34 * h, '#120820'); } }
    // As lanternas: o facho sai da mão de cada um e abre até onde ela aponta.
    const flick = 1 + Math.sin(S.t * 8.3) * 0.025 + Math.sin(S.t * 21) * 0.015; g.save(); g.globalCompositeOperation = 'lighter';
    for (const l of lamps) {
      const p = l.id && named(l.id), h = p && S.tip(l.id, l.x, l.y, 9), k = l.awake ? 1 : 0.55;
      if (h) {
        const d = Math.hypot(l.x - h.x, l.y - h.y), a = Math.atan2(l.y - h.y, l.x - h.x), far = d + reach() * 0.55;
        // Dois cones, um dentro do outro: a borda fica macia, e a ponta some aos poucos.
        if (d > 14) for (const [open, light] of [[0.3, 0.15], [0.21, 0.17]]) {
          const ray = g.createRadialGradient(h.x, h.y, 0, h.x, h.y, far); ray.addColorStop(0, `rgb(255 220 150 / ${light * 1.5 * k})`); ray.addColorStop(clamp(d / far, 0.3, 0.8), `rgb(255 196 120 / ${light * 0.62 * k})`); ray.addColorStop(1, 'rgb(255 180 100 / 0)');
          g.fillStyle = ray; g.beginPath(); g.moveTo(h.x, h.y); g.arc(h.x, h.y, far, a - open, a + open); g.closePath(); g.fill();
        }
        glow(g, h.x, h.y, 17 * U(), '#fff0c8', 0.9 * k);
      }
      const mine = l.me ? 1 : 0.8; glow(g, l.x, l.y, reach() * 1.25 * flick, '#ff9b3d', 0.34 * k * mine); glow(g, l.x, l.y, reach() * 0.5 * flick, '#ffe0a0', 0.4 * k * mine);
    }
    g.restore(); if (!light.mine && !named(S.me())) dot(g, light.x, light.y, 3.4 * S.K, '#fff2cf');
    for (const q of ghosts.values()) drawGhost(g, q);
    for (const s of spiders) { const l = s.len * (1 - s.up), x = s.x + Math.sin(s.a) * l, y = top() + Math.cos(s.a) * l; line(g, [[s.x, top()], [x, y - 6]], 'rgb(220 210 255 / 0.5)', 1); g.save(); g.translate(x, y); g.scale(S.K, S.K); g.strokeStyle = '#7a5fb0'; g.lineWidth = 1.6; for (const d of [-1, 1]) for (let i = 0; i < 4; i += 1) { const a = -0.7 + i * 0.46, w = Math.sin(S.t * 6 + i * 1.7 + d) * 1.6 * (0.4 + s.up); line(g, [[d * 3, i * 1.4 - 2], [d * 11, -7 + i * 4.4 + w], [d * 14, 1 + i * 4.6 + w]]); } dot(g, 0, 3, 6.6, '#4a3278'); dot(g, 0, -4, 4.4, '#5f4396'); dot(g, -1.7, -4, 1.3, '#a6ff6b'); dot(g, 1.7, -4, 1.3, '#a6ff6b'); g.restore(); }
    for (const b of bats) drawBat(g, b);
    for (const f of fog) glow(g, S.L + f.k * wide(), S.B - (14 + f.y) * Z, f.r * 1.5 * Z, f.c, 0.17, f.r * 0.36 * Z);
    S.cast(g, 'draw');
    const j = big(); pumpkin(g, j.x - (30 + j.r / Z) * Z, soil() - 17 * Z, 22 * Z, 1, 0.15); pumpkin(g, j.x + 50 * Z, soil() - 14 * Z, 18 * Z, 2, 0.1); pumpkin(g, j.x, j.y, j.r, 0, mouth);
    for (const c of candies) sweet(g, c);
    for (const q of motes) { g.globalAlpha = Math.max(0, 1 - q.t / q.life) * 0.8; dot(g, q.x, q.y, q.r, q.c); } g.globalAlpha = 1;
    S.cast(g, 'names');
  }

  // ---------- os personagens ----------
  // Pelo nome, cada pessoa ganha uma fantasia: bruxa, vampiro, esqueleto ou abóbora, com detalhes na cor dela. E a lanterna.
  const BLACK = '#4a3584', DARK = '#2e2159', BONE = '#f1ead8';
  const suit = (name) => Math.floor(seeded(S.hash(name)).next() * 4); // 0 bruxa, 1 vampiro, 2 esqueleto, 3 abóbora
  const wear = {
    cheers: true, tall: (look) => [27, 6, 9, 14][suit(look.name)],
    dance: (p) => ({ hop: 0, tilt: Math.sin(S.t * 1.7 + p.seed) * 0.025, up: 0 }),
    sleeve: (c, front) => [front ? c.color : c.dark, front ? '#5a4296' : DARK, front ? BLACK : DARK, front ? '#5f9a45' : '#42702f'][suit(c.name)],
    hand: (c, front) => [front ? '#c7e59a' : '#9dbd74', front ? '#fbf6ff' : '#cfc4de', front ? BONE : '#c9bfa8', front ? '#7dbb5c' : '#5b8f41'][suit(c.name)],
    // A capa da bruxa e do vampiro.
    back(g, { side, name, color, dark, clock, p }) {
      const k = suit(name); if (k > 1) return; const w = Math.sin(clock * 2.6 + p.seed) * 2 + p.moving * 6;
      g.fillStyle = k ? DARK : dark; g.beginPath(); g.moveTo(-9, -37); g.quadraticCurveTo(-side * (17 + w), -20, -side * (17 + w * 1.5), -4); g.quadraticCurveTo(-side * 6, -1, side * 9, -5); g.quadraticCurveTo(side * 14, -22, 9, -37); g.fill();
      g.fillStyle = k ? color : BLACK; g.beginPath(); g.moveTo(-7, -35); g.quadraticCurveTo(-side * (13 + w), -19, -side * (13 + w * 1.4), -6.4); g.quadraticCurveTo(-side * 4, -4, side * 7, -7); g.lineTo(7, -35); g.fill();
      if (k) for (const q of [-1, 1]) shape(g, [[q * 3, -36], [q * 15, -47], [q * 12.6, -32]], q * side > 0 ? color : DARK);
    },
    leg(g, c, k, fx, fy) {
      const front = k * c.side > 0, s = suit(c.name), mx = lerp(k * 4, fx, 0.5), my = lerp(-16, fy, 0.5);
      line(g, [[k * 4, -16], [fx, fy]], s === 3 ? (front ? '#5f9a45' : '#42702f') : front ? BLACK : DARK, 6.6);
      if (s === 0) { g.lineCap = 'butt'; for (const q of [0.2, 0.5, 0.8]) line(g, [[lerp(k * 4, fx, q), lerp(-16, fy, q)], [lerp(k * 4, fx, q + 0.13), lerp(-16, fy, q + 0.13)]], front ? c.color : c.dark, 6.6); g.lineCap = 'round'; }
      if (s === 2) { line(g, [[k * 4, -14], [mx, my]], front ? BONE : '#c9bfa8', 2.2); line(g, [[mx, my + 1.6], [fx, fy - 1]], front ? BONE : '#c9bfa8', 2.2); dot(g, mx, my + 0.6, 1.9, front ? BONE : '#c9bfa8'); }
      g.fillStyle = s === 3 ? '#3f6d2c' : front ? '#6a51ad' : '#43317c'; g.beginPath(); g.ellipse(fx + c.side * 2.4, fy + 1, 6.6, 3.8, 0, 0, TAU); g.fill();
      if (s === 0) { shape(g, [[fx + c.side * 6, fy - 2], [fx + c.side * 12.6, fy - 4.4], [fx + c.side * 8, fy + 3]], front ? '#6a51ad' : '#43317c'); dot(g, fx + c.side * 1, fy - 0.6, 1.5, '#ffd23f'); }
    },
    torso(g, { side, name, color, light, dark, breath }) {
      const s = suit(name), top = -37 + breath * 0.3, body = (w, h) => { g.beginPath(); g.moveTo(-8, top); g.quadraticCurveTo(0, -41, 8, top); g.quadraticCurveTo(12.4, -26, w, h); g.quadraticCurveTo(0, h + 3, -w, h); g.quadraticCurveTo(-12.4, -26, -8, top); };
      if (s === 3) {
        // Vestido de abóbora: os gomos, a carinha e o brilho.
        for (const [x, w, c] of [[-9.6, 7.4, '#c9551a'], [9.6, 7.4, '#c9551a'], [-5, 8, '#e06a1f'], [5, 8, '#e06a1f'], [0, 7.6, '#f2802b']]) { g.fillStyle = c; g.beginPath(); g.ellipse(x, -23.6, w, 13.6, 0, 0, TAU); g.fill(); }
        const q = side * 2.4; shape(g, [[q - 8, -25], [q - 3, -25], [q - 5.5, -29.6]], '#ffd23f'); shape(g, [[q + 8, -25], [q + 3, -25], [q + 5.5, -29.6]], '#ffd23f'); g.fillStyle = '#ffd23f'; g.beginPath(); g.moveTo(q - 8, -21.6); g.lineTo(q - 4, -20); g.lineTo(q - 1.6, -21.8); g.lineTo(q + 1.6, -20); g.lineTo(q + 4, -21.8); g.lineTo(q + 8, -21.6); g.quadraticCurveTo(q, -12, q - 8, -21.6); g.fill(); line(g, [[-9.4, -36.4], [0, -38.4], [9.4, -36.4]], color, 3.4); return;
      }
      if (s === 0) { body(14, -9.6); g.fillStyle = BLACK; g.fill(); g.strokeStyle = color; g.lineWidth = 2.6; g.beginPath(); g.moveTo(-14, -9.8); g.quadraticCurveTo(0, -6.4, 14, -9.8); g.stroke(); line(g, [[-10.6, -21], [10.6, -21]], color, 4); g.strokeStyle = '#ffd23f'; g.lineWidth = 1.7; g.strokeRect(side * 1.6 - 2.8, -23.4, 5.6, 4.8); for (const [x, y] of [[-6, -29], [5, -31], [7, -15], [-8, -14], [0, -12.6]]) dot(g, x, y, 0.9, light); return; }
      body(11.4, -12.4); g.fillStyle = s === 1 ? '#f6f1ff' : BLACK; g.fill();
      if (s === 1) { shape(g, [[-9, -36], [-1.4, -26], [-3.4, -12], [-11.4, -12.4], [-11.6, -24]], '#8e1f3a'); shape(g, [[9, -36], [1.4, -26], [3.4, -12], [11.4, -12.4], [11.6, -24]], '#8e1f3a'); for (const y of [-23, -18.4, -14]) dot(g, 0, y, 1.1, '#ffd23f'); line(g, [[-6, -34], [0, -28.6], [6, -34]], '#ffd23f', 1.1); dot(g, 0, -27.8, 2.8, '#ffd23f'); dot(g, 0, -27.8, 1.7, color); return; }
      // As costelas.
      line(g, [[side * 0.6, -36], [side * 0.6, -14]], BONE, 2.2); g.strokeStyle = BONE; g.lineWidth = 1.9; for (const [y, w] of [[-32.6, 6.6], [-28.4, 7.6], [-24.2, 7]]) { g.beginPath(); g.moveTo(-w, y + 1.8); g.quadraticCurveTo(0, y - 2.4, w, y + 1.8); g.stroke(); } g.beginPath(); g.ellipse(0, -15.6, 6.4, 2.6, 0, 0, Math.PI); g.stroke(); S.heart(g, side * 3.2, -29.6, 2.6, color);
    },
    neck(g, { name, color, dark }) { const s = suit(name); if (s === 1) { shape(g, [[0, 18.5], [-7.4, 14.6], [-7.4, 22.6]], color); shape(g, [[0, 18.5], [7.4, 14.6], [7.4, 22.6]], color); dot(g, 0, 18.5, 2.3, dark); } else if (s === 3) for (const k of [-1, 0, 1]) { g.fillStyle = k ? '#5f9a45' : '#7dbb5c'; g.beginPath(); g.ellipse(k * 7.4, 17.4 - Math.abs(k) * 1.4, 5.6, 3, k * 0.7, 0, TAU); g.fill(); } },
    hat(g, { side, name, color, clock, p }) {
      const s = suit(name), flop = Math.sin(clock * 2.1 + p.seed) * 1.6 + p.moving * side * -4;
      if (s === 0) {
        g.fillStyle = DARK; g.beginPath(); g.ellipse(0, -11.6, 25, 5.8, 0, 0, TAU); g.fill(); g.fillStyle = BLACK; g.beginPath(); g.ellipse(0, -12.6, 25, 5, 0, 0, TAU); g.fill();
        g.beginPath(); g.moveTo(-14, -13); g.quadraticCurveTo(-7, -27, -side * 4, -36); g.quadraticCurveTo(-side * 8 + flop, -45, -side * 15 + flop, -43); g.quadraticCurveTo(-side * 5 + flop * 0.5, -40, side * 5, -29); g.quadraticCurveTo(10, -21, 14, -13); g.quadraticCurveTo(0, -8.6, -14, -13); g.fill();
        g.strokeStyle = color; g.lineWidth = 4.4; g.beginPath(); g.moveTo(-12.6, -15.6); g.quadraticCurveTo(0, -11.4, 12.6, -15.6); g.stroke(); g.strokeStyle = '#ffd23f'; g.lineWidth = 1.8; g.strokeRect(side * 3 - 3, -16.6, 6, 5.4); dot(g, -side * 15 + flop, -42.6, 2, '#ffd23f');
      } else if (s === 1) {
        // O cabelo do vampiro, com o bico na testa.
        g.fillStyle = '#17102a'; g.beginPath(); g.moveTo(-HEAD - 0.6, -2); g.quadraticCurveTo(-HEAD - 2, -20, -6, -21.6); g.quadraticCurveTo(0, -24, 6, -21.6); g.quadraticCurveTo(HEAD + 2, -20, HEAD + 0.6, -2); g.quadraticCurveTo(13, -9, 8, -12.4); g.quadraticCurveTo(3, -13, 0, -6.4); g.quadraticCurveTo(-3, -13, -8, -12.4); g.quadraticCurveTo(-13, -9, -HEAD - 0.6, -2); g.fill();
        g.strokeStyle = 'rgb(150 130 220 / 0.5)'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(-11, -13); g.quadraticCurveTo(-7, -19, 0, -20); g.stroke(); for (const k of [-1, 1]) shape(g, [[k * 3.6, 9.4], [k * 6.4, 9.4], [k * 5, 13.6]], '#ffffff');
      } else if (s === 2) {
        // A caveira na testa, como um boné.
        g.fillStyle = BONE; g.beginPath(); g.moveTo(-17.6, -7); g.quadraticCurveTo(-18.6, -28.6, 0, -29); g.quadraticCurveTo(18.6, -28.6, 17.6, -7); g.quadraticCurveTo(0, -13.6, -17.6, -7); g.fill(); g.fillStyle = 'rgb(120 100 90 / 0.25)'; g.beginPath(); g.ellipse(side * 12, -18, 5, 9, side * 0.4, 0, TAU); g.fill();
        for (const k of [-1, 1]) { g.fillStyle = DARK; g.beginPath(); g.ellipse(k * 6.4, -18.4, 4, 4.6, k * 0.2, 0, TAU); g.fill(); dot(g, k * 6.4 + side, -18, 1.5, color); } shape(g, [[-1.8, -12.8], [1.8, -12.8], [0, -16]], DARK);
      } else {
        for (const [x, w, c] of [[-10, 8.6, '#c9551a'], [10, 8.6, '#c9551a'], [-5, 8.6, '#e06a1f'], [5, 8.6, '#e06a1f'], [0, 8, '#f2802b']]) { g.fillStyle = c; g.beginPath(); g.ellipse(x, -17.4 + Math.abs(x) * 0.16, w, 7.4, 0, Math.PI * 0.98, TAU + 0.06); g.fill(); }
        g.strokeStyle = color; g.lineWidth = 3.4; g.beginPath(); g.moveTo(-17.6, -13); g.quadraticCurveTo(0, -18.6, 17.6, -13); g.stroke(); line(g, [[0, -24], [side * 1.4, -29], [side * 5, -31.6]], '#4f7a35', 4.4); g.fillStyle = '#7dbb5c'; g.beginPath(); g.ellipse(-side * 6, -27, 6, 3, side * 0.5, 0, TAU); g.fill();
      }
    },
    // A lanterna, apontada para onde o mouse da pessoa está.
    prop(g, { p, big: size, color, light }) {
      const held = p.reach || p.last; if (!held || p.arms < 0.05) return; const { dx, dy, far } = window.WssFestPeople.arms(p, held, size), k = p.arms;
      g.save(); g.translate(dx * far * k, -30 + dy * far * k); g.rotate(Math.atan2(dy, dx)); g.fillStyle = '#20183a'; g.fillRect(-7, -2.8, 12, 5.6); g.fillStyle = color; g.fillRect(-5, -2.8, 5, 5.6); shape(g, [[4, -2.8], [9, -5.2], [9, 5.2], [4, 2.8]], light); g.fillStyle = '#fff6d8'; g.fillRect(8.4, -4.8, 1.9, 9.6); g.restore();
    },
  };
  const HEAD = 18;
  function enter(msg) { ghosts.clear(); beams.clear(); for (const q of msg.g || []) haunt(...q); hunger = fat = msg.h || 0; ballEnd = msg.d ? S.clock() + msg.d : -99; light.x ||= at(0.35); }
  function hear(msg) {
    if (msg.bye) beams.delete(msg.bye);
    if (!msg.full) for (const q of msg.g || []) haunt(...q);
    for (const [id, x, y] of msg.l || []) if (id !== S.me()) { const b = beams.get(id) || {}; beams.set(id, Object.assign(b, { x, y, at: S.t })); }
    if (msg.h !== undefined) hunger = msg.h;
    const hidden = document.hidden || document.fullscreenElement; // com a sala escondida, não acumula para a volta
    for (const [kind, ...v] of msg.r || []) {
      if (kind === 'ball') { ballEnd = S.clock() + v[0]; laugh = 3; for (const b of bats) fly(b, seeded(b.i * 31 + b.n)); } else if (hidden) continue;
      else if (kind === 'boo') { const q = ghosts.get(v[0]); boo(q ? q.px : X(v[1]), q ? q.py : Y(v[2]), SWEETS, v[3]); if (q) q.gone = Math.max(q.gone, 0.5); if (v[4]) S.room?.people.jump(v[4]); }
      else if (kind === 'jack') poke(v[0]);
      else if (kind === 'spider') { const o = spiders[v[0]]; if (o) o.v += 2.6 * v[1]; }
      else if (kind === 'puff') puff(S.toX(v[0]), S.toY(v[1]), v[2]);
    }
  }
  // Cutucada, a abóbora ri e solta os morcegos.
  function poke(seed) { const R = seeded(seed), j = big(); laugh = 1.6; for (let i = 0; i < 5; i += 1) { const b = bats[Math.floor(R.rand(0, bats.length))]; if (b.mode === 'sleep') { b.x = j.x; b.y = j.y; } b.to = null; fly(b, R); b.vy = -R.rand(180, 330); b.vx = -R.rand(60, 260); b.t = 0; } }
  function puff(x, y, seed) { const R = seeded(seed); for (let i = 0; i < 6; i += 1) motes.push({ x, y, vx: R.rand(-60, 60), vy: R.rand(-80, 10), t: 0, life: R.rand(0.4, 0.9), r: R.rand(1.4, 3), c: '#ffd98a' }); }

  resize();
  const onJack = (x, y) => { const j = big(); return Math.hypot(x - j.x, y - j.y) < j.r * 1.05; };
  return {
    step, draw, resize, over: (x, y) => (caught(x, y) || onJack(x, y) ? 'pointer' : 'crosshair'),
    down(x, y) {
      light.x = x; light.y = y; light.mine = true;
      const q = caught(x, y), seed = newSeed(); if (q) { S.act({ t: 'boo', g: q.id }); return true; }
      if (onJack(x, y)) { S.act({ t: 'jack', s: seed }); return true; }
      const k = spiders.findIndex((o) => Math.hypot(x - o.x, y - top() - o.len * (1 - o.up)) < 34); if (k >= 0) { S.act({ t: 'spider', k, d: Math.random() < 0.5 ? -1 : 1 }); return true; }
      puff(x, y, seed); S.act({ t: 'puff', x: S.fromX(x), y: S.fromY(y), s: seed }); return true;
    },
    // Uma mensagem: doces de quem escreveu, e uns morcegos acordam; alguém que chega ou entra ao vivo: raio, e todos voam.
    cheer(kind, name, key) {
      const seed = key === undefined ? newSeed() : S.hash(`${kind}|${key}`), R = seeded(seed), by = kind === 'message' && name && S.room?.people.named(name);
      if (by) { boo(X(by.x), feet() - 70 * U(), 3, seed); S.room.people.jump(by.id); }
      if (kind === 'message') { for (const b of bats.filter((q) => q.mode === 'sleep').slice(0, 3)) fly(b, R); laugh = Math.max(laugh, 0.5); } else { storm(R); laugh = 1.4; for (const b of bats) fly(b, R); }
    },
    crowd: {
      wear, feet, enter, hear, to: STAND, stay: 120,
      box: () => ({ left: S.L, top: 0, width: wide(), height: soil() }),
      // Com o chat no meio, o alto tem mensagens: só vale perto da colina.
      near: (y) => !S.calm || y > S.B - 200 * S.Z,
      leave() { ghosts.clear(); beams.clear(); hunger = 0; ballEnd = -99; },
    },
    state: () => ({ light: { ...light }, lamps: lamps.map((l) => ({ id: l.id, x: l.x, y: l.y, awake: l.awake })), ghosts: [...ghosts.values()].filter((q) => q.gone <= 0).map((q) => ({ id: q.id, x: q.px, y: q.py, at: q.x, a: q.a })), candies: candies.length, sweets: candies.map((c) => ({ x: c.x, y: c.y })), hunger, total, party: dancing(), storm: Boolean(bolt), bats: bats.filter((b) => b.mode === 'fly').length, sleeping: bats.filter((b) => b.mode === 'sleep').map((b) => ({ x: b.x, y: b.y })), hand, witch: witch?.x ?? null, eyes: eyes.filter((e) => e.open > 0.5).length, jack: big(), grave: graves[1] || null }),
  };
});

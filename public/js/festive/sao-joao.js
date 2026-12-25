// São João: o arraial em xilogravura de cordel, traço grosso e cor chapada. A quadrilha dança perto da
// fogueira, o sanfoneiro toca e, de vez em quando, passa a cobra e todo mundo pula. O mouse balança as
// bandeirinhas e entorta o fogo; clicar na fogueira aviva a chama, no balão pega e solta, no resto
// estoura pipoca.
WssFestiveScenes.define('sao-joao', (S) => {
  const { rand, pick, clamp, lerp, glow, layer, TAU } = S;
  const INK = '#17100c', PAPER = '#f4e4c1', RED = '#d9412e', OCHRE = '#eaa42f', TEAL = '#2f9285', BLUE = '#3667a6', PINK = '#e0668c';
  const FLAGS = [RED, OCHRE, TEAL, PAPER, BLUE, PINK];
  let land = null, ropes = [], corns = [], sparks = [], notes = [], balloons = [], held = null, flare = 0, wind = 0, jump = 0, snake = null, nextSnake = 16, nextBalloon = 1.5, popped = 0, hx = 0;

  const wide = () => S.R - S.L, soil = () => S.H - 9 * S.Z, fireX = () => S.R - 96 * S.Z, beat = () => S.t * 2.05;

  // ---------- o traço: preto grosso por cima da cor, com um recorte de papel em volta ----------
  let halo = false;
  function ink(g, trace, fill, w = 2.4) {
    g.beginPath(); trace(g); g.lineJoin = 'round'; g.lineCap = 'round';
    if (halo) { g.strokeStyle = PAPER; g.lineWidth = w + 5; g.stroke(); return; }
    if (fill) { g.fillStyle = fill; g.fill(); }
    g.strokeStyle = INK; g.lineWidth = w; g.stroke();
  }
  const poly = (pts) => (g) => { pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
  const path = (pts) => (g) => pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  const oval = (x, y, rx, ry = rx, a = 0) => (g) => { g.moveTo(x + rx * Math.cos(a), y + rx * Math.sin(a)); g.ellipse(x, y, rx, ry, a, 0, TAU); };
  // Riscos de goiva: as linhas que o cordel usa de sombra.
  function cuts(g, pts, w = 1.3, color = INK) { if (halo) return; g.strokeStyle = color; g.lineWidth = w; g.lineCap = 'round'; for (const [a, b, c, d] of pts) { g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); } }
  function cutout(g, paint) { halo = true; paint(); halo = false; paint(); }

  function resize() {
    const Z = S.Z, h = 250 * Z, w = S.W, at = (k) => S.L + wide() * k; hx = S.L + wide() * 0.4;
    land = layer(w, h, (g) => {
      const warm = g.createLinearGradient(0, 0, 0, h); warm.addColorStop(0, 'rgb(230 120 40 / 0)'); warm.addColorStop(1, 'rgb(234 130 44 / 0.3)'); g.fillStyle = warm; g.fillRect(0, 0, w, h);
      const top = (x, a) => h - (a + Math.sin(x * 0.006 / Z + a) * 11 + Math.sin(x * 0.017 / Z) * 3.4) * Z;
      const hill = (a, fill, gap) => {
        ink(g, (c) => { c.moveTo(-9, h + 9); for (let x = -9; x <= w + 9; x += 9) c.lineTo(x, top(x, a)); c.lineTo(w + 9, h + 9); }, fill, 3);
        g.strokeStyle = INK; g.lineCap = 'round'; for (let x = 4; x < w; x += gap * Z) { const y = top(x, a), n = 3 + Math.floor(rand(0, 3)); for (let i = 0; i < n; i += 1) { g.lineWidth = 1.7 - i * 0.24; g.beginPath(); g.moveTo(x + i * 5 * Z, y + (7 + i * 7) * Z); g.lineTo(x + (i * 5 + rand(9, 20)) * Z, y + (9 + i * 7) * Z); g.stroke(); } }
      };
      hill(70, TEAL, 47);
      // A igrejinha enfeitada.
      const cx = at(0.27), cy = top(cx, 70) + 6 * Z, u = Z; ink(g, poly([[cx - 22 * u, cy], [cx - 22 * u, cy - 38 * u], [cx, cy - 58 * u], [cx + 22 * u, cy - 38 * u], [cx + 22 * u, cy]]), PAPER, 2.8); ink(g, poly([[cx - 27 * u, cy - 35 * u], [cx, cy - 63 * u], [cx + 27 * u, cy - 35 * u], [cx, cy - 56 * u]]), RED, 2.4); ink(g, (c) => { c.moveTo(cx - 7 * u, cy); c.lineTo(cx - 7 * u, cy - 15 * u); c.arc(cx, cy - 15 * u, 7 * u, Math.PI, 0); c.lineTo(cx + 7 * u, cy); }, INK, 2); ink(g, oval(cx, cy - 36 * u, 4.6 * u), OCHRE, 2); for (const [c, lw] of [[PAPER, 7], [INK, 3]]) { g.strokeStyle = c; g.lineWidth = lw * u; g.beginPath(); g.moveTo(cx, cy - 63 * u); g.lineTo(cx, cy - 79 * u); g.moveTo(cx - 6 * u, cy - 73 * u); g.lineTo(cx + 6 * u, cy - 73 * u); g.stroke(); }
      hill(38, OCHRE, 39);
      // Mandacarus e uma casa de taipa.
      const cactus = (x, k) => { const y = top(x, 38) + 6 * Z, q = k * Z; const arm = (pts) => { g.lineJoin = 'round'; g.lineCap = 'round'; for (const [c, lw] of [[INK, 15], ['#3f7d3a', 9.6]]) { g.strokeStyle = c; g.lineWidth = lw * q; g.beginPath(); path(pts.map(([a, b]) => [x + a * q, y + b * q]))(g); g.stroke(); } }; arm([[0, 0], [0, -62]]); arm([[0, -22], [18, -25], [18, -46]]); arm([[0, -32], [-16, -34], [-16, -56]]); g.strokeStyle = INK; g.lineWidth = 1.1; for (let i = 0; i < 9; i += 1) { g.beginPath(); g.moveTo(x - 1.6 * q, y - (6 + i * 6.6) * q); g.lineTo(x + 1.6 * q, y - (9 + i * 6.6) * q); g.stroke(); } ink(g, oval(x, y - 68 * q, 3.6 * q), PINK, 1.6); };
      cactus(at(0.06), 1); cactus(at(0.115), 0.66); cactus(at(0.62), 0.82);
      const bx = at(0.8), by = top(bx, 38) + 8 * Z; ink(g, poly([[bx - 38 * u, by], [bx - 38 * u, by - 30 * u], [bx + 38 * u, by - 30 * u], [bx + 38 * u, by]]), '#c9713d', 2.8); for (let i = 0; i < 5; i += 1) cuts(g, [[bx + (-34 + i * 15) * u, by - 26 * u, bx + (-30 + i * 15) * u, by - 3 * u]], 1.1); ink(g, poly([[bx - 47 * u, by - 28 * u], [bx - 30 * u, by - 53 * u], [bx + 30 * u, by - 53 * u], [bx + 47 * u, by - 28 * u]]), PAPER, 2.8); for (let i = 0; i < 11; i += 1) cuts(g, [[bx + (-27 + i * 5.4) * u, by - 50 * u, bx + (-41 + i * 8.2) * u, by - 31 * u]], 1.2); ink(g, poly([[bx - 6 * u, by], [bx - 6 * u, by - 21 * u], [bx + 7 * u, by - 21 * u], [bx + 7 * u, by]]), INK, 1); ink(g, poly([[bx + 16 * u, by - 12 * u], [bx + 16 * u, by - 22 * u], [bx + 27 * u, by - 22 * u], [bx + 27 * u, by - 12 * u]]), '#ffdf7a', 2);
      hill(13, PAPER, 26);
    });
    // As cordas de bandeirinhas, uma embaixo da outra.
    // Com o chat no meio, uma só e quase reta, para não passar atrás das mensagens.
    const y0 = (S.calm ? 108 : 64), low = S.calm ? 0.3 : 1, n = Math.max(9, Math.round(wide() / 40)); ropes = (S.calm ? [0] : [0, 1]).map((r) => ({ y: y0 + r * 40, nodes: Array.from({ length: n + 1 }, (_, i) => { const k = i / n, x = lerp(S.L - 12, S.R + 12, k), y = y0 + r * 40 + Math.sin(k * Math.PI * 3) ** 2 * (54 + r * 12) * low; return { x, y, px: x, py: y, pin: i % Math.round(n / 3) === 0 || i === n, a: 0, v: 0, c: FLAGS[(i + r * 2) % FLAGS.length] }; }), len: 0 }));
    for (const r of ropes) for (const q of r.nodes) if (q.pin) { q.y = r.y; q.py = q.y; }
    for (const r of ropes) r.len = r.nodes.slice(1).map((q, i) => Math.hypot(q.x - r.nodes[i].x, q.y - r.nodes[i].y));
  }

  function pop(x, y, n = 8, power = 1) { popped += n; for (let i = 0; i < n; i += 1) corns.push({ x: x + rand(-5, 5), y: y + rand(-5, 5), vx: rand(-170, 170) * power, vy: -rand(140, 400) * power, a: rand(0, TAU), s: rand(-9, 9), r: rand(5, 8.4) * S.K, k: Math.floor(rand(0, 3)), life: rand(7, 11) }); if (corns.length > 130) corns.splice(0, corns.length - 130); }
  function ember(n, power = 1) { for (let i = 0; i < n; i += 1) sparks.push({ x: fireX() + rand(-22, 22) * S.Z, y: soil() - rand(20, 70) * S.Z, vx: rand(-34, 34) * power, vy: -rand(60, 210) * power, t: 0, life: rand(0.7, 2), r: rand(1.6, 3.6), c: pick([OCHRE, '#ffdf7a', RED]) }); }
  function balloon(x = rand(S.L + 60, S.R - 160)) { if (balloons.length < 5) balloons.push({ x, y: S.H - 60 * S.Z, vx: 0, vy: -26, r: rand(17, 25) * S.K, kind: Math.floor(rand(0, 3)), c: [pick([RED, BLUE, TEAL]), pick([OCHRE, PAPER, PINK])], p: rand(0, TAU) }); }
  const balloonAt = (x, y) => balloons.find((b) => Math.hypot(b.x - x, b.y - y) < b.r * 1.5);
  const nearFire = (x, y) => Math.abs(x - fireX()) < 58 * S.Z && y > soil() - 135 * S.Z;
  const under = (x, y0, y1) => { for (const s of S.tops) if (x >= s.x0 && x <= s.x1 && y0 <= s.y + 3 && y1 >= s.y) return s.y; return y1 >= soil() ? soil() + 2 : null; };

  function step(dt) {
    const m = S.mouse, live = m.free && S.t - m.at < 0.2;
    flare = Math.max(0, flare - dt * 0.55); jump = Math.max(0, jump - dt * 1.4);
    const blow = live && Math.hypot(m.x - fireX(), m.y - (soil() - 50 * S.Z)) < 190 * S.Z ? clamp(m.vx / 700, -1.2, 1.2) : 0; wind += (blow + Math.sin(S.t * 0.7) * 0.16 - wind) * Math.min(1, dt * 5);
    if (Math.random() < dt * (7 + flare * 40)) ember(1);
    if (Math.random() < dt * 0.24) pop(fireX(), soil() - 40 * S.Z, 2, 0.8);
    if (S.t > nextBalloon) { balloon(); nextBalloon = S.t + rand(9, 16); }
    if (Math.random() < dt * 1.5) notes.push({ x: fireX() - 104 * S.Z, y: soil() - 52 * S.Z, t: 0, k: Math.floor(rand(0, 2)), p: rand(0, TAU) });
    notes = notes.filter((n) => { n.t += dt; n.y -= 30 * dt; n.x += Math.sin(n.t * 3 + n.p) * 20 * dt; return n.t < 2.4; });
    // "Olha a cobra!": ela atravessa e a quadrilha pula quando passa.
    if (!snake && S.t > nextSnake) { const d = Math.random() < 0.5 ? 1 : -1; snake = { x: d > 0 ? S.L - 90 : S.R + 90, d }; }
    if (snake) { snake.x += snake.d * 118 * S.K * dt; if (Math.abs(snake.x - hx) < 190 * S.K) jump = 1; if (snake.d > 0 ? snake.x > S.R + 130 : snake.x < S.L - 130) { snake = null; nextSnake = S.t + rand(24, 42); } }
    // Cordas e bandeirinhas.
    for (const r of ropes) {
      for (const q of r.nodes) {
        const vx = (q.x - q.px) * 0.97, vy = (q.y - q.py) * 0.97; q.px = q.x; q.py = q.y;
        if (!q.pin) { q.x += vx + Math.sin(S.t * 0.9 + q.x * 0.01) * 5 * dt * dt * 60; q.y += vy + 520 * dt * dt; if (live) { const dx = q.x - m.x, dy = q.y + 12 - m.y, d = Math.hypot(dx, dy); if (d < 46) { const k = (1 - d / 46) * dt; q.x += m.vx * k * 0.4 + (dx / (d + 1)) * 60 * k; q.y += m.vy * k * 0.4 + (dy / (d + 1)) * 60 * k; q.v += m.vx * 0.02 * k * 30; } } }
        const swing = clamp((q.x - q.px) / dt / 160, -1.4, 1.4); q.v += (-q.a * 46 - swing * 16 + Math.sin(S.t * 1.7 + q.x * 0.02) * 2.4) * dt; q.v *= 1 - Math.min(0.9, dt * 2.6); q.a = clamp(q.a + q.v * dt, -1.5, 1.5);
      }
      for (let pass = 0; pass < 4; pass += 1) for (let i = 0; i < r.nodes.length - 1; i += 1) { const a = r.nodes[i], b = r.nodes[i + 1], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, k = (d - r.len[i]) / d, wa = a.pin ? 0 : b.pin ? 1 : 0.5, wb = b.pin ? 0 : a.pin ? 1 : 0.5; a.x += dx * k * wa; a.y += dy * k * wa; b.x -= dx * k * wb; b.y -= dy * k * wb; }
    }
    corns = corns.filter((c) => {
      c.life -= dt; if (c.rest) return c.life > 0;
      c.vy += 760 * dt; const y0 = c.y; c.x += c.vx * dt; c.y += c.vy * dt; c.a += c.s * dt;
      const top = c.vy > 0 ? under(c.x, y0, c.y) : null; if (top !== null) { c.y = top - c.r * 0.5; if (c.vy > 130) { c.vy *= -0.42; c.vx *= 0.6; c.s *= 0.6; } else c.rest = true; }
      return c.life > 0;
    });
    sparks = sparks.filter((s) => { s.t += dt; s.vx += (Math.sin(S.t * 4 + s.y * 0.05) * 60 + wind * 190) * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vy *= 1 - dt * 0.7; return s.t < s.life; });
    if (held) { held.vx = lerp(held.vx, clamp((m.x - held.x) * 9, -700, 700), 0.5); held.vy = lerp(held.vy, clamp((m.y - held.y) * 9, -700, 700), 0.5); }
    for (const b of balloons) { if (b !== held) { b.vx += (Math.sin(S.t * 0.5 + b.p) * 12 - b.vx) * dt * 0.8; b.vy += (-24 - b.vy) * dt * 0.8; if (b.x < S.L + 10 || b.x > S.R - 10) b.vx += (b.x < S.L + 10 ? 90 : -90) * dt; } b.x += b.vx * dt; b.y += b.vy * dt; }
    balloons = balloons.filter((b) => b === held || b.y > -70);
  }

  // ---------- gente ----------
  const SKIN = ['#b5733f', '#d99a63', '#8a5230'];
  function man(g, o) {
    const s = Math.sin(o.p), up = Math.abs(s) * 3 + o.up; g.translate(0, -up);
    ink(g, poly([[-7, -25], [7, -25], [9 + s * 5, -3 + up * 0.7], [3 + s * 5, -2 + up * 0.7], [0, -17], [-3 - s * 5, -2 + up * 0.7], [-9 - s * 5, -3 + up * 0.7]]), BLUE); ink(g, poly([[-6, -15], [-2, -16], [-2, -11], [-6, -10]]), OCHRE, 1.4);
    ink(g, poly([[2 + s * 5, -3 + up * 0.7], [10 + s * 5, -4 + up * 0.7], [13 + s * 5, up * 0.7], [2 + s * 5, up * 0.7]]), INK, 1.6); ink(g, poly([[-10 - s * 5, -4 + up * 0.7], [-3 - s * 5, -3 + up * 0.7], [-1 - s * 5, up * 0.7], [-10 - s * 5, up * 0.7]]), INK, 1.6);
    ink(g, poly([[-8, -45], [8, -45], [8, -24], [-8, -24]]), o.shirt); if (!halo) { g.save(); g.beginPath(); g.rect(-7, -44, 14, 19); g.clip(); cuts(g, [[-3.5, -45, -3.5, -24], [3.5, -45, 3.5, -24], [-8, -38, 8, -38], [-8, -31, 8, -31]], 1.6, PAPER); g.restore(); }
    ink(g, path([[7, -42], [14, -36 - o.arm * 3], [19, -39 - o.arm * 9]]), null, 4.4); if (!halo) { g.strokeStyle = o.skin; g.lineWidth = 2.2; g.beginPath(); path([[7, -42], [14, -36 - o.arm * 3], [19, -39 - o.arm * 9]])(g); g.stroke(); }
    ink(g, oval(1, -52, 7.4), o.skin); ink(g, path([[7.6, -53], [10.6, -50.6], [7.2, -49.6]]), o.skin, 1.8); if (!halo) { g.fillStyle = PAPER; g.beginPath(); g.ellipse(3.6, -54, 2.3, 2, 0, 0, TAU); g.fill(); g.fillStyle = INK; g.beginPath(); g.arc(4.2, -54, 1.2, 0, TAU); g.fill(); g.beginPath(); g.moveTo(1.6, -49.6); g.quadraticCurveTo(5, -51.6, 8.6, -48.8); g.quadraticCurveTo(5, -48.4, 1.6, -49.6); g.fill(); }
    ink(g, poly([[-13, -57], [-16, -59.6], [-6, -59.6], [-4, -68], [6, -68], [8, -59.6], [17, -60], [14, -56.4], [9, -57.6], [4, -56], [-2, -57.6], [-8, -56]]), OCHRE); cuts(g, [[-3, -65, 4, -65], [-3.6, -62, 5, -62]], 1.1); if (!halo) { g.strokeStyle = RED; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-5.4, -60.6); g.lineTo(7.4, -60.6); g.stroke(); }
  }
  function woman(g, o) {
    const s = Math.sin(o.p + 1.2), up = Math.abs(s) * 3 + o.up, w = 14 + o.spin * 9 + Math.abs(s) * 2; g.translate(0, -up); g.scale(-1, 1);
    ink(g, path([[-3, -8], [-3 - s * 3, up * 0.8]]), null, 3.4); ink(g, path([[3, -8], [3 + s * 3, up * 0.8]]), null, 3.4);
    ink(g, (c) => { c.moveTo(-5.4, -28); c.lineTo(5.4, -28); c.quadraticCurveTo(w * 0.7, -17, w, -7); for (let i = 0; i < 5; i += 1) { const x = w - ((i + 1) * 2 * w) / 5; c.quadraticCurveTo(x + w / 5, -2, x, -7); } c.quadraticCurveTo(-w * 0.7, -17, -5.4, -28); }, o.dress); if (!halo) { g.fillStyle = PAPER; for (const [x, y] of [[-4, -22], [3, -20], [-7, -14], [0, -14], [7, -13]]) { g.beginPath(); g.arc(x * (w / 14), y, 1.5, 0, TAU); g.fill(); } } ink(g, path([[-w * 0.86, -10.4], [w * 0.86, -10.4]]), null, 1.6);
    ink(g, poly([[-6, -44], [6, -44], [5.4, -27.5], [-5.4, -27.5]]), o.dress); ink(g, oval(-7, -42, 4), PAPER, 1.8); ink(g, oval(7, -42, 4), PAPER, 1.8);
    ink(g, path([[7, -40], [14, -36 - o.arm * 3], [19, -39 - o.arm * 9]]), null, 4.2); if (!halo) { g.strokeStyle = o.skin; g.lineWidth = 2.1; g.beginPath(); path([[7, -40], [14, -36 - o.arm * 3], [19, -39 - o.arm * 9]])(g); g.stroke(); }
    for (const k of [-1, 1]) { ink(g, (c) => { c.moveTo(k * 6, -54); c.quadraticCurveTo(k * 14 + s * 2, -50, k * 11 + s * 3, -40 - o.spin * 6); }, null, 5); ink(g, oval(k * 11 + s * 3, -39 - o.spin * 6, 2.4), RED, 1.4); }
    ink(g, oval(0, -51, 7.2), o.skin); ink(g, (c) => { c.moveTo(-7.4, -51); c.quadraticCurveTo(-8, -61, 0, -60.4); c.quadraticCurveTo(8, -61, 7.4, -51); c.quadraticCurveTo(3, -57, -7.4, -51); }, INK, 1.4); if (!halo) { g.fillStyle = PAPER; g.beginPath(); g.ellipse(3.4, -51.6, 2.2, 1.9, 0, 0, TAU); g.fill(); g.fillStyle = INK; g.beginPath(); g.arc(4, -51.6, 1.1, 0, TAU); g.fill(); for (const x of [0.4, 2.6, 5]) { g.beginPath(); g.arc(x, -48.4, 0.55, 0, TAU); g.fill(); } g.fillStyle = RED; g.beginPath(); g.arc(3.4, -46.2, 1.4, 0, TAU); g.fill(); }
    ink(g, poly([[0, -61], [-6, -65], [-5, -58]]), RED, 1.6); ink(g, poly([[0, -61], [6, -65], [5, -58]]), RED, 1.6);
  }
  // Os pares: vão e voltam, rodam a dama e trocam de lado.
  function couples(g) {
    const n = wide() > 900 ? 4 : wide() > 620 ? 3 : 2, b = beat(), phrase = (b / 8) % 2, spin = phrase > 1 ? Math.sin((phrase - 1) * Math.PI) : 0, shift = Math.sin((b / 8) * Math.PI) * 24;
    for (let i = 0; i < n; i += 1) {
      const x = hx + (i - (n - 1) / 2) * 88 * S.K + shift * S.K, up = jump * Math.abs(Math.sin(S.t * 8 + i * 0.7)) * 24, u = S.K * 1.06, turn = Math.cos(spin * Math.PI * 2), y = soil() + (i % 2) * 3 * S.Z;
      g.save(); g.translate(x - 17 * u, y); g.scale(u, u); cutout(g, () => { g.save(); man(g, { p: b * Math.PI + i, up, arm: spin, shirt: [RED, TEAL, OCHRE, PINK][i], skin: SKIN[i % 3] }); g.restore(); }); g.restore();
      g.save(); g.translate(x + 17 * u, y); g.scale(u * (Math.abs(turn) < 0.18 ? 0.18 * (Math.sign(turn) || 1) : turn), u); cutout(g, () => { g.save(); woman(g, { p: b * Math.PI + i, up: up * 1.1, arm: spin, spin: Math.abs(spin), dress: [OCHRE, RED, BLUE, TEAL][i], skin: SKIN[(i + 1) % 3] }); g.restore(); }); g.restore();
    }
  }
  function player(g) {
    const u = S.K * 1.08, x = fireX() - 104 * S.Z, squeeze = 0.5 + 0.5 * Math.sin(beat() * Math.PI), tap = Math.max(0, Math.sin(beat() * TAU)) * 3; g.save(); g.translate(x, soil() + 1); g.scale(u, u);
    cutout(g, () => {
      ink(g, poly([[-10, -15], [12, -15], [15, 0], [10, 0], [8, -9], [-6, -9], [-8, 0], [-13, 0]]), '#8a5230'); ink(g, poly([[-8, -22], [8, -23], [20, -16], [20, -2 - tap], [14, -2 - tap], [13, -12], [-8, -13]]), TEAL); ink(g, poly([[13, -3 - tap], [23, -4 - tap], [24, 0 - tap], [13, 0 - tap]]), INK, 1.6);
      ink(g, poly([[-9, -44], [8, -44], [9, -21], [-9, -21]]), PAPER); cuts(g, [[-6, -40, -6, -24], [6, -40, 6, -24]], 1.2);
      // A sanfona abre e fecha.
      const w = 9 + squeeze * 15; ink(g, poly([[-15 - squeeze * 5, -42], [-7 - squeeze * 5, -43], [-6 - squeeze * 5, -20], [-14 - squeeze * 5, -21]]), RED); ink(g, poly([[-7 - squeeze * 5, -42], ...Array.from({ length: 7 }, (_, i) => [-7 - squeeze * 5 + ((i + 1) * w) / 7, -42 - (i % 2 ? 0 : 3)]), [-7 - squeeze * 5 + w, -20], ...Array.from({ length: 6 }, (_, i) => [-7 - squeeze * 5 + w - ((i + 1) * w) / 7, -20 + (i % 2 ? 0 : 3)])]), PAPER, 1.8); cuts(g, Array.from({ length: 6 }, (_, i) => { const q = -7 - squeeze * 5 + ((i + 1) * w) / 7; return [q, -41, q, -21]; }), 1.3); const e = -7 - squeeze * 5 + w; ink(g, poly([[e, -43], [e + 9, -42], [e + 9, -20], [e, -20]]), RED); cuts(g, [[e + 3, -39, e + 6, -39], [e + 3, -35, e + 6, -35], [e + 3, -31, e + 6, -31], [e + 3, -27, e + 6, -27]], 1.5, PAPER);
      const nod = Math.sin(beat() * Math.PI) * 0.09; g.save(); g.translate(0, -46); g.rotate(nod); ink(g, oval(0, -7, 7.6), SKIN[2]); if (!halo) { g.strokeStyle = INK; g.lineWidth = 1.5; for (const k of [-3, 3.4]) { g.beginPath(); g.arc(k, -7, 1.9, Math.PI, 0); g.stroke(); } g.fillStyle = PAPER; g.beginPath(); g.moveTo(-3.6, -3.4); g.quadraticCurveTo(0, 0.6, 4, -3.4); g.fill(); g.stroke(); }
      // Chapéu de couro, meia-lua com estrela.
      ink(g, (c) => { c.moveTo(-14, -10); c.quadraticCurveTo(-11, -24, 0, -24); c.quadraticCurveTo(11, -24, 14, -10); c.quadraticCurveTo(0, -16, -14, -10); }, '#a55d2c'); ink(g, (c) => { for (let i = 0; i < 10; i += 1) { const a = -1.571 + (i * TAU) / 10, r = i % 2 ? 1.6 : 3.8; c.lineTo(Math.cos(a) * r, -18.4 + Math.sin(a) * r); } c.closePath(); }, OCHRE, 1.1); g.restore();
    }); g.restore();
  }
  function fire(g) {
    const Z = S.Z, x = fireX(), y = soil() + 2, big = 1 + flare * 0.75; glow(g, x, y - 44 * Z, 210 * Z * (0.95 + Math.sin(S.t * 9) * 0.03) * (0.85 + big * 0.2), '#ff9a3c', 0.5); g.save(); g.translate(x, y); g.scale(Z, Z);
    const log = (a, b, c, d, w) => { const n = Math.atan2(d - b, c - a), nx = Math.sin(n) * w, ny = -Math.cos(n) * w; ink(g, poly([[a + nx, b + ny], [c + nx, d + ny], [c - nx, d - ny], [a - nx, b - ny]]), '#8f5630', 2.4); cuts(g, [[a + (c - a) * 0.15, b + (d - b) * 0.15 - w * 0.3, a + (c - a) * 0.6, b + (d - b) * 0.6 - w * 0.3], [a + (c - a) * 0.35, b + (d - b) * 0.35 + w * 0.35, a + (c - a) * 0.88, b + (d - b) * 0.88 + w * 0.35]], 1.2); };
    const tongues = (half, tall, fill, n, seed) => ink(g, (c) => { c.moveTo(-half, -12); for (let i = 0; i < n; i += 1) { const x0 = -half + (i * 2 * half) / n, x1 = x0 + (2 * half) / n, mid = (x0 + x1) / 2, k = 1 - Math.abs(mid / half) ** 1.6 * 0.62, h = tall * big * k * (0.8 + 0.2 * Math.sin(S.t * (7 + i) + i * 2.1 + seed) + 0.1 * Math.sin(S.t * 15 + i * 4 + seed)), bend = wind * h * 0.55 + Math.sin(S.t * 5 + i * 1.7 + seed) * 5; c.bezierCurveTo(x0 - 3 + bend * 0.1, -12 - h * 0.45, mid + bend * 0.5 - 5, -12 - h * 0.6, mid + bend, -12 - h); c.bezierCurveTo(mid + bend * 0.5 + 6, -12 - h * 0.55, x1 + bend * 0.1, -12 - h * 0.34, x1, -12 - (i === n - 1 ? 0 : h * 0.2)); } c.quadraticCurveTo(0, -3, -half, -12); }, fill, 2.6);
    cutout(g, () => { log(-44, -5, 44, -5, 5.4); log(-38, -15, 38, -15, 5); tongues(34, 92, RED, 5, 0); tongues(25, 66, OCHRE, 4, 2); tongues(15, 40, '#ffe07a', 3, 4); log(-46, -3, 6, -25, 4.6); log(46, -3, -6, -25, 4.6); }); g.restore();
  }
  function drawBalloon(g, b) {
    const r = b.r; glow(g, b.x, b.y + r * 0.4, r * 3, '#ffb34d', 0.42 + Math.sin(S.t * 8 + b.p) * 0.05); g.save(); g.translate(b.x, b.y); g.rotate(clamp(b.vx * 0.004, -0.5, 0.5) + Math.sin(S.t * 0.9 + b.p) * 0.05);
    const side = b.kind === 0 ? [[0, -1.35], [0.62, -1.1], [1.05, -0.4], [0.86, 0.35], [0.3, 0.98]] : b.kind === 1 ? [[0, -1.5], [0.95, -0.25], [0.3, 0.98]] : [[0, -1.2], [0.92, -1.05], [0.92, 0.2], [0.3, 0.98]]; const band = (a, c) => (q) => { side.forEach(([x, y], i) => (i ? q.lineTo(x * a * r, y * r) : q.moveTo(x * a * r, y * r))); [...side].reverse().forEach(([x, y]) => q.lineTo(x * c * r, y * r)); q.closePath(); };
    cutout(g, () => { ink(g, band(-1, 1), b.c[0], 2.4); ink(g, band(-0.42, 0.42), b.c[1], 2); if (b.kind === 2) ink(g, path([[-0.92 * r, -0.4 * r], [0.92 * r, -0.4 * r]]), null, 1.8); ink(g, poly([[-0.3 * r, 0.98 * r], [0.3 * r, 0.98 * r], [0.24 * r, 1.16 * r], [-0.24 * r, 1.16 * r]]), OCHRE, 1.8); }); g.fillStyle = '#ffe07a'; g.beginPath(); g.moveTo(-3, r * 1.18); g.quadraticCurveTo(0, r * (1.5 + Math.sin(S.t * 13) * 0.08), 3, r * 1.18); g.fill(); g.restore();
  }
  function drawSnake(g) {
    const s = snake; g.save(); g.translate(s.x, soil() + 3); g.scale(S.K * s.d, S.K); const pt = (i) => [-i * 5.4, -5 - Math.max(0, Math.sin(i * 0.62 - S.t * 9)) * 8 * (1 - i / 30)];
    const body = (w, c) => { g.strokeStyle = c; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); for (let i = 0; i < 22; i += 1) g.lineTo(...pt(i)); g.stroke(); }; body(14, PAPER); body(10, INK); body(6.4, '#5d9b3b'); g.setLineDash([3, 7]); body(6.4, OCHRE); g.setLineDash([]);
    const [hx0, hy] = pt(0); ink(g, (c) => { c.moveTo(hx0 - 4, hy - 5); c.quadraticCurveTo(hx0 + 9, hy - 8, hx0 + 14, hy); c.quadraticCurveTo(hx0 + 9, hy + 6, hx0 - 4, hy + 4); }, '#5d9b3b'); g.fillStyle = PAPER; g.beginPath(); g.arc(hx0 + 6, hy - 3, 2.2, 0, TAU); g.fill(); g.fillStyle = INK; g.beginPath(); g.arc(hx0 + 6.6, hy - 3, 1.1, 0, TAU); g.fill(); if (Math.sin(S.t * 14) > 0) { g.strokeStyle = RED; g.lineWidth = 1.6; g.beginPath(); g.moveTo(hx0 + 14, hy); g.lineTo(hx0 + 21, hy); g.moveTo(hx0 + 21, hy); g.lineTo(hx0 + 25, hy - 3); g.moveTo(hx0 + 21, hy); g.lineTo(hx0 + 25, hy + 3); g.stroke(); } g.restore();
  }
  function sky(g) {
    // A lua com rosto e as estrelas de goiva.
    const mx = S.L + wide() * 0.13, my = S.H * (S.calm ? 0.42 : 0.36), r = 42 * S.K; glow(g, mx, my, r * 2.4, OCHRE, 0.2); ink(g, (c) => { c.arc(mx, my, r, 0.9, 5.4); c.bezierCurveTo(mx - r * 0.12, my - r * 0.44, mx - r * 0.12, my + r * 0.44, mx + Math.cos(0.9) * r, my + Math.sin(0.9) * r); }, PAPER, 3); cuts(g, Array.from({ length: 6 }, (_, i) => [mx - r * (0.9 - i * 0.02), my + (i - 2.5) * r * 0.2, mx - r * (0.62 - Math.abs(i - 2.5) * 0.03), my + (i - 2.5) * r * 0.2]), 1.6); g.fillStyle = INK; g.beginPath(); g.arc(mx - r * 0.36, my - r * 0.16, 2.8 * S.K, 0, TAU); g.fill(); cuts(g, [[mx - r * 0.42, my + r * 0.3, mx - r * 0.24, my + r * 0.26]], 2.2);
    for (const [a, b, q] of [[0.05, 0.5, 9], [0.22, 0.27, 7], [0.31, 0.44, 10], [0.7, 0.3, 11], [0.84, 0.46, 8], [0.93, 0.28, 10], [0.6, 0.5, 6]]) { const x = S.L + wide() * a, y = S.H * b, k = q * 1.7 * S.K * (0.86 + 0.14 * Math.sin(S.t * 1.4 + a * 30)); ink(g, (c) => { for (let i = 0; i < 16; i += 1) { const t = (i * TAU) / 16, z = i % 2 ? k * 0.34 : i % 4 ? k * 0.72 : k * 1.25; c.lineTo(x + Math.cos(t) * z, y + Math.sin(t) * z); } c.closePath(); }, OCHRE, 1.4); }
  }
  function draw(g) {
    sky(g);
    land.draw(g, 0, S.H - land.h);
    for (const b of balloons) if (b !== held) drawBalloon(g, b);
    g.globalAlpha = S.calm ? 0.5 : 1;
    for (const r of ropes) { g.strokeStyle = PAPER; g.lineWidth = 1.7; g.beginPath(); r.nodes.forEach((q) => g.lineTo(q.x, q.y)); g.stroke(); for (let i = 0; i < r.nodes.length - 1; i += 1) { const q = r.nodes[i], o = r.nodes[i + 1], x = (q.x + o.x) / 2, y = (q.y + o.y) / 2, w = 8.6 * S.K, h = 23 * S.K; g.save(); g.translate(x, y); g.rotate(q.a + Math.atan2(o.y - q.y, o.x - q.x) * 0.5); ink(g, poly([[-w, 0], [w, 0], [w, h], [0, h * 0.66], [-w, h]]), q.c, 1.8); g.restore(); } }
    g.globalAlpha = 1;
    fire(g); player(g); couples(g); if (snake) drawSnake(g);
    for (const s of sparks) { g.globalAlpha = Math.min(1, (s.life - s.t) * 2.4); g.save(); g.translate(s.x, s.y); g.rotate(0.785 + s.t * 4); g.fillStyle = s.c; g.fillRect(-s.r / 2, -s.r / 2, s.r, s.r); g.restore(); } g.globalAlpha = 1;
    for (const n of notes) { g.globalAlpha = Math.min(1, (2.4 - n.t) * 1.4); const x = n.x, y = n.y; ink(g, oval(x, y, 4.4, 3.2, -0.4), PAPER, 1.6); g.strokeStyle = PAPER; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 4, y - 1); g.lineTo(x + 4, y - 16); if (n.k) g.quadraticCurveTo(x + 11, y - 13, x + 9, y - 7); else g.lineTo(x + 10, y - 14); g.stroke(); } g.globalAlpha = 1;
    for (const c of corns) { g.globalAlpha = Math.min(1, c.life); g.save(); g.translate(c.x, c.y); g.rotate(c.a); const r = c.r; ink(g, (q) => { for (const [a, b, k] of [[0, -0.5, 0.62], [0.6, 0.1, 0.56], [0, 0.55, 0.6], [-0.6, 0.1, 0.58]]) { q.moveTo(a * r + k * r, b * r); q.arc(a * r, b * r, k * r, 0, TAU); } }, null, 2.6); g.fillStyle = '#fff6dc'; for (const [a, b, k] of [[0, -0.5, 0.62], [0.6, 0.1, 0.56], [0, 0.55, 0.6], [-0.6, 0.1, 0.58]]) { g.beginPath(); g.arc(a * r, b * r, k * r, 0, TAU); g.fill(); } g.fillStyle = OCHRE; g.beginPath(); g.arc(0.1 * r, 0.12 * r, 0.26 * r, 0, TAU); g.fill(); g.restore(); } g.globalAlpha = 1;
    if (held) drawBalloon(g, held);
  }

  resize();
  return {
    step, draw, resize,
    over: (x, y) => (balloonAt(x, y) ? 'grab' : 'pointer'),
    down(x, y) {
      const b = balloonAt(x, y); if (b) { held = b; return true; }
      if (nearFire(x, y)) { flare = 1; ember(46, 1.3); pop(fireX(), soil() - 60 * S.Z, 6, 1.15); jump = Math.max(jump, 0.6); return true; }
      pop(x, y); return true;
    },
    up() { if (held) { held.vx = clamp(S.mouse.vx, -520, 520); held.vy = clamp(S.mouse.vy, -520, 520); held = null; } },
    cheer(kind) { if (kind === 'message') pop(fireX(), soil() - 70 * S.Z, 9, 1.2); else { flare = 1; ember(40, 1.2); balloon(); jump = 1; } },
    state: () => ({ corns: corns.length, popped, sparks: sparks.length, balloons: balloons.map((b) => ({ x: b.x, y: b.y })), flare, wind, jump, snake: snake?.x ?? null, swing: ropes.reduce((a, r) => Math.max(a, ...r.nodes.map((q) => Math.abs(q.a))), 0), fire: { x: fireX(), y: soil() - 40 * S.Z } }),
  };
});

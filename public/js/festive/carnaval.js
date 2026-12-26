// Carnaval: o bloco desce a ladeira de casinhas coloridas. Estandarte, bonecos gigantes, passistas de
// frevo com a sombrinha e a bateria passam no ritmo. Arrastar joga serpentina, que cai, se enrola e fica
// pendurada nos quadros; clicar estoura confete, e o bloco pula. O mouse levanta o confete do chão.
// Dentro da sala, é a mesma ladeira para todo mundo (js/fest/carnaval.js): cada pessoa tem um personagem
// fantasiado, com a sombrinha do frevo, que joga o confete e segura a serpentina. Quanto mais a sala joga,
// mais os cordões de luz acendem; cheios, é a apoteose: chove papel e todos pulam.
WssFestiveScenes.define('carnaval', (S) => {
  const { rand, clamp, dot, glow, line, shape, layer, seeded, TAU } = S;
  const COLORS = ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#b07bff', '#ff8fd0', '#ff9f43'];
  const PAPERS = 560, LINK = 9;
  const SKIN = ['#8d5a3b', '#c68d62', '#e3b189', '#6b4430', '#a9714b'];
  const LENGTH = 800, SPEED = 40, TRIP = 2850; // o bloco: o tamanho, o passo e a volta inteira, em px do mundo
  const { PEAK } = window.WssFestWorlds.carnaval;
  let street = null, bulbs = [], papers = [], ribbons = [], joy = 0, thrown = 0, lit = 0, peak = null, bursts = [];
  const rolls = new Map(); // quem -> a serpentina na mão; a minha é a ''

  const newSeed = () => Math.floor(Math.random() * 0x7fffffff);
  const wide = () => S.R - S.L, ground = () => S.B - 11 * S.Z, feet = () => S.B - 2 * S.Z;
  const scale = () => wide() / 1600, U = () => clamp(scale(), 0.6, 1.3); // o tamanho do bloco e dos personagens
  const beat = () => S.clock() * 2.15; // batidas; o bloco inteiro segue esta conta
  // A frente do bloco, no mundo de todos. Saindo de um lado, descansa um pouco e volta do outro.
  const gone = () => S.clock() * SPEED + 1122, front = () => (gone() % TRIP) - 130, passes = () => Math.floor(gone() / TRIP);
  const peaking = () => peak && S.t - peak.t0 < PEAK;

  // ---------- a ladeira ----------
  // Com o mesmo sorteio em todas as telas: as mesmas casas, com as mesmas janelas acesas.
  function resize() {
    const { next: chance, rand, pick } = seeded(214);
    const Z = S.Z, h = 256 * Z, base = h - 20 * Z, w = S.W;
    bulbs = [];
    street = layer(w, h, (g) => {
      const air = g.createLinearGradient(0, base - 210 * Z, 0, base); air.addColorStop(0, 'rgb(255 120 160 / 0)'); air.addColorStop(1, 'rgb(255 140 120 / 0.2)'); g.fillStyle = air; g.fillRect(0, 0, w, base);
      // A igreja no alto da ladeira.
      const cx = S.L + wide() * 0.62, cy = base - 82 * Z;
      g.fillStyle = '#3d2f5c'; g.beginPath(); g.moveTo(cx - 330 * Z, base); g.quadraticCurveTo(cx - 90 * Z, cy - 14 * Z, cx, cy - 8 * Z); g.quadraticCurveTo(cx + 120 * Z, cy - 10 * Z, cx + 340 * Z, base); g.fill();
      g.fillStyle = '#8a7ba8'; g.fillRect(cx - 26 * Z, cy - 46 * Z, 52 * Z, 44 * Z);
      for (const k of [-1, 1]) { g.fillStyle = '#8a7ba8'; g.fillRect(cx + k * 30 * Z - 9 * Z, cy - 66 * Z, 18 * Z, 66 * Z); shape(g, [[cx + k * 30 * Z - 10 * Z, cy - 66 * Z], [cx + k * 30 * Z, cy - 84 * Z], [cx + k * 30 * Z + 10 * Z, cy - 66 * Z]], '#6a5b8c'); dot(g, cx + k * 30 * Z, cy - 55 * Z, 3.4 * Z, '#ffd98a'); }
      shape(g, [[cx - 27 * Z, cy - 46 * Z], [cx, cy - 66 * Z], [cx + 27 * Z, cy - 46 * Z]], '#9c8dba'); dot(g, cx, cy - 34 * Z, 5 * Z, '#ffd98a'); g.fillStyle = '#4a3a60'; g.fillRect(cx - 5 * Z, cy - 18 * Z, 10 * Z, 16 * Z);
      // As casinhas.
      const walls = ['#d4546b', '#e79a3c', '#2f9c98', '#5377cf', '#8759bd', '#dcc25f', '#cf6f9d', '#4fa56a'];
      let i = Math.floor(rand(0, 8));
      for (let x = -14; x < w; i += 1) {
        const bw = rand(56, 86) * Z, tall = rand(70, 116) * Z, y = base - tall, wall = walls[i % walls.length];
        g.fillStyle = wall; g.fillRect(x, y, bw + 0.5, tall);
        const shade = g.createLinearGradient(0, y, 0, base); shade.addColorStop(0, 'rgb(20 10 45 / 0.62)'); shade.addColorStop(1, 'rgb(20 10 45 / 0.28)'); g.fillStyle = shade; g.fillRect(x, y, bw + 0.5, tall);
        g.fillStyle = '#7a3d2b'; g.beginPath(); g.moveTo(x - 3 * Z, y + 1); g.lineTo(x + 4 * Z, y - 9 * Z); g.lineTo(x + bw - 4 * Z, y - 9 * Z); g.lineTo(x + bw + 3 * Z, y + 1); g.fill();
        g.fillStyle = 'rgb(255 245 225 / 0.75)'; g.fillRect(x, y + 1, bw, 2.4 * Z);
        const n = bw > 70 * Z ? 3 : 2, two = tall > 92 * Z;
        for (let k = 0; k < n; k += 1) {
          const wx = x + (bw * (k + 0.5)) / n, ww = 11 * Z;
          const open = (wy, wh, lit) => { g.fillStyle = 'rgb(255 245 225 / 0.8)'; g.beginPath(); g.moveTo(wx - ww / 2 - 1.6 * Z, wy + wh); g.lineTo(wx - ww / 2 - 1.6 * Z, wy + 3 * Z); g.quadraticCurveTo(wx, wy - 5 * Z, wx + ww / 2 + 1.6 * Z, wy + 3 * Z); g.lineTo(wx + ww / 2 + 1.6 * Z, wy + wh); g.fill(); g.fillStyle = lit ? '#ffcf73' : '#2c1f3f'; g.fillRect(wx - ww / 2, wy + 3 * Z, ww, wh - 3 * Z); g.strokeStyle = 'rgb(60 30 40 / 0.6)'; g.lineWidth = 1; g.strokeRect(wx - ww / 2, wy + 3 * Z, ww / 2, wh - 3 * Z); };
          if (two) { open(y + 13 * Z, 22 * Z, chance() < 0.6); g.fillStyle = 'rgb(30 18 45 / 0.85)'; g.fillRect(wx - 9 * Z, y + 35 * Z, 18 * Z, 1.6 * Z); for (let q = -8; q <= 8; q += 3.2) g.fillRect(wx + q * Z, y + 29 * Z, 0.9 * Z, 7 * Z); }
          open(base - 38 * Z, k === 1 ? 38 * Z : 24 * Z, chance() < 0.7);
        }
        x += bw;
      }
      // A rua de pedra.
      g.fillStyle = '#3a3146'; g.fillRect(0, base, w, 20 * Z);
      for (let y = 0; y < 5; y += 1) for (let x = (y % 2) * 6 * Z; x < w; x += 13 * Z) { g.fillStyle = `rgb(${pick(['92 78 104', '80 68 94', '104 90 112'])} / 0.75)`; g.beginPath(); g.roundRect(x, base + 1 + y * 4.6 * Z, 12 * Z, 3.8 * Z, 1.6 * Z); g.fill(); }
    });
    // Os cordões de luz, de ponta a ponta.
    for (let x = S.L - 20; x < S.R; x += 210 * Z) for (let k = 0; k < 9; k += 1) { const q = k / 9; bulbs.push({ x: x + q * 210 * Z, y: S.B - (152 - Math.sin(q * Math.PI) * 26) * Z, c: COLORS[(k + Math.round(x / 90)) % COLORS.length < 0 ? 0 : (k + Math.abs(Math.round(x / 90))) % COLORS.length], p: k }); }
  }

  // ---------- papel no ar ----------
  // on: na cabeça de quem ele parou; floor: a que distância do fim da rua ele para.
  function paper(x, y, vx, vy, { rand, pick } = S, color = pick(COLORS)) { if (papers.length >= PAPERS) papers.shift(); papers.push({ x, y, vx, vy, turn: rand(0, TAU), spin: rand(-7, 7), phase: rand(0, TAU), w: rand(4, 7.2), h: rand(2.8, 4.4), color, floor: rand(1, 16), rest: false, on: null, life: rand(9, 16) }); }
  // Do número sorteado saem a cor e a força de cada papelzinho: o estouro é o mesmo em todas as telas.
  function pop(x, y, n = 42, power = 1, seed = newSeed(), by = null) {
    const R = seeded(seed), mark = R.next(), u = S.K;
    if (by) {
      // Da mão de quem jogou sai um punhado, na direção do estouro.
      const h = hand(by, x, y); S.room.people.fling(by, S.fromX(x));
      if (h) for (let i = 0; i < 12; i += 1) { const k = R.rand(0.5, 1.5); paper(h.x, h.y, clamp((x - h.x) * 2.2, -620, 620) * k + R.rand(-50, 50), clamp((y - h.y) * 2.2, -640, -60) * k + R.rand(-50, 50), R); }
    }
    for (let i = 0; i < n; i += 1) { const a = R.rand(-Math.PI, 0) + R.rand(-0.3, 0.3), v = R.rand(80, 460) * power * u; paper(x + R.rand(-4, 4), y + R.rand(-4, 4), Math.cos(a) * v, Math.sin(a) * v, R); }
    joy = Math.min(1.6, joy + 0.5 * power); thrown += 1;
    // Quem está debaixo pula.
    if (S.room) for (const p of S.room.people.state()) if (Math.abs(S.toX(p.x) - x) < 130 * U()) S.room.people.jump(p.id);
    bursts = [...bursts.slice(-29), { x: Math.round(S.fromX(x)), y: Math.round(S.fromY(y)), by, mark }]; // para conferir entre telas
  }
  const hand = (id, x, y) => S.tip(id, x, y, 4);
  // Uma serpentina jogada: a ponta vai na frente e o rolo desenrola atrás.
  const colorOf = (seed) => seeded(seed).pick(COLORS);
  function ribbon(x, y, vx, vy, seed = newSeed(), n = 30) {
    const nodes = Array.from({ length: n }, (_, i) => { const k = (i / n) ** 0.8; return { x: x + i * 0.4, y, px: x + i * 0.4 - vx * k * 0.025, py: y - vy * k * 0.025 }; });
    loose({ nodes, color: colorOf(seed), phase: (seed % 60) / 10 });
  }
  function loose(r) { r.life = 15; ribbons.push(r); if (ribbons.length > (S.room ? 18 : 12)) ribbons.shift(); }
  // Sai da mão com a força dela.
  function release(r, vx, vy) { r.nodes.forEach((n, i) => { const k = i / r.nodes.length; n.px = n.x - vx * k * 0.02; n.py = n.y - vy * k * 0.02; }); loose(r); joy = Math.min(1.6, joy + 0.25); thrown += 1; }
  // Onde o papel para: em cima de um quadro, na cabeça de alguém ou na rua.
  let heads = [];
  function crowdHeads() { heads = []; if (!S.room) return; const u = U(), k = scale(); for (const p of S.room.people.state()) if (p.name) heads.push({ id: p.id, x: S.L + p.x * k, y: feet() - 89 * u, r: 19 * u, still: Math.abs(p.to - p.x) < 3 && !p.joy }); }
  const under = (x, y0, y1, floor = 5) => {
    for (const s of S.tops) if (x >= s.x0 && x <= s.x1 && y0 <= s.y + 3 && y1 >= s.y) return { y: s.y };
    if (y1 > feet() - 130 * U()) for (const h of heads) { const dx = x - h.x; if (Math.abs(dx) >= h.r) continue; const y = h.y + h.r - Math.sqrt(h.r * h.r - dx * dx) * 0.9; if (h.still && y0 <= y + 3 && y1 >= y) return { y, on: h.id, dx }; }
    const y = S.B - floor * S.Z; return y1 >= y ? { y } : null;
  };

  // A apoteose: chuva de papel e serpentina dos dois lados, tudo do mesmo número.
  function party() {
    const at = S.t - peak.t0;
    for (; peak.done < Math.min(at, PEAK - 1) / 0.4; peak.done += 1) {
      const seed = peak.seed + peak.done * 101, R = seeded(seed), side = peak.done % 2 ? 1 : -1;
      if (at - peak.done * 0.4 > 1 || document.hidden) continue; // quem chegou no meio não vê tudo de uma vez
      pop(S.toX(R.rand(80, 1520)), S.toY(R.rand(120, 640)), 26, 1, seed);
      if (peak.done % 3 === 0) ribbon(side > 0 ? S.L + 8 : S.R - 8, S.toY(R.rand(560, 760)), side * R.rand(500, 860) * S.K, -R.rand(420, 640) * S.K, seed);
    }
    S.room?.people.party(); joy = 1.6;
  }

  function step(dt) {
    joy = Math.max(0, joy - dt * 0.35); crowdHeads();
    if (peak) { if (peaking()) { lit = 1; party(); } else peak = null; }
    if (Math.random() < dt * 5) paper(rand(S.L, S.R), -8, rand(-20, 20), rand(10, 50));

    const m = S.mouse, wind = m.free && S.t - m.at < 0.2 ? Math.hypot(m.vx, m.vy) : 0;
    papers = papers.filter((p) => {
      p.life -= dt;
      if (wind > 60) { const dx = p.x - m.x, dy = p.y - m.y, d = Math.hypot(dx, dy); if (d < 74) { const k = (1 - d / 74) * dt * 9; p.vx += (m.vx * 0.55 + (dx / (d + 1)) * 90) * k; p.vy += (m.vy * 0.4 - 150) * k; p.rest = false; p.on = null; } }
      // Na cabeça de alguém: vai junto, e cai quando a pessoa anda ou pula.
      if (p.on) { const h = heads.find((q) => q.id === p.on); if (h?.still) p.x = h.x + p.dx; else { p.rest = false; p.on = null; p.vy = -rand(30, 90); p.vx = rand(-40, 40); } }
      if (p.rest) return p.life > 0;
      const drag = 1 - Math.min(0.9, dt * 2.6);
      p.vx *= drag; p.vy = p.vy * drag + 230 * dt; p.turn += p.spin * dt;
      const y0 = p.y; p.x += (p.vx + Math.sin(S.t * 3.4 + p.phase) * 26) * dt; p.y += p.vy * dt;
      if (p.vy > 0) { const top = under(p.x, y0, p.y, p.floor); if (top) { p.y = top.y - rand(0, 1.5); p.rest = true; p.on = top.on || null; p.dx = top.dx; p.vx = p.vy = 0; } }
      return p.life > 0 && p.y < S.H + 10;
    });
    // Na mão: o rolo vai soltando papel atrás do mouse, o meu e o de cada um.
    const mine = rolls.get('');
    if (mine) { mine.x = m.x; mine.y = m.y; const me = S.room?.people.me(); if (me) { S.room.people.go(clamp(S.fromX(m.x), 24, 1576)); S.hold(me.id, m.x, m.y, { color: mine.color }); S.aim(m.x, m.y, mine.seed); } }
    for (const [id, r] of rolls) {
      if (id) { const h = S.room?.holds.get(id); if (!h) { rolls.delete(id); if (r.nodes.length > 4) loose(r); continue; } const k = Math.min(1, dt * 14); r.x += (S.L + h.x * scale() - r.x) * k; r.y += (feet() + h.y * scale() - r.y) * k; }
      const N = r.nodes, head = N[N.length - 1], d = Math.hypot(r.x - head.x, r.y - head.y);
      if (d > LINK) for (let i = 1, n = Math.min(4, Math.floor(d / LINK)); i <= n; i += 1) N.push({ x: S.lerp(head.x, r.x, i / n), y: S.lerp(head.y, r.y, i / n), px: head.x, py: head.y });
      if (N.length > 70) N.splice(0, N.length - 70);
      const tip = N[N.length - 1]; tip.x = tip.px = r.x; tip.y = tip.py = r.y;
    }
    const held = new Set(rolls.values());
    for (const r of [...ribbons, ...held]) {
      const N = r.nodes, last = N.length - (held.has(r) ? 1 : 0);
      if (!held.has(r)) r.life -= dt;
      for (let i = 0; i < last; i += 1) {
        const n = N[i], vx = (n.x - n.px) * (n.still ? 0.2 : 0.972), vy = (n.y - n.py) * (n.still ? 0 : 0.972), y0 = n.y;
        n.px = n.x; n.py = n.y; n.x += vx + Math.sin(S.t * 2 + i * 0.4 + r.phase) * 7 * dt; n.y += vy + 150 * dt * dt + 0.35 * dt * 60 * 0.4;
        const top = n.y > y0 ? under(n.x, y0, n.y) : null; n.still = Boolean(top); if (top) n.y = top.y - 1;
      }
      for (let pass = 0; pass < 3; pass += 1) for (let i = 0; i < N.length - 1; i += 1) {
        const a = N[i], b = N[i + 1], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, k = (d - LINK) / d; if (d < LINK) continue;
        const wb = held.has(r) && i + 1 === N.length - 1 ? 0 : 0.5, wa = 1 - wb; a.x += dx * k * wa; a.y += dy * k * wa; b.x -= dx * k * wb; b.y -= dy * k * wb;
      }
    }
    ribbons = ribbons.filter((r) => r.life > 0);
  }

  // ---------- o bloco: quem está em cada lugar, contando da frente ----------
  const outfit = (i) => ({ skin: SKIN[i % 5], a: COLORS[i % 7], b: COLORS[(i + 3) % 7] });
  const bounce = (k = 0) => Math.abs(Math.sin((beat() + k) * Math.PI));
  function limb(g, pts, color, w) { g.lineCap = 'round'; g.lineJoin = 'round'; line(g, pts, color, w); }
  function face(g, x, y, r, skin, hair) {
    dot(g, x, y, r, skin);
    g.fillStyle = hair; g.beginPath(); g.arc(x, y - r * 0.12, r * 1.05, Math.PI * 0.94, Math.PI * 1.96); g.quadraticCurveTo(x + r * 0.2, y - r * 0.55, x - r * 1.02, y + r * 0.1); g.fill();
    dot(g, x + r * 0.28, y - r * 0.02, r * 0.13, '#241a1a'); dot(g, x + r * 0.74, y - r * 0.02, r * 0.12, '#241a1a');
    g.strokeStyle = '#7d2f2f'; g.lineWidth = r * 0.17; g.beginPath(); g.arc(x + r * 0.5, y + r * 0.26, r * 0.3, 0.2, 2.8); g.stroke();
  }
  // A sombrinha do frevo, girando.
  function parasol(g, x, y, r, turn) {
    line(g, [[x, y + r * 0.95], [x, y - r * 0.5]], '#f0e6d2', 1.6);
    for (let i = 0; i < 8; i += 1) {
      const a = turn + (i / 8) * TAU, b = a + TAU / 8, xa = Math.cos(a), xb = Math.cos(b);
      if (Math.sin((a + b) / 2) < -0.05) continue;
      g.fillStyle = ['#ff4d6d', '#ffd166', '#3ea6ff', '#06d6a0'][i % 4];
      g.beginPath(); g.moveTo(x, y - r * 0.62); g.quadraticCurveTo(x + xa * r * 0.82, y - r * 0.5, x + xa * r, y + Math.sin(a) * r * 0.13); g.quadraticCurveTo(x + (xa + xb) * r * 0.5, y + r * 0.14 + Math.sin((a + b) / 2) * r * 0.13, x + xb * r, y + Math.sin(b) * r * 0.13); g.quadraticCurveTo(x + xb * r * 0.82, y - r * 0.5, x, y - r * 0.62); g.fill();
    }
    dot(g, x, y - r * 0.66, 1.5, '#fff');
  }
  const ACTS = {
    // O estandarte abre o bloco.
    banner(g, i) {
      const o = outfit(i), up = bounce() * 5, sway = Math.sin(beat() * Math.PI * 0.5) * 0.09;
      g.translate(0, -up); limb(g, [[-2, -20], [-6 + up, -9], [-7, 0 + up]], '#f4f0e6', 4.6); limb(g, [[2, -20], [6 - up, -10], [8, 0 + up]], '#f4f0e6', 4.6);
      g.fillStyle = o.a; g.beginPath(); g.roundRect(-6.5, -41, 13, 23, 4); g.fill(); g.fillStyle = '#ffd166'; g.fillRect(-6.5, -22, 13, 2.4);
      face(g, 1, -48, 7, o.skin, '#1d1512');
      g.save(); g.translate(8, -30); g.rotate(sway); line(g, [[0, 12], [0, -66]], '#d9b36a', 2.4);
      g.fillStyle = '#7a2ea6'; g.beginPath(); g.moveTo(-17, -64); g.lineTo(17, -64); g.lineTo(17 + Math.sin(S.t * 3) * 1.5, -24); g.lineTo(8, -30); g.lineTo(0, -21); g.lineTo(-8, -30); g.lineTo(-17 + Math.sin(S.t * 3) * 1.5, -24); g.fill();
      g.strokeStyle = '#ffd166'; g.lineWidth = 2; g.stroke(); S.heart(g, 0, -47, 8, '#ffd166'); line(g, [[-19, -64], [19, -64]], '#ffd166', 3); dot(g, 0, -68, 2.6, '#ffd166'); g.restore();
      limb(g, [[4, -37], [9, -33], [8, -27]], o.skin, 4); limb(g, [[-4, -37], [2, -26], [8, -22]], o.skin, 4);
    },
    // Boneco gigante: balança inteiro e os braços vão atrás.
    giant(g, i) {
      const lady = i % 2, sway = Math.sin(beat() * Math.PI * 0.5 + i) * 0.075, up = bounce(0.2) * 4, arm = Math.sin(beat() * Math.PI * 0.5 + i - 0.9) * 0.85;
      g.translate(0, -up); limb(g, [[-4, -14], [-6, up]], '#3b3350', 5); limb(g, [[4, -14], [7, up]], '#3b3350', 5);
      g.rotate(sway);
      const coat = lady ? '#e23f74' : '#1d8a5b', trim = '#ffd166';
      for (const k of [-1, 1]) { g.save(); g.translate(k * 17, -92); g.rotate(-arm * 0.9 + k * -0.35); limb(g, [[0, 0], [k * 5, 26], [k * 4, 46]], coat, 11); dot(g, k * 4, 50, 6.4, lady ? '#c68d62' : '#e3b189'); g.restore(); }
      g.fillStyle = coat; g.beginPath(); g.moveTo(-16, -100); g.quadraticCurveTo(0, -108, 16, -100); g.lineTo(27, -12); g.quadraticCurveTo(0, -5, -27, -12); g.fill();
      g.strokeStyle = trim; g.lineWidth = 3; g.beginPath(); g.moveTo(-26.5, -15); g.quadraticCurveTo(0, -8, 26.5, -15); g.stroke();
      if (lady) for (let k = 0; k < 9; k += 1) dot(g, -18 + (k % 3) * 17 + (Math.floor(k / 3) % 2) * 5, -78 + Math.floor(k / 3) * 22, 2.8, '#ffe9a8');
      else { line(g, [[0, -100], [0, -12]], trim, 2); for (const y of [-86, -68, -50, -32]) dot(g, 4, y, 2.3, trim); shape(g, [[-7, -102], [7, -102], [0, -88]], '#f7f3ea'); shape(g, [[-7, -99], [7, -93], [7, -99], [-7, -93]], '#c8293d'); }
      // A cabeça de papel machê.
      g.save(); g.translate(0, -122); g.rotate(-sway * 0.6);
      const skin = lady ? '#c68d62' : '#e3b189';
      if (lady) { g.fillStyle = '#1d1512'; g.beginPath(); g.ellipse(0, -2, 29, 29, 0, 0, TAU); g.fill(); }
      g.fillStyle = skin; g.beginPath(); g.ellipse(0, 0, 21.5, 24, 0, 0, TAU); g.fill();
      dot(g, -11, 7, 4.6, 'rgb(235 90 90 / 0.45)'); dot(g, 13, 7, 4.6, 'rgb(235 90 90 / 0.45)');
      for (const k of [-7.5, 8.5]) { g.fillStyle = '#fff'; g.beginPath(); g.ellipse(k, -4, 5, 4.2, 0, 0, TAU); g.fill(); dot(g, k + 1, -4, 2.3, '#20160f'); line(g, [[k - 5.5, -11.5], [k + 5, -12.5]], '#20160f', 2.4); }
      g.strokeStyle = 'rgb(120 70 45 / 0.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(2, -3); g.quadraticCurveTo(6.5, 3, 1.5, 4.5); g.stroke();
      g.fillStyle = '#b3203a'; g.beginPath(); g.moveTo(-9, 10); g.quadraticCurveTo(1, 13, 11, 10); g.quadraticCurveTo(1, 21, -9, 10); g.fill(); g.fillStyle = '#fff'; g.fillRect(-5, 11.3, 12, 2.4);
      if (lady) { for (const [fx, fy, c] of [[-20, -18, '#ffd166'], [-12, -26, '#ff4d6d'], [0, -29, '#ffffff'], [12, -26, '#4cc9f0'], [20, -18, '#ffd166']]) { for (let q = 0; q < 5; q += 1) dot(g, fx + Math.cos(q * 1.257) * 3.8, fy + Math.sin(q * 1.257) * 3.8, 3, c); dot(g, fx, fy, 2.2, '#ff9f43'); } dot(g, -22, 11, 3, '#ffd166'); dot(g, 22, 11, 3, '#ffd166'); }
      else { g.fillStyle = '#20160f'; g.beginPath(); g.moveTo(-10, 7); g.quadraticCurveTo(1, 3.5, 12, 7); g.quadraticCurveTo(1, 8.8, -10, 7); g.fill(); g.fillStyle = '#17131f'; g.fillRect(-26, -21, 53, 4.6); g.beginPath(); g.moveTo(-17, -20); g.lineTo(-19, -47); g.quadraticCurveTo(0, -51, 20, -47); g.lineTo(18, -20); g.fill(); g.fillStyle = '#ffd166'; g.fillRect(-17.6, -27, 35.6, 5); }
      g.restore();
    },
    // Passista de frevo: agacha, salta e abre a perna no ar.
    frevo(g, i) {
      const o = outfit(i + 2), b = beat() + i * 0.5, k = Math.sin(b * Math.PI), air = Math.max(0, k) * (11 + joy * 9), side = Math.floor(b / 2 + 0.25) % 2 ? 1 : -1, low = Math.max(0, -k) * 7;
      g.translate(0, -air + low); g.rotate(side * 0.06 * k);
      const open = Math.max(0, k), hip = -21;
      limb(g, [[-2, hip], [-8 - open * 9, hip + 8 - open * 4], [-7 - open * 18, -low + air * 0.35 - open * 6]], o.skin, 4.4); limb(g, [[2, hip], [8 + open * 9, hip + 9 - open * 5], [5 + open * 20, -low + air * 0.35 - open * 8]], o.skin, 4.4);
      dot(g, -7 - open * 18, -low + air * 0.35 - open * 6 - 0.5, 2.7, '#fff'); dot(g, 5 + open * 20, -low + air * 0.35 - open * 8 - 0.5, 2.7, '#fff');
      shape(g, [[-6.5, -25], [6.5, -25], [9, -15.5], [0, -13], [-9, -15.5]], o.b);
      g.fillStyle = o.a; g.beginPath(); g.moveTo(-6, -39); g.quadraticCurveTo(0, -41, 6, -39); g.lineTo(5.6, -24.5); g.lineTo(-5.6, -24.5); g.fill(); line(g, [[-5.6, -25], [5.6, -25]], '#ffd166', 2);
      limb(g, [[-5, -37], [-13, -31 - open * 6], [-8 - open * 8, -24 - open * 14]], o.skin, 3.6);
      face(g, 1, -46.5, 6.6, o.skin, i % 2 ? '#2b1a12' : '#151015'); if (i % 2) dot(g, -5, -50, 4.2, '#2b1a12');
      const hx = 12 + side * 2, hy = -58 - open * 6; limb(g, [[5, -37], [12, -44], [hx, hy + 12]], o.skin, 3.6);
      parasol(g, hx, hy, 14, S.t * 5.5 + i);
    },
    // A bateria: surdo, caixa e a baqueta no tempo.
    drum(g, i) {
      const o = outfit(i + 1), up = bounce(i * 0.25) * 4.5, hit = Math.max(0, Math.sin((beat() + i * 0.5) * TAU)), big = i % 2 === 0, r = big ? 14 : 9.5;
      g.translate(0, -up); const s = Math.sin(beat() * Math.PI); limb(g, [[-2, -20], [-4 - s * 5, -9], [-3 - s * 9, up]], '#f4f0e6', 5); limb(g, [[2, -20], [4 + s * 5, -9], [3 + s * 9, up]], '#f4f0e6', 5);
      g.fillStyle = '#f7f3ea'; g.beginPath(); g.roundRect(-6.8, -41, 13.6, 23, 4); g.fill(); g.fillStyle = o.a; g.fillRect(-6.8, -36, 13.6, 3); g.fillRect(-6.8, -30, 13.6, 3);
      face(g, 1, -48, 7, o.skin, '#1d1512'); g.fillStyle = '#fbf3da'; g.beginPath(); g.ellipse(1, -52.5, 11.5, 2.6, -0.06, 0, TAU); g.fill(); g.fillRect(-5, -58, 12, 5.6); g.fillStyle = o.a; g.fillRect(-5, -54.6, 12, 2);
      g.save(); g.translate(11, -20); g.fillStyle = o.b; g.beginPath(); g.roundRect(-r, -r * 0.8, r * 2, r * 1.7, 3); g.fill(); g.fillStyle = '#fbf6ea'; g.beginPath(); g.ellipse(0, -r * 0.8, r, r * 0.3, 0, 0, TAU); g.fill(); g.strokeStyle = '#ffd166'; g.lineWidth = 1.8; g.beginPath(); g.ellipse(0, -r * 0.8, r, r * 0.3, 0, 0, TAU); g.stroke(); for (let q = -1; q < 1; q += 0.5) line(g, [[q * r, -r * 0.6], [(q + 0.25) * r, r * 0.8], [(q + 0.5) * r, -r * 0.6]], 'rgb(255 245 220 / 0.7)', 1); g.restore();
      const top = -20 - r * 0.8, my = top - 13 + hit * 13; limb(g, [[5, -37], [12, -33], [15, my - 3]], o.skin, 3.8); line(g, [[15, my - 3], [9, my + (hit > 0.7 ? 1 : -4)]], '#e8d2a0', 2); dot(g, 9, my + (hit > 0.7 ? 1 : -4), big ? 3 : 1.6, '#fff');
      if (hit > 0.85) { g.strokeStyle = 'rgb(255 240 200 / 0.6)'; g.lineWidth = 1.4; g.beginPath(); g.ellipse(11, top, r + 5, r * 0.3 + 3, 0, Math.PI, TAU); g.stroke(); }
    },
    // O trombone, com a vara indo e voltando.
    horn(g, i) {
      const o = outfit(i), up = bounce(0.5) * 4, s = Math.sin(beat() * Math.PI), slide = 8 + Math.sin(beat() * Math.PI * 0.5) * 6;
      g.translate(0, -up); limb(g, [[-2, -20], [-4 - s * 4, -9], [-3 - s * 8, up]], '#f4f0e6', 5); limb(g, [[2, -20], [4 + s * 4, -9], [3 + s * 8, up]], '#f4f0e6', 5);
      g.fillStyle = o.a; g.beginPath(); g.roundRect(-6.8, -41, 13.6, 23, 4); g.fill(); face(g, 1, -48, 7, o.skin, '#1d1512'); g.fillStyle = '#fff'; g.fillRect(-6, -56, 14, 3.6); shape(g, [[-6, -56], [1, -63], [8, -56]], o.b);
      g.save(); g.translate(8, -45); g.rotate(-0.28); line(g, [[-2, 0], [18 + slide, 0]], '#ffcf5c', 2.2); line(g, [[2, 5], [18 + slide, 5], [18 + slide, 0]], '#e0a93a', 2.2); shape(g, [[-6, 5], [4, 4], [16, -4], [16, 13], [4, 6]], '#ffcf5c'); g.restore(); limb(g, [[5, -37], [12, -36], [15 + slide * 0.7, -47]], o.skin, 3.6); limb(g, [[-3, -37], [4, -34], [9, -42]], o.skin, 3.6);
    },
  };
  const BLOC = [['banner', 0], ['frevo', 70], ['frevo', 128], ['giant', 208], ['frevo', 286], ['frevo', 344], ['horn', 402], ['drum', 456], ['drum', 512], ['drum', 566], ['giant', 648], ['frevo', 726], ['frevo', 784]];
  const places = () => { const x = S.L + front() * scale(), u = U(); return BLOC.map(([act, back], i) => ({ act, i, x: x - back * u })); };

  // ---------- os personagens ----------
  // A fantasia: colete de arlequim e penacho na cor da pessoa, gola de babados e a sombrinha do frevo girando.
  const near = (p) => { const back = front() - p.x; return back > -90 && back < LENGTH + 60 ? 1 : 0; };
  const wear = {
    cheers: true, tall: 25,
    dance(p) { const k = 0.45 + 0.55 * near(p), b = beat() + p.seed * 0.1; return { hop: Math.abs(Math.sin(b * Math.PI)) * 7 * k, tilt: Math.sin(b * Math.PI * 0.5) * 0.12 * k, up: 0.42 + 0.3 * k * Math.sin(b * Math.PI * 0.5) ** 2 }; },
    sleeve: (c, front) => (front ? c.color : c.dark),
    hand: (_c, front) => (front ? '#fdf6ea' : '#d9cdbd'),
    leg(g, c, k, fx, fy) {
      const front = k * c.side > 0, mx = S.lerp(k * 4, fx, 0.55), my = S.lerp(-16, fy, 0.55);
      line(g, [[k * 4, -16], [mx, my]], front ? '#ffd166' : '#d9a83e', 7.6); line(g, [[mx, my], [fx, fy]], front ? '#fdf6ea' : '#d9cdbd', 5.4);
      g.lineCap = 'butt'; line(g, [[S.lerp(mx, fx, 0.3), S.lerp(my, fy, 0.3)], [S.lerp(mx, fx, 0.55), S.lerp(my, fy, 0.55)]], c.color, 5.4); g.lineCap = 'round';
      g.fillStyle = front ? c.light : c.color; g.beginPath(); g.ellipse(fx + c.side * 2.4, fy + 1, 6.4, 3.6, 0, 0, TAU); g.fill(); dot(g, fx + c.side * 7.6, fy - 0.6, 1.9, '#ffd166');
    },
    torso(g, { side, color, dark, light, breath }) {
      g.save(); g.beginPath(); g.moveTo(-8, -37 + breath * 0.3); g.quadraticCurveTo(0, -41, 8, -37 + breath * 0.3); g.quadraticCurveTo(12.6, -26, 11.4, -13); g.lineTo(-11.4, -13); g.quadraticCurveTo(-12.6, -26, -8, -37 + breath * 0.3); g.fillStyle = color; g.fill(); g.clip();
      // Os losangos do arlequim.
      for (let y = 0; y < 5; y += 1) for (let x = -2; x <= 2; x += 1) { const cx = x * 7 + (y % 2) * 3.5, cy = -37 + y * 6; shape(g, [[cx, cy - 6], [cx + 3.5, cy], [cx, cy + 6], [cx - 3.5, cy]], ['#ffd166', light, dark, '#fdf6ea'][(x + y * 2 + 8) % 4]); }
      const shade = g.createLinearGradient(-12, 0, 12, 0); shade.addColorStop(side > 0 ? 0 : 1, 'rgb(20 8 40 / 0.42)'); shade.addColorStop(0.55, 'rgb(20 8 40 / 0)'); g.fillStyle = shade; g.fillRect(-14, -42, 28, 32); g.restore();
      // A barra em bicos, com guizos.
      for (let i = 0; i < 5; i += 1) { const x = -9.4 + i * 4.7; shape(g, [[x - 2.6, -14], [x + 2.6, -14], [x, -8.6]], i % 2 ? '#fdf6ea' : '#ffd166'); dot(g, x, -8, 1.2, i % 2 ? '#ffd166' : '#fdf6ea'); }
    },
    neck(g, { color }) { for (let i = 0; i <= 6; i += 1) { const a = (i / 6 - 0.5) * 2; g.save(); g.translate(a * 11.5, 14 + (1 - a * a) * 6.4); g.rotate(-a * 0.7); g.fillStyle = i % 2 ? color : '#fdf6ea'; g.beginPath(); g.ellipse(0, 1.6, 3.4, 5, 0, 0, TAU); g.fill(); g.restore(); } },
    hat(g, { side, color, light, dark, clock, p }) {
      const sway = Math.sin(clock * 3 + p.seed) * 0.05 + p.moving * -side * 0.12;
      for (const [a, len, c] of [[-0.95, 19, dark], [0.95, 19, dark], [-0.5, 24, light], [0.5, 24, light], [0, 28, color]]) {
        g.save(); g.translate(a * 9, -13.4 + Math.abs(a) * 2.4); g.rotate(a * 0.72 + sway * (1 + len / 20)); g.fillStyle = c; g.beginPath(); g.moveTo(-2, 1); g.bezierCurveTo(-8.4, -len * 0.5, -7, -len, 0, -len - 1); g.bezierCurveTo(7, -len, 8.4, -len * 0.5, 2, 1); g.fill();
        line(g, [[0, 0], [0, -len * 0.8]], 'rgb(255 255 255 / 0.55)', 1); dot(g, 0, -len * 0.72, 3.3, '#ffd166'); dot(g, 0, -len * 0.72, 1.7, '#2b1650'); g.restore();
      }
      g.strokeStyle = '#ffd166'; g.lineWidth = 5; g.beginPath(); g.moveTo(-17.2, -8.4); g.quadraticCurveTo(0, -15.6, 17.2, -8.4); g.stroke();
      g.strokeStyle = '#fff3cf'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(-16.8, -10); g.quadraticCurveTo(0, -17.2, 16.8, -10); g.stroke();
      for (const [x, y] of [[-10.4, -10.6], [0, -12.1], [10.4, -10.6]]) dot(g, x, y, 1.9, x ? '#fdf6ea' : color);
    },
    // A sombrinha, ou o rolo da serpentina.
    prop(g, { p, front: h, side, big }) {
      const held = p.reach || p.last;
      if (p.arms > 0.5 && held) { const { dx, dy, far } = window.WssFestPeople.arms(p, held, big), x = dx * far, y = -30 + dy * far; dot(g, x, y, 5.6, held.color || '#ffd166'); dot(g, x, y, 2.2, 'rgb(255 255 255 / 0.75)'); return; }
      g.save(); g.translate(h.x, h.y); g.rotate(side * 0.34); line(g, [[0, 4], [0, -10]], '#f0e6d2', 1.6); parasol(g, 0, -17, 14, S.clock() * 4.4 + p.seed); g.restore();
    },
  };
  // O que chega da sala: confete, serpentina e a apoteose.
  function hear(msg) {
    if (msg.full) { peak = msg.peak !== undefined ? { seed: 1, t0: S.t - msg.peak, done: Math.ceil(msg.peak / 0.4) } : null; }
    if (msg.h !== undefined) lit = msg.h;
    if (document.hidden || document.fullscreenElement) return; // para não estourar tudo na volta
    for (const [kind, x, y, seed, by, vx, vy] of msg.r || []) {
      if (kind === 'peak') peak = { seed: x, t0: S.t, done: 0 };
      else if (kind === 'pop') pop(S.toX(x), S.toY(y), by ? 42 : 20, by ? 1 : 0.7, seed, by || null);
      else if (kind === 'rib') {
        const r = rolls.get(by), px = vx * scale(), py = (vy * ground()) / 900;
        if (by) S.room.people.fling(by, x + vx);
        if (r && r.nodes.length > 4) { rolls.delete(by); release(r, px, py); } else { rolls.delete(by); ribbon(S.toX(x), S.toY(y), px, py, seed); }
      }
    }
  }
  function held(h, id) {
    h.color = colorOf(h.seed); const r = rolls.get(id); if (r?.seed === h.seed) return;
    const x = S.L + h.x * scale(), y = feet() + h.y * scale(); rolls.set(id, roll(x, y, h.seed));
  }
  const roll = (x, y, seed) => ({ nodes: [{ x, y, px: x, py: y }], x, y, seed, color: colorOf(seed), phase: (seed % 60) / 10, life: 15 });

  function drawRibbon(g, r, held) {
    const N = r.nodes; if (N.length < 2) return;
    g.globalAlpha = held ? 1 : Math.min(1, r.life * 0.7); g.lineCap = 'round'; g.lineJoin = 'round';
    const at = (i) => { const n = N[i], a = N[Math.max(0, i - 1)], b = N[Math.min(N.length - 1, i + 1)], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, k = Math.sin(i * 1.25 + r.phase) * 4.2; return [n.x - (dy / d) * k, n.y + (dx / d) * k]; };
    for (const [w, c, shift] of [[4.2, r.color, 0], [1.3, 'rgb(255 255 255 / 0.55)', -0.9]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); let p = at(0); g.moveTo(p[0], p[1] + shift); for (let i = 1; i < N.length; i += 1) { const q = at(i); g.quadraticCurveTo(p[0], p[1] + shift, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + shift); p = q; } g.stroke(); }
    if (held) { const tip = N[N.length - 1]; dot(g, tip.x, tip.y, 7, r.color); dot(g, tip.x, tip.y, 3, 'rgb(255 255 255 / 0.7)'); }
    g.globalAlpha = 1;
  }
  function draw(g) {
    street.draw(g, 0, S.B - street.h);
    // Com o chat no meio, a rua fica em cima do campo de digitar e some por trás dele.
    if (S.B < S.H - 8) { const deep = g.createLinearGradient(0, S.B, 0, S.B + 46); deep.addColorStop(0, 'rgb(58 49 70 / 0.9)'); deep.addColorStop(1, 'rgb(58 49 70 / 0)'); g.fillStyle = deep; g.fillRect(0, S.B - 0.5, S.W, 47); }
    // Os cordões acendem com a batida; de ponta a ponta, conforme a festa esquenta.
    g.strokeStyle = 'rgb(255 235 200 / 0.28)'; g.lineWidth = 1; g.beginPath(); bulbs.forEach((b, i) => (i % 9 ? g.lineTo(b.x, b.y) : i ? g.lineTo(b.x, b.y) : g.moveTo(b.x, b.y))); g.stroke();
    const now = Math.floor(beat() * 2);
    const all = peaking();
    for (const [i, b] of bulbs.entries()) { const full = i < lit * bulbs.length, on = all ? (b.p + now) % 2 === 0 : full || (b.p + now) % 3 === 0; glow(g, b.x, b.y + 3, (full ? (on ? 24 : 15) : on ? 12 : 7) * S.Z, b.c, on ? 0.9 : 0.35); dot(g, b.x, b.y + 3, (full ? 3.1 : 2.1) * S.Z, on ? '#fff6e0' : b.c); }
    for (const { act, i, x } of places()) { if (x < S.L - 60 || x > S.R + 60) continue; const y = ground() + ((i * 7) % 5) * S.Z * 0.6, u = U(); g.fillStyle = 'rgb(10 6 24 / 0.32)'; g.beginPath(); g.ellipse(x, y, (act === 'giant' ? 24 : 13) * u, 3 * u, 0, 0, TAU); g.fill(); g.save(); g.translate(x, y); g.scale(u * 1.16, u * 1.16); ACTS[act](g, i); g.restore(); }
    S.cast(g, 'draw');
    for (const r of ribbons) drawRibbon(g, r);
    for (const p of papers) {
      g.save(); g.globalAlpha = Math.min(1, p.life * 0.8); g.translate(p.x, p.y); g.rotate(p.turn); if (!p.rest) g.scale(1, Math.abs(Math.sin(S.t * 6 + p.phase)) * 0.8 + 0.2); else g.scale(1, 0.55);
      g.fillStyle = p.color; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
    }
    for (const r of rolls.values()) drawRibbon(g, r, true);
    S.cast(g, 'names');
  }

  resize();
  return {
    step, draw, resize,
    over: () => 'pointer',
    down(x, y) { rolls.set('', roll(x, y, newSeed())); return true; },
    up(x, y) {
      const r = rolls.get(''), me = S.me(); rolls.delete(''); if (!r) return;
      const to = { x: S.fromX(x), y: S.fromY(y), s: r.seed };
      if (me) S.hold(me, x, y, { color: r.color, until: S.t + 0.3 });
      if (r.nodes.length < 5) { if (me) S.room.holds.delete(me); S.act({ t: 'drop' }); S.act({ t: 'pop', ...to }); pop(x, y, 42, 1, r.seed, me); return; }
      // Solta com a força da mão.
      const vx = clamp(S.mouse.vx, -900, 900), vy = clamp(S.mouse.vy, -900, 900);
      S.act({ t: 'rib', ...to, vx: vx / scale(), vy: (vy * 900) / ground() }); S.room?.people.fling(me, to.x + vx);
      release(r, vx, vy);
    },
    // Uma mensagem estoura confete em cima de quem escreveu; alguém que chega ou entra ao vivo, dos dois lados da rua.
    cheer(kind, name, key) {
      const seed = key === undefined ? newSeed() : S.hash(`${kind}|${key}`), R = seeded(seed + 7), by = kind === 'message' && name && S.room?.people.named(name);
      if (by) { pop(S.toX(clamp(by.x + R.rand(-60, 60), 20, 1580)), feet() - R.rand(170, 230) * U(), 30, 0.8, seed, by.id); return; }
      if (kind === 'message') { pop(S.toX(R.rand(100, 1500)), S.B - 130 * S.Z, 24, 0.8, seed); return; }
      for (const side of [1, -1]) { const x = side > 0 ? S.L + 10 : S.R - 10; pop(x, S.B - 60 * S.Z, 46, 1.25, seed + side); ribbon(x, S.B - 90 * S.Z, side * R.rand(420, 700), -R.rand(320, 520), seed + side * 3); }
    },
    crowd: {
      wear, feet, hear, held,
      box: () => ({ left: S.L, top: 0, width: wide(), height: ground() }),
      // Com o chat no meio, o alto tem mensagens: só vale perto da rua.
      near: (y) => !S.calm || y > S.B - 130 * S.Z,
      leave() { for (const id of [...rolls.keys()]) if (id) rolls.delete(id); peak = null; lit = 0; },
    },
    state: () => ({ papers: papers.length, resting: papers.filter((p) => p.rest).length, hats: papers.filter((p) => p.on).length, ribbons: ribbons.length, nodes: ribbons.reduce((a, r) => a + r.nodes.length, 0), rolls: [...rolls].map(([id, r]) => ({ id, nodes: r.nodes.length })), front: S.L + front() * scale(), at: front(), joy, thrown, passes: passes(), lit, peak: Boolean(peaking()), bursts }),
  };
});

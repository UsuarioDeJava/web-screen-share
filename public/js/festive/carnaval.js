// Carnaval: o bloco desce a ladeira de casinhas coloridas. Estandarte, bonecos gigantes, passistas de
// frevo com a sombrinha e a bateria passam no ritmo. Arrastar joga serpentina, que cai, se enrola e fica
// pendurada nos quadros; clicar estoura confete, e o bloco pula. O mouse levanta o confete do chão.
WssFestiveScenes.define('carnaval', (S) => {
  const { rand, pick, clamp, dot, glow, line, shape, layer, TAU } = S;
  const COLORS = ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#b07bff', '#ff8fd0', '#ff9f43'];
  const PAPERS = 560, LINK = 9;
  const SKIN = ['#8d5a3b', '#c68d62', '#e3b189', '#6b4430', '#a9714b'];
  let street = null, bulbs = [], papers = [], ribbons = [], hold = null, front = null, joy = 0, thrown = 0, nextGift = 3, passes = 0;

  const wide = () => S.R - S.L, ground = () => S.H - 7 * S.Z;
  const beat = () => S.t * 2.15; // batidas; o bloco inteiro segue esta conta

  // ---------- a ladeira ----------
  function resize() {
    const Z = S.Z, h = 250 * Z, base = h - 14 * Z, w = S.W;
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
          if (two) { open(y + 13 * Z, 22 * Z, Math.random() < 0.6); g.fillStyle = 'rgb(30 18 45 / 0.85)'; g.fillRect(wx - 9 * Z, y + 35 * Z, 18 * Z, 1.6 * Z); for (let q = -8; q <= 8; q += 3.2) g.fillRect(wx + q * Z, y + 29 * Z, 0.9 * Z, 7 * Z); }
          open(base - 38 * Z, k === 1 ? 38 * Z : 24 * Z, Math.random() < 0.7);
        }
        x += bw;
      }
      // A rua de pedra.
      g.fillStyle = '#3a3146'; g.fillRect(0, base, w, 14 * Z);
      for (let y = 0; y < 3; y += 1) for (let x = (y % 2) * 6 * Z; x < w; x += 13 * Z) { g.fillStyle = `rgb(${pick(['92 78 104', '80 68 94', '104 90 112'])} / 0.75)`; g.beginPath(); g.roundRect(x, base + 1 + y * 4.6 * Z, 12 * Z, 3.8 * Z, 1.6 * Z); g.fill(); }
    });
    // Os cordões de luz, de ponta a ponta.
    for (let x = S.L - 20; x < S.R; x += 210 * Z) for (let k = 0; k < 9; k += 1) { const q = k / 9; bulbs.push({ x: x + q * 210 * Z, y: S.H - (146 - Math.sin(q * Math.PI) * 26) * Z, c: COLORS[(k + Math.round(x / 90)) % COLORS.length < 0 ? 0 : (k + Math.abs(Math.round(x / 90))) % COLORS.length], p: k }); }
  }

  // ---------- papel no ar ----------
  function paper(x, y, vx, vy) { if (papers.length >= PAPERS) papers.shift(); papers.push({ x, y, vx, vy, turn: rand(0, TAU), spin: rand(-7, 7), phase: rand(0, TAU), w: rand(4, 7.2), h: rand(2.8, 4.4), color: pick(COLORS), rest: false, life: rand(9, 16) }); }
  function pop(x, y, n = 42, power = 1) {
    for (let i = 0; i < n; i += 1) { const a = rand(-Math.PI, 0) + rand(-0.3, 0.3), v = rand(80, 460) * power; paper(x + rand(-4, 4), y + rand(-4, 4), Math.cos(a) * v, Math.sin(a) * v); }
    joy = Math.min(1.6, joy + 0.5 * power); thrown += 1;
  }
  // Uma serpentina jogada: a ponta vai na frente e o rolo desenrola atrás.
  function ribbon(x, y, vx, vy, n = 30) {
    const nodes = Array.from({ length: n }, (_, i) => { const k = (i / n) ** 0.8; return { x: x + i * 0.4, y, px: x + i * 0.4 - vx * k * 0.025, py: y - vy * k * 0.025 }; });
    ribbons.push({ nodes, color: pick(COLORS), life: 15, phase: rand(0, 6) });
    if (ribbons.length > 12) ribbons.shift();
  }
  const under = (x, y0, y1) => { for (const s of S.tops) if (x >= s.x0 && x <= s.x1 && y0 <= s.y + 3 && y1 >= s.y) return s.y; return y1 >= ground() ? ground() : null; };

  function step(dt) {
    joy = Math.max(0, joy - dt * 0.35);
    if (Math.random() < dt * 5) paper(rand(S.L, S.R), -8, rand(-20, 20), rand(10, 50));
    if (S.t > nextGift) { nextGift = S.t + rand(4, 8); const side = Math.random() < 0.5; if (Math.random() < 0.6) ribbon(side ? S.L + 6 : S.R - 6, S.H - rand(120, 170) * S.Z, (side ? 1 : -1) * rand(360, 640), -rand(240, 460)); else pop(rand(S.L + 60, S.R - 60), S.H - 120 * S.Z, 20, 0.7); }
    // O bloco anda; saindo de um lado, descansa um pouco e volta do outro.
    if (front === null) front = S.L + wide() * 0.62;
    front += (36 + joy * 8) * S.K * dt;
    if (front - LENGTH * S.K > S.R + 60) { front = S.L - 130 * S.K; passes += 1; }

    const m = S.mouse, wind = m.free && S.t - m.at < 0.2 ? Math.hypot(m.vx, m.vy) : 0;
    papers = papers.filter((p) => {
      p.life -= dt;
      if (wind > 60) { const dx = p.x - m.x, dy = p.y - m.y, d = Math.hypot(dx, dy); if (d < 74) { const k = (1 - d / 74) * dt * 9; p.vx += (m.vx * 0.55 + (dx / (d + 1)) * 90) * k; p.vy += (m.vy * 0.4 - 150) * k; p.rest = false; } }
      if (p.rest) return p.life > 0;
      const drag = 1 - Math.min(0.9, dt * 2.6);
      p.vx *= drag; p.vy = p.vy * drag + 230 * dt; p.turn += p.spin * dt;
      const y0 = p.y; p.x += (p.vx + Math.sin(S.t * 3.4 + p.phase) * 26) * dt; p.y += p.vy * dt;
      if (p.vy > 0) { const top = under(p.x, y0, p.y); if (top !== null) { p.y = top - rand(0, 1.5); p.rest = true; p.vx = p.vy = 0; } }
      return p.life > 0 && p.y < S.H + 10;
    });
    if (hold) {
      // Na mão: o rolo vai soltando papel atrás do mouse.
      const head = hold.nodes[hold.nodes.length - 1], d = Math.hypot(m.x - head.x, m.y - head.y);
      if (d > LINK) for (let i = 1, n = Math.min(4, Math.floor(d / LINK)); i <= n; i += 1) hold.nodes.push({ x: S.lerp(head.x, m.x, i / n), y: S.lerp(head.y, m.y, i / n), px: head.x, py: head.y });
      if (hold.nodes.length > 70) hold.nodes.splice(0, hold.nodes.length - 70);
      const tip = hold.nodes[hold.nodes.length - 1]; tip.x = tip.px = m.x; tip.y = tip.py = m.y;
    }
    for (const r of hold ? [...ribbons, hold] : ribbons) {
      const N = r.nodes, last = N.length - (r === hold ? 1 : 0);
      if (r !== hold) r.life -= dt;
      for (let i = 0; i < last; i += 1) {
        const n = N[i], vx = (n.x - n.px) * (n.still ? 0.2 : 0.972), vy = (n.y - n.py) * (n.still ? 0 : 0.972), y0 = n.y;
        n.px = n.x; n.py = n.y; n.x += vx + Math.sin(S.t * 2 + i * 0.4 + r.phase) * 7 * dt; n.y += vy + 150 * dt * dt + 0.35 * dt * 60 * 0.4;
        const top = n.y > y0 ? under(n.x, y0, n.y) : null; n.still = top !== null; if (n.still) n.y = top - 1;
      }
      for (let pass = 0; pass < 3; pass += 1) for (let i = 0; i < N.length - 1; i += 1) {
        const a = N[i], b = N[i + 1], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, k = (d - LINK) / d; if (d < LINK) continue;
        const wb = r === hold && i + 1 === N.length - 1 ? 0 : 0.5, wa = 1 - wb; a.x += dx * k * wa; a.y += dy * k * wa; b.x -= dx * k * wb; b.y -= dy * k * wb;
      }
    }
    ribbons = ribbons.filter((r) => r.life > 0);
  }

  // ---------- o bloco: quem está em cada lugar, contando da frente ----------
  const LENGTH = 800;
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
  const places = () => BLOC.map(([act, back], i) => ({ act, i, x: front - back * S.K }));

  function drawRibbon(g, r, held) {
    const N = r.nodes; if (N.length < 2) return;
    g.globalAlpha = held ? 1 : Math.min(1, r.life * 0.7); g.lineCap = 'round'; g.lineJoin = 'round';
    const at = (i) => { const n = N[i], a = N[Math.max(0, i - 1)], b = N[Math.min(N.length - 1, i + 1)], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, k = Math.sin(i * 1.25 + r.phase) * 4.2; return [n.x - (dy / d) * k, n.y + (dx / d) * k]; };
    for (const [w, c, shift] of [[4.2, r.color, 0], [1.3, 'rgb(255 255 255 / 0.55)', -0.9]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); let p = at(0); g.moveTo(p[0], p[1] + shift); for (let i = 1; i < N.length; i += 1) { const q = at(i); g.quadraticCurveTo(p[0], p[1] + shift, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2 + shift); p = q; } g.stroke(); }
    if (held) { const tip = N[N.length - 1]; dot(g, tip.x, tip.y, 7, r.color); dot(g, tip.x, tip.y, 3, 'rgb(255 255 255 / 0.7)'); }
    g.globalAlpha = 1;
  }
  function draw(g) {
    street.draw(g, 0, S.H - street.h);
    // Os cordões acendem com a batida.
    g.strokeStyle = 'rgb(255 235 200 / 0.28)'; g.lineWidth = 1; g.beginPath(); bulbs.forEach((b, i) => (i % 9 ? g.lineTo(b.x, b.y) : i ? g.lineTo(b.x, b.y) : g.moveTo(b.x, b.y))); g.stroke();
    const now = Math.floor(beat() * 2);
    for (const b of bulbs) { const on = (b.p + now) % 3 === 0; glow(g, b.x, b.y + 3, (on ? 13 : 8) * S.Z, b.c, on ? 0.85 : 0.35); dot(g, b.x, b.y + 3, 2.2 * S.Z, on ? '#fff6e0' : b.c); }
    for (const { act, i, x } of places()) { if (x < S.L - 60 || x > S.R + 60) continue; const y = ground() + ((i * 7) % 5) * S.Z * 0.6; g.fillStyle = 'rgb(10 6 24 / 0.32)'; g.beginPath(); g.ellipse(x, y, (act === 'giant' ? 24 : 13) * S.K, 3 * S.K, 0, 0, TAU); g.fill(); g.save(); g.translate(x, y); g.scale(S.K * 1.12, S.K * 1.12); ACTS[act](g, i); g.restore(); }
    for (const r of ribbons) drawRibbon(g, r);
    for (const p of papers) {
      g.save(); g.globalAlpha = Math.min(1, p.life * 0.8); g.translate(p.x, p.y); g.rotate(p.turn); if (!p.rest) g.scale(1, Math.abs(Math.sin(S.t * 6 + p.phase)) * 0.8 + 0.2); else g.scale(1, 0.55);
      g.fillStyle = p.color; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
    }
    if (hold) drawRibbon(g, hold, true);
  }

  resize();
  return {
    step, draw, resize,
    over: () => 'pointer',
    down(x, y) { hold = { nodes: [{ x, y, px: x, py: y }], color: pick(COLORS), phase: rand(0, 6), life: 15, x0: x, y0: y }; return true; },
    up(x, y) {
      const r = hold; hold = null; if (!r) return;
      if (r.nodes.length < 5) { pop(x, y); return; }
      // Solta com a força da mão.
      const vx = clamp(S.mouse.vx, -900, 900), vy = clamp(S.mouse.vy, -900, 900); r.nodes.forEach((n, i) => { const k = i / r.nodes.length; n.px = n.x - vx * k * 0.02; n.py = n.y - vy * k * 0.02; });
      ribbons.push(r); if (ribbons.length > 12) ribbons.shift(); joy = Math.min(1.6, joy + 0.25);
    },
    cheer(kind) { if (kind === 'message') { pop(rand(S.L + 80, S.R - 80), S.H - 130 * S.Z, 24, 0.8); return; } for (const side of [1, -1]) { const x = side > 0 ? S.L + 10 : S.R - 10; pop(x, S.H - 60 * S.Z, 46, 1.25); ribbon(x, S.H - 90 * S.Z, side * rand(420, 700), -rand(320, 520)); } },
    state: () => ({ papers: papers.length, resting: papers.filter((p) => p.rest).length, ribbons: ribbons.length, nodes: ribbons.reduce((a, r) => a + r.nodes.length, 0), front, joy, thrown, passes }),
  };
});

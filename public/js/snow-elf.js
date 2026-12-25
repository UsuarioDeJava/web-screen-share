// O elfo da neve do Natal (js/snow.js): mora ao lado da árvore, no canto. Quando o chão junta neve
// demais, ele passa duas ou três vezes com a pá, joga a neve longe e volta para o lado da árvore.
//   WssSnowElf.create() -> { step(dt, sala), sync(estado), drawTree(g), drawElf(g), visits(), cheer(), state() }
//     sala: { W, H, right, avg, max, high, busy, top(x), clear(x0, x1, sobra), powder(x, y, vx, vy, r) }
//       right: onde o canto visível termina; avg e max: a altura média da neve e a que chama o elfo;
//       high: o monte mais alto; busy: alguém está brincando com a neve, ele espera
//     sync: com a neve de todos, quem decide é o servidor (server/fest-snow.js); aqui ele acompanha
(function (root) {
  const KEEP = 6; // px de neve que ele deixa no chão
  const SPEED = 190, WALK = 120; // px/s limpando e voltando
  const REST = 4; // s parado antes de sair de novo
  const TAU = 6.2832;
  const LEAVE = { 2: [0.45, 0], 3: [0.62, 0.28, 0] }; // quanto sobra em cada passada
  // Onde ficam a mão, a pá (o ângulo do cabo: 0 para a frente, 90° para baixo) e o corpo.
  const POSES = { home: { px: 15, py: -25, a: 1.5, lean: 0 }, push: { px: 11, py: -21, a: 0.6, lean: 0.24 }, carry: { px: 7, py: -29, a: -2.25, lean: 0.05 } };
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function create() {
    let clock = 0, K = 1, H = 0, treeX = null, x = 0, y = 0, dir = -1, face = -1;
    let mode = 'home', pass = 0, passes = 2, from = 0, visits = 0, restAt = -REST, cheerAt = -9;
    let stride = 0, moving = 0, load = 0, flingAt = -9, thrown = true, blinkAt = 2;
    const pose = { ...POSES.home };

    // A ponta da pá, na sala.
    const blade = () => ({ x: x + face * K * (pose.px + Math.cos(pose.a) * 30), y: y + K * (pose.py + Math.sin(pose.a) * 30) });
    function step(dt, room) {
      clock += dt; H = room.H; K = clamp(room.H / 900, 0.85, 1.3);
      const corner = room.right - 82 * K, first = treeX === null;
      treeX = first ? corner : treeX + (corner - treeX) * Math.min(1, dt * 6);
      const home = corner - 92 * K;
      if (first) { x = home; y = room.top(x); }

      let speed = 0;
      if (mode === 'home') {
        if (Math.abs(home - x) > 3) { dir = Math.sign(home - x); speed = Math.min(WALK * K, Math.abs(home - x) / dt); } // o canto mudou
        else dir = -1;
        if (room.avg > room.max && !room.busy && clock - restAt > REST) { mode = 'push'; pass = 0; from = room.avg; passes = room.high > 74 || room.avg > room.max * 1.2 || Math.random() < 0.4 ? 3 : 2; dir = -1; load = 0; }
      } else if (mode === 'push') {
        speed = SPEED * K * clamp(room.W / 1600, 0.8, 1.5);
        const leave = KEEP + (from - KEEP) * LEAVE[passes][pass], tip = x + dir * 38 * K;
        load += room.clear(Math.min(tip, x + dir * 8 * K), Math.max(tip, x + dir * 8 * K), leave);
        if (load > 260 && clock - flingAt > 0.62) { flingAt = clock; thrown = false; }
        if (dir < 0 ? x < -60 * K : x > room.W + 60 * K) {
          pass += 1; load = 0;
          if (pass < passes) dir = -dir; else { mode = 'back'; visits += 1; }
        }
      } else {
        speed = WALK * K; dir = Math.sign(home - x) || -1;
        if (Math.abs(home - x) < 3) { mode = 'home'; dir = -1; restAt = cheerAt = clock; }
      }
      x += dir * speed * dt;
      moving += ((speed > 1 ? 1 : 0) - moving) * Math.min(1, dt * 10);
      stride += (speed * dt) / (7.5 * K);
      face += (dir - face) * Math.min(1, dt * 14);
      // Os pés no topo da neve, afundando um pouco.
      const ground = room.top(x) + 2;
      y += (ground - y) * Math.min(1, dt * (mode === 'push' ? 16 : 10));

      const to = POSES[mode === 'home' && speed <= 1 ? 'home' : mode === 'push' ? 'push' : 'carry'], ease = Math.min(1, dt * 9);
      for (const key of ['px', 'py', 'a', 'lean']) pose[key] += (to[key] - pose[key]) * ease;
      // A pazada: levanta a pá e a neve voa, sumindo no ar.
      const t = (clock - flingAt) / 0.4;
      if (t < 1) pose.a = to.a - Math.sin(t * 3.1416) * 1.5;
      if (!thrown && t > 0.3) {
        thrown = true;
        const at = blade(), n = clamp(Math.round(load / 40), 7, 16);
        for (let i = 0; i < n; i += 1) room.powder(at.x + rand(-6, 6), at.y + rand(-6, 4), dir * rand(110, 360), -rand(150, 430), rand(1.6, 4.6));
        load = 0;
      }
      if (clock > blinkAt + 0.14) blinkAt = clock + rand(1.6, 4.5);
    }

    // ---------- desenho ----------
    const dot = (g, dx, dy, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(dx, dy, r, 0, TAU); g.fill(); };
    const TIERS = [[-34, 66, 58], [-74, 53, 52], [-110, 39, 46], [-140, 25, 38]]; // [base, meia largura, altura]
    const LIGHTS = [[-46, -40, 0], [-18, -47, 1], [14, -45, 2], [44, -39, 3], [-34, -80, 2], [-6, -86, 3], [25, -81, 0], [-24, -115, 1], [6, -119, 2], [22, -113, 3], [-10, -145, 0], [9, -146, 1]];
    const COLORS = ['#ff5566', '#ffd24a', '#59c8ff', '#ff8fe0'];
    function star(g, r) {
      g.beginPath();
      for (let i = 0; i < 10; i += 1) { const a = -1.5708 + (i * TAU) / 10, q = i % 2 ? r * 0.46 : r; g.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
      g.closePath(); g.fill();
    }
    function gift(g, gx, w, h, paper, ribbon) {
      g.fillStyle = paper; g.fillRect(gx - w / 2, -h, w, h);
      g.fillStyle = 'rgb(0 0 0 / 0.16)'; g.fillRect(gx + w / 2 - w * 0.22, -h, w * 0.22, h);
      g.fillStyle = ribbon; g.fillRect(gx - w * 0.09, -h, w * 0.18, h); g.fillRect(gx - w / 2 - 1, -h - 4, w + 2, 5);
      g.beginPath(); g.ellipse(gx - 5, -h - 7, 6, 3.6, 0.5, 0, TAU); g.ellipse(gx + 5, -h - 7, 6, 3.6, -0.5, 0, TAU); g.fill();
    }
    // A árvore fica plantada no chão: a neve cobre o pé dela e os presentes.
    function drawTree(g) {
      if (treeX === null) return;
      g.save();
      g.translate(treeX, H); g.scale(K, K); g.lineJoin = 'round'; g.lineCap = 'round';
      g.fillStyle = '#6b452b'; g.fillRect(-8, -38, 16, 38);
      gift(g, -33, 30, 25, '#c8293d', '#ffe08a'); gift(g, 34, 26, 33, '#2f7fd1', '#f4f8ff');
      for (const [by, w, h] of TIERS) {
        const fill = g.createLinearGradient(-w, by, w, by - h);
        fill.addColorStop(0, '#0f5132'); fill.addColorStop(0.55, '#1c7a48'); fill.addColorStop(1, '#2c9a5e');
        g.fillStyle = fill;
        g.beginPath(); g.moveTo(0, by - h);
        g.quadraticCurveTo(w * 0.34, by - h * 0.42, w, by - 2);
        const n = 6;
        for (let i = 0; i < n; i += 1) { const a = w - (2 * w * (i + 0.5)) / n, b = w - (2 * w * (i + 1)) / n; g.quadraticCurveTo(a, by + 11 - Math.abs(a / w) * 5, b, by - 2 + (1 - Math.abs(b / w)) * 5); }
        g.quadraticCurveTo(-w * 0.34, by - h * 0.42, 0, by - h);
        g.fill();
        // Neve nos galhos.
        g.strokeStyle = 'rgb(240 246 255 / 0.92)'; g.lineWidth = 4;
        g.beginPath(); g.moveTo(-w * 0.97, by - 3); g.quadraticCurveTo(-w * 0.62, by - h * 0.2, -w * 0.4, by - h * 0.36); g.stroke();
        g.lineWidth = 3; g.beginPath(); g.moveTo(w * 0.97, by - 3); g.quadraticCurveTo(w * 0.72, by - h * 0.14, w * 0.56, by - h * 0.24); g.stroke();
      }
      LIGHTS.forEach(([lx, ly, c], i) => {
        const on = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(clock * 2.1 + c * 1.57 + i * 0.2));
        g.globalAlpha = on * 0.16; dot(g, lx, ly, 8.5, COLORS[c]); g.globalAlpha = on * 0.2; dot(g, lx, ly, 5.8, COLORS[c]);
        g.globalAlpha = 0.45 + on * 0.55; dot(g, lx, ly, 3.4, COLORS[c]);
        g.globalAlpha = on * 0.9; dot(g, lx - 1, ly - 1.1, 1.1, '#ffffff');
      });
      const glow = 0.5 + 0.5 * Math.sin(clock * 1.6);
      g.translate(0, -181);
      const halo = g.createRadialGradient(0, 0, 4, 0, 0, 34);
      halo.addColorStop(0, `rgb(255 226 122 / ${0.32 + glow * 0.22})`); halo.addColorStop(1, 'rgb(255 226 122 / 0)');
      dot(g, 0, 0, 34, halo);
      g.globalAlpha = 1; g.fillStyle = '#ffd24a'; star(g, 12); g.fillStyle = '#fff3c4'; star(g, 5.5);
      g.restore();
    }

    function drawElf(g) {
      if (treeX === null) return;
      const still = 1 - moving, breath = Math.sin(clock * 2.2) * 0.7 * still;
      const cheer = clamp(1 - (clock - cheerAt - 0.35) / 1.5, 0, 1) * (clock - cheerAt > 0.35 ? 1 : 0); // voltou: dois pulinhos
      const hop = cheer ? Math.abs(Math.sin((1 - cheer) * TAU)) * 11 : Math.abs(Math.sin(stride)) * 1.8 * moving;
      const flip = Math.abs(face) < 0.12 ? 0.12 * Math.sign(face || 1) : face;
      g.save();
      g.translate(x, y - hop * K); g.scale(K * flip, K); g.lineCap = 'round'; g.lineJoin = 'round';

      // Pernas listradas e sapatos de ponta enrolada, com guizo.
      for (const side of [1, 0]) {
        const p = stride + side * 3.1416, fx = (side ? 4 : -4) * (1 - moving * 0.6) + Math.sin(p) * 10 * moving, fy = -4 - Math.max(0, Math.cos(p)) * 5 * moving;
        g.lineWidth = 6; g.strokeStyle = '#f4f1ea'; g.beginPath(); g.moveTo(side ? 3 : -3, -20); g.lineTo(fx, fy); g.stroke();
        g.lineCap = 'butt'; g.setLineDash([3, 3.2]); g.strokeStyle = '#c8293d'; g.beginPath(); g.moveTo(side ? 3 : -3, -20); g.lineTo(fx, fy); g.stroke();
        g.setLineDash([]); g.lineCap = 'round';
        g.fillStyle = side ? '#155e36' : '#1d7a43';
        g.beginPath(); g.moveTo(fx - 5, fy + 4); g.lineTo(fx - 4, fy - 2.5); g.quadraticCurveTo(fx + 4, fy - 3, fx + 8, fy); g.quadraticCurveTo(fx + 14, fy - 1, fx + 11.5, fy - 6); g.quadraticCurveTo(fx + 17, fy + 3, fx + 8, fy + 4); g.closePath(); g.fill();
        dot(g, fx + 11.5, fy - 6.4, 1.7, '#ffd24a');
      }

      g.translate(0, -20); g.rotate(pose.lean); g.translate(0, 20 + breath * 0.4);
      const hand = { x: pose.px, y: pose.py }, back = { x: hand.x - Math.cos(pose.a) * 12, y: hand.y - Math.sin(pose.a) * 12 };
      const shovel = () => {
        const cos = Math.cos(pose.a), sin = Math.sin(pose.a);
        g.strokeStyle = '#a8713f'; g.lineWidth = 3.2; g.beginPath(); g.moveTo(hand.x - cos * 21, hand.y - sin * 21); g.lineTo(hand.x + cos * 21, hand.y + sin * 21); g.stroke();
        g.save(); g.translate(hand.x + cos * 20, hand.y + sin * 20); g.rotate(pose.a);
        g.fillStyle = '#d9414f'; g.beginPath(); g.moveTo(-1, -8.5); g.lineTo(12, -9.5); g.quadraticCurveTo(16, 0, 12, 9.5); g.lineTo(-1, 8.5); g.quadraticCurveTo(-4, 0, -1, -8.5); g.fill();
        g.strokeStyle = '#f0f3f8'; g.lineWidth = 2; g.beginPath(); g.moveTo(12, -9); g.quadraticCurveTo(16, 0, 12, 9); g.stroke();
        const heap = Math.min(10, Math.sqrt(load) * 0.55);
        if (heap > 2) { dot(g, 5, -7, heap * 0.8, '#eef4fd'); dot(g, 11, -8, heap, '#ffffff'); dot(g, 13, -2, heap * 0.7, '#e3ecf9'); }
        g.restore();
        g.strokeStyle = '#a8713f'; g.lineWidth = 3; g.beginPath(); g.moveTo(hand.x - cos * 21 + sin * 4, hand.y - sin * 21 - cos * 4); g.lineTo(hand.x - cos * 21 - sin * 4, hand.y - sin * 21 + cos * 4); g.stroke();
      };
      const arm = (sx, to, color) => {
        const dx = to.x - sx, dy = to.y + 35, bend = Math.max(0, 19 - Math.hypot(dx, dy)) * 0.5;
        g.strokeStyle = color; g.lineWidth = 6; g.beginPath(); g.moveTo(sx, -35); g.quadraticCurveTo(sx + dx / 2 - bend, -35 + dy / 2 + bend + 3, to.x, to.y); g.stroke();
        dot(g, to.x, to.y, 3.7, '#c8293d');
      };
      // No ombro, a pá vai por trás do corpo.
      const behind = pose.a < -1.2;
      if (behind) shovel();
      arm(-2, back, '#176b3b');

      // A túnica, com barra em pontas, cinto e gola.
      const coat = g.createLinearGradient(-12, 0, 12, 0);
      coat.addColorStop(0, '#1a7040'); coat.addColorStop(1, '#35ab66');
      g.fillStyle = coat;
      g.beginPath(); g.moveTo(-7, -39); g.quadraticCurveTo(0, -42, 7, -39); g.lineTo(12, -17);
      for (let i = 0; i < 4; i += 1) { g.lineTo(12 - i * 6 - 3, -12); g.lineTo(12 - (i + 1) * 6, -17); }
      g.closePath(); g.fill();
      g.fillStyle = '#4a2f1c'; g.fillRect(-10.2, -26, 20.6, 4.2);
      g.strokeStyle = '#ffd24a'; g.lineWidth = 1.6; g.strokeRect(0.5, -26.6, 5.4, 5.4);
      g.fillStyle = '#c8293d'; g.beginPath(); g.moveTo(-8.5, -40); for (let i = 0; i < 4; i += 1) { g.lineTo(-8.5 + i * 4.4 + 2.2, -33.5); g.lineTo(-8.5 + (i + 1) * 4.4, -39.5); } g.quadraticCurveTo(0, -43, -8.5, -40); g.fill();

      // A cabeça: orelha pontuda, olhos que piscam, bochecha e o gorro com guizo.
      g.save();
      g.translate(1, -49 + breath * 0.5); g.rotate(-pose.lean * 0.7 + Math.sin(clock * 0.7) * 0.05 * still);
      g.fillStyle = '#eab98c'; g.beginPath(); g.moveTo(-7, 3); g.quadraticCurveTo(-13, 1, -19, -6); g.quadraticCurveTo(-12, -6, -7, -3); g.fill();
      dot(g, 0, 0, 10.5, '#f7cda5');
      g.fillStyle = '#7a4424'; g.beginPath(); g.moveTo(-10.4, -1); g.quadraticCurveTo(-8, 1, -6.5, -4.5); g.lineTo(-9, -7); g.fill();
      dot(g, 5, 3.6, 2.6, 'rgb(240 110 110 / 0.5)');
      dot(g, 11, 0.6, 2.2, '#f0b98c');
      if (clock > blinkAt) { g.strokeStyle = '#33241b'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(1.2, -1.2); g.lineTo(4, -1.2); g.moveTo(6.6, -1.2); g.lineTo(9, -1.2); g.stroke(); }
      else { dot(g, 2.7, -1.4, 1.55, '#33241b'); dot(g, 7.8, -1.4, 1.45, '#33241b'); dot(g, 3.2, -2, 0.5, '#fff'); dot(g, 8.3, -2, 0.5, '#fff'); }
      g.strokeStyle = '#8c3b2e'; g.lineWidth = 1.3; g.beginPath();
      if (cheer) { g.fillStyle = '#8c3b2e'; g.arc(6, 4, 2.6, 0, 3.1416); g.fill(); } else { g.arc(5.6, 3, 3, 0.35, 2.3); g.stroke(); }
      const sway = Math.sin(clock * 2 + stride * 0.5) * 1.6 + moving * 2;
      const hat = g.createLinearGradient(-12, -20, 10, -6);
      hat.addColorStop(0, '#1a7040'); hat.addColorStop(1, '#3bb56f');
      g.fillStyle = hat;
      g.beginPath(); g.moveTo(-10.5, -5); g.quadraticCurveTo(-8, -21, -1, -25); g.quadraticCurveTo(-10, -27, -19 - sway, -17 + sway * 0.4); g.quadraticCurveTo(-13, -31, 1, -29); g.quadraticCurveTo(11, -23, 11, -6); g.closePath(); g.fill();
      dot(g, -19.5 - sway, -16 + sway * 0.4, 3, '#ffd24a');
      g.strokeStyle = '#d9414f'; g.lineWidth = 4.6; g.beginPath(); g.moveTo(-10.4, -5.6); g.quadraticCurveTo(0, -9.6, 10.8, -6.4); g.stroke();
      g.restore();

      if (!behind) shovel();
      // Ao voltar, ele acena com a mão livre.
      arm(3, cheer ? { x: 20 + Math.sin(clock * 15) * 2.5, y: -52 } : hand, '#2b9558');
      g.restore();
    }
    // Alguém entrou ou mandou mensagem: ele dá dois pulinhos e acena.
    // now: agora mesmo (levou uma bolada).
    const cheer = (now = false) => { if (mode === 'home' && (now || clock - cheerAt > 3)) cheerAt = clock - (now ? 0.35 : 0); };
    function sync(s) {
      if (treeX === null) return;
      if (s.mode === 'home' && mode === 'back' && Math.abs(s.x - x) < 60) restAt = cheerAt = clock;
      if (s.mode === 'push' && mode === 'home') load = 0;
      mode = s.mode; pass = s.pass; passes = s.passes; from = s.from; dir = s.dir; visits = s.visits;
      if (Math.abs(s.x - x) > 50) { x = s.x; face = dir; } else x += (s.x - x) * 0.35;
    }
    return { step, sync, drawTree, drawElf, cheer, visits: () => visits, state: () => ({ from, mode, x, y, dir, pass, passes, visits, tree: treeX, load, cheering: clock - cheerAt < 1.9 }) };
  }
  const api = Object.freeze({ create });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssSnowElf = api;
})(globalThis);

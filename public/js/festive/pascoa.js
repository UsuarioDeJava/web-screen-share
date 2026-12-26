// Páscoa: o jardim ao amanhecer e a caça aos ovos. O capim se abre onde o mouse passa e mostra os ovos
// que o coelho escondeu; clicar num ovo manda ele para a cesta (e de alguns sai um pintinho). Com todos
// achados, o coelho dança e esconde de novo. As borboletas pousam em quem fica parado.
// Os ovos e o coelho são do mundo da sala (js/fest/pascoa.js), os mesmos para todos: cada pessoa tem um
// personagem com orelhas de coelho e uma cestinha, que abre o capim por onde anda. O ovo é de quem achar
// primeiro; quem acha mais ganha a coroa, e os pintinhos seguem quem achou o ovo deles.
WssFestiveScenes.define('pascoa', (S) => {
  const { rand, clamp, dot, glow, line, shape, layer, seeded, TAU } = S;
  const PASTEL = [['#ff9ec4', '#fff3b8'], ['#9ad8ff', '#ffffff'], ['#c9b1ff', '#ffe08a'], ['#a8ecc5', '#ff9ec4'], ['#ffd28a', '#c9b1ff'], ['#ffb3a0', '#9ad8ff']];
  const eggs = new Map(), bags = new Map(); // os escondidos, e a cestinha de cada um
  let back = null, blades = [], flowers = [], air = [], chicks = [], flies = [], bits = [], basket = { got: [], bump: 0 }, waiting = 0, kings = [], rounds = 0, danceUntil = -1, wins = 0;
  // O coelho: o pulo de agora (de onde, quanto, em quantos segundos e quando começou), em px do mundo.
  const bunny = { from: 230, leap: 0, dur: 0.44, t0: -9, dir: 1, mode: 'roam', ear: 0, x: 230, y: 0, air: 0 };

  const wide = () => S.R - S.L, soil = () => S.B - 5 * S.Z, feet = () => S.B - 4 * S.Z, X = (x) => S.L + (x / 1600) * wide();
  const scale = () => wide() / 1600, U = () => clamp(scale(), 0.6, 1.3); // o tamanho dos personagens e do coelho
  const basketX = () => S.R - 66 * S.Z, homeX = () => S.L + 86 * S.Z;
  const named = (id) => { const p = S.room?.people.state().find((o) => o.id === id); return p?.name ? p : null; };
  const newSeed = () => Math.floor(Math.random() * 0x7fffffff);

  // Com o mesmo sorteio em todas as telas: as mesmas árvores e flores.
  function resize() {
    const { rand, pick } = seeded(328);
    const Z = S.Z, h = 260 * Z, w = S.W, at = (k) => S.L + wide() * k;
    back = layer(w, h, (g) => {
      const dawn = g.createLinearGradient(0, 0, 0, h); dawn.addColorStop(0, 'rgb(255 170 190 / 0)'); dawn.addColorStop(0.62, 'rgb(255 176 170 / 0.24)'); dawn.addColorStop(1, 'rgb(255 214 160 / 0.42)'); g.fillStyle = dawn; g.fillRect(0, 0, w, h);
      const sx = at(0.33), sy = h - 92 * Z; glow(g, sx, sy, 150 * Z, '#ffdca0', 0.55); dot(g, sx, sy, 36 * Z, '#ffeec2');
      const hill = (points, a, b) => { const f = g.createLinearGradient(0, h - 120 * Z, 0, h); f.addColorStop(0, a); f.addColorStop(1, b); g.fillStyle = f; g.beginPath(); g.moveTo(0, h); g.lineTo(0, points(0)); for (let x = 0; x <= w + 12; x += 12) g.lineTo(x, points(x)); g.lineTo(w + 12, h); g.fill(); };
      hill((x) => h - (74 + Math.sin(x * 0.0042 / Z + 1) * 24 + Math.sin(x * 0.011 / Z) * 6) * Z, '#6f8fb0', '#4c7a86');
      hill((x) => h - (52 + Math.sin(x * 0.0055 / Z + 3.4) * 17) * Z, '#5ba385', '#3b7f63');
      for (let i = 0; i < w / 90; i += 1) { const x = rand(0, w), y = h - rand(40, 62) * Z, r = rand(7, 14) * Z; g.fillStyle = '#6b4a35'; g.fillRect(x - 1.4 * Z, y, 2.8 * Z, r); dot(g, x, y - r * 0.3, r, pick(['#ffb7cf', '#ffc9da', '#f7a1c0'])); dot(g, x - r * 0.5, y + r * 0.1, r * 0.66, '#ffc9da'); dot(g, x + r * 0.55, y, r * 0.6, '#f7a1c0'); }
      hill((x) => h - (24 + Math.sin(x * 0.008 / Z) * 6) * Z, '#4f9a5b', '#2f6f42');
      // A toca, com a porta redonda e a janela acesa.
      const hx = homeX(); g.fillStyle = '#3f8650'; g.beginPath(); g.moveTo(hx - 82 * Z, h); g.bezierCurveTo(hx - 70 * Z, h - 92 * Z, hx + 62 * Z, h - 96 * Z, hx + 84 * Z, h); g.fill();
      g.fillStyle = '#8a6a4f'; g.fillRect(hx + 22 * Z, h - 92 * Z, 11 * Z, 24 * Z); g.fillStyle = '#6e523c'; g.fillRect(hx + 20 * Z, h - 95 * Z, 15 * Z, 5 * Z);
      dot(g, hx, h - 24 * Z, 24 * Z, '#e9dcc0'); dot(g, hx, h - 24 * Z, 20.5 * Z, '#c0704e'); g.strokeStyle = 'rgb(80 40 25 / 0.45)'; g.lineWidth = 1.4 * Z; for (const k of [-10, -3, 4, 11]) line(g, [[hx + k * Z, h - (24 + Math.sqrt(400 - k * k) * 0.98) * Z], [hx + k * Z, h]]); dot(g, hx + 12 * Z, h - 22 * Z, 2.3 * Z, '#ffd76a');
      dot(g, hx + 42 * Z, h - 40 * Z, 9.5 * Z, '#e9dcc0'); dot(g, hx + 42 * Z, h - 40 * Z, 7 * Z, '#ffe08a'); line(g, [[hx + 35 * Z, h - 40 * Z], [hx + 49 * Z, h - 40 * Z]], '#8a6a4f', 1.5 * Z); line(g, [[hx + 42 * Z, h - 47 * Z], [hx + 42 * Z, h - 33 * Z]], '#8a6a4f', 1.5 * Z);
    });
    const n = Math.round(S.W / 3.2 / Z ** 0.5);
    blades = Array.from({ length: n }, (_, i) => ({ x: ((i + S.rand(-0.4, 0.4)) * S.W) / n, h: S.rand(18, 47) * Z, lean: 0, v: 0, tone: i % 4, front: i % 3 !== 0, p: S.rand(0, TAU) }));
    const beds = seeded(96), many = 24;
    flowers = Array.from({ length: many }, (_, i) => ({ x: at((i + beds.rand(0.15, 0.85)) / many), h: beds.rand(34, 62) * Z, lean: 0, v: 0, kind: beds.pick(['tulip', 'daisy', 'spike', 'tulip']), c: beds.pick(['#ff8fb8', '#ffd76a', '#b79bff', '#ff9d7a', '#ffffff']), p: beds.rand(0, TAU), bloom: 1 }));
    if (!flies.length) flies = Array.from({ length: 6 }, (_, i) => ({ x: S.rand(S.L, S.R), y: S.B - S.rand(60, 220) * Z, vx: 0, vy: 0, to: null, c: ['#ffb3d9', '#ffe08a', '#a9d8ff', '#d9c2ff'][i % 4], p: S.rand(0, TAU) }));
  }
  // Do número sorteado sai o desenho do ovo.
  function design(seed) { const R = seeded(seed); return { look: R.pick(PASTEL), style: Math.floor(R.rand(0, 4)), tilt: R.rand(-0.35, 0.35) }; }

  function petals(x, y, n, colors, { rand, pick } = S) { for (let i = 0; i < n; i += 1) { const a = rand(-Math.PI, 0), v = rand(40, 210); bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: rand(1.1, 2.4), c: pick(colors), r: rand(2, 4.4), p: rand(0, TAU) }); } if (bits.length > 260) bits.splice(0, bits.length - 260); }
  const eggAt = (x, y) => [...eggs.values()].find((e) => e.t > 0.4 && Math.abs(x - X(e.x)) < 19 * S.Z && y > soil() - 34 * S.Z);
  // Onde o ovo vai parar: na cestinha de quem achou; sem ninguém na tela, na cesta grande.
  function bagOf(id) { const p = named(id); return p ? { x: X(p.x) + 16 * U(), y: feet() - 30 * U() } : { x: basketX(), y: soil() - 34 * S.Z }; }
  function take(id, by, seed, chick) {
    const e = eggs.get(id); if (!e) return; eggs.delete(id);
    air.push({ ...design(seed), x: X(e.x), y: soil() - 8 * S.Z, x0: X(e.x), y0: soil() - 8 * S.Z, at: e.x, t: 0, by, chick, state: chick ? 'hatch' : 'fly', dur: named(by) ? 0.6 : 0.95, high: named(by) ? 70 * U() : 190 * S.Z });
    petals(X(e.x), soil() - 14 * S.Z, 9, e.look);
  }
  // Chegou: na cestinha da pessoa ou na cesta grande.
  function land(e) {
    if (!e.pour && S.clock() >= danceUntil && named(e.by)) { if (!bags.has(e.by)) bags.set(e.by, []); bags.get(e.by).push(e); S.room.people.jump(e.by); return; }
    basket.bump = 1; basket.got.push({ ...e, tilt: rand(-0.5, 0.5) });
  }
  // Todos achados: as cestinhas vão para a cesta grande.
  function win(ids, left) {
    kings = ids; danceUntil = S.clock() + left; wins += 1; let k = 0;
    for (const [id, bag] of bags) { const from = bagOf(id); for (const e of bag) { air.push({ ...e, x: from.x, y: from.y, x0: from.x, y0: from.y, t: -k * 0.14, state: 'fly', pour: true, dur: 0.95, high: 190 * S.Z }); k += 1; } }
    bags.clear(); petals(basketX(), soil() - 60 * S.Z, 40, ['#ffd76a', '#ff9ec4', '#a8ecc5', '#ffffff']);
  }

  // Capim e flores: uma mola por folha; o vento balança e o mouse abre.
  let crowd = []; // quem abre o capim: cada personagem e o coelho
  function sway(b, dt, soft) {
    const m = S.mouse, dx = b.x - m.x, near = 72 * S.Z, low = m.free && m.y > S.B - 120 * S.Z;
    let to = Math.sin(S.t * 1.3 + b.x * 0.013 + b.p * 0.3) * 0.11 + Math.sin(S.t * 0.6 + b.x * 0.004) * 0.08;
    if (low && Math.abs(dx) < near) { const k = 1 - Math.abs(dx) / near; to += (Math.sign(dx) || 1) * k * 1.25 * soft + clamp(m.vx * 0.0006, -0.5, 0.5) * k; }
    for (const c of crowd) { const q = b.x - c.x; if (Math.abs(q) < c.r) to += (Math.sign(q) || 1) * c.k * soft * (1 - Math.abs(q) / c.r); }
    to = clamp(to, -1.35, 1.35);
    b.v += (to - b.lean) * 120 * dt; b.v *= 1 - Math.min(0.9, dt * 9); b.lean += b.v * dt;
  }

  function stepBunny(dt) {
    const b = bunny, k = clamp((S.t - b.t0) / b.dur, 0, 1); b.air = k < 1 ? 1 : 0;
    b.x = b.from + b.leap * S.ease(k); b.y = Math.sin(k * Math.PI) * 21 * U();
    b.ear += ((k < 1 ? -0.5 : 0) + Math.sin(S.t * 2.1) * 0.05 - b.ear) * Math.min(1, dt * 9);
  }
  function hop(from, leap, dur, mode, gone = 0) {
    const b = bunny; if (mode === 'roam' && b.mode === 'hide') rounds += 1;
    b.dir = Math.sign(leap) || (mode === 'dance' ? -b.dir : b.dir); Object.assign(b, { from, leap, dur, mode, t0: S.t - gone });
    if (mode === 'dance') petals(X(b.from) + rand(-60, 60), soil() - rand(40, 110) * S.Z, 8, ['#ffd76a', '#ff9ec4', '#ffffff', '#c9b1ff']);
  }
  // Para onde cada borboleta vai, igual em todas as telas: numa flor, no ar ou na orelha de quem está parado.
  function perch(i) {
    const R = seeded(Math.floor((S.clock() + i * 0.9) / 4.5) * 131 + i * 17), calm = S.room ? S.room.people.state().filter((p) => p.name && S.room.people.get(p.id).still > 2.2).sort((a, b) => (a.id < b.id ? -1 : 1)) : [], a = R.next(), b = R.next();
    if (calm.length && a < 0.4) { const p = calm[Math.floor(b * calm.length)]; return { x: X(p.x) + (i % 2 ? 9 : -9) * U(), y: feet() - 117 * U() }; }
    if (a < 0.8) { const f = flowers[Math.floor(b * flowers.length)]; return { x: f.x, y: S.B - f.h - 8 }; }
    return { x: X(40 + b * 1520), y: S.B - R.rand(70, 260) * S.Z };
  }
  function step(dt) {
    crowd = [{ x: X(bunny.x), r: 24 * U(), k: 0.55 }]; if (S.room) for (const p of S.room.people.state()) if (p.name) crowd.push({ x: X(p.x), r: 52 * U(), k: 1.15 });
    for (const b of blades) sway(b, dt, 1);
    for (const f of flowers) { sway(f, dt, 0.42); const near = S.mouse.free && Math.hypot(f.x - S.mouse.x, S.B - f.h - S.mouse.y) < 34; f.bloom += ((near ? 1.4 : 1) - f.bloom) * Math.min(1, dt * 7); }
    stepBunny(dt);
    basket.bump = Math.max(0, basket.bump - dt * 3);
    for (const e of eggs.values()) e.t += dt;
    air = air.filter((e) => {
      e.t += dt; if (e.t < 0) return true;
      if (e.state === 'hatch') {
        e.wob = Math.sin(e.t * 42) * 0.24 * Math.min(1, e.t * 2); e.y = e.y0 - Math.abs(Math.sin(Math.min(1, e.t) * Math.PI)) * 26 * S.Z;
        if (e.t <= 1.05) return true;
        petals(e.x, e.y - 8, 12, ['#fff8e6', e.look[0]]); chicks.push({ by: e.by, x: e.at, y: 0, dir: 1, t: 0 }); if (chicks.length > 9 || chicks.filter((c) => c.by === e.by).length > 4) chicks.splice(chicks.length > 9 ? 0 : chicks.findIndex((c) => c.by === e.by), 1); land(e); return false;
      }
      const k = Math.min(1, e.t / e.dur), to = e.pour ? bagOf(null) : bagOf(e.by); e.x = S.lerp(e.x0, to.x, k); e.y = S.lerp(e.y0, to.y, k) - Math.sin(k * Math.PI) * e.high; e.tilt += dt * 9;
      if (k < 1) return true;
      land(e); return false;
    });
    // Os pintinhos, em fila atrás de quem achou o ovo deles.
    const row = new Map(), u = U() / scale(), dancing = S.clock() < danceUntil;
    for (const [i, c] of chicks.entries()) {
      const p = named(c.by), n = row.get(c.by) || 0; row.set(c.by, n + 1); c.t += dt;
      const to = p ? p.x - (S.room.people.get(c.by).turn || 1) * (36 + n * 19) * u : (basketX() - S.L - (44 + i * 19) * S.Z) / scale(), d = to - c.x;
      if (Math.abs(d) > 5) { c.dir = Math.sign(d); c.x += clamp(d, -1, 1) * Math.max(92, Math.abs(d) * 1.4) * dt; c.y = Math.abs(Math.sin(c.t * 13)) * 7 * U(); } else { c.dir = p ? Math.sign(p.x - c.x) || 1 : -1; c.y = Math.max(0, Math.sin(c.t * 2.3 + i * 1.7) - 0.86) * 60 * U() * (dancing ? 1 : 0.6); }
    }
    if (dancing) S.room?.people.party();
    for (const [i, f] of flies.entries()) {
      const m = S.mouse, calm = m.free && S.t - m.at > 1.1 && Math.hypot(m.vx, m.vy) < 12, mine = calm && i < 2 && !named(S.me());
      f.to = mine ? { x: m.x + (i ? 11 : -9), y: m.y - 9 } : perch(i);
      const dx = f.to.x - f.x, dy = f.to.y - f.y, d = Math.hypot(dx, dy) || 1, v = Math.min(120, d * 2.2); f.sit = d < 5;
      f.vx += ((dx / d) * v - f.vx) * dt * 3; f.vy += ((dy / d) * v - f.vy) * dt * 3; f.x += f.vx * dt + (f.sit ? 0 : Math.sin(S.t * 5 + f.p) * 22 * dt); f.y += f.vy * dt + (f.sit ? 0 : Math.cos(S.t * 7.3 + f.p) * 30 * dt);
    }
    bits = bits.filter((b) => { b.t += dt; b.vx *= 1 - dt * 1.7; b.vy = b.vy * (1 - dt * 1.7) + 90 * dt; b.x += (b.vx + Math.sin(S.t * 3 + b.p) * 18) * dt; b.y += b.vy * dt; return b.t < b.life; });
  }
  // ---------- desenho ----------
  function egg(g, x, y, r, e, tilt) {
    g.save(); g.translate(x, y); g.rotate(tilt);
    const path = () => { g.beginPath(); g.moveTo(0, -r * 1.3); g.bezierCurveTo(r * 0.72, -r * 1.3, r, -r * 0.1, r, r * 0.2); g.bezierCurveTo(r, r * 0.82, r * 0.5, r, 0, r); g.bezierCurveTo(-r * 0.5, r, -r, r * 0.82, -r, r * 0.2); g.bezierCurveTo(-r, -r * 0.1, -r * 0.72, -r * 1.3, 0, -r * 1.3); };
    path(); g.fillStyle = e.look[0]; g.fill(); g.save(); path(); g.clip();
    const c = e.look[1];
    if (e.style === 0) { g.fillStyle = c; g.fillRect(-r, -r * 0.42, r * 2, r * 0.3); g.fillRect(-r, r * 0.22, r * 2, r * 0.3); }
    else if (e.style === 1) for (const [a, b] of [[-0.45, -0.6], [0.4, -0.55], [0, -0.1], [-0.65, 0.2], [0.65, 0.22], [-0.25, 0.62], [0.35, 0.68]]) dot(g, a * r, b * r, r * 0.17, c);
    else if (e.style === 2) for (const q of [-0.35, 0.25]) line(g, Array.from({ length: 9 }, (_, i) => [(-1 + i / 4) * r, (q + (i % 2 ? 0.2 : -0.06)) * r]), c, r * 0.17);
    else { S.heart(g, 0, 0, r * 0.42, c); dot(g, -r * 0.62, -r * 0.5, r * 0.12, c); dot(g, r * 0.62, -r * 0.5, r * 0.12, c); dot(g, 0, r * 0.76, r * 0.12, c); }
    g.fillStyle = 'rgb(60 30 90 / 0.16)'; g.beginPath(); g.ellipse(r * 0.5, r * 0.3, r * 0.75, r * 1.3, 0.3, 0, TAU); g.fill(); g.restore();
    g.fillStyle = 'rgb(255 255 255 / 0.6)'; g.beginPath(); g.ellipse(-r * 0.36, -r * 0.58, r * 0.14, r * 0.3, 0.4, 0, TAU); g.fill();
    g.restore();
  }
  const GREENS = ['#4fa35e', '#66b86d', '#3b8a50', '#82c97a'];
  function grass(g, front) {
    for (let t = 0; t < 4; t += 1) {
      g.fillStyle = GREENS[t]; g.beginPath();
      for (const b of blades) { if (b.tone !== t || b.front !== front) continue; const k = front ? 1 : 1.22, tipX = b.x + Math.sin(b.lean) * b.h * k, tipY = S.B - Math.cos(b.lean) * b.h * k, w = 2.5 * S.Z, mx = b.x + Math.sin(b.lean * 0.45) * b.h * 0.55; g.moveTo(b.x - w, S.B); g.quadraticCurveTo(mx - w * 0.7, S.B - b.h * 0.55, tipX, tipY); g.quadraticCurveTo(mx + w * 0.7, S.B - b.h * 0.55, b.x + w, S.B); }
      g.fill();
    }
  }
  function flower(g, f) {
    const tx = f.x + Math.sin(f.lean) * f.h, ty = S.B - Math.cos(f.lean) * f.h, r = 5.6 * S.Z * f.bloom;
    g.strokeStyle = '#3f8f4e'; g.lineWidth = 2.2 * S.Z; g.lineCap = 'round'; g.beginPath(); g.moveTo(f.x, S.B); g.quadraticCurveTo(f.x + Math.sin(f.lean * 0.4) * f.h * 0.5, S.B - f.h * 0.5, tx, ty); g.stroke();
    g.save(); g.translate(tx, ty); g.rotate(f.lean);
    if (f.kind === 'tulip') { g.fillStyle = f.c; g.beginPath(); g.moveTo(-r, r * 0.2); g.quadraticCurveTo(-r * 1.1, -r * 1.2, -r * 0.7, -r * 1.7); g.lineTo(-r * 0.3, -r * 0.95); g.lineTo(0, -r * 1.85); g.lineTo(r * 0.3, -r * 0.95); g.lineTo(r * 0.7, -r * 1.7); g.quadraticCurveTo(r * 1.1, -r * 1.2, r, r * 0.2); g.quadraticCurveTo(0, r * 1.15, -r, r * 0.2); g.fill(); g.fillStyle = 'rgb(255 255 255 / 0.25)'; g.beginPath(); g.ellipse(-r * 0.4, -r * 0.35, r * 0.22, r * 0.7, 0.1, 0, TAU); g.fill(); }
    else if (f.kind === 'daisy') { g.fillStyle = f.c === '#ffd76a' ? '#ffffff' : f.c; for (let i = 0; i < 8; i += 1) { g.save(); g.rotate((i / 8) * TAU + f.p); g.beginPath(); g.ellipse(0, -r * 0.95, r * 0.36, r * 0.78, 0, 0, TAU); g.fill(); g.restore(); } dot(g, 0, 0, r * 0.52, '#ffc94d'); }
    else for (let k = 0; k < 7; k += 1) { const y = k * r * 0.52, w = r * (0.34 + k * 0.045); dot(g, (k % 2 ? 1 : -1) * w * 0.8, y - r, w, k % 3 ? f.c : '#ffffff'); }
    g.restore();
  }
  function drawBunny(g) {
    const b = bunny, up = b.y, air = clamp(up / (21 * U()), 0, 1), u = U() * 1.2, wig = Math.sin(S.t * 13) * 0.5, hidden = b.mode === 'hide', dance = b.mode === 'dance';
    g.save(); g.translate(X(b.x), soil() - up); g.fillStyle = 'rgb(20 50 30 / 0.25)'; g.beginPath(); g.ellipse(0, up + 1, 19 * u * (1 - air * 0.3), 3.4 * u, 0, 0, TAU); g.fill();
    g.scale(u * b.dir, u); if (dance) { g.rotate(-0.55 + Math.sin(S.t * 9) * 0.12); } else g.rotate(-air * 0.22 * (S.t - b.t0 < b.dur / 2 ? 1 : -0.6));
    const white = '#fbf7f4', shade = '#e4dbe2', st = 1 + air * 0.14;
    dot(g, -18 * st, -13, 5.4, '#ffffff');
    g.fillStyle = shade; g.beginPath(); g.ellipse(-9 - air * 7, -2.5, 9.5, 3.6, air * 0.7, 0, TAU); g.fill(); // pata de trás
    g.fillStyle = white; g.beginPath(); g.ellipse(-3, -14, 16.5 * st, 12.2 / st, -0.12, 0, TAU); g.fill(); g.fillStyle = shade; g.beginPath(); g.ellipse(-9, -11.5, 9.4, 9.6, 0, 0, TAU); g.fill(); g.fillStyle = white; g.beginPath(); g.ellipse(-8.4, -12.4, 8.7, 8.8, 0, 0, TAU); g.fill();
    g.fillStyle = white; g.beginPath(); g.ellipse(9 + air * 6, -3.4, 4, 5.4, -0.2 - air * 0.8, 0, TAU); g.fill();
    // Orelhas, que ficam para trás no pulo.
    for (const [k, c] of [[-0.28, shade], [0.02, white]]) { g.save(); g.translate(11.5, -31); g.rotate(k + b.ear); g.fillStyle = c; g.beginPath(); g.ellipse(0, -13, 4.3, 14, 0, 0, TAU); g.fill(); g.fillStyle = '#ffb9cb'; g.beginPath(); g.ellipse(0.4, -12, 2, 9.6, 0, 0, TAU); g.fill(); g.restore(); }
    dot(g, 12.5, -24.5, 10.2, white); g.fillStyle = white; g.beginPath(); g.ellipse(18, -21.6, 6, 5, 0, 0, TAU); g.fill();
    const wink = (S.t % 4.3) > 4.16; if (wink) line(g, [[13.6, -26], [17, -26]], '#3b2a3a', 1.5); else { dot(g, 15.4, -26.3, 1.9, '#3b2a3a'); dot(g, 16, -27, 0.6, '#fff'); }
    dot(g, 12, -21, 2.6, 'rgb(255 150 175 / 0.5)'); dot(g, 23, -22.8 + wig * 0.4, 1.7, '#ff8fab'); g.strokeStyle = 'rgb(90 60 80 / 0.55)'; g.lineWidth = 0.7; for (const k of [-1, 0.6, 2.2]) line(g, [[20, -20.5 + k * 0.6], [28, -21.8 + k * 1.9 + wig]]);
    g.fillStyle = '#7bb8ff'; g.beginPath(); g.moveTo(5, -16.5); g.lineTo(12.6, -14.5); g.lineTo(5.6, -10.5); g.fill(); g.beginPath(); g.moveTo(13, -14.5); g.lineTo(19, -17); g.lineTo(18.6, -10.6); g.fill(); dot(g, 12.6, -14.3, 1.9, '#5a9cf0');
    if (hidden && waiting) { g.save(); g.translate(24, -12); egg(g, 0, 0, 6.6, { look: PASTEL[waiting % 6], style: waiting % 4 }, 0.25); g.restore(); }
    g.restore();
  }
  function chick(g, c) { const u = U() * 1.05; g.save(); g.translate(X(c.x), soil() - c.y); g.scale(u * c.dir, u); line(g, [[-2, -3], [-2.6, 0]], '#ff9f43', 1.4); line(g, [[2, -3], [2.4, 0]], '#ff9f43', 1.4); dot(g, 0, -8, 6.6, '#ffe066'); dot(g, 3, -15.4, 5, '#ffe97f'); g.fillStyle = '#f7c948'; g.beginPath(); g.ellipse(-2, -8, 4, 2.7, 0.4 + Math.sin(c.t * 14) * 0.3 * (c.y > 1 ? 1 : 0), 0, TAU); g.fill(); g.fillStyle = '#ff9f43'; g.beginPath(); g.moveTo(7.4, -16.6); g.lineTo(11, -15); g.lineTo(7.4, -13.6); g.fill(); dot(g, 4.8, -16.4, 0.95, '#3b2a1a'); g.restore(); }
  const found = () => basket.got.length + air.length + [...bags.values()].reduce((n, b) => n + b.length, 0);
  function drawBasket(g, front) {
    const Z = S.Z, x = basketX(), y = soil(), sq = 1 - Math.sin(basket.bump * Math.PI) * 0.1; g.save(); g.translate(x, y); g.scale(Z / sq, Z * sq);
    if (!front) {
      g.strokeStyle = '#a9713f'; g.lineWidth = 4.4; g.beginPath(); g.moveTo(-32, -31); g.bezierCurveTo(-30, -88, 30, -88, 32, -31); g.stroke(); g.strokeStyle = '#c98d55'; g.lineWidth = 1.6; g.stroke();
      const got = basket.got.slice(-12); got.forEach((e, i) => { const row = Math.floor(i / 5), k = i - row * 5; egg(g, -22 + k * 11 + row * 5, -33 - row * 9, 8, e, e.tilt); });
    } else {
      g.fillStyle = '#b57b46'; g.beginPath(); g.moveTo(-36, -34); g.lineTo(36, -34); g.quadraticCurveTo(33, -8, 26, 0); g.lineTo(-26, 0); g.quadraticCurveTo(-33, -8, -36, -34); g.fill();
      for (let r = 0; r < 4; r += 1) for (let c = -4; c <= 4; c += 1) { g.fillStyle = (r + c) % 2 ? '#c98d55' : '#9b6536'; g.beginPath(); g.roundRect(c * (7.6 - r * 0.5) - 3.4, -29 + r * 7.2, 6.6, 5.4, 1.4); g.fill(); }
      g.fillStyle = '#d9a066'; g.beginPath(); g.roundRect(-38, -38, 76, 7, 3.4); g.fill();
      // A plaquinha com a conta.
      line(g, [[-62, 0], [-62, -30]], '#8a5a34', 4); g.fillStyle = '#e8c492'; g.beginPath(); g.roundRect(-84, -48, 44, 22, 4); g.fill(); g.strokeStyle = '#8a5a34'; g.lineWidth = 1.6; g.stroke(); g.fillStyle = '#5a3720'; g.font = '700 13px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; const got = found(); g.fillText(`${got}/${got + eggs.size + waiting}`, -62, -36.6);
    }
    g.restore();
  }
  function butterfly(g, f) { const k = f.sit ? 0.55 + 0.4 * Math.sin(S.t * 3 + f.p) : Math.abs(Math.sin(S.t * 15 + f.p)); g.save(); g.translate(f.x, f.y); g.rotate(clamp(f.vx * 0.006, -0.5, 0.5)); g.scale(S.K, S.K); for (const d of [-1, 1]) { g.save(); g.scale(d * (0.2 + k * 0.8), 1); g.fillStyle = f.c; g.beginPath(); g.ellipse(5.4, -3.6, 5.8, 4.4, -0.6, 0, TAU); g.ellipse(4.4, 3, 4, 3.4, 0.5, 0, TAU); g.fill(); dot(g, 6.4, -4, 1.5, 'rgb(255 255 255 / 0.75)'); g.restore(); } line(g, [[0, -4], [0, 4]], '#4a3350', 1.7); g.lineWidth = 0.8; line(g, [[0, -4], [-2.5, -8]]); line(g, [[0, -4], [2.5, -8]]); g.restore(); }
  function draw(g) {
    back.draw(g, 0, S.B - back.h);
    if (S.B < S.H - 8) { const deep = g.createLinearGradient(0, S.B, 0, S.B + 46); deep.addColorStop(0, 'rgb(38 88 54 / 0.9)'); deep.addColorStop(1, 'rgb(38 88 54 / 0)'); g.fillStyle = deep; g.fillRect(0, S.B - 0.5, S.W, 47); }
    // Fumaça da toca.
    for (let i = 0; i < 4; i += 1) { const k = (S.t * 0.16 + i / 4) % 1; dot(g, homeX() + (27 + Math.sin(k * 5 + i) * 6 + k * 14) * S.Z, S.B - (98 + k * 56) * S.Z, (3 + k * 8) * S.Z, `rgb(255 240 240 / ${(1 - k) * 0.22})`); }
    grass(g, false);
    for (const f of flowers) flower(g, f);
    drawBasket(g, false); drawBasket(g, true);
    S.cast(g, 'draw');
    for (const e of eggs.values()) {
      const pop = e.t < 0.5 ? Math.sin((e.t / 0.5) * Math.PI) * 16 : 0, x = X(e.x), y = soil() - 7 * S.Z - pop, shine = (S.clock() + e.id * 1.7) % 8;
      egg(g, x, y, 10 * S.Z, e, e.tilt);
      if (shine < 0.7) { const k = Math.sin((shine / 0.7) * Math.PI); glow(g, x - 4 * S.Z, y - 9 * S.Z, 13 * S.Z * k, '#ffffff', 0.9); } // um brilho entrega o ovo, de vez em quando
    }
    for (const c of chicks) chick(g, c);
    drawBunny(g);
    grass(g, true);
    for (const e of air) { if (e.t < 0) continue; if (e.state === 'fly') glow(g, e.x, e.y, 26 * S.Z, '#fff3c4', 0.5); egg(g, e.x, e.y, 11 * S.Z, e, e.state === 'hatch' ? e.wob : e.tilt); if (e.state === 'hatch' && e.t > 0.55) line(g, [[e.x - 10 * S.Z, e.y - 2], [e.x - 5 * S.Z, e.y - 6], [e.x, e.y - 1], [e.x + 5 * S.Z, e.y - 6], [e.x + 10 * S.Z, e.y - 2]], '#6b4a5a', 1.5); }
    for (const f of flies) butterfly(g, f);
    for (const b of bits) { g.globalAlpha = Math.min(1, (b.life - b.t) * 1.6); g.save(); g.translate(b.x, b.y); g.rotate(S.t * 2 + b.p); g.fillStyle = b.c; g.beginPath(); g.ellipse(0, 0, b.r, b.r * 0.55, 0, 0, TAU); g.fill(); g.restore(); } g.globalAlpha = 1;
    S.cast(g, 'names');
  }

  resize();
  const nearBunny = (x, y) => Math.abs(x - X(bunny.x)) < 28 * U() && y > soil() - 68 * U();
  const GARDEN = ['#8fd98a', '#ffd76a', '#ffffff'];

  // ---------- os personagens ----------
  // Jardineira na cor da pessoa, camisa creme, galochas, tiara de orelhas de coelho e a cestinha com os ovos.
  const CREAM = '#fff6e4', CREAM2 = '#e6d6bd';
  const wear = {
    cheers: true, tall: 24,
    dance: (p) => ({ hop: 0, tilt: Math.sin(S.t * 1.6 + p.seed) * 0.03, up: 0.3 }),
    sleeve: (_c, front) => (front ? CREAM : CREAM2),
    hand: (_c, front) => (front ? '#ffffff' : '#e9e2ee'),
    leg(g, c, k, fx, fy) {
      const front = k * c.side > 0; line(g, [[k * 4, -16], [fx, fy - 1]], front ? c.color : c.dark, 7.6);
      line(g, [[S.lerp(k * 4, fx, 0.6), S.lerp(-16, fy, 0.6)], [fx, fy]], front ? '#ffd76a' : '#d9a83e', 8); g.fillStyle = front ? '#ffd76a' : '#d9a83e'; g.beginPath(); g.ellipse(fx + c.side * 2.4, fy + 1, 6.6, 3.8, 0, 0, TAU); g.fill();
    },
    torso(g, { side, color, dark, light, breath }) {
      const top = -37 + breath * 0.3; g.fillStyle = CREAM; g.beginPath(); g.moveTo(-8, top); g.quadraticCurveTo(0, -41, 8, top); g.quadraticCurveTo(13, -26, 11.4, -13); g.lineTo(-11.4, -13); g.quadraticCurveTo(-13, -26, -8, top); g.fill();
      const cloth = g.createLinearGradient(-12, 0, 12, 0); cloth.addColorStop(side > 0 ? 0 : 1, dark); cloth.addColorStop(0.5, color); cloth.addColorStop(side > 0 ? 1 : 0, light); g.fillStyle = cloth;
      g.beginPath(); g.moveTo(-6.6, -30); g.lineTo(6.6, -30); g.lineTo(7.4, -23); g.quadraticCurveTo(12.6, -21, 12, -12); g.quadraticCurveTo(0, -9, -12, -12); g.quadraticCurveTo(-12.6, -21, -7.4, -23); g.closePath(); g.fill();
      line(g, [[-6, -29], [-7.4, -37]], color, 3); line(g, [[6, -29], [7.4, -37]], color, 3); dot(g, -5.6, -28, 1.5, '#fff3cf'); dot(g, 5.6, -28, 1.5, '#fff3cf');
      g.strokeStyle = 'rgb(255 255 255 / 0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-4, -25); g.lineTo(-4, -20.6); g.quadraticCurveTo(0, -18.4, 4, -20.6); g.lineTo(4, -25); g.closePath(); g.stroke(); S.heart(g, 0, -22.8, 1.9, '#ffffff');
    },
    neck(g, { light, dark }) { shape(g, [[0, 18.5], [-8, 14.4], [-8, 23]], light); shape(g, [[0, 18.5], [8, 14.4], [8, 23]], light); line(g, [[-3, 18.5], [-6.6, 16.8]], dark, 0.9); line(g, [[3, 18.5], [6.6, 16.8]], dark, 0.9); dot(g, 0, 18.5, 2.5, dark); },
    hat(g, { side, light, p, clock }) {
      const flop = Math.sin(clock * 2.3 + p.seed) * 0.05 - p.moving * side * 0.22 + (p.v || 0) * -0.0006;
      for (const [k, bend] of [[-1, 0], [1, side > 0 ? 0.32 : -0.32]]) {
        g.save(); g.translate(k * 7.4, -14.4); g.rotate(k * 0.16 + flop + (k === side ? bend * 0.4 : 0)); g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(0, -13.4, 5, 15, 0, 0, TAU); g.fill(); g.fillStyle = light; g.beginPath(); g.ellipse(0, -12.4, 2.5, 10.6, 0, 0, TAU); g.fill(); g.restore();
      }
      g.strokeStyle = '#ffffff'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(-15.6, -10.6); g.quadraticCurveTo(0, -23, 15.6, -10.6); g.stroke(); dot(g, side * -12.4, -13, 3.4, '#ff9ec4'); dot(g, side * -12.4, -13, 1.4, '#ffe08a');
      if (!kings.includes(p.id)) return;
      // A coroa de quem achou mais ovos.
      g.save(); g.translate(0, -17.4); shape(g, [[-8.6, 2.6], [-10, -8], [-5, -3], [0, -11], [5, -3], [10, -8], [8.6, 2.6]], '#ffcf4a'); line(g, [[-8.4, 1.4], [8.4, 1.4]], '#fff0b8', 1.6); for (const [x, y] of [[-10, -8.6], [0, -11.8], [10, -8.6]]) dot(g, x, y, 1.9, '#ff6f9c'); g.restore(); glow(g, 0, -22, 19 + Math.sin(clock * 4) * 2, '#ffe28a', 0.4);
    },
    prop(g, { p, front: h }) {
      const bag = bags.get(p.id) || [], swing = Math.sin(p.stride) * p.moving * 0.2; g.save(); g.translate(h.x, h.y); g.rotate(swing);
      g.strokeStyle = '#a9713f'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(-8, 9); g.bezierCurveTo(-8, -3.4, 8, -3.4, 8, 9); g.stroke();
      bag.slice(-5).forEach((e, i) => egg(g, -5.4 + (i % 3) * 5.4 + (i > 2 ? 2.7 : 0), 7.4 - (i > 2 ? 4.4 : 0), 3.9, e, e.tilt));
      shape(g, [[-9.6, 8.6], [9.6, 8.6], [7.4, 18], [-7.4, 18]], '#b57b46'); g.strokeStyle = '#d9a066'; g.lineWidth = 2.4; line(g, [[-9.6, 9], [9.6, 9]]); g.lineWidth = 0.9; g.strokeStyle = '#8f5c31'; for (const y of [12.4, 15.2]) line(g, [[-8.4, y], [8.4, y]]);
      if (bag.length) { g.fillStyle = '#ffffff'; g.strokeStyle = 'rgb(70 40 20 / 0.85)'; g.lineWidth = 2.4; g.font = '800 9px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.strokeText(String(bag.length), 0, 14.2); g.fillText(String(bag.length), 0, 14.2); }
      g.restore(); dot(g, h.x, h.y, 4.1, '#ffffff');
    },
  };
  // O que chega do mundo: os ovos, o coelho e quem achou o quê.
  const lay = (id, x, seed, chick, t) => { if (!eggs.has(id)) eggs.set(id, { id, x, chick, t, ...design(seed) }); };
  function enter(msg) {
    eggs.clear(); bags.clear(); air = []; chicks = []; basket = { got: [], bump: 0 }; kings = msg.w || []; waiting = msg.n || 0; danceUntil = msg.d ? S.clock() + msg.d : -1;
    for (const e of msg.e || []) lay(...e, 9);
    if (msg.b) { const [from, leap, dur, gone, mode] = msg.b; bunny.mode = mode; hop(from, leap, dur, mode, gone); }
    for (const [by, seed, chick] of msg.g || []) { const e = design(seed); if (msg.d) basket.got.push(e); else { if (!bags.has(by)) bags.set(by, []); bags.get(by).push(e); } if (chick && chicks.length < 9) chicks.push({ by, x: S.room.people.get(by)?.x ?? 1300, y: 0, dir: 1, t: rand(0, 9) }); }
  }
  function hear(msg) {
    if (msg.bye) { bags.delete(msg.bye); chicks = chicks.filter((c) => c.by !== msg.bye); kings = kings.filter((k) => k !== msg.bye); }
    if (msg.n !== undefined) waiting = msg.n;
    for (const [kind, ...v] of msg.r || []) {
      if (kind === 'egg') { lay(v[0], v[1], v[2], v[3], 0); petals(X(v[1]), soil() - 8, 5, eggs.get(v[0])?.look || GARDEN); }
      else if (kind === 'take') take(...v);
      else if (kind === 'hop') hop(...v);
      else if (kind === 'win') win(...v);
      else if (kind === 'hide') { basket.got = []; danceUntil = -1; }
      else if (kind === 'puff') puff(S.toX(v[0]), S.toY(v[1]), v[2]);
    }
  }
  const puff = (x, y, seed) => petals(x, y, 7, GARDEN, seeded(seed));

  return {
    step, draw, resize,
    over: (x, y) => (eggAt(x, y) || nearBunny(x, y) ? 'pointer' : null),
    down(x, y) {
      const e = eggAt(x, y); if (e) { S.act({ t: 'take', e: e.id }); return true; }
      // Um carinho no coelho: ele pula e, de vez em quando, bota um ovo a mais.
      if (nearBunny(x, y)) { petals(X(bunny.x), soil() - 46 * U(), 10, ['#ff9ec4', '#ffffff']); S.act({ t: 'pet' }); return true; }
      if (y > S.B - 110 * S.Z && y < S.B) { const s = newSeed(); S.act({ t: 'puff', x: S.fromX(x), y: S.fromY(y), s }); puff(x, y, s); return true; }
      return false;
    },
    // Uma mensagem: pétalas em volta de quem escreveu; alguém que chega ou entra ao vivo: das flores todas.
    cheer(kind, name, key) {
      const R = seeded(key === undefined ? newSeed() : S.hash(`${kind}|${key}`)), by = kind === 'message' && name && S.room?.people.named(name);
      if (by) { petals(X(by.x), feet() - 70 * U(), 18, ['#ff9ec4', '#ffe08a', '#ffffff', '#c9b1ff'], R); return; }
      for (let i = 0; i < (kind === 'message' ? 1 : 7); i += 1) { const f = R.pick(flowers); petals(f.x, S.B - f.h, 14, [f.c, '#ffffff', '#ffe08a'], R); }
    },
    crowd: {
      wear, feet, enter, hear,
      box: () => ({ left: S.L, top: 0, width: wide(), height: soil() }),
      // Com o chat no meio, o alto tem mensagens: só vale perto do capim.
      near: (y) => !S.calm || y > S.B - 130 * S.Z,
      leave() { eggs.clear(); bags.clear(); air = []; chicks = []; kings = []; basket.got = []; waiting = 0; danceUntil = -1; },
    },
    state: () => ({ eggs: [...eggs.values()].map((e) => ({ id: e.id, x: X(e.x), y: soil() - 7 * S.Z, at: e.x })), basket: basket.got.length, found: found(), bags: [...bags].map(([id, b]) => ({ id, n: b.length })), kings, wins, chicks: chicks.map((c) => ({ by: c.by, x: c.x })), bunny: { x: X(bunny.x), at: bunny.from + bunny.leap, y: soil(), mode: bunny.mode }, rounds, petals: bits.length, lean: blades.reduce((a, b) => Math.max(a, Math.abs(b.lean)), 0), flies: flies.map((f) => ({ x: f.x, y: f.y, sit: Boolean(f.sit) })) }),
  };
});

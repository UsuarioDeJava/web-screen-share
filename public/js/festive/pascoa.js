// Páscoa: o jardim ao amanhecer e a caça aos ovos. O capim se abre onde o mouse passa e mostra os ovos
// que o coelho escondeu; clicar num ovo manda ele para a cesta (e de alguns sai um pintinho). Com todos
// achados, o coelho dança e esconde de novo. As borboletas pousam no mouse parado.
WssFestiveScenes.define('pascoa', (S) => {
  const { rand, pick, clamp, dot, glow, line, layer, TAU } = S;
  const PASTEL = [['#ff9ec4', '#fff3b8'], ['#9ad8ff', '#ffffff'], ['#c9b1ff', '#ffe08a'], ['#a8ecc5', '#ff9ec4'], ['#ffd28a', '#c9b1ff'], ['#ffb3a0', '#9ad8ff']];
  let back = null, blades = [], flowers = [], eggs = [], chicks = [], flies = [], bits = [], basket = { got: [], bump: 0 }, found = 0, rounds = 0, danceUntil = -1;
  const bunny = { x: 0, dir: 1, mode: 'roam', t: 0, hop: 0, to: 0, ear: 0, wait: 2, y: 0, plan: [], pet: -9 };

  const wide = () => S.R - S.L, soil = () => S.H - 5 * S.Z, basketX = () => S.R - 66 * S.Z, homeX = () => S.L + 86 * S.Z;
  const spots = () => clamp(Math.round(wide() / 125), 5, 12);

  function resize() {
    const Z = S.Z, h = 260 * Z, w = S.W, at = (k) => S.L + wide() * k;
    back = layer(w, h, (g) => {
      const dawn = g.createLinearGradient(0, 0, 0, h); dawn.addColorStop(0, 'rgb(255 170 190 / 0)'); dawn.addColorStop(0.62, 'rgb(255 176 170 / 0.24)'); dawn.addColorStop(1, 'rgb(255 214 160 / 0.42)'); g.fillStyle = dawn; g.fillRect(0, 0, w, h);
      const sx = at(0.33), sy = h - 92 * Z; glow(g, sx, sy, 150 * Z, '#ffdca0', 0.55); dot(g, sx, sy, 36 * Z, '#ffeec2');
      const hill = (points, a, b) => { const f = g.createLinearGradient(0, h - 120 * Z, 0, h); f.addColorStop(0, a); f.addColorStop(1, b); g.fillStyle = f; g.beginPath(); g.moveTo(0, h); g.lineTo(0, points(0)); for (let x = 0; x <= w; x += 12) g.lineTo(x, points(x)); g.lineTo(w, h); g.fill(); };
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
    blades = Array.from({ length: n }, (_, i) => ({ x: ((i + rand(-0.4, 0.4)) * S.W) / n, h: rand(18, 47) * Z, lean: 0, v: 0, tone: i % 4, front: i % 3 !== 0, p: rand(0, TAU) }));
    flowers = Array.from({ length: Math.round(wide() / 58) }, (_, i, a) => ({ x: S.L + ((i + rand(0.15, 0.85)) * wide()) / Math.round(wide() / 58), h: rand(34, 62) * Z, lean: 0, v: 0, kind: pick(['tulip', 'daisy', 'spike', 'tulip']), c: pick(['#ff8fb8', '#ffd76a', '#b79bff', '#ff9d7a', '#ffffff']), p: rand(0, TAU), bloom: 1 }));
    if (!eggs.length && !found) hide(true);
    if (!bunny.x) bunny.x = homeX() + 60 * Z;
    if (!flies.length) flies = Array.from({ length: 6 }, (_, i) => ({ x: rand(S.L, S.R), y: S.H - rand(60, 220) * Z, vx: 0, vy: 0, to: null, c: pick(['#ffb3d9', '#ffe08a', '#a9d8ff', '#d9c2ff']), p: rand(0, TAU), until: 0 }));
  }
  const newEgg = (x) => ({ x, y: soil(), look: pick(PASTEL), style: Math.floor(rand(0, 4)), chick: Math.random() < 0.3, tilt: rand(-0.35, 0.35), state: 'hidden', t: 0, wob: 0 });
  // Os lugares, sem repetir e longe da toca e da cesta.
  function places() { const n = spots(), a = S.L + 170 * S.Z, b = S.R - 150 * S.Z; return Array.from({ length: n }, (_, i) => a + ((i + rand(0.15, 0.85)) * (b - a)) / n); }
  function hide(now) { if (now) { eggs = places().map(newEgg); return; } bunny.plan = places(); bunny.mode = 'hide'; bunny.t = 0; basket.got = []; found = 0; }

  function petals(x, y, n, colors) { for (let i = 0; i < n; i += 1) { const a = rand(-Math.PI, 0), v = rand(40, 210); bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, life: rand(1.1, 2.4), c: pick(colors), r: rand(2, 4.4), p: rand(0, TAU) }); } if (bits.length > 260) bits.splice(0, bits.length - 260); }
  function take(egg) {
    egg.t = 0; egg.x0 = egg.x; egg.y0 = egg.y - 8 * S.Z;
    egg.state = egg.chick ? 'hatch' : 'fly';
    petals(egg.x, egg.y - 14 * S.Z, 9, egg.look);
  }
  const eggAt = (x, y) => eggs.find((e) => e.state === 'hidden' && Math.abs(x - e.x) < 19 * S.Z && y > e.y - 34 * S.Z);

  // Capim e flores: uma mola por folha; o vento balança e o mouse abre.
  function sway(b, dt, soft) {
    const m = S.mouse, dx = b.x - m.x, near = 72 * S.Z, low = m.free && m.y > S.H - 120 * S.Z;
    let to = Math.sin(S.t * 1.3 + b.x * 0.013 + b.p * 0.3) * 0.11 + Math.sin(S.t * 0.6 + b.x * 0.004) * 0.08;
    if (low && Math.abs(dx) < near) { const k = 1 - Math.abs(dx) / near; to += (Math.sign(dx) || 1) * k * 1.25 * soft + clamp(m.vx * 0.0006, -0.5, 0.5) * k; }
    const bx = b.x - bunny.x; if (Math.abs(bx) < 24 * S.K) to += (Math.sign(bx) || 1) * 0.55 * soft * (1 - Math.abs(bx) / (24 * S.K));
    b.v += (to - b.lean) * 120 * dt; b.v *= 1 - Math.min(0.9, dt * 9); b.lean += b.v * dt;
  }

  function hopTo(x, dt, speed = 1) {
    const d = x - bunny.x; if (Math.abs(d) < 4 && bunny.hop <= 0) return true;
    if (bunny.hop <= 0) { bunny.hop = 1; bunny.leap = clamp(d, -46 * S.K, 46 * S.K); bunny.from = bunny.x; bunny.dir = Math.sign(d) || bunny.dir; }
    bunny.hop -= (dt / 0.44) * speed; const k = 1 - Math.max(0, bunny.hop);
    bunny.x = bunny.from + bunny.leap * S.ease(k); bunny.y = Math.sin(k * Math.PI) * 21 * S.K;
    return false;
  }
  function stepBunny(dt) {
    const b = bunny; b.t += dt; b.y = Math.max(0, b.hop > 0 ? b.y : b.y - dt * 90);
    b.ear += ((b.hop > 0 ? -0.5 : 0) + Math.sin(S.t * 2.1) * 0.05 - b.ear) * Math.min(1, dt * 9);
    if (b.mode === 'hide') {
      if (!b.plan.length) { b.mode = 'roam'; b.wait = 3; rounds += 1; return; }
      if (hopTo(b.plan[0], dt, 1.9)) { const e = newEgg(b.plan.shift()); e.state = 'drop'; eggs.push(e); petals(e.x, e.y - 8, 5, e.look); }
    } else if (b.mode === 'dance') {
      if (b.hop > 0) { hopTo(b.x, dt); return; }
      if (S.t > danceUntil) { hide(false); return; }
      // Pulos no lugar, virando de um lado para o outro.
      b.hop = 1; b.leap = 0; b.from = b.x; b.dir = -b.dir; petals(b.x + rand(-60, 60), soil() - rand(40, 110) * S.Z, 8, ['#ffd76a', '#ff9ec4', '#ffffff', '#c9b1ff']);
    } else {
      if (b.wait > 0) { if (b.hop > 0) hopTo(b.to, dt); b.wait -= dt; if (b.wait <= 0) b.to = clamp(b.x + rand(-300, 300) * S.K, S.L + 130 * S.Z, S.R - 130 * S.Z); return; }
      if (hopTo(b.to, dt)) b.wait = rand(2.4, 7);
    }
  }
  function step(dt) {
    for (const b of blades) sway(b, dt, 1);
    for (const f of flowers) { sway(f, dt, 0.42); const near = S.mouse.free && Math.hypot(f.x - S.mouse.x, S.H - f.h - S.mouse.y) < 34; f.bloom += ((near ? 1.4 : 1) - f.bloom) * Math.min(1, dt * 7); }
    stepBunny(dt);
    basket.bump = Math.max(0, basket.bump - dt * 3);
    for (const e of eggs) {
      e.t += dt;
      if (e.state === 'drop' && e.t > 0.5) e.state = 'hidden';
      if (e.state === 'fly') { const k = Math.min(1, e.t / 0.95), bx = basketX(), by = soil() - 34 * S.Z; e.x = S.lerp(e.x0, bx, k); e.y = S.lerp(e.y0, by, k) - Math.sin(k * Math.PI) * 190 * S.Z; e.tilt += dt * 9; if (k >= 1) { e.state = 'done'; land(e); } }
      if (e.state === 'hatch') { e.wob = Math.sin(e.t * 42) * 0.24 * Math.min(1, e.t * 2); e.y = e.y0 - Math.abs(Math.sin(Math.min(1, e.t / 1) * Math.PI)) * 26 * S.Z; if (e.t > 1.05) { e.state = 'done'; petals(e.x, e.y - 8, 12, ['#fff8e6', e.look[0]]); chicks.push({ x: e.x, y: 0, dir: 1, t: 0, hop: 0, slot: chicks.length }); if (chicks.length > 7) chicks.shift(); land(e); } }
    }
    eggs = eggs.filter((e) => e.state !== 'done');
    chicks.forEach((c, i) => { c.t += dt; const to = basketX() - (44 + i * 19) * S.Z, d = to - c.x; if (Math.abs(d) > 5) { c.dir = Math.sign(d); c.x += clamp(d, -1, 1) * 92 * S.K * dt; c.y = Math.abs(Math.sin(c.t * 13)) * 7 * S.K; } else { c.dir = -1; c.y = Math.max(0, Math.sin(c.t * 2.3 + i * 1.7) - 0.86) * 60 * S.K * (S.t < danceUntil ? 1 : 0.6); } });
    for (const f of flies) {
      const m = S.mouse, calm = m.free && S.t - m.at > 1.1 && Math.hypot(m.vx, m.vy) < 12, mine = calm && flies.indexOf(f) < 2;
      if (mine) { const side = flies.indexOf(f) ? 11 : -9; f.to = { x: m.x + side, y: m.y - 9 }; } else if (!f.to || S.t > f.until) { const t = pick(flowers); f.to = t && Math.random() < 0.6 ? { x: t.x, y: S.H - t.h - 8 } : { x: rand(S.L + 30, S.R - 30), y: S.H - rand(70, 260) * S.Z }; f.until = S.t + rand(2.5, 6); }
      const dx = f.to.x - f.x, dy = f.to.y - f.y, d = Math.hypot(dx, dy) || 1, v = Math.min(120, d * 2.2); f.sit = d < 5;
      f.vx += ((dx / d) * v - f.vx) * dt * 3; f.vy += ((dy / d) * v - f.vy) * dt * 3; f.x += f.vx * dt + (f.sit ? 0 : Math.sin(S.t * 5 + f.p) * 22 * dt); f.y += f.vy * dt + (f.sit ? 0 : Math.cos(S.t * 7.3 + f.p) * 30 * dt);
    }
    bits = bits.filter((b) => { b.t += dt; b.vx *= 1 - dt * 1.7; b.vy = b.vy * (1 - dt * 1.7) + 90 * dt; b.x += (b.vx + Math.sin(S.t * 3 + b.p) * 18) * dt; b.y += b.vy * dt; return b.t < b.life; });
  }
  function land(e) {
    found += 1; basket.bump = 1; basket.got.push({ look: e.look, style: e.style, tilt: rand(-0.5, 0.5) });
    if (!eggs.some((o) => o.state === 'hidden' || (o.state !== 'done' && o !== e)) && bunny.mode !== 'hide') { bunny.mode = 'dance'; bunny.hop = 0; danceUntil = S.t + 9; petals(basketX(), soil() - 60 * S.Z, 40, ['#ffd76a', '#ff9ec4', '#a8ecc5', '#ffffff']); }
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
      for (const b of blades) { if (b.tone !== t || b.front !== front) continue; const k = front ? 1 : 1.22, tipX = b.x + Math.sin(b.lean) * b.h * k, tipY = S.H - Math.cos(b.lean) * b.h * k, w = 2.5 * S.Z, mx = b.x + Math.sin(b.lean * 0.45) * b.h * 0.55; g.moveTo(b.x - w, S.H); g.quadraticCurveTo(mx - w * 0.7, S.H - b.h * 0.55, tipX, tipY); g.quadraticCurveTo(mx + w * 0.7, S.H - b.h * 0.55, b.x + w, S.H); }
      g.fill();
    }
  }
  function flower(g, f) {
    const tx = f.x + Math.sin(f.lean) * f.h, ty = S.H - Math.cos(f.lean) * f.h, r = 5.6 * S.Z * f.bloom;
    g.strokeStyle = '#3f8f4e'; g.lineWidth = 2.2 * S.Z; g.lineCap = 'round'; g.beginPath(); g.moveTo(f.x, S.H); g.quadraticCurveTo(f.x + Math.sin(f.lean * 0.4) * f.h * 0.5, S.H - f.h * 0.5, tx, ty); g.stroke();
    g.save(); g.translate(tx, ty); g.rotate(f.lean);
    if (f.kind === 'tulip') { g.fillStyle = f.c; g.beginPath(); g.moveTo(-r, r * 0.2); g.quadraticCurveTo(-r * 1.1, -r * 1.2, -r * 0.7, -r * 1.7); g.lineTo(-r * 0.3, -r * 0.95); g.lineTo(0, -r * 1.85); g.lineTo(r * 0.3, -r * 0.95); g.lineTo(r * 0.7, -r * 1.7); g.quadraticCurveTo(r * 1.1, -r * 1.2, r, r * 0.2); g.quadraticCurveTo(0, r * 1.15, -r, r * 0.2); g.fill(); g.fillStyle = 'rgb(255 255 255 / 0.25)'; g.beginPath(); g.ellipse(-r * 0.4, -r * 0.35, r * 0.22, r * 0.7, 0.1, 0, TAU); g.fill(); }
    else if (f.kind === 'daisy') { g.fillStyle = f.c === '#ffd76a' ? '#ffffff' : f.c; for (let i = 0; i < 8; i += 1) { g.save(); g.rotate((i / 8) * TAU + f.p); g.beginPath(); g.ellipse(0, -r * 0.95, r * 0.36, r * 0.78, 0, 0, TAU); g.fill(); g.restore(); } dot(g, 0, 0, r * 0.52, '#ffc94d'); }
    else for (let k = 0; k < 7; k += 1) { const y = k * r * 0.52, w = r * (0.34 + k * 0.045); dot(g, (k % 2 ? 1 : -1) * w * 0.8, y - r, w, k % 3 ? f.c : '#ffffff'); }
    g.restore();
  }
  function drawBunny(g) {
    const b = bunny, up = b.y, air = clamp(up / (21 * S.K), 0, 1), u = S.K * 1.08, wig = Math.sin(S.t * 13) * 0.5, hidden = b.mode === 'hide', dance = b.mode === 'dance';
    g.save(); g.translate(b.x, soil() - up); g.fillStyle = 'rgb(20 50 30 / 0.25)'; g.beginPath(); g.ellipse(0, up + 1, 19 * u * (1 - air * 0.3), 3.4 * u, 0, 0, TAU); g.fill();
    g.scale(u * b.dir, u); if (dance) { g.rotate(-0.55 + Math.sin(S.t * 9) * 0.12); } else g.rotate(-air * 0.22 * (b.hop > 0.5 ? 1 : -0.6));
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
    if (hidden && b.plan.length) { g.save(); g.translate(24, -12); egg(g, 0, 0, 6.6, { look: PASTEL[b.plan.length % 6], style: b.plan.length % 4 }, 0.25); g.restore(); }
    g.restore();
  }
  function chick(g, c) { const u = S.K; g.save(); g.translate(c.x, soil() - c.y); g.scale(u * c.dir, u); line(g, [[-2, -3], [-2.6, 0]], '#ff9f43', 1.4); line(g, [[2, -3], [2.4, 0]], '#ff9f43', 1.4); dot(g, 0, -8, 6.6, '#ffe066'); dot(g, 3, -15.4, 5, '#ffe97f'); g.fillStyle = '#f7c948'; g.beginPath(); g.ellipse(-2, -8, 4, 2.7, 0.4 + Math.sin(c.t * 14) * 0.3 * (c.y > 1 ? 1 : 0), 0, TAU); g.fill(); g.fillStyle = '#ff9f43'; g.beginPath(); g.moveTo(7.4, -16.6); g.lineTo(11, -15); g.lineTo(7.4, -13.6); g.fill(); dot(g, 4.8, -16.4, 0.95, '#3b2a1a'); g.restore(); }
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
      line(g, [[-62, 0], [-62, -30]], '#8a5a34', 4); g.fillStyle = '#e8c492'; g.beginPath(); g.roundRect(-84, -48, 44, 22, 4); g.fill(); g.strokeStyle = '#8a5a34'; g.lineWidth = 1.6; g.stroke(); g.fillStyle = '#5a3720'; g.font = '700 13px Inter, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(`${basket.got.length}/${basket.got.length + eggs.length + bunny.plan.length}`, -62, -36.6);
    }
    g.restore();
  }
  function butterfly(g, f) { const k = f.sit ? 0.55 + 0.4 * Math.sin(S.t * 3 + f.p) : Math.abs(Math.sin(S.t * 15 + f.p)); g.save(); g.translate(f.x, f.y); g.rotate(clamp(f.vx * 0.006, -0.5, 0.5)); g.scale(S.K, S.K); for (const d of [-1, 1]) { g.save(); g.scale(d * (0.2 + k * 0.8), 1); g.fillStyle = f.c; g.beginPath(); g.ellipse(5.4, -3.6, 5.8, 4.4, -0.6, 0, TAU); g.ellipse(4.4, 3, 4, 3.4, 0.5, 0, TAU); g.fill(); dot(g, 6.4, -4, 1.5, 'rgb(255 255 255 / 0.75)'); g.restore(); } line(g, [[0, -4], [0, 4]], '#4a3350', 1.7); g.lineWidth = 0.8; line(g, [[0, -4], [-2.5, -8]]); line(g, [[0, -4], [2.5, -8]]); g.restore(); }
  function draw(g) {
    back.draw(g, 0, S.H - back.h);
    // Fumaça da toca.
    for (let i = 0; i < 4; i += 1) { const k = (S.t * 0.16 + i / 4) % 1; dot(g, homeX() + (27 + Math.sin(k * 5 + i) * 6 + k * 14) * S.Z, S.H - (98 + k * 56) * S.Z, (3 + k * 8) * S.Z, `rgb(255 240 240 / ${(1 - k) * 0.22})`); }
    grass(g, false);
    for (const f of flowers) flower(g, f);
    drawBasket(g, false);
    for (const e of eggs) if (e.state === 'hidden' || e.state === 'drop') { const pop = e.state === 'drop' ? Math.sin(Math.min(1, e.t / 0.5) * Math.PI) * 16 : 0; egg(g, e.x, e.y - 7 * S.Z - pop, 10 * S.Z, e, e.tilt); }
    drawBasket(g, true);
    for (const c of chicks) chick(g, c);
    drawBunny(g);
    grass(g, true);
    for (const e of eggs) if (e.state === 'fly' || e.state === 'hatch') { if (e.state === 'fly') glow(g, e.x, e.y, 26 * S.Z, '#fff3c4', 0.5); egg(g, e.x, e.y, 11 * S.Z, e, e.state === 'hatch' ? e.wob : e.tilt); if (e.state === 'hatch' && e.t > 0.55) line(g, [[e.x - 10 * S.Z, e.y - 2], [e.x - 5 * S.Z, e.y - 6], [e.x, e.y - 1], [e.x + 5 * S.Z, e.y - 6], [e.x + 10 * S.Z, e.y - 2]], '#6b4a5a', 1.5); }
    for (const f of flies) butterfly(g, f);
    for (const b of bits) { g.globalAlpha = Math.min(1, (b.life - b.t) * 1.6); g.save(); g.translate(b.x, b.y); g.rotate(S.t * 2 + b.p); g.fillStyle = b.c; g.beginPath(); g.ellipse(0, 0, b.r, b.r * 0.55, 0, 0, TAU); g.fill(); g.restore(); } g.globalAlpha = 1;
  }

  resize();
  const nearBunny = (x, y) => Math.abs(x - bunny.x) < 26 * S.K && y > soil() - 62 * S.K;
  return {
    step, draw, resize,
    over: (x, y) => (eggAt(x, y) || nearBunny(x, y) ? 'pointer' : null),
    down(x, y) {
      const e = eggAt(x, y); if (e) { take(e); return true; }
      // Um carinho no coelho: ele pula e solta um ovo a mais.
      if (nearBunny(x, y)) { if (bunny.hop <= 0) { bunny.hop = 1; bunny.leap = 0; bunny.from = bunny.x; bunny.to = bunny.x; } petals(bunny.x, soil() - 46 * S.K, 10, ['#ff9ec4', '#ffffff']); if (bunny.mode === 'roam' && S.t - bunny.pet > 6) { bunny.pet = S.t; const extra = newEgg(clamp(bunny.x - bunny.dir * 34, S.L + 150 * S.Z, S.R - 140 * S.Z)); extra.state = 'drop'; eggs.push(extra); } return true; }
      if (y > S.H - 110 * S.Z) { petals(x, y, 5, ['#8fd98a', '#ffd76a', '#ffffff']); return true; }
      return false;
    },
    cheer(kind) { const f = pick(flowers); if (f) petals(f.x, S.H - f.h, kind === 'message' ? 14 : 36, [f.c, '#ffffff', '#ffe08a']); if (kind !== 'message' && bunny.mode !== 'hide' && bunny.hop <= 0) { bunny.hop = 1; bunny.leap = 0; bunny.from = bunny.x; } },
    state: () => ({ eggs: eggs.filter((e) => e.state === 'hidden').map((e) => ({ x: e.x, y: e.y - 7 * S.Z })), basket: basket.got.length, chicks: chicks.length, bunny: { x: bunny.x, y: soil(), mode: bunny.mode }, rounds, petals: bits.length, lean: blades.reduce((a, b) => Math.max(a, Math.abs(b.lean)), 0), flies: flies.map((f) => ({ x: f.x, y: f.y, sit: Boolean(f.sit) })) }),
  };
});

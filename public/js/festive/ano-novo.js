// Ano Novo: a virada na praia. O Cristo, o bondinho, a cidade acesa e o mar, que reflete os fogos; na
// areia, a turma de branco pula a cada um. Clicar no céu lança um foguete até ali; segurar carrega um
// maior, que abre em coração, estrela ou chuva de ouro. Nos dez últimos segundos, a contagem se desenha
// no céu e, na virada, vem o ano com um minuto e meio de fogos.
WssFestiveScenes.define('ano-novo', (S) => {
  const { rand, pick, clamp, dot, glow, line, layer, TAU } = S;
  const COLORS = ['#ffd76a', '#ff5fa2', '#7cf0c5', '#8ea2ff', '#ff8a4d', '#ffffff', '#c58bff', '#5fd4ff'];
  const SPARKS = 1100;
  let city = null, people = [], boats = [], sparks = [], rockets = [], flashes = [], charge = null;
  let next = 2.5, launched = 0, second = null, finaleUntil = -1, yearAt = -99, sawCount = false;

  const sand = () => S.H - 20 * S.Z, sea = () => S.H - 74 * S.Z;
  const wide = () => S.R - S.L;

  // ---------- a cidade, desenhada uma vez ----------
  function resize() {
    const Z = S.Z, h = 270 * Z, base = h - 74 * Z, w = S.W, at = (k) => S.L + wide() * k;
    city = layer(w, h, (g) => {
      const air = g.createLinearGradient(0, base - 150 * Z, 0, base);
      air.addColorStop(0, 'rgb(74 62 160 / 0)'); air.addColorStop(1, 'rgb(96 78 190 / 0.34)');
      g.fillStyle = air; g.fillRect(0, base - 150 * Z, w, 150 * Z);
      const hill = (cx, half, high, sharp, color) => {
        g.fillStyle = color; g.beginPath(); g.moveTo(cx - half, base);
        g.bezierCurveTo(cx - half * 0.55, base - high * 0.12, cx - half * sharp, base - high, cx, base - high);
        g.bezierCurveTo(cx + half * sharp, base - high, cx + half * 0.6, base - high * 0.12, cx + half, base); g.fill();
      };
      hill(at(0.05), 260 * Z, 84 * Z, 0.4, '#1b2147'); hill(at(0.95), 280 * Z, 74 * Z, 0.45, '#1b2147'); hill(at(0.5), 330 * Z, 52 * Z, 0.5, '#181e41');
      hill(at(0.2), 210 * Z, 152 * Z, 0.13, '#232a58');
      hill(at(0.67), 92 * Z, 58 * Z, 0.5, '#222955'); hill(at(0.78), 82 * Z, 118 * Z, 0.62, '#283063');
      // O Cristo, aceso no alto.
      const cx = at(0.2), cy = base - 152 * Z;
      glow(g, cx, cy - 11 * Z, 38 * Z, '#cfe0ff', 0.6);
      g.fillStyle = '#eef4ff';
      g.fillRect(cx - 3 * Z, cy - 2 * Z, 6 * Z, 4 * Z); g.fillRect(cx - 1.9 * Z, cy - 17 * Z, 3.8 * Z, 16 * Z); g.fillRect(cx - 10 * Z, cy - 14 * Z, 20 * Z, 2.6 * Z); dot(g, cx, cy - 19 * Z, 2.1 * Z);
      // Os prédios, dos de trás para os da frente.
      for (const [tone, low, high, step] of [['#252c5c', 34, 96, 1.25], ['#1a2048', 20, 62, 1]]) {
        for (let x = -10; x < w; ) {
          const bw = rand(17, 38) * Z * step, k = Math.abs((x - S.L) / wide() - 0.47), tall = rand(low, high) * Z * clamp(0.45 + k * 1.3, 0.5, 1.15);
          g.fillStyle = tone; g.fillRect(x, base - tall, bw - 1.5, tall);
          if (Math.random() < 0.25) g.fillRect(x + bw * 0.45, base - tall - 9 * Z, 1.6, 9 * Z);
          for (let wy = base - tall + 5 * Z; wy < base - 5 * Z; wy += 6.6 * Z) for (let wx = x + 3.5 * Z; wx < x + bw - 5 * Z; wx += 5.8 * Z) {
            if (Math.random() > 0.42) continue;
            g.fillStyle = pick(['#ffd98a', '#ffc46b', '#ffe9b8', '#9fd0ff']); g.globalAlpha = rand(0.35, 0.95); g.fillRect(wx, wy, 2.5 * Z, 3 * Z); g.globalAlpha = 1;
          }
          x += bw;
        }
      }
      // O mar, com a cidade derretida nele.
      const water = g.createLinearGradient(0, base, 0, h - 20 * Z);
      water.addColorStop(0, '#1d2556'); water.addColorStop(1, '#0c1130');
      g.fillStyle = water; g.fillRect(0, base, w, 56 * Z);
      for (let i = 0; i < w / 9; i += 1) { g.fillStyle = pick(['#ffd98a', '#ffc46b', '#9fd0ff']); g.globalAlpha = rand(0.05, 0.22); g.fillRect(rand(0, w), base + rand(0, 6) * Z, rand(1, 2.6) * Z, rand(12, 40) * Z); }
      g.globalAlpha = 1;
      // A areia e o calçadão de ondas.
      const beach = g.createLinearGradient(0, h - 24 * Z, 0, h);
      beach.addColorStop(0, '#8f7a5d'); beach.addColorStop(1, '#5f5040');
      g.fillStyle = beach; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h - 20 * Z); for (let x = 0; x <= w; x += 30) g.lineTo(x, h - 20 * Z + Math.sin(x * 0.013) * 2.4 * Z); g.lineTo(w, h); g.fill();
      g.fillStyle = '#ece7dc'; g.fillRect(0, h - 7 * Z, w, 7 * Z);
      g.fillStyle = '#1b1c26'; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 4) g.lineTo(x, h - 3.5 * Z + Math.sin(x / (9 * Z)) * 2.3 * Z); for (let x = w; x >= 0; x -= 4) g.lineTo(x, h - 0.8 * Z + Math.sin(x / (9 * Z)) * 2.3 * Z); g.fill();
    });
    boats = [0.3, 0.53, 0.88].map((k) => ({ x: at(k), phase: rand(0, 6) }));
    const n = clamp(Math.round(wide() / 62), 7, 30);
    people = Array.from({ length: n }, (_, i) => ({ x: S.L + ((i + rand(0.2, 0.8)) * wide()) / n, y: rand(-5, 5), s: rand(0.86, 1.1), skin: pick(['#8d5a3b', '#c68d62', '#e8b98f', '#5f3b28', '#a9714b']), hair: pick(['#1c1512', '#3a251a', '#6b4526', '#d9b36a', '#181818']), dress: Math.random() < 0.45, long: Math.random() < 0.5, spark: Math.random() < 0.2, bottle: i % 7 === 3, joy: 0, phase: rand(0, 6) }));
  }

  // ---------- fogos ----------
  function spark(x, y, vx, vy, life, color, extra) { if (sparks.length < SPARKS) sparks.push({ x, y, vx, vy, age: 0, life, color, grav: 95, drag: 1.5, size: 1.9, ...extra }); }
  const KINDS = ['peony', 'peony', 'ring', 'double', 'willow', 'crackle', 'palm'];
  function burst(x, y, power, kind, color) {
    const other = pick(COLORS), dim = S.calm ? 0.8 : 1;
    flashes.push({ x, y, color, a: 1, power: power * dim });
    for (const p of people) p.joy = Math.max(p.joy, rand(0.5, 1) * Math.min(1.4, power));
    const all = (n, fn) => { for (let i = 0; i < n; i += 1) fn(i / n, i); };
    const v = 150 * power * S.K * dim;
    if (kind === 'ring') all(40, (k) => { const a = k * TAU; spark(x, y, Math.cos(a) * v * 1.15, Math.sin(a) * v * 0.5, rand(1.1, 1.4), color, { grav: 40 }); }), all(22, () => { const a = rand(0, TAU), q = rand(0.1, 0.5); spark(x, y, Math.cos(a) * v * q, Math.sin(a) * v * q, rand(0.8, 1.3), other); });
    else if (kind === 'willow') all(70, () => { const a = rand(0, TAU), q = Math.sqrt(Math.random()); spark(x, y, Math.cos(a) * v * q, Math.sin(a) * v * q - 20, rand(2, 3), '#ffcf6b', { grav: 62, drag: 1.15, size: 1.6, long: 2.4 }); });
    else if (kind === 'palm') all(9, (k) => { const a = k * TAU + 0.2; all(8, (q) => spark(x, y, Math.cos(a) * v * (1.25 - q * 0.6), Math.sin(a) * v * (1.25 - q * 0.6) - 30, rand(1.3, 1.9), color, { grav: 80, size: 2.4 - q, long: 1.6 })); });
    else if (kind === 'heart') all(74, (k) => { const a = k * TAU, hx = 16 * Math.sin(a) ** 3, hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)); spark(x, y, hx * v * 0.075, hy * v * 0.075, rand(1.5, 1.8), '#ff5f8f', { grav: 26 }); });
    else if (kind === 'star') all(80, (k) => { const a = k * TAU - 1.5708, q = Math.abs(((k * 5) % 1) - 0.5) * 2, r = 0.5 + q * 0.75; spark(x, y, Math.cos(a) * v * r * 1.1, Math.sin(a) * v * r * 1.1, rand(1.4, 1.7), color, { grav: 26 }); });
    else {
      all(Math.round(56 + power * 16), () => { const a = rand(0, TAU), q = 0.72 + Math.random() * 0.34; spark(x, y, Math.cos(a) * v * q, Math.sin(a) * v * q, rand(1.1, 1.7), color, { flick: kind === 'crackle' }); });
      if (kind === 'double') all(30, (k) => { const a = k * TAU; spark(x, y, Math.cos(a) * v * 0.48, Math.sin(a) * v * 0.48, rand(1, 1.4), other); });
    }
  }
  // Um foguete sai da balsa mais perto e sobe até (x, y).
  function launch(x, y, power = 1, kind = pick(KINDS), color = pick(COLORS)) {
    if (rockets.length > 14) return;
    const from = boats.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a), boats[0]);
    launched += 1;
    rockets.push({ x: from.x, y: sea() + 14 * S.Z, x0: from.x, y0: sea() + 14 * S.Z, tx: x, ty: Math.min(y, sea() - 46 * S.Z), t: 0, dur: clamp((S.H - y) / 780, 0.55, 1.15), power, kind, color });
  }
  const auto = (power) => launch(rand(S.L + wide() * 0.08, S.R - wide() * 0.08), rand(S.H * 0.13, S.H * 0.46), power);
  // Um texto feito de faíscas: elas correm para o lugar delas, seguram e caem.
  function write(text, hold, color) {
    const px = Math.round(Math.min(S.H * 0.3, (wide() * 0.8) / (text.length * 0.62)) * (S.calm ? 0.7 : 1)), node = document.createElement('canvas');
    node.width = Math.ceil(px * 0.7 * text.length + 20); node.height = Math.ceil(px * 1.1);
    const c = node.getContext('2d', { willReadFrequently: true }); c.font = `800 ${px}px Inter, system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, node.width / 2, node.height / 2);
    const data = c.getImageData(0, 0, node.width, node.height).data, cx = (S.L + S.R) / 2, cy = S.H * 0.26, gap = Math.max(5, px / (text.length > 2 ? 22 : 28));
    sparks = sparks.filter((s) => !s.tx);
    for (let y = gap / 2; y < node.height; y += gap) for (let x = gap / 2; x < node.width; x += gap) {
      if (data[(Math.floor(y) * node.width + Math.floor(x)) * 4 + 3] < 128) continue;
      sparks.push({ x: cx + rand(-14, 14), y: cy + rand(-14, 14), vx: 0, vy: 0, age: 0, life: hold + rand(0.35, 0.8), hold, color: color || pick(['#ffd76a', '#ffe9b0', '#fff6da']), grav: 150, drag: 0.6, size: Math.max(1.7, gap * 0.27), tx: cx - node.width / 2 + x + rand(-0.8, 0.8), ty: cy - node.height / 2 + y + rand(-0.8, 0.8) });
    }
    flashes.push({ x: cx, y: cy, color: '#ffd76a', a: 1, power: 1.2 });
    for (const p of people) p.joy = Math.max(p.joy, 0.9);
  }

  function counting() {
    const c = S.count;
    if (!c) return;
    const left = Math.ceil(c.left / 1000);
    if (left > 0) { sawCount = true; if (left <= 10 && left !== second) write(String(left), 0.62, left <= 3 ? '#ff7a9c' : null); second = left; return; }
    // A virada (ou a sala abriu já no dia 1): o ano no céu; na virada, um minuto e meio de fogos.
    if (second !== 0) { second = 0; if (sawCount) finaleUntil = S.t + 90; yearAt = -99; }
    if (S.t - yearAt > (S.t < finaleUntil ? 16 : 55)) { yearAt = S.t; write(String(c.year), 4.2); }
  }

  function step(dt) {
    counting();
    const party = S.t < finaleUntil;
    if (S.t > next) { auto(party ? rand(0.9, 1.7) : rand(0.65, 1.1)); if (party && Math.random() < 0.4) auto(rand(0.7, 1.2)); next = S.t + (party ? rand(0.22, 0.75) : rand(2.6, 6.5) * (S.calm ? 1.6 : 1)); }
    for (const b of boats) b.y = sea() + 17 * S.Z + Math.sin(S.t * 1.3 + b.phase) * 1.4;
    rockets = rockets.filter((r) => {
      r.t += dt / r.dur;
      const k = 1 - (1 - Math.min(1, r.t)) ** 1.7;
      r.x = S.lerp(r.x0, r.tx, k) + Math.sin(r.t * 17) * 2; r.y = S.lerp(r.y0, r.ty, k);
      spark(r.x, r.y, rand(-14, 14), rand(20, 70), rand(0.25, 0.55), '#ffcf8a', { size: 1.3, grav: 40 });
      if (r.t < 1) return true;
      burst(r.tx, r.ty, r.power, r.kind, r.color);
      return false;
    });
    // Estrelinha: o mouse passeando solta faíscas.
    const m = S.mouse;
    if (m.free && S.t - m.at < 0.12) for (let i = 0; i < 2; i += 1) { const a = rand(0, TAU), v = rand(20, 95); spark(m.x, m.y, Math.cos(a) * v, Math.sin(a) * v, rand(0.2, 0.5), pick(['#ffe9b0', '#ffd76a', '#ffffff']), { size: 1.2, grav: 130 }); }
    if (charge) { charge.x = m.x; charge.y = m.y; charge.k = Math.min(1, (S.t - charge.t0) / 1.1); if (Math.random() < 0.7) { const a = rand(0, TAU), r = 16 + charge.k * 34; spark(charge.x + Math.cos(a) * r, charge.y + Math.sin(a) * r, -Math.cos(a) * r * 2.6, -Math.sin(a) * r * 2.6, 0.36, charge.color, { grav: 0, drag: 0, size: 1.5 }); } }
    sparks = sparks.filter((s) => {
      s.age += dt;
      if (s.tx && s.age < s.hold) { const k = Math.min(1, dt * 10); s.x += (s.tx - s.x) * k; s.y += (s.ty - s.y) * k; return true; }
      const slow = 1 - Math.min(0.9, s.drag * dt);
      s.vx *= slow; s.vy = s.vy * slow + s.grav * dt; s.x += s.vx * dt; s.y += s.vy * dt;
      return s.age < s.life && s.y < sea() + 6;
    });
    flashes = flashes.filter((f) => (f.a -= dt * 0.85) > 0);
    for (const p of people) p.joy = Math.max(party ? 0.55 : 0, p.joy - dt * 0.42);
  }

  // ---------- desenho ----------
  function person(g, p) {
    const u = S.Z * 1.08 * p.s, hop = p.joy > 0.05 ? Math.abs(Math.sin(S.t * 6.4 + p.phase)) * 8 * Math.min(1, p.joy) * u : 0, up = clamp(p.joy * 1.5, 0, 1), wave = Math.sin(S.t * 9 + p.phase) * 2.4 * up;
    g.save(); g.translate(p.x, S.H - 9 * S.Z + p.y * S.Z - hop); g.scale(u, u); g.lineCap = 'round';
    g.strokeStyle = p.skin; g.lineWidth = 2.3;
    const kick = hop > 2 ? 1.6 : 0;
    line(g, [[-1.8, -9], [-2 - kick, 0]]); line(g, [[1.8, -9], [2 + kick, 0]]);
    // De costas, olhando o céu: os braços sobem com a festa.
    line(g, [[-3.6, -18], [-6.5 - up, S.lerp(-12, -25, up) + wave]]); line(g, [[3.6, -18], [6.5 + up, S.lerp(-12, -25, up) - wave]]);
    g.fillStyle = '#f6f7fb';
    g.beginPath(); g.moveTo(-3.8, -19.5); g.quadraticCurveTo(0, -21, 3.8, -19.5); if (p.dress) { g.lineTo(5.6, -5.5); g.quadraticCurveTo(0, -3.6, -5.6, -5.5); } else { g.lineTo(3.4, -10); g.lineTo(3.6, -5); g.lineTo(-3.6, -5); g.lineTo(-3.4, -10); } g.fill();
    dot(g, 0, -23.6, 3.4, p.hair); if (p.long) { g.beginPath(); g.moveTo(-3.3, -23); g.quadraticCurveTo(-3.6, -17, -2, -16.4); g.lineTo(2, -16.4); g.quadraticCurveTo(3.6, -17, 3.3, -23); g.fill(); }
    if (p.spark) { const sx = 6.5 + up, sy = S.lerp(-14, -28, up) - wave; glow(g, sx, sy, 9 + Math.sin(S.t * 30 + p.phase) * 2, '#ffd76a', 0.85); g.strokeStyle = '#fff3cf'; g.lineWidth = 0.6; for (let i = 0; i < 6; i += 1) { const a = rand(0, TAU); line(g, [[sx, sy], [sx + Math.cos(a) * rand(2, 5), sy + Math.sin(a) * rand(2, 5)]]); } }
    if (p.bottle) { g.save(); g.translate(-6.5 - up, S.lerp(-13, -27, up) + wave); g.rotate(-0.25); g.fillStyle = '#1f6b4a'; g.fillRect(-1.3, -6, 2.6, 6); g.fillRect(-0.6, -9, 1.2, 3); g.fillStyle = '#ffd76a'; g.fillRect(-0.7, -9.4, 1.4, 1.6); g.restore(); }
    g.restore();
  }
  function draw(g) {
    const Z = S.Z, horizon = sea();
    // O clarão no céu fica atrás da cidade.
    for (const f of flashes) glow(g, f.x, f.y, 250 * f.power * S.K, f.color, f.a * f.a * 0.3);
    city.draw(g, 0, S.H - city.h);
    // O bondinho vai e volta.
    const at = (k) => S.L + wide() * k, x0 = at(0.67), y0 = horizon - 58 * Z, x1 = at(0.78), y1 = horizon - 117 * Z, k = S.ease(0.5 + 0.5 * Math.sin(S.t * 0.13)), sag = (q) => S.lerp(y0, y1, q) + Math.sin(q * Math.PI) * 9 * Z;
    g.strokeStyle = 'rgb(210 220 255 / 0.4)'; g.lineWidth = 1; g.beginPath(); for (let i = 0; i <= 12; i += 1) g.lineTo(S.lerp(x0, x1, i / 12), sag(i / 12)); g.stroke();
    const bx = S.lerp(x0, x1, k), by = sag(k); glow(g, bx, by + 4 * Z, 12 * Z, '#ffd98a', 0.6); g.fillStyle = '#f3d08a'; g.fillRect(bx - 4 * Z, by + 1.5 * Z, 8 * Z, 5 * Z); g.fillStyle = '#8c5a2b'; g.fillRect(bx - 4 * Z, by + 5 * Z, 8 * Z, 1.4 * Z);
    // Os fogos na água, em faixas que tremem.
    g.save(); g.beginPath(); g.rect(0, horizon, S.W, 54 * Z); g.clip(); g.globalCompositeOperation = 'lighter';
    for (const f of flashes) {
      glow(g, f.x, horizon + 20 * Z, 120 * f.power * Z, f.color, f.a * 0.6, 34 * Z);
      g.fillStyle = f.color;
      for (let i = 0; i < 9; i += 1) { const w = (62 - i * 4) * f.power * Z * (0.6 + 0.4 * Math.sin(S.t * 7 + i * 1.9 + f.x)); g.globalAlpha = f.a * 0.34 * (1 - i / 11); g.fillRect(f.x - w / 2 + Math.sin(S.t * 3.1 + i * 1.3) * 7 * Z, horizon + (3 + i * 5.6) * Z, w, 1.7 * Z); }
    }
    g.fillStyle = '#a9b8ff'; for (let i = 0; i < 26; i += 1) { const y = horizon + 4 * Z + ((i * 37) % 48) * Z, x = ((i * 149 + S.t * (5 + (i % 5) * 2)) % (S.W + 80)) - 40; g.globalAlpha = 0.07 + 0.09 * Math.abs(Math.sin(S.t * 0.9 + i)); g.fillRect(x, y, (18 + (i % 4) * 11) * Z, 1.2 * Z); }
    g.restore();
    for (const b of boats) { g.fillStyle = '#0a0e24'; g.beginPath(); g.moveTo(b.x - 15 * Z, b.y - 4 * Z); g.lineTo(b.x + 15 * Z, b.y - 4 * Z); g.lineTo(b.x + 11 * Z, b.y + 2 * Z); g.lineTo(b.x - 11 * Z, b.y + 2 * Z); g.fill(); g.fillRect(b.x - 5 * Z, b.y - 9 * Z, 9 * Z, 5 * Z); dot(g, b.x - 13 * Z, b.y - 6 * Z, 1.3 * Z, '#ff6b6b'); dot(g, b.x + 13 * Z, b.y - 6 * Z, 1.3 * Z, '#7cf0c5'); }
    for (const p of people) person(g, p);
    // As faíscas somam luz umas nas outras.
    g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
    for (const s of sparks) {
      const left = 1 - s.age / s.life, held = s.tx && s.age < s.hold;
      g.globalAlpha = held ? 0.75 + 0.25 * Math.sin(S.t * 14 + s.tx) : s.flick && left < 0.5 ? (Math.random() < 0.5 ? 1 : 0.1) : Math.min(1, left * 1.7);
      if (held) { dot(g, s.x, s.y, s.size, s.color); continue; }
      const tail = 0.045 * (s.long || 1);
      g.strokeStyle = s.color; g.lineWidth = s.size; g.beginPath(); g.moveTo(s.x - s.vx * tail, s.y - s.vy * tail); g.lineTo(s.x, s.y); g.stroke();
    }
    g.globalAlpha = 1;
    for (const r of rockets) glow(g, r.x, r.y, 11, '#ffe2a8', 0.95);
    for (const f of flashes) if (f.a > 0.75) glow(g, f.x, f.y, 60 * f.power, '#ffffff', (f.a - 0.75) * 3);
    if (charge) { glow(g, charge.x, charge.y, 20 + charge.k * 46, charge.color, 0.5 + 0.3 * charge.k); g.strokeStyle = charge.color; g.lineWidth = 2.4; g.beginPath(); g.arc(charge.x, charge.y, 15 + charge.k * 13, -1.5708, -1.5708 + charge.k * TAU); g.stroke(); }
    else if (S.mouse.free && S.t - S.mouse.at < 1.6) glow(g, S.mouse.x, S.mouse.y, 15 + Math.sin(S.t * 28) * 3, '#ffd76a', 0.7);
    g.globalCompositeOperation = 'source-over';
  }

  resize();
  return {
    step, draw, resize, over: () => 'crosshair',
    down(x, y) { charge = { x, y, k: 0, t0: S.t, color: pick(COLORS) }; return true; },
    up(x, y) { if (!charge) return; const { k, color } = charge; charge = null; launch(x, y, 0.8 + k * 1.15, k > 0.75 ? pick(['heart', 'star', 'willow', 'palm']) : undefined, color); },
    cheer(kind) { if (kind === 'message') auto(0.75); else for (let i = 0; i < 3; i += 1) auto(rand(0.8, 1.3)); if (kind === 'live') launch((S.L + S.R) / 2, S.H * 0.2, 1.5, 'heart'); },
    state: () => ({ launched, sparks: sparks.length, rockets: rockets.length, written: sparks.filter((s) => s.tx).length, finale: S.t < finaleUntil, joy: people.reduce((a, p) => a + p.joy, 0) }),
  };
});

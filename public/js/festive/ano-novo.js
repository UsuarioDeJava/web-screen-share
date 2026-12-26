// Ano Novo: a virada na praia. O Cristo, o bondinho, a cidade acesa e o mar, que reflete os fogos; na
// areia, a turma de branco pula a cada um. Clicar no céu lança um foguete até ali; segurar carrega um
// maior, que abre em coração, estrela ou chuva de ouro. Nos dez últimos segundos, a contagem se desenha
// no céu e, na virada, vem o ano com um minuto e meio de fogos.
// Dentro da sala, é a mesma praia para todo mundo (server/fest-beach.js): cada pessoa tem um personagem de
// branco na areia, que segura o foguete e o solta da mão, e cada estouro é o mesmo em todas as telas.
WssFestiveScenes.define('ano-novo', (S) => {
  const { rand, pick, clamp, dot, glow, line, layer, seeded, TAU } = S;
  const COLORS = ['#ffd76a', '#ff5fa2', '#7cf0c5', '#8ea2ff', '#ff8a4d', '#ffffff', '#c58bff', '#5fd4ff'];
  const SPARKS = 1100;
  const WORLD = { W: 1600, SKY: 826 }; // o mundo do servidor: a largura, e o céu até o mar
  const PARTY = 90; // s de fogos na virada
  let city = null, people = [], boats = [], sparks = [], rockets = [], flashes = [], puffs = [], charge = null;
  let next = 2.5, launched = 0, second = null, shown = null, aimedAt = 0, bursts = [];

  const sea = () => S.B - 74 * S.Z;
  const wide = () => S.R - S.L;
  const newSeed = () => Math.floor(Math.random() * 0x7fffffff);
  // Do mundo de todos para a janela, e de volta: um foguete em cima do Cristo é em cima do Cristo para todos.
  const toX = (x) => S.L + (x / WORLD.W) * wide(), toY = (y) => (y / WORLD.SKY) * sea();
  const fromX = (x) => clamp(((x - S.L) / wide()) * WORLD.W, 10, WORLD.W - 10), fromY = (y) => clamp((y / sea()) * WORLD.SKY, 10, WORLD.SKY - 46);
  const since = () => (S.count ? (S.now() - S.count.at) / 1000 : -1e9); // s desde a virada
  const party = () => { const t = since(); return t >= 0 && t < PARTY; };

  // ---------- a cidade, desenhada uma vez ----------
  // Com o mesmo sorteio em todas as telas: os mesmos prédios e a mesma turma.
  function resize() {
    const { next: chance, rand, pick } = seeded(2027);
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
          if (chance() < 0.25) g.fillRect(x + bw * 0.45, base - tall - 9 * Z, 1.6, 9 * Z);
          for (let wy = base - tall + 5 * Z; wy < base - 5 * Z; wy += 6.6 * Z) for (let wx = x + 3.5 * Z; wx < x + bw - 5 * Z; wx += 5.8 * Z) {
            if (chance() > 0.42) continue;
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
    people = Array.from({ length: n }, (_, i) => ({ x: S.L + ((i + rand(0.2, 0.8)) * wide()) / n, y: rand(-5, 5), s: rand(0.86, 1.1), skin: pick(['#8d5a3b', '#c68d62', '#e8b98f', '#5f3b28', '#a9714b']), hair: pick(['#1c1512', '#3a251a', '#6b4526', '#d9b36a', '#181818']), dress: chance() < 0.45, long: chance() < 0.5, spark: chance() < 0.2, bottle: i % 7 === 3, joy: 0, phase: rand(0, 6) }));
  }

  // ---------- fogos ----------
  function spark(x, y, vx, vy, life, color, extra) { if (sparks.length < SPARKS) sparks.push({ x, y, vx, vy, age: 0, life, color, grav: 95, drag: 1.5, size: 1.9, ...extra }); }
  const KINDS = ['peony', 'peony', 'ring', 'double', 'willow', 'crackle', 'palm'];
  function burst(x, y, power, kind, color, { next: chance, rand, pick }) {
    const other = pick(COLORS), dim = S.calm ? 0.8 : 1;
    flashes.push({ x, y, color, a: 1, power: power * dim });
    for (const p of people) p.joy = Math.max(p.joy, S.rand(0.5, 1) * Math.min(1.4, power));
    S.room?.people.party();
    const all = (n, fn) => { for (let i = 0; i < n; i += 1) fn(i / n, i); };
    const v = 150 * power * S.K * dim;
    if (kind === 'ring') all(40, (k) => { const a = k * TAU; spark(x, y, Math.cos(a) * v * 1.15, Math.sin(a) * v * 0.5, rand(1.1, 1.4), color, { grav: 40 }); }), all(22, () => { const a = rand(0, TAU), q = rand(0.1, 0.5); spark(x, y, Math.cos(a) * v * q, Math.sin(a) * v * q, rand(0.8, 1.3), other); });
    else if (kind === 'willow') all(70, () => { const a = rand(0, TAU), q = Math.sqrt(chance()); spark(x, y, Math.cos(a) * v * q, Math.sin(a) * v * q - 20, rand(2, 3), '#ffcf6b', { grav: 62, drag: 1.15, size: 1.6, long: 2.4 }); });
    else if (kind === 'palm') all(9, (k) => { const a = k * TAU + 0.2; all(8, (q) => spark(x, y, Math.cos(a) * v * (1.25 - q * 0.6), Math.sin(a) * v * (1.25 - q * 0.6) - 30, rand(1.3, 1.9), color, { grav: 80, size: 2.4 - q, long: 1.6 })); });
    else if (kind === 'heart') all(74, (k) => { const a = k * TAU, hx = 16 * Math.sin(a) ** 3, hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)); spark(x, y, hx * v * 0.075, hy * v * 0.075, rand(1.5, 1.8), '#ff5f8f', { grav: 26 }); });
    else if (kind === 'star') all(80, (k) => { const a = k * TAU - 1.5708, q = Math.abs(((k * 5) % 1) - 0.5) * 2, r = 0.5 + q * 0.75; spark(x, y, Math.cos(a) * v * r * 1.1, Math.sin(a) * v * r * 1.1, rand(1.4, 1.7), color, { grav: 26 }); });
    else {
      all(Math.round(56 + power * 16), () => { const a = rand(0, TAU), q = 0.72 + chance() * 0.34; spark(x, y, Math.cos(a) * v * q, Math.sin(a) * v * q, rand(1.1, 1.7), color, { flick: kind === 'crackle' }); });
      if (kind === 'double') all(30, (k) => { const a = k * TAU; spark(x, y, Math.cos(a) * v * 0.48, Math.sin(a) * v * 0.48, rand(1, 1.4), other); });
    }
    bursts = [...bursts.slice(-29), { x: Math.round(fromX(x)), y: Math.round(fromY(y)), kind, color, mark: chance() }]; // para conferir entre telas
  }
  // Um foguete sobe até (x, y). O número sorteado diz a cor, o tipo e cada faísca dele. Sai da mão de quem
  // soltou (from) ou da balsa mais perto. big: 1 abre em desenho; 2, em coração.
  const colorOf = (seed) => seeded(seed).pick(COLORS);
  function launch({ x, y, power = 1, big = 0, seed = newSeed(), from = null }) {
    if (rockets.length > (S.room ? 30 : 14)) return;
    const R = seeded(seed), color = R.pick(COLORS), kind = big === 2 ? 'heart' : big ? R.pick(['heart', 'star', 'willow', 'palm']) : R.pick(KINDS);
    if (!from) { const b = boats.reduce((a, o) => (Math.abs(o.x - x) < Math.abs(a.x - x) ? o : a), boats[0]); from = { x: b.x, y: sea() + 14 * S.Z }; }
    launched += 1;
    if (from.id) puffs.push({ x: from.x, y: from.y, a: 1, color });
    rockets.push({ x: from.x, y: from.y, x0: from.x, y0: from.y, tx: x, ty: Math.min(y, sea() - 46 * S.Z), t: 0, dur: clamp(1.15 - y / S.H * 0.95, 0.55, 1.15), power, kind, color, R });
  }
  // Os fogos das balsas; com um número, os mesmos em todas as telas.
  function auto(power, seed = newSeed()) { const R = seeded(seed + 1); launch({ x: toX(R.rand(0.08, 0.92) * WORLD.W), y: toY(R.rand(0.14, 0.5) * WORLD.SKY), power, seed }); }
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
    S.room?.people.party();
  }

  function counting() {
    if (!S.count) return;
    const t = since(), left = Math.ceil(-t);
    if (t < 0) { if (left <= 10 && left !== second) write(String(left), 0.62, left <= 3 ? '#ff7a9c' : null); second = left; shown = null; return; }
    // A virada (ou a sala abriu já no dia 1): o ano no céu, de tempos em tempos.
    const turn = t < PARTY ? Math.floor(t / 16) : 6 + Math.floor((t - PARTY) / 55);
    if (turn !== shown) { shown = turn; write(String(S.count.year), 4.2); }
  }

  function step(dt) {
    counting();
    const on = party();
    // Na sala, quem solta os das balsas é o servidor.
    if (!S.room && S.t > next) { auto(on ? rand(0.9, 1.7) : rand(0.65, 1.1)); if (on && Math.random() < 0.4) auto(rand(0.7, 1.2)); next = S.t + (on ? rand(0.22, 0.75) : rand(2.6, 6.5) * (S.calm ? 1.6 : 1)); }
    if (S.room) hold(on);
    for (const b of boats) b.y = sea() + 17 * S.Z + Math.sin(S.t * 1.3 + b.phase) * 1.4;
    rockets = rockets.filter((r) => {
      r.t += dt / r.dur;
      const k = 1 - (1 - Math.min(1, r.t)) ** 1.7;
      r.x = S.lerp(r.x0, r.tx, k) + Math.sin(r.t * 17) * 2; r.y = S.lerp(r.y0, r.ty, k);
      spark(r.x, r.y, rand(-14, 14), rand(20, 70), rand(0.25, 0.55), '#ffcf8a', { size: 1.3, grav: 40 });
      if (r.t < 1) return true;
      burst(r.tx, r.ty, r.power, r.kind, r.color, r.R);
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
    puffs = puffs.filter((f) => (f.a -= dt * 3) > 0);
    for (const p of people) p.joy = Math.max(on ? 0.55 : 0, p.joy - dt * 0.42);
  }

  // ---------- os personagens ----------
  // A roupa: branco dos pés à cabeça, com chinelo, barra, colar de flores e as listras do chapéu na cor da pessoa.
  const wear = {
    cheers: true, tall: 17,
    sleeve: (_c, front) => (front ? '#f4f6fc' : '#cdd5ea'),
    hand: (c, front) => (front ? c.light : c.color),
    leg(g, c, k, fx, fy) {
      g.strokeStyle = k * c.side > 0 ? '#eef1f9' : '#c6cfe5'; g.lineWidth = 7.4; g.beginPath(); g.moveTo(k * 4, -16); g.lineTo(fx, fy - 1); g.stroke();
      g.fillStyle = c.light; g.beginPath(); g.ellipse(fx + c.side * 2, fy + 1, 5.8, 2.9, 0, 0, TAU); g.fill();
      g.strokeStyle = c.dark; g.lineWidth = 2; g.beginPath(); g.moveTo(fx - 3.6, fy + 3.2); g.lineTo(fx + c.side * 4 + 3.6, fy + 3.2); g.stroke();
    },
    torso(g, { side, color, breath }) {
      const shirt = g.createLinearGradient(-12, 0, 13, 0);
      shirt.addColorStop(0, side > 0 ? '#c3cce4' : '#ffffff'); shirt.addColorStop(0.55, '#f6f8fd'); shirt.addColorStop(1, side > 0 ? '#ffffff' : '#c3cce4');
      g.fillStyle = shirt;
      g.beginPath(); g.moveTo(-8, -37 + breath * 0.3); g.quadraticCurveTo(0, -41, 8, -37 + breath * 0.3); g.quadraticCurveTo(13, -26, 11.4, -12.5); g.quadraticCurveTo(0, -9.5, -11.4, -12.5); g.quadraticCurveTo(-13, -26, -8, -37 + breath * 0.3); g.fill();
      g.strokeStyle = 'rgb(120 134 176 / 0.55)'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(side * 2, -34); g.lineTo(side * 2.4, -12); g.stroke();
      g.strokeStyle = color; g.lineWidth = 3; g.beginPath(); g.moveTo(-11, -13.4); g.quadraticCurveTo(0, -10.2, 11, -13.4); g.stroke();
    },
    neck(g, { color, light }) {
      for (let i = 0; i <= 8; i += 1) { const a = (i / 8 - 0.5) * 2, x = a * 11.5, y = 14 + (1 - a * a) * 8.5; dot(g, x, y, 3.1, i % 3 === 0 ? color : i % 3 === 1 ? '#ffd76a' : light); dot(g, x, y, 1.1, '#ffffff'); }
    },
    hat(g, { side, color, clock, p }) {
      const tip = { x: -side * 3, y: -36 };
      const cone = g.createLinearGradient(-10, 0, 11, 0);
      cone.addColorStop(0, side > 0 ? '#bcc6e0' : '#ffffff'); cone.addColorStop(0.5, '#f4f6fd'); cone.addColorStop(1, side > 0 ? '#ffffff' : '#bcc6e0');
      g.fillStyle = cone; g.beginPath(); g.moveTo(-10.5, -13.4); g.quadraticCurveTo(0, -18.2, 10.5, -13.4); g.lineTo(tip.x, tip.y); g.closePath(); g.fill();
      // As listras descem em volta do cone.
      g.save(); g.clip(); g.strokeStyle = color; g.lineWidth = 3.6;
      for (const y of [-13, -21, -29, -37]) line(g, [[-13, y + 3.4], [13, y - 4.2]]);
      g.restore();
      g.strokeStyle = '#ffd76a'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(-10.6, -13.4); g.quadraticCurveTo(0, -18.2, 10.6, -13.4); g.stroke();
      const sway = Math.sin(clock * 5 + p.seed) * 1.4 * (0.3 + p.moving);
      for (const [dx, dy] of [[-3.4, -1], [3.4, -0.6], [0, -3.6], [-1.6, 1.6], [2, 1.4]]) dot(g, tip.x + dx + sway, tip.y + dy, 2.2, '#ffd76a');
      dot(g, tip.x + sway, tip.y - 0.6, 2.3, '#fff3cf');
    },
    // Na mão: a estrelinha acesa; segurando um foguete, o tubo dele, que brilha mais quanto mais tempo.
    prop(g, c) {
      const { p, front: h, side, clock } = c, k = p.arms, held = p.reach || p.last;
      if (k < 0.5 || !held) {
        const x = h.x + side * 1.5, y = h.y, tx = x + side * 5.5, ty = y - 10;
        g.strokeStyle = '#aab2c8'; g.lineWidth = 1; line(g, [[x, y], [tx, ty]]);
        g.globalCompositeOperation = 'lighter'; glow(g, tx, ty, 12 + Math.sin(clock * 31 + p.seed) * 2.6, '#ffd76a', 0.85);
        g.strokeStyle = '#fff3cf'; g.lineWidth = 0.8; for (let i = 0; i < 7; i += 1) { const a = rand(0, TAU), q = rand(3, 7.5); line(g, [[tx, ty], [tx + Math.cos(a) * q, ty + Math.sin(a) * q]]); }
        g.globalCompositeOperation = 'source-over';
        return;
      }
      const { dx, dy, far } = arms(p, held, c.big), lit = held.lit || 0;
      g.save(); g.translate(dx * far * k, -30 + dy * far * k); g.rotate(Math.atan2(dy, dx) + 1.5708);
      g.fillStyle = held.color; g.fillRect(-3.4, -TUBE, 6.8, TUBE + 5); g.fillStyle = 'rgb(255 255 255 / 0.75)'; g.fillRect(-3.4, -TUBE + 4, 6.8, 2.6); g.fillRect(-3.4, -4, 6.8, 2.6); g.fillStyle = 'rgb(20 16 40 / 0.35)'; g.fillRect(1.4, -TUBE, 2, TUBE + 5);
      if (lit) { g.globalCompositeOperation = 'lighter'; glow(g, 0, -TUBE - 1, 8 + lit * 17 + Math.sin(clock * 34) * 2, held.color, 0.55 + lit * 0.45); glow(g, 0, -TUBE - 1, 4 + lit * 6, '#ffffff', 0.9); g.globalCompositeOperation = 'source-over'; }
      g.restore();
    },
  };
  const TUBE = 17;
  // Para onde os braços vão (igual ao de js/fest-people.js, para o foguete sair da ponta do tubo).
  function arms(p, held, big) { const x = (held.x - p.x) / big, y = (held.y - p.y) / big + 30, d = Math.hypot(x, y) || 1, dx = x / d, dy = y / d; return { dx, dy, far: Math.min(22 + clamp(-dy, 0, 1) * 24, Math.max(8, d - (held.r * 0.7) / big)) }; }
  const feet = () => S.B - 3 * S.Z;
  const handle = (x, y, id) => ({ by: id, x: (x - S.L) / S.room.scale, y: (y - feet()) / S.room.scale, r: 4, tight: true });
  // A ponta do tubo na mão de uma pessoa, na janela.
  function muzzle(id, x, y) {
    const p = S.room?.people.get(id); if (!p || p.y === null) return null;
    const { scale, size } = S.room, big = 1.25 * size, { dx, dy, far } = arms(p, handle(x, y, id), big), q = far + TUBE;
    return { id, x: S.L + (p.x + dx * q * big) * scale, y: feet() + (p.y + (-30 + dy * q) * big) * scale };
  }
  // O que cada um segura agora: brilhando enquanto carrega; solto, os braços ainda ficam um instante no alto.
  function hold(on) {
    const { holds, people: all, act } = S.room, me = all.me()?.id;
    if (charge && me) {
      const h = holds.get(me) || {};
      holds.set(me, Object.assign(h, handle(charge.x, charge.y, me), { color: charge.color, lit: 0.12 + charge.k * 0.88, until: Infinity }));
      const t = performance.now(), x = Math.round(fromX(charge.x)), y = Math.round(fromY(charge.y));
      if (t - aimedAt > 60 && (charge.sx !== x || charge.sy !== y)) { aimedAt = t; charge.sx = x; charge.sy = y; act({ t: 'aim', x, y, s: charge.seed }); }
    }
    for (const [id, h] of holds) { if (h.since !== undefined) h.lit = 0.12 + 0.88 * clamp((S.t - h.since) / 1.1, 0, 1); if (S.t > h.until) holds.delete(id); }
    if (on) all.party();
  }
  function shoot(id, x, y, seed) { S.room.holds.set(id, { ...handle(x, y, id), color: colorOf(seed), lit: 0, until: S.t + 0.42 }); return muzzle(id, x, y); }
  // O que chega da sala: quem está segurando um foguete, e os que subiram.
  function hear(msg) {
    const me = S.room.people.me()?.id;
    for (const [id, x, y, seed, sec] of msg.a || []) {
      const h = S.room.holds.get(id);
      if (id === me) continue;
      if (x === undefined) { if (h && h.until === Infinity) S.room.holds.delete(id); continue; }
      S.room.holds.set(id, Object.assign(h || {}, handle(toX(x), toY(y), id), { color: colorOf(seed), since: h?.since ?? S.t - sec, until: Infinity }));
    }
    // Com a sala escondida, não acumula para estourar tudo na volta.
    if (document.hidden || document.fullscreenElement) return;
    for (const [x, y, power, big, seed, by] of msg.r || []) launch({ x: toX(x), y: toY(y), power, big, seed, from: by ? shoot(by, toX(x), toY(y), seed) : null });
  }

  // ---------- desenho ----------
  function person(g, p) {
    const u = S.Z * 1.08 * p.s, hop = p.joy > 0.05 ? Math.abs(Math.sin(S.t * 6.4 + p.phase)) * 8 * Math.min(1, p.joy) * u : 0, up = clamp(p.joy * 1.5, 0, 1), wave = Math.sin(S.t * 9 + p.phase) * 2.4 * up;
    g.save(); g.translate(p.x, S.B - 9 * S.Z + p.y * S.Z - hop); g.scale(u, u); g.lineCap = 'round';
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
    city.draw(g, 0, S.B - city.h);
    // Com o chat no meio, a praia fica em cima do campo de digitar e some por trás dele.
    if (S.B < S.H - 8) { const deep = g.createLinearGradient(0, S.B, 0, S.B + 46); deep.addColorStop(0, 'rgb(27 28 38 / 0.9)'); deep.addColorStop(1, 'rgb(27 28 38 / 0)'); g.fillStyle = deep; g.fillRect(0, S.B - 0.5, S.W, 47); }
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
    S.cast(g, 'draw');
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
    for (const f of puffs) { glow(g, f.x, f.y, 16 + (1 - f.a) * 22, '#ffffff', f.a * 0.8); glow(g, f.x, f.y, 34 * S.K, f.color, f.a * 0.8); }
    for (const r of rockets) glow(g, r.x, r.y, 11, '#ffe2a8', 0.95);
    for (const f of flashes) if (f.a > 0.75) glow(g, f.x, f.y, 60 * f.power, '#ffffff', (f.a - 0.75) * 3);
    if (charge) { glow(g, charge.x, charge.y, 20 + charge.k * 46, charge.color, 0.5 + 0.3 * charge.k); g.strokeStyle = charge.color; g.lineWidth = 2.4; g.beginPath(); g.arc(charge.x, charge.y, 15 + charge.k * 13, -1.5708, -1.5708 + charge.k * TAU); g.stroke(); }
    else if (S.mouse.free && S.t - S.mouse.at < 1.6) glow(g, S.mouse.x, S.mouse.y, 15 + Math.sin(S.t * 28) * 3, '#ffd76a', 0.7);
    g.globalCompositeOperation = 'source-over';
    S.cast(g, 'names');
  }

  resize();
  return {
    step, draw, resize, over: () => 'crosshair',
    down(x, y) {
      const seed = newSeed();
      charge = { x, y, k: 0, t0: S.t, seed, color: colorOf(seed) };
      const p = S.room?.people.me(); if (p) p.to = p.x; // mira parado
      return true;
    },
    up(x, y) {
      if (!charge) return;
      const { k, seed } = charge, power = 0.8 + k * 1.15, big = k > 0.75 ? 1 : 0, me = S.room?.people.me()?.id;
      charge = null;
      if (me) S.room.act({ t: 'fire', x: fromX(x), y: fromY(y), v: power, big, s: seed });
      launch({ x, y, power, big, seed, from: me ? shoot(me, x, y, seed) : null });
    },
    // Uma mensagem solta um foguete da mão de quem escreveu; alguém que chega ou entra ao vivo, três das balsas.
    cheer(kind, name, key) {
      const seed = key === undefined ? newSeed() : S.hash(`${kind}|${key}`), R = seeded(seed + 7), by = kind === 'message' && name && S.room?.people.named(name);
      if (by) { const x = toX(clamp(by.x + R.rand(-170, 170), 60, WORLD.W - 60)), y = toY(R.rand(0.2, 0.5) * WORLD.SKY); launch({ x, y, power: 0.75, seed, from: shoot(by.id, x, y, seed) }); return; }
      if (kind === 'message') { auto(0.75, seed); return; }
      for (let i = 0; i < 3; i += 1) auto(R.rand(0.8, 1.3), seed + i * 31);
      if (kind === 'live') launch({ x: toX(WORLD.W / 2), y: toY(WORLD.SKY * 0.24), power: 1.5, big: 2, seed }); // i18n-ok
    },
    crowd: {
      wear, feet, hear,
      box: () => ({ left: S.L, top: 0, width: wide(), height: (sea() * 900) / WORLD.SKY }),
      // Com o chat no meio, o céu tem mensagens: só vale perto da areia.
      near: (y) => !S.calm || y > sea() - 60 * S.Z,
      leave() { charge = null; },
    },
    state: () => ({ launched, sparks: sparks.length, rockets: rockets.length, aims: rockets.map((q) => ({ x: fromX(q.tx), y: fromY(q.ty), kind: q.kind, color: q.color })), bursts, written: sparks.filter((q) => q.tx).length, finale: party(), since: since(), joy: people.reduce((n, p) => n + p.joy, 0), holds: S.room ? [...S.room.holds].map(([id, h]) => ({ id, lit: h.lit || 0 })) : [] }),
  };
});

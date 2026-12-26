// Os personagens das datas festivas: cada pessoa da sala é um bonequinho com a foto dela no rosto, que anda
// até debaixo do mouse. No Natal, segura a bola de neve com as mãos para cima, joga, e leva bola na cara.
//   WssFestPeople.create({ who(id), me(), powder(x, y, vx, vy, r), wear }) -> { take(lista, inteira), bye(id), me(), get(id), named(nome), go(x), cheer(nome),
//     party(), jump(id), fling(id, x), hit(h, core), struck(b, x0, y0, core), threw(b, core), step(dt, core, minhaBola), draw(g, core, escala, tamanho), names(...), state() }
//     jump: dá dois pulinhos; fling: joga algo para o lado de x, com o braço
//     who: { name, letter, color, ink, photo }; h: { id, by, at: 'face' | 'body', dir, r }
//     wear: a roupa da data, com leg(g, c, lado, x, y), torso(g, c), neck(g, c), hat(g, c), sleeve(c, frente), hand(c, frente) e, se tiver, prop(g, c)
//       (o que leva na mão), breath (o bafo no frio), cheers (levanta os braços na festa), tall (px a mais de chapéu, ou uma conta pela pessoa), dance(p) -> { hop, tilt, up } (parado, no
//       ritmo), back(g, c) (o que fica nas costas), ink (a cor do contorno grosso) e ring (a do aro do rosto). A do Natal é a WINTER.
//   WssFestPeople.arms(p, segura, tamanho) -> { dx, dy, far }: para onde vão os braços de quem segura algo, e até onde.
(function () {
  const Core = window.WssSnowCore;
  const TAU = 6.2832;
  const FACE = 5.2, PATCH = 4; // s com neve na cara e no casaco
  const DOWN = 1.7; // s no chão depois de uma bola grande
  const BIG = 1.25; // o desenho é feito num boneco menor
  const HEAD = Core.HEAD.y, HEAD_R = Core.HEAD.r / BIG, NECK = HEAD / BIG;
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // O casaco: a cor da pessoa, mais clara e mais escura.
  function shade(hex, k) {
    const n = parseInt(String(hex).replace('#', '').slice(0, 6), 16), t = k < 0 ? 0 : 255, a = Math.abs(k);
    const part = (v) => Math.round(v + (t - v) * a);
    return Number.isFinite(n) ? `rgb(${part((n >> 16) & 255)} ${part((n >> 8) & 255)} ${part(n & 255)})` : '#7c8cff';
  }
  const photos = new Map(); // endereço -> imagem
  function photo(url) {
    if (!url) return null;
    let img = photos.get(url);
    if (!img) { img = new Image(); img.src = url; photos.set(url, img); }
    return img.complete && img.naturalWidth ? img : null;
  }

  // A roupa do Natal: casaco com barra de pelo, botas, cachecol e gorro, na cor da pessoa.
  const spot = (g, x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
  const WINTER = {
    breath: true,
    sleeve: (c, front) => (front ? c.color : c.dark),
    hand: (_c, front) => (front ? '#fbfcff' : '#dfe6f3'),
    leg(g, c, k, fx, fy) {
      g.strokeStyle = '#2c3350'; g.lineWidth = 7; g.beginPath(); g.moveTo(k * 4, -16); g.lineTo(fx, fy); g.stroke();
      g.fillStyle = '#5b3a24'; g.beginPath(); g.ellipse(fx + c.side * 2.2, fy + 1, 6.4, 4, 0, 0, TAU); g.fill();
      g.strokeStyle = '#f2ede4'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(fx - 4, fy - 3.2); g.lineTo(fx + 4, fy - 3.2); g.stroke();
    },
    torso(g, { side, color, dark, light, breath }) {
      const coat = g.createLinearGradient(-12, 0, 13, 0);
      coat.addColorStop(0, side > 0 ? dark : light); coat.addColorStop(0.5, color); coat.addColorStop(1, side > 0 ? light : dark);
      g.fillStyle = coat;
      g.beginPath(); g.moveTo(-8, -37 + breath * 0.3); g.quadraticCurveTo(0, -41, 8, -37 + breath * 0.3); g.quadraticCurveTo(14.5, -26, 12.5, -13); g.quadraticCurveTo(0, -9.5, -12.5, -13); g.quadraticCurveTo(-14.5, -26, -8, -37 + breath * 0.3); g.fill();
      g.strokeStyle = 'rgb(255 255 255 / 0.4)'; g.lineWidth = 1.3; g.beginPath(); g.moveTo(side * 2, -36); g.lineTo(side * 2.4, -12); g.stroke();
      g.strokeStyle = '#f7f9fe'; g.lineWidth = 4.4; g.beginPath(); g.moveTo(-11.6, -12.6); g.quadraticCurveTo(0, -9, 11.6, -12.6); g.stroke();
    },
    // A ponta do cachecol fica solta no vento.
    neck(g, { p, side, clock }) {
      const wave = Math.sin(clock * 3 + p.seed) * 1.6 + p.moving * 5;
      g.strokeStyle = '#e23d52'; g.lineWidth = 6.4; g.beginPath(); g.moveTo(-10, 14.5); g.quadraticCurveTo(0, 20, 10, 14.5); g.stroke();
      g.lineWidth = 5; g.beginPath(); g.moveTo(-side * 7, 17); g.quadraticCurveTo(-side * (11 + wave), 21, -side * (13 + wave * 1.7), 27 - p.moving * 5); g.stroke();
    },
    hat(g, { p, side, light, dark }) {
      const cap = g.createLinearGradient(-16, -30, 16, -10);
      cap.addColorStop(0, light); cap.addColorStop(1, dark);
      g.fillStyle = cap; g.beginPath(); g.moveTo(-HEAD_R - 0.5, -9.5); g.quadraticCurveTo(-HEAD_R + 1, -28, 0, -29.5); g.quadraticCurveTo(HEAD_R - 1, -28, HEAD_R + 0.5, -9.5); g.quadraticCurveTo(0, -14.5, -HEAD_R - 0.5, -9.5); g.fill();
      g.strokeStyle = '#fbfcff'; g.lineWidth = 5.6; g.beginPath(); g.moveTo(-HEAD_R + 0.2, -9.6); g.quadraticCurveTo(0, -15.4, HEAD_R - 0.2, -9.6); g.stroke();
      const flop = Math.sin(p.stride * 2) * p.moving * 1.4;
      spot(g, -side * 1.5 + flop, -31.5, 5.2, '#e8eef9'); spot(g, -side * 1.5 + flop - 1, -32.6, 4, '#ffffff');
    },
  };

  // De dentro do desenho, a partir dos ombros (30 acima dos pés).
  function arms(p, held, big) {
    const x = (held.x - p.x) / big, y = (held.y - p.y) / big + 30, d = Math.hypot(x, y) || 1, dx = x / d, dy = y / d;
    return { dx, dy, far: Math.min(22 + clamp(-dy, 0, 1) * 24, Math.max(8, d - (held.r * 0.7) / big)) };
  }

  function create({ who, me: myId, powder = () => {}, wear = WINTER }) {
    const people = new Map();
    let clock = 0;
    const me = () => people.get(myId()) || null;
    function take(list, full = false) {
      const seen = new Set();
      for (const [id, x, to, v] of list || []) {
        seen.add(id);
        const p = people.get(id);
        if (!p) { people.set(id, { id, x, to, v, y: null, face: 1, stride: 0, moving: 0, arms: 0, reach: null, hitAt: -99, patchAt: -99, downAt: -99, throwAt: -99, side: 1, big: 1, seed: rand(0, 9), still: 0, blobs: [] }); continue; }
        if (id === myId() && !full) { if (Math.abs(x - p.x) > 160) p.x = x; continue; } // o meu, quem sabe é o mouse daqui
        p.to = to; p.v = v; p.x = Math.abs(x - p.x) > 170 ? x : p.x + (x - p.x) * 0.4;
      }
      if (full) for (const id of [...people.keys()]) if (!seen.has(id)) people.delete(id);
    }
    const bye = (id) => people.delete(id);
    // Mandou mensagem ou entrou: dá dois pulinhos.
    const named = (name) => [...people.values()].find((p) => who(p.id)?.name === name) || null;
    const cheer = (name) => { const p = named(name); if (p) p.joyAt = clock; };
    // Todos comemoram, cada um no seu tempo.
    const joyful = (p) => { const joy = clock - (p.joyAt ?? -9); return joy >= 0 && joy < 1.1; };
    const party = () => { for (const p of people.values()) if (!(clock - (p.joyAt ?? -9) < 1.1)) p.joyAt = clock + rand(0, 0.35); };
    const jump = (id) => { const p = people.get(id); if (p && !joyful(p)) p.joyAt = clock; };
    const fling = (id, x) => { const p = people.get(id); if (!p) return; p.throwAt = clock; if (Math.abs(x - p.x) > 6) p.turn = Math.sign(x - p.x); };
    const go = (x) => { const p = me(); if (p) p.to = x; };
    const down = (p) => clock - p.downAt < DOWN;

    // ---------- bolada ----------
    function hit({ id, at, dir, r }) {
      const p = people.get(id);
      if (!p) return;
      const y = (p.y ?? 860) - (at === 'face' ? HEAD : Core.HEAD.body), n = clamp(Math.round(r * 1.3), 12, 40);
      for (let i = 0; i < n; i += 1) powder(p.x + rand(-8, 8), y + rand(-10, 8), dir * rand(-60, 230) + rand(-60, 60), -rand(20, 260), rand(1.4, 4.4));
      p.side = dir; p.big = clamp(r / 14, 0.8, 1.6);
      if (at === 'face') { p.hitAt = clock; p.blobs = Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * TAU + rand(-0.25, 0.25), r: rand(0.55, 0.95), d: rand(0.25, 0.62), fall: rand(0.6, 1.5) })); }
      else { p.patchAt = clock; }
      p.joltAt = clock;
      if (r > 25) p.downAt = clock; // uma bola grande derruba
    }
    // A bola que joguei encostou em alguém? O servidor confirma logo depois.
    function struck(b, x0, y0, core) {
      const dx = b.x - x0, dy = b.y - y0, len = dx * dx + dy * dy || 1;
      const near = (x, y, r) => { const t = clamp(((x - x0) * dx + (y - y0) * dy) / len, 0, 1); return Math.hypot(x0 + dx * t - x, y0 + dy * t - y) < r + b.r * 0.8; };
      for (const p of people.values()) if (p.id !== myId() && (near(p.x, core.top(p.x) - HEAD, Core.HEAD.r) || near(p.x, core.top(p.x) - Core.HEAD.body, 15))) return true;
      return false;
    }
    // Joguei: o braço vai junto, e uma bola pequena acerta o caminho até o rosto que estava na mira.
    function threw(b, core) {
      const p = me();
      if (p && Math.hypot(b.vx, b.vy) > 300) { p.throwAt = clock; p.face = Math.sign(b.vx) || p.face; }
      core.aim(b, [...people.values()].filter((o) => o.id !== myId()).map((o) => ({ id: o.id, x: o.x + o.v * 0.2, y: core.top(o.x) - HEAD })));
    }

    function step(dt, core, mine) {
      clock += dt;
      const balls = new Map(core.balls.filter((b) => b.by && b.by !== true).map((b) => [b.by, b]));
      for (const p of people.values()) {
        const x0 = p.x;
        if (!down(p)) Core.walk(p, dt); else p.v = 0;
        const speed = Math.abs(p.x - x0) / dt, holding = p.id === myId() ? mine : balls.get(p.id) || null;
        p.moving += (clamp(speed / 60, 0, 1) - p.moving) * Math.min(1, dt * 10);
        p.stride += (Math.abs(p.x - x0)) / 9;
        p.still = speed > 8 || holding ? 0 : p.still + dt;
        const ground = core.top(p.x) + 2;
        p.y = p.y === null ? ground : p.y + (ground - p.y) * Math.min(1, dt * 13);
        if (holding && !p.reach && p.id !== myId()) p.face = Math.sign(holding.x - p.x) || p.face;
        if (!holding && p.reach && p.id !== myId() && Math.hypot(p.reach.vx || 0, p.reach.vy || 0) > 300) p.throwAt = clock;
        p.reach = holding;
        if (holding?.tight) p.last = { ...holding }; // os braços descem de onde estavam
        p.arms += ((holding ? 1 : 0) - p.arms) * Math.min(1, dt * 9);
        p.up = (p.up || 0) + ((wear.cheers && joyful(p) ? 1 : 0) - (p.up || 0)) * Math.min(1, dt * 8);
        const look = holding && Math.abs(holding.x - p.x) > 14 ? Math.sign(holding.x - p.x) : speed > 14 ? Math.sign(p.x - x0) : 0;
        if (look) p.turn = look;
        p.face += ((p.turn || 1) - p.face) * Math.min(1, dt * 11);
        // O bafo no frio, de vez em quando, parado.
        if (!wear.breath) continue;
        p.breath = (p.breath ?? rand(1, 5)) - dt;
        if (p.breath < 0) { p.breath = rand(3.2, 6.5); if (!down(p)) for (let i = 0; i < 3; i += 1) puffs.push({ x: p.x + p.face * 19, y: p.y - HEAD + 9, vx: p.face * rand(8, 20), vy: -rand(5, 13), r: rand(2, 3.6), t: -i * 0.12, life: 1.3 }); }
      }
      for (const f of puffs) { f.t += dt; if (f.t > 0) { f.x += f.vx * dt; f.y += f.vy * dt; f.r += dt * 4; } }
      for (let i = puffs.length - 1; i >= 0; i -= 1) if (puffs[i].t > puffs[i].life) puffs.splice(i, 1);
    }
    const puffs = [];

    // ---------- desenho ----------
    const dot = spot;
    function limb(g, x0, y0, x1, y1, bend, width, color) { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + bend, (y0 + y1) / 2 + Math.abs(bend) * 0.4, x1, y1); g.stroke(); }
    function body(g, p, look, scale, grow) {
      const { color, ink } = look, big = BIG * grow, dark = shade(color, -0.42), light = shade(color, 0.28), m = p.moving, idle = 1 - m, side = p.face < 0 ? -1 : 1;
      const breath = Math.sin(clock * 2 + p.seed) * 0.8 * idle, joy = clock - (p.joyAt ?? -9), sway = wear.dance?.(p), hop = joyful(p) ? Math.abs(Math.sin((joy / 1.1) * TAU)) * 11 * grow : Math.abs(Math.sin(p.stride)) * 2.6 * m + (sway?.hop || 0) * idle * grow;
      const jolt = clock - (p.joltAt ?? -9), back = jolt < 0.6 ? Math.sin((jolt / 0.6) * 3.1416) * 0.34 * p.side * p.big : 0;
      const t = clock - p.downAt, lay = t < DOWN ? clamp(t / 0.18, 0, 1) * clamp((DOWN - t) / 0.35, 0, 1) : 0;
      g.save();
      g.translate(p.x, p.y - hop); g.scale(big, big);
      g.rotate(back + lay * 1.45 * p.side + p.v * 0.00028 + (sway?.tilt || 0) * idle);
      g.lineCap = 'round'; g.lineJoin = 'round';
      const c = { p, name: look.name, side, color, ink, dark, light, breath, clock, scale, big };
      wear.back?.(g, c);
      for (const k of [1, -1]) {
        const s = p.stride + (k > 0 ? 0 : 3.1416);
        wear.leg(g, c, k, k * 4.6 * (1 - m * 0.5) + Math.sin(s) * 8.5 * m * side, -3.5 - Math.max(0, Math.cos(s)) * 4.5 * m);
      }
      // As mãos: para a bola, no arremesso, ou balançando.
      const swing = Math.sin(p.stride) * 8 * m, throwing = clamp((clock - p.throwAt) / 0.34, 0, 1), arc = clock - p.throwAt < 0.34;
      const hand = (k) => {
        const up = Math.max(p.up || 0, (sway?.up || 0) * idle), rest = { x: k * (13 + up * 7) + swing * k * side * 0.5 * (1 - up), y: -17 + breath * 0.5 - up * (31 + Math.sin(clock * 11 + p.seed + k) * 3) };
        if (arc) { const a = -2.4 + throwing * 2.9; return k * side > 0 ? { x: side * Math.cos(a) * 19 + side * 6, y: -30 + Math.sin(a) * 19 } : rest; }
        const held = p.reach || p.last;
        if (p.arms < 0.02 || !held) return rest;
        // pull: a mão de trás puxa a corda.
        const { dx, dy, far: reach } = arms(p, held, big), far = reach - (held.pull && k * side < 0 ? held.pull : 0), spread = held.tight ? 2.6 : clamp(held.r * 0.35, 3, 11) + clamp(-dy, 0, 1) * 13, to = { x: dx * far - dy * spread * k, y: -30 + dy * far + dx * spread * k };
        return { x: rest.x + (to.x - rest.x) * p.arms, y: rest.y + (to.y - rest.y) * p.arms };
      };
      const arm = (k) => {
        const h = hand(k), bend = k * (3.5 + clamp((-h.y - 34) / 5, 0, 7));
        if (wear.ink) { limb(g, k * 7.5, -30, h.x, h.y, bend, 10.4, wear.ink); dot(g, h.x, h.y, 5.8, wear.ink); }
        limb(g, k * 7.5, -30, h.x, h.y, bend, 7.4, wear.sleeve(c, k * side > 0)); dot(g, h.x, h.y, 4.3, wear.hand(c, k * side > 0));
        return h;
      };
      arm(-side);
      wear.torso(g, c);
      const patch = clamp(1 - (clock - p.patchAt) / PATCH, 0, 1);
      if (patch) { g.globalAlpha = Math.min(1, patch * 2); for (const [x, y, r] of [[-3, -26, 5.5], [3, -23, 6.2], [0, -30, 4.4], [5, -28, 3.6], [-5, -21, 3.8]]) dot(g, x, y + (1 - patch) * 6, r * (0.6 + patch * 0.4), '#fdfeff'); g.globalAlpha = 1; }
      c.front = arm(side);
      head(g, p, look, c);
      wear.prop?.(g, c);
      g.restore();
    }
    function head(g, p, look, c) {
      const { breath, side, scale } = c;
      const { color, ink } = look, since = clock - p.hitAt, shake = since > 0.35 && since < 1.7 ? Math.sin((since - 0.35) * 26) * 0.3 * (1 - (since - 0.35) / 1.35) : 0;
      g.save();
      g.translate(side * 1.2, -NECK + breath * 0.6);
      g.rotate(shake + Math.sin(clock * 0.8 + p.seed) * 0.035);
      wear.neck(g, c);
      // O rosto: a foto da pessoa, ou a letra.
      const img = photo(look.photo);
      g.save();
      g.beginPath(); g.arc(0, 0, HEAD_R, 0, TAU); g.fillStyle = color; g.fill();
      if (img) { g.clip(); const w = img.naturalWidth, h = img.naturalHeight, k = (HEAD_R * 2) / Math.min(w, h); g.drawImage(img, (-w * k) / 2, (-h * k) / 2, w * k, h * k); }
      else { g.fillStyle = ink; g.font = `800 ${HEAD_R * 1.05}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(look.letter || '?').toUpperCase(), 0, 3.4); }
      g.restore();
      g.strokeStyle = wear.ring || '#ffffff'; g.lineWidth = Math.max(1.8, 1.3 / scale); g.beginPath(); g.arc(0, 0, HEAD_R, 0, TAU); g.stroke();
      // Bola na cara: a neve gruda, escorre e cai.
      if (since < FACE) {
        const left = clamp((FACE - since) / 1.6, 0, 1), slide = Math.max(0, since - 1.1);
        g.save(); g.beginPath(); g.arc(0, 0, HEAD_R + 3.5, 0, TAU); g.clip();
        for (const b of p.blobs) { const d = b.d * HEAD_R * 1.15, y = Math.sin(b.a) * d + slide * slide * b.fall * 1.9, r = b.r * HEAD_R * 0.62 * p.big * (0.35 + left * 0.65); dot(g, Math.cos(b.a) * d + p.side * -2, y + 1.6, r, 'rgb(150 170 205 / 0.35)'); dot(g, Math.cos(b.a) * d + p.side * -2, y, r, '#ffffff'); }
        dot(g, -p.side * 2, slide * slide * 1.4, HEAD_R * 0.6 * p.big * (0.3 + left * 0.7), '#ffffff');
        g.restore();
      }
      const lift = since < 0.5 ? Math.sin((since / 0.5) * 3.1416) * 7 : 0;
      g.translate(0, -lift); g.rotate(-side * 0.07);
      wear.hat(g, c);
      g.restore();
    }
    const lookOf = (p) => { const w = who(p.id); if (w) p.look = w; return w || p.look || null; };
    const order = () => [...people.values()].sort((a, b) => (a.id === myId()) - (b.id === myId()) || (a.id < b.id ? -1 : 1));
    function draw(g, core, scale, grow = 1) {
      for (const p of order()) { const look = p.y !== null && lookOf(p); if (look) { g.save(); body(g, p, look, scale, grow); g.restore(); } }
      g.fillStyle = '#ffffff';
      for (const f of puffs) if (f.t > 0) { g.globalAlpha = 0.26 * (1 - f.t / f.life); g.beginPath(); g.arc(f.x, f.y, f.r, 0, TAU); g.fill(); }
      g.globalAlpha = 1;
    }
    // O nome em cima de cada um, sempre legível.
    function names(g, core, scale, grow = 1) {
      const size = Math.max(10.5, 11 / scale);
      g.save();
      g.font = `700 ${size}px Inter, system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
      for (const p of order()) {
        const look = p.y !== null && lookOf(p); if (!look) continue;
        const name = look.name.length > 18 ? `${look.name.slice(0, 17)}…` : look.name, y = p.y - (HEAD + 49 + (typeof wear.tall === 'function' ? wear.tall(look) : wear.tall || 0) - (down(p) ? 42 : 0)) * grow;
        g.strokeStyle = 'rgb(9 12 24 / 0.78)'; g.lineWidth = size * 0.32; g.strokeText(name, p.x, y);
        g.fillStyle = '#ffffff'; g.fillText(name, p.x, y);
      }
      g.restore();
    }
    const state = () => [...people.values()].map((p) => ({ id: p.id, name: lookOf(p)?.name || null, x: p.x, y: p.y, to: p.to, holding: Boolean(p.reach), snowy: clock - p.hitAt < FACE, down: down(p), hits: p.hitAt > 0, joy: joyful(p) }));
    return { take, bye, me, get: (id) => people.get(id), named, go, cheer, party, jump, fling, hit, struck, threw, step, draw, names, state };
  }
  window.WssFestPeople = Object.freeze({ create, arms });
})();

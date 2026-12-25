// A física da neve do Natal: o chão, os montes, a mão que empurra e as bolas. A mesma na sala (js/snow.js)
// e no servidor (server/fest-snow.js), que guarda a neve de todos.
//   WssSnowCore.create({ W, H, cell, balls, chunk }) -> core
//     W, H: o mundo, com o chão em y = H; cell: px de cada coluna de neve; balls: quantas bolas cabem
//     chunk(x, y, massa, vx, vy, atrás): um torrão saiu voando (quem chama desenha e devolve ao chão)
//     core.floor, core.shelves, core.balls: o que existe agora; core.shared: as bolas só param no chão (o
//       mundo de todos não tem os quadros de cada um)
(function (root) {
  const GRAVITY = 1500;
  const SLOPE = 1.05; // o monte mais inclinado que fica em pé
  const LEAN = 0.62; // a frente de um monte empurrado desce mais deitada, para onde a mão vai
  const PILE = 108; // px de um monte grande no chão (em cima de uma coisa, PILE_ON): perto disso a neve segura menos
  const PILE_ON = 44;
  const LOAD = 7800; // px² de neve que a mão leva na frente dela; o resto escorre para trás
  const LOAD_ON = 1500; // em cima de uma coisa
  const ROUND = 0.16; // e o bico mais agudo: acima disso, o topo arredonda
  const BRUSH = 14; // o raio do mouse empurrando
  const SCOOP = 32; // e do punhado que ele pega (maior: chegar com o mouse já afasta a neve)
  const BALL_MAX = 64;
  const BURST = { ball: 1050, ground: 1250 }; // px/s: batendo mais forte que isso, a bola desmancha
  const HAND = 26; // até esse raio é bola de jogar: voa mais e mira em quem está no caminho
  const HEAD = { y: 65, r: 22.5, body: 28 }; // a cabeça e o corpo de um personagem, acima da neve onde ele pisa
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // O grão da neve: onde ela segura mais ou menos. Sem isso, todo monte teria a mesma ladeira reta.
  const GRAIN = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(i * 0.31) * 0.3 + Math.sin(i * 0.117 + 1.3) * 0.4 + Math.sin(i * 0.733 + 4.1) * 0.2);
  const grain = (i) => GRAIN[i & 2047];
  const mass = (r) => Math.PI * r * r;
  const thrown = (b) => Math.hypot(b.vx, b.vy) > 240; // saiu da mão com força

  function create({ W, H, cell = 3, balls: many = 16, chunk = () => {} }) {
    const core = { W, H, cell, floor: null, shelves: new Map(), balls: [], clock: 0 };

    // ---------- superfícies: o chão e o topo de cada coisa, com a altura da neve por coluna ----------
    const bed = (x0, x1, y, aim) => ({ x0, x1, y, was: y, vy: 0, peak: 0, aim, avg: 0, h: new Float32Array(Math.max(1, Math.ceil((x1 - x0) / cell))), c: null });
    // Num círculo (foto de perfil), quanto a borda desce em cada coluna.
    function curve(s, on) {
      if (!on) return;
      const r = (s.x1 - s.x0) / 2 + 1;
      s.c = Float32Array.from(s.h, (_, i) => { const d = (i + 0.5) * cell - (s.x1 - s.x0) / 2; return r - Math.sqrt(Math.max(0, r * r - d * d)); });
    }
    const col = (s, x) => clamp(Math.floor((x - s.x0) / cell), 0, s.h.length - 1);
    const depth = (s, x) => s.h[col(s, x)];
    const base0 = (s, i) => s.y + (s.c ? s.c[i] : 0);
    const topOf = (s, x) => { const i = col(s, x); return base0(s, i) - s.h[i]; };
    const top = (x) => topOf(core.floor, clamp(x, 0, core.W - 1));
    // Perto da ponta cabe menos: a borda é redonda.
    const room = (s, i) => (s === core.floor ? Infinity : s.c ? 1 + 6 * Math.sin((3.1416 * (i + 0.5)) / s.h.length) : 2 + Math.min(i, s.h.length - 1 - i) * cell * 0.9);
    const highest = (s) => (s === core.floor ? Math.min(PILE, core.H * 0.2) : PILE_ON);
    function mean(s) { let sum = 0; for (const v of s.h) sum += v; return sum / s.h.length; }
    function put(s, x, m, spread = 2) {
      const at = (x - s.x0) / cell;
      let total = 0;
      const from = Math.max(0, Math.floor(at - spread)), to = Math.min(s.h.length - 1, Math.ceil(at + spread));
      for (let i = from; i <= to; i += 1) total += Math.max(0.05, 1 - Math.abs(i - at) / (spread + 1));
      for (let i = from; i <= to; i += 1) s.h[i] += (m / cell) * Math.max(0.05, 1 - Math.abs(i - at) / (spread + 1)) / total;
    }
    // Um monte inclinado demais escorrega; a ponta do quadro derruba o que sobra.
    function settle(s) {
      const { h } = s, max = SLOPE * cell;
      if (s.c) { for (let i = 0; i < h.length; i += 1) { const over = h[i] - room(s, i); if (over > 0) { h[i] -= over; if (over * cell > 1.5) chunk(s.x0 + i * cell, s.y - 2, over * cell, i < h.length / 2 ? -25 : 25, -20, true); } } return; }
      // Duas passadas por vez; com um paredão, mais: ele desmorona em vez de ficar de pé.
      let steep = 0;
      for (let i = 0; i < h.length - 1; i += 1) steep = Math.max(steep, Math.abs(h[i] - h[i + 1]));
      for (let pass = 0, passes = steep > max * 2 ? 10 : 2; pass < passes; pass += 1) {
        for (let k = 0; k < h.length - 1; k += 1) {
          const i = pass % 2 ? h.length - 2 - k : k;
          const d = h[i] - h[i + 1], holds = max * (1 + grain(i) * 0.3);
          if (d > holds) { const m = (d - holds) * 0.42; h[i] -= m; h[i + 1] += m; } else if (d < -holds) { const m = (-d - holds) * 0.42; h[i] += m; h[i + 1] -= m; }
        }
      }
      // Perto do topo a neve segura menos: o monte fica arredondado, não reto como uma mesa.
      const tall = highest(s);
      for (let k = 0; k < h.length - 1; k += 1) {
        const d = h[k] - h[k + 1], up = Math.max(h[k], h[k + 1]) / tall;
        if (up < 0.45) continue;
        const holds = max * Math.max(0.16, 1.25 - up * 1.05) * (1 + grain(k) * 0.4), over = Math.abs(d) - holds;
        if (over > 0) { const m = Math.sign(d) * over * 0.3; h[k] -= m; h[k + 1] += m; }
      }
      let before = h[0], lost = 0;
      for (let i = 1; i < h.length - 1; i += 1) {
        const here = h[i], bend = before - 2 * here + h[i + 1], over = Math.abs(bend) - ROUND;
        before = here;
        if (over > 0) { h[i] = Math.max(0, here + Math.sign(bend) * over * 0.2); lost += here - h[i]; }
      }
      // O que o arredondado tirou volta para o chão todo: sem isso, a neve sumia ao ser empurrada.
      if (lost > 0) { const back = lost / h.length; for (let i = 0; i < h.length; i += 1) h[i] += back; }
      if (s === core.floor) return;
      for (const i of [0, 1, 2, 3, h.length - 4, h.length - 3, h.length - 2, h.length - 1]) {
        if (i < 0 || i >= h.length) continue;
        const over = h[i] - room(s, i);
        if (over <= 0) continue;
        h[i] -= over;
        if (over * cell > 1.5) chunk(i < h.length / 2 ? s.x0 - 3 : s.x1 + 3, s.y - 2, over * cell, i < h.length / 2 ? -20 : 20, 0, true);
      }
    }
    // Um monte alto demais desmorona aos poucos, para perto e para os dois lados.
    function level(s) {
      const { h } = s, tall = highest(s);
      for (let i = 0; i < h.length; i += 1) {
        const over = (h[i] - tall * (1 + grain(i) * 0.1)) * 0.3;
        if (over <= 0) continue;
        h[i] -= over;
        put(s, clamp(s.x0 + i * cell + rand(12, 84) * (Math.random() < 0.5 ? -1 : 1), s.x0 + 1, s.x1 - 1), over * cell, 5);
      }
    }
    const rest = (s) => { settle(s); if (!s.c) level(s); s.avg = mean(s); };
    // Em qual superfície um ponto que foi de y0 a y1 encostou.
    function hit(x, y0, y1, behind) {
      // A superfície também anda: conta de onde ela veio neste passo.
      if (!behind) for (const s of core.shelves.values()) if (x >= s.x0 && x <= s.x1) { const t = topOf(s, x); if (y0 <= t + Math.max(0, s.was - s.y) + 1.5 && y1 >= t) return s; }
      return y1 >= topOf(core.floor, x) ? core.floor : null;
    }

    // ---------- a mão na neve ----------
    // Quem está debaixo do mouse: a superfície cuja neve ele alcança.
    function under(x, y, reach) {
      for (const s of [...core.shelves.values(), core.floor]) if (x >= s.x0 - 4 && x <= s.x1 + 4 && y <= s.y + 6 && y + reach >= topOf(s, x)) return s;
      return null;
    }
    // Tira a neve que está dentro de um círculo (e o que ficaria pendurado em cima dele). Devolve quanto saiu.
    function cut(s, x, y, r) {
      let out = 0;
      for (let i = col(s, x - r); i <= col(s, x + r); i += 1) {
        const dx = s.x0 + (i + 0.5) * cell - x;
        if (Math.abs(dx) >= r) continue;
        const keep = Math.max(0, base0(s, i) - (y + Math.sqrt(r * r - dx * dx)));
        if (s.h[i] > keep) { out += (s.h[i] - keep) * cell; s.h[i] = keep; }
      }
      return out;
    }
    // Empurra, com a mão em x e y vindo de dx e dy; vx e vy: a velocidade dela. Devolve de onde, ou nada.
    function plow(x, y, dx, dy, vx = 0, vy = 0) {
      const s = under(x, y, BRUSH);
      if (!s) return null;
      const moved = cut(s, x, y, BRUSH);
      if (moved < 0.5) return null;
      const dir = Math.abs(dx) < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
      const fly = clamp(Math.hypot(vx, vy) / 5000 + (dy < 0 ? 0.12 : 0), 0.02, 0.4) * moved;
      const n = Math.min(5, Math.ceil(fly / 14));
      for (let i = 0; i < n; i += 1) chunk(x + dir * rand(4, BRUSH), y - rand(0, 8), fly / n, dir * rand(30, 90) + vx * 0.22, -rand(50, 150) + Math.min(0, vy * 0.25));
      const ahead = x + dir * (BRUSH + 5);
      if (ahead < s.x0 || ahead > s.x1) chunk(clamp(ahead, s.x0 - 4, s.x1 + 4), s.y - 4, moved - fly, dir * 50, 0, true);
      else { put(s, clamp(ahead + dir * 9, s.x0, s.x1), moved - fly, 8); topple(s, ahead, dir); spill(s, x, dir); }
      return s;
    }
    // O monte na frente da mão: a neve escorrega para onde ela vai. Assim ele anda com a mão em vez
    // de subir.
    function topple(s, x, dir) {
      const { h } = s, from = col(s, x), low = LEAN * cell;
      // Até a ladeira inteira parar de escorregar: num empurrão rápido, sobraria uma agulha.
      for (let pass = 0, most = 1; pass < 30 && most > 0.35; pass += 1) {
        most = 0;
        for (let i = from - dir * 4, n = 0; n < 90; i += dir, n += 1) {
          if (i < 0 || i >= h.length || i + dir < 0 || i + dir >= h.length) continue;
          const d = h[i] - h[i + dir], holds = low * (1 + grain(i) * 0.45);
          if (d > holds) { const m = (d - holds) * 0.6; h[i] -= m; h[i + dir] += m; most = Math.max(most, m); }
        }
      }
    }
    // A mão só leva um tanto de neve. O que passa disso escorre em volta dela e fica para trás, em montinhos
    // desiguais; um pouco rola por cima, para logo ali na frente. O monte encolhe inteiro, sem perder a forma.
    function spill(s, x, dir) {
      const { h } = s, ground = s === core.floor, cap = ground ? LOAD : LOAD_ON, low = ground ? Math.min(24, s.avg * 0.7) : 4, from = col(s, x);
      let sum = 0, peak = from;
      for (let i = from, n = 0; n < 96 && i >= 0 && i < h.length; i += dir, n += 1) { sum += Math.max(0, h[i] - low); if (h[i] > h[peak]) peak = i; }
      sum *= cell;
      if (sum <= cap) return;
      const share = 1 - cap / sum;
      let out = 0;
      for (let i = from, n = 0; n < 96 && i >= 0 && i < h.length; i += dir, n += 1) { const take = Math.max(0, h[i] - low) * share; h[i] -= take; out += take * cell; }
      const roll = out > 16 && Math.random() < 0.3 ? out * 0.3 : 0;
      if (roll) chunk(s.x0 + peak * cell + dir * rand(6, 30), base0(s, peak) - h[peak] - rand(2, 8), roll, dir * rand(40, 130), -rand(10, 60));
      put(s, clamp(x - dir * rand(BRUSH + 8, 64), s.x0 + 2, s.x1 - 2), out - roll, rand(3, 9));
    }
    // A pá do elfo: tira a neve do chão que passa de `leave` entre x0 e x1. Devolve quanto saiu.
    function clear(x0, x1, leave) {
      const { floor } = core;
      let out = 0;
      if (x1 < 0 || x0 > core.W) return 0;
      for (let i = col(floor, x0); i <= col(floor, x1); i += 1) {
        const over = floor.h[i] - leave - Math.sin(i * 0.23) * 1.2;
        if (over > 0) { floor.h[i] -= over; out += over * cell; }
      }
      return out;
    }

    // ---------- bolas ----------
    // on: a neve ou a bola em que está; by: quem segura; from: quem jogou.
    const above = (b) => core.balls.find((o) => o.on === b);
    const stack = (b) => { const list = [b]; for (let o = above(b); o && !list.includes(o); o = above(o)) list.push(o); return list; };
    const base = (b) => { let o = b; for (let n = 0; o.on && o.on.r && n < 40; n += 1) o = o.on; return o; };
    function ballAt(x, y) {
      let best = null;
      for (const b of core.balls) { const d = Math.hypot(b.x - x, b.y - y) - b.r; if (d < 3 && (!best || d < best.d)) best = { b, d }; }
      return best && best.b;
    }
    // A superfície de onde dá para pegar um punhado aqui: com neve bastante ao alcance da mão.
    function handful(x, y) {
      const s = under(x, y, SCOOP * 0.8);
      if (!s) return null;
      let sum = 0;
      for (let i = col(s, x - SCOOP); i <= col(s, x + SCOOP); i += 1) sum += s.h[i] * cell;
      return sum > 260 ? s : null;
    }
    const newBall = (x, y, r) => ({ x, y, r, vx: 0, vy: 0, turn: 0, on: null, by: null, from: null, born: core.clock, dressed: 0 });
    function add(b) {
      core.balls.push(b);
      if (core.balls.length > many) { const old = core.balls.find((o) => o !== b && !o.by && !o.on?.r && !above(o)); if (old) burst(old); }
      return b;
    }
    // Pega a bola daqui ou um punhado de neve. Devolve { b, dx, dy, x, y }, o que está na mão, ou nada.
    function grab(x, y, by = true) {
      let b = ballAt(x, y);
      if (b && stack(b).some((o) => o.by)) return null;
      if (!b) {
        const s = handful(x, y);
        if (!s) return null;
        const got = cut(s, x, Math.max(y, s.y - 30), SCOOP);
        if (got < 60) { put(s, x, got, 6); return null; }
        b = add(newBall(x, y, Math.sqrt(got / Math.PI) * 0.92));
      }
      return hold(b, x, y, by);
    }
    function hold(b, x, y, by) {
      b.on = null; b.vx = 0; b.vy = 0; b.by = by; b.from = null;
      return { b, dx: b.x - x, dy: b.y - y, x, y };
    }
    // Desmancha em torrões, que viram monte.
    function burst(b) {
      const up = above(b);
      if (up) up.on = null;
      core.balls = core.balls.filter((o) => o !== b);
      b.gone = true; b.by = null;
      const n = clamp(Math.round(b.r / 2.2), 6, 26);
      for (let i = 0; i < n; i += 1) { const a = rand(-3.14, 0), v = rand(40, 190); chunk(b.x + rand(-b.r, b.r) * 0.6, b.y + rand(-b.r, b.r) * 0.4, mass(b.r) / n, Math.cos(a) * v + b.vx * 0.2, Math.sin(a) * v); }
    }
    // O topo da neve debaixo de uma bola: a média no meio dela.
    const bedTop = (s, b) => { let sum = 0, n = 0; for (let x = b.x - b.r * 0.4; x <= b.x + b.r * 0.4; x += cell) { sum += topOf(s, x); n += 1; } return sum / Math.max(1, n); };
    // A bola na mão segue o mouse (held.x e held.y) e, rolando na neve, cresce.
    function carry(held, dt) {
      const { b } = held;
      const ground = !core.shared && [...core.shelves.values()].find((s) => s.solid && b.x >= s.x0 && b.x <= s.x1 && b.y < s.y + 4) || core.floor;
      const x = held.x + held.dx, y = Math.min(held.y + held.dy, ground.y - b.r * 0.8);
      const nx = b.x + (x - b.x) * Math.min(1, dt * 22), ny = b.y + (y - b.y) * Math.min(1, dt * 22);
      const go = nx - b.x;
      b.vx = b.vx * 0.6 + (go / dt) * 0.4; b.vy = b.vy * 0.6 + ((ny - b.y) / dt) * 0.4;
      b.turn += go / Math.max(8, b.r);
      b.x = nx; b.y = ny;
      if (b.r < BALL_MAX && Math.abs(go) > 0.4) {
        const s = under(b.x, b.y, b.r);
        if (s) { const got = Math.min(cut(s, b.x, b.y, b.r * 0.98), 900); b.r = Math.min(BALL_MAX, Math.sqrt((mass(b.r) + got * 0.8) / Math.PI)); }
      }
    }
    function drop(held) {
      const { b } = held, max = b.r < HAND ? 1500 : 1100;
      b.vx = clamp(b.vx, -max, max); b.vy = clamp(b.vy, -max, max);
      b.from = b.by; b.by = null; b.threw = core.clock; b.thrown = thrown(b);
    }
    // Uma bola pequena jogada para o lado de alguém: acerta o caminho até o rosto dele, se a força dá para
    // chegar perto. Andando, a pessoa ainda escapa. heads: [{ id, x, y }]
    function aim(b, heads) {
      const speed = Math.hypot(b.vx, b.vy);
      if (b.r > HAND || speed < 260) return null;
      let best = null;
      for (const o of heads) {
        const dx = o.x - b.x, dy = o.y - b.y;
        if (Math.abs(dx) < 40 || Math.sign(dx) !== Math.sign(b.vx) || Math.abs(b.vx) < 120) continue;
        for (let t = 0.16; t < 1.3; t += 0.04) {
          const vx = dx / t, vy = (dy - 0.5 * GRAVITY * t * t) / t, off = Math.hypot(vx - b.vx, vy - b.vy);
          if (off < 240 + speed * 0.6 && (!best || off < best.off)) best = { o, vx, vy, off };
        }
      }
      if (!best) return null;
      b.vx = best.vx; b.vy = best.vy;
      return best.o.id;
    }
    // loose: só cai, sem encostar em nada (quem decide é o servidor).
    function moveBall(b, dt, loose = false) {
      if (b.on && b.on.r) { // em cima de outra: vai junto
        b.lean += (b.leanTo - b.lean) * Math.min(1, dt * 9);
        b.x = b.on.x + b.lean;
        b.y = b.on.y - (b.on.r + b.r) * 0.86;
        return;
      }
      if (b.on) { // na neve: acompanha a altura dela e o quadro
        const s = b.on;
        if (b.x < s.x0 - 2 || b.x > s.x1 + 2) { b.on = null; return; }
        b.x = s.x0 + b.rel * (s.x1 - s.x0);
        const y = Math.min(s.y - b.r * 0.94, bedTop(s, b) - b.r * 0.8);
        b.y += (y - b.y) * Math.min(1, dt * 14);
        return;
      }
      const y0 = b.y + b.r * 0.8;
      b.vy += GRAVITY * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.turn += (b.vx * dt) / b.r;
      if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.3; }
      if (b.x > core.W - b.r) { b.x = core.W - b.r; b.vx = -Math.abs(b.vx) * 0.3; }
      if (loose) return;
      const speed = Math.hypot(b.vx, b.vy);
      // Em outra bola: em cima dela, gruda; de lado, escorrega.
      for (const o of core.balls) {
        if (o === b || o.by || stack(b).includes(o)) continue;
        const dx = b.x - o.x, d = Math.hypot(dx, b.y - o.y);
        if (d > (b.r + o.r) * 0.93 || (b.vy < 0 && b.r > HAND)) continue;
        if (speed > (b.r < HAND ? 760 : BURST.ball)) { burst(b); return; }
        if (b.vy < 0) continue;
        if (b.y < o.y && Math.abs(dx) < o.r * 0.72 && !above(o)) {
          Object.assign(b, { on: o, lean: dx, leanTo: dx * 0.25, vx: 0, vy: 0 });
          return;
        }
        const side = Math.sign(dx) || 1;
        b.x = o.x + side * Math.max(Math.abs(dx), 1) + side * 2; b.vx = side * Math.max(70, Math.abs(b.vx) * 0.6);
      }
      if (b.vy <= 0) return;
      const s = hit(clamp(b.x, 0, core.W - 1), y0, b.y + b.r * 0.8, Boolean(core.shared));
      if (!s) return;
      if (speed > BURST.ground) { burst(b); return; }
      b.on = s; b.rel = (b.x - s.x0) / Math.max(1, s.x1 - s.x0); b.vx = 0; b.vy = 0;
    }
    // De baixo para cima: quem está em cima segue quem está embaixo.
    function order() {
      return core.balls.map((b) => { let n = 0; for (let o = b; o.on && o.on.r && n < 40; o = o.on) n += 1; return { b, n }; }).sort((a, b) => a.n - b.n).map((o) => o.b);
    }

    return Object.assign(core, { bed, curve, col, depth, base0, topOf, top, room, mean, put, settle, level, rest, hit, under, cut, plow, clear, above, stack, base, ballAt, handful, newBall, add, grab, hold, burst, carry, drop, aim, moveBall, order });
  }
  // ---------- os personagens: andam até debaixo do mouse ----------
  const PACE = 430; // px/s correndo
  // p: { x, to, v }; anda um passo. Devolve se ainda está andando.
  function walk(p, dt) {
    const far = p.to - p.x, want = Math.abs(far) < 3 ? 0 : clamp(far * 5, -PACE, PACE);
    p.v += (want - p.v) * Math.min(1, dt * 9);
    if (!want && Math.abs(p.v) < 4) { p.v = 0; return false; }
    p.x += p.v * dt;
    return true;
  }
  const api = Object.freeze({ create, walk, mass, thrown, GRAVITY, BRUSH, SCOOP, HAND, HEAD });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssSnowCore = api;
})(globalThis);

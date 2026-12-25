// A neve do Natal (js/festive.js): cai atrás da sala, acumula no chão e em cima do que está na tela
// (quadros, imagens, fotos, o campo do chat) e reage ao mouse. O que sobe por baixo dela a joga para
// cima: rolar a conversa, os anexos abrindo. No fundo da sala, passar o mouse na neve empurra e faz
// montes; segurar pega um punhado, que cresce rolando na neve; solto em cima de outro, gruda. Duas
// bolas ou mais, uma menor em cima, viram um boneco. Clicar em botões, quadros e textos continua igual: só o fundo é da neve.
//   WssSnow.create({ surfaces, floorAim, floorMax, corner, free }) -> { start(), stop(), step(s), state() }
//     surfaces(): [{ key, x0, x1, y, aim, round, solid }] onde a neve para, fora o chão da janela. key: o
//       elemento; aim: a altura de descanso; round: é um círculo; solid: a bola na mão não passa para baixo
//     floorAim(): a altura de descanso do chão; floorMax(): a média que chama o elfo com a pá (js/snow-elf.js)
//     corner(): onde o canto visível da sala termina, à direita: ali fica a árvore
//     free(alvo): esse elemento é fundo da sala?
(function () {
  const CELL = 3; // px de cada coluna de neve
  const GRAVITY = 1500;
  const FLAKES = 90;
  const SHELF_AIM = 11; // px de neve em cima de uma coisa quando ninguém mexe
  const FILL = 40; // s até uma coisa juntar isso, mesmo com outra por cima dela tapando os flocos
  const KICK_FROM = 140; // px/s para cima: daí em diante, parar joga a neve
  const KICK_MAX = 520; // e a força maior do pulo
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
  const BALLS = 16;
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  // O grão da neve: onde ela segura mais ou menos. Sem isso, todo monte teria a mesma ladeira reta.
  const GRAIN = Float32Array.from({ length: 2048 }, (_, i) => Math.sin(i * 0.31) * 0.3 + Math.sin(i * 0.117 + 1.3) * 0.4 + Math.sin(i * 0.733 + 4.1) * 0.2);
  const grain = (i) => GRAIN[i & 2047];

  function create({ surfaces, floorAim, floorMax = () => floorAim() * 0.9, corner = () => window.innerWidth, free }) {
    let canvas = null, g = null, raf = 0, last = 0, W = 0, H = 0;
    let flakes = [], chunks = [], balls = [], shelves = new Map(), floor = null;
    let clock = 0;
    const kept = new WeakMap(); // a neve do que saiu da vista rolando: volta junto
    const mouse = { x: -999, y: -999, vx: 0, vy: 0, at: 0, free: false };
    let held = null; // a bola na mão
    let elf = null, playedAt = -9; // playedAt: quando alguém mexeu na neve pela última vez

    // ---------- superfícies: o chão e o topo de cada quadro, com a altura da neve por coluna ----------
    const bed = (x0, x1, y, aim) => ({ x0, x1, y, was: y, vy: 0, peak: 0, aim, avg: 0, h: new Float32Array(Math.max(1, Math.ceil((x1 - x0) / CELL))), c: null });
    // Num círculo (foto de perfil), quanto a borda desce em cada coluna.
    function curve(s, on) {
      if (!on) return;
      const r = (s.x1 - s.x0) / 2 + 1;
      s.c = Float32Array.from(s.h, (_, i) => { const d = (i + 0.5) * CELL - (s.x1 - s.x0) / 2; return r - Math.sqrt(Math.max(0, r * r - d * d)); });
    }
    const col = (s, x) => clamp(Math.floor((x - s.x0) / CELL), 0, s.h.length - 1);
    const depth = (s, x) => s.h[col(s, x)];
    const base0 = (s, i) => s.y + (s.c ? s.c[i] : 0);
    const topOf = (s, x) => { const i = col(s, x); return base0(s, i) - s.h[i]; };
    // Perto da ponta cabe menos: a borda é redonda.
    const room = (s, i) => (s === floor ? Infinity : s.c ? 1 + 6 * Math.sin((3.1416 * (i + 0.5)) / s.h.length) : 2 + Math.min(i, s.h.length - 1 - i) * CELL * 0.9);
    function put(s, x, mass, spread = 2) {
      const at = (x - s.x0) / CELL;
      let total = 0;
      const from = Math.max(0, Math.floor(at - spread)), to = Math.min(s.h.length - 1, Math.ceil(at + spread));
      for (let i = from; i <= to; i += 1) total += Math.max(0.05, 1 - Math.abs(i - at) / (spread + 1));
      for (let i = from; i <= to; i += 1) s.h[i] += (mass / CELL) * Math.max(0.05, 1 - Math.abs(i - at) / (spread + 1)) / total;
    }
    // Um monte inclinado demais escorrega; a ponta do quadro derruba o que sobra.
    function settle(s) {
      const { h } = s, max = SLOPE * CELL;
      if (s.c) { for (let i = 0; i < h.length; i += 1) { const over = h[i] - room(s, i); if (over > 0) { h[i] -= over; if (over * CELL > 1.5) chunk(s.x0 + i * CELL, s.y - 2, over * CELL, i < h.length / 2 ? -25 : 25, -20, true); } } return; }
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
      let before = h[0];
      for (let i = 1; i < h.length - 1; i += 1) {
        const here = h[i], bend = before - 2 * here + h[i + 1], over = Math.abs(bend) - ROUND;
        before = here;
        if (over > 0) h[i] = Math.max(0, here + Math.sign(bend) * over * 0.2);
      }
      if (s === floor) return;
      for (const i of [0, 1, 2, 3, h.length - 4, h.length - 3, h.length - 2, h.length - 1]) {
        if (i < 0 || i >= h.length) continue;
        const over = h[i] - room(s, i);
        if (over <= 0) continue;
        h[i] -= over;
        if (over * CELL > 1.5) chunk(i < h.length / 2 ? s.x0 - 3 : s.x1 + 3, s.y - 2, over * CELL, i < h.length / 2 ? -20 : 20, 0, true);
      }
    }
    const highest = (s) => (s === floor ? Math.min(PILE, H * 0.2) : PILE_ON);
    function mean(s) { let sum = 0; for (const v of s.h) sum += v; return sum / s.h.length; }
    // Joga para cima uma parte da neve de uma superfície: v, a velocidade do pulo; up, de quantos px
    // acima dela a neve sai (a superfície desceu e a neve ficou no ar).
    function kick(s, v, share, up = 0) {
      const n = Math.max(2, Math.round(9 / CELL));
      for (let i = 0; i < s.h.length; i += n) {
        let m = 0;
        for (let k = i; k < Math.min(s.h.length, i + n); k += 1) { const out = Math.max(0, s.h[k] - 0.8) * share; s.h[k] -= out; m += out * CELL; }
        if (m > 2) chunk(s.x0 + (i + n / 2) * CELL + rand(-3, 3), base0(s, i) - s.h[i] - 3 - up * rand(0.6, 1), m, rand(-55, 55), v * rand(0.55, 1.1));
      }
      for (const b of balls) if (b.on === s) { b.on = null; b.vx = 0; b.vy = v * 0.9; }
    }
    // Onde cada coisa está agora. Subindo e parando de repente, a neve continua subindo; descendo de
    // repente, ela fica no ar.
    function look(dt) {
      const seen = new Set();
      for (const { key, x0, x1, y, aim = SHELF_AIM, round = false, solid = false } of surfaces()) {
        if (x1 - x0 < 14) continue;
        seen.add(key);
        let s = shelves.get(key);
        if (!s) {
          s = bed(x0, x1, y, aim);
          curve(s, round);
          const back = kept.get(key);
          for (let i = 0; i < s.h.length; i += 1) s.h[i] = Math.min(room(s, i), back ? back[Math.min(back.length - 1, i)] : clock > 4 ? aim * 0.6 * (1 + 0.25 * Math.sin(i * 0.11 + x0)) : 2);
          s.avg = mean(s);
          shelves.set(key, s);
        } else {
          if (Math.abs((x1 - x0) - (s.x1 - s.x0)) > CELL) { // mudou de largura: a neve estica junto
            const old = s.h;
            s.h = new Float32Array(Math.max(1, Math.ceil((x1 - x0) / CELL)));
            for (let i = 0; i < s.h.length; i += 1) s.h[i] = old[Math.min(old.length - 1, Math.floor((i * old.length) / s.h.length))];
          }
          const vy = (y - s.y) / dt, before = s.vy;
          s.was = s.y; s.x0 = x0; s.x1 = x1; s.y = y; s.vy = vy; s.aim = aim;
          curve(s, round);
          s.peak = Math.min(s.peak, vy);
          if (s.peak < -KICK_FROM && vy > s.peak * 0.6) { kick(s, -clamp(-s.peak * 1.25, 170, KICK_MAX), clamp(-s.peak / 650, 0.4, 0.95)); s.peak = 0; }
          else if (vy > 320 && before < vy * 0.55) kick(s, 0, 0.6, Math.min(130, y - s.was));
          else if (vy >= 0) s.peak = 0;
        }
        s.solid = solid;
      }
      // Saiu: rolou para fora da vista, guarda a neve; sumiu mesmo, ela cai.
      for (const [key, s] of shelves) {
        if (seen.has(key)) continue;
        if (key.isConnected && key.offsetParent) kept.set(key, s.h); else kick(s, 0, 1);
        for (const b of balls) if (b.on === s) b.on = null;
        shelves.delete(key);
      }
    }

    // ---------- o que cai ----------
    const flake = (fresh) => ({ x: rand(0, W), y: fresh ? rand(-40, -6) : rand(0, H), r: rand(1.4, 3.8), vy: rand(24, 62), vx: rand(-9, 9), px: 0, py: 0, phase: rand(0, 6.3), a: rand(0.5, 0.9), far: Math.random() < 0.5 });
    // Um torrão: neve solta no ar, que vira monte onde cai. behind: passa por trás dos quadros.
    function chunk(x, y, mass, vx, vy, behind = false) {
      if (chunks.length > 420) { put(floor, clamp(x, 0, W), mass, 3); return; }
      chunks.push({ x, y, m: mass, r: clamp(Math.sqrt(mass / 3.14) * 1.15, 1.2, 6), vx, vy, behind });
    }
    // Em qual superfície um ponto que foi de y0 a y1 encostou.
    function hit(x, y0, y1, behind) {
      // A superfície também anda: conta de onde ela veio neste passo.
      if (!behind) for (const s of shelves.values()) if (x >= s.x0 && x <= s.x1) { const top = topOf(s, x); if (y0 <= top + Math.max(0, s.was - s.y) + 1.5 && y1 >= top) return s; }
      return y1 >= topOf(floor, x) ? floor : null;
    }

    // ---------- o mouse na neve ----------
    // Quem está debaixo do mouse: a superfície cuja neve ele alcança.
    function under(x, y, reach) {
      for (const s of [...shelves.values(), floor]) if (x >= s.x0 - 4 && x <= s.x1 + 4 && y <= s.y + 6 && y + reach >= topOf(s, x)) return s;
      return null;
    }
    // Tira a neve que está dentro de um círculo (e o que ficaria pendurado em cima dele). Devolve quanto saiu.
    function cut(s, x, y, r) {
      let out = 0;
      for (let i = col(s, x - r); i <= col(s, x + r); i += 1) {
        const dx = s.x0 + (i + 0.5) * CELL - x;
        if (Math.abs(dx) >= r) continue;
        const keep = Math.max(0, base0(s, i) - (y + Math.sqrt(r * r - dx * dx)));
        if (s.h[i] > keep) { out += (s.h[i] - keep) * CELL; s.h[i] = keep; }
      }
      return out;
    }
    function plow(x, y, dx, dy) {
      const s = under(x, y, BRUSH);
      if (!s) return;
      const moved = cut(s, x, y, BRUSH);
      if (moved < 0.5) return;
      if (s === floor) playedAt = clock;
      const dir = Math.abs(dx) < 0.3 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(dx);
      const speed = Math.hypot(mouse.vx, mouse.vy);
      const fly = clamp(speed / 5000 + (dy < 0 ? 0.12 : 0), 0.02, 0.4) * moved;
      const n = Math.min(5, Math.ceil(fly / 14));
      for (let i = 0; i < n; i += 1) chunk(x + dir * rand(4, BRUSH), y - rand(0, 8), fly / n, dir * rand(30, 90) + mouse.vx * 0.22, -rand(50, 150) + Math.min(0, mouse.vy * 0.25));
      const ahead = x + dir * (BRUSH + 5);
      if (ahead < s.x0 || ahead > s.x1) chunk(clamp(ahead, s.x0 - 4, s.x1 + 4), s.y - 4, moved - fly, dir * 50, 0, true);
      else { put(s, clamp(ahead + dir * 9, s.x0, s.x1), moved - fly, 8); topple(s, ahead, dir); spill(s, x, dir); }
    }
    // O monte na frente da mão: a neve escorrega para onde ela vai. Assim ele anda com a mão em vez
    // de subir.
    function topple(s, x, dir) {
      const { h } = s, from = col(s, x), low = LEAN * CELL;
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
      const { h } = s, cap = s === floor ? LOAD : LOAD_ON, base = s === floor ? Math.min(24, s.avg * 0.7) : 4, from = col(s, x);
      let sum = 0, peak = from;
      for (let i = from, n = 0; n < 96 && i >= 0 && i < h.length; i += dir, n += 1) { sum += Math.max(0, h[i] - base); if (h[i] > h[peak]) peak = i; }
      sum *= CELL;
      if (sum <= cap) return;
      const share = 1 - cap / sum;
      let out = 0;
      for (let i = from, n = 0; n < 96 && i >= 0 && i < h.length; i += dir, n += 1) { const take = Math.max(0, h[i] - base) * share; h[i] -= take; out += take * CELL; }
      const roll = out > 16 && Math.random() < 0.3 ? out * 0.3 : 0;
      if (roll) chunk(s.x0 + peak * CELL + dir * rand(6, 30), base0(s, peak) - h[peak] - rand(2, 8), roll, dir * rand(40, 130), -rand(10, 60));
      const back = clamp(x - dir * rand(BRUSH + 8, 64), s.x0 + 2, s.x1 - 2);
      put(s, back, out - roll, rand(3, 9));
    }
    // Um monte alto demais desmorona aos poucos, para perto e para os dois lados.
    function level(s) {
      const { h } = s, tall = highest(s);
      for (let i = 0; i < h.length; i += 1) {
        const over = (h[i] - tall * (1 + grain(i) * 0.1)) * 0.3;
        if (over <= 0) continue;
        h[i] -= over;
        put(s, clamp(s.x0 + i * CELL + rand(12, 84) * (Math.random() < 0.5 ? -1 : 1), s.x0 + 1, s.x1 - 1), over * CELL, 5);
      }
    }

    // ---------- bolas ----------
    const mass = (r) => Math.PI * r * r;
    const above = (b) => balls.find((o) => o.on === b);
    const stack = (b) => { const list = [b]; for (let o = above(b); o; o = above(o)) list.push(o); return list; };
    const base = (b) => { let o = b; while (o.on && o.on.r) o = o.on; return o; };
    function ballAt(x, y) {
      let best = null;
      for (const b of balls) { const d = Math.hypot(b.x - x, b.y - y) - b.r; if (d < 3 && (!best || d < best.d)) best = { b, d }; }
      return best && best.b;
    }
    // A superfície de onde dá para pegar um punhado aqui: com neve bastante ao alcance da mão.
    function handful(x, y) {
      const s = under(x, y, SCOOP * 0.8);
      if (!s) return null;
      let sum = 0;
      for (let i = col(s, x - SCOOP); i <= col(s, x + SCOOP); i += 1) sum += s.h[i] * CELL;
      return sum > 260 ? s : null;
    }
    const canGrab = (x, y) => Boolean(ballAt(x, y) || handful(x, y));
    function grab(x, y) {
      let b = ballAt(x, y);
      if (!b) {
        const s = handful(x, y);
        if (!s) return false;
        const got = cut(s, x, Math.max(y, s.y - 30), SCOOP);
        if (got < 60) { put(s, x, got, 6); return false; }
        b = { x, y, r: Math.sqrt(got / Math.PI) * 0.92, vx: 0, vy: 0, turn: 0, on: null, born: clock, dressed: 0 };
        balls.push(b);
        if (balls.length > BALLS) { const old = balls.find((o) => o !== b && !o.on?.r && !above(o)); if (old) burst(old); }
      }
      b.on = null; b.vx = 0; b.vy = 0;
      held = { b, dx: b.x - x, dy: b.y - y };
      return true;
    }
    // Desmancha em torrões, que viram monte.
    function burst(b) {
      const up = above(b);
      if (up) up.on = null;
      balls = balls.filter((o) => o !== b);
      if (held?.b === b) held = null;
      const n = clamp(Math.round(b.r / 2.2), 6, 26);
      for (let i = 0; i < n; i += 1) { const a = rand(-3.14, 0), v = rand(40, 190); chunk(b.x + rand(-b.r, b.r) * 0.6, b.y + rand(-b.r, b.r) * 0.4, mass(b.r) / n, Math.cos(a) * v + b.vx * 0.2, Math.sin(a) * v); }
    }
    // O topo da neve debaixo de uma bola: a média no meio dela.
    const bedTop = (s, b) => { let sum = 0, n = 0; for (let x = b.x - b.r * 0.4; x <= b.x + b.r * 0.4; x += CELL) { sum += topOf(s, x); n += 1; } return sum / Math.max(1, n); };
    function carry(dt) {
      const { b } = held;
      const ground = [...shelves.values()].find((s) => s.solid && b.x >= s.x0 && b.x <= s.x1 && b.y < s.y + 4) || floor;
      const x = mouse.x + held.dx, y = Math.min(mouse.y + held.dy, ground.y - b.r * 0.8);
      const nx = b.x + (x - b.x) * Math.min(1, dt * 22), ny = b.y + (y - b.y) * Math.min(1, dt * 22);
      const go = nx - b.x;
      b.vx = b.vx * 0.6 + (go / dt) * 0.4; b.vy = b.vy * 0.6 + ((ny - b.y) / dt) * 0.4;
      b.turn += go / Math.max(8, b.r);
      b.x = nx; b.y = ny;
      // Rolando na neve, cresce.
      if (b.r < BALL_MAX && Math.abs(go) > 0.4) {
        const s = under(b.x, b.y, b.r);
        if (s) { const got = Math.min(cut(s, b.x, b.y, b.r * 0.98), 900); b.r = Math.min(BALL_MAX, Math.sqrt((mass(b.r) + got * 0.8) / Math.PI)); }
      }
    }
    function drop() {
      const { b } = held;
      held = null;
      b.vx = clamp(b.vx, -1100, 1100); b.vy = clamp(b.vy, -1100, 1100);
    }
    function moveBall(b, dt) {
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
      if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.3; }
      const speed = Math.hypot(b.vx, b.vy);
      // Em outra bola: em cima dela, gruda; de lado, escorrega.
      for (const o of balls) {
        if (o === b || o === held?.b || stack(b).includes(o)) continue;
        const dx = b.x - o.x, d = Math.hypot(dx, b.y - o.y);
        if (d > (b.r + o.r) * 0.93 || b.vy < 0) continue;
        if (speed > 1050) { burst(b); return; }
        if (b.y < o.y && Math.abs(dx) < o.r * 0.72 && !above(o)) {
          Object.assign(b, { on: o, lean: dx, leanTo: dx * 0.25, vx: 0, vy: 0 });
          return;
        }
        const side = Math.sign(dx) || 1;
        b.x = o.x + side * Math.max(Math.abs(dx), 1) + side * 2; b.vx = side * Math.max(70, Math.abs(b.vx) * 0.6);
      }
      if (b.vy <= 0) return;
      const s = hit(clamp(b.x, 0, W - 1), y0, b.y + b.r * 0.8, false);
      if (!s) return;
      if (speed > 1250) { burst(b); return; }
      b.on = s; b.rel = (b.x - s.x0) / Math.max(1, s.x1 - s.x0); b.vx = 0; b.vy = 0;
    }

    // ---------- a pá do elfo ----------
    const top = (x) => topOf(floor, clamp(x, 0, W - 1));
    // Tira a neve do chão que passa de `leave` entre x0 e x1. Devolve quanto saiu.
    function clear(x0, x1, leave) {
      let out = 0;
      if (x1 < 0 || x0 > W) return 0;
      for (let i = col(floor, x0); i <= col(floor, x1); i += 1) {
        const over = floor.h[i] - leave - Math.sin(i * 0.23) * 1.2;
        if (over > 0) { floor.h[i] -= over; out += over * CELL; }
      }
      return out;
    }
    // A neve que a pá joga some no ar.
    const powder = (x, y, vx, vy, r) => { chunks.push({ x, y, m: 0, r, vx, vy, life: rand(0.55, 1.05) }); };

    // ---------- um passo ----------
    function step(dt) {
      clock += dt;
      look(dt);
      floor.aim = floorAim();
      // Bem mais do que o elfo deixa juntar (o chat veio para o meio): derrete.
      if (floor.avg > floorMax() * 1.6) for (let i = 0; i < floor.h.length; i += 1) if (floor.h[i] > floor.aim) floor.h[i] -= (floor.h[i] - floor.aim) * dt * 0.8;
      const poke = clock - mouse.at < 0.25 ? Math.hypot(mouse.vx, mouse.vy) : 0;
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i], y0 = f.y;
        // O mouse sopra os flocos em volta dele.
        const dx = f.x - mouse.x, dy = f.y - mouse.y, d = Math.hypot(dx, dy);
        if (d < 95 && d > 0.1) {
          const near = 1 - d / 95;
          f.px += ((dx / d) * (60 + poke * 0.25) + mouse.vx * 0.12 * (poke ? 1 : 0)) * near * dt * 7;
          f.py += ((dy / d) * (60 + poke * 0.25) + mouse.vy * 0.12 * (poke ? 1 : 0)) * near * dt * 7;
        }
        f.px *= 1 - Math.min(1, dt * 2.4); f.py *= 1 - Math.min(1, dt * 2.4);
        f.x += (f.vx + f.px + Math.sin(clock + f.phase) * 12) * dt;
        f.y += (f.vy + f.py) * dt;
        // Fora da janela, para os lados, não conta: juntava tudo no canto.
        const s = f.y > 0 && f.x >= 0 && f.x < W ? hit(f.x, y0, f.y, f.far) : null;
        if (s) {
          // Longe da altura de descanso, acumula mais depressa; nela, só o bastante para repor. Depois que
          // o elfo limpou, o chão enche mais devagar: ele descansa alguns minutos.
          if (depth(s, f.x) < s.aim * 2.2 && s.avg < s.aim) put(s, clamp(f.x, s.x0, s.x1), f.r * f.r * 3.1 * (1 + 5 * (1 - s.avg / s.aim)) * (s === floor && elf?.visits() ? 0.4 * Math.min(1, floorMax() / 32) : 1), 3);
          flakes[i] = flake(true);
        } else if (f.x < -50 || f.x > W + 50 || f.y > H + 20 || f.y < -120) flakes[i] = flake(true);
      }
      chunks = chunks.filter((c) => {
        const y0 = c.y;
        if (c.life !== undefined && (c.life -= dt) <= 0) return false;
        c.vy += GRAVITY * 0.62 * dt; c.vx *= 1 - dt * 0.9;
        c.x += c.vx * dt; c.y += c.vy * dt;
        if (c.life !== undefined) return true;
        if (c.x < 0 || c.x > W) { c.x = clamp(c.x, 0, W - 1); c.vx *= -0.3; }
        if (c.vy < 0) return true;
        const s = hit(c.x, y0, c.y, c.behind);
        if (!s) return c.y < H + 60;
        put(s, clamp(c.x, s.x0, s.x1), c.m, 2);
        return false;
      });
      for (const s of shelves.values()) if (s.avg < s.aim) put(s, rand(s.x0, s.x1), ((s.x1 - s.x0) * s.aim * dt) / FILL, 6);
      for (const s of [floor, ...shelves.values()]) { settle(s); if (!s.c) level(s); s.avg = mean(s); }
      if (held) { playedAt = clock; carry(dt); }
      // De baixo para cima: quem está em cima segue quem está embaixo.
      const order = balls.map((b) => { let n = 0, o = b; while (o.on && o.on.r) { n += 1; o = o.on; } return { b, n }; }).sort((a, b) => a.n - b.n);
      for (const { b } of order) if (b !== held?.b && balls.includes(b)) moveBall(b, dt);
      elf?.step(dt, { W, H, right: corner(), avg: floor.avg, max: floorMax(), high: floor.h.reduce((a, v) => Math.max(a, v), 0), busy: clock - playedAt < 15, top, clear, powder });
      mouse.vx *= 1 - Math.min(1, dt * 6); mouse.vy *= 1 - Math.min(1, dt * 6);
    }

    // ---------- desenho ----------
    function drawBed(s) {
      const { h } = s;
      g.beginPath();
      g.moveTo(s.x0, base0(s, 0) + 1);
      let y = base0(s, 0) - h[0];
      g.lineTo(s.x0, y);
      for (let i = 0; i < h.length - 1; i += 1) {
        const x = s.x0 + (i + 0.5) * CELL, next = base0(s, i + 1) - h[i + 1];
        g.quadraticCurveTo(x, y, x + CELL / 2, (y + next) / 2);
        y = next;
      }
      g.lineTo(s.x1, y);
      if (s.c) for (let i = h.length - 1; i >= 0; i -= 1) g.lineTo(s.x0 + (i + 0.5) * CELL, base0(s, i) + 1.5);
      else g.lineTo(s.x1, s.y + 1);
      g.closePath();
      const top = s === floor ? 70 : s.solid ? 40 : 16;
      const fill = g.createLinearGradient(0, s.y - top, 0, s.y);
      fill.addColorStop(0, '#eef4fd'); fill.addColorStop(1, s === floor ? '#8fa5c7' : '#c3d2e8');
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = 'rgb(255 255 255 / 0.85)'; g.lineWidth = 1.4;
      g.stroke();
    }
    const SPOTS = [[0.35, 0.2], [-0.4, 0.45], [0.1, -0.55], [-0.25, -0.2], [0.6, -0.25], [0.2, 0.65]];
    function drawBall(b) {
      const { x, y, r } = b;
      const fill = g.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.1, x, y, r * 1.05);
      fill.addColorStop(0, '#ffffff'); fill.addColorStop(0.55, '#e6eefa'); fill.addColorStop(1, '#a9bcd9');
      g.fillStyle = fill;
      g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
      g.fillStyle = 'rgb(140 162 200 / 0.2)';
      const c = Math.cos(b.turn), n = Math.sin(b.turn);
      for (const [sx, sy] of SPOTS) { g.beginPath(); g.arc(x + (sx * c - sy * n) * r, y + (sx * n + sy * c) * r, Math.max(0.7, r * 0.032), 0, 6.2832); g.fill(); }
    }
    // Duas bolas ou mais, a de cima menor: rosto, cachecol e botões; com três, braços e o gorro.
    const dot = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill(); };
    function dress(list) {
      const head = list[list.length - 1], body = list[list.length - 2], bottom = list[0];
      if (list.length < 2 || head.r < 8 || head.r > body.r * 1.3) { head.dressed = 0; return; }
      if (!head.dressed) head.dressed = clock;
      const k = clamp((clock - head.dressed) * 3.2, 0, 1), grow = k < 1 ? 1 + Math.sin(k * 3.1416) * 0.18 - (1 - k) * 0.9 : 1;
      const { x, y } = head, r = head.r;
      g.save();
      g.lineCap = 'round'; g.lineJoin = 'round';
      if (list.length > 2) {
        g.strokeStyle = '#5b3d28'; g.lineWidth = Math.max(1.6, body.r * 0.09);
        for (const side of [-1, 1]) {
          const ax = body.x + side * body.r * 0.86, ay = body.y - body.r * 0.15, len = body.r * 0.95 * grow;
          const ex = ax + side * len, ey = ay - len * (0.45 + 0.06 * Math.sin(clock * 1.7 + side));
          g.beginPath(); g.moveTo(ax, ay); g.lineTo(ex, ey);
          g.moveTo(ax + (ex - ax) * 0.68, ay + (ey - ay) * 0.68); g.lineTo(ex - side * len * 0.08, ey - len * 0.26);
          g.moveTo(ax + (ex - ax) * 0.75, ay + (ey - ay) * 0.75); g.lineTo(ex + side * len * 0.02, ey + len * 0.2);
          g.stroke();
        }
      }
      g.fillStyle = '#2b2f3d';
      const trunk = list.length > 2 ? [body] : [bottom];
      for (const b of trunk) for (const t of [-0.22, 0.12, 0.46]) dot(b.x + b.r * 0.02, b.y + b.r * t, Math.max(1.2, b.r * 0.075) * grow);
      // Cachecol, na junção das duas de cima.
      const ny = y + r * 0.82, nw = r * 0.78 * grow;
      g.strokeStyle = '#c8293d'; g.lineWidth = Math.max(3, r * 0.27);
      g.beginPath(); g.moveTo(x - nw, ny - r * 0.05); g.quadraticCurveTo(x, ny + r * 0.24, x + nw, ny - r * 0.05); g.stroke();
      g.beginPath(); g.moveTo(x + nw * 0.55, ny + r * 0.06); g.lineTo(x + nw * 0.72, ny + r * 0.68 * grow); g.stroke();
      g.fillStyle = '#23262f';
      dot(x - r * 0.33, y - r * 0.18, Math.max(1.1, r * 0.1) * grow); dot(x + r * 0.33, y - r * 0.18, Math.max(1.1, r * 0.1) * grow);
      for (const [mx, my] of [[-0.34, 0.33], [-0.18, 0.43], [0, 0.47], [0.18, 0.43], [0.34, 0.33]]) dot(x + mx * r, y + my * r, Math.max(0.7, r * 0.045) * grow);
      g.fillStyle = '#ff8a2b';
      g.beginPath(); g.moveTo(x - r * 0.05, y - r * 0.02); g.lineTo(x + r * 0.62 * grow, y + r * 0.13); g.lineTo(x - r * 0.03, y + r * 0.2); g.closePath(); g.fill();
      if (list.length > 2) {
        const by = y - r * 0.62, bw = r * 0.86 * grow;
        g.fillStyle = '#d42f45';
        g.beginPath(); g.moveTo(x - bw * 0.9, by); g.quadraticCurveTo(x - r * 0.35, by - r * 1.15 * grow, x + r * 0.35, by - r * 1.1 * grow); g.quadraticCurveTo(x + r * 0.95, by - r * 0.95 * grow, x + r * 1.02 * grow, by - r * 0.28); g.quadraticCurveTo(x + r * 0.62, by - r * 0.72, x + bw * 0.9, by); g.closePath(); g.fill();
        g.fillStyle = '#f6f9ff';
        dot(x + r * 1.02 * grow, by - r * 0.22, r * 0.17);
        g.strokeStyle = '#f6f9ff'; g.lineWidth = r * 0.26;
        g.beginPath(); g.moveTo(x - bw * 0.88, by); g.quadraticCurveTo(x, by - r * 0.2, x + bw * 0.88, by); g.stroke();
      }
      g.restore();
    }
    function draw() {
      g.clearRect(0, 0, W, H);
      const fall = (far) => { g.fillStyle = '#fff'; for (const f of flakes) if (f.far === far) { g.globalAlpha = f.a; dot(f.x, f.y, f.r); } g.globalAlpha = 1; };
      fall(true);
      elf?.drawTree(g);
      fall(false);
      const tops = balls.filter((b) => !b.on?.r);
      for (const b of tops) { const list = stack(b); for (const o of list) drawBall(o); dress(list); }
      for (const s of shelves.values()) drawBed(s);
      drawBed(floor);
      elf?.drawElf(g);
      // A bola na mão fica na frente da neve.
      if (held) { const list = stack(held.b); for (const o of list) drawBall(o); dress(list); }
      g.fillStyle = '#f3f7fe';
      for (const c of chunks) { g.globalAlpha = c.life === undefined ? 1 : Math.min(1, c.life * 2.5); dot(c.x, c.y, c.r); }
      g.globalAlpha = 1;
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (document.hidden || document.fullscreenElement) { last = now; return; }
      const dt = (now - last) / 1000;
      if (dt < 1 / 45) return; // ~40 quadros por segundo bastam
      last = now;
      step(Math.min(0.045, dt));
      draw();
    }

    // ---------- janela e mouse ----------
    function size() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const oldFloor = floor;
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      floor = bed(0, W, H, floorAim());
      for (let i = 0; i < floor.h.length; i += 1) floor.h[i] = oldFloor ? oldFloor.h[Math.min(i, oldFloor.h.length - 1)] : 15 + Math.sin(i * 0.05) * 4 + Math.sin(i * 0.021 + 2) * 5;
      floor.avg = mean(floor);
      for (const b of balls) { if (b.on === oldFloor) { b.on = null; b.vy = 0; } b.x = clamp(b.x, b.r, W - b.r); }
    }
    const mark = (on) => document.documentElement.classList.toggle('snow-grab', on);
    function onMove(e) {
      if (e.pointerType === 'touch') return;
      const t = performance.now() / 1000, dt = clamp(t - (mouse.t || t), 0.004, 0.1), x = e.clientX, y = e.clientY;
      const x0 = mouse.x, y0 = mouse.y, was = mouse.free;
      mouse.t = t; mouse.at = clock;
      if (x0 > -900) { mouse.vx = mouse.vx * 0.5 + ((x - x0) / dt) * 0.5; mouse.vy = mouse.vy * 0.5 + ((y - y0) / dt) * 0.5; }
      mouse.x = x; mouse.y = y;
      mouse.free = held ? true : free(e.target);
      if (held) return;
      mark(mouse.free && canGrab(x, y));
      if (!mouse.free || !was || e.buttons) return;
      const far = Math.hypot(x - x0, y - y0), n = Math.min(40, Math.ceil(far / 6));
      for (let i = 1; i <= n; i += 1) if (!ballAt(x0 + ((x - x0) * i) / n, y0 + ((y - y0) * i) / n)) plow(x0 + ((x - x0) * i) / n, y0 + ((y - y0) * i) / n, (x - x0) / n, (y - y0) / n);
    }
    function onDown(e) {
      if (e.pointerType === 'touch' || e.button !== 0 || !free(e.target) || !grab(e.clientX, e.clientY)) return;
      mouse.x = e.clientX; mouse.y = e.clientY;
      document.documentElement.classList.add('snow-holding');
    }
    // Segurando neve, o mouse não seleciona texto nem mexe na sala.
    const onMouse = (e) => { if (held) e.preventDefault(); };
    function onUp() { document.documentElement.classList.remove('snow-holding'); if (held) drop(); }
    const events = [[window, 'resize', size], [document, 'pointermove', onMove], [document, 'pointerdown', onDown], [document, 'mousedown', onMouse], [document, 'selectstart', onMouse], [window, 'pointerup', onUp], [window, 'pointercancel', onUp], [window, 'blur', onUp]];

    function start() {
      if (canvas) return;
      canvas = document.createElement('canvas');
      canvas.className = 'festive-fx';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.append(canvas);
      g = canvas.getContext('2d');
      size();
      elf = window.WssSnowElf?.create() || null;
      look(1 / 40);
      flakes = Array.from({ length: Math.round(FLAKES * clamp(W / 1400, 0.45, 1.6)) }, () => flake(false));
      for (const [on, type, fn] of events) on.addEventListener(type, fn, { passive: type.startsWith('pointer') || type === 'resize' });
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      cancelAnimationFrame(raf);
      if (!canvas) return;
      for (const [on, type, fn] of events) on.removeEventListener(type, fn);
      document.documentElement.classList.remove('snow-grab', 'snow-holding');
      canvas.remove(); canvas = null; g = null; held = null;
      flakes = []; chunks = []; balls = []; shelves = new Map(); floor = null; elf = null; playedAt = -9;
    }
    const state = () => ({ holding: Boolean(held), chunks: chunks.length, highest: chunks.reduce((a, c) => Math.min(a, c.y), Infinity), floor: floor ? Array.from(floor.h) : [], shelves: [...shelves].map(([key, s]) => ({ name: key.id || key.classList?.[0] || '', y: s.y, avg: mean(s), round: Boolean(s.c) })),
      balls: balls.map((b) => ({ x: b.x, y: b.y, r: b.r, up: base(b) !== b, resting: Boolean(b.on), dressed: Boolean(b.dressed) })), elf: elf?.state() || null });
    return { start, stop, step, state, cheer: () => elf?.cheer(), depthAt: (x) => depth(floor, x) };
  }
  window.WssSnow = Object.freeze({ create });
})();

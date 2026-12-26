// A neve do Natal (js/festive.js): cai atrás da sala, acumula no chão e em cima do que está na tela
// (quadros, imagens, fotos, o campo do chat) e reage ao mouse. O que sobe por baixo dela a joga para
// cima: rolar a conversa, os anexos abrindo. No fundo da sala, passar o mouse na neve empurra e faz
// montes; segurar pega um punhado, que cresce rolando na neve; solto em cima de outro, gruda. Duas
// bolas ou mais, uma menor em cima, viram um boneco. Clicar em botões, quadros e textos continua igual: só o fundo é da neve.
// Dentro da sala, o chão, as bolas, os bonecos e o elfo são os mesmos para todo mundo (server/fest-snow.js):
// o mundo tem largura fixa e cada janela mostra ele inteiro, do tamanho que couber. O que é feito aqui
// aparece na hora; o servidor confirma. Em cima dos quadros e das imagens, a neve é de cada um.
//   WssSnow.create({ surfaces, floorAim, floorMax, corner, free, place, link }) -> { start(), stop(), step(s), state(), ground() }
//     surfaces(): [{ key, x0, x1, y, aim, round, solid }] onde a neve para, fora o chão da janela. key: o
//       elemento; aim: a altura de descanso; round: é um círculo; solid: a bola na mão não passa para baixo
//     floorAim(): a altura de descanso do chão; floorMax(): a média que chama o elfo com a pá (js/snow-elf.js)
//     corner(): onde o canto visível da sala termina, à direita: ali fica a árvore
//     free(alvo): esse elemento é fundo da sala?
//     place(): { left, right, bottom } o pedaço da janela que mostra o mundo de todos
//     link: { id() -> eu, na sala, ou nada; join(data), act(op, resposta), listen(fn), who(id) }
(function () {
  const Core = window.WssSnowCore;
  const FLAKES = 90;
  const SHELF_AIM = 11; // px de neve em cima de uma coisa quando ninguém mexe
  const FILL = 40; // s até uma coisa juntar isso, mesmo com outra por cima dela tapando os flocos
  const KICK_FROM = 140; // px/s para cima: daí em diante, parar joga a neve
  const KICK_MAX = 520; // e a força maior do pulo
  const WORLD = { W: 1600, H: 900, cell: 3.2 }; // o mundo de todos, igual ao do servidor
  const SMALL = 0.5; // a menor escala dele; numa janela mais estreita, a vista acompanha a pessoa
  const MINE = 0.45; // s em que vale o que eu fiz no chão, antes do que o servidor diz
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function create({ surfaces, floorAim, floorMax = () => floorAim() * 0.9, corner = () => window.innerWidth, free, place = null, link = null }) {
    let canvas = null, g = null, raf = 0, last = 0, wide = 0, tall = 0, dpr = 1;
    let core = null, flakes = [], chunks = [];
    const kept = new WeakMap(); // a neve do que saiu da vista rolando: volta junto
    const mouse = { x: -999, y: -999, vx: 0, vy: 0, at: 0, free: false }; // no mundo
    let held = null; // a bola na mão
    let elf = null, playedAt = -9; // playedAt: quando alguém mexeu na neve pela última vez
    let view = { s: 1, ox: 0, oy: 0 }; // do mundo para a janela
    let net = null; // o mundo de todos: { target, mine, path, ... }
    const wx = (x) => (x - view.ox) / view.s, wy = (y) => (y - view.oy) / view.s;

    // Um torrão: neve solta no ar, que vira monte onde cai. behind: passa por trás dos quadros.
    function chunk(x, y, mass, vx, vy, behind = false) {
      if (chunks.length > 420) { core.put(core.floor, clamp(x, 0, core.W), mass, 3); return; }
      chunks.push({ x, y, m: mass, r: clamp(Math.sqrt(mass / 3.14) * 1.15, 1.2, 6), vx, vy, behind });
    }
    const powder = (x, y, vx, vy, r) => { chunks.push({ x, y, m: 0, r, vx, vy, life: rand(0.55, 1.05) }); };

    // ---------- o que está na tela, com a neve em cima ----------
    // Joga para cima uma parte da neve de uma superfície: v, a velocidade do pulo; up, de quantos px
    // acima dela a neve sai (a superfície desceu e a neve ficou no ar).
    function kick(s, v, share, up = 0) {
      const n = Math.max(2, Math.round(9 / core.cell));
      for (let i = 0; i < s.h.length; i += n) {
        let m = 0;
        for (let k = i; k < Math.min(s.h.length, i + n); k += 1) { const out = Math.max(0, s.h[k] - 0.8) * share; s.h[k] -= out; m += out * core.cell; }
        if (m > 2) chunk(s.x0 + (i + n / 2) * core.cell + rand(-3, 3), core.base0(s, i) - s.h[i] - 3 - up * rand(0.6, 1), m, rand(-55, 55), v * rand(0.55, 1.1));
      }
      for (const b of core.balls) if (b.on === s) { b.on = null; b.vx = 0; b.vy = v * 0.9; }
    }
    // Onde cada coisa está agora. Subindo e parando de repente, a neve continua subindo; descendo de
    // repente, ela fica no ar.
    function look(dt) {
      const seen = new Set();
      for (const { key, x0: left, x1: right, y: edge, aim: most = SHELF_AIM, round = false, solid = false } of surfaces()) {
        if (right - left < 14) continue;
        const x0 = wx(left), x1 = wx(right), y = wy(edge), aim = most / view.s;
        seen.add(key);
        let s = core.shelves.get(key);
        if (!s) {
          s = core.bed(x0, x1, y, aim);
          core.curve(s, round);
          const back = kept.get(key);
          for (let i = 0; i < s.h.length; i += 1) s.h[i] = Math.min(core.room(s, i), back ? back[Math.min(back.length - 1, i)] : core.clock > 4 ? aim * 0.6 * (1 + 0.25 * Math.sin(i * 0.11 + x0)) : 2);
          s.avg = core.mean(s);
          core.shelves.set(key, s);
        } else {
          if (Math.abs((x1 - x0) - (s.x1 - s.x0)) > core.cell) { // mudou de largura: a neve estica junto
            const old = s.h;
            s.h = new Float32Array(Math.max(1, Math.ceil((x1 - x0) / core.cell)));
            for (let i = 0; i < s.h.length; i += 1) s.h[i] = old[Math.min(old.length - 1, Math.floor((i * old.length) / s.h.length))];
          }
          const vy = (y - s.y) / dt, before = s.vy;
          s.was = s.y; s.x0 = x0; s.x1 = x1; s.y = y; s.vy = vy; s.aim = aim;
          core.curve(s, round);
          s.peak = Math.min(s.peak, vy);
          if (s.peak < -KICK_FROM && vy > s.peak * 0.6) { kick(s, -clamp(-s.peak * 1.25, 170, KICK_MAX), clamp(-s.peak / 650, 0.4, 0.95)); s.peak = 0; }
          else if (vy > 320 && before < vy * 0.55) kick(s, 0, 0.6, Math.min(130, y - s.was));
          else if (vy >= 0) s.peak = 0;
        }
        s.solid = solid;
      }
      // Saiu: rolou para fora da vista, guarda a neve; sumiu mesmo, ela cai.
      for (const [key, s] of core.shelves) {
        if (seen.has(key)) continue;
        if (key.isConnected && key.offsetParent) kept.set(key, s.h); else kick(s, 0, 1);
        for (const b of core.balls) if (b.on === s) b.on = null;
        core.shelves.delete(key);
      }
    }

    // ---------- o que cai ----------
    // Os flocos ficam na janela, não no mundo: caem do mesmo tamanho em qualquer tela.
    const flake = (fresh) => ({ x: rand(0, wide), y: fresh ? rand(-40, -6) : rand(0, tall), r: rand(1.4, 3.8), vy: rand(24, 62), vx: rand(-9, 9), px: 0, py: 0, phase: rand(0, 6.3), a: rand(0.5, 0.9), far: Math.random() < 0.5 });
    function fall(dt) {
      const poke = core.clock - mouse.at < 0.25 ? Math.hypot(mouse.vx, mouse.vy) * view.s : 0, mx = mouse.x * view.s + view.ox, my = mouse.y * view.s + view.oy;
      for (let i = 0; i < flakes.length; i += 1) {
        const f = flakes[i], y0 = f.y;
        // O mouse sopra os flocos em volta dele.
        const dx = f.x - mx, dy = f.y - my, d = Math.hypot(dx, dy);
        if (d < 95 && d > 0.1) {
          const near = 1 - d / 95;
          f.px += ((dx / d) * (60 + poke * 0.25) + mouse.vx * 0.12 * (poke ? 1 : 0)) * near * dt * 7;
          f.py += ((dy / d) * (60 + poke * 0.25) + mouse.vy * 0.12 * (poke ? 1 : 0)) * near * dt * 7;
        }
        f.px *= 1 - Math.min(1, dt * 2.4); f.py *= 1 - Math.min(1, dt * 2.4);
        f.x += (f.vx + f.px + Math.sin(core.clock + f.phase) * 12) * dt;
        f.y += (f.vy + f.py) * dt;
        // Fora da janela, para os lados, não conta: juntava tudo no canto.
        const x = wx(f.x), s = f.y > 0 && f.x >= 0 && f.x < wide ? core.hit(x, wy(y0), wy(f.y), f.far) : null;
        if (s) {
          // Longe da altura de descanso, acumula mais depressa; nela, só o bastante para repor. Depois que
          // o elfo limpou, o chão enche mais devagar: ele descansa alguns minutos. No chão de todos, quem
          // conta a neve é o servidor.
          const mine = !net || s !== core.floor;
          if (mine && core.depth(s, x) < s.aim * 2.2 && s.avg < s.aim) core.put(s, clamp(x, s.x0, s.x1), (f.r * f.r * 3.1 * (1 + 5 * (1 - s.avg / s.aim)) * (s === core.floor && elf?.visits() ? 0.4 * Math.min(1, floorMax() / 32) : 1)) / view.s ** 2, 3);
          flakes[i] = flake(true);
        } else if (f.x < -50 || f.x > wide + 50 || f.y > tall + 20 || f.y < -120) flakes[i] = flake(true);
      }
      chunks = chunks.filter((c) => {
        const y0 = c.y;
        if (c.life !== undefined && (c.life -= dt) <= 0) return false;
        c.vy += Core.GRAVITY * 0.62 * dt; c.vx *= 1 - dt * 0.9;
        c.x += c.vx * dt; c.y += c.vy * dt;
        if (c.life !== undefined) return true;
        if (c.x < 0 || c.x > core.W) { c.x = clamp(c.x, 0, core.W - 1); c.vx *= -0.3; }
        if (c.vy < 0) return true;
        const s = core.hit(c.x, y0, c.y, c.behind);
        if (!s) return c.y < core.H + 60;
        core.put(s, clamp(c.x, s.x0, s.x1), c.m, 2);
        return false;
      });
    }

    // ---------- o mundo de todos ----------
    // Cabe inteiro entre a lista de salas e o chat do lado; estreito demais, a vista acompanha a pessoa.
    function fit(dt) {
      const p = place(), width = Math.max(200, p.right - p.left), s = Math.max(SMALL, width / core.W), span = width / s;
      const want = clamp((net.people.me()?.x ?? core.W / 2) - span / 2, 0, Math.max(0, core.W - span));
      net.cam = net.cam === null ? want : net.cam + (want - net.cam) * Math.min(1, dt * 5);
      view = { s, ox: p.left - net.cam * s, oy: (p.bottom ?? tall) - core.H * s };
    }
    function enter(msg) {
      const old = core, was = view, floor = old.floor;
      if (held) onUp();
      core = Core.create({ ...WORLD, balls: 999, chunk });
      core.clock = old.clock; core.shared = true;
      core.floor = core.bed(0, WORLD.W, WORLD.H, 38);
      net = { target: Float32Array.from(core.floor.h), mine: new Float32Array(core.floor.h.length), path: [], pushed: false, sentAt: 0, cam: null, to: null, people: window.WssFestPeople.create({ who: link.who, me: link.id, powder }) };
      chunks = [];
      net.people.take(msg.p, true);
      net.to = net.people.me()?.to ?? null;
      fit(1);
      // O chão começa na altura que já estava na tela e vai até a de todos.
      for (let i = 0; i < core.floor.h.length; i += 1) core.floor.h[i] = old.floor ? (old.depth(floor, ((i + 0.5) * core.cell * view.s + view.ox - was.ox) / was.s) * was.s) / view.s : 0;
      elf = window.WssSnowElf?.create() || null;
      elf?.step(0.02, elfRoom());
    }
    // Fora da sala, ou sem conexão: a neve continua, só aqui.
    function exit() {
      const old = core, was = view;
      if (held) onUp();
      net = null; view = { s: 1, ox: 0, oy: 0 }; core = null; chunks = [];
      size();
      core.clock = old.clock;
      for (let i = 0; i < core.floor.h.length; i += 1) core.floor.h[i] = old.depth(old.floor, ((i + 0.5) * core.cell - was.ox) / was.s) * was.s;
      elf = window.WssSnowElf?.create() || null;
    }
    function hear(msg) {
      if (!canvas || !joined || !msg || (msg.full && msg.f && msg.f !== 'natal')) return;
      if (msg.full) { if (!net) enter(msg); else { net.people.take(msg.p, true); held = null; core.balls = []; net.to = net.people.me()?.to ?? null; } }
      if (!net) return;
      if (msg.h) { const h = new Uint8Array(msg.h); for (let i = 0; i < Math.min(h.length, net.target.length); i += 1) net.target[i] = h[i] / 2; }
      if (msg.p && !msg.full) net.people.take(msg.p);
      if (msg.bye) net.people.bye(msg.bye);
      if (msg.b) takeBalls(msg.b, msg.hit);
      if (msg.e) elf?.sync(msg.e);
      const me = link.id();
      for (const [x, y, vx, who] of msg.v || []) if (who !== me) for (let i = 0; i < 4; i += 1) powder(x + rand(-10, 10), y - rand(0, 10), vx * 0.2 + rand(-60, 60), -rand(50, 170), rand(1.2, 3.4));
      for (const h of msg.hit || []) if (h.id === 'elf') elfHit(h); else net.people.hit(h, core); // i18n-ok
    }
    // Bola no elfo: a neve espalha e ele pula.
    function elfHit({ dir }) {
      const at = elf?.state(); if (!at) return;
      for (let i = 0; i < 18; i += 1) powder(at.x + rand(-9, 9), at.y - 46 + rand(-10, 10), dir * rand(-60, 200) + rand(-50, 50), -rand(20, 240), rand(1.4, 4));
      elf.cheer(true);
    }
    // A lista de bolas do servidor. A que está na minha mão e a que acabei de jogar seguem as contas daqui.
    function takeBalls(list, hits = []) {
      const me = link.id();
      const byId = new Map(core.balls.filter((b) => b.id).map((b) => [b.id, b])), seen = new Set(), links = [];
      for (const [id, x, y, r, turn, on, lean, by, vx, vy, from] of list) {
        seen.add(id);
        let b = byId.get(id);
        if (!b) { b = core.newBall(x, y, r); b.id = id; b.turn = turn; core.balls.push(b); byId.set(id, b); }
        if (held?.b === b) { b.r += (r - b.r) * 0.3; continue; }
        if (b.mine > core.clock && !on && (!by || by === me)) continue;
        b.mine = 0; b.wait = 0; b.r = r; b.by = by || null; b.from = from || null;
        if (by) { b.on = null; b.goal = { x, y }; if (Math.hypot(x - b.x, y - b.y) > 400) { b.x = x; b.y = y; } }
        else if (on === -1) { b.on = core.floor; b.rel = x / core.W; b.vx = b.vy = 0; if (Math.abs(b.y - y) > 200) b.y = y; }
        else if (on) links.push([b, on, lean]);
        else { b.on = null; b.vx = vx; b.vy = vy; const far = Math.hypot(x - b.x, y - b.y) > 160 ? 1 : 0.5; b.x += (x - b.x) * far; b.y += (y - b.y) * far; }
      }
      for (const [b, on, lean] of links) { const o = byId.get(on); if (!o || o === b) continue; if (b.on !== o) { b.lean = clamp(b.x - o.x, -o.r, o.r); b.on = o; } b.leanTo = lean; b.vx = b.vy = 0; }
      const struck = new Map(hits.map((h) => [h.ball, h]));
      for (const b of [...core.balls]) if (b.id && !seen.has(b.id)) { if (held?.b === b) held = null; if (struck.has(b.id) || b.wait) { core.balls.splice(core.balls.indexOf(b), 1); b.gone = true; for (const o of core.balls) if (o.on === b) o.on = null; } else core.burst(b); }
    }
    function moveShared(b, dt) {
      if (b.by) { // na mão de outra pessoa
        const go = (b.goal.x - b.x) * Math.min(1, dt * 16);
        b.x += go; b.y += (b.goal.y - b.y) * Math.min(1, dt * 16); b.turn += go / Math.max(8, b.r);
      } else if (b.wait) { if (core.clock > b.wait) b.wait = b.mine = 0; } // bateu em alguém: o servidor diz
      else if (b.mine && !b.on) {
        const x0 = b.x, y0 = b.y;
        core.moveBall(b, dt);
        if (!b.gone && !b.on && b.thrown && net.people.struck(b, x0, y0, core)) b.wait = core.clock + 0.4;
      } else { core.moveBall(b, dt, !b.on); if (!b.on && b.y + b.r * 0.8 > core.top(b.x)) { b.y = core.top(b.x) - b.r * 0.8; b.vy = Math.min(0, b.vy); } }
    }
    // Do meu lado para o servidor, 20 vezes por segundo: por onde a mão passou, a bola nela e para onde ando.
    function report() {
      const now = performance.now();
      if (now - net.sentAt < 50) return;
      net.sentAt = now;
      if (held && held.b.by) link.act({ t: 'hold', x: held.x, y: held.y });
      if (net.pushed && net.path.length >= 4) link.act({ t: 'plow', p: net.path.slice(-64).map((v) => Math.round(v * 10) / 10), v: [Math.round(mouse.vx), Math.round(mouse.vy)] });
      net.path = net.path.slice(-2); net.pushed = false;
      const me = net.people.me();
      if (me && net.to !== null && Math.abs(me.to - net.to) > 3 && now - (net.wentAt || 0) > 90) { net.wentAt = now; net.to = me.to; link.act({ t: 'go', x: Math.round(me.to) }); } else if (me && net.to === null) net.to = me.to;
    }
    // Entrou, saiu, trocou de conta ou a conexão caiu: conferido algumas vezes por segundo.
    let joined = null, checkAt = 0;
    function check() {
      if (!link || !place || !window.WssFestPeople || core.clock < checkAt) return;
      checkAt = core.clock + 0.4;
      const id = link.id();
      if (id === joined) return;
      joined = id;
      if (net) exit();
      if (id) link.join('natal'); // i18n-ok
    }

    // ---------- um passo ----------
    const elfRoom = () => ({ W: core.W, H: core.H, right: net ? core.W : corner(), avg: net ? 0 : core.floor.avg, max: floorMax(), high: net ? 0 : core.floor.h.reduce((a, v) => Math.max(a, v), 0), busy: core.clock - playedAt < 15, top: core.top, clear: core.clear, powder });
    function step(dt) {
      core.clock += dt;
      check();
      if (net) fit(dt);
      look(dt);
      const { floor } = core;
      if (net) {
        const k = Math.min(1, dt * 7);
        for (let i = 0; i < floor.h.length; i += 1) if (core.clock > net.mine[i]) floor.h[i] += (net.target[i] - floor.h[i]) * k;
      } else {
        floor.aim = floorAim();
        // Bem mais do que o elfo deixa juntar (o chat veio para o meio): derrete.
        if (floor.avg > floorMax() * 1.6) for (let i = 0; i < floor.h.length; i += 1) if (floor.h[i] > floor.aim) floor.h[i] -= (floor.h[i] - floor.aim) * dt * 0.8;
      }
      fall(dt);
      for (const s of core.shelves.values()) if (s.avg < s.aim) core.put(s, rand(s.x0, s.x1), ((s.x1 - s.x0) * s.aim * dt) / FILL, 6);
      for (const s of [floor, ...core.shelves.values()]) core.rest(s);
      if (held) { playedAt = core.clock; held.x = mouse.x; held.y = mouse.y; core.carry(held, dt); touch(held.b.x, held.b.r + 40); }
      for (const b of core.order()) if (b !== held?.b && !b.gone) { if (net) moveShared(b, dt); else core.moveBall(b, dt); }
      elf?.step(dt, elfRoom());
      if (net) { net.people.step(dt, core, held?.b || null); report(); }
      mouse.vx *= 1 - Math.min(1, dt * 6); mouse.vy *= 1 - Math.min(1, dt * 6);
    }

    // ---------- desenho ----------
    function drawBed(s) {
      const { h } = s, ground = s === core.floor && net, { base0, cell } = core;
      g.beginPath();
      let y = base0(s, 0) - h[0];
      // O chão de todos continua por baixo da lista e do chat do lado.
      if (ground) { g.moveTo(wx(0) - 5, s.y + 200); g.lineTo(wx(0) - 5, y); } else g.moveTo(s.x0, base0(s, 0) + 1);
      g.lineTo(s.x0, y);
      for (let i = 0; i < h.length - 1; i += 1) {
        const x = s.x0 + (i + 0.5) * cell, next = base0(s, i + 1) - h[i + 1];
        g.quadraticCurveTo(x, y, x + cell / 2, (y + next) / 2);
        y = next;
      }
      g.lineTo(s.x1, y);
      if (ground) { g.lineTo(wx(wide) + 5, y); g.lineTo(wx(wide) + 5, s.y + 200); }
      else if (s.c) for (let i = h.length - 1; i >= 0; i -= 1) g.lineTo(s.x0 + (i + 0.5) * cell, base0(s, i) + 1.5);
      else g.lineTo(s.x1, s.y + 1);
      g.closePath();
      const top = s === core.floor ? 70 : s.solid ? 40 : 16;
      // Com o chat no meio, o chão fica em cima do campo de digitar e some por trás dele.
      const float = ground && view.oy + core.H * view.s < tall - 8, below = float ? 40 / view.s : 0;
      const fill = g.createLinearGradient(0, s.y - top, 0, s.y + below), at = top / (top + below);
      fill.addColorStop(0, '#eef4fd'); fill.addColorStop(at, s === core.floor ? '#8fa5c7' : '#c3d2e8'); if (float) fill.addColorStop(1, 'rgb(90 110 150 / 0)');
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
      if (!head.dressed) head.dressed = core.clock;
      const k = clamp((core.clock - head.dressed) * 3.2, 0, 1), grow = k < 1 ? 1 + Math.sin(k * 3.1416) * 0.18 - (1 - k) * 0.9 : 1;
      const { x, y } = head, r = head.r;
      g.save();
      g.lineCap = 'round'; g.lineJoin = 'round';
      if (list.length > 2) {
        g.strokeStyle = '#5b3d28'; g.lineWidth = Math.max(1.6, body.r * 0.09);
        for (const side of [-1, 1]) {
          const ax = body.x + side * body.r * 0.86, ay = body.y - body.r * 0.15, len = body.r * 0.95 * grow;
          const ex = ax + side * len, ey = ay - len * (0.45 + 0.06 * Math.sin(core.clock * 1.7 + side));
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
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, wide, tall);
      const world = () => g.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.ox, dpr * view.oy), screen = () => g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const falling = (far) => { screen(); g.fillStyle = '#fff'; for (const f of flakes) if (f.far === far) { g.globalAlpha = f.a; dot(f.x, f.y, f.r); } g.globalAlpha = 1; world(); };
      falling(true);
      elf?.drawTree(g);
      falling(false);
      const inHand = (b) => core.base(b).by || core.base(b) === held?.b;
      const show = (b) => { if (b.wait) return; const list = core.stack(b); for (const o of list) drawBall(o); dress(list); };
      const tops = core.balls.filter((b) => !b.on?.r);
      for (const b of tops) if (!inHand(b)) show(b);
      for (const s of core.shelves.values()) drawBed(s);
      drawBed(core.floor);
      net?.people.draw(g, core, view.s);
      elf?.drawElf(g);
      // A bola na mão fica na frente da neve.
      for (const b of tops) if (inHand(b)) show(b);
      g.fillStyle = '#f3f7fe';
      for (const c of chunks) { g.globalAlpha = c.life === undefined ? 1 : Math.min(1, c.life * 2.5); dot(c.x, c.y, c.r); }
      g.globalAlpha = 1;
      net?.people.names(g, core, view.s);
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
      dpr = Math.min(2, window.devicePixelRatio || 1);
      wide = window.innerWidth; tall = window.innerHeight;
      canvas.width = Math.round(wide * dpr); canvas.height = Math.round(tall * dpr);
      if (net) return; // o mundo é o mesmo; muda só o tamanho dele aqui
      const old = core?.floor;
      core ||= Core.create({ W: wide, H: tall, chunk });
      core.W = wide; core.H = tall;
      const floor = core.floor = core.bed(0, wide, tall, floorAim());
      for (let i = 0; i < floor.h.length; i += 1) floor.h[i] = old ? old.h[Math.min(i, old.h.length - 1)] : 15 + Math.sin(i * 0.05) * 4 + Math.sin(i * 0.021 + 2) * 5;
      floor.avg = core.mean(floor);
      for (const b of core.balls) { if (b.on === old) { b.on = null; b.vy = 0; } b.x = clamp(b.x, b.r, wide - b.r); }
    }
    // Mexi no chão aqui: por um instante, vale o que está na tela.
    function touch(x, reach = 130) { if (net) for (let i = core.col(core.floor, x - reach); i <= core.col(core.floor, x + reach); i += 1) net.mine[i] = core.clock + MINE; }
    const mark = (on) => document.documentElement.classList.toggle('snow-grab', on);
    const canGrab = (x, y) => { const b = core.ballAt(x, y); return b ? !core.stack(b).some((o) => o.by) : Boolean(core.handful(x, y)); };
    function onMove(e) {
      if (e.pointerType === 'touch') return;
      const t = performance.now() / 1000, dt = clamp(t - (mouse.t || t), 0.004, 0.1), x = wx(e.clientX), y = wy(e.clientY);
      const x0 = mouse.x, y0 = mouse.y, was = mouse.free, known = mouse.t !== undefined;
      mouse.t = t; mouse.at = core.clock;
      if (known) { mouse.vx = mouse.vx * 0.5 + ((x - x0) / dt) * 0.5; mouse.vy = mouse.vy * 0.5 + ((y - y0) / dt) * 0.5; }
      mouse.x = x; mouse.y = y;
      net?.people.go(clamp(x, 24, core.W - 24));
      mouse.free = held ? true : free(e.target);
      if (held) return;
      mark(mouse.free && canGrab(x, y));
      if (!mouse.free || !was || e.buttons) { if (net) net.path = [x, y]; return; }
      const far = Math.hypot(x - x0, y - y0), n = Math.min(40, Math.ceil(far / 6));
      for (let i = 1; i <= n; i += 1) {
        const px = x0 + ((x - x0) * i) / n, py = y0 + ((y - y0) * i) / n;
        if (core.ballAt(px, py)) continue;
        if (core.plow(px, py, (x - x0) / n, (y - y0) / n, mouse.vx, mouse.vy) === core.floor) { playedAt = core.clock; if (net) net.pushed = true; touch(px); }
      }
      if (net) { if (!net.path.length) net.path.push(x0, y0); net.path.push(x, y); }
    }
    function onDown(e) {
      if (e.pointerType === 'touch' || e.button !== 0 || held || !free(e.target)) return;
      const x = wx(e.clientX), y = wy(e.clientY), from = core.ballAt(x, y) ? null : core.handful(x, y), took = core.grab(x, y, true);
      if (!took) return;
      held = took; mouse.x = x; mouse.y = y;
      document.documentElement.classList.add('snow-holding');
      if (!net) return;
      touch(x);
      const { b } = took, known = b.id || 0;
      b.mine = 0; b.wait = 0;
      link.act({ t: 'grab', x, y, ...(from && from !== core.floor ? { r: b.r } : {}) }, (id) => {
        if (b.gone || !net) return;
        if (id && (!known || known === id)) { b.id = id; return; }
        // O servidor não deixou: outra pessoa pegou antes, ou lá não tem neve bastante.
        if (held?.b === b) { held = null; document.documentElement.classList.remove('snow-holding'); }
        b.by = null; if (!known) core.burst(b);
      });
    }
    // Segurando neve, o mouse não seleciona texto nem mexe na sala.
    const onMouse = (e) => { if (held) e.preventDefault(); };
    function onUp() {
      document.documentElement.classList.remove('snow-holding');
      if (!held) return;
      const { b } = held, took = held;
      held = null;
      core.drop(took);
      if (!net) return;
      net.people.threw(b, core);
      b.from = link.id(); b.mine = core.clock + 2.5;
      link.act({ t: 'drop', x: b.x - took.dx, y: b.y - took.dy, vx: b.vx, vy: b.vy });
    }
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
      flakes = Array.from({ length: Math.round(FLAKES * clamp(wide / 1400, 0.45, 1.6)) }, () => flake(false));
      for (const [on, type, fn] of events) on.addEventListener(type, fn, { passive: type.startsWith('pointer') || type === 'resize' });
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      cancelAnimationFrame(raf);
      if (!canvas) return;
      for (const [on, type, fn] of events) on.removeEventListener(type, fn);
      document.documentElement.classList.remove('snow-grab', 'snow-holding');
      if (joined && link.id()) link.join(null);
      canvas.remove(); canvas = null; g = null; held = null; joined = null; checkAt = 0;
      flakes = []; chunks = []; core = null; net = null; elf = null; playedAt = -9; view = { s: 1, ox: 0, oy: 0 };
    }
    link?.listen(hear);
    // O mundo de todos nesta janela, para o mouse dos outros (shared/here.js) ficar no mesmo ponto dele. Com
    // um alvo: só se ele é o fundo da sala, perto do chão.
    function ground(target, y) {
      if (!net) return null;
      if (target && !held && !(free(target) && y > view.oy + (core.H - 340) * view.s)) return null;
      return { left: view.ox, top: view.oy, width: core.W * view.s, height: core.H * view.s };
    }
    const state = () => ({ holding: Boolean(held), chunks: chunks.length, highest: chunks.reduce((a, c) => Math.min(a, c.y), Infinity), floor: core ? Array.from(core.floor.h) : [], shelves: core ? [...core.shelves].map(([key, s]) => ({ name: key.id || key.classList?.[0] || '', y: s.y, avg: core.mean(s), round: Boolean(s.c) })) : [],
      balls: core ? core.balls.map((b) => ({ id: b.id || 0, x: b.x, y: b.y, r: b.r, up: core.base(b) !== b, resting: Boolean(b.on), dressed: Boolean(b.dressed) })) : [], elf: elf?.state() || null, shared: Boolean(net), view: { ...view }, people: net?.people.state() || [] });
    return { start, stop, step, state, ground, shared: () => Boolean(net), cheer: (kind, name) => { elf?.cheer(); if (name) net?.people.cheer(name); }, depthAt: (x) => core.depth(core.floor, wx(x)) };
  }
  window.WssSnow = Object.freeze({ create });
})();

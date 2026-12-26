// O palco das datas festivas (js/festive.js): um canvas atrás da sala, o relógio, o mouse no fundo da
// sala e o que as cenas têm em comum. Cada data tem a cena dela em js/festive/<data>.js, carregada só
// no dia (o Natal tem o motor próprio: js/snow.js). As regras do mundo da data ficam em js/fest/<data>.js, as
// mesmas do servidor: fora de uma sala, a página cuida de um mundo só dela.
//   WssFestiveScenes.define(id, (S) => cena) com cena:
//     { step(dt), draw(g), resize?(), over?(x, y) -> cursor, down?(x, y) -> pegou?, move?(x, y), up?(x, y), cheer?(tipo, nome, chave), state?(), crowd? }
//     crowd: a cena é de todos na sala (server/fest.js), com um personagem para cada pessoa: { wear, feet() -> y onde eles pisam,
//       box() -> o mundo na janela, near(y) -> o mouse ali conta no mundo?, enter?(msg), hear?(msg), leave?(), held?(o que alguém segura, quem),
//       to?: até onde se anda, do lado direito; stay?: a pessoa para a essa distância do mouse }
//   S: W, H (a janela), L e R (o fundo visível, de lado a lado), B (o chão: a janela, ou o campo do chat no meio), K (escala dos personagens), Z (a do
//     cenário, menor com o chat no meio), calm (o chat está no meio), t (segundos), mouse, tops (o topo dos
//     quadros e das coisas do chat: x0, x1, y), count ({ at, year }: a virada do Ano Novo), now() (a hora certa), room (com a sala:
//     { people, holds, scale, size }), act(op): o que eu faço no mundo, me(): eu, e os ajudantes; seeded(n): sorteios iguais para o mesmo número.
//     Do mundo de todos (1600 x 900, do alto até o chão) para a janela, e de volta: toX, toY, fromX, fromY. clock(): os segundos do
//     mundo, os mesmos para todos na sala. hold(id, x, y, mais): alguém segura algo e aponta para ali; aim(x, y, s): eu, e a sala fica
//     sabendo; walk(x): eu ando até ali; tip(id, x, y, sobra): a ponta do que a pessoa segura; cast(g, 'draw' | 'names'): desenha os personagens.
//   WssFestiveStage.create({ place, surfaces, middle, free, link, now, turned }) -> { start(id), stop(), cheer(tipo, nome, chave), count(v), turn(),
//     ground(alvo, y), step(s), state() }. link: a sala (js/snow.js); turned(): chegou da sala outra hora para a virada
(function () {
  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = (k) => k * k * (3 - 2 * k);

  // Sorteios que saem iguais em todas as telas: o mesmo número, a mesma sequência.
  function seeded(seed) {
    let a = seed >>> 0;
    const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { next, rand: (from, to) => from + next() * (to - from), pick: (list) => list[Math.floor(next() * list.length)] };
  }
  const hash = (text) => { let h = 2166136261; for (const c of String(text)) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0) % 0x7fffffff; };

  const scenes = {}, loading = new Map();
  window.WssFestiveScenes = Object.freeze({ define(id, make) { scenes[id] = make; } });
  const WORLDS = ['carnaval', 'pascoa', 'namorados', 'sao-joao', 'halloween']; // i18n-ok: os que têm as regras em js/fest/
  function file(path) {
    if (!loading.has(path)) loading.set(path, new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.src = new URL(`js/${path}.js`, document.baseURI).href;
      node.addEventListener('load', resolve); node.addEventListener('error', () => { loading.delete(path); node.remove(); reject(new Error(path)); });
      document.head.append(node);
    }));
    return loading.get(path);
  }
  async function load(id) {
    if (WORLDS.includes(id)) { await file('fest/crowd'); await file(`fest/${id}`); }
    if (!scenes[id]) await file(`festive/${id}`);
  }

  // ---------- desenho ----------
  const dot = (g, x, y, r, color) => { if (color) g.fillStyle = color; g.beginPath(); g.arc(x, y, Math.max(0, r), 0, TAU); g.fill(); };
  // Quina redonda: na pontuda, uma linha que dobra quase para trás ganha um espinho que estica.
  const line = (g, points, color, width) => { g.lineJoin = 'round'; if (color) g.strokeStyle = color; if (width) g.lineWidth = width; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
  const shape = (g, points, color) => { if (color) g.fillStyle = color; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
  const heart = (g, x, y, r, color) => {
    if (color) g.fillStyle = color;
    g.beginPath(); g.moveTo(x, y + r); g.bezierCurveTo(x - r * 1.7, y - r * 0.1, x - r * 1.05, y - r * 1.35, x, y - r * 0.5); g.bezierCurveTo(x + r * 1.05, y - r * 1.35, x + r * 1.7, y - r * 0.1, x, y + r); g.fill();
  };
  // Brilho: uma mancha pronta por cor, esticada (mais leve que um degradê por ponto).
  const spots = new Map();
  function glow(g, x, y, r, color, alpha = 1, ry = r) {
    let spot = spots.get(color);
    if (!spot) {
      spot = document.createElement('canvas'); spot.width = spot.height = 64;
      const c = spot.getContext('2d');
      c.fillStyle = color; c.fillRect(0, 0, 64, 64); c.globalCompositeOperation = 'destination-in';
      const mask = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      mask.addColorStop(0, 'rgb(0 0 0 / 1)'); mask.addColorStop(0.35, 'rgb(0 0 0 / 0.45)'); mask.addColorStop(0.7, 'rgb(0 0 0 / 0.12)'); mask.addColorStop(1, 'rgb(0 0 0 / 0)');
      c.fillStyle = mask; c.fillRect(0, 0, 64, 64);
      spots.set(color, spot);
    }
    const before = g.globalAlpha;
    g.globalAlpha = before * clamp(alpha, 0, 1);
    g.drawImage(spot, x - r, y - ry, r * 2, ry * 2);
    g.globalAlpha = before;
  }
  // Um desenho que não muda, guardado pronto: layer(largura, altura, (g) => ...) -> { draw(g, x, y) }.
  function layer(w, h, paint) {
    const dpr = Math.min(2, window.devicePixelRatio || 1), node = document.createElement('canvas');
    node.width = Math.max(1, Math.ceil(w * dpr)); node.height = Math.max(1, Math.ceil(h * dpr));
    const c = node.getContext('2d'); c.scale(dpr, dpr); paint(c);
    return { w, h, draw: (g, x = 0, y = 0) => g.drawImage(node, x, y, w, h) };
  }

  const WORLD = 1600, HIGH = 900; // o mundo de todos, igual ao do servidor
  const SMALL = 0.6, LARGE = 1.3; // o menor e o maior tamanho dos personagens

  function create({ place, surfaces, middle, free, link = null, now = Date.now, turned = () => {} }) {
    let canvas = null, g = null, raf = 0, last = 0, scene = null, id = null, holding = false, lookAt = 0, cheerAt = -9, laid = { left: 0, right: 0 };
    const S = { W: 0, H: 0, L: 0, R: 0, B: 0, K: 1, Z: 1, t: 0, calm: false, tops: [], count: null, mouse: { x: -999, y: -999, vx: 0, vy: 0, free: false, down: false, at: -9 },
      TAU, rand, pick, clamp, lerp, ease, dot, line, shape, heart, glow, layer, seeded, hash, now, room: null };
    const root = document.documentElement;
    function look(first) {
      const { left, right, bottom = S.H } = place(), k = first ? 1 : 0.35;
      S.L = lerp(S.L, left, k); S.R = lerp(S.R, right, k); S.B = bottom;
      if (first || Math.abs(S.R - right) < 1) { S.L = left; S.R = right; }
      const calm = middle();
      if (calm !== S.calm || first) { S.calm = calm; S.Z = S.K * (calm ? 0.72 : 1); canvas.style.opacity = calm ? '0.82' : ''; if (!first) scene?.resize?.(); }
      // A lista ou o chat do lado abriu: numa cena de todos, o cenário acompanha, para tudo ficar no mesmo lugar.
      else if (!first && scene?.crowd && S.L === left && S.R === right && (left !== laid.left || right !== laid.right)) { scene.resize?.(); laid = { left, right }; }
      if (first) laid = { left, right };
      S.tops = surfaces();
    }
    function size() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      S.W = window.innerWidth; S.H = window.innerHeight; S.K = clamp(S.H / 900, 0.8, 1.35);
      canvas.width = Math.round(S.W * dpr); canvas.height = Math.round(S.H * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      look(true); S.Z = S.K * (S.calm ? 0.72 : 1);
      scene?.resize?.();
    }
    function step(dt) {
      S.t += dt;
      if (S.t - lookAt > 0.1) { lookAt = S.t; look(false); }
      meet(); alone(dt);
      scene?.step(dt);
      crowd(dt);
      const slow = 1 - Math.min(1, dt * 7);
      S.mouse.vx *= slow; S.mouse.vy *= slow;
    }
    function draw() { g.clearRect(0, 0, S.W, S.H); if (scene) { g.save(); scene.draw(g); g.restore(); } }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (document.hidden || document.fullscreenElement) { last = now; return; }
      const dt = (now - last) / 1000;
      if (dt < 1 / 45) return; // ~40 quadros por segundo bastam
      last = now;
      step(Math.min(0.045, dt)); draw();
    }

    // ---------- a data de todos ----------
    // O mundo tem largura fixa e cada janela mostra ele inteiro, no fundo visível. Fora da sala ou sem conexão,
    // a cena continua, só aqui. Conferido algumas vezes por segundo.
    const ALONE = 'só'; // i18n-ok: eu, no mundo que é só desta página
    let joined = null, meetAt = 0, wentAt = 0, went = null, turn = null, own = null;
    const me = () => (own ? ALONE : link?.id());
    const act = (op) => (own ? own.world.act(ALONE, op) : link.act(op));
    function meet() {
      if (!scene?.crowd || !window.WssFestPeople || S.t < meetAt) return;
      meetAt = S.t + 0.4;
      const next = link?.id() || (window.WssFestWorlds?.[id] ? ALONE : null);
      if (next === joined) return;
      if (joined) part();
      joined = next;
      if (next !== ALONE) { if (next) link.join(id); return; }
      own = { t: 0, left: 0 };
      own.world = window.WssFestWorlds[id].create({ send: (_to, msg) => hear(msg), now: () => own.t * 1000 });
      own.world.join(ALONE);
    }
    function alone(dt) { if (!own) return; own.t += dt; for (own.left += dt; own.left >= 0.05; own.left -= 0.05) own.world.tick(); }
    function part() { joined = null; turn = null; own = null; if (!S.room) return; S.room = null; aimed = null; scene?.crowd?.leave?.(); }
    function hear(msg) {
      if (!canvas || !joined || !msg || !scene?.crowd || (msg.full && msg.f !== id)) return;
      if (msg.full) {
        S.room ||= { people: window.WssFestPeople.create({ who: (who) => (own ? null : link.who(who)), me, wear: scene.crowd.wear }), holds: new Map(), scale: 1, size: 1 };
        S.room.holds.clear(); fit();
        if (Number.isFinite(msg.c)) S.room.born = performance.now() / 1000 - msg.c;
        S.room.people.take(msg.p, true);
        went = S.room.people.me()?.to ?? null;
      }
      if (!S.room) return;
      if (msg.p && !msg.full) S.room.people.take(msg.p);
      if (msg.bye) { S.room.people.bye(msg.bye); S.room.holds.delete(msg.bye); }
      if (msg.left !== undefined) { turn = now() + msg.left; turned(); }
      if (msg.full) scene.crowd.enter?.(msg);
      for (const [id, x, y, seed, sec] of msg.a || []) {
        if (id === me()) continue;
        const h = S.room.holds.get(id);
        if (x === undefined) { if (h?.until === Infinity) S.room.holds.delete(id); continue; }
        hold(id, toX(x), toY(y), { seed, since: h?.since ?? S.t - sec });
        scene.crowd.held?.(S.room.holds.get(id), id);
      }
      scene.crowd.hear?.(msg);
    }
    link?.listen((msg) => { if (!own) hear(msg); });
    // Estreita demais, os personagens não encolhem mais: só ficam mais perto uns dos outros.
    function fit() { S.room.scale = Math.max(0.05, (S.R - S.L) / WORLD); S.room.size = clamp(S.room.scale, SMALL, LARGE) / S.room.scale; }
    const toX = (x) => { const b = scene.crowd.box(); return b.left + (x / WORLD) * b.width; }, toY = (y) => { const b = scene.crowd.box(); return b.top + (y / HIGH) * b.height; };
    const fromX = (x) => { const b = scene.crowd.box(); return clamp(((x - b.left) / b.width) * WORLD, 10, WORLD - 10); }, fromY = (y) => { const b = scene.crowd.box(); return clamp(((y - b.top) / b.height) * HIGH, 10, HIGH); };
    const clock = () => (own ? own.t : S.room?.born === undefined ? S.t : performance.now() / 1000 - S.room.born);
    // until: até quando segura; solto, os braços ainda ficam um instante onde estavam.
    let aimed = null;
    const handle = (x, y, id) => ({ by: id, x: (x - S.L) / S.room.scale, y: (y - scene.crowd.feet()) / S.room.scale, r: 4, tight: true });
    function hold(id, x, y, more) { const h = S.room.holds.get(id) || {}; S.room.holds.set(id, Object.assign(h, handle(x, y, id), { until: Infinity }, more)); return h; }
    function aim(x, y, seed) {
      const t = performance.now(), wx = Math.round(fromX(x)), wy = Math.round(fromY(y));
      if (aimed && (t - aimed.t < 60 || (aimed.x === wx && aimed.y === wy && aimed.seed === seed))) return;
      aimed = { t, x: wx, y: wy, seed }; act({ t: 'aim', x: wx, y: wy, s: seed });
    }
    function walk(x) {
      const mine = S.room?.people.me(), { to = WORLD - 24, stay = 0 } = scene?.crowd || {}; if (!mine) return;
      const at = (x - S.L) / S.room.scale, d = at - mine.to; if (stay && Math.abs(d) <= stay) return;
      S.room.people.go(clamp(at - Math.sign(d) * stay, 24, to));
    }
    function tip(id, x, y, more = 0) {
      const p = S.room?.people.get(id); if (!p || p.y === null) return null;
      const { scale, size } = S.room, big = 1.25 * size, { dx, dy, far } = window.WssFestPeople.arms(p, handle(x, y, id), big), q = far + more;
      return { id, x: S.L + (p.x + dx * q * big) * scale, y: scene.crowd.feet() + (p.y + (-30 + dy * q) * big) * scale };
    }
    // holds: o que cada pessoa segura, em px do mundo a partir do chão. Os braços vão até lá.
    const floor = { top: () => 0, balls: [], aim() {} };
    function crowd(dt) {
      if (!S.room) return;
      fit();
      const { people, holds } = S.room, id = me(), t = performance.now();
      for (const [who, h] of holds) if (S.t > h.until) holds.delete(who);
      floor.balls = [...holds.values()];
      people.step(dt, floor, holds.get(id) || null);
      const mine = people.me();
      if (mine) went ??= mine.to;
      if (mine && Math.abs(mine.to - went) > 3 && t - wentAt > 90) { wentAt = t; went = mine.to; act({ t: 'go', x: Math.round(mine.to) }); }
    }
    // Desenha os personagens, ou os nomes, no lugar deles na janela.
    function cast(g, what) {
      if (!S.room) return;
      const { people, scale, size } = S.room;
      g.save(); g.translate(S.L, scene.crowd.feet()); g.scale(scale, scale); people[what](g, floor, scale, size); g.restore();
    }
    Object.assign(S, { cast, act: (op) => { if (S.room) act(op); }, me: () => (S.room ? me() : null), toX, toY, fromX, fromY, clock, hold, aim, walk, tip });
    // O mundo de todos nesta janela, para o mouse dos outros (shared/here.js). Com um alvo: só no fundo da sala.
    function ground(target, y) {
      if (!S.room || own) return null;
      return target && !holding && !(free(target) && scene.crowd.near(y)) ? null : scene.crowd.box();
    }

    // ---------- o mouse, só no fundo da sala ----------
    const cursor = (name) => { if (name) root.dataset.fx = name; else delete root.dataset.fx; };
    function onMove(e) {
      if (e.pointerType === 'touch') return;
      const m = S.mouse, t = performance.now() / 1000, dt = clamp(t - (m.time || t), 0.004, 0.1), x = e.clientX, y = e.clientY;
      if (m.x > -900) { m.vx = m.vx * 0.5 + ((x - m.x) / dt) * 0.5; m.vy = m.vy * 0.5 + ((y - m.y) / dt) * 0.5; }
      m.time = t; m.at = S.t; m.x = x; m.y = y; m.free = holding || free(e.target);
      if (holding) { scene?.move?.(x, y); return; }
      walk(x);
      cursor(m.free ? scene?.over?.(x, y) : null);
    }
    function onDown(e) {
      if (e.button !== 0 || !free(e.target) || !scene?.down) return;
      Object.assign(S.mouse, { x: e.clientX, y: e.clientY, free: true, at: S.t });
      if (!scene.down(e.clientX, e.clientY)) return;
      holding = S.mouse.down = true; root.classList.add('fx-holding');
    }
    // Brincando com a cena, o mouse não seleciona texto nem mexe na sala.
    const onMouse = (e) => { if (holding) e.preventDefault(); };
    function onUp(e) {
      if (!holding) return;
      holding = S.mouse.down = false; root.classList.remove('fx-holding');
      scene?.up?.(e?.clientX ?? S.mouse.x, e?.clientY ?? S.mouse.y);
    }
    const events = [[window, 'resize', size], [document, 'pointermove', onMove], [document, 'pointerdown', onDown], [document, 'mousedown', onMouse], [document, 'selectstart', onMouse], [window, 'pointerup', onUp], [window, 'pointercancel', onUp], [window, 'blur', onUp]];

    function start(next) {
      if (id === next) return;
      stop();
      id = next;
      canvas = document.createElement('canvas'); canvas.className = 'festive-fx'; canvas.setAttribute('aria-hidden', 'true');
      document.body.append(canvas);
      g = canvas.getContext('2d');
      S.t = 0; lookAt = 0; cheerAt = -9;
      size();
      for (const [on, type, fn] of events) on.addEventListener(type, fn, { passive: type.startsWith('pointer') || type === 'resize' });
      load(next).then(() => { if (id !== next || scene) return; scene = scenes[next](S); last = performance.now(); raf = requestAnimationFrame(frame); }).catch(() => {});
    }
    function stop() {
      cancelAnimationFrame(raf);
      if (!canvas) return;
      for (const [on, type, fn] of events) on.removeEventListener(type, fn);
      cursor(null); root.classList.remove('fx-holding');
      if (joined && !own && link.id()) link.join(null);
      part(); meetAt = 0;
      canvas.remove(); canvas = null; g = null; scene = null; id = null; holding = false;
    }
    // Algo aconteceu na sala (mensagem, alguém entrou, alguém ao vivo): a cena comemora.
    function cheer(kind, name, key) { if (!scene?.cheer) return; if (name) S.room?.people.cheer(name); if (S.t - cheerAt < 0.5) return; cheerAt = S.t; scene.cheer(kind, name, key ?? name); }
    // Adiantar à mão, nos testes: o relógio de todos vai junto.
    const ahead = (dt) => { if (S.room?.born !== undefined) S.room.born -= dt; step(dt); };
    return { start, stop, cheer, step: ahead, draw, ground, turn: () => turn, count: (value) => { S.count = value; }, state: () => ({ id, ready: Boolean(scene), W: S.W, H: S.H, L: S.L, R: S.R, B: S.B, calm: S.calm, shared: Boolean(S.room && !own), people: S.room?.people.state() || [], ...scene?.state?.() }) };
  }
  window.WssFestiveStage = Object.freeze({ create });
})();

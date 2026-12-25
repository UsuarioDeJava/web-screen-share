// O palco das datas festivas (js/festive.js): um canvas atrás da sala, o relógio, o mouse no fundo da
// sala e o que as cenas têm em comum. Cada data tem a cena dela em js/festive/<data>.js, carregada só
// no dia (o Natal tem o motor próprio: js/snow.js).
//   WssFestiveScenes.define(id, (S) => cena) com cena:
//     { step(dt), draw(g), resize?(), over?(x, y) -> cursor, down?(x, y) -> pegou?, move?(x, y), up?(x, y), cheer?(tipo), state?() }
//   S: W, H (a janela), L e R (o fundo visível, de lado a lado), K (escala dos personagens), Z (a do
//     cenário, menor com o chat no meio), calm (o chat está no meio), t (segundos), mouse, tops (o topo dos
//     quadros e das coisas do chat: x0, x1, y), count ({ left, year }: a contagem do Ano Novo) e os ajudantes.
//   WssFestiveStage.create({ place, surfaces, middle, free }) -> { start(id), stop(), cheer(tipo), count(v), step(s), state() }
(function () {
  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, k) => a + (b - a) * k;
  const ease = (k) => k * k * (3 - 2 * k);

  const scenes = {}, loading = new Map();
  window.WssFestiveScenes = Object.freeze({ define(id, make) { scenes[id] = make; } });
  function load(id) {
    if (scenes[id]) return Promise.resolve();
    if (!loading.has(id)) loading.set(id, new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.src = new URL(`js/festive/${id}.js`, document.baseURI).href;
      node.addEventListener('load', resolve); node.addEventListener('error', () => { loading.delete(id); node.remove(); reject(new Error(id)); });
      document.head.append(node);
    }));
    return loading.get(id);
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

  function create({ place, surfaces, middle, free }) {
    let canvas = null, g = null, raf = 0, last = 0, scene = null, id = null, holding = false, lookAt = 0, cheerAt = -9;
    const S = { W: 0, H: 0, L: 0, R: 0, K: 1, Z: 1, t: 0, calm: false, tops: [], count: null, mouse: { x: -999, y: -999, vx: 0, vy: 0, free: false, down: false, at: -9 },
      TAU, rand, pick, clamp, lerp, ease, dot, line, shape, heart, glow, layer };
    const root = document.documentElement;
    function look(first) {
      const { left, right } = place(), k = first ? 1 : 0.35;
      S.L = lerp(S.L, left, k); S.R = lerp(S.R, right, k);
      if (first || Math.abs(S.R - right) < 1) { S.L = left; S.R = right; }
      const calm = middle();
      if (calm !== S.calm || first) { S.calm = calm; S.Z = S.K * (calm ? 0.72 : 1); canvas.style.opacity = calm ? '0.82' : ''; if (!first) scene?.resize?.(); }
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
      scene?.step(dt);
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

    // ---------- o mouse, só no fundo da sala ----------
    const cursor = (name) => { if (name) root.dataset.fx = name; else delete root.dataset.fx; };
    function onMove(e) {
      if (e.pointerType === 'touch') return;
      const m = S.mouse, t = performance.now() / 1000, dt = clamp(t - (m.time || t), 0.004, 0.1), x = e.clientX, y = e.clientY;
      if (m.x > -900) { m.vx = m.vx * 0.5 + ((x - m.x) / dt) * 0.5; m.vy = m.vy * 0.5 + ((y - m.y) / dt) * 0.5; }
      m.time = t; m.at = S.t; m.x = x; m.y = y; m.free = holding || free(e.target);
      if (holding) { scene?.move?.(x, y); return; }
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
      canvas.remove(); canvas = null; g = null; scene = null; id = null; holding = false;
    }
    // Algo aconteceu na sala (mensagem, alguém entrou, alguém ao vivo): a cena comemora.
    function cheer(kind) { if (!scene?.cheer || S.t - cheerAt < 0.5) return; cheerAt = S.t; scene.cheer(kind); }
    return { start, stop, cheer, step, draw, count: (value) => { S.count = value; }, state: () => ({ id, ready: Boolean(scene), W: S.W, H: S.H, L: S.L, R: S.R, calm: S.calm, ...scene?.state?.() }) };
  }
  window.WssFestiveStage = Object.freeze({ create });
})();

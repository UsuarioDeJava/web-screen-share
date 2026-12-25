// Datas festivas na sala (desktop/shared/festive.js): a hora certa pelo servidor (acertada
// pela hora pública, no horário de Brasília), a moldura da data na primeira abertura da
// temporada, o efeito na tela (neve no Natal, confete no Carnaval...) e, no dia 31, a
// contagem para o Ano Novo, com fogos à meia-noite.
(function () {
  const F = window.WssFestive;
  if (!F) return;
  const KEY = 'wss-festive', EARLY = 'wss-festive-early';
  const EARLY_LEFT = 10000; // Ano Novo antes da hora: a contagem começa daqui
  let offset = 0;
  let chosen = () => ''; // a data ligada antes da hora (o id), se houver

  async function sync() {
    try {
      const t0 = Date.now();
      const res = await fetch('/api/time', { cache: 'no-store' });
      const t1 = Date.now();
      if (!res.ok) return;
      const body = await res.json();
      if (Number.isFinite(body.now) && t1 - t0 < 5000) offset = body.now + (t1 - t0) / 2 - t1;
    } catch {}
  }
  const now = () => Date.now() + offset;
  const read = (key = KEY) => { try { return JSON.parse(localStorage.getItem(key)) || null; } catch { return null; } };
  const write = (value) => { try { if (value) localStorage.setItem(KEY, JSON.stringify(value)); } catch {} };
  const current = () => F.early(chosen()) || F.active(now());

  // A moldura agora: a da data (uma vez por temporada) ou a de antes, depois da data.
  function frameFor(frame) {
    let next = frame;
    const early = F.decideEarly(frame, read(EARLY), chosen());
    if (early) {
      try { if (early.saved) localStorage.setItem(EARLY, JSON.stringify(early.saved)); else localStorage.removeItem(EARLY); } catch {}
      next = early.frame;
    }
    const change = F.early(chosen()) ? null : F.decide(next, read(), now());
    if (change) { write(change.saved); next = change.frame; }
    return next === frame ? null : next;
  }
  const activeFrame = () => current()?.frame || null;

  // ---------- efeito na tela ----------
  const rand = (a, b = 0) => b + Math.random() * (a - b);
  const COLORS = {
    confetti: ['#ff4d6d', '#ffd166', '#06d6a0', '#4cc9f0', '#9b5de5', '#ff8fd0'],
    eggs: ['#a8e6cf', '#ffd6a5', '#bdb2ff', '#ffb6cb', '#fff6a5'],
    flags: ['#e63946', '#ffb703', '#2a9d8f', '#219ebc', '#f72585', '#8ac926'],
    sparkles: ['#ffe27a', '#fff4c0', '#ff8fd0', '#9ad8ff'],
    fireworks: ['#ffe27a', '#ff5fa2', '#7cf0c5', '#8ea2ff', '#ff9e5e', '#ffffff'],
  };
  const COUNT = { snow: 60, sparkles: 26, confetti: 38, eggs: 14, hearts: 18, flags: 24, bats: 5 };

  function particle(kind, w, h, fresh) {
    const top = fresh ? -20 : rand(h);
    switch (kind) {
      case 'snow': return { x: rand(w), y: top, r: rand(3.8, 1.5), vy: rand(46, 18), vx: rand(8, -8), phase: rand(6.3), a: rand(0.85, 0.45) };
      case 'sparkles': return { x: rand(w), y: top, r: rand(5, 2), vy: rand(16, 6), vx: 0, phase: rand(6.3), color: COLORS.sparkles[Math.floor(rand(4))], a: 1 };
      case 'confetti': return { x: rand(w), y: top, r: rand(5, 3), vy: rand(70, 34), vx: rand(16, -16), phase: rand(6.3), spin: rand(5, -5), color: COLORS.confetti[Math.floor(rand(6))], a: 0.9 };
      case 'eggs': return { x: rand(w), y: top, r: rand(7, 4.5), vy: rand(30, 16), vx: rand(6, -6), phase: rand(6.3), spin: rand(1.2, -1.2), color: COLORS.eggs[Math.floor(rand(5))], a: 0.85 };
      case 'flags': return { x: rand(w), y: top, r: rand(7, 4.5), vy: rand(44, 22), vx: rand(10, -10), phase: rand(6.3), spin: rand(2.5, -2.5), color: COLORS.flags[Math.floor(rand(6))], a: 0.9 };
      case 'hearts': return { x: rand(w), y: fresh ? h + 20 : rand(h), r: rand(8, 4), vy: -rand(40, 18), vx: rand(6, -6), phase: rand(6.3), color: Math.random() < 0.5 ? '#ff4d6d' : '#ff8fab', a: 0.8 };
      case 'bats': { const left = Math.random() < 0.5; return { x: fresh ? (left ? -40 : w + 40) : rand(w), y: rand(h * 0.6, 20), r: rand(13, 8), vy: 0, vx: (left ? 1 : -1) * rand(90, 50), phase: rand(6.3), a: 0.85 }; }
      default: return null;
    }
  }

  function heart(g, r) {
    g.beginPath();
    g.moveTo(0, r * 0.9);
    g.bezierCurveTo(-r * 1.6, -r * 0.2, -r * 1.2, -r * 1.5, 0, -r * 0.6);
    g.bezierCurveTo(r * 1.2, -r * 1.5, r * 1.6, -r * 0.2, 0, r * 0.9);
    g.fill();
  }

  function drawParticle(g, kind, p, t) {
    g.save();
    g.globalAlpha = p.a;
    g.translate(p.x, p.y);
    switch (kind) {
      case 'snow':
        g.fillStyle = '#fff';
        g.beginPath(); g.arc(0, 0, p.r, 0, 6.283); g.fill();
        break;
      case 'sparkles': {
        const s = p.r * (0.6 + 0.4 * Math.sin(t * 3 + p.phase));
        g.globalAlpha = 0.5 + 0.5 * Math.abs(Math.sin(t * 2 + p.phase));
        g.fillStyle = p.color;
        g.beginPath(); g.moveTo(0, -s * 2); g.quadraticCurveTo(0, 0, s * 2, 0); g.quadraticCurveTo(0, 0, 0, s * 2); g.quadraticCurveTo(0, 0, -s * 2, 0); g.quadraticCurveTo(0, 0, 0, -s * 2); g.fill();
        break;
      }
      case 'confetti':
        g.rotate(p.phase + t * p.spin);
        g.scale(1, Math.abs(Math.sin(t * 4 + p.phase)) * 0.8 + 0.2);
        g.fillStyle = p.color;
        g.fillRect(-p.r, -p.r / 2, p.r * 2, p.r);
        break;
      case 'eggs':
        g.rotate(p.phase + t * p.spin);
        g.fillStyle = p.color;
        g.beginPath(); g.ellipse(0, 0, p.r * 0.78, p.r, 0, 0, 6.283); g.fill();
        g.strokeStyle = '#ffffffaa'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(-p.r * 0.7, 0); g.lineTo(-p.r * 0.35, -p.r * 0.25); g.lineTo(0, 0); g.lineTo(p.r * 0.35, -p.r * 0.25); g.lineTo(p.r * 0.7, 0); g.stroke();
        break;
      case 'flags':
        g.rotate(Math.sin(t * p.spin + p.phase) * 0.6);
        g.fillStyle = p.color;
        g.beginPath(); g.moveTo(-p.r, -p.r * 0.7); g.lineTo(p.r, -p.r * 0.7); g.lineTo(0, p.r * 1.1); g.closePath(); g.fill();
        break;
      case 'hearts':
        g.fillStyle = p.color;
        heart(g, p.r);
        break;
      case 'bats': {
        const flap = Math.sin(t * 16 + p.phase);
        g.scale(p.vx < 0 ? -1 : 1, 1);
        g.fillStyle = '#8a68c9'; // claro o bastante para aparecer no fundo escuro
        g.beginPath();
        g.moveTo(0, 0);
        g.quadraticCurveTo(p.r * 0.6, -p.r * (0.2 + flap * 0.7), p.r * 1.5, -p.r * 0.2 * flap);
        g.quadraticCurveTo(p.r * 0.9, p.r * 0.1, p.r * 0.5, p.r * 0.35);
        g.lineTo(0, p.r * 0.2);
        g.lineTo(-p.r * 0.5, p.r * 0.35);
        g.quadraticCurveTo(-p.r * 0.9, p.r * 0.1, -p.r * 1.5, -p.r * 0.2 * flap);
        g.quadraticCurveTo(-p.r * 0.6, -p.r * (0.2 + flap * 0.7), 0, 0);
        g.fill();
        break;
      }
      default:
    }
    g.restore();
  }

  function createEffects() {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    let canvas = null, g = null, kind = null, parts = [], sparks = [], raf = 0, last = 0, fireworksUntil = 0, nextBurst = 0;
    let w = 0, h = 0;
    function size() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function ensure() {
      if (canvas) return;
      canvas = document.createElement('canvas');
      canvas.className = 'festive-fx';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.append(canvas);
      g = canvas.getContext('2d');
      size();
      window.addEventListener('resize', size);
    }
    function burst() {
      const x = rand(w * 0.85, w * 0.15), y = rand(h * 0.45, h * 0.12);
      const color = COLORS.fireworks[Math.floor(rand(COLORS.fireworks.length))];
      for (let i = 0; i < 46; i++) {
        const angle = (i / 46) * 6.283 + rand(0.1);
        const speed = rand(190, 90);
        sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: rand(1.6, 1.0), age: 0, color });
      }
    }
    function frame(ts) {
      raf = requestAnimationFrame(frame);
      if (document.hidden) { last = ts; return; }
      const dt = Math.min(0.05, (ts - last) / 1000 || 0);
      if (dt < 1 / 40) return; // ~30 quadros por segundo bastam
      last = ts;
      const t = ts / 1000;
      g.clearRect(0, 0, w, h);
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        p.y += p.vy * dt;
        p.x += (p.vx + (kind === 'snow' || kind === 'hearts' ? Math.sin(t + p.phase) * 12 : 0)) * dt;
        if (kind === 'bats') p.y += Math.sin(t * 2 + p.phase) * 18 * dt;
        const out = p.y > h + 30 || p.y < -40 || p.x < -60 || p.x > w + 60;
        if (out) { parts[i] = particle(kind, w, h, true); continue; }
        drawParticle(g, kind, p, t);
      }
      if (Date.now() < fireworksUntil && ts > nextBurst) { burst(); nextBurst = ts + rand(900, 350); }
      sparks = sparks.filter((s) => (s.age += dt) < s.life);
      for (const s of sparks) {
        s.vy += 120 * dt; s.vx *= 0.985; s.vy *= 0.985;
        s.x += s.vx * dt; s.y += s.vy * dt;
        g.globalAlpha = Math.max(0, 1 - s.age / s.life);
        g.fillStyle = s.color;
        g.beginPath(); g.arc(s.x, s.y, 2.2, 0, 6.283); g.fill();
      }
      g.globalAlpha = 1;
      if (!kind && !sparks.length && Date.now() >= fireworksUntil) stop();
    }
    function run() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(frame); } }
    function stop() {
      cancelAnimationFrame(raf); raf = 0;
      if (canvas) { canvas.remove(); window.removeEventListener('resize', size); canvas = null; g = null; }
    }
    return {
      set(next) {
        if (reduce && reduce.matches) next = null;
        if (next === kind) return;
        kind = next;
        if (!kind) { parts = []; if (!sparks.length && Date.now() >= fireworksUntil) stop(); return; }
        ensure();
        parts = Array.from({ length: COUNT[kind] || 0 }, () => particle(kind, w, h, false));
        run();
      },
      fireworks(ms) {
        if (reduce && reduce.matches) return;
        ensure();
        fireworksUntil = Date.now() + ms;
        run();
      },
      calm() { fireworksUntil = 0; },
      stop,
    };
  }

  // ---------- contagem para o Ano Novo ----------
  function clock(ms) {
    const s = Math.ceil(ms / 1000);
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    const two = (n) => String(n).padStart(2, '0');
    return hh > 0 ? `${hh}:${two(mm)}:${two(ss)}` : `${mm}:${two(ss)}`;
  }

  let started = false;
  let snowNow = null;
  let recheck = () => {};
  // on: os efeitos estão ligados (Configurações › Aparência)? O modo econômico também os desliga.
  function start({ check, on = () => true }) {
    if (started) return;
    started = true;
    const effects = createEffects();
    // A neve tem o motor dela (js/snow.js): acumula nos quadros e no chão e reage ao mouse.
    const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    const app = document.getElementById('app'), grid = document.getElementById('grid');
    const list = document.getElementById('chat-list'), field = document.getElementById('chat-field');
    // Com o chat no meio da sala, o que tem nele também segura neve: as fotos, as imagens, os cartões
    // e o campo de digitar. A lista do que está perto da vista se refaz algumas vezes por segundo.
    const middle = () => app.classList.contains('chat-stage') && Boolean(list.offsetParent);
    let near = [], nearAt = 0;
    const THINGS = '.chat-meta .avatar, .chat-mosaic, .chat-msg > .chat-image, .chat-file, .chat-share';
    function chatThings() {
      const area = list.getBoundingClientRect(), t = performance.now();
      if (t - nearAt > 200) {
        nearAt = t;
        near = [...list.querySelectorAll(THINGS)].filter((node) => { const r = node.getBoundingClientRect(); return r.bottom > area.top - 500 && r.top < area.bottom + 500; });
      }
      const out = [];
      for (const node of near) {
        const r = node.getBoundingClientRect();
        if (!r.width || r.top < area.top + 2 || r.top > area.bottom - 4) continue;
        const round = node.classList.contains('avatar'), edge = round ? 1 : 5;
        out.push({ key: node, x0: r.left + edge, x1: r.right - edge, y: r.top + 1, aim: round ? 3 : 10, round });
      }
      const r = field.getBoundingClientRect();
      if (r.width) out.push({ key: field, x0: r.left + 6, x1: r.right - 6, y: r.top + 1, aim: 20, solid: true });
      return out;
    }
    const snow = snowNow = window.WssSnow && !still?.matches ? window.WssSnow.create({
      surfaces() {
        const area = grid.getBoundingClientRect();
        const tiles = [...grid.querySelectorAll('.tile:not([hidden])')].map((tile) => ({ tile, r: tile.getBoundingClientRect() }))
          .filter(({ r }) => r.width && r.top > area.top - 2 && r.top < window.innerHeight)
          .map(({ tile, r }) => ({ key: tile, x0: r.left + 5, x1: r.right - 5, y: r.top + 1 }));
        return middle() ? [...tiles, ...chatThings()] : tiles;
      },
      floorAim: () => (middle() ? 20 : 38),
      floorMax: () => (middle() ? 17 : 32),
      // Com o chat do lado, a árvore fica antes dele.
      corner() {
        const right = document.querySelector('.main').getBoundingClientRect().right, r = document.getElementById('chat').getBoundingClientRect();
        return !middle() && r.width && r.height > window.innerHeight / 2 ? Math.min(right, r.left) : right;
      },
      free: (node) => Boolean(node?.matches?.('html, body, .app, .main, .content, .stage, .grid, .grid-inner, .empty, .chat-stage :is(.chat, .chat-list, .chat-empty, .chat-msg, .chat-meta, .chat-form, .chat-typing)')),
    }) : null;
    const effectsOn = () => on() && !document.documentElement.hasAttribute('data-wss-economy');
    let timer = null;
    let pill = null;
    let effectNow; // o efeito na tela: o da data, ou nenhum
    let festivalKey = null;
    let earlyAt = 0; // quando a data de antes da hora foi ligada
    let lastLeft = null;
    function showPill(text, done) {
      if (!pill) {
        const host = document.querySelector('.topbar-title');
        if (!host) return;
        pill = document.createElement('span');
        pill.className = 'festive-count';
        pill.setAttribute('role', 'timer');
        (document.getElementById('live-count') || host.lastChild).after(pill);
      }
      pill.textContent = text;
      pill.classList.toggle('is-done', Boolean(done));
    }
    function hidePill() { if (pill) { pill.remove(); pill = null; } }
    function tick() {
      const t = now();
      const festival = current();
      if ((festival && festival.key) !== festivalKey) {
        festivalKey = festival && festival.key;
        earlyAt = t; lastLeft = null;
        check();
      }
      const wanted = effectsOn() ? festival?.effect || null : null;
      if (wanted !== effectNow) {
        effectNow = wanted;
        effects.calm();
        const snowing = wanted === 'snow' && snow;
        if (snowing) snow.start(); else snow?.stop();
        document.documentElement.classList.toggle('is-snowing', Boolean(snowing));
        effects.set(snowing ? null : wanted);
      }
      const ny = !festival?.early ? F.newYear(t)
        : festival.id === 'ano-novo' ? F.newYear(t) || { year: F.parts(t).y + 1, left: Math.max(0, earlyAt + EARLY_LEFT - t) } : null;
      if (ny && ny.left > 0) showPill(__('{year} em {time}', { year: ny.year, time: clock(ny.left) }), false);
      else if (ny) showPill(__('Feliz {year}!', { year: ny.year }), true);
      else hidePill();
      if (ny && ny.left === 0 && lastLeft !== null && lastLeft > 0 && effectsOn()) effects.fireworks(90000);
      if (ny && lastLeft === null) {
        const p = F.parts(t);
        if (p.m === 1 && p.d === 1 && p.h === 0 && p.min < 10 && effectsOn()) effects.fireworks(60000);
      }
      lastLeft = ny ? ny.left : null;
      clearTimeout(timer);
      timer = setTimeout(tick, ny && ny.left > 0 ? Math.min(ny.left, 1000 - (t % 1000)) + 5 : 30000);
    }
    tick();
    recheck = tick;
    new MutationObserver(tick).observe(document.documentElement, { attributes: true, attributeFilter: ['data-wss-economy'] });
    setInterval(check, 60000);
    setInterval(sync, 10 * 60000);
  }

  sync();
  window.WssFestiveRoom = { now, sync, frameFor, activeFrame, start, refresh: () => recheck(), choose: (fn) => { chosen = fn; }, snow: () => snowNow };
})();

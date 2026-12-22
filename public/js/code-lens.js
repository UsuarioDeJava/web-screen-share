// Ler códigos numa transmissão (como o Google Lens): o quadro congela e uma luz passa por ele
// inteiro. A moldura da imagem solta um quadradinho para cada código, que voa até ele e trava
// quando a luz passa por cima: o código acende, solta uma onda, e o cartão dele aparece com os
// botões (abrir o link, copiar, salvar o contato...). O que cada um é sai do code-actions.js;
// quem lê é o code-worker.js, só carregado no primeiro uso. A leitura costuma acabar antes da
// luz: os códigos esperam a vez deles.
//   const lens = WssCodeLens.create({ frame(s) -> Promise<canvas>, toast(texto), copy(texto) -> Promise<bool>, onOpen(s), onClose(s) })
//   lens.toggle(s), lens.close(), lens.warm() (carrega o leitor), lens.current   s: { media: elemento do vídeo, video }
(function () {
  const PATHS = {
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    wifi: '<path d="M5 12.6a10 10 0 0 1 14 0M8.5 16.1a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 20 0M12 20h.01"/>',
    pix: '<path d="M12 2.5 21.5 12 12 21.5 2.5 12z"/><path d="m7.5 12 3-3a2 2 0 0 1 3 0l3 3-3 3a2 2 0 0 1-3 0z"/>',
    email: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    contact: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    event: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    place: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="m21 2-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/>',
    product: '<path d="M3 5v14M7 5v14M11 5v14M15 5v14M18 5v14M21 5v14"/>',
    text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
    open: '<path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    save: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name] || PATHS.text}</svg>`;
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
  const TRY_FOR = 2600; // sem achar nada, tenta os quadros seguintes por este tempo (ms)
  const INTRO = 200, INTRO_MAX = 480; // a moldura entra; a luz espera a primeira leitura até aqui (ms)
  const SWEEP = 1050; // a luz de uma ponta à outra (ms)
  const FLY = 360; // o voo do quadradinho até o código (ms)
  const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-wss-economy');
  const touch = () => window.matchMedia?.('(hover: none)').matches;

  // Um contorno um pouco maior que o código, com os cantos arredondados.
  function outline(corners, pad) {
    const cx = corners.reduce((a, c) => a + c[0], 0) / 4, cy = corners.reduce((a, c) => a + c[1], 0) / 4;
    const pts = corners.map(([x, y]) => { const d = Math.hypot(x - cx, y - cy) || 1; return [x + ((x - cx) / d) * pad, y + ((y - cy) / d) * pad]; });
    const towards = (a, b, r) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; const k = Math.min(r, d / 2) / d; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; };
    const n = (v) => v.toFixed(1);
    return `${pts.map((p, i) => { const from = towards(p, pts[(i + 3) % 4], 10), to = towards(p, pts[(i + 1) % 4], 10); return `${i ? 'L' : 'M'}${n(from[0])} ${n(from[1])}Q${n(p[0])} ${n(p[1])} ${n(to[0])} ${n(to[1])}`; }).join('')}Z`;
  }
  // Os quatro cantos de um quadradinho; reach: quanto de cada lado eles cobrem (0,5 fecha o contorno).
  function brackets(corners, pad, reach, most = Infinity) {
    const cx = corners.reduce((a, c) => a + c[0], 0) / 4, cy = corners.reduce((a, c) => a + c[1], 0) / 4;
    const pts = corners.map(([x, y]) => { const d = Math.hypot(x - cx, y - cy) || 1; return [x + ((x - cx) / d) * pad, y + ((y - cy) / d) * pad]; });
    const n = (v) => v.toFixed(1);
    return pts.map((p, i) => {
      const arm = (q) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return (r) => [p[0] + ((q[0] - p[0]) / d) * r, p[1] + ((q[1] - p[1]) / d) * r, d]; };
      const a = arm(pts[(i + 3) % 4]), b = arm(pts[(i + 1) % 4]);
      const la = Math.min(a(0)[2] * reach, most), lb = Math.min(b(0)[2] * reach, most), r = Math.min(10, la, lb);
      const [s, c1, c2, e] = [a(la), a(r), b(r), b(lb)];
      return `M${n(s[0])} ${n(s[1])}L${n(c1[0])} ${n(c1[1])}Q${n(p[0])} ${n(p[1])} ${n(c2[0])} ${n(c2[1])}L${n(e[0])} ${n(e[1])}`;
    }).join('');
  }
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2);
  const boxOf = (corners) => { const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]); const l = Math.min(...xs), t = Math.min(...ys); return { l, t, r: Math.max(...xs), b: Math.max(...ys), w: Math.max(...xs) - l, h: Math.max(...ys) - t }; };

  function create({ frame, toast = () => {}, copy = async () => false, onOpen = () => {}, onClose = () => {} }) {
    let worker = null, reads = 0;
    let now = null; // { s, root, codes: [], ... }

    function reader() {
      if (worker) return worker;
      worker = new Worker('js/code-worker.js');
      worker.onmessage = ({ data }) => { if (now && now.reading === data.id) onRead(data); };
      worker.onerror = () => { worker?.terminate(); worker = null; if (now) fail(); };
      return worker;
    }
    function fail() { close(); toast(__('Não foi possível ler os códigos. Tente de novo.')); }

    async function shoot(state) {
      const canvas = await frame(state.s).catch(() => null);
      if (now !== state) return;
      if (!canvas || !canvas.width) { fail(); return; }
      state.canvas.width = canvas.width; state.canvas.height = canvas.height;
      state.canvas.getContext('2d').drawImage(canvas, 0, 0);
      state.shot = true;
      layout();
      let bitmap;
      try { bitmap = await createImageBitmap(canvas); } catch { fail(); return; }
      if (now !== state) { bitmap.close(); return; }
      state.reading = ++reads;
      try { reader().postMessage({ id: state.reading, frame: bitmap }, [bitmap]); } catch { fail(); }
    }
    function onRead({ codes = [], done, error }) {
      const state = now;
      if (error) { fail(); return; }
      let fresh = false;
      for (const code of codes) {
        if (!window.WssCodeActions.trusted(code)) continue;
        const box = boxOf(code.corners);
        // A mesma leitura nas duas passadas (ou o mesmo código em dois formatos).
        if (state.codes.some((c) => { const b = c.box; return Math.abs((b.l + b.r) - (box.l + box.r)) / 2 < Math.max(b.w, box.w) / 2 && Math.abs((b.t + b.b) - (box.t + box.b)) / 2 < Math.max(b.h, box.h, 12) / 2; })) continue;
        const info = window.WssCodeActions.parse(code.text, code.format);
        if (!info) continue;
        state.codes.push({ ...code, box, info });
        fresh = true;
      }
      state.firstRead ??= performance.now() - state.since;
      if (fresh) prepare();
      if (!done) return;
      state.finished = true;
      if (state.codes.length) { state.live.textContent = __n(state.codes.length, '{n} código encontrado.', '{n} códigos encontrados.'); return; }
      if (performance.now() - state.since < TRY_FOR) { setTimeout(() => { if (now === state) { state.finished = false; shoot(state); } }, 180); return; }
      state.none = true; // a luz termina de passar e o quadro volta (tick)
    }

    // ---------- na tela ----------
    function run(action, button) {
      if (action.type === 'copy') {
        copy(action.text).then((ok) => { if (ok) { window.WssMotion?.confirm(button.querySelector('.cl-do') || button); toast(__('Copiado.')); } else toast(__('Não foi possível copiar.')); });
        return;
      }
      if (action.type === 'open') {
        if (/^https?:/i.test(action.href)) window.open(action.href, '_blank', 'noopener,noreferrer');
        else { const a = el('a'); a.href = action.href; a.click(); }
        return;
      }
      const a = el('a');
      a.href = URL.createObjectURL(new Blob([action.text], { type: action.mime }));
      a.download = action.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    }
    function card(code) {
      const { info } = code;
      const node = el('div', 'cl-card');
      const main = el('button', 'cl-main');
      main.type = 'button';
      const sign = el('span', 'cl-icon'); sign.innerHTML = svg(info.kind);
      const words = el('span', 'cl-words');
      words.append(el('b', 'cl-title', info.title));
      if (info.detail) words.append(el('span', 'cl-detail', info.detail));
      const act = el('span', 'cl-do'); act.innerHTML = svg(info.primary.type);
      act.append(el('span', null, info.primary.label));
      main.append(sign, words, act);
      main.setAttribute('aria-label', [info.title, info.detail, info.primary.label].filter(Boolean).join('. '));
      main.addEventListener('click', () => run(info.primary, main));
      node.append(main);
      for (const action of info.extra) {
        if (action.touch && !touch()) continue; // ligar e mandar mensagem: só no celular
        const b = el('button', 'icon-btn cl-extra');
        b.type = 'button';
        b.innerHTML = svg(action.type === 'open' && action.touch ? 'phone' : action.type);
        b.dataset.tip = action.label;
        b.setAttribute('aria-label', action.label);
        b.addEventListener('click', () => run(action, b));
        node.append(b);
      }
      // Cresce com o mouse em cima (is-compact): perto da borda, cresce para o outro lado.
      const hot = (on) => () => {
        code.mark.classList.toggle('is-hot', on); node.classList.toggle('is-hot', on);
        const over = on ? node.offsetLeft + node.offsetWidth - (node.parentNode.clientWidth - 8) : 0;
        node.style.translate = over > 0 ? `${-over}px` : '';
      };
      for (const n of [node, code.mark]) { n.addEventListener('pointerenter', hot(true)); n.addEventListener('pointerleave', hot(false)); }
      node.addEventListener('focusin', hot(true)); node.addEventListener('focusout', hot(false));
      code.mark.addEventListener('click', () => run(info.primary, main));
      return node;
    }
    // Os cartões nascem escondidos, para cada um já ter o seu lugar; aparecem quando a luz passa.
    function prepare() {
      const state = now;
      for (const code of state.codes) {
        if (code.node) continue;
        code.mark = document.createElementNS(NS, 'path');
        code.mark.setAttribute('class', 'cl-mark');
        state.marks.append(code.mark);
        code.node = card(code);
        state.root.append(code.node);
      }
      layout();
    }
    // A luz chegou no código: ele acende e o cartão sai dele.
    function lock(code) {
      const state = now;
      code.locked = true;
      state.root.classList.add('has-codes');
      code.mark.classList.add('is-in');
      code.node.classList.add('is-in');
      layout();
      if (state.keyboard && !state.focused) { state.focused = true; code.node.querySelector('.cl-main').focus({ preventScroll: true }); }
      if (state.still) return;
      const { view: v, pad } = code;
      const fx = el('div', 'cl-hit');
      Object.assign(fx.style, { left: `${v.l - pad}px`, top: `${v.t - pad}px`, width: `${v.w + pad * 2}px`, height: `${v.h + pad * 2}px` });
      // Por dentro, uma luz que segue a varredura, cortada no formato do código.
      const glint = el('i', `cl-glint${state.up ? ' is-up' : ''}`);
      glint.style.clipPath = `polygon(${code.at.map(([x, y]) => `${(x - v.l + pad).toFixed(1)}px ${(y - v.t + pad).toFixed(1)}px`).join(',')})`;
      fx.append(glint, el('i', 'cl-flare'));
      // Quadradinhos do tamanho dos do código saltam da borda dele.
      const size = Math.max(4, Math.min(9, v.w / 24));
      for (let i = 0; i < 18; i += 1) {
        const bit = el('i', 'cl-bit');
        const side = i % 4, along = Math.random(), far = 18 + Math.random() * Math.min(54, 18 + v.w * 0.16), drift = (Math.random() - 0.5) * 30;
        const [x, y, dx, dy] = [[along, 0, drift, -far], [1, along, far, drift], [along, 1, drift, far], [0, along, -far, drift]][side];
        bit.style.cssText = `left:${(x * 100).toFixed(1)}%;top:${(y * 100).toFixed(1)}%;width:${size}px;height:${size}px;--x:${dx.toFixed(1)}px;--y:${dy.toFixed(1)}px;animation-delay:${Math.round(Math.random() * 90)}ms`;
        fx.append(bit);
      }
      state.root.insertBefore(fx, state.root.querySelector('.cl-card'));
      setTimeout(() => fx.remove(), 1100);
      for (const wave of [0, 1]) {
        const ring = document.createElementNS(NS, 'path');
        ring.setAttribute('class', 'cl-ring');
        ring.setAttribute('d', outline(code.at, pad));
        ring.style.animationDelay = `${wave * 110}ms`;
        ring.addEventListener('animationend', () => ring.remove());
        state.marks.append(ring);
      }
    }

    // A varredura, quadro a quadro. A luz vai e volta com a mesma curva; dá para saber quando
    // ela cruza cada código, e o quadradinho sai antes para chegar junto.
    function tick() {
      const state = now;
      if (!state) return;
      state.frame = requestAnimationFrame(tick);
      if (!state.shot) return;
      const t = performance.now() - state.since;
      if (state.still) {
        for (const c of state.codes) if (!c.locked) lock(c);
        if (state.codes.length && state.finished) finish(state);
        else if (state.none) nothing();
        return;
      }
      if (state.start == null) {
        if (t < INTRO || (state.firstRead == null && t < INTRO_MAX)) return;
        state.start = t;
        state.root.classList.add('is-scanning');
      }
      const run = (t - state.start) / SWEEP, lap = Math.floor(run), part = run - lap;
      const p = (1 - Math.cos(Math.PI * part)) / 2;
      state.up = lap % 2 === 1;
      const y = state.up ? 1 - p : p;
      state.beam.classList.toggle('is-up', state.up);
      state.beam.style.transform = `translateY(${(y * state.pic.h).toFixed(1)}px)${state.up ? ' scaleY(-1)' : ''}`;
      for (const c of state.codes) {
        if (c.when == null) {
          // O próximo cruzamento que ainda dá tempo de voar até lá.
          const f = Math.max(0.02, Math.min(0.98, (c.box.t + c.box.b) / 2 / state.canvas.height));
          for (let n = lap; c.when == null; n += 1) {
            const at = state.start + (n + Math.acos(1 - 2 * (n % 2 ? 1 - f : f)) / Math.PI) * SWEEP;
            if (at >= t + FLY * 0.55) { c.when = at; c.fly = Math.min(FLY, at - t); }
          }
        }
        const go = t - (c.when - c.fly);
        if (go < 0 || c.done) continue;
        if (!c.locked && t >= c.when) lock(c);
        if (!c.locked) {
          // Da moldura da imagem até o código, canto por canto.
          const k = ease(go / c.fly), b = state.pic, from = [[b.x + 12, b.y + 12], [b.x + b.w - 12, b.y + 12], [b.x + b.w - 12, b.y + b.h - 12], [b.x + 12, b.y + b.h - 12]];
          const at = straight(c.at).map((q, i) => [from[i][0] + (q[0] - from[i][0]) * k, from[i][1] + (q[1] - from[i][1]) * k]);
          c.mark.setAttribute('d', brackets(at, c.pad * k, 0.3, 34));
          c.mark.style.opacity = String(Math.min(1, 0.15 + k * 1.1));
          continue;
        }
        // Travou: aperta, volta, e os cantos se encontram.
        const past = t - c.when;
        c.mark.style.opacity = '';
        if (past > 460) { c.done = true; c.mark.setAttribute('d', outline(c.at, c.pad)); continue; }
        const squeeze = -9 * Math.exp(-past / 95) * Math.sin(past / 42);
        c.mark.setAttribute('d', brackets(c.at, c.pad + squeeze, 0.3 + 0.2 * ease(Math.min(1, Math.max(0, past - 90) / 300))));
      }
      const all = state.codes.length && state.finished && state.codes.every((c) => c.done);
      if (all && run >= 1) finish(state);
      else if (state.none && lap > (state.noneLap ??= lap)) nothing();
    }
    // Os cantos do código na ordem dos da tela: num código girado, o quadradinho não se cruza no voo.
    function straight(at) {
      const cx = at.reduce((a, c) => a + c[0], 0) / 4, cy = at.reduce((a, c) => a + c[1], 0) / 4;
      return [...at].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    }
    function finish(state) {
      cancelAnimationFrame(state.frame);
      state.root.classList.remove('is-scanning');
      state.root.classList.add('is-ready');
    }
    function nothing() { close(); toast(__('Nenhum código encontrado nesta transmissão.')); }

    // O quadro congelado fica exatamente em cima do vídeo (object-fit: contain) e cada cartão,
    // embaixo do código dele, sem passar um por cima do outro.
    function layout() {
      const state = now;
      if (!state || !state.canvas.width) return;
      const W = state.root.clientWidth, H = state.root.clientHeight;
      const k = Math.min(W / state.canvas.width, H / state.canvas.height);
      const w = state.canvas.width * k, h = state.canvas.height * k, x0 = (W - w) / 2, y0 = (H - h) / 2;
      state.pic = { x: x0, y: y0, w, h };
      Object.assign(state.stage.style, { left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${h}px` });
      state.finder.setAttribute('d', brackets([[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]], -14, 0.3, Math.min(46, h * 0.16)));
      Object.assign(state.canvas.style, { left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${h}px` });
      state.art.setAttribute('viewBox', `0 0 ${W} ${H}`);
      const shown = state.codes.filter((c) => c.node);
      let holes = '';
      for (const c of shown) {
        c.at = c.corners.map(([x, y]) => [x0 + x * k, y0 + y * k]);
        c.view = boxOf(c.at);
        c.pad = Math.max(5, Math.min(14, c.view.w * 0.06));
        const d = outline(c.at, c.pad);
        if (c.done || (state.still && c.locked)) c.mark.setAttribute('d', d);
        if (c.locked) holes += d;
      }
      state.shade.setAttribute('d', `M0 0H${W}V${H}H0Z${holes}`);
      // Muitos códigos ou quadro pequeno: só o título; o resto aparece com o mouse em cima.
      state.root.classList.toggle('is-compact', shown.length > 5 || W < 460);
      const taken = [{ l: W - 50, t: 0, r: W, b: 50 }]; // o X
      const area = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
      for (const c of [...shown].sort((a, b) => a.view.b - b.view.b)) {
        const cw = c.node.offsetWidth, ch = c.node.offsetHeight, v = c.view, mx = (v.l + v.r) / 2, my = (v.t + v.b) / 2;
        const fit = (l, t) => { const x = Math.max(8, Math.min(l, W - 8 - cw)), y = Math.max(8, Math.min(t, H - 8 - ch)); return { l: x, t: y, r: x + cw, b: y + ch }; };
        const places = [fit(mx - cw / 2, v.b + 16), fit(mx - cw / 2, v.t - 16 - ch), fit(v.r + 16, my - ch / 2), fit(v.l - 16 - cw, my - ch / 2), fit(mx - cw / 2, my - ch / 2)];
        // Em cima de outro cartão é pior que em cima de um código; o meio do próprio, por último.
        const cost = (p, i) => taken.reduce((sum, t) => sum + area(p, t) * 4, 0) + shown.reduce((sum, o) => sum + area(p, o.view) * (o === c ? 1.5 : 1), 0) + i;
        const best = places.reduce((a, p, i) => { const n = cost(p, i); return !a || n < a.n ? { p, n } : a; }, null).p;
        taken.push(best);
        c.node.style.left = `${best.l}px`; c.node.style.top = `${best.t}px`;
        // De onde ele sai: do meio do código.
        c.node.style.setProperty('--from-x', `${Math.max(-60, Math.min(60, mx - (best.l + best.r) / 2)).toFixed(0)}px`);
        c.node.style.setProperty('--from-y', `${Math.max(-46, Math.min(46, my - (best.t + best.b) / 2)).toFixed(0)}px`);
      }
    }

    function open(s, { keyboard = false } = {}) {
      close();
      const root = el('div', 'code-lens');
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-label', __('Códigos na transmissão'));
      const canvas = el('canvas', 'cl-frame');
      const art = document.createElementNS(NS, 'svg'); art.setAttribute('class', 'cl-art');
      const shade = document.createElementNS(NS, 'path'); shade.setAttribute('class', 'cl-shade'); shade.setAttribute('fill-rule', 'evenodd');
      const marks = document.createElementNS(NS, 'g');
      const finder = document.createElementNS(NS, 'path'); finder.setAttribute('class', 'cl-finder');
      art.append(shade, finder, marks);
      const stage = el('div', 'cl-stage'), beam = el('div', 'cl-beam');
      stage.append(beam);
      const live = el('p', 'cl-live'); live.setAttribute('role', 'status');
      const x = el('button', 'icon-btn cl-close'); x.type = 'button'; x.innerHTML = svg('close');
      x.setAttribute('aria-label', __('Fechar')); x.dataset.tip = __('Fechar'); x.dataset.tipSub = 'Esc';
      x.addEventListener('click', close);
      root.append(canvas, art, stage, live, x);
      // Clique fora de tudo fecha; nada daqui passa para a transmissão (ponteiro, desenho, controle).
      for (const type of ['pointerdown', 'pointermove', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'wheel', 'contextmenu', 'touchstart']) root.addEventListener(type, (e) => { e.stopPropagation(); if (type === 'contextmenu') e.preventDefault(); }, { passive: type !== 'contextmenu' });
      root.addEventListener('click', (e) => { if (e.target === root || e.target === canvas || e.target === art || e.target === shade) close(); });
      s.media.append(root);
      const sizes = new ResizeObserver(() => layout());
      sizes.observe(root);
      now = { s, root, canvas, art, shade, finder, marks, stage, beam, live, sizes, keyboard, codes: [], since: performance.now(), reading: 0, still: still() };
      // Saiu do ar, ou a pessoa parou de assistir: fecha junto.
      now.watch = setInterval(() => { if (now && !now.root.getClientRects().length) close(); }, 500);
      window.addEventListener('keydown', onKey, true);
      onOpen(s);
      now.frame = requestAnimationFrame(tick);
      shoot(now);
    }
    function onKey(e) {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      close();
    }
    function close() {
      const state = now;
      if (!state) return;
      now = null;
      clearInterval(state.watch);
      cancelAnimationFrame(state.frame);
      state.sizes.disconnect();
      window.removeEventListener('keydown', onKey, true);
      state.root.classList.add('is-closing');
      setTimeout(() => state.root.remove(), 160);
      onClose(state.s);
    }
    // Com o mouse chegando no botão: o leitor já carrega, e a primeira leitura sai junto com a luz.
    function warm() { try { reader().postMessage({ warm: true }); } catch { /* carrega ao ler */ } }
    return { open, close, warm, toggle: (s, options) => (now && now.s === s ? close() : open(s, options)), get current() { return now && now.s; } };
  }

  window.WssCodeLens = Object.freeze({ create, supported: typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function' && typeof WebAssembly === 'object' });
})();

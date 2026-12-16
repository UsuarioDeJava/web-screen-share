// Reorganizar as transmissões na sua tela: arrastar pelo pegador (os pontinhos no espaço livre
// da barra de baixo). Uma miniatura acompanha o mouse; o próprio quadro vira a prévia de onde
// vai ficar e os outros abrem espaço, deslizando. Esc cancela; no pegador, as setas também
// mudam o lugar. A ordem fica guardada neste navegador: quem volta a transmitir volta no lugar.
// A fixada em destaque e a de tela cheia não se arrastam.
//   WssTileOrder.create({ grid, inner, canDrag(tile), onMove() }) -> { place(tile, { first }), refresh() }
//   onMove: depois de cada mudança de lugar (quem anima a arrumação guarda onde cada um ficou).
//   Cada quadro tem data-order (a chave guardada) e, na barra, um .tile-grip.
(() => {
  const KEY = 'wss-tile-order';
  const MAX_KEYS = 60;
  const GHOST_MAX = 360;
  const EDGE = 56;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(v) ? v.filter((k) => typeof k === 'string') : [];
    } catch { return []; }
  }
  function save(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_KEYS))); } catch { /* sem armazenamento: vale até sair */ }
  }

  function create({ grid, inner, canDrag = () => true, onMove = () => {} }) {
    const tiles = () => [...inner.children].filter((t) => t.classList.contains('tile'));
    const visible = () => tiles().filter((t) => !t.hidden);
    const movable = () => visible().filter((t) => canDrag(t));

    // Um quadro novo no lugar guardado; sem lugar guardado, no começo ou no fim, como sempre foi.
    function place(tile, { first = false } = {}) {
      const order = load();
      const at = order.indexOf(tile.dataset.order);
      if (at < 0) { if (first) inner.prepend(tile); else inner.append(tile); return; }
      const rank = (t) => { const i = order.indexOf(t.dataset.order); return i < 0 ? Infinity : i; };
      const next = tiles().find((t) => t !== tile && rank(t) > at);
      inner.insertBefore(tile, next || null);
    }
    // Guarda a ordem de agora sem perder o lugar de quem não está transmitindo: fica depois de
    // quem estava antes dele.
    function remember() {
      const before = load();
      const order = tiles().map((t) => t.dataset.order).filter(Boolean);
      for (const k of before) {
        if (order.includes(k)) continue;
        const i = before.indexOf(k);
        const prev = before.slice(0, i).reverse().find((x) => order.includes(x));
        order.splice(prev ? order.indexOf(prev) + 1 : 0, 0, k);
      }
      save(order);
    }
    // Os pontinhos só aparecem quando dá para mudar alguma coisa.
    function refresh() {
      inner.classList.toggle('can-reorder', movable().length >= 2);
    }

    // Muda a ordem e desliza os quadros do lugar em que estavam até o novo. Devolve onde cada
    // um fica (sem a animação), para saber o que está embaixo do mouse.
    function flip(mutate) {
      const from = new Map(visible().map((t) => [t, t.getBoundingClientRect()]));
      for (const t of from.keys()) for (const a of t.getAnimations()) if (a.id === 'tile-order') a.cancel();
      mutate();
      const slots = new Map(visible().map((t) => [t, t.getBoundingClientRect()]));
      if (!reduced()) {
        for (const [t, to] of slots) {
          const was = from.get(t);
          if (!was) continue;
          const dx = was.left - to.left;
          const dy = was.top - to.top;
          if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
          const a = t.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' });
          a.id = 'tile-order';
        }
      }
      onMove();
      return slots;
    }

    // ---------- arrastar ----------
    let drag = null;
    const scrollNow = () => ({ x: grid.scrollLeft, y: grid.scrollTop });
    function measure() {
      drag.slots = new Map(visible().map((t) => [t, t.getBoundingClientRect()]));
      drag.scroll = scrollNow();
    }
    // O quadro embaixo do mouse e de que lado: { tile, after } ou null.
    function hit(x, y) {
      const now = scrollNow();
      const dx = now.x - drag.scroll.x;
      const dy = now.y - drag.scroll.y;
      const column = inner.classList.contains('pin-side');
      for (const [t, r] of drag.slots) {
        if (t === drag.tile || !canDrag(t)) continue;
        const left = r.left - dx;
        const top = r.top - dy;
        if (x < left || x > left + r.width || y < top || y > top + r.height) continue;
        return { tile: t, after: column ? y > top + r.height / 2 : x > left + r.width / 2 };
      }
      return null;
    }
    function ghostOf(tile, r) {
      const ghost = document.createElement('div');
      ghost.className = 'tile-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.width = `${r.width}px`;
      const shot = document.createElement('canvas');
      const media = tile.querySelector('.tile-media');
      const video = tile.querySelector('video');
      const mw = media ? media.clientWidth : r.width;
      const mh = media ? media.clientHeight : r.width * 9 / 16;
      shot.width = Math.max(1, Math.round(mw / 2));
      shot.height = Math.max(1, Math.round(mh / 2));
      if (video && !video.hidden && video.videoWidth && video.readyState >= 2) {
        const fit = Math.min(shot.width / video.videoWidth, shot.height / video.videoHeight);
        const w = video.videoWidth * fit;
        const h = video.videoHeight * fit;
        try { shot.getContext('2d').drawImage(video, (shot.width - w) / 2, (shot.height - h) / 2, w, h); } catch { /* sem o quadro: fica o fundo */ }
      }
      const bar = tile.querySelector('.tile-bar')?.cloneNode(true);
      if (bar) for (const n of [bar, ...bar.querySelectorAll('[id]')]) n.removeAttribute('id');
      ghost.append(shot);
      if (bar) ghost.append(bar);
      return ghost;
    }
    function begin() {
      const { tile } = drag;
      const r = tile.getBoundingClientRect();
      drag.started = true;
      drag.origin = tile.nextSibling;
      drag.offX = drag.x0 - r.left;
      drag.offY = drag.y0 - r.top;
      drag.scale = Math.min(1, GHOST_MAX / r.width);
      drag.ghost = ghostOf(tile, r);
      drag.ghost.style.transformOrigin = `${drag.offX}px ${drag.offY}px`;
      document.body.append(drag.ghost);
      tile.classList.add('is-drag-source');
      inner.classList.add('is-reordering');
      document.body.classList.add('is-tile-dragging');
      measure();
    }
    function move(x, y) {
      drag.x = x;
      drag.y = y;
      drag.ghost.style.transform = `translate(${x - drag.offX}px, ${y - drag.offY}px) scale(${drag.scale})`;
      const area = grid.getBoundingClientRect();
      drag.speed = y < area.top + EDGE ? -Math.ceil((area.top + EDGE - y) / 5) : y > area.bottom - EDGE ? Math.ceil((y - area.bottom + EDGE) / 5) : 0;
      if (drag.speed && !drag.rolling) roll();
      const target = hit(x, y);
      if (!target) return;
      const ref = target.after ? target.tile.nextSibling : target.tile;
      if (ref === drag.tile || ref === drag.tile.nextSibling) return;
      drag.slots = flip(() => inner.insertBefore(drag.tile, ref));
      drag.scroll = scrollNow();
    }
    // Perto da borda de cima ou de baixo, a área das transmissões rola sozinha.
    function roll() {
      drag.rolling = true;
      const step = () => {
        if (!drag || !drag.started || !drag.speed) { if (drag) drag.rolling = false; return; }
        const before = grid.scrollTop;
        grid.scrollTop += drag.speed;
        if (grid.scrollTop !== before) move(drag.x, drag.y);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
    function finish(cancel) {
      const d = drag;
      drag = null;
      try { inner.releasePointerCapture(d.id); } catch { /* já soltou */ }
      if (!d.started) return;
      const startOrder = d.order;
      let slots = null;
      if (cancel) slots = flip(() => inner.insertBefore(d.tile, d.origin && d.origin.parentNode === inner ? d.origin : null));
      const now = scrollNow();
      const target = (slots || d.slots).get(d.tile) || d.tile.getBoundingClientRect();
      const ref = slots ? now : d.scroll;
      const to = { left: target.left - (now.x - ref.x), top: target.top - (now.y - ref.y), width: target.width };
      const done = () => {
        d.ghost.remove();
        d.tile.classList.remove('is-drag-source');
        document.body.classList.remove('is-tile-dragging');
        inner.classList.remove('is-reordering');
      };
      document.body.classList.remove('is-tile-dragging');
      if (!cancel && tiles().map((t) => t.dataset.order).join('\n') !== startOrder) remember();
      if (reduced()) { done(); return; }
      // A miniatura voa até o lugar e vira o quadro.
      const g = d.ghost.getBoundingClientRect();
      const base = d.ghost.offsetWidth || 1;
      d.ghost.style.transformOrigin = '0 0';
      d.ghost.style.transform = `translate(${g.left}px, ${g.top}px) scale(${g.width / base})`;
      const a = d.ghost.animate([
        { transform: `translate(${g.left}px, ${g.top}px) scale(${g.width / base})`, opacity: 0.95 },
        { transform: `translate(${to.left}px, ${to.top}px) scale(${to.width / base})`, opacity: 0.6 },
      ], { duration: 200, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'forwards' });
      a.onfinish = done;
      a.oncancel = done;
    }

    inner.addEventListener('pointerdown', (e) => {
      const grip = e.target.closest?.('.tile-grip');
      if (!grip || e.button !== 0 || drag) return;
      const tile = grip.closest('.tile');
      if (!tile || !canDrag(tile) || movable().length < 2) return;
      e.preventDefault();
      // Na área das transmissões, que não muda de lugar (o quadro muda, e soltaria o mouse).
      inner.setPointerCapture(e.pointerId);
      drag = { tile, id: e.pointerId, x0: e.clientX, y0: e.clientY, started: false, order: tiles().map((t) => t.dataset.order).join('\n') };
    });
    inner.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      if (!drag.started) {
        if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
        begin();
      }
      move(e.clientX, e.clientY);
    });
    inner.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) finish(false); });
    inner.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) finish(true); });
    inner.addEventListener('lostpointercapture', (e) => { if (drag && e.pointerId === drag.id) finish(!drag.started); });
    window.addEventListener('keydown', (e) => {
      if (!drag?.started || e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(true);
    }, true);
    window.addEventListener('blur', () => { if (drag) finish(true); });
    // Pelo teclado: no pegador, as setas trocam de lugar com a vizinha.
    inner.addEventListener('keydown', (e) => {
      const grip = e.target.closest?.('.tile-grip');
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      if (!grip || !step || drag) return;
      const tile = grip.closest('.tile');
      const list = movable();
      const other = canDrag(tile) ? list[list.indexOf(tile) + step] : null;
      if (!other) return;
      e.preventDefault();
      e.stopPropagation();
      flip(() => inner.insertBefore(tile, step < 0 ? other : other.nextSibling));
      remember();
      grip.focus({ preventScroll: true });
    });

    return { place, refresh, get dragging() { return Boolean(drag?.started); } };
  }

  window.WssTileOrder = Object.freeze({ create });
})();

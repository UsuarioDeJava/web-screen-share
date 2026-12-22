// Movimento da interface (motion.css), igual na sala, na Galeria, nas Configurações e na
// administração.
//   Menus e balões (.motion-pop) e janelas internas (dialog.motion-dialog): crescem de onde
//   foram abertos (o botão apertado há pouco, ou o ponto do botão direito) e somem para lá.
//   Isso é automático; quem sabe melhor a origem chama originFrom(el, ponto ou retângulo).
//   WssMotion.leave(el, done) — some animando e depois chama done (que tira o elemento).
//   WssMotion.glide(lista, { vertical, kind: 'pill' | 'line' }) — o destaque das abas desliza:
//     a borda da frente anda primeiro e a de trás alcança.
//   WssMotion.hold(botão, { ms, onConfirm, hint }) — segurar para confirmar (mouse, toque,
//     Espaço ou Enter); soltar antes esvazia e mostra a dica no lugar do texto por um instante.
//   WssMotion.progress(botão) -> { set(0 a 1 | null), done(ok), reset(), label(texto), running } —
//     o botão vira uma barra fina que enche (null: sem saber quanto falta) e volta com um ✓.
//     Depois de ligado, o texto do botão muda por label() (textContent apagaria a barra).
//   WssMotion.zoom(el, de, { radius, toRadius, ms, back }) -> Promise — el (já no lugar e no
//     tamanho final) cresce do retângulo de (a miniatura, recortada como object-fit: cover) até
//     ele; back: o caminho contrário, e el fica no lugar da miniatura até quem chamou tirá-lo.
//   WssMotion.inView(el) — o retângulo do elemento, se ele aparece na janela (para voltar a ele).
//   WssMotion.radiusOf(el) — o arredondado do canto do elemento, em px.
//   WssMotion.fly(node, de, alvo) — node (a imagem do que salvou) sai do retângulo de e voa,
//     em curva e diminuindo, até o botão alvo, que pulsa ao receber.
//   WssMotion.confirm(botão) — o ícone do botão vira um ✓ por um instante (copiou, salvou).
//   WssMotion.swapIn(ícone) — o ícone novo de um botão que mudou de estado entra girando.
//   WssMotion.roll(el, número) — o número troca rolando (para cima quando sobe).
//   WssMotion.reduced() — "reduzir movimento" ligado no sistema.
(() => {
  if (window.WssMotion) return;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  // ---------- de onde veio ----------
  // A última ação: o controle apertado (ou o ponto do botão direito), por um instante.
  let activator = null;
  const CONTROL = 'button, a[href], [role=button], [role=tab], [role=menuitem], summary, label, select, input'; // i18n-ok
  function note(e, point) {
    const el = e.target?.closest?.(CONTROL) || null;
    activator = { el, x: point ? e.clientX : NaN, y: point ? e.clientY : NaN, at: performance.now() };
  }
  document.addEventListener('pointerdown', (e) => note(e, false), true);
  document.addEventListener('contextmenu', (e) => note(e, true), true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') note(e, false); }, true);
  function anchor() {
    if (!activator || performance.now() - activator.at > 1500) return null;
    if (Number.isFinite(activator.x)) return { x: activator.x, y: activator.y };
    if (!activator.el || !activator.el.isConnected) return null;
    const r = activator.el.getBoundingClientRect();
    return r.width || r.height ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  }
  // A origem dentro do elemento: o ponto mais perto de onde veio (um menu embaixo do botão
  // cresce da borda de cima, na altura do botão).
  function originFrom(el, from) {
    if (!el || !from) return;
    const p = Number.isFinite(from.x) && !('width' in from) ? from : { x: from.left + from.width / 2, y: from.top + from.height / 2 };
    const r = el.getBoundingClientRect();
    const w = el.offsetWidth || r.width, h = el.offsetHeight || r.height;
    if (!w || !h) return;
    const x = Math.max(0, Math.min(w, p.x - r.left)), y = Math.max(0, Math.min(h, p.y - r.top));
    el.style.setProperty('--motion-origin', `${Math.round(x)}px ${Math.round(y)}px`);
    el._motionOriginAt = performance.now();
  }
  // Apareceu um menu, um balão ou uma janela: a origem é de onde veio (se quem abriu não disse).
  function appeared(el) {
    if (el._motionOriginAt && performance.now() - el._motionOriginAt < 100) return;
    originFrom(el, anchor());
  }
  const isPop = (el) => el.nodeType === 1 && (el.classList.contains('motion-pop') || (el.localName === 'dialog' && el.classList.contains('motion-dialog')));
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') {
        const el = m.target;
        if (!isPop(el)) continue;
        if (m.attributeName === 'hidden' && !el.hidden) appeared(el);
        else if (m.attributeName === 'open' && el.open) appeared(el);
      } else {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (isPop(node) && !node.hidden) appeared(node);
          for (const inner of node.querySelectorAll?.('.motion-pop:not([hidden]), dialog.motion-dialog[open]') || []) appeared(inner);
        }
      }
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'open'] });

  // Some animando (para o que sai do documento em vez de ficar escondido).
  function leave(el, done = () => el.remove()) {
    if (!el || !el.isConnected || reduced()) { done(); return; }
    if (el.classList.contains('is-leaving')) return;
    el.classList.add('is-leaving');
    let finished = false;
    const end = () => { if (finished) return; finished = true; done(); };
    el.addEventListener('animationend', end, { once: true });
    setTimeout(end, 220);
  }

  // ---------- abas ----------
  function glide(list, { vertical = false, kind = 'pill', tab = '[role=tab]' } = {}) {
    if (!list || list._glide) return list?._glide;
    const bar = document.createElement('span');
    bar.className = `motion-glide motion-glide-${kind}`;
    bar.setAttribute('aria-hidden', 'true');
    list.classList.add('has-glide');
    list.prepend(bar);
    const A = vertical ? ['top', 'bottom'] : ['left', 'right'];
    let last = null;
    function place(animate) {
      const sel = [...list.querySelectorAll(tab)].find((t) => t.getAttribute('aria-selected') === 'true' && !t.hidden && t.getClientRects().length);
      const lr = list.getBoundingClientRect();
      if (!sel || !lr.width || !lr.height) { bar.classList.remove('is-on'); last = null; return; }
      const tr = sel.getBoundingClientRect();
      const sx = list.scrollLeft - list.clientLeft, sy = list.scrollTop - list.clientTop;
      // Medidas a partir da borda de dentro da lista (o lugar de um filho com position: absolute).
      const box = vertical
        ? { a: tr.top - lr.top + sy, b: list.clientHeight - (tr.bottom - lr.top + sy), cross: [tr.left - lr.left + sx, tr.width] }
        : { a: tr.left - lr.left + sx, b: list.clientWidth - (tr.right - lr.left + sx), cross: [tr.top - lr.top + sy, tr.height] };
      const moving = animate && last && !reduced() && bar.classList.contains('is-on') && (Math.abs(box.a - last.a) > 0.5 || Math.abs(box.b - last.b) > 0.5);
      if (moving) {
        // Para a frente: o lado de lá sai primeiro; o de cá vai depois e mais devagar. Entre abas
        // vizinhas o esticão é bem visível; num salto longo fica curto (senão vira um bloco
        // por cima de várias abas).
        const forward = box.a > last.a;
        const lead = forward ? A[1] : A[0], tail = forward ? A[0] : A[1];
        const size = vertical ? sel.offsetHeight : sel.offsetWidth;
        const near = Math.min(1, 1.6 / Math.max(1, Math.abs(box.a - last.a) / Math.max(1, size)));
        const ease = 'cubic-bezier(0.2, 0.9, 0.3, 1)';
        const tailMs = Math.round(180 + 120 * near), delay = Math.round(50 * near);
        const tailEase = near > 0.5 ? 'cubic-bezier(0.3, 0.7, 0.2, 1)' : ease;
        bar.style.transition = `${lead} 180ms ${ease}, ${tail} ${tailMs}ms ${tailEase} ${delay}ms, opacity 120ms ease`;
      } else bar.style.transition = 'opacity 120ms ease';
      bar.style[A[0]] = `${box.a}px`;
      bar.style[A[1]] = `${box.b}px`;
      if (kind === 'pill') {
        bar.style[vertical ? 'left' : 'top'] = `${box.cross[0]}px`;
        bar.style[vertical ? 'width' : 'height'] = `${box.cross[1]}px`;
      }
      bar.classList.add('is-on');
      last = box;
    }
    new MutationObserver(() => place(true)).observe(list, { subtree: true, attributes: true, attributeFilter: ['aria-selected', 'hidden'] });
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => place(false));
      ro.observe(list);
      for (const t of list.querySelectorAll(tab)) ro.observe(t);
    }
    place(false);
    list._glide = { place };
    return list._glide;
  }

  // ---------- segurar para confirmar ----------
  function hold(button, { ms = 1100, onConfirm = () => {}, hint = '' } = {}) {
    if (!button || button._hold) return button?._hold;
    button.classList.add('motion-hold');
    // O texto do botão num elemento próprio (para trocar pela dica sem perder o ícone).
    let label = button.querySelector('.btn-label');
    if (!label) {
      label = document.createElement('span');
      label.className = 'btn-label';
      for (const n of [...button.childNodes]) if (n.nodeType === 3 && n.textContent.trim()) { label.textContent = n.textContent.trim(); n.remove(); }
      button.append(label);
    }
    const fill = document.createElement('span');
    fill.className = 'motion-hold-fill';
    fill.setAttribute('aria-hidden', 'true');
    button.prepend(fill);
    if (hint && !button.getAttribute('aria-description')) button.setAttribute('aria-description', hint);
    let timer = null, began = 0, hintTimer = null, original = null;
    const paint = (on) => {
      if (reduced()) { fill.style.transition = 'none'; fill.style.clipPath = on ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)'; return; }
      fill.style.transition = on ? `clip-path ${ms}ms linear` : '';
      fill.style.clipPath = on ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)';
    };
    const showHint = () => {
      if (!hint) return;
      clearTimeout(hintTimer);
      if (original == null) original = label.textContent;
      label.textContent = hint;
      hintTimer = setTimeout(() => { label.textContent = original; original = null; }, 1800);
    };
    function start() {
      if (button.disabled || timer) return;
      began = performance.now();
      button.classList.add('is-holding');
      paint(true);
      timer = setTimeout(finish, ms);
    }
    function release() {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      button.classList.remove('is-holding');
      paint(false);
      if (performance.now() - began < ms * 0.6) showHint();
    }
    function finish() {
      timer = null;
      button.classList.remove('is-holding');
      if (original != null) { clearTimeout(hintTimer); label.textContent = original; original = null; }
      try { onConfirm(); } finally { setTimeout(() => paint(false), 160); }
    }
    button.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      try { button.setPointerCapture(e.pointerId); } catch {}
      start();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, release);
    button.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (!e.repeat) start();
    });
    button.addEventListener('keyup', (e) => { if (e.key === 'Enter' || e.key === ' ') release(); });
    button.addEventListener('blur', release);
    // O clique sozinho não confirma (é o segurar que confirma).
    button.addEventListener('click', (e) => { e.preventDefault(); e.stopImmediatePropagation(); }, true);
    button._hold = { cancel: release };
    return button._hold;
  }

  // ---------- o botão vira a barra ----------
  function progress(button) {
    if (!button) return null;
    if (button._progress) return button._progress;
    button.classList.add('motion-progress');
    // O texto num elemento próprio: trocar o texto (label) não apaga a barra.
    let text = button.querySelector('.btn-label, .motion-progress-label');
    if (!text) {
      text = document.createElement('span');
      text.className = 'motion-progress-label';
      for (const n of [...button.childNodes]) if (n.nodeType === 3) { text.textContent += n.textContent; n.remove(); }
      text.textContent = text.textContent.trim();
      button.prepend(text);
    }
    const fill = document.createElement('span');
    fill.className = 'motion-progress-fill';
    fill.setAttribute('aria-hidden', 'true');
    const done = document.createElement('span');
    done.className = 'motion-progress-done';
    done.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.6');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M5 12.5 10 17.5 19 7');
    svg.append(path);
    done.append(svg);
    button.append(fill, done);
    let running = false, timers = [];
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    const clear = () => { for (const t of timers) clearTimeout(t); timers = []; };
    const api = {
      get running() { return running; },
      label(value) { text.textContent = value; },
      set(value) {
        clear();
        if (!running) {
          running = true;
          button.classList.remove('is-done');
          const radius = getComputedStyle(button).borderTopLeftRadius;
          button.style.setProperty('--motion-progress-round', radius);
          button.classList.add('is-morph');
          void button.offsetWidth;
          button.classList.add('is-running');
          button.setAttribute('aria-busy', 'true');
        }
        const busy = value == null || !Number.isFinite(value);
        button.classList.toggle('is-busy', busy);
        fill.style.transform = busy ? '' : `scaleX(${Math.max(0.02, Math.min(1, value))})`;
      },
      done(ok = true) {
        clear();
        if (!running) return;
        running = false;
        button.classList.remove('is-busy');
        fill.style.transform = 'scaleX(1)';
        button.removeAttribute('aria-busy');
        later(() => {
          button.classList.remove('is-running');
          if (ok) button.classList.add('is-done');
          later(() => { button.classList.remove('is-morph'); fill.style.transform = ''; }, 320);
          later(() => button.classList.remove('is-done'), ok ? 1300 : 0);
        }, reduced() ? 0 : 220);
      },
      reset() {
        clear();
        running = false;
        button.classList.remove('is-running', 'is-busy', 'is-done', 'is-morph');
        button.removeAttribute('aria-busy');
        fill.style.transform = '';
      },
    };
    button._progress = api;
    return api;
  }

  // ---------- zoom da miniatura ----------
  // O começo: el do tamanho que cobre a miniatura (como object-fit: cover), no centro dela, e
  // recortado nela; o recorte e o arredondado, na escala de el.
  function coverFrom(el, from, radius) {
    const t = el.getBoundingClientRect();
    if (!t.width || !t.height || !from?.width || !from?.height) return null;
    const s = Math.max(from.width / t.width, from.height / t.height);
    const dx = from.left + from.width / 2 - (t.width * s) / 2 - t.left;
    const dy = from.top + from.height / 2 - (t.height * s) / 2 - t.top;
    const ix = Math.max(0, (t.width - from.width / s) / 2), iy = Math.max(0, (t.height - from.height / s) / 2);
    return { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${s})`, clipPath: `inset(${iy}px ${ix}px round ${radius / s}px)` };
  }
  function zoom(el, from, { radius = 0, toRadius = 0, ms = 340, back = false } = {}) {
    for (const a of el.getAnimations()) if (a.id === 'motion-zoom') a.cancel();
    const start = reduced() ? null : coverFrom(el, from, radius);
    if (!start) return Promise.resolve(false);
    const end = { transformOrigin: '0 0', transform: 'none', clipPath: `inset(0px 0px round ${toRadius}px)` };
    const a = el.animate(back ? [end, start] : [start, end], {
      duration: ms, easing: back ? 'cubic-bezier(0.4, 0, 0.2, 1)' : 'cubic-bezier(0.16, 1, 0.3, 1)', fill: back ? 'forwards' : 'none',
    });
    a.id = 'motion-zoom';
    return a.finished.then(() => true, () => false);
  }
  function inView(el) {
    if (!el?.isConnected || el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return null;
    const r = el.getBoundingClientRect();
    const inside = r.width > 4 && r.height > 4 && r.right > 0 && r.bottom > 0 && r.left < window.innerWidth && r.top < window.innerHeight;
    return inside ? r : null;
  }
  const radiusOf = (el) => (el ? parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 : 0);

  // ---------- salvou: voa até a Galeria ----------
  // Duas camadas: a de fora anda na horizontal (vai e freia) e a de dentro na vertical
  // (acelera) e diminui; juntas, fazem a curva.
  function fly(node, from, target, { size = 46, ms = 640 } = {}) {
    const to = inView(target);
    if (!node || !from?.width || !from?.height || !to || reduced()) return Promise.resolve(false);
    const outer = document.createElement('div');
    outer.className = 'motion-fly';
    Object.assign(outer.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    const inner = document.createElement('div');
    inner.className = 'motion-fly-inner';
    node.classList.add('motion-fly-media');
    inner.append(node);
    outer.append(inner);
    document.body.append(outer);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const s = Math.min(1, size / from.width);
    outer.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${dx}px)` }],
      { duration: ms, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' });
    const a = inner.animate([
      { transform: 'translateY(0) scale(1)', opacity: 1 },
      { transform: `translateY(${dy * 0.12}px) scale(${Math.max(s, 0.82)})`, opacity: 1, offset: 0.22 },
      { transform: `translateY(${dy}px) scale(${s})`, opacity: 0.85 },
    ], { duration: ms, easing: 'cubic-bezier(0.55, 0, 0.85, 0.4)', fill: 'forwards' });
    return a.finished.then(() => {
      outer.remove();
      target.classList.remove('motion-receive');
      void target.offsetWidth;
      target.classList.add('motion-receive');
      target.addEventListener('animationend', () => target.classList.remove('motion-receive'), { once: true });
      return true;
    }, () => { outer.remove(); return false; });
  }

  // ---------- ícones ----------
  // O ícone e o ✓ no mesmo lugar (uma grade de uma célula só); .is-on troca um pelo outro.
  function makeCheck() {
    const check = document.createElementNS(SVG_NS, 'svg');
    check.setAttribute('viewBox', '0 0 24 24');
    check.setAttribute('aria-hidden', 'true');
    check.classList.add('motion-check');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', 'M5 12.5l4.5 4.5L19 7.5');
    path.setAttribute('pathLength', '1');
    check.append(path);
    return check;
  }
  // Botão só com texto: um ✓ abre espaço antes do texto e depois sai.
  function confirmText(button, ms) {
    let wrap = button.querySelector(':scope > .motion-swap.is-solo');
    if (!wrap) {
      wrap = document.createElement('span');
      wrap.className = 'motion-swap is-solo';
      wrap.setAttribute('aria-hidden', 'true');
      wrap.append(document.createElement('span'), makeCheck());
      wrap.style.setProperty('--motion-gap', `${parseFloat(getComputedStyle(button).columnGap) || 0}px`);
      button.prepend(wrap);
      void wrap.offsetWidth;
    }
    clearTimeout(button._motionConfirm);
    wrap.classList.add('is-on');
    button._motionConfirm = setTimeout(() => {
      wrap.classList.remove('is-on');
      button._motionConfirm = setTimeout(() => wrap.remove(), reduced() ? 0 : 320);
    }, reduced() ? ms / 2 : ms);
  }
  function confirm(button, { ms = 1400 } = {}) {
    if (!button?.isConnected) return;
    const icon = button.querySelector('svg:not(.motion-check)');
    if (!icon) { confirmText(button, ms); return; }
    let wrap = icon.parentElement.classList.contains('motion-swap') ? icon.parentElement : null;
    if (!wrap) {
      // O tamanho do ícone no lugar dele, antes de mexer (ícone sem tamanho próprio esticaria).
      const box = icon.getBoundingClientRect();
      wrap = document.createElement('span');
      wrap.className = 'motion-swap';
      wrap.style.setProperty('--motion-icon', `${Math.round(Math.max(box.width, box.height)) || 18}px`);
      icon.replaceWith(wrap);
      wrap.append(icon, makeCheck());
    }
    clearTimeout(button._motionConfirm);
    wrap.classList.remove('is-on');
    void wrap.offsetWidth;
    wrap.classList.add('is-on');
    button.classList.add('is-confirmed');
    button._motionConfirm = setTimeout(() => { wrap.classList.remove('is-on'); button.classList.remove('is-confirmed'); }, reduced() ? ms / 2 : ms);
  }
  function swapIn(icon) {
    if (!icon || reduced()) return;
    icon.classList.remove('motion-icon-in');
    void icon.getBoundingClientRect();
    icon.classList.add('motion-icon-in');
    icon.addEventListener('animationend', () => icon.classList.remove('motion-icon-in'), { once: true });
  }

  // ---------- números que rolam ----------
  // O número de antes sai (::before, pelo data-roll-from) e o novo entra; o texto do elemento
  // já é o novo desde o começo.
  function roll(el, value) {
    if (!el) return;
    const next = String(value);
    const prev = el.textContent;
    if (prev === next) return;
    const a = parseInt(prev, 10), b = parseInt(next, 10);
    if (reduced() || !el.isConnected || !Number.isFinite(a) || !Number.isFinite(b) || el.closest('[hidden]') || !el.offsetWidth) {
      el.textContent = next;
      return;
    }
    clearTimeout(el._motionRoll);
    el.classList.remove('motion-roll', 'is-down');
    void el.offsetWidth;
    el.dataset.rollFrom = prev;
    const span = document.createElement('span');
    span.className = 'motion-roll-new';
    span.textContent = next;
    el.replaceChildren(span);
    el.classList.add('motion-roll');
    el.classList.toggle('is-down', b < a);
    el._motionRoll = setTimeout(() => {
      el.classList.remove('motion-roll', 'is-down');
      delete el.dataset.rollFrom;
      if (el.firstChild === span && el.childNodes.length === 1) el.textContent = next;
    }, 360);
  }

  window.WssMotion = Object.freeze({ reduced, originFrom, leave, glide, hold, progress, zoom, inView, radiusOf, fly, confirm, swapIn, roll });
})();

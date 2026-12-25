// Avisos dentro da sala: uma pilha no canto de cima das transmissões, no lugar das faixas
// amarelas e azuis de antes e do toast. Cada aviso tem um tipo, que dá a prioridade (os mais
// importantes ficam em cima) e o tempo na tela:
//   warn    aviso (certificado, proxy)              fica até fechar
//   update  versão nova (app ou servidor)           fica até fechar
//   mention alguém marcou você                      10 s
//   chat    prévia do chat fechado                  7 s
//   live    alguém começou a transmitir             6 s
//   error   algo deu errado                         8 s
//   info/ok o resto (o toast de antes)              5 s
// Com o mouse em cima (ou o foco dentro), nenhum some; o X fecha na hora. Um aviso com o mesmo
// id troca o que já está na tela (e conta o tempo de novo).
//
//   WssNotices.create({ anchor }) -> { show(opts) -> { update(opts), close() }, update(id, opts), close(id), get(id),
//     configure({ at, scale }) }
//   opts: { id, kind, title, text, lines: [{ name, color, text }], actions: [{ label, primary, run }],
//           onClick, timeout (ms; 0: fica), progress (0 a 100; true: trabalhando; null: sem barra), onClose(reason) }
//   onClose recebe 'user' (o X), 'timeout', 'click', 'action' ou 'code'.
(() => {
  const KINDS = {
    warn: { rank: 6, timeout: 0, role: 'alert' },
    update: { rank: 5, timeout: 0, role: 'status' },
    mention: { rank: 4, timeout: 10000, role: 'status' },
    error: { rank: 3, timeout: 8000, role: 'alert' },
    chat: { rank: 2, timeout: 7000, role: 'status' },
    live: { rank: 1, timeout: 6000, role: 'status' },
    ok: { rank: 0, timeout: 5000, role: 'status' },
    info: { rank: 0, timeout: 5000, role: 'status' },
  };
  const MAX = 5; // na tela ao mesmo tempo (os que ficam até fechar não saem por isso)
  const ICON = {
    warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    update: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
    mention: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-3.9 7.9"/>',
    error: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12z"/>',
    live: '<circle cx="12" cy="12" r="2.5"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 16.2a6 6 0 0 0 0-8.4M5 5a10 10 0 0 0 0 14M19 19a10 10 0 0 0 0-14"/>',
    ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16 10"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function create({ anchor, observe = null } = {}) {
    const root = document.createElement('div');
    root.id = 'notices';
    root.className = 'notices';
    root.setAttribute('aria-live', 'polite');
    document.body.append(root);

    const all = new Map(); // id -> aviso
    let seq = 0;
    let held = false; // o mouse ou o foco na pilha: o tempo para

    // Fica num canto das transmissões (sem cobrir o chat nem o topo), o de cima à direita se a pessoa
    // não escolher outro; sem elas na tela (a entrada), no canto da janela.
    let at = 'top-right';
    let scale = 1; // o tempo na tela: menos ou mais que o de cada tipo
    function place() {
      const el = typeof anchor === 'function' ? anchor() : anchor;
      const r = el && el.offsetParent !== null ? el.getBoundingClientRect() : null;
      const ok = r && r.width > 200 && r.height > 120;
      const left = at.endsWith('left'), bottom = at.startsWith('bottom');
      root.dataset.at = at;
      root.style.top = bottom ? 'auto' : `${Math.round(ok ? r.top + 12 : 16)}px`;
      root.style.bottom = bottom ? `${Math.round(ok ? window.innerHeight - r.bottom + 12 : 16)}px` : 'auto';
      root.style.right = left ? 'auto' : `${Math.round(ok ? window.innerWidth - r.right + 12 : 16)}px`;
      root.style.left = left ? `${Math.round(ok ? r.left + 12 : 16)}px` : 'auto';
      root.style.maxHeight = `${Math.round((ok ? r.bottom : window.innerHeight) - (ok ? r.top + 12 : 16) - 12)}px`;
    }
    window.addEventListener('resize', place);
    const anchorEl = typeof anchor === 'function' ? observe : anchor;
    if (anchorEl && 'ResizeObserver' in window) new ResizeObserver(place).observe(anchorEl);
    place();

    function hold(on) {
      if (held === on) return;
      held = on;
      for (const n of all.values()) if (on) pause(n); else resume(n);
    }
    root.addEventListener('pointerenter', () => hold(true));
    root.addEventListener('pointerleave', () => { if (!root.contains(document.activeElement)) hold(false); });
    root.addEventListener('focusin', () => hold(true));
    root.addEventListener('focusout', (e) => { if (!root.contains(e.relatedTarget) && !root.matches(':hover')) hold(false); });

    function pause(n) {
      if (!n.timer) return;
      clearTimeout(n.timer);
      n.timer = null;
      n.left = Math.max(0, n.left - (Date.now() - n.started));
      n.el.classList.add('is-held');
    }
    function resume(n) {
      n.el.classList.remove('is-held');
      if (!n.timeout || n.timer) return;
      n.left = Math.min(Math.max(n.left, 1500), 3000); // saiu de cima: já leu; some logo, com um respiro
      start(n);
    }
    function start(n) {
      clearTimeout(n.timer);
      n.timer = null;
      if (!n.timeout) return;
      n.started = Date.now();
      n.el.style.setProperty('--notice-left', `${n.left}ms`);
      n.el.classList.remove('is-timing');
      void n.el.offsetWidth; // a barrinha do tempo começa de novo
      n.el.classList.add('is-timing');
      if (held) { n.el.classList.add('is-held'); return; } // conta quando o mouse sair
      n.timer = setTimeout(() => close(n, 'timeout'), n.left);
    }

    function render(n) {
      const o = n.opts;
      const kind = KINDS[o.kind] ? o.kind : 'info';
      n.el.className = `notice notice-${kind}${o.onClick ? ' is-clickable' : ''}${n.timeout ? '' : ' is-sticky'}`;
      n.el.setAttribute('role', KINDS[kind].role);
      n.icon.innerHTML = svg(kind);
      n.title.textContent = o.title || '';
      n.title.hidden = !o.title;
      n.text.textContent = o.text || '';
      n.text.hidden = !o.text;
      n.lines.replaceChildren(...(o.lines || []).slice(-3).map((line) => {
        const li = document.createElement('li');
        const who = document.createElement('b');
        who.textContent = line.name || '';
        if (line.color) who.style.color = line.color;
        li.append(who, document.createTextNode(` ${line.text || ''}`));
        return li;
      }));
      n.lines.hidden = !(o.lines && o.lines.length);
      // O botão que liga a barra (Atualizar): a barra nasce dele (o botão vira a barra).
      const wasBar = !n.bar.hidden;
      const primary = !n.actions.hidden && n.el.isConnected ? n.actions.querySelector('.btn-primary') : null;
      const from = primary ? primary.getBoundingClientRect() : null;
      const fromRadius = primary ? getComputedStyle(primary).borderTopLeftRadius : '';
      n.actions.replaceChildren(...(o.actions || []).map((a) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `btn btn-sm${a.primary ? ' btn-primary' : ''}`;
        b.textContent = a.label;
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          if (a.run?.() !== false) close(n, 'action');
        });
        return b;
      }));
      n.actions.hidden = !(o.actions && o.actions.length);
      // progress: de 0 a 100; true: trabalhando, sem saber quanto falta.
      const busy = o.progress === true;
      const p = !busy && typeof o.progress === 'number' ? Math.max(0, Math.min(100, o.progress)) : null;
      n.bar.hidden = p == null && !busy;
      n.bar.classList.toggle('is-busy', busy);
      n.bar.firstElementChild.style.width = busy ? '' : `${p || 0}%`;
      if (from && !wasBar && !n.bar.hidden && !reduced() && n.bar.animate) morphFrom(n.bar, from, fromRadius);
    }
    // A barra começa do tamanho e do lugar do botão e encolhe até o dela.
    function morphFrom(bar, from, radius) {
      const to = bar.getBoundingClientRect();
      if (!to.width || !to.height || !from.width || !from.height) return;
      const dx = from.left - to.left, dy = from.top + from.height / 2 - (to.top + to.height / 2);
      const sx = from.width / to.width, sy = from.height / to.height;
      // O canto do botão, desfeito da escala (senão vira um canto esticado).
      const r = parseFloat(radius) || 8;
      bar.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, transformOrigin: 'left center', borderRadius: `${r / sx}px / ${r / sy}px`, opacity: 0.85 },
        { transform: 'none', transformOrigin: 'left center', opacity: 1 },
      ], { duration: 320, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' });
    }

    function order(n) {
      const rank = KINDS[n.opts.kind]?.rank ?? 0;
      // Os mais importantes em cima; no mesmo nível, o mais novo em cima.
      const before = [...root.children].find((el) => {
        const other = el._notice;
        if (!other || other === n) return false;
        const r = KINDS[other.opts.kind]?.rank ?? 0;
        return r < rank || (r === rank && other.seq < n.seq);
      });
      // Já no lugar: não mexe (mover de novo recomeçaria a animação de entrada).
      if (n.el.isConnected && (before ? n.el.nextElementSibling === before : n.el === root.lastElementChild)) return;
      if (before) root.insertBefore(n.el, before); else root.append(n.el);
    }

    function trim() {
      const live = [...all.values()].filter((n) => !n.leaving);
      if (live.length <= MAX) return;
      // Sai o de menos prioridade, o mais antigo, entre os que somem sozinhos.
      const out = live.filter((n) => n.timeout).sort((a, b) => ((KINDS[a.opts.kind]?.rank ?? 0) - (KINDS[b.opts.kind]?.rank ?? 0)) || a.seq - b.seq);
      for (const n of out.slice(0, live.length - MAX)) close(n, 'code');
    }

    function close(n, reason = 'code') {
      if (!n || n.leaving) return;
      n.leaving = true;
      clearTimeout(n.timer);
      if (all.get(n.id) === n) all.delete(n.id);
      const done = () => n.el.remove();
      if (reduced()) done();
      else { n.el.classList.add('is-leaving'); setTimeout(done, 200); }
      if (!all.size || ![...all.values()].some((x) => !x.leaving)) hold(false);
      try { n.opts.onClose?.(reason); } catch (err) { console.warn('[Avisos]', err); }
    }

    function show(opts = {}) {
      const id = opts.id || `n${++seq}`;
      let n = all.get(id);
      if (n) {
        n.opts = { ...opts };
      } else {
        n = { id, opts: { ...opts }, timer: null, left: 0, started: 0 };
        n.el = document.createElement('div');
        n.el._notice = n;
        n.icon = document.createElement('span');
        n.icon.className = 'notice-icon';
        const body = document.createElement('div');
        body.className = 'notice-body';
        n.title = document.createElement('strong');
        n.title.className = 'notice-title';
        n.text = document.createElement('p');
        n.text.className = 'notice-text';
        n.lines = document.createElement('ul');
        n.lines.className = 'notice-lines';
        n.actions = document.createElement('div');
        n.actions.className = 'notice-actions';
        n.bar = document.createElement('span');
        n.bar.className = 'notice-progress';
        n.bar.append(document.createElement('span'));
        body.append(n.title, n.text, n.lines, n.actions, n.bar);
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'notice-close';
        x.setAttribute('aria-label', __('Fechar'));
        x.dataset.tip = __('Fechar');
        x.innerHTML = svg('close');
        x.addEventListener('click', (e) => { e.stopPropagation(); close(n, 'user'); });
        const clock = document.createElement('span');
        clock.className = 'notice-clock';
        n.el.append(n.icon, body, x, clock);
        n.el.addEventListener('click', (e) => {
          if (!n.opts.onClick || e.target.closest('button, a')) return;
          if (n.opts.onClick() !== false) close(n, 'click');
        });
        all.set(id, n);
      }
      n.seq = ++seq;
      const kind = KINDS[n.opts.kind] ? n.opts.kind : 'info';
      n.timeout = (n.opts.timeout != null ? Math.max(0, Number(n.opts.timeout) || 0) : KINDS[kind].timeout) * scale;
      n.left = n.timeout;
      render(n);
      order(n);
      if (!n.el.isConnected) root.append(n.el);
      start(n);
      trim();
      place();
      return {
        id,
        update: (more) => { if (all.get(id) === n) { n.opts = { ...n.opts, ...more }; render(n); } },
        close: () => close(n, 'code'),
        get open() { return all.get(id) === n; },
      };
    }

    return {
      show,
      close: (id) => close(all.get(id), 'code'),
      get: (id) => all.get(id) || null,
      // Muda o que está na tela sem mexer na ordem nem no tempo (o progresso, por exemplo).
      update: (id, more) => { const n = all.get(id); if (!n) return false; n.opts = { ...n.opts, ...more }; render(n); return true; },
      place,
      // Configurações › Notificações: o canto e o tempo na tela (vale para os próximos).
      configure(next) { at = /^(top|bottom)-(left|right)$/.test(next.at) ? next.at : at; scale = next.scale > 0 ? next.scale : scale; place(); },
      get element() { return root; },
    };
  }

  window.WssNotices = { create };
})();

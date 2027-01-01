// O mouse das outras pessoas pelo app: na sala, nas Configurações, na Galeria e nas Cenas.
// Cada janela tem um "lado" (side): diz o que está à vista, manda onde o mouse está e desenha o dos
// outros. A posição vai presa ao que está embaixo do mouse (a mensagem, o print, o botão), então vale
// com janelas, colunas e rolagens diferentes. Todos os lados falam com a central (hub), na sala, que
// fala com o servidor (server/here.js).
//
//   WssHere.hub({ socket, who(id) -> pessoa, prefs() -> { share, see } }) -> { port(tipo, ouvir) -> { post, close }, refresh(), repaint(), state() }
//     pessoa: { name, letter, color, ink, photo, style }
//   WssHere.side({ connect(ouvir) -> post, views() -> [lugares], place(alvo) -> lugar, rules, find, root, host, skip, ground }) -> { close, flush, state }
//     rules: [{ p, sel, key(el), find(key), at, within, missing, list }] elementos que se repetem (listas): o
//       nome deles é igual para todos; within: a lista em volta (no vão, vale o mais perto); missing: 1 ou
//       -1 se o elemento não está na tela mas fica para baixo ou para cima (de list()); at(el): o que mede
//     ground(alvo, y): o chão da data festiva, igual para todos (js/snow.js), se o mouse está nele
(function () {
  const EVERY = 50; // ms entre as posições
  const STILL = 15000; // parado há isso: fica apagadinho
  const EDGE = 20; // px da borda até o pontinho

  // ---------- a central, na sala ----------
  function hub({ socket, who, prefs }) {
    const ports = new Set(), mice = new Map(); // id -> a última posição
    let sent = '', active = null, timer = null;
    const covered = () => [...ports].some((p) => p.kind === 'config' && p.views.length);
    const viewsOf = (port) => (port.kind === 'room' && covered() ? [] : port.views);
    function publish() {
      clearTimeout(timer); timer = null;
      const list = prefs().see ? [...new Set([...ports].flatMap(viewsOf))] : [], text = list.join('\n');
      if (text !== sent || !list.length) { if (text !== sent) socket.emit('here:views', list); sent = text; }
    }
    const later = () => { if (!timer) timer = setTimeout(publish, 60); };
    // Um lado só recebe o que está à vista nele.
    function tell(port, id) {
      const m = mice.get(id), on = Boolean(m && prefs().see && viewsOf(port).includes(m.at));
      if (on) { const person = who(id); if (person) port.send({ t: 'mouse', ...m, id, who: person }); port.shown.add(id); } else if (port.shown.delete(id)) port.send({ t: 'gone', id });
    }
    const tellAll = () => { for (const port of ports) for (const id of new Set([...mice.keys(), ...port.shown])) tell(port, id); };
    function leave(port) { if (active !== port) return; active = null; socket.emit('here', { gone: true }); }
    function send(port) {
      const m = port.last;
      if (!m || !prefs().share || !viewsOf(port).includes(m.at)) { leave(port); return; }
      active = port;
      socket.emit('here', { at: m.at, k: m.k, x: m.x, y: m.y, fx: m.fx, fy: m.fy });
    }
    // As Configurações fecharam com o mouse já parado na sala: vale a posição que ficou esperando.
    function resume() { if (!active) for (const port of ports) if (port.last && viewsOf(port).includes(port.last.at)) { send(port); return; } }
    socket.on('here', (msg) => {
      if (!msg || typeof msg.id !== 'string') return;
      if (msg.gone) mice.delete(msg.id); else mice.set(msg.id, msg);
      for (const port of ports) tell(port, msg.id);
    });
    // Trocou de sala: os mouses da antiga somem; os da nova chegam logo depois.
    socket.on('room:moved', () => { mice.clear(); tellAll(); });
    // A conexão caiu: o servidor precisa saber de novo.
    socket.on('disconnect', () => { mice.clear(); sent = '\0'; active = null; tellAll(); });
    return {
      port(kind, listen) {
        const port = { kind, views: [], shown: new Set(), last: null, send(msg) { try { listen(msg); } catch { ports.delete(port); later(); } } };
        ports.add(port);
        return {
          post(msg) {
            if (!msg || !ports.has(port)) return;
            if (msg.t === 'views') {
              port.views = Array.isArray(msg.list) ? msg.list.filter((v) => typeof v === 'string').slice(0, 8) : [];
              if (!port.views.length) port.last = null;
              if (!viewsOf(port).length) leave(port);
              if (kind === 'config') for (const other of ports) if (!viewsOf(other).length) leave(other);
              resume(); later(); tellAll();
            } else if (msg.t === 'move') {
              port.last = msg; send(port);
            } else if (msg.t === 'gone') { port.last = null; leave(port); }
          },
          close() { leave(port); ports.delete(port); resume(); later(); tellAll(); },
        };
      },
      // Entrou (again: o servidor não sabe de nada ainda) ou mudou uma opção (hide: parou de mostrar o seu).
      refresh({ again = false, hide = false } = {}) { if (again) sent = '\0'; if (hide) { active = null; socket.emit('here', { gone: true }); } later(); tellAll(); },
      repaint: () => { for (const port of ports) for (const id of port.shown) tell(port, id); }, // mudou o perfil de alguém
      state: () => ({ mice: [...mice.values()], ports: [...ports].map((p) => ({ kind: p.kind, views: viewsOf(p), shown: [...p.shown] })) }),
    };
  }

  // ---------- uma janela ----------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const scrolls = (el) => el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY);
  function paint(node, who) {
    node.style.setProperty('--c', who.color); node.style.setProperty('--ink', who.ink);
    const face = node.querySelector('.cursor-badge, .here-face');
    face.textContent = who.photo ? '' : who.letter; face.style.backgroundImage = who.photo ? `url("${who.photo}")` : '';
    // A setinha que a pessoa escolheu, sem rastro nem efeito.
    if (node.classList.contains('here-mouse') && window.WssFx) window.WssFx.applyCursor(node, { ...who.style, aura: 'none', voice: 'none', trail: 'none' });
  }

  function side({ connect, views, place, rules = [], find = () => null, root = () => ({ left: 0, top: 0, width: innerWidth, height: innerHeight }), host = () => document.body, skip = () => false, ground = () => null }) {
    const people = new Map(); // id -> { msg, who, node, dot, x, y, at, seen }
    let layer = null, raf = 0, last = null, sentAt = 0, timer = null, shown = '', closed = false, inside = false;
    const post = connect((msg) => {
      if (closed || !msg) return;
      if (msg.t === 'gone') drop(msg.id); else if (msg.t === 'mouse') put(msg);
    });

    // ---------- o meu mouse ----------
    const box = (el) => (el.getBoundingClientRect ? el.getBoundingClientRect() : el);
    const frac = (v, from, size) => clamp(Math.round(((v - from) / (size || 1)) * 10000) / 10000, -9, 10);
    const on = (k, r, x, y) => ({ k, x: frac(x, r.left, r.width), y: frac(y, r.top, r.height) });
    // No vão de uma lista, o item mais perto: a posição sai um pouco para fora dele.
    function nearest(rule, list, x, y) {
      let best = null, far = Infinity;
      for (const el of list.querySelectorAll(rule.sel)) {
        const r = el.getBoundingClientRect(); if (!r.width || r.bottom < -200 || r.top > innerHeight + 200) continue;
        const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)); if (d < far) { far = d; best = el; }
      }
      return best;
    }
    function anchor(target, x, y) {
      const land = ground(target, y); if (land) return on('@', land, x, y);
      for (let node = target; node && node.nodeType === 1 && node !== document.body && node !== document.documentElement; node = node.parentElement) {
        for (const rule of rules) {
          let el = rule.sel && node.matches(rule.sel) ? node : null;
          if (!el && rule.within && node.matches(rule.within)) el = nearest(rule, node, x, y);
          const key = el && rule.key(el);
          if (key !== null && key !== undefined && key !== '' && key !== false && el) return on(`${rule.p}:${key}`, box(rule.at ? rule.at(el) : el), x, y);
        }
        if (!node.id) continue;
        const r = node.getBoundingClientRect();
        // O que rola: conta pelo conteúdo, não pelo pedaço à vista.
        if (scrolls(node)) return { k: `~${node.id}`, x: frac(x, r.left, r.width), y: frac(y, r.top - node.scrollTop, node.scrollHeight) };
        if (r.width < innerWidth * 0.92 || r.height < innerHeight * 0.6) return on(`#${node.id}`, r, x, y);
      }
      return on('', root(), x, y);
    }
    function flush() {
      clearTimeout(timer); timer = null;
      if (!last || closed) return;
      sentAt = performance.now();
      const { x, y } = last, target = document.elementFromPoint(x, y);
      if (!target || skip(target)) { leave(); return; }
      const at = place(target); if (!at) { leave(); return; }
      const r = root(), part = (v, from, size) => clamp(Math.round(((v - from) / (size || 1)) * 10000) / 10000, 0, 1);
      inside = true;
      post({ t: 'move', at, ...anchor(target, x, y), fx: part(x, r.left, r.width), fy: part(y, r.top, r.height) });
    }
    const soon = () => { if (!timer) timer = setTimeout(flush, Math.max(0, EVERY - (performance.now() - sentAt))); };
    function leave() { if (!inside) return; inside = false; post({ t: 'gone' }); }
    const onMove = (e) => { if (e.pointerType === 'touch') return; last = { x: e.clientX, y: e.clientY }; soon(); };
    const onScroll = () => { if (last && inside) soon(); };
    const onOver = (e) => { if (e.target?.tagName === 'IFRAME') leave(); }; // dentro de outra página, o mouse não é visto
    const onOut = (e) => { if (!e.relatedTarget) { last = null; clearTimeout(timer); timer = null; leave(); } };
    document.addEventListener('pointermove', onMove, { capture: true, passive: true });
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    document.documentElement.addEventListener('pointerleave', onOut);
    document.addEventListener('mouseout', onOut);
    document.addEventListener('mouseover', onOver, { passive: true });

    // ---------- o que está à vista aqui ----------
    function look() {
      if (closed) return;
      const list = document.hidden ? [] : views().filter(Boolean), text = list.join('\n');
      if (text !== shown) { shown = text; post({ t: 'views', list }); if (!list.length) { last = null; inside = false; } else if (last) soon(); }
      if (layer && layer.parentNode !== host()) host().append(layer);
    }
    const watch = setInterval(look, 250);
    document.addEventListener('visibilitychange', look);
    queueMicrotask(look);

    // ---------- o mouse dos outros ----------
    function put(msg) {
      let c = people.get(msg.id);
      if (!c) {
        if (!layer) { layer = document.createElement('div'); layer.className = 'here-layer'; layer.setAttribute('aria-hidden', 'true'); host().append(layer); }
        const node = document.createElement('div'), dot = document.createElement('div'), badge = document.createElement('span'), face = document.createElement('span'), point = document.createElement('span');
        node.className = 'here-mouse'; dot.className = 'here-dot'; badge.className = 'cursor-badge'; face.className = 'here-face'; point.className = 'here-point';
        node.append(badge); dot.append(point, face); node.hidden = dot.hidden = true; layer.append(dot, node);
        c = { node, dot, point, look: '' }; people.set(msg.id, c);
      }
      const look = JSON.stringify(msg.who); if (look !== c.look) { c.look = look; paint(c.node, msg.who); paint(c.dot, msg.who); }
      // Mudou de elemento: continua de onde estava na tela, sem pular.
      if (c.msg && c.msg.k !== msg.k && c.px !== undefined) { const r = locate(msg.k); if (r?.box?.width) { c.x = (c.px - r.box.left) / r.box.width; c.y = (c.py - r.box.top) / r.box.height; } else c.x = undefined; }
      if (c.x === undefined || !c.msg || c.msg.at !== msg.at) { c.x = msg.x; c.y = msg.y; c.fx = msg.fx; c.fy = msg.fy; }
      c.msg = msg; c.moved = performance.now(); c.node.dataset.name = c.dot.dataset.name = msg.who.name;
      if (!raf) raf = requestAnimationFrame(frame);
    }
    function drop(id) { const c = people.get(id); if (!c) return; people.delete(id); c.node.remove(); c.dot.remove(); if (!people.size) { cancelAnimationFrame(raf); raf = 0; layer?.remove(); layer = null; } }
    // Onde está o elemento aqui: { box, el } ou { way: 1 | -1 } (não está na tela, mas fica para lá).
    function locate(k) {
      if (k === '') return { box: root() };
      if (k === '@') { const land = ground(); return land && { box: land }; }
      if (k[0] === '#' || k[0] === '~') {
        const el = document.getElementById(k.slice(1)); if (!el) return null;
        const r = el.getBoundingClientRect(); if (!r.width && !r.height) return null;
        return k[0] === '#' ? { box: r, el } : { box: { left: r.left, top: r.top - el.scrollTop, width: r.width, height: el.scrollHeight }, el, inner: true };
      }
      const i = k.indexOf(':'), rule = rules.find((o) => o.p === k.slice(0, i)), key = k.slice(i + 1); if (!rule) { const v = find(k); return v && { box: box(v), el: v.nodeType ? v : null }; }
      const el = rule.find(key);
      if (el) { const r = box(el); return r.width || r.height ? { box: r, el: el.nodeType ? el : null } : null; }
      const way = rule.missing?.(key); return way ? { way, el: rule.list?.() || null } : { hidden: true };
    }
    // O pedaço à vista de quem rola em volta do elemento.
    function clip(el, inner) {
      const out = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      for (let node = inner ? el : el?.parentElement; node && node !== document.body; node = node.parentElement) if (scrolls(node)) { const r = node.getBoundingClientRect(); out.left = Math.max(out.left, r.left); out.top = Math.max(out.top, r.top); out.right = Math.min(out.right, r.right); out.bottom = Math.min(out.bottom, r.bottom); break; }
      return out;
    }
    function frame(now) {
      raf = people.size ? requestAnimationFrame(frame) : 0;
      const dots = [];
      for (const c of people.values()) {
        const { msg } = c, r = locate(msg.k), k = 0.32; let x, y, area = null;
        c.x += (msg.x - c.x) * k; c.y += (msg.y - c.y) * k; c.fx += (msg.fx - c.fx) * k; c.fy += (msg.fy - c.fy) * k;
        const still = now - c.moved > STILL; c.node.classList.toggle('is-still', still); c.dot.classList.toggle('is-still', still);
        if (r?.hidden) { c.node.hidden = c.dot.hidden = true; c.px = undefined; continue; }
        if (r?.way) { area = clip(r.el, true); x = area.left + (area.right - area.left) * c.fx; y = r.way > 0 ? area.bottom + 400 : area.top - 400; }
        else if (r) { x = r.box.left + c.x * r.box.width; y = r.box.top + c.y * r.box.height; area = clip(r.el, r.inner); }
        else { const w = root(); x = w.left + c.fx * w.width; y = w.top + c.fy * w.height; area = clip(null); } // não existe aqui: na mesma altura da janela
        c.px = x; c.py = y;
        const out = x < area.left - 4 || x > area.right + 4 || y < area.top - 4 || y > area.bottom + 4;
        c.node.hidden = out; c.dot.hidden = !out;
        if (!out) { c.node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`; continue; }
        const dx = clamp(x, area.left + EDGE, Math.max(area.left + EDGE, area.right - EDGE)), dy = clamp(y, area.top + EDGE, Math.max(area.top + EDGE, area.bottom - EDGE));
        dots.push({ c, x: dx, y: dy, a: Math.atan2(y - dy, x - dx) });
      }
      // Dois na mesma borda: um do lado do outro.
      dots.sort((a, b) => a.x - b.x);
      dots.forEach((d, i) => { for (let n = 0; n < i; n += 1) if (Math.abs(dots[n].x - d.x) < 30 && Math.abs(dots[n].y - d.y) < 30) d.x = dots[n].x + 30; d.c.dot.style.transform = `translate(${d.x.toFixed(1)}px, ${d.y.toFixed(1)}px)`; d.c.point.style.transform = `rotate(${d.a.toFixed(3)}rad)`; });
    }
    function close() {
      if (closed) return; leave(); post({ t: 'views', list: [] }); closed = true;
      clearInterval(watch); clearTimeout(timer); cancelAnimationFrame(raf);
      document.removeEventListener('pointermove', onMove, { capture: true }); document.removeEventListener('scroll', onScroll, { capture: true }); document.documentElement.removeEventListener('pointerleave', onOut); document.removeEventListener('mouseout', onOut); document.removeEventListener('mouseover', onOver); document.removeEventListener('visibilitychange', look);
      layer?.remove(); layer = null; people.clear();
    }
    return { close, look, state: () => ({ views: shown ? shown.split('\n') : [], people: [...people].map(([id, c]) => ({ id, k: c.msg.k, at: c.msg.at, x: c.px, y: c.py, mouse: !c.node.hidden, dot: !c.dot.hidden })) }) };
  }
  window.WssHere = Object.freeze({ hub, side });
})();

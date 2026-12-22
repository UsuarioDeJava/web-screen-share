// Mensagens diretas na sala (só com contas): a lista das conversas na lateral e a escolha de
// com quem falar. A conversa em si é o chat de sempre, aberto no meio da tela como um canal de
// texto (app.js), com o id dela (d_...) no lugar do da sala.
//   WssDirect.create({ socket, open(id), face(nome) -> elemento, icon(nome) -> elemento, toast(texto), changed(), closeMenus() })
//   -> { enabled, is(id), get(id), names(), load(lista), clear(), block(aberta) -> elemento, badge(id) -> elemento, start(nick) }
(() => {
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
  const is = (id) => typeof id === 'string' && id.startsWith('d_');
  const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

  function create({ socket, open, face, icon, toast, changed = () => {} }) {
    const talks = new Map(); // id -> { id, name, online, last, unread, gone, avatar, color, hue }
    const badges = new Map(); // id -> onde vão as não lidas
    let enabled = false;
    let picker = null;
    const sorted = () => [...talks.values()].sort((a, b) => b.last - a.last || a.name.localeCompare(b.name));

    function put(talk) {
      if (!talk || !is(talk.id)) return;
      talks.set(talk.id, talk);
    }
    function load(list) {
      enabled = Array.isArray(list);
      talks.clear();
      for (const talk of list || []) put(talk);
      closePicker();
    }
    socket.on('direct:update', (talk) => { if (!enabled) return; put(talk); changed(talk); });
    socket.on('direct:list', (list) => { if (!enabled || !Array.isArray(list)) return; for (const talk of list) put(talk); changed(null); });

    async function start(name) {
      const res = await new Promise((resolve) => socket.timeout(8000).emit('direct:open', { name }, (err, value) => resolve(err ? null : value)));
      if (!res?.ok) { toast(res?.error || __('Não foi possível abrir a conversa. Tente de novo.')); return; }
      put(res.talk);
      changed(res.talk);
      open(res.talk.id);
    }

    // ---------- na lateral ----------
    function personFace(talk) {
      const box = el('span', 'direct-face');
      box.append(face(talk.name));
      if (talk.online) box.append(el('span', 'direct-online'));
      return box;
    }
    function block(current) {
      badges.clear();
      const section = el('section', 'room text-channels direct-talks');
      const title = el('h3', 'text-channels-title direct-title');
      const add = el('button', 'icon-btn direct-new');
      add.type = 'button';
      add.append(icon('plus'));
      add.dataset.tip = __('Nova conversa');
      add.setAttribute('aria-label', __('Nova conversa'));
      add.setAttribute('aria-haspopup', 'dialog');
      add.setAttribute('aria-expanded', String(Boolean(picker)));
      add.addEventListener('click', (e) => { e.stopPropagation(); if (picker) closePicker(); else openPicker(add); });
      title.append(el('span', null, __('Mensagens diretas')), add);
      section.append(title);
      for (const talk of sorted()) {
        if (!talk.last && talk.id !== current) continue; // aberta e sem mensagem: só enquanto está na tela
        const item = el('button', talk.id === current ? 'text-channel direct-talk is-open' : 'text-channel direct-talk');
        item.type = 'button';
        item.dataset.room = talk.id;
        item.setAttribute('aria-pressed', String(talk.id === current));
        item.setAttribute('aria-label', talk.online ? __('Conversa com {name}, na sala', { name: talk.name }) : __('Conversa com {name}', { name: talk.name }));
        const badge = el('span', 'room-unread');
        item.append(personFace(talk), el('span', 'room-name-text', talk.name), badge);
        item.addEventListener('click', () => open(talk.id));
        badges.set(talk.id, item);
        section.append(item);
      }
      return section;
    }

    // ---------- com quem falar ----------
    function closePicker() {
      if (!picker) return;
      const { box, away, anchor } = picker;
      picker = null;
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', closePicker);
      if (anchor.isConnected) anchor.setAttribute('aria-expanded', 'false');
      if (window.WssMotion) window.WssMotion.leave(box); else box.remove();
    }
    async function openPicker(anchor) {
      closePicker();
      const box = el('div', 'direct-picker motion-pop');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', __('Nova conversa'));
      const input = el('input');
      input.placeholder = __('Com quem você quer falar?');
      input.setAttribute('aria-label', __('Com quem você quer falar?'));
      input.autocomplete = 'off';
      const list = el('ul', 'direct-people');
      box.append(input, list);
      document.body.append(box);
      const away = (e) => { if (!box.contains(e.target) && !e.target.closest?.('.direct-new')) closePicker(); };
      picker = { box, away, anchor };
      anchor.setAttribute('aria-expanded', 'true');
      const r = anchor.getBoundingClientRect();
      const place = () => {
        box.style.left = `${Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, r.left))}px`;
        box.style.top = `${Math.max(8, Math.min(innerHeight - box.offsetHeight - 8, r.bottom + 6))}px`;
      };
      place();
      document.addEventListener('pointerdown', away, true);
      window.addEventListener('resize', closePicker);
      input.focus();
      let people = [];
      const pick = (name) => { closePicker(); start(name); };
      function render() {
        const q = fold(input.value.trim());
        const found = people.filter((p) => fold(p.name).includes(q));
        list.replaceChildren(...found.map((p) => {
          const li = el('li');
          const b = el('button', 'direct-person');
          b.type = 'button';
          b.append(personFace(p), el('span', 'room-name-text', p.name));
          b.addEventListener('click', () => pick(p.name));
          li.append(b);
          return li;
        }));
        if (!found.length) list.append(el('li', 'direct-none', people.length ? __('Ninguém com esse nome.') : __('Ainda não há outras contas neste servidor.')));
      }
      input.addEventListener('input', render);
      box.addEventListener('keydown', (e) => {
        const all = [...list.querySelectorAll('button')], at = all.indexOf(document.activeElement);
        if (e.key === 'Escape') { e.stopPropagation(); closePicker(); anchor.focus(); }
        else if (e.key === 'Enter' && document.activeElement === input) { e.preventDefault(); all[0]?.click(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); all[Math.min(at + 1, all.length - 1)]?.focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (at <= 0) input.focus(); else all[at - 1].focus(); }
      });
      const res = await new Promise((resolve) => socket.timeout(8000).emit('direct:people', {}, (err, value) => resolve(err ? null : value)));
      if (picker?.box !== box) return;
      people = Array.isArray(res?.people) ? res.people : [];
      for (const p of people) if (!known.has(p.name)) known.set(p.name, p);
      changed(null, { render: false });
      render();
      place();
    }
    // A foto e a cor de quem está fora ou em outra sala, para o chat pintar pelo nome.
    const known = new Map();
    return { load, clear: () => load(null), get enabled() { return enabled; }, is, get: (id) => talks.get(id) || null,
      people: () => [...known.values(), ...talks.values()], list: sorted, block, badge: (id) => badges.get(id) || null, start, choose: openPicker };
  }
  window.WssDirect = Object.freeze({ create, is });
})();

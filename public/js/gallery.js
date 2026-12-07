// Galeria: os clipes e prints das pastas de quem está na sala (só quem usa o app tem pasta).
// A sua vem direto do seu app (wss-gallery://); a dos outros, pelo servidor da sala, que pede
// ao app da pessoa só o pedaço que o player vai tocar (nada fica guardado no servidor).
// No app, também responde à sala quando alguém abre a sua galeria (gallery:list e
// gallery:read) e faz as miniaturas que faltam.
//   WssGallery.create({ socket, me(), users(), button, showToast, openSettings, share(item, owner) })
//     -> { open(ownerId?, itemId?), announce(), close() }
(() => {
  const ICON = {
    clip: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/>',
    print: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    share: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6M9 10h6"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const iconEl = (name) => { const s = el('span', 'icon'); s.innerHTML = svg(name); return s; };
  const pad = (n) => String(n).padStart(2, '0');
  const MOMENT = /^(?:(.*)_)?(\d{2})-(\d{2})-(\d{2})_(\d{2})-(\d{2})$/;
  const SELF = 'self';

  function duration(s) {
    if (!Number.isFinite(s)) return '';
    const t = Math.max(0, Math.round(s));
    return t >= 3600 ? `${Math.floor(t / 3600)}:${pad(Math.floor(t / 60) % 60)}:${pad(t % 60)}` : `${Math.floor(t / 60)}:${pad(t % 60)}`;
  }
  function bytes(n) {
    if (!Number.isFinite(n)) return '';
    return n >= 1024 * 1024 * 1024 ? `${(n / 1024 / 1024 / 1024).toFixed(1).replace('.', ',')} GB` : n >= 1024 * 1024 ? `${Math.round(n / 1024 / 1024)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
  }
  const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  function dayLabel(t) {
    const today = dayStart(Date.now());
    const day = dayStart(t);
    if (day === today) return 'Hoje';
    if (day === today - 86400000) return 'Ontem';
    return new Date(t).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  const timeLabel = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const dateTimeLabel = (t) => new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  // A pasta do Salvar todos: "Fortnite_07-12-26_10-42" -> "Fortnite · 07/12/26 10:42".
  function momentLabel(folder) {
    const m = MOMENT.exec(folder);
    if (!m) return folder;
    return `${m[1] ? `${m[1]} · ` : ''}${m[2]}/${m[3]}/${m[4]} ${m[5]}:${m[6]}`;
  }

  function create({ socket, me, users, button, showToast, openSettings, share }) {
    const desktop = window.wssDesktop && typeof window.wssDesktop.galleryList === 'function' ? window.wssDesktop : null;

    // ---------- a janela ----------
    const dialog = el('dialog', 'dialog gallery-dialog');
    dialog.id = 'gallery-dialog';
    dialog.setAttribute('aria-labelledby', 'gallery-title');
    dialog.innerHTML = `
      <div class="gallery-card">
        <div class="gallery-head">
          <h3 id="gallery-title">Galeria</h3>
          <select id="gallery-owner" class="gallery-owner" aria-label="De quem"></select>
          <div class="gallery-tabs" role="tablist" aria-label="Tipo">
            <button type="button" role="tab" data-kind="clip" aria-selected="true">Clipes <span class="gallery-count"></span></button>
            <button type="button" role="tab" data-kind="print" aria-selected="false">Prints <span class="gallery-count"></span></button>
          </div>
          <button type="button" class="btn gallery-close">Fechar</button>
        </div>
        <div class="gallery-filters">
          <select id="gallery-game" aria-label="Jogo"></select>
          <select id="gallery-date" aria-label="Data"></select>
          <select id="gallery-person" aria-label="Quem aparece"></select>
        </div>
        <div class="gallery-body" tabindex="-1"></div>
        <div class="gallery-viewer" hidden>
          <div class="gallery-viewer-head">
            <div class="gallery-viewer-title"><b></b><span></span></div>
            <div class="gallery-viewer-actions"></div>
            <button type="button" class="icon-btn gallery-viewer-close" aria-label="Voltar para a galeria" data-tip="Voltar">${svg('close')}</button>
          </div>
          <div class="gallery-stage">
            <button type="button" class="icon-btn gallery-prev" aria-label="Anterior" data-tip="Anterior">${svg('left')}</button>
            <div class="gallery-media"></div>
            <button type="button" class="icon-btn gallery-next" aria-label="Próximo" data-tip="Próximo">${svg('right')}</button>
          </div>
          <p class="gallery-viewer-status" role="status"></p>
        </div>
      </div>`;
    document.body.append(dialog);
    const q = (sel) => dialog.querySelector(sel);
    const ownerSel = q('#gallery-owner');
    const gameSel = q('#gallery-game');
    const dateSel = q('#gallery-date');
    const personSel = q('#gallery-person');
    const body = q('.gallery-body');
    const viewer = q('.gallery-viewer');
    const media = q('.gallery-media');

    const state = { owner: null, kind: 'clip', items: [], token: null, loading: 0, viewing: null, ownFolders: null };

    // ---------- de onde vêm os arquivos ----------
    const isSelf = () => state.owner === SELF;
    const mediaUrl = (item, download = false) => (isSelf() ? `wss-gallery://media/${item.id}` : `/gallery/${state.token}/${item.id}/media${download ? '?download=1' : ''}`);
    const thumbUrl = (item) => (isSelf() ? `wss-gallery://thumb/${item.id}?v=${item.thumbV || 0}` : `/gallery/${state.token}/${item.id}/thumb`);
    const ownerName = () => (isSelf() ? me()?.name : users().get(state.owner)?.name) || '';

    function owners() {
      const list = [];
      if (desktop) list.push({ id: SELF, name: 'Você' });
      const myId = me()?.id;
      for (const u of users().values()) if (u.gallery && u.id !== myId && !u.bot && !u.kind) list.push({ id: u.id, name: u.name });
      return list.sort((a, b) => (a.id === SELF ? -1 : b.id === SELF ? 1 : a.name.localeCompare(b.name)));
    }
    function renderOwners() {
      const list = owners();
      ownerSel.replaceChildren(...list.map((o) => new Option(o.name, o.id)));
      if (state.owner && list.some((o) => o.id === state.owner)) ownerSel.value = state.owner;
      ownerSel.hidden = list.length < 2;
      return list;
    }

    async function load() {
      const ticket = ++state.loading;
      state.items = [];
      state.token = null;
      render('Carregando…');
      if (!state.owner) return render(desktop ? '' : 'Ninguém na sala com galeria agora.');
      try {
        if (isSelf()) {
          const r = await desktop.galleryList();
          if (ticket !== state.loading) return;
          state.ownFolders = r?.folders || null;
          state.items = r?.items || [];
          render();
          makeThumbs(state.items, true);
        } else {
          const r = await new Promise((resolve) => socket.timeout(15000).emit('gallery:list', { owner: state.owner }, (err, value) => resolve(err ? { error: 'Não foi possível abrir essa galeria agora.' } : value)));
          if (ticket !== state.loading) return;
          if (!r || r.error) return render(r?.error || 'Não foi possível abrir essa galeria agora.');
          state.token = r.token;
          state.items = r.items || [];
          render();
        }
      } catch {
        if (ticket === state.loading) render('Não foi possível abrir essa galeria agora.');
      }
    }

    // ---------- filtros e lista ----------
    function fillSelect(select, first, values, label = (v) => v) {
      const keep = select.value;
      select.replaceChildren(new Option(first, ''), ...values.map((v) => new Option(label(v), v)));
      select.value = values.includes(keep) ? keep : '';
      select.hidden = !values.length;
    }
    function filtered() {
      const ofKind = state.items.filter((i) => i.kind === state.kind);
      const game = gameSel.value;
      const person = personSel.value;
      const date = dateSel.value;
      const today = dayStart(Date.now());
      return ofKind.filter((i) => {
        if (game === '\u0000' ? i.game : game && i.game !== game) return false;
        if (person && !(i.people || []).includes(person)) return false;
        if (date === 'today' && i.savedAt < today) return false;
        if (/^\d+$/.test(date) && i.savedAt < today - (Number(date) - 1) * 86400000) return false;
        if (/^\d{4}-\d{2}$/.test(date)) { const d = new Date(i.savedAt); if (`${d.getFullYear()}-${pad(d.getMonth() + 1)}` !== date) return false; }
        return true;
      });
    }
    function render(message = '') {
      const ofKind = state.items.filter((i) => i.kind === state.kind);
      for (const tab of dialog.querySelectorAll('.gallery-tabs [role=tab]')) {
        const n = state.items.filter((i) => i.kind === tab.dataset.kind).length;
        tab.querySelector('.gallery-count').textContent = n ? String(n) : '';
        tab.setAttribute('aria-selected', String(tab.dataset.kind === state.kind));
      }
      const games = [...new Set(ofKind.map((i) => i.game).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      fillSelect(gameSel, 'Todos os jogos', games);
      if (games.length && ofKind.some((i) => !i.game)) gameSel.append(new Option('Sem jogo', '\u0000'));
      const months = [...new Set(ofKind.map((i) => { const d = new Date(i.savedAt); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }))].sort().reverse();
      const keepDate = dateSel.value;
      dateSel.replaceChildren(new Option('Qualquer data', ''), new Option('Hoje', 'today'), new Option('Últimos 7 dias', '7'), new Option('Últimos 30 dias', '30'),
        ...months.map((m) => new Option(new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }), m)));
      dateSel.value = [...dateSel.options].some((o) => o.value === keepDate) ? keepDate : '';
      dateSel.hidden = !ofKind.length;
      const people = [...new Set(ofKind.flatMap((i) => i.people || []))].sort((a, b) => a.localeCompare(b));
      fillSelect(personSel, 'Todas as pessoas', people);
      q('.gallery-filters').hidden = !ofKind.length;

      if (message || !state.owner) return body.replaceChildren(emptyState(message));
      if (isSelf() && state.ownFolders && !state.ownFolders[state.kind]) return body.replaceChildren(emptyState('', true));
      const list = filtered();
      if (!list.length) return body.replaceChildren(emptyState(ofKind.length ? 'Nada com esses filtros.' : state.kind === 'clip' ? 'Nenhum clipe ainda.' : 'Nenhum print ainda.'));
      // Os momentos do Salvar todos juntos; o resto, por dia.
      const groups = new Map();
      for (const item of list) {
        const key = item.folder ? `f:${item.folder}` : `d:${dayStart(item.savedAt)}`;
        if (!groups.has(key)) groups.set(key, { label: item.folder ? momentLabel(item.folder) : dayLabel(item.savedAt), moment: Boolean(item.folder), items: [], newest: 0 });
        const g = groups.get(key);
        g.items.push(item);
        g.newest = Math.max(g.newest, item.savedAt);
      }
      body.replaceChildren(...[...groups.values()].sort((a, b) => b.newest - a.newest).map((g) => {
        const section = el('section', 'gallery-group');
        const head = el('h4', g.moment ? 'gallery-group-head is-moment' : 'gallery-group-head');
        if (g.moment) head.append(iconEl('folder'));
        head.append(el('span', 'gallery-group-label', g.label), el('small', null, g.items.length === 1 ? '1 item' : `${g.items.length} itens`));
        const grid = el('div', 'gallery-grid');
        grid.append(...g.items.map(card));
        section.append(head, grid);
        return section;
      }));
    }
    function emptyState(message, noFolder = false) {
      const box = el('div', 'gallery-empty');
      if (noFolder || (!message && isSelf())) {
        box.append(el('p', null, `Escolha a pasta dos ${state.kind === 'clip' ? 'clipes' : 'prints'} em Configurações › Clipes e prints.`));
        const go = el('button', 'btn', 'Abrir Configurações');
        go.type = 'button';
        go.addEventListener('click', () => { close(); openSettings('clips'); });
        box.append(go);
        return box;
      }
      box.append(el('p', null, message || 'Ninguém na sala com galeria agora.'));
      return box;
    }
    function card(item) {
      const b = el('button', `gallery-item is-${item.kind}`);
      b.type = 'button';
      b.dataset.id = item.id;
      const who = (item.people || []).join(', ');
      b.setAttribute('aria-label', `${item.kind === 'clip' ? 'Clipe' : 'Print'}${who ? ` de ${who}` : ''}, ${dateTimeLabel(item.savedAt)}`);
      const thumb = el('span', 'gallery-thumb');
      if (item.thumb) {
        const img = el('img');
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.src = thumbUrl(item);
        img.addEventListener('error', () => { img.remove(); thumb.append(iconEl(item.kind)); }, { once: true });
        thumb.append(img);
      } else thumb.append(iconEl(item.kind));
      if (item.kind === 'clip' && Number.isFinite(item.seconds)) thumb.append(el('span', 'gallery-badge', duration(item.seconds)));
      const meta = el('span', 'gallery-meta');
      meta.append(el('b', null, who || item.game || (item.kind === 'clip' ? 'Clipe' : 'Print')), el('small', null, [who && item.game ? item.game : '', timeLabel(item.savedAt)].filter(Boolean).join(' · ')));
      b.append(thumb, meta);
      b.addEventListener('click', () => view(item.id));
      return b;
    }

    // ---------- ver um item ----------
    function view(id) {
      const list = filtered();
      const item = list.find((i) => i.id === id) || state.items.find((i) => i.id === id);
      if (!item) return;
      if (item.kind !== state.kind) { state.kind = item.kind; render(); }
      state.viewing = item.id;
      viewer.hidden = false;
      body.hidden = true;
      q('.gallery-filters').classList.add('is-viewing');
      const who = (item.people || []).join(', ');
      q('.gallery-viewer-title b').textContent = item.game || who || (item.kind === 'clip' ? 'Clipe' : 'Print');
      q('.gallery-viewer-title span').textContent = [item.game && who ? who : '', dateTimeLabel(item.savedAt), item.kind === 'clip' ? duration(item.seconds) : '', bytes(item.size)].filter(Boolean).join(' · ');
      q('.gallery-viewer-status').textContent = '';
      media.replaceChildren();
      if (item.kind === 'clip') {
        const v = el('video');
        v.controls = true;
        v.autoplay = true;
        v.playsInline = true;
        v.preload = 'metadata';
        v.src = mediaUrl(item);
        v.addEventListener('loadedmetadata', () => {
          if (isSelf() && Number.isFinite(v.duration) && !Number.isFinite(item.seconds)) { item.seconds = v.duration; desktop.galleryLearn({ id: item.id, seconds: v.duration, width: v.videoWidth, height: v.videoHeight }); }
        });
        v.addEventListener('error', () => { q('.gallery-viewer-status').textContent = isSelf() ? 'Não foi possível abrir este clipe.' : `Não foi possível tocar este clipe. Talvez ${ownerName()} tenha saído da sala.`; });
        media.append(v);
      } else {
        const img = el('img');
        img.alt = '';
        img.src = mediaUrl(item);
        img.addEventListener('error', () => { q('.gallery-viewer-status').textContent = 'Não foi possível abrir este print.'; });
        media.append(img);
      }
      // As ações: compartilhar no chat; a sua: abrir na pasta e apagar; de outra pessoa: baixar.
      const actions = q('.gallery-viewer-actions');
      actions.replaceChildren();
      if (share) {
        const sh = action('share', 'Compartilhar no chat', async () => {
          sh.disabled = true;
          try {
            await share(item, { name: ownerName(), thumbUrl: item.thumb ? thumbUrl(item) : null });
            q('.gallery-viewer-status').textContent = 'Compartilhado no chat.';
          } catch (err) {
            q('.gallery-viewer-status').textContent = err?.message || 'Não foi possível compartilhar.';
            sh.disabled = false;
          }
        });
        actions.append(sh);
      }
      if (isSelf()) {
        actions.append(action('folder', 'Abrir na pasta', () => desktop.galleryReveal(item.id)));
        const del = action('trash', 'Apagar', async () => {
          if (!del.classList.contains('is-confirm')) {
            del.classList.add('is-confirm');
            del.querySelector('.btn-label').textContent = 'Confirmar';
            setTimeout(() => { del.classList.remove('is-confirm'); del.querySelector('.btn-label').textContent = 'Apagar'; }, 4000);
            return;
          }
          try {
            await desktop.galleryRemove(item.id);
            const next = neighbor(1) || neighbor(-1);
            state.items = state.items.filter((i) => i.id !== item.id);
            render();
            if (next) view(next.id); else closeViewer();
          } catch { q('.gallery-viewer-status').textContent = 'Não foi possível apagar.'; }
        });
        del.classList.add('btn-danger-soft');
        actions.append(del);
      } else {
        const a = el('a', 'btn gallery-action');
        a.href = mediaUrl(item, true);
        a.download = item.name;
        a.append(iconEl('download'), el('span', 'btn-label', 'Baixar'));
        actions.append(a);
      }
      q('.gallery-prev').disabled = !neighbor(-1);
      q('.gallery-next').disabled = !neighbor(1);
    }
    function action(iconName, label, onClick) {
      const b = el('button', 'btn gallery-action');
      b.type = 'button';
      b.append(iconEl(iconName), el('span', 'btn-label', label));
      b.addEventListener('click', onClick);
      return b;
    }
    function neighbor(step) {
      const list = filtered();
      const at = list.findIndex((i) => i.id === state.viewing);
      return at < 0 ? null : list[at + step] || null;
    }
    function closeViewer() {
      for (const v of media.querySelectorAll('video')) { v.pause(); v.removeAttribute('src'); v.load(); }
      media.replaceChildren();
      state.viewing = null;
      viewer.hidden = true;
      body.hidden = false;
      q('.gallery-filters').classList.remove('is-viewing');
    }
    q('.gallery-prev').addEventListener('click', () => { const n = neighbor(-1); if (n) view(n.id); });
    q('.gallery-next').addEventListener('click', () => { const n = neighbor(1); if (n) view(n.id); });
    q('.gallery-viewer-close').addEventListener('click', closeViewer);
    q('.gallery-close').addEventListener('click', () => close());
    dialog.addEventListener('cancel', (e) => { if (state.viewing) { e.preventDefault(); closeViewer(); } });
    dialog.addEventListener('close', () => { closeViewer(); if (button) button.setAttribute('aria-expanded', 'false'); });
    dialog.addEventListener('keydown', (e) => {
      if (!state.viewing || e.target.closest('select, input')) return;
      if (e.key === 'ArrowLeft') { const n = neighbor(-1); if (n) { e.preventDefault(); view(n.id); } }
      if (e.key === 'ArrowRight') { const n = neighbor(1); if (n) { e.preventDefault(); view(n.id); } }
    });
    for (const tab of dialog.querySelectorAll('.gallery-tabs [role=tab]')) {
      tab.addEventListener('click', () => { closeViewer(); state.kind = tab.dataset.kind; render(); });
    }
    for (const select of [gameSel, dateSel, personSel]) select.addEventListener('change', () => render());
    ownerSel.addEventListener('change', () => { closeViewer(); state.owner = ownerSel.value; load(); });

    // ---------- abrir e fechar ----------
    async function open(ownerId = null, itemId = null) {
      const list = renderOwners();
      state.owner = ownerId && list.some((o) => o.id === ownerId) ? ownerId : state.owner && list.some((o) => o.id === state.owner) ? state.owner : list[0]?.id || null;
      if (ownerId === (me()?.id) && desktop) state.owner = SELF;
      renderOwners();
      if (!dialog.open) { dialog.showModal(); body.focus({ preventScroll: true }); }
      if (button) button.setAttribute('aria-expanded', 'true');
      closeViewer();
      await load();
      if (itemId) {
        if (state.items.some((i) => i.id === itemId)) view(itemId);
        else render('Esse item não está mais na galeria.');
      }
    }
    function close() { if (dialog.open) dialog.close(); }
    if (button) button.addEventListener('click', () => (dialog.open ? close() : open()));

    // ---------- miniaturas que faltam (no seu app) ----------
    let thumbRun = null;
    function makeThumbs(items, refresh) {
      if (!desktop || thumbRun) return;
      const todo = items.filter((i) => !i.thumb).slice(0, 40);
      if (!todo.length) return;
      thumbRun = (async () => {
        for (const item of todo) {
          const blob = await thumbOf(item).catch(() => null);
          if (!blob) continue;
          const ok = await desktop.galleryThumb({ id: item.id, data: new Uint8Array(await blob.arrayBuffer()) }).catch(() => false);
          if (!ok) continue;
          item.thumb = true;
          item.thumbV = Date.now();
          if (refresh && isSelf() && dialog.open) {
            const old = body.querySelector(`.gallery-item[data-id="${item.id}"]`);
            if (old) old.replaceWith(card(item));
          }
        }
      })().finally(() => { thumbRun = null; });
    }
    function draw(source, w, h) {
      const scale = Math.min(1, 480 / Math.max(1, w));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * scale));
      c.height = Math.max(1, Math.round(h * scale));
      c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
      return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.8));
    }
    function thumbOf(item) {
      const url = `wss-gallery://media/${item.id}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('demorou')), 15000);
        const done = (v) => { clearTimeout(timer); resolve(v); };
        if (item.kind === 'print') {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => draw(img, img.naturalWidth, img.naturalHeight).then(done, reject);
          img.onerror = () => { clearTimeout(timer); reject(new Error('imagem')); };
          img.src = url;
          return;
        }
        const v = document.createElement('video');
        v.crossOrigin = 'anonymous';
        v.muted = true;
        v.preload = 'auto';
        v.onloadedmetadata = () => {
          if (Number.isFinite(v.duration)) desktop.galleryLearn({ id: item.id, seconds: v.duration, width: v.videoWidth, height: v.videoHeight });
          if (Number.isFinite(v.duration) && !Number.isFinite(item.seconds)) item.seconds = v.duration;
          v.currentTime = Math.min(1, (Number.isFinite(v.duration) ? v.duration : 2) / 3);
        };
        v.onseeked = () => draw(v, v.videoWidth, v.videoHeight).then((b) => { v.removeAttribute('src'); v.load(); done(b); }, reject);
        v.onerror = () => { clearTimeout(timer); reject(new Error('vídeo')); };
        v.src = url;
      });
    }

    // ---------- a sua galeria para a sala (no app) ----------
    async function announce() {
      if (!desktop || !socket.connected) return;
      const f = await window.wssDesktop.captureFolders?.().catch(() => null);
      socket.emit('gallery:state', { on: Boolean(f && (f.clip || f.print)) });
    }
    if (desktop) {
      socket.on('gallery:list', async (_req, ack) => {
        if (typeof ack !== 'function') return;
        const r = await desktop.galleryList().catch(() => null);
        ack({ items: r?.items || [] });
        if (r?.items) makeThumbs(r.items, false);
      });
      socket.on('gallery:read', async (req, ack) => {
        if (typeof ack !== 'function') return;
        const r = await desktop.galleryRead(req || {}).catch(() => null);
        ack(r || { error: 'not-found' });
      });
      window.wssDesktop.onGalleryChanged?.(() => {
        announce();
        if (dialog.open && isSelf()) load();
      });
    }
    // Quem tem galeria mudou: atualiza a lista de pessoas da janela.
    function usersChanged() {
      if (!dialog.open) return;
      const list = renderOwners();
      if (state.owner && state.owner !== SELF && !list.some((o) => o.id === state.owner) && !state.viewing) { state.owner = list[0]?.id || null; renderOwners(); load(); }
    }

    return { open, close, announce, usersChanged, get isOpen() { return dialog.open; } };
  }

  window.WssGallery = Object.freeze({ create });
})();

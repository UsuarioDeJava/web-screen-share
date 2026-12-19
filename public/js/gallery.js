// Galeria: os clipes e prints das pastas de quem está na sala (só quem usa o app tem pasta).
// A sua vem direto do seu app (wss-gallery://); a dos outros, pelo servidor da sala, que pede
// ao app da pessoa só o pedaço que o player vai tocar (nada fica guardado no servidor).
// No app, também responde à sala quando alguém abre a sua galeria (gallery:list e
// gallery:read) e faz as miniaturas que faltam.
// A Galeria abre numa janela própria (gallery.html, como o editor de cenas), que usa a conexão
// da sala (window.wssGalleryHost). Sem pop-up (bloqueado ou tela de toque), abre por cima da sala.
//   WssGallery.create({ socket, me(), users(), button, showToast, openSettings, share(item, owner), saveFrame(frame), log(text, level) })
//     -> { open(ownerId?, itemId?, at?), announce(), usersChanged(), close(), isOpen,
//          track({ game, people, seconds, thumb, folder }) -> { progress(0 a 100), end() } | null }
//   track: o clipe que está sendo salvo aparece na sua galeria na hora, cinza e com quanto já
//   foi, até virar o arquivo de verdade.
//   WssGallery.createView({ host, windowed, onClose }) -> a tela (na sala ou na janela)
(() => {
  const ICON = {
    clip: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/>',
    print: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    share: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6M9 10h6"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    together: '<rect x="2" y="3" width="9" height="8" rx="1.5"/><rect x="13" y="3" width="9" height="8" rx="1.5"/><rect x="2" y="13" width="9" height="8" rx="1.5"/><path d="m15.5 14.5 5 2.5-5 2.5z" fill="currentColor"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  // A chave da sua galeria nesta execução do app (vem com a lista; o app recusa sem ela).
  let ownKey = '';
  const keep = (r) => { if (r && typeof r.key === 'string') ownKey = r.key; return r; };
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

  // A tela: lista, filtros e o item aberto. host: o que vem da sala (conexão, quem está nela,
  // a ponte do app, compartilhar, salvar o quadro...).
  function createView({ host, windowed = false, onClose = null }) {
    const { socket, me, users, desktop, openSettings, share } = host;
    const dialog = el(windowed ? 'div' : 'dialog', windowed ? 'gallery-page' : 'dialog gallery-dialog motion-dialog');
    dialog.id = 'gallery-dialog';
    if (!windowed) dialog.setAttribute('aria-labelledby', 'gallery-title');
    const isShown = () => (windowed ? true : dialog.open);
    queueMicrotask(() => window.WssMotion?.glide(dialog.querySelector('.gallery-tabs'), { kind: 'pill' }));
    dialog.innerHTML = `
      <div class="gallery-card">
        <div class="gallery-head">
          <h3 id="gallery-title">Galeria</h3>
          <select id="gallery-owner" class="gallery-owner" aria-label="De quem"></select>
          <div class="gallery-tabs" role="tablist" aria-label="Tipo">
            <button type="button" role="tab" data-kind="clip" aria-selected="true">Clipes <span class="gallery-count"></span></button>
            <button type="button" role="tab" data-kind="print" aria-selected="false">Prints <span class="gallery-count"></span></button>
            <button type="button" role="tab" data-kind="chat" aria-selected="false">Imagens do chat <span class="gallery-count"></span></button>
          </div>
          <button type="button" class="btn gallery-close">Fechar</button>
        </div>
        <div class="gallery-filters">
          <select id="gallery-game" aria-label="Jogo"></select>
          <select id="gallery-date" aria-label="Data"></select>
          <select id="gallery-person" aria-label="Quem aparece"></select>
        </div>
        <div class="gallery-body" tabindex="-1"></div>
        <div class="gallery-viewer" tabindex="-1" hidden>
          <div class="gallery-viewer-head">
            <div class="gallery-viewer-title"><b></b><span></span></div>
            <div class="gallery-viewer-actions"></div>
            <button type="button" class="icon-btn gallery-viewer-close" aria-label="Voltar para a galeria" data-tip="Voltar">${svg('close')}</button>
          </div>
          <div class="gallery-stage">
            <button type="button" class="icon-btn gallery-prev" aria-label="Anterior" data-tip="Anterior" data-tip-sub="Shift+P">${svg('left')}</button>
            <div class="gallery-media"></div>
            <button type="button" class="icon-btn gallery-next" aria-label="Próximo" data-tip="Próximo" data-tip-sub="Shift+N">${svg('right')}</button>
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

    const state = { owner: null, kind: 'clip', items: [], token: null, loading: 0, viewing: null, ownFolders: null, chat: null };
    let player = null; // o player do clipe aberto (clip-player.js)
    // Os prints: copiar e o menu do botão direito (image-tools.js), com o aviso na linha de baixo.
    const images = window.WssImageTools?.create({ doc: document, desktop, notify: (_kind, text) => { q('.gallery-viewer-status').textContent = text; } }) || null;
    const printItem = (item) => ({ url: mediaUrl(item), noun: 'imagem', title: (item.people || []).join(', ') || item.game || 'Print',
      stem: String(item.name || 'print').replace(/\.[^.]+$/, '') });
    let stale = false; // a sua pasta mudou com um item aberto: lê de novo ao voltar
    let shareMenu = null; // compartilhar do começo ou do momento
    function closeShareMenu() {
      if (!shareMenu) return;
      shareMenu.previousElementSibling?.setAttribute('aria-expanded', 'false');
      const menu = shareMenu;
      shareMenu = null;
      if (window.WssMotion) window.WssMotion.leave(menu); else menu.remove();
    }
    document.addEventListener('pointerdown', (e) => { if (shareMenu && !shareMenu.contains(e.target) && !shareMenu.previousElementSibling?.contains(e.target)) closeShareMenu(); }, true);

    // ---------- de onde vêm os arquivos ----------
    const isSelf = () => state.owner === SELF;
    // O tamanho no endereço: cortado, o arquivo muda e o player não usa o que já tinha guardado.
    const mediaUrl = (item, download = false) => (isSelf() ? `wss-gallery://media/${item.id}?v=${item.size || 0}&k=${ownKey}` : `/gallery/${state.token}/${item.id}/media${download ? '?download=1' : ''}`);
    // A voz da chamada do clipe (o WAV na pasta dele), quando tem.
    const voiceUrl = (item) => (!item.voice ? null : isSelf() ? `wss-gallery://voice/${item.id}?v=${item.size || 0}&k=${ownKey}` : `/gallery/${state.token}/${item.id}/voice`);
    const thumbUrl = (item) => (isSelf() ? `wss-gallery://thumb/${item.id}?v=${item.thumbV || 0}&k=${ownKey}` : `/gallery/${state.token}/${item.id}/thumb?v=${item.size || 0}`);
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

    // quiet: a sua pasta mudou; lê de novo sem esvaziar a lista (o clipe que chegava vira o
    // arquivo sem piscar).
    let reading = 0;
    async function load({ quiet = false } = {}) {
      const ticket = ++state.loading;
      if (!quiet) {
        state.items = [];
        state.token = null;
        render('Carregando…');
      }
      if (!state.owner) return render(desktop ? '' : 'Ninguém na sala com galeria agora.');
      try {
        if (isSelf()) {
          reading += 1;
          const began = performance.now();
          const r = keep(await desktop.list().finally(() => { reading -= 1; }));
          const secs = (performance.now() - began) / 1000;
          if (secs > 2) host.log?.(`Galeria: a sua pasta levou ${secs.toFixed(1).replace('.', ',')} s para ler (${(r?.items || []).length} itens).`, 'warn');
          if (ticket !== state.loading) return;
          state.ownFolders = r?.folders || null;
          state.items = r?.items || [];
          render();
          host.makeThumbs?.(state.items, (it) => { if (isSelf() && isShown()) { const old = body.querySelector(`.gallery-item[data-id="${it.id}"]`); if (old) old.replaceWith(card(it)); } });
        } else {
          // Quanto levou fica no log do app quando demora ou falha (a conexão, o servidor ou o app da pessoa).
          const began = performance.now();
          const r = await new Promise((resolve) => socket.timeout(15000).emit('gallery:list', { owner: state.owner }, (err, value) => resolve(err ? { error: 'Não foi possível abrir essa galeria agora.' } : value)));
          const secs = (performance.now() - began) / 1000;
          const took = `${secs.toFixed(1).replace('.', ',')} s`;
          if (!r || r.error) host.log?.(`Galeria de ${ownerName()}: ${r?.error || 'sem resposta'} (${took}).`, 'warn');
          else if (secs > 3) host.log?.(`Galeria de ${ownerName()}: a lista levou ${took} (${(r.items || []).length} itens).`, 'warn');
          if (ticket !== state.loading) return;
          if (!r || r.error) { if (!quiet) render(r?.error || 'Não foi possível abrir essa galeria agora.'); return; }
          state.token = r.token;
          state.items = r.items || [];
          render();
        }
      } catch {
        if (ticket === state.loading) render('Não foi possível abrir essa galeria agora.');
      }
    }

    // ---------- filtros e lista ----------
    // Na sua galeria, os clipes que ainda estão chegando vêm antes.
    const incoming = () => (isSelf() && host.incoming ? host.incoming() : []);
    const allItems = () => [...incoming(), ...state.items];
    function fillSelect(select, first, values, label = (v) => v) {
      const keep = select.value;
      select.replaceChildren(new Option(first, ''), ...values.map((v) => new Option(label(v), v)));
      select.value = values.includes(keep) ? keep : '';
      select.hidden = !values.length;
    }
    // As datas do filtro: os atalhos e os meses que têm alguma coisa.
    function fillDates(times) {
      const months = [...new Set(times.map((t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }))].sort().reverse();
      const keepDate = dateSel.value;
      dateSel.replaceChildren(new Option('Qualquer data', ''), new Option('Hoje', 'today'), new Option('Últimos 7 dias', '7'), new Option('Últimos 30 dias', '30'),
        ...months.map((m) => new Option(new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }), m)));
      dateSel.value = [...dateSel.options].some((o) => o.value === keepDate) ? keepDate : '';
      dateSel.hidden = !times.length;
    }
    function filtered() {
      const ofKind = allItems().filter((i) => i.kind === state.kind);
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
      const items = allItems();
      const ofKind = items.filter((i) => i.kind === state.kind);
      for (const tab of dialog.querySelectorAll('.gallery-tabs [role=tab]')) {
        const n = tab.dataset.kind === 'chat' ? (state.chat || []).length : items.filter((i) => i.kind === tab.dataset.kind).length;
        const count = tab.querySelector('.gallery-count');
        if (window.WssMotion) window.WssMotion.roll(count, n ? String(n) : ''); else count.textContent = n ? String(n) : '';
        tab.setAttribute('aria-selected', String(tab.dataset.kind === state.kind));
      }
      if (state.kind === 'chat') return renderChatImages();
      ownerSel.hidden = ownerSel.options.length < 2;
      const games = [...new Set(ofKind.map((i) => i.game).filter(Boolean))].sort((a, b) => a.localeCompare(b));
      fillSelect(gameSel, 'Todos os jogos', games);
      if (games.length && ofKind.some((i) => !i.game)) gameSel.append(new Option('Sem jogo', '\u0000'));
      fillDates(ofKind.map((i) => i.savedAt));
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
        // Os clipes do momento juntos, no mesmo relógio.
        const clips = g.items.filter((i) => i.kind === 'clip' && !i.incoming);
        if (g.moment && clips.length >= 2) {
          const b = el('button', 'btn gallery-together');
          b.type = 'button';
          b.append(iconEl('together'), el('span', 'btn-label', 'Assistir juntos'));
          b.addEventListener('click', () => viewTogether(g.label, clips));
          head.append(b);
        }
        const grid = el('div', 'gallery-grid');
        grid.append(...g.items.map(card));
        section.append(head, grid);
        return section;
      }));
    }
    // ---------- imagens do chat (de todas as salas) ----------
    // Vêm do servidor a cada vez que a aba abre; abrem no visualizador das imagens e, no app,
    // arrastam para fora como arquivo.
    let chatViewer = null;
    function loadChatImages() {
      if (!socket || state.chatLoading) return;
      state.chatLoading = true;
      socket.timeout(10000).emit('chat:images', {}, (err, res) => {
        state.chatLoading = false;
        const ok = !err && res && Array.isArray(res.images);
        state.chat = ok ? res.images : (state.chat || []);
        state.chatError = ok ? '' : 'Não foi possível carregar as imagens do chat. Tente de novo.';
        if (state.kind === 'chat') render();
      });
    }
    const chatStem = (img) => `${img.name} ${new Date(img.at).toLocaleDateString('pt-BR').replace(/\//g, '-')} ${timeLabel(img.at).replace(':', '.')}`.replace(/[\\/:*?"<>|]+/g, ' ').trim();
    const chatItem = (img) => ({ url: img.url, width: img.width, height: img.height, noun: 'imagem', title: img.name,
      subtitle: [img.roomName, dateTimeLabel(img.at)].filter(Boolean).join(' · '), stem: chatStem(img) });
    function renderChatImages() {
      ownerSel.hidden = true;
      const all = state.chat || [];
      const people = [...new Set(all.map((i) => i.name))].sort((a, b) => a.localeCompare(b));
      fillSelect(personSel, 'Todas as pessoas', people);
      gameSel.hidden = true;
      fillDates(all.map((i) => i.at));
      q('.gallery-filters').hidden = !all.length;
      if (!state.chat) return body.replaceChildren(emptyState('Carregando…'));
      if (state.chatError && !all.length) return body.replaceChildren(emptyState(state.chatError));
      const person = personSel.value;
      const date = dateSel.value;
      const today = dayStart(Date.now());
      const list = all.filter((i) => {
        if (person && i.name !== person) return false;
        if (date === 'today' && i.at < today) return false;
        if (/^\d+$/.test(date) && i.at < today - (Number(date) - 1) * 86400000) return false;
        if (/^\d{4}-\d{2}$/.test(date)) { const d = new Date(i.at); if (`${d.getFullYear()}-${pad(d.getMonth() + 1)}` !== date) return false; }
        return true;
      });
      if (!list.length) return body.replaceChildren(emptyState(all.length ? 'Nada com esses filtros.' : 'Nenhuma imagem no chat ainda.'));
      const cards = [];
      const open = (index) => {
        if (!chatViewer && images) {
          const box = document.createElement('dialog');
          box.className = 'image-view';
          box.setAttribute('aria-label', 'Imagem');
          document.body.append(box);
          chatViewer = images.viewer(box);
        }
        chatViewer?.open(list.map(chatItem), index, { thumb: (i) => cards[i] });
      };
      const groups = new Map();
      list.forEach((img, index) => {
        const key = dayStart(img.at);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push([img, index]);
      });
      body.replaceChildren(...[...groups.entries()].map(([day, entries]) => {
        const section = el('section', 'gallery-group');
        const head = el('h4', 'gallery-group-head');
        head.append(el('span', 'gallery-group-label', dayLabel(day)), el('small', null, entries.length === 1 ? '1 item' : `${entries.length} itens`));
        const grid = el('div', 'gallery-grid');
        for (const [img, index] of entries) {
          const b = el('button', 'gallery-item is-print is-chat-image');
          b.type = 'button';
          b.setAttribute('aria-label', `Imagem de ${img.name}, ${dateTimeLabel(img.at)}`);
          const thumb = el('span', 'gallery-thumb motion-loading');
          const pic = el('img');
          pic.alt = '';
          pic.loading = 'lazy';
          pic.decoding = 'async';
          pic.addEventListener('load', () => thumb.classList.remove('motion-loading'), { once: true });
          pic.addEventListener('error', () => { thumb.classList.remove('motion-loading'); pic.remove(); thumb.append(iconEl('print')); }, { once: true });
          pic.src = img.url;
          thumb.append(pic);
          const meta = el('span', 'gallery-meta');
          meta.append(el('b', null, img.name), el('small', null, [img.roomName, timeLabel(img.at)].filter(Boolean).join(' · ')));
          b.append(thumb, meta);
          b.addEventListener('click', () => open(index));
          b.addEventListener('contextmenu', (e) => images?.menu(e, chatItem(img), { view: () => open(index) }));
          if (desktop?.prepareDrag) {
            let ready = null;
            b.draggable = true;
            b.addEventListener('pointerdown', (e) => {
              if (e.button !== 0 || ready) return;
              ready = fetch(img.url, { cache: 'force-cache' }).then((r) => (r.ok ? r.arrayBuffer() : null))
                .then((buf) => (buf ? desktop.prepareDrag(new Uint8Array(buf), chatStem(img)) : null)).catch(() => null);
              ready.then((file) => { if (!file) ready = null; });
            });
            b.addEventListener('dragstart', (e) => { e.preventDefault(); ready?.then((file) => { if (file) desktop.dragFile(file); }); });
          }
          cards[index] = b;
          grid.append(b);
        }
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
    // O clipe chegando: cinza, sem abrir, com a barrinha do quanto já foi.
    function incomingCard(item) {
      const b = el('div', 'gallery-item is-clip is-incoming');
      b.dataset.id = item.id;
      b.setAttribute('role', 'progressbar');
      b.setAttribute('aria-valuemin', '0');
      b.setAttribute('aria-valuemax', '100');
      const thumb = el('span', 'gallery-thumb');
      if (item.thumbUrl) {
        const img = el('img');
        img.alt = '';
        img.src = item.thumbUrl;
        img.addEventListener('error', () => { img.remove(); thumb.prepend(iconEl('clip')); }, { once: true });
        thumb.append(img);
      } else thumb.append(iconEl('clip'));
      const bar = el('span', 'gallery-progress');
      bar.append(el('span'));
      thumb.append(el('span', 'gallery-badge'), bar);
      const who = (item.people || []).join(', ');
      const meta = el('span', 'gallery-meta');
      meta.append(el('b', null, who || item.game || 'Clipe'), el('small', null, [who && item.game ? item.game : '', 'Salvando…'].filter(Boolean).join(' · ')));
      b.append(thumb, meta);
      paintIncoming(b, item);
      return b;
    }
    function paintIncoming(b, item) {
      const pct = Math.max(0, Math.min(100, Math.floor(item.progress || 0)));
      b.setAttribute('aria-valuenow', String(pct));
      b.setAttribute('aria-label', `Salvando clipe, ${pct}%`);
      b.querySelector('.gallery-badge').textContent = `${pct}%`;
      b.querySelector('.gallery-progress > span').style.width = `${pct}%`;
    }
    // Um clipe começou, andou ou terminou: anda a barrinha no lugar; entrou ou saiu um, monta a
    // lista de novo (lendo a pasta, a leitura monta quando terminar).
    function incomingChanged() {
      if (!isShown() || !isSelf()) return;
      const now = new Map(incoming().map((i) => [i.id, i]));
      const cards = new Map([...body.querySelectorAll('.gallery-item.is-incoming')].map((c) => [c.dataset.id, c]));
      const changed = [...cards.keys()].some((id) => !now.has(id)) || filtered().some((i) => i.incoming && !cards.has(i.id));
      if (changed) { if (!reading) render(); return; }
      for (const [id, c] of cards) paintIncoming(c, now.get(id));
    }
    function card(item) {
      if (item.incoming) return incomingCard(item);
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
        // Carregando: um brilho passa; chegou (e demorou), aparece desembaçando.
        thumb.classList.add('motion-loading');
        const since = performance.now();
        img.addEventListener('load', () => { thumb.classList.remove('motion-loading'); if (performance.now() - since > 80) img.classList.add('motion-reveal'); }, { once: true });
        img.src = thumbUrl(item);
        img.addEventListener('error', () => { thumb.classList.remove('motion-loading'); img.remove(); thumb.append(iconEl(item.kind)); }, { once: true });
        thumb.append(img);
      } else thumb.append(iconEl(item.kind));
      if (item.kind === 'clip' && Number.isFinite(item.seconds)) thumb.append(el('span', 'gallery-badge', duration(item.seconds)));
      const meta = el('span', 'gallery-meta');
      meta.append(el('b', null, who || item.game || (item.kind === 'clip' ? 'Clipe' : 'Print')), el('small', null, [who && item.game ? item.game : '', timeLabel(item.savedAt)].filter(Boolean).join(' · ')));
      b.append(thumb, meta);
      b.addEventListener('click', () => openFromCard(b, item));
      dragOut(b, item);
      return b;
    }
    // No app: arrastar o cartão para fora (área de trabalho, Discord, uma pasta) leva o arquivo.
    function dragOut(b, item) {
      if (isSelf() && desktop?.drag) {
        b.draggable = true;
        b.addEventListener('dragstart', (e) => { e.preventDefault(); desktop.drag(item.id); });
        return;
      }
      if (isSelf() || item.kind !== 'print' || !desktop?.prepareDrag) return;
      let ready = null;
      b.draggable = true;
      b.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || ready) return;
        ready = fetch(mediaUrl(item)).then((r) => (r.ok ? r.arrayBuffer() : null))
          .then((buf) => (buf ? desktop.prepareDrag(new Uint8Array(buf), printItem(item).stem) : null)).catch(() => null);
        ready.then((file) => { if (!file) ready = null; });
      });
      b.addEventListener('dragstart', (e) => { e.preventDefault(); ready?.then((file) => { if (file) desktop.dragFile(file); }); });
    }

    // ---------- abrir e voltar com zoom ----------
    // A miniatura cresce até o lugar do clipe (ou do print) e, ao voltar, o quadro de agora
    // encolhe até ela; o resto da Galeria troca esmaecendo (View Transitions). A miniatura fica
    // por cima do vídeo até ele mostrar o primeiro quadro.
    const canMorph = () => typeof document.startViewTransition === 'function' && !window.WssMotion?.reduced() && document.visibilityState === 'visible';
    let hero = null;
    function dropHero(now = false) {
      const h = hero;
      hero = null;
      if (!h) return;
      if (now) { h.remove(); return; }
      h.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-out' }).finished.then(() => h.remove(), () => h.remove());
    }
    // Onde a imagem aparece dentro do quadro (object-fit: contain).
    function placeHero(node, ratio) {
      const w = media.clientWidth, h = media.clientHeight;
      if (!w || !h || !(ratio > 0)) return false;
      const cw = Math.min(w, h * ratio), ch = cw / ratio;
      node.classList.add('gallery-hero');
      Object.assign(node.style, { left: `${(w - cw) / 2}px`, top: `${(h - ch) / 2}px`, width: `${cw}px`, height: `${ch}px` });
      media.append(node);
      return true;
    }
    function openFromCard(b, item) {
      const img = b.querySelector('.gallery-thumb img');
      if (!canMorph() || !img?.complete || !img.naturalWidth) { view(item.id); return; }
      const thumb = b.querySelector('.gallery-thumb');
      const ratio = item.width && item.height ? item.width / item.height : img.naturalWidth / img.naturalHeight;
      thumb.style.viewTransitionName = 'gallery-hero';
      const t = document.startViewTransition(() => {
        thumb.style.viewTransitionName = '';
        view(item.id);
        if (state.viewing !== item.id) return;
        const ghost = el('img');
        ghost.alt = '';
        ghost.src = img.currentSrc || img.src;
        if (!placeHero(ghost, ratio)) return;
        ghost.style.viewTransitionName = 'gallery-hero';
        hero = ghost;
      });
      t.finished.catch(() => {}).then(() => {
        const ghost = hero;
        if (!ghost) return;
        ghost.style.viewTransitionName = '';
        const done = () => { if (hero === ghost) dropHero(); };
        const v = player?.video;
        const pic = media.querySelector(':scope > img:not(.gallery-hero)');
        const target = v || pic;
        if (!target || (v ? v.readyState >= 2 : pic.complete)) { done(); return; }
        target.addEventListener(v ? 'loadeddata' : 'load', done, { once: true });
        target.addEventListener('error', done, { once: true });
        setTimeout(done, 1500);
      });
    }
    // Voltar para a lista: o quadro de agora (desenhado numa tela) encolhe até a miniatura.
    function backToList() {
      const id = state.viewing;
      if (!id || !canMorph() || String(id).startsWith('together:')) { closeViewer(); return; }
      dropHero(true);
      const v = player?.video;
      const pic = media.querySelector(':scope > img');
      const source = v?.videoWidth ? v : pic?.naturalWidth ? pic : null;
      let snap = null;
      if (source) {
        const sw = source.videoWidth || source.naturalWidth, sh = source.videoHeight || source.naturalHeight;
        snap = document.createElement('canvas');
        if (placeHero(snap, sw / sh)) {
          const scale = Math.min(1, (parseFloat(snap.style.width) * devicePixelRatio) / sw);
          snap.width = Math.max(1, Math.round(sw * scale));
          snap.height = Math.max(1, Math.round(sh * scale));
          try { snap.getContext('2d').drawImage(source, 0, 0, snap.width, snap.height); } catch { snap.remove(); snap = null; }
          if (snap) snap.style.viewTransitionName = 'gallery-hero';
        } else snap = null;
      }
      let card = null;
      const t = document.startViewTransition(() => {
        if (snap) snap.style.viewTransitionName = '';
        closeViewer();
        card = body.querySelector(`.gallery-item[data-id="${CSS.escape(id)}"] .gallery-thumb`);
        if (!card || !snap) { card = null; return; }
        card.closest('.gallery-item').scrollIntoView({ block: 'nearest' });
        card.style.viewTransitionName = 'gallery-hero';
      });
      t.finished.catch(() => {}).then(() => { if (card) card.style.viewTransitionName = ''; });
    }

    // ---------- ver um item ----------
    // at: o momento do clipe para começar (o cartão do chat com o tempo).
    // at: o momento do clipe para começar; to: o fim do trecho (o cartão do chat com A e B).
    function view(id, { at = 0, to = null } = {}) {
      closeShareMenu();
      dropHero(true);
      if (player) { player.destroy(); player = null; }
      const list = filtered();
      const item = list.find((i) => i.id === id) || state.items.find((i) => i.id === id);
      if (!item || item.incoming) return;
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
        player = window.WssClipPlayer.create({
          src: mediaUrl(item),
          voice: voiceUrl(item),
          start: at,
          range: to > at ? { a: at, b: to } : null,
          onRange: () => paintRangeActions(),
          onError: () => { q('.gallery-viewer-status').textContent = isSelf() ? 'Não foi possível abrir este clipe.' : `Não foi possível tocar este clipe. Talvez ${ownerName()} tenha saído da sala.`; },
          // O quadro na tela vira um print na sua pasta (no navegador, baixa).
          onSaveFrame: (frame) => saveFrame(frame, item),
        });
        const v = player.video;
        v.addEventListener('loadedmetadata', () => {
          if (isSelf() && Number.isFinite(v.duration) && !Number.isFinite(item.seconds)) { item.seconds = v.duration; desktop.learn({ id: item.id, seconds: v.duration, width: v.videoWidth, height: v.videoHeight }); }
        });
        media.append(player.el);
        player.focus();
      } else {
        const img = el('img');
        img.alt = '';
        img.src = mediaUrl(item);
        img.addEventListener('error', () => { q('.gallery-viewer-status').textContent = 'Não foi possível abrir este print.'; });
        img.addEventListener('contextmenu', (e) => images?.menu(e, printItem(item)));
        media.append(img);
        viewer.focus({ preventScroll: true });
      }
      // As ações: compartilhar no chat; a sua: abrir na pasta e apagar; de outra pessoa: baixar.
      const actions = q('.gallery-viewer-actions');
      actions.replaceChildren();
      if (share) {
        // Clipe: do começo ou deste momento (quem abrir o cartão começa a assistir dali, e a
        // miniatura é o quadro de agora). Print: direto.
        const send = async (at, to = null) => {
          sh.disabled = true;
          closeShareMenu();
          try {
            if (to && player) { player.video.currentTime = at; await new Promise((r) => player.video.addEventListener('seeked', r, { once: true })); }
            const frame = at || to ? await player?.thumb() : null;
            await share(item, { name: ownerName(), thumbUrl: item.thumb ? thumbUrl(item) : null, ...(at || to ? { at, thumbBlob: frame } : {}), ...(to ? { to } : {}) });
            q('.gallery-viewer-status').textContent = to ? `Compartilhado no chat: ${duration(at)} – ${duration(to)}.` : at ? `Compartilhado no chat a partir de ${duration(at)}.` : 'Compartilhado no chat.';
          } catch (err) {
            q('.gallery-viewer-status').textContent = err?.message || 'Não foi possível compartilhar.';
          }
          sh.disabled = false;
        };
        const sh = action('share', 'Compartilhar no chat', () => {
          if (item.kind !== 'clip' || !player) { send(0); return; }
          if (shareMenu) { closeShareMenu(); return; }
          const at = Math.floor(player.video.currentTime);
          shareMenu = el('div', 'gallery-share-menu motion-pop');
          shareMenu.setAttribute('role', 'menu');
          const option = (label, value) => {
            const b = el('button', 'gallery-share-item', label);
            b.type = 'button';
            b.setAttribute('role', 'menuitem');
            b.addEventListener('click', () => (Array.isArray(value) ? send(...value) : send(value)));
            return b;
          };
          const r = player.range();
          shareMenu.append(option('Do começo', 0), ...(at >= 1 ? [option(`A partir de ${duration(at)}`, at)] : []),
            ...(r ? [option(`Trecho ${duration(r.a)} – ${duration(r.b)}`, [Math.round(r.a * 10) / 10, Math.round(r.b * 10) / 10])] : []));
          sh.after(shareMenu);
          sh.setAttribute('aria-expanded', 'true');
          shareMenu.querySelector('button').focus();
        });
        sh.setAttribute('aria-haspopup', 'menu');
        actions.append(sh);
      }
      if (item.kind === 'print' && images?.canCopy(printItem(item))) {
        const copyBtn = action('copy', 'Copiar imagem', async () => { if (await images.copy(printItem(item))) window.WssMotion?.confirm(copyBtn); });
        actions.append(copyBtn);
      }
      if (isSelf()) {
        actions.append(action('folder', 'Abrir na pasta', () => desktop.reveal(item.id)));
        const remove = async () => {
          try {
            await desktop.remove(item.id);
            const next = neighbor(1) || neighbor(-1);
            state.items = state.items.filter((i) => i.id !== item.id);
            render();
            if (next) view(next.id); else closeViewer();
          } catch { q('.gallery-viewer-status').textContent = 'Não foi possível apagar.'; }
        };
        // Segurar para apagar: a cor enche enquanto segura; soltar antes não apaga.
        const del = action('trash', 'Apagar', window.WssMotion ? () => {} : async () => {
          if (!del.classList.contains('is-confirm')) {
            del.classList.add('is-confirm');
            del.querySelector('.btn-label').textContent = 'Confirmar';
            setTimeout(() => { del.classList.remove('is-confirm'); del.querySelector('.btn-label').textContent = 'Apagar'; }, 4000);
            return;
          }
          remove();
        });
        window.WssMotion?.hold(del, { ms: 1000, hint: 'Segure para apagar', onConfirm: remove });
        del.classList.add('btn-danger-soft');
        actions.append(del);
      } else {
        const a = el('a', 'btn gallery-action');
        a.href = mediaUrl(item, true);
        a.download = item.name;
        a.append(iconEl('download'), el('span', 'btn-label', 'Baixar'));
        actions.append(a);
      }
      // Com o trecho marcado: cortar o seu; salvar (app) ou baixar (navegador) o de outra pessoa.
      if (item.kind === 'clip') {
        rangeAction = isSelf()
          ? action('scissors', 'Cortar', () => cutOwn(item))
          : action('download', host.saveClip ? 'Salvar trecho' : 'Baixar trecho', () => saveRange(item));
        rangeAction.classList.add('gallery-range-action');
        rangeAction.hidden = true;
        actions.append(rangeAction);
        paintRangeActions();
      }
      q('.gallery-prev').disabled = !neighbor(-1);
      q('.gallery-next').disabled = !neighbor(1);
    }
    // Assistir juntos: os clipes de um momento em grade, num relógio só, com a voz da chamada.
    function viewTogether(label, items) {
      closeShareMenu();
      if (player) { player.destroy(); player = null; }
      rangeAction = null;
      state.viewing = `together:${items[0].id}`;
      viewer.hidden = false;
      body.hidden = true;
      q('.gallery-filters').classList.add('is-viewing');
      q('.gallery-viewer-title b').textContent = label;
      q('.gallery-viewer-title span').textContent = `${items.length} clipes`;
      q('.gallery-viewer-status').textContent = '';
      q('.gallery-viewer-actions').replaceChildren();
      media.replaceChildren();
      let failed = 0;
      player = window.WssClipPlayer.createGroup({
        clips: items.map((i) => ({ src: mediaUrl(i), voice: voiceUrl(i), start: i.start, label: (i.people || []).join(', ') || i.game || 'Clipe' })),
        onError: () => {
          failed += 1;
          q('.gallery-viewer-status').textContent = isSelf() ? `Não foi possível abrir ${failed === 1 ? 'um dos clipes' : `${failed} clipes`}.` : `Não foi possível tocar ${failed === 1 ? 'um dos clipes' : `${failed} clipes`}. Talvez ${ownerName()} tenha saído da sala.`;
        },
      });
      player.videos.forEach((v, k) => v.addEventListener('loadedmetadata', () => {
        const item = items[k];
        if (isSelf() && Number.isFinite(v.duration) && !Number.isFinite(item.seconds)) { item.seconds = v.duration; desktop.learn({ id: item.id, seconds: v.duration, width: v.videoWidth, height: v.videoHeight }); }
      }, { once: true }));
      const total = () => { const d = player?.duration?.(); if (d) q('.gallery-viewer-title span').textContent = `${items.length} clipes · ${duration(d)}`; };
      player.videos.forEach((v) => v.addEventListener('loadedmetadata', () => setTimeout(total, 0), { once: true }));
      media.append(player.el);
      player.focus();
      q('.gallery-prev').disabled = true;
      q('.gallery-next').disabled = true;
    }
    let rangeAction = null;
    let cutting = false;
    function paintRangeActions() {
      if (!rangeAction) return;
      const r = player?.range();
      rangeAction.hidden = !r || cutting;
      if (!r && rangeAction.classList.contains('is-confirm')) resetConfirm(rangeAction, 'Cortar');
    }
    function resetConfirm(b, label) { b.classList.remove('is-confirm'); b.querySelector('.btn-label').textContent = label; }
    const status = (text) => { q('.gallery-viewer-status').textContent = text; };
    // O seu clipe: troca o arquivo pelo trecho (confirma antes: não dá para voltar).
    async function cutOwn(item) {
      const r = player?.range();
      if (!r || !desktop?.trim) return;
      const b = rangeAction;
      if (!b.classList.contains('is-confirm')) {
        b.classList.add('is-confirm');
        b.querySelector('.btn-label').textContent = `Cortar para ${duration(r.b - r.a)}`;
        setTimeout(() => { if (b.isConnected) resetConfirm(b, 'Cortar'); }, 5000);
        return;
      }
      cutting = true;
      // O botão vira a barra enquanto corta.
      const bar = window.WssMotion?.progress(b);
      if (bar) bar.set(null); else b.hidden = true;
      status('Cortando…');
      // O player solta o arquivo antes de trocar.
      if (player) { player.destroy(); player = null; }
      media.replaceChildren();
      const res = await desktop.trim(item.id, r.a, r.b).catch(() => ({ error: 'Não foi possível cortar esse clipe.' }));
      cutting = false;
      if (res?.error) { status(res.error); view(item.id, { at: r.a }); return; }
      item.seconds = res.seconds;
      item.size = res.size;
      item.thumb = false;
      stale = false;
      await load();
      if (state.items.some((i) => i.id === item.id)) view(item.id);
      status(`Cortado: ${duration(res.seconds)}, ${bytes(res.size)}.`);
    }
    // O clipe de outra pessoa: só o trecho, vindo do PC dela por pedaços.
    async function saveRange(item) {
      const r = player?.range();
      if (!r || !window.WssMp4Trim) return;
      const b = rangeAction;
      b.disabled = true;
      status('Salvando o trecho…');
      try {
        const url = mediaUrl(item);
        const read = async (offset, length) => {
          const out = new Uint8Array(length);
          let got = 0;
          while (got < length) {
            const res = await fetch(url, { headers: { Range: `bytes=${offset + got}-${offset + length - 1}` } });
            if (!res.ok) throw new Error('read');
            const part = new Uint8Array(await res.arrayBuffer());
            if (res.status === 200) { out.set(part.subarray(offset + got, offset + length), got); got = length; break; }
            if (!part.length) break;
            out.set(part.subarray(0, length - got), got);
            got += Math.min(part.length, length - got);
          }
          return out.subarray(0, got);
        };
        const parts = [];
        const res = await window.WssMp4Trim.trim({ read, size: item.size, from: r.a, to: r.b, write: async (chunk) => { parts.push(chunk); } });
        const blob = new Blob(parts, { type: 'video/mp4' });
        const name = window.wssClipNames.file(item.game || '', (item.people || [])[0] || ownerName());
        if (host.saveClip) {
          const thumb = await player?.thumb();
          const saved = await host.saveClip({ name, blob, game: item.game || '', people: item.people || [], seconds: res.duration, thumb });
          status(saved?.message || 'Trecho salvo nos seus clipes.');
        } else {
          const link = el('a');
          link.href = URL.createObjectURL(blob);
          link.download = name;
          document.body.append(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(link.href), 60000);
          status(`Trecho baixado: ${duration(res.duration)}, ${bytes(blob.size)}.`);
        }
      } catch (err) {
        status(err?.message === 'read' ? `Não foi possível ler o clipe. Talvez ${ownerName()} tenha saído da sala.` : err?.message || 'Não foi possível salvar o trecho.');
      }
      b.disabled = false;
    }
    // Salvar o quadro do clipe: no app, um print na sua pasta (com o jogo e quem aparece); no
    // navegador, baixa o PNG.
    async function saveFrame(frame, item) {
      const stamp = new Date();
      const p2 = (n) => String(n).padStart(2, '0');
      const who = (ownerName() || 'Clipe').replace(/[\\/:*?"<>|]+/g, '_');
      const name = `${who} ${stamp.getFullYear()}-${p2(stamp.getMonth() + 1)}-${p2(stamp.getDate())} ${p2(stamp.getHours())}.${p2(stamp.getMinutes())}.${p2(stamp.getSeconds())}.png`;
      if (host.saveFrame) return host.saveFrame({ name, blob: frame.blob, width: frame.width, height: frame.height, game: item.game || '', people: item.people || [] });
      const url = URL.createObjectURL(frame.blob);
      const a = el('a');
      a.href = url;
      a.download = name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      return { message: 'Quadro baixado' };
    }
    function action(iconName, label, onClick) {
      const b = el('button', 'btn gallery-action');
      b.type = 'button';
      b.append(iconEl(iconName), el('span', 'btn-label', label));
      b.addEventListener('click', onClick);
      return b;
    }
    function neighbor(step) {
      const list = filtered().filter((i) => !i.incoming);
      const at = list.findIndex((i) => i.id === state.viewing);
      return at < 0 ? null : list[at + step] || null;
    }
    function closeViewer() {
      closeShareMenu();
      dropHero(true);
      rangeAction = null;
      if (player) { player.destroy(); player = null; }
      media.replaceChildren();
      state.viewing = null;
      viewer.hidden = true;
      body.hidden = false;
      q('.gallery-filters').classList.remove('is-viewing');
      if (stale) { stale = false; load({ quiet: true }); }
    }
    q('.gallery-prev').addEventListener('click', () => { const n = neighbor(-1); if (n) view(n.id); });
    q('.gallery-next').addEventListener('click', () => { const n = neighbor(1); if (n) view(n.id); });
    q('.gallery-viewer-close').addEventListener('click', () => backToList());
    q('.gallery-close').addEventListener('click', () => close());
    if (!windowed) {
      dialog.addEventListener('cancel', (e) => { if (state.viewing) { e.preventDefault(); backToList(); } });
      dialog.addEventListener('close', () => { closeViewer(); onClose?.(); });
    }
    // Com um item aberto: Shift+N e Shift+P passam de item (as setas também, nos prints); no
    // clipe, as teclas do player (espaço, setas, , e . ...); Esc volta para a lista.
    // Na janela própria, vale a página toda (o foco pode estar fora da Galeria, num botão que
    // ficou desligado, por exemplo).
    (windowed ? document : dialog).addEventListener('keydown', (e) => {
      if (!state.viewing || e.target.closest?.('select, input, .vp-speed-menu')) return;
      if (e.key === 'Escape' && shareMenu) { e.preventDefault(); e.stopPropagation(); const b = shareMenu.previousElementSibling; closeShareMenu(); b?.focus(); return; }
      if (e.key === 'Escape' && windowed && !document.fullscreenElement) { e.preventDefault(); backToList(); body.focus({ preventScroll: true }); return; }
      if (shareMenu && shareMenu.contains(e.target)) return;
      const step = e.shiftKey && (e.key === 'N' || e.key === 'n') ? 1 : e.shiftKey && (e.key === 'P' || e.key === 'p') ? -1
        : !player && e.key === 'ArrowRight' ? 1 : !player && e.key === 'ArrowLeft' ? -1 : 0;
      if (step) { const n = neighbor(step); if (n) { e.preventDefault(); view(n.id); } return; }
      if (!player || player.el.contains(e.target)) return; // dentro do player, ele mesmo cuida
      if (e.target.closest('button, a') && (e.key === ' ' || e.key === 'Enter')) return;
      player.handleKey(e);
    });
    for (const tab of dialog.querySelectorAll('.gallery-tabs [role=tab]')) {
      tab.addEventListener('click', () => { closeViewer(); state.kind = tab.dataset.kind; if (state.kind === 'chat') loadChatImages(); render(); });
    }
    for (const select of [gameSel, dateSel, personSel]) select.addEventListener('change', () => render());
    ownerSel.addEventListener('change', () => { closeViewer(); state.owner = ownerSel.value; load(); });

    // ---------- abrir e fechar ----------
    async function open(ownerId = null, itemId = null, at = 0, to = null) {
      const list = renderOwners();
      state.owner = ownerId && list.some((o) => o.id === ownerId) ? ownerId : state.owner && list.some((o) => o.id === state.owner) ? state.owner : list[0]?.id || null;
      if (ownerId === (me()?.id) && desktop) state.owner = SELF;
      renderOwners();
      if (!windowed && !dialog.open) dialog.showModal();
      closeViewer();
      body.focus({ preventScroll: true });
      // Sem ninguém com galeria (no navegador), abre nas imagens do chat.
      if (!itemId && !list.length && !desktop) state.kind = 'chat';
      if (state.kind === 'chat' && !itemId) loadChatImages();
      if (itemId) state.kind = state.kind === 'chat' ? 'clip' : state.kind;
      await load();
      if (itemId) {
        if (state.items.some((i) => i.id === itemId)) view(itemId, { at, to });
        else render('Esse item não está mais na galeria.');
      }
    }
    function close() {
      if (windowed) { closeViewer(); onClose?.(); return; }
      if (dialog.open) dialog.close();
    }
    // Quem tem galeria mudou: atualiza a lista de pessoas.
    function usersChanged() {
      if (!isShown()) return;
      const list = renderOwners();
      if (state.owner && state.owner !== SELF && !list.some((o) => o.id === state.owner) && !state.viewing) { state.owner = list[0]?.id || null; renderOwners(); load(); }
    }
    // A sua pasta mudou (no app): lê de novo, se está nela.
    // Com um item aberto, lê ao voltar para a lista.
    function ownChanged() {
      if (!isShown() || !isSelf()) return;
      if (state.viewing) stale = true; else load({ quiet: true });
    }
    // A galeria de outra pessoa mudou: lê de novo, se está nela.
    function othersChanged(owner) {
      if (!isShown() || isSelf() || state.owner !== owner) return;
      if (state.viewing) stale = true; else load({ quiet: true });
    }
    // A janela se escondeu (no app, fechar só esconde): o que tocava para.
    function suspend() { closeShareMenu(); closeViewer(); }
    // Apareceu de novo: a lista de quem estava aberta, lida de novo sem esvaziar.
    function refresh() {
      renderOwners();
      if (!state.owner) { open(); return; }
      if (state.viewing) stale = true; else load({ quiet: true });
    }
    return { open, close, usersChanged, ownChanged, othersChanged, incomingChanged, suspend, refresh, get isOpen() { return isShown(); } };
  }

  // ---------- na sala: o que serve a Galeria e o que responde aos outros ----------
  function create({ socket, me, users, button, showToast, openSettings, share, saveFrame, saveClip, log = () => {}, busy = () => false }) {
    const bridge = window.wssDesktop && typeof window.wssDesktop.galleryList === 'function' ? window.wssDesktop : null;
    // A ponte do app vista pela janela da Galeria (as chamadas saem daqui, da sala).
    const desktop = bridge ? Object.freeze({
      list: () => bridge.galleryList(),
      reveal: (id) => bridge.galleryReveal(String(id)),
      remove: (id) => bridge.galleryRemove(String(id)),
      trim: (id, from, to) => bridge.galleryTrim({ id: String(id), from: Number(from), to: Number(to) }),
      learn: (info) => bridge.galleryLearn({ id: String(info.id), seconds: Number(info.seconds), width: Number(info.width) || 0, height: Number(info.height) || 0 }),
      // As imagens (image-tools.js): salvar nas pastas do app e copiar (com um app que já sabe).
      ...(bridge.saveImage ? { imageFolders: () => bridge.imageFolders(), saveImage: (value) => bridge.saveImage(value), revealImage: (file) => bridge.revealImage(file) } : {}),
      ...(bridge.copyImage ? { copyImage: (data) => bridge.copyImage(data) } : {}),
      // Arrastar para fora da Galeria: os seus itens vão como estão na pasta; o print de outra
      // pessoa vira um arquivo temporário (preparado ao apertar o mouse).
      ...(bridge.startDrag ? { drag: (id) => bridge.startDrag({ gallery: String(id), where: 'gallery' }) } : {}),
      ...(bridge.prepareDrag && bridge.startDrag ? { prepareDrag: (data, name) => bridge.prepareDrag({ data, name }), dragFile: (file) => bridge.startDrag({ file, where: 'gallery' }) } : {}),
    }) : null;
    // ---------- miniaturas que faltam (no seu app) ----------
    // onThumb(item): a tela troca o cartão quando a miniatura fica pronta.
    let thumbRun = null;
    function makeThumbs(items, onThumb) {
      if (!bridge || thumbRun) return;
      const todo = items.filter((i) => !i.thumb).slice(0, 40);
      if (!todo.length) return;
      thumbRun = (async () => {
        if (!ownKey) keep(await bridge.galleryList().catch(() => null));
        for (const item of todo) {
          const blob = await thumbOf(item).catch(() => null);
          if (!blob) continue;
          const ok = await bridge.galleryThumb({ id: item.id, data: new Uint8Array(await blob.arrayBuffer()) }).catch(() => false);
          if (!ok) continue;
          item.thumb = true;
          item.thumbV = Date.now();
          try { onThumb?.(item); } catch { /* a janela fechou */ }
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
      const url = `wss-gallery://media/${item.id}?k=${ownKey}`;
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
          if (Number.isFinite(v.duration)) bridge.galleryLearn({ id: item.id, seconds: v.duration, width: v.videoWidth, height: v.videoHeight });
          if (Number.isFinite(v.duration) && !Number.isFinite(item.seconds)) item.seconds = v.duration;
          v.currentTime = Math.min(1, (Number.isFinite(v.duration) ? v.duration : 2) / 3);
        };
        v.onseeked = () => draw(v, v.videoWidth, v.videoHeight).then((b) => { v.removeAttribute('src'); v.load(); done(b); }, reject);
        v.onerror = () => { clearTimeout(timer); reject(new Error('vídeo')); };
        v.src = url;
      });
    }

    // ---------- clipes chegando (no seu app) ----------
    const incoming = new Map();
    let incomingSeq = 0;
    function incomingChanged() {
      inline?.incomingChanged();
      try { windowOpen()?.wssGallery?.incomingChanged(); } catch { /* fechando */ }
    }
    function track({ game = '', people = [], seconds = null, thumb = null, folder = '' } = {}) {
      if (!bridge) return null;
      const item = { id: `incoming-${++incomingSeq}`, kind: 'clip', incoming: true, progress: 0, savedAt: Date.now(),
        game, people, seconds, folder: folder || '', thumbUrl: thumb ? URL.createObjectURL(thumb) : '' };
      incoming.set(item.id, item);
      incomingChanged();
      return {
        progress(pct) {
          const value = Math.max(0, Math.min(100, Math.floor(pct)));
          if (!incoming.has(item.id) || value === item.progress) return;
          item.progress = value;
          incomingChanged();
        },
        end() {
          if (!incoming.delete(item.id)) return;
          incomingChanged();
          if (item.thumbUrl) setTimeout(() => URL.revokeObjectURL(item.thumbUrl), 10000);
        },
      };
    }

    // ---------- a sua galeria para a sala (no app) ----------
    // O índice (a lista, sem nada do disco) fica no servidor: quem abre a sua galeria recebe na
    // hora, sem esperar o seu app. Vai ao entrar, quando a pasta muda, quando fica pronta uma
    // miniatura e de tempos em tempos (o que mudou fora do app).
    let sharing = false;
    let publishTimer = null;
    let publishing = false;
    let publishAgain = false;
    // O servidor guarda até 5000 itens e aceita mensagens de até 3 MB: acima disso, a conexão cai.
    function fitIndex(list) {
      let items = list.slice(0, 5000);
      while (items.length && JSON.stringify(items).length > 2500000) items = items.slice(0, Math.floor(items.length * 0.8));
      return items;
    }
    async function publish() {
      if (!bridge || !sharing || !socket.connected) return;
      if (publishing) { publishAgain = true; return; }
      publishing = true;
      try {
        const r = keep(await bridge.galleryList().catch(() => null));
        if (r && Array.isArray(r.items) && sharing) {
          socket.emit('gallery:index', { items: fitIndex(r.items) });
          makeThumbs(r.items, () => schedulePublish(3000));
        }
      } finally {
        publishing = false;
        if (publishAgain) { publishAgain = false; schedulePublish(); }
      }
    }
    function schedulePublish(ms = 800) {
      clearTimeout(publishTimer);
      publishTimer = setTimeout(publish, ms);
    }
    if (bridge) setInterval(() => schedulePublish(0), 180000);
    async function announce() {
      if (!bridge || !socket.connected) return;
      if (appWindow && !prewarmTimer && !windowOpen()) prewarmTimer = setTimeout(prewarm, 2500);
      const f = await bridge.captureFolders?.().catch(() => null);
      sharing = Boolean(f && (f.clip || f.print));
      socket.emit('gallery:state', { on: sharing });
      if (sharing) schedulePublish(0);
    }
    if (bridge) {
      socket.on('gallery:list', async (_req, ack) => {
        if (typeof ack !== 'function') return;
        const r = keep(await bridge.galleryList().catch(() => null));
        // Não conseguiu ler a pasta: quem pediu vê o erro, não uma galeria vazia.
        if (!r || !Array.isArray(r.items)) { ack({ error: 'unavailable' }); return; }
        ack({ items: fitIndex(r.items) });
        makeThumbs(r.items);
      });
      socket.on('gallery:read', async (req, ack) => {
        if (typeof ack !== 'function') return;
        const r = await bridge.galleryRead(req || {}).catch(() => null);
        ack(r || { error: 'not-found' });
      });
      bridge.onGalleryChanged?.(() => {
        announce();
        inline?.ownChanged();
        try { windowOpen()?.wssGallery?.ownChanged(); } catch { /* fechando */ }
      });
    }
    // A galeria de alguém mudou (o app dela mandou o índice novo): a tela aberta nela atualiza.
    socket.on('gallery:changed', (msg) => {
      const owner = msg && typeof msg.owner === 'string' ? msg.owner : null;
      if (!owner) return;
      inline?.othersChanged(owner);
      try { windowOpen()?.wssGallery?.othersChanged(owner); } catch { /* fechando */ }
    });

    // ---------- abrir: na janela própria ou por cima da sala ----------
    let pending = null; // o que a janela abre ao carregar: { ownerId, itemId }
    let win = null;
    let inline = null;
    const setExpanded = (on) => { if (button) button.setAttribute('aria-expanded', String(on)); };
    const host = Object.freeze({
      socket, me, users, desktop, showToast, openSettings, share, saveFrame, saveClip, makeThumbs, log,
      incoming: () => [...incoming.values()],
      pending: () => { const p = pending; pending = null; return p; },
      closed: () => setExpanded(false),
    });
    window.wssGalleryHost = host;
    const windowOpen = () => (win && !win.closed ? win : null);
    // No app, a janela fica pronta (escondida) logo depois de entrar na sala e, fechada, só se
    // esconde: abrir a Galeria não espera a janela nem a página carregar.
    const appWindow = window.wssDesktop?.galleryBackground === true && !matchMedia('(hover: none) and (pointer: coarse)').matches;
    let prewarmTimer = null;
    function prewarm() {
      prewarmTimer = null;
      if (!appWindow || windowOpen() || inline?.isOpen || !me()) return;
      // Com o seletor de tela aberto, deixa para depois.
      if (busy()) { prewarmTimer = setTimeout(prewarm, 2500); return; }
      win = window.open('/gallery.html?fundo=1', 'wss-gallery', windowFeatures());
    }
    const inlineView = () => inline || (inline = createView({ host, onClose: () => setExpanded(false) }));
    window.addEventListener('pagehide', () => { const w = windowOpen(); if (w) w.close(); });
    function windowFeatures() {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem('wss-gallery-window') || 'null'); } catch { /* sem armazenamento */ }
      const sw = screen.availWidth || 1600;
      const sh = screen.availHeight || 900;
      const ok = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;
      const w = saved && ok(saved.w, 720, sw + 40) ? saved.w : Math.round(Math.min(1320, sw * 0.86));
      const h = saved && ok(saved.h, 480, sh + 40) ? saved.h : Math.round(Math.min(900, sh * 0.88));
      const left = saved && Number.isFinite(saved.x) ? saved.x : Math.round((screen.availLeft || 0) + (sw - w) / 2);
      const top = saved && Number.isFinite(saved.y) ? saved.y : Math.round((screen.availTop || 0) + (sh - h) / 2);
      return `popup,width=${w},height=${h},left=${left},top=${top}`;
    }
    // at: o momento do clipe (o cartão do chat com o tempo).
    function open(ownerId = null, itemId = null, at = 0, to = null) {
      const w = windowOpen();
      if (w) {
        // Aberta (ou escondida): troca para o que foi pedido (ainda carregando: abre nisso ao carregar).
        if (w.wssGallery) {
          if (ownerId || itemId) w.wssGallery.open(ownerId, itemId, at, to);
          else w.wssGallery.refresh();
        } else pending = { ownerId, itemId, at, to };
        setExpanded(true);
        w.focus();
        window.wssDesktop?.showAppWindow?.('gallery'); // minimizada, o foco sozinho não traz de volta
        return;
      }
      setExpanded(true);
      if (inline?.isOpen || matchMedia('(hover: none) and (pointer: coarse)').matches) { inlineView().open(ownerId, itemId, at, to); return; }
      pending = { ownerId, itemId, at, to };
      win = window.open('/gallery.html', 'wss-gallery', windowFeatures());
      if (!win) { pending = null; inlineView().open(ownerId, itemId, at, to); }
    }
    function close() {
      inline?.close();
      const w = windowOpen();
      if (w) w.close();
      setExpanded(false);
    }
    if (button) button.addEventListener('click', () => (inline?.isOpen ? close() : open()));
    // Quem tem galeria mudou: atualiza a lista de pessoas da tela aberta.
    function usersChanged() {
      inline?.usersChanged();
      try { windowOpen()?.wssGallery?.usersChanged(); } catch { /* fechando */ }
    }

    return { open, close, announce, usersChanged, track, get isOpen() { return Boolean(windowOpen() || inline?.isOpen); } };
  }

  window.WssGallery = Object.freeze({ create, createView });
})();

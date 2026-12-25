// Imagens na sala (chat, fotos de perfil e prints da Galeria): o menu do botão direito e o
// visualizador.
// Menu: ver, copiar a imagem e salvar. No app, salvar vai
// direto numa das pastas de Configurações › Clipes e prints (com as subpastas dela) ou deixa
// escolher onde; no navegador, baixa.
// Visualizador: passa pelas imagens da conversa (← e →), mostra quem mandou, quando, o tamanho
// em pixels e em bytes, e alterna entre ajustar à janela e o tamanho original (clique na imagem).
// Zoom pela rodinha (no ponto do mouse), pelos botões − e + e pelas teclas + − 0; maior que a
// janela, arrasta para ver o resto. Ctrl+C copia; Ctrl+S salva onde salvou da última vez.
//   WssImageTools.create({ doc, desktop, notify(kind, text, action?) })
//     -> { menu(event, image, { view }), popup(event, items),
//          viewer(dialog) -> { open(list, index, { thumb, actions, onClose }), close(), note(text), isOpen, index, current },
//          copy(image), save(image, where), canCopy(image) }
//   copy(image) também aceita { blob, noun } (uma imagem já pronta, como o print).
//   image: { url, stem (o nome do arquivo, sem extensão), noun ('imagem' ou 'foto'), title, subtitle }
//   where: null (onde salvou da última vez), 'ask' (escolher) ou { folder, sub }
(() => {
  const ICON = {
    view: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    save: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
    saveAs: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v5"/><path d="M7 3v5h8M16 19h6M19 16v6"/>',
    chevron: '<path d="m9 18 6-6-6-6"/>',
    left: '<path d="m15 18-6-6 6-6"/>',
    right: '<path d="m9 18 6-6-6-6"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    actual: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 9v6M12 10.5v.01M12 13.5v.01M16 9v6"/>',
    swap: '<path d="M16 3l4 4-4 4M20 7H8M8 21l-4-4 4-4M4 17h12"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
    zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3M8 11h6"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/avif': 'avif' };
  const LAST = 'wss-image-save-last';
  const isGif = (url) => /\.gif(?:$|[?#])/i.test(url);
  function bytes(n) {
    if (!Number.isFinite(n) || n <= 0) return '';
    return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
  }

  function create({ doc = document, desktop = null, notify = () => {} } = {}) {
    const win = doc.defaultView || window;
    const el = (tag, className, text) => {
      const node = doc.createElement(tag);
      if (className) node.className = className;
      if (text != null) node.textContent = text;
      return node;
    };
    const abs = (url) => new URL(url, win.location.href).href;
    // Cada frase inteira por tipo de imagem (noun: 'imagem', 'foto' ou 'print'): o gênero e a
    // ordem das palavras mudam de uma língua para outra.
    const PHRASES = {
      imagem: () => ({ name: __('Imagem'), view: __('Ver imagem'), copy: __('Copiar imagem'), save: __('Salvar imagem'), copied: __('Imagem copiada.'),
        copyFail: __('Não foi possível copiar a imagem.'), saveFail: __('Não foi possível salvar a imagem.'), saved: __('Imagem salva em {folder}.'), of: __('Imagem de {title}') }),
      foto: () => ({ name: __('Foto'), view: __('Ver foto'), copy: __('Copiar foto'), save: __('Salvar foto'), copied: __('Foto copiada.'),
        copyFail: __('Não foi possível copiar a foto.'), saveFail: __('Não foi possível salvar a foto.'), saved: __('Foto salva em {folder}.'), of: __('Foto de {title}') }),
      print: () => ({ name: __('Print'), view: __('Ver print'), copy: __('Copiar print'), save: __('Salvar print'), copied: __('Print copiado.'),
        copyFail: __('Não foi possível copiar o print.'), saveFail: __('Não foi possível salvar o print.'), saved: __('Print salvo em {folder}.'), of: __('Print de {title}') }),
    };
    const phrase = (image, key, vars) => { const text = (PHRASES[image && image.noun] || PHRASES.imagem)()[key]; return vars ? text.replace(/\{(\w+)\}/g, (a, k) => (k in vars ? vars[k] : a)) : text; };

    // ---------- copiar, salvar ----------
    async function fetchBlob(url) {
      const res = await win.fetch(url, { cache: 'force-cache' });
      if (!res.ok) throw new Error('fetch');
      return res.blob();
    }
    async function toPng(blob) {
      if (blob.type === 'image/png') return blob;
      const bitmap = await win.createImageBitmap(blob);
      const canvas = el('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d').drawImage(bitmap, 0, 0);
      bitmap.close?.();
      return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
    }
    // GIF não: viraria um quadro parado.
    const canCopy = (image = {}) => !isGif(image.url || '') && (Boolean(desktop?.copyImage) || Boolean(win.isSecureContext && win.navigator.clipboard?.write && win.ClipboardItem));
    // Copiar: a imagem de um endereço ou uma já pronta (blob), sempre em PNG.
    async function copy(image) {
      try {
        const png = await toPng(image.blob || await fetchBlob(image.url));
        if (desktop?.copyImage) { if (!await desktop.copyImage(new Uint8Array(await png.arrayBuffer()))) throw new Error('copy'); }
        else await win.navigator.clipboard.write([new win.ClipboardItem({ 'image/png': png })]);
        notify('ok', phrase(image, 'copied'));
        return true;
      } catch { notify('error', phrase(image, 'copyFail')); return false; }
    }
    const lastWhere = () => { try { const v = JSON.parse(win.localStorage.getItem(LAST) || 'null'); return v && typeof v.folder === 'string' ? v : null; } catch { return null; } };
    async function save(image, where = null) {
      try {
        const blob = await fetchBlob(image.url);
        if (!desktop?.saveImage) {
          const a = el('a');
          a.href = URL.createObjectURL(blob);
          a.download = `${image.stem || __('imagem')}.${EXT[blob.type] || 'png'}`;
          doc.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(a.href), 20000);
          return;
        }
        const target = where === 'ask' ? { ask: true } : where || lastWhere() || {};
        const r = await desktop.saveImage({ data: new Uint8Array(await blob.arrayBuffer()), name: image.stem || __('imagem'), ...target });
        if (r?.canceled) return;
        if (!r?.ok) throw new Error(r?.error || '');
        if (target.folder) { try { win.localStorage.setItem(LAST, JSON.stringify({ folder: target.folder, ...(target.sub ? { sub: target.sub } : {}) })); } catch { /* sem armazenamento */ } }
        notify('ok', phrase(image, 'saved', { folder: r.folder }), desktop.revealImage ? { label: __('Mostrar na pasta'), run: () => desktop.revealImage(r.path) } : null);
      } catch (err) {
        notify('error', err?.message && /^[\p{Lu}\p{Lo}]/u.test(err.message) ? err.message : phrase(image, 'saveFail'));
      }
    }
    // As pastas do app, cada uma com as subpastas dela (um nível), e escolher onde.
    async function saveItems(image) {
      const folders = (await desktop.imageFolders().catch(() => null)) || [];
      const items = folders.map((f) => (f.subfolders?.length
        ? { label: f.name, icon: 'folder', sub: () => [{ label: __('Nesta pasta'), icon: 'folder', run: () => save(image, { folder: f.id }) }, { sep: true },
          ...f.subfolders.map((s) => ({ label: s, icon: 'folder', run: () => save(image, { folder: f.id, sub: s }) }))] }
        : { label: f.name, icon: 'folder', run: () => save(image, { folder: f.id }) }));
      return [...items, { sep: true }, { label: __('Escolher onde salvar…'), icon: 'saveAs', run: () => save(image, 'ask') }];
    }

    // ---------- o menu ----------
    const menus = [];
    const motion = () => win.WssMotion || null;
    function closeMenus(from = 0) {
      clearTimeout(intentTimer);
      for (const m of menus.splice(from)) {
        m.owner?.setAttribute('aria-expanded', 'false');
        if (motion()) motion().leave(m.el); else m.el.remove();
        try { m.onClose?.(); } catch { /* quem pediu cuida */ }
      }
      if (!menus.length) detach();
    }
    // Indo na diagonal até um submenu aberto, o mouse passa por cima dos outros itens: se está
    // indo na direção dele (dentro do triângulo entre onde estava há pouco e a borda do
    // submenu), espera um instante antes de fechar ou abrir outro.
    let trail = [];
    let intentTimer = null;
    const onMove = (e) => {
      const now = performance.now();
      trail.push({ x: e.clientX, y: e.clientY, t: now });
      while (trail.length > 2 && now - trail[0].t > 90) trail.shift();
    };
    const side = (p, a, b) => (p.x - b.x) * (a.y - b.y) - (a.x - b.x) * (p.y - b.y);
    function inTriangle(p, a, b, c) {
      const d1 = side(p, a, b), d2 = side(p, b, c), d3 = side(p, c, a);
      return !(((d1 < 0) || (d2 < 0) || (d3 < 0)) && ((d1 > 0) || (d2 > 0) || (d3 > 0)));
    }
    function headingToSub(level) {
      const sub = menus[level + 1];
      if (!sub || trail.length < 2) return false;
      const from = trail[0], now = trail[trail.length - 1];
      const r = sub.el.getBoundingClientRect();
      const x = sub.dir === 'left' ? r.right : r.left;
      return inTriangle(now, from, { x, y: r.top - 6 }, { x, y: r.bottom + 6 });
    }
    function intent(level, item, run) {
      clearTimeout(intentTimer);
      if (!headingToSub(level)) { run(); return; }
      intentTimer = setTimeout(() => { if (item.matches(':hover') && item.isConnected) run(); }, 260);
    }
    const onDown = (e) => { if (!menus.some((m) => m.el.contains(e.target))) closeMenus(); };
    const onKey = (e) => {
      const level = menus.length - 1;
      const top = menus[level];
      if (!top) return;
      const buttons = [...top.el.querySelectorAll('.img-menu-item:not(:disabled)')];
      const at = buttons.indexOf(doc.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const owner = top.owner; closeMenus(level); owner?.focus(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(at + 1) % buttons.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(at - 1 + buttons.length) % buttons.length]?.focus(); }
      else if (e.key === 'ArrowRight' && doc.activeElement?.getAttribute('aria-haspopup')) { e.preventDefault(); doc.activeElement.click(); }
      else if (e.key === 'ArrowLeft' && level > 0) { e.preventDefault(); const owner = top.owner; closeMenus(level); owner?.focus(); }
      else if (e.key === 'Tab') closeMenus();
    };
    const onAway = () => closeMenus();
    let attached = false;
    function attach() {
      if (attached) return;
      attached = true;
      trail = [];
      doc.addEventListener('pointermove', onMove, true);
      doc.addEventListener('pointerdown', onDown, true);
      doc.addEventListener('keydown', onKey, true);
      win.addEventListener('blur', onAway);
      win.addEventListener('resize', onAway);
      doc.addEventListener('scroll', onAway, true);
    }
    function detach() {
      if (!attached) return;
      attached = false;
      doc.removeEventListener('pointermove', onMove, true);
      doc.removeEventListener('pointerdown', onDown, true);
      doc.removeEventListener('keydown', onKey, true);
      win.removeEventListener('blur', onAway);
      win.removeEventListener('resize', onAway);
      doc.removeEventListener('scroll', onAway, true);
    }
    // items: [{ label, icon, run } | { label, icon, sub: () => items } | { sep: true }]
    //   icon: o nome de um ícone daqui, ou iconEl: um ícone pronto (de quem chama);
    //   checked: ligado (✓ à direita); hint: o atalho, à direita; badge: um número num selinho;
    //   danger: na cor de apagar/encerrar;
    //   switch: true | false, um interruptor: run(ligado) sem fechar o menu; run devolve false
    //   (ou uma promessa de false) quando não deu, e ele volta.
    // onClose: quando este menu fecha (por escolha, Esc ou clique fora). up: abre para cima de y.
    // anchor: um botão; o menu abre em cima dele, alinhado pela direita (embaixo, se não couber),
    // sem nunca cobrir o botão.
    function openMenu(items, { x, y, owner = null, level = 0, focus = false, onClose = null, up = false, anchor = null } = {}) {
      closeMenus(level);
      const box = el('div', 'img-menu motion-pop');
      box.setAttribute('role', 'menu');
      // Chegou no submenu: o que estava esperando para fechar fica como está.
      box.addEventListener('pointerenter', () => clearTimeout(intentTimer));
      for (const it of items) {
        if (it.sep) { if (box.lastChild && !box.lastChild.classList.contains('img-menu-sep')) box.append(el('div', 'img-menu-sep')); continue; }
        const b = el('button', it.danger ? 'img-menu-item is-danger' : 'img-menu-item');
        b.type = 'button';
        b.disabled = it.disabled === true;
        const toggles = typeof it.switch === 'boolean', state = toggles ? it.switch : it.checked;
        b.setAttribute('role', typeof state === 'boolean' ? 'menuitemcheckbox' : 'menuitem');
        if (typeof state === 'boolean') b.setAttribute('aria-checked', String(state));
        const i = el('span', 'img-menu-icon');
        if (it.iconEl) i.append(it.iconEl);
        else i.innerHTML = it.icon ? svg(it.icon) : '';
        b.append(i, el('span', 'img-menu-label', it.label));
        if (it.hint) b.append(el('span', 'img-menu-hint', WssI18n.keys(it.hint)));
        if (it.badge) b.append(el('span', 'img-menu-badge', String(it.badge)));
        if (it.checked) { const c = el('span', 'img-menu-check'); c.innerHTML = svg('check'); b.append(c); }
        if (it.sub) {
          b.setAttribute('aria-haspopup', 'menu');
          b.setAttribute('aria-expanded', 'false');
          const c = el('span', 'img-menu-more');
          c.innerHTML = svg('chevron');
          b.append(c);
          const openSub = async (byKey) => {
            if (b.getAttribute('aria-expanded') === 'true') return;
            const list = await it.sub();
            if (!b.isConnected) return;
            const r = b.getBoundingClientRect();
            b.setAttribute('aria-expanded', 'true');
            openMenu(list, { x: r.right - 4, y: r.top - 6, owner: b, level: level + 1, focus: byKey });
          };
          b.addEventListener('click', () => { clearTimeout(intentTimer); openSub(true); });
          b.addEventListener('pointerenter', () => intent(level, b, () => openSub(false)));
        } else if (toggles) {
          b.classList.add('is-switch');
          b.append(el('span', 'switch-track'));
          b.addEventListener('click', async () => {
            const on = b.getAttribute('aria-checked') !== 'true';
            b.setAttribute('aria-checked', String(on));
            if (await it.run(on) === false) b.setAttribute('aria-checked', String(!on));
          });
          b.addEventListener('pointerenter', () => intent(level, b, () => closeMenus(level + 1)));
        } else {
          b.addEventListener('click', () => { closeMenus(); it.run(); });
          b.addEventListener('pointerenter', () => intent(level, b, () => closeMenus(level + 1)));
        }
        box.append(b);
      }
      if (box.lastChild?.classList.contains('img-menu-sep')) box.lastChild.remove();
      box.style.left = '0px';
      box.style.top = '0px';
      // Em tela cheia só o que está dentro do elemento em tela cheia aparece.
      (doc.fullscreenElement || doc.body).append(box);
      const w = box.offsetWidth, h = box.offsetHeight;
      const vw = win.innerWidth, vh = win.innerHeight;
      // Um submenu abre para o mesmo lado que o de cima abriu (sem cobrir o menu de trás).
      let left = x;
      let dir = 'right';
      if (level > 0 && owner) {
        const ownerLeft = owner.getBoundingClientRect().left;
        const fitsLeft = ownerLeft - w + 4 >= 8;
        if ((menus[level - 1]?.dir === 'left' && fitsLeft) || (left + w > vw - 8 && fitsLeft)) { left = ownerLeft - w + 4; dir = 'left'; }
      } else if (left + w > vw - 8) left = vw - 8 - w;
      let top = Math.min(up && level === 0 ? y - h : y, vh - 8 - h);
      const from = anchor?.getBoundingClientRect();
      if (from) {
        left = Math.min(from.right - w, vw - 8 - w);
        const above = from.top - h - 6, below = from.bottom + 6;
        // Sem lugar em nenhum dos dois: do lado com mais espaço, encostado na borda.
        top = above >= 8 || from.top >= vh - from.bottom ? above : Math.min(below, vh - 8 - h);
      }
      box.style.left = `${Math.max(8, left)}px`;
      box.style.top = `${Math.max(8, top)}px`;
      // Cresce de onde veio: do item (submenu), do botão (menu de botão) ou do clique.
      motion()?.originFrom(box, from || (owner ? owner.getBoundingClientRect() : { x, y }));
      menus.push({ el: box, owner, dir, onClose: level === 0 ? onClose : null });
      attach();
      if (focus) box.querySelector('.img-menu-item')?.focus();
      return box;
    }
    // O menu de uma imagem, no lugar do clique (ou embaixo de um botão: event com o botão).
    async function menu(event, image, { view = null } = {}) {
      event.preventDefault?.();
      event.stopPropagation?.();
      const items = [];
      if (view) items.push({ label: phrase(image, 'view'), icon: 'view', run: view });
      if (canCopy(image)) items.push({ label: phrase(image, 'copy'), icon: 'copy', run: () => copy(image) });
      items.push({ sep: true });
      if (desktop?.saveImage) items.push({ label: __('Salvar em'), icon: 'save', sub: () => saveItems(image) });
      else items.push({ label: phrase(image, 'save'), icon: 'save', run: () => save(image) });
      const at = event.currentTarget instanceof win.Element && event.type !== 'contextmenu' ? event.currentTarget.getBoundingClientRect() : null;
      return openMenu(items, at ? { x: at.left, y: at.bottom + 6, focus: event.detail === 0 } : { x: event.clientX, y: event.clientY, focus: event.detail === 0 });
    }

    // ---------- o visualizador ----------
    function viewer(dialog) {
      dialog.classList.add('image-view');
      dialog.innerHTML = `
        <div class="iv-stage"><img id="image-view-img" class="iv-img" alt="" draggable="false"></div>
        <button type="button" class="icon-btn iv-nav iv-prev" aria-label="${__('Anterior')}" data-tip="${__('Anterior')}" data-tip-sub="←">${svg('left')}</button>
        <button type="button" class="icon-btn iv-nav iv-next" aria-label="${__('Próxima')}" data-tip="${__('Próxima')}" data-tip-sub="→">${svg('right')}</button>
        <div class="iv-bar">
          <div class="iv-info"><b class="iv-title"></b><span class="iv-meta"></span></div>
          <div class="iv-actions">
            <span class="iv-extra"></span>
            <button type="button" class="icon-btn iv-zoom-out" aria-label="${__('Diminuir o zoom')}" data-tip="${__('Diminuir o zoom')}" data-tip-sub="−">${svg('zoomOut')}</button>
            <span class="iv-zoom" aria-live="polite"></span>
            <button type="button" class="icon-btn iv-zoom-in" aria-label="${__('Aumentar o zoom')}" data-tip="${__('Aumentar o zoom')}" data-tip-sub="+">${svg('zoomIn')}</button>
            <button type="button" class="icon-btn iv-size"></button>
            <button type="button" class="icon-btn iv-copy" aria-label="${__('Copiar imagem')}" data-tip="${__('Copiar imagem')}" data-tip-sub="Ctrl+C">${svg('copy')}</button>
            <button type="button" class="icon-btn iv-save" aria-label="${__('Salvar imagem')}" data-tip="${__('Salvar imagem')}" data-tip-sub="Ctrl+S">${svg('save')}</button>
            <button type="button" class="icon-btn iv-close" aria-label="${__('Fechar')}" data-tip="${__('Fechar')}" data-tip-sub="Esc">${svg('close')}</button>
          </div>
        </div>`;
      const q = (sel) => dialog.querySelector(sel);
      const stage = q('.iv-stage');
      const img = q('.iv-img');
      let list = [];
      let index = 0;
      // A escala da imagem; null: o que couber (ajustada se for maior que a janela, senão 1:1).
      let scale = null;
      const MAX_ZOOM = 8;
      let size = 0;
      // A miniatura de cada imagem (de onde ela cresce ao abrir e para onde volta ao fechar).
      let thumbOf = () => null;
      // Ações a mais de quem abriu (a Galeria: enviar no chat, abrir na pasta, apagar), por
      // imagem: actionsOf(item) -> [{ icon (svg), label, run(item, botão), hold }].
      let actionsOf = () => [];
      let onClosed = null;
      let noteTimer = null;
      let entering = null;
      let shutting = false;
      const current = () => list[index];
      const nat = () => ({ w: img.naturalWidth || current()?.width || 0, h: img.naturalHeight || current()?.height || 0 });
      const room = () => ({ w: Math.max(50, stage.clientWidth - 32), h: Math.max(50, stage.clientHeight - 32) });
      const fitScale = () => { const n = nat(), r = room(); return n.w && n.h ? Math.min(r.w / n.w, r.h / n.h) : 1; };
      const near = (a, b) => Math.abs(a - b) < 0.01;
      const autoScale = () => Math.min(1, fitScale());
      const maxScale = () => Math.max(MAX_ZOOM, fitScale());
      const scaleNow = () => scale ?? autoScale();
      // Clique na imagem (ou no botão): da que couber para a outra (1:1 ou ajustada); com zoom,
      // volta para a que couber.
      function toggleTarget() {
        const auto = autoScale();
        if (!near(scaleNow(), auto)) return auto;
        return near(auto, 1) ? fitScale() : 1;
      }
      // O tamanho da imagem na tela.
      function layout() {
        const n = nat();
        if (!n.w) return;
        const fit = fitScale();
        const s = scaleNow();
        img.style.width = `${Math.round(n.w * s)}px`;
        img.style.height = `${Math.round(n.h * s)}px`;
        const over = n.w * s > room().w + 1 || n.h * s > room().h + 1;
        stage.classList.toggle('is-real', over);
        const atFit = near(s, fit);
        const other = atFit ? __('Tamanho original') : __('Ajustar à janela');
        const btn = q('.iv-size');
        btn.innerHTML = svg(atFit ? 'actual' : 'fit');
        btn.setAttribute('aria-label', other);
        btn.dataset.tip = other;
        btn.hidden = near(fit, 1) && near(s, 1);
        const next = toggleTarget();
        img.classList.toggle('can-grow', !btn.hidden && next > s);
        img.classList.toggle('can-shrink', !btn.hidden && next < s);
        q('.iv-zoom').textContent = `${Math.round(s * 100)}%`;
        const zoomOut = q('.iv-zoom-out'), zoomIn = q('.iv-zoom-in');
        zoomOut.disabled = s <= autoScale() + 0.001;
        zoomIn.disabled = s >= maxScale() - 0.001;
        // O botão com o foco desligou (chegou no limite): o foco vai para o outro, senão sai do
        // visualizador e as teclas param.
        if (zoomOut.disabled && doc.activeElement === zoomOut) zoomIn.focus({ preventScroll: true });
        if (zoomIn.disabled && doc.activeElement === zoomIn) zoomOut.focus({ preventScroll: true });
        dialog.dataset.mode = near(s, 1) ? 'real' : atFit ? 'fit' : 'zoom';
      }
      // Muda a escala mantendo o ponto at (na tela) da imagem no mesmo lugar.
      function zoomTo(next, at = null) {
        const n = nat();
        if (!n.w) return;
        let s = Math.min(maxScale(), Math.max(autoScale(), next));
        for (const snap of [fitScale(), 1]) if (Math.abs(s / snap - 1) < 0.04) s = snap;
        const before = img.getBoundingClientRect();
        const box = stage.getBoundingClientRect();
        const p = at || { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        const fx = before.width ? Math.min(1, Math.max(0, (p.x - before.left) / before.width)) : 0.5;
        const fy = before.height ? Math.min(1, Math.max(0, (p.y - before.top) / before.height)) : 0.5;
        // De volta à que couber: segue a janela de novo quando ela muda de tamanho.
        scale = near(s, autoScale()) ? null : s;
        layout();
        const after = img.getBoundingClientRect();
        stage.scrollLeft += after.left + fx * after.width - p.x;
        stage.scrollTop += after.top + fy * after.height - p.y;
      }
      const ZOOM_STEP = 1.25;
      function toggleSize(at = null) {
        if (nat().w) zoomTo(toggleTarget(), at);
      }
      function paintExtra() {
        const it = current();
        const box = q('.iv-extra');
        box.replaceChildren(...(it ? actionsOf(it) : []).map((a) => {
          const b = el('button', 'icon-btn iv-extra-btn');
          b.type = 'button';
          b.innerHTML = a.icon;
          b.setAttribute('aria-label', a.label);
          b.dataset.tip = a.label;
          if (a.hold && win.WssMotion?.hold) win.WssMotion.hold(b, { ms: 1000, hint: a.hold, onConfirm: () => a.run(it, b) });
          else b.addEventListener('click', () => a.run(it, b));
          return b;
        }));
      }
      // Um aviso curto no lugar das informações (ex.: "Enviado no chat.").
      function note(text) {
        clearTimeout(noteTimer);
        q('.iv-meta').textContent = text;
        noteTimer = setTimeout(paintInfo, 3500);
      }
      function paintInfo() {
        const it = current();
        if (!it) return;
        q('.iv-title').textContent = it.title || '';
        const n = nat();
        q('.iv-meta').textContent = [it.subtitle, n.w ? `${n.w} × ${n.h} px` : '', bytes(size), list.length > 1 ? `${index + 1} de ${list.length}` : ''].filter(Boolean).join(' · ');
        q('.iv-prev').hidden = list.length < 2;
        q('.iv-next').hidden = list.length < 2;
        q('.iv-prev').disabled = index <= 0;
        q('.iv-next').disabled = index >= list.length - 1;
        q('.iv-copy').hidden = !canCopy(it);
        q('.iv-copy').setAttribute('aria-label', phrase(it, 'copy'));
        q('.iv-copy').dataset.tip = phrase(it, 'copy');
        q('.iv-save').setAttribute('aria-label', phrase(it, 'save'));
        q('.iv-save').dataset.tip = phrase(it, 'save');
        dialog.setAttribute('aria-label', it.title ? phrase(it, 'of', { title: it.title }) : phrase(it, 'name'));
      }
      // O tamanho do arquivo: o que o navegador já sabe dele ou, sem isso, pergunta ao servidor.
      async function learnSize(it) {
        const entry = win.performance.getEntriesByName(abs(it.url)).at(-1);
        let n = entry ? entry.decodedBodySize || entry.encodedBodySize : 0;
        if (!n && /^(\/(?!\/)|https?:)/.test(it.url)) {
          const res = await win.fetch(it.url, { method: 'HEAD', cache: 'force-cache' }).catch(() => null);
          n = Number(res?.headers.get('content-length')) || 0;
        }
        if (current() === it) { size = n; paintInfo(); }
      }
      function show(i) {
        if (!list.length) return;
        index = Math.max(0, Math.min(list.length - 1, i));
        const it = current();
        scale = null;
        size = 0;
        img.style.width = '';
        img.style.height = '';
        stage.classList.remove('is-real');
        delete dialog.dataset.mode; // volta quando a imagem nova carregar e tiver o tamanho certo
        img.src = it.url;
        clearTimeout(noteTimer);
        paintInfo();
        paintExtra();
        stage.scrollTo(0, 0);
      }
      img.addEventListener('load', () => { layout(); paintInfo(); learnSize(current()); enter(); });
      // Abrir: a imagem cresce da miniatura enquanto o fundo escurece. Se demorar para carregar,
      // só aparece.
      const motion = () => win.WssMotion;
      function enter() {
        const e = entering;
        entering = null;
        if (!e) return;
        clearTimeout(e.timer);
        img.style.opacity = '';
        dialog.classList.remove('is-entering');
        const from = win.performance.now() - e.at < 450 ? motion()?.inView(e.thumb) : null;
        if (!from) return;
        dialog.classList.add('is-zooming');
        motion().zoom(img, from, { radius: motion().radiusOf(e.thumb), toRadius: motion().radiusOf(img) })
          .then(() => dialog.classList.remove('is-zooming'));
      }
      // Fechar: volta para a miniatura (se ela aparece na tela) ou some no lugar.
      async function shut() {
        if (!dialog.open || shutting) return;
        const m = motion();
        if (!m || m.reduced()) { dialog.close(); return; }
        shutting = true;
        entering = null;
        closeMenus();
        const thumb = thumbOf(index);
        const to = img.naturalWidth && img.style.width && !stage.classList.contains('is-real') ? m.inView(thumb) : null;
        dialog.classList.add('is-leaving');
        if (to) {
          dialog.classList.add('is-zooming');
          await m.zoom(img, to, { radius: m.radiusOf(thumb), toRadius: m.radiusOf(img), ms: 260, back: true });
        } else {
          await img.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.96)' }], { duration: 160, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
        }
        dialog.close();
      }
      dialog.addEventListener('cancel', (e) => { if (!shutting && motion() && !motion().reduced()) { e.preventDefault(); shut(); } });
      // Clique na imagem: alterna o tamanho; arrastando (no tamanho original), anda pela imagem.
      let drag = null;
      img.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        drag = { x: e.clientX, y: e.clientY, left: stage.scrollLeft, top: stage.scrollTop, moved: false };
        img.setPointerCapture(e.pointerId);
      });
      img.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
        if (drag.moved && stage.classList.contains('is-real')) { stage.scrollLeft = drag.left - dx; stage.scrollTop = drag.top - dy; img.classList.add('is-dragging'); }
      });
      const endDrag = () => { img.classList.remove('is-dragging'); };
      img.addEventListener('pointerup', (e) => {
        const d = drag;
        drag = null;
        endDrag();
        // A imagem cresce (ou volta) a partir de onde clicou.
        if (d && !d.moved && e.button === 0 && !q('.iv-size').hidden) toggleSize({ x: e.clientX, y: e.clientY });
      });
      img.addEventListener('pointercancel', () => { drag = null; endDrag(); });
      // Fora da imagem: fecha.
      stage.addEventListener('click', (e) => { if (e.target === stage) shut(); });
      dialog.addEventListener('click', (e) => { if (e.target === dialog) shut(); });
      q('.iv-prev').addEventListener('click', () => show(index - 1));
      q('.iv-next').addEventListener('click', () => show(index + 1));
      q('.iv-size').addEventListener('click', () => zoomTo(near(scaleNow(), fitScale()) ? 1 : fitScale()));
      q('.iv-zoom-in').addEventListener('click', () => zoomTo(scaleNow() * ZOOM_STEP));
      q('.iv-zoom-out').addEventListener('click', () => zoomTo(scaleNow() / ZOOM_STEP));
      // Rodinha: zoom no ponto do mouse.
      stage.addEventListener('wheel', (e) => {
        if (!nat().w || !img.style.width || dialog.classList.contains('is-zooming')) return;
        e.preventDefault();
        const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
        zoomTo(scaleNow() * Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.0018), { x: e.clientX, y: e.clientY });
      }, { passive: false });
      q('.iv-copy').addEventListener('click', async () => { if (await copy(current())) win.WssMotion?.confirm(q('.iv-copy')); });
      q('.iv-save').addEventListener('click', (e) => { if (desktop?.saveImage) menuSave(e); else save(current()); });
      q('.iv-close').addEventListener('click', () => shut());
      async function menuSave(e) {
        const anchor = e.currentTarget;
        openMenu(await saveItems(current()), { anchor, focus: e.detail === 0 });
      }
      img.addEventListener('contextmenu', (e) => { const it = current(); if (it) menu(e, it); });
      dialog.addEventListener('keydown', (e) => {
        if (menus.length || e.altKey || e.metaKey) return;
        const ctrl = e.ctrlKey;
        if (!ctrl && e.key === 'ArrowLeft' && index > 0) { e.preventDefault(); show(index - 1); }
        else if (!ctrl && e.key === 'ArrowRight' && index < list.length - 1) { e.preventDefault(); show(index + 1); }
        else if (ctrl && (e.key === 'c' || e.key === 'C') && !String(win.getSelection?.() || '') && canCopy(current())) { e.preventDefault(); copy(current()); }
        else if (ctrl && (e.key === 's' || e.key === 'S')) { e.preventDefault(); save(current()); }
        else if (!ctrl && (e.key === '+' || e.key === '=')) { e.preventDefault(); zoomTo(scaleNow() * ZOOM_STEP); }
        else if (!ctrl && (e.key === '-' || e.key === '_')) { e.preventDefault(); zoomTo(scaleNow() / ZOOM_STEP); }
        else if (!ctrl && e.key === '0') { e.preventDefault(); zoomTo(autoScale()); }
      });
      win.addEventListener('resize', () => { if (dialog.open) layout(); });
      dialog.addEventListener('close', () => {
        closeMenus();
        for (const a of img.getAnimations()) a.cancel();
        img.removeAttribute('src');
        img.style.opacity = '';
        dialog.classList.remove('is-entering', 'is-zooming', 'is-leaving');
        list = [];
        thumbOf = () => null;
        actionsOf = () => [];
        clearTimeout(noteTimer);
        q('.iv-extra').replaceChildren();
        entering = null;
        shutting = false;
        const done = onClosed;
        onClosed = null;
        done?.();
      });
      return {
        // thumb: a miniatura da imagem i (função) ou a da que abriu (elemento).
        open(items, at = 0, { thumb = null, actions = null, onClose = null } = {}) {
          const all = items.filter((it) => it && it.url);
          if (!all.length) { if (dialog.open) shut(); return; }
          const first = list.length === 0 || !dialog.open;
          list = all;
          thumbOf = typeof thumb === 'function' ? thumb : (i) => (i === at ? thumb : null);
          actionsOf = typeof actions === 'function' ? actions : () => [];
          if (onClose) onClosed = onClose;
          if (first && motion() && !motion().reduced()) {
            dialog.classList.add('is-entering');
            img.style.opacity = '0';
            entering = { thumb: thumbOf(at), at: win.performance.now(), timer: setTimeout(() => enter(), 450) };
          }
          if (!dialog.open) dialog.showModal();
          show(at);
          q('.iv-close').focus({ preventScroll: true });
          // O fundo e a barra aparecem no quadro seguinte (a transição precisa do começo).
          if (first) win.requestAnimationFrame(() => win.requestAnimationFrame(() => { if (entering) dialog.classList.remove('is-entering'); }));
        },
        close: () => shut(),
        note,
        get isOpen() { return dialog.open; },
        get index() { return index; },
        get current() { return (dialog.open && current()) || null; },
      };
    }

    // Um menu qualquer no lugar do clique (ex.: o do botão de print).
    // at: { x, y } no lugar do clique (ex.: o menu rápido, no meio de um quadro).
    // anchor: um botão, para abrir encostado nele.
    const popup = (event, items, { owner = null, onClose = null, at = null, up = false, anchor = null } = {}) => {
      event?.preventDefault?.();
      const p = at || { x: event?.clientX, y: event?.clientY };
      return openMenu(items, { x: p.x, y: p.y, owner, onClose, up, anchor, focus: !event || event.detail === 0 });
    };
    return { menu, popup, viewer, copy, save, canCopy, closeMenus };
  }

  window.WssImageTools = Object.freeze({ create });
})();

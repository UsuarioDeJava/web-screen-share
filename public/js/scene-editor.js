// O editor de cenas da transmissão (estilo OBS), para quem transmite e os moderadores dela.
// À esquerda as cenas (uma no ar) e as camadas; no meio o quadro da transmissão (o vídeo de
// verdade, quando dá) com as camadas, que se movem, crescem e giram pelas alças; à direita
// as propriedades da camada escolhida. Cada mudança vai na hora para o servidor (e para a
// sala, se a cena está no ar); dá para desfazer e refazer.
//
// WssSceneEditor.open({ socket, owner, people, video, since, offset, upload, toast, onClose, windowed })
//   owner: o id de quem transmite (null: você); people(): quem está na sala, para escolher os
//   moderadores; video(): o <video> da transmissão (o fundo do quadro); upload(file): manda a
//   imagem e devolve { url, width, height } ou { error }. windowed: o editor ocupa a página
//   toda (a janela própria, scene-editor.html); sem ele, abre numa janela modal da sala.
(() => {
  if (window.WssSceneEditor) return;
  const M = window.WssSceneModel;
  const R = window.WssScene;

  const ICONS = {
    layers: '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>',
    text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    shape: '<rect x="3" y="3" width="18" height="18" rx="4"/>',
    circle: '<circle cx="12" cy="12" r="9"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    timer: '<path d="M10 2h4M12 14l3-3"/><circle cx="12" cy="14" r="8"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14M18 22V8a2 2 0 0 0-2-2H2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M9.9 4.24A9 9 0 0 1 12 4c6.5 0 10 8 10 8a17 17 0 0 1-2.16 3.19M6.6 6.6C3.9 8.4 2 12 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.4-1.6M14.1 14.1a3 3 0 1 1-4.2-4.2M2 2l20 20"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    unlock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.8-1.2"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    left: '<path d="M21 6H3M15 12H3M17 18H3"/>',
    center: '<path d="M21 6H3M17 12H7M19 18H5"/>',
    right: '<path d="M21 6H3M21 12H9M21 18H7"/>',
    bold: '<path d="M6 4h8a4 4 0 0 1 0 8H6zM6 12h9a4 4 0 0 1 0 8H6z"/>',
    italic: '<path d="M19 4h-9M14 20H5M15 4 9 20"/>',
    flip: '<path d="M12 3v18M16 7l4 5-4 5M8 7l-4 5 4 5"/>',
    centerH: '<path d="M12 2v20M7 8h10v8H7z"/>',
    centerV: '<path d="M2 12h20M8 7h8v10H8z"/>',
    play: '<path d="m6 4 14 8-14 8z"/>',
    pause: '<path d="M7 4h3v16H7zM14 4h3v16h-3z"/>',
    reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    live: '<circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>',
    stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
    grip: '<circle cx="9" cy="6" r="1.2" fill="currentColor"/><circle cx="15" cy="6" r="1.2" fill="currentColor"/><circle cx="9" cy="12" r="1.2" fill="currentColor"/><circle cx="15" cy="12" r="1.2" fill="currentColor"/><circle cx="9" cy="18" r="1.2" fill="currentColor"/><circle cx="15" cy="18" r="1.2" fill="currentColor"/>',
    pencil: '<path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/>',
  };
  const TYPE_ICON = { text: 'text', image: 'image', shape: 'shape', clock: 'clock', timer: 'timer', chat: 'chat', web: 'web' };
  // O chat no editor, enquanto a sala não escreveu nada.
  const SAMPLE_CHAT = [
    { id: -3, name: __('Ana'), text: __('Que jogada!'), color: '#ff9ec4', at: 0 },
    { id: -2, name: __('Bruno'), text: 'kkkkk', color: '#8fdcff', at: 0 },
    { id: -1, name: __('Caio'), text: __('Bora de novo'), color: '#b9f5a0', at: 0 },
  ];
  const FADES = [[0, __('Nunca')], [10, '10 s'], [30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min']];
  const FRAME_W = 1920;
  const FRAME_H = 1080;
  const ZONES = [
    ['America/Sao_Paulo', __('Brasília')], ['America/Manaus', __('Manaus')], ['America/Rio_Branco', 'Rio Branco'], ['America/Noronha', __('Noronha')],
    ['Europe/Lisbon', __('Lisboa')], ['America/New_York', __('Nova York')], ['UTC', 'UTC'],
  ];

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const svg = (name) => {
    const span = el('span', 'sce-ico');
    span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
    return span;
  };
  // Botão só com ícone: o nome vai no balão do tema e no aria-label.
  const iconBtn = (name, label, className = 'sce-ib') => {
    const b = el('button', className);
    b.type = 'button';
    b.append(svg(name));
    b.dataset.tip = label;
    b.setAttribute('aria-label', label);
    return b;
  };
  const textBtn = (text, className = 'sce-btn', iconName = null) => {
    const b = el('button', className);
    b.type = 'button';
    if (iconName) b.append(svg(iconName));
    b.append(el('span', null, text));
    return b;
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const round = (v, d = 4) => Math.round(v * 10 ** d) / 10 ** d;
  const localZone = () => { try { return M.validZone(Intl.DateTimeFormat().resolvedOptions().timeZone) || 'America/Sao_Paulo'; } catch { return 'America/Sao_Paulo'; } };

  let current = null;

  async function open(opts) {
    if (current) { current.focus(); return current; }
    const { socket } = opts;
    const offset = () => (opts.offset ? opts.offset() : 0);
    const now = () => Date.now() + offset();
    const call = (event, payload) => new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ error: __('O servidor não respondeu.') }), 10000);
      socket.emit(event, payload, (res) => { clearTimeout(timer); resolve(res || {}); });
    });
    const first = await call('scene:open', { owner: opts.owner || null });
    if (first.error) { if (opts.toast) opts.toast(first.error); return null; }
    if (current) return current;

    const st = { key: first.key, rev: first.rev, doc: first.doc, owner: first.owner, cur: null, sel: null };
    st.cur = (st.doc.active && M.findScene(st.doc, st.doc.active) ? st.doc.active : st.doc.scenes[0].id);
    const sceneOf = () => M.findScene(st.doc, st.cur) || st.doc.scenes[0];
    const layerOf = (id) => sceneOf().layers.find((l) => l.id === id) || null;

    // ---------- a janela ----------
    const windowed = Boolean(opts.windowed);
    const dialog = el(windowed ? 'div' : 'dialog', windowed ? 'sce sce-win' : 'sce');
    if (windowed) dialog.setAttribute('role', 'region');
    dialog.setAttribute('aria-labelledby', 'sce-title');
    const shell = el('div', 'sce-shell');
    const head = el('header', 'sce-head');
    const badge = el('span', 'sce-badge');
    badge.append(svg('layers'));
    const headText = el('div', 'sce-head-text');
    const title = el('h2', 'sce-title', __('Cena'));
    title.id = 'sce-title';
    const sub = el('p', 'sce-sub', st.owner.self ? __('Sua transmissão') : __('Transmissão de {name}', { name: st.owner.name }));
    headText.append(title, sub);
    const liveInfo = el('span', 'sce-onair');
    const sync = el('span', 'sce-sync');
    sync.setAttribute('role', 'status');
    const btnMods = st.owner.self ? textBtn(__('Moderadores'), 'sce-btn sce-btn-soft', 'users') : null;
    // Na janela própria, quem fecha é a própria janela.
    const btnClose = windowed ? null : iconBtn('close', __('Fechar'), 'sce-ib sce-x');
    head.append(badge, headText, liveInfo, el('span', 'sce-grow'), sync);
    if (btnMods) head.append(btnMods);
    if (btnClose) head.append(btnClose);
    if (windowed) document.title = __('Cenas · {textContent}', { textContent: sub.textContent });

    const body = el('div', 'sce-body');
    // Esquerda: cenas e camadas.
    const left = el('aside', 'sce-left');
    const scenesHead = el('div', 'sce-sechead');
    scenesHead.append(el('h3', 'sce-label', __('Cenas')));
    const btnAddScene = iconBtn('plus', __('Nova cena'));
    scenesHead.append(btnAddScene);
    const sceneList = el('div', 'sce-scenes');
    sceneList.setAttribute('role', 'listbox');
    sceneList.setAttribute('aria-label', __('Cenas'));
    const layersHead = el('div', 'sce-sechead');
    layersHead.append(el('h3', 'sce-label', __('Camadas')));
    const layerList = el('div', 'sce-layers');
    layerList.setAttribute('role', 'listbox');
    layerList.setAttribute('aria-label', __('Camadas'));
    left.append(scenesHead, sceneList, layersHead, layerList);

    // Meio: ferramentas e o quadro.
    const center = el('main', 'sce-center');
    const toolbar = el('div', 'sce-toolbar');
    const addGroup = el('div', 'sce-add');
    const btnText = textBtn(__('Texto'), 'sce-tool', 'text');
    const btnImage = textBtn(__('Imagem'), 'sce-tool', 'image');
    const btnShape = textBtn(__('Forma'), 'sce-tool', 'shape');
    const btnClock = textBtn(__('Relógio'), 'sce-tool', 'clock');
    const btnTimer = textBtn(__('Cronômetro'), 'sce-tool', 'timer');
    const btnChat = textBtn(__('Chat'), 'sce-tool', 'chat');
    const btnWeb = textBtn(__('Página da web'), 'sce-tool', 'web');
    addGroup.append(btnText, btnImage, btnShape, btnClock, btnTimer, btnChat, btnWeb);
    // Só com o ícone (pouco espaço), cada ferramenta ganha o balão com o nome.
    const toolTips = () => {
      for (const b of addGroup.children) {
        const label = b.querySelector('span:last-child');
        const iconOnly = label && getComputedStyle(label).display === 'none';
        if (iconOnly) { b.dataset.tip = label.textContent; b.setAttribute('aria-label', label.textContent); } else { delete b.dataset.tip; b.removeAttribute('aria-label'); }
      }
    };
    if (typeof ResizeObserver === 'function') new ResizeObserver(toolTips).observe(addGroup);
    const histGroup = el('div', 'sce-hist');
    const btnUndo = iconBtn('undo', __('Desfazer'));
    const btnRedo = iconBtn('redo', __('Refazer'));
    histGroup.append(btnUndo, btnRedo);
    const btnLive = textBtn(__('Pôr no ar'), 'sce-btn sce-golive', 'live');
    toolbar.append(addGroup, histGroup, el('span', 'sce-grow'), btnLive);
    const stageWrap = el('div', 'sce-stagewrap');
    const stage = el('div', 'sce-stage');
    stage.tabIndex = 0;
    stage.setAttribute('aria-label', __('Quadro da transmissão'));
    const video = el('video', 'sce-video');
    video.muted = true;
    video.autoplay = true;
    video.playsInline = true;
    const empty = el('div', 'sce-novideo', __('Sem imagem da transmissão'));
    // Escurece o que fica fora do quadro: a camada ali continua à vista, mas fora do ar.
    const shade = el('div', 'sce-shade');
    const guides = el('div', 'sce-guides');
    const selBox = el('div', 'sce-selbox');
    selBox.hidden = true;
    for (const h of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      const handle = el('span', `sce-h sce-h-${h}`);
      handle.dataset.h = h;
      selBox.append(handle);
    }
    const knob = el('span', 'sce-knob');
    knob.dataset.h = 'rot';
    selBox.append(knob);
    stage.append(empty, video);
    stageWrap.append(stage);
    center.append(toolbar, stageWrap);
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/jpeg,image/webp,image/gif';
    fileInput.hidden = true;

    // Direita: propriedades.
    const right = el('aside', 'sce-right');
    const status = el('p', 'sce-error');
    status.setAttribute('role', 'alert');

    body.append(left, center, right);
    shell.append(head, body, status);
    dialog.append(shell, fileInput);
    document.body.append(dialog);

    // O quadro: o vídeo da transmissão por trás (quando dá) e a cena por cima. A transmissão
    // pode começar, cair ou voltar com o editor aberto: o fundo acompanha.
    let aspect = { w: 16, h: 9 };
    function syncVideo() {
      const source = opts.video ? opts.video() : null;
      const stream = (source && source.srcObject) || null;
      if (source && source.videoWidth) aspect = { w: source.videoWidth, h: source.videoHeight };
      if (stream === video.srcObject) return;
      video.srcObject = stream;
      if (stream) video.play().catch(() => {});
      empty.hidden = Boolean(stream);
      fitStage();
    }
    const chatFeed = () => {
      const real = opts.chat ? opts.chat() : [];
      return real.length ? real : SAMPLE_CHAT.map((m) => ({ ...m, at: now() }));
    };
    const renderer = R.mount(stage, video, { editing: true, since: () => (opts.since ? opts.since() : 0), offset, aspectW: aspect.w, aspectH: aspect.h, chat: chatFeed });
    stage.append(guides, selBox, shade);
    // Uma margem em volta do quadro: dá para levar uma camada para fora e pegá-la de novo.
    function fitStage() {
      const W = stageWrap.clientWidth;
      const H = stageWrap.clientHeight;
      if (!W || !H) return;
      const vw = video.videoWidth || aspect.w;
      const vh = video.videoHeight || aspect.h;
      const pad = Math.round(clamp(Math.min(W, H) * (windowed ? 0.14 : 0.08), 24, 170));
      const k = Math.min((W - pad * 2) / vw, (H - pad * 2) / vh);
      stage.style.width = `${Math.max(100, vw * k)}px`;
      stage.style.height = `${Math.max(60, vh * k)}px`;
      renderer.layout();
      placeSel();
    }
    syncVideo();
    const videoTimer = setInterval(syncVideo, 1000);
    const resizer = new ResizeObserver(fitStage);
    resizer.observe(stageWrap);
    video.addEventListener('loadedmetadata', fitStage);
    video.addEventListener('resize', fitStage);

    // ---------- mandar mudanças ----------
    let inFlight = 0;
    let errorTimer = null;
    function showError(text) {
      status.textContent = text || '';
      clearTimeout(errorTimer);
      if (text) errorTimer = setTimeout(() => { status.textContent = ''; }, 5000);
    }
    function renderSync() {
      sync.textContent = inFlight ? __('Salvando…') : __('Salvo');
      sync.classList.toggle('busy', inFlight > 0);
    }
    const seqs = new Map(); // camada -> número da última mudança daqui
    let seqN = 0;
    async function send(op) {
      inFlight += 1;
      renderSync();
      const seq = op.t === 'layer:set' ? (seqs.set(op.id, ++seqN), seqN) : 0;
      const res = await call('scene:op', { key: st.key, op });
      inFlight -= 1;
      renderSync();
      if (!alive) return null;
      if (res.error) {
        showError(res.error);
        if (res.closed) close();
        return null;
      }
      st.rev = res.rev;
      // A resposta de uma mudança antiga não desfaz uma mais nova daqui (arrastando).
      if (res.op.t === 'layer:set' && seqs.get(res.op.id) !== seq) return res.op;
      M.applyResult(st.doc, res.op);
      refresh(res.op);
      return res.op;
    }
    // Arrastar e digitar: a camada muda aqui na hora e vai junta, no máximo a cada 60 ms.
    const queued = new Map(); // id -> patch
    let flushTimer = null;
    function queueSet(id, patch) {
      queued.set(id, { ...(queued.get(id) || {}), ...patch });
      if (!flushTimer) flushTimer = setTimeout(flushQueue, 60);
    }
    function flushQueue() {
      flushTimer = null;
      const scene = sceneOf();
      for (const [id, patch] of queued) send({ t: 'layer:set', scene: scene.id, id, patch });
      queued.clear();
    }
    function localSet(id, patch) {
      const scene = sceneOf();
      const i = scene.layers.findIndex((l) => l.id === id);
      if (i < 0) return null;
      const layer = M.cleanLayer({ ...scene.layers[i], ...patch, id, type: scene.layers[i].type });
      if (!layer) return null;
      scene.layers[i] = layer;
      return layer;
    }
    function edit(id, patch) {
      beginEdit();
      // Trocou o modo do cronômetro ou o tipo da forma: o nome que veio sozinho acompanha.
      const old = layerOf(id);
      if (old && 'mode' in patch && old.name === M.TIMER[old.mode]) patch = { ...patch, name: M.TIMER[patch.mode] };
      if (old && 'shape' in patch && old.name === M.SHAPES[old.shape]) patch = { ...patch, name: M.SHAPES[patch.shape] };
      if (!localSet(id, patch)) return;
      queueSet(id, patch);
      renderCanvas();
      renderLayers();
      // Trocar o modo do cronômetro ou o tipo da forma muda os campos.
      if ('mode' in patch || 'shape' in patch) buildProps();
      else syncProps();
    }

    // ---------- desfazer ----------
    const history = new Map(); // cena -> { undo: [], redo: [] }
    const histOf = () => {
      if (!history.has(st.cur)) history.set(st.cur, { undo: [], redo: [] });
      return history.get(st.cur);
    };
    const snapshot = () => JSON.stringify(sceneOf().layers);
    let editSnap = null;
    function beginEdit() { if (editSnap === null) editSnap = snapshot(); }
    function endEdit() {
      if (editSnap === null) return;
      if (editSnap !== snapshot()) pushUndo(editSnap);
      editSnap = null;
    }
    function pushUndo(snap) {
      const h = histOf();
      h.undo.push(snap);
      if (h.undo.length > 80) h.undo.shift();
      h.redo.length = 0;
      renderHist();
    }
    function restore(fromKey, toKey) {
      endEdit();
      const h = histOf();
      if (!h[fromKey].length) return;
      h[toKey].push(snapshot());
      const layers = JSON.parse(h[fromKey].pop());
      sceneOf().layers = layers;
      if (st.sel && !layerOf(st.sel)) st.sel = null;
      renderAll();
      send({ t: 'layers:set', scene: st.cur, layers });
    }
    const undo = () => restore('undo', 'redo');
    const redo = () => restore('redo', 'undo');
    function renderHist() {
      const h = histOf();
      btnUndo.disabled = !h.undo.length;
      btnRedo.disabled = !h.redo.length;
    }
    // Mudanças de estrutura (pôr, tirar, ordem): entram no desfazer quando o servidor aceita.
    async function structural(op) {
      endEdit();
      const snap = snapshot();
      const res = await send(op);
      if (res && op.scene === st.cur) pushUndo(snap);
      return res;
    }

    // ---------- cenas ----------
    let confirmDel = null;
    function renderScenes() {
      const hadFocus = sceneList.contains(document.activeElement) && !document.activeElement.matches('input');
      sceneList.replaceChildren();
      if (hadFocus) requestAnimationFrame(() => sceneList.querySelector('.sce-scene.active')?.focus({ preventScroll: true }));
      for (const scene of st.doc.scenes) {
        const item = el('div', 'sce-scene');
        item.dataset.id = scene.id;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(scene.id === st.cur));
        item.classList.toggle('active', scene.id === st.cur);
        item.classList.toggle('onair', scene.id === st.doc.active);
        item.tabIndex = 0;
        const dot = el('span', 'sce-dot');
        const name = el('span', 'sce-scene-name', scene.name);
        item.append(dot, name);
        if (confirmDel === scene.id) {
          const ask = el('span', 'sce-ask');
          const yes = textBtn(__('Apagar'), 'sce-mini sce-danger');
          const no = textBtn(__('Manter'), 'sce-mini');
          yes.addEventListener('click', (e) => { e.stopPropagation(); confirmDel = null; send({ t: 'scene:del', scene: scene.id }); });
          no.addEventListener('click', (e) => { e.stopPropagation(); confirmDel = null; renderScenes(); });
          ask.append(yes, no);
          item.append(ask);
        } else {
          const acts = el('span', 'sce-acts');
          const ren = iconBtn('pencil', __('Renomear'), 'sce-ib sce-ib-sm');
          const dup = iconBtn('copy', __('Duplicar'), 'sce-ib sce-ib-sm');
          const del = iconBtn('trash', __('Apagar'), 'sce-ib sce-ib-sm');
          ren.addEventListener('click', (e) => { e.stopPropagation(); renameScene(scene, name); });
          dup.addEventListener('click', (e) => {
            e.stopPropagation();
            const index = st.doc.scenes.indexOf(scene) + 1;
            send({ t: 'scene:add', index, data: { name: __('{name} (cópia)', { name: scene.name }).slice(0, M.LIMITS.name), layers: scene.layers } }).then((res) => { if (res) { st.cur = res.data.id; st.sel = null; renderAll(); } });
          });
          del.disabled = st.doc.scenes.length <= 1;
          del.addEventListener('click', (e) => { e.stopPropagation(); confirmDel = scene.id; renderScenes(); });
          acts.append(ren, dup, del);
          item.append(acts);
        }
        item.addEventListener('click', () => selectScene(scene.id));
        item.addEventListener('dblclick', () => renameScene(scene, name));
        item.addEventListener('keydown', (e) => { if (e.key === 'Enter') selectScene(scene.id); });
        sceneList.append(item);
      }
      btnAddScene.disabled = st.doc.scenes.length >= M.LIMITS.scenes;
    }
    function renameScene(scene, nameEl) {
      const input = el('input', 'sce-rename');
      input.value = scene.name;
      input.maxLength = M.LIMITS.name;
      nameEl.replaceWith(input);
      input.focus();
      input.select();
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        const value = input.value.trim();
        if (ok && value && value !== scene.name) { scene.name = value; send({ t: 'scene:set', scene: scene.id, name: value }); }
        renderScenes();
        renderTop();
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') { e.stopPropagation(); finish(false); } });
      input.addEventListener('blur', () => finish(true));
      input.addEventListener('click', (e) => e.stopPropagation());
    }
    function selectScene(id) {
      if (id === st.cur) return;
      endEdit();
      st.cur = id;
      st.sel = null;
      renderAll();
    }

    // ---------- camadas ----------
    let dragId = null;
    function renderLayers() {
      const scene = sceneOf();
      // O foco fica na camada escolhida (a lista é refeita).
      const hadFocus = layerList.contains(document.activeElement);
      layerList.replaceChildren();
      if (hadFocus) requestAnimationFrame(() => (layerList.querySelector('.sce-layer.active') || stage).focus({ preventScroll: true }));
      if (!scene.layers.length) {
        layerList.append(el('p', 'sce-empty', __('Nenhuma camada. Adicione pelo menu de cima.')));
        return;
      }
      // A de cima (a última) primeiro, como no OBS.
      for (const layer of [...scene.layers].reverse()) {
        const item = el('div', 'sce-layer');
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', String(layer.id === st.sel));
        item.classList.toggle('active', layer.id === st.sel);
        item.classList.toggle('off', !layer.visible);
        item.draggable = true;
        item.dataset.id = layer.id;
        item.tabIndex = 0;
        const grip = svg('grip');
        grip.classList.add('sce-grip');
        const name = el('span', 'sce-layer-name', layer.name);
        const eye = iconBtn(layer.visible ? 'eye' : 'eyeOff', layer.visible ? __('Esconder') : __('Mostrar'), 'sce-ib sce-ib-sm');
        const lock = iconBtn(layer.locked ? 'lock' : 'unlock', layer.locked ? __('Destravar') : __('Travar'), `sce-ib sce-ib-sm${layer.locked ? ' on' : ''}`);
        eye.addEventListener('click', (e) => { e.stopPropagation(); edit(layer.id, { visible: !layer.visible }); endEdit(); });
        lock.addEventListener('click', (e) => { e.stopPropagation(); edit(layer.id, { locked: !layer.locked }); endEdit(); });
        item.append(grip, svg(TYPE_ICON[layer.type]), name, eye, lock);
        item.addEventListener('click', () => select(layer.id));
        item.addEventListener('dblclick', () => focusName());
        item.addEventListener('keydown', (e) => { if (e.key === 'Enter') select(layer.id); });
        item.addEventListener('dragstart', (e) => { dragId = layer.id; item.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', layer.id); });
        item.addEventListener('dragend', () => { dragId = null; item.classList.remove('dragging'); for (const n of layerList.children) n.classList.remove('drop-above', 'drop-below'); });
        item.addEventListener('dragover', (e) => {
          if (!dragId || dragId === layer.id) return;
          e.preventDefault();
          const r = item.getBoundingClientRect();
          const above = e.clientY < r.top + r.height / 2;
          item.classList.toggle('drop-above', above);
          item.classList.toggle('drop-below', !above);
        });
        item.addEventListener('dragleave', () => item.classList.remove('drop-above', 'drop-below'));
        item.addEventListener('drop', (e) => {
          e.preventDefault();
          if (!dragId || dragId === layer.id) return;
          const r = item.getBoundingClientRect();
          const above = e.clientY < r.top + r.height / 2;
          // A lista está de cabeça para baixo: "em cima" na lista é depois no documento.
          const ids = scene.layers.map((l) => l.id).filter((id) => id !== dragId);
          const at = ids.indexOf(layer.id) + (above ? 1 : 0);
          ids.splice(at, 0, dragId);
          const byId = new Map(scene.layers.map((l) => [l.id, l]));
          const snap = snapshot();
          scene.layers = ids.map((id) => byId.get(id));
          pushUndo(snap);
          renderAll();
          send({ t: 'layer:order', scene: scene.id, ids });
        });
        layerList.append(item);
      }
    }

    // ---------- pôr camadas ----------
    // O corte da imagem: tirar volta a imagem inteira, no mesmo lugar e na mesma escala.
    const isCropped = (l) => Boolean(l && l.type === 'image' && (l.cropL || l.cropR || l.cropT || l.cropB));
    function uncropPatch(l) {
      const keepX = 1 - (l.cropL || 0) - (l.cropR || 0);
      const keepY = 1 - (l.cropT || 0) - (l.cropB || 0);
      const boxW = l.w * FRAME_W;
      const boxH = boxW / l.ar;
      const imgW = boxW / keepX;
      const imgH = boxH / keepY;
      // Do centro do pedaço ao centro da imagem inteira (girando junto).
      const ox = (0.5 - ((l.cropL || 0) + keepX / 2)) * imgW;
      const oy = (0.5 - ((l.cropT || 0) + keepY / 2)) * imgH;
      const t = (l.rot * Math.PI) / 180;
      const gx = ox * Math.cos(t) - oy * Math.sin(t);
      const gy = ox * Math.sin(t) + oy * Math.cos(t);
      return { x: round(l.x + gx / FRAME_W), y: round(l.y + gy / FRAME_H), w: round(imgW / FRAME_W), ar: round(imgW / imgH, 4), cropL: 0, cropR: 0, cropT: 0, cropB: 0 };
    }
    function addLayer(layer) {
      const scene = sceneOf();
      if (scene.layers.length >= M.LIMITS.layers) { showError(__('Uma cena pode ter até {layers} camadas.', { layers: M.LIMITS.layers })); return; }
      const made = M.cleanLayer(layer);
      structural({ t: 'layer:add', scene: scene.id, layer: made }).then((res) => {
        if (!res) return;
        select(res.layer.id);
        if (res.layer.type === 'text') focusText();
      });
    }
    btnText.addEventListener('click', () => addLayer({ type: 'text', text: __('Texto'), size: 72, x: 0.5, y: 0.5 }));
    btnShape.addEventListener('click', () => addLayer({ type: 'shape', shape: 'rect', w: 0.32, h: 0.12, x: 0.5, y: 0.82, fill: '#6b48f0', fill2: '#2f8fff', angle: 120, radius: 28, shadow: 0.4, enter: 'up' }));
    btnClock.addEventListener('click', () => addLayer({ type: 'clock', format: 'hm', tz: localZone(), size: 52, x: 0.92, y: 0.08, bgA: 0.45, pad: 14, radius: 14, shadow: 0 }));
    btnTimer.addEventListener('click', () => addLayer({ type: 'timer', mode: 'live', size: 52, x: 0.08, y: 0.08, bgA: 0.45, pad: 14, radius: 14, shadow: 0 }));
    btnWeb.addEventListener('click', () => { addLayer({ type: 'web', x: 0.8, y: 0.5, w: 0.3, h: 0.6 }); setTimeout(() => right.querySelector('.sce-url')?.focus(), 0); });
    btnChat.addEventListener('click', () => addLayer({ type: 'chat', x: 0.17, y: 0.7, w: 0.3, size: 30, lines: 6, bold: false, align: 'left', bg: '#0b0d15', bgA: 0.6, pad: 12, radius: 14, shadow: 0.3 }));
    btnImage.addEventListener('click', () => { fileInput.dataset.mode = 'add'; fileInput.value = ''; fileInput.click(); });
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) { showError(__('Use PNG, JPG, WebP ou GIF.')); return; }
      if (file.size > 8 * 1024 * 1024) { showError(__('A imagem pode ter até 8 MB.')); return; }
      inFlight += 1;
      renderSync();
      const res = await opts.upload(file);
      inFlight -= 1;
      renderSync();
      if (!alive) return;
      if (!res || res.error) { showError((res && res.error) || __('Não foi possível mandar a imagem.')); return; }
      const ar = res.width && res.height ? res.width / res.height : 1;
      if (fileInput.dataset.mode === 'swap' && st.sel && layerOf(st.sel)?.type === 'image') {
        const layer = layerOf(st.sel);
        edit(layer.id, { src: res.url, ar, cropL: 0, cropR: 0, cropT: 0, cropB: 0 });
        endEdit();
        return;
      }
      // Do tamanho que ela tem num quadro de 1080p (cabendo no quadro).
      const w = clamp(res.width / FRAME_W, 0.04, 0.9);
      const fitsH = (w * FRAME_W) / ar <= FRAME_H * 0.9 ? w : (FRAME_H * 0.9 * ar) / FRAME_W;
      addLayer({ type: 'image', src: res.url, ar, w: round(fitsH), x: 0.5, y: 0.5, name: file.name.replace(/\.[^.]+$/, '').slice(0, M.LIMITS.name) });
    });

    // ---------- seleção e o quadro ----------
    function select(id) {
      if (st.sel === id) return;
      endEdit();
      st.sel = id;
      renderLayers();
      buildProps();
      placeSel();
    }
    function renderCanvas() {
      renderer.set(sceneOf().layers, st.cur);
      placeSel();
    }
    // A caixa da seleção em cima da camada (girada junto).
    function placeSel() {
      const layer = st.sel && layerOf(st.sel);
      const node = layer && renderer.nodeOf(layer.id);
      if (!layer || !node || !layer.visible) { selBox.hidden = true; return; }
      const frame = renderer.frame();
      selBox.hidden = false;
      selBox.style.left = `${frame.left + layer.x * frame.width}px`;
      selBox.style.top = `${frame.top + layer.y * frame.height}px`;
      selBox.style.width = `${node.offsetWidth}px`;
      selBox.style.height = `${node.offsetHeight}px`;
      selBox.style.transform = `translate(-50%, -50%) rotate(${layer.rot}deg)`;
      selBox.classList.toggle('locked', layer.locked);
      selBox.classList.toggle('texty', layer.type !== 'image' && layer.type !== 'shape');
    }

    // Arrastar: mover, mudar o tamanho (alças) e girar (o botão de cima).
    let drag = null;
    const SNAP = 7; // px na tela
    function framePoint(e) {
      const r = renderer.root.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
    }
    // Até onde vai o meio de uma camada arrastada: o que se vê do quadro e da margem.
    function reach() {
      const w = stageWrap.getBoundingClientRect();
      const f = renderer.root.getBoundingClientRect();
      const edge = 14;
      if (!f.width || !f.height) return { x0: -1, x1: 2, y0: -1, y1: 2 };
      return {
        x0: Math.max(-1, (w.left + edge - f.left) / f.width), x1: Math.min(2, (w.right - edge - f.left) / f.width),
        y0: Math.max(-1, (w.top + edge - f.top) / f.height), y1: Math.min(2, (w.bottom - edge - f.top) / f.height),
      };
    }
    function showGuides(lines) {
      guides.replaceChildren();
      const frame = renderer.frame();
      for (const [axis, v] of lines) {
        const g = el('span', `sce-guide sce-guide-${axis}`);
        if (axis === 'x') { g.style.left = `${frame.left + v * frame.width}px`; g.style.top = `${frame.top}px`; g.style.height = `${frame.height}px`; } else { g.style.top = `${frame.top + v * frame.height}px`; g.style.left = `${frame.left}px`; g.style.width = `${frame.width}px`; }
        guides.append(g);
      }
    }
    // No quadro e na margem em volta (as camadas que saíram do quadro ficam ali).
    stageWrap.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      stage.focus({ preventScroll: true });
      const handle = e.target.closest('.sce-h, .sce-knob');
      const nodeEl = e.target.closest('.scn-l');
      let layer = null;
      if (handle && st.sel) layer = layerOf(st.sel);
      else if (nodeEl) layer = layerOf(nodeEl.dataset.id);
      if (!layer) { select(null); return; }
      if (layer.id !== st.sel) select(layer.id);
      if (layer.locked) return;
      e.preventDefault();
      stageWrap.setPointerCapture(e.pointerId);
      const node = renderer.nodeOf(layer.id);
      const p = framePoint(e);
      beginEdit();
      drag = {
        id: layer.id, mode: handle ? (handle.dataset.h === 'rot' ? 'rot' : 'size') : 'move', h: handle ? handle.dataset.h : null,
        p0: p, l0: { ...layer }, bw: node.offsetWidth, bh: node.offsetHeight, reach: reach(),
      };
      selBox.classList.add('dragging');
    });
    stageWrap.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = framePoint(e);
      const l0 = drag.l0;
      const W = p.w || 1;
      const H = p.h || 1;
      const dx = p.x - drag.p0.x;
      const dy = p.y - drag.p0.y;
      if (drag.mode === 'move') {
        let x = l0.x + dx / W;
        let y = l0.y + dy / H;
        if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) y = l0.y; else x = l0.x; }
        const lines = [];
        if (!e.altKey) {
          // Gruda no meio e nas bordas do quadro (o centro e os lados da camada).
          const hw = drag.bw / 2 / W;
          const hh = drag.bh / 2 / H;
          const snapAxis = (v, half, size, axis) => {
            // Também logo fora do quadro (a camada guardada ali, pronta para entrar).
            for (const [target, edge] of [[0.5, 0], [0, -1], [1, 1], [0.5, -1], [0.5, 1], [0, 1], [1, -1]]) {
              const at = v + edge * half;
              if (Math.abs(at - target) * size < SNAP && (edge === 0 || target !== 0.5)) { lines.push([axis, target]); return target - edge * half; }
            }
            return v;
          };
          if (!l0.rot) {
            x = snapAxis(x, hw, W, 'x');
            y = snapAxis(y, hh, H, 'y');
          } else {
            if (Math.abs(x - 0.5) * W < SNAP) { x = 0.5; lines.push(['x', 0.5]); }
            if (Math.abs(y - 0.5) * H < SNAP) { y = 0.5; lines.push(['y', 0.5]); }
          }
        }
        const r = drag.reach;
        x = clamp(x, Math.min(r.x0, l0.x), Math.max(r.x1, l0.x));
        y = clamp(y, Math.min(r.y0, l0.y), Math.max(r.y1, l0.y));
        showGuides(lines);
        apply({ x: round(x), y: round(y) });
      } else if (drag.mode === 'rot') {
        const c = { x: l0.x * W, y: l0.y * H };
        const a0 = Math.atan2(drag.p0.y - c.y, drag.p0.x - c.x);
        const a1 = Math.atan2(p.y - c.y, p.x - c.x);
        let deg = l0.rot + ((a1 - a0) * 180) / Math.PI;
        deg = ((((deg + 180) % 360) + 360) % 360) - 180;
        if (e.shiftKey) deg = Math.round(deg / 15) * 15;
        else for (const right of [-180, -90, 0, 90, 180]) if (Math.abs(deg - right) < 3) deg = right;
        apply({ rot: round(deg === -180 ? 180 : deg, 2) });
      } else if (e.altKey && l0.type === 'image') {
        // Alt + alça: corta a imagem (como no OBS). O lado oposto fica parado e o que sobra
        // continua do mesmo tamanho na tela.
        const t = (l0.rot * Math.PI) / 180;
        const lx = dx * Math.cos(t) + dy * Math.sin(t);
        const ly = -dx * Math.sin(t) + dy * Math.cos(t);
        const sx = drag.h.includes('e') ? 1 : drag.h.includes('w') ? -1 : 0;
        const sy = drag.h.includes('s') ? 1 : drag.h.includes('n') ? -1 : 0;
        const c = { L: l0.cropL || 0, R: l0.cropR || 0, T: l0.cropT || 0, B: l0.cropB || 0 };
        const imgW = drag.bw / (1 - c.L - c.R);
        const imgH = drag.bh / (1 - c.T - c.B);
        if (sx > 0) c.R = clamp((l0.cropR || 0) - lx / imgW, 0, 0.95 - c.L);
        if (sx < 0) c.L = clamp((l0.cropL || 0) + lx / imgW, 0, 0.95 - c.R);
        if (sy > 0) c.B = clamp((l0.cropB || 0) - ly / imgH, 0, 0.95 - c.T);
        if (sy < 0) c.T = clamp((l0.cropT || 0) + ly / imgH, 0, 0.95 - c.B);
        const bw = imgW * (1 - c.L - c.R);
        const bh = imgH * (1 - c.T - c.B);
        const shiftX = sx ? (sx * (bw - drag.bw)) / 2 : 0;
        const shiftY = sy ? (sy * (bh - drag.bh)) / 2 : 0;
        const gx = shiftX * Math.cos(t) - shiftY * Math.sin(t);
        const gy = shiftX * Math.sin(t) + shiftY * Math.cos(t);
        apply({ x: round(l0.x + gx / W), y: round(l0.y + gy / H), w: round(bw / W), ar: round(bw / bh, 4),
          cropL: round(c.L, 4), cropR: round(c.R, 4), cropT: round(c.T, 4), cropB: round(c.B, 4) });
      } else {
        // Tamanho: o lado oposto à alça fica parado (com a camada girada também). A proporção
        // fica (nas formas, puxando pelo canto); Ctrl ou Shift soltam.
        const t = (l0.rot * Math.PI) / 180;
        const lx = dx * Math.cos(t) + dy * Math.sin(t);
        const ly = -dx * Math.sin(t) + dy * Math.cos(t);
        const sx = drag.h.includes('e') ? 1 : drag.h.includes('w') ? -1 : 0;
        const sy = drag.h.includes('s') ? 1 : drag.h.includes('n') ? -1 : 0;
        let bw = Math.max(8, drag.bw + sx * lx);
        let bh = Math.max(8, drag.bh + sy * ly);
        const boxy = l0.type === 'shape' || l0.type === 'web';
        const texty = l0.type !== 'image' && !boxy;
        const free = e.shiftKey || e.ctrlKey || e.metaKey;
        const keep = l0.type === 'image' ? !free : boxy ? sx !== 0 && sy !== 0 && !free : sx !== 0 && sy !== 0;
        if (keep) {
          const k = sx && sy ? (Math.abs(bw / drag.bw - 1) > Math.abs(bh / drag.bh - 1) ? bw / drag.bw : bh / drag.bh) : sx ? bw / drag.bw : bh / drag.bh;
          bw = Math.max(8, drag.bw * k);
          bh = Math.max(8, drag.bh * k);
        }
        const shiftX = sx ? (sx * (bw - drag.bw)) / 2 : 0;
        const shiftY = sy ? (sy * (bh - drag.bh)) / 2 : 0;
        const gx = shiftX * Math.cos(t) - shiftY * Math.sin(t);
        const gy = shiftX * Math.sin(t) + shiftY * Math.cos(t);
        const patch = { x: round(l0.x + gx / W), y: round(l0.y + gy / H) };
        if (l0.type === 'image') { patch.w = round(bw / W); if (!keep) patch.ar = round(bw / bh, 4); }
        else if (boxy) { patch.w = round(bw / W); patch.h = round(bh / H); }
        else if (texty) {
          if (sx && sy) {
            // Canto: a letra cresce junto.
            const k = bw / drag.bw;
            patch.size = Math.round(clamp(l0.size * k, 8, 400));
            if (l0.w > 0) patch.w = round(l0.w * k);
          } else if (sx) patch.w = round(bw / W);
        }
        apply(patch);
      }
    });
    function apply(patch) {
      if (!drag) return;
      if (!localSet(drag.id, patch)) return;
      queueSet(drag.id, patch);
      renderCanvas();
      syncProps();
    }
    const endDrag = () => {
      if (!drag) return;
      drag = null;
      selBox.classList.remove('dragging');
      guides.replaceChildren();
      endEdit();
      renderLayers();
    };
    stageWrap.addEventListener('pointerup', endDrag);
    stageWrap.addEventListener('pointercancel', endDrag);
    stageWrap.addEventListener('dblclick', (e) => {
      const nodeEl = e.target.closest('.scn-l');
      const layer = nodeEl && layerOf(nodeEl.dataset.id);
      if (layer && layer.type === 'text') focusText();
    });

    // ---------- propriedades ----------
    let propsFor = null;
    const binders = []; // atualizam os campos quando a camada muda (sem mexer no que está em foco)
    function section(title) {
      const sec = el('section', 'sce-sec');
      if (title) sec.append(el('h4', 'sce-label', title));
      right.append(sec);
      return sec;
    }
    const rowOf = (label, ...controls) => {
      const r = el('label', 'sce-row');
      r.append(el('span', 'sce-row-name', label), ...controls);
      return r;
    };
    // Um campo ligado a uma propriedade da camada: get/set convertem (ex.: x em px de 1920).
    function bind(input, { get, set, event = 'input' }) {
      const update = () => {
        const layer = layerOf(propsFor);
        if (!layer || document.activeElement === input) return;
        const v = get(layer);
        if (input.type === 'checkbox') input.checked = Boolean(v);
        else if (String(input.value) !== String(v)) input.value = v;
      };
      input.addEventListener(event, () => {
        const layer = layerOf(propsFor);
        if (!layer) return;
        const value = input.type === 'checkbox' ? input.checked : input.type === 'number' || input.type === 'range' ? Number(input.value) : input.value;
        if (input.type === 'number' && !Number.isFinite(value)) return;
        edit(layer.id, set(value, layer));
      });
      input.addEventListener('change', () => endEdit());
      input.addEventListener('blur', () => { endEdit(); update(); });
      binders.push(update);
      update();
      return input;
    }
    const numberInput = (min, max, step = 1) => {
      const i = el('input', 'sce-num');
      i.type = 'number';
      i.min = String(min);
      i.max = String(max);
      i.step = String(step);
      return i;
    };
    const rangeInput = (min, max, step = 1) => {
      const i = el('input', 'sce-range');
      i.type = 'range';
      i.min = String(min);
      i.max = String(max);
      i.step = String(step);
      return i;
    };
    const colorInput = () => {
      const i = el('input', 'sce-color');
      i.type = 'color';
      return i;
    };
    const selectInput = (options) => {
      const s = el('select', 'sce-select');
      for (const [value, label] of options) {
        const o = el('option', null, label);
        o.value = value;
        s.append(o);
      }
      return s;
    };
    // Botões que ligam e desligam (negrito, itálico...) e grupos de botões (alinhamento).
    function toggle(iconName, label, key) {
      const b = iconBtn(iconName, label, 'sce-ib sce-toggle');
      b.addEventListener('click', () => { const layer = layerOf(propsFor); if (layer) { edit(layer.id, { [key]: !layer[key] }); endEdit(); } });
      binders.push(() => { const layer = layerOf(propsFor); if (layer) { b.classList.toggle('on', Boolean(layer[key])); b.setAttribute('aria-pressed', String(Boolean(layer[key]))); } });
      return b;
    }
    function seg(options, key, { iconOnly = false } = {}) {
      const wrap = el('div', 'sce-seg');
      const buttons = options.map(([value, label, iconName]) => {
        const b = iconOnly ? iconBtn(iconName, label, 'sce-segbtn') : textBtn(label, 'sce-segbtn', iconName || null);
        b.addEventListener('click', () => { const layer = layerOf(propsFor); if (layer) { edit(layer.id, { [key]: value }); endEdit(); } });
        wrap.append(b);
        return [value, b];
      });
      binders.push(() => { const layer = layerOf(propsFor); if (layer) for (const [value, b] of buttons) { b.classList.toggle('active', layer[key] === value); b.setAttribute('aria-pressed', String(layer[key] === value)); } });
      return wrap;
    }
    const pct = (v) => `${Math.round(v * 100)}%`;
    function rangeRow(label, key, min, max, step, { scale = 1, fmt = (v) => String(v) } = {}) {
      const input = rangeInput(min, max, step);
      const val = el('span', 'sce-val');
      bind(input, { get: (l) => round(l[key] * scale, 3), set: (v) => ({ [key]: v / scale }) });
      binders.push(() => { const layer = layerOf(propsFor); if (layer) val.textContent = fmt(layer[key]); });
      val.textContent = fmt(layerOf(propsFor)[key]);
      return rowOf(label, input, val);
    }

    function textStyle(layer) {
      const font = section(__('Letra'));
      font.append(rowOf(__('Fonte'), bind(selectInput(Object.entries(M.FONTS)), { get: (l) => l.font, set: (v) => ({ font: v }), event: 'change' })));
      const size = numberInput(8, 400);
      bind(size, { get: (l) => l.size, set: (v) => ({ size: clamp(Math.round(v), 8, 400) }) });
      const color = colorInput();
      bind(color, { get: (l) => l.color, set: (v) => ({ color: v }) });
      font.append(rowOf(__('Tamanho'), size, color));
      const chat = layer.type === 'chat';
      const tools = el('div', 'sce-tools');
      tools.append(toggle('bold', __('Negrito'), 'bold'), toggle('italic', __('Itálico'), 'italic'));
      if (!chat) tools.append(el('span', 'sce-sep'), seg([['left', __('Alinhar à esquerda'), 'left'], ['center', __('Centralizar'), 'center'], ['right', __('Alinhar à direita'), 'right']], 'align', { iconOnly: true }));
      font.append(tools);
      font.append(rangeRow(__('Espaço entre letras'), 'spacing', -5, 40, 0.5, { fmt: (v) => `${v}` }));
      if (layer.type === 'text') font.append(rangeRow(__('Altura da linha'), 'lineH', 0.8, 2.5, 0.05, { fmt: (v) => v.toFixed(2) }));
      const wrapW = numberInput(chat ? 120 : 0, 5760);
      bind(wrapW, { get: (l) => Math.round(l.w * FRAME_W), set: (v) => ({ w: clamp(v, chat ? 120 : 0, 5760) / FRAME_W }) });
      font.append(rowOf(__('Largura'), wrapW, el('span', 'sce-unit', 'px')));
      const look = section(__('Contorno e fundo'));
      const stroke = colorInput();
      bind(stroke, { get: (l) => l.stroke, set: (v) => ({ stroke: v }) });
      const strokeW = rangeInput(0, 24, 0.5);
      bind(strokeW, { get: (l) => l.strokeW, set: (v) => ({ strokeW: v }) });
      look.append(rowOf(__('Contorno'), strokeW, stroke));
      look.append(rangeRow(__('Sombra'), 'shadow', 0, 1, 0.05, { fmt: pct }));
      const bg = colorInput();
      bind(bg, { get: (l) => l.bg, set: (v) => ({ bg: v }) });
      const bgA = rangeInput(0, 1, 0.05);
      bind(bgA, { get: (l) => l.bgA, set: (v) => ({ bgA: v }) });
      look.append(rowOf(chat ? __('Balão') : __('Fundo'), bgA, bg));
      look.append(rangeRow(__('Margem'), 'pad', 0, 120, 1, { fmt: (v) => `${v} px` }));
      look.append(rangeRow(__('Cantos'), 'radius', 0, 300, 1, { fmt: (v) => `${v} px` }));
    }

    function buildProps() {
      right.replaceChildren();
      binders.length = 0;
      propsFor = st.sel;
      const layer = st.sel && layerOf(st.sel);
      if (!layer) { buildSceneProps(); return; }
      // Cabeçalho: o tipo, o nome, duplicar e apagar.
      const top = el('div', 'sce-props-head');
      const typeIcon = svg(TYPE_ICON[layer.type]);
      typeIcon.classList.add('sce-props-ico');
      const name = el('input', 'sce-name');
      name.maxLength = M.LIMITS.name;
      name.setAttribute('aria-label', __('Nome da camada'));
      bind(name, { get: (l) => l.name, set: (v) => ({ name: v }) });
      const dup = iconBtn('copy', __('Duplicar'));
      const del = iconBtn('trash', __('Apagar'), 'sce-ib sce-ib-danger');
      dup.addEventListener('click', duplicate);
      del.addEventListener('click', remove);
      top.append(typeIcon, name, dup, del);
      right.append(top);

      if (layer.type === 'text') {
        const sec = section(__('Texto'));
        const area = el('textarea', 'sce-textarea');
        area.rows = 3;
        area.maxLength = M.LIMITS.text;
        area.setAttribute('aria-label', __('Texto'));
        // O nome acompanha o texto enquanto ninguém deu outro nome.
        const autoName = (text) => text.replace(/\s+/g, ' ').trim().slice(0, 28) || __('Texto');
        bind(area, { get: (l) => l.text, set: (v, l) => ({ text: v, ...(l.name === autoName(l.text) ? { name: autoName(v) } : {}) }) });
        sec.append(area);
      }
      if (layer.type === 'clock') {
        const sec = section(__('Relógio'));
        sec.append(rowOf(__('Mostra'), bind(selectInput(Object.entries(M.CLOCK)), { get: (l) => l.format, set: (v) => ({ format: v }), event: 'change' })));
        const zones = [...ZONES];
        if (!zones.some(([z]) => z === layer.tz)) zones.unshift([layer.tz, layer.tz.split('/').pop().replace(/_/g, ' ')]);
        sec.append(rowOf(__('Fuso'), bind(selectInput(zones), { get: (l) => l.tz, set: (v) => ({ tz: v }), event: 'change' })));
      }
      if (layer.type === 'timer') buildTimer();
      if (layer.type === 'chat') {
        const sec = section(__('Chat'));
        sec.append(rangeRow(__('Mensagens'), 'lines', 1, 12, 1, { fmt: (v) => String(v) }));
        sec.append(rowOf(__('Somem depois'), bind(selectInput(FADES.map(([v, l]) => [String(v), l])), { get: (l) => String(l.fade), set: (v) => ({ fade: Number(v) }), event: 'change' })));
        const names = el('input', 'sce-check');
        names.type = 'checkbox';
        bind(names, { get: (l) => l.names, set: (v) => ({ names: v }), event: 'change' });
        sec.append(rowOf(__('Nomes coloridos'), names));
      }
      if (layer.type === 'image') {
        const sec = section(__('Imagem'));
        const swap = textBtn(__('Trocar imagem'), 'sce-btn sce-btn-soft', 'image');
        swap.addEventListener('click', () => { fileInput.dataset.mode = 'swap'; fileInput.value = ''; fileInput.click(); });
        const full = textBtn(__('Tela toda'), 'sce-btn sce-btn-soft');
        full.addEventListener('click', () => { const l = layerOf(propsFor); if (l) { edit(l.id, { x: 0.5, y: 0.5, rot: 0, w: 1 }); endEdit(); } });
        const btns = el('div', 'sce-btnrow');
        btns.append(swap, full, toggle('flip', __('Espelhar'), 'flipX'));
        sec.append(btns);
        sec.append(rangeRow(__('Cantos'), 'radius', 0, 50, 1, { fmt: (v) => `${v}%` }));
        sec.append(rangeRow(__('Sombra'), 'shadow', 0, 1, 0.05, { fmt: pct }));
        // O corte: Alt + arrastar uma alça (como no OBS). Cortada, dá para tirar o corte.
        const uncrop = textBtn(__('Tirar o corte'), 'sce-btn sce-btn-soft', 'crop');
        uncrop.addEventListener('click', () => { const l = layerOf(propsFor); if (l) { edit(l.id, uncropPatch(l)); endEdit(); } });
        const cropNote = el('p', 'sce-note', __('Alt + arrastar uma alça corta a imagem.'));
        binders.push(() => { const l = layerOf(propsFor); if (l) { const on = isCropped(l); uncrop.hidden = !on; cropNote.hidden = on; } });
        sec.append(uncrop, cropNote);
      }
      if (layer.type === 'web') {
        const sec = section(__('Página da web'));
        const url = el('input', 'sce-text sce-url');
        url.type = 'url';
        url.placeholder = 'https://';
        url.spellcheck = false;
        url.setAttribute('aria-label', __('Endereço da página'));
        const urlError = el('p', 'sce-note sce-url-error', __('Use um endereço que comece com https://.'));
        urlError.hidden = true;
        const saveUrl = () => {
          const l = layerOf(propsFor);
          if (!l) return;
          const value = url.value.trim();
          let ok = value === '';
          try { ok = ok || new URL(value).protocol === 'https:'; } catch {}
          urlError.hidden = ok;
          if (!ok || value === l.url) return;
          edit(l.id, { url: value });
          endEdit();
        };
        url.addEventListener('change', saveUrl);
        url.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); saveUrl(); } });
        binders.push(() => { const l = layerOf(propsFor); if (l && document.activeElement !== url) url.value = l.url; });
        sec.append(url, urlError);
        sec.append(rangeRow(__('Zoom'), 'zoom', 0.25, 3, 0.05, { fmt: pct }));
        sec.append(rangeRow(__('Cantos'), 'radius', 0, 540, 1, { fmt: (v) => `${v} px` }));
        sec.append(el('p', 'sce-note', __('Cada pessoa que assiste carrega a página. Ela não recebe cliques.')));
      }
      if (layer.type === 'shape') {
        const sec = section(__('Forma'));
        sec.append(seg([['rect', __('Retângulo'), 'shape'], ['circle', __('Círculo'), 'circle']], 'shape'));
        const fill = colorInput();
        bind(fill, { get: (l) => l.fill, set: (v) => ({ fill: v }) });
        const fill2 = colorInput();
        bind(fill2, { get: (l) => l.fill2 || l.fill, set: (v) => ({ fill2: v }) });
        const grad = el('input', 'sce-check');
        grad.type = 'checkbox';
        grad.setAttribute('aria-label', __('Degradê'));
        bind(grad, { get: (l) => Boolean(l.fill2), set: (v, l) => ({ fill2: v ? (l.fill2 || '#2f8fff') : '' }), event: 'change' });
        sec.append(rowOf(__('Cor'), fill, grad, el('span', 'sce-unit', __('Degradê')), fill2));
        sec.append(rangeRow(__('Direção'), 'angle', 0, 360, 1, { fmt: (v) => `${v}°` }));
        sec.append(rangeRow(__('Preenchimento'), 'fillA', 0, 1, 0.05, { fmt: pct }));
        const border = colorInput();
        bind(border, { get: (l) => l.border, set: (v) => ({ border: v }) });
        const borderW = rangeInput(0, 40, 0.5);
        bind(borderW, { get: (l) => l.borderW, set: (v) => ({ borderW: v }) });
        sec.append(rowOf(__('Borda'), borderW, border));
        if (layer.shape === 'rect') sec.append(rangeRow(__('Cantos'), 'radius', 0, 540, 1, { fmt: (v) => `${v} px` }));
        sec.append(rangeRow(__('Sombra'), 'shadow', 0, 1, 0.05, { fmt: pct }));
      }
      if (layer.type === 'text' || layer.type === 'clock' || layer.type === 'timer' || layer.type === 'chat') textStyle(layer);

      // Posição, tamanho e o resto (em px de um quadro 1920 x 1080).
      const pos = section(__('Posição'));
      const x = numberInput(-1920, 3840);
      bind(x, { get: (l) => Math.round(l.x * FRAME_W), set: (v) => ({ x: v / FRAME_W }) });
      const y = numberInput(-1080, 2160);
      bind(y, { get: (l) => Math.round(l.y * FRAME_H), set: (v) => ({ y: v / FRAME_H }) });
      pos.append(rowOf('X e Y', x, y));
      if (layer.type === 'image' || layer.type === 'shape' || layer.type === 'web') {
        const w = numberInput(4, 5760);
        bind(w, { get: (l) => Math.round(l.w * FRAME_W), set: (v) => ({ w: clamp(v, 4, 5760) / FRAME_W }) });
        const items = [w];
        if (layer.type !== 'image') {
          const h = numberInput(4, 3240);
          bind(h, { get: (l) => Math.round(l.h * FRAME_H), set: (v) => ({ h: clamp(v, 4, 3240) / FRAME_H }) });
          items.push(h);
        }
        pos.append(rowOf(layer.type === 'image' ? __('Largura') : __('Largura e altura'), ...items));
      }
      const rot = numberInput(-180, 180);
      bind(rot, { get: (l) => Math.round(l.rot), set: (v) => ({ rot: clamp(v, -360, 360) }) });
      const cx = iconBtn('centerH', __('Centralizar na horizontal'));
      const cy = iconBtn('centerV', __('Centralizar na vertical'));
      cx.addEventListener('click', () => { const l = layerOf(propsFor); if (l) { edit(l.id, { x: 0.5 }); endEdit(); } });
      cy.addEventListener('click', () => { const l = layerOf(propsFor); if (l) { edit(l.id, { y: 0.5 }); endEdit(); } });
      pos.append(rowOf(__('Rotação'), rot, el('span', 'sce-unit', '°'), cx, cy));
      pos.append(rangeRow(__('Opacidade'), 'opacity', 0, 1, 0.05, { fmt: pct }));

      const anim = section(__('Animação'));
      anim.append(rowOf(__('Entrada'), bind(selectInput(Object.entries(M.ENTER)), { get: (l) => l.enter, set: (v) => ({ enter: v }), event: 'change' })));
      anim.append(rowOf(__('Efeito'), bind(selectInput(Object.entries(M.LOOP)), { get: (l) => l.loop, set: (v) => ({ loop: v }), event: 'change' })));
      anim.append(rangeRow(__('Velocidade'), 'speed', 0.25, 4, 0.25, { fmt: (v) => `${v}×` }));
      for (const update of binders) update();
    }

    function buildTimer() {
      const sec = section(__('Cronômetro'));
      sec.append(seg(Object.entries(M.TIMER).map(([value, label]) => [value, label]), 'mode'));
      const layer = layerOf(propsFor);
      if (layer.mode === 'countdown') {
        const when = el('input', 'sce-date');
        when.type = 'datetime-local';
        const toLocal = (ms) => {
          if (!ms) return '';
          const d = new Date(ms);
          const p = (n) => String(n).padStart(2, '0');
          return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
        };
        bind(when, { get: (l) => toLocal(l.target - offset()), set: (v) => ({ target: v ? new Date(v).getTime() + offset() : 0 }), event: 'change' });
        sec.append(rowOf(__('Termina'), when));
        const quick = el('div', 'sce-btnrow');
        for (const min of [1, 5, 10, 30]) {
          const b = textBtn(`${min} min`, 'sce-btn sce-btn-soft sce-btn-sm');
          b.addEventListener('click', () => { const l = layerOf(propsFor); if (l) { edit(l.id, { target: now() + min * 60000 }); endEdit(); } });
          quick.append(b);
        }
        sec.append(quick);
        const doneText = el('input', 'sce-text');
        doneText.maxLength = M.LIMITS.done;
        doneText.placeholder = __('Ex.: Começou!');
        bind(doneText, { get: (l) => l.done, set: (v) => ({ done: v }) });
        sec.append(rowOf(__('No fim'), doneText));
      } else if (layer.mode === 'stopwatch') {
        const btns = el('div', 'sce-btnrow');
        const play = textBtn(layer.run ? __('Pausar') : __('Iniciar'), 'sce-btn sce-btn-soft', layer.run ? 'pause' : 'play');
        const zero = textBtn(__('Zerar'), 'sce-btn sce-btn-soft', 'reset');
        play.addEventListener('click', () => {
          const l = layerOf(propsFor);
          if (!l) return;
          const t = now();
          edit(l.id, l.run ? { run: false, acc: l.acc + (l.start ? t - l.start : 0), start: 0 } : { run: true, start: t });
          endEdit();
          buildProps();
        });
        zero.addEventListener('click', () => { const l = layerOf(propsFor); if (l) { edit(l.id, { acc: 0, start: l.run ? now() : 0 }); endEdit(); } });
        btns.append(play, zero);
        sec.append(btns);
      }
    }

    function buildSceneProps() {
      const scene = sceneOf();
      const sec = section(__('Cena'));
      const name = el('input', 'sce-name');
      name.value = scene.name;
      name.maxLength = M.LIMITS.name;
      name.setAttribute('aria-label', __('Nome da cena'));
      name.addEventListener('change', () => {
        const value = name.value.trim();
        if (value && value !== scene.name) { scene.name = value; send({ t: 'scene:set', scene: scene.id, name: value }); renderScenes(); renderTop(); }
      });
      sec.append(name);
      const live = st.doc.active === scene.id;
      const btn = textBtn(live ? __('Tirar do ar') : __('Pôr no ar'), live ? 'sce-btn sce-btn-soft' : 'sce-btn sce-btn-live', live ? 'stop' : 'live');
      btn.addEventListener('click', () => send({ t: 'scene:live', scene: live ? null : scene.id }));
      sec.append(btn);
      sec.append(el('p', 'sce-note', __n(scene.layers.length, '{n} camada', '{n} camadas')));
    }
    function syncProps() {
      if (propsFor && !layerOf(propsFor)) { st.sel = null; buildProps(); return; }
      if (propsFor !== st.sel) { buildProps(); return; }
      for (const update of binders) update();
    }
    function focusName() { requestAnimationFrame(() => right.querySelector('.sce-name')?.focus()); }
    function focusText() { requestAnimationFrame(() => { const a = right.querySelector('.sce-textarea'); if (a) { a.focus(); a.select(); } }); }

    // ---------- copiar, duplicar, apagar ----------
    let clipboard = null;
    function duplicate() {
      const layer = st.sel && layerOf(st.sel);
      if (!layer) return;
      const scene = sceneOf();
      addLayerAt({ ...layer, id: undefined, name: __('{name} (cópia)', { name: layer.name }).slice(0, M.LIMITS.name), x: layer.x + 0.02, y: layer.y + 0.02 }, scene.layers.indexOf(layer) + 1);
    }
    function addLayerAt(layer, index) {
      const scene = sceneOf();
      if (scene.layers.length >= M.LIMITS.layers) { showError(__('Uma cena pode ter até {layers} camadas.', { layers: M.LIMITS.layers })); return; }
      const made = M.cleanLayer({ ...layer, id: M.newId() });
      structural({ t: 'layer:add', scene: scene.id, layer: made, index }).then((res) => { if (res) select(res.layer.id); });
    }
    function remove() {
      const layer = st.sel && layerOf(st.sel);
      if (!layer) return;
      st.sel = null;
      structural({ t: 'layer:del', scene: st.cur, id: layer.id });
    }

    // ---------- moderadores ----------
    function openMods() {
      const box = el('dialog', 'sce-mods');
      box.setAttribute('aria-labelledby', 'sce-mods-title');
      const inner = el('div', 'sce-mods-shell');
      const top = el('div', 'sce-mods-head');
      const h = el('h3', 'sce-mods-title', __('Moderadores'));
      h.id = 'sce-mods-title';
      const x = iconBtn('close', __('Fechar'), 'sce-ib sce-x');
      top.append(h, x);
      const list = el('div', 'sce-mods-list');
      const room = el('div', 'sce-mods-list');
      const err = el('p', 'sce-error');
      err.setAttribute('role', 'alert');
      inner.append(top, el('h4', 'sce-label', __('Podem editar as suas cenas')), list, el('h4', 'sce-label', __('Pessoas na sala')), room, err);
      box.append(inner);
      dialog.append(box);
      function render() {
        list.replaceChildren();
        if (!st.doc.mods.length) list.append(el('p', 'sce-empty', __('Ninguém ainda.')));
        for (const mod of st.doc.mods) {
          const row = el('div', 'sce-person');
          row.append(el('span', 'sce-avatar', [...mod.name][0] || '?'), el('span', 'sce-person-name', mod.name));
          if (mod.key.startsWith('b:')) row.append(el('span', 'sce-bot-tag', 'BOT'));
          const del = textBtn(__('Tirar'), 'sce-mini');
          del.addEventListener('click', async () => { const res = await send({ t: 'mods:del', key: mod.key }); if (res) render(); });
          row.append(del);
          list.append(row);
        }
        room.replaceChildren();
        // Quem já é moderador (pelo nick) não aparece de novo.
        const modNames = new Set(st.doc.mods.map((m) => m.name.toLowerCase()));
        const people = (opts.people ? opts.people() : []).filter((p) => !p.self && !modNames.has(p.name.toLowerCase()));
        if (!people.length) room.append(el('p', 'sce-empty', __('Ninguém mais na sala.')));
        for (const person of people) {
          const row = el('div', 'sce-person');
          row.append(el('span', 'sce-avatar', [...person.name][0] || '?'), el('span', 'sce-person-name', person.name));
          if (person.bot) row.append(el('span', 'sce-bot-tag', 'BOT'));
          const add = textBtn(__('Pôr'), 'sce-mini sce-mini-main');
          add.addEventListener('click', async () => {
            add.disabled = true;
            const res = await call('scene:op', { key: st.key, op: { t: 'mods:add', user: person.id } });
            if (res.error) { err.textContent = res.error; add.disabled = false; return; }
            M.applyResult(st.doc, res.op);
            st.rev = res.rev;
            render();
          });
          row.append(add);
          room.append(row);
        }
      }
      const done = () => { box.close(); box.remove(); modsBox = null; };
      x.addEventListener('click', done);
      box.addEventListener('cancel', (e) => { e.preventDefault(); done(); });
      box.addEventListener('click', (e) => { if (e.target === box) done(); });
      render();
      box.showModal();
      modsBox = { render };
    }
    let modsBox = null;
    if (btnMods) btnMods.addEventListener('click', openMods);

    // ---------- o topo e tudo junto ----------
    function renderTop() {
      const live = st.doc.active && M.findScene(st.doc, st.doc.active);
      liveInfo.replaceChildren();
      liveInfo.classList.toggle('on', Boolean(live));
      liveInfo.append(el('span', 'sce-onair-dot'), el('span', null, live ? __('No ar: {name}', { name: live.name }) : __('Nenhuma cena no ar')));
      const curLive = st.doc.active === st.cur;
      btnLive.replaceChildren(svg(curLive ? 'live' : 'live'), el('span', null, curLive ? __('No ar') : __('Pôr no ar')));
      btnLive.classList.toggle('is-live', curLive);
      btnLive.disabled = false;
    }
    btnLive.addEventListener('click', () => send({ t: 'scene:live', scene: st.doc.active === st.cur ? null : st.cur }));
    btnAddScene.addEventListener('click', () => {
      const n = st.doc.scenes.length + 1;
      send({ t: 'scene:add', data: { name: __('Cena {n}', { n }), layers: [] } }).then((res) => { if (res) { st.cur = res.data.id; st.sel = null; renderAll(); } });
    });
    function renderAll() {
      renderTop();
      renderScenes();
      renderLayers();
      renderCanvas();
      buildProps();
      renderHist();
    }
    // Uma mudança (daqui, aceita, ou de outra pessoa): a tela acompanha.
    function refresh(op) {
      if (!M.findScene(st.doc, st.cur)) { st.cur = st.doc.active || st.doc.scenes[0].id; st.sel = null; renderAll(); return; }
      if (st.sel && !layerOf(st.sel)) st.sel = null;
      if (op.t.startsWith('scene') || op.t.startsWith('mods')) { renderTop(); renderScenes(); if (op.t === 'scene:live' && !st.sel) buildProps(); }
      if (op.scene === st.cur || op.t === 'scene:del') {
        renderCanvas();
        renderLayers();
        syncProps();
      }
      if (modsBox && op.t.startsWith('mods')) modsBox.render();
    }

    // De outras pessoas editando junto.
    const onOp = (msg) => {
      if (!msg || msg.key !== st.key || !alive) return;
      // A camada que você está arrastando agora fica com o que você fez.
      if (drag && msg.op.t === 'layer:set' && msg.op.id === drag.id) return;
      st.rev = msg.rev;
      M.applyResult(st.doc, msg.op);
      refresh(msg.op);
    };
    const onClosed = (msg) => {
      if (!msg || msg.key !== st.key) return;
      if (opts.toast) opts.toast(msg.reason || __('O editor da cena fechou.'));
      close();
    };
    socket.on('scene:op', onOp);
    socket.on('scene:closed', onClosed);

    // ---------- teclado ----------
    // Na janela própria o foco pode ficar na página: o teclado vale nela toda.
    const keys = windowed ? document : dialog;
    const onKey = (e) => {
      if (e.target.closest && e.target.closest('.sce-mods')) return;
      const typing = e.target.closest && e.target.closest('input, textarea, select');
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); return; }
      if (typing) return;
      if (windowed && e.key === 'Escape' && st.sel) { select(null); return; }
      const layer = st.sel && layerOf(st.sel);
      if (mod && e.key.toLowerCase() === 'd' && layer) { e.preventDefault(); duplicate(); return; }
      if (mod && e.key.toLowerCase() === 'c' && layer) { clipboard = JSON.stringify(layer); return; }
      if (mod && e.key.toLowerCase() === 'v' && clipboard) { e.preventDefault(); addLayerAt({ ...JSON.parse(clipboard), id: undefined }, sceneOf().layers.length); return; }
      if (!layer) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(); return; }
      const step = e.shiftKey ? 10 : 1;
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (moves[e.key] && !layer.locked) {
        e.preventDefault();
        edit(layer.id, { x: layer.x + moves[e.key][0] / FRAME_W, y: layer.y + moves[e.key][1] / FRAME_H });
      }
    };
    const onKeyUp = (e) => { if (e.key.startsWith('Arrow')) endEdit(); };
    keys.addEventListener('keydown', onKey);
    keys.addEventListener('keyup', onKeyUp);

    // ---------- fechar ----------
    let alive = true;
    function close() {
      if (!alive) return;
      alive = false;
      endEdit();
      if (flushTimer) { clearTimeout(flushTimer); flushQueue(); }
      socket.off('scene:op', onOp);
      socket.off('scene:closed', onClosed);
      socket.emit('scene:close', { key: st.key });
      resizer.disconnect();
      clearInterval(videoTimer);
      keys.removeEventListener('keydown', onKey);
      keys.removeEventListener('keyup', onKeyUp);
      renderer.destroy();
      video.srcObject = null;
      if (!windowed) dialog.close();
      dialog.remove();
      current = null;
      if (opts.onClose) opts.onClose();
    }
    if (btnClose) btnClose.addEventListener('click', close);
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (st.sel) { select(null); return; }
      close();
    });

    if (windowed) stage.focus({ preventScroll: true });
    else dialog.showModal();
    renderSync();
    renderAll();
    requestAnimationFrame(fitStage);
    current = { place: () => ({ owner: st.owner.self ? null : st.owner.name, scene: st.cur }), close, focus: () => (windowed ? window.focus() : dialog.focus()), key: st.key, chat: () => renderer.chat() };
    return current;
  }

  window.WssSceneEditor = Object.freeze({ open, isOpen: () => Boolean(current), close: () => current && current.close(), chat: () => current && current.chat && current.chat() });
})();

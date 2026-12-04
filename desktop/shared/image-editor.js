// Editor de imagem das Configurações (app e navegador): a foto de perfil, a setinha própria e
// a imagem do ping. Recortar (caixa com alças, mover, proporção), aproximar e arrastar a vista,
// girar 90°, endireitar, espelhar, brilho, contraste e saturação, com a prévia ao vivo (a foto
// nos círculos da sala; a setinha e o ping no tamanho real, no escuro e no claro). Na setinha,
// a aba Clique marca onde fica o clique (Centro e Canto levam até lá). Animadas (GIF, APNG,
// .ani) são editadas quadro a quadro. O recorte fica sempre dentro da imagem.
//
// WssImageEditor.edit(file, { kind: 'photo' | 'cursor' | 'ping', size, hx, hy, tab })
//   -> { blob, hx, hy, changed } ou null (cancelou). blob: a imagem pronta (null quando a
//   imagem não mudou: aí vale o arquivo de antes); hx, hy: o ponto do clique da setinha, em %.
(() => {
  if (window.WssImageEditor) return;

  const ICONS = {
    image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    pointer: '<path d="M4.04 4.69a.5.5 0 0 1 .65-.65l16 6.5a.5.5 0 0 1-.06.95l-6.13 1.58a2 2 0 0 0-1.43 1.43l-1.58 6.13a.5.5 0 0 1-.95.06z"/>',
    pin: '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    crosshair: '<circle cx="12" cy="12" r="10"/><path d="M22 12h-4M6 12H2M12 6V2M12 22v-4"/>',
    rotateLeft: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    rotateRight: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
    flipH: '<path d="M8 3H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h3"/><path d="M16 3h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3"/><path d="M12 20v2M12 14v2M12 8v2M12 2v2"/>',
    flipV: '<path d="M21 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v3"/><path d="M21 16v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3"/><path d="M4 12H2M10 12H8M16 12h-2M22 12h-2"/>',
    zoomIn: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M11 8v6M8 11h6"/>',
    zoomOut: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3M8 11h6"/>',
    fit: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    reset: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
    contrast: '<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z"/>',
    droplet: '<path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z"/>',
    center: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/>',
    corner: '<path d="M7 17V7h10"/><path d="M17 17 7 7"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
  };
  const KINDS = {
    photo: { title: 'Editar foto', icon: 'image', aspect: 1, circle: true, tabs: ['crop', 'adjust'], preview: 'Como fica' },
    cursor: { title: 'Editar setinha', icon: 'pointer', aspect: null, tabs: ['crop', 'adjust', 'point'], preview: 'Tamanho real' },
    ping: { title: 'Editar imagem do ping', icon: 'pin', aspect: null, tabs: ['crop', 'adjust'], preview: 'Tamanho real' },
  };
  const TABS = { crop: ['Cortar', 'crop'], adjust: ['Ajustes', 'sliders'], point: ['Clique', 'crosshair'] };
  const ADJUST = [['brightness', 'Brilho', 'sun'], ['contrast', 'Contraste', 'contrast'], ['saturation', 'Saturação', 'droplet']];
  const ASPECTS = [['free', 'Livre'], ['square', '1:1'], ['original', 'Original']];
  const PAD = 28; // folga em volta da imagem no palco
  const PAD_BOTTOM = 76; // embaixo fica a barra do zoom
  const PING_PX = 44; // o ping na sala (fx.css)

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const svg = (name) => {
    const span = el('span', 'wie-ico');
    span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
    return span;
  };
  // Botão só com ícone: o rótulo vai no balão do tema (tips.js) e no aria-label.
  const iconButton = (name, label, className = 'wie-tool') => {
    const b = el('button', className);
    b.type = 'button';
    b.append(svg(name));
    b.dataset.tip = label;
    b.setAttribute('aria-label', label);
    return b;
  };
  const textButton = (text, className, iconName) => {
    const b = el('button', className);
    b.type = 'button';
    if (iconName) b.append(svg(iconName));
    b.append(el('span', null, text));
    return b;
  };
  const toBlob = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  const makeCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };

  // A imagem em quadros (canvas), na resolução de origem.
  async function loadSource(file, kind) {
    const fxi = window.WssFxImage;
    if (fxi && fxi.load) {
      return fxi.load(file, kind, kind === 'photo' ? { maxSide: 2048, maxAnimated: 384 } : { maxSide: 1024, maxAnimated: 384 });
    }
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error('Não foi possível abrir esta imagem.'); }
    const c = makeCanvas(bitmap.width, bitmap.height);
    c.getContext('2d').drawImage(bitmap, 0, 0);
    if (bitmap.close) bitmap.close();
    return { frames: [{ canvas: c, duration: 0 }], hx: null, hy: null, width: c.width, height: c.height };
  }

  // O fundo xadrez (transparência), no tamanho da tela.
  let checker = null;
  function checkerPattern(ctx) {
    if (checker) return checker;
    const c = makeCanvas(16, 16);
    const g = c.getContext('2d');
    g.fillStyle = '#20232f';
    g.fillRect(0, 0, 16, 16);
    g.fillStyle = '#292d3b';
    g.fillRect(0, 0, 8, 8);
    g.fillRect(8, 8, 8, 8);
    checker = ctx.createPattern(c, 'repeat');
    return checker;
  }

  async function edit(file, opts = {}) {
    const kind = KINDS[opts.kind] ? opts.kind : 'photo';
    const source = await loadSource(file, kind);
    return open(file, source, kind, opts);
  }

  function open(file, source, kind, opts) {
    const conf = KINDS[kind];
    const frames = source.frames;
    const sw = frames[0].canvas.width;
    const sh = frames[0].canvas.height;
    const animatedSrc = frames.length > 1;
    const displaySize = opts.size || 32;
    const minSide = kind === 'photo' ? Math.max(16, Math.min(sw, sh) * 0.04) : Math.max(4, Math.min(sw, sh) * 0.03);
    const pixelArt = kind !== 'photo';
    const fromFile = (v, f) => (v != null ? clamp(v / 100, 0, 1) : f != null ? clamp(f, 0, 1) : 0);
    const hot0 = kind === 'cursor' ? { x: fromFile(opts.hx, source.hx) * sw, y: fromFile(opts.hy, source.hy) * sh } : null;
    const hadHot = opts.hx != null || source.hx != null;

    // ---------- estado e geometria ----------
    // fonte (px da imagem) -> trabalho (a imagem girada/espelhada, numa caixa W x H) -> palco.
    const st = { turn: 0, angle: 0, flipX: false, flipY: false, aspect: conf.aspect ? 'square' : 'free',
      adjust: { brightness: 0, contrast: 0, saturation: 0 }, crop: null, hot: hot0 && { ...hot0 } };
    let W = sw;
    let H = sh;
    const theta = () => ((st.turn * 90 + st.angle) * Math.PI) / 180;
    function geometry() {
      const t = theta();
      const c = Math.abs(Math.cos(t));
      const s = Math.abs(Math.sin(t));
      W = sw * c + sh * s;
      H = sw * s + sh * c;
    }
    function fwd(p) {
      const t = theta();
      const qx = (p.x - sw / 2) * (st.flipX ? -1 : 1);
      const qy = (p.y - sh / 2) * (st.flipY ? -1 : 1);
      return { x: W / 2 + qx * Math.cos(t) - qy * Math.sin(t), y: H / 2 + qx * Math.sin(t) + qy * Math.cos(t) };
    }
    function inv(p) {
      const t = -theta();
      const dx = p.x - W / 2;
      const dy = p.y - H / 2;
      let qx = dx * Math.cos(t) - dy * Math.sin(t);
      let qy = dx * Math.sin(t) + dy * Math.cos(t);
      if (st.flipX) qx = -qx;
      if (st.flipY) qy = -qy;
      return { x: qx + sw / 2, y: qy + sh / 2 };
    }
    const poly = () => [{ x: 0, y: 0 }, { x: sw, y: 0 }, { x: sw, y: sh }, { x: 0, y: sh }].map(fwd);
    // O retângulo cabe inteiro dentro da imagem (o quadrilátero girado)?
    function inside(r, P = poly()) {
      let area = 0;
      for (let i = 0; i < 4; i += 1) area += P[i].x * P[(i + 1) % 4].y - P[(i + 1) % 4].x * P[i].y;
      const orient = area >= 0 ? 1 : -1;
      const pts = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
      for (let i = 0; i < 4; i += 1) {
        const a = P[i];
        const b = P[(i + 1) % 4];
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        for (const [x, y] of pts) {
          const cross = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) * orient;
          if (cross < -0.01 * len) return false;
        }
      }
      return true;
    }
    function currentAspect() {
      if (st.aspect === 'square') return 1;
      if (st.aspect === 'original') return st.turn % 2 ? sh / sw : sw / sh;
      return null;
    }
    function shrinkToFit(r, P = poly()) {
      if (inside(r, P)) return r;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 32; i += 1) {
        const m = (lo + hi) / 2;
        if (inside({ x: cx - (r.w * m) / 2, y: cy - (r.h * m) / 2, w: r.w * m, h: r.h * m }, P)) lo = m;
        else hi = m;
      }
      return { x: cx - (r.w * lo) / 2, y: cy - (r.h * lo) / 2, w: r.w * lo, h: r.h * lo };
    }
    function defaultCrop() {
      const a = currentAspect();
      let w = W;
      let h = H;
      if (a) {
        if (W / H > a) w = H * a;
        else h = W / a;
      }
      return snap(shrinkToFit({ x: (W - w) / 2, y: (H - h) / 2, w, h }));
    }
    // Setinha e ping sem endireitar: o recorte em pixels inteiros (nítido, sem borrar).
    function snap(r) {
      if (!pixelArt || st.angle !== 0) return r;
      const x0 = clamp(Math.round(r.x), 0, Math.round(W));
      const y0 = clamp(Math.round(r.y), 0, Math.round(H));
      let w = clamp(Math.round(r.w), 1, Math.round(W) - x0);
      let h = clamp(Math.round(r.h), 1, Math.round(H) - y0);
      if (currentAspect() === 1) w = h = Math.min(w, h);
      return { x: x0, y: y0, w, h };
    }
    // Girar, espelhar ou endireitar: o recorte vai junto (o mesmo ponto da imagem no meio).
    function regeometry(mutate) {
      const c = st.crop;
      const center = inv({ x: c.x + c.w / 2, y: c.y + c.h / 2 });
      const oldTurn = st.turn;
      mutate();
      geometry();
      const nc = fwd(center);
      let w = c.w;
      let h = c.h;
      if ((st.turn - oldTurn) % 2 !== 0) [w, h] = [h, w];
      const a = currentAspect();
      if (a) h = w / a;
      let r = shrinkToFit({ x: nc.x - w / 2, y: nc.y - h / 2, w, h });
      if (r.w < minSide || r.h < minSide) r = defaultCrop();
      st.crop = snap(r);
      // A vista fica no recorte, com o mesmo zoom.
      view.cx = st.crop.x + st.crop.w / 2;
      view.cy = st.crop.y + st.crop.h / 2;
      view.zoom = Math.min(view.zoom, maxZoom());
      clampView();
    }
    function moved(start, dx, dy) {
      const P = poly();
      const r = { ...start };
      const along = (key, d) => {
        if (inside({ ...r, [key]: r[key] + d }, P)) { r[key] += d; return; }
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 24; i += 1) {
          const m = (lo + hi) / 2;
          if (inside({ ...r, [key]: r[key] + d * m }, P)) lo = m;
          else hi = m;
        }
        r[key] += d * lo;
      };
      along('x', dx);
      along('y', dy);
      return snap(r);
    }
    function resized(r, handle, dx, dy) {
      const a = currentAspect();
      let x0 = r.x;
      let y0 = r.y;
      let x1 = r.x + r.w;
      let y1 = r.y + r.h;
      if (handle.includes('w')) x0 += dx;
      if (handle.includes('e')) x1 += dx;
      if (handle.includes('n')) y0 += dy;
      if (handle.includes('s')) y1 += dy;
      if (x1 - x0 < minSide) { if (handle.includes('w')) x0 = x1 - minSide; else x1 = x0 + minSide; }
      if (y1 - y0 < minSide) { if (handle.includes('n')) y0 = y1 - minSide; else y1 = y0 + minSide; }
      const out = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      if (!a) return out;
      if (handle.length === 2) { // canto: o lado que mais mudou manda; o canto oposto fica parado
        const kx = out.w / r.w;
        const ky = out.h / r.h;
        const k = Math.max(minSide / Math.min(r.w, r.h), Math.abs(kx - 1) > Math.abs(ky - 1) ? kx : ky);
        const w = r.w * k;
        const h = r.h * k;
        return { x: handle.includes('w') ? r.x + r.w - w : r.x, y: handle.includes('n') ? r.y + r.h - h : r.y, w, h };
      }
      if (handle === 'e' || handle === 'w') { const h = out.w / a; return { x: out.x, y: r.y + r.h / 2 - h / 2, w: out.w, h }; }
      const w = out.h * a;
      return { x: r.x + r.w / 2 - w / 2, y: out.y, w, h: out.h };
    }
    function resizedInside(start, handle, dx, dy) {
      const P = poly();
      const full = resized(start, handle, dx, dy);
      if (inside(full, P)) return snap(full);
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 24; i += 1) {
        const m = (lo + hi) / 2;
        if (inside(resized(start, handle, dx * m, dy * m), P)) lo = m;
        else hi = m;
      }
      return snap(resized(start, handle, dx * lo, dy * lo));
    }

    // ---------- a vista (palco) ----------
    let vw = 560;
    let vh = 440;
    let dpr = 1;
    const view = { zoom: 1, cx: 0, cy: 0 };
    const areaW = () => Math.max(40, vw - PAD * 2);
    const areaH = () => Math.max(40, vh - PAD - PAD_BOTTOM);
    const midY = () => PAD + areaH() / 2;
    const fitScale = () => Math.max(1e-6, Math.min(areaW() / W, areaH() / H));
    const maxZoom = () => clamp(32 / fitScale(), 4, 16);
    const scale = () => fitScale() * view.zoom;
    const toStage = (p) => ({ x: (p.x - view.cx) * scale() + vw / 2, y: (p.y - view.cy) * scale() + midY() });
    const toWork = (p) => ({ x: (p.x - vw / 2) / scale() + view.cx, y: (p.y - midY()) / scale() + view.cy });
    function clampView() {
      const k = scale();
      const mx = Math.max(0, (W * k - areaW()) / (2 * k));
      const my = Math.max(0, (H * k - areaH()) / (2 * k));
      view.cx = clamp(view.cx, W / 2 - mx, W / 2 + mx);
      view.cy = clamp(view.cy, H / 2 - my, H / 2 + my);
    }
    function fitView() {
      view.zoom = 1;
      view.cx = W / 2;
      view.cy = H / 2;
    }
    function setZoom(z, anchor = null) {
      const before = anchor && toWork(anchor);
      view.zoom = clamp(z, 1, maxZoom());
      if (anchor) {
        const after = toWork(anchor);
        view.cx += before.x - after.x;
        view.cy += before.y - after.y;
      }
      clampView();
      sync();
    }

    // ---------- desenhar ----------
    const filterText = () => {
      const a = st.adjust;
      return a.brightness || a.contrast || a.saturation
        ? `brightness(${1 + a.brightness / 100}) contrast(${1 + a.contrast / 100}) saturate(${1 + a.saturation / 100})` : 'none';
    };
    // A imagem no espaço de trabalho (o contexto já está nele).
    function paintImage(ctx, frame, smooth) {
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.rotate(theta());
      ctx.scale(st.flipX ? -1 : 1, st.flipY ? -1 : 1);
      ctx.imageSmoothingEnabled = smooth;
      if (smooth) ctx.imageSmoothingQuality = 'high';
      ctx.filter = filterText();
      ctx.drawImage(frame.canvas, -sw / 2, -sh / 2);
      ctx.restore();
    }
    // O tamanho que sai: a foto num quadrado; setinha e ping cabendo em 128 px (sem aumentar).
    function outSize() {
      const c = st.crop;
      if (kind === 'photo') {
        const side = animatedSrc ? 192 : 512;
        return { w: side, h: side, k: side / c.w };
      }
      const k = Math.min(1, 128 / Math.max(c.w, c.h));
      return { w: Math.max(1, Math.round(c.w * k)), h: Math.max(1, Math.round(c.h * k)), k };
    }
    function renderOut(frame, target) {
      const c = st.crop;
      const ctx = target.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, target.width, target.height);
      const kx = target.width / c.w;
      const ky = target.height / c.h;
      ctx.setTransform(kx, 0, 0, ky, -c.x * kx, -c.y * ky);
      const exact = pixelArt && st.angle === 0 && Math.abs(kx - 1) < 1e-9 && Math.abs(ky - 1) < 1e-9;
      paintImage(ctx, frame, !exact);
    }
    const hotWork = () => {
      if (!st.hot) return null;
      const c = st.crop;
      const p = fwd(st.hot);
      return { x: clamp(p.x, c.x, c.x + c.w), y: clamp(p.y, c.y, c.y + c.h) };
    };
    const hotPercent = () => {
      const c = st.crop;
      const p = hotWork();
      return { hx: clamp(Math.round(((p.x - c.x) / c.w) * 100), 0, 100), hy: clamp(Math.round(((p.y - c.y) / c.h) * 100), 0, 100) };
    };

    let frameIndex = 0;
    let interacting = false;
    let tab = opts.tab && conf.tabs.includes(opts.tab) ? opts.tab : 'crop';

    // ---------- a janela ----------
    const dialog = el('dialog', 'wie');
    dialog.setAttribute('aria-labelledby', 'wie-title');
    const shell = el('div', 'wie-shell');
    const head = el('header', 'wie-head');
    const badge = el('span', `wie-head-badge wie-kind-${kind}`);
    badge.append(svg(conf.icon));
    const headText = el('div', 'wie-head-text');
    const title = el('h2', 'wie-title', conf.title);
    title.id = 'wie-title';
    const info = [file.name && file.name !== 'imagem' ? file.name : null, `${sw} × ${sh} px`, animatedSrc ? `animada, ${frames.length} quadros` : null].filter(Boolean).join(' · ');
    headText.append(title, el('p', 'wie-sub', info));
    const btnClose = iconButton('close', 'Fechar', 'wie-x');
    head.append(badge, headText, btnClose);

    const main = el('div', 'wie-main');
    const stageWrap = el('div', 'wie-stage-wrap');
    const canvas = el('canvas', 'wie-stage');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Imagem: arraste a caixa para recortar');
    const ctx = canvas.getContext('2d');
    const zoomBar = el('div', 'wie-zoombar');
    const btnZoomOut = iconButton('zoomOut', 'Afastar', 'wie-zbtn');
    const zoomRange = el('input', 'wie-range wie-zoom');
    zoomRange.type = 'range';
    zoomRange.min = '0';
    zoomRange.max = '1000';
    zoomRange.step = '1';
    zoomRange.setAttribute('aria-label', 'Zoom');
    const btnZoomIn = iconButton('zoomIn', 'Aproximar', 'wie-zbtn');
    const zoomLabel = el('span', 'wie-zlabel', '100%');
    const btnFit = iconButton('fit', 'Ver tudo', 'wie-zbtn');
    zoomBar.append(btnZoomOut, zoomRange, btnZoomIn, zoomLabel, btnFit);
    stageWrap.append(canvas, zoomBar);

    const side = el('aside', 'wie-side');
    const tabs = el('div', 'wie-tabs');
    tabs.setAttribute('role', 'tablist');
    const tabButtons = new Map();
    const panels = new Map();
    for (const name of conf.tabs) {
      const [label, iconName] = TABS[name];
      const b = textButton(label, 'wie-tab', iconName);
      b.setAttribute('role', 'tab');
      if (name === 'point' && !hadHot) b.append(el('span', 'wie-dot'));
      b.addEventListener('click', () => setTab(name));
      tabButtons.set(name, b);
      tabs.append(b);
      const panel = el('section', 'wie-panel');
      panel.setAttribute('role', 'tabpanel');
      panels.set(name, panel);
    }
    side.append(tabs, ...panels.values());

    // Cortar: proporção (setinha e ping), girar e espelhar, endireitar, o tamanho do recorte.
    const cropPanel = panels.get('crop');
    const group = (label, ...nodes) => {
      const g = el('div', 'wie-group');
      g.append(el('div', 'wie-label', label), ...nodes);
      return g;
    };
    const aspectButtons = new Map();
    if (!conf.aspect) {
      const seg = el('div', 'wie-seg');
      for (const [id, label] of ASPECTS) {
        const b = textButton(label, 'wie-segbtn');
        b.addEventListener('click', () => setAspect(id));
        aspectButtons.set(id, b);
        seg.append(b);
      }
      cropPanel.append(group('Proporção', seg));
    }
    const tools = el('div', 'wie-tools');
    const btnLeft = iconButton('rotateLeft', 'Girar para a esquerda');
    const btnRight = iconButton('rotateRight', 'Girar para a direita');
    const btnFlipH = iconButton('flipH', 'Espelhar na horizontal');
    const btnFlipV = iconButton('flipV', 'Espelhar na vertical');
    tools.append(btnLeft, btnRight, el('span', 'wie-sep'), btnFlipH, btnFlipV);
    cropPanel.append(group('Girar e espelhar', tools));
    // Um controle deslizante com o valor e o ponto do meio (endireitar e ajustes).
    function slider({ label, iconName, min, max, value, unit = '', onInput }) {
      const row = el('div', 'wie-slider');
      const top = el('div', 'wie-slider-top');
      const name = el('span', 'wie-slider-name');
      if (iconName) name.append(svg(iconName));
      name.append(el('span', null, label));
      const val = el('span', 'wie-slider-val');
      const reset = iconButton('reset', `Zerar ${label.toLowerCase()}`, 'wie-mini');
      top.append(name, val, reset);
      const range = el('input', 'wie-range');
      range.type = 'range';
      range.min = String(min);
      range.max = String(max);
      range.step = '1';
      range.setAttribute('aria-label', label);
      const paint = (v) => {
        const p = ((v - min) / (max - min)) * 100;
        const mid = ((0 - min) / (max - min)) * 100;
        range.style.setProperty('--from', `${Math.min(p, mid)}%`);
        range.style.setProperty('--to', `${Math.max(p, mid)}%`);
        val.textContent = `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}${unit}`;
        reset.hidden = v === 0;
        row.classList.toggle('changed', v !== 0);
      };
      const set = (v, fire = true) => { range.value = String(v); paint(v); if (fire) onInput(v); };
      range.addEventListener('input', () => set(Number(range.value)));
      range.addEventListener('dblclick', () => set(0));
      reset.addEventListener('click', () => set(0));
      row.append(top, range);
      set(value, false);
      return { row, set };
    }
    const straighten = slider({ label: 'Endireitar', min: -45, max: 45, value: 0, unit: '°', onInput: (v) => { regeometry(() => { st.angle = v; }); sync(); } });
    cropPanel.append(straighten.row);
    // O tamanho do recorte só importa na setinha e no ping (a foto sai sempre do mesmo tamanho).
    const cropSize = kind === 'photo' ? null : el('p', 'wie-note');
    if (cropSize) cropPanel.append(cropSize);

    // Ajustes: brilho, contraste e saturação.
    const adjustSliders = {};
    for (const [key, label, iconName] of ADJUST) {
      adjustSliders[key] = slider({ label, iconName, min: -100, max: 100, value: 0, onInput: (v) => { st.adjust[key] = v; sync(); } });
      panels.get('adjust').append(adjustSliders[key].row);
    }

    // Clique (setinha): onde fica a ponta.
    let pointCoords = null;
    if (panels.has('point')) {
      const p = panels.get('point');
      p.append(el('p', 'wie-note wie-note-lead', 'Clique na imagem onde fica a ponta da setinha.'));
      const quick = el('div', 'wie-quick');
      const btnCenter = textButton('Centro', 'wie-chip', 'center');
      const btnCorner = textButton('Canto', 'wie-chip', 'corner');
      btnCenter.addEventListener('click', () => { const c = st.crop; setHot({ x: c.x + c.w / 2, y: c.y + c.h / 2 }); canvas.focus(); });
      btnCorner.addEventListener('click', () => { const c = st.crop; setHot({ x: c.x, y: c.y }); canvas.focus(); });
      quick.append(btnCenter, btnCorner);
      pointCoords = el('p', 'wie-coords');
      pointCoords.setAttribute('role', 'status');
      p.append(quick, pointCoords);
    }

    // A prévia: a foto nos círculos da sala; a setinha e o ping no tamanho real.
    const preview = el('section', 'wie-preview');
    preview.append(el('div', 'wie-label', conf.preview));
    const previewRow = el('div', 'wie-preview-row');
    const previewCanvases = [];
    const pcanvas = (w, h, className) => {
      const c = el('canvas', className);
      c.width = Math.round(w * 2);
      c.height = Math.round(h * 2);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
      previewCanvases.push(c);
      return c;
    };
    if (kind === 'photo') {
      for (const size of [88, 52, 30]) previewRow.append(pcanvas(size, size, 'wie-avatar'));
    } else {
      for (const tone of ['dark', 'light']) previewRow.append(pcanvas(116, 86, `wie-tile wie-tile-${tone}`));
    }
    preview.append(previewRow);
    side.append(preview);
    main.append(stageWrap, side);

    const foot = el('footer', 'wie-foot');
    const btnReset = textButton('Redefinir', 'wie-ghost', 'reset');
    const error = el('p', 'wie-error');
    error.setAttribute('role', 'alert');
    const btnCancel = textButton('Cancelar', 'wie-btn');
    const btnApply = textButton('Aplicar', 'wie-btn wie-primary', 'check');
    foot.append(btnReset, error, btnCancel, btnApply);
    shell.append(head, main, foot);
    dialog.append(shell);

    // ---------- desenhar o palco e a prévia ----------
    const cropStage = () => {
      const a = toStage({ x: st.crop.x, y: st.crop.y });
      const k = scale();
      return { x: a.x, y: a.y, w: st.crop.w * k, h: st.crop.h * k };
    };
    function draw() {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, vw, vh);
      const k = scale();
      const P = poly().map(toStage);
      // A imagem (com o xadrez onde ela é transparente).
      ctx.save();
      ctx.beginPath();
      P.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.clip();
      ctx.fillStyle = checkerPattern(ctx);
      ctx.fillRect(0, 0, vw, vh);
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (vw / 2 - view.cx * k), dpr * (midY() - view.cy * k));
      paintImage(ctx, frames[frameIndex], !(pixelArt && k >= 2));
      ctx.restore();
      const c = cropStage();
      // Fora do recorte, escurecido (na foto, os cantos fora do círculo também, mais leve).
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, vw, vh);
      ctx.rect(c.x, c.y, c.w, c.h);
      ctx.fillStyle = 'rgba(6, 7, 12, 0.7)';
      ctx.fill('evenodd');
      if (conf.circle) {
        ctx.beginPath();
        ctx.rect(c.x, c.y, c.w, c.h);
        ctx.arc(c.x + c.w / 2, c.y + c.h / 2, c.w / 2, 0, Math.PI * 2, true);
        ctx.fillStyle = 'rgba(6, 7, 12, 0.42)';
        ctx.fill('evenodd');
      }
      ctx.restore();
      // A grade dos pixels (aba Clique, bem perto).
      if (tab === 'point' && k >= 7) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(c.x, c.y, c.w, c.h);
        ctx.clip();
        ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (vw / 2 - view.cx * k), dpr * (midY() - view.cy * k));
        ctx.translate(W / 2, H / 2);
        ctx.rotate(theta());
        ctx.scale(st.flipX ? -1 : 1, st.flipY ? -1 : 1);
        ctx.translate(-sw / 2, -sh / 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 1 / k;
        ctx.beginPath();
        for (let x = 1; x < sw; x += 1) { ctx.moveTo(x, 0); ctx.lineTo(x, sh); }
        for (let y = 1; y < sh; y += 1) { ctx.moveTo(0, y); ctx.lineTo(sw, y); }
        ctx.stroke();
        ctx.restore();
      }
      // A borda do recorte, os terços (mais fortes mexendo) e as alças.
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(c.x) + 0.5, Math.round(c.y) + 0.5, Math.round(c.w) - 1, Math.round(c.h) - 1);
      if (conf.circle) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.beginPath();
        ctx.arc(c.x + c.w / 2, c.y + c.h / 2, c.w / 2 - 0.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (tab !== 'point') {
        ctx.strokeStyle = `rgba(255, 255, 255, ${interacting ? 0.42 : 0.16})`;
        ctx.beginPath();
        for (const f of [1 / 3, 2 / 3]) {
          ctx.moveTo(c.x + c.w * f, c.y); ctx.lineTo(c.x + c.w * f, c.y + c.h);
          ctx.moveTo(c.x, c.y + c.h * f); ctx.lineTo(c.x + c.w, c.y + c.h * f);
        }
        ctx.stroke();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
        ctx.shadowBlur = 4;
        const L = Math.min(18, c.w / 3, c.h / 3);
        ctx.beginPath();
        for (const [x, y, dx, dy] of [[c.x, c.y, 1, 1], [c.x + c.w, c.y, -1, 1], [c.x + c.w, c.y + c.h, -1, -1], [c.x, c.y + c.h, 1, -1]]) {
          ctx.moveTo(x + dx * L, y);
          ctx.lineTo(x, y);
          ctx.lineTo(x, y + dy * L);
        }
        if (c.w > 70) {
          ctx.moveTo(c.x + c.w / 2 - 9, c.y); ctx.lineTo(c.x + c.w / 2 + 9, c.y);
          ctx.moveTo(c.x + c.w / 2 - 9, c.y + c.h); ctx.lineTo(c.x + c.w / 2 + 9, c.y + c.h);
        }
        if (c.h > 70) {
          ctx.moveTo(c.x, c.y + c.h / 2 - 9); ctx.lineTo(c.x, c.y + c.h / 2 + 9);
          ctx.moveTo(c.x + c.w, c.y + c.h / 2 - 9); ctx.lineTo(c.x + c.w, c.y + c.h / 2 + 9);
        }
        ctx.stroke();
      }
      ctx.restore();
      // O ponto do clique (setinha).
      const hp = hotWork();
      if (hp) {
        const p = toStage(hp);
        const big = tab === 'point';
        ctx.save();
        ctx.globalAlpha = big ? 1 : 0.75;
        ctx.lineCap = 'round';
        const R = big ? 9 : 6;
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, R, 0, Math.PI * 2);
        ctx.moveTo(p.x - R - 6, p.y); ctx.lineTo(p.x - 3, p.y);
        ctx.moveTo(p.x + 3, p.y); ctx.lineTo(p.x + R + 6, p.y);
        ctx.moveTo(p.x, p.y - R - 6); ctx.lineTo(p.x, p.y - 3);
        ctx.moveTo(p.x, p.y + 3); ctx.lineTo(p.x, p.y + R + 6);
        ctx.stroke();
        ctx.strokeStyle = '#ff5a6e';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    const out = makeCanvas(1, 1);
    function drawPreview() {
      const { w, h } = outSize();
      if (out.width !== w || out.height !== h) { out.width = w; out.height = h; }
      renderOut(frames[frameIndex], out);
      for (const c of previewCanvases) {
        const g = c.getContext('2d');
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, c.width, c.height);
        g.imageSmoothingQuality = 'high';
        if (kind === 'photo') {
          g.save();
          g.beginPath();
          g.arc(c.width / 2, c.height / 2, c.width / 2, 0, Math.PI * 2);
          g.clip();
          g.drawImage(out, 0, 0, c.width, c.height);
          g.restore();
          continue;
        }
        const k = 2; // as prévias são desenhadas no dobro (telas nítidas)
        if (kind === 'cursor') {
          // O alvo no meio e a setinha com a ponta em cima dele, no tamanho da sala.
          const side = displaySize * k;
          const dw = w >= h ? side : (side * w) / h;
          const dh = w >= h ? (side * h) / w : side;
          const { hx, hy } = hotPercent();
          const cx = c.width / 2;
          const cy = c.height / 2;
          g.strokeStyle = 'rgba(91, 108, 255, 0.85)';
          g.lineWidth = 2 * k / 2;
          g.beginPath();
          g.arc(cx, cy, 7 * k, 0, Math.PI * 2);
          g.stroke();
          g.fillStyle = 'rgba(91, 108, 255, 0.9)';
          g.beginPath();
          g.arc(cx, cy, 1.6 * k, 0, Math.PI * 2);
          g.fill();
          g.imageSmoothingEnabled = !(dw >= w * 2);
          g.drawImage(out, cx - (hx / 100) * dw, cy - (hy / 100) * dh, dw, dh);
        } else {
          // O ping: a imagem pulando em cima do anel, como na sala.
          const side = PING_PX * k;
          const dw = w >= h ? side : (side * w) / h;
          const dh = w >= h ? (side * h) / w : side;
          const px = c.width / 2;
          const py = c.height - 16 * k;
          g.strokeStyle = 'rgba(91, 108, 255, 0.9)';
          g.lineWidth = 2;
          g.beginPath();
          g.ellipse(px, py, 9 * k, 3.4 * k, 0, 0, Math.PI * 2);
          g.stroke();
          g.drawImage(out, px - dw / 2, py - 12 * k - dh, dw, dh);
        }
      }
    }

    // A interface acompanha o estado.
    function sync() {
      draw();
      drawPreview();
      zoomRange.value = String(Math.round(((view.zoom - 1) / (maxZoom() - 1 || 1)) * 1000));
      zoomRange.style.setProperty('--from', '0%');
      zoomRange.style.setProperty('--to', `${(Number(zoomRange.value) / 1000) * 100}%`);
      zoomLabel.textContent = `${Math.round(view.zoom * 100)}%`;
      btnZoomOut.disabled = view.zoom <= 1.0001;
      btnZoomIn.disabled = view.zoom >= maxZoom() - 0.0001;
      if (cropSize) cropSize.textContent = `Recorte de ${Math.round(st.crop.w)} × ${Math.round(st.crop.h)} px`;
      canvas.dataset.crop = [st.crop.x, st.crop.y, st.crop.w, st.crop.h].map((v) => Math.round(v)).join(' ');
      for (const [id, b] of aspectButtons) {
        b.classList.toggle('active', st.aspect === id);
        b.setAttribute('aria-pressed', String(st.aspect === id));
      }
      btnFlipH.classList.toggle('active', st.flipX);
      btnFlipV.classList.toggle('active', st.flipY);
      if (pointCoords && st.hot) {
        const { w, h } = outSize();
        const { hx, hy } = hotPercent();
        // O pixel em que o clique cai, na imagem que sai.
        pointCoords.textContent = `x ${Math.min(w - 1, Math.floor((hx / 100) * w))} · y ${Math.min(h - 1, Math.floor((hy / 100) * h))} px`;
      }
      btnReset.disabled = !changedAnything();
    }
    function setTab(name) {
      tab = name;
      for (const [id, b] of tabButtons) {
        const on = id === name;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', String(on));
        if (on && id === 'point') b.querySelector('.wie-dot')?.remove();
      }
      for (const [id, p] of panels) p.hidden = id !== name;
      canvas.style.cursor = name === 'point' ? 'crosshair' : '';
      canvas.setAttribute('aria-label', name === 'point' ? 'Imagem: clique onde fica a ponta' : 'Imagem: arraste a caixa para recortar');
      sync();
    }
    function setAspect(id) {
      st.aspect = id;
      const a = currentAspect();
      if (a) {
        const c = st.crop;
        const side = Math.sqrt(c.w * c.h);
        let w = side * Math.sqrt(a);
        let h = side / Math.sqrt(a);
        const k = Math.min(1, W / w, H / h);
        w *= k;
        h *= k;
        st.crop = snap(shrinkToFit({ x: c.x + c.w / 2 - w / 2, y: c.y + c.h / 2 - h / 2, w, h }));
        if (!inside(st.crop)) st.crop = defaultCrop();
      }
      sync();
    }
    function setHot(workPoint) {
      const c = st.crop;
      st.hot = inv({ x: clamp(workPoint.x, c.x, c.x + c.w), y: clamp(workPoint.y, c.y, c.y + c.h) });
      sync();
    }

    // ---------- o que mudou ----------
    geometry();
    st.crop = defaultCrop();
    fitView();
    const initialCrop = { ...st.crop };
    const sameRect = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
    const imageChanged = () => st.turn !== 0 || st.angle !== 0 || st.flipX || st.flipY
      || Object.values(st.adjust).some((v) => v !== 0) || !sameRect(st.crop, initialCrop);
    const changedAnything = () => imageChanged() || (st.hot && (Math.abs(st.hot.x - hot0.x) > 0.01 || Math.abs(st.hot.y - hot0.y) > 0.01))
      || view.zoom !== 1 || st.aspect !== (conf.aspect ? 'square' : 'free');
    function resetAll() {
      Object.assign(st, { turn: 0, angle: 0, flipX: false, flipY: false, aspect: conf.aspect ? 'square' : 'free', hot: hot0 && { ...hot0 } });
      for (const key of Object.keys(st.adjust)) { st.adjust[key] = 0; adjustSliders[key].set(0, false); }
      straighten.set(0, false);
      geometry();
      st.crop = defaultCrop();
      fitView();
      sync();
    }

    // ---------- mexer no palco ----------
    const stagePoint = (e) => {
      const r = canvas.getBoundingClientRect();
      const fx = r.width ? vw / r.width : 1;
      const fy = r.height ? vh / r.height : 1;
      return { x: (e.clientX - r.left) * fx, y: (e.clientY - r.top) * fy };
    };
    function hit(p) {
      const c = cropStage();
      const r = 11;
      const near = (x, y) => Math.abs(p.x - x) <= r && Math.abs(p.y - y) <= r;
      if (near(c.x, c.y)) return 'nw';
      if (near(c.x + c.w, c.y)) return 'ne';
      if (near(c.x + c.w, c.y + c.h)) return 'se';
      if (near(c.x, c.y + c.h)) return 'sw';
      const inX = p.x > c.x && p.x < c.x + c.w;
      const inY = p.y > c.y && p.y < c.y + c.h;
      if (inX && Math.abs(p.y - c.y) <= 7) return 'n';
      if (inX && Math.abs(p.y - (c.y + c.h)) <= 7) return 's';
      if (inY && Math.abs(p.x - c.x) <= 7) return 'w';
      if (inY && Math.abs(p.x - (c.x + c.w)) <= 7) return 'e';
      if (inX && inY) return 'move';
      return 'pan';
    }
    const CURSORS = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', move: 'move' };
    let drag = null;
    let spaceDown = false;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.button !== 1) return;
      e.preventDefault();
      canvas.focus({ preventScroll: true, focusVisible: false });
      const p = stagePoint(e);
      canvas.setPointerCapture(e.pointerId);
      const pan = e.button === 1 || spaceDown;
      if (!pan && tab === 'point') {
        drag = { mode: 'point' };
        setHot(toWork(p));
        return;
      }
      const mode = pan ? 'pan' : hit(p);
      drag = { mode, start: { ...st.crop }, p0: p, view0: { cx: view.cx, cy: view.cy } };
      interacting = mode !== 'pan';
      if (mode === 'pan') canvas.style.cursor = 'grabbing';
      draw();
    });
    canvas.addEventListener('pointermove', (e) => {
      const p = stagePoint(e);
      if (!drag) {
        if (tab === 'point' && !spaceDown) return;
        const mode = spaceDown ? 'pan' : hit(p);
        canvas.style.cursor = CURSORS[mode] || (view.zoom > 1 ? 'grab' : 'default');
        return;
      }
      const k = scale();
      const dx = (p.x - (drag.p0 ? drag.p0.x : p.x)) / k;
      const dy = (p.y - (drag.p0 ? drag.p0.y : p.y)) / k;
      if (drag.mode === 'point') setHot(toWork(p));
      else if (drag.mode === 'pan') {
        view.cx = drag.view0.cx - dx;
        view.cy = drag.view0.cy - dy;
        clampView();
        draw();
      } else if (drag.mode === 'move') {
        st.crop = moved(drag.start, dx, dy);
        sync();
      } else {
        st.crop = resizedInside(drag.start, drag.mode, dx, dy);
        sync();
      }
    });
    const endDrag = () => {
      if (!drag) return;
      drag = null;
      interacting = false;
      canvas.style.cursor = tab === 'point' ? 'crosshair' : '';
      sync();
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      setZoom(view.zoom * Math.exp(-e.deltaY * 0.0016), stagePoint(e));
    }, { passive: false });
    canvas.addEventListener('dblclick', () => { fitView(); sync(); });
    canvas.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 10 : 1;
      const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (moves[e.key]) {
        const [dx, dy] = moves[e.key];
        if (tab === 'point') {
          const p = hotWork();
          // 1 px da imagem que sai (na direção da tela).
          const unit = 1 / outSize().k;
          setHot({ x: p.x + dx * unit, y: p.y + dy * unit });
        } else {
          st.crop = moved(st.crop, dx, dy);
          sync();
        }
      } else if (e.key === '+' || e.key === '=') setZoom(view.zoom * 1.25);
      else if (e.key === '-') setZoom(view.zoom / 1.25);
      else if (e.key === '0') { fitView(); sync(); }
      else if (e.key === 'Enter' && !btnApply.disabled) btnApply.click();
      else return;
      e.preventDefault();
    });
    dialog.addEventListener('keydown', (e) => { if (e.key === ' ' && e.target === canvas) { spaceDown = true; e.preventDefault(); } });
    dialog.addEventListener('keyup', (e) => { if (e.key === ' ') spaceDown = false; });

    // Zoom pela barra.
    zoomRange.addEventListener('input', () => {
      const z = 1 + (Number(zoomRange.value) / 1000) * (maxZoom() - 1);
      setZoom(z, { x: vw / 2, y: midY() });
    });
    btnZoomIn.addEventListener('click', () => setZoom(view.zoom * 1.25, { x: vw / 2, y: midY() }));
    btnZoomOut.addEventListener('click', () => setZoom(view.zoom / 1.25, { x: vw / 2, y: midY() }));
    btnFit.addEventListener('click', () => { fitView(); sync(); });
    btnLeft.addEventListener('click', () => { regeometry(() => { st.turn = (st.turn + 3) % 4; }); sync(); });
    btnRight.addEventListener('click', () => { regeometry(() => { st.turn = (st.turn + 1) % 4; }); sync(); });
    btnFlipH.addEventListener('click', () => { regeometry(() => { st.flipX = !st.flipX; }); sync(); });
    btnFlipV.addEventListener('click', () => { regeometry(() => { st.flipY = !st.flipY; }); sync(); });
    btnReset.addEventListener('click', resetAll);

    // O palco no tamanho do espaço que sobra.
    function resize() {
      // clientWidth: o tamanho sem a animação de abrir (que encolhe a janela um pouco).
      vw = Math.max(200, stageWrap.clientWidth);
      vh = Math.max(200, stageWrap.clientHeight);
      dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      canvas.style.width = `${vw}px`;
      canvas.style.height = `${vh}px`;
      clampView();
      sync();
    }
    const observer = new ResizeObserver(() => resize());

    // Animada: a prévia e o palco tocam os quadros.
    let animTimer = null;
    function tick() {
      frameIndex = (frameIndex + 1) % frames.length;
      if (!drag) draw();
      drawPreview();
      animTimer = setTimeout(tick, Math.max(20, frames[frameIndex].duration || 100));
    }

    // ---------- pronto ----------
    async function exportImage() {
      const { w, h } = outSize();
      const outs = frames.map((f) => {
        const c = makeCanvas(w, h);
        renderOut(f, c);
        return c;
      });
      let blob;
      if (outs.length === 1) {
        blob = kind === 'photo' ? ((await toBlob(outs[0], 'image/webp', 0.92)) || (await toBlob(outs[0], 'image/png'))) : await toBlob(outs[0], 'image/png');
      } else {
        const pngs = [];
        for (const c of outs) pngs.push(new Uint8Array(await (await toBlob(c, 'image/png')).arrayBuffer()));
        blob = new Blob([window.WssFxImage.assembleApng(pngs, frames.map((f) => f.duration))], { type: 'image/png' });
      }
      if (!blob) throw new Error('Não foi possível preparar a imagem.');
      const max = kind === 'photo' ? 5 * 1024 * 1024 : 2 * 1024 * 1024;
      if (blob.size > max) {
        throw new Error(kind === 'photo' ? 'A foto ficou grande demais: recorte menos ou use uma imagem menor.' : 'A imagem ficou grande demais: use uma com menos quadros.');
      }
      return blob;
    }

    return new Promise((resolve) => {
      let finished = false;
      const done = (value) => {
        if (finished) return;
        finished = true;
        clearTimeout(animTimer);
        observer.disconnect();
        dialog.close();
        dialog.remove();
        resolve(value);
      };
      btnClose.addEventListener('click', () => done(null));
      btnCancel.addEventListener('click', () => done(null));
      dialog.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
      btnApply.addEventListener('click', async () => {
        btnApply.disabled = true;
        btnApply.classList.add('busy');
        error.textContent = '';
        try {
          // A foto parada sai sempre do editor (o círculo que se vê é o que vai).
          const changed = imageChanged();
          const blob = changed || (kind === 'photo' && !animatedSrc) ? await exportImage() : null;
          const point = kind === 'cursor' ? hotPercent() : { hx: null, hy: null };
          done({ blob, hx: point.hx, hy: point.hy, changed });
        } catch (err) {
          error.textContent = (err && err.message) || 'Não foi possível preparar a imagem.';
          btnApply.disabled = false;
          btnApply.classList.remove('busy');
        }
      });
      document.body.append(dialog);
      dialog.showModal();
      observer.observe(stageWrap);
      resize();
      setTab(tab);
      canvas.focus({ preventScroll: true, focusVisible: false });
      if (animatedSrc) animTimer = setTimeout(tick, Math.max(20, frames[0].duration || 100));
    });
  }

  window.WssImageEditor = Object.freeze({ edit });
})();

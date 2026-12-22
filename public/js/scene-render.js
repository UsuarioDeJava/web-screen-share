// Desenha a cena de uma transmissão (scene-model.js) por cima do vídeo, como no OBS: as
// camadas ficam presas ao quadro do vídeo (sem as faixas pretas) e crescem junto com ele.
// Usado em cada transmissão da sala e no editor de cenas.
//
// WssScene.mount(host, video, { editing, since, chat }) -> { set(layers, sceneId), nodeOf(id),
//   frame(), layout(), chat(), destroy() }
// WssScene.snapshot(layers, { width, height, since, chat, offset }) -> Promise<imagem | null>:
//   a cena parada, transparente, no tamanho do vídeo (para o print). É o mesmo desenho, montado
//   fora da tela e virado imagem, então sai igual ao que aparece na sala.
//   host: o elemento onde o vídeo está (a camada vai dentro dele); video: o <video> (o tamanho
//   do quadro); editing: no editor (sem animação de entrada, camadas clicáveis); since(): quando
//   a transmissão começou (o tempo ao vivo); chat(): as mensagens da sala ({ id, name, text,
//   color, at }, a última no fim) para a camada Chat (chat() do controle redesenha).
(() => {
  if (window.WssScene) return;
  const M = window.WssSceneModel;
  const FONT_STACKS = {
    sans: 'system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
    display: '"Arial Black", "Segoe UI Black", "Helvetica Neue", Arial, sans-serif',
    impact: 'Impact, Haettenschweiler, "Arial Narrow Bold", "Arial Black", sans-serif',
    serif: 'Georgia, "Times New Roman", Times, serif',
    round: '"Trebuchet MS", "Segoe UI", Verdana, sans-serif',
    mono: '"Cascadia Code", Consolas, "SFMono-Regular", Menlo, "Courier New", monospace',
    hand: __('"Segoe Print", "Comic Sans MS", "Bradley Hand", "Chalkboard SE", cursive'),
  };
  const rgba = (hex, a) => {
    const n = parseInt(String(hex).slice(1), 16) || 0;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, a))})`;
  };
  const TEXTY = new Set(['text', 'clock', 'timer']);
  // A página da web de uma camada: https e de outro endereço (a da própria sala, com
  // allow-same-origin, sairia do isolamento).
  function safeWebUrl(raw) {
    if (!raw) return '';
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' && u.origin !== location.origin ? u.href : '';
    } catch { return ''; }
  }
  // A caixa de letra (texto, relógio, cronômetro e chat): fonte, cor, contorno, sombra, fundo.
  function letter(inner, layer) {
    const s = inner.style;
    s.setProperty('--fs', String(layer.size));
    s.setProperty('--sw', String(layer.strokeW));
    s.setProperty('--pad', String(layer.bgA > 0 ? layer.pad : 0));
    s.setProperty('--rad', String(layer.radius));
    s.setProperty('--ls', String(layer.spacing));
    s.fontFamily = FONT_STACKS[layer.font] || FONT_STACKS.sans;
    s.fontWeight = layer.font === 'display' || layer.font === 'impact' ? '900' : layer.bold ? '800' : '500';
    s.fontStyle = layer.italic ? 'italic' : 'normal';
    s.color = layer.color;
    s.textAlign = layer.align;
    s.lineHeight = String(layer.lineH);
    s.webkitTextStrokeColor = layer.stroke;
    s.textShadow = layer.shadow > 0 ? `0 calc(var(--k) * 3px) calc(var(--k) * 10px) ${rgba('#000000', layer.shadow * 0.85)}` : 'none';
    inner.classList.toggle('scn-stroke', layer.strokeW > 0);
  }

  // O estilo de uma camada (o que vai no elemento e no miolo). k: px da tela por px de 1080.
  function paint(node, inner, layer, frame) {
    const { width: W, height: H } = frame;
    node.style.left = `${layer.x * 100}%`;
    node.style.top = `${layer.y * 100}%`;
    node.style.transform = `translate(-50%, -50%) rotate(${layer.rot}deg)`;
    node.style.opacity = String(layer.opacity);
    inner.style.setProperty('--spd', String(1 / layer.speed));
    inner.className = __('scn-in scn-o-{loop}', { loop: layer.loop });
    if (TEXTY.has(layer.type)) {
      const marquee = layer.loop === 'marquee';
      const w = layer.w > 0 ? layer.w : marquee ? 0.5 : 0;
      node.style.width = w ? `${w * 100}%` : '';
      node.style.height = '';
      node.classList.toggle('scn-wrap', Boolean(w) && !marquee);
      letter(inner, layer);
      inner.style.background = layer.bgA > 0 ? rgba(layer.bg, layer.bgA) : 'transparent';
    } else if (layer.type === 'chat') {
      // O fundo vai em cada mensagem (balões), não na caixa toda.
      node.style.width = `${layer.w * 100}%`;
      node.style.height = '';
      letter(inner, layer);
      inner.style.setProperty('--lines', String(layer.lines));
      inner.style.setProperty('--bubble', layer.bgA > 0 ? rgba(layer.bg, layer.bgA) : 'transparent');
      inner.style.background = 'transparent';
    } else if (layer.type === 'image') {
      node.style.width = `${layer.w * 100}%`;
      node.style.height = `${((layer.w * W) / layer.ar / (H || 1)) * 100}%`;
      const img = inner.firstChild;
      if (img.getAttribute('src') !== layer.src) img.src = layer.src;
      const side = Math.min(layer.w * W, (layer.w * W) / layer.ar);
      // Cortada: a imagem inteira, maior que a caixa, deslocada; a caixa mostra só o pedaço.
      const keepX = 1 - (layer.cropL || 0) - (layer.cropR || 0);
      const keepY = 1 - (layer.cropT || 0) - (layer.cropB || 0);
      const cropped = keepX < 1 || keepY < 1;
      inner.classList.toggle('scn-cropped', cropped);
      img.style.width = cropped ? `${100 / keepX}%` : '';
      img.style.height = cropped ? `${100 / keepY}%` : '';
      img.style.left = cropped ? `${(-(layer.cropL || 0) / keepX) * 100}%` : '';
      img.style.top = cropped ? `${(-(layer.cropT || 0) / keepY) * 100}%` : '';
      const radius = `${(layer.radius / 100) * side}px`;
      img.style.borderRadius = cropped ? '' : radius;
      inner.style.borderRadius = cropped ? radius : '';
      img.style.transform = layer.flipX ? 'scaleX(-1)' : '';
      const shadow = layer.shadow > 0 ? `drop-shadow(0 calc(var(--k) * 6px) calc(var(--k) * 14px) ${rgba('#000000', layer.shadow * 0.8)})` : '';
      img.style.filter = cropped ? '' : shadow;
      inner.style.filter = cropped ? shadow : '';
    } else if (layer.type === 'web') {
      node.style.width = `${layer.w * 100}%`;
      node.style.height = `${layer.h * 100}%`;
      inner.style.borderRadius = `calc(var(--k) * ${layer.radius}px)`;
      const page = inner.querySelector('iframe');
      const url = safeWebUrl(layer.url);
      if (page.dataset.url !== url) {
        page.dataset.url = url;
        if (url) page.src = url; else page.removeAttribute('src');
      }
      page.hidden = !url;
      // Sem endereço: só o contorno no editor; na sala, nada.
      node.classList.toggle('scn-web-blank', !url);
      // A página em escala: maior por dentro e reduzida (ou o contrário) para caber na caixa.
      const z = layer.zoom || 1;
      page.style.width = `${100 / z}%`;
      page.style.height = `${100 / z}%`;
      page.style.transform = z === 1 ? '' : `scale(${z})`;
    } else if (layer.type === 'shape') {
      node.style.width = `${layer.w * 100}%`;
      node.style.height = `${layer.h * 100}%`;
      const box = inner.firstChild;
      const a = layer.fillA;
      box.style.background = layer.fill2 ? `linear-gradient(${layer.angle}deg, ${rgba(layer.fill, a)}, ${rgba(layer.fill2, a)})` : rgba(layer.fill, a);
      box.style.border = layer.borderW > 0 ? `calc(var(--k) * ${layer.borderW}px) solid ${layer.border}` : 'none';
      box.style.borderRadius = layer.shape === 'circle' ? '50%' : `calc(var(--k) * ${layer.radius}px)`;
      box.style.boxShadow = layer.shadow > 0 ? `0 calc(var(--k) * 8px) calc(var(--k) * 24px) ${rgba('#000000', layer.shadow * 0.75)}` : 'none';
    }
  }

  function build(layer) {
    const node = document.createElement('div');
    node.className = `scn-l scn-t-${layer.type}`;
    node.dataset.id = layer.id;
    const inner = document.createElement('div');
    inner.className = 'scn-in';
    if (TEXTY.has(layer.type)) {
      const text = document.createElement('span');
      text.className = 'scn-text';
      inner.append(text);
    } else if (layer.type === 'chat') {
      inner.append(document.createElement('div'));
      inner.firstChild.className = 'scn-chat';
    } else if (layer.type === 'image') {
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      img.decoding = 'async';
      inner.append(img);
    } else if (layer.type === 'web') {
      // Isolada: roda os scripts dela, sem câmera, microfone, janelas novas nem o endereço da sala.
      const frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-scripts allow-same-origin');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.setAttribute('allow', '');
      frame.setAttribute('loading', 'lazy');
      frame.setAttribute('tabindex', '-1');
      frame.setAttribute('aria-hidden', 'true');
      inner.append(frame);
      const empty = document.createElement('div');
      empty.className = 'scn-web-empty';
      inner.append(empty);
    } else {
      inner.append(document.createElement('div'));
      inner.firstChild.className = 'scn-shape';
    }
    node.append(inner);
    return { node, inner, layer: null };
  }

  function mount(host, video, opts = {}) {
    const editing = Boolean(opts.editing);
    const since = typeof opts.since === 'function' ? opts.since : () => 0;
    const root = document.createElement('div');
    root.className = `scn${editing ? ' scn-edit' : ''}`;
    root.setAttribute('aria-hidden', 'true');
    // Logo acima do vídeo: os botões, avisos, marcações e mouses da transmissão ficam por cima.
    if (video && video.parentElement === host) host.insertBefore(root, video.nextSibling);
    else {
      const fxLayer = host.querySelector('.tile-fx');
      if (fxLayer) host.insertBefore(root, fxLayer);
      else host.append(root);
    }
    const items = new Map(); // id -> { node, inner, layer }
    let sceneId = null;
    let frame = { left: 0, top: 0, width: 0, height: 0 };

    // O quadro do vídeo dentro do host (centralizado, com as faixas pretas de fora).
    function layout() {
      const w = host.clientWidth;
      const h = host.clientHeight;
      const vw = (video && video.videoWidth) || opts.aspectW || 16;
      const vh = (video && video.videoHeight) || opts.aspectH || 9;
      const k = Math.min(w / vw, h / vh) || 0;
      frame = { left: (w - vw * k) / 2, top: (h - vh * k) / 2, width: vw * k, height: vh * k };
      root.style.left = `${frame.left}px`;
      root.style.top = `${frame.top}px`;
      root.style.width = `${frame.width}px`;
      root.style.height = `${frame.height}px`;
      root.style.setProperty('--k', String(frame.height / 1080));
      for (const item of items.values()) if (item.layer && item.layer.type === 'image') paint(item.node, item.inner, item.layer, frame);
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
    if (observer) observer.observe(host);
    const onVideo = () => layout();
    if (video) {
      video.addEventListener('loadedmetadata', onVideo);
      video.addEventListener('resize', onVideo);
    }

    // O chat: as últimas mensagens (as velhas somem, se a camada pede).
    function paintChat(item) {
      const layer = item.layer;
      const now = Date.now() + (opts.offset ? opts.offset() : 0);
      const all = typeof opts.chat === 'function' ? opts.chat() : [];
      const list = all.filter((m) => !layer.fade || now - m.at < layer.fade * 1000).slice(-layer.lines);
      const sig = `${layer.names}|${list.map((m) => `${m.id}:${m.text}`).join('|')}`;
      if (item.chatSig === sig) return;
      item.chatSig = sig;
      const box = item.inner.firstChild;
      const old = new Map([...box.children].map((n) => [n.dataset.id, n]));
      box.replaceChildren(...list.map((m) => {
        const known = old.get(String(m.id));
        const line = document.createElement('div');
        line.className = known ? 'scn-chat-line' : 'scn-chat-line scn-chat-new';
        line.dataset.id = String(m.id);
        const name = document.createElement('b');
        name.className = 'scn-chat-name';
        name.textContent = m.name;
        if (layer.names && m.color) name.style.color = m.color;
        const text = document.createElement('span');
        text.textContent = ` ${m.text}`;
        line.append(name, text);
        return line;
      }));
    }

    // Relógio, cronômetro e chat que some: o texto muda sozinho.
    let ticker = null;
    function tick() {
      const now = Date.now() + (opts.offset ? opts.offset() : 0);
      let any = false;
      for (const item of items.values()) {
        if (item.layer && item.layer.type === 'chat') {
          if (item.layer.fade) { any = true; paintChat(item); }
          continue;
        }
        if (!item.layer || !M.ticks(item.layer)) continue;
        any = true;
        const text = M.liveText(item.layer, now, since());
        const span = item.inner.firstChild;
        if (span.textContent !== text) span.textContent = text;
      }
      if (!any && ticker) { clearInterval(ticker); ticker = null; }
    }

    function exit(item) {
      if (editing) { item.node.remove(); return; }
      item.node.classList.add('scn-x');
      item.node.addEventListener('animationend', () => item.node.remove(), { once: true });
      setTimeout(() => item.node.remove(), 600);
    }

    function set(layers, nextScene = null) {
      if (!frame.width) layout();
      const switching = nextScene !== sceneId;
      sceneId = nextScene;
      const want = new Map((layers || []).filter((l) => l.visible).map((l) => [l.id, l]));
      for (const [id, item] of [...items]) {
        if (!want.has(id) || (switching && !editing)) { items.delete(id); exit(item); }
      }
      let prev = null;
      let ticking = false;
      for (const layer of want.values()) {
        let item = items.get(layer.id);
        const fresh = !item;
        if (fresh) {
          item = build(layer);
          items.set(layer.id, item);
          if (!editing && layer.enter !== 'none') {
            item.node.classList.add(`scn-e-${layer.enter}`);
            item.node.addEventListener('animationend', (e) => { if (e.target === item.node) item.node.classList.remove(`scn-e-${layer.enter}`); }, { once: true });
          }
        }
        if (fresh || JSON.stringify(item.layer) !== JSON.stringify(layer)) {
          if (item.layer && item.layer.type !== layer.type) {
            item.node.remove();
            item = build(layer);
            items.set(layer.id, item);
          }
          item.layer = layer;
          paint(item.node, item.inner, layer, frame);
          if (layer.type === 'text') {
            const span = item.inner.firstChild;
            if (span.textContent !== layer.text) span.textContent = layer.text;
          }
          if (layer.type === 'chat') { item.chatSig = null; paintChat(item); }
        }
        if (M.ticks(layer) || (layer.type === 'chat' && layer.fade)) ticking = true;
        // A ordem: a última camada fica por cima.
        const before = prev ? prev.nextSibling : root.firstChild;
        if (item.node !== before) root.insertBefore(item.node, before);
        prev = item.node;
      }
      if (ticking) {
        tick();
        if (!ticker) ticker = setInterval(tick, 500);
      }
    }

    function destroy() {
      if (observer) observer.disconnect();
      if (video) {
        video.removeEventListener('loadedmetadata', onVideo);
        video.removeEventListener('resize', onVideo);
      }
      clearInterval(ticker);
      root.remove();
      items.clear();
    }

    layout();
    // Mensagem nova no chat da sala: as camadas Chat acompanham.
    function chat() {
      for (const item of items.values()) if (item.layer && item.layer.type === 'chat') paintChat(item);
    }

    return { root, set, layout, destroy, chat, nodeOf: (id) => items.get(id)?.node || null, frame: () => frame, scene: () => sceneId };
  }

  // ---------- a cena como imagem (o print) ----------
  // O CSS das camadas e as imagens das cenas vão dentro da imagem (ela não busca nada fora).
  let cssText = null;
  async function sceneCss() {
    if (cssText !== null) return cssText;
    const sheet = [...document.styleSheets].find((x) => /\/scene\.css(\?|$)/.test(x.href || ''));
    try { cssText = await (await fetch(sheet ? sheet.href : 'css/scene.css')).text(); } catch { cssText = ''; }
    return cssText;
  }
  const inlined = new Map(); // endereço -> data URL
  async function inline(src) {
    if (!src || src.startsWith('data:')) return src;
    if (!inlined.has(src)) {
      inlined.set(src, (async () => {
        const blob = await (await fetch(src)).blob();
        return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });
      })().catch(() => { inlined.delete(src); return ''; }));
    }
    return inlined.get(src);
  }
  async function snapshot(layers, { width, height, since, chat, offset } = {}) {
    const W = Math.round(width); const H = Math.round(height);
    // Parada: sem entrada nem animação (a foto é do instante, com tudo no lugar).
    // A página da web fica de fora: é de outro site, não dá para virar imagem.
    const list = (layers || []).filter((l) => l && l.visible && l.type !== 'web').map((l) => ({ ...l, enter: 'none', loop: 'none' }));
    if (!list.length || !(W > 0) || !(H > 0)) return null;
    const host = document.createElement('div');
    host.style.cssText = `position:fixed;left:${-W - 200}px;top:0;width:${W}px;height:${H}px;visibility:hidden;pointer-events:none;contain:strict`;
    document.body.append(host);
    const frameOf = { videoWidth: W, videoHeight: H, parentElement: null, addEventListener() {}, removeEventListener() {} };
    const view = mount(host, frameOf, { editing: true, since, chat, offset });
    try {
      view.set(list, 'print');
      view.chat();
      const root = view.root;
      root.classList.remove('scn-edit');
      for (const n of root.querySelectorAll('.scn-chat-new')) n.classList.remove('scn-chat-new');
      for (const img of root.querySelectorAll('img')) img.setAttribute('src', await inline(img.getAttribute('src')));
      const css = (await sceneCss()).replace(/\]\]>/g, '');
      const body = new XMLSerializer().serializeToString(root);
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject x="0" y="0" width="${W}" height="${H}">`
        + `<div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;margin:0;width:${W}px;height:${H}px"><style><![CDATA[${css}]]></style>${body}</div></foreignObject></svg>`;
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await image.decode();
      return image;
    } finally {
      view.destroy();
      host.remove();
    }
  }

  window.WssScene = Object.freeze({ mount, snapshot, FONT_STACKS });
})();

// Editores pequenos de imagem, nas Configurações (app e navegador):
// - cropPhoto(file): enquadrar a foto de perfil antes de enviar, como no Discord. Arrastar
//   move, a roda do mouse e a barra aproximam, o botão gira 90°. Devolve um quadrado (Blob)
//   ou null (cancelou).
// - pickPoint({ src, hx, hy, size }): onde fica o clique da setinha própria (a ponta), na
//   imagem ampliada, pixel a pixel. Clicar ou arrastar marca; as setas do teclado ajustam
//   (Shift: de 5 em 5); Canto e Centro levam até lá. Ao lado, a setinha no tamanho real com o
//   ponto do clique. Devolve { hx, hy } em % da imagem (inteiros) ou null.
(() => {
  if (window.WssImageEditor) return;
  const STAGE = 320;
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const button = (text, className = 'btn') => {
    const b = el('button', className, text);
    b.type = 'button';
    return b;
  };
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // O cartão do editor por cima da página. done(result) fecha e devolve.
  function modal(title, build) {
    return new Promise((resolve) => {
      const dialog = el('dialog', 'wie');
      const card = el('div', 'wie-card');
      const head = el('div', 'wie-head');
      head.append(el('h2', 'wie-title', title));
      const body = el('div', 'wie-body');
      const foot = el('div', 'wie-foot');
      const cancel = button('Cancelar');
      const apply = button('Aplicar', 'btn btn-primary');
      foot.append(cancel, apply);
      card.append(head, body, foot);
      dialog.append(card);
      document.body.append(dialog);
      let finished = false;
      const done = (value) => {
        if (finished) return;
        finished = true;
        dialog.close();
        dialog.remove();
        resolve(value);
      };
      const result = build(body);
      cancel.addEventListener('click', () => done(null));
      apply.addEventListener('click', async () => {
        apply.disabled = true;
        try { done(await result.apply()); } catch { apply.disabled = false; }
      });
      dialog.addEventListener('cancel', (e) => { e.preventDefault(); done(null); });
      dialog.showModal();
      if (result.focus) result.focus.focus();
    });
  }

  // Uma tela de desenho nítida (densidade da tela) do tamanho dado em px CSS.
  function canvas(side) {
    const c = el('canvas', 'wie-canvas');
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    c.width = Math.round(side * dpr);
    c.height = Math.round(side * dpr);
    c.style.width = `${side}px`;
    c.style.height = `${side}px`;
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    return { c, ctx, dpr };
  }

  // ---------- enquadrar a foto ----------

  async function cropPhoto(file, { size = 512, title = 'Enquadrar foto' } = {}) {
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { throw new Error('Não foi possível abrir esta imagem.'); }
    const state = { zoom: 1, x: 0, y: 0, turn: 0 }; // x, y: o centro da imagem em relação ao centro, em px da tela
    const dims = () => (state.turn % 2 ? [bitmap.height, bitmap.width] : [bitmap.width, bitmap.height]);
    const cover = () => { const [w, h] = dims(); return Math.max(STAGE / w, STAGE / h); };
    // A imagem sempre cobre o quadro inteiro.
    const fit = () => {
      const [w, h] = dims();
      const k = cover() * state.zoom;
      const mx = Math.max(0, (w * k - STAGE) / 2);
      const my = Math.max(0, (h * k - STAGE) / 2);
      state.x = clamp(state.x, -mx, mx);
      state.y = clamp(state.y, -my, my);
    };
    const draw = (ctx, side) => {
      const s = side / STAGE;
      const k = cover() * state.zoom * s;
      ctx.save();
      ctx.translate(side / 2 + state.x * s, side / 2 + state.y * s);
      ctx.rotate((state.turn * Math.PI) / 2);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, (-bitmap.width * k) / 2, (-bitmap.height * k) / 2, bitmap.width * k, bitmap.height * k);
      ctx.restore();
    };
    try {
      return await modal(title, (body) => {
        const stage = canvas(STAGE);
        stage.c.classList.add('wie-crop');
        stage.c.tabIndex = 0;
        stage.c.setAttribute('aria-label', 'Arraste para mover a foto');
        const render = () => {
          const { ctx } = stage;
          ctx.clearRect(0, 0, STAGE, STAGE);
          draw(ctx, STAGE);
          // Fora do círculo (o que a foto mostra na sala), escurecido.
          ctx.save();
          ctx.fillStyle = 'rgba(7, 8, 13, 0.6)';
          ctx.beginPath();
          ctx.rect(0, 0, STAGE, STAGE);
          ctx.arc(STAGE / 2, STAGE / 2, STAGE / 2 - 2, 0, Math.PI * 2, true);
          ctx.fill('evenodd');
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(STAGE / 2, STAGE / 2, STAGE / 2 - 2, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        };
        const zoomRow = el('div', 'wie-row');
        const zoom = el('input', 'wie-zoom');
        zoom.type = 'range';
        zoom.min = '100';
        zoom.max = '400';
        zoom.value = '100';
        zoom.setAttribute('aria-label', 'Aproximar');
        const turn = button('Girar', 'btn wie-turn');
        const reset = button('Redefinir', 'btn');
        zoomRow.append(el('span', 'wie-zoom-icon wie-zoom-out', '−'), zoom, el('span', 'wie-zoom-icon', '+'), turn, reset);
        const setZoom = (value, anchor = null) => {
          const next = clamp(value, 1, 4);
          if (anchor) { // aproxima em volta do ponto do mouse
            const f = next / state.zoom;
            state.x = anchor.x - (anchor.x - state.x) * f;
            state.y = anchor.y - (anchor.y - state.y) * f;
          }
          state.zoom = next;
          zoom.value = String(Math.round(next * 100));
          fit();
          render();
        };
        zoom.addEventListener('input', () => setZoom(Number(zoom.value) / 100));
        turn.addEventListener('click', () => { state.turn = (state.turn + 1) % 4; fit(); render(); });
        reset.addEventListener('click', () => { Object.assign(state, { zoom: 1, x: 0, y: 0, turn: 0 }); zoom.value = '100'; render(); });
        let drag = null;
        stage.c.addEventListener('pointerdown', (e) => {
          stage.c.setPointerCapture(e.pointerId);
          drag = { x: e.clientX - state.x, y: e.clientY - state.y };
          stage.c.classList.add('dragging');
        });
        stage.c.addEventListener('pointermove', (e) => {
          if (!drag) return;
          state.x = e.clientX - drag.x;
          state.y = e.clientY - drag.y;
          fit();
          render();
        });
        const end = () => { drag = null; stage.c.classList.remove('dragging'); };
        stage.c.addEventListener('pointerup', end);
        stage.c.addEventListener('pointercancel', end);
        stage.c.addEventListener('wheel', (e) => {
          e.preventDefault();
          const r = stage.c.getBoundingClientRect();
          setZoom(state.zoom * Math.exp(-e.deltaY * 0.0015), { x: e.clientX - r.left - STAGE / 2, y: e.clientY - r.top - STAGE / 2 });
        }, { passive: false });
        stage.c.addEventListener('keydown', (e) => {
          const step = e.shiftKey ? 20 : 4;
          const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
          if (moves[e.key]) { state.x += moves[e.key][0]; state.y += moves[e.key][1]; fit(); render(); }
          else if (e.key === '+' || e.key === '=') setZoom(state.zoom * 1.1);
          else if (e.key === '-') setZoom(state.zoom / 1.1);
          else return;
          e.preventDefault();
        });
        body.append(stage.c, zoomRow);
        render();
        return {
          focus: stage.c,
          async apply() {
            const out = document.createElement('canvas');
            out.width = size;
            out.height = size;
            draw(out.getContext('2d'), size);
            const blob = await new Promise((r) => out.toBlob(r, 'image/webp', 0.92))
              || await new Promise((r) => out.toBlob(r, 'image/png'));
            if (!blob) throw new Error('Não foi possível preparar a foto.');
            return blob;
          },
        };
      });
    } finally {
      if (bitmap.close) bitmap.close();
    }
  }

  // ---------- o ponto do clique ----------

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Não foi possível abrir a imagem.'));
      img.src = src;
    });
  }

  async function pickPoint({ src, hx = 0, hy = 0, size = 32, title = 'Ponto do clique' }) {
    const img = await loadImage(src);
    const w = img.naturalWidth || 1;
    const h = img.naturalHeight || 1;
    const zoom = Math.max(1, Math.floor(Math.min(STAGE / w, STAGE / h)));
    const sw = w * zoom;
    const sh = h * zoom;
    const point = { hx: clamp(Math.round(hx), 0, 100), hy: clamp(Math.round(hy), 0, 100) };
    // No tamanho real (o lado maior no tamanho da setinha), como aparece na sala.
    const realK = size / Math.max(w, h);
    return modal(title, (body) => {
      const wrap = el('div', 'wie-point');
      const stage = el('div', 'wie-point-stage');
      stage.style.width = `${sw}px`;
      stage.style.height = `${sh}px`;
      stage.tabIndex = 0;
      stage.setAttribute('role', 'application');
      stage.setAttribute('aria-label', 'Clique onde fica o clique da setinha');
      const big = canvas(Math.max(sw, sh));
      big.c.style.width = `${sw}px`;
      big.c.style.height = `${sh}px`;
      big.c.width = Math.round(sw * big.dpr);
      big.c.height = Math.round(sh * big.dpr);
      const bctx = big.c.getContext('2d');
      bctx.setTransform(big.dpr, 0, 0, big.dpr, 0, 0);
      bctx.imageSmoothingEnabled = false;
      bctx.drawImage(img, 0, 0, sw, sh);
      if (zoom >= 6) { // a grade dos pixels, quando dá para ver cada um
        bctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        bctx.lineWidth = 1;
        bctx.beginPath();
        for (let x = zoom; x < sw; x += zoom) { bctx.moveTo(x + 0.5, 0); bctx.lineTo(x + 0.5, sh); }
        for (let y = zoom; y < sh; y += zoom) { bctx.moveTo(0, y + 0.5); bctx.lineTo(sw, y + 0.5); }
        bctx.stroke();
      }
      const mark = el('span', 'wie-mark');
      stage.append(big.c, mark);

      const side = el('div', 'wie-point-side');
      const real = el('div', 'wie-real');
      const realImg = el('img');
      realImg.alt = '';
      realImg.src = src;
      realImg.style.width = `${w * realK}px`;
      realImg.style.height = `${h * realK}px`;
      const target = el('span', 'wie-target');
      real.append(realImg, target);
      const coords = el('p', 'wie-coords');
      coords.setAttribute('role', 'status');
      const presets = el('div', 'wie-presets');
      const corner = button('Canto');
      const center = button('Centro');
      presets.append(corner, center);
      side.append(el('p', 'wie-label', 'Tamanho real'), real, coords, presets);
      wrap.append(stage, side);
      body.append(wrap);

      const render = () => {
        mark.style.left = `${(point.hx / 100) * sw}px`;
        mark.style.top = `${(point.hy / 100) * sh}px`;
        // A setinha posta com a ponta em cima do alvo.
        realImg.style.left = `calc(50% - ${(point.hx / 100) * w * realK}px)`;
        realImg.style.top = `calc(50% - ${(point.hy / 100) * h * realK}px)`;
        coords.textContent = `x ${Math.round((point.hx / 100) * w)} · y ${Math.round((point.hy / 100) * h)} px`;
      };
      const setFromEvent = (e) => {
        const r = stage.getBoundingClientRect();
        // No pixel clicado (o meio dele), em % inteiro da imagem.
        const px = Math.floor(clamp((e.clientX - r.left) / zoom, 0, w - 0.001)) + 0.5;
        const py = Math.floor(clamp((e.clientY - r.top) / zoom, 0, h - 0.001)) + 0.5;
        point.hx = clamp(Math.round((px / w) * 100), 0, 100);
        point.hy = clamp(Math.round((py / h) * 100), 0, 100);
        render();
      };
      let dragging = false;
      stage.addEventListener('pointerdown', (e) => { dragging = true; stage.setPointerCapture(e.pointerId); setFromEvent(e); stage.focus(); });
      stage.addEventListener('pointermove', (e) => { if (dragging) setFromEvent(e); });
      stage.addEventListener('pointerup', () => { dragging = false; });
      stage.addEventListener('pointercancel', () => { dragging = false; });
      stage.addEventListener('keydown', (e) => {
        const step = e.shiftKey ? 5 : 1;
        const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
        if (!moves[e.key]) return;
        e.preventDefault();
        point.hx = clamp(point.hx + moves[e.key][0], 0, 100);
        point.hy = clamp(point.hy + moves[e.key][1], 0, 100);
        render();
      });
      corner.addEventListener('click', () => { point.hx = 0; point.hy = 0; render(); stage.focus(); });
      center.addEventListener('click', () => { point.hx = 50; point.hy = 50; render(); stage.focus(); });
      render();
      return { focus: stage, apply: async () => ({ ...point }) };
    });
  }

  window.WssImageEditor = Object.freeze({ cropPhoto, pickPoint });
})();

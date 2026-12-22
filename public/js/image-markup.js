// Marcar uma imagem antes de mandar no chat: seta, caixa, círculo, texto e caneta em cores
// fortes, e recortar. Desfazer (Ctrl+Z) e refazer (Ctrl+Y). Sai em PNG.
//   WssImageMarkup.open(blob, { doc }) -> Promise<Blob | null>  (null: cancelou ou não mudou nada)
// As marcas ficam na medida da imagem (não da tela): o traço e o texto saem do mesmo tamanho
// em qualquer janela.
(() => {
  const ICON = {
    arrow: '<path d="M5 19 19 5M10 5h9v9"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
    text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  const TOOLS = [['arrow', __('Seta'), 'A'], ['rect', __('Caixa'), 'R'], ['ellipse', __('Círculo'), 'O'], ['text', __('Texto'), 'T'], ['pen', __('Caneta'), 'P'], ['crop', __('Recortar'), 'C']];
  const COLORS = [['#ff3b30', __('Vermelho')], ['#ffcc00', __('Amarelo')], ['#34c759', __('Verde')], ['#0a84ff', __('Azul')], ['#ffffff', __('Branco')], ['#111111', __('Preto')]];
  const KEY_TOOL = Object.fromEntries(TOOLS.map(([id, , key]) => [key.toLowerCase(), id]));
  const norm = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });

  // Desenha uma marca (em pixels da imagem).
  function paint(ctx, s) {
    ctx.save();
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = s.w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // Uma sombra leve: a marca aparece em cima de qualquer fundo.
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = s.w * 1.2;
    if (s.type === 'arrow') {
      const ang = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
      const head = Math.max(10, s.w * 4.2);
      const bx = s.x2 - Math.cos(ang) * head * 0.8, by = s.y2 - Math.sin(ang) * head * 0.8;
      ctx.beginPath(); ctx.moveTo(s.x1, s.y1); ctx.lineTo(bx, by); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s.x2, s.y2);
      ctx.lineTo(s.x2 - head * Math.cos(ang - 0.45), s.y2 - head * Math.sin(ang - 0.45));
      ctx.lineTo(s.x2 - head * Math.cos(ang + 0.45), s.y2 - head * Math.sin(ang + 0.45));
      ctx.closePath(); ctx.fill();
    } else if (s.type === 'rect') {
      const r = norm({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    } else if (s.type === 'ellipse') {
      const r = norm({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 });
      ctx.beginPath(); ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2); ctx.stroke();
    } else if (s.type === 'pen') {
      ctx.beginPath();
      s.pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      if (s.pts.length === 1) ctx.lineTo(s.pts[0].x + 0.1, s.pts[0].y);
      ctx.stroke();
    } else if (s.type === 'text') {
      ctx.shadowBlur = 0;
      ctx.font = `800 ${s.size}px system-ui, "Segoe UI", Roboto, Arial, sans-serif`;
      ctx.textBaseline = 'top';
      ctx.lineWidth = Math.max(2, s.size / 7);
      ctx.strokeStyle = s.color === '#111111' ? '#ffffff' : '#000000';
      s.text.split('\n').forEach((line, i) => { ctx.strokeText(line, s.x, s.y + i * s.size * 1.15); ctx.fillText(line, s.x, s.y + i * s.size * 1.15); });
    }
    ctx.restore();
  }

  function open(blob, { doc = document } = {}) {
    const win = doc.defaultView || window;
    return new Promise((resolve) => { start().catch(() => resolve(null)); async function start() {
      const bitmap = await win.createImageBitmap(blob);
      const W = bitmap.width, H = bitmap.height;
      const unit = Math.max(3, Math.round(Math.min(W, H) / 200));
      const textSize = Math.max(16, Math.round(Math.min(W, H) / 16));
      const dialog = doc.createElement('dialog');
      dialog.className = 'mk motion-dialog';
      dialog.setAttribute('aria-label', __('Marcar a imagem'));
      dialog.innerHTML = `
        <div class="mk-bar">
          <div class="mk-group" role="toolbar" aria-label="${__('Ferramentas')}">${TOOLS.map(([id, label, key]) => `<button type="button" class="icon-btn mk-tool" data-tool="${id}" aria-pressed="false" aria-label="${label}" data-tip="${label}" data-tip-sub="${key}">${svg(id)}</button>`).join('')}</div>
          <div class="mk-group" role="radiogroup" aria-label="${__('Cor')}">${COLORS.map(([c, name]) => `<button type="button" class="mk-color" role="radio" aria-checked="false" data-color="${c}" style="--c:${c}" aria-label="${name}" data-tip="${name}"></button>`).join('')}</div>
          <div class="mk-group"><button type="button" class="icon-btn mk-undo" aria-label="${__('Desfazer')}" data-tip="${__('Desfazer')}" data-tip-sub="Ctrl+Z">${svg('undo')}</button><button type="button" class="icon-btn mk-redo" aria-label="${__('Refazer')}" data-tip="${__('Refazer')}" data-tip-sub="Ctrl+Y">${svg('redo')}</button></div>
          <div class="mk-end"><button type="button" class="btn mk-cancel">${__('Cancelar')}</button><button type="button" class="btn btn-primary mk-done">${__('Pronto')}</button></div>
        </div>
        <div class="mk-stage"><canvas class="mk-canvas"></canvas><textarea class="mk-text" rows="1" hidden aria-label="${__('Texto')}"></textarea></div>`;
      doc.body.append(dialog);
      const q = (sel) => dialog.querySelector(sel);
      const canvas = q('.mk-canvas');
      const ctx = canvas.getContext('2d');
      const stage = q('.mk-stage');
      const input = q('.mk-text');
      let tool = 'arrow';
      let color = COLORS[0][0];
      let shapes = [];
      let crop = null; // { x, y, w, h } na imagem
      const undo = [];
      const redo = [];
      let draft = null;
      let scale = 1;
      const snapshot = () => ({ shapes: shapes.slice(), crop: crop && { ...crop } });
      const commit = (change) => { undo.push(snapshot()); redo.length = 0; change(); paintAll(); paintButtons(); };

      // ---------- a tela ----------
      function layout() {
        const r = stage.getBoundingClientRect();
        scale = Math.min((r.width - 24) / W, (r.height - 24) / H, 2);
        const dpr = win.devicePixelRatio || 1;
        canvas.style.width = `${Math.round(W * scale)}px`;
        canvas.style.height = `${Math.round(H * scale)}px`;
        canvas.width = Math.round(W * scale * dpr);
        canvas.height = Math.round(H * scale * dpr);
        paintAll();
      }
      function paintAll() {
        const dpr = win.devicePixelRatio || 1;
        ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(bitmap, 0, 0);
        for (const s of shapes) paint(ctx, s);
        if (draft && draft.type !== 'crop') paint(ctx, draft);
        // O recorte: o que fica de fora, escuro.
        const c = draft?.type === 'crop' ? norm({ x: draft.x1, y: draft.y1 }, { x: draft.x2, y: draft.y2 }) : crop;
        if (c) {
          ctx.save();
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(c.x, c.y, c.w, c.h); ctx.fill('evenodd');
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 / scale; ctx.setLineDash([8 / scale, 6 / scale]);
          ctx.strokeRect(c.x, c.y, c.w, c.h);
          ctx.restore();
        }
      }
      function paintButtons() {
        for (const b of dialog.querySelectorAll('.mk-tool')) b.setAttribute('aria-pressed', String(b.dataset.tool === tool));
        for (const b of dialog.querySelectorAll('.mk-color')) b.setAttribute('aria-checked', String(b.dataset.color === color));
        q('.mk-undo').disabled = !undo.length;
        q('.mk-redo').disabled = !redo.length;
        canvas.dataset.tool = tool;
      }

      // ---------- desenhar ----------
      const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }; };
      canvas.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        if (!input.hidden) { placeText(); return; }
        const p = at(e);
        // O clique não pode levar o foco para fora do campo que abre aqui.
        if (tool === 'text') { e.preventDefault(); openText(p); return; }
        canvas.setPointerCapture(e.pointerId);
        draft = tool === 'pen' ? { type: 'pen', color, w: unit, pts: [p] } : { type: tool, color, w: unit, x1: p.x, y1: p.y, x2: p.x, y2: p.y };
        paintAll();
      });
      canvas.addEventListener('pointermove', (e) => {
        if (!draft) return;
        const p = at(e);
        if (draft.type === 'pen') draft.pts.push(p); else { draft.x2 = Math.max(0, Math.min(W, p.x)); draft.y2 = Math.max(0, Math.min(H, p.y)); }
        paintAll();
      });
      const finish = () => {
        const d = draft;
        draft = null;
        if (!d) return;
        const size = d.type === 'pen' ? d.pts.length : Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
        if (d.type === 'crop') {
          const r = norm({ x: d.x1, y: d.y1 }, { x: d.x2, y: d.y2 });
          if (r.w >= 8 && r.h >= 8) commit(() => { crop = r; }); else paintAll();
        } else if (size >= (d.type === 'pen' ? 1 : 4)) commit(() => shapes.push(d));
        else paintAll();
      };
      canvas.addEventListener('pointerup', finish);
      canvas.addEventListener('pointercancel', () => { draft = null; paintAll(); });

      // Texto: um campo no lugar do clique; Enter coloca, Shift+Enter quebra a linha, Esc desiste.
      let textAt = null;
      function openText(p) {
        textAt = p;
        input.hidden = false;
        input.value = '';
        const r = canvas.getBoundingClientRect(), sr = stage.getBoundingClientRect();
        input.style.left = `${r.left - sr.left + p.x * scale}px`;
        input.style.top = `${r.top - sr.top + p.y * scale}px`;
        input.style.fontSize = `${Math.max(12, textSize * scale)}px`;
        input.style.color = color;
        input.focus();
        setTimeout(() => { if (!input.hidden) input.focus(); });
      }
      function placeText() {
        const text = input.value.replace(/\s+$/, '');
        input.hidden = true;
        // O foco sai do campo na hora: Ctrl+Z e as teclas das ferramentas voltam a valer.
        if (doc.activeElement === input) q(`.mk-tool[data-tool="${tool}"]`)?.focus({ preventScroll: true });
        if (text && textAt) commit(() => shapes.push({ type: 'text', color, x: textAt.x, y: textAt.y, size: textSize, text }));
        textAt = null;
      }
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); placeText(); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); input.hidden = true; textAt = null; q(`.mk-tool[data-tool="${tool}"]`)?.focus({ preventScroll: true }); }
        e.stopPropagation();
      });
      input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = `${input.scrollHeight}px`; });
      input.addEventListener('blur', () => { if (!input.hidden) placeText(); });

      // ---------- botões e teclas ----------
      const setTool = (t) => { if (!input.hidden) placeText(); tool = t; paintButtons(); };
      for (const b of dialog.querySelectorAll('.mk-tool')) b.addEventListener('click', () => setTool(b.dataset.tool));
      for (const b of dialog.querySelectorAll('.mk-color')) b.addEventListener('click', () => { color = b.dataset.color; input.style.color = color; paintButtons(); });
      const doUndo = () => { if (!undo.length) return; redo.push(snapshot()); ({ shapes, crop } = undo.pop()); paintAll(); paintButtons(); };
      const doRedo = () => { if (!redo.length) return; undo.push(snapshot()); ({ shapes, crop } = redo.pop()); paintAll(); paintButtons(); };
      q('.mk-undo').addEventListener('click', doUndo);
      q('.mk-redo').addEventListener('click', doRedo);
      const end = (value) => {
        win.removeEventListener('resize', layout);
        dialog.close();
        // A janela fecha animando (motion.css) e depois sai do documento.
        if (win.WssMotion && !win.WssMotion.reduced()) setTimeout(() => dialog.remove(), 200); else dialog.remove();
        bitmap.close?.();
        resolve(value);
      };
      q('.mk-cancel').addEventListener('click', () => end(null));
      dialog.addEventListener('cancel', (e) => { e.preventDefault(); if (input.hidden) end(null); });
      q('.mk-done').addEventListener('click', () => {
        if (!input.hidden) placeText();
        if (!undo.length) { end(null); return; }
        const r = crop || { x: 0, y: 0, w: W, h: H };
        const out = doc.createElement('canvas');
        out.width = Math.max(1, Math.round(r.w));
        out.height = Math.max(1, Math.round(r.h));
        const o = out.getContext('2d');
        o.translate(-r.x, -r.y);
        o.drawImage(bitmap, 0, 0);
        for (const s of shapes) paint(o, s);
        out.toBlob((png) => end(png), 'image/png');
      });
      dialog.addEventListener('keydown', (e) => {
        if (e.target === input) return;
        const ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) { e.preventDefault(); doUndo(); }
        else if (ctrl && (e.key === 'y' || e.key === 'Y' || ((e.key === 'z' || e.key === 'Z') && e.shiftKey))) { e.preventDefault(); doRedo(); }
        else if (!ctrl && !e.altKey && KEY_TOOL[e.key.toLowerCase()]) { e.preventDefault(); setTool(KEY_TOOL[e.key.toLowerCase()]); }
      });
      win.addEventListener('resize', layout);
      dialog.showModal();
      paintButtons();
      layout();
      q(`.mk-tool[data-tool="${tool}"]`).focus();
    } });
  }

  window.WssImageMarkup = Object.freeze({ open });
})();

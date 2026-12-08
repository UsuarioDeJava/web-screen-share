// Player dos clipes da Galeria: controles próprios por cima do vídeo, barra com a prévia do
// quadro, quadro a quadro (, e .), velocidade, volume, repetir, tela cheia e salvar o quadro.
// Atalhos como os do YouTube, com o player em foco:
//   Espaço/K tocar e pausar · ←/→ 5 s · J/L 10 s · , e . um quadro · < e > velocidade
//   Home/End começo e fim · 0 a 9 pula para 0% a 90% · M som · ↑/↓ volume · F tela cheia
//   A e B marcam o começo e o fim de um trecho (Delete tira): tocando, para no B (com Repetir,
//   volta para o A)
//   WssClipPlayer.create({ src, start, range: { a, b }, autoplay, onError, onRange(range),
//     onSaveFrame({ blob, width, height, time }) })
//     -> { el, video, focus(), handleKey(event), thumb(), range(), setRange(a, b), destroy() }
//   start: o segundo em que começa (o cartão do chat com o momento). thumb(): o quadro na tela
//   em JPEG, até 480 px (a miniatura do cartão).
(() => {
  const ICON = {
    play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
    replay: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    frameBack: '<path d="M18 6v12l-8-6z" fill="currentColor" stroke="none"/><path d="M7 6v12"/>',
    frameNext: '<path d="M6 6v12l8-6z" fill="currentColor" stroke="none"/><path d="M17 6v12"/>',
    back: '<path d="M11 17l-5-5 5-5M18 17l-5-5 5-5"/>',
    forward: '<path d="M13 17l5-5-5-5M6 17l5-5-5-5"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    volumeLow: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>',
    mute: '<path d="M11 5 6 9H2v6h4l5 4z"/><path d="m22 9-6 6M16 9l6 6"/>',
    loop: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    markA: '<path d="M9 4H6v16h3"/><path d="M14 12h6M17 9l3 3-3 3"/>',
    markB: '<path d="M15 4h3v16h-3"/><path d="M10 12H4M7 9l-3 3 3 3"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    full: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    exitFull: '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
  const PREFS = 'wss-clip-player';
  const pad = (n) => String(n).padStart(2, '0');
  // 75.4 -> "1:15"; com fine, "1:15,40" (centésimos, para o quadro a quadro).
  function clock(s, fine = false) {
    if (!Number.isFinite(s)) return '0:00';
    const t = Math.max(0, s);
    const whole = Math.floor(t);
    const base = whole >= 3600 ? `${Math.floor(whole / 3600)}:${pad(Math.floor(whole / 60) % 60)}:${pad(whole % 60)}` : `${Math.floor(whole / 60)}:${pad(whole % 60)}`;
    return fine ? `${base},${pad(Math.floor((t - whole) * 100))}` : base;
  }
  const speedLabel = (r) => `${String(r).replace('.', ',')}x`;
  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS) || '{}');
      return { volume: Number.isFinite(p.volume) ? Math.min(1, Math.max(0, p.volume)) : 1, muted: p.muted === true, loop: p.loop === true };
    } catch { return { volume: 1, muted: false, loop: false }; }
  }
  function savePrefs(p) { try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* sem armazenamento */ } }

  function create({ src, start = 0, range: initialRange = null, autoplay = true, onError, onRange, onSaveFrame } = {}) {
    const prefs = loadPrefs();
    const root = el('div', 'vp is-paused');
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', 'Player');
    const video = el('video', 'vp-video');
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.volume = prefs.volume;
    video.muted = prefs.muted;
    video.loop = prefs.loop;
    video.src = src;

    const feedback = el('div', 'vp-feedback');
    feedback.setAttribute('aria-hidden', 'true');
    const spinner = el('div', 'vp-spinner');
    spinner.setAttribute('aria-hidden', 'true');
    const big = el('button', 'vp-big');
    big.type = 'button';
    big.setAttribute('aria-label', 'Reproduzir');
    big.innerHTML = svg('play');

    // ---------- a barra de posição ----------
    const seek = el('div', 'vp-seek');
    seek.setAttribute('role', 'slider');
    seek.setAttribute('aria-label', 'Posição');
    seek.setAttribute('aria-valuemin', '0');
    seek.tabIndex = -1;
    const track = el('div', 'vp-track');
    const buffered = el('div', 'vp-buffered');
    const played = el('div', 'vp-played');
    const hoverFill = el('div', 'vp-hover');
    const knob = el('div', 'vp-knob');
    // O trecho marcado (A e B): a faixa na barra, com uma alça em cada ponta.
    const rangeBar = el('div', 'vp-range');
    rangeBar.hidden = true;
    const handleA = el('div', 'vp-range-handle is-a');
    const handleB = el('div', 'vp-range-handle is-b');
    rangeBar.append(handleA, handleB);
    track.append(buffered, hoverFill, played, rangeBar, knob);
    const preview = el('div', 'vp-preview');
    preview.hidden = true;
    const previewCanvas = el('canvas', 'vp-preview-frame');
    const previewTime = el('span', 'vp-preview-time');
    preview.append(previewCanvas, previewTime);
    seek.append(track, preview);

    // ---------- os botões ----------
    function button(name, label, key, onClick, cls = '') {
      const b = el('button', `icon-btn vp-btn ${cls}`.trim());
      b.type = 'button';
      b.innerHTML = svg(name);
      b.setAttribute('aria-label', label);
      b.dataset.tip = label;
      if (key) b.dataset.tipSub = key;
      b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); root.focus({ preventScroll: true }); });
      return b;
    }
    const setIcon = (b, name, label) => { b.innerHTML = svg(name); b.setAttribute('aria-label', label); b.dataset.tip = label; };
    const playBtn = button('play', 'Reproduzir', 'K', () => toggle(), 'vp-play');
    const frameBackBtn = button('frameBack', 'Quadro anterior', ',', () => stepFrame(-1), 'vp-frame');
    const frameNextBtn = button('frameNext', 'Próximo quadro', '.', () => stepFrame(1), 'vp-frame');
    const muteBtn = button('volume', 'Silenciar', 'M', () => setMuted(!video.muted));
    const volume = el('input', 'vp-volume');
    volume.type = 'range';
    volume.min = '0';
    volume.max = '1';
    volume.step = '0.05';
    volume.setAttribute('aria-label', 'Volume');
    volume.addEventListener('input', () => { video.volume = Number(volume.value); if (video.muted && video.volume > 0) video.muted = false; });
    volume.addEventListener('keydown', (e) => e.stopPropagation());
    const volumeBox = el('div', 'vp-volume-box');
    volumeBox.append(muteBtn, volume);
    const time = el('span', 'vp-time');
    const speedBtn = el('button', 'vp-speed', '1x');
    speedBtn.type = 'button';
    speedBtn.setAttribute('aria-label', 'Velocidade');
    speedBtn.setAttribute('aria-haspopup', 'menu');
    speedBtn.setAttribute('aria-expanded', 'false');
    const speedMenu = el('div', 'vp-speed-menu');
    speedMenu.setAttribute('role', 'menu');
    speedMenu.hidden = true;
    for (const r of SPEEDS) {
      const item = el('button', 'vp-speed-item', r === 1 ? 'Normal' : speedLabel(r));
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.dataset.rate = String(r);
      item.addEventListener('click', (e) => { e.stopPropagation(); setRate(r); closeSpeed(); root.focus({ preventScroll: true }); });
      speedMenu.append(item);
    }
    speedBtn.addEventListener('click', (e) => { e.stopPropagation(); speedMenu.hidden ? openSpeed() : closeSpeed(); });
    const speedBox = el('div', 'vp-speed-box');
    speedBox.append(speedBtn, speedMenu);
    const loopBtn = button('loop', 'Repetir', null, () => setLoop(!loopOn));
    const markABtn = button('markA', 'Marcar o começo do trecho', 'A', () => markA(), 'vp-mark');
    const markBBtn = button('markB', 'Marcar o fim do trecho', 'B', () => markB(), 'vp-mark');
    const rangeChip = el('div', 'vp-range-chip');
    rangeChip.hidden = true;
    const rangeLabel = el('button', 'vp-range-label');
    rangeLabel.type = 'button';
    rangeLabel.setAttribute('aria-label', 'Ir para o começo do trecho');
    rangeLabel.addEventListener('click', (e) => { e.stopPropagation(); if (rangeA != null) seekTo(rangeA); root.focus({ preventScroll: true }); });
    const rangeClear = el('button', 'vp-range-clear');
    rangeClear.type = 'button';
    rangeClear.innerHTML = svg('close');
    rangeClear.setAttribute('aria-label', 'Tirar o trecho');
    rangeClear.dataset.tip = 'Tirar o trecho';
    rangeClear.dataset.tipSub = 'Delete';
    rangeClear.addEventListener('click', (e) => { e.stopPropagation(); setRange(null, null); root.focus({ preventScroll: true }); });
    rangeChip.append(rangeLabel, rangeClear);
    const saveBtn = onSaveFrame ? button('camera', 'Salvar quadro', null, () => saveFrame()) : null;
    const fullBtn = button('full', 'Tela cheia', 'F', () => toggleFull());

    const row = el('div', 'vp-row');
    const left = el('div', 'vp-left');
    left.append(playBtn, frameBackBtn, frameNextBtn, volumeBox, time, rangeChip);
    const right = el('div', 'vp-right');
    right.append(markABtn, markBBtn, speedBox, loopBtn, ...(saveBtn ? [saveBtn] : []), fullBtn);
    row.append(left, right);
    const bar = el('div', 'vp-bar');
    bar.append(seek, row);
    bar.addEventListener('click', (e) => e.stopPropagation());
    bar.addEventListener('dblclick', (e) => e.stopPropagation());
    root.append(video, spinner, big, feedback, bar);

    // ---------- estado ----------
    let destroyed = false;
    let loopOn = prefs.loop;
    let rangeA = null; // o começo e o fim do trecho marcado (s), ou null
    let rangeB = null;
    let fine = false; // depois do quadro a quadro: o tempo com centésimos até tocar de novo
    let frameDur = 1 / 30;
    let minStep = 1 / 60; // o menor intervalo entre quadros (o passo para a frente)
    let presented = null; // o tempo do quadro na tela (requestVideoFrameCallback)
    const deltas = [];
    let lastMedia = null;
    let scrubbing = false;
    let wasPlaying = false;

    // O quadro na tela e a duração de um quadro (a mediana entre quadros seguidos tocando).
    const rvfc = typeof video.requestVideoFrameCallback === 'function';
    function onFrame(_now, meta) {
      if (destroyed) return;
      presented = meta.mediaTime;
      for (const done of frameWaiters.splice(0)) done();
      if (!video.paused && lastMedia != null) {
        const d = meta.mediaTime - lastMedia;
        if (d > 1 / 250 && d < 1 / 8) {
          deltas.push(d);
          if (deltas.length > 40) deltas.shift();
          if (deltas.length >= 6) {
            const sorted = [...deltas].sort((a, b) => a - b);
            frameDur = sorted[sorted.length >> 1];
            minStep = Math.max(1 / 240, sorted[Math.floor(sorted.length / 5)] * 0.95);
          }
        }
      }
      lastMedia = video.paused ? null : meta.mediaTime;
      if (fine) paintTime();
      keepInRange(meta.mediaTime);
      video.requestVideoFrameCallback(onFrame);
    }
    if (rvfc) video.requestVideoFrameCallback(onFrame);

    function paintTime() {
      const now = fine && presented != null ? presented : video.currentTime;
      time.textContent = `${clock(now, fine)} / ${clock(video.duration)}`;
    }
    function paintProgress() {
      const d = video.duration;
      const t = scrubbing ? scrubTo : video.currentTime;
      const pct = Number.isFinite(d) && d > 0 ? Math.min(100, (t / d) * 100) : 0;
      played.style.width = `${pct}%`;
      knob.style.left = `${pct}%`;
      seek.setAttribute('aria-valuemax', String(Math.round(Number.isFinite(d) ? d : 0)));
      seek.setAttribute('aria-valuenow', String(Math.round(t)));
      seek.setAttribute('aria-valuetext', `${clock(t)} de ${clock(d)}`);
      paintTime();
    }
    function paintBuffered() {
      const d = video.duration;
      if (!Number.isFinite(d) || d <= 0) return;
      const spans = [];
      for (let i = 0; i < video.buffered.length; i += 1) {
        const span = el('span');
        span.style.left = `${(video.buffered.start(i) / d) * 100}%`;
        span.style.width = `${((video.buffered.end(i) - video.buffered.start(i)) / d) * 100}%`;
        spans.push(span);
      }
      buffered.replaceChildren(...spans);
    }
    function paintPlay() {
      const ended = video.ended && !video.loop;
      root.classList.toggle('is-paused', video.paused);
      const name = ended ? 'replay' : video.paused ? 'play' : 'pause';
      const label = ended ? 'Ver de novo' : video.paused ? 'Reproduzir' : 'Pausar';
      setIcon(playBtn, name, label);
      big.innerHTML = svg(ended ? 'replay' : 'play');
      big.setAttribute('aria-label', label);
    }
    function paintVolume() {
      const v = video.muted ? 0 : video.volume;
      volume.value = String(v);
      volume.style.setProperty('--fill', `${v * 100}%`);
      setIcon(muteBtn, v === 0 ? 'mute' : v < 0.5 ? 'volumeLow' : 'volume', video.muted || v === 0 ? 'Ativar som' : 'Silenciar');
      prefs.volume = video.volume; prefs.muted = video.muted;
      savePrefs(prefs);
    }
    function paintRate() {
      speedBtn.textContent = speedLabel(video.playbackRate);
      speedBtn.classList.toggle('is-changed', video.playbackRate !== 1);
      for (const item of speedMenu.children) item.setAttribute('aria-checked', String(Number(item.dataset.rate) === video.playbackRate));
    }
    function paintLoop() {
      loopBtn.classList.toggle('is-on', loopOn);
      loopBtn.setAttribute('aria-pressed', String(loopOn));
      prefs.loop = loopOn;
      savePrefs(prefs);
    }

    // ---------- o que aparece no meio (tocar, pausar, pular...) ----------
    let feedbackTimer = 0;
    function flash(iconName, text = '') {
      feedback.replaceChildren();
      if (iconName) { const i = el('span', 'vp-feedback-icon'); i.innerHTML = svg(iconName); feedback.append(i); }
      if (text) feedback.append(el('span', 'vp-feedback-text', text));
      feedback.classList.remove('is-on');
      void feedback.offsetWidth;
      feedback.classList.add('is-on');
      clearTimeout(feedbackTimer);
      feedbackTimer = setTimeout(() => feedback.classList.remove('is-on'), 650);
    }

    // ---------- ações ----------
    function play() {
      fine = false;
      if (rangeA != null && rangeB != null && (video.currentTime >= rangeB - 0.05 || video.currentTime < rangeA - 0.05)) video.currentTime = rangeA;
      else if (video.ended) video.currentTime = 0;
      const p = video.play();
      if (p && p.catch) p.catch(() => paintPlay());
    }
    function toggle() {
      if (video.paused || video.ended) { play(); flash('play'); } else { video.pause(); flash('pause'); }
    }
    function seekBy(s) {
      const d = video.duration;
      if (!Number.isFinite(d)) return;
      video.currentTime = Math.min(d, Math.max(0, video.currentTime + s));
      flash(s < 0 ? 'back' : 'forward', `${s < 0 ? '−' : '+'}${Math.abs(s)} s`);
      showControls();
    }
    function seekTo(t) {
      const d = video.duration;
      if (!Number.isFinite(d)) return;
      video.currentTime = Math.min(d, Math.max(0, t));
      showControls();
    }
    // Um quadro para trás ou para a frente (pausa antes), exato mesmo com quadros de duração
    // diferente: para trás, 1 ms antes do começo do quadro na tela; para a frente, passos do
    // menor intervalo entre quadros até o quadro mudar (nunca pula um). Apertando seguido, os
    // passos fazem fila: cada um parte do quadro que de fato apareceu (vindo de outro PC, o
    // quadro pode demorar um pouco).
    let stepQueue = 0;
    let stepping = false;
    const frameWaiters = [];
    function nextFrame(ms) {
      return new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        frameWaiters.push(finish);
        setTimeout(finish, ms);
        video.addEventListener('seeked', () => setTimeout(finish, rvfc ? 250 : 0), { once: true });
      });
    }
    async function runSteps() {
      if (stepping) return;
      stepping = true;
      while (stepQueue && !destroyed) {
        const dir = Math.sign(stepQueue);
        stepQueue -= dir;
        const d = video.duration;
        const exact = rvfc && presented != null && Math.abs(presented - video.currentTime) < 0.5;
        const base = exact ? presented : video.currentTime;
        if (!exact) {
          video.currentTime = Math.min(Math.max(0, d - frameDur / 2), Math.max(0, base + dir * frameDur + frameDur * 0.25));
          await nextFrame(3000);
        } else if (dir < 0) {
          if (base <= 0.0005) continue;
          video.currentTime = Math.max(0, base - 0.001);
          await nextFrame(3000);
        } else {
          for (let k = 1; k <= 8 && presented === base; k += 1) {
            const target = base + minStep * k + 0.001;
            if (target >= d) break;
            video.currentTime = target;
            await nextFrame(3000);
          }
        }
        if (presented != null) root.dataset.frame = presented.toFixed(4);
        paintTime();
      }
      stepping = false;
    }
    function stepFrame(n) {
      const d = video.duration;
      if (!Number.isFinite(d)) return;
      if (!video.paused) video.pause();
      fine = true;
      stepQueue += n;
      flash(n < 0 ? 'frameBack' : 'frameNext');
      showControls();
      paintTime();
      runSteps();
    }
    function setRate(r) {
      video.playbackRate = r;
      paintRate();
      flash(null, r === 1 ? 'Normal' : speedLabel(r));
    }
    function stepRate(dir) {
      const at = SPEEDS.indexOf(video.playbackRate);
      const next = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (at < 0 ? SPEEDS.indexOf(1) : at) + dir))];
      setRate(next);
    }
    function setMuted(m) {
      video.muted = m;
      if (!m && video.volume === 0) video.volume = 0.5;
      flash(m ? 'mute' : 'volume');
    }
    function stepVolume(dir) {
      video.muted = false;
      video.volume = Math.min(1, Math.max(0, Math.round((video.volume + dir * 0.1) * 100) / 100));
      flash(video.volume === 0 ? 'mute' : 'volume', `${Math.round(video.volume * 100)}%`);
      showControls();
    }
    function setLoop(on) {
      loopOn = on;
      video.loop = on && rangeB == null; // com trecho, o player mesmo volta para o A
      paintLoop();
      flash('loop', on ? 'Repetir' : 'Sem repetir');
    }

    // ---------- o trecho (A e B) ----------
    const nowTime = () => (presented != null && Math.abs(presented - video.currentTime) < 0.5 ? presented : video.currentTime);
    function paintRange() {
      const d = video.duration;
      const on = rangeA != null && rangeB != null && Number.isFinite(d) && d > 0;
      rangeBar.hidden = !on && rangeA == null;
      root.classList.toggle('has-range', on);
      if (rangeA != null && Number.isFinite(d) && d > 0) {
        const a = (rangeA / d) * 100;
        const b = ((rangeB ?? rangeA) / d) * 100;
        rangeBar.style.left = `${a}%`;
        rangeBar.style.width = `${Math.max(0, b - a)}%`;
        handleB.hidden = rangeB == null;
      }
      rangeChip.hidden = rangeA == null;
      rangeLabel.textContent = rangeB != null ? `${clock(rangeA)} – ${clock(rangeB)}` : `${clock(rangeA)} –`;
      markABtn.classList.toggle('is-on', rangeA != null);
      markBBtn.classList.toggle('is-on', rangeB != null);
      video.loop = loopOn && rangeB == null;
    }
    function setRange(a, b, { silent = false } = {}) {
      const d = video.duration;
      const clamp = (t) => (Number.isFinite(d) ? Math.min(d, Math.max(0, t)) : Math.max(0, t));
      rangeA = a == null ? null : clamp(a);
      rangeB = b == null ? null : clamp(b);
      if (rangeA != null && rangeB != null && rangeB - rangeA < 0.1) rangeB = null;
      paintRange();
      if (!silent && onRange) onRange(rangeA != null && rangeB != null ? { a: rangeA, b: rangeB } : null);
    }
    function markA() {
      const t = nowTime();
      setRange(t, rangeB != null && rangeB > t + 0.1 ? rangeB : null);
      flash('markA', `Começo ${clock(t)}`);
      showControls();
    }
    function markB() {
      const t = nowTime();
      if (rangeA != null && t <= rangeA + 0.1) { flash(null, 'O fim vem depois do começo'); return; }
      setRange(rangeA ?? 0, t);
      flash('markB', `Fim ${clock(t)}`);
      showControls();
    }
    // Tocando no trecho: no B, para (ou volta para o A, com Repetir).
    let stopped = false;
    function keepInRange(t) {
      if (rangeA == null || rangeB == null || video.paused || scrubbing) return;
      if (t >= rangeB - 0.01 && t < rangeB + 1) {
        if (loopOn) { video.currentTime = rangeA; return; }
        if (!stopped) { stopped = true; video.pause(); video.currentTime = rangeB; }
      }
    }
    video.addEventListener('timeupdate', () => { if (!rvfc) keepInRange(video.currentTime); });
    video.addEventListener('playing', () => { stopped = false; });
    // Arrastar as alças muda o começo ou o fim.
    for (const [handle, which] of [[handleA, 'a'], [handleB, 'b']]) {
      handle.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        handle.setPointerCapture(e.pointerId);
        const move = (ev) => {
          const t = timeAt(ev.clientX);
          if (which === 'a' && (rangeB == null || t < rangeB - 0.1)) setRange(t, rangeB, { silent: true });
          if (which === 'b' && t > rangeA + 0.1) setRange(rangeA, t, { silent: true });
          video.currentTime = which === 'a' ? rangeA : rangeB;
        };
        const up = () => { handle.removeEventListener('pointermove', move); setRange(rangeA, rangeB); };
        handle.addEventListener('pointermove', move);
        handle.addEventListener('pointerup', up, { once: true });
        handle.addEventListener('pointercancel', up, { once: true });
      });
    }
    // Tela cheia; sem permissão (uma janela pop-up, por exemplo), o player enche a janela.
    const fullElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    let windowFull = false;
    function toggleFull() {
      if (fullElement() === root) { document.exitFullscreen?.().catch(() => {}); return; }
      if (windowFull) { windowFull = false; paintFull(); return; }
      const asked = root.requestFullscreen?.();
      if (!asked) { windowFull = true; paintFull(); return; }
      asked.catch(() => { windowFull = true; paintFull(); });
    }
    function paintFull() {
      const on = fullElement() === root || windowFull;
      root.classList.toggle('is-full', on);
      root.classList.toggle('is-window-full', windowFull);
      setIcon(fullBtn, on ? 'exitFull' : 'full', on ? 'Sair da tela cheia' : 'Tela cheia');
    }
    document.addEventListener('fullscreenchange', paintFull);
    async function saveFrame() {
      if (!video.videoWidth || !onSaveFrame) return;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      try { canvas.getContext('2d').drawImage(video, 0, 0); } catch { flash(null, 'Não foi possível salvar o quadro.'); return; }
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return;
      saveBtn.disabled = true;
      try {
        const res = await onSaveFrame({ blob, width: canvas.width, height: canvas.height, time: presented ?? video.currentTime });
        flash('camera', res && res.message ? res.message : 'Quadro salvo');
      } catch (err) {
        flash(null, err?.message || 'Não foi possível salvar o quadro.');
      } finally { saveBtn.disabled = false; }
    }

    // ---------- velocidade ----------
    function openSpeed() {
      speedMenu.hidden = false;
      speedBtn.setAttribute('aria-expanded', 'true');
      root.classList.add('is-menu');
      speedMenu.querySelector('[aria-checked=true]')?.focus({ preventScroll: true });
    }
    function closeSpeed() {
      speedMenu.hidden = true;
      speedBtn.setAttribute('aria-expanded', 'false');
      root.classList.remove('is-menu');
    }
    // No menu, as setas andam e o Esc fecha; Enter e Espaço escolhem (o clique do botão).
    speedMenu.addEventListener('keydown', (e) => {
      const items = [...speedMenu.children];
      const at = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeSpeed(); speedBtn.focus(); }
      e.stopPropagation();
    });
    const outside = (e) => { if (!speedMenu.hidden && !speedBox.contains(e.target)) closeSpeed(); };
    document.addEventListener('pointerdown', outside, true);

    // ---------- arrastar na barra e a prévia ----------
    let scrubTo = 0;
    const timeAt = (clientX) => {
      const r = track.getBoundingClientRect();
      const d = video.duration;
      return Number.isFinite(d) ? Math.min(1, Math.max(0, (clientX - r.left) / Math.max(1, r.width))) * d : 0;
    };
    seek.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      seek.setPointerCapture(e.pointerId);
      scrubbing = true;
      wasPlaying = !video.paused;
      if (wasPlaying) video.pause();
      root.classList.add('is-scrubbing');
      scrubTo = timeAt(e.clientX);
      video.currentTime = scrubTo;
      paintProgress();
      showPreview(e.clientX);
    });
    seek.addEventListener('pointermove', (e) => {
      showPreview(e.clientX);
      if (!scrubbing) return;
      scrubTo = timeAt(e.clientX);
      if ('fastSeek' in video) video.fastSeek(scrubTo); else video.currentTime = scrubTo;
      paintProgress();
    });
    const endScrub = (e) => {
      if (!scrubbing) return;
      scrubbing = false;
      root.classList.remove('is-scrubbing');
      video.currentTime = timeAt(e.clientX);
      fine = false;
      if (wasPlaying) play();
      paintProgress();
    };
    seek.addEventListener('pointerup', endScrub);
    seek.addEventListener('pointercancel', endScrub);
    seek.addEventListener('pointerleave', () => { if (!scrubbing) { preview.hidden = true; hoverFill.style.width = '0'; } });

    // A prévia: um segundo vídeo (sem som) vai ao ponto e desenha o quadro, com o tempo embaixo.
    let previewVideo = null;
    let previewWant = null;
    let previewBusy = false;
    let previewTimer = 0;
    let previewOff = false;
    function showPreview(clientX) {
      const d = video.duration;
      if (!Number.isFinite(d) || d <= 0) return;
      const t = timeAt(clientX);
      const r = track.getBoundingClientRect();
      const x = Math.min(r.width, Math.max(0, clientX - r.left));
      hoverFill.style.width = `${(x / Math.max(1, r.width)) * 100}%`;
      preview.hidden = false;
      previewTime.textContent = clock(t);
      const half = preview.offsetWidth / 2;
      preview.style.left = `${Math.min(r.width - half, Math.max(half, x))}px`;
      if (previewOff) return;
      previewWant = t;
      clearTimeout(previewTimer);
      previewTimer = setTimeout(drawPreview, 60);
    }
    function drawPreview() {
      if (previewBusy || previewWant == null || destroyed) return;
      if (!previewVideo) {
        previewVideo = el('video');
        previewVideo.muted = true;
        previewVideo.preload = 'auto';
        previewVideo.crossOrigin = 'anonymous';
        previewVideo.src = video.currentSrc || src;
        previewVideo.addEventListener('error', () => { previewOff = true; preview.classList.add('no-frame'); });
        previewVideo.addEventListener('seeked', () => {
          previewBusy = false;
          const w = previewVideo.videoWidth, h = previewVideo.videoHeight;
          if (w && h) {
            previewCanvas.width = 160;
            previewCanvas.height = Math.round((160 * h) / w);
            try { previewCanvas.getContext('2d').drawImage(previewVideo, 0, 0, previewCanvas.width, previewCanvas.height); preview.classList.add('has-frame'); } catch { previewOff = true; }
          }
          if (previewWant != null && Math.abs(previewWant - previewVideo.currentTime) > 0.25) drawPreview();
        });
      }
      if (previewVideo.readyState < 1) { previewVideo.addEventListener('loadedmetadata', drawPreview, { once: true }); return; }
      previewBusy = true;
      previewVideo.currentTime = previewWant;
    }

    // ---------- controles somem com o mouse parado (tocando) ----------
    let idleTimer = 0;
    function showControls() {
      root.classList.remove('is-idle');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (!video.paused && !scrubbing && speedMenu.hidden && !bar.matches(':hover')) root.classList.add('is-idle'); }, 2500);
    }
    root.addEventListener('pointermove', showControls);
    root.addEventListener('pointerleave', () => { if (!video.paused) root.classList.add('is-idle'); });

    // ---------- clique e duplo clique no vídeo ----------
    video.addEventListener('click', () => { toggle(); root.focus({ preventScroll: true }); });
    video.addEventListener('dblclick', () => toggleFull());
    big.addEventListener('click', (e) => { e.stopPropagation(); play(); root.focus({ preventScroll: true }); });

    // ---------- teclado ----------
    function handleKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return false;
      const k = e.key;
      const lower = k.length === 1 ? k.toLowerCase() : k;
      if (lower === ' ' || lower === 'k') toggle();
      else if (k === 'ArrowLeft') seekBy(-5);
      else if (k === 'ArrowRight') seekBy(5);
      else if (lower === 'j') seekBy(-10);
      else if (lower === 'l') seekBy(10);
      else if (k === ',') stepFrame(-1);
      else if (k === '.') stepFrame(1);
      else if (k === '<') stepRate(-1);
      else if (k === '>') stepRate(1);
      else if (k === 'Home') { seekTo(0); }
      else if (k === 'End') { seekTo(video.duration); }
      else if (/^[0-9]$/.test(k) && !e.shiftKey) seekTo((Number(k) / 10) * video.duration);
      else if (lower === 'm') setMuted(!video.muted);
      else if (k === 'ArrowUp') stepVolume(1);
      else if (k === 'ArrowDown') stepVolume(-1);
      else if (lower === 'f') toggleFull();
      else if (lower === 'a') markA();
      else if (lower === 'b') markB();
      else if (k === 'Delete' && rangeA != null) { setRange(null, null); flash(null, 'Sem trecho'); }
      else if (k === 'Escape' && windowFull) { windowFull = false; paintFull(); }
      else return false;
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
    // Num botão do player, Espaço e Enter apertam o botão; o resto vale como atalho.
    root.addEventListener('keydown', (e) => {
      if (e.target.closest('.vp-speed-menu, input')) return;
      if (e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
      handleKey(e);
    });

    // ---------- eventos do vídeo ----------
    video.addEventListener('play', () => { paintPlay(); showControls(); });
    video.addEventListener('pause', () => { paintPlay(); root.classList.remove('is-idle'); });
    video.addEventListener('ended', paintPlay);
    video.addEventListener('timeupdate', () => { if (!scrubbing) paintProgress(); });
    video.addEventListener('seeked', () => { paintProgress(); paintBuffered(); });
    video.addEventListener('durationchange', paintProgress);
    video.addEventListener('loadedmetadata', () => { paintProgress(); paintBuffered(); });
    video.addEventListener('progress', paintBuffered);
    video.addEventListener('volumechange', paintVolume);
    video.addEventListener('ratechange', paintRate);
    video.addEventListener('waiting', () => root.classList.add('is-waiting'));
    for (const ev of ['playing', 'canplay', 'seeked', 'pause']) video.addEventListener(ev, () => root.classList.remove('is-waiting'));
    video.addEventListener('error', () => { root.classList.add('is-error'); if (onError) onError(video.error); });

    paintPlay(); paintVolume(); paintRate(); paintLoop(); paintFull(); paintProgress();
    video.addEventListener('durationchange', paintRange);
    if (initialRange && Number.isFinite(initialRange.a)) {
      video.addEventListener('loadedmetadata', () => setRange(initialRange.a, Number.isFinite(initialRange.b) ? initialRange.b : null), { once: true });
    }
    if (start > 0) {
      video.addEventListener('loadedmetadata', () => {
        const d = video.duration;
        video.currentTime = Number.isFinite(d) ? Math.min(start, Math.max(0, d - 0.1)) : start;
      }, { once: true });
    }
    if (autoplay) play();

    return {
      el: root,
      video,
      focus: () => root.focus({ preventScroll: true }),
      handleKey,
      range: () => (rangeA != null && rangeB != null ? { a: rangeA, b: rangeB } : null),
      setRange: (a, b) => setRange(a, b),
      thumb() {
        const w = video.videoWidth, h = video.videoHeight;
        if (!w || !h) return Promise.resolve(null);
        const scale = Math.min(1, 480 / w);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(w * scale));
        c.height = Math.max(1, Math.round(h * scale));
        try { c.getContext('2d').drawImage(video, 0, 0, c.width, c.height); } catch { return Promise.resolve(null); }
        return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.8));
      },
      destroy() {
        destroyed = true;
        clearTimeout(idleTimer); clearTimeout(feedbackTimer); clearTimeout(previewTimer);
        document.removeEventListener('fullscreenchange', paintFull);
        document.removeEventListener('pointerdown', outside, true);
        if (fullElement() === root) document.exitFullscreen?.().catch(() => {});
        for (const v of [video, previewVideo]) { if (!v) continue; v.pause(); v.removeAttribute('src'); v.load(); }
        root.remove();
      },
    };
  }

  window.WssClipPlayer = Object.freeze({ create });
})();

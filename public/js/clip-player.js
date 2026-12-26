// Player dos clipes da Galeria: controles próprios por cima do vídeo, barra com a prévia do
// quadro, quadro a quadro (, e .), velocidade, volume, repetir, tela cheia e salvar o quadro.
// Atalhos como os do YouTube, com o player em foco:
//   Espaço/K tocar e pausar · ←/→ 5 s · J/L 10 s · , e . um quadro · < e > velocidade
//   Home/End começo e fim · 0 a 9 pula para 0% a 90% · M som · V voz da chamada · ↑/↓ volume · F tela cheia
//   A e B marcam o começo e o fim de um trecho (Delete tira): tocando, para no B (com Repetir,
//   volta para o A)
//   WssClipPlayer.create({ src, voices, start, range: { a, b }, autoplay, onError, onRange(range),
//     onSaveFrame({ blob, width, height, time }) })
//     -> { el, video, voices(), focus(), handleKey(event), thumb(), range(), setRange(a, b), destroy() }
//   voices: [{ name, src, color, ink, photo }], o WAV da voz de cada pessoa da chamada (o tempo zero é
//   o do vídeo): tocam junto, cada uma no volume escolhido no painel do botão de volumes. Sem name, é
//   a chamada toda num arquivo só (clipes antigos). start: o segundo em que começa (o cartão do chat
//   com o momento). thumb(): o quadro na tela em JPEG, até 480 px (a miniatura do cartão).
//   WssClipPlayer.follow(master, slave, { offset }) -> { sync(), setOffset(s), stop() }
//   slave (vídeo ou áudio) acompanha master: toca, pausa, pula e muda a velocidade junto, no
//   tempo do master menos offset (s); fora do próprio trecho, fica parado.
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
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m10 9 5 3-5 3z" fill="currentColor"/>',
    sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1.5 14h5M9.5 8h5M17.5 16h5"/>',
    micOff: '<path d="M2 2l20 20"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33M9 9v2a3 3 0 0 0 5.12 2.12M19 10v1a7 7 0 0 1-.11 1.23M5 10v1a7 7 0 0 0 12 4.95M12 18v4"/>',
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
  const part = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);
  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS) || '{}');
      return { volume: Number.isFinite(p.volume) ? Math.min(1, Math.max(0, p.volume)) : 1, muted: p.muted === true, loop: p.loop === true, voice: p.voice !== false,
        video: part(p.video), videoOff: p.videoOff === true, call: part(p.call) };
    } catch { return { volume: 1, muted: false, loop: false, voice: true, video: 1, videoOff: false, call: 1 }; }
  }
  function savePrefs(p) { try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* sem armazenamento */ } }

  // Leva slave (vídeo ou áudio) para o tempo t (s do slave). running: deve estar tocando, em
  // rate. A diferença pequena (até 250 ms) some aos poucos, com o slave um pouco mais rápido ou
  // mais lento (até nudge: no que se ouve, pouco; num vídeo sem som, mais); a grande, pulando
  // para o lugar. Fora do próprio trecho, fica parado na ponta. Devolve se t está dentro do slave.
  function steer(slave, t, running, rate, force = false, nudge = 0.06) {
    if (slave.readyState < 1) return false;
    const end = Number.isFinite(slave.duration) ? slave.duration : Infinity;
    const inside = t >= 0 && t < end - 0.03;
    if (!inside) {
      if (!slave.paused) slave.pause();
      const at = Math.min(Math.max(0, t), Math.max(0, end - 0.03));
      if (Math.abs(slave.currentTime - at) > 0.05) slave.currentTime = at;
      if (slave.playbackRate !== rate) slave.playbackRate = rate;
      return false;
    }
    const diff = slave.currentTime - t;
    let want = rate;
    if (force || !running || Math.abs(diff) > 0.25) { if (Math.abs(diff) > 0.02) slave.currentTime = t; }
    else if (Math.abs(diff) > 0.03) want = rate * (1 - Math.max(-nudge, Math.min(nudge, diff * (nudge > 0.1 ? 1.5 : 1))));
    if (slave.playbackRate !== want) slave.playbackRate = want;
    if (running && slave.paused) slave.play().catch(() => {});
    if (!running && !slave.paused) slave.pause();
    return true;
  }
  // Um vídeo ou áudio que anda junto com outro (master), no tempo dele menos offset.
  function follow(master, slave, { offset = 0 } = {}) {
    let off = offset;
    let stopped = false;
    function sync(force = false) {
      if (stopped) return;
      const running = !master.paused && !master.seeking && !master.ended && master.readyState >= 3;
      steer(slave, master.currentTime - off, running, master.playbackRate, force);
    }
    const onEvent = () => sync();
    const onJump = () => sync(true);
    const events = ['play', 'playing', 'pause', 'waiting', 'ended', 'ratechange'];
    for (const ev of events) master.addEventListener(ev, onEvent);
    for (const ev of ['seeking', 'seeked']) master.addEventListener(ev, onJump);
    slave.addEventListener('loadedmetadata', onJump);
    const timer = setInterval(() => { if (!master.paused) sync(); }, 200);
    sync(true);
    return {
      sync: () => sync(true),
      setOffset(s) { off = s; sync(true); },
      stop() {
        stopped = true;
        clearInterval(timer);
        for (const ev of events) master.removeEventListener(ev, onEvent);
        for (const ev of ['seeking', 'seeked']) master.removeEventListener(ev, onJump);
        slave.removeEventListener('loadedmetadata', onJump);
        slave.pause();
      },
    };
  }

  // ---------- o som: o vídeo, a chamada e cada pessoa ----------
  // Um volume para o vídeo, um para a chamada toda e um para cada pessoa, dentro do volume do player
  // (prefs.volume). A pessoa começa no volume que você usa para ela na chamada; mudado aqui, fica
  // guardado só para os clipes. Vai até 200%, como na chamada.
  //   createMixer({ prefs, focus(), changed() (mudou: quem chama pinta o volume e chama apply), added(audio), gone(audio) })
  //     -> { el, audios(), set(vozes), apply(),
  //     video() -> { volume, muted }, setCall(liga), isOpen(), close(), destroy() }
  const LEVELS = 'wss-clip-voices', TOP = 2;
  const stored = (key) => { try { return JSON.parse(localStorage.getItem(key)) || null; } catch { return null; } };
  function levelOf(name) {
    const mine = stored(LEVELS)?.[name];
    if (mine) return { v: Number.isFinite(mine.v) ? Math.min(TOP, Math.max(0, mine.v)) : 1, off: mine.off === true };
    const call = stored('wss-voice-volumes')?.[name], muted = stored('wss-voice-muted');
    return { v: Number.isFinite(call) ? Math.min(TOP, Math.max(0, call)) : 1, off: Array.isArray(muted) && muted.includes(name) };
  }
  function keepLevel(name, level) {
    const all = stored(LEVELS) || {};
    delete all[name]; all[name] = level;
    const names = Object.keys(all); for (const old of names.slice(0, Math.max(0, names.length - 300))) delete all[old];
    try { localStorage.setItem(LEVELS, JSON.stringify(all)); } catch { /* sem armazenamento */ }
  }
  function createMixer({ prefs, focus = () => {}, changed = () => {}, added = () => {}, gone = () => {} }) {
    let list = []; // { name, face, audio, level: { v, off }, gain, row }
    let ctx = null;
    const btn = el('button', 'icon-btn vp-btn vp-voice');
    btn.type = 'button'; btn.hidden = true;
    btn.setAttribute('aria-label', __('Volumes')); btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false');
    btn.dataset.tip = __('Volumes');
    btn.innerHTML = svg('sliders');
    const panel = el('div', 'vp-mix motion-pop');
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', __('Volumes')); panel.hidden = true;
    const box = el('div', 'vp-mix-box'); box.append(btn, panel);

    // Uma linha: o botão que silencia, o nome, a barrinha e a porcentagem.
    function row({ name, face, max = 1, key = '', get, put, flip }) {
      const node = el('div', 'vp-mix-row'), mute = el('button', 'vp-mix-mute'), label = el('span', 'vp-mix-name', name), range = el('input', 'volume vp-mix-range'), value = el('span', 'vp-mix-value');
      mute.type = 'button'; if (key) mute.dataset.tipSub = key;
      face(mute);
      range.type = 'range'; range.min = '0'; range.max = String(max * 100); range.step = '1';
      range.setAttribute('aria-label', __('Volume de {name}', { name }));
      // Perto do meio, gruda em 100%.
      range.addEventListener('input', () => { const at = Number(range.value); put((max > 1 && Math.abs(at - 100) <= 4 ? 100 : at) / 100); changed(); });
      mute.addEventListener('click', (e) => { e.stopPropagation(); flip(); changed(); });
      node.append(mute, label, range, value);
      node.paint = () => {
        const { v, off } = get(), percent = Math.round(v * 100), silent = off || !percent, text = silent ? __('Ativar som') : __('Silenciar');
        range.value = String(percent); range.style.setProperty('--fill', `${percent / max}%`);
        value.textContent = `${percent}%`;
        node.classList.toggle('is-off', silent);
        mute.setAttribute('aria-label', `${text}: ${name}`); mute.setAttribute('aria-pressed', String(silent)); mute.dataset.tip = text;
      };
      return node;
    }
    const symbol = (on, off) => (mute) => { const a = el('span', 'vp-mix-on'), b = el('span', 'vp-mix-off'); a.innerHTML = svg(on); b.innerHTML = svg(off); mute.append(a, b); };
    // Aumentar tira do mudo; em 0%, o botão devolve o som na metade.
    const flipped = (level, set) => { if (!level.off && !level.v) set({ v: 0.5, off: false }); else set({ v: level.v, off: !level.off }); };
    const videoRow = row({ name: __('Vídeo'), face: symbol('film', 'mute'), get: () => ({ v: prefs.video, off: prefs.videoOff }),
      put: (v) => { if (v > prefs.video) prefs.videoOff = false; prefs.video = v; }, flip: () => flipped({ v: prefs.video, off: prefs.videoOff }, (l) => { prefs.video = l.v; prefs.videoOff = l.off; }) });
    const callRow = row({ name: __('Chamada'), face: symbol('mic', 'micOff'), key: 'V', get: () => ({ v: prefs.call, off: !prefs.voice }),
      put: (v) => { if (v > prefs.call) prefs.voice = true; prefs.call = v; }, flip: () => flipped({ v: prefs.call, off: !prefs.voice }, (l) => { prefs.call = l.v; prefs.voice = !l.off; }) });
    const people = el('div', 'vp-mix-people');
    panel.append(videoRow, callRow, people);
    function personRow(t) {
      return row({ name: t.name, max: TOP, get: () => t.level,
        face(mute) {
          const letter = el('span', 'vp-mix-face', [...t.name][0]?.toUpperCase() || '?');
          if (t.face.color) letter.style.background = t.face.color;
          if (t.face.ink) letter.style.color = t.face.ink;
          if (t.face.photo) { letter.textContent = ''; letter.style.backgroundImage = `url("${t.face.photo}")`; }
          mute.classList.add('is-person'); mute.append(letter);
        },
        put(v) { t.level = { v, off: v > t.level.v ? false : t.level.off }; keepLevel(t.name, t.level); },
        flip() { flipped(t.level, (l) => { t.level = l; }); keepLevel(t.name, t.level); } });
    }

    // Acima de 100%, a voz passa por um ganho (o volume do elemento só vai até 100%).
    function boost(t, level) {
      if (!t.gain) {
        if (level <= 1) return false;
        try { ctx ||= new AudioContext(); t.gain = ctx.createGain(); ctx.createMediaElementSource(t.audio).connect(t.gain).connect(ctx.destination); } catch { t.gain = null; return false; }
      }
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      t.gain.gain.value = level;
      return true;
    }
    function apply() {
      for (const t of list) {
        const level = prefs.volume * prefs.call * t.level.v;
        t.audio.muted = prefs.muted || !prefs.voice || t.level.off;
        t.audio.volume = boost(t, level) ? 1 : Math.min(1, level);
        t.row?.paint();
      }
      videoRow.paint(); callRow.paint();
      btn.hidden = !list.length;
      btn.classList.toggle('is-off', !prefs.voice);
      if (!list.length) close();
    }
    function drop(t) { gone(t.audio); t.audio.pause(); t.audio.removeAttribute('src'); t.audio.load(); t.row?.remove(); }
    function set(voices) {
      for (const t of list.splice(0)) drop(t);
      list = voices.map(({ name = '', src, ...face }) => {
        const audio = el('audio'), t = { name, face, audio, level: name ? levelOf(name) : { v: 1, off: false }, gain: null, row: null };
        audio.preload = 'auto'; audio.crossOrigin = 'anonymous'; audio.src = src;
        audio.addEventListener('error', () => { if (!list.includes(t)) return; list = list.filter((o) => o !== t); drop(t); apply(); }, { once: true });
        if (name) t.row = personRow(t);
        return t;
      });
      people.replaceChildren(...list.map((t) => t.row).filter(Boolean));
      people.hidden = !people.childElementCount;
      for (const t of list) added(t.audio);
      apply();
    }
    const isOpen = () => !panel.hidden;
    function open() { panel.hidden = false; btn.setAttribute('aria-expanded', 'true'); }
    function close() { if (panel.hidden) return; panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    btn.addEventListener('click', (e) => { e.stopPropagation(); if (isOpen()) { close(); focus(); } else open(); });
    // Nas barrinhas, as setas mudam o volume; Esc fecha; V ainda liga e desliga a chamada.
    panel.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(); btn.focus({ preventScroll: true }); }
      else if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey && !e.altKey) callRow.querySelector('button').click();
      e.stopPropagation();
    });
    const outside = (e) => { if (isOpen() && !box.contains(e.target)) close(); };
    document.addEventListener('pointerdown', outside, true);
    return {
      el: box, audios: () => list.map((t) => t.audio), set, apply, isOpen, close,
      video: () => ({ volume: prefs.volume * prefs.video, muted: prefs.muted || prefs.videoOff }),
      setCall(on) { prefs.voice = on; changed(); },
      destroy() { document.removeEventListener('pointerdown', outside, true); for (const t of list.splice(0)) drop(t); ctx?.close().catch(() => {}); ctx = null; },
    };
  }

  function create({ src, voices = [], start = 0, range: initialRange = null, autoplay = true, onError, onRange, onSaveFrame } = {}) {
    const prefs = loadPrefs();
    const root = el('div', 'vp is-paused');
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', __('Player'));
    const video = el('video', 'vp-video');
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';
    video.loop = prefs.loop;
    // A voz de cada pessoa da chamada, cada uma num áudio que segue o vídeo.
    const follows = new Map();
    const mixer = createMixer({ prefs, focus: () => root.focus({ preventScroll: true }), changed: () => paintVolume(),
      added: (audio) => follows.set(audio, follow(video, audio)), gone: (audio) => { follows.get(audio)?.stop(); follows.delete(audio); } });
    ({ volume: video.volume, muted: video.muted } = mixer.video());
    video.src = src;

    const feedback = el('div', 'vp-feedback');
    feedback.setAttribute('aria-hidden', 'true');
    const spinner = el('div', 'vp-spinner');
    spinner.setAttribute('aria-hidden', 'true');
    const big = el('button', 'vp-big');
    big.type = 'button';
    big.setAttribute('aria-label', __('Reproduzir'));
    big.innerHTML = svg('play');

    // ---------- a barra de posição ----------
    const seek = el('div', 'vp-seek');
    seek.setAttribute('role', 'slider');
    seek.setAttribute('aria-label', __('Posição'));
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
    // O ícone novo entra girando quando muda de verdade (play e pausa, som), não a cada pintura.
    const setIcon = (b, name, label) => {
      const changed = b.dataset.icon && b.dataset.icon !== name;
      if (b.dataset.icon !== name) { b.innerHTML = svg(name); b.dataset.icon = name; }
      if (changed) window.WssMotion?.swapIn(b.querySelector('svg'));
      b.setAttribute('aria-label', label);
      b.dataset.tip = label;
    };
    const playBtn = button('play', __('Reproduzir'), 'K', () => toggle(), 'vp-play');
    const frameBackBtn = button('frameBack', __('Quadro anterior'), ',', () => stepFrame(-1), 'vp-frame');
    const frameNextBtn = button('frameNext', __('Próximo quadro'), '.', () => stepFrame(1), 'vp-frame');
    const muteBtn = button('volume', __('Silenciar'), 'M', () => setMuted(!prefs.muted));
    const volume = el('input', 'vp-volume');
    volume.type = 'range';
    volume.min = '0';
    volume.max = '1';
    volume.step = '0.05';
    volume.setAttribute('aria-label', __('Volume'));
    volume.addEventListener('input', () => { prefs.volume = Number(volume.value); if (prefs.volume > 0) prefs.muted = false; paintVolume(); });
    volume.addEventListener('keydown', (e) => e.stopPropagation());
    const volumeBox = el('div', 'vp-volume-box');
    volumeBox.append(muteBtn, volume);
    const time = el('span', 'vp-time');
    const speedBtn = el('button', 'vp-speed', '1x');
    speedBtn.type = 'button';
    speedBtn.setAttribute('aria-label', __('Velocidade'));
    speedBtn.setAttribute('aria-haspopup', 'menu');
    speedBtn.setAttribute('aria-expanded', 'false');
    const speedMenu = el('div', 'vp-speed-menu motion-pop');
    speedMenu.setAttribute('role', 'menu');
    speedMenu.hidden = true;
    for (const r of SPEEDS) {
      const item = el('button', 'vp-speed-item', r === 1 ? __('Normal') : speedLabel(r));
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.dataset.rate = String(r);
      item.addEventListener('click', (e) => { e.stopPropagation(); setRate(r); closeSpeed(); root.focus({ preventScroll: true }); });
      speedMenu.append(item);
    }
    speedBtn.addEventListener('click', (e) => { e.stopPropagation(); speedMenu.hidden ? openSpeed() : closeSpeed(); });
    const speedBox = el('div', 'vp-speed-box');
    speedBox.append(speedBtn, speedMenu);
    const loopBtn = button('loop', __('Repetir'), null, () => setLoop(!loopOn));
    const markABtn = button('markA', __('Marcar o começo do trecho'), 'A', () => markA(), 'vp-mark');
    const markBBtn = button('markB', __('Marcar o fim do trecho'), 'B', () => markB(), 'vp-mark');
    const rangeChip = el('div', 'vp-range-chip');
    rangeChip.hidden = true;
    const rangeLabel = el('button', 'vp-range-label');
    rangeLabel.type = 'button';
    rangeLabel.setAttribute('aria-label', __('Ir para o começo do trecho'));
    rangeLabel.addEventListener('click', (e) => { e.stopPropagation(); if (rangeA != null) seekTo(rangeA); root.focus({ preventScroll: true }); });
    const rangeClear = el('button', 'vp-range-clear');
    rangeClear.type = 'button';
    rangeClear.innerHTML = svg('close');
    rangeClear.setAttribute('aria-label', __('Tirar o trecho'));
    rangeClear.dataset.tip = __('Tirar o trecho');
    rangeClear.dataset.tipSub = 'Delete';
    rangeClear.addEventListener('click', (e) => { e.stopPropagation(); setRange(null, null); root.focus({ preventScroll: true }); });
    rangeChip.append(rangeLabel, rangeClear);
    const saveBtn = onSaveFrame ? button('camera', __('Salvar quadro'), null, () => saveFrame()) : null;
    const fullBtn = button('full', __('Tela cheia'), 'F', () => toggleFull());

    const row = el('div', 'vp-row');
    const left = el('div', 'vp-left');
    left.append(playBtn, frameBackBtn, frameNextBtn, volumeBox, mixer.el, time, rangeChip);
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
      const label = ended ? __('Ver de novo') : video.paused ? __('Reproduzir') : __('Pausar');
      setIcon(playBtn, name, label);
      big.innerHTML = svg(ended ? 'replay' : 'play');
      big.setAttribute('aria-label', label);
    }
    // O volume do player, com o do vídeo e o da chamada dentro dele.
    function paintVolume() {
      const v = prefs.muted ? 0 : prefs.volume, sound = mixer.video();
      volume.value = String(v);
      volume.style.setProperty('--fill', `${v * 100}%`);
      setIcon(muteBtn, v === 0 ? 'mute' : v < 0.5 ? 'volumeLow' : 'volume', v === 0 ? __('Ativar som') : __('Silenciar'));
      video.volume = sound.volume; video.muted = sound.muted;
      mixer.apply();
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
      flash(null, r === 1 ? __('Normal') : speedLabel(r));
    }
    function stepRate(dir) {
      const at = SPEEDS.indexOf(video.playbackRate);
      const next = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (at < 0 ? SPEEDS.indexOf(1) : at) + dir))];
      setRate(next);
    }
    // A chamada toda: ligada ou não (fica salvo).
    function setVoice(on) {
      if (!mixer.audios().length) return;
      mixer.setCall(on);
      flash(on ? 'mic' : 'micOff', on ? __('Voz ligada') : __('Voz desligada'));
    }
    function setMuted(m) {
      prefs.muted = m;
      if (!m && prefs.volume === 0) prefs.volume = 0.5;
      paintVolume();
      flash(m ? 'mute' : 'volume');
    }
    function stepVolume(dir) {
      prefs.muted = false;
      prefs.volume = Math.min(1, Math.max(0, Math.round((prefs.volume + dir * 0.1) * 100) / 100));
      paintVolume();
      flash(prefs.volume === 0 ? 'mute' : 'volume', `${Math.round(prefs.volume * 100)}%`);
      showControls();
    }
    function setLoop(on) {
      loopOn = on;
      video.loop = on && rangeB == null; // com trecho, o player mesmo volta para o A
      paintLoop();
      flash('loop', on ? __('Repetir') : __('Sem repetir'));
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
      flash('markA', __('Começo {clock}', { clock: clock(t) }));
      showControls();
    }
    function markB() {
      const t = nowTime();
      if (rangeA != null && t <= rangeA + 0.1) { flash(null, __('O fim vem depois do começo')); return; }
      setRange(rangeA ?? 0, t);
      flash('markB', __('Fim {clock}', { clock: clock(t) }));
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
      setIcon(fullBtn, on ? 'exitFull' : 'full', on ? __('Sair da tela cheia') : __('Tela cheia'));
    }
    document.addEventListener('fullscreenchange', paintFull);
    async function saveFrame() {
      if (!video.videoWidth || !onSaveFrame) return;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      try { canvas.getContext('2d').drawImage(video, 0, 0); } catch { flash(null, __('Não foi possível salvar o quadro.')); return; }
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return;
      saveBtn.disabled = true;
      try {
        const res = await onSaveFrame({ blob, width: canvas.width, height: canvas.height, time: presented ?? video.currentTime });
        flash('camera', res && res.message ? res.message : __('Quadro salvo'));
      } catch (err) {
        flash(null, err?.message || __('Não foi possível salvar o quadro.'));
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
      idleTimer = setTimeout(() => { if (!video.paused && !scrubbing && speedMenu.hidden && !mixer.isOpen() && !bar.matches(':hover')) root.classList.add('is-idle'); }, 2500);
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
      else if (lower === 'm') setMuted(!prefs.muted);
      else if (lower === 'v') setVoice(!prefs.voice);
      else if (k === 'ArrowUp') stepVolume(1);
      else if (k === 'ArrowDown') stepVolume(-1);
      else if (lower === 'f') toggleFull();
      else if (lower === 'a') markA();
      else if (lower === 'b') markB();
      else if (k === 'Delete' && rangeA != null) { setRange(null, null); flash(null, __('Sem trecho')); }
      else if (k === 'Escape' && mixer.isOpen()) mixer.close();
      else if (k === 'Escape' && windowFull) { windowFull = false; paintFull(); }
      else return false;
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
    // Num botão do player, Enter aperta o botão, e o Espaço também, se o foco chegou pelo teclado (com o
    // mouse, ele toca e pausa); o resto vale como atalho.
    root.addEventListener('keydown', (e) => {
      if (e.target.closest('.vp-speed-menu, .vp-mix, input')) return;
      if (e.target.closest('button') && ((e.key === ' ' && !window.WssSpace?.fromMouse()) || e.key === 'Enter')) return;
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
    video.addEventListener('ratechange', paintRate);
    video.addEventListener('waiting', () => root.classList.add('is-waiting'));
    for (const ev of ['playing', 'canplay', 'seeked', 'pause']) video.addEventListener(ev, () => root.classList.remove('is-waiting'));
    video.addEventListener('error', () => { root.classList.add('is-error'); if (onError) onError(video.error); });

    paintPlay(); paintVolume(); paintRate(); paintLoop(); paintFull(); paintProgress();
    mixer.set(voices);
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
      voices: () => mixer.audios(),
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
        mixer.destroy();
        clearTimeout(idleTimer); clearTimeout(feedbackTimer); clearTimeout(previewTimer);
        document.removeEventListener('fullscreenchange', paintFull);
        document.removeEventListener('pointerdown', outside, true);
        if (fullElement() === root) document.exitFullscreen?.().catch(() => {});
        for (const v of [video, previewVideo]) { if (!v) continue; v.pause(); v.removeAttribute('src'); v.load(); }
        root.remove();
      },
    };
  }

  // Onde cada clipe do momento entra no relógio comum (s). clips: [{ start, duration, voice }].
  // Com o start (ms, o instante do tempo zero) de todos, por ele; senão, pelo fim (o Salvar
  // todos corta todos na mesma hora). A voz da chamada é a mesma em todos os clipes do momento
  // (o que você ouvia), então toca uma só: a do clipe que começa antes (e, empatado, o maior).
  //   -> { offsets: [s], total: s, voice: índice | -1 }
  function align(clips) {
    const dur = clips.map((c) => (Number.isFinite(c.duration) ? c.duration : 0));
    let offsets;
    if (clips.length && clips.every((c) => Number.isFinite(c.start))) {
      const first = Math.min(...clips.map((c) => c.start));
      offsets = clips.map((c) => (c.start - first) / 1000);
    } else {
      const longest = Math.max(0, ...dur);
      offsets = dur.map((d) => longest - d);
    }
    const total = Math.max(0, ...offsets.map((o, i) => o + dur[i]));
    let voice = -1;
    clips.forEach((c, i) => {
      if (!c.voice) return;
      if (voice < 0 || offsets[i] < offsets[voice] - 0.001 || (Math.abs(offsets[i] - offsets[voice]) <= 0.001 && dur[i] > dur[voice])) voice = i;
    });
    return { offsets, total, voice };
  }

  // Os clipes de um momento lado a lado, num relógio só, com a voz da chamada uma vez e o som do
  // jogo de um clipe por vez (o alto-falante de cada um escolhe; clique toca e pausa, duplo
  // clique deixa um clipe sozinho na tela).
  //   WssClipPlayer.createGroup({ clips: [{ src, voices, start, label }], autoplay, onError(clip) })
  //     -> { el, videos, voices(), focus(), handleKey(event), time(), duration(), offsets(), playing(), seekTo(s), destroy() }
  function createGroup({ clips = [], autoplay = true, onError } = {}) {
    const prefs = loadPrefs();
    const root = el('div', 'vp vp-group is-paused');
    root.tabIndex = 0;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', __('Clipes juntos'));
    const grid = el('div', 'vp-grid');
    const cols = clips.length <= 1 ? 1 : clips.length <= 4 ? 2 : 3;
    grid.style.setProperty('--cols', String(cols));
    grid.style.setProperty('--rows', String(Math.max(1, Math.ceil(clips.length / cols))));
    let soundAt = 0;
    let solo = null;
    const tiles = clips.map((c, i) => {
      const tile = el('div', 'vp-tile');
      const video = el('video', 'vp-tile-video');
      video.playsInline = true;
      video.preload = 'auto';
      video.muted = true;
      video.src = c.src;
      const name = el('span', 'vp-tile-name', c.label || '');
      const sound = el('button', 'icon-btn vp-btn vp-tile-sound');
      sound.type = 'button';
      sound.innerHTML = svg('volume');
      sound.setAttribute('aria-label', __('Ouvir o jogo de {name}', { name: c.label || __('este clipe') }));
      sound.dataset.tip = __('Ouvir o jogo deste clipe');
      sound.addEventListener('click', (e) => { e.stopPropagation(); setSound(i); root.focus({ preventScroll: true }); });
      sound.addEventListener('dblclick', (e) => e.stopPropagation());
      tile.append(video, name, sound);
      tile.addEventListener('click', () => { toggle(); root.focus({ preventScroll: true }); });
      tile.addEventListener('dblclick', () => setSolo(solo === i ? null : i));
      const t = { clip: c, tile, video, off: 0, failed: false };
      video.addEventListener('error', () => { t.failed = true; tile.classList.add('is-error'); onError?.(c); layout(); }, { once: true });
      video.addEventListener('loadedmetadata', () => layout());
      video.addEventListener('playing', () => {
        if (!starting?.waiting.has(video)) return;
        lead = Math.min(0.4, Math.max(0.03, lead * 0.5 + ((performance.now() - starting.at) / 1000) * 0.5));
        starting.waiting.delete(video);
        if (!starting.waiting.size) sync();
      });
      return t;
    });
    grid.append(...tiles.map((t) => t.tile));
    // A voz de cada pessoa: a do clipe escolhido no alinhamento.
    let voiceAt = -1;
    let voiceOff = 0;
    const mixer = createMixer({ prefs, focus: () => root.focus({ preventScroll: true }), changed: () => paintVolume(),
      added(audio) { audio.addEventListener('playing', () => { if (starting?.waiting.delete(audio) && !starting.waiting.size) sync(); }); },
      gone(audio) { starting?.waiting.delete(audio); } });

    const feedback = el('div', 'vp-feedback');
    feedback.setAttribute('aria-hidden', 'true');
    const spinner = el('div', 'vp-spinner');
    spinner.setAttribute('aria-hidden', 'true');
    const big = el('button', 'vp-big');
    big.type = 'button';
    big.setAttribute('aria-label', __('Reproduzir'));
    big.innerHTML = svg('play');
    const seek = el('div', 'vp-seek');
    seek.setAttribute('role', 'slider');
    seek.setAttribute('aria-label', __('Posição'));
    seek.setAttribute('aria-valuemin', '0');
    seek.tabIndex = -1;
    const track = el('div', 'vp-track');
    const played = el('div', 'vp-played');
    const knob = el('div', 'vp-knob');
    track.append(played, knob);
    seek.append(track);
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
    // O ícone novo entra girando quando muda de verdade (play e pausa, som), não a cada pintura.
    const setIcon = (b, name, label) => {
      const changed = b.dataset.icon && b.dataset.icon !== name;
      if (b.dataset.icon !== name) { b.innerHTML = svg(name); b.dataset.icon = name; }
      if (changed) window.WssMotion?.swapIn(b.querySelector('svg'));
      b.setAttribute('aria-label', label);
      b.dataset.tip = label;
    };
    const playBtn = button('play', __('Reproduzir'), 'K', () => toggle(), 'vp-play');
    const muteBtn = button('volume', __('Silenciar'), 'M', () => setMuted(!prefs.muted));
    const volume = el('input', 'vp-volume');
    volume.type = 'range';
    volume.min = '0';
    volume.max = '1';
    volume.step = '0.05';
    volume.setAttribute('aria-label', __('Volume'));
    volume.addEventListener('input', () => { prefs.volume = Number(volume.value); if (prefs.muted && prefs.volume > 0) prefs.muted = false; paintVolume(); });
    volume.addEventListener('keydown', (e) => e.stopPropagation());
    const volumeBox = el('div', 'vp-volume-box');
    volumeBox.append(muteBtn, volume);
    const time = el('span', 'vp-time');
    const speedBtn = el('button', 'vp-speed', '1x');
    speedBtn.type = 'button';
    speedBtn.setAttribute('aria-label', __('Velocidade'));
    speedBtn.setAttribute('aria-haspopup', 'menu');
    speedBtn.setAttribute('aria-expanded', 'false');
    const speedMenu = el('div', 'vp-speed-menu motion-pop');
    speedMenu.setAttribute('role', 'menu');
    speedMenu.hidden = true;
    for (const r of SPEEDS) {
      const item = el('button', 'vp-speed-item', r === 1 ? __('Normal') : speedLabel(r));
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.dataset.rate = String(r);
      item.addEventListener('click', (e) => { e.stopPropagation(); setRate(r); closeSpeed(); root.focus({ preventScroll: true }); });
      speedMenu.append(item);
    }
    speedBtn.addEventListener('click', (e) => { e.stopPropagation(); if (speedMenu.hidden) { speedMenu.hidden = false; speedBtn.setAttribute('aria-expanded', 'true'); } else closeSpeed(); });
    function closeSpeed() { speedMenu.hidden = true; speedBtn.setAttribute('aria-expanded', 'false'); }
    const outside = (e) => { if (!speedMenu.hidden && !speedMenu.contains(e.target) && e.target !== speedBtn) closeSpeed(); };
    document.addEventListener('pointerdown', outside, true);
    const speedBox = el('div', 'vp-speed-box');
    speedBox.append(speedBtn, speedMenu);
    const fullBtn = button('full', __('Tela cheia'), 'F', () => toggleFull());
    const row = el('div', 'vp-row');
    const left = el('div', 'vp-left');
    left.append(playBtn, volumeBox, mixer.el, time);
    const right = el('div', 'vp-right');
    right.append(speedBox, fullBtn);
    row.append(left, right);
    const bar = el('div', 'vp-bar');
    bar.append(seek, row);
    bar.addEventListener('click', (e) => e.stopPropagation());
    bar.addEventListener('dblclick', (e) => e.stopPropagation());
    root.append(grid, spinner, big, feedback, bar);

    // ---------- o relógio comum ----------
    let destroyed = false;
    let total = 0;
    let pos = 0; // onde estava (s) em at (performance.now)
    let at = performance.now();
    let playing = false;
    let holding = false; // um clipe que devia tocar está carregando: o relógio espera
    // Ao começar a tocar, o relógio espera os vídeos começarem de verdade e se acerta por eles
    // (cada um leva um tanto para sair do lugar).
    let starting = null; // { at, waiting: Set de vídeos }
    let lead = 0.12; // quanto um vídeo parado leva para sair do lugar (s), medido ao começar
    let rate = 1;
    let scrubbing = false;
    const now = () => (playing && !holding && !starting ? Math.min(total, pos + ((performance.now() - at) / 1000) * rate) : pos);
    const setPos = (t) => { pos = Math.max(0, Math.min(total || 0, t)); at = performance.now(); };
    function layout() {
      if (destroyed) return;
      const live = tiles.filter((t) => !t.failed);
      if (live.some((t) => t.video.readyState < 1)) return;
      const keep = now();
      const a = align(tiles.map((t) => ({ start: t.clip.start, duration: t.failed ? 0 : t.video.duration, voice: Boolean(t.clip.voices?.length) && !t.failed })));
      tiles.forEach((t, i) => { t.off = a.offsets[i]; });
      total = a.total;
      if (a.voice !== voiceAt) {
        voiceAt = a.voice;
        mixer.set(voiceAt >= 0 ? tiles[voiceAt].clip.voices : []);
      }
      if (voiceAt >= 0) voiceOff = tiles[voiceAt].off;
      setPos(keep);
      root.classList.add('is-ready');
      sync(true);
      paint();
      if (playing) play(); // o autoplay: espera os vídeos saírem do lugar
    }
    function sync(force = false) {
      if (destroyed || !total) return;
      let t = now();
      if (playing && t >= total - 0.01) { setPos(total); playing = false; paintPlay(); t = total; }
      // Todos começaram (ou passou 1,5 s): o relógio sai de onde eles estão.
      if (starting && (!starting.waiting.size || performance.now() - starting.at > 1500)) {
        const live = tiles.filter((x) => !x.failed && !x.video.paused && x.video.currentTime > 0);
        if (live.length) setPos(live.reduce((sum, x) => sum + x.video.currentTime + x.off, 0) / live.length);
        else setPos(pos);
        starting = null;
        t = now();
      }
      // Saindo do lugar: só garante que tocam; o relógio se acerta quando todos saírem.
      if (starting) {
        for (const m of starting.waiting) if (m.paused) m.play().catch(() => {});
        return;
      }
      let stalled = false;
      for (const x of tiles) {
        if (x.failed) continue;
        // Vai entrar daqui a pouco: começa a tocar antes, pelo tempo que leva para sair do lugar.
        const tt = t - x.off;
        if (playing && !holding && !force && tt < 0 && tt > -(lead * rate + 0.05) && (x.preroll || x.video.currentTime < 0.05)) {
          if (x.video.paused) { x.preroll = true; x.video.playbackRate = rate; x.video.play().catch(() => {}); }
          x.tile.classList.add('is-out');
          continue;
        }
        x.preroll = false;
        const inside = steer(x.video, t - x.off, playing && !holding, rate, force && !starting, x.video.muted ? 0.25 : 0.08);
        // Apagado: ainda não entrou, ou já acabou e os outros continuam.
        x.tile.classList.toggle('is-out', !inside && (tt < 0 || x.off + (x.video.duration || 0) < total - 0.1));
        if (playing && inside && x.video.readyState < 3) stalled = true;
      }
      for (const audio of mixer.audios()) steer(audio, t - voiceOff, playing && !holding, rate, force && !starting, 0.08);
      // Carregando: o relógio para onde está e volta quando todos podem tocar.
      if (stalled !== holding) { if (stalled) setPos(t); holding = stalled; if (!stalled) at = performance.now(); root.classList.toggle('is-waiting', stalled); }
    }
    let lastSync = 0;
    function frame() {
      if (destroyed) return;
      if (playing) {
        if (performance.now() - lastSync > 150) { lastSync = performance.now(); sync(); }
        paintProgress();
        requestAnimationFrame(frame);
      }
    }

    // ---------- a tela ----------
    function paintProgress() {
      const t = now();
      const p = total ? Math.min(1, t / total) : 0;
      played.style.width = `${p * 100}%`;
      knob.style.left = `${p * 100}%`;
      time.textContent = `${clock(t)} / ${clock(total)}`;
      seek.setAttribute('aria-valuemax', String(Math.round(total)));
      seek.setAttribute('aria-valuenow', String(Math.round(t)));
      seek.setAttribute('aria-valuetext', `${clock(t)} de ${clock(total)}`);
    }
    function paintPlay() {
      const ended = !playing && total && pos >= total - 0.01;
      root.classList.toggle('is-paused', !playing);
      if (!playing) root.classList.remove('is-idle');
      const name = ended ? 'replay' : playing ? 'pause' : 'play';
      const label = ended ? __('Ver de novo') : playing ? __('Pausar') : __('Reproduzir');
      setIcon(playBtn, name, label);
      big.innerHTML = svg(ended ? 'replay' : 'play');
      big.setAttribute('aria-label', label);
    }
    function paintVolume() {
      const v = prefs.muted ? 0 : prefs.volume;
      volume.value = String(v);
      volume.style.setProperty('--fill', `${v * 100}%`);
      setIcon(muteBtn, v === 0 ? 'mute' : v < 0.5 ? 'volumeLow' : 'volume', prefs.muted || v === 0 ? __('Ativar som') : __('Silenciar'));
      const sound = mixer.video();
      tiles.forEach((t, i) => {
        t.video.volume = sound.volume;
        t.video.muted = sound.muted || i !== soundAt;
        t.tile.classList.toggle('is-sound', i === soundAt);
        t.tile.querySelector('.vp-tile-sound').setAttribute('aria-pressed', String(i === soundAt));
      });
      mixer.apply();
      savePrefs(prefs);
    }
    function paint() { paintPlay(); paintProgress(); paintVolume(); }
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
      if (!total) { playing = true; paintPlay(); return; }
      if (pos >= total - 0.01) setPos(0);
      setPos(now());
      // Os vídeos que vão tocar agora: o relógio espera cada um sair do lugar.
      const t = pos;
      const waiting = new Set(tiles.filter((x) => !x.failed && t - x.off >= 0 && t - x.off < (x.video.duration || 0) - 0.03).map((x) => x.video));
      for (const audio of mixer.audios()) if (t - voiceOff >= 0 && t - voiceOff < (audio.duration || 0) - 0.03) waiting.add(audio);
      playing = true;
      holding = false;
      starting = null;
      sync(true);
      starting = waiting.size ? { at: performance.now(), waiting } : null;
      paintPlay();
      showControls();
      requestAnimationFrame(frame);
    }
    function pause() { setPos(now()); starting = null; playing = false; sync(true); paintPlay(); paintProgress(); }
    function toggle() { if (playing) { pause(); flash('pause'); } else { play(); flash('play'); } }
    function seekTo(t) {
      setPos(t);
      if (playing) play(); // tocando: espera os vídeos saírem do lugar de novo
      else sync(true);
      paintProgress(); paintPlay();
    }
    function seekBy(s) { seekTo(now() + s); flash(s < 0 ? 'back' : 'forward', `${s > 0 ? '+' : ''}${s} s`); }
    function setRate(r) { setPos(now()); rate = r; sync(true); speedBtn.textContent = speedLabel(r); speedBtn.classList.toggle('is-changed', r !== 1);
      for (const item of speedMenu.children) item.setAttribute('aria-checked', String(Number(item.dataset.rate) === r)); }
    function stepRate(dir) { const i = SPEEDS.indexOf(rate); const next = SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, (i < 0 ? 3 : i) + dir))]; setRate(next); flash(null, speedLabel(next)); }
    function setMuted(m) { prefs.muted = m; if (!m && prefs.volume === 0) prefs.volume = 0.5; paintVolume(); }
    function stepVolume(dir) { prefs.muted = false; prefs.volume = Math.min(1, Math.max(0, Math.round((prefs.volume + dir * 0.1) * 100) / 100)); paintVolume(); flash(prefs.volume === 0 ? 'mute' : 'volume', `${Math.round(prefs.volume * 100)}%`); }
    function setVoice(on) { if (!mixer.audios().length) return; mixer.setCall(on); flash(on ? 'mic' : 'micOff', on ? __('Voz ligada') : __('Voz desligada')); }
    function setSound(i) { soundAt = i; paintVolume(); }
    function setSolo(i) {
      solo = i;
      grid.classList.toggle('is-solo', i != null);
      tiles.forEach((t, k) => t.tile.classList.toggle('is-solo', k === i));
      if (i != null) setSound(i);
    }
    let windowFull = false;
    const fullElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
    function toggleFull() {
      if (fullElement() === root) { document.exitFullscreen?.().catch(() => {}); return; }
      if (windowFull) { windowFull = false; paintFull(); return; }
      const req = root.requestFullscreen?.();
      if (req && req.catch) req.catch(() => { windowFull = true; paintFull(); }); else if (!req) { windowFull = true; paintFull(); }
    }
    function paintFull() {
      const on = fullElement() === root || windowFull;
      root.classList.toggle('is-full', on);
      root.classList.toggle('is-window-full', windowFull);
      setIcon(fullBtn, on ? 'exitFull' : 'full', on ? __('Sair da tela cheia') : __('Tela cheia'));
    }
    document.addEventListener('fullscreenchange', paintFull);

    // A barra: clicar ou arrastar leva todos juntos.
    const timeAt = (clientX) => { const r = track.getBoundingClientRect(); return (Math.min(r.width, Math.max(0, clientX - r.left)) / Math.max(1, r.width)) * total; };
    let wasPlaying = false;
    seek.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || !total) return;
      seek.setPointerCapture(e.pointerId);
      scrubbing = true;
      wasPlaying = playing;
      if (playing) pause();
      root.classList.add('is-scrubbing');
      seekTo(timeAt(e.clientX));
    });
    let scrubAt = 0;
    seek.addEventListener('pointermove', (e) => { if (scrubbing && performance.now() - scrubAt > 80) { scrubAt = performance.now(); seekTo(timeAt(e.clientX)); } });
    const endScrub = (e) => {
      if (!scrubbing) return;
      scrubbing = false;
      root.classList.remove('is-scrubbing');
      seekTo(timeAt(e.clientX));
      if (wasPlaying) play();
    };
    seek.addEventListener('pointerup', endScrub);
    seek.addEventListener('pointercancel', endScrub);

    let idleTimer = 0;
    function showControls() {
      root.classList.remove('is-idle');
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (playing && !scrubbing && speedMenu.hidden && !mixer.isOpen() && !bar.matches(':hover')) root.classList.add('is-idle'); }, 2500);
    }
    root.addEventListener('pointermove', showControls);
    root.addEventListener('pointerleave', () => { if (playing) root.classList.add('is-idle'); });
    big.addEventListener('click', (e) => { e.stopPropagation(); play(); root.focus({ preventScroll: true }); });

    function handleKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return false;
      const k = e.key;
      const lower = k.length === 1 ? k.toLowerCase() : k;
      if (lower === ' ' || lower === 'k') toggle();
      else if (k === 'ArrowLeft') seekBy(-5);
      else if (k === 'ArrowRight') seekBy(5);
      else if (lower === 'j') seekBy(-10);
      else if (lower === 'l') seekBy(10);
      else if (k === '<') stepRate(-1);
      else if (k === '>') stepRate(1);
      else if (k === 'Home') seekTo(0);
      else if (k === 'End') seekTo(total);
      else if (/^[0-9]$/.test(k) && !e.shiftKey) seekTo((Number(k) / 10) * total);
      else if (lower === 'm') setMuted(!prefs.muted);
      else if (lower === 'v') setVoice(!prefs.voice);
      else if (k === 'ArrowUp') stepVolume(1);
      else if (k === 'ArrowDown') stepVolume(-1);
      else if (lower === 'f') toggleFull();
      else if (k === 'Escape' && mixer.isOpen()) mixer.close();
      else if (k === 'Escape' && windowFull) { windowFull = false; paintFull(); }
      else return false;
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
    root.addEventListener('keydown', (e) => {
      if (e.target.closest('.vp-speed-menu, .vp-mix, input')) return;
      if (e.target.closest('button') && ((e.key === ' ' && !window.WssSpace?.fromMouse()) || e.key === 'Enter')) return;
      handleKey(e);
    });

    setRate(1);
    paint();
    paintFull();
    if (autoplay) play();
    return {
      el: root,
      videos: tiles.map((t) => t.video),
      voices: () => mixer.audios(),
      focus: () => root.focus({ preventScroll: true }),
      handleKey,
      time: () => now(),
      duration: () => total,
      offsets: () => tiles.map((t) => t.off),
      playing: () => playing && !holding,
      seekTo,
      destroy() {
        destroyed = true;
        clearTimeout(idleTimer); clearTimeout(feedbackTimer);
        document.removeEventListener('fullscreenchange', paintFull);
        document.removeEventListener('pointerdown', outside, true);
        if (fullElement() === root) document.exitFullscreen?.().catch(() => {});
        mixer.destroy();
        for (const v of tiles.map((t) => t.video)) { v.pause(); v.removeAttribute('src'); v.load(); }
        root.remove();
      },
    };
  }

  window.WssClipPlayer = Object.freeze({ create, createGroup, follow, align });
})();

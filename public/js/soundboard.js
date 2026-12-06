// Mesa de sons da voz: sons curtos que todo mundo na voz ouve (a sala mistura com o seu
// microfone). Seis prontos, feitos aqui mesmo (sem arquivo), e até 12 seus (MP3, OGG, WAV ou
// WebM, até 10 s e 1 MB), guardados neste navegador ou app.
//   WssSoundboard.create({ button, play(buffer, name), canPlay() }) -> { close() }
(() => {
  const MAX_OWN = 12;
  const MAX_BYTES = 1024 * 1024;
  const MAX_SECONDS = 10;
  const RATE = 44100;

  // ---------- os prontos ----------
  async function render(seconds, draw) {
    const ctx = new OfflineAudioContext(1, Math.ceil(RATE * seconds), RATE);
    draw(ctx);
    return ctx.startRendering();
  }
  function tone(ctx, { type = 'square', freq, to = null, at, dur, peak = 0.25, attack = 0.005, out = ctx.destination }) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + dur);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }
  function noise(ctx, { at, dur, peak = 0.4, decay = dur, filter = null, out = ctx.destination }) {
    const buffer = ctx.createBuffer(1, Math.ceil(RATE * dur), RATE);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(peak, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    let node = src;
    if (filter) {
      const biquad = ctx.createBiquadFilter();
      biquad.type = filter.type;
      biquad.frequency.value = filter.freq;
      node = node.connect(biquad);
    }
    node.connect(gain).connect(out);
    src.start(at);
  }
  const BUILTIN = [
    { id: 'tada', name: 'Ta-da', make: () => render(1.4, (ctx) => {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ctx, { freq: f, at: i * 0.08, dur: 0.12, peak: 0.18 }));
      [523.25, 659.25, 783.99, 1046.5].forEach((f) => tone(ctx, { type: 'triangle', freq: f, at: 0.38, dur: 1, peak: 0.16, attack: 0.01 }));
    }) },
    { id: 'buzina', name: 'Buzina', make: () => render(1.5, (ctx) => {
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass'; lowpass.frequency.value = 2600;
      lowpass.connect(ctx.destination);
      for (const at of [0, 0.32, 0.64]) for (const f of [466, 587, 698]) tone(ctx, { type: 'sawtooth', freq: f, at, dur: at === 0.64 ? 0.8 : 0.26, peak: 0.12, attack: 0.02, out: lowpass });
    }) },
    { id: 'tambor', name: 'Tambor', make: () => render(1.8, (ctx) => {
      tone(ctx, { type: 'sine', freq: 190, to: 80, at: 0, dur: 0.25, peak: 0.6 });
      tone(ctx, { type: 'sine', freq: 150, to: 65, at: 0.3, dur: 0.25, peak: 0.6 });
      noise(ctx, { at: 0.62, dur: 1.15, peak: 0.35, decay: 1.1, filter: { type: 'highpass', freq: 6000 } });
    }) },
    { id: 'moeda', name: 'Moeda', make: () => render(0.6, (ctx) => {
      tone(ctx, { freq: 987.77, at: 0, dur: 0.08, peak: 0.2 });
      tone(ctx, { freq: 1318.5, at: 0.08, dur: 0.45, peak: 0.2 });
    }) },
    { id: 'erro', name: 'Errou', make: () => render(0.9, (ctx) => {
      tone(ctx, { freq: 311, at: 0, dur: 0.2, peak: 0.2 });
      tone(ctx, { freq: 220, at: 0.22, dur: 0.6, peak: 0.2 });
    }) },
    { id: 'aplausos', name: 'Aplausos', make: () => render(2.6, (ctx) => {
      const out = ctx.createBiquadFilter();
      out.type = 'bandpass'; out.frequency.value = 2200;
      out.connect(ctx.destination);
      for (let i = 0; i < 90; i += 1) {
        const at = Math.random() * 2.2;
        const fade = at > 1.6 ? (2.2 - at) / 0.6 : 1;
        noise(ctx, { at, dur: 0.05, peak: 0.35 * fade + 0.02, decay: 0.03 + Math.random() * 0.03, out });
      }
    }) },
  ];

  // ---------- os seus (IndexedDB; sem ele, a mesa fica só com os prontos) ----------
  function db() {
    return new Promise((resolve, reject) => {
      let request;
      try { request = indexedDB.open('wss-soundboard', 1); } catch (error) { reject(error); return; }
      request.onupgradeneeded = () => request.result.createObjectStore('sounds', { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function store(mode, work) {
    const base = await db();
    return new Promise((resolve, reject) => {
      const tx = base.transaction('sounds', mode);
      const result = work(tx.objectStore('sounds'));
      tx.oncomplete = () => { base.close(); resolve(result.result ?? result); };
      tx.onerror = () => { base.close(); reject(tx.error); };
    });
  }
  const listOwn = () => store('readonly', (s) => s.getAll()).then((rows) => (Array.isArray(rows) ? rows : []).sort((a, b) => a.at - b.at)).catch(() => []);
  const saveOwn = (row) => store('readwrite', (s) => s.put(row));
  const deleteOwn = (id) => store('readwrite', (s) => s.delete(id));

  async function decode(bytes) {
    const ctx = new OfflineAudioContext(1, 1, RATE);
    return ctx.decodeAudioData(bytes.slice(0));
  }

  function create({ button, play, canPlay = () => true }) {
    const panel = document.createElement('div');
    panel.className = 'soundboard';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'Sons');
    panel.hidden = true;
    const grid = document.createElement('div');
    grid.className = 'soundboard-grid';
    const foot = document.createElement('div');
    foot.className = 'soundboard-foot';
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn soundboard-add';
    add.textContent = 'Adicionar som';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'audio/mpeg,audio/ogg,audio/wav,audio/x-wav,audio/webm,audio/mp4,.mp3,.ogg,.wav,.webm,.m4a';
    file.hidden = true;
    const error = document.createElement('p');
    error.className = 'soundboard-error';
    error.setAttribute('role', 'alert');
    error.hidden = true;
    foot.append(add, file);
    panel.append(grid, error, foot);
    document.body.append(panel);

    const buffers = new Map(); // id -> AudioBuffer
    let own = [];
    let playing = null;
    const showError = (text) => { error.textContent = text || ''; error.hidden = !text; };

    async function bufferOf(entry) {
      if (buffers.has(entry.id)) return buffers.get(entry.id);
      const buffer = entry.make ? await entry.make() : await decode(entry.bytes);
      buffers.set(entry.id, buffer);
      return buffer;
    }
    async function fire(entry, tile) {
      if (!canPlay()) return;
      showError('');
      try {
        const buffer = await bufferOf(entry);
        const ended = play(buffer, entry.name);
        if (!ended) return;
        playing?.classList.remove('is-playing');
        playing = tile;
        tile.classList.add('is-playing');
        ended.then(() => { tile.classList.remove('is-playing'); if (playing === tile) playing = null; });
      } catch { showError('Não foi possível tocar esse som.'); }
    }
    function tile(entry, removable) {
      const wrap = document.createElement('div');
      wrap.className = 'sound-tile-wrap';
      const t = document.createElement('button');
      t.type = 'button';
      t.className = 'sound-tile';
      t.textContent = entry.name;
      t.addEventListener('click', () => fire(entry, t));
      wrap.append(t);
      if (removable) {
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'sound-remove';
        x.dataset.tip = 'Remover';
        x.setAttribute('aria-label', `Remover ${entry.name}`);
        x.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
        x.addEventListener('click', async (e) => {
          e.stopPropagation();
          await deleteOwn(entry.id).catch(() => {});
          buffers.delete(entry.id);
          await refresh();
        });
        wrap.append(x);
      }
      return wrap;
    }
    // Os prontos aparecem na hora; os seus, assim que o navegador entrega.
    const draw = () => {
      grid.replaceChildren(...BUILTIN.map((e) => tile(e, false)), ...own.map((e) => tile(e, true)));
      add.disabled = own.length >= MAX_OWN;
    };
    async function refresh() {
      draw();
      own = await listOwn();
      draw();
    }
    add.addEventListener('click', () => { file.value = ''; file.click(); });
    file.addEventListener('change', async () => {
      const chosen = file.files && file.files[0];
      if (!chosen) return;
      showError('');
      if (chosen.size > MAX_BYTES) { showError('O som pode ter até 1 MB.'); return; }
      try {
        const bytes = await chosen.arrayBuffer();
        const buffer = await decode(bytes);
        if (buffer.duration > MAX_SECONDS + 0.05) { showError(`O som pode ter até ${MAX_SECONDS} segundos.`); return; }
        const row = { id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: chosen.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'Som', bytes, at: Date.now() };
        await saveOwn(row);
        buffers.set(row.id, buffer);
        await refresh();
      } catch { showError('Esse arquivo não é um som que dá para tocar.'); }
    });

    function place() {
      const r = button.getBoundingClientRect();
      const width = Math.min(360, window.innerWidth - 16);
      panel.style.width = `${width}px`;
      panel.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, r.left + r.width / 2 - width / 2))}px`;
      panel.style.top = `${r.bottom + 8}px`;
    }
    function open() { refresh(); place(); panel.hidden = false; button.setAttribute('aria-expanded', 'true'); }
    function close() { panel.hidden = true; button.setAttribute('aria-expanded', 'false'); showError(''); }
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => (panel.hidden ? open() : close()));
    document.addEventListener('pointerdown', (e) => { if (!panel.hidden && !panel.contains(e.target) && !button.contains(e.target)) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) close(); });
    window.addEventListener('resize', () => { if (!panel.hidden) place(); });
    return { close, panel };
  }

  window.WssSoundboard = Object.freeze({ create, BUILTIN: BUILTIN.map(({ id, name }) => ({ id, name })) });
})();

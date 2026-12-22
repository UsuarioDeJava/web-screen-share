// Wallpaper animado atrás da sala, só no app (Configurações › Aparência › Wallpaper): o motor
// dos wallpapers do CasaOS Plus (ui/src/components/wallpaper/live/engine.js), aqui na sala.
//
// - A pasta fica nos dados do app (desktop/wallpapers.js): a sala pede a lista ao app e lê os
//   arquivos por wss-wallpaper://.
// - Os "web" do Wallpaper Engine (e pastas com index.html) rodam num iframe isolado
//   (sandbox="allow-scripts": sem acesso à sala, à conta nem ao app; a web ele acessa) com a
//   API web do Wallpaper Engine: as propriedades do project.json, o som de tudo o que sai do
//   app (128 faixas; o app só captura enquanto o wallpaper pede e está no ar), a música do bot
//   (com você na voz, como no controle de mídia do Windows), o mouse, a pausa, o limite de FPS
//   e os arquivos e pastas escolhidos nas opções (só eles).
// - Os de vídeo tocam num <video>, sem som até você ligar.
// - Pausa com a janela minimizada ou na bandeja, com uma transmissão em tela cheia, no modo
//   econômico e com "reduzir movimento" no sistema.
// - Personalizar: um painel por cima da sala, montado do project.json, que muda na hora.
//
//   WssWallpaper.create() -> { list(), choose(id), chosen, customize(), nowPlaying(track | null) }
//   track: { title, artist, album, cover, duration, position (agora, em s), paused }
(() => {
  const desktop = window.wssDesktop;
  if (!desktop || typeof desktop.wallpapers !== 'function') { window.WssWallpaper = null; return; }

  const KEY = 'wss-wallpaper';
  // A língua do app nos códigos do Wallpaper Engine.
  const WE_LANG = { 'pt-BR': 'pt-br', en: 'en-us', es: 'es-es', fr: 'fr-fr', de: 'de-de', it: 'it-it', ru: 'ru-ru', ja: 'ja-jp', 'zh-CN': 'zh-chs' }[WssI18n.lang()] || 'en-us';
  const VIDEO_EXT = /\.(mp4|webm|m4v|ogv|mov)$/i;
  const IMAGE_EXT = /\.(jpe?g|png|gif|webp|bmp)$/i;
  const REASONS = { scene: __('Cena: não roda aqui'), application: __('Aplicativo: não roda aqui'), unsupported: __('Formato não suportado') };
  const FPS = [['0', __('Sem limite')], ['144', '144 FPS'], ['120', '120 FPS'], ['60', '60 FPS'], ['30', '30 FPS']];
  const collator = new Intl.Collator(WssI18n.locale(), { numeric: true, sensitivity: 'base' });

  // ---------------------------------------------------------------------------------------
  // Guardado neste app: o escolhido e as opções de cada um
  //   { chosen, wallpapers: { <id>: { props, fps, sound, volume, dim, open } } }
  // ---------------------------------------------------------------------------------------
  function readStore() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
      return { chosen: typeof s.chosen === 'string' ? s.chosen : null, wallpapers: s.wallpapers && typeof s.wallpapers === 'object' ? s.wallpapers : {} };
    } catch { return { chosen: null, wallpapers: {} }; }
  }
  const store = readStore();
  function persist() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* sem armazenamento: vale até fechar */ } }
  function normal(s) {
    s = s && typeof s === 'object' ? s : {};
    return {
      props: s.props && typeof s.props === 'object' ? s.props : {},
      fps: FPS.some(([v]) => v === s.fps) ? s.fps : '0',
      sound: Boolean(s.sound),
      volume: typeof s.volume === 'number' ? Math.min(1, Math.max(0, s.volume)) : 0.5,
      // Escurecer: por cima do wallpaper, para o texto da sala continuar legível.
      dim: typeof s.dim === 'number' ? Math.min(0.9, Math.max(0, s.dim)) : 0.3,
      open: s.open && typeof s.open === 'object' ? s.open : {},
    };
  }
  const settingsOf = (id) => normal(store.wallpapers[id]);
  function saveSettings(id, s) { store.wallpapers[id] = s; persist(); }

  function create({ onState } = {}) {
    // -------------------------------------------------------------------------------------
    // A lista: o que tem na pasta, como o app lê (desktop/wallpapers.js)
    // -------------------------------------------------------------------------------------
    let catalogList = null;
    let folderPath = '';
    function fromApp(it) {
      return { id: it.id, title: it.title || it.id, type: it.type, supported: Boolean(it.supported),
        reason: it.supported ? '' : REASONS[it.reason] || REASONS.unsupported,
        file: it.file || null, base: it.base || '', preview: it.preview || null,
        project: it.project && typeof it.project === 'object' ? it.project : null };
    }
    async function loadCatalog() {
      const res = await desktop.wallpapers().catch(() => null);
      folderPath = (res && res.dir) || '';
      catalogList = res && Array.isArray(res.items) ? res.items.map(fromApp) : [];
      return catalogList;
    }
    async function describe(id) {
      const find = (list) => list.find((w) => w.id === id) || null;
      return (catalogList && find(catalogList)) || find(await loadCatalog());
    }

    // -------------------------------------------------------------------------------------
    // A camada atrás da sala
    // -------------------------------------------------------------------------------------
    const layer = document.createElement('div');
    layer.id = 'wp-layer';
    layer.setAttribute('aria-hidden', 'true');
    document.body.prepend(layer);

    let current = null; // o montado
    let targetId = null; // o que está montando (ou montado)
    let generation = 0;
    let playing = false; // no ar e sem pausa
    let loading = false;
    let frame = null;
    let video = null;
    let drawn = false;
    let settings = null;
    let wantsAudio = false;
    let wantsMedia = false;
    let wantsLayout = false; // o wallpaper pediu o espaço da sala (wssRegisterLayoutListener)
    let fadeTimer = null;

    function unmount() {
      generation += 1;
      loading = false;
      drawn = false;
      wantsAudio = false;
      wantsMedia = false;
      wantsLayout = false;
      stopAudio();
      if (video) { video.pause(); video.removeAttribute('src'); video.load(); }
      layer.replaceChildren();
      layer.style.backgroundImage = '';
      document.documentElement.style.removeProperty('--wp-dim');
      frame = video = current = null;
      closePanel();
    }

    async function switchTo(id) {
      unmount();
      targetId = id;
      if (!id) { update(); return; }
      const gen = generation;
      loading = true;
      update();
      const w = await describe(id).catch(() => null);
      if (gen !== generation) return;
      loading = false;
      if (w && w.supported) mount(w);
      update();
    }

    function mount(w) {
      current = w;
      settings = settingsOf(w.id);
      applyDim();
      // A prévia dele enquanto carrega (por cima do fundo do tema).
      if (w.preview) layer.style.backgroundImage = `url("${w.preview.replace(/"/g, '%22')}")`;
      if (w.type === 'video') mountVideo(w);
      else mountWeb(w);
    }

    // Pausa: janela minimizada ou na bandeja (o app avisa), uma transmissão em tela cheia, modo econômico ou
    // "reduzir movimento" no sistema.
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let away = false; // a janela do app na bandeja ou minimizada
    const held = () => away || document.hidden || Boolean(document.fullscreenElement) || calm.matches
      || document.documentElement.hasAttribute('data-wss-economy');

    function update() {
      const show = Boolean(current && store.chosen === current.id);
      const run = show && !held();
      layer.classList.toggle('wp-mounted', show);
      layer.classList.toggle('wp-ready', show && drawn);
      clearTimeout(fadeTimer);
      // O papel de parede do tema sai quando o wallpaper aparece por cima dele.
      if (show && drawn) fadeTimer = setTimeout(() => document.documentElement.classList.add('wp-on'), 450);
      else document.documentElement.classList.remove('wp-on');
      if (run !== playing) {
        playing = run;
        if (frame) post('paused', !run);
        if (video) { if (run) play(); else video.pause(); }
        syncAudio();
      }
      onState?.({ chosen: store.chosen, running: show ? current.id : null, loading });
    }
    function shown(gen) {
      if (gen !== generation || drawn) return;
      drawn = true;
      update();
    }
    function sync() {
      if (store.chosen !== targetId) switchTo(store.chosen);
      else update();
    }
    document.addEventListener('visibilitychange', update);
    document.addEventListener('fullscreenchange', update);
    calm.addEventListener?.('change', update);
    new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-wss-economy'] });
    desktop.onWindowShown?.((on) => { away = !on; update(); });
    desktop.windowShown?.().then((on) => { away = on === false; update(); }, () => {});

    // -------------------------------------------------------------------------------------
    // Vídeo
    // -------------------------------------------------------------------------------------
    function applyDim() { document.documentElement.style.setProperty('--wp-dim', String(settings.dim)); }
    function mountVideo(w) {
      const gen = generation;
      video = document.createElement('video');
      video.loop = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.addEventListener('loadeddata', () => shown(gen));
      applySound();
      video.src = w.file;
      layer.append(video);
      if (playing) play();
    }
    function applySound() {
      if (!video) return;
      video.muted = !settings.sound;
      video.volume = settings.volume;
    }
    function play() {
      if (!video || !video.src) return;
      video.play().catch(() => { video.muted = true; video.play().catch(() => {}); });
    }

    // -------------------------------------------------------------------------------------
    // Web: a página abre no iframe direto pelo app (wss-wallpaper://frame/...), que põe no
    // começo dela a API do Wallpaper Engine (shim), que conversa com a sala por postMessage.
    // Fica fora da página da sala e das regras de script dela. App antigo, sem esse endereço:
    // abre o arquivo como está, sem a API.
    // -------------------------------------------------------------------------------------
    async function mountWeb(w) {
      const gen = generation;
      const page = String(w.file).replace(/^wss-wallpaper:\/\/(local|builtin)\//, 'wss-wallpaper://frame/$1/');
      const found = (url) => fetch(url, { method: 'HEAD', cache: 'no-cache' }).then((r) => r.ok, () => false);
      const src = await found(page) ? page : await found(w.file) ? w.file : null;
      if (!src) { console.warn('[Wallpaper] não carregou', w.file); return; }
      if (gen !== generation) return;
      frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.setAttribute('tabindex', '-1');
      frame.setAttribute('allow', 'autoplay');
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.addEventListener('load', () => setTimeout(() => shown(gen), 120));
      frame.src = src;
      layer.append(frame);
    }
    function post(type, value) {
      if (frame && frame.contentWindow) frame.contentWindow.postMessage({ wsw: 1, t: type, v: value }, '*');
    }
    const generalProps = () => ({ language: WE_LANG, ...(settings.fps !== '0' ? { fps: Number(settings.fps) } : {}) });

    window.addEventListener('message', (e) => {
      if (!frame || e.source !== frame.contentWindow) return;
      const d = e.data;
      if (!d || d.wsw !== 1) return;
      if (d.t === 'ready') {
        post('general', generalProps());
        post('fps', Number(settings.fps) || 0);
        dirSent = {};
        if (pickProps().length) { post('files', pickedKeys()); prefetch(); }
        post('props', allProps());
        post('paused', !playing);
        syncDirs();
      } else if (d.t === 'file' && typeof d.v === 'string') {
        askFile(d.v);
      } else if (d.t === 'random' && d.v) {
        randomFile(d.v);
      } else if (d.t === 'audio') {
        wantsAudio = true;
        syncAudio();
      } else if (d.t === 'media') {
        startMedia();
      } else if (d.t === 'layout') {
        wantsLayout = true;
        layoutKey = '';
        sendLayout();
      }
    });

    // -------------------------------------------------------------------------------------
    // Arquivos e pastas das opções ("file" e "directory" do Wallpaper Engine), escolhidos na
    // janela do Windows. O wallpaper recebe o caminho ('C:/Users/.../a.jpg') e pede o arquivo
    // pelo shim (as chaves de lá não têm a / do começo); só lê o escolhido: o arquivo, ou as
    // imagens e vídeos direto dentro da pasta escolhida. O app confere de novo e entrega o
    // endereço (wss-wallpaper://pick/...), que carrega sem passar o arquivo inteiro por aqui.
    // -------------------------------------------------------------------------------------
    let giving = {};
    let dirSent = {};
    const dirCache = {};
    const lastRandom = {};
    const kindOf = (p) => String(p.type).toLowerCase();
    const pickProps = () => (current ? propList(current).filter((p) => kindOf(p) === 'file' || kindOf(p) === 'directory') : []);
    const keyOf = (path) => String(path).replace(/^\/+/, '');
    const pathOfKey = (key) => (/^[a-z]:\//i.test(key) ? key : `/${key}`);
    const baseName = (path) => path.slice(path.lastIndexOf('/') + 1);
    function accepts(p, name) {
      const type = String(p.fileType || '').toLowerCase();
      return type === 'image' ? IMAGE_EXT.test(name) : type === 'video' ? VIDEO_EXT.test(name) : IMAGE_EXT.test(name) || VIDEO_EXT.test(name);
    }
    // O que você escolheu para ela: nunca o padrão do projeto (um wallpaper não escolhe arquivos).
    function picked(p) {
      const v = settings.props[p.key];
      return typeof v === 'string' ? v.replace(/\\/g, '/') : '';
    }
    function allowed(path) {
      const dir = path.replace(/\/[^/]*$/, '');
      return pickProps().some((p) => {
        const v = picked(p);
        return Boolean(v) && accepts(p, baseName(path)) && (kindOf(p) === 'file' ? v === path : v === dir);
      });
    }
    const pickedKeys = () => pickProps().filter((p) => kindOf(p) === 'file' && picked(p)).map((p) => keyOf(picked(p)));
    function give(path) {
      if (!giving[path]) {
        const p = giving[path] = desktop.wallpaperFile(path).then((r) => (r && r.url ? { url: r.url } : { denied: true }), () => ({ denied: true }));
        p.then(() => { if (giving[path] === p) delete giving[path]; });
      }
      return giving[path];
    }
    function askFile(key) {
      const gen = generation;
      const path = pathOfKey(key);
      (allowed(path) ? give(path) : Promise.resolve({ denied: true })).then((f) => {
        if (gen === generation) post('file', { key, ...f });
      });
    }
    function prefetch() {
      const gen = generation;
      for (const p of pickProps()) {
        const v = picked(p);
        if (kindOf(p) !== 'file' || !v || !accepts(p, baseName(v))) continue;
        give(v).then((f) => { if (gen === generation && !f.denied) post('file', { key: keyOf(v), ...f }); });
      }
    }
    // As imagens e vídeos direto dentro de uma pasta escolhida (lidos de novo depois de 1 min).
    function folderFiles(p, dir) {
      let c = dirCache[dir];
      if (!c || Date.now() - c.at > 60000) {
        c = dirCache[dir] = { at: Date.now(), list: desktop.wallpaperFolder(dir).then((list) => (Array.isArray(list) ? list : [])) };
        c.list.catch(() => { if (dirCache[dir] === c) delete dirCache[dir]; });
      }
      return c.list.then((list) => list.filter((f) => accepts(p, baseName(f))).sort(collator.compare));
    }
    // Pastas no modo "fetchall": o wallpaper recebe todos os arquivos de uma vez e, quando a
    // escolha muda, os de antes como removidos.
    function syncDirs() {
      const gen = generation;
      for (const p of pickProps()) {
        if (kindOf(p) !== 'directory' || String(p.mode || '').toLowerCase() === 'ondemand') continue;
        const v = picked(p);
        const s = dirSent[p.key] || (dirSent[p.key] = { want: null, files: [] });
        if (s.want === v) continue;
        s.want = v;
        (v ? folderFiles(p, v) : Promise.resolve([])).catch(() => []).then((list) => {
          if (gen !== generation || dirSent[p.key] !== s || s.want !== v) return;
          if (s.files.length) post('dir', { prop: p.key, removed: s.files });
          s.files = list;
          if (list.length) post('dir', { prop: p.key, added: list });
        });
      }
    }
    // wallpaperRequestRandomFileForProperty: um arquivo da pasta (não o último de novo).
    function randomFile(d) {
      const gen = generation;
      const prop = String(d.prop);
      const p = pickProps().find((x) => x.key === prop && kindOf(x) === 'directory');
      const v = p ? picked(p) : '';
      const reply = (path, file) => { if (gen === generation) post('random', { id: d.id, prop, path, file: file || null }); };
      if (!v) { reply(''); return; }
      folderFiles(p, v).then((list) => {
        if (!list.length) { reply(''); return; }
        let i = Math.floor(Math.random() * list.length);
        if (list.length > 1 && list[i] === lastRandom[prop]) i = (i + 1) % list.length;
        const path = lastRandom[prop] = list[i];
        give(path).then((f) => reply(path, f.denied ? null : f));
      }, () => reply(''));
    }

    // -------------------------------------------------------------------------------------
    // Som, no formato do Wallpaper Engine: 128 valores (64 faixas do grave ao agudo do canal
    // esquerdo, depois 64 do direito; o som vem misturado, as duas metades são iguais), umas
    // 30 vezes por segundo. A fonte: tudo o que sai do app (o app captura o próprio som), só
    // enquanto um wallpaper pediu e está no ar.
    // -------------------------------------------------------------------------------------
    const BANDS = 64;
    const frameData = new Array(BANDS * 2).fill(0);
    let capture = null; // { ctx, analyser, unsubscribe, bins, edges }
    let starting = null;
    let audioTimer = null;
    let warned = false;

    function computeEdges(sampleRate, fftSize) {
      const binHz = sampleRate / fftSize;
      const e = new Uint16Array(BANDS + 1);
      for (let i = 0; i <= BANDS; i += 1) {
        e[i] = Math.max(1, Math.round((30 * (16000 / 30) ** (i / BANDS)) / binHz));
        if (i > 0 && e[i] <= e[i - 1]) e[i] = e[i - 1] + 1;
      }
      return e;
    }
    const audioWanted = () => Boolean(frame && playing && wantsAudio);
    async function startCapture() {
      if (capture || starting) return;
      starting = (async () => {
        const status = await desktop.appAudio(true).catch(() => null);
        if (!status || !status.ok) {
          if (!warned) { warned = true; console.warn('[Wallpaper] sem o som do app:', status && status.error); }
          return;
        }
        if (!audioWanted()) { desktop.appAudio(false).catch(() => {}); return; }
        let ctx = null;
        let unsubscribe = null;
        try {
          ctx = new AudioContext({ sampleRate: status.rate, latencyHint: 'playback' });
          await ctx.audioWorklet.addModule('/js/pcm-worklet.js');
          const node = new AudioWorkletNode(ctx, 'wss-pcm-player', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [status.channels] });
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 4096;
          analyser.smoothingTimeConstant = 0.55;
          analyser.minDecibels = -85;
          analyser.maxDecibels = -25;
          node.connect(analyser);
          // Mudo até a saída: o analisador só anda ligado a ela, e nada volta para o som.
          const mute = ctx.createGain();
          mute.gain.value = 0;
          analyser.connect(mute);
          mute.connect(ctx.destination);
          unsubscribe = desktop.onAppAudio((pcm) => node.port.postMessage(pcm));
          await ctx.resume().catch(() => {});
          capture = { ctx, analyser, unsubscribe, bins: new Uint8Array(analyser.frequencyBinCount), edges: computeEdges(ctx.sampleRate, analyser.fftSize) };
          if (!audioWanted()) stopCapture();
        } catch (err) {
          unsubscribe?.();
          ctx?.close().catch(() => {});
          desktop.appAudio(false).catch(() => {});
          console.warn('[Wallpaper] sem o som do app:', err);
        }
      })();
      await starting;
      starting = null;
    }
    function stopCapture() {
      if (!capture) return;
      capture.unsubscribe?.();
      capture.ctx.close().catch(() => {});
      capture = null;
      desktop.appAudio(false).catch(() => {});
    }
    function stopAudio() {
      clearInterval(audioTimer);
      audioTimer = null;
      stopCapture();
    }
    function syncAudio() {
      if (!audioWanted()) { stopAudio(); return; }
      startCapture();
      if (audioTimer) return;
      audioTimer = setInterval(() => {
        if (!audioWanted()) return;
        const c = capture;
        if (c) c.analyser.getByteFrequencyData(c.bins);
        for (let b = 0; b < BANDS; b += 1) {
          let m = 0;
          if (c) for (let k = c.edges[b]; k < c.edges[b + 1] && k < c.bins.length; k += 1) if (c.bins[k] > m) m = c.bins[k];
          const v = m / 255;
          frameData[b] = frameData[b + BANDS] = v * v;
        }
        post('audio', frameData);
      }, 33);
    }

    // -------------------------------------------------------------------------------------
    // A música, no formato do Wallpaper Engine: o que o bot toca, com você na voz ouvindo (a
    // sala manda por nowPlaying; fora disso, nada).
    // -------------------------------------------------------------------------------------
    let track = null;
    let sentMedia = {};
    let thumbFor = null;
    const thumbs = {};
    let mediaTimer = null;
    function sendMedia(kind, data, force) {
      const key = JSON.stringify(data);
      if (!force && kind !== 'timeline' && sentMedia[kind] === key) return;
      sentMedia[kind] = key;
      post('media', { kind, data });
    }
    const hexOf = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
    const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
    const emptyThumb = () => ({ thumbnail: '', primaryColor: '#000000', secondaryColor: '#000000', tertiaryColor: '#000000', textColor: '#ffffff', highContrastColor: '#ffffff' });
    // As cores principais da capa (os tons mais comuns, preferindo os vivos).
    function colors(px) {
      const buckets = {};
      for (let i = 0; i < px.length; i += 16) {
        if (px[i + 3] < 128) continue;
        const key = ((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4);
        const b = buckets[key] || (buckets[key] = { n: 0, r: 0, g: 0, b: 0 });
        b.n += 1; b.r += px[i]; b.g += px[i + 1]; b.b += px[i + 2];
      }
      const list = Object.values(buckets).map((b) => {
        const c = [b.r / b.n, b.g / b.n, b.b / b.n];
        const sat = Math.max(...c) - Math.min(...c);
        return { c, score: b.n * (0.35 + sat / 255) };
      }).sort((a, b) => b.score - a.score);
      const chosen = [];
      for (const x of list) if (chosen.length < 3 && chosen.every((p) => dist(p.c, x.c) > 60)) chosen.push(x);
      if (!chosen.length) return emptyThumb();
      while (chosen.length < 3) chosen.push(chosen[chosen.length - 1]);
      const light = lum(chosen[0].c) > 0.5;
      return { primaryColor: hexOf(chosen[0].c), secondaryColor: hexOf(chosen[1].c), tertiaryColor: hexOf(chosen[2].c),
        textColor: light ? '#000000' : '#ffffff', highContrastColor: light ? '#000000' : '#ffffff' };
    }
    function coverThumb(url) {
      if (thumbs[url]) return thumbs[url];
      thumbs[url] = new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            const k = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
            const cv = document.createElement('canvas');
            cv.width = Math.max(1, Math.round(img.naturalWidth * k));
            cv.height = Math.max(1, Math.round(img.naturalHeight * k));
            const g = cv.getContext('2d');
            g.drawImage(img, 0, 0, cv.width, cv.height);
            resolve({ thumbnail: cv.toDataURL('image/jpeg', 0.85), ...colors(g.getImageData(0, 0, cv.width, cv.height).data) });
          } catch { resolve(emptyThumb()); } // capa de outro site sem CORS: sem as cores
        };
        img.onerror = () => resolve(emptyThumb());
        try { if (new URL(url, location.href).origin !== location.origin) img.crossOrigin = 'anonymous'; } catch { /* data: */ }
        img.src = url;
      });
      return thumbs[url];
    }
    function sendProperties(force) {
      if (!wantsMedia) return;
      const t = track;
      sendMedia('properties', { title: t?.title || '', artist: t?.artist || '', subTitle: '', albumTitle: t?.album || '', albumArtist: t?.artist || '', genres: '', contentType: 'music' }, force);
      const art = t?.cover || '';
      if (art !== thumbFor || force) {
        thumbFor = art;
        if (!art) { sendMedia('thumbnail', emptyThumb(), force); return; }
        coverThumb(art).then((th) => { if (wantsMedia && thumbFor === art) sendMedia('thumbnail', th, true); });
      }
    }
    function sendPlayback(force) {
      if (wantsMedia) sendMedia('playback', { state: track ? (track.paused ? 2 : 1) : 0 }, force);
    }
    function sendTimeline() {
      if (!wantsMedia || !track) return;
      const pos = track.position + (track.paused ? 0 : Math.max(0, Date.now() - track.at) / 1000);
      sendMedia('timeline', { position: track.duration ? Math.min(track.duration, pos) : pos, duration: track.duration || 0 });
    }
    function syncMediaTimer() {
      const want = wantsMedia && track && !track.paused;
      // 4 vezes por segundo: o wallpaper que não conta o tempo sozinho não fica meio segundo atrás.
      if (want && !mediaTimer) mediaTimer = setInterval(sendTimeline, 250);
      if (!want && mediaTimer) { clearInterval(mediaTimer); mediaTimer = null; }
    }
    function startMedia() {
      wantsMedia = true;
      sentMedia = {};
      thumbFor = null;
      sendMedia('status', { enabled: true }, true);
      sendProperties(true);
      sendPlayback(true);
      sendTimeline();
      syncMediaTimer();
    }
    function nowPlaying(t) {
      const next = t && t.title ? { title: String(t.title), artist: String(t.artist || ''), album: String(t.album || ''), cover: t.cover || '',
        duration: Number(t.duration) || 0, position: Number(t.position) || 0, paused: Boolean(t.paused), at: Date.now() } : null;
      track = next;
      if (!wantsMedia) return;
      sendProperties();
      sendPlayback();
      sendTimeline();
      syncMediaTimer();
    }

    // -------------------------------------------------------------------------------------
    // O espaço da sala à mostra (só no WSS, para quem pedir): a área das transmissões (já sem
    // a barra de pessoas e o chat quando fixados, e sem o topo) e, dentro dela, o que cobre o
    // wallpaper: as transmissões, o "ninguém transmitindo", o tocando agora e o chat ou a barra
    // de pessoas abertos por cima. Manda de novo a
    // cada mudança (as barras abrem com animação: confere de novo logo depois).
    // -------------------------------------------------------------------------------------
    let layoutKey = '';
    let layoutTimers = [];
    const box = (r) => ({ x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) });
    const shownEl = (el) => Boolean(el) && !el.hidden && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
    function computeLayout() {
      const width = window.innerWidth;
      const height = window.innerHeight;
      // Com o chat no meio da tela e sem transmissões, a área livre é a de baixo da barra inteira.
      const app = document.getElementById('app');
      const chatStage = Boolean(app && app.classList.contains('chat-stage'));
      const stage = document.querySelector(chatStage && !app.classList.contains('stage-tiles') ? '.content' : '.stage');
      const free = shownEl(stage) ? box(stage.getBoundingClientRect()) : { x: 0, y: 0, width, height };
      const avoid = [];
      const add = (r, kind) => {
        const b = box(r);
        const x = Math.max(b.x, free.x);
        const y = Math.max(b.y, free.y);
        const w = Math.min(b.x + b.width, free.x + free.width) - x;
        const h = Math.min(b.y + b.height, free.y + free.height) - y;
        if (w >= 4 && h >= 4) avoid.push({ x, y, width: w, height: h, kind });
      };
      for (const tile of document.querySelectorAll('#grid .tile')) if (shownEl(tile)) add(tile.getBoundingClientRect(), 'stream');
      const empty = document.getElementById('empty');
      if (shownEl(empty)) {
        const parts = [...empty.children].filter(shownEl).map((c) => c.getBoundingClientRect());
        if (parts.length) {
          const l = Math.min(...parts.map((r) => r.left)); const t = Math.min(...parts.map((r) => r.top));
          const r = Math.max(...parts.map((p) => p.right)); const b = Math.max(...parts.map((p) => p.bottom));
          add({ left: l, top: t, width: r - l, height: b - t }, 'text');
        }
      }
      const np = document.getElementById('now-playing');
      if (shownEl(np)) add(np.getBoundingClientRect(), 'music');
      // O chat e a barra de pessoas abertos por cima da sala (fixados, já ficam fora da área).
      for (const id of ['chat', 'sidebar']) {
        const el = document.getElementById(id);
        if (!shownEl(el)) continue;
        if (id === 'chat' && chatStage) {
          // No meio da tela: só a coluna das mensagens (o resto do chat é transparente).
          const list = document.getElementById('chat-list');
          const r = el.getBoundingClientRect();
          const cs = list ? getComputedStyle(list) : null;
          const left = list ? list.getBoundingClientRect().left + parseFloat(cs.paddingLeft) : r.left;
          const right = list ? list.getBoundingClientRect().right - parseFloat(cs.paddingRight) : r.right;
          add({ left, top: r.top, width: right - left, height: r.height }, 'chat');
        } else add(el.getBoundingClientRect(), 'panel');
      }
      return { width, height, free, avoid };
    }
    function sendLayout() {
      if (!frame || !wantsLayout) return;
      const layout = computeLayout();
      const key = JSON.stringify(layout);
      if (key === layoutKey) return;
      layoutKey = key;
      post('layout', layout);
    }
    function scheduleLayout() {
      if (!frame || !wantsLayout) return;
      for (const t of layoutTimers) clearTimeout(t);
      layoutTimers = [setTimeout(sendLayout, 50), setTimeout(sendLayout, 320)];
    }
    window.addEventListener('resize', scheduleLayout);
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(scheduleLayout);
      for (const sel of ['.stage', '#grid-inner']) { const el = document.querySelector(sel); if (el) ro.observe(el); }
    }
    {
      const mo = new MutationObserver(scheduleLayout);
      const app = document.getElementById('app');
      if (app) mo.observe(app, { attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
      for (const sel of ['#grid-inner', '#empty', '#now-playing']) {
        const el = document.querySelector(sel);
        if (el) mo.observe(el, { attributes: true, childList: true, subtree: sel === '#grid-inner', attributeFilter: ['class', 'hidden', 'style'] });
      }
    }
    // Garantia: confere a cada 2 s (só manda se mudou).
    setInterval(() => { if (playing) sendLayout(); }, 2000);

    // -------------------------------------------------------------------------------------
    // Mouse: o movimento em qualquer lugar; o clique só no fundo vazio da sala (nunca em
    // botões, transmissões, chat ou menus), no mesmo lugar dentro do iframe.
    // -------------------------------------------------------------------------------------
    const UI = 'a,button,input,textarea,select,label,img,video,audio,svg,canvas,dialog,[role="button"],[role="dialog"],[contenteditable],'
      + '[draggable="true"],.tile,.sidebar,.chat,.topbar,.toast,.menu,.popover,#wp-panel';
    function emptyBackground(e) {
      const el = e.target;
      if (!el || !el.closest || el.closest(UI)) return false;
      const r = el.getBoundingClientRect();
      return r.width * r.height >= window.innerWidth * window.innerHeight * 0.3;
    }
    let pressing = false;
    const sendMouse = (types, e, buttons) => post('mouse', { types, x: e.clientX, y: e.clientY, buttons });
    document.addEventListener('mousemove', (e) => { if (frame && playing) sendMouse(['pointermove', 'mousemove'], e, e.buttons); }, { capture: true, passive: true });
    document.addEventListener('mousedown', (e) => {
      if (!frame || !playing || e.button !== 0 || !emptyBackground(e)) return;
      pressing = true;
      sendMouse(['pointerdown', 'mousedown'], e, 1);
    }, true);
    document.addEventListener('mouseup', (e) => {
      if (!pressing) return;
      pressing = false;
      if (frame && playing) sendMouse(['pointerup', 'mouseup', 'click'], e, 0);
    }, true);

    // -------------------------------------------------------------------------------------
    // Propriedades (project.json → general.properties) e os nomes delas
    // -------------------------------------------------------------------------------------
    function propList(w) {
      const props = w.project?.general?.properties || {};
      return Object.keys(props).filter((k) => props[k] && typeof props[k] === 'object' && props[k].type)
        .map((k) => ({ key: k, ...props[k] })).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    }
    function valueOf(p) {
      if (!(p.key in settings.props)) return kindOf(p) === 'file' || kindOf(p) === 'directory' ? '' : p.value;
      return settings.props[p.key];
    }
    function allProps() {
      const out = {};
      if (current) for (const p of propList(current)) out[p.key] = { value: valueOf(p) };
      return out;
    }
    function values() {
      const v = {};
      if (current) for (const p of propList(current)) v[p.key] = valueOf(p);
      return v;
    }
    function plain(html) {
      const doc = new DOMParser().parseFromString(`<body>${String(html == null ? '' : html)}`, 'text/html');
      return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
    }
    // Um nome: uma chave "ui_" da tradução do próprio wallpaper (na língua do app, se tiver; senão
    // em inglês), ou o próprio texto.
    function rawLabel(text) {
      const key = plain(text);
      if (key === 'ui_browse_properties_scheme_color') return __('Cor principal');
      const loc = current?.project?.general?.localization;
      if (loc && /^ui_\S+$/.test(key)) {
        for (const want of [WE_LANG, 'en-us']) {
          for (const code of Object.keys(loc)) if (code.toLowerCase() === want && loc[code] && loc[code][key] != null) return String(loc[code][key]);
        }
      }
      return String(text == null ? '' : text);
    }
    const label = (text) => plain(rawLabel(text));
    // O Wallpaper Engine não tem seções: os wallpapers usam uma propriedade "text" curta
    // ("<b>— Mouse —</b>") como título. Curta e sem ponto final: título de seção; senão, nota.
    const DECOR = /^[\s\-—–=_*~#•·|:>]+|[\s\-—–=_*~#•·|:<]+$/g;
    function headerTitle(p) {
      if (kindOf(p) !== 'text') return null;
      const raw = rawLabel(p.text);
      if (/<br\s*\/?>/i.test(raw)) return null;
      const text = plain(raw);
      const title = text.replace(DECOR, '');
      if (!title || text.length > 48 || /[.!?。！？]$/.test(title)) return null;
      return title;
    }
    const fold = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // A "condition" de uma propriedade ("glow.value == true && size.value > 2"): lida por um
    // leitor pequeno, nunca rodada como código (vem do wallpaper). O que ele não entende deixa
    // a opção à vista.
    const TOKEN = /\s*(===|!==|==|!=|<=|>=|&&|\|\||[()!<>]|-?\d+(?:\.\d+)?|'[^']*'|"[^"]*"|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)/y;
    function condition(src, vals) {
      const text = String(src).trim();
      const toks = [];
      let m;
      TOKEN.lastIndex = 0;
      while (TOKEN.lastIndex < text.length && (m = TOKEN.exec(text))) toks.push(m[1]);
      if (TOKEN.lastIndex < text.length) return true;
      let i = 0;
      const peek = () => toks[i];
      const next = () => toks[i++];
      const same = (a, b) => a == b || String(a) === String(b); // eslint-disable-line eqeqeq
      function primary() {
        const tk = next();
        if (tk === '(') { const v = or(); next(); return v; }
        if (tk === '!') return !primary();
        if (tk === 'true') return true;
        if (tk === 'false') return false;
        if (/^-?\d/.test(tk || '')) return parseFloat(tk);
        if (/^['"]/.test(tk || '')) return tk.slice(1, -1);
        if (/\.value$/.test(tk || '')) return vals[tk.slice(0, -6)];
        return undefined;
      }
      function compare() {
        let a = primary();
        while (['==', '!=', '===', '!==', '<', '>', '<=', '>='].includes(peek())) {
          const op = next();
          const b = primary();
          a = op === '==' || op === '===' ? same(a, b) : op === '!=' || op === '!==' ? !same(a, b)
            : op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b;
        }
        return a;
      }
      function and() { let a = compare(); while (peek() === '&&') { next(); const b = compare(); a = a && b; } return a; }
      function or() { let a = and(); while (peek() === '||') { next(); const b = and(); a = a || b; } return a; }
      try { return Boolean(or()); } catch { return true; }
    }
    function setProp(key, value) {
      settings.props[key] = value;
      saveSettings(current.id, settings);
      const pick = pickProps().some((p) => p.key === key);
      if (pick) { post('files', pickedKeys()); prefetch(); }
      post('props', { [key]: { value } });
      if (pick) syncDirs();
      refreshPanel();
    }

    // -------------------------------------------------------------------------------------
    // Personalizar: um painel por cima da sala, no visual dela. As opções do wallpaper
    // primeiro (limite de FPS; som e volume no de vídeo), depois as propriedades do
    // project.json, em seções que abrem e fecham (o painel lembra quais).
    // -------------------------------------------------------------------------------------
    let panel = null;
    let groups = [];
    let query = '';
    let openPicker = null;
    const uid = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
    function h(tag, cls, text) {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    }
    function row(text, control, wide) {
      const r = h('div', `wp-row${wide ? ' wp-wide' : ''}`);
      const l = h('label', null, text);
      control.id = uid('wp-opt');
      l.htmlFor = control.id;
      r.append(l, control);
      return r;
    }
    function toggle(checked, onChange) {
      const c = h('input');
      c.type = 'checkbox';
      c.checked = Boolean(checked);
      c.addEventListener('change', () => onChange(c.checked));
      return c;
    }
    function slider(p, value, onChange) {
      const precision = p.fraction ? Number(p.precision) || 2 : 0;
      const step = Number(p.step) || (p.fraction ? 10 ** -precision : 1);
      const r = h('input');
      r.type = 'range';
      r.min = p.min;
      r.max = p.max;
      r.step = step;
      r.value = value;
      const suffix = p.suffix || '';
      const shownValue = h('span', 'wp-val', Number(value).toFixed(precision) + suffix);
      let timer = null;
      r.addEventListener('input', () => {
        shownValue.textContent = Number(r.value).toFixed(precision) + suffix;
        clearTimeout(timer);
        timer = setTimeout(() => onChange(Number(r.value)), 60);
      });
      r.wpValue = shownValue;
      return r;
    }
    function toHex(rgb) {
      const c = String(rgb || '0 0 0').trim().split(/\s+/).map(Number);
      return `#${[0, 1, 2].map((i) => Math.round(Math.min(1, Math.max(0, c[i] || 0)) * 255).toString(16).padStart(2, '0')).join('')}`;
    }
    const fromHex = (hex) => [1, 3, 5].map((i) => (parseInt(hex.substr(i, 2), 16) / 255).toFixed(3)).join(' ');
    const ICON = {
      close: '<path d="M6 6l12 12M18 6L6 18"/>',
      drop: '<path d="M14.5 5.5l4 4"/><path d="M17.5 3.5a2.1 2.1 0 013 3l-2 2-3-3z"/><path d="M15.5 8.5L7 17l-3 1 1-3 8.5-8.5"/>',
      dir: '<path d="M3.5 7.5a2 2 0 012-2h4l2 2h7a2 2 0 012 2v7.5a2 2 0 01-2 2h-13a2 2 0 01-2-2z"/>',
      image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 16l-5-5-9 8.5"/>',
      video: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M10 9.3v5.4l4.6-2.7z"/>',
    };
    function glyph(name) {
      const s = h('span', 'wp-glyph');
      s.innerHTML = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
      return s;
    }
    function iconButton(name, tip, cls = '') {
      const b = h('button', `wp-icon ${cls}`.trim());
      b.type = 'button';
      b.dataset.tip = tip;
      b.setAttribute('aria-label', tip);
      b.append(glyph(name));
      return b;
    }

    // Cor: uma amostra que abre o seletor embaixo da linha (o do navegador não segue o tema).
    const clamp01 = (x) => Math.min(1, Math.max(0, x));
    function hexToRgb(hex) {
      const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex).trim());
      if (!m) return null;
      const d = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
      return [0, 2, 4].map((i) => parseInt(d.substr(i, 2), 16) / 255);
    }
    const rgbToHex = (c) => `#${c.map((x) => Math.round(clamp01(x) * 255).toString(16).padStart(2, '0')).join('')}`;
    function rgbToHsv(c) {
      const max = Math.max(c[0], c[1], c[2]);
      const d = max - Math.min(c[0], c[1], c[2]);
      let hue = 0;
      if (d) {
        if (max === c[0]) hue = ((c[1] - c[2]) / d + 6) % 6;
        else if (max === c[1]) hue = (c[2] - c[0]) / d + 2;
        else hue = (c[0] - c[1]) / d + 4;
      }
      return { h: hue * 60, s: max ? d / max : 0, v: max };
    }
    function hsvToRgb(x) {
      const f = (n) => { const k = (n + x.h / 60) % 6; return x.v - x.v * x.s * Math.max(0, Math.min(k, 4 - k, 1)); };
      return [f(5), f(3), f(1)];
    }
    function closePicker() {
      if (!openPicker) return;
      openPicker.box.hidden = true;
      openPicker.swatch.setAttribute('aria-expanded', 'false');
      openPicker = null;
    }
    function colorPicker(text, hex, onChange) {
      let hsv = rgbToHsv(hexToRgb(hex) || [0, 0, 0]);
      const swatch = h('button', 'wp-swatch');
      swatch.type = 'button';
      swatch.setAttribute('aria-expanded', 'false');
      const r = row(text, swatch);
      const box = h('div', 'wp-picker');
      box.hidden = true;
      box.id = uid('wp-picker');
      swatch.setAttribute('aria-controls', box.id);
      const sv = h('div', 'wp-sv');
      const svDot = h('span', 'wp-dot');
      const hue = h('div', 'wp-hue');
      const hueDot = h('span', 'wp-dot');
      for (const [el, name] of [[sv, __('Saturação e brilho')], [hue, __('Matiz')]]) {
        el.tabIndex = 0;
        el.setAttribute('role', 'slider');
        el.setAttribute('aria-label', name);
      }
      hue.setAttribute('aria-valuemin', '0');
      hue.setAttribute('aria-valuemax', '360');
      sv.append(svDot);
      hue.append(hueDot);
      const foot = h('div', 'wp-picker-foot');
      const field = h('input');
      field.type = 'text';
      field.maxLength = 7;
      field.spellcheck = false;
      field.setAttribute('aria-label', __('Cor em hexadecimal'));
      foot.append(field);
      if (window.EyeDropper) {
        const drop = iconButton('drop', __('Pegar uma cor da tela'), 'wp-drop');
        drop.addEventListener('click', () => {
          new window.EyeDropper().open().then((res) => {
            const c = hexToRgb(res.sRGBHex);
            if (!c) return;
            hsv = rgbToHsv(c);
            paint();
            send(true);
          }, () => {});
        });
        foot.append(drop);
      }
      box.append(sv, hue, foot);
      r.append(box);
      const currentColor = () => rgbToHex(hsvToRgb(hsv));
      function paint() {
        const c = currentColor();
        box.style.setProperty('--wp-pick-hue', `hsl(${hsv.h}, 100%, 50%)`);
        svDot.style.left = `${hsv.s * 100}%`;
        svDot.style.top = `${(1 - hsv.v) * 100}%`;
        svDot.style.background = c;
        hueDot.style.left = `${(hsv.h / 360) * 100}%`;
        sv.setAttribute('aria-valuetext', `${Math.round(hsv.s * 100)}%, ${Math.round(hsv.v * 100)}%`);
        hue.setAttribute('aria-valuenow', String(Math.round(hsv.h)));
        swatch.style.background = c;
        swatch.setAttribute('aria-label', `${text}: ${c}`);
        if (document.activeElement !== field) field.value = c;
      }
      let raf = 0;
      let sent = hex;
      function send(now) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        const go = () => { raf = 0; const c = currentColor(); if (c !== sent) onChange(sent = c); };
        if (now) go(); else raf = requestAnimationFrame(go);
      }
      function drag(el, move) {
        el.addEventListener('pointerdown', (e) => {
          if (e.button) return;
          e.preventDefault();
          el.focus({ preventScroll: true });
          try { el.setPointerCapture(e.pointerId); } catch { /* sem ponteiro vivo */ }
          const at = (ev) => {
            const b = el.getBoundingClientRect();
            move(clamp01((ev.clientX - b.left) / b.width), clamp01((ev.clientY - b.top) / b.height));
            paint();
            send();
          };
          const up = () => {
            el.removeEventListener('pointermove', at);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            send(true);
          };
          el.addEventListener('pointermove', at);
          el.addEventListener('pointerup', up);
          el.addEventListener('pointercancel', up);
          at(e);
        });
      }
      drag(sv, (x, y) => { hsv.s = x; hsv.v = 1 - y; });
      drag(hue, (x) => { hsv.h = x * 360; });
      function keys(el, step) {
        el.addEventListener('keydown', (e) => {
          const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
          if (!d) return;
          e.preventDefault();
          step(d[0] * (e.shiftKey ? 5 : 1), d[1] * (e.shiftKey ? 5 : 1));
          paint();
          send();
        });
      }
      keys(sv, (dx, dy) => { hsv.s = clamp01(hsv.s + dx * 0.02); hsv.v = clamp01(hsv.v + dy * 0.02); });
      keys(hue, (dx, dy) => { hsv.h = Math.min(360, Math.max(0, hsv.h + (dx || dy) * 2)); });
      field.addEventListener('change', () => {
        const c = hexToRgb(field.value);
        if (c) { hsv = rgbToHsv(c); send(true); }
        field.value = '';
        field.blur();
        paint();
      });
      field.addEventListener('keydown', (e) => { if (e.key === 'Enter') field.blur(); });
      swatch.addEventListener('click', () => {
        const mine = openPicker && openPicker.box === box;
        closePicker();
        if (mine) return;
        box.hidden = false;
        swatch.setAttribute('aria-expanded', 'true');
        openPicker = { box, swatch };
        paint();
        box.scrollIntoView({ block: 'nearest' });
      });
      paint();
      return r;
    }

    // Arquivo ou pasta: o nome do escolhido num botão que abre a janela do Windows.
    function fileRow(p, text) {
      const folder = kindOf(p) === 'directory';
      const pick = h('button', 'wp-file');
      pick.type = 'button';
      const name = h('span', 'wp-file-name');
      pick.append(glyph(folder ? 'dir' : String(p.fileType).toLowerCase() === 'video' ? 'video' : 'image'), name);
      const r = row(text, pick);
      const ctl = h('div', 'wp-file-ctl');
      r.replaceChild(ctl, pick);
      ctl.append(pick);
      const clear = iconButton('close', __('Remover'), 'wp-clear');
      clear.setAttribute('aria-label', __('Remover: {text}', { text }));
      ctl.append(clear);
      function show() {
        const v = picked(p);
        name.textContent = v ? baseName(v) : folder ? __('Escolher pasta') : __('Escolher');
        pick.classList.toggle('wp-empty', !v);
        clear.hidden = !v;
      }
      pick.addEventListener('click', async () => {
        const res = await desktop.wallpaperPick({ kind: folder ? 'directory' : 'file', fileType: p.fileType }).catch(() => null);
        if (!res || !res.path || !current) return;
        setProp(p.key, res.path);
        show();
      });
      clear.addEventListener('click', () => { setProp(p.key, ''); show(); pick.focus(); });
      show();
      return r;
    }

    function control(p) {
      const v = valueOf(p);
      const text = label(p.text);
      switch (kindOf(p)) {
        case 'bool': return row(text, toggle(v, (x) => setProp(p.key, x)));
        case 'slider': {
          const s = slider(p, v, (x) => setProp(p.key, x));
          const r = row(text, s, true);
          r.insertBefore(s.wpValue, s);
          return r;
        }
        case 'combo': {
          const sel = h('select');
          for (const o of p.options || []) {
            const opt = h('option', null, label(o.label));
            opt.value = String(o.value);
            sel.append(opt);
          }
          sel.value = String(v);
          sel.addEventListener('change', () => {
            // números continuam números, como o Wallpaper Engine manda
            const o = (p.options || []).find((x) => String(x.value) === sel.value);
            setProp(p.key, o ? o.value : sel.value);
          });
          return row(text, sel);
        }
        case 'color': return colorPicker(text, toHex(v), (hex) => setProp(p.key, fromHex(hex)));
        case 'textinput': {
          const ti = h('input');
          ti.type = 'text';
          ti.value = v == null ? '' : String(v);
          ti.addEventListener('change', () => setProp(p.key, ti.value));
          return row(text, ti, true);
        }
        case 'text': return text ? h('p', 'wp-text', text) : null;
        case 'file':
        case 'directory': return fileRow(p, text);
        default: return null; // texturas de cena e afins: nada para mostrar aqui
      }
    }
    function group(key, title, cond) {
      const g = { key, title, cond, rows: [], openByDefault: false };
      g.el = h('section', `wp-group${title == null ? ' wp-loose' : ''}`);
      g.body = h('div', 'wp-group-body');
      if (title != null) {
        g.head = h('button', 'wp-group-head');
        g.head.type = 'button';
        g.body.id = uid('wp-group');
        g.head.setAttribute('aria-controls', g.body.id);
        g.head.append(h('span', 'wp-chev'), h('span', null, title));
        g.head.addEventListener('click', () => {
          settings.open[key] = !isOpen(g);
          saveSettings(current.id, settings);
          refreshPanel();
        });
        g.el.append(g.head);
      }
      g.el.append(g.body);
      groups.push(g);
      return g;
    }
    const isOpen = (g) => (g.key in settings.open ? Boolean(settings.open[g.key]) : g.openByDefault);
    function addRow(g, el, cond) {
      g.body.append(el);
      g.rows.push({ el, cond, text: (el.querySelector('label') || el).textContent });
    }
    function refreshPanel() {
      if (!panel) return;
      const vals = values();
      const q = fold(query.trim());
      for (const g of groups) {
        const visible = !g.cond || condition(g.cond, vals);
        const titleHit = Boolean(q) && g.title != null && fold(g.title).includes(q);
        let any = false;
        for (const r of g.rows) {
          let ok = !r.cond || condition(r.cond, vals);
          if (ok && q && !titleHit) ok = fold(r.text).includes(q);
          r.el.hidden = !ok;
          any = any || ok;
        }
        g.el.hidden = !any;
        if (!g.head) continue;
        // Um título que o wallpaper esconde deixa as opções dele à vista, como no Wallpaper Engine.
        g.head.hidden = !visible;
        const open = Boolean(q) || !visible || isOpen(g);
        g.body.hidden = !open;
        g.el.classList.toggle('wp-open', open);
        g.head.setAttribute('aria-expanded', String(open));
      }
    }
    function buildPanel() {
      const w = current;
      groups = [];
      query = '';
      panel = h('aside');
      panel.id = 'wp-panel';
      panel.setAttribute('aria-label', __('Personalizar {title}', { title: w.title }));
      const head = h('header');
      const title = h('div', 'wp-title');
      title.append(h('strong', null, w.title), h('span', null, __('Personalizar')));
      const reset = h('button', 'wp-reset', __('Padrões'));
      reset.type = 'button';
      reset.addEventListener('click', () => {
        settings.props = {};
        saveSettings(w.id, settings);
        if (pickProps().length) post('files', pickedKeys());
        post('props', allProps());
        syncDirs();
        closePanel();
        openPanel();
      });
      const close = iconButton('close', __('Fechar'), 'wp-close');
      close.addEventListener('click', closePanel);
      head.append(title, reset, close);
      panel.append(head);

      const scroll = h('div', 'wp-scroll');
      const general = group('wp', __('Geral'));
      if (w.type === 'video') {
        addRow(general, row(__('Som do vídeo'), toggle(settings.sound, (x) => { settings.sound = x; saveSettings(w.id, settings); applySound(); if (x) play(); })));
        const vol = slider({ min: 0, max: 1, fraction: true, precision: 2 }, settings.volume, (x) => { settings.volume = x; saveSettings(w.id, settings); applySound(); });
        const vr = row(__('Volume'), vol, true);
        vr.insertBefore(vol.wpValue, vol);
        addRow(general, vr);
      } else {
        const fps = h('select');
        for (const [v, name] of FPS) {
          const opt = h('option', null, name);
          opt.value = v;
          fps.append(opt);
        }
        fps.value = settings.fps;
        fps.addEventListener('change', () => {
          settings.fps = fps.value;
          saveSettings(w.id, settings);
          post('general', generalProps());
          post('fps', Number(settings.fps) || 0);
        });
        addRow(general, row(__('Limite de FPS'), fps));
      }
      const dim = slider({ min: 0, max: 90, step: 5, suffix: '%' }, Math.round(settings.dim * 100), (x) => { settings.dim = x / 100; saveSettings(w.id, settings); applyDim(); });
      const dr = row(__('Escurecer'), dim, true);
      dr.insertBefore(dim.wpValue, dim);
      addRow(general, dr);
      let cur = group(null, null);
      let own = 0;
      let sections = 0;
      for (const p of propList(w)) {
        const name = headerTitle(p);
        if (name) { cur = group(`p:${p.key}`, name, p.condition); sections += 1; continue; }
        const el = control(p);
        if (!el) continue;
        addRow(cur, el, p.condition);
        own += 1;
      }
      // Um título sem nada embaixo vira só uma linha de texto.
      for (const g of groups) {
        if (g.head && !g.rows.length) {
          g.head.remove();
          g.head = null;
          g.el.classList.add('wp-loose');
          addRow(g, h('p', 'wp-text', g.title), g.cond);
          sections -= 1;
        }
      }
      if (!own) {
        general.openByDefault = true;
        if (w.type !== 'video') addRow(general, h('p', 'wp-note', __('Este wallpaper não tem opções.')));
      }
      for (const g of groups) scroll.append(g.el);
      // Uma busca quando há muito o que percorrer.
      if (sections >= 2 || own >= 10) {
        const bar = h('div', 'wp-search');
        const input = h('input');
        input.type = 'search';
        input.placeholder = __('Buscar');
        input.setAttribute('aria-label', __('Buscar nas opções'));
        input.spellcheck = false;
        input.addEventListener('input', () => { query = input.value; scroll.scrollTop = 0; refreshPanel(); });
        input.addEventListener('keydown', (e) => {
          if (e.key !== 'Escape' || !input.value) return;
          e.stopPropagation();
          input.value = query = '';
          refreshPanel();
        });
        bar.append(input);
        panel.append(bar);
      }
      panel.append(scroll);
      document.body.append(panel);
      refreshPanel();
    }
    function openPanel() {
      if (!current) return false;
      if (!panel) buildPanel();
      panel.hidden = false;
      panel.querySelector('.wp-close')?.focus({ preventScroll: true });
      return true;
    }
    function closePanel() {
      if (panel) panel.remove();
      panel = null;
      groups = [];
      openPicker = null;
    }
    // Esc fecha o seletor de cor aberto primeiro, depois o painel.
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !panel) return;
      e.stopPropagation();
      if (openPicker) closePicker(); else closePanel();
    }, true);

    // -------------------------------------------------------------------------------------
    // Para a sala e as Configurações
    // -------------------------------------------------------------------------------------
    async function list() {
      const items = await loadCatalog();
      return { dir: folderPath, chosen: store.chosen, running: current && store.chosen === current.id ? current.id : null,
        items: items.map((w) => ({ id: w.id, title: w.title, type: w.type, supported: w.supported, reason: w.reason, preview: w.preview, video: w.type === 'video' && !w.preview ? w.file : null })) };
    }
    async function choose(id) {
      store.chosen = typeof id === 'string' && id ? id : null;
      persist();
      catalogList = null; // lê a pasta de novo (algo pode ter mudado lá)
      await switchTo(store.chosen);
      return list();
    }

    if (store.chosen) sync();
    return {
      list,
      choose,
      get chosen() { return store.chosen; },
      customize: openPanel,
      nowPlaying,
      open: () => desktop.wallpapersOpen(),
    };
  }

  window.WssWallpaper = Object.freeze({ create });
})();

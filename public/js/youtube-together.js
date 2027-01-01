// YouTube juntos na sala (server/youtube.js): o quadro da atividade de alguém, com o player do
// YouTube tocando aqui e acertado pelo estado que vem do servidor. Ninguém transmite o vídeo:
// cada página toca o seu, na mesma posição. O player é o iframe do YouTube controlado por
// mensagens (o mesmo protocolo da API oficial), sem script de fora: a política de segurança
// da sala continua só com os scripts dela.
//
// Quem abriu escolhe o vídeo, avança, mexe na fila e escolhe quem controla junto; qualquer
// pessoa pausa e retoma (clique no vídeo, espaço ou o botão da barra). Volume é de cada um. O mouse
// de todos, o ping, o desenho e as reações por cima do vídeo são os das transmissões (app.js).
//   WssYouTube.create(deps) -> { start(url?), stop(), mine(), ofUser(id), show(id), list(),
//     canQueue() (está vendo um que você controla), watch(url), queue(url), paste(evento) }
// Um vídeo entra pelo campo do quadro, colado em qualquer lugar da sala (Ctrl+V), largado nela
// (arrastado do site do YouTube), pelos botões do link no chat e pelos de um código QR.
//
// Um vídeo que você já tinha começado a ver pergunta se é para continuar de onde parou. As filas
// ficam guardadas no servidor, para você: as últimas que abriu e as que salvou com um nome.
(() => {
  const ORIGIN = 'https://www.youtube-nocookie.com';
  const SEEN_EVERY = 10000; // de quanto em quanto tempo conta ao servidor que está vendo
  const RESUME_MS = 30000; // a pergunta de continuar some sozinha
  const DRIFT = 1.2; // segundos de diferença tolerados tocando (parado: 0.4)
  const AUDIO_KEY = 'wss-yt-audio';
  const HIDDEN_KEY = 'wss-yt-hidden';
  const OPENED_KEY = 'wss-yt-opened'; // os que você abriu com o Abrir sozinho desligado
  const OPEN_KEY = 'wss-yt-open-queue'; // a última escolha de Todos podem adicionar à fila
  const pad = (n) => String(n).padStart(2, '0');
  const clock = (t) => {
    const s = Math.max(0, Math.floor(t || 0));
    const h = Math.floor(s / 3600);
    return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
  };
  const loadJson = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const saveJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem armazenamento */ } };
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- o player (iframe + mensagens) ----------
  function createPlayer(host, { onReady, onInfo, onState, onError, onFail, onApi = () => {} }) {
    const iframe = document.createElement('iframe');
    iframe.className = 'yt-iframe';
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
    // Sem o endereço de origem o YouTube recusa tocar (erro 153); a sala manda só a origem.
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    iframe.setAttribute('aria-label', __('Player do YouTube'));
    iframe.tabIndex = -1;
    let ready = false;
    let pending = [];
    let listen = null;
    let tries = 0;
    const post = (obj) => { try { iframe.contentWindow?.postMessage(JSON.stringify({ ...obj, id: 1, channel: 'widget' }), ORIGIN); } catch { /* fechou */ } };
    const command = (func, args = []) => { if (ready) post({ event: 'command', func, args }); else pending.push([func, args]); };
    function onMessage(e) {
      if (e.source !== iframe.contentWindow || e.origin !== ORIGIN) return;
      let d = e.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
      if (!d || typeof d !== 'object') return;
      if (d.event === 'onReady') {
        if (ready) return;
        ready = true;
        clearInterval(listen);
        post({ event: 'command', func: 'addEventListener', args: ['onStateChange'] });
        post({ event: 'command', func: 'addEventListener', args: ['onError'] });
        post({ event: 'command', func: 'addEventListener', args: ['onApiChange'] });
        for (const [func, args] of pending.splice(0)) post({ event: 'command', func, args });
        onReady();
      } else if (d.event === 'infoDelivery' || d.event === 'initialDelivery') onInfo(d.info && typeof d.info === 'object' ? d.info : {});
      else if (d.event === 'apiInfoDelivery') onApi(d.info && typeof d.info === 'object' ? d.info : {});
      else if (d.event === 'onStateChange') onState(Number(d.info));
      else if (d.event === 'onError') onError(Number(d.info));
    }
    window.addEventListener('message', onMessage);
    // O player só responde depois de ouvir "listening"; até 10 s tentando.
    iframe.addEventListener('load', () => {
      clearInterval(listen);
      tries = 0;
      listen = setInterval(() => {
        if (ready) { clearInterval(listen); return; }
        if (++tries > 40) { clearInterval(listen); onFail(); return; }
        post({ event: 'listening' });
      }, 250);
    });
    function open(videoId, start) {
      ready = false;
      pending = [];
      const q = new URLSearchParams({ enablejsapi: '1', controls: '0', disablekb: '1', fs: '0', rel: '0', playsinline: '1', iv_load_policy: '3',
        cc_load_policy: '0', hl: WssI18n.locale(), start: String(Math.max(0, Math.floor(start || 0))), origin: location.origin });
      iframe.src = `${ORIGIN}/embed/${encodeURIComponent(videoId)}?${q}`;
    }
    host.append(iframe);
    return {
      iframe,
      open,
      command,
      get ready() { return ready; },
      destroy() { clearInterval(listen); window.removeEventListener('message', onMessage); iframe.remove(); },
    };
  }

  function create(deps) {
    const { socket, el, icon, iconButton, setIcon, avatar, popup, toast, serverNow, me, people } = deps;
    const views = new Map(); // id da atividade -> quadro
    const hidden = new Set(loadJson(HIDDEN_KEY, []).filter((x) => typeof x === 'string').slice(-20));
    const opened = new Set(loadJson(OPENED_KEY, []).filter((x) => typeof x === 'string').slice(-20));
    let audio = { volume: 100, muted: false, captions: false, ...loadJson(AUDIO_KEY, {}) };
    const myId = () => me()?.id || null;
    const ask = (event, msg) => new Promise((resolve) => socket.timeout(8000).emit(event, msg, (err, res) => resolve(err ? { error: __('O servidor não respondeu. Tente de novo.') } : res || {})));
    const fail = (res) => { if (res?.error) toast(res.error); return !res?.error; };

    const expected = (st) => {
      if (!st.video) return 0;
      const p = st.playing ? st.pos + (serverNow() - st.at) / 1000 : st.pos;
      return st.video.duration ? Math.min(Math.max(0, p), st.video.duration) : Math.max(0, p);
    };
    const isOwner = (st) => st.owner && st.owner === myId();
    const canControl = (st) => isOwner(st) || (st.controllers || []).includes(myId());
    const canAdd = (st) => canControl(st) || Boolean(st.openQueue); // pôr na fila

    // ---------- o quadro ----------
    function build(st) {
      const label = st.owner === myId() ? __('Você') : st.ownerName;
      const base = deps.createTile(st.ownerName, label);
      const { tile, media, bar } = base;
      tile.classList.add('tile-yt');
      tile.dataset.order = `yt:${st.ownerName.toLowerCase()}`;
      tile.dataset.owner = st.ownerName;
      base.video.remove();
      const who = bar.querySelector('.tile-who');
      who.querySelector('.live-badge')?.remove();
      who.querySelector('.tile-uptime')?.remove();
      const tag = el('span', 'tag tag-yt');
      tag.append(icon('youtube'), el('span', null, 'YouTube'));
      who.append(tag);
      const awayTag = el('span', 'tag tag-away', __('reconectando'));
      awayTag.hidden = true;
      who.append(awayTag);

      const frame = el('div', 'yt-frame');
      // Por cima do player: o clique pausa e retoma para todos; dois cliques, tela cheia.
      const shield = el('div', 'yt-shield');
      shield.tabIndex = 0;
      shield.setAttribute('role', 'button');
      shield.setAttribute('aria-label', __('Pausar ou retomar para todos'));
      const top = el('div', 'yt-top');
      const title = el('span', 'yt-title');
      top.append(title);
      const flash = el('div', 'yt-flash');
      const notice = el('div', 'yt-notice');
      notice.hidden = true;
      const blocked = el('button', 'yt-blocked');
      blocked.type = 'button';
      blocked.append(icon('play'), el('span', null, __('Clique para assistir')));
      blocked.hidden = true;
      const progress = el('div', 'yt-progress');
      const loaded = el('div', 'yt-progress-load');
      const fill = el('div', 'yt-progress-fill');
      const knob = el('div', 'yt-progress-knob');
      progress.append(loaded, fill, knob);
      const empty = el('div', 'yt-empty');
      const queuePanel = el('div', 'yt-queue');
      queuePanel.hidden = true;
      const resume = el('div', 'yt-resume');
      resume.hidden = true;
      media.prepend(frame);
      media.append(shield, top, flash, notice, blocked, progress, empty, queuePanel, resume);

      const btnPlay = iconButton('play', __('Reproduzir'));
      btnPlay.classList.add('yt-play-btn');
      const time = el('span', 'yt-time');
      const btnNext = iconButton('skipNext', __('Próximo da fila'));
      const btnQueue = iconButton('list', __('Fila'));
      btnQueue.classList.add('yt-queue-btn');
      btnQueue.setAttribute('aria-expanded', 'false');
      const queueCount = el('span', 'yt-queue-count');
      btnQueue.append(queueCount);
      const actions = el('div', 'tile-actions');
      actions.append(btnPlay, time, btnNext, btnQueue);
      const audioBox = el('div', 'tile-audio');
      const btnMute = iconButton('volume', __('Silenciar'));
      const slider = el('input', 'volume');
      slider.type = 'range';
      slider.min = '0';
      slider.max = '100';
      slider.setAttribute('aria-label', __('Volume do YouTube'));
      audioBox.append(btnMute, slider);
      const btnPin = iconButton('pin', __('Fixar em destaque'));
      btnPin.classList.add('pin-btn');
      const btnFull = iconButton('maximize', __('Tela cheia'));
      btnFull.classList.add('full-btn');
      const btnMore = iconButton('more', __('Mais opções'));
      btnMore.classList.add('more-btn');
      btnMore.setAttribute('aria-haspopup', 'menu');
      const btnClose = iconButton('close', __('Parar de assistir'));
      btnClose.classList.add('close-btn');
      const end = el('div', 'tile-end');
      end.append(btnPin, btnFull, btnMore, btnClose);
      bar.append(actions, audioBox, end);

      const v = { id: st.id, state: st, tile, media, fx: base.fx, bar, actions, status: base.status, frame, shield, title, flash, notice, blocked, progress, loaded, fill, knob, empty, queuePanel, resume,
        btnPlay, time, btnNext, btnQueue, queueCount, btnMute, slider, btnPin, btnFull, btnMore, btnClose, awayTag,
        key: `yt:${st.id}`, pinShown: null, player: null, info: { at: 0 }, loadedId: null, seekedAt: 0, playAskedAt: 0,
        metaSent: null, endedSent: null, lastSeen: null, dragging: null, emptyKind: null, failed: false,
        offers: [], seenAt: 0, seenVideo: null, saved: { queues: [], current: null }, queueTab: 'queue', naming: false };

      // Pausar e retomar: qualquer pessoa.
      const toggle = () => {
        const s = v.state;
        if (!s.video) return;
        if (!v.blocked.hidden) { unblock(v); return; }
        const playing = s.playing;
        showFlash(v, playing ? 'pause' : 'play');
        if (playing) ask('yt:pause', { id: v.id, pos: localTime(v) }).then(fail);
        else ask('yt:play', { id: v.id }).then(fail);
      };
      v.toggle = toggle;
      btnPlay.addEventListener('click', toggle);
      let clickTimer = null;
      // Alt + clique ou arrastar (no toque, segurar) marca o vídeo em vez de pausar (app.js).
      const marking = (e) => e.altKey || performance.now() - (v.markedAt ?? -1000) < 400;
      shield.addEventListener('click', (e) => {
        if (marking(e)) return;
        clearTimeout(clickTimer);
        clickTimer = setTimeout(toggle, 220); // espera para ver se não é um duplo clique
      });
      shield.addEventListener('dblclick', (e) => { if (marking(e)) return; clearTimeout(clickTimer); deps.toggleFullscreen(v); });
      shield.addEventListener('contextmenu', (e) => { e.preventDefault(); if (e.pointerType !== 'touch') openMenu(v, e); });
      blocked.addEventListener('click', () => unblock(v));
      btnNext.addEventListener('click', () => ask('yt:next', { id: v.id }).then(fail));
      btnQueue.addEventListener('click', () => setQueueOpen(v, queuePanel.hidden));
      btnPin.addEventListener('click', () => deps.togglePin(v));
      btnFull.addEventListener('click', () => deps.toggleFullscreen(v));
      btnMore.addEventListener('click', (e) => { e.stopPropagation(); openMenu(v, e, btnMore); });
      btnClose.addEventListener('click', () => {
        if (isOwner(v.state)) leave(v);
        else hide(v.id);
      });
      btnMute.addEventListener('click', () => {
        audio.muted = !audio.muted;
        if (!audio.muted && audio.volume === 0) audio.volume = 50;
        saveAudio();
      });
      slider.addEventListener('input', () => {
        audio.volume = Number(slider.value);
        audio.muted = audio.volume === 0;
        saveAudio();
      });
      // A barra de progresso: quem controla clica ou arrasta para ir a outro ponto.
      progress.addEventListener('pointerdown', (e) => {
        if (!canControl(v.state) || !v.state.video || e.button !== 0) return;
        e.preventDefault();
        progress.setPointerCapture(e.pointerId);
        const at = (ev) => {
          const r = progress.getBoundingClientRect();
          return Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * (v.state.video.duration || duration(v));
        };
        v.dragging = at(e);
        paintProgress(v);
        const move = (ev) => { v.dragging = at(ev); paintProgress(v); };
        const up = (ev) => {
          progress.removeEventListener('pointermove', move);
          progress.removeEventListener('pointerup', up);
          progress.removeEventListener('pointercancel', up);
          const to = ev.type === 'pointercancel' ? null : at(ev);
          v.dragging = null;
          if (to !== null && Number.isFinite(to)) ask('yt:seek', { id: v.id, pos: to }).then(fail);
        };
        progress.addEventListener('pointermove', move);
        progress.addEventListener('pointerup', up);
        progress.addEventListener('pointercancel', up);
      });
      shield.addEventListener('keydown', (e) => {
        if (e.key === ' ' || e.key === 'Enter' || e.key === 'k' || e.key === 'K') { e.preventDefault(); toggle(); }
      });
      views.set(st.id, v);
      deps.register(v);
      return v;
    }

    function saveAudio() {
      saveJson(AUDIO_KEY, audio);
      for (const v of views.values()) applyAudio(v);
    }
    function applyAudio(v) {
      const vol = Math.round(audio.volume);
      v.slider.value = String(audio.muted ? 0 : vol);
      v.slider.style.setProperty('--fill', `${audio.muted ? 0 : vol}%`);
      setIcon(v.btnMute, audio.muted || vol === 0 ? 'volumeX' : 'volume', audio.muted ? __('Ativar som') : __('Silenciar'));
      v.btnMute.classList.toggle('is-muted', audio.muted);
      if (!v.player) return;
      v.player.command('setVolume', [vol]);
      v.player.command(audio.muted ? 'mute' : 'unMute');
    }

    // Legendas: cada um escolhe (o YouTube liga sozinho pela região).
    // Legendas. Desligar é tirar a faixa; depois disso, só carregar o módulo de novo não a traz de
    // volta: para ligar, escolhe uma das que o vídeo tem (o player manda a lista, onCaptionTracks).
    function applyCaptions(v) {
      if (!v.player) return;
      if (!audio.captions) {
        v.captionsAsk = null;
        if (v.tracks) v.tracks.now = null;
        v.player.command('setOption', ['captions', 'track', {}]);
        v.player.command('unloadModule', ['captions']);
        return;
      }
      v.captionsAsk = null;
      v.player.command('loadModule', ['captions']);
      pickCaptions(v);
      // O módulo leva um instante para carregar e ignora a faixa pedida antes disso.
      for (const ms of [500, 1500]) setTimeout(() => pickCaptions(v), ms);
    }
    // A língua do app, a que o próprio vídeo usa por padrão, inglês ou a primeira. As que alguém
    // escreveu antes das automáticas (asr) da mesma língua.
    function pickCaptions(v) {
      const video = v.state.video?.id;
      const list = v.tracks?.video === video ? v.tracks.list : [];
      if (!audio.captions || !list.length || !v.player) return;
      const base = (code) => String(code || '').toLowerCase().split('-')[0];
      const sorted = [...list].sort((a, b) => (a.kind === 'asr') - (b.kind === 'asr'));
      const lang = WssI18n.locale();
      const track = sorted.find((t) => t.languageCode === lang) || sorted.find((t) => base(t.languageCode) === base(lang))
        || sorted.find((t) => t.languageCode === v.tracks.first) || sorted.find((t) => base(t.languageCode) === 'en') || sorted[0];
      if (v.captionsAsk?.video !== video) v.captionsAsk = { video, tries: 0 };
      if (v.tracks.now === track.languageCode || v.captionsAsk.tries >= 6) return;
      v.captionsAsk.tries += 1;
      v.player.command('setOption', ['captions', 'track', track]);
    }
    function onCaptionTracks(v, info) {
      const c = info.captions;
      if (!c || !Array.isArray(c.tracklist)) return;
      const list = c.tracklist.filter((t) => t && typeof t.languageCode === 'string').slice(0, 200);
      const video = v.state.video?.id;
      v.tracks = { video, list, first: v.tracks?.video === video ? v.tracks.first : c.track?.languageCode || null, now: c.track?.languageCode || null };
      pickCaptions(v);
    }
    const duration = (v) => v.state.video?.duration || Number(v.info.duration) || 0;
    // A posição do player daqui: a última que ele mandou, mais o tempo desde então (tocando).
    function localTime(v) {
      if (!Number.isFinite(v.info.currentTime)) return expected(v.state);
      const playing = v.info.playerState === 1;
      return v.info.currentTime + (playing ? (performance.now() - v.info.at) / 1000 : 0);
    }

    function showFlash(v, what) {
      v.flash.replaceChildren(icon(what));
      v.flash.classList.remove('is-on');
      void v.flash.offsetWidth;
      if (!reduced()) v.flash.classList.add('is-on');
    }
    function showNotice(v, text) {
      v.notice.textContent = text;
      v.notice.hidden = false;
      v.notice.classList.remove('is-on');
      void v.notice.offsetWidth;
      v.notice.classList.add('is-on');
      clearTimeout(v.noticeTimer);
      v.noticeTimer = setTimeout(() => { v.notice.hidden = true; }, 2600);
    }

    function unblock(v) {
      v.blocked.hidden = true;
      v.playAskedAt = performance.now();
      v.player?.command('playVideo');
    }

    function setQueueOpen(v, open) {
      v.queuePanel.hidden = !open;
      v.btnQueue.setAttribute('aria-expanded', String(open));
      v.btnQueue.classList.toggle('active', open);
      v.naming = false;
      if (open) { v.queueTab = 'queue'; renderQueue(v); loadSaved(v); v.queuePanel.querySelector('input')?.focus({ preventScroll: true }); }
    }

    // ---------- continuar de onde parou ----------
    // Pôr um vídeo: a resposta traz o ponto em que você parou nele, se já tinha começado a ver.
    async function load(v, url, queue) {
      const res = await ask('yt:load', { id: v.id, url, queue });
      offerResume(v, res.resume);
      return res;
    }
    function offerResume(v, resume) {
      if (!resume?.uid || !v) return;
      v.offers.push(resume);
      renderResume(v);
    }
    const offered = (v, offer) => (v.state.video?.uid === offer.uid ? v.state.video : v.state.queue.find((q) => q.uid === offer.uid)) || null;
    function renderResume(v) {
      v.offers = v.offers.filter((o) => offered(v, o)); // saiu da fila ou já passou
      const offer = v.offers[0];
      if (!offer) { clearTimeout(v.resumeTimer); v.resume.hidden = true; v.resumeShown = null; return; }
      const item = offered(v, offer);
      const title = item === v.state.video ? '' : item.title || '';
      if (v.resumeShown !== offer.uid) {
        v.resumeShown = offer.uid;
        const answer = (yes) => {
          v.offers = v.offers.filter((o) => o !== offer);
          renderResume(v);
          if (yes) ask('yt:resume', { id: v.id, uid: offer.uid }).then(fail);
        };
        const go = el('button', 'btn btn-primary btn-small', __('Continuar'));
        go.type = 'button';
        go.addEventListener('click', () => answer(true));
        const no = el('button', 'btn btn-small', __('Do começo'));
        no.type = 'button';
        no.addEventListener('click', () => answer(false));
        const text = el('div', 'yt-resume-text');
        text.append(el('small'), el('b', null, __('Continuar assistindo de {time}?', { time: clock(offer.pos) })));
        const buttons = el('div', 'yt-resume-actions');
        buttons.append(go, no);
        v.resume.replaceChildren(text, buttons);
        v.resume.hidden = false;
        clearTimeout(v.resumeTimer);
        v.resumeTimer = setTimeout(() => answer(false), RESUME_MS);
      }
      v.resume.querySelector('small').textContent = title;
    }
    // Está vendo: o servidor guarda o ponto do vídeo para você. Com a pergunta aberta, ainda não.
    function tellSeen(v) {
      const video = v.state.video;
      const state = v.info.playerState;
      if (!video || !v.player?.ready || v.loadedId !== video.id || v.offers.some((o) => o.uid === video.uid)) return;
      if (v.state.playing ? state !== 1 && state !== 3 : ![0, 2, 5].includes(state)) return; // parado: no fim, pausado ou pronto
      if (v.seenVideo === video.uid && performance.now() - v.seenAt < SEEN_EVERY) return;
      v.seenVideo = video.uid;
      v.seenAt = performance.now();
      socket.emit('yt:seen', { id: v.id, video: video.uid });
    }

    // ---------- as filas guardadas ----------
    async function savedAsk(v, event, msg = {}) {
      const res = await ask(event, { id: v.id, ...msg });
      if (res.ok) { v.saved = { queues: res.queues || [], current: res.current || null }; renderQueue(v); renderContinue(v); }
      return res;
    }
    const loadSaved = (v) => savedAsk(v, 'yt:saved');
    const currentSaved = (v) => v.saved.queues.find((q) => q.id === v.saved.current) || null;
    // As que dá para continuar: a recente que está tocando aqui é a própria fila da tela.
    const otherSaved = (v) => v.saved.queues.filter((q) => q.id !== v.saved.current);
    async function playSaved(v, q) {
      const res = await savedAsk(v, 'yt:saved-play', { saved: q.id });
      if (fail(res)) { v.offers = []; renderResume(v); setTab(v, 'queue'); }
    }
    function setTab(v, tab) { v.queueTab = tab; v.naming = false; renderQueue(v); }

    function thumbOf(id) {
      const thumb = el('img');
      thumb.alt = '';
      thumb.loading = 'lazy';
      thumb.referrerPolicy = 'no-referrer';
      thumb.addEventListener('error', () => thumb.classList.add('is-missing'), { once: true });
      thumb.src = `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
      return thumb;
    }
    // Uma fila guardada: a imagem do vídeo em que parou, o nome e onde ficou.
    function savedText(q) {
      const over = q.index >= q.total;
      const where = [];
      if (q.total > 1) where.push(over ? __n(q.total, '{n} vídeo', '{n} vídeos', { n: q.total }) : __('Vídeo {n} de {total}', { n: q.index + 1, total: q.total }));
      if (!over && q.pos >= 1) where.push(q.duration && q.total === 1 ? `${clock(q.pos)} / ${clock(q.duration)}` : clock(q.pos));
      const text = el('span', 'yt-queue-text');
      text.append(el('span', 'yt-queue-name', q.name || q.title || __('Vídeo do YouTube')), el('small', null, where.join(' · ')));
      const shot = el('span', 'yt-queue-shot');
      shot.append(thumbOf(q.video));
      if (q.duration && q.pos) {
        const line = el('i');
        line.style.width = `${Math.min(100, (q.pos / q.duration) * 100)}%`;
        shot.append(line);
      }
      return [shot, text];
    }

    // O formulário de link: no vazio (tocar agora) e na fila (adicionar).
    function linkForm(v, { queue, placeholder, button }) {
      const form = el('form', 'yt-link');
      const input = el('input');
      input.type = 'text';
      input.placeholder = placeholder;
      input.setAttribute('aria-label', placeholder);
      input.autocomplete = 'off';
      input.spellcheck = false;
      const go = el('button', 'btn btn-primary', button);
      go.type = 'submit';
      form.append(input, go);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const url = input.value.trim();
        if (!url) { input.focus(); return; }
        go.disabled = true;
        const res = await load(v, url, queue);
        go.disabled = false;
        if (!fail(res)) { input.select(); return; }
        input.value = '';
      });
      // Colar um link já manda (no vazio: começa na hora).
      input.addEventListener('paste', () => setTimeout(() => { if (window.WssYouTubeLink.link(input.value)) form.requestSubmit(); }, 0));
      return form;
    }

    function renderEmpty(v) {
      const st = v.state;
      const kind = st.video ? 'none' : canControl(st) ? 'control' : canAdd(st) ? 'add' : 'wait';
      v.tile.classList.toggle('yt-is-empty', !st.video);
      if (kind === v.emptyKind && kind !== 'wait') return;
      v.emptyKind = kind;
      v.empty.hidden = kind === 'none';
      if (kind === 'none') { v.empty.replaceChildren(); return; }
      const mark = el('span', 'yt-empty-mark');
      mark.append(icon('youtube'));
      if (kind !== 'wait') {
        v.empty.replaceChildren(mark, el('p', 'yt-empty-title', __('O que vamos assistir?')),
          linkForm(v, { queue: kind === 'add', placeholder: __('Cole o link de um vídeo do YouTube'), button: __('Assistir') }));
        if (kind === 'control') loadSaved(v);
      } else {
        v.empty.replaceChildren(mark, el('p', 'yt-empty-title', __('Esperando {ownerName} escolher um vídeo', { ownerName: st.ownerName })));
      }
    }

    // Sem vídeo ainda: as filas que você pode continuar, embaixo do campo do link.
    function renderContinue(v) {
      v.empty.querySelector('.yt-continue')?.remove();
      const list = otherSaved(v).slice(0, 6);
      if (v.emptyKind !== 'control' || !list.length) return;
      const box = el('div', 'yt-continue');
      box.append(el('p', 'yt-continue-title', __('Continuar assistindo')));
      for (const q of list) {
        const row = el('button', 'yt-queue-item');
        row.type = 'button';
        row.append(...savedText(q));
        row.addEventListener('click', () => playSaved(v, q));
        box.append(row);
      }
      v.empty.append(box);
    }

    // A aba Salvas: as com nome e, embaixo, as últimas que você abriu.
    function savedList(v) {
      const list = el('ol', 'yt-queue-list');
      const all = v.saved.queues.filter((q) => q.name || q.id !== v.saved.current);
      const row = (q) => {
        const li = el('li', q.id === v.saved.current ? 'yt-queue-item is-now' : 'yt-queue-item');
        li.append(...savedText(q));
        if (q.id !== v.saved.current) {
          const go = iconButton('play', __('Continuar'));
          go.addEventListener('click', () => playSaved(v, q));
          li.append(go);
        }
        const remove = iconButton('trash', __('Apagar'));
        const run = () => savedAsk(v, 'yt:saved-remove', { saved: q.id }).then(fail);
        if (window.WssMotion?.hold) window.WssMotion.hold(remove, { ms: 900, hint: __('Segure para apagar'), onConfirm: run });
        else remove.addEventListener('click', run);
        li.append(remove);
        return li;
      };
      const named = all.filter((q) => q.name), recent = all.filter((q) => !q.name);
      list.append(...named.map(row));
      if (recent.length) list.append(el('li', 'yt-queue-sub', __('Recentes')), ...recent.map(row));
      return { list, empty: !all.length };
    }
    // Dar um nome à fila: fica na sua lista até você apagar.
    function nameForm(v) {
      const form = el('form', 'yt-link yt-queue-naming');
      const input = el('input');
      input.type = 'text';
      input.maxLength = 60;
      input.placeholder = __('Nome da fila');
      input.setAttribute('aria-label', __('Nome da fila'));
      input.autocomplete = 'off';
      input.value = currentSaved(v)?.name || '';
      const go = el('button', 'btn btn-primary', __('Salvar'));
      go.type = 'submit';
      form.append(input, go);
      input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); v.naming = false; renderQueue(v); } });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!input.value.trim()) { input.focus(); return; }
        go.disabled = true;
        const res = await ask('yt:save', { id: v.id, name: input.value });
        go.disabled = false;
        if (!fail(res)) return;
        v.naming = false;
        v.saved = { queues: res.queues || [], current: res.current || null };
        renderQueue(v);
        showNotice(v, __('Fila salva.')); // no quadro: um aviso da sala cobriria as abas
      });
      return form;
    }

    function renderQueue(v) {
      if (v.queuePanel.hidden) return;
      const st = v.state;
      const control = canControl(st), add = canAdd(st);
      // O campo de adicionar fica o mesmo (não perde o que está sendo digitado).
      if (add && !v.queueForm) v.queueForm = linkForm(v, { queue: true, placeholder: __('Cole um link do YouTube'), button: __('Adicionar') });
      if (!control) v.queueTab = 'queue';
      const head = el('div', 'yt-queue-head');
      const tabs = el('div', 'yt-queue-tabs');
      tabs.setAttribute('role', 'tablist');
      for (const [tab, label] of [['queue', __('Fila')], ...(control ? [['saved', __('Salvas')]] : [])]) {
        const b = el('button', 'yt-queue-tab', label);
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', String(v.queueTab === tab));
        b.addEventListener('click', () => { setTab(v, tab); if (tab === 'saved') loadSaved(v); });
        tabs.append(b);
      }
      head.append(tabs);
      const mineNow = currentSaved(v);
      if (st.video && v.queueTab === 'queue') {
        const save = iconButton('bookmark', mineNow?.name ? __('Salva como {name}', { name: mineNow.name }) : __('Salvar fila'));
        save.classList.add('yt-queue-save');
        save.classList.toggle('is-saved', Boolean(mineNow?.name));
        save.addEventListener('click', () => { v.naming = !v.naming; renderQueue(v); v.queuePanel.querySelector('.yt-queue-naming input')?.select(); });
        head.append(save);
      }
      const close = iconButton('close', __('Fechar a fila'));
      close.addEventListener('click', () => setQueueOpen(v, false));
      head.append(close);
      if (v.queueTab === 'saved') {
        const { list, empty } = savedList(v);
        for (const node of [...v.queuePanel.children]) node.remove();
        v.queuePanel.append(head, list);
        if (empty) v.queuePanel.append(el('p', 'yt-queue-empty', __('Nenhuma fila salva.')));
        return;
      }
      // O campo do nome também fica o mesmo enquanto a pessoa digita.
      if (!v.naming || !st.video) { v.naming = false; v.nameForm = null; } else v.nameForm ||= nameForm(v);
      const list = el('ol', 'yt-queue-list');
      const item = (entry, { now = false } = {}) => {
        const li = el('li', now ? 'yt-queue-item is-now' : 'yt-queue-item');
        const text = el('span', 'yt-queue-text');
        text.append(el('span', 'yt-queue-name', entry.title || __('Vídeo do YouTube')));
        if (now) text.append(el('small', null, __('Tocando agora')));
        else if (entry.start) text.append(el('small', null, __('A partir de {time}', { time: clock(entry.start) })));
        li.append(thumbOf(entry.id), text);
        if (!now && control) {
          const playNow = iconButton('play', __('Tocar agora'));
          playNow.addEventListener('click', () => ask('yt:queue', { id: v.id, op: 'play', uid: entry.uid }).then(fail));
          const remove = iconButton('close', __('Tirar da fila'));
          remove.addEventListener('click', () => ask('yt:queue', { id: v.id, op: 'remove', uid: entry.uid }).then(fail));
          li.append(playNow, remove);
        }
        return li;
      };
      if (st.video) list.append(item(st.video, { now: true }));
      for (const entry of st.queue) list.append(item(entry));
      const parts = [head, list];
      if (!st.queue.length) parts.push(el('p', 'yt-queue-empty', add ? __('Nada na fila. Cole um link para tocar depois deste.') : __('Nada na fila.')));
      for (const node of [...v.queuePanel.children]) if (node !== v.queueForm && node !== v.nameForm) node.remove();
      // Sem tirar do lugar o campo que está com o foco.
      if (v.nameForm && v.nameForm.parentNode !== v.queuePanel) v.queuePanel.prepend(v.nameForm);
      if (v.nameForm) { v.nameForm.before(head); v.nameForm.after(...parts.slice(1)); } else v.queuePanel.prepend(...parts);
      if (add && v.queueForm.parentNode !== v.queuePanel) v.queuePanel.append(v.queueForm);
      if (!add && v.queueForm) { v.queueForm.remove(); v.queueForm = null; }
    }

    function paintProgress(v) {
      const total = duration(v);
      const now = v.dragging ?? (v.state.video ? (v.player?.ready && Number.isFinite(v.info.currentTime) ? localTime(v) : expected(v.state)) : 0);
      const f = total ? Math.min(1, Math.max(0, now / total)) : 0;
      v.fill.style.transform = `scaleX(${f})`;
      v.knob.style.left = `${f * 100}%`;
      v.loaded.style.transform = `scaleX(${Math.min(1, Math.max(0, Number(v.info.videoLoadedFraction) || 0))})`;
      v.time.textContent = v.state.video ? `${clock(now)} / ${total ? clock(total) : '--:--'}` : '';
    }

    function render(v) {
      const st = v.state;
      const control = canControl(st);
      v.tile.classList.toggle('yt-can-control', control);
      v.tile.classList.toggle('is-paused', Boolean(st.video) && !st.playing);
      v.title.textContent = st.video ? (st.video.title || v.info.videoData?.title || '') : '';
      v.awayTag.hidden = !st.away;
      setIcon(v.btnPlay, st.playing ? 'pause' : 'play', st.playing ? __('Pausar') : __('Reproduzir'));
      v.btnPlay.disabled = !st.video;
      v.btnNext.hidden = !control || !st.queue.length;
      v.btnQueue.hidden = !canAdd(st) && !st.queue.length;
      v.queueCount.textContent = st.queue.length ? String(st.queue.length) : '';
      v.progress.classList.toggle('is-seekable', control && Boolean(st.video));
      v.progress.hidden = !st.video;
      // Quem fez a última coisa (a não ser você): "Bia pausou".
      if (st.last && st.last.at !== v.lastSeen) {
        const first = v.lastSeen === null;
        v.lastSeen = st.last.at;
        const name = st.last.name;
        const what = { play: __('{name} retomou', { name }), pause: __('{name} pausou', { name }), seek: __('{name} mudou a posição', { name }), load: __('{name} trocou o vídeo', { name }),
          next: __('{name} pulou para o próximo', { name }), queue: __('{name} pôs um vídeo na fila', { name }), saved: __('{name} abriu uma fila salva', { name }), host: __('{name} controla o YouTube agora', { name }) }[st.last.what];
        if (!first && st.last.what === 'saved' && !v.queuePanel.hidden) loadSaved(v);
        if (!first && what && st.last.by !== myId()) {
          showNotice(v, what);
          if (st.last.what === 'play' || st.last.what === 'pause') showFlash(v, st.last.what);
        }
      }
      renderEmpty(v);
      renderQueue(v);
      renderResume(v);
      paintProgress(v);
      applyAudio(v);
    }

    // ---------- acertar o player daqui com o estado da sala ----------
    function sync(v) {
      const st = v.state;
      if (!st.video) {
        if (v.player) { v.player.destroy(); v.player = null; v.loadedId = null; v.info = { at: 0 }; }
        v.blocked.hidden = true;
        return;
      }
      const want = expected(st);
      // Recomeçou (ou voltou para trás): o fim pode ser avisado de novo.
      if (st.video.duration && want < st.video.duration - 2) { v.endedSent = null; v.endedState = null; }
      if (!v.player) {
        v.player = createPlayer(v.frame, {
          onReady: () => { applyAudio(v); v.loadedId = st.video.id; sync(v); },
          onInfo: (info) => onInfo(v, info),
          onState: (state) => onState(v, state),
          onError: (code) => onPlayerError(v, code),
          onApi: (info) => onCaptionTracks(v, info),
          onFail: () => { v.failed = true; deps.setStatus(v, __('Não foi possível abrir o player do YouTube. Confira a internet e recarregue a página.')); },
        });
        v.player.open(st.video.id, want);
        v.loadedId = st.video.id;
        v.info = { at: 0 };
        return;
      }
      if (!v.player.ready) return;
      if (v.loadedId !== st.video.id) {
        v.loadedId = st.video.id;
        v.info = { at: 0 };
        v.endedSent = null;
        v.endedState = null;
        v.metaSent = null;
        deps.setStatus(v, '');
        v.player.command(st.playing ? 'loadVideoById' : 'cueVideoById', [{ videoId: st.video.id, startSeconds: want }]);
        v.seekedAt = performance.now();
        v.playAskedAt = performance.now();
        return;
      }
      const state = v.info.playerState;
      // Longe demais da posição da sala: pula para ela (dando um tempo depois de cada pulo).
      // Antes do play: um vídeo que tinha acabado volta para o ponto certo e só então toca.
      if (Number.isFinite(v.info.currentTime) && performance.now() - v.seekedAt > 1500 && state !== 3) {
        const drift = localTime(v) - want;
        if (Math.abs(drift) > (st.playing ? DRIFT : 0.4)) {
          v.player.command('seekTo', [want, true]);
          v.info.currentTime = want;
          v.info.at = performance.now();
          v.seekedAt = performance.now();
        }
      }
      if (st.playing) {
        if (state !== 1 && state !== 3 && v.blocked.hidden) {
          if (performance.now() - v.playAskedAt > 1500) { v.playAskedAt = performance.now(); v.player.command('playVideo'); }
        }
      } else if (state === 1 || state === 3) v.player.command('pauseVideo');
    }
    function onInfo(v, info) {
      const st = v.state;
      if (info.videoData && info.videoData.video_id && st.video && info.videoData.video_id !== st.video.id) return; // anúncio ou o anterior
      if (Number.isFinite(info.currentTime)) {
        if (v.errorShown && v.info.playerState === 1 && info.currentTime > (v.info.currentTime || 0)) { v.errorShown = false; deps.setStatus(v, ''); }
        v.info.currentTime = info.currentTime;
        v.info.at = performance.now();
      }
      if (Number.isFinite(info.playerState)) v.info.playerState = info.playerState;
      if (Number.isFinite(info.duration) && info.duration > 0) v.info.duration = info.duration;
      if (Number.isFinite(info.videoLoadedFraction)) v.info.videoLoadedFraction = info.videoLoadedFraction;
      if (info.videoData) v.info.videoData = info.videoData;
      // O título e a duração para a sala (uma vez por vídeo).
      const title = v.info.videoData?.title || '';
      if (st.video && v.metaSent !== st.video.id && v.info.duration && (!st.video.duration || (!st.video.title && title))) {
        v.metaSent = st.video.id;
        socket.emit('yt:meta', { id: v.id, video: st.video.id, title, duration: v.info.duration });
      }
      if (!v.title.textContent && v.info.videoData?.title) v.title.textContent = v.info.videoData.title;
    }
    function onState(v, state) {
      v.info.playerState = state;
      const st = v.state;
      if (state === 1) {
        v.blocked.hidden = true;
        clearTimeout(v.errorTimer);
        if (v.errorShown) { v.errorShown = false; deps.setStatus(v, ''); }
        // O módulo das legendas carrega logo depois de começar: aplica agora e de novo em seguida.
        if (v.captionsFor !== st.video?.id) { v.captionsFor = st.video?.id; applyCaptions(v); setTimeout(() => applyCaptions(v), 1500); }
      }
      if (state === 0 && st.video && v.endedState !== st.video.id) {
        v.endedState = st.video.id;
        socket.emit('yt:ended', { id: v.id, video: st.video.id });
      }
    }
    // Um erro do player só aparece se o vídeo de fato não tocar: o YouTube às vezes avisa erro
    // de um anúncio e segue tocando o vídeo.
    function onPlayerError(v, code) {
      const text = code === 101 || code === 150 || code === 153 ? __('O dono deste vídeo não deixa tocar fora do YouTube.')
        : code === 100 ? __('Esse vídeo não existe ou foi removido.') : __('O YouTube não conseguiu tocar este vídeo.');
      const video = v.state.video?.id;
      const at = v.info.currentTime;
      clearTimeout(v.errorTimer);
      v.errorTimer = setTimeout(() => {
        if (v.state.video?.id !== video || v.info.playerState === 1 || (Number.isFinite(at) && v.info.currentTime > at + 0.5)) return;
        v.errorShown = true;
        deps.setStatus(v, text);
      }, 2500);
    }

    // A cada segundo: o player acompanha a sala e, se o navegador barrou o som sozinho, o aviso.
    setInterval(() => {
      for (const v of views.values()) {
        if (v.tile.hidden) continue;
        sync(v);
        tellSeen(v);
        const st = v.state;
        const state = v.info.playerState;
        if (st.video && st.playing && v.player?.ready && v.blocked.hidden && performance.now() - v.playAskedAt > 3500
          && (state === 2 || state === -1 || state === 5) && !v.failed) v.blocked.hidden = false;
        // Pelo relógio da sala, o vídeo acabou: avisa (o servidor passa para o próximo uma vez só).
        if (st.video && st.playing && st.video.duration && expected(st) >= st.video.duration - 0.25 && v.endedSent !== st.video.id) {
          v.endedSent = st.video.id;
          socket.emit('yt:ended', { id: v.id, video: st.video.id });
        }
      }
    }, 1000);
    setInterval(() => { for (const v of views.values()) if (!v.tile.hidden && v.state.video) paintProgress(v); }, 250);

    // ---------- menu ----------
    function openMenu(v, e, owner = null) {
      const st = v.state;
      const items = [];
      if (isOwner(st)) {
        items.push({ label: __('Quem controla'), iconEl: icon('users'), sub: () => {
          const list = people().filter((u) => u.id !== myId() && !u.bot && !u.kind);
          const everyone = { label: __('Todos podem adicionar à fila'), iconEl: icon('list'), switch: Boolean(v.state.openQueue), run: async (on) => {
            const ok = fail(await ask('yt:options', { id: v.id, openQueue: on }));
            if (ok) saveJson(OPEN_KEY, on);
            return ok;
          } };
          return [everyone, { sep: true }, ...(list.length ? list.map((u) => {
            const on = (v.state.controllers || []).includes(u.id);
            return { label: u.name, checked: on, iconEl: avatar(u.name), run: () => ask('yt:controllers', { id: v.id, user: u.id, on: !on }).then(fail) };
          }) : [{ label: __('Ninguém mais na sala'), disabled: true, run: () => {} }])];
        } });
      }
      if (canAdd(st)) items.push({ label: __('Fila'), iconEl: icon('list'), run: () => setQueueOpen(v, true) });
      if (st.video) items.push({ label: __('Legendas'), iconEl: icon('captions'), checked: Boolean(audio.captions), run: () => {
        audio.captions = !audio.captions;
        saveJson(AUDIO_KEY, audio);
        for (const x of views.values()) applyCaptions(x);
        // Ligou num vídeo sem legenda: diz, em vez de não acontecer nada.
        if (audio.captions) setTimeout(() => { if (audio.captions && v.state.video && v.tracks?.video !== v.state.video.id) toast(__('Este vídeo não tem legendas.')); }, 3000);
      } });
      if (st.video) {
        items.push({ label: __('Abrir no YouTube'), iconEl: icon('youtube'), run: () => {
          const t = Math.floor(expected(st));
          window.open(`https://www.youtube.com/watch?v=${encodeURIComponent(st.video.id)}${t > 1 ? `&t=${t}s` : ''}`, '_blank', 'noopener');
        } });
      }
      if (st.video) items.push(...(deps.markItems?.(v) || []));
      items.push({ sep: true });
      // Longe de Quem controla: as duas listas são de nomes, e uma abriria no lugar da outra.
      if (isOwner(st)) {
        items.push({ label: __('Passar o controle'), icon: 'swap', sub: () => {
          const list = people().filter((u) => u.id !== myId() && !u.bot && !u.kind);
          return list.length ? list.map((u) => ({ label: u.name, iconEl: avatar(u.name), run: () => ask('yt:pass', { id: v.id, user: u.id }).then(fail) }))
            : [{ label: __('Ninguém mais na sala'), disabled: true, run: () => {} }];
        } });
      }
      items.push({ label: __('Parar de assistir'), iconEl: icon('eyeOff'), run: () => (isOwner(v.state) ? leave(v) : hide(v.id)) });
      if (isOwner(st)) items.push({ label: __('Encerrar para todos'), iconEl: icon('close'), danger: true, run: stop });
      if (owner) {
        owner.setAttribute('aria-expanded', 'true');
        popup(e, items, { owner, anchor: owner, onClose: () => owner.setAttribute('aria-expanded', 'false') });
      } else popup(e, items);
    }

    // ---------- atividades da sala ----------
    function upsert(st) {
      if (!st || typeof st.id !== 'string') return;
      let v = views.get(st.id);
      const fresh = !v;
      if (!v) v = build(st);
      const was = v.state;
      v.state = st;
      if (fresh || was.owner !== st.owner) v.tile.querySelector('.tile-name').textContent = st.owner === myId() ? __('Você') : st.ownerName;
      if (!fresh && was.ownerName !== st.ownerName) { // passou para outra pessoa
        v.tile.dataset.owner = st.ownerName;
        v.tile.querySelector('.tile-who .avatar')?.replaceWith(avatar(st.ownerName));
      }
      if (isOwner(st) && hidden.delete(st.id)) saveJson(HIDDEN_KEY, [...hidden]);
      // Sem abrir sozinho (Configurações › Assistir): fica na lista da sala, como um que você fechou.
      if (fresh && !isOwner(st) && deps.autoOpen && !deps.autoOpen() && !opened.has(st.id)) hidden.add(st.id);
      const hide = hidden.has(st.id) && !isOwner(st);
      if (fresh) {
        v.tile.hidden = hide;
        deps.place(v.tile);
      } else if (v.tile.hidden !== hide) { v.tile.hidden = hide; deps.layout(); }
      render(v);
      if (!v.tile.hidden) sync(v);
      deps.changed();
    }
    function close(id) {
      const v = views.get(id);
      if (!v) return;
      views.delete(id);
      hidden.delete(id);
      saveJson(HIDDEN_KEY, [...hidden]);
      if (document.fullscreenElement === v.tile) document.exitFullscreen().catch(() => {});
      v.player?.destroy();
      clearTimeout(v.noticeTimer);
      clearTimeout(v.resumeTimer);
      deps.unregister(v);
      deps.remove(v.tile);
      deps.changed();
    }
    function hide(id) {
      const v = views.get(id);
      if (!v) return;
      hidden.add(id);
      saveJson(HIDDEN_KEY, [...hidden]);
      if (opened.delete(id)) saveJson(OPENED_KEY, [...opened]);
      if (document.fullscreenElement === v.tile) document.exitFullscreen().catch(() => {});
      socket.emit('yt:seen', { id, gone: true });
      v.seenVideo = null;
      v.player?.destroy();
      v.player = null;
      v.loadedId = null;
      v.info = { at: 0 };
      v.tile.hidden = true;
      deps.layout();
      deps.changed();
    }
    function show(id) {
      const v = views.get(id);
      if (!v) return;
      hidden.delete(id);
      saveJson(HIDDEN_KEY, [...hidden]);
      opened.add(id);
      saveJson(OPENED_KEY, [...opened].slice(-20));
      v.tile.hidden = false;
      deps.layout();
      render(v);
      sync(v);
      deps.changed();
      deps.focus(v.tile);
    }

    document.addEventListener('fullscreenchange', () => {
      for (const v of views.values()) {
        const on = document.fullscreenElement === v.tile;
        setIcon(v.btnFull, on ? 'minimize' : 'maximize', on ? __('Sair da tela cheia') : __('Tela cheia'));
      }
    });

    socket.on('yt:list', (msg) => {
      const list = Array.isArray(msg?.sessions) ? msg.sessions : [];
      const ids = new Set(list.map((st) => st.id));
      for (const id of [...views.keys()]) if (!ids.has(id)) close(id);
      for (const st of list) upsert(st);
    });
    socket.on('yt:state', upsert);
    socket.on('yt:closed', (msg) => close(msg?.id));
    // O YouTube passou para você: o dono escolheu, ou saiu e você assistia há mais tempo.
    socket.on('yt:host', (msg) => {
      const name = String(msg?.from || '');
      deps.alert(msg?.auto ? __('{name} parou de assistir. Agora você controla o YouTube.', { name }) : __('{name} passou o YouTube para você.', { name }));
    });
    // Caiu a conexão: os quadros ficam até a lista nova chegar (a sala volta a mesma).

    const mine = () => [...views.values()].find((v) => isOwner(v.state)) || null;
    async function start(url) {
      const res = await ask('yt:start', { ...(url && { url }), openQueue: loadJson(OPEN_KEY, false) === true });
      if (!fail(res)) return;
      const v = views.get(res.id);
      if (!v) return;
      show(v.id);
      offerResume(v, res.resume);
      if (url) return;
      // O campo do link com o foco: a grade pode estar aparecendo (o chat saindo do meio da
      // tela), então tenta algumas vezes, enquanto a pessoa não clicou em outra coisa.
      const free = () => !document.activeElement || document.activeElement === document.body || document.activeElement.closest('.img-menu, .share-split');
      for (const ms of [60, 200, 420, 800]) {
        setTimeout(() => {
          const input = v.empty.querySelector('input');
          if (input && document.activeElement !== input && free()) input.focus({ preventScroll: true });
        }, ms);
      }
    }
    async function stop() {
      const v = mine();
      if (v) fail(await ask('yt:stop', { id: v.id }));
    }
    // Fechar o seu: continua para os outros, com quem assistia há mais tempo. Sem ninguém, acaba.
    async function leave(v) {
      const res = await ask('yt:leave', { id: v.id });
      if (fail(res) && res.passed) hide(v.id);
    }
    function ofUser(userId) {
      const v = [...views.values()].find((x) => x.state.owner === userId);
      return v ? { id: v.id, hidden: v.tile.hidden, title: v.state.video ? (v.state.video.title || v.title.textContent || '') : '' } : null;
    }

    // O Espaço (app.js): o que está em tela cheia, o debaixo do mouse, o último em que você clicou
    // ou o primeiro da tela.
    let lastUsed = null;
    document.addEventListener('pointerdown', (e) => { const v = [...views.values()].find((x) => x.tile.contains(e.target)); if (v) lastUsed = v.id; }, true);
    function current() {
      const list = [...views.values()].filter((v) => !v.tile.hidden && v.state.video);
      return list.find((v) => document.fullscreenElement === v.tile) || (document.fullscreenElement ? null
        : list.find((v) => v.tile.matches(':hover')) || list.find((v) => v.id === lastUsed) || list[0] || null);
    }
    function togglePlay() {
      const v = current();
      if (v) v.toggle();
      return Boolean(v);
    }

    // A tecla de mídia vale com a sala atrás de outra janela: o que está em tela cheia, o último em
    // que você clicou, o que está tocando ou o primeiro.
    function onMedia() {
      const list = [...views.values()].filter((v) => !v.tile.hidden && v.state.video);
      return list.find((v) => document.fullscreenElement === v.tile) || list.find((v) => v.id === lastUsed) || list.find((v) => v.state.playing) || list[0] || null;
    }
    // Para o controle de mídia do sistema (js/media-session.js).
    function media() {
      const v = onMedia();
      if (!v) return null;
      const { video, playing } = v.state;
      return { title: video.title || v.title.textContent || 'YouTube', artist: v.info.videoData?.author || 'YouTube', album: '', cover: `https://i.ytimg.com/vi/${encodeURIComponent(video.id)}/mqdefault.jpg`,
        duration: video.duration || 0, position: Math.max(0, expected(v.state)), paused: !playing };
    }

    // ---------- um vídeo de fora do quadro: colado, largado, do chat ou de um código ----------
    const watching = () => [...views.values()].filter((v) => !v.tile.hidden);
    const targets = () => watching().filter((v) => canControl(v.state));
    const queues = () => watching().filter((v) => canAdd(v.state));
    let pointer = { x: innerWidth / 2, y: innerHeight / 2 };
    for (const type of ['pointermove', 'pointerdown', 'dragover']) window.addEventListener(type, (e) => { pointer = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });
    // Vendo um só: é nele. Mais de um: a pessoa escolhe, no menu ao lado do mouse.
    function choose(list, title, act) {
      if (list.length === 1) { act(list[0]); return; }
      popup({ clientX: pointer.x, clientY: pointer.y, preventDefault() {}, stopPropagation() {} }, [{ label: title, disabled: true, run: () => {} }, ...list.map((v) => ({
        label: isOwner(v.state) ? __('O seu YouTube') : __('YouTube de {name}', { name: v.state.ownerName }),
        iconEl: avatar(v.state.ownerName), run: () => act(v),
      }))]);
    }
    // Toca já: no que você está vendo, se controla; senão, abre um seu com esse vídeo.
    function watch(url) {
      const list = targets();
      if (!list.length) { start(url); return; }
      choose(list, __('Assistir em qual?'), (v) => load(v, url, false).then((res) => { if (fail(res)) deps.focus(v.tile); }));
    }
    function queue(url) {
      const list = queues();
      if (!list.length) { toast(__('Só quem abriu o YouTube e quem ele escolheu controlam isso.')); return; }
      choose(list, __('Adicionar em qual fila?'), async (v) => {
        const waiting = Boolean(v.state.video);
        if (fail(await load(v, url, true)) && waiting) toast(__('Vídeo adicionado à fila.'));
      });
    }
    // Ctrl+V fora de um campo de texto, com um link do YouTube: vai para a fila.
    const typing = (node) => Boolean(node?.closest?.('textarea, select, [contenteditable]:not([contenteditable="false"]), input:not([type=range], [type=checkbox], [type=radio], [type=button], [type=submit])'));
    function paste(e) {
      if (e.defaultPrevented || typing(e.target) || !watching().length) return;
      const link = window.WssYouTubeLink.link(e.clipboardData?.getData('text/plain'));
      if (!link) return;
      e.preventDefault();
      queue(link.url);
    }

    // Um vídeo arrastado do site do YouTube (ou um link) e largado em qualquer lugar da sala. Só dá
    // para ler o endereço ao largar: até lá, o aviso aparece para qualquer link.
    const drop = el('div', 'yt-drop');
    const dropText = el('span');
    drop.append(icon('youtube'), dropText);
    let inside = false; // arrastando algo daqui mesmo (uma imagem, uma camada da cena)
    let dropTimer = null;
    const isLink = (e) => !inside && [...(e.dataTransfer?.types || [])].some((t) => t === 'text/uri-list' || t === 'text/x-moz-url');
    const files = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const overChat = (e) => Boolean(e.target?.closest?.('#chat'));
    function hideDrop() { clearTimeout(dropTimer); drop.classList.remove('is-on'); }
    document.addEventListener('dragstart', (e) => { inside = !window.WssYouTubeLink.link(e.target?.closest?.('a')?.href || ''); }, true);
    document.addEventListener('dragend', () => { inside = false; hideDrop(); }, true);
    document.addEventListener('dragover', (e) => {
      // Num campo de texto, o link entra no texto; uma imagem em cima do chat é do chat.
      if (!isLink(e) || typing(e.target) || (overChat(e) && files(e)) || document.querySelector('dialog[open]')) { hideDrop(); return; }
      e.preventDefault();
      e.dataTransfer.dropEffect = /copy|all|uninitialized/i.test(e.dataTransfer.effectAllowed) ? 'copy' : 'link';
      dropText.textContent = queues().length ? __('Solte para adicionar à fila') : __('Solte para assistir');
      const host = document.fullscreenElement || document.body;
      if (drop.parentNode !== host) host.append(drop);
      drop.classList.add('is-on');
      clearTimeout(dropTimer);
      dropTimer = setTimeout(hideDrop, 900); // saiu da janela sem avisar
    });
    document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) hideDrop(); });
    document.addEventListener('drop', (e) => {
      hideDrop();
      if (!isLink(e) || typing(e.target) || document.querySelector('dialog[open]')) return;
      const list = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
      const link = window.WssYouTubeLink.link(list[0] || '');
      if (!link && overChat(e) && files(e)) return; // uma imagem para o chat
      e.preventDefault();
      e.stopPropagation();
      document.getElementById('chat')?.classList.remove('drop-target');
      if (!link) toast(__('Esse não é um link de vídeo do YouTube.'));
      else if (queues().length) queue(link.url);
      else watch(link.url);
    }, true);

    return { start, stop, mine: () => Boolean(mine()), ofUser, show, list: () => [...views.values()], toggle: togglePlay, media, toggleMedia: () => onMedia()?.toggle(), canToggle: () => Boolean(current()), canQueue: () => queues().length > 0, watch, queue, paste };
  }

  window.WssYouTube = Object.freeze({ create });
})();

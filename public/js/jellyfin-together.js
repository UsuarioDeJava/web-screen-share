// Jellyfin juntos na sala (server/jellyfin.js): o quadro da atividade de alguém, com a biblioteca da
// casa e o vídeo escolhido, tocando no mesmo ponto para todos. É o irmão do YouTube juntos
// (youtube-together.js) e usa o mesmo visual (.yt-*); muda o player (jellyfin-player.js), que toca um
// <video> daqui, e a escolha, que é pela biblioteca em vez de um link.
//
// Quem abriu escolhe o vídeo, avança, mexe na fila e escolhe quem controla junto; qualquer pessoa
// pausa e retoma. Volume, legenda, áudio e qualidade são de cada um.
//   WssJellyfin.create(deps) -> { start(), stop(), mine(), ofUser(id), show(id), toggle(), canToggle(),
//     media(), toggleMedia() }
(() => {
  const AUDIO_KEY = 'wss-jf-audio';
  const HIDDEN_KEY = 'wss-jf-hidden';
  const OPENED_KEY = 'wss-jf-opened';
  const OPEN_KEY = 'wss-jf-open-queue';
  const DRIFT = 1.2; // segundos de diferença em que pula; abaixo disso, acerta pela velocidade
  const QUALITY = [0, 40, 20, 10, 8, 6, 4, 3, 2]; // Mbps; 0: a original
  const pad = (n) => String(n).padStart(2, '0');
  const clock = (t) => {
    const s = Math.max(0, Math.floor(t || 0));
    const h = Math.floor(s / 3600);
    return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
  };
  const loadJson = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
  const saveJson = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem armazenamento */ } };
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const idList = (key) => new Set(loadJson(key, []).filter((x) => typeof x === 'string').slice(-20));

  function create(deps) {
    const { socket, el, icon, iconButton, setIcon, avatar, popup, toast, serverNow, me, people } = deps;
    const views = new Map(); // id da atividade -> quadro
    const hidden = idList(HIDDEN_KEY), opened = idList(OPENED_KEY);
    let audio = { volume: 100, muted: false, subs: '', lang: '', mbps: 0, ...loadJson(AUDIO_KEY, {}) };
    const myId = () => me()?.id || null;
    const ask = (event, msg, wait = 8000) => new Promise((resolve) => socket.timeout(wait).emit(event, msg, (err, res) => resolve(err ? { error: __('O servidor não respondeu. Tente de novo.') } : res || {})));
    const fail = (res) => { if (res?.error) toast(res.error); return !res?.error; };

    const expected = (st) => {
      if (!st.video) return 0;
      const p = st.playing && !st.hold ? st.pos + (serverNow() - st.at) / 1000 : st.pos;
      return st.video.duration ? Math.min(Math.max(0, p), st.video.duration) : Math.max(0, p);
    };
    const isOwner = (st) => st.owner && st.owner === myId();
    const canControl = (st) => isOwner(st) || (st.controllers || []).includes(myId());
    const canAdd = (st) => canControl(st) || Boolean(st.openQueue);

    // ---------- o quadro ----------
    function build(st) {
      const base = deps.createTile(st.ownerName, st.owner === myId() ? __('Você') : st.ownerName);
      const { tile, media, bar, video } = base;
      tile.classList.add('tile-yt', 'tile-jf');
      tile.dataset.order = `jf:${st.ownerName.toLowerCase()}`;
      tile.dataset.owner = st.ownerName;
      video.autoplay = false;
      video.preload = 'auto';
      video.classList.add('jf-video');
      const who = bar.querySelector('.tile-who');
      who.querySelector('.live-badge')?.remove();
      who.querySelector('.tile-uptime')?.remove();
      const tag = el('span', 'tag tag-yt tag-jf');
      tag.append(icon('jellyfin'), el('span', null, 'Jellyfin'));
      const awayTag = el('span', 'tag tag-away', __('reconectando'));
      awayTag.hidden = true;
      who.append(tag, awayTag);

      const shield = el('div', 'yt-shield');
      shield.tabIndex = 0;
      shield.setAttribute('role', 'button');
      shield.setAttribute('aria-label', __('Pausar ou retomar para todos'));
      const top = el('div', 'yt-top');
      const title = el('span', 'yt-title');
      top.append(title);
      const spinner = el('div', 'jf-spinner');
      spinner.hidden = true;
      const flash = el('div', 'yt-flash');
      const notice = el('div', 'yt-notice');
      notice.hidden = true;
      const blocked = el('button', 'yt-blocked');
      blocked.type = 'button';
      blocked.append(icon('play'), el('span', null, __('Clique para assistir')));
      blocked.hidden = true;
      const progress = el('div', 'yt-progress');
      const loaded = el('div', 'yt-progress-load'), fill = el('div', 'yt-progress-fill'), knob = el('div', 'yt-progress-knob');
      progress.append(loaded, fill, knob);
      const empty = el('div', 'yt-empty');
      const queuePanel = el('div', 'yt-queue');
      queuePanel.hidden = true;
      const library = el('div', 'jf-library');
      library.hidden = true;
      media.append(shield, top, spinner, flash, notice, blocked, progress, empty, library, queuePanel);

      const btnPlay = iconButton('play', __('Reproduzir'));
      btnPlay.classList.add('yt-play-btn');
      const time = el('span', 'yt-time');
      const btnNext = iconButton('skipNext', __('Próximo da fila'));
      const btnLibrary = iconButton('library', __('Biblioteca'));
      btnLibrary.classList.add('yt-queue-btn', 'jf-library-btn');
      btnLibrary.setAttribute('aria-expanded', 'false');
      const btnQueue = iconButton('list', __('Fila'));
      btnQueue.classList.add('yt-queue-btn');
      btnQueue.setAttribute('aria-expanded', 'false');
      const queueCount = el('span', 'yt-queue-count');
      btnQueue.append(queueCount);
      const actions = el('div', 'tile-actions');
      actions.append(btnPlay, time, btnNext, btnLibrary, btnQueue);
      const audioBox = el('div', 'tile-audio');
      const btnMute = iconButton('volume', __('Silenciar'));
      const slider = el('input', 'volume');
      Object.assign(slider, { type: 'range', min: '0', max: '100' });
      slider.setAttribute('aria-label', __('Volume do Jellyfin'));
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

      const v = { id: st.id, key: `jf:${st.id}`, state: st, tile, media, video, fx: base.fx, bar, actions, status: base.status, shield, title, spinner, flash, notice, blocked, progress, loaded, fill, knob, empty, library, queuePanel,
        btnPlay, time, btnNext, btnLibrary, btnQueue, queueCount, btnMute, slider, btnPin, btnFull, btnMore, btnClose, awayTag,
        pinShown: null, player: null, stream: null, wanted: null, seq: null, readyFor: null, seekedAt: 0, stalledAt: 0, fails: 0, choice: { audio: null, burn: null },
        endedSent: null, lastSeen: null, dragging: null, emptyKind: null, lib: null };

      const toggle = () => {
        const s = v.state;
        if (!s.video) return;
        if (!v.blocked.hidden) { unblock(v); return; }
        showFlash(v, s.playing ? 'pause' : 'play');
        if (s.playing) ask('jf:pause', { id: v.id, pos: s.hold ? s.pos : video.currentTime }).then(fail);
        else ask('jf:play', { id: v.id }).then(fail);
      };
      v.toggle = toggle;
      btnPlay.addEventListener('click', toggle);
      let clickTimer = null;
      const marking = (e) => e.altKey || performance.now() - (v.markedAt ?? -1000) < 400;
      shield.addEventListener('click', (e) => {
        if (marking(e)) return;
        clearTimeout(clickTimer);
        clickTimer = setTimeout(toggle, 220); // espera para ver se não é um duplo clique
      });
      shield.addEventListener('dblclick', (e) => { if (marking(e)) return; clearTimeout(clickTimer); deps.toggleFullscreen(v); });
      shield.addEventListener('contextmenu', (e) => { e.preventDefault(); if (e.pointerType !== 'touch') openMenu(v, e); });
      shield.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter' || e.key === 'k' || e.key === 'K') { e.preventDefault(); toggle(); } });
      blocked.addEventListener('click', () => unblock(v));
      btnNext.addEventListener('click', () => ask('jf:next', { id: v.id }).then(fail));
      btnLibrary.addEventListener('click', () => setLibraryOpen(v, library.hidden));
      btnQueue.addEventListener('click', () => setQueueOpen(v, queuePanel.hidden));
      btnPin.addEventListener('click', () => deps.togglePin(v));
      btnFull.addEventListener('click', () => deps.toggleFullscreen(v));
      btnMore.addEventListener('click', (e) => { e.stopPropagation(); openMenu(v, e, btnMore); });
      btnClose.addEventListener('click', () => { if (isOwner(v.state)) stop(); else hide(v.id); });
      btnMute.addEventListener('click', () => {
        audio.muted = !audio.muted;
        if (!audio.muted && audio.volume === 0) audio.volume = 50;
        saveAudio();
      });
      slider.addEventListener('input', () => { audio.volume = Number(slider.value); audio.muted = audio.volume === 0; saveAudio(); });
      progress.addEventListener('pointerdown', (e) => {
        if (!canControl(v.state) || !v.state.video?.duration || e.button !== 0) return;
        e.preventDefault();
        progress.setPointerCapture(e.pointerId);
        const at = (ev) => {
          const r = progress.getBoundingClientRect();
          return Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)) * v.state.video.duration;
        };
        const move = (ev) => { v.dragging = at(ev); paintProgress(v); };
        const up = (ev) => {
          progress.removeEventListener('pointermove', move);
          progress.removeEventListener('pointerup', up);
          progress.removeEventListener('pointercancel', up);
          v.dragging = null;
          if (ev.type !== 'pointercancel' && v.state.video) ask('jf:seek', { id: v.id, pos: at(ev) }).then(fail);
        };
        move(e);
        progress.addEventListener('pointermove', move);
        progress.addEventListener('pointerup', up);
        progress.addEventListener('pointercancel', up);
      });
      for (const type of ['canplay', 'seeked', 'playing', 'waiting']) video.addEventListener(type, () => { if (views.get(v.id) === v && !v.tile.hidden) sync(v); });
      video.addEventListener('ended', () => ended(v));
      views.set(st.id, v);
      deps.register(v);
      deps.sound?.(video);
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
      v.video.volume = vol / 100;
      v.video.muted = audio.muted;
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
    function play(v) {
      if (!v.video.paused || v.playing) return;
      v.playing = true;
      v.video.play().then(() => { v.blocked.hidden = true; }, (err) => { if (err.name === 'NotAllowedError' && v.state.playing) v.blocked.hidden = false; }).finally(() => { v.playing = false; });
    }
    function unblock(v) { v.blocked.hidden = true; play(v); }

    function setQueueOpen(v, open) {
      v.queuePanel.hidden = !open;
      v.btnQueue.setAttribute('aria-expanded', String(open));
      v.btnQueue.classList.toggle('active', open);
      if (open) { setLibraryOpen(v, false); renderQueue(v); }
    }

    // ---------- a biblioteca ----------
    const picture = (src, className) => {
      const img = el('img', className);
      img.alt = '';
      img.loading = 'lazy';
      img.draggable = false;
      img.addEventListener('error', () => img.classList.add('is-missing'), { once: true });
      if (src) img.src = src; else img.classList.add('is-missing');
      return img;
    };
    const episodeTag = (it) => (it.season !== null && it.episode !== null ? __('T{season} E{episode}', { season: it.season, episode: it.episode }) : '');
    function setLibraryOpen(v, open) {
      // Sem vídeo, a biblioteca é o próprio quadro de quem pode escolher.
      const shown = canAdd(v.state) && (open || !v.state.video);
      if (!shown && document.activeElement && v.library.contains(document.activeElement)) document.activeElement.blur();
      v.library.hidden = !shown;
      v.btnLibrary.setAttribute('aria-expanded', String(shown));
      v.btnLibrary.classList.toggle('active', shown);
      if (!shown) return;
      if (open) setQueueOpen(v, false);
      if (!v.lib) v.lib = buildLibrary(v);
      v.lib.refresh();
    }
    function buildLibrary(v) {
      const head = el('div', 'jf-lib-head');
      const back = iconButton('back', __('Voltar'));
      const crumb = el('b', 'jf-lib-title');
      const search = el('input', 'jf-lib-search');
      Object.assign(search, { type: 'search', maxLength: 100, autocomplete: 'off', spellcheck: false, placeholder: __('Buscar filme, série ou episódio') });
      search.setAttribute('aria-label', __('Buscar na biblioteca'));
      const close = iconButton('close', __('Fechar a biblioteca'));
      head.append(back, crumb, search, close);
      const body = el('div', 'jf-lib-body');
      v.library.append(head, body);
      const trail = []; // por onde a pessoa entrou: { id, name }
      let turn = 0; // só a última pergunta pinta a tela
      let shown = null; // o que está na tela, para não pedir de novo

      const place = () => ({ id: v.id, ...(search.value.trim() ? { search: search.value.trim() } : trail.length ? { parent: trail.at(-1).id } : {}) });
      const note = (text) => el('p', 'jf-lib-note', text);
      function choose(e, it) {
        if (!['movie', 'episode', 'video'].includes(it.type)) { search.value = ''; trail.push({ id: it.id, name: it.name }); load(); return; }
        const st = v.state;
        const send = async (queue) => {
          const res = await ask('jf:load', { id: v.id, item: it.id, queue }, 15000);
          if (!fail(res)) return;
          if (res.queued) toast(__('Vídeo adicionado à fila.'));
          else if (v.state.video) setLibraryOpen(v, false);
        };
        if (!st.video) { send(!canControl(st)); return; }
        if (!canControl(st)) { send(true); return; }
        popup(e, [{ label: __('Assistir agora'), iconEl: icon('play'), run: () => send(false) }, { label: __('Adicionar à fila'), iconEl: icon('plus'), run: () => send(true) }]);
      }
      function card(it) {
        const b = el('button', `jf-card is-${it.type === 'episode' || it.type === 'video' ? 'wide' : 'tall'}`);
        b.type = 'button';
        b.dataset.item = it.id;
        const cover = el('span', 'jf-cover');
        cover.append(picture(it.art), icon(it.type === 'folder' ? 'library' : 'jellyfin'));
        const episode = it.type === 'episode';
        const line = episode ? [trail.length && !search.value.trim() ? '' : it.series, episodeTag(it)] : [it.year || '', it.type === 'movie' && it.duration ? clock(it.duration) : ''];
        b.append(cover, el('span', 'jf-card-name', it.name), el('small', null, line.filter(Boolean).join(' · ')));
        b.addEventListener('click', (e) => choose(e, it));
        return b;
      }
      async function load() {
        const at = place(), key = JSON.stringify(at), mine = (turn += 1);
        back.hidden = !trail.length && !search.value.trim();
        crumb.textContent = at.search ? __('Resultados') : trail.at(-1)?.name || __('Biblioteca');
        shown = key;
        body.classList.add('is-loading');
        if (!body.childElementCount) body.append(note(__('Carregando…')));
        const res = await ask('jf:browse', at, 15000);
        if (mine !== turn) return;
        body.classList.remove('is-loading');
        body.scrollTop = 0;
        if (res.error) {
          shown = null;
          const again = el('button', 'btn', __('Tentar de novo'));
          again.type = 'button';
          again.addEventListener('click', load);
          body.replaceChildren(note(res.error), again);
          return;
        }
        const parts = [];
        if (res.libraries?.length) {
          const row = el('div', 'jf-libraries');
          for (const lib of res.libraries) {
            const b = el('button', 'btn jf-library-pick', lib.name);
            b.type = 'button';
            b.addEventListener('click', () => { trail.push({ id: lib.id, name: lib.name }); load(); });
            row.append(b);
          }
          parts.push(row);
          if (res.items.length) parts.push(el('h3', 'jf-lib-section', __('Adicionados há pouco')));
        }
        const grid = el('div', 'jf-grid');
        grid.append(...res.items.map(card));
        if (res.items.length) parts.push(grid);
        else if (!res.libraries?.length) parts.push(note(at.search ? __('Nada encontrado.') : __('Nada por aqui.')));
        body.replaceChildren(...parts);
        // A próxima página, quando a pessoa chega perto do fim.
        let count = res.items.length;
        if (at.parent === undefined && at.search === undefined || count >= res.total) return;
        const more = el('div', 'jf-more');
        body.append(more);
        let asking = false;
        const watch = new IntersectionObserver(async ([entry]) => {
          if (!entry.isIntersecting || asking) return;
          if (mine !== turn) { watch.disconnect(); return; }
          asking = true;
          const next = await ask('jf:browse', { ...at, start: count }, 15000);
          asking = false;
          if (mine !== turn) { watch.disconnect(); return; }
          grid.append(...(next.items || []).map(card));
          count += next.items?.length || 0;
          // Observa de novo: se a página ainda não encheu a tela, pede a seguinte.
          watch.disconnect();
          if (next.error || !next.items.length || count >= res.total) more.remove(); else watch.observe(more);
        }, { root: body, rootMargin: '400px' });
        watch.observe(more);
      }
      let typing = null;
      search.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(load, 300); });
      search.addEventListener('keydown', (e) => {
        e.stopPropagation(); // as teclas da sala não valem aqui
        if (e.key === 'Enter') { clearTimeout(typing); load(); }
        if (e.key === 'Escape' && search.value) { search.value = ''; clearTimeout(typing); load(); }
      });
      back.addEventListener('click', () => { if (search.value.trim()) search.value = ''; else trail.pop(); load(); });
      close.addEventListener('click', () => setLibraryOpen(v, false));
      return {
        search,
        refresh() { close.hidden = !v.state.video; if (shown !== JSON.stringify(place())) load(); },
      };
    }

    function renderEmpty(v) {
      const st = v.state;
      v.tile.classList.toggle('yt-is-empty', !st.video);
      const kind = st.video || canAdd(st) ? 'none' : 'wait';
      v.empty.hidden = kind === 'none';
      if (kind !== 'wait') return;
      const mark = el('span', 'yt-empty-mark');
      mark.append(icon('jellyfin'));
      v.empty.replaceChildren(mark, el('p', 'yt-empty-title', __('Esperando {ownerName} escolher um vídeo', { ownerName: st.ownerName })));
    }

    function renderQueue(v) {
      if (v.queuePanel.hidden) return;
      const st = v.state;
      const control = canControl(st), add = canAdd(st);
      const head = el('div', 'yt-queue-head');
      const close = iconButton('close', __('Fechar a fila'));
      close.addEventListener('click', () => setQueueOpen(v, false));
      head.append(el('b', null, __('Fila')), close);
      const list = el('ol', 'yt-queue-list');
      const item = (entry, now) => {
        const li = el('li', now ? 'yt-queue-item is-now' : 'yt-queue-item');
        const text = el('span', 'yt-queue-text');
        text.append(el('span', 'yt-queue-name', entry.title));
        if (now) text.append(el('small', null, __('Tocando agora')));
        li.append(picture(entry.art), text);
        if (!now && control) {
          const playNow = iconButton('play', __('Tocar agora'));
          playNow.addEventListener('click', () => ask('jf:queue', { id: v.id, op: 'play', uid: entry.uid }).then(fail));
          const remove = iconButton('close', __('Tirar da fila'));
          remove.addEventListener('click', () => ask('jf:queue', { id: v.id, op: 'remove', uid: entry.uid }).then(fail));
          li.append(playNow, remove);
        }
        return li;
      };
      if (st.video) list.append(item(st.video, true));
      list.append(...st.queue.map((entry) => item(entry, false)));
      const parts = [head, list];
      if (!st.queue.length) parts.push(el('p', 'yt-queue-empty', __('Nada na fila.')));
      if (add) {
        const more = el('button', 'btn', __('Escolher na biblioteca'));
        more.type = 'button';
        more.addEventListener('click', () => setLibraryOpen(v, true));
        parts.push(more);
      }
      v.queuePanel.replaceChildren(...parts);
    }

    function paintProgress(v) {
      const total = v.state.video?.duration || 0;
      const now = v.dragging ?? (v.stream && !v.state.hold && v.video.readyState > 0 ? v.video.currentTime : expected(v.state));
      const f = total ? Math.min(1, Math.max(0, now / total)) : 0;
      v.fill.style.transform = `scaleX(${f})`;
      v.knob.style.left = `${f * 100}%`;
      let until = 0;
      for (let i = 0; i < v.video.buffered.length; i += 1) if (v.video.buffered.start(i) <= now + 0.5) until = v.video.buffered.end(i);
      v.loaded.style.transform = `scaleX(${total ? Math.min(1, until / total) : 0})`;
      v.time.textContent = v.state.video ? `${clock(now)} / ${total ? clock(total) : '--:--'}` : '';
    }

    function render(v) {
      const st = v.state;
      const control = canControl(st), owner = isOwner(st);
      v.tile.classList.toggle('yt-can-control', control);
      v.tile.classList.toggle('is-paused', Boolean(st.video) && !st.playing);
      v.title.textContent = st.video?.title || '';
      v.awayTag.hidden = !st.away;
      setIcon(v.btnPlay, st.playing ? 'pause' : 'play', st.playing ? __('Pausar') : __('Reproduzir'));
      v.btnPlay.disabled = !st.video;
      v.btnNext.hidden = !control || !st.queue.length;
      v.btnLibrary.hidden = !canAdd(st) || !st.video;
      v.btnQueue.hidden = !canAdd(st) && !st.queue.length;
      v.queueCount.textContent = st.queue.length ? String(st.queue.length) : '';
      setIcon(v.btnClose, 'close', owner ? __('Encerrar o Jellyfin') : __('Parar de assistir'));
      v.progress.classList.toggle('is-seekable', control && Boolean(st.video?.duration));
      v.progress.hidden = !st.video;
      if (st.last && st.last.at !== v.lastSeen) {
        const first = v.lastSeen === null, { name } = st.last;
        v.lastSeen = st.last.at;
        const what = { play: __('{name} retomou', { name }), pause: __('{name} pausou', { name }), seek: __('{name} mudou a posição', { name }), load: __('{name} trocou o vídeo', { name }),
          next: __('{name} pulou para o próximo', { name }), queue: __('{name} pôs um vídeo na fila', { name }) }[st.last.what];
        if (!first && what && st.last.by !== myId()) {
          showNotice(v, what);
          if (st.last.what === 'play' || st.last.what === 'pause') showFlash(v, st.last.what);
        }
      }
      renderEmpty(v);
      if (!v.tile.hidden) setLibraryOpen(v, st.video ? !v.library.hidden && v.hadVideo === st.video.uid : true);
      v.hadVideo = st.video?.uid || null;
      renderQueue(v);
      paintProgress(v);
      applyAudio(v);
    }

    // ---------- o vídeo daqui e o estado da sala ----------
    function closePlayer(v) {
      v.player?.destroy();
      v.player = null;
      v.stream = null;
      v.wanted = null;
      v.video.replaceChildren();
      v.blocked.hidden = true;
      v.spinner.hidden = true;
    }
    async function openStream(v) {
      const { video } = v.state;
      if (v.choice.video !== video.uid) v.choice = { video: video.uid, audio: null, burn: null };
      const ticket = (v.wanted = `${video.uid}|${v.choice.audio}|${v.choice.burn}|${audio.mbps}`);
      v.stream = null;
      v.video.pause();
      const res = await ask('jf:stream', { id: v.id, caps: window.WssJellyfinPlayer.caps(), audio: v.choice.audio, burn: v.choice.burn, mbps: audio.mbps }, 45000);
      if (v.wanted !== ticket || views.get(v.id) !== v || v.tile.hidden) return;
      if (res.stale) { v.wanted = null; return; }
      if (res.error) { failed(v, res.error); return; }
      // A língua escolhida no vídeo anterior, se este tem.
      const spoken = audio.lang && v.choice.audio === null ? res.audio.find((t) => t.lang === audio.lang) : null;
      if (spoken && spoken.index !== res.audioNow && res.audio.find((t) => t.index === res.audioNow)?.lang !== audio.lang) { v.choice.audio = spoken.index; openStream(v); return; }
      deps.setStatus(v, '');
      v.player ||= window.WssJellyfinPlayer.create(v.video, { onFail: () => failed(v) });
      v.stream = res;
      v.seq = v.state.seq;
      v.readyFor = null;
      v.late = true;
      v.seekedAt = performance.now();
      v.player.open(res, expected(v.state));
      applySubs(v);
      sync(v);
    }
    // Caiu no meio (a rede, o Jellyfin, a volta para a sala): pede de novo antes de desistir.
    function failed(v, text) {
      if (views.get(v.id) !== v || v.tile.hidden || !v.state.video) return;
      const ticket = v.wanted;
      v.stream = null;
      v.fails += 1;
      if (v.fails > 3) { v.spinner.hidden = true; deps.setStatus(v, text || __('Não foi possível tocar este vídeo.')); socket.emit('jf:unwatch', { id: v.id }); return; }
      setTimeout(() => { if (v.wanted === ticket && v.state.video && !v.tile.hidden) { v.wanted = null; sync(v); } }, 1000 * v.fails);
    }
    // Legendas de texto entram por cima; as que são imagem o Jellyfin põe no próprio vídeo.
    function applySubs(v) {
      v.video.replaceChildren();
      if (!v.stream || v.choice.burn !== null || !audio.subs) return;
      const text = v.stream.subs.filter((t) => t.text);
      const pick = text.find((t) => t.index === v.choice.sub) || text.find((t) => t.lang === audio.subs);
      if (!pick) return;
      const track = el('track');
      track.kind = 'subtitles';
      track.label = pick.label;
      track.src = `${v.stream.url}/sub-${pick.index}.vtt`;
      v.video.append(track);
      track.track.mode = 'showing';
    }
    function seekTo(v, time) {
      v.seekedAt = performance.now();
      v.player.seek(time);
    }
    function sync(v) {
      const st = v.state, { video } = v;
      if (!st.video) { if (v.wanted || v.player) { closePlayer(v); deps.setStatus(v, ''); } return; }
      if (v.wanted === null || !v.wanted.startsWith(`${st.video.uid}|`)) { if (v.wanted !== null) { v.fails = 0; deps.setStatus(v, ''); } openStream(v); }
      if (!v.stream) { v.spinner.hidden = v.fails > 3; return; }
      const want = expected(st);
      if (st.video.duration && want < st.video.duration - 2) v.endedSent = null;
      if (v.seq !== st.seq) { v.seq = st.seq; if (Math.abs(video.currentTime - want) > 0.3) seekTo(v, want); }
      const loaded = video.readyState >= 3 && !video.seeking;
      v.spinner.hidden = loaded && !st.hold || !v.blocked.hidden;
      if (loaded) v.fails = 0;
      if (st.hold) {
        if (!video.paused) video.pause();
        if (loaded && v.readyFor !== st.seq) { v.readyFor = st.seq; socket.emit('jf:ready', { id: v.id, seq: st.seq }); }
        return;
      }
      if (loaded) v.stalledAt = 0; else v.stalledAt ||= performance.now();
      const drift = video.currentTime - want;
      const quiet = performance.now() - v.seekedAt > 1500 && (loaded || performance.now() - v.stalledAt > 8000);
      if (st.playing && !video.ended) play(v); else if (!st.playing && !video.paused) video.pause();
      // Abriu com a sala já andando (entrou depois, trocou o áudio): alcança de uma vez.
      const late = v.late && loaded && st.playing && !video.paused;
      if (late) v.late = false;
      if (late && Math.abs(drift) > 0.3) seekTo(v, want + 0.1);
      else if (quiet && Math.abs(drift) > (st.playing ? DRIFT : 0.3)) seekTo(v, want);
      const rate = st.playing && Math.abs(drift) > 0.2 && Math.abs(drift) <= DRIFT ? (drift > 0 ? 0.95 : 1.05) : 1;
      if (video.playbackRate !== rate && (rate !== 1 || Math.abs(drift) < 0.06 || !st.playing || Math.abs(drift) > DRIFT)) video.playbackRate = rate;
    }
    function ended(v) {
      const st = v.state;
      if (!st.video || !st.playing || st.hold || v.endedSent === st.video.uid) return;
      v.endedSent = st.video.uid;
      socket.emit('jf:ended', { id: v.id, video: st.video.uid });
    }
    setInterval(() => {
      for (const v of views.values()) {
        if (v.tile.hidden) continue;
        sync(v);
        const st = v.state;
        if (st.video?.duration && st.playing && !st.hold && expected(st) >= st.video.duration - 0.25) ended(v);
      }
    }, 1000);
    setInterval(() => { for (const v of views.values()) if (!v.tile.hidden && v.state.video) paintProgress(v); }, 250);

    // ---------- menu ----------
    const reopen = (v) => { v.fails = 0; openStream(v); };
    function openMenu(v, e, owner = null) {
      const st = v.state;
      const items = [];
      if (isOwner(st)) {
        items.push({ label: __('Quem controla'), iconEl: icon('users'), sub: () => {
          const list = people().filter((u) => u.id !== myId() && !u.bot && !u.kind);
          const everyone = { label: __('Todos podem adicionar à fila'), iconEl: icon('list'), switch: Boolean(v.state.openQueue), run: async (on) => {
            const ok = fail(await ask('jf:options', { id: v.id, openQueue: on }));
            if (ok) saveJson(OPEN_KEY, on);
            return ok;
          } };
          return [everyone, { sep: true }, ...(list.length ? list.map((u) => {
            const on = (v.state.controllers || []).includes(u.id);
            return { label: u.name, checked: on, iconEl: avatar(u.name), run: () => ask('jf:controllers', { id: v.id, user: u.id, on: !on }).then(fail) };
          }) : [{ label: __('Ninguém mais na sala'), disabled: true, run: () => {} }])];
        } });
      }
      if (canAdd(st) && st.video) items.push({ label: __('Biblioteca'), iconEl: icon('library'), run: () => setLibraryOpen(v, true) });
      if (canAdd(st)) items.push({ label: __('Fila'), iconEl: icon('list'), run: () => setQueueOpen(v, true) });
      const { stream } = v;
      if (stream) {
        const subNow = v.choice.burn ?? (v.video.querySelector('track') ? stream.subs.find((t) => t.text && (t.index === v.choice.sub || (v.choice.sub === undefined && t.lang === audio.subs)))?.index : null);
        items.push({ label: __('Legendas'), iconEl: icon('captions'), disabled: !stream.subs.length, sub: () => [
          { label: __('Desligadas'), checked: subNow === null || subNow === undefined, run: () => {
            audio.subs = '';
            saveJson(AUDIO_KEY, audio);
            const burned = v.choice.burn !== null;
            v.choice.burn = null;
            v.choice.sub = undefined;
            if (burned) reopen(v); else applySubs(v);
          } },
          ...stream.subs.map((t) => ({ label: t.label, checked: subNow === t.index, run: () => {
            const burned = v.choice.burn !== null;
            v.choice.sub = t.index;
            v.choice.burn = t.text ? null : t.index;
            if (t.text) { audio.subs = t.lang || 'und'; saveJson(AUDIO_KEY, audio); }
            if (burned || !t.text) reopen(v); else applySubs(v);
          } }))] });
        if (stream.audio.length > 1) items.push({ label: __('Áudio'), iconEl: icon('volume'), sub: () => stream.audio.map((t) => ({ label: t.label, checked: t.index === stream.audioNow, run: () => {
          if (t.index === stream.audioNow) return;
          v.choice.audio = t.index;
          audio.lang = t.lang;
          saveJson(AUDIO_KEY, audio);
          reopen(v);
        } })) });
        const max = stream.maxMbps || 0;
        const levels = QUALITY.filter((q) => !max || (q && q <= max));
        const now = audio.mbps && (!max || audio.mbps <= max) ? audio.mbps : max;
        items.push({ label: __('Qualidade'), iconEl: icon('sliders'), sub: () => levels.map((q) => ({ label: q ? __('Até {n} Mbps', { n: q }) : __('Original'), checked: q === now, run: () => {
          if (q === now) return;
          audio.mbps = q;
          saveJson(AUDIO_KEY, audio);
          for (const x of views.values()) if (x.state.video && !x.tile.hidden) reopen(x);
        } })) });
      }
      if (st.video) items.push(...(deps.markItems?.(v) || []));
      items.push({ sep: true });
      if (isOwner(st)) items.push({ label: __('Encerrar o Jellyfin'), iconEl: icon('close'), run: stop });
      else items.push({ label: __('Parar de assistir'), iconEl: icon('eyeOff'), run: () => hide(v.id) });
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
      closePlayer(v);
      clearTimeout(v.noticeTimer);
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
      closePlayer(v);
      socket.emit('jf:unwatch', { id });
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
      v.fails = 0;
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
    // A lista chega ao entrar e ao voltar de uma queda: o endereço do vídeo de antes não vale mais.
    socket.on('jf:list', (msg) => {
      const list = Array.isArray(msg?.sessions) ? msg.sessions : [];
      const ids = new Set(list.map((st) => st.id));
      for (const [id, v] of [...views]) { if (!ids.has(id)) close(id); else { v.wanted = null; v.stream = null; v.fails = 0; } }
      for (const st of list) upsert(st);
    });
    socket.on('jf:state', upsert);
    socket.on('jf:closed', (msg) => close(msg?.id));

    const mine = () => [...views.values()].find((v) => isOwner(v.state)) || null;
    async function start() {
      const res = await ask('jf:start', { openQueue: loadJson(OPEN_KEY, false) === true });
      if (fail(res) && views.has(res.id)) show(res.id);
    }
    async function stop() {
      const v = mine();
      if (v) fail(await ask('jf:stop', { id: v.id }));
    }
    function ofUser(userId) {
      const v = [...views.values()].find((x) => x.state.owner === userId);
      return v ? { id: v.id, hidden: v.tile.hidden, title: v.state.video?.title || '' } : null;
    }

    let lastUsed = null;
    document.addEventListener('pointerdown', (e) => { const v = [...views.values()].find((x) => x.tile.contains(e.target)); if (v) lastUsed = v.id; }, true);
    const onScreen = () => [...views.values()].filter((v) => !v.tile.hidden && v.state.video);
    function current() {
      const list = onScreen();
      return list.find((v) => document.fullscreenElement === v.tile) || (document.fullscreenElement ? null
        : list.find((v) => v.tile.matches(':hover')) || list.find((v) => v.id === lastUsed) || list[0] || null);
    }
    function togglePlay() {
      const v = current();
      if (v) v.toggle();
      return Boolean(v);
    }
    function onMedia() {
      const list = onScreen();
      return list.find((v) => document.fullscreenElement === v.tile) || list.find((v) => v.id === lastUsed) || list.find((v) => v.state.playing) || list[0] || null;
    }
    function media() {
      const v = onMedia();
      if (!v) return null;
      const { video, playing } = v.state;
      return { title: video.title, artist: 'Jellyfin', album: '', cover: video.art ? new URL(video.art, location.href).href : '', duration: video.duration || 0, position: Math.max(0, expected(v.state)), paused: !playing };
    }

    return { start, stop, mine: () => Boolean(mine()), ofUser, show, toggle: togglePlay, canToggle: () => Boolean(current()), hovered: () => Boolean(onScreen().find((v) => document.fullscreenElement === v.tile || v.tile.matches(':hover'))), media, toggleMedia: () => onMedia()?.toggle() };
  }

  window.WssJellyfin = Object.freeze({ create });
})();

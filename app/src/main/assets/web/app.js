// WSS Mobile: uma tela a mais da sua sessão no app do PC. Tudo passa pelo PC (rede local):
// o estado da sala, o chat e as marcações chegam como eventos; as transmissões e a voz,
// por WebRTC com o próprio PC. O que você faz aqui sai pela conexão do PC, como se fosse lá.
(() => {
  'use strict';
  const N = window.WssNative;
  const $ = (id) => document.getElementById(id);

  const ICONS = {
    screen: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    people: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
    menu: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
    send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M16 21h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>',
    minimize: '<path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    volumeX: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="m22 9-6 6M16 9l6 6"/>',
    pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/>',
    micOff: '<path d="m2 2 20 20M18.89 13.23A7.12 7.12 0 0 0 19 12v-2M5 10v2a7 7 0 0 0 12 5M15 9.34V5a3 3 0 0 0-5.68-1.33M9 9v3a3 3 0 0 0 5.12 2.12M12 19v3"/>',
    headphones: '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
    headphonesOff: '<path d="M21 14h-1.343"/><path d="M9.128 3.47A9 9 0 0 1 21 12v3.343"/><path d="m2 2 20 20"/><path d="M20.414 20.414A2 2 0 0 1 19 21h-1a2 2 0 0 1-2-2v-3"/><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 2.636-6.364"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
    phoneOff: '<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91M22 2 2 22"/>',
    broadcast: '<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14"/>',
  };
  const svg = (name, cls = '') => `<svg viewBox="0 0 24 24" class="${cls}" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  const setIcon = (node, name, label) => { node.innerHTML = svg(name); if (label) node.setAttribute('aria-label', label); };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  // ---------- estado ----------
  const app = {
    conn: 'connecting', // connecting | open | waiting | unpaired
    connError: '',
    ip: '',
    room: null, // { me, users, streams, voice, reactions }
    chat: [],
    tab: 'streams',
    unread: 0,
    seenId: 0,
  };
  let config = { paired: false, pcName: '', device: '', version: '', ui: '{}' };
  let ui = { muted: {}, volume: {} };
  try { if (N) config = JSON.parse(N.config()); } catch {}
  try { ui = { muted: {}, volume: {}, ...JSON.parse(config.ui || '{}') }; } catch {}
  const saveUi = () => { try { N && N.saveUi(JSON.stringify(ui)); } catch {} };
  const sendRoom = (msg) => { if (N) N.send(JSON.stringify(msg)); };

  let toastTimer = null;
  function toast(text, ms = 3500) {
    const t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }

  // ---------- cores (iguais às da sala: a cor da pessoa, ou o tom do nick) ----------
  function nameHue(name) {
    let h = 0;
    for (const ch of String(name || '')) h = (h * 31 + ch.codePointAt(0)) % 360;
    return h;
  }
  function colorOf(name) {
    const u = app.room && app.room.users.find((x) => x.name === name);
    if (u && /^#[0-9a-f]{6}$/i.test(u.color || '')) return u.color;
    const hue = u && Number.isFinite(u.hue) && u.hue >= 0 ? u.hue : nameHue(name);
    return `hsl(${hue} 70% 65%)`;
  }
  function avatar(name) {
    const a = el('span', 'avatar', (String(name || '?').trim()[0] || '?').toUpperCase());
    a.style.background = colorOf(name);
    return a;
  }
  const SOURCES = { camera: __('Câmera do celular'), game: __('Jogo'), app: __('Captura do app') };
  const kindLabel = (s) => (s.kind === 'obs' ? SOURCES[s.source] || 'OBS' : __('Tela'));

  // ---------- pareamento ----------
  function showPair(text = '', err = false) {
    $('main').hidden = true;
    closeViewer();
    $('pair').hidden = false;
    const st = $('pair-status');
    st.textContent = text;
    st.classList.toggle('err', err);
    if (!$('pair-ip').value && config.host) $('pair-ip').value = config.host.split(':')[0];
  }
  function setPairBusy(busy, text) {
    $('btn-scan').disabled = busy;
    $('btn-pair').disabled = busy;
    $('pair-ip').disabled = busy;
    $('btn-pair-cancel').hidden = !busy;
    $('pair-status').textContent = text || '';
    $('pair-status').classList.remove('err');
  }
  $('btn-scan').addEventListener('click', () => N && N.scan());
  $('pair-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const ip = $('pair-ip').value.trim();
    if (!ip) return;
    setPairBusy(true, __('Procurando o PC…'));
    N && N.pair(ip);
  });
  $('btn-pair-cancel').addEventListener('click', () => { N && N.cancelPair(); setPairBusy(false, ''); });

  function showMain() {
    $('pair').hidden = true;
    $('main').hidden = false;
    $('pc-name').textContent = config.pcName || 'PC';
    render();
  }

  // Os avisos do lado nativo (Link.kt, PcLink.kt, MainActivity.kt) chegam em português; o que o
  // PC responde já vem na língua dele.
  void [__k('Pareamento removido no PC'), __k('Conexão com o PC caiu'), __k('PC não encontrado na rede'), __k('QR não é do WSS Mobile'), __k('IP inválido'),
    __k('Não é o app do PC'), __k('Recusado no PC'), __k('Ninguém respondeu no PC'), __k('Resposta inválida do PC')];
  function errorText(error) {
    const code = /^Erro (\d+)$/.exec(error || '');
    return code ? __('Erro {code}', { code: code[1] }) : error ? __(error) : '';
  }

  // ---------- conexão ----------
  function renderConn() {
    const dot = $('conn-dot');
    dot.className = 'dot' + (app.conn === 'open' && app.room ? ' ok' : app.conn === 'waiting' ? ' err' : '');
    const roomName = app.room && app.room.room && app.room.room.name;
    $('conn-text').textContent = app.conn === 'open' ? (app.room ? roomName || __('Conectado') : __('Entrando…'))
      : app.conn === 'waiting' ? (app.connError || __('Sem conexão')) : __('Conectando…');
  }

  function onStatus(s) {
    app.conn = s.state;
    app.connError = errorText(s.error);
    if (s.ip) app.ip = s.ip;
    if (s.state !== 'open') { app.room = null; closeAllPeers(); }
    if (s.state === 'unpaired') {
      config.paired = false;
      showPair(s.error || '', Boolean(s.error));
      return;
    }
    renderConn();
    if (s.state !== 'open') render();
  }

  // ---------- eventos do PC ----------
  function onEvent(m) {
    switch (m.type) {
      case 'hello':
        config.pcName = m.name || config.pcName;
        app.client = m.client || '';
        $('pc-name').textContent = config.pcName || 'PC';
        sendRoom({ type: 'hello', features: ['camera'] });
        break;
      case 'state': {
        const before = app.room;
        app.room = { me: m.me, users: m.users || [], streams: m.streams || [], voice: m.voice || {}, reactions: m.reactions || [], camera: m.camera || null,
          room: m.room || null, features: Array.isArray(m.features) ? m.features : [] };
        if (!before) renderConn();
        syncVoice();
        render();
        if (viewer && !app.room.streams.some((s) => s.id === viewer.id)) { closeViewer(); toast(__('A transmissão acabou.')); }
        else if (viewer && viewer.waiting) { viewer.waiting = false; setViewerStatus(__('Conectando…')); sendRoom({ type: 'watch', stream: viewer.id, on: true }); }
        break;
      }
      case 'chat':
        // Também quando o PC troca de sala: o chat é o da sala nova.
        app.chat = (m.history || []).slice(-200);
        setCompose(null);
        if (!app.seenId) app.seenId = app.chat.length ? app.chat[app.chat.length - 1].id : 0;
        renderChat(true);
        break;
      case 'room': onRoomEvent(m.event, m.data || {}); break;
      case 'rtc': onRtc(m).catch((e) => console.warn('rtc', e)); break;
      case 'reply': onReply(m); break;
      case 'camera': if (m.on) startCamera(m.facing === 'user' ? 'user' : 'environment'); else stopCamera(false); break;
      case 'bye': app.room = null; closeAllPeers(); if (m.reason) toast(m.reason); render(); break;
    }
  }

  function onRoomEvent(event, d) {
    if (event === 'chat:message') {
      if (app.chat.some((x) => x.id === d.id)) return;
      app.chat.push(d);
      if (app.chat.length > 200) app.chat.shift();
      appendChat(d);
      if (viewer && d.name !== myName() && chatSummary(d)) viewerChatLine(d);
      if (app.tab !== 'chat' && d.name !== myName()) { app.unread++; renderBadges(); }
      else app.seenId = d.id;
    } else if (event === 'chat:edited') {
      onChatEdited(d);
    } else if (event === 'chat:reaction') {
      onChatReaction(d);
    } else if (event === 'chat:cleared') {
      app.chat = [];
      setCompose(null);
      renderChat(true);
    } else if (event === 'react') {
      if (viewer && d.stream === viewer.id) floatReaction(d.emoji, d.name);
    } else if (event === 'ping') {
      if (viewer && d.stream === viewer.id) showPing(d.x, d.y, colorOf(d.name));
    } else if (event === 'draw') {
      if (viewer && d.stream === viewer.id) remoteDraw(d);
    } else if (event === 'draw:undo') {
      removeStroke(`${d.stream}|${d.name}|${d.id}`);
    } else if (event === 'draw:clear') {
      for (const [key, s] of strokes) if (key.startsWith(`${d.stream}|${d.name}|`)) fadeStroke(key, s, 0);
    } else if (event === 'draw:release') {
      for (const [key, s] of strokes) if (s.hold === 'alt' && key.split('|')[1] === d.name) fadeStroke(key, s, 0);
    }
  }

  const myName = () => (app.room && app.room.me ? app.room.me.name : '');

  const replies = new Map();
  let refCounter = 0;
  function emit(event, data, done) {
    const ref = done ? `r${++refCounter}` : undefined;
    if (done) {
      replies.set(ref, done);
      setTimeout(() => { if (replies.delete(ref)) done({ error: __('O PC não respondeu.') }); }, 8000);
    }
    sendRoom({ type: 'emit', event, data, ref });
  }
  function onReply(m) {
    const done = replies.get(m.ref);
    if (!done) return;
    replies.delete(m.ref);
    done(m);
  }

  // ---------- renderização ----------
  function render() {
    renderConn();
    renderCamera();
    renderStreams();
    renderPeople();
    renderVoice();
    renderBadges();
  }

  function liveStreams() {
    if (!app.room) return [];
    return app.room.streams.slice().sort((a, b) => (a.mine - b.mine) || a.name.localeCompare(b.name));
  }

  function renderStreams() {
    const list = $('stream-list');
    const streams = liveStreams();
    list.replaceChildren(...streams.map((s) => {
      const li = el('li', 'card');
      const thumb = el('span', 'card-thumb', (s.name.trim()[0] || '?').toUpperCase());
      thumb.style.background = colorOf(s.name);
      thumb.append(el('span', 'live-dot'));
      const info = el('div', 'card-info');
      info.append(el('b', null, s.mine ? __('Você') : s.name), el('small', null, kindLabel(s)));
      const btn = el('button', 'btn primary', __('Assistir'));
      btn.type = 'button';
      li.append(thumb, info, btn);
      li.addEventListener('click', () => openViewer(s.id));
      return li;
    }));
    const empty = $('streams-empty');
    empty.hidden = streams.length > 0;
    empty.querySelector('b').textContent = app.room ? __('Ninguém transmitindo') : app.conn === 'waiting' ? __('Sem conexão com o PC') : __('Conectando ao PC…');
    empty.querySelector('.muted').textContent = app.room ? __('Quando alguém começar, aparece aqui.')
      : app.conn === 'waiting' ? (app.connError || __('Abra o app no PC e entre na sala.')) : '';
  }

  function voiceIcon(v) {
    if (!v) return '';
    if (v.deafened) return svg('headphonesOff', 'off');
    if (v.muted) return svg('micOff', 'off');
    return svg('mic');
  }

  function renderPeople() {
    const list = $('people-list');
    if (!app.room) { list.replaceChildren(); return; }
    const me = app.room.me && app.room.me.id;
    const people = app.room.users.filter((u) => u.kind !== 'obs')
      .sort((a, b) => (b.id === me) - (a.id === me) || Boolean(b.sharing) - Boolean(a.sharing) || a.name.localeCompare(b.name));
    const items = [];
    const add = (label, arr) => {
      if (!arr.length) return;
      items.push(el('li', 'section-label', label));
      for (const u of arr) {
        const li = el('li', 'person');
        const info = el('div', 'person-info');
        info.append(el('b', null, u.id === me ? __('{name} (você)', { name: u.name }) : u.name));
        const sub = [];
        const live = app.room.streams.find((s) => s.id === u.id || app.room.users.some((o) => o.kind === 'obs' && o.ownerId === u.id && o.id === s.id));
        if (u.bot) sub.push('bot');
        if (u.playing) sub.push(__('Jogando {playing}', { playing: u.playing }));
        if (sub.length) info.append(el('small', null, sub.join(' · ')));
        li.append(avatar(u.name), info);
        if (live) {
          li.append(el('span', 'tag live', __('AO VIVO')));
          li.addEventListener('click', () => openViewer(live.id));
        }
        if (u.voice) li.insertAdjacentHTML('beforeend', voiceIcon(u.voice));
        items.push(li);
      }
    };
    add(__('Na voz'), people.filter((u) => u.voice));
    add(__('Na sala'), people.filter((u) => !u.voice));
    list.replaceChildren(...items);
  }

  function renderBadges() {
    const n = app.room ? app.room.streams.filter((s) => !s.mine).length : 0;
    $('live-badge').hidden = !n;
    $('live-badge').textContent = n;
    $('chat-badge').hidden = !app.unread;
    $('chat-badge').textContent = app.unread > 99 ? '99+' : app.unread;
    const people = app.room ? app.room.users.filter((u) => u.kind !== 'obs').length : 0;
    $('people-badge').hidden = !people;
    $('people-badge').textContent = people;
  }

  // ---------- abas ----------
  function setTab(tab) {
    app.tab = tab;
    for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === tab);
    for (const v of ['streams', 'chat', 'people']) $(`view-${v}`).hidden = v !== tab;
    if (tab === 'chat') {
      app.unread = 0;
      if (app.chat.length) app.seenId = app.chat[app.chat.length - 1].id;
      renderBadges();
      scrollChat();
    }
  }
  for (const b of document.querySelectorAll('.tab')) b.addEventListener('click', () => setTab(b.dataset.tab));
  for (const n of document.querySelectorAll('[data-icon]')) n.innerHTML = svg(n.dataset.icon);
  $('streams-empty').querySelector('.empty-icon').innerHTML = svg('broadcast');

  // ---------- chat ----------
  // Como no PC: respostas, edição, reações, imagens e clipes (só o cartão: a imagem fica no
  // servidor, e o celular só fala com o PC), comandos de bot e mensagens só para você.
  const CHAT_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥', '👏', '🎉', '💀', '🤔', '👀', '✅'];
  const chatTime = (at) => new Date(at).toLocaleTimeString(WssI18n.locale(), { hour: '2-digit', minute: '2-digit' });
  const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const excerpt = (t) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const canReply = () => Boolean(app.room && Array.isArray(app.room.features) && app.room.features.includes('chat-reply'));
  let chatLast = null;
  const chatLines = new Map(); // id -> <li>
  let compose = null; // { mode: 'reply' | 'edit', msg }

  // Te citaram: @seu nick no texto ou uma resposta a uma mensagem sua.
  function mentionsMe(msg) {
    const me = myName();
    if (!me || !msg || msg.name === me) return false;
    if (msg.replyTo && msg.replyTo.name === me) return true;
    return new RegExp(`@${escapeRe(me)}(?![\\p{L}\\p{N}_])`, 'iu').test(msg.text || '');
  }

  function mmss(t) { return `${Math.floor(t / 60)}:${String(Math.floor(t) % 60).padStart(2, '0')}`; }
  function shareLabel(sh) {
    const span = sh.to > 0 ? __('trecho {from}–{to}', { from: mmss(sh.at || 0), to: mmss(sh.to) }) : sh.at > 0 ? __('a partir de {time}', { time: mmss(sh.at) }) : '';
    return [sh.kind === 'clip' ? __('Clipe de {name}', { name: sh.owner }) : __('Print de {name}', { name: sh.owner }), sh.game, span].filter(Boolean).join(' · ');
  }
  // O que a mensagem diz, numa linha (avisos e o chat por cima da transmissão).
  const chatSummary = (msg) => msg.text || (msg.image ? __('Imagem') : msg.share ? shareLabel(msg.share) : (msg.files || []).map((f) => f.name).join(', '));

  function renderMsgBody(body, msg) {
    body.replaceChildren();
    const text = el('div', 'msg-text');
    const command = msg.command && msg.command.name && new RegExp(`^/${escapeRe(msg.command.name)}(?=\\s|$)`, 'iu').exec(msg.text || '');
    if (command) text.append(el('span', 'msg-command', command[0]), document.createTextNode(msg.text.slice(command[0].length)));
    else if (msg.text) text.textContent = msg.text;
    if (msg.edited) text.append(el('span', 'msg-edited', __('editado')));
    if (msg.text || msg.edited) body.append(text);
    if (msg.image) body.append(el('div', 'msg-card', __('Imagem · veja no PC')));
    if (msg.share) body.append(el('div', 'msg-card', shareLabel(msg.share)));
    for (const f of msg.files || []) body.append(el('div', 'msg-card', __('{name} · veja no PC', { name: f.name })));
    const list = Array.isArray(msg.reactions) ? msg.reactions : [];
    if (list.length) {
      const row = el('div', 'msg-reactions');
      for (const r of list) {
        const chip = el('button', 'msg-reaction', `${r.emoji} ${r.names.length}`);
        chip.type = 'button';
        chip.classList.toggle('mine', r.names.includes(myName()));
        chip.setAttribute('aria-label', `${r.emoji} ${r.names.join(', ')}`);
        chip.addEventListener('click', (e) => { e.stopPropagation(); reactTo(msg, r.emoji); });
        row.append(chip);
      }
      body.append(row);
    }
  }

  function buildChatLine(msg, grouped) {
    const li = el('li', 'msg');
    li.classList.toggle('grouped', Boolean(grouped));
    li.classList.toggle('mention', mentionsMe(msg));
    li.classList.toggle('private', Boolean(msg.private));
    li.append(avatar(msg.name));
    const main = el('div', 'msg-body');
    if (msg.replyTo) {
      const quote = el('div', 'msg-quote');
      const qn = el('b', null, msg.replyTo.name);
      qn.style.color = colorOf(msg.replyTo.name);
      quote.append(qn, el('span', null, msg.replyTo.deleted ? __('Mensagem apagada') : msg.replyTo.text || ''));
      main.append(quote);
    }
    if (!grouped) {
      const meta = el('div', 'msg-meta');
      const name = el('b', null, msg.name);
      name.style.color = colorOf(msg.name);
      meta.append(name);
      if (msg.bot) meta.append(el('span', 'tag', 'BOT'));
      if (msg.private) meta.append(el('span', 'tag', __('Só você vê')));
      meta.append(el('time', null, chatTime(msg.at)));
      main.append(meta);
    }
    const body = el('div');
    renderMsgBody(body, msg);
    body.dataset.role = 'body';
    main.append(body);
    li.append(main);
    li.addEventListener('contextmenu', (e) => { e.preventDefault(); openMsgMenu(msg); });
    let pressTimer = null;
    li.addEventListener('pointerdown', () => { pressTimer = setTimeout(() => openMsgMenu(msg), 450); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) li.addEventListener(ev, () => clearTimeout(pressTimer));
    return li;
  }

  function appendChat(msg) {
    const grouped = !msg.replyTo && !msg.private && chatLast && !chatLast.private && chatLast.name === msg.name && msg.at - chatLast.at < 300000;
    const li = buildChatLine(msg, grouped);
    chatLines.set(msg.id, li);
    const list = $('chat-list');
    const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 80 || msg.name === myName();
    list.append(li);
    $('chat-empty').hidden = true;
    chatLast = { name: msg.name, at: msg.at, private: Boolean(msg.private) };
    if (stick) scrollChat();
  }

  // Mudou o texto ou as reações de uma mensagem: só a linha dela.
  function refreshChatLine(msg) {
    const li = chatLines.get(msg.id);
    if (!li) return;
    const list = $('chat-list');
    const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
    renderMsgBody(li.querySelector('[data-role="body"]'), msg);
    li.classList.toggle('mention', mentionsMe(msg));
    if (atEnd) scrollChat();
  }

  function renderChat() {
    $('chat-list').replaceChildren();
    chatLines.clear();
    chatLast = null;
    for (const m of app.chat) appendChat(m);
    $('chat-empty').hidden = app.chat.length > 0;
    app.unread = app.tab === 'chat' ? 0 : app.chat.filter((m) => m.id > app.seenId && m.name !== myName()).length;
    renderBadges();
    scrollChat();
  }

  function onChatEdited(d) {
    const msg = app.chat.find((m) => m.id === d.id);
    if (!msg || typeof d.text !== 'string') return;
    msg.text = d.text;
    msg.edited = d.edited;
    refreshChatLine(msg);
    for (const m of app.chat) {
      if (!m.replyTo || m.replyTo.id !== d.id) continue;
      m.replyTo.text = excerpt(d.text);
      const q = chatLines.get(m.id)?.querySelector('.msg-quote span');
      if (q) q.textContent = m.replyTo.text;
    }
  }

  function onChatReaction(d) {
    const msg = app.chat.find((m) => m.id === d.id);
    if (!msg || !Array.isArray(d.reactions)) return;
    if (d.reactions.length) msg.reactions = d.reactions;
    else delete msg.reactions;
    refreshChatLine(msg);
  }

  function reactTo(msg, emoji) {
    emit('chat:react', { id: msg.id, emoji }, (res) => { if (res && res.error) chatError(res.error); });
  }

  function scrollChat() { const l = $('chat-list'); l.scrollTop = l.scrollHeight; }
  let chatErrTimer = null;
  function chatError(text) {
    const e = $('chat-error');
    e.textContent = text;
    e.hidden = false;
    clearTimeout(chatErrTimer);
    chatErrTimer = setTimeout(() => { e.hidden = true; }, 4000);
  }

  // Segurar uma mensagem: reagir, responder, editar (a sua) e copiar.
  let menuMsg = null;
  function openMsgMenu(msg) {
    if (!app.room) return;
    menuMsg = msg;
    const emojis = $('msg-emojis');
    emojis.replaceChildren(...CHAT_EMOJIS.map((emoji) => {
      const b = el('button', null, emoji);
      b.type = 'button';
      b.classList.toggle('mine', Boolean(msg.reactions && msg.reactions.some((r) => r.emoji === emoji && r.names.includes(myName()))));
      b.addEventListener('click', () => { closeMsgMenu(); reactTo(msg, emoji); });
      return b;
    }));
    $('btn-msg-reply').hidden = !canReply();
    $('btn-msg-edit').hidden = msg.name !== myName() || Boolean(msg.command) || Boolean(msg.bot);
    $('btn-msg-copy').hidden = !msg.text;
    $('msg-menu').hidden = false;
  }
  function closeMsgMenu() { $('msg-menu').hidden = true; menuMsg = null; }
  $('msg-menu').addEventListener('click', (e) => { if (e.target === $('msg-menu')) closeMsgMenu(); });
  $('btn-msg-reply').addEventListener('click', () => { const m = menuMsg; closeMsgMenu(); setCompose({ mode: 'reply', msg: m }); });
  $('btn-msg-edit').addEventListener('click', () => { const m = menuMsg; closeMsgMenu(); setCompose({ mode: 'edit', msg: m }); });
  $('btn-msg-copy').addEventListener('click', () => {
    const m = menuMsg;
    closeMsgMenu();
    navigator.clipboard?.writeText(m.text || '').then(() => toast(__('Mensagem copiada.')), () => {});
  });

  function setCompose(next) {
    const wasEdit = compose && compose.mode === 'edit';
    compose = next && next.msg ? next : null;
    $('chat-compose').hidden = !compose;
    const input = $('chat-input');
    if (!compose) { if (wasEdit) input.value = ''; return; }
    const label = $('chat-compose-text');
    if (compose.mode === 'reply') label.replaceChildren(...WssI18n.nodes('Respondendo a {name}', { name: el('b', null, compose.msg.name) }));
    else { label.textContent = __('Editando mensagem'); input.value = compose.msg.text || ''; }
    input.focus();
  }
  setIcon($('btn-compose-close'), 'close', __('Cancelar'));
  $('btn-compose-close').addEventListener('click', () => setCompose(null));

  setIcon($('btn-send'), 'send', __('Enviar'));
  $('chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('chat-input');
    const text = input.value.trim();
    if (!app.room) return chatError(__('Sem conexão com o PC.'));
    const mode = compose;
    if (mode && mode.mode === 'edit') {
      if (!text) return;
      setCompose(null);
      input.value = '';
      emit('chat:edit', { id: mode.msg.id, text }, (res) => { if (res && res.error) chatError(res.error); });
      return;
    }
    if (!text) return;
    input.value = '';
    const replyTo = mode && mode.mode === 'reply' ? mode.msg.id : null;
    if (replyTo) setCompose(null);
    emit('chat:send', replyTo ? { text, replyTo } : text, (res) => {
      if (!res || !res.error) return;
      if (!input.value) input.value = text;
      chatError(res.error);
    });
  });

  // ---------- voz ----------
  // Na voz pelo PC (o PC fala e ouve) ou com a voz no celular: o celular ouve todo mundo e
  // o microfone dele entra no lugar do microfone do PC.
  let voicePeer = null; // { pc, audio, mic }
  let wantPhoneVoice = false;
  let joinToPhone = false; // entrou na voz pelo celular: a voz vem toda pra cá

  function renderVoice() {
    const bar = $('voice-bar');
    bar.replaceChildren();
    const v = app.room && app.room.voice;
    if (!v) { bar.hidden = true; return; }
    bar.hidden = false;
    if (!v.joined) {
      const join = el('button', 'btn primary', v.joining ? __('Entrando…') : __('Entrar na voz'));
      join.type = 'button';
      join.disabled = Boolean(v.joining);
      join.addEventListener('click', () => { joinToPhone = true; sendRoom({ type: 'voice', action: 'join' }); });
      const info = el('span', 'grow');
      const count = app.room.users.filter((u) => u.voice && u.kind !== 'obs').length;
      info.textContent = count ? __n(count, '{n} na voz', '{n} na voz') : __('Voz vazia');
      bar.append(info, join);
      return;
    }
    const info = el('span', 'grow');
    // Onde está a voz: no celular (com o mic dele, ou só ouvindo) ou no PC.
    const where = !v.phone ? __('pelo PC') : !voicePeer ? __('passando para o celular…') : voicePeer.mic ? __('no celular') : __('no celular · só ouvindo');
    info.replaceChildren(el('b', null, __('Na voz')), ` · ${where}`);
    const btn = (icon, label, cls, fn) => {
      const b = el('button', `icon-btn ${cls}`);
      b.type = 'button';
      setIcon(b, icon, label);
      b.addEventListener('click', fn);
      return b;
    };
    const micOn = !v.muted && !v.deafened && !v.noMic;
    bar.append(info,
      btn('phone', v.phone ? 'Voltar a voz para o PC' : 'Passar a voz para o celular', v.phone ? 'on' : '', togglePhoneVoice),
      btn(micOn ? 'mic' : 'micOff', micOn ? 'Silenciar' : 'Ligar o microfone', micOn ? '' : 'off', () => sendRoom({ type: 'voice', action: 'mic' })),
      btn(v.deafened ? 'headphonesOff' : 'headphones', v.deafened ? 'Voltar a ouvir' : 'Não ouvir', v.deafened ? 'off' : '', () => sendRoom({ type: 'voice', action: 'deafen' })),
      btn('phoneOff', 'Sair da voz', 'leave', () => { wantPhoneVoice = false; sendRoom({ type: 'voice', action: 'leave' }); }));
  }

  function togglePhoneVoice() {
    if (voicePeer || wantPhoneVoice) {
      wantPhoneVoice = false;
      sendRoom({ type: 'voice', action: 'phone', on: false });
      closeVoicePeer();
      return;
    }
    wantPhoneVoice = true;
    if (N) N.mic(); else startPhoneVoice();
  }

  function startPhoneVoice() {
    if (!wantPhoneVoice) return;
    sendRoom({ type: 'voice', action: 'phone', on: true });
  }

  // O PC confirma pelo estado; se a voz acabou (saiu, caiu), fecha aqui também.
  function syncVoice() {
    const v = app.room && app.room.voice;
    if (voicePeer && (!v || !v.joined || !v.phone)) closeVoicePeer();
    if (!v || !v.joined) wantPhoneVoice = false;
    // Entrou pelo celular: assim que o PC entrar na voz, ela passa toda pra cá (som e mic).
    if (v && v.joined && joinToPhone) {
      joinToPhone = false;
      if (!v.phone && !voicePeer) { wantPhoneVoice = true; if (N) N.mic(); else startPhoneVoice(); }
    }
  }

  function closeVoicePeer() {
    if (!voicePeer) return;
    const p = voicePeer;
    voicePeer = null;
    try { p.pc.close(); } catch {}
    if (p.mic) p.mic.getTracks().forEach((t) => t.stop());
    if (p.audio) { p.audio.srcObject = null; p.audio.remove(); }
    peers.delete('voice');
    N && N.mediaAudio(false);
    updateAwake();
    renderVoice();
  }

  // Com fone (bluetooth, com fio), sem cancelamento de eco: o som continua como mídia, no
  // fone, e não cai no "modo de chamada". No alto-falante, o eco precisa ser cancelado.
  async function getMic() {
    let headphones = false;
    try { headphones = Boolean(N && N.headphones()); } catch {}
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: !headphones, noiseSuppression: true, autoGainControl: true } });
    } catch {
      toast(__('Sem microfone: só ouvindo.'));
      return null;
    }
  }

  // ---------- WebRTC com o PC ----------
  const peers = new Map(); // 'stream:<id>' | 'voice' -> { pc, pending }

  function fixCandidate(c) {
    if (!c || !c.candidate || !app.ip) return c;
    return { ...c, candidate: c.candidate.replace(/^((?:a=)?candidate:\S+ \d+ \S+ \d+ )[0-9a-z-]+\.local( )/i, `$1${app.ip}$2`) };
  }

  function closePeer(id) {
    if (id === 'voice') return closeVoicePeer();
    const p = peers.get(id);
    if (!p) return;
    peers.delete(id);
    try { p.pc.close(); } catch {}
  }
  function closeAllPeers() {
    stopCamera(false);
    for (const id of [...peers.keys()]) closePeer(id);
    closeVoicePeer();
    if (viewer) { viewer.pc = null; setViewerStatus(app.conn === 'open' ? __('Reconectando…') : __('Sem conexão com o PC')); viewer.waiting = true; }
  }

  async function onRtc(m) {
    const id = String(m.id || '');
    if (id === 'camera') return onCameraRtc(m);
    if (m.close) {
      closePeer(id);
      if (viewer && id === `stream:${viewer.id}`) { setViewerStatus(m.error || __('Sem imagem')); viewer.pc = null; }
      if (id === 'voice' && m.error) toast(m.error);
      return;
    }
    if (m.sdp && m.sdp.type === 'offer') {
      closePeer(id);
      const pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
      const peer = { pc, pending: [] };
      peers.set(id, peer);
      const current = () => peers.get(id) === peer;
      pc.onicecandidate = (e) => { if (e.candidate && current()) sendRoom({ type: 'rtc', id, candidate: fixCandidate(e.candidate.toJSON()) }); };
      pc.onconnectionstatechange = () => {
        if (!current()) return;
        if (pc.connectionState === 'failed') {
          closePeer(id);
          sendRoom({ type: 'rtc', id, close: true });
          if (viewer && id === `stream:${viewer.id}`) { setViewerStatus(__('Sem conexão pela rede. Tentando de novo…')); retryViewer(); }
          if (id === 'voice') toast(__('A voz no celular caiu.'));
        }
      };
      if (id === 'voice') {
        const audio = el('audio');
        audio.autoplay = true;
        document.body.append(audio);
        const mic = await getMic();
        if (!current()) { mic && mic.getTracks().forEach((t) => t.stop()); audio.remove(); return; }
        voicePeer = { pc, audio, mic };
        pc.ontrack = (e) => { audio.srcObject = new MediaStream([e.track]); audio.play().catch(() => {}); };
        await pc.setRemoteDescription(m.sdp);
        const t = pc.getTransceivers().find((x) => x.receiver.track && x.receiver.track.kind === 'audio');
        if (t && mic) { await t.sender.replaceTrack(mic.getAudioTracks()[0]); t.direction = 'sendrecv'; }
        // O microfone do WebView liga o "modo de chamada": volta pra mídia (de novo logo
        // depois, pros Androids que não avisam a troca).
        if (N) { N.mediaAudio(true); setTimeout(() => voicePeer && N.mediaAudio(true), 600); setTimeout(() => voicePeer && N.mediaAudio(true), 2500); }
        updateAwake();
        renderVoice();
      } else {
        const stream = new MediaStream();
        pc.ontrack = (e) => {
          stream.addTrack(e.track);
          if (viewer && id === `stream:${viewer.id}`) attachViewer(stream);
        };
        await pc.setRemoteDescription(m.sdp);
      }
      for (const c of peer.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      const answer = await pc.createAnswer();
      if (!current()) return;
      await pc.setLocalDescription(answer);
      sendRoom({ type: 'rtc', id, sdp: pc.localDescription.toJSON() });
      return;
    }
    if (m.candidate) {
      const peer = peers.get(id);
      if (!peer) return;
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(m.candidate).catch(() => {});
      else peer.pending.push(m.candidate);
    }
  }

  // ---------- assistir ----------
  let viewer = null; // { id, name, stream, retry }
  const video = $('video');

  function streamById(id) { return app.room && app.room.streams.find((s) => s.id === id); }

  function openViewer(id) {
    const s = streamById(id);
    if (!s) return;
    if (viewer && viewer.id !== id) closeViewer();
    viewer = { id, name: s.mine ? __('Você') : s.name, retry: null };
    $('viewer-name').textContent = viewer.name;
    $('viewer-kind').textContent = kindLabel(s);
    $('viewer').hidden = false;
    document.body.classList.add('watching');
    $('viewer').append($('camera-bar'));
    $('viewer').classList.remove('chrome-hidden', 'drawing');
    $('draw-hint').hidden = true;
    clearFx();
    setViewerStatus(__('Conectando…'));
    applyAudio();
    renderReactions();
    showChrome();
    sendRoom({ type: 'watch', stream: id, on: true });
    updateAwake();
  }

  function retryViewer() {
    if (!viewer || viewer.retry) return;
    viewer.retry = setTimeout(() => {
      if (!viewer) return;
      viewer.retry = null;
      sendRoom({ type: 'watch', stream: viewer.id, on: true });
    }, 2500);
  }

  function closeViewer() {
    if (!viewer) return;
    const v = viewer;
    viewer = null;
    clearTimeout(v.retry);
    sendRoom({ type: 'watch', stream: v.id, on: false });
    closePeer(`stream:${v.id}`);
    video.srcObject = null;
    $('viewer').hidden = true;
    document.body.classList.remove('watching');
    $('main').insertBefore($('camera-bar'), $('views'));
    setFull(false);
    clearFx();
    updateAwake();
  }

  function attachViewer(stream) {
    if (video.srcObject !== stream) video.srcObject = stream;
    applyAudio();
    video.play().catch(() => {});
    setViewerStatus('');
  }

  function setViewerStatus(text) { $('viewer-status').textContent = text; }

  video.addEventListener('loadedmetadata', layoutFx);
  video.addEventListener('resize', layoutFx);
  window.addEventListener('resize', layoutFx);
  video.addEventListener('waiting', () => { if (viewer && video.srcObject) setViewerStatus(__('Carregando…')); });
  video.addEventListener('playing', () => setViewerStatus(''));

  const audioKey = () => (viewer ? viewer.name : '');
  function applyAudio() {
    if (!viewer) return;
    const key = audioKey();
    const muted = Boolean(ui.muted[key]);
    const volume = Number.isFinite(ui.volume[key]) ? ui.volume[key] : 1;
    video.muted = muted;
    video.volume = volume;
    setIcon($('btn-mute'), muted || volume === 0 ? 'volumeX' : 'volume', muted ? __('Ativar som') : __('Silenciar'));
    $('volume').value = String(muted ? 0 : Math.round(volume * 100));
  }
  $('btn-mute').addEventListener('click', () => {
    const key = audioKey();
    ui.muted[key] = !ui.muted[key];
    if (!ui.muted[key] && ui.volume[key] === 0) ui.volume[key] = 1;
    saveUi();
    applyAudio();
  });
  $('volume').addEventListener('input', (e) => {
    const key = audioKey();
    const value = Number(e.target.value) / 100;
    ui.volume[key] = value;
    ui.muted[key] = value === 0;
    applyAudio();
  });
  $('volume').addEventListener('change', saveUi);

  // Toque no vídeo mostra/esconde os controles (fora do modo marcar).
  let chromeTimer = null;
  function showChrome() {
    $('viewer').classList.remove('chrome-hidden');
    clearTimeout(chromeTimer);
    if (full) chromeTimer = setTimeout(() => { if (!drawing) $('viewer').classList.add('chrome-hidden'); }, 3500);
  }
  $('stage').addEventListener('click', (e) => {
    if (drawing || e.target.closest('.fx')) return;
    if ($('viewer').classList.contains('chrome-hidden')) showChrome();
    else if (full) $('viewer').classList.add('chrome-hidden');
  });

  let full = false;
  function setFull(on) {
    full = on;
    N && N.fullscreen(on);
    setIcon($('btn-full'), on ? 'minimize' : 'maximize', on ? __('Sair da tela cheia') : __('Tela cheia'));
    showChrome();
  }
  setIcon($('btn-close'), 'back', __('Voltar'));
  setIcon($('btn-full'), 'maximize', __('Tela cheia'));
  setIcon($('btn-draw'), 'pen', __('Marcar'));
  $('btn-close').addEventListener('click', () => closeViewer());
  $('btn-full').addEventListener('click', () => setFull(!full));

  function renderReactions() {
    const row = $('reactions');
    const list = (app.room && app.room.reactions) || ['🔥', '😂', '😮', '👏', '❤️', '💀'];
    row.replaceChildren(...list.map((emoji) => {
      const b = el('button', null, emoji);
      b.type = 'button';
      b.addEventListener('click', () => { if (viewer) emit('react', { stream: viewer.id, emoji }); showChrome(); });
      return b;
    }));
  }

  function floatReaction(emoji, name) {
    const f = el('div', 'float', emoji);
    f.append(el('small', null, name || ''));
    f.style.right = `${12 + Math.random() * 60}px`;
    f.addEventListener('animationend', () => f.remove());
    $('react-layer').append(f);
  }

  function viewerChatLine(msg) {
    let box = $('stage').querySelector('.viewer-chat');
    if (!box) { box = el('div', 'viewer-chat'); $('stage').append(box); }
    const line = el('div');
    const name = el('b', null, `${msg.name}: `);
    name.style.color = colorOf(msg.name);
    line.append(name, document.createTextNode(chatSummary(msg).slice(0, 140)));
    line.addEventListener('animationend', () => line.remove());
    box.append(line);
    while (box.children.length > 4) box.firstChild.remove();
  }

  // ---------- marcações ----------
  // A camada fica exatamente em cima da imagem (sem as faixas pretas): os pontos vão de 0 a 1.
  function contentBox() {
    const r = $('stage').getBoundingClientRect();
    const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
    const scale = Math.min(r.width / vw, r.height / vh);
    const w = vw * scale, h = vh * scale;
    return { left: (r.width - w) / 2, top: (r.height - h) / 2, width: w, height: h };
  }
  function layoutFx() {
    const b = contentBox();
    const fx = $('fx');
    fx.style.left = `${b.left}px`;
    fx.style.top = `${b.top}px`;
    fx.style.width = `${b.width}px`;
    fx.style.height = `${b.height}px`;
  }
  layoutFx();

  const strokes = new Map(); // "stream|nome|id" -> { line, points, hold, timer }
  function clearFx() {
    for (const [key, s] of strokes) { clearTimeout(s.timer); s.line.remove(); strokes.delete(key); }
    for (const p of $('fx').querySelectorAll('.ping')) p.remove();
    $('react-layer').replaceChildren();
  }
  function makeStroke(color) {
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    line.style.stroke = color;
    $('strokes').append(line);
    return line;
  }
  function drawPoints(s) {
    let out = '';
    for (let i = 0; i < s.points.length; i += 2) out += `${s.points[i]},${s.points[i + 1]} `;
    s.line.setAttribute('points', out);
  }
  function fadeStroke(key, s, delay = 900) {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      s.line.classList.add('fading');
      setTimeout(() => s.line.remove(), 650);
      if (strokes.get(key) === s) strokes.delete(key);
    }, delay);
  }
  function removeStroke(key) {
    const s = strokes.get(key);
    if (!s) return;
    clearTimeout(s.timer);
    s.line.remove();
    strokes.delete(key);
  }
  function remoteDraw(d) {
    if (!Array.isArray(d.points)) return;
    const key = `${d.stream}|${d.name}|${d.id}`;
    let s = strokes.get(key);
    if (!s) {
      if (!d.points.length) return;
      s = { line: makeStroke(/^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color : colorOf(d.name)), points: [], hold: d.hold || null, timer: null };
      strokes.set(key, s);
    }
    s.points.push(...d.points);
    drawPoints(s);
    clearTimeout(s.timer);
    if (d.end) {
      if (s.hold === true) return; // quem transmite: fica até desfazer ou limpar
      if (s.hold === 'alt') { s.timer = setTimeout(() => fadeStroke(key, s, 0), 120000); return; }
      fadeStroke(key, s);
    } else {
      s.timer = setTimeout(() => fadeStroke(key, s, 0), d.hold === true ? 60000 : 5000);
    }
  }
  function showPing(x, y, color) {
    const p = el('span', 'ping');
    p.style.left = `${x * 100}%`;
    p.style.top = `${y * 100}%`;
    p.style.setProperty('--c', color);
    setTimeout(() => p.remove(), 1700);
    $('fx').append(p);
  }

  let drawing = false;
  $('btn-draw').addEventListener('click', () => {
    drawing = !drawing;
    $('viewer').classList.toggle('drawing', drawing);
    $('draw-hint').hidden = !drawing;
    if (drawing) setTimeout(() => { $('draw-hint').hidden = true; }, 2500);
    showChrome();
  });

  let gesture = null;
  let strokeCounter = 0;
  const point = (e) => {
    const r = $('fx').getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000];
  };
  function flushGesture(end = false) {
    const g = gesture;
    if (!g || !g.started) return;
    clearTimeout(g.timer);
    g.timer = null;
    while (g.pending.length > 128) emit('draw', { stream: g.stream, id: g.id, points: g.pending.splice(0, 128), end: false });
    if (g.pending.length || end) emit('draw', { stream: g.stream, id: g.id, points: g.pending.splice(0), end });
  }
  const fx = $('fx');
  fx.addEventListener('pointerdown', (e) => {
    if (!drawing || !viewer) return;
    e.preventDefault();
    fx.setPointerCapture(e.pointerId);
    const [x, y] = point(e);
    gesture = { stream: viewer.id, id: (++strokeCounter).toString(36) + Date.now().toString(36).slice(-4), x0: x, y0: y, points: [x, y], pending: [x, y], started: false, timer: null, line: null, t0: Date.now() };
  });
  fx.addEventListener('pointermove', (e) => {
    const g = gesture;
    if (!g) return;
    const [x, y] = point(e);
    if (!g.started) {
      if (Math.hypot(x - g.x0, y - g.y0) < 0.015) return;
      g.started = true;
      g.line = makeStroke(colorOf(myName()));
    }
    const n = g.points.length;
    if (Math.hypot(x - g.points[n - 2], y - g.points[n - 1]) < 0.002 || n >= 2000) return;
    g.points.push(x, y);
    g.pending.push(x, y);
    drawPoints({ line: g.line, points: g.points });
    if (!g.timer) g.timer = setTimeout(() => flushGesture(), 40);
  });
  const endGesture = () => {
    const g = gesture;
    gesture = null;
    if (!g) return;
    if (!g.started) {
      emit('ping', { stream: g.stream, x: g.x0, y: g.y0 });
      showPing(g.x0, g.y0, colorOf(myName()));
      return;
    }
    gesture = g;
    flushGesture(true);
    gesture = null;
    const key = `local|${g.id}`;
    const s = { line: g.line, points: g.points, timer: null };
    strokes.set(key, s);
    fadeStroke(key, s);
  };
  fx.addEventListener('pointerup', endGesture);
  fx.addEventListener('pointercancel', endGesture);

  // ---------- tela acesa ----------
  function updateAwake() { N && N.keepAwake(Boolean(viewer || voicePeer || camera)); }

  // ---------- câmera ligada pelo PC ----------
  // O PC escolhe "Celular · … (frente/trás)" e liga: a câmera abre aqui sem perguntar nada
  // (a permissão do Android foi dada uma vez, ao parear) e vai pro PC por WebRTC, como a
  // voz: o PC oferece um vídeo recvonly e o celular responde com a câmera.
  let camera = null; // { facing, stream, offer, pc, pending }
  let pendingCameraOffer = null;
  // Vão para o PC, que mostra na língua dele.
  const CAMERA_DENIED = 'Sem permissão da câmera no celular.';
  const CAMERA_FAILED = 'A câmera do celular não abriu.';
  const CAMERA_HIDDEN = 'O WSS Mobile saiu da tela.';

  const openCamera = (facing) => navigator.mediaDevices.getUserMedia({ audio: false, video: {
    facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } } });

  function useCameraStream(cam, stream) {
    cam.stream = stream;
    // Outro app pegou a câmera ou ela caiu.
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (camera === cam && cam.stream === stream) stopCamera(true, CAMERA_FAILED); });
    // Uma cópia escondida, só pra saber se a imagem está deitada ou em pé.
    if (!cam.probe) { cam.probe = el('video'); cam.probe.muted = true; cam.probe.playsInline = true; }
    cam.probe.srcObject = stream;
    cam.probe.play().catch(() => {});
  }

  async function startCamera(facing) {
    stopCamera(false);
    const cam = { facing, stream: null, offer: pendingCameraOffer, pc: null, pending: [], sender: null, probe: null };
    pendingCameraOffer = null;
    camera = cam;
    // A tela passa a girar com o celular (mesmo com a rotação travada): a câmera tomba junto.
    N && N.cameraRotate(true);
    updateAwake();
    renderCamera();
    let stream;
    try {
      stream = await openCamera(facing);
    } catch (err) {
      if (camera === cam) stopCamera(true, err && (err.name === 'NotAllowedError' || err.name === 'SecurityError') ? CAMERA_DENIED : CAMERA_FAILED);
      return;
    }
    if (camera !== cam) { stream.getTracks().forEach((t) => t.stop()); return; }
    useCameraStream(cam, stream);
    if (cam.offer) answerCamera(cam).catch(() => { if (camera === cam) stopCamera(true, CAMERA_FAILED); });
  }

  // Girou o celular: a imagem tem que deitar ou levantar junto. Se depois de girar ela
  // continuar do jeito antigo (alguns Androids só acertam ao abrir), reabre a câmera e troca
  // a faixa na mesma conexão, sem o PC perceber.
  let rotateTimer = null;
  function checkCameraRotation() {
    clearTimeout(rotateTimer);
    rotateTimer = setTimeout(async () => {
      const cam = camera;
      if (!cam || !cam.stream || !cam.probe || cam.reopening) return;
      const w = cam.probe.videoWidth, h = cam.probe.videoHeight;
      if (!w || !h || (w > h) === (innerWidth > innerHeight)) return;
      cam.reopening = true;
      try {
        const old = cam.stream;
        old.getTracks().forEach((t) => t.stop());
        const stream = await openCamera(cam.facing);
        if (camera !== cam) { stream.getTracks().forEach((t) => t.stop()); return; }
        useCameraStream(cam, stream);
        if (cam.sender) await cam.sender.replaceTrack(stream.getVideoTracks()[0]);
      } catch {
        if (camera === cam) stopCamera(true, CAMERA_FAILED);
      } finally {
        cam.reopening = false;
      }
    }, 1200);
  }
  window.addEventListener('resize', () => { if (camera) checkCameraRotation(); });

  async function answerCamera(cam) {
    const offerMsg = cam.offer;
    cam.offer = null;
    if (cam.pc) { try { cam.pc.close(); } catch {} }
    const pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
    cam.pc = pc;
    const current = () => camera === cam && cam.pc === pc;
    pc.onicecandidate = (e) => { if (e.candidate && current()) sendRoom({ type: 'rtc', id: 'camera', candidate: fixCandidate(e.candidate.toJSON()) }); };
    pc.onconnectionstatechange = () => { if (current() && pc.connectionState === 'failed') stopCamera(true, CAMERA_FAILED); };
    await pc.setRemoteDescription(offerMsg.sdp);
    const t = pc.getTransceivers().find((x) => x.receiver.track && x.receiver.track.kind === 'video');
    if (!t) throw new Error('sem vídeo na oferta');
    await t.sender.replaceTrack(cam.stream.getVideoTracks()[0]);
    t.direction = 'sendonly';
    cam.sender = t.sender;
    for (const c of cam.pending.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    const answer = await pc.createAnswer();
    if (!current()) return;
    await pc.setLocalDescription(answer);
    sendRoom({ type: 'rtc', id: 'camera', sdp: pc.localDescription.toJSON() });
  }

  async function onCameraRtc(m) {
    if (m.close) { stopCamera(false); return; }
    if (m.sdp && m.sdp.type === 'offer') {
      // A oferta pode chegar antes da câmera abrir: guarda e responde quando abrir.
      if (!camera) { pendingCameraOffer = m; return; }
      camera.offer = m;
      camera.pending = [];
      if (camera.stream) await answerCamera(camera).catch(() => stopCamera(true, CAMERA_FAILED));
      return;
    }
    if (m.candidate) {
      const cam = camera;
      if (!cam) return;
      if (cam.pc && cam.pc.remoteDescription) await cam.pc.addIceCandidate(m.candidate).catch(() => {});
      else cam.pending.push(m.candidate);
    }
  }

  // notify: avisa o PC (a câmera parou deste lado). error: o motivo, se não foi a pessoa.
  function stopCamera(notify, error) {
    pendingCameraOffer = null;
    if (notify && app.room) app.room.camera = null; // o aviso some já; o próximo estado do PC confirma
    const cam = camera;
    if (!cam) {
      if (notify) sendRoom(error ? { type: 'camera', on: false, error } : { type: 'camera', on: false });
      return;
    }
    camera = null;
    N && N.cameraRotate(false);
    if (cam.probe) cam.probe.srcObject = null;
    if (cam.pc) { try { cam.pc.close(); } catch {} }
    if (cam.stream) cam.stream.getTracks().forEach((t) => t.stop());
    if (notify) sendRoom(error ? { type: 'camera', on: false, error } : { type: 'camera', on: false });
    renderCamera();
    updateAwake();
  }

  function renderCamera() {
    const c = app.room && app.room.camera;
    const mine = Boolean(c && c.on && c.phone && c.phone === app.client);
    $('camera-bar').hidden = !(mine || camera);
  }
  $('btn-camera-off').addEventListener('click', () => stopCamera(true));

  // Permissão da câmera: uma vez, ao parear ou na primeira abertura.
  function askCameraOnce() {
    if (!N || config.camera || config.cameraAsked) return;
    config.cameraAsked = true;
    $('camera-ask').hidden = false;
  }
  $('btn-camera-allow').addEventListener('click', () => { $('camera-ask').hidden = true; N && N.cameraPermission(); });
  $('btn-camera-later').addEventListener('click', () => { $('camera-ask').hidden = true; N && N.cameraAskedDone(); });

  // ---------- menu ----------
  setIcon($('btn-menu'), 'menu', __('Menu'));
  $('btn-menu').addEventListener('click', () => {
    $('sheet-title').textContent = config.pcName || 'PC';
    $('app-version').textContent = `WSS Mobile ${config.version || ''} · ${config.host || ''}`;
    $('sheet').hidden = false;
  });
  $('btn-sheet-close').addEventListener('click', () => { $('sheet').hidden = true; });
  $('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) $('sheet').hidden = true; });
  $('btn-reconnect').addEventListener('click', () => { $('sheet').hidden = true; N && N.connect(); });
  $('btn-forget').addEventListener('click', () => {
    $('sheet').hidden = true;
    N && N.forget();
    config.paired = false;
    app.room = null;
    closeAllPeers();
    showPair('');
  });

  // ---------- o lado nativo ----------
  window.wssApp = {
    native(name, json) {
      let d = {};
      try { d = JSON.parse(json); } catch { return; }
      if (name === 'status') onStatus(d);
      else if (name === 'event') onEvent(d);
      else if (name === 'pairing') setPairBusy(true, d.asking ? __('Confirme no PC…') : __('Conectando…'));
      else if (name === 'pair') {
        setPairBusy(false, '');
        if (d.ok) {
          try { config = { ...config, ...JSON.parse(N.config()) }; } catch {}
          config.pcName = d.name || config.pcName;
          showMain();
          askCameraOnce();
        } else if (d.error) {
          $('pair-status').textContent = errorText(d.error);
          $('pair-status').classList.add('err');
        }
      } else if (name === 'mic') startPhoneVoice();
      else if (name === 'camera-permission') config.camera = Boolean(d.granted);
      else if (name === 'visibility' && !d.visible && camera) stopCamera(true, CAMERA_HIDDEN);
    },
    // Botão voltar do Android: fecha o que estiver aberto; false = o app vai pro fundo.
    back() {
      if (!$('sheet').hidden) { $('sheet').hidden = true; return true; }
      if (!$('msg-menu').hidden) { closeMsgMenu(); return true; }
      if (compose) { setCompose(null); return true; }
      if (!$('camera-ask').hidden) { $('camera-ask').hidden = true; N && N.cameraAskedDone(); return true; }
      if (full) { setFull(false); return true; }
      if (viewer) { closeViewer(); return true; }
      if (!$('main').hidden && app.tab !== 'streams') { setTab('streams'); return true; }
      return false;
    },
  };

  if (config.paired) { showMain(); N && N.connect(); askCameraOnce(); }
  else showPair('');
})();

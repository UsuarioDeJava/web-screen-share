// Assistir YouTube juntos: uma atividade da sala, como uma transmissão. Quem abre é o dono:
// escolhe o vídeo, avança, mexe na fila e escolhe quem mais controla e se todos adicionam à
// fila. Qualquer pessoa da sala pausa e retoma. Ninguém transmite vídeo: cada um toca o player do YouTube na própria
// página, e o servidor guarda só o estado (o vídeo, tocando ou não, a posição num instante e
// a fila), que vai para a sala a cada mudança. Cada página acerta o seu player por ele.
//
// Quem é quem: com contas, a conta (a:<id>); sem, o nick (n:<nick em minúsculas>). Uma
// atividade por pessoa. O dono passa o lugar para alguém (yt:pass); fechando o quadro (yt:leave),
// trocando de sala ou saindo, ele vai sozinho para quem está assistindo há mais tempo, e acaba se não
// tem ninguém. Se a conexão do dono cair, espera um pouco a volta (graceMs) antes de passar, tocando
// para os outros. Quem assume recebe yt:host. Encerrar (yt:stop) acaba para todos.
//
// Cada pessoa continua de onde parou (youtube-saved.js): quem está vendo avisa de tempos em tempos
// (yt:seen) e o ponto do vídeo fica guardado para ela. Pondo um vídeo que já começou a ver, a
// resposta traz o ponto (resume) e a página pergunta se é para continuar dele (yt:resume). A fila de
// quem abriu fica guardada sozinha; com nome, na lista de quem salvou (yt:save).
require('./lang'); // __ na língua de quem pediu
const crypto = require('crypto');

const { parseVideo, parseTime } = require('../public/js/youtube-link');
const { createYouTubeSaved } = require('./youtube-saved');

const FRESH = 75000; // sem notícia por mais que isso, a pessoa não está mais vendo

// O oEmbed arredonda (16:9 vem como 200 × 113): perto dos formatos comuns, vale o exato.
function cleanRatio(raw) {
  if (!Number.isFinite(raw) || raw < 0.2 || raw > 5) return 0;
  return [16 / 9, 9 / 16, 4 / 3, 1].find((r) => Math.abs(raw / r - 1) < 0.012) || raw;
}
const cleanTitle = (raw) => (typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200) : '');

function createYouTube({ io, users, roomKey, allow, logEvent = () => {}, canStart = () => null, fetchTitle = async () => null,
  now = Date.now, graceMs = 30000, maxPerRoom = 4, queueMax = 50, saved = createYouTubeSaved({ now }), personKey = null }) {
  const sessions = new Map(); // id -> atividade
  const keyOf = (user) => (user.account ? `a:${user.account}` : `n:${String(user.name).toLowerCase()}`);
  const saveKey = personKey || keyOf; // de quem é o que fica guardado
  const toRoom = (room) => io.to(roomKey(room));
  const people = (room) => [...users.values()].filter((u) => u.room === room && u.kind !== 'obs' && !u.bot);
  const ownedBy = (user) => [...sessions.values()].find((s) => s.owner.key === keyOf(user)) || null;
  const uid = () => crypto.randomBytes(6).toString('hex');

  // A posição agora: a guardada mais o tempo que passou tocando (até o fim, se souber).
  function position(s, t = now()) {
    const p = s.playing ? s.pos + (t - s.at) / 1000 : s.pos;
    return s.video && s.video.duration ? Math.min(p, s.video.duration) : p;
  }
  // O estado que vai para a sala. Quem controla: só as pessoas que estão na sala.
  function publicState(s) {
    const here = people(s.room);
    return {
      id: s.id, room: s.room, since: s.since,
      owner: s.away ? null : s.owner.id, ownerName: s.owner.name, away: Boolean(s.away),
      controllers: here.filter((u) => s.controllers.has(keyOf(u)) && u.id !== s.owner.id).map((u) => u.id),
      openQueue: s.openQueue,
      video: s.video ? { uid: s.video.uid, id: s.video.id, title: s.video.title || '', duration: s.video.duration || 0, ...(s.video.ratio ? { ratio: s.video.ratio } : {}) } : null,
      playing: s.playing, pos: Math.round(s.pos * 1000) / 1000, at: s.at,
      queue: s.queue.map((q) => ({ uid: q.uid, id: q.id, title: q.title || '', ...(q.start ? { start: q.start } : {}) })),
      last: s.last,
    };
  }
  const broadcast = (s) => { keepQueues(s); toRoom(s.room).emit('yt:state', publicState(s)); };
  // O último da fila já terminou: não há o que esperar.
  const isOver = (s) => Boolean(s.video && !s.playing && s.video.duration && !s.queue.length && s.pos >= s.video.duration - 0.5);

  // ---------- o que fica guardado de cada pessoa ----------
  const watching = (s, key) => { const w = s.viewers.get(key); return Boolean(w && now() - w.at < FRESH); };
  // O ponto do vídeo atual, para quem está vendo (ou só para uma pessoa).
  function keepPoints(s, only = null) {
    if (!s.video) return;
    const pos = position(s);
    for (const [key, w] of s.viewers) {
      if ((!only || key === only) && w.uid === s.video.uid && watching(s, key)) saved.watched(key, s.video.id, { pos, duration: s.video.duration || 0, seconds: w.seconds });
    }
  }
  // A fila inteira (o que já tocou, o atual e o que falta), na lista de quem abriu e de quem salvou.
  function wholeQueue(s) {
    const over = isOver(s);
    const items = [...s.done, s.video, ...s.queue].map(({ id, title, start }) => ({ id, title, start }));
    return { items, index: over ? items.length : s.done.length, pos: over ? 0 : position(s) };
  }
  function keepQueues(s) {
    if (!s.video) return;
    const state = wholeQueue(s);
    const owner = s.owner.saveKey;
    if (!s.away && !s.saves.has(owner) && state.index < state.items.length && (state.items.length > 1 || state.pos >= 30)) s.saves.set(owner, null);
    for (const [key, id] of [...s.saves]) {
      if (key === owner ? s.away : !watching(s, key)) continue;
      const kept = saved.keep(key, id, state);
      if (kept) s.saves.set(key, kept); else s.saves.delete(key);
    }
  }
  // Saiu da sala: o ponto fica onde estava.
  function forgetViewer(user, room) {
    const key = saveKey(user);
    for (const s of sessions.values()) {
      if (s.room !== room || !s.viewers.has(key)) continue;
      keepPoints(s, key);
      keepQueues(s);
      s.viewers.delete(key);
    }
  }
  // O vídeo que a pessoa pôs e já tinha começado a ver: o ponto vai na resposta, só para ela.
  function offer(s, user, item, linkStart) {
    const key = saveKey(user);
    const found = linkStart || (item !== s.video && s.video?.id === item.id) ? null : saved.point(key, item.id);
    if (!found) return {};
    item.offer = { key, pos: found.pos };
    return { resume: { uid: item.uid, pos: found.pos } };
  }

  // ---------- o dono ----------
  // Por que essa pessoa não pode ser a dona, ou null.
  const cannotHost = (s, user) => canStart(user) || ([...sessions.values()].some((x) => x !== s && x.owner.key === keyOf(user)) ? __('{name} já tem um YouTube aberto.', { name: user.name }) : null);
  function passTo(s, user, auto) {
    const from = s.owner.name;
    keepPoints(s);
    keepQueues(s);
    clearTimeout(s.graceTimer);
    s.graceTimer = null;
    s.away = false;
    s.owner = { id: user.id, key: keyOf(user), saveKey: saveKey(user), name: user.name };
    s.controllers.delete(s.owner.key);
    s.last = { by: user.id, name: user.name, what: 'host', at: now() };
    logEvent(`YouTube de ${from} passou para ${user.name}`);
    broadcast(s);
    io.to(user.id).emit('yt:host', { id: s.id, from, auto });
  }
  // O dono saiu: passa para quem está assistindo há mais tempo. Sem ninguém, acaba.
  function release(s, why = '') {
    const since = (u) => s.viewers.get(saveKey(u)).since;
    const next = people(s.room).filter((u) => u.id !== s.owner.id && keyOf(u) !== s.owner.key && watching(s, saveKey(u)) && !cannotHost(s, u))
      .sort((a, b) => since(a) - since(b))[0];
    if (next) passTo(s, next, true); else end(s, why);
    return Boolean(next);
  }

  function end(s, why = '') {
    if (!sessions.has(s.id)) return;
    keepPoints(s);
    keepQueues(s);
    sessions.delete(s.id);
    clearTimeout(s.graceTimer);
    toRoom(s.room).emit('yt:closed', { id: s.id });
    logEvent(`YouTube de ${s.owner.name} encerrado${why ? ` (${why})` : ''}`);
  }

  // O título e o formato pelo oEmbed do YouTube (no servidor); o player também conta o título
  // (yt:meta). O formato (largura / altura) põe as marcações no mesmo ponto da imagem para todos,
  // com quadros de tamanhos diferentes.
  function lookupTitle(s, item) {
    Promise.resolve().then(() => fetchTitle(item.id)).then((found) => {
      const title = item.title || cleanTitle(typeof found === 'string' ? found : found?.title);
      const ratio = item.ratio || cleanRatio(found?.ratio);
      if ((title === item.title && ratio === (item.ratio || 0)) || !sessions.has(s.id)) return;
      Object.assign(item, { title, ratio });
      broadcast(s);
    }).catch(() => {});
  }
  function play(s, item) {
    if (s.video) {
      keepPoints(s);
      if (s.video.id !== item.id) s.done.push({ id: s.video.id, title: s.video.title });
      if (s.done.length > queueMax) s.done.shift();
    }
    s.video = { uid: item.uid || uid(), id: item.id, title: item.title || '', duration: 0, ratio: item.ratio || 0, offer: item.offer || null };
    s.pos = item.start || 0;
    s.at = now();
    s.playing = true;
    if (!s.video.title || !s.video.ratio) lookupTitle(s, s.video);
  }
  // O próximo da fila, ou parado no fim.
  function advance(s) {
    const next = s.queue.shift();
    if (next) play(s, next);
    else { s.pos = position(s); s.at = now(); s.playing = false; keepPoints(s); }
    broadcast(s);
  }

  function attach(socket) {
    const on = (event, fn) => socket.on(event, (msg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const user = users.get(socket.id);
      if (!user) return reply({ error: __('Você não está na sala.') });
      if (user.bot || user.kind === 'obs') return reply({ error: __('Só pessoas usam o YouTube juntos.') });
      if (!allow(socket, 'youtube', 30, 10000)) return reply({ error: __('Aguarde um instante.') });
      if (event === 'yt:start') return fn(user, msg || {}, reply);
      const s = msg && typeof msg.id === 'string' ? sessions.get(msg.id) : null;
      if (!s || s.room !== user.room) return reply({ error: __('Esse YouTube não está mais aberto.') });
      return fn(user, msg, reply, s);
    });
    const isOwner = (user, s) => !s.away && s.owner.id === user.id;
    const canControl = (user, s) => isOwner(user, s) || s.controllers.has(keyOf(user));
    const denied = (reply) => reply({ error: __('Só quem abriu o YouTube e quem ele escolheu controlam isso.') });
    // Quem fez a última mudança (a sala mostra "Bia pausou").
    const did = (s, user, what) => { s.last = { by: user.id, name: user.name, what, at: now() }; };

    on('yt:start', (user, msg, reply) => {
      const mine = ownedBy(user);
      if (mine && mine.room === user.room) return reply({ ok: true, id: mine.id });
      if (mine) release(mine, 'abriu em outra sala' /* log, i18n-ok */);
      const refused = canStart(user);
      if (refused) return reply({ error: refused });
      if ([...sessions.values()].filter((s) => s.room === user.room).length >= maxPerRoom) return reply({ error: __('A sala já tem {maxPerRoom} YouTubes abertos.', { maxPerRoom }) });
      const first = msg.url !== undefined ? parseVideo(msg.url) : null;
      if (msg.url !== undefined && !first) return reply({ error: __('Esse não é um link de vídeo do YouTube.') });
      const s = { id: uid(), room: user.room, since: now(), owner: { id: user.id, key: keyOf(user), saveKey: saveKey(user), name: user.name },
        controllers: new Set(), openQueue: msg.openQueue === true, video: null, playing: false, pos: 0, at: now(), queue: [], away: false, graceTimer: null, last: null,
        done: [], viewers: new Map(), saves: new Map() }; // já tocaram; quem está vendo; as filas guardadas (pessoa -> fila)
      sessions.set(s.id, s);
      if (first) play(s, first);
      logEvent(`${user.name} abriu o YouTube`);
      const resume = first ? offer(s, user, s.video, first.start) : {};
      broadcast(s);
      reply({ ok: true, id: s.id, ...resume });
    });
    on('yt:stop', (user, msg, reply, s) => {
      if (!isOwner(user, s)) return reply({ error: __('Só quem abriu o YouTube encerra.') });
      end(s);
      reply({ ok: true });
    });
    // O dono fechou o quadro: passa para quem está assistindo, ou acaba.
    on('yt:leave', (user, msg, reply, s) => {
      if (!isOwner(user, s)) return reply({ error: __('Só quem abriu o YouTube encerra.') });
      reply({ ok: true, passed: release(s) });
    });
    // Passar o lugar de dono: { user: id de alguém da sala }.
    on('yt:pass', (user, msg, reply, s) => {
      if (!isOwner(user, s)) return reply({ error: __('Só quem abriu o YouTube escolhe quem controla.') });
      const who = users.get(msg.user);
      if (!who || who.room !== s.room || who.bot || who.kind === 'obs' || who.id === user.id) return reply({ error: __('Essa pessoa não está na sala.') });
      const refused = cannotHost(s, who);
      if (refused) return reply({ error: refused });
      passTo(s, who, false);
      reply({ ok: true });
    });
    // Um vídeo: toca agora ou, com { queue: true } e algo tocando, vai para o fim da fila. Com a
    // fila aberta a todos, quem não controla também adiciona (só com { queue: true }).
    on('yt:load', (user, msg, reply, s) => {
      if (!canControl(user, s) && !(s.openQueue && msg.queue === true)) return denied(reply);
      const item = parseVideo(msg.url);
      if (!item) return reply({ error: __('Esse não é um link de vídeo do YouTube.') });
      let resume;
      if (msg.queue === true && s.video && !isOver(s)) {
        if (s.queue.length >= queueMax) return reply({ error: __('A fila tem no máximo {queueMax} vídeos.', { queueMax }) });
        const queued = { uid: uid(), id: item.id, start: item.start, title: '' };
        s.queue.push(queued);
        lookupTitle(s, queued);
        did(s, user, 'queue');
        resume = offer(s, user, queued, item.start);
      } else {
        play(s, item);
        did(s, user, 'load');
        resume = offer(s, user, s.video, item.start);
      }
      broadcast(s);
      reply({ ok: true, ...resume });
    });
    // Continuar de onde a pessoa parou, no vídeo que ela pôs: { uid }. Vale tocando ou na fila.
    on('yt:resume', (user, msg, reply, s) => {
      const item = s.video && s.video.uid === msg.uid ? s.video : s.queue.find((q) => q.uid === msg.uid);
      if (!item?.offer || item.offer.key !== saveKey(user)) return reply({ error: __('Esse vídeo não está mais na fila.') });
      const { pos } = item.offer;
      item.offer = null;
      if (item === s.video) {
        s.pos = item.duration ? Math.min(pos, item.duration) : pos;
        s.at = now();
        did(s, user, 'seek');
      } else item.start = pos;
      broadcast(s);
      reply({ ok: true });
    });
    // Quem está com o quadro aberto avisa de tempos em tempos qual vídeo está vendo: { video: uid };
    // fechando o quadro, { gone: true }.
    on('yt:seen', (user, msg, reply, s) => {
      const key = saveKey(user), t = now(), before = s.viewers.get(key);
      if (msg.gone === true) {
        keepPoints(s, key);
        keepQueues(s);
        s.viewers.delete(key);
      } else if (s.video && msg.video === s.video.uid) {
        const same = before && before.uid === s.video.uid;
        // since: desde quando assiste junto, sem contar o que fechou ou caiu no meio.
        s.viewers.set(key, { uid: s.video.uid, at: t, since: before && t - before.at < FRESH ? before.since : t, seconds: same ? before.seconds + (s.playing ? Math.min(70, (t - before.at) / 1000) : 0) : 0 });
        keepPoints(s, key);
        keepQueues(s);
      }
      reply({ ok: true });
    });
    // As filas guardadas de quem pergunta; current: a que está tocando aqui.
    const mine = (user, s) => ({ ok: true, queues: saved.list(saveKey(user)), current: s.saves.get(saveKey(user)) || null });
    on('yt:saved', (user, msg, reply, s) => { keepQueues(s); reply(mine(user, s)); });
    // Salvar a fila de agora com um nome: { name }. Já salva, muda o nome.
    on('yt:save', (user, msg, reply, s) => {
      const key = saveKey(user), name = cleanTitle(msg.name).slice(0, 60).trim();
      if (!s.video) return reply({ error: __('Escolha um vídeo primeiro.') });
      if (!name) return reply({ error: __('Dê um nome à fila.') });
      const id = s.saves.get(key) || null, linked = id && saved.queue(key, id);
      if (!linked?.name && saved.full(key)) return reply({ error: __('Você já tem {max} filas salvas. Apague uma para salvar outra.', { max: saved.maxQueues }) });
      s.saves.set(key, saved.keep(key, linked ? id : null, { ...wholeQueue(s), name }));
      reply(mine(user, s));
    });
    on('yt:saved-remove', (user, msg, reply, s) => {
      const key = saveKey(user);
      if (!saved.removeQueue(key, msg.saved)) return reply({ error: __('Essa fila não existe mais.') });
      for (const x of sessions.values()) if (x.saves.get(key) === msg.saved) x.saves.delete(key);
      reply(mine(user, s));
    });
    // Continuar uma fila guardada, no lugar da que está aqui (que fica na lista de quem abriu).
    on('yt:saved-play', (user, msg, reply, s) => {
      if (!canControl(user, s)) return denied(reply);
      const key = saveKey(user);
      keepPoints(s);
      keepQueues(s);
      const q = saved.queue(key, msg.saved);
      if (!q) return reply({ error: __('Essa fila não existe mais.') });
      const at = q.index < q.items.length ? q.index : 0;
      s.video = null;
      s.saves.clear();
      s.saves.set(key, q.id);
      s.done = q.items.slice(0, at).slice(-queueMax);
      s.queue = q.items.slice(at + 1).slice(0, queueMax).map((i) => ({ uid: uid(), id: i.id, title: i.title, start: i.start || 0 }));
      play(s, { ...q.items[at], start: q.index < q.items.length ? q.pos || q.items[at].start || 0 : 0 });
      for (const item of s.queue) if (!item.title) lookupTitle(s, item);
      did(s, user, 'saved');
      broadcast(s);
      reply(mine(user, s));
    });
    on('yt:play', (user, msg, reply, s) => {
      if (!s.video) return reply({ error: __('Escolha um vídeo primeiro.') });
      if (!s.playing) {
        if (s.video.duration && s.pos >= s.video.duration - 0.5) s.pos = 0; // acabou: do começo
        s.at = now();
        s.playing = true;
        did(s, user, 'play');
        broadcast(s);
      }
      reply({ ok: true });
    });
    on('yt:pause', (user, msg, reply, s) => {
      if (s.playing) {
        const t = now();
        const expected = position(s, t);
        // A posição de quem pausou (o quadro que ela viu), se estiver perto da esperada.
        const theirs = Number(msg.pos);
        s.pos = Number.isFinite(theirs) && theirs >= 0 && Math.abs(theirs - expected) < 5 ? theirs : expected;
        s.at = t;
        s.playing = false;
        keepPoints(s);
        did(s, user, 'pause');
        broadcast(s);
      }
      reply({ ok: true });
    });
    on('yt:seek', (user, msg, reply, s) => {
      if (!canControl(user, s)) return denied(reply);
      if (!s.video) return reply({ error: __('Escolha um vídeo primeiro.') });
      const to = Number(msg.pos);
      if (!Number.isFinite(to)) return reply({ error: __('Posição inválida.') });
      s.pos = Math.max(0, s.video.duration ? Math.min(to, s.video.duration) : Math.min(to, 86400));
      s.at = now();
      did(s, user, 'seek');
      broadcast(s);
      reply({ ok: true });
    });
    on('yt:next', (user, msg, reply, s) => {
      if (!canControl(user, s)) return denied(reply);
      if (!s.queue.length) return reply({ error: __('A fila está vazia.') });
      did(s, user, 'next');
      advance(s);
      reply({ ok: true });
    });
    // A fila: { op: 'remove' | 'play', uid }.
    on('yt:queue', (user, msg, reply, s) => {
      if (!canControl(user, s)) return denied(reply);
      const at = s.queue.findIndex((q) => q.uid === msg.uid);
      if (at < 0) return reply({ error: __('Esse vídeo não está mais na fila.') });
      const [item] = s.queue.splice(at, 1);
      if (msg.op === 'play') { play(s, item); did(s, user, 'load'); }
      else if (msg.op !== 'remove') { s.queue.splice(at, 0, item); return reply({ error: __('Operação inválida.') }); }
      broadcast(s);
      reply({ ok: true });
    });
    // O que o player de alguém da sala sabe do vídeo atual: título e duração.
    on('yt:meta', (user, msg, reply, s) => {
      if (!s.video || msg.video !== s.video.id) return reply({ ok: true });
      let changed = false;
      const title = cleanTitle(msg.title);
      if (title && !s.video.title) { s.video.title = title; changed = true; }
      const duration = Number(msg.duration);
      if (Number.isFinite(duration) && duration > 0 && duration < 86400 * 2 && !s.video.duration) { s.video.duration = Math.round(duration * 1000) / 1000; changed = true; }
      if (changed) broadcast(s);
      reply({ ok: true });
    });
    // O player de alguém chegou no fim: passa para o próximo (vale uma vez por vídeo).
    on('yt:ended', (user, msg, reply, s) => {
      if (s.video && msg.video === s.video.id && s.playing && (!s.video.duration || position(s) >= s.video.duration - 5)) advance(s);
      reply({ ok: true });
    });
    // Quem controla junto: { user: id de alguém da sala, on: true | false }. Só o dono escolhe.
    on('yt:controllers', (user, msg, reply, s) => {
      if (!isOwner(user, s)) return reply({ error: __('Só quem abriu o YouTube escolhe quem controla.') });
      const who = users.get(msg.user);
      if (!who || who.room !== s.room || who.bot || who.kind === 'obs' || who.id === user.id) return reply({ error: __('Essa pessoa não está na sala.') });
      if (msg.on) s.controllers.add(keyOf(who)); else s.controllers.delete(keyOf(who));
      broadcast(s);
      reply({ ok: true });
    });
    // A fila aberta a todos da sala: { openQueue: true | false }. Só o dono escolhe.
    on('yt:options', (user, msg, reply, s) => {
      if (!isOwner(user, s)) return reply({ error: __('Só quem abriu o YouTube escolhe quem controla.') });
      if (typeof msg.openQueue !== 'boolean') return reply({ error: __('Operação inválida.') });
      s.openQueue = msg.openQueue;
      broadcast(s);
      reply({ ok: true });
    });
  }

  const listFor = (room) => [...sessions.values()].filter((s) => s.room === room).map(publicState);
  // Entrou (ou voltou): o dono que caiu retoma a dele; a página recebe as atividades da sala.
  function onEnter(socket, user) {
    const mine = ownedBy(user);
    if (mine && mine.away && mine.room === user.room) {
      clearTimeout(mine.graceTimer);
      mine.graceTimer = null;
      mine.away = false;
      mine.owner.id = user.id;
      mine.owner.name = user.name;
      broadcast(mine);
    }
    socket.emit('yt:list', { sessions: listFor(user.room) });
  }
  // Saiu. Com a conexão caída (dropped), a dele espera graceMs pela volta.
  function onLeave(user, { dropped = false } = {}) {
    forgetViewer(user, user.room);
    const mine = [...sessions.values()].find((s) => s.owner.id === user.id && !s.away);
    if (mine) {
      if (dropped && graceMs > 0) {
        mine.away = true;
        mine.graceTimer = setTimeout(() => release(mine, 'o dono não voltou' /* log, i18n-ok */), graceMs);
        mine.graceTimer.unref?.();
        broadcast(mine);
      } else release(mine);
    }
    tidy(user.room);
  }
  // A administração parou o de alguém: acaba na hora. Devolve se tinha um.
  function endFor(user) {
    const mine = [...sessions.values()].find((s) => s.owner.id === user.id && !s.away);
    if (mine) end(mine, 'a administração parou' /* log, i18n-ok */);
    return Boolean(mine);
  }
  function onMove(socket, user, from) {
    forgetViewer(user, from);
    const mine = [...sessions.values()].find((s) => s.owner.id === user.id && s.room === from);
    if (mine) release(mine, 'trocou de sala' /* log, i18n-ok */);
    tidy(from);
    for (const s of sessions.values()) if (s.room === from && s.controllers.has(keyOf(user))) broadcast(s);
    socket.emit('yt:list', { sessions: listFor(user.room) });
  }
  // Sala vazia: as atividades de lá acabam (menos a de quem caiu e ainda pode voltar).
  function tidy(room) {
    if (people(room).length) { for (const s of sessions.values()) if (s.room === room && !s.away) broadcast(s); return; }
    for (const s of [...sessions.values()]) if (s.room === room && !s.away) end(s, 'a sala ficou vazia' /* log, i18n-ok */);
  }
  // A sala passou a deixar só a administração transmitir: as de quem não pode acabam.
  function recheck() {
    for (const s of [...sessions.values()]) {
      const owner = s.owner.id && users.get(s.owner.id);
      if (owner && canStart(owner)) end(s, 'sem permissão para transmitir' /* log, i18n-ok */);
    }
  }

  // Um aberto nessa sala, com vídeo: aceita as marcações (o ping, o desenho e as reações).
  const marks = (id, room) => { const s = sessions.get(id); return Boolean(s && s.room === room && s.video); };

  return { marks, attach, onEnter, onLeave, onMove, endFor, recheck, listFor, sessions, position, parseVideo };
}

module.exports = { createYouTube, parseVideo, parseTime, cleanRatio };

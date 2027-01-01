// Jellyfin juntos: uma atividade da sala, como o YouTube juntos (youtube.js). Quem abre é o dono:
// escolhe na biblioteca, avança, mexe na fila e escolhe quem mais controla e se todos adicionam à
// fila. Qualquer pessoa da sala pausa e retoma. O servidor guarda o estado (o vídeo, tocando ou
// não, a posição num instante e a fila) e cada página acerta o player dela por ele.
//
// A diferença é o vídeo: ele sai do Jellyfin da casa (jellyfin-client.js) e passa por aqui. A página
// nunca vê o endereço nem a chave; recebe um código por pessoa (/jellyfin/v/<código>/...), que vale
// enquanto ela está na sala com o quadro aberto. Quem assiste com os mesmos formatos, áudio e
// qualidade divide a mesma conversão no Jellyfin.
//
// A espera (hold): ao trocar o vídeo ou pular, a posição fica parada até os players de quem está
// vendo terem o que tocar (ou um tempo máximo), senão uma conversão lenta comeria o começo.
require('./lang'); // __ na língua de quem pediu
const crypto = require('node:crypto');

const ID = /^[a-f0-9]{32}$/;
const ITEM_FIELDS = 'PrimaryImageAspectRatio';
const PLAYABLE = new Set(['Movie', 'Episode', 'Video', 'MusicVideo']);
const LIBRARIES = new Set(['movies', 'tvshows', 'homevideos', 'musicvideos', 'boxsets', 'mixed']);
const CAPS = ['hevc', 'av1', 'vp9', 'ac3', 'eac3', 'opus', 'flac'];
const PAGE = 60;
const ART = { p: 'Primary', t: 'Thumb', b: 'Backdrop' };
const cleanText = (raw, max = 200) => (typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const seconds = (ticks) => (Number.isFinite(ticks) && ticks > 0 ? Math.round(ticks / 1e4) / 1000 : 0);

// O que o navegador de quem assiste toca: o resto o Jellyfin converte para H.264 com AAC.
function deviceProfile(caps, { bitrate }) {
  const has = (name) => caps.includes(name);
  const video = ['h264', ...['hevc', 'av1', 'vp9'].filter(has)].join(',');
  const audio = ['aac', 'mp3', ...['ac3', 'eac3', 'opus', 'flac'].filter(has)].join(',');
  const is = (Condition, Property, Value) => ({ Condition, Property, Value, IsRequired: false });
  return {
    MaxStreamingBitrate: bitrate, MaxStaticBitrate: bitrate,
    DirectPlayProfiles: [{ Type: 'Video', Container: 'mp4,m4v', VideoCodec: video, AudioCodec: audio },
      ...(has('vp9') ? [{ Type: 'Video', Container: 'webm', VideoCodec: ['vp8', 'vp9', ...(has('av1') ? ['av1'] : [])].join(','), AudioCodec: 'vorbis,opus' }] : [])],
    TranscodingProfiles: [{ Type: 'Video', Container: 'mp4', Protocol: 'hls', Context: 'Streaming', VideoCodec: video, AudioCodec: 'aac', MaxAudioChannels: '2', MinSegments: '1' }],
    ContainerProfiles: [],
    CodecProfiles: [
      { Type: 'Video', Codec: 'h264', Conditions: [is('LessThanEqual', 'VideoBitDepth', '8'), is('NotEquals', 'IsInterlaced', 'true')] },
      // Dolby Vision sem uma camada comum fica com as cores erradas fora dos aparelhos dele.
      { Type: 'Video', Codec: 'hevc,av1', Conditions: [is('EqualsAny', 'VideoRangeType', 'SDR|HDR10|HDR10Plus|HLG|DOVIWithHDR10|DOVIWithHLG|DOVIWithSDR|DOVIWithHDR10Plus')] },
      // O navegador só toca a primeira faixa de áudio de um arquivo.
      { Type: 'VideoAudio', Conditions: [is('Equals', 'IsSecondaryAudio', 'false')] },
    ],
    SubtitleProfiles: [{ Format: 'vtt', Method: 'External' }],
  };
}

// A lista de trechos do Jellyfin (HLS em fMP4): o começo, cada trecho e quanto dura.
function parsePlaylist(text) {
  const out = { init: '', urls: [], durations: [] };
  let next = 0;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#EXT-X-MAP:')) out.init = /URI="([^"]+)"/.exec(line)?.[1] || '';
    else if (line.startsWith('#EXTINF:')) next = Number.parseFloat(line.slice(8)) || 0;
    else if (line && !line.startsWith('#')) { out.urls.push(line); out.durations.push(next); }
  }
  return out;
}
// A lista de qualidades traz uma só (a pedida): os formatos e o endereço dos trechos.
function parseMaster(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim());
  const at = lines.findIndex((l) => l.startsWith('#EXT-X-STREAM-INF:'));
  return { codecs: at < 0 ? '' : /CODECS="([^"]+)"/.exec(lines[at])?.[1] || '', url: at < 0 ? '' : lines.slice(at + 1).find((l) => l && !l.startsWith('#')) || '' };
}

function createJellyfin({ client, io, users, roomKey, allow, logEvent = () => {}, canStart = () => null, now = Date.now,
  graceMs = 30000, maxPerRoom = 4, queueMax = 50, maxStreams = 8, idleStreamMs = 20000, holdMs = 25000, holdAfterFirstMs = 5000 }) {
  const sessions = new Map(); // id -> atividade
  const tokens = new Map(); // código de quem assiste -> { stream, user, session }
  const secret = crypto.randomBytes(32);
  const keyOf = (user) => (user.account ? `a:${user.account}` : `n:${String(user.name).toLowerCase()}`);
  const toRoom = (room) => io.to(roomKey(room));
  const people = (room) => [...users.values()].filter((u) => u.room === room && u.kind !== 'obs' && !u.bot);
  const ownedBy = (user) => [...sessions.values()].find((s) => s.owner.key === keyOf(user)) || null;
  const uid = () => crypto.randomBytes(6).toString('hex');
  const query = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')).toString();

  // ---------- a biblioteca ----------
  // As capas saem por aqui com uma assinatura: só as que a biblioteca mostrou a alguém abrem.
  const sign = (kind, id, tag) => crypto.createHmac('sha256', secret).update(`${kind}:${id}:${tag}`).digest('hex').slice(0, 32);
  const artUrl = (kind, id, tag) => (ID.test(id || '') && /^[A-Za-z0-9]{1,64}$/.test(tag || '') ? `/jellyfin/art/${kind}/${id}/${tag}/${sign(kind, id, tag)}` : '');
  function describe(it) {
    const type = { Movie: 'movie', Episode: 'episode', Series: 'series', Season: 'season', Video: 'video', MusicVideo: 'video' }[it.Type] || 'folder';
    const own = artUrl('p', it.Id, it.ImageTags?.Primary);
    const series = artUrl('p', it.SeriesId, it.SeriesPrimaryImageTag);
    return { id: it.Id, type, name: cleanText(it.Name) || '?', year: Number.isInteger(it.ProductionYear) ? it.ProductionYear : 0, duration: seconds(it.RunTimeTicks),
      ...(type === 'episode' && { series: cleanText(it.SeriesName), season: Number.isInteger(it.ParentIndexNumber) ? it.ParentIndexNumber : null, episode: Number.isInteger(it.IndexNumber) ? it.IndexNumber : null }),
      art: own || series || artUrl('t', it.Id, it.ImageTags?.Thumb) || artUrl('b', it.Id, it.BackdropImageTags?.[0]) };
  }
  const listItems = async (route, params) => {
    const res = await client.json(`${route}?${query({ userId: client.user(), fields: ITEM_FIELDS, enableUserData: false, imageTypeLimit: 1, ...params })}`);
    const items = (Array.isArray(res.Items) ? res.Items : []).filter((it) => ID.test(it.Id || ''));
    return { items: items.map(describe), total: Number(res.TotalRecordCount) || items.length };
  };
  async function oneItem(id) {
    const res = await client.json(`/Items?${query({ userId: client.user(), ids: id, fields: ITEM_FIELDS, enableUserData: false })}`);
    return res.Items?.find((it) => it.Id === id) || null;
  }
  async function browse(msg) {
    const start = Number.isInteger(msg.start) && msg.start > 0 && msg.start < 1e6 ? msg.start : 0;
    const page = { startIndex: start, limit: PAGE };
    if (typeof msg.search === 'string') {
      const text = cleanText(msg.search, 100);
      if (!text) return { items: [], total: 0 };
      return listItems('/Items', { ...page, recursive: true, searchTerm: text, includeItemTypes: 'Movie,Series,Episode,Video' });
    }
    if (msg.parent === undefined) {
      const [views, recent] = await Promise.all([client.json(`/UserViews?${query({ userId: client.user() })}`),
        listItems('/Items', { recursive: true, includeItemTypes: 'Movie,Series', sortBy: 'DateCreated', sortOrder: 'Descending', limit: 24 })]);
      const libraries = (views.Items || []).filter((v) => ID.test(v.Id || '') && (!v.CollectionType || LIBRARIES.has(v.CollectionType)));
      return { libraries: libraries.map((v) => ({ id: v.Id, name: cleanText(v.Name), kind: v.CollectionType || 'mixed', art: artUrl('p', v.Id, v.ImageTags?.Primary) })), items: recent.items, total: recent.items.length };
    }
    if (!ID.test(msg.parent)) return { error: __('Esse item não está mais na biblioteca.') };
    const parent = await oneItem(msg.parent);
    if (!parent) return { error: __('Esse item não está mais na biblioteca.') };
    if (parent.Type === 'Series') {
      const seasons = await listItems(`/Shows/${parent.Id}/Seasons`, {});
      // Uma temporada só: já mostra os episódios.
      return seasons.items.length === 1 ? listItems(`/Shows/${parent.Id}/Episodes`, page) : seasons;
    }
    if (parent.Type === 'Season' && ID.test(parent.SeriesId || '')) return listItems(`/Shows/${parent.SeriesId}/Episodes`, { ...page, seasonId: parent.Id });
    const sort = { sortBy: 'SortName', sortOrder: 'Ascending' };
    if (parent.CollectionType === 'movies') return listItems('/Items', { ...page, ...sort, parentId: parent.Id, recursive: true, includeItemTypes: 'Movie' });
    if (parent.CollectionType === 'tvshows') return listItems('/Items', { ...page, ...sort, parentId: parent.Id, recursive: true, includeItemTypes: 'Series' });
    return listItems('/Items', { ...page, sortBy: 'IsFolder,SortName', sortOrder: 'Ascending', parentId: parent.Id });
  }
  async function entryOf(id) {
    const it = ID.test(id || '') ? await oneItem(id) : null;
    if (!it || !PLAYABLE.has(it.Type)) return null;
    const d = describe(it);
    const num = d.season !== null && d.episode !== null && d.type === 'episode' ? __('T{season} E{episode}', { season: d.season, episode: d.episode }) : '';
    return { uid: uid(), id: d.id, title: d.type === 'episode' && d.series ? [d.series, num, d.name].filter(Boolean).join(' · ') : d.name, duration: d.duration, art: d.art };
  }

  // ---------- a reprodução ----------
  // Uma por combinação de vídeo, formatos, áudio, legenda na imagem e qualidade.
  async function openStream(s, item, want) {
    const bitrate = want.mbps ? want.mbps * 1e6 : 400e6;
    const info = await client.json(`/Items/${item}/PlaybackInfo?${query({ userId: client.user() })}`, { method: 'POST', timeout: 30000, body: {
      UserId: client.user(), MaxStreamingBitrate: bitrate, DeviceProfile: deviceProfile(want.caps, { bitrate }), EnableDirectPlay: want.burn === null, EnableDirectStream: true, EnableTranscoding: true,
      ...(want.audio !== null && { AudioStreamIndex: want.audio }), SubtitleStreamIndex: want.burn === null ? -1 : want.burn, ...((want.audio !== null || want.burn !== null) && { MediaSourceId: want.source }) } });
    const source = info.MediaSources?.[0];
    if (!source) throw new Error('sem arquivo');
    const tracks = (source.MediaStreams || []).filter((t) => Number.isInteger(t.Index));
    const label = (t) => cleanText(t.DisplayTitle || t.Language || t.Codec, 100) || String(t.Index);
    const st = { key: want.key, item, session: s.id, source: source.Id, play: /^[A-Za-z0-9]{1,64}$/.test(info.PlaySessionId || '') ? info.PlaySessionId : '',
      audio: tracks.filter((t) => t.Type === 'Audio').map((t) => ({ index: t.Index, label: label(t), lang: cleanText(t.Language, 20) })),
      subs: tracks.filter((t) => t.Type === 'Subtitle').map((t) => ({ index: t.Index, label: label(t), lang: cleanText(t.Language, 20), text: Boolean(t.IsTextSubtitleStream) })),
      audioNow: want.audio ?? source.DefaultAudioStreamIndex ?? null, duration: seconds(source.RunTimeTicks), mode: 'file', segments: [], idle: null };
    if (source.SupportsDirectPlay && !source.TranscodingUrl) {
      const container = /webm/.test(source.Container || '') ? 'webm' : 'mp4';
      st.type = `video/${container}`;
      st.file = `/Videos/${item}/stream?${query({ static: true, mediaSourceId: source.Id })}`;
      return st;
    }
    if (!source.TranscodingUrl) throw new Error('sem reprodução');
    const at = (base, rel) => { const u = new URL(rel, `http://x${base}`); u.searchParams.delete('ApiKey'); u.searchParams.delete('api_key'); return u.pathname + u.search; };
    const masterUrl = at('/', source.TranscodingUrl);
    const master = parseMaster(await client.text(masterUrl, { timeout: 30000 }));
    if (!master.url) throw new Error('sem lista');
    const mainUrl = at(masterUrl, master.url);
    const list = parsePlaylist(await client.text(mainUrl, { timeout: 30000 }));
    if (!list.init || !list.urls.length) throw new Error('sem trechos');
    Object.assign(st, { mode: 'hls', type: 'video/mp4', codecs: master.codecs, init: at(mainUrl, list.init), segments: list.urls.map((u) => at(mainUrl, u)), durations: list.durations });
    return st;
  }
  // Ninguém mais usa: a conversão para no Jellyfin.
  function closeStream(st) {
    clearTimeout(st.idle);
    const s = sessions.get(st.session);
    for (const [key, p] of s?.streams || []) if (p.value === st) s.streams.delete(key);
    if (st.mode === 'hls' && st.play) client.request(`/Videos/ActiveEncodings?${query({ deviceId: client.device(), playSessionId: st.play })}`, { method: 'DELETE' }).then((res) => res.resume(), () => {});
  }
  function dropToken(token) {
    const t = tokens.get(token);
    if (!t) return;
    tokens.delete(token);
    for (const res of t.open) res.destroy();
    if ([...tokens.values()].some((x) => x.stream === t.stream)) return;
    clearTimeout(t.stream.idle);
    t.stream.idle = setTimeout(() => { if (![...tokens.values()].some((x) => x.stream === t.stream)) closeStream(t.stream); }, idleStreamMs);
    t.stream.idle.unref?.();
  }
  const dropTokens = (match) => { for (const [token, t] of [...tokens]) if (match(t)) dropToken(token); };

  const wantOf = (s, msg) => {
    const caps = CAPS.filter((c) => Array.isArray(msg.caps) && msg.caps.includes(c));
    const index = (v) => (Number.isInteger(v) && v >= 0 && v < 1000 ? v : null);
    const limit = client.maxMbps();
    const asked = [40, 20, 10, 8, 6, 4, 3, 2].includes(msg.mbps) ? msg.mbps : 0;
    const mbps = limit && (!asked || asked > limit) ? limit : asked;
    const audio = index(msg.audio), burn = index(msg.burn);
    return { caps, audio, burn, mbps, source: s.video.id, key: [s.video.uid, caps.join(), audio, burn, mbps].join('|') };
  };
  async function streamFor(s, msg) {
    const want = wantOf(s, msg);
    let entry = s.streams.get(want.key);
    if (!entry) {
      if (s.streams.size >= maxStreams) return { error: __('Muitas versões deste vídeo abertas ao mesmo tempo. Use a mesma qualidade e o mesmo áudio dos outros.') };
      const item = s.video.id;
      entry = { value: null, promise: null };
      entry.promise = openStream(s, item, want).then((st) => { entry.value = st; return st; });
      s.streams.set(want.key, entry);
      entry.promise.catch(() => { if (s.streams.get(want.key) === entry) s.streams.delete(want.key); });
    }
    return entry.promise;
  }

  // ---------- o estado ----------
  function position(s, t = now()) {
    const p = s.playing && !s.hold ? s.pos + (t - s.at) / 1000 : s.pos;
    return s.video && s.video.duration ? Math.min(p, s.video.duration) : p;
  }
  function publicState(s) {
    const here = people(s.room);
    return {
      id: s.id, room: s.room, since: s.since,
      owner: s.away ? null : s.owner.id, ownerName: s.owner.name, away: Boolean(s.away),
      controllers: here.filter((u) => s.controllers.has(keyOf(u)) && u.id !== s.owner.id).map((u) => u.id),
      openQueue: s.openQueue,
      video: s.video ? { uid: s.video.uid, id: s.video.id, title: s.video.title, duration: s.video.duration, art: s.video.art } : null,
      playing: s.playing, hold: Boolean(s.hold), seq: s.seq, pos: Math.round(s.pos * 1000) / 1000, at: s.at,
      queue: s.queue.map(({ uid: u, id, title, duration, art }) => ({ uid: u, id, title, duration, art })),
      last: s.last,
    };
  }
  const broadcast = (s) => toRoom(s.room).emit('jf:state', publicState(s));
  function release(s) {
    if (!s.hold) return;
    clearTimeout(s.hold.timer);
    s.hold = null;
    s.at = now();
    if (sessions.has(s.id)) broadcast(s);
  }
  // Espera quem está vendo ter o vídeo neste ponto.
  function holdFor(s) {
    clearTimeout(s.hold?.timer);
    s.seq += 1;
    s.hold = { ready: new Set(), timer: setTimeout(() => release(s), holdMs) };
    s.hold.timer.unref?.();
  }
  function checkHold(s) {
    if (!s.hold || !s.hold.ready.size) return;
    if ([...s.watching].every((id) => s.hold.ready.has(id))) release(s);
  }
  function unwatch(s, userId) {
    s.watching.delete(userId);
    dropTokens((t) => t.session === s.id && t.user === userId);
    checkHold(s);
  }

  function end(s, why = '') {
    if (!sessions.has(s.id)) return;
    clearTimeout(s.graceTimer);
    clearTimeout(s.hold?.timer);
    dropTokens((t) => t.session === s.id);
    dropStreams(s);
    sessions.delete(s.id);
    toRoom(s.room).emit('jf:closed', { id: s.id });
    logEvent(`Jellyfin de ${s.owner.name} encerrado${why ? ` (${why})` : ''}`);
  }
  function dropStreams(s) {
    for (const entry of [...s.streams.values()]) entry.promise.then(closeStream, () => {});
    s.streams.clear();
  }
  function play(s, item) {
    dropTokens((t) => t.session === s.id);
    dropStreams(s);
    s.video = item;
    s.pos = 0;
    s.at = now();
    s.playing = true;
    holdFor(s);
  }
  function advance(s) {
    const next = s.queue.shift();
    if (next) play(s, next);
    else { s.pos = position(s); s.at = now(); s.playing = false; }
    broadcast(s);
  }

  function attach(socket) {
    const on = (event, fn) => socket.on(event, (msg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const user = users.get(socket.id);
      if (!user) return reply({ error: __('Você não está na sala.') });
      if (user.bot || user.kind === 'obs') return reply({ error: __('Só pessoas usam o Jellyfin juntos.') });
      if (!client.ready()) return reply({ error: __('O Jellyfin não está configurado neste servidor.') });
      const library = event === 'jf:browse';
      if (!allow(socket, library ? 'jellyfin-library' : 'jellyfin', library ? 60 : 30, 10000)) return reply({ error: __('Aguarde um instante.') });
      if (event === 'jf:start') return fn(user, msg || {}, reply);
      const s = msg && typeof msg.id === 'string' ? sessions.get(msg.id) : null;
      if (!s || s.room !== user.room) return reply({ error: __('Esse Jellyfin não está mais aberto.') });
      // As que perguntam ao Jellyfin: ele pode estar desligado.
      return Promise.resolve(fn(user, msg, reply, s)).catch((err) => {
        logEvent(`AVISO: o Jellyfin não respondeu (${err.code || (err.status ? `HTTP ${err.status}` : 'erro')}).`);
        reply({ error: __('O Jellyfin não respondeu. Tente de novo.') });
      });
    });
    const isOwner = (user, s) => !s.away && s.owner.id === user.id;
    const canControl = (user, s) => isOwner(user, s) || s.controllers.has(keyOf(user));
    const denied = (reply) => reply({ error: __('Só quem abriu o Jellyfin e quem essa pessoa escolheu controlam isso.') });
    const did = (s, user, what) => { s.last = { by: user.id, name: user.name, what, at: now() }; };
    const still = (s, user) => sessions.has(s.id) && users.get(user.id)?.room === s.room;

    on('jf:start', (user, msg, reply) => {
      const mine = ownedBy(user);
      if (mine && mine.room === user.room) return reply({ ok: true, id: mine.id });
      if (mine) end(mine, 'abriu em outra sala' /* log, i18n-ok */);
      const refused = canStart(user);
      if (refused) return reply({ error: refused });
      if ([...sessions.values()].filter((s) => s.room === user.room).length >= maxPerRoom) return reply({ error: __('A sala já tem {maxPerRoom} Jellyfins abertos.', { maxPerRoom }) });
      const s = { id: uid(), room: user.room, since: now(), owner: { id: user.id, key: keyOf(user), name: user.name }, controllers: new Set(), openQueue: msg.openQueue === true,
        video: null, playing: false, pos: 0, at: now(), seq: 0, hold: null, queue: [], watching: new Set(), streams: new Map(), away: false, graceTimer: null, last: null };
      sessions.set(s.id, s);
      logEvent(`${user.name} abriu o Jellyfin`);
      broadcast(s);
      reply({ ok: true, id: s.id });
    });
    on('jf:stop', (user, msg, reply, s) => {
      if (!isOwner(user, s)) return reply({ error: __('Só quem abriu o Jellyfin encerra.') });
      end(s);
      reply({ ok: true });
    });
    // A biblioteca: { } o começo, { parent } uma biblioteca, série ou pasta, { search } a busca.
    on('jf:browse', async (user, msg, reply, s) => {
      if (!canControl(user, s) && !s.openQueue) return denied(reply);
      const res = await browse(msg);
      reply(res.error ? res : { ok: true, ...res });
    });
    // Toca agora ou, com { queue: true } e algo tocando, vai para o fim da fila.
    on('jf:load', async (user, msg, reply, s) => {
      const may = () => canControl(user, s) || (s.openQueue && msg.queue === true);
      if (!may()) return denied(reply);
      const item = await entryOf(msg.item);
      if (!item) return reply({ error: __('Esse item não está mais na biblioteca.') });
      if (!still(s, user) || !may()) return denied(reply); // mudou enquanto o Jellyfin respondia
      const over = Boolean(s.video && !s.playing && s.video.duration && !s.queue.length && s.pos >= s.video.duration - 0.5);
      const queued = msg.queue === true && Boolean(s.video) && !over;
      if (queued) {
        if (s.queue.length >= queueMax) return reply({ error: __('A fila tem no máximo {queueMax} vídeos.', { queueMax }) });
        s.queue.push(item);
        did(s, user, 'queue');
      } else { play(s, item); did(s, user, 'load'); }
      broadcast(s);
      reply({ ok: true, queued });
    });
    // O que o player de quem pediu usa: { caps, audio, burn (legenda na imagem), mbps }.
    on('jf:stream', async (user, msg, reply, s) => {
      if (!s.video) return reply({ error: __('Escolha um vídeo primeiro.') });
      const video = s.video.uid;
      s.watching.add(user.id);
      let st;
      try { st = await streamFor(s, msg); } catch (err) { unwatch(s, user.id); throw err; }
      if (st.error) { unwatch(s, user.id); return reply(st); }
      if (!still(s, user) || s.video?.uid !== video || !s.watching.has(user.id)) return reply({ stale: true });
      dropTokens((t) => t.session === s.id && t.user === user.id);
      clearTimeout(st.idle);
      const token = crypto.randomBytes(24).toString('hex');
      tokens.set(token, { stream: st, user: user.id, session: s.id, open: new Set() });
      reply({ ok: true, video, mode: st.mode, url: `/jellyfin/v/${token}`, type: st.type, codecs: st.codecs || '', durations: st.durations || [], duration: st.duration,
        audio: st.audio, audioNow: st.audioNow, subs: st.subs, maxMbps: client.maxMbps() });
    });
    on('jf:ready', (user, msg, reply, s) => {
      if (s.hold && msg.seq === s.seq && s.watching.has(user.id)) {
        if (!s.hold.ready.size) { clearTimeout(s.hold.timer); s.hold.timer = setTimeout(() => release(s), holdAfterFirstMs); s.hold.timer.unref?.(); }
        s.hold.ready.add(user.id);
        checkHold(s);
      }
      reply({ ok: true });
    });
    on('jf:unwatch', (user, msg, reply, s) => { unwatch(s, user.id); reply({ ok: true }); });
    on('jf:play', (user, msg, reply, s) => {
      if (!s.video) return reply({ error: __('Escolha um vídeo primeiro.') });
      if (!s.playing) {
        s.playing = true;
        if (s.video.duration && s.pos >= s.video.duration - 0.5) { s.pos = 0; holdFor(s); } // acabou: do começo
        s.at = now();
        did(s, user, 'play');
        broadcast(s);
      }
      reply({ ok: true });
    });
    on('jf:pause', (user, msg, reply, s) => {
      if (s.playing) {
        const t = now();
        const expected = position(s, t);
        const theirs = Number(msg.pos);
        s.pos = Number.isFinite(theirs) && theirs >= 0 && Math.abs(theirs - expected) < 5 ? theirs : expected;
        s.at = t;
        s.playing = false;
        clearTimeout(s.hold?.timer);
        s.hold = null;
        did(s, user, 'pause');
        broadcast(s);
      }
      reply({ ok: true });
    });
    on('jf:seek', (user, msg, reply, s) => {
      if (!canControl(user, s)) return denied(reply);
      if (!s.video) return reply({ error: __('Escolha um vídeo primeiro.') });
      const to = Number(msg.pos);
      if (!Number.isFinite(to)) return reply({ error: __('Posição inválida.') });
      s.pos = Math.max(0, s.video.duration ? Math.min(to, s.video.duration) : Math.min(to, 86400));
      s.at = now();
      if (s.playing) holdFor(s); else s.seq += 1;
      did(s, user, 'seek');
      broadcast(s);
      reply({ ok: true });
    });
    on('jf:next', (user, msg, reply, s) => {
      if (!canControl(user, s)) return denied(reply);
      if (!s.queue.length) return reply({ error: __('A fila está vazia.') });
      did(s, user, 'next');
      advance(s);
      reply({ ok: true });
    });
    on('jf:queue', (user, msg, reply, s) => {
      if (!canControl(user, s)) return denied(reply);
      if (msg.op !== 'play' && msg.op !== 'remove') return reply({ error: __('Operação inválida.') });
      const at = s.queue.findIndex((q) => q.uid === msg.uid);
      if (at < 0) return reply({ error: __('Esse vídeo não está mais na fila.') });
      const [item] = s.queue.splice(at, 1);
      if (msg.op === 'play') { play(s, item); did(s, user, 'load'); }
      broadcast(s);
      reply({ ok: true });
    });
    on('jf:ended', (user, msg, reply, s) => {
      if (s.video && msg.video === s.video.uid && s.playing && !s.hold && (!s.video.duration || position(s) >= s.video.duration - 5)) advance(s);
      reply({ ok: true });
    });
    on('jf:controllers', (user, msg, reply, s) => {
      if (!isOwner(user, s)) return reply({ error: __('Só quem abriu o Jellyfin escolhe quem controla.') });
      const who = users.get(msg.user);
      if (!who || who.room !== s.room || who.bot || who.kind === 'obs' || who.id === user.id) return reply({ error: __('Essa pessoa não está na sala.') });
      if (msg.on) s.controllers.add(keyOf(who)); else s.controllers.delete(keyOf(who));
      broadcast(s);
      reply({ ok: true });
    });
    on('jf:options', (user, msg, reply, s) => {
      if (!isOwner(user, s)) return reply({ error: __('Só quem abriu o Jellyfin escolhe quem controla.') });
      if (typeof msg.openQueue !== 'boolean') return reply({ error: __('Operação inválida.') });
      s.openQueue = msg.openQueue;
      broadcast(s);
      reply({ ok: true });
    });
  }

  // ---------- o vídeo e as capas, daqui para a página ----------
  async function relay(req, res, route, { type, cache = 'no-store', range = false, timeout = 60000, track = null }) {
    const gone = new AbortController();
    res.on('close', () => { gone.abort(); track?.delete(res); });
    track?.add(res);
    let up;
    try { up = await client.request(route, { headers: range && req.headers.range ? { Range: req.headers.range } : {}, signal: gone.signal, timeout }); } catch { if (!res.headersSent && !res.destroyed) res.status(502).end(); return; }
    if (up.statusCode !== 200 && up.statusCode !== 206 && up.statusCode !== 416) { up.resume(); res.status(up.statusCode === 404 ? 404 : 502).end(); return; }
    const head = { 'Content-Type': type || 'application/octet-stream', 'Cache-Control': cache };
    for (const name of ['content-length', 'content-range', 'accept-ranges']) if (up.headers[name]) head[name] = up.headers[name];
    res.writeHead(up.statusCode, head);
    up.on('error', () => res.destroy());
    up.on('aborted', () => res.destroy());
    up.pipe(res);
  }
  async function serveVideo(req, res) {
    const t = tokens.get(req.params.token);
    if (!t || !client.ready()) return res.status(404).end();
    const { stream: st } = t, { part } = req.params, track = t.open;
    if (part === 'file' && st.mode === 'file') return relay(req, res, st.file, { type: st.type, range: true, track });
    const sub = /^sub-(\d{1,3})\.vtt$/.exec(part);
    if (sub) {
      if (!st.subs.some((x) => x.index === Number(sub[1]) && x.text)) return res.status(404).end();
      return relay(req, res, `/Videos/${st.item}/${st.source}/Subtitles/${Number(sub[1])}/0/Stream.vtt`, { type: 'text/vtt; charset=utf-8', track });
    }
    if (st.mode !== 'hls') return res.status(404).end();
    // Para quem toca a lista sozinho (iPhone antigo): a mesma lista, com os endereços daqui.
    if (part === 'index.m3u8') {
      const lines = ['#EXTM3U', '#EXT-X-VERSION:7', '#EXT-X-PLAYLIST-TYPE:VOD', `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...st.durations))}`, '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-MAP:URI="init.mp4"',
        ...st.durations.flatMap((d, i) => [`#EXTINF:${d.toFixed(6)},`, `${i}.mp4`]), '#EXT-X-ENDLIST', ''];
      return res.set({ 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-store' }).send(lines.join('\n'));
    }
    if (part === 'init.mp4') return relay(req, res, st.init, { type: st.type, track });
    const n = /^(\d{1,6})\.mp4$/.exec(part);
    if (!n || !st.segments[Number(n[1])]) return res.status(404).end();
    return relay(req, res, st.segments[Number(n[1])], { type: st.type, track });
  }
  async function serveArt(req, res) {
    const { kind, id, tag, sig } = req.params;
    if (!ART[kind] || !client.ready() || sig !== sign(kind, id, tag)) return res.status(404).end();
    const up = await client.request(`/Items/${id}/Images/${ART[kind]}?${query({ tag, maxWidth: 400, quality: 85 })}`).catch(() => null);
    const type = String(up?.headers['content-type'] || '').split(';')[0];
    if (!up || up.statusCode !== 200 || !/^image\/(jpeg|png|webp|gif|avif)$/.test(type)) { up?.resume(); return res.status(404).end(); }
    res.set({ 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' });
    up.on('error', () => res.destroy());
    res.on('close', () => up.destroy());
    up.pipe(res);
  }
  function routes(app) {
    const safe = (fn) => (req, res) => { Promise.resolve(fn(req, res)).catch(() => { if (!res.headersSent) res.status(502).end(); else res.destroy(); }); };
    app.get('/jellyfin/v/:token/:part', safe(serveVideo));
    app.get('/jellyfin/art/:kind/:id/:tag/:sig', safe(serveArt));
  }

  // ---------- entrar, sair, trocar de sala (como no YouTube juntos) ----------
  const listFor = (room) => [...sessions.values()].filter((s) => s.room === room).map(publicState);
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
    socket.emit('jf:list', { sessions: listFor(user.room) });
  }
  function onLeave(user, { dropped = false } = {}) {
    for (const s of sessions.values()) if (s.watching.has(user.id)) unwatch(s, user.id);
    const mine = [...sessions.values()].find((s) => s.owner.id === user.id && !s.away);
    if (mine) {
      if (dropped && graceMs > 0) {
        mine.away = true;
        mine.graceTimer = setTimeout(() => end(mine, 'o dono não voltou' /* log, i18n-ok */), graceMs);
        mine.graceTimer.unref?.();
        broadcast(mine);
      } else end(mine);
    }
    tidy(user.room);
  }
  function endFor(user) {
    const mine = [...sessions.values()].find((s) => s.owner.id === user.id && !s.away);
    if (mine) end(mine, 'a administração parou' /* log, i18n-ok */);
    return Boolean(mine);
  }
  function onMove(socket, user, from) {
    for (const s of sessions.values()) if (s.watching.has(user.id)) unwatch(s, user.id);
    const mine = [...sessions.values()].find((s) => s.owner.id === user.id && s.room === from);
    if (mine) end(mine, 'trocou de sala' /* log, i18n-ok */);
    tidy(from);
    for (const s of sessions.values()) if (s.room === from && s.controllers.has(keyOf(user))) broadcast(s);
    socket.emit('jf:list', { sessions: listFor(user.room) });
  }
  function tidy(room) {
    if (people(room).length) { for (const s of sessions.values()) if (s.room === room && !s.away) broadcast(s); return; }
    for (const s of [...sessions.values()]) if (s.room === room && !s.away) end(s, 'a sala ficou vazia' /* log, i18n-ok */);
  }
  function recheck() {
    for (const s of [...sessions.values()]) {
      const owner = s.owner.id && users.get(s.owner.id);
      if (owner && canStart(owner)) end(s, 'sem permissão para transmitir' /* log, i18n-ok */);
    }
  }
  // O endereço, a chave ou o usuário mudou no painel: o que estava aberto acaba.
  function reset() { for (const s of [...sessions.values()]) end(s, 'a configuração mudou' /* log, i18n-ok */); }
  const marks = (id, room) => { const s = sessions.get(id); return Boolean(s && s.room === room && s.video); };

  return { marks, attach, routes, onEnter, onLeave, onMove, endFor, recheck, reset, listFor, sessions, tokens, position, ready: () => client.ready() };
}

module.exports = { createJellyfin, deviceProfile, parsePlaylist, parseMaster };

// Transmissão pelo OBS (WHIP): o OBS publica num MediaMTX local e quem assiste puxa
// o vídeo por WHEP. Este módulo só repassa o HTTP; a mídia passa pelo TURN embutido.
require('./lang'); // __ na língua de quem pediu
const express = require('express');
const { createObsHttp } = require('./obs-http');

const PATH_PREFIX = 'obs_';
// bot_<id>: transmissão de um bot (vira um quadro na sala); botv_<id>: a voz dele (só
// áudio, quem está na voz ouve).
const PATH_ID = /^(?:obs_(?:[0-9a-f]{2})+|pub_[0-9a-f]{32}|bot_[0-9a-f]{32}|botv_[0-9a-f]{32})$/;
const BOT_VOICE = /^botv_([0-9a-f]{32})$/;
const SESSION_ID = /^[0-9a-f-]{36}$/;
const POLL_INTERVAL_MS = 2000;
const busyError = () => Object.assign(Error('Monitor de mídia ocupado'), { code: 'OBS_BUSY' }); // i18n-ok

// O MediaMTX só aceita [A-Za-z0-9_.-/] no nome do caminho; o nick (com acento,
// espaço etc.) vai em hexadecimal e volta na hora de mostrar.
const pathIdFor = (nick) => PATH_PREFIX + Buffer.from(nick, 'utf8').toString('hex');
const nickFor = (pathId) => Buffer.from(pathId.slice(PATH_PREFIX.length), 'hex').toString('utf8');

// authorizePublish(req, nick): com contas, de quem é a chave do OBS ("Bearer Token" no
// WHIP): devolve { nick } da conta, ou { status, error }. authorizeView(req): quem
// assiste está com uma sessão aberta? Sem as duas (contas desligadas), entra quem
// alcança a página, como antes.
function setupObs({ app, webrtcUrl, apiUrl, apiAuth, cleanName, turnLink, onStreamsChanged,
  credentialLimit = (_req, _res, next) => next(), publicationAuth = (_req, _res, next) => next(),
  publisherAuth = (_req, res) => res.status(401).end(), publicationInfo = () => null,
  botAuth = (_req, res) => res.status(404).end(), onBotVoice = () => {},
  onStreamUpdated = () => {}, onViewer = () => {}, httpClient = createObsHttp(),
  authorizePublish = (req, nick) => ({ nick }), authorizeView = () => true }) {
  const sdpBody = express.text({ type: ['application/sdp', 'application/trickle-ice-sdpfrag'], limit: '512kb' });
  // A API do MediaMTX exige usuário e senha (gerados pelo entrypoint a cada início).
  const apiHeaders = apiAuth ? { Authorization: `Basic ${Buffer.from(apiAuth).toString('base64')}` } : {};
  const pendingApi = new Map();
  let closed = false;
  function api(route) {
    if (closed) return Promise.reject(Error('Monitor de mídia encerrado')); // i18n-ok
    if (pendingApi.has(route)) return pendingApi.get(route);
    // Sem fila: os painéis não podem acumular consultas administrativas ilimitadas.
    if (pendingApi.size >= 32) return Promise.reject(busyError());
    const promise = httpClient.api(apiUrl + route, apiHeaders);
    pendingApi.set(route, promise);
    const done = () => { if (pendingApi.get(route) === promise) pendingApi.delete(route); };
    promise.then(done, done);
    return promise;
  }

  function forward(req, res, target, extraHeaders = {}) {
    return forwardInner(req, res, target, extraHeaders).catch(error => {
      if (res.destroyed || res.writableEnded) return;
      if (!res.headersSent && error.code === 'OBS_BUSY') res.set('Retry-After', '1').status(503).type('text/plain').send(__('Servidor de mídia ocupado'));
      else if (!res.headersSent) res.status(502).type('text/plain').send(__('Servidor de mídia indisponível'));
      else res.end();
    });
  }

  async function forwardInner(req, res, target, extraHeaders) {
    const upstream = await httpClient.proxy(webrtcUrl + target, {
      method: req.method,
      // O token de publicação é validado pelo Node e não deve vazar ao MediaMTX,
      // que possui sua própria autenticação administrativa.
      headers: req.get('content-type') ? { 'Content-Type': req.get('content-type') } : {},
      body: typeof req.body === 'string' ? req.body : undefined,
    }, res);
    if (res.destroyed || res.writableEnded) return;
    const location = upstream.headers.get('location');
    if (location) res.set('Location', `/mtx${location}`);
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.set('Content-Type', contentType);
    if (upstream.status === 201) res.set(extraHeaders);
    res.status(upstream.status).send(upstream.body);
    return upstream.status;
  }

  // No OBS: Configurações > Transmissão > Serviço "WHIP", servidor .../obs/SeuNick.
  // O Link leva o TURN (UDP: o OBS não faz TURN por TCP) por onde a mídia vai chegar.
  app.post('/obs/:nick', credentialLimit, publicationAuth, sdpBody, (req, res) => {
    const auth = authorizePublish(req, cleanName(req.params.nick));
    const nick = auth && cleanName(auth.nick);
    if (!nick) {
      res.status((auth && auth.status) || 400).type('text/plain').send((auth && auth.error) || __('Nick inválido'));
      return;
    }
    forward(req, res, `/${pathIdFor(nick)}/whip`, { Link: turnLink(req) });
  });
  // O app manda de onde vem a publicação (X-WSS-Source: app, game ou camera); o OBS não manda.
  // Da captura do app vem também o nome do que vai nela (X-WSS-Title: o jogo, o programa ou a
  // tela), que a sala não mostra: é o nome dos clipes de quem assiste.
  const publishSources = new Map();
  const cleanTitle = (raw) => {
    let text = '';
    try { text = decodeURIComponent(String(raw || '')); } catch { return ''; }
    return text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  };
  app.post('/obs-publish/:publisherId([a-f0-9]{32})', credentialLimit, publisherAuth, sdpBody, (req, res) => {
    const pathId = `pub_${req.params.publisherId}`, source = req.get('x-wss-source');
    const title = ['app', 'game'].includes(source) ? cleanTitle(req.get('x-wss-title')) : '';
    if (['app', 'game', 'camera'].includes(source)) publishSources.set(pathId, { source, ...(title ? { title } : {}) });
    else publishSources.delete(pathId);
    forward(req, res, `/${pathId}/whip`, { Link: turnLink(req) });
  });

  // Bots (token da administração): voz e transmissão, cada uma num caminho do MediaMTX.
  app.post('/bot/:kind(voice|stream)', credentialLimit, botAuth, sdpBody, (req, res) => {
    forward(req, res, `/${req.params.kind === 'voice' ? 'botv_' : 'bot_'}${req.bot.id}/whip`, { Link: turnLink(req) });
  });

  app.post('/mtx/:pathId/whep', sdpBody, (req, res) => {
    if (!PATH_ID.test(req.params.pathId)) {
      res.status(404).end();
      return;
    }
    if (!authorizeView(req)) {
      res.status(401).type('text/plain').send(__('Entre com a sua conta.'));
      return;
    }
    void forward(req, res, `/${req.params.pathId}/whep`).then((status) => { if (status === 201 && !req.get('x-wss-viewer')) onViewer(req.params.pathId); });
  });

  const session = (req, res) => {
    const { pathId, kind, id } = req.params;
    if (!PATH_ID.test(pathId) || !SESSION_ID.test(id)) {
      res.status(404).end();
      return;
    }
    forward(req, res, `/${pathId}/${kind}/${id}`);
  };
  // PATCH/DELETE de uma sessão do endereço antigo (/obs/<nick>): com contas, só a chave da conta
  // dona do nick (antes, qualquer um que soubesse o endereço da sessão encerrava a transmissão).
  const legacyOwner = (req, res, next) => {
    const nick = cleanName(nickFor(req.params.pathId));
    const auth = authorizePublish(req, nick);
    if (!auth || auth.status || cleanName(auth.nick) !== nick) return res.status(401).set('Cache-Control', 'no-store').end();
    next();
  };
  const sessionAuth = (req, res, next) => req.params.kind === 'whip'
    ? credentialLimit(req, res, () => (req.params.pathId.startsWith('pub_') ? publisherAuth
      : /^botv?_/.test(req.params.pathId) ? botAuth
      : (rq, rs, nx) => publicationAuth(rq, rs, () => legacyOwner(rq, rs, nx)))(req, res, next)) : next();
  app.patch('/mtx/:pathId/:kind(whip|whep)/:id', sessionAuth, sdpBody, session);
  app.delete('/mtx/:pathId/:kind(whip|whep)/:id', sessionAuth, session);

  // Estatísticas do trecho OBS -> servidor, pro painel (i) de quem assiste. Por quem
  // assiste essas perdas não aparecem: o servidor remonta o vídeo antes de repassar.
  app.get('/mtx/:pathId/stats', async (req, res) => {
    const { pathId } = req.params;
    if (!PATH_ID.test(pathId)) {
      res.status(404).end();
      return;
    }
    if (!authorizeView(req)) {
      res.status(401).end();
      return;
    }
    res.set('Cache-Control', 'no-store');
    // Só pergunta ao MediaMTX por transmissões no ar: senão ele registra um ERR no log
    // a cada consulta de quem ficou com o painel (i) aberto depois que ela acabou.
    if (!streams.has(pathId)) {
      res.status(404).json({ error: __('sem transmissão') });
      return;
    }
    try {
      const result = await stats(pathId, streams.get(pathId));
      if (!res.destroyed) res.status(result.status).json(result.body);
    } catch (error) {
      if (res.destroyed) return;
      if (error.code === 'OBS_BUSY') return res.status(503).set('Retry-After', '1').json({ error: __('monitor de mídia ocupado') });
      res.status(error.status === 404 ? 404 : 502).json({ error: error.status === 404 ? __('sem transmissão') : __('servidor de mídia indisponível') });
    }
  });

  const pendingStats = new Map();
  function stats(pathId, stream) {
    if (pendingStats.has(pathId)) return pendingStats.get(pathId);
    if (pendingStats.size >= 30) return Promise.reject(busyError());
    const promise = (async () => {
      const path = await api(`/v3/paths/get/${pathId}`);
      if (!path || !path.source || path.source.type !== 'webRTCSession') {
        return { status: 404, body: { error: __('sem transmissão') } };
      }
      if (typeof path.source.id !== 'string' || path.source.id.length > 128) throw Error('Sessão de mídia inválida'); // i18n-ok
      const session = await api(`/v3/webrtcsessions/get/${encodeURIComponent(path.source.id)}`);
      // Uma consulta atrasada não ressuscita a transmissão removida/recriada.
      if (!session || closed || streams.get(pathId) !== stream) {
        return { status: 404, body: { error: __('sem transmissão') } };
      }
      return { status: 200, body: {
        bytes: session.inboundBytes,
        packets: session.inboundRTPPackets,
        lost: session.inboundRTPPacketsLost,
        framesInError: path.inboundFramesInError,
      } };
    })();
    pendingStats.set(pathId, promise);
    const done = () => { if (pendingStats.get(pathId) === promise) pendingStats.delete(pathId); };
    promise.then(done, done);
    return promise;
  }

  const streams = new Map(); // pathId -> participante virtual da sala
  const botVoices = new Set(); // botv_ no ar

  async function poll() {
    let items;
    try {
      items = (await api('/v3/paths/list?itemsPerPage=1000')).items;
      if (!Array.isArray(items)) throw Error('Lista de mídia inválida'); // i18n-ok
    } catch {
      return; // MediaMTX ainda subindo ou reiniciando
    }
    if (closed) return;
    const all = new Set(items.filter((p) => p && PATH_ID.test(p.name) && p.available).map((p) => p.name));
    // A voz dos bots não vira quadro: quem está na voz ouve.
    const voices = new Set([...all].filter((p) => BOT_VOICE.test(p)));
    for (const pathId of voices) if (!botVoices.has(pathId)) { botVoices.add(pathId); onBotVoice(BOT_VOICE.exec(pathId)[1], true); }
    for (const pathId of [...botVoices]) if (!voices.has(pathId)) { botVoices.delete(pathId); onBotVoice(BOT_VOICE.exec(pathId)[1], false); }
    const live = new Set([...all].filter((p) => !voices.has(p)));
    const added = [];
    const removed = [];
    for (const pathId of live) {
      if (streams.has(pathId)) continue;
      const info = ownerInfo(pathId);
      const from = publishSources.get(pathId);
      const stream = { id: `obs:${pathId}`, name: info?.name || (pathId.startsWith('obs_') ? cleanName(nickFor(pathId)) : '') || 'OBS',
        ownerId: info?.ownerId || null, sharing: true, kind: 'obs', stream: pathId, startedAt: Date.now(), ...(info?.bot ? { bot: true } : {}),
        ...(from ? { source: from.source } : {}), ...(from?.title ? { title: from.title } : {}) };
      streams.set(pathId, stream);
      added.push(stream);
    }
    for (const [pathId, stream] of streams) {
      if (live.has(pathId)) continue;
      streams.delete(pathId);
      publishSources.delete(pathId);
      removed.push(stream);
    }
    if (added.length || removed.length) onStreamsChanged(added, removed);
  }

  // De quem é a transmissão: pub_ pela credencial individual; obs_ (o endereço antigo) só
  // com contas, pela conta do nick (a chave dela abriu o endereço).
  const ownerInfo = (pathId) => (pathId.startsWith('pub_') || pathId.startsWith('bot_') ? publicationInfo(pathId)
    : pathId.startsWith('obs_') ? publicationInfo(pathId, cleanName(nickFor(pathId))) : null);

  let polling = false;
  async function tick() {
    if (closed || polling) return;
    polling = true;
    try { await poll(); } finally { polling = false; }
  }
  const timer = setInterval(tick, POLL_INTERVAL_MS);
  timer.unref?.();
  tick();

  return {
    list: () => [...streams.values()],
    // Derruba quem está publicando nesse caminho (bot apagado ou com token novo).
    async kickPath(pathId) {
      if (!PATH_ID.test(pathId) || closed) return;
      try {
        const path = await api(`/v3/paths/get/${pathId}`);
        const id = path && path.source && path.source.type === 'webRTCSession' && path.source.id;
        if (typeof id !== 'string' || id.length > 128) return;
        await fetch(`${apiUrl}/v3/webrtcsessions/kick/${encodeURIComponent(id)}`, { method: 'POST', headers: apiHeaders, signal: AbortSignal.timeout(5000) });
      } catch { /* já tinha saído */ }
    },
    ready: async () => {
      try {
        return Array.isArray((await api('/v3/paths/list?itemsPerPage=1000')).items);
      } catch {
        return false;
      }
    },
    close() { closed = true; clearInterval(timer); httpClient.close(); },
    // A captura do app trocou de fonte na mesma publicação: jogo ou programa, e o nome dos clipes.
    // Devolve a transmissão mudada, ou null.
    retitle(ownerId, { source, title } = {}) {
      if (!ownerId || !['app', 'game'].includes(source)) return null;
      const stream = [...streams.values()].find((s) => s.ownerId === ownerId && ['app', 'game'].includes(s.source));
      if (!stream) return null;
      const clean = String(title || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (stream.source === source && (stream.title || '') === clean) return null;
      stream.source = source;
      if (clean) stream.title = clean; else delete stream.title;
      publishSources.set(stream.stream, { source, ...(clean ? { title: clean } : {}) });
      return stream;
    },
    // Alguém entrou ou saiu: as transmissões pelo endereço antigo (com contas) acham o dono de novo.
    refreshOwners() { for (const pathId of streams.keys()) this.refreshOwner(pathId); },
    refreshOwner(pathId) {
      const stream = streams.get(pathId);
      if (!stream) return;
      const info = ownerInfo(pathId);
      const ownerId = info?.ownerId || null, name = info?.name || stream.name;
      if (stream.ownerId === ownerId && stream.name === name) return;
      stream.ownerId = ownerId; stream.name = name; onStreamUpdated(stream);
    },
  };
}

module.exports = { setupObs };

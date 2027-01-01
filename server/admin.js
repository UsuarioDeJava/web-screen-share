require('./lang'); // __ na língua de quem pediu
const express = require('express');
const path = require('node:path');
const { createAdminSessions } = require('./admin-sessions');

// accounts/accountAuth (só com ACCOUNTS=on): o painel abre com o nick e a senha de uma conta
// com administração (no lugar do ADMIN_PASSWORD) e ganha as contas.
function createAdmin({ router, password, io, users, config, diagnostics, monitor = null, moderate, moderation = () => ({ bans: [], mutes: [] }), clearChat, onSettings, logEvent, version, obsAvailable, checkServices, guided,
  backup = null, restartForBackup = () => false, jellyfin = null, bootId = '', accounts = null, accountAuth = null, bots = null, botControl = null, rooms = null }) {
  let services=null, pendingCheck=null;
  const startedAt = Date.now();
  const sessions = createAdminSessions({
    password,
    secure: process.env.ROOM_COOKIE_SECURE !== '0',
  });
  router.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY' });
    next();
  });
  router.get('/', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'admin.html')));
  const enabled = Boolean(accounts) || sessions.enabled;
  // A página pergunta antes do login: contas (nick e senha) ou a senha do painel.
  router.get('/api/mode', (_req, res) => res.json({ accounts: Boolean(accounts), enabled, version, boot: bootId }));
  router.use('/api', (req, res, next) => {
    if (!enabled) return res.status(503).json({ error: __('Defina ADMIN_PASSWORD no servidor para habilitar o painel.') });
    // Requisições de outro site não conseguem enviar JSON com esse cabeçalho sem CORS.
    // A foto do bot vai como os bytes da imagem (só nessa rota), com o mesmo cabeçalho.
    const photo = req.path === '/bot-avatar' && req.is('application/octet-stream');
    // O backup a restaurar também vai como os bytes do arquivo.
    const restore = req.path === '/backup-restore' && req.is('application/octet-stream');
    if (req.method !== 'GET' && ((!req.is('application/json') && !photo && !restore) || req.get('X-WSS-Admin') !== '1'))
      return res.status(403).json({ error: __('Requisição inválida.') });
    next();
  }, express.json({ limit: '4kb' }));
  // Com contas: a sessão do painel é da conta (só as com administração entram).
  const sendSession = (res, result) => {
    if (result.cookie) res.set('Set-Cookie', result.cookie);
    if (result.retryAfter) res.set('Retry-After', String(result.retryAfter));
    res.status(result.status).json(result.ok ? { ok: true } : {
      error: result.status === 429 ? __('Muitas tentativas. Aguarde para tentar novamente.') : __('Painel temporariamente indisponível.') });
  };
  const startFor = (req, account) => sessions.start({ subject: account.id, address: req.socket.remoteAddress, cookie: req.headers.cookie });
  const notAdmin = () => __('Essa conta não abre a administração.');
  router.post('/api/login', async (req, res, next) => {
    if (!accounts) return next();
    const str = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
    // A sessão da sala (mesmo navegador): entra direto, sem digitar de novo.
    if (req.body?.session) {
      const account = accounts.resume(str(req.body.session, 100));
      if (!account || account.mustChange) return res.status(401).json({ error: __('Entre com o seu nick e a sua senha.') });
      if (!account.admin) return res.status(403).json({ error: notAdmin() });
      return sendSession(res, startFor(req, account));
    }
    const result = await accounts.login(str(req.body?.nick, 100), str(req.body?.password, 200), req.socket.remoteAddress);
    if (!result.ok) return res.status(401).json({ error: result.error });
    if (!result.account.admin) { accounts.logout(result.token); return res.status(403).json({ error: notAdmin() }); }
    // Primeiro acesso (senha provisória): cria a senha antes de abrir o painel.
    if (result.account.mustChange) return res.json({ mustChange: true, ticket: result.token, nick: result.account.nick });
    accounts.logout(result.token);
    logEvent(`${result.account.nick} abriu a administração`);
    sendSession(res, startFor(req, result.account));
  });
  router.post('/api/new-password', async (req, res) => {
    if (!accounts) return res.status(404).json({ error: __('Sem contas neste servidor.') });
    const ticket = typeof req.body?.ticket === 'string' ? req.body.ticket.slice(0, 100) : '';
    const account = accounts.resume(ticket);
    if (!account || !account.admin) return res.status(401).json({ error: __('Entre de novo com o seu nick e a senha provisória.') });
    const result = await accounts.changePassword(account.id, { next: typeof req.body?.next === 'string' ? req.body.next.slice(0, 400) : '' });
    if (!result.ok) return res.status(400).json({ error: result.error });
    sessions.revokeSubject(account.id);
    logEvent(`${account.nick} criou a senha e abriu a administração`);
    sendSession(res, startFor(req, result.account));
  });
  router.post('/api/login', (req, res) => {
    const key = req.body?.password;
    const result = sessions.authenticate({ key, address: req.socket.remoteAddress, cookie: req.headers.cookie });
    if (result.cookie) res.set('Set-Cookie', result.cookie);
    if (result.retryAfter) res.set('Retry-After', String(result.retryAfter));
    res.status(result.status).json(result.ok ? { ok: true } : {
      error: result.status === 429 ? __('Muitas tentativas. Aguarde para tentar novamente.') :
        result.status === 401 ? __('Senha incorreta.') : __('Painel temporariamente indisponível.'),
    });
  });
  router.use('/api', (req, res, next) => {
    if (!sessions.valid(req.headers.cookie)) return res.status(401).json({ error: accounts ? __('Entre com a sua conta.') : __('Entre com a senha do painel.') });
    if (accounts) {
      // Confere a conta de novo a cada ação (pode ter perdido a administração agora há pouco).
      const subject = sessions.subject(req.headers.cookie);
      const by = subject && accounts.get(subject);
      if (!by || !by.admin) {
        if (subject) sessions.revokeSubject(subject);
        return res.status(401).json({ error: __('Entre com a sua conta.') });
      }
      req.by = by;
    }
    next();
  });
  const who = (req) => (req.by ? req.by.nick : 'Administração'); // só no log, i18n-ok
  router.post('/api/logout', (req, res) => res.set('Set-Cookie', sessions.logout(req.headers.cookie)).json({ ok: true }));
  router.get('/api/state', (req, res) => res.json({
    settings: config.get(), changes:config.history?.(), services, guided:guided?.state(),
    diagnostics: diagnostics?.state(),
    online: [...users.values()].map(({ id, name, sharing, voice, joinedAt, admin, room, bot, silenced }) => ({ id, name, sharing, live: Boolean(moderate?.live?.(users.get(id))), voice: Boolean(voice), since: joinedAt, silenced: Boolean(silenced),
      admin: Boolean(admin), room: room || null, bot: Boolean(bot) })),
    ...(rooms ? { rooms: rooms.list() } : {}),
    moderation: moderation(),
    ...(monitor ? { monitor: monitor.state() } : {}),
    server: { startedAt, version, obs: obsAvailable, boot: bootId, backup: Boolean(backup) && canBackup(req) },
    ...(bots ? { bots: bots.list().map((b) => ({ ...b, online: botControl.online(b.id) })) } : {}),
    ...(accounts ? { accounts: accountAuth.list(), me: { id: req.by.id, nick: req.by.nick, root: Boolean(req.by.root),
      ...(req.by.root && accounts.rootPasswordFixed?.() ? { fixedPassword: true } : {}) } } : {}),
  }));
  router.post('/api/services',async(req,res)=>{
    const relay=[__k('respondeu'),__k('sem confirmação')].includes(req.body?.relay)?req.body.relay:__k('indisponível'); // o painel traduz
    pendingCheck ||= checkServices().then(data=>services={at:Date.now(),relay,...data}).finally(()=>pendingCheck=null);
    res.json(await pendingCheck);
  });
  router.post('/api/guided',(req,res)=>res.json(guided.start(req.body?.sender,req.body?.viewer)));
  // Monitoramento (server/monitor.js): ligar e parar, pedir os testes de uma pessoa e baixar o que ficou salvo.
  if (monitor) {
    const nick = (req) => (req.by ? req.by.nick : null);
    const send = (res, result) => res.status(result.error ? 400 : 200).json(result);
    router.get('/api/monitor-state', (_req, res) => res.json(monitor.state()));
    router.post('/api/monitor-start', (req, res) => send(res, monitor.start(nick(req), { id: req.body?.id, minutes: req.body?.minutes })));
    router.post('/api/monitor-request', (req, res) => send(res, monitor.request(nick(req), { id: req.body?.id, kind: req.body?.kind })));
    router.post('/api/monitor-stop', async (req, res) => send(res, await monitor.stop(req.body?.id)));
    router.post('/api/monitor-mark', (req, res) => send(res, monitor.mark(req.body?.id)));
    router.post('/api/monitor-delete', async (req, res) => send(res, await monitor.remove(req.body?.id)));
    router.get('/api/monitor-file', (req, res) => {
      const file = monitor.file(String(req.query.id || ''));
      if (!file) return res.status(404).json({ error: __('Esse registro já foi apagado.') });
      res.set({ 'Content-Type': file.type, 'Content-Disposition': `attachment; filename="${file.name}"`, 'X-Content-Type-Options': 'nosniff' });
      res.sendFile(file.path, { cacheControl: false }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
    });
  }
  router.post('/api/settings-undo',(req,res)=>{
    const result=config.undo(req.body?.id);
    if(result.ok) onSettings(result.changed);
    res.json(result);
  });
  router.post('/api/report-export',(req,res)=>res.json(diagnostics.packet(req.body?.id) || {error:__('Relato indisponível.')}));
  router.post('/api/report-track',async(req,res)=>res.json(await diagnostics.track(req.body?.key,req.body?.status,req.body?.fixed) ? {ok:true} : {error:__('Confira a versão e o grupo.')}));
  router.post('/api/report-details', (req,res) => res.json({ reports: diagnostics.details(req.body?.key) }));
  router.post('/api/report-retention', async (req,res) => res.json(await diagnostics.configure(req.body?.days)
    ? { ok:true } : { error:__('Não foi possível salvar a retenção.') }));
  router.post('/api/report-clear', async (_req,res) => res.json(await diagnostics.clear()
    ? { ok:true } : { error:__('Não foi possível apagar os relatos.') }));
  router.post('/api/settings', (req, res) => {
    const result = config.set(req.body?.settings);
    if (!result.ok) return res.status(400).json(result);
    if (Object.keys(result.changed).length) {
      onSettings(result.changed);
      logEvent(`${who(req)} atualizou as configurações da sala.`);
    }
    res.json({ ok: true });
  });
  // Backup (server/backup.js): tem as senhas (embaralhadas) e as conversas de todo mundo. Com
  // contas, só a do dono.
  const canBackup = (req) => !accounts || Boolean(req.by?.root);
  const ownerOnly = (req, res, next) => (backup && canBackup(req) ? next() : res.status(403).json({ error: __('Só a conta Admin faz backup e restaura.') }));
  router.get('/api/backup', ownerOnly, async (req, res) => {
    const uploads = req.query.uploads === '1';
    const day = new Date().toISOString().slice(0, 10);
    res.set({ 'Content-Type': 'application/gzip', 'Content-Disposition': `attachment; filename="wss-backup-${day}.tar.gz"`, 'X-Content-Type-Options': 'nosniff' });
    logEvent(`${who(req)} baixou um backup${uploads ? ' com as imagens e os arquivos' : ''}.`);
    try { await backup.write(res, { uploads }); } catch (err) { if (!res.writableEnded) { logEvent(`AVISO: o backup parou no meio (${err.message}).`); res.destroy(); } }
  });
  router.post('/api/backup-restore', ownerOnly, async (req, res) => {
    const result = await backup.receive(req);
    if (res.destroyed) return;
    if (result.error) res.set('connection', 'close');
    res.status(result.error ? 400 : 200).json(result);
  });
  router.post('/api/backup-apply', ownerOnly, (req, res) => {
    const result = backup.commit();
    if (result.error) return res.status(400).json(result);
    logEvent(`${who(req)} restaurou um backup.`);
    res.json({ ok: true, restarting: restartForBackup() });
  });
  // Jellyfin (server/jellyfin-client.js): a chave só entra, nunca volta para o painel.
  if (jellyfin) {
    const { client, changed } = jellyfin;
    const jellyfinRoute = (name, run, text) => router.post(`/api/${name}`, async (req, res) => {
      const result = await run(req.body || {});
      if (result.ok && text) { changed(result.reset); logEvent(`${who(req)} ${text}`); }
      res.status(result.error ? 400 : 200).json(result);
    });
    jellyfinRoute('jellyfin-state', () => client.users());
    jellyfinRoute('jellyfin-connect', (body) => client.connect(body), 'conectou o Jellyfin.');
    jellyfinRoute('jellyfin-options', (body) => client.options(body), 'mudou as opções do Jellyfin.');
    jellyfinRoute('jellyfin-remove', () => client.remove(), 'desconectou o Jellyfin.');
  }
  // Moderação: as mesmas ações de quem tem administração na sala (index.js, moderate).
  const modRoute = (name, run) => router.post(`/api/${name}`, (req, res) => {
    const result = run(req.by || null, req.body || {});
    res.status(result.error ? 400 : 200).json(result);
  });
  modRoute('kick', (by, body) => moderate.kick(by, body.id, body.minutes));
  modRoute('silence', (by, body) => moderate.silence(by, body.id, body.on === true));
  modRoute('stop-share', (by, body) => moderate.stop(by, body.id));
  modRoute('lift', (by, body) => moderate.lift(by, String(body.id || '')));
  router.post('/api/chat-clear', (req, res) => {
    const room = typeof req.body?.room === 'string' ? req.body.room : null;
    if (room && !(rooms && rooms.name(room))) return res.status(404).json({ error: __('Essa sala não existe mais.') });
    clearChat(room);
    logEvent(room ? `${who(req)} apagou o chat da sala ${rooms.name(room)}.` : `${who(req)} apagou o histórico do chat.`);
    res.json({ ok: true });
  });

  // ---------- salas: as fixas (criar, renomear, ordenar, apagar) e mudar alguém de sala ----------
  if (rooms) {
    const roomRoute = (name, handler) => router.post(`/api/${name}`, (req, res) => {
      const result = handler(req.body || {}, req);
      res.status(result && result.error ? 400 : 200).json(result || { ok: true });
    });
    roomRoute('room-create', (body, req) => {
      const text = body.kind === 'text';
      const result = rooms.create(body.name, text ? 'text' : 'voice');
      if (result.ok) logEvent(text ? `${who(req)} criou o canal de texto ${result.room.name}.` : `${who(req)} criou a sala ${result.room.name}.`);
      return result;
    });
    roomRoute('room-rename', (body, req) => {
      const before = rooms.name(String(body.id || ''));
      const result = rooms.rename(String(body.id || ''), body.name);
      if (result.ok) logEvent(`${who(req)} renomeou a sala ${before} para ${rooms.name(body.id)}.`);
      return result;
    });
    roomRoute('room-move', (body) => rooms.move(String(body.id || ''), Number(body.dir) < 0 ? -1 : 1));
    roomRoute('room-delete', (body, req) => {
      const name = rooms.name(String(body.id || ''));
      const result = rooms.remove(String(body.id || ''));
      if (result.ok) logEvent(`${who(req)} apagou a sala ${name}.`);
      return result;
    });
    roomRoute('user-move', (body, req) => {
      const user = users.get(String(body.id || ''));
      if (!user) return { error: __('Essa pessoa já saiu.') };
      const result = rooms.moveUser(user.id, String(body.room || ''));
      if (result.ok) logEvent(`${who(req)} levou ${user.name} para a sala ${rooms.name(body.room)}.`);
      return result;
    });
  }

  // ---------- bots (BOTS.md): nome, cor, foto e token; o token aparece só na hora ----------
  if (bots) {
    // Nome e/ou cor (null volta pra cor automática). Trocar o nome reconecta o bot na sala.
    router.post('/api/bot-update', (req, res) => {
      const id = String(req.body?.id || '');
      const before = bots.get(id);
      if (!before) return res.status(404).json({ error: __('Bot não encontrado.') });
      let result = { bot: before };
      if (typeof req.body.name === 'string' && req.body.name !== before.name) result = bots.rename(id, req.body.name);
      if (!result.error && 'color' in req.body) result = bots.setColor(id, req.body.color);
      if (!result.error && 'room' in req.body) {
        const room = req.body.room == null || req.body.room === '' ? null : String(req.body.room);
        if (room && !(rooms && rooms.fixedIds().includes(room))) result = { error: __('Escolha uma das salas fixas.') };
        else {
          result = bots.setRoom(id, room);
          if (!result.error) botControl.room?.(id, room);
        }
      }
      if (result.error) return res.status(400).json(result);
      const renamed = result.bot.name !== before.name;
      botControl.refresh(id, { renamed });
      if (renamed) logEvent(`${who(req)} renomeou o bot ${before.name} para ${result.bot.name}.`);
      else logEvent(`${who(req)} mudou o perfil do bot ${result.bot.name}.`);
      res.json(result);
    });
    // Foto: os bytes da imagem (PNG, JPG, WebP ou GIF, até 5 MB); sem corpo, tira a foto.
    router.post('/api/bot-avatar', express.raw({ type: 'application/octet-stream', limit: '5mb' }), (req, res) => {
      const id = String(req.query.id || '');
      if (!bots.get(id)) return res.status(404).json({ error: __('Bot não encontrado.') });
      const buf = Buffer.isBuffer(req.body) && req.body.length ? req.body : null;
      const type = buf && botControl.imageType(buf);
      if (buf && !type) return res.status(400).json({ error: __('Use uma foto PNG, JPG, WebP ou GIF.') });
      const result = bots.setAvatar(id, buf, type);
      if (result.error) return res.status(400).json(result);
      botControl.refresh(id, {});
      logEvent(`${who(req)} ${buf ? 'trocou' : 'tirou'} a foto do bot ${result.bot.name}.`);
      res.json(result);
    });
    router.get('/api/bot-avatar', (req, res) => {
      const photo = bots.avatar(String(req.query.id || ''));
      if (!photo) return res.status(404).end();
      res.set({ 'Content-Type': photo.type, 'X-Content-Type-Options': 'nosniff' }).send(photo.buf);
    });
    router.post('/api/bot-create', (req, res) => {
      const result = bots.create(req.body?.name);
      if (result.error) return res.status(400).json(result);
      logEvent(`${who(req)} criou o bot ${result.bot.name}.`);
      res.json(result);
    });
    router.post('/api/bot-token', (req, res) => {
      const result = bots.rotate(String(req.body?.id || ''));
      if (result.error) return res.status(400).json(result);
      botControl.kick(result.bot.id, 'token');
      logEvent(`${who(req)} gerou outro token para o bot ${result.bot.name}.`);
      res.json(result);
    });
    router.post('/api/bot-delete', (req, res) => {
      const id = String(req.body?.id || '');
      const bot = bots.get(id);
      if (!bot || !bots.remove(id)) return res.status(404).json({ error: __('Bot não encontrado.') });
      botControl.kick(id, 'deleted');
      logEvent(`${who(req)} apagou o bot ${bot.name}.`);
      res.json({ ok: true });
    });
  }

  // ---------- contas (ACCOUNTS=on) ----------
  if (accounts) {
    accountAuth.onPasswordChanged((id) => sessions.revokeSubject(id)); // trocada pela sala
    const accountRoute = (name, handler) => router.post(`/api/${name}`, async (req, res) => {
      try {
        const result = await handler(req.by, req.body || {}, req);
        res.status(result && result.error ? 400 : 200).json(result || { ok: true });
      } catch (err) {
        logEvent(`ERRO no painel: ${err.message}`);
        res.status(500).json({ error: __('Não deu certo. Tente de novo.') });
      }
    });
    accountRoute('account-create', (by, msg) => accountAuth.create(by, msg));
    accountRoute('account-update', async (by, msg, req) => {
      const result = await accountAuth.update(by, msg);
      // Perdeu a administração ou ganhou senha nova: as sessões dela no painel acabam.
      if (result.ok && (msg.admin === false || typeof msg.password === 'string')) sessions.revokeSubject(msg.id, msg.id === by.id ? req.headers.cookie : null);
      return result;
    });
    accountRoute('account-rename', (by, msg) => accountAuth.rename(by, msg));
    accountRoute('account-delete', (by, msg) => {
      const result = accountAuth.remove(by, msg);
      if (result.ok) sessions.revokeSubject(msg.id);
      return result;
    });
    // A própria senha: as outras sessões dela no painel acabam, a deste navegador fica.
    accountRoute('password', async (by, msg, req) => {
      const result = await accountAuth.password(by, msg);
      if (result.ok) sessions.revokeSubject(by.id, req.headers.cookie);
      return result;
    });
  }
}
module.exports = { createAdmin };

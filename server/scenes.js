// Cenas das transmissões (estilo OBS) no servidor: o documento de cada pessoa (cenas, a que
// está no ar e os moderadores) fica salvo em arquivo e volta quando ela transmite de novo,
// mesmo depois de o servidor reiniciar. Quem transmite e os moderadores dela editam juntos
// (cada mudança vai para quem está com o editor aberto); a cena no ar vai para a sala dela.
// As imagens das cenas ficam em scene-assets/ (só as usadas; as soltas saem depois de um dia).
//
// Quem é quem: com contas, a conta (a:<id>); sem, o nick (n:<nick em minúsculas>); bot, b:<id>.
// Um bot moderador muda o texto, a imagem, o endereço e a visibilidade das camadas (scene:layer).
const { say } = require('./lang');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const model = require('../public/js/scene-model');
const { createDiskQuota } = require('./disk-quota');

const ASSET_FILE = /^[a-f0-9]{32}\.(png|gif|webp|jpg)$/;
const ASSET_MAX_SIDE = 4096;
const LIVE_THROTTLE_MS = 60;

function createScenes({ file, assetsDir: dir, io, users, roomKey, allow, logEvent = () => {}, imageInfo,
  assetsMaxBytes = 1024 * 1024 * 1024, unusedMs = 3600000 }) {
  const assetsDir = path.resolve(dir); // sendFile pede o caminho completo (DATA_DIR pode ser relativo)
  const quota = createDiskQuota({ dir: assetsDir, maxBytes: assetsMaxBytes });
  const docs = new Map(); // chave -> { doc, rev }
  const keyOf = (user) => (user.botId ? `b:${user.botId}` : user.account ? `a:${user.account}` : `n:${String(user.name).toLowerCase()}`);
  const editRoom = (key) => `scene:${key}`;
  const people = (fn) => [...users.values()].filter((u) => u.kind !== 'obs' && !u.bot && fn(u));

  // ---------- arquivo ----------
  function load() {
    let raw = null;
    try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    const saved = raw && raw.docs && typeof raw.docs === 'object' ? raw.docs : {};
    for (const [key, doc] of Object.entries(saved)) {
      if (/^[an]:.{1,80}$/.test(key)) docs.set(key, { doc: model.cleanDoc(doc), rev: 1 });
    }
  }
  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      const out = { version: 1, docs: {} };
      for (const [key, entry] of docs) out.docs[key] = entry.doc;
      const tmp = `${file}.tmp`;
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(tmp, JSON.stringify(out));
        fs.renameSync(tmp, file);
      } catch (err) { console.error('Cenas: não foi possível salvar', err && err.message); }
    }, 800);
    if (saveTimer.unref) saveTimer.unref();
  }
  function flush() {
    if (!saveTimer) return;
    clearTimeout(saveTimer);
    saveTimer = null;
    const out = { version: 1, docs: {} };
    for (const [key, entry] of docs) out.docs[key] = entry.doc;
    try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(out)); } catch {}
  }
  const entryOf = (key, create) => {
    let entry = docs.get(key);
    if (!entry && create) { entry = { doc: model.cleanDoc(null), rev: 1 }; docs.set(key, entry); }
    return entry || null;
  };

  // ---------- quem pode ----------
  const isMod = (doc, user) => Boolean(doc && doc.mods.some((m) => m.key === keyOf(user)));
  function canEdit(user, key) {
    if (!user || user.bot || user.kind === 'obs') return false;
    if (keyOf(user) === key) return true;
    return isMod(entryOf(key, false)?.doc, user);
  }
  // As pessoas da sala de que eu sou moderador (os botões Cena delas aparecem pra mim).
  function accessOf(user) {
    return people((u) => u.room === user.room && u.id !== user.id && isMod(entryOf(keyOf(u), false)?.doc, user)).map((u) => u.id);
  }
  function refreshAccess(room) {
    for (const user of people((u) => u.room === room)) {
      io.to(user.id).emit('scene:access', { owners: accessOf(user) });
    }
  }

  // ---------- a cena no ar, pra sala ----------
  const livePayload = (user, entry) => {
    const scene = entry ? model.liveScene(entry.doc) : null;
    return { owner: user.id, scene: scene ? scene.id : null, layers: scene ? scene.layers : [], rev: entry ? entry.rev : 0 };
  };
  const pendingLive = new Map(); // chave -> timer
  function sendLive(key) {
    pendingLive.delete(key);
    const entry = entryOf(key, false);
    for (const user of people((u) => keyOf(u) === key)) io.to(roomKey(user.room)).emit('scene:live', livePayload(user, entry));
  }
  function scheduleLive(key) {
    if (pendingLive.has(key)) return;
    const timer = setTimeout(() => sendLive(key), LIVE_THROTTLE_MS);
    if (timer.unref) timer.unref();
    pendingLive.set(key, timer);
  }
  const touchesLive = (doc, op) => op.t === 'scene:live' || op.t === 'scene:del'
    || (op.scene && op.scene === doc.active && op.t.startsWith('layer')) || (op.t === 'layers:set' && op.scene === doc.active);

  // Entrou numa sala (ou trocou): as cenas no ar de quem está lá e a sua pra todo mundo.
  function onEnter(socket, user) {
    for (const other of people((u) => u.room === user.room && u.id !== user.id)) {
      const entry = entryOf(keyOf(other), false);
      if (entry && model.liveScene(entry.doc)) socket.emit('scene:live', livePayload(other, entry));
    }
    const mine = entryOf(keyOf(user), false);
    if (mine && model.liveScene(mine.doc)) io.to(roomKey(user.room)).emit('scene:live', livePayload(user, mine));
    refreshAccess(user.room);
  }
  function onMove(socket, user, from) {
    onEnter(socket, user);
    refreshAccess(from);
  }
  function onLeave(user) {
    for (const key of [...(user.sceneKeys || [])]) leaveEditor(user, key);
    refreshAccess(user.room);
  }

  // ---------- editor ----------
  function leaveEditor(user, key) {
    const socket = io.sockets.sockets.get(user.id);
    if (socket) socket.leave(editRoom(key));
    if (user.sceneKeys) user.sceneKeys.delete(key);
  }
  const editing = (socket) => Boolean(users.get(socket.id)?.sceneKeys?.size);

  function attach(socket) {
    // Abrir o editor: o seu (owner vazio) ou o de alguém da sala de quem você é moderador.
    socket.on('scene:open', (msg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const user = users.get(socket.id);
      if (!user) return reply({ error: __('Entre na sala primeiro.') });
      if (!allow(socket, 'scene-open', 20, 10000)) return reply({ error: __('Aguarde um instante.') });
      const ownerId = msg && typeof msg.owner === 'string' ? msg.owner : socket.id;
      const owner = users.get(ownerId);
      if (!owner || owner.kind === 'obs' || owner.bot || (owner.id !== user.id && owner.room !== user.room)) return reply({ error: __('Essa pessoa não está na sala.') });
      const key = keyOf(owner);
      if (!canEdit(user, key)) return reply({ error: __('Só quem transmite e os moderadores dela editam a cena.') });
      const entry = entryOf(key, owner.id === user.id);
      if (!entry) return reply({ error: __('Essa pessoa ainda não tem cena.') });
      socket.join(editRoom(key));
      (user.sceneKeys ||= new Set()).add(key);
      reply({ ok: true, key, rev: entry.rev, doc: entry.doc, owner: { id: owner.id, name: owner.name, self: owner.id === user.id, since: owner.since || null } });
    });
    socket.on('scene:close', (msg) => {
      const user = users.get(socket.id);
      if (user && msg && typeof msg.key === 'string') leaveEditor(user, msg.key);
    });
    socket.on('scene:op', (msg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const user = users.get(socket.id);
      if (!user || !msg || typeof msg.key !== 'string') return reply({ error: __('Entre na sala primeiro.') });
      if (!allow(socket, 'scene-op', 240, 10000)) return reply({ error: __('Muitas mudanças de uma vez. Aguarde um instante.') });
      if (!user.sceneKeys?.has(msg.key) || !canEdit(user, msg.key)) return reply({ error: __('Você não pode mais editar esta cena.'), closed: true });
      const entry = entryOf(msg.key, false);
      if (!entry) return reply({ error: __('Essa cena não existe mais.'), closed: true });
      // Os moderadores: a pessoa escolhida da sala (pelo id), com a conta ou o nick dela.
      let op = msg.op;
      if (op && op.t === 'mods:add') {
        const who = typeof op.user === 'string' ? users.get(op.user) : null;
        if (!who || who.kind === 'obs') return reply({ error: __('Essa pessoa não está mais na sala.') });
        if (keyOf(who) === msg.key) return reply({ error: __('Quem transmite já edita a cena.') });
        op = { t: 'mods:add', mod: { key: keyOf(who), name: who.name } };
      }
      const owner = keyOf(user) === msg.key;
      const result = model.apply(entry.doc, op, { owner });
      if (result.error) return reply(result);
      entry.rev += 1;
      save();
      socket.to(editRoom(msg.key)).emit('scene:op', { key: msg.key, rev: entry.rev, op: result, by: user.name });
      reply({ ok: true, rev: entry.rev, op: result });
      if (touchesLive(entry.doc, result)) scheduleLive(msg.key);
      if (result.t === 'mods:add' || result.t === 'mods:del') {
        // Quem saiu de moderador fecha o editor; a sala vê os botões novos.
        if (result.t === 'mods:del') {
          for (const who of people((u) => keyOf(u) === result.key && u.sceneKeys?.has(msg.key))) {
            leaveEditor(who, msg.key);
            { const target = io.sockets.sockets.get(who.id); target?.emit('scene:closed', { key: msg.key, reason: say(target, 'Você não é mais moderador desta cena.') }); }
          }
        }
        for (const room of new Set(people((u) => keyOf(u) === msg.key).map((u) => u.room))) refreshAccess(room);
        logEvent(`${user.name} ${result.t === 'mods:add' ? `colocou ${result.mod.name} como moderador` : 'tirou um moderador'} da cena`);
      }
    });
  }

  // ---------- imagens ----------
  function storeAsset(buf) {
    const info = imageInfo(buf);
    if (!info) return { error: __('Use PNG, GIF, WebP ou JPG.') };
    if (info.width > ASSET_MAX_SIDE || info.height > ASSET_MAX_SIDE) return { error: __('A imagem pode ter até {ASSET_MAX_SIDE} px de lado.', { ASSET_MAX_SIDE }) };
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32);
    const name = `${hash}.${info.ext}`;
    try {
      fs.mkdirSync(assetsDir, { recursive: true });
      const target = path.join(assetsDir, name);
      if (!fs.existsSync(target)) {
        if (!quota.fits(buf.length)) return { error: __('O espaço para imagens do servidor acabou. Tente mais tarde.') };
        fs.writeFileSync(target, buf);
        quota.added(buf.length);
      } else { const now = new Date(); fs.utimesSync(target, now, now); }
    } catch { return { error: __('Não foi possível guardar a imagem.') }; }
    return { ok: true, url: `/scene-asset/${name}`, width: info.width, height: info.height };
  }
  function serveAsset(req, res, next) {
    const name = req.params.file;
    if (!ASSET_FILE.test(name)) return next();
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(path.join(assetsDir, name), (err) => { if (err && !res.headersSent) res.status(404).end(); });
  }
  // As imagens que nenhuma cena usa mais (e já têm uma hora) saem.
  function collectAssets() {
    const used = new Set();
    for (const { doc } of docs.values()) {
      for (const scene of doc.scenes) for (const layer of scene.layers) if (layer.src) used.add(path.basename(layer.src));
    }
    let names = [];
    try { names = fs.readdirSync(assetsDir); } catch { return; }
    const old = Date.now() - unusedMs;
    for (const name of names) {
      if (!ASSET_FILE.test(name) || used.has(name)) continue;
      try { if (fs.statSync(path.join(assetsDir, name)).mtimeMs < old) fs.unlinkSync(path.join(assetsDir, name)); } catch {}
    }
    quota.changed();
  }

  load();
  collectAssets();
  const gc = setInterval(collectAssets, 10 * 60000);
  if (gc.unref) gc.unref();

  // ---------- bots moderadores ----------
  // De quem (na sala do bot) ele é moderador.
  const ownersOf = (bot) => people((u) => u.room === bot.room && isMod(entryOf(keyOf(u), false)?.doc, bot));
  const findBy = (list, ref) => {
    if (typeof ref !== 'string' || !ref) return null;
    const low = ref.toLowerCase();
    return list.find((x) => x.id === ref) || list.find((x) => String(x.name).toLowerCase() === low) || null;
  };
  const assetExists = (src) => typeof src === 'string' && model.ASSET.test(src) && fs.existsSync(path.join(assetsDir, path.basename(src)));
  function attachBot(socket) {
    // As cenas de quem colocou o bot de moderador: { owners: [{ id, name, live, scenes: [{ id, name, layers }] }] }.
    socket.on('scene:list', (_msg, ack) => {
      if (typeof ack !== 'function') return;
      const bot = users.get(socket.id);
      if (!bot || !bot.bot) return ack({ error: __('O bot não está na sala.') });
      ack({ owners: ownersOf(bot).map((u) => {
        const { doc } = entryOf(keyOf(u), false);
        return { id: u.id, name: u.name, live: doc.active, scenes: doc.scenes.map((sc) => ({ id: sc.id, name: sc.name,
          layers: sc.layers.map((l) => ({ id: l.id, name: l.name, type: l.type, visible: l.visible, ...(l.type === 'text' ? { text: l.text } : {}), ...(l.src ? { src: l.src } : {}), ...(l.type === 'web' ? { url: l.url } : {}) })) })) };
      }) });
    });
    // Muda uma camada: { owner, layer, scene?, text?, visible?, src?, url? } (owner: id ou nick;
    // layer e scene: id ou nome; sem scene, a que está no ar).
    socket.on('scene:layer', (msg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const bot = users.get(socket.id);
      if (!bot || !bot.bot) return reply({ error: __('O bot não está na sala.') });
      if (!msg || typeof msg !== 'object') return reply({ error: __('Mudança inválida.') });
      if (!allow(socket, 'scene-bot', 30, 10000)) return reply({ error: __('Muitas mudanças de uma vez. Aguarde um instante.') });
      const owner = findBy(ownersOf(bot), msg.owner);
      if (!owner) return reply({ error: __('O bot não é moderador da cena dessa pessoa.') });
      const key = keyOf(owner);
      const entry = entryOf(key, false);
      const scene = msg.scene !== undefined ? findBy(entry.doc.scenes, msg.scene) : model.liveScene(entry.doc);
      if (!scene) return reply({ error: msg.scene !== undefined ? __('Essa cena não existe.') : __('Nenhuma cena no ar.') });
      const layer = findBy(scene.layers, msg.layer);
      if (!layer) return reply({ error: __('Essa camada não existe na cena.') });
      const patch = {};
      if (msg.visible !== undefined) {
        if (typeof msg.visible !== 'boolean') return reply({ error: __('visible: true ou false.') });
        patch.visible = msg.visible;
      }
      if (msg.text !== undefined) {
        if (layer.type !== 'text' || typeof msg.text !== 'string') return reply({ error: __('Só é possível trocar o texto de uma camada de texto.') });
        patch.text = msg.text.slice(0, model.LIMITS.text);
      }
      if (msg.src !== undefined) {
        if (layer.type !== 'image') return reply({ error: __('Só é possível trocar a imagem de uma camada de imagem.') });
        if (!assetExists(msg.src)) return reply({ error: __('Imagem não encontrada. Mande com scene:image primeiro.') });
        patch.src = msg.src;
      }
      if (msg.url !== undefined) {
        if (layer.type !== 'web' || typeof msg.url !== 'string') return reply({ error: __('Só é possível trocar o endereço de uma página da web.') });
        patch.url = msg.url;
      }
      if (!Object.keys(patch).length) return reply({ error: __('Diga o que mudar: text, visible, src ou url.') });
      const result = model.apply(entry.doc, { t: 'layer:set', scene: scene.id, id: layer.id, patch });
      if (result.error) return reply(result);
      if (patch.url && !result.layer.url) return reply({ error: __('Use um endereço que comece com https://.') });
      entry.rev += 1;
      save();
      io.to(editRoom(key)).emit('scene:op', { key, rev: entry.rev, op: result, by: bot.name });
      if (touchesLive(entry.doc, result)) scheduleLive(key);
      reply({ ok: true, layer: result.layer });
    });
    // Uma imagem para usar numa camada (Buffer, até 2 MB): { ok, url, width, height }.
    socket.on('scene:image', (data, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const bot = users.get(socket.id);
      if (!bot || !bot.bot) return reply({ error: __('O bot não está na sala.') });
      if (!ownersOf(bot).length) return reply({ error: __('O bot não é moderador de nenhuma cena.') });
      if (!Buffer.isBuffer(data) || !data.length || data.length > 2 * 1024 * 1024) return reply({ error: __('Mande a imagem como Buffer, até 2 MB.') });
      if (!allow(socket, 'scene-bot-image', 10, 60000)) return reply({ error: __('Aguarde um instante para mandar outra imagem.') });
      reply(storeAsset(data));
    });
  }

  return { attach, attachBot, onEnter, onMove, onLeave, editing, storeAsset, serveAsset, flush, keyOf, docs, collectAssets };
}

module.exports = { createScenes };

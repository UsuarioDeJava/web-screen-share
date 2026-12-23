require('./lang'); // __ na língua de quem pediu
const crypto = require('node:crypto');
const PATH = /^pub_[a-f0-9]{32}$/;
// slot: cada pessoa tem uma publicação principal (OBS, captura nativa) e uma da câmera, que
// ficam no ar ao mesmo tempo.
const SLOTS = ['main', 'camera'];
const ownerKey = (userId, slot) => (slot === 'camera' ? `${userId}#camera` : userId);
function createObsPublishers({ now = Date.now, monotonic = () => performance.now(),
  schedule = setTimeout, cancel = clearTimeout, maxEntries = 1024,
  ttlMs = 8 * 60 * 60 * 1000, reconnectMs = 120000, onChanged = () => {} } = {}) {
  const entries = new Map(), owners = new Map();
  let closed = false;
  const hash = value => crypto.createHash('sha256').update(value).digest();
  function remove(entry) {
    if (!entry || entries.get(entry.path) !== entry) return;
    entries.delete(entry.path); if (owners.get(entry.ownerKey) === entry) owners.delete(entry.ownerKey); cancel(entry.timer);
    onChanged(entry.path);
  }
  function valid(entry) {
    if (!entry) return false;
    const wall = now(), mono = monotonic();
    if (closed || !Number.isFinite(wall) || !Number.isFinite(mono) || wall < entry.wall || mono < entry.mono
      || wall >= entry.expires || mono >= entry.deadline || mono >= entry.reconnectDeadline || !entry.authorized()) {
      remove(entry); return false;
    }
    return true;
  }
  function arm(entry) {
    cancel(entry.timer);
    entry.timer = schedule(() => {
      if (entries.get(entry.path) !== entry || !valid(entry)) return;
      arm(entry);
    }, Math.max(1, Math.min(entry.expires - now(), entry.deadline - monotonic(), entry.reconnectDeadline - monotonic())));
    entry.timer?.unref?.();
  }
  function matches(entry, token) {
    return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)
      && crypto.timingSafeEqual(hash(token), entry.digest);
  }
  function issue({ user, identity = null, principal = null, authorized = () => true, previous = null, slot = 'main' }) {
    if (closed || !user || typeof user.id !== 'string' || !authorized()) return { error: __('Entre novamente na sala.') };
    if (!SLOTS.includes(slot)) slot = 'main';
    const key = ownerKey(user.id, slot);
    let entry = owners.get(key);
    if (!valid(entry)) entry = null;
    if (!entry && previous) {
      const candidate = typeof previous.path === 'string' && PATH.test(previous.path) ? entries.get(previous.path) : null;
      if (valid(candidate) && candidate.identity === identity && candidate.slot === slot && matches(candidate, previous.token)) entry = candidate;
    }
    if (!entry) {
      // Varrida apenas ao emitir, sem polling adicional por sessão.
      for (const candidate of entries.values()) valid(candidate);
      if (entries.size >= maxEntries) return { error: __('Não há publicação disponível agora.') };
      const wall = now(), mono = monotonic();
      if (!Number.isFinite(wall) || !Number.isFinite(mono)) return { error: __('Relógio indisponível.') };
      const path = 'pub_' + crypto.randomBytes(16).toString('hex'), token = crypto.randomBytes(32).toString('hex');
      entry = { path, token, digest: hash(token), identity, identityKey: principal || Symbol('OBS publisher'), ownerId: null, ownerKey: null, slot, name: user.name,
        wall, mono, expires: wall + ttlMs, deadline: mono + ttlMs, reconnectDeadline: Infinity, authorized };
      entries.set(path, entry);
    }
    if (entry.ownerKey && owners.get(entry.ownerKey) === entry) owners.delete(entry.ownerKey);
    entry.ownerId = user.id; entry.ownerKey = key; entry.name = user.name; entry.authorized = authorized;
    entry.reconnectDeadline = Infinity; owners.set(key, entry); arm(entry); onChanged(entry.path);
    return { path: entry.path, token: entry.token, expiresAt: entry.expires, url: '/obs-publish/' + entry.path.slice(4),
      keys: true }; // o servidor avisa quando alguém precisa de um quadro-chave (obs:keyframe)
  }
  function find(path, authorization) {
    if (typeof path !== 'string' || !PATH.test(path)) return null;
    const entry = entries.get(path);
    if (!valid(entry)) return null;
    const match = typeof authorization === 'string' && /^Bearer ([a-f0-9]{64})$/i.exec(authorization);
    return match && matches(entry, match[1]) ? entry : null;
  }
  return {
    issue,
    identity(path, authorization) { return find(path, authorization)?.identityKey || null; },
    accepts(path, authorization) { return Boolean(find(path, authorization)); },
    info(path) { const entry = entries.get(path); return valid(entry) ? { ownerId: entry.ownerId, name: entry.name, slot: entry.slot } : null; },
    // Saiu da sala: as duas publicações (a principal e a da câmera) esperam a volta ou acabam.
    detach(ownerId, revoke = false) {
      for (const slot of SLOTS) {
        const key = ownerKey(ownerId, slot);
        const entry = owners.get(key);
        if (!entry) continue;
        if (revoke) { remove(entry); continue; }
        owners.delete(key); entry.ownerId = null; entry.ownerKey = null; entry.reconnectDeadline = monotonic() + reconnectMs;
        arm(entry); onChanged(entry.path);
      }
    },
    close() { closed = true; for (const entry of [...entries.values()]) remove(entry); },
  };
}
module.exports = { createObsPublishers };

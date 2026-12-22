// Moderação da sala: quem foi expulso por um tempo e quem está com o microfone silenciado pela
// administração. Fica em moderation.json (volta depois de reiniciar). Com contas, vale para a
// conta; sem contas, para o navegador ou app da pessoa e o nick.
//   keysOf({ account, clientId, name }) -> as chaves de uma pessoa
//   ban(keys, { name, minutes, by }), banned(keys) -> { until, by } | null, lift(id)
//   mute(keys, on, { name, by }), muted(keys) -> boolean, list() -> { bans, mutes }
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_MINUTES = 30 * 24 * 60;
const keysOf = ({ account, clientId, name }) => (account ? [`a:${account}`]
  : [clientId ? `c:${clientId}` : null, name ? `n:${String(name).toLowerCase()}` : null].filter(Boolean));

function createModeration({ file = null, log = console.log, now = Date.now } = {}) {
  let bans = [], mutes = [];
  const valid = (e) => e && typeof e.id === 'string' && Array.isArray(e.keys) && e.keys.every((k) => typeof k === 'string') && typeof e.name === 'string';
  try {
    const saved = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    bans = (Array.isArray(saved?.bans) ? saved.bans : []).filter((e) => valid(e) && Number.isFinite(e.until));
    mutes = (Array.isArray(saved?.mutes) ? saved.mutes : []).filter(valid);
  } catch (err) {
    if (err.code !== 'ENOENT') log(`AVISO: não foi possível ler a moderação da sala (${err.message}).`);
  }
  function save() {
    if (!file) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ bans, mutes }), { mode: 0o600 });
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) { log(`AVISO: não foi possível salvar a moderação da sala (${err.message}).`); }
  }
  const hit = (list, keys) => list.find((e) => e.keys.some((k) => keys.includes(k))) || null;
  const without = (list, keys) => list.filter((e) => !e.keys.some((k) => keys.includes(k)));
  const entry = (keys, extra) => ({ id: crypto.randomBytes(8).toString('hex'), keys, at: now(), ...extra });
  const current = () => { const t = now(); if (bans.some((b) => b.until <= t)) { bans = bans.filter((b) => b.until > t); save(); } return bans; };
  return {
    ban(keys, { name = '', minutes, by = '' }) {
      if (!keys.length || !Number.isInteger(minutes) || minutes < 1 || minutes > MAX_MINUTES) return null;
      const e = entry(keys, { name, by, until: now() + minutes * 60000 });
      bans = [...without(current(), keys), e];
      save();
      return e;
    },
    banned: (keys) => hit(current(), keys),
    lift(id) {
      const found = [...bans, ...mutes].find((e) => e.id === id);
      if (!found) return null;
      bans = bans.filter((e) => e !== found);
      mutes = mutes.filter((e) => e !== found);
      save();
      return found;
    },
    mute(keys, on, { name = '', by = '' } = {}) {
      if (!keys.length) return;
      mutes = without(mutes, keys);
      if (on) mutes = [...mutes, entry(keys, { name, by })];
      save();
    },
    muted: (keys) => Boolean(hit(mutes, keys)),
    list: () => ({ bans: current().map(({ id, name, by, at, until }) => ({ id, name, by, at, until })), mutes: mutes.map(({ id, name, by, at }) => ({ id, name, by, at })) }),
  };
}
module.exports = { createModeration, keysOf, MAX_MINUTES };

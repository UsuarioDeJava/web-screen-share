// Mensagens diretas: uma conversa só entre duas contas (só com ACCOUNTS=on). As mensagens são
// as do chat (index.js), guardadas como as de um canal de texto, com o id da conversa no lugar
// do da sala: as últimas no chat.json e o resto no histórico em arquivo. Aqui fica o resto:
// quem são as duas pessoas, a última mensagem e até onde cada uma leu (direct.json).
//   createDirect({ file, nickOf(id) -> nick | null }) ->
//     { is, has, includes, otherOf, open, touch, seen, seenBy, listFor, ids, flush, close }
const crypto = require('node:crypto');
const fs = require('node:fs');
const { createSnapshotStore } = require('./snapshot-store');

const ID = /^d_[a-f0-9]{24}$/;
const ACCOUNT = /^a_[a-f0-9]{16}$/;
const is = (id) => typeof id === 'string' && ID.test(id);
const idFor = (a, b) => `d_${crypto.createHash('sha256').update([a, b].sort().join('|')).digest('hex').slice(0, 24)}`;

function createDirect({ file = null, nickOf = () => null, log = console.log } = {}) {
  const talks = new Map(); // id -> { people: [conta, conta], names: { conta: nick }, last, seen: { conta: id } }
  try {
    const saved = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    for (const [id, raw] of Object.entries(saved?.talks || {})) {
      const people = Array.isArray(raw?.people) ? raw.people.filter((p) => ACCOUNT.test(p)) : [];
      if (!is(id) || people.length !== 2 || idFor(...people) !== id) continue;
      const t = { people, names: {}, last: Number.isFinite(raw.last) ? raw.last : 0, seen: {} };
      for (const p of people) {
        if (typeof raw.names?.[p] === 'string') t.names[p] = raw.names[p].slice(0, 24);
        if (Number.isFinite(raw.seen?.[p])) t.seen[p] = raw.seen[p];
      }
      talks.set(id, t);
    }
  } catch (err) {
    if (err.code !== 'ENOENT') log(`AVISO: não foi possível ler as conversas diretas (${err.message}).`);
  }
  const store = createSnapshotStore({ file, delay: 1000,
    snapshot: () => ({ v: 1, talks: Object.fromEntries([...talks].filter(([, t]) => t.last)) }),
    onError: (err) => log(`AVISO: não foi possível salvar as conversas diretas (${err.message}).`) });

  const has = (id) => talks.has(id);
  const includes = (id, account) => Boolean(account && talks.get(id)?.people.includes(account));
  const otherOf = (id, account) => (includes(id, account) ? talks.get(id).people.find((p) => p !== account) : null);
  return {
    is, has, includes, otherOf,
    ids: () => [...talks.keys()],
    people: (id) => talks.get(id)?.people.slice() || [],
    // Abre (ou acha) a conversa entre duas contas. Só vai para o arquivo com a primeira mensagem.
    open(a, b) {
      if (!ACCOUNT.test(a || '') || !ACCOUNT.test(b || '') || a === b) return null;
      const id = idFor(a, b);
      if (!talks.has(id)) talks.set(id, { people: [a, b], names: {}, last: 0, seen: {} });
      return id;
    },
    // Uma mensagem nova: a conversa sobe na lista, e quem escreveu já leu até ela.
    touch(id, message, author) {
      const t = talks.get(id);
      if (!t) return;
      t.last = message;
      if (t.people.includes(author)) t.seen[author] = message;
      for (const p of t.people) { const nick = nickOf(p); if (nick) t.names[p] = nick; }
      store.changed();
    },
    seen(id, account, message) {
      const t = talks.get(id);
      if (!t || !t.people.includes(account) || !Number.isFinite(message) || message <= (t.seen[account] || 0)) return false;
      t.seen[account] = Math.min(message, t.last);
      store.changed();
      return true;
    },
    seenBy: (id, account) => talks.get(id)?.seen[account] || 0,
    // O nick da outra pessoa; o último conhecido, se a conta não existe mais.
    nameFor(id, account) { const other = otherOf(id, account); return other ? nickOf(other) || talks.get(id).names[other] || '' : ''; },
    last: (id) => talks.get(id)?.last || 0,
    listFor: (account) => [...talks].filter(([, t]) => t.last && t.people.includes(account)).sort((x, y) => y[1].last - x[1].last).map(([id]) => id),
    flush: () => store.flush(),
    close: () => store.close(),
  };
}
module.exports = { createDirect, isDirect: is };

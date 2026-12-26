// As datas festivas da sala, iguais para todo mundo: quem está com os efeitos da mesma data na mesma sala
// divide o mesmo mundo (o do Natal em fest-snow.js, o do Ano Novo em
// fest-beach.js, os outros em public/js/fest/<data>.js). O mundo fica guardado por um tempo sem ninguém.
//   createFest({ send(id, dados), now(), worlds }) -> { join(user, data), leave(user), move(user), act(user, op), close() }
const { createSnowWorld } = require('./fest-snow');
const { createBeachWorld } = require('./fest-beach');

const shared = (id) => require(`../public/js/fest/${id}.js`).create;
const WORLDS = { natal: createSnowWorld, 'ano-novo': createBeachWorld, carnaval: shared('carnaval'), pascoa: shared('pascoa'), namorados: shared('namorados'), 'sao-joao': shared('sao-joao'), halloween: shared('halloween') }; // i18n-ok
const TICK = 50;
const KEEP = 6 * 3600000; // sem ninguém, o mundo ainda vale por esse tempo

const AGAIN = 10000; // um mundo que caiu recomeça, mas não duas vezes seguidas

function createFest({ send, now, worlds: kinds = WORLDS }) {
  const worlds = new Map(); // `${sala}|${data}` -> { world, timer, emptyAt, bornAt }
  const members = new Map(); // id -> { festival, key }

  function open(key, festival) {
    let w = worlds.get(key);
    if (!w) { w = { world: kinds[festival]({ send, now }), timer: null, emptyAt: 0, bornAt: Date.now() }; worlds.set(key, w); }
    if (!w.timer) { if (w.emptyAt) w.world.away?.((Date.now() - w.emptyAt) / 1000); w.timer = setInterval(() => { try { w.world.tick(); } catch (error) { console.error('Data festiva:', error); again(key, festival, w); } }, TICK); w.timer.unref?.(); }
    return w;
  }
  // Um erro nas regras de uma data não pode congelar a tela de todos: o mundo recomeça, com quem estava nele.
  function again(key, festival, w) {
    drop(key); if (Date.now() - w.bornAt < AGAIN) return;
    try { for (const [id, m] of members) if (m.key === key) open(key, festival).world.join(id); } catch (error) { console.error('Data festiva:', error); drop(key); }
  }
  function drop(key) { const w = worlds.get(key); if (w) clearInterval(w.timer); worlds.delete(key); }
  function sweep() { for (const [key, w] of worlds) if (!w.timer && Date.now() - w.emptyAt > KEEP) drop(key); }
  function leave(user) {
    const m = members.get(user.id);
    if (!m) return;
    members.delete(user.id);
    const w = worlds.get(m.key);
    if (!w) return;
    w.world.leave(user.id);
    if (!w.world.people.size) { clearInterval(w.timer); w.timer = null; w.emptyAt = Date.now(); }
  }
  function join(user, festival) {
    leave(user);
    if (typeof festival !== 'string' || !Object.hasOwn(kinds, festival) || user.bot) return false;
    sweep();
    const key = `${user.room}|${festival}`;
    members.set(user.id, { festival, key });
    open(key, festival).world.join(user.id);
    return true;
  }
  return {
    join, leave,
    // Foi para outra sala: vai para o mundo de lá.
    move(user) { const m = members.get(user.id); if (m) join(user, m.festival); },
    act(user, op) { const m = members.get(user.id); return m ? worlds.get(m.key)?.world.act(user.id, op) ?? null : null; },
    close() { for (const key of [...worlds.keys()]) drop(key); },
    world: (user) => worlds.get(members.get(user.id)?.key)?.world,
  };
}

module.exports = { createFest };

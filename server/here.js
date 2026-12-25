// O mouse de cada pessoa pelo app. Cada uma diz quais lugares está vendo (a sala, uma conversa do chat,
// uma aba das Configurações, a galeria de alguém, uma cena...) e em qual deles está o mouse, preso ao que
// está embaixo dele. Só recebe quem está na mesma sala e vendo o mesmo lugar.
//   createHere({ users, send(id, dados), allowed(user, lugar) }) -> { views, move, gone, leave, enter, forget }
//     dados: { id, at, k, x, y, fx, fy } ou { id, gone: true }
const PLACE = /^[a-z]{2,12}(\/[^\s/]{1,80}){0,3}$/u;
const KEY = /^[^\n\r]{0,120}$/;
const MAX_VIEWS = 12;

const number = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v * 10000) / 10000)) : null);
const place = (v) => typeof v === 'string' && v.length <= 200 && PLACE.test(v);

function clean(msg) {
  if (!msg || typeof msg !== 'object' || !place(msg.at) || typeof msg.k !== 'string' || !KEY.test(msg.k)) return null;
  // x e y: a posição dentro do elemento (um pouco para fora também vale); fx e fy: dentro da janela.
  const x = number(msg.x, -9, 10), y = number(msg.y, -9, 10), fx = number(msg.fx, 0, 1), fy = number(msg.fy, 0, 1);
  return x === null || y === null || fx === null || fy === null ? null : { at: msg.at, k: msg.k, x, y, fx, fy };
}

function createHere({ users, send, allowed = () => true }) {
  const people = new Map(); // id -> { views, last }
  const of = (id) => { if (!people.has(id)) people.set(id, { views: new Set(), last: null }); return people.get(id); };
  const others = (user, room = user.room) => [...users.values()].filter((u) => u.id !== user.id && u.room === room && !u.bot);
  const watching = (viewer, at) => Boolean(at && people.get(viewer.id)?.views.has(at) && allowed(viewer, at));

  function hide(user, room = user.room) {
    const last = people.get(user.id)?.last;
    if (!last) return;
    people.get(user.id).last = null;
    for (const viewer of others(user, room)) if (watching(viewer, last.at)) send(viewer.id, { id: user.id, gone: true });
  }
  // Quem já está com o mouse num lugar que esta pessoa passou a ver.
  function show(user) {
    for (const other of others(user)) { const last = people.get(other.id)?.last; if (last && watching(user, last.at)) send(user.id, { id: other.id, ...last }); }
  }
  return {
    views(user, list) {
      if (!Array.isArray(list)) return;
      const mine = of(user.id), before = mine.views;
      mine.views = new Set(list.slice(0, MAX_VIEWS).filter(place));
      for (const other of others(user)) {
        const last = people.get(other.id)?.last;
        if (!last || !allowed(user, last.at)) continue;
        const now = mine.views.has(last.at), had = before.has(last.at);
        if (now && !had) send(user.id, { id: other.id, ...last }); else if (had && !now) send(user.id, { id: other.id, gone: true });
      }
    },
    move(user, msg) {
      const next = clean(msg);
      if (!next || !allowed(user, next.at)) return false;
      const mine = of(user.id), before = mine.last?.at;
      mine.last = next;
      for (const viewer of others(user)) {
        if (watching(viewer, next.at)) send(viewer.id, { id: user.id, ...next });
        else if (before && before !== next.at && watching(viewer, before)) send(viewer.id, { id: user.id, gone: true });
      }
      return true;
    },
    gone: (user) => hide(user),
    // Trocou de sala: some da antiga (com quem ficou) e vê quem já está na nova.
    leave: (user, room) => hide(user, room),
    enter: (user) => show(user),
    forget(user) { hide(user); people.delete(user.id); },
  };
}
module.exports = { createHere, clean };

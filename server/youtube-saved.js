// O que cada pessoa guarda do YouTube juntos: o ponto em que parou em cada vídeo (pelo id) e as
// filas dela. Fica num arquivo (data/youtube.json) e volta depois de reiniciar. Com contas, vale
// a conta (a:<id>); sem, o navegador ou o app (c:<id>). Uma pessoa nunca vê o que é de outra.
//
// Fila com nome fica até a pessoa apagar. Sem nome, é uma recente: as últimas abertas, guardadas
// sozinhas, e some quando termina. Uma fila guarda todos os vídeos e onde ela parou (index e pos);
// index igual ao total é uma fila que terminou.
//
//   const saved = createYouTubeSaved({ file })
//     saved.point(pessoa, video) -> { pos, duration } ou null
//     saved.watched(pessoa, video, { pos, duration, seconds })   (seconds: quanto viu agora)
//     saved.list(pessoa) -> [{ id, name, video, title, index, total, pos, duration, at }]
//     saved.queue(pessoa, fila) -> { id, name, items, index, pos } ou null
//     saved.keep(pessoa, fila ou null, { name, items, index, pos }) -> id da fila ou null
//     saved.removeQueue(pessoa, fila); saved.removePerson(pessoa); flush(); close()
const crypto = require('node:crypto');
const fs = require('node:fs');
const { createSnapshotStore } = require('./snapshot-store');

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const QUEUE_ID = /^[a-f0-9]{12}$/;
const START = 30; // antes disso, não há o que continuar
const ENOUGH = 8; // segundos vistos para valer: menos que os 10 do aviso da página, que varia um pouco
const REWATCH = 120; // segundos vistos para um ponto anterior valer no lugar do que estava guardado
const YEAR = 365 * 24 * 3600 * 1000;
const number = (v, max = 86400 * 2) => (Number.isFinite(v) && v > 0 ? Math.min(v, max) : 0);
const clean = (raw, max) => (typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
// Perto do fim, o vídeo já foi visto (os créditos não contam).
const finished = (pos, duration) => Boolean(duration) && pos >= duration - Math.min(90, Math.max(20, duration * 0.03));

function createYouTubeSaved({ file = null, now = Date.now, delay = 15000, onError = () => {},
  maxVideos = 500, maxQueues = 30, maxRecent = 5, maxItems = 101, maxPeople = 3000 } = {}) {
  const removed = new Set(); // contas apagadas: a saída delas da sala não guarda nada de novo
  const people = new Map(); // pessoa -> { at, videos: Map(id -> { pos, duration, at }), queues: [] }
  const store = createSnapshotStore({ file, delay, onError, snapshot: () => ({ v: 1, people: Object.fromEntries([...people].map(([key, p]) => [key, {
    at: p.at, videos: Object.fromEntries([...p.videos].map(([id, x]) => [id, [x.pos, x.duration, x.at]])), queues: p.queues }])) }) });

  function cleanItems(raw) {
    return (Array.isArray(raw) ? raw : []).filter((i) => i && VIDEO_ID.test(i.id)).slice(-maxItems)
      .map((i) => ({ id: i.id, title: clean(i.title, 200), ...(number(i.start) ? { start: Math.floor(number(i.start)) } : {}) }));
  }
  function load() {
    if (!file) return;
    let raw;
    try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (err) { if (err.code !== 'ENOENT') onError(err); return; }
    const old = now() - YEAR;
    for (const [key, p] of Object.entries(raw?.people || {})) {
      if (!p || typeof p !== 'object') continue;
      const person = { at: Number(p.at) || 0, videos: new Map(), queues: [] };
      for (const [id, x] of Object.entries(p.videos || {})) {
        if (VIDEO_ID.test(id) && Array.isArray(x) && number(x[0]) && x[2] > old) person.videos.set(id, { pos: number(x[0]), duration: number(x[1]), at: x[2] });
      }
      for (const q of Array.isArray(p.queues) ? p.queues : []) {
        const items = cleanItems(q?.items);
        if (!items.length || !QUEUE_ID.test(q.id)) continue;
        person.queues.push({ id: q.id, name: clean(q.name, 60), at: Number(q.at) || 0, index: Math.min(items.length, Math.max(0, Math.floor(Number(q.index) || 0))), pos: number(q.pos), items });
      }
      if (person.videos.size || person.queues.length) people.set(key, person);
    }
  }
  function of(key) {
    let p = people.get(key);
    if (!p) {
      p = { at: now(), videos: new Map(), queues: [] };
      people.set(key, p);
      // Gente demais (sem contas, cada navegador é uma pessoa): sai quem não aparece há mais tempo.
      if (people.size > maxPeople) people.delete([...people].filter(([k]) => k !== key).sort((a, b) => a[1].at - b[1].at)[0][0]);
    }
    return p;
  }
  function changed(p) { p.at = now(); store.changed(); }

  function point(key, id) {
    const x = people.get(key)?.videos.get(id);
    return x ? { pos: x.pos, duration: x.duration } : null;
  }
  function watched(key, id, { pos, duration = 0, seconds = 0 }) {
    if (!VIDEO_ID.test(id) || !Number.isFinite(pos) || seconds < ENOUGH || removed.has(key)) return;
    const old = people.get(key)?.videos.get(id);
    const forget = () => { if (old) { people.get(key).videos.delete(id); changed(people.get(key)); } };
    if (finished(pos, duration)) { forget(); return; }
    // Abriu de novo do começo e saiu logo: fica o ponto de antes.
    if (old && pos < old.pos - 5 && seconds < REWATCH) return;
    if (pos < START) { forget(); return; }
    if (old && Math.abs(old.pos - pos) < 1 && old.duration === duration) return;
    const p = of(key);
    p.videos.delete(id); // volta para o fim: a ordem é a de uso
    p.videos.set(id, { pos: Math.floor(pos), duration: Math.round(duration), at: now() });
    while (p.videos.size > maxVideos) p.videos.delete(p.videos.keys().next().value);
    changed(p);
  }

  function list(key) {
    const p = people.get(key);
    if (!p) return [];
    return [...p.queues].sort((a, b) => b.at - a.at).map((q) => {
      const over = q.index >= q.items.length;
      const item = q.items[over ? 0 : q.index];
      return { id: q.id, name: q.name, video: item.id, title: item.title, index: over ? q.items.length : q.index, total: q.items.length,
        pos: over ? 0 : Math.floor(q.pos), duration: p.videos.get(item.id)?.duration || 0, at: q.at };
    });
  }
  const find = (key, id) => people.get(key)?.queues.find((q) => q.id === id) || null;
  const queue = (key, id) => { const q = find(key, id); return q && { ...q, items: q.items.map((i) => ({ ...i })) }; };
  const named = (key) => (people.get(key)?.queues || []).filter((q) => q.name).length;

  // Uma fila nova (id null) ou a mudança numa que já existe. Devolve o id, ou null se ela não
  // existe mais, se uma recente terminou ou se não cabe mais nenhuma com nome.
  function keep(key, id, { name, items: raw, index, pos }) {
    const items = cleanItems(raw);
    if (!items.length || removed.has(key)) return null;
    const title = name === undefined ? null : clean(name, 60);
    const at = Math.min(items.length, Math.max(0, index)), where = at < items.length ? Math.floor(number(pos)) : 0;
    let q = id ? find(key, id) : null;
    if (id && !q) return null;
    if (title && !q?.name && named(key) >= maxQueues) return null;
    if (at >= items.length && !title && !q?.name) { if (q) removeQueue(key, id); return null; }
    if (q && (title === null || title === q.name) && q.index === at && q.pos === where
      && q.items.length === items.length && q.items.every((i, n) => i.id === items[n].id && i.title === items[n].title && i.start === items[n].start)) return q.id;
    const p = of(key);
    if (!q) {
      q = { id: crypto.randomBytes(6).toString('hex'), name: '', at: 0, index: 0, pos: 0, items: [] };
      // Um vídeo só, aberto de novo: no lugar da recente dele.
      if (items.length === 1) p.queues = p.queues.filter((x) => x.name || x.items.length > 1 || x.items[0].id !== items[0].id);
      p.queues.push(q);
    }
    Object.assign(q, { index: at, pos: where, items, at: now() }, title === null ? {} : { name: title });
    const recent = p.queues.filter((x) => !x.name && x !== q).sort((a, b) => b.at - a.at).slice(q.name ? maxRecent : maxRecent - 1);
    if (recent.length) p.queues = p.queues.filter((x) => !recent.includes(x));
    changed(p);
    return q.id;
  }
  function removeQueue(key, id) {
    const p = people.get(key), at = p ? p.queues.findIndex((q) => q.id === id) : -1;
    if (at < 0) return false;
    p.queues.splice(at, 1);
    changed(p);
    return true;
  }
  function removePerson(key) { removed.add(key); if (people.delete(key)) store.changed(); }

  load();
  return { point, watched, list, queue, keep, removeQueue, removePerson, full: (key) => named(key) >= maxQueues, maxQueues, flush: store.flush, close: store.close };
}

module.exports = { createYouTubeSaved, finished };

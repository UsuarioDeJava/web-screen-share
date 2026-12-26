// Um mundo das datas de todos com o relógio na mão, e tudo o que cada pessoa recebeu.
function fakeWorld(create, start = Date.UTC(2026, 7, 5, 15)) {
  const got = new Map(), clock = { t: start };
  const w = create({ now: () => clock.t, send(id, msg) { if (!got.has(id)) got.set(id, []); got.get(id).push(msg); } });
  const run = (seconds) => { for (let i = 0; i < seconds * 20; i += 1) { clock.t += 50; w.tick(); } };
  return { w, got, run, clock, events: (id) => (got.get(id) || []).flatMap((m) => m.r || []), last: (id, key) => (got.get(id) || []).filter((m) => key in m).at(-1)?.[key] };
}
module.exports = { fakeWorld };

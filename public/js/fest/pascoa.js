// A Páscoa de uma sala: o coelho esconde os ovos no capim, e quem acha primeiro fica com o ovo na cestinha.
// Com todos achados, os ovos vão para a cesta grande, quem achou mais ganha a coroa, o coelho dança e esconde
// de novo. O coelho é o mesmo para todos: cada pulo dele sai daqui.
//   create({ send(id, dados), now() }) -> { join(id), leave(id), act(id, op), tick(), snapshot(), state(), people }
//     As pessoas e o que vai pela rede são de crowd.js.
//     op: { t: 'take', e } achou o ovo e; { t: 'pet' } fez carinho no coelho, que às vezes bota mais um;
//       { t: 'puff', x, y, s } levantou pétalas do chão
//     dados: r: ['egg', id, x, s, pintinho?] um ovo escondido (s: o número de onde sai o desenho), ['take', id, quem, s, pintinho?], ['hop', de, pulo, segundos, o que faz],
//       ['puff', x, y, s, quem], ['win', [quem], segundos] todos achados, ['hide'] recomeçou
//       e: os ovos escondidos [id, x, s, pintinho?]; g: os achados [quem, s, pintinho?]; n: quantos ainda vai esconder; b: o pulo de agora [de, pulo, segundos,
//       já foram, o que faz]; w: quem está com a coroa; d: segundos de festa que faltam
(function (root) {
  const node = typeof module === 'object' && module.exports, Crowd = node ? require('./crowd.js') : root.WssFestCrowd;
  const { rand, seed, clamp } = Crowd;

  const FROM = 200, TO = 1410; // onde se escondem ovos: longe da toca e da cesta
  const HOP = 46, AIR = 0.44; // o pulo do coelho
  const DANCE = 9; // s de festa
  const AGAIN = 6; // s entre um ovo de carinho e outro
  const many = (people) => clamp(8 + people * 2, 10, 18);

  function create({ send = () => {}, now = Date.now } = {}) {
    const eggs = new Map(); // id -> { id, x, s, chick, at }
    const bunny = { x: 230, from: 230, leap: 0, dur: AIR, at: -9, mode: 'roam', to: 230, wait: 2, plan: [], pet: -99 };
    let found = [], kings = [], last = 0, before = 0, partyEnd = -1, rounds = 0;
    const wireEgg = (e) => [e.id, e.x, e.s, e.chick];
    const wireHop = () => { const { from, leap, dur, at, mode } = bunny; return [from, leap, dur, Math.round(Math.min(dur, crowd.clock() - at) * 100) / 100, mode]; };
    const crowd = Crowd.create({ f: 'pascoa', send, now, shots: 6, reload: 6, about: () => ({ e: [...eggs.values()].map(wireEgg), g: found, n: bunny.plan.length, b: wireHop(), w: kings, ...(bunny.mode === 'dance' ? { d: partyEnd - crowd.clock() } : {}) }) });

    // Os lugares, sem repetir.
    function places() { const n = many(crowd.people.size); return Array.from({ length: n }, (_, i) => Math.round(FROM + ((i + rand(0.15, 0.85)) * (TO - FROM)) / n)); }
    function lay(x) { last += 1; const e = { id: last, x: Math.round(clamp(x, FROM, TO)), s: seed(), chick: Math.random() < 0.3 ? 1 : 0, at: crowd.clock() }; eggs.set(e.id, e); crowd.tell(['egg', ...wireEgg(e)]); }
    for (const x of places()) lay(x);

    function hop(leap, dur = AIR) {
      const b = bunny, from = Math.round(b.x);
      Object.assign(b, { from, leap: Math.round(leap), dur, at: crowd.clock() }); b.x = from + b.leap;
      crowd.tell(['hop', from, b.leap, dur, b.mode]);
    }
    const flying = () => crowd.clock() - bunny.at < bunny.dur;
    // Chegou? Senão, mais um pulo para lá.
    function toward(x, dur) { const d = x - bunny.x; if (Math.abs(d) < 5) return true; hop(clamp(d, -HOP, HOP), dur); return false; }
    function live(dt) {
      const b = bunny; if (flying()) return;
      if (b.mode === 'hide') {
        if (!b.plan.length) { b.mode = 'roam'; b.wait = 2; rounds += 1; return; }
        if (toward(b.plan[0], 0.23)) { lay(b.plan.shift()); crowd.say('n', b.plan.length); }
      } else if (b.mode === 'dance') {
        if (crowd.clock() >= partyEnd) { b.mode = 'hide'; b.plan = places(); found = []; crowd.tell(['hide']); crowd.say('n', b.plan.length); } else hop(0);
      } else if (!eggs.size && found.length) finish();
      else if (b.wait > 0) { b.wait -= dt; if (b.wait <= 0) b.to = clamp(b.x + rand(-300, 300), 150, 1450); } else if (toward(b.to)) b.wait = rand(2.4, 7);
    }
    // Todos achados: a coroa é de quem achou mais; empatou, é dos dois.
    function finish() {
      const count = new Map(); for (const [by] of found) if (crowd.people.has(by)) count.set(by, (count.get(by) || 0) + 1);
      const most = Math.max(0, ...count.values()); kings = [...count].filter(([, n]) => n === most).map(([by]) => by);
      bunny.mode = 'dance'; partyEnd = crowd.clock() + DANCE; crowd.tell(['win', kings, DANCE]);
    }

    function act(id, sent) {
      const did = crowd.act(id, sent); if (!did) return null;
      const { p, op, x, y, s } = did, t = crowd.clock();
      if (op.t === 'puff') { if (x !== null && y !== null && s !== null && crowd.spend(p)) crowd.tell(['puff', x, y, s, id], id); return null; }
      if (op.t === 'take') {
        const e = eggs.get(op.e); if (!e || t - e.at < 0.3 || !crowd.spend(p)) return null;
        eggs.delete(e.id); found.push([id, e.s, e.chick]); crowd.tell(['take', e.id, id, e.s, e.chick]);
      } else if (op.t === 'pet' && bunny.mode === 'roam' && crowd.spend(p) && !flying()) {
        const side = bunny.leap < 0 ? 1 : -1; hop(0); bunny.wait = Math.max(bunny.wait, 1.5); bunny.to = bunny.x;
        if (t - bunny.pet > AGAIN && eggs.size + found.length < 24) { bunny.pet = t; lay(bunny.x + side * 34); }
      }
      return null;
    }
    function tick() { crowd.step(); const t = crowd.clock(), dt = clamp(t - before, 0, 1); before = t; live(dt); crowd.flush(); }
    function leave(id) { crowd.leave(id); kings = kings.filter((k) => k !== id); }
    return { join: crowd.join, leave, act, tick, snapshot: crowd.snapshot, people: crowd.people, state: () => ({ eggs: [...eggs.values()], found: found.length, mode: bunny.mode, x: bunny.x, kings, rounds }) };
  }

  const api = Object.freeze({ create, FROM, TO, DANCE, many });
  if (node) module.exports = api; else root.WssFestWorlds.pascoa = api;
})(typeof window === 'undefined' ? globalThis : window);

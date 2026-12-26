// O Carnaval de uma sala: o bloco desce a ladeira no mesmo lugar para todo mundo (pelo relógio do mundo, em
// js/festive/carnaval.js), e cada confete e serpentina vai com um número sorteado, do qual saem a cor
// e cada papelzinho. Quanto mais a sala joga, mais os cordões de luz acendem; cheios, é a apoteose.
//   create({ send(id, dados), now() }) -> { join(id), leave(id), act(id, op), tick(), snapshot(), state(), people }
//     As pessoas, a mira (a serpentina na mão) e o que vai pela rede são de crowd.js.
//     op: { t: 'pop', x, y, s } estourou confete ali; { t: 'rib', x, y, vx, vy, s } soltou a serpentina, com essa força
//     dados: r: ['pop', x, y, s, quem], ['rib', x, y, s, quem, vx, vy] (sem o de quem recebe, que já viu; quem 0: do alto das casas)
//       e ['peak', s], a apoteose; h: os cordões acesos, de 0 a 1; peak: segundos dela que já foram, para quem chega
(function (root) {
  const node = typeof module === 'object' && module.exports, Crowd = node ? require('./crowd.js') : root.WssFestCrowd;
  const { W, num, rand, seed, clamp } = Crowd;

  const PEAK = 12; // s de apoteose
  const COOL = 0.9; // quanto a animação cai por segundo
  const goal = (people) => 12 + 4 * Math.min(8, people); // jogadas para chegar lá

  function create({ send = () => {}, now = Date.now } = {}) {
    let heat = 0, shown = 0, peakAt = null, next = 3, at = 0, thrown = 0;
    const peaking = () => peakAt !== null && crowd.clock() - peakAt < PEAK;
    const crowd = Crowd.create({ f: 'carnaval', send, now, shots: 9, reload: 5, about: () => ({ h: shown, ...(peaking() ? { peak: crowd.clock() - peakAt } : {}) }) });

    function warm(by) {
      thrown += 1;
      if (peaking()) return;
      heat += by;
      if (heat < goal(crowd.people.size)) return;
      heat = 0; peakAt = crowd.clock(); crowd.tell(['peak', seed()]);
    }
    function act(id, sent) {
      const did = crowd.act(id, sent);
      if (!did || did.x === null || did.y === null || did.s === null) return null;
      const { p, op, x, y, s } = did;
      if (op.t === 'pop') { if (crowd.spend(p)) { crowd.tell(['pop', x, y, s, id], id); warm(1); } return null; }
      if (op.t !== 'rib') return null;
      crowd.aimless(p);
      const vx = num(op.vx, -1400, 1400), vy = num(op.vy, -1400, 1400);
      if (vx === null || vy === null || !crowd.spend(p)) return null;
      crowd.tell(['rib', x, y, s, id, Math.round(vx), Math.round(vy)], id); warm(1.5);
      return null;
    }
    // Do alto das casas também jogam, de vez em quando.
    function gift() {
      const left = Math.random() < 0.5;
      if (Math.random() < 0.6) crowd.tell(['rib', left ? 12 : W - 12, Math.round(rand(715, 775)), seed(), 0, Math.round((left ? 1 : -1) * rand(420, 720)), -Math.round(rand(240, 460))]);
      else crowd.tell(['pop', Math.round(rand(80, W - 80)), Math.round(rand(740, 780)), seed(), 0]);
    }
    function tick() {
      crowd.step();
      const t = crowd.clock(), dt = clamp(t - at, 0, 1); at = t;
      heat = Math.max(0, heat - COOL * dt);
      if (t >= next) { gift(); next = t + rand(4, 8); }
      const lit = peaking() ? 1 : Math.round((heat / goal(crowd.people.size)) * 40) / 40;
      if (lit !== shown) { shown = lit; crowd.say('h', lit); }
      crowd.flush();
    }
    return { join: crowd.join, leave: crowd.leave, act, tick, snapshot: crowd.snapshot, people: crowd.people, state: () => ({ heat, peak: peaking(), thrown }) };
  }

  const api = Object.freeze({ create, PEAK, goal });
  if (node) module.exports = api; else root.WssFestWorlds.carnaval = api;
})(typeof window === 'undefined' ? globalThis : window);

// O Ano Novo de uma sala: os personagens na areia, os foguetes de cada um e os fogos da virada, iguais para
// todo mundo. Cada foguete vai com um número sorteado, e dele saem a cor, o tipo e cada faísca: a tela de
// cada um faz a conta (public/js/festive/ano-novo.js) e o estouro sai igual.
//   createBeachWorld({ send(id, dados), now() }) -> { join(id), leave(id), act(id, op), away(s), tick(), snapshot(), state(), people }
//     As pessoas, a mira e o que vai pela rede são de public/js/fest/crowd.js. Aqui o céu vai até 826, onde começa o mar.
//     op: { t: 'fire', x, y, v, big, s } soltou o foguete que mirava (v: a força; big: abre em desenho; s: o número sorteado)
//     dados: r: [x, y, v, big, s, quem], sem o de quem recebe, que já viu; left: ms até a virada, com a data ligada antes da hora
const { newYear, parts } = require('../desktop/shared/festive.js');
const { create: createCrowd, W, num, rand, seed } = require('../public/js/fest/crowd.js');

const SKY = 826;
const EARLY = 10000; // ms de contagem com a data ligada antes da hora
const PARTY = 90000; // ms de fogos na virada

function createBeachWorld({ send = () => {}, now = Date.now } = {}) {
  let earlyAt = now() + EARLY, next = now() + 2500, launched = 0, again = false;
  const crowd = createCrowd({ f: 'ano-novo', send, now, sky: SKY - 46, about: () => ({ left: earlyAt - now() }) }); // i18n-ok

  // ms desde a virada; antes dela, negativo.
  function turned(t = now()) {
    const ny = newYear(t);
    if (!ny) return t - earlyAt;
    if (ny.left > 0) return -ny.left;
    const p = parts(t);
    return ((p.h * 60 + p.min) * 60 + p.s) * 1000 + (t % 1000);
  }
  function join(id) {
    // Antes da hora, quem chega depois da festa ganha outra contagem, junto com todos.
    if (!newYear(now()) && turned() > PARTY) { earlyAt = now() + EARLY; again = true; }
    crowd.join(id);
  }
  function act(id, sent) {
    const did = crowd.act(id, sent);
    if (did?.op.t !== 'fire' || did.x === null || did.y === null || did.s === null) return null;
    const { p, op, x, y, s } = did;
    crowd.aimless(p);
    if (!crowd.spend(p)) return null;
    launched += 1;
    crowd.tell([x, y, Math.round((num(op.v, 0.5, 2) ?? 1) * 100) / 100, op.big ? 1 : 0, s, id], id);
    return null;
  }

  // ---------- os fogos das balsas ----------
  const barge = (power) => { launched += 1; crowd.tell([Math.round(rand(W * 0.08, W * 0.92)), Math.round(rand(SKY * 0.14, SKY * 0.5)), Math.round(power * 100) / 100, 0, seed(), 0]); };
  const party = () => { const t = turned(); return t >= 0 && t < PARTY; };
  function tick() {
    const t = now();
    crowd.step();
    if (t >= next || next - t > 20000) { // o relógio do servidor pode ter sido acertado
      const on = party();
      barge(on ? rand(0.9, 1.7) : rand(0.65, 1.1));
      if (on && Math.random() < 0.4) barge(rand(0.7, 1.2));
      next = t + (on ? rand(220, 750) : rand(2600, 6500));
      const left = -turned(t); if (left > 0) next = Math.min(next, t + left); // a festa começa na hora
    }
    if (again) { again = false; crowd.say('left', earlyAt - t); }
    crowd.flush();
  }
  // Ficou sem ninguém e alguém voltou: antes da hora, a contagem recomeça.
  function away() { earlyAt = now() + EARLY; next = now() + 1500; }
  return { join, act, away, tick, leave: crowd.leave, snapshot: crowd.snapshot, people: crowd.people, state: () => ({ launched, turned: turned(), party: party() }) };
}

module.exports = { createBeachWorld, W, SKY };

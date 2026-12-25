// Datas festivas (shared/festive.js) e a hora pública do servidor (server/public-time.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../shared/festive');
const Look = require('../shared/profile-look');
const { createPublicTime } = require('../../server/public-time');

// Um instante pelo horário de Brasília (UTC-3).
const sp = (y, m, d, h = 12, min = 0, s = 0) => Date.UTC(y, m - 1, d, h + 3, min, s);

test('Páscoa e Carnaval caem nos dias certos', () => {
  const cases = { 2024: [3, 31], 2025: [4, 20], 2026: [4, 5], 2027: [3, 28], 2030: [4, 21] };
  for (const [y, [m, d]] of Object.entries(cases)) assert.deepEqual(F.easter(Number(y)), { m, d }, y);
  assert.equal(F.active(sp(2027, 3, 28)).id, 'pascoa');
  for (const d of [6, 7, 8, 9]) assert.equal(F.active(sp(2027, 2, d)).id, 'carnaval', `fevereiro ${d}`);
  assert.equal(F.active(sp(2027, 2, 10)), null, 'Quarta-feira de Cinzas');
  assert.equal(F.active(sp(2027, 2, 5)), null);
});

test('as datas são as de Brasília, não as do PC', () => {
  assert.equal(F.active(sp(2026, 12, 24, 0, 30)).id, 'natal');
  assert.equal(F.active(sp(2026, 12, 23, 23, 30)), null, '23h30 do dia 23 em Brasília já é dia 24 em UTC');
  assert.equal(F.active(sp(2026, 12, 25, 23, 59)).id, 'natal');
  assert.equal(F.active(sp(2026, 12, 26, 0, 1)), null);
  assert.equal(F.active(sp(2026, 6, 12)).id, 'namorados');
  assert.equal(F.active(sp(2026, 6, 24)).id, 'sao-joao');
  assert.equal(F.active(sp(2026, 10, 31)).id, 'halloween');
  assert.equal(F.active(sp(2026, 7, 10)), null);
  const p = F.parts(sp(2026, 12, 31, 23, 59, 58));
  assert.deepEqual([p.y, p.m, p.d, p.h, p.min, p.s], [2026, 12, 31, 23, 59, 58]);
});

test('toda data festiva tem a moldura dela na lista (escondida fora da data)', () => {
  const frames = new Map(Look.FRAMES.map((f) => [f.id, f]));
  for (const festival of F.FESTIVALS) {
    assert.ok(frames.get(festival.frame)?.festive, festival.id);
    assert.equal(Look.normalize({ frame: festival.frame }).frame, festival.frame, 'a sala e o servidor aceitam');
  }
  assert.equal(F.frameVisible('santa', 'none', sp(2026, 7, 1)), false);
  assert.equal(F.frameVisible('santa', 'none', sp(2026, 12, 25)), true);
  assert.equal(F.frameVisible('santa', 'santa', sp(2026, 7, 1)), true, 'em uso continua aparecendo');
  assert.equal(F.frameVisible('crown', 'none', sp(2026, 7, 1)), true);
});

test('Ano Novo: a contagem no dia 31 até a meia-noite de Brasília, e o ano que chegou no dia 1', () => {
  assert.equal(F.newYear(sp(2026, 12, 30, 23)), null);
  assert.deepEqual(F.newYear(sp(2026, 12, 31, 23, 59, 50)), { year: 2027, left: 10000 });
  assert.deepEqual(F.newYear(sp(2026, 12, 31, 0, 0, 0)), { year: 2027, left: 24 * 3600000 });
  assert.equal(F.newYear(sp(2026, 12, 31, 23, 59, 59) + 400).left, 600);
  assert.deepEqual(F.newYear(sp(2027, 1, 1, 0, 0, 3)), { year: 2027, left: 0 });
  assert.equal(F.newYear(sp(2027, 1, 2)), null);
  assert.equal(F.active(sp(2026, 12, 31)).key, 'ano-novo-2027');
  assert.equal(F.active(sp(2027, 1, 1)).key, 'ano-novo-2027', 'o 31 e o 1º são a mesma temporada');
});

test('moldura da data: aplicada na primeira abertura, uma vez por temporada, e volta a de antes depois', () => {
  const xmas = sp(2026, 12, 24, 9);
  let change = F.decide('crown', null, xmas);
  assert.deepEqual(change, { frame: 'santa', saved: { key: 'natal-2026', previous: 'crown' } });
  let saved = change.saved;
  assert.equal(F.decide('santa', saved, sp(2026, 12, 25, 10)), null, 'no dia seguinte, já aplicada');
  assert.equal(F.decide('gold', saved, sp(2026, 12, 25, 10)), null, 'trocou depois: não força de novo');
  change = F.decide('santa', saved, sp(2026, 12, 27));
  assert.deepEqual(change.frame, 'crown', 'passou a data: a de antes');
  assert.equal(F.decide('gold', saved, sp(2026, 12, 27)), null, 'fora da data, moldura normal fica');
  change = F.decide('santa', saved, sp(2026, 12, 31, 8));
  assert.deepEqual(change, { frame: 'party', saved: { key: 'ano-novo-2027', previous: 'crown' } }, 'de uma data direto para outra: guarda a de antes das duas');
  assert.equal(F.decide('none', null, sp(2026, 7, 1)), null);
  assert.equal(F.decide('witch', null, sp(2026, 7, 1)).frame, 'none', 'sem saber a de antes: nenhuma');
});

test('data ligada antes da hora: a moldura entra uma vez e a de antes volta ao desligar', () => {
  assert.equal(F.early('auto'), null);
  assert.equal(F.early(''), null);
  assert.equal(F.early('halloween').effect, 'bats');
  let change = F.decideEarly('crown', null, 'halloween');
  assert.deepEqual(change, { frame: 'witch', saved: { id: 'halloween', before: 'crown' } });
  assert.equal(F.decideEarly('gold', change.saved, 'halloween'), null, 'trocou no meio: não força de novo');
  change = F.decideEarly('witch', change.saved, 'natal');
  assert.deepEqual(change, { frame: 'santa', saved: { id: 'natal', before: 'crown' } }, 'de uma para outra: guarda a de antes das duas');
  assert.deepEqual(F.decideEarly('santa', change.saved, ''), { frame: 'crown', saved: null });
  assert.deepEqual(F.decideEarly('gold', change.saved, ''), { frame: 'gold', saved: null }, 'a escolhida no meio fica');
  assert.equal(F.decideEarly('crown', null, ''), null);
  for (const f of F.FESTIVALS) assert.notEqual(F.early(f.id).key, F.active(sp(2026, 12, 24)).key, 'não gasta a temporada de verdade');
});

test('hora pública: acerta pelo Cloudflare, descontando a ida e volta; sem ele, pelo Date do Google', async () => {
  let clock = 1000000;
  const responses = {
    'https://cloudflare.com/cdn-cgi/trace': () => { clock += 200; return { ok: true, text: async () => 'fl=1\nts=1005.300\nvisit_scheme=https\n' }; },
  };
  const fetch = async (url) => { const r = responses[url]; if (!r) throw new Error('fora do ar'); return r(); };
  const t = createPublicTime({ fetch, now: () => clock });
  assert.equal(await t.sync(), true);
  // 1005.3 s do servidor público + 100 ms (metade da ida e volta) = 1005400; o relógio local marca 1000200.
  assert.deepEqual(t.state(), { offset: 5200, source: 'cloudflare.com' });
  assert.equal(t.now(), clock + 5200);
  delete responses['https://cloudflare.com/cdn-cgi/trace'];
  responses['https://www.google.com/generate_204'] = () => ({ ok: true, headers: { get: () => new Date(2000000).toUTCString() } });
  assert.equal(await t.sync(), true);
  assert.equal(t.state().source, 'www.google.com');
  assert.equal(t.state().offset, 2000500 - clock);
  delete responses['https://www.google.com/generate_204'];
  assert.equal(await t.sync(), false, 'sem nenhuma: fica a última');
  assert.equal(t.state().source, 'www.google.com');
});

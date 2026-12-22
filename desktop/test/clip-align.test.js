const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// O player da Galeria roda na sala; aqui só o alinhamento do "Assistir juntos" (sem DOM).
const i18n = require('../shared/i18n');
const sandbox = { window: {}, document: {}, localStorage: null, __: i18n.t, __n: i18n.tn, WssI18n: i18n };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', '..', 'public', 'js', 'clip-player.js'), 'utf8'), sandbox);
// Os objetos vêm de outro contexto (vm): passados a limpo para comparar.
const align = (clips) => JSON.parse(JSON.stringify(sandbox.window.WssClipPlayer.align(clips)));

test('assistir juntos: com o início de cada vídeo, cada um entra no seu instante', () => {
  const r = align([{ start: 1000, duration: 30, voice: true }, { start: 3500, duration: 27.5, voice: true }, { start: 1000, duration: 30.4 }]);
  assert.deepEqual(r.offsets, [0, 2.5, 0]);
  assert.equal(r.total, 30.4);
  assert.equal(r.voice, 0, 'a voz do que começa antes');
});

test('assistir juntos: sem o início de algum, alinha pelo fim (o Salvar todos corta todos na mesma hora)', () => {
  const r = align([{ start: 1000, duration: 30, voice: false }, { duration: 26, voice: true }, { duration: 29, voice: true }]);
  assert.deepEqual(r.offsets, [0, 4, 1]);
  assert.equal(r.total, 30);
  assert.equal(r.voice, 2, 'entre os com voz, o que começa antes');
});

test('assistir juntos: sem voz em nenhum, nenhuma; empatados, a voz do maior', () => {
  assert.equal(align([{ duration: 10 }, { duration: 12 }]).voice, -1);
  assert.equal(align([{ start: 0, duration: 10, voice: true }, { start: 0, duration: 12, voice: true }]).voice, 1);
  assert.deepEqual(align([]), { offsets: [], total: 0, voice: -1 });
});

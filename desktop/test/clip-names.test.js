const test = require('node:test');
const assert = require('node:assert/strict');
const names = require('../../public/js/clip-names');

const at = new Date(2026, 11, 8, 17, 3, 48);

test('clipes: o arquivo leva o que aparece, quem e quando', () => {
  assert.equal(names.file('Fortnite', 'Ana', at), 'Fortnite_Ana_08-12-26_17-03-48.mp4');
  assert.equal(names.file('Google Chrome', 'Bia', at), 'Google Chrome_Bia_08-12-26_17-03-48.mp4');
  assert.equal(names.file('Tela-2', 'Cid', at), 'Tela-2_Cid_08-12-26_17-03-48.mp4');
  assert.equal(names.file('', 'Ana', at), 'Ana_08-12-26_17-03-48.mp4');
  assert.equal(names.file('', '', at), 'Clipe_08-12-26_17-03-48.mp4');
});

test('clipes: a pasta do Salvar todos leva o seu nome, sem exigir o mesmo jogo', () => {
  assert.equal(names.folder('Fortnite', at), 'Fortnite_08-12-26_17-03');
  assert.equal(names.folder('Counter-Strike 2', at), 'Counter-Strike 2_08-12-26_17-03');
  assert.equal(names.folder('Mouse', at), 'Mouse_08-12-26_17-03');
  assert.equal(names.folder('', at), '08-12-26_17-03');
});

test('clipes: sem o que o Windows não aceita num nome', () => {
  assert.equal(names.folder('Jogo: o "retorno"?', at), 'Jogo o retorno_08-12-26_17-03');
  assert.equal(names.folder('Fim...', at), 'Fim_08-12-26_17-03');
  assert.equal(names.folder('???', at), '08-12-26_17-03');
  assert.equal(names.file('a/b\\c', 'D|E', at), 'a b c_D E_08-12-26_17-03-48.mp4');
  assert.equal(names.file('x'.repeat(200), 'Ana', at).length, 60 + '_Ana_08-12-26_17-03-48.mp4'.length);
});

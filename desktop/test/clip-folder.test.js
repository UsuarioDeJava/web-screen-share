const test = require('node:test');
const assert = require('node:assert/strict');
const clipFolder = require('../../public/js/clip-folder');

const at = new Date(2026, 11, 7, 10, 42);

test('pasta do Salvar todos: com todos no mesmo jogo, o nome dele e a hora', () => {
  assert.equal(clipFolder(['Fortnite', 'fortnite ', 'Fortnite'], at), 'Fortnite_07-12-26_10-42');
  assert.equal(clipFolder(['Counter-Strike 2'], at), 'Counter-Strike 2_07-12-26_10-42');
});

test('pasta do Salvar todos: jogos diferentes ou sem jogo, só a data e a hora', () => {
  assert.equal(clipFolder(['Fortnite', 'Valorant'], at), '07-12-26_10-42');
  assert.equal(clipFolder(['Fortnite', ''], at), '07-12-26_10-42');
  assert.equal(clipFolder([], at), '07-12-26_10-42');
});

test('pasta do Salvar todos: sem caracteres que o Windows não aceita', () => {
  assert.equal(clipFolder(['Jogo: o "retorno"?'], at), 'Jogo o retorno_07-12-26_10-42');
  assert.equal(clipFolder(['Fim...'], at), 'Fim_07-12-26_10-42');
  assert.equal(clipFolder(['???'], at), '07-12-26_10-42');
});

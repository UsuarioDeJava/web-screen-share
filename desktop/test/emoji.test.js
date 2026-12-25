// Os emojis das reações (shared/emoji.js): o servidor, a sala e as Configurações usam a mesma conta.
const test = require('node:test');
const assert = require('node:assert/strict');
const emoji = require('../shared/emoji');

test('emojis: um só, com tom de pele, bandeira ou sequência; texto, não', () => {
  for (const e of ['🔥', '👍🏽', '🇧🇷', '👨‍👩‍👧', '❤️', '1️⃣']) assert.equal(emoji.clean(e), e);
  for (const e of ['a', '', '🔥🔥', 'oi 🔥', '<b>', '12', null, 5]) assert.equal(emoji.clean(e), '');
});
test('emojis: a lista tem o tamanho certo e não repete', () => {
  assert.deepEqual(emoji.list([...emoji.STREAM], 6), [...emoji.STREAM]);
  assert.equal(emoji.list(emoji.STREAM.slice(1), 6), null);
  assert.equal(emoji.list(['🔥', '🔥', '😮', '👏', '❤️', '💀'], 6), null);
  assert.equal(emoji.list(['🔥', 'x', '😮', '👏', '❤️', '💀'], 6), null);
  assert.equal(emoji.list('🔥', 6), null);
});
test('emojis: os que dá para escolher valem todos, sem repetir', () => {
  assert.equal(new Set(emoji.ALL).size, emoji.ALL.length);
  assert.deepEqual(emoji.ALL.filter((e) => emoji.clean(e) !== e), []);
});

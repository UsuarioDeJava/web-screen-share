const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRoomStore } = require('../room-store');

const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wss-room-store-')), 'room-store.json');

test('preferências da sala no app: guarda, apaga, sobrevive a reabrir; as do servidor ficam de fora', () => {
  const file = tempFile();
  const store = createRoomStore({ file });
  assert.equal(store.apply({ set: { 'wss-wallpaper': '{"chosen":"a"}', 'wss-keys': '{}', 'wss-session': 'segredo', 'wss-room': 'sala', 'wss-voice-in': '1', 'outra': 'x' } }), true);
  assert.deepEqual(Object.keys(store.all()).sort(), ['wss-keys', 'wss-wallpaper']);
  assert.equal(store.apply({ set: { 'wss-keys': '{}' } }), false, 'sem mudança');
  store.apply({ remove: ['wss-keys'] });
  store.flush();
  const again = createRoomStore({ file });
  assert.deepEqual(again.all(), { 'wss-wallpaper': '{"chosen":"a"}' });
  assert.ok(!fs.readFileSync(file, 'utf8').includes('segredo'), 'a sessão não vai para o arquivo');
});

test('preferências da sala no app: valor grande demais fica só na página', () => {
  const store = createRoomStore({ file: tempFile() });
  store.apply({ set: { 'wss-themes': 'x'.repeat(2 * 1024 * 1024), 'wss-prefs': '{}' } });
  assert.deepEqual(Object.keys(store.all()), ['wss-prefs']);
});

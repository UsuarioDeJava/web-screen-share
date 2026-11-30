// Publicações individuais (server/obs-publishers.js): a principal (OBS, captura nativa) e a
// da câmera ficam no ar juntas, cada uma com o seu endereço, e voltam com a pessoa.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createObsPublishers } = require('../../server/obs-publishers');

test('câmera: outra publicação, junto com a principal', () => {
  const p = createObsPublishers();
  const ana = { id: 's1', name: 'Ana' };
  const main = p.issue({ user: ana });
  const camera = p.issue({ user: ana, slot: 'camera' });
  assert.notEqual(main.path, camera.path);
  assert.equal(p.issue({ user: ana }).path, main.path, 'pedir de novo devolve a mesma');
  assert.equal(p.issue({ user: ana, slot: 'camera' }).path, camera.path);
  assert.deepEqual(p.info(camera.path), { ownerId: 's1', name: 'Ana', slot: 'camera' });
  assert.equal(p.accepts(camera.path, `Bearer ${camera.token}`), true);
  assert.equal(p.issue({ user: ana, slot: 'outra' }).path, main.path, 'slot desconhecido vira a principal');
  p.close();
});

test('saiu e voltou: as duas continuam dela; uma não pega a outra', () => {
  const p = createObsPublishers();
  const main = p.issue({ user: { id: 's1', name: 'Ana' } });
  const camera = p.issue({ user: { id: 's1', name: 'Ana' }, slot: 'camera' });
  p.detach('s1');
  assert.equal(p.info(main.path).ownerId, null);
  assert.equal(p.info(camera.path).ownerId, null);
  const back = { id: 's2', name: 'Ana' };
  assert.notEqual(p.issue({ user: back, slot: 'camera', previous: main }).path, main.path, 'a câmera não reaproveita a principal');
  const p2 = createObsPublishers();
  const m2 = p2.issue({ user: { id: 'a', name: 'A' } }), c2 = p2.issue({ user: { id: 'a', name: 'A' }, slot: 'camera' });
  p2.detach('a');
  assert.equal(p2.issue({ user: { id: 'b', name: 'A' }, previous: m2 }).path, m2.path);
  assert.equal(p2.issue({ user: { id: 'b', name: 'A' }, slot: 'camera', previous: c2 }).path, c2.path);
  p2.detach('b', true);
  assert.equal(p2.info(m2.path), null, 'revogar tira as duas');
  assert.equal(p2.info(c2.path), null);
  p.close(); p2.close();
});

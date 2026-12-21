const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createProfiles } = require('../../server/profiles');

test('perfis: campos, imagens, apagar a conta; id estranho não vira arquivo', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wss-prof-')), 'profiles');
  const profiles = createProfiles({ dir });
  const id = 'a_0123456789abcdef';
  assert.equal(profiles.get(id), null, 'sem perfil ainda');
  assert.equal(profiles.save(id, { hue: 20, color: '#ff8800', style: null, look: { nick: 'normal', frame: 'ring' } }), true);
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
  assert.equal(profiles.saveImage(id, 'avatar', png, 'image/png'), true);
  assert.equal(profiles.saveImage(id, 'cursor', png, 'text/html'), false, 'tipo fora da lista');
  let p = profiles.get(id);
  assert.deepEqual({ hue: p.hue, color: p.color, style: p.style, images: p.images }, { hue: 20, color: '#ff8800', style: undefined, images: { avatar: 'image/png' } });
  assert.ok(profiles.readImage(id, 'avatar').buf.equals(png));
  profiles.save(id, { color: null });
  assert.equal(profiles.get(id).color, undefined, 'null apaga o campo');
  profiles.removeImage(id, 'avatar');
  assert.equal(profiles.readImage(id, 'avatar'), null);
  assert.equal(profiles.save('../fora', { hue: 1 }), false);
  assert.ok(!fs.existsSync(path.join(dir, '..', 'fora.json')));
  profiles.remove(id);
  assert.equal(profiles.get(id), null);
  assert.deepEqual(fs.readdirSync(dir), []);
});

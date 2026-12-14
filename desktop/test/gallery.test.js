const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createGallery, fromName } = require('../gallery');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-'));

test('galeria: quem e quando pelo nome, o jogo pela pasta do momento', () => {
  const a = fromName('clip', 'Ana clipe 2026-12-07 10.42.15.mp4', 'Fortnite_07-12-26_10-42');
  assert.deepEqual(a.people, ['Ana']);
  assert.equal(a.game, 'Fortnite');
  assert.equal(new Date(a.savedAt).getHours(), 10);
  const b = fromName('print', 'Bia 2026-12-07 10.42.15 (2).png', '07-12-26_10-42');
  assert.deepEqual(b.people, ['Bia']);
  assert.equal(b.game, '');
  assert.equal(fromName('clip', 'qualquer.mp4', '').savedAt, null);
});

test('galeria: o nome novo dos clipes traz o que aparece, quem e quando', () => {
  const a = fromName('clip', 'Google Chrome_Ana_08-12-26_17-03-48.mp4', 'Fortnite_08-12-26_17-03');
  assert.deepEqual(a.people, ['Ana']);
  assert.equal(a.game, 'Google Chrome');
  assert.equal(new Date(a.savedAt).getFullYear(), 2026);
  assert.equal(new Date(a.savedAt).getSeconds(), 48);
  const b = fromName('clip', 'Bia_08-12-26_17-03-48 (2).mp4', 'Fortnite_08-12-26_17-03');
  assert.deepEqual(b.people, ['Bia']);
  assert.equal(b.game, 'Fortnite');
  assert.deepEqual(fromName('clip', 'Tela-1_Cid_08-12-26_17-03-48.mp4', '').people, ['Cid']);
});

test('galeria: lê as pastas e um nível de subpastas, só vídeos e imagens', async () => {
  const clip = tmp(); const print = tmp(); const data = tmp();
  fs.writeFileSync(path.join(clip, 'Ana clipe 2026-12-07 10.42.15.mp4'), 'a');
  fs.mkdirSync(path.join(clip, 'Fortnite_07-12-26_10-42'));
  fs.writeFileSync(path.join(clip, 'Fortnite_07-12-26_10-42', 'Bia clipe 2026-12-07 10.42.20.mp4'), 'bb');
  fs.mkdirSync(path.join(clip, 'a', 'b'), { recursive: true });
  fs.writeFileSync(path.join(clip, 'a', 'b', 'fundo.mp4'), 'x'); // dois níveis: fora
  fs.writeFileSync(path.join(clip, 'notas.txt'), 'nao');
  fs.writeFileSync(path.join(print, 'Ana 2026-12-07 10.43.00.jpg'), 'jpg');
  const g = createGallery({ dirs: () => ({ clip, print }), dataDir: data });
  const items = await g.list();
  assert.deepEqual(items.map((i) => `${i.kind}:${i.folder}/${i.name}`).sort(), [
    'clip:/Ana clipe 2026-12-07 10.42.15.mp4', 'clip:Fortnite_07-12-26_10-42/Bia clipe 2026-12-07 10.42.20.mp4', 'print:/Ana 2026-12-07 10.43.00.jpg']);
  const bia = items.find((i) => i.people[0] === 'Bia');
  assert.equal(bia.game, 'Fortnite');
  const file = await g.file(bia.id);
  assert.equal(file.size, 2);
  assert.equal(file.type, 'video/mp4');
  assert.equal(await g.file('../../etc/passwd'), null);
  assert.equal(await g.file('0'.repeat(24)), null);
});

test('galeria: o que o app salvou guarda jogo, quem aparece, duração e miniatura', async () => {
  const clip = tmp(); const data = tmp();
  const abs = path.join(clip, 'x.mp4');
  fs.writeFileSync(abs, 'abc');
  const g = createGallery({ dirs: () => ({ clip, print: null }), dataDir: data });
  const id = g.record('clip', abs, { game: 'Valorant', people: ['Cid'], seconds: 30 });
  assert.equal(id, g.idOf('clip', abs));
  assert.equal(g.record('clip', path.join(os.tmpdir(), 'fora.mp4'), {}), null);
  assert.equal(await g.setThumb(id, Buffer.from([1, 2, 3])), false); // não é JPEG
  assert.equal(await g.setThumb(id, Buffer.from([0xff, 0xd8, 0xff, 0xd9])), true);
  const [item] = await g.list();
  assert.equal(item.game, 'Valorant');
  assert.deepEqual(item.people, ['Cid']);
  assert.equal(item.seconds, 30);
  assert.equal(item.thumb, true);
  let trashed = null;
  await g.remove(id, async (file) => { trashed = file; fs.unlinkSync(file); });
  assert.equal(trashed, abs);
  assert.deepEqual(await g.list(), []);
});

test('galeria: pedidos juntos usam a mesma leitura, e a miniatura pronta é achada', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createGallery } = require('../gallery');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-'));
  const clips = path.join(root, 'clips');
  const data = path.join(root, 'data');
  fs.mkdirSync(clips); fs.mkdirSync(data);
  for (let i = 0; i < 40; i += 1) fs.writeFileSync(path.join(clips, `Jogo_Ana_01-02-26_10-00-${String(i).padStart(2, '0')}.mp4`), 'x');
  const g = createGallery({ dirs: () => ({ clip: clips, print: null }), dataDir: data });
  const first = await g.list();
  fs.mkdirSync(path.join(data, 'gallery-thumbs'), { recursive: true });
  fs.writeFileSync(path.join(data, 'gallery-thumbs', `${first[0].id}.jpg`), 'jpg');
  const [a, b] = [g.list(), g.list()];
  assert.equal(a, b, 'a mesma leitura');
  const items = await a;
  assert.equal(items.length, 40);
  assert.equal(items.find((i) => i.id === first[0].id).thumb, true);
  assert.equal(items.filter((i) => i.thumb).length, 1);
});

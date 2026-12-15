const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const save = require('../image-save');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 '), Buffer.alloc(8)]);

test('imagens: o tipo vem do conteúdo, não do nome', () => {
  assert.equal(save.kindOf(PNG), 'png');
  assert.equal(save.kindOf(WEBP), 'webp');
  assert.equal(save.kindOf(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(12)])), 'jpg');
  assert.equal(save.kindOf(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(10)])), 'gif');
  assert.equal(save.kindOf(Buffer.from('<html>não é imagem</html>')), null);
  assert.equal(save.kindOf(Buffer.alloc(4)), null);
});

test('imagens: grava com a extensão certa, sem apagar outro arquivo com o mesmo nome', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-img-'));
  const a = save.write(dir, 'Ana_15-12-26_14-02-11', WEBP);
  const b = save.write(dir, 'Ana_15-12-26_14-02-11', WEBP);
  const c = save.write(dir, 'que:nome/estranho?.', PNG);
  assert.deepEqual([a, b, c].map((f) => path.basename(f)), ['Ana_15-12-26_14-02-11.webp', 'Ana_15-12-26_14-02-11 (2).webp', 'que nome estranho.png']);
  assert.throws(() => save.write(dir, 'x', Buffer.from('<script>')), /Arquivo inválido/);
  assert.equal(fs.readdirSync(dir).length, 3);
});

test('imagens: Downloads sempre primeiro; adicionar, não repetir, tirar; subpastas de um nível', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-imgdir-'));
  for (const d of ['Memes', 'fotos', '.oculta']) fs.mkdirSync(path.join(root, d));
  fs.writeFileSync(path.join(root, 'arquivo.txt'), 'x');
  let list = save.addFolder([], root);
  list = save.addFolder(list, `${root}${path.sep}`);
  assert.equal(list.length, 1, 'a mesma pasta não entra duas vezes');
  const all = save.folders({ imageFolders: [...list, { id: 'x', path: 'relativa/não' }] }, '/home/ana/Downloads');
  assert.deepEqual(all.map((f) => [f.id, f.name, Boolean(f.fixed)]), [['downloads', 'Downloads', true], [list[0].id, path.basename(root), false]], 'caminho que não é absoluto fica de fora');
  assert.deepEqual(save.subfolders(root), ['fotos', 'Memes'], 'só pastas, sem as ocultas, em ordem');
  assert.deepEqual(save.subfolders(path.join(root, 'não existe')), []);
  assert.deepEqual(save.removeFolder(list, list[0].id), []);
});

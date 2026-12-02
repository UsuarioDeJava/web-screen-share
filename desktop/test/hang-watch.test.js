const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { watchMainThread } = require('../hang-watch');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const block = (ms) => { const end = Date.now() + ms; while (Date.now() < end) {} };

test('processo travado: anota no disco enquanto dura e avisa quanto tempo ficou parado', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wss-hang-')), 'main-hang.json');
  const seen = [];
  const watch = watchMainThread({ file, limit: 800, recovered: (s) => seen.push(s) });
  await wait(600);
  let during = null;
  const end = Date.now() + 2200;
  while (Date.now() < end) { if (!during && fs.existsSync(file)) during = JSON.parse(fs.readFileSync(file, 'utf8')); block(50); }
  assert.ok(during && Number.isFinite(during.since), 'a anotação aparece enquanto o processo está travado');
  for (let i = 0; i < 20 && !seen.length; i++) await wait(100);
  assert.equal(seen.length, 1);
  assert.ok(seen[0] >= 2 && seen[0] <= 4, `segundos parado: ${seen[0]}`);
  assert.equal(fs.existsSync(file), false, 'voltou a responder: a anotação sai');
  watch.stop();
});

test('anotação da sessão anterior: avisa na abertura e apaga', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wss-hang-')), 'main-hang.json');
  fs.writeFileSync(file, JSON.stringify({ since: 1700000000000 }));
  let since = null;
  const watch = watchMainThread({ file, previous: (s) => { since = s; } });
  assert.equal(since, 1700000000000);
  assert.equal(fs.existsSync(file), false);
  watch.stop();
});

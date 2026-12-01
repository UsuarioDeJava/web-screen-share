// Monitor virtual: as escolhas que o app aceita, a mesma lista do arquivo do driver (o
// worker nativo) e o caminho todo com o monitor de mentira dos testes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createVirtualDisplay, RESOLUTIONS, RATES, DEFAULT_MODE, cleanMode } = require('../virtual-display');

test('só resoluções e taxas da lista', () => {
  assert.deepEqual(cleanMode({ width: 2560, height: 1440, refresh: 144 }), { width: 2560, height: 1440, refresh: 144 });
  assert.deepEqual(cleanMode({ width: '1920', height: '1080', refresh: '60' }), { width: 1920, height: 1080, refresh: 60 });
  for (const bad of [{ width: 1921, height: 1080, refresh: 60 }, { width: 1920, height: 1080, refresh: 59 }, null, {}, { width: 1920, height: 1080 }])
    assert.equal(cleanMode(bad), null, JSON.stringify(bad));
  assert.ok(cleanMode(DEFAULT_MODE));
});

test('a lista do app é a mesma que vai pro driver (native/virtual-display.cs)', () => {
  const cs = fs.readFileSync(path.join(__dirname, '../native/virtual-display.cs'), 'utf8');
  const res = /Resolutions = \{([\s\S]*?)\};/.exec(cs)[1];
  const pairs = [...res.matchAll(/\{\s*(\d+),\s*(\d+)\s*\}/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(pairs, RESOLUTIONS);
  const rates = /Rates = \{([^}]*)\}/.exec(cs)[1].split(',').map((v) => Number(v.trim()));
  assert.deepEqual(rates, RATES);
});

test('monitor de mentira: instala uma vez, liga e desliga', async () => {
  const vd = createVirtualDisplay({ fake: true, fakeBounds: () => ({ x: 1920, y: 0 }) });
  assert.equal(vd.available(), true);
  assert.equal((await vd.status()).installed, false);
  const said = [];
  const on = await vd.on({ width: 1920, height: 1080, refresh: 120 }, (t) => said.push(t));
  assert.match(said[0], /Instalando o monitor virtual/);
  assert.deepEqual([on.left, on.width, on.height, on.refresh], [1920, 1920, 1080, 120]);
  const again = await vd.on({ width: 1280, height: 720, refresh: 60 }, (t) => said.push(t));
  assert.equal(said.length, 1, 'não instala de novo');
  assert.equal(again.width, 1280);
  assert.equal((await vd.off()).attached, false);
  // Escolha fora da lista: o padrão.
  const fallback = await vd.on({ width: 1, height: 1, refresh: 1 });
  assert.deepEqual([fallback.width, fallback.height, fallback.refresh], [DEFAULT_MODE.width, DEFAULT_MODE.height, DEFAULT_MODE.refresh]);
});

test('sem o driver no app (ou fora do Windows): indisponível', () => {
  assert.equal(createVirtualDisplay({ platform: 'linux', fake: false }).available(), false);
  assert.equal(createVirtualDisplay({ platform: 'win32', fake: false, executable: '/nada.exe', driverDir: '/nada' }).available(), false);
});

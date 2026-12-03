// O monitor guardado (o das marcações do OBS): o id do monitor muda entre aberturas no
// Windows, então ele é achado de novo pelo nome e pelo lugar. E a janela da captura nativa.
const test = require('node:test');
const assert = require('node:assert/strict');
const { displayMemory, findSavedDisplay } = require('../capture-display');
const { hwndOf, windowRect } = require('../window-rect');

const d = (id, label, x, y, width = 1920, height = 1080) => ({ id, label, bounds: { x, y, width, height }, scaleFactor: 1 });

test('monitor guardado: pelo id; com o id novo, pelo nome; dois iguais, pelo lugar', () => {
  const left = d(2528732444, 'DELL U2720Q', 0, 0), right = d(2779098405, 'LG ULTRAGEAR', 1920, 0, 2560, 1440);
  const saved = displayMemory(right);
  assert.deepEqual(saved, { id: '2779098405', label: 'LG ULTRAGEAR', bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, scaleFactor: 1 });
  assert.equal(findSavedDisplay(saved, [left, right]), right);
  const renumbered = [d(11, 'DELL U2720Q', 0, 0), d(12, 'LG ULTRAGEAR', 1920, 0, 2560, 1440)];
  assert.equal(findSavedDisplay(saved, renumbered), renumbered[1], 'o Windows renumerou as telas: o mesmo monitor pelo nome');
  const moved = [d(21, 'LG ULTRAGEAR', -2560, 0, 3840, 2160), d(22, 'DELL U2720Q', 0, 0)];
  assert.equal(findSavedDisplay(saved, moved), moved[0], 'mudou de lugar e de resolução: o nome basta');
  const twins = [d(31, 'Generic PnP Monitor', 0, 0), d(32, 'Generic PnP Monitor', 1920, 0)];
  assert.equal(findSavedDisplay(displayMemory(d(9, 'Generic PnP Monitor', 1920, 0)), twins), twins[1], 'dois iguais: o do mesmo lugar');
  assert.equal(findSavedDisplay(displayMemory(d(9, '', 1920, 0)), [d(41, '', 0, 0), d(42, '', 1920, 0)]).id, 42, 'sem nome: pelo lugar');
  assert.equal(findSavedDisplay(saved, [left]), null, 'desligado: nenhum (não troca por outro)');
});

test('monitor guardado: o id de antes (texto) ainda vale; desligado e vazio não acham nada', () => {
  const displays = [d(5, 'A', 0, 0), d(6, 'B', 1920, 0)];
  assert.equal(findSavedDisplay('6', displays), displays[1]);
  assert.equal(findSavedDisplay('7', displays), null);
  assert.equal(findSavedDisplay('off', displays), null);
  assert.equal(findSavedDisplay(null, displays), null);
});

test('janela da captura nativa: o hwnd do seletor; fora do Windows, sem retângulo', () => {
  assert.equal(hwndOf('window:132456:0'), '132456');
  assert.equal(hwndOf('screen:1:0'), null);
  assert.equal(windowRect('132456', 'linux'), null);
});

test('janela de mentira (testes): o lugar, minimizada, na frente e fechada', (t) => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const file = path.join(os.tmpdir(), `wss-rect-${process.pid}.json`);
  const before = process.env.WSS_FAKE_WINDOW_RECT_FILE;
  process.env.WSS_FAKE_WINDOW_RECT_FILE = file;
  t.after(() => { if (before === undefined) delete process.env.WSS_FAKE_WINDOW_RECT_FILE; else process.env.WSS_FAKE_WINDOW_RECT_FILE = before; fs.rmSync(file, { force: true }); });
  const { windowState: state } = require('../window-rect');
  fs.writeFileSync(file, JSON.stringify({ x: 10, y: 20, width: 300, height: 200 }));
  assert.deepEqual(windowRect('1', 'frame'), { x: 10, y: 20, width: 300, height: 200 });
  assert.deepEqual(state('1'), { exists: true, minimized: false, foreground: true });
  fs.writeFileSync(file, JSON.stringify({ x: 10, y: 20, width: 300, height: 200, minimized: true, foreground: false }));
  assert.equal(windowRect('1'), null);
  assert.deepEqual(state('1'), { exists: true, minimized: true, foreground: false });
  fs.writeFileSync(file, JSON.stringify({ closed: true }));
  assert.equal(state('1').exists, false);
});

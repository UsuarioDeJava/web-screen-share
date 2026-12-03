// Passar de monitor por coordenada: para qual monitor (e ponto) o mouse vai quando encosta
// num lado da tela em que está (desktop/shared/display-cross.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { crossTarget, INSET } = require('../shared/display-cross');

const screenOf = (id, x, y, width, height) => ({ id, bounds: { x, y, width, height } });

test('lado a lado: passa para o vizinho na mesma altura, um pouco para dentro', () => {
  const left = screenOf(1, 0, 0, 1920, 1080), right = screenOf(2, 1920, 0, 2560, 1440);
  const displays = [left, right];
  assert.deepEqual(crossTarget(displays, { x: 1919, y: 500 }, 'right'), { display: right, point: { x: 1920 + INSET, y: 500 } });
  assert.deepEqual(crossTarget(displays, { x: 1920, y: 1200 }, 'left'), null, 'abaixo do monitor da esquerda: não tem vizinho');
  assert.deepEqual(crossTarget(displays, { x: 1920, y: 700 }, 'left'), { display: left, point: { x: 1919 - INSET, y: 700 } });
  assert.equal(crossTarget(displays, { x: 0, y: 500 }, 'left'), null, 'sem monitor à esquerda');
  assert.equal(crossTarget(displays, { x: 900, y: 0 }, 'up'), null);
  assert.equal(crossTarget(displays, { x: 900, y: 1079 }, 'down'), null);
});

test('um em cima do outro, com deslocamento e escala de tela diferente', () => {
  const bottom = screenOf(1, 0, 0, 1920, 1080), top = screenOf(2, 300, -864, 1536, 864);
  const displays = [bottom, top];
  assert.deepEqual(crossTarget(displays, { x: 1000, y: 0 }, 'up'), { display: top, point: { x: 1000, y: -1 - INSET } });
  assert.equal(crossTarget(displays, { x: 100, y: 0 }, 'up'), null, 'fora da largura do monitor de cima');
  assert.deepEqual(crossTarget(displays, { x: 400, y: -1 }, 'down'), { display: bottom, point: { x: 400, y: INSET } });
});

test('monitor à esquerda com coordenadas negativas e entrada inválida', () => {
  const main = screenOf(1, 0, 0, 1920, 1080), side = screenOf(2, -1280, 100, 1280, 1024);
  const displays = [main, side];
  assert.deepEqual(crossTarget(displays, { x: 0, y: 600 }, 'left'), { display: side, point: { x: -1 - INSET, y: 600 } });
  assert.equal(crossTarget(displays, { x: 0, y: 50 }, 'left'), null, 'acima do monitor do lado');
  assert.equal(crossTarget(displays, { x: 5000, y: 5000 }, 'right'), null, 'o mouse fora de todos');
  assert.equal(crossTarget(displays, { x: 10, y: 10 }, 'diagonal'), null);
  assert.equal(crossTarget(displays, { x: NaN, y: 10 }, 'left'), null);
  assert.equal(crossTarget(null, { x: 10, y: 10 }, 'left'), null);
});

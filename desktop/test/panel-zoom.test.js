// O tamanho das Configurações e dos outros popups: cresce com a tela, cabe na janela.
const { test } = require('node:test');
const assert = require('node:assert');
const { panelZoom, stepZoom, validChoice } = require('../panel-zoom');

const at = (width, height, extra = {}) => panelZoom({ window: [width, height - 72], display: { width, height }, ...extra });

test('popups: no automático crescem com a tela', () => {
  assert.equal(at(1366, 768), 1);
  assert.equal(at(1920, 1080), 1);
  assert.equal(at(2560, 1440), 1.33);
  assert.equal(at(3840, 2160), 2);
  assert.equal(at(5120, 2880), 2); // o limite do automático
  assert.equal(at(3440, 1440), 1.33); // ultrawide: vale a altura
});
test('popups: no automático cabem na janela e não ficam menores que a sala', () => {
  const big = { width: 2560, height: 1440 };
  assert.equal(panelZoom({ window: [1280, 800], display: big }), 1.14);
  assert.equal(panelZoom({ window: [900, 600], display: big }), 1);
  assert.equal(panelZoom({ window: [1920, 1008], display: { width: 1920, height: 1080 }, room: 1.25 }), 1.25);
  assert.equal(panelZoom({ window: [1366, 696], display: { width: 1366, height: 768 }, room: 1.5 }), 1);
});
test('popups: o tamanho escolhido vale como está, e Ctrl + / Ctrl - andam na lista', () => {
  assert.equal(at(2560, 1440, { choice: 1.5 }), 1.5);
  assert.equal(at(1366, 768, { choice: 0.8 }), 0.8);
  assert.equal(at(1920, 1080, { choice: 'enorme' }), 1);
  assert.deepEqual([validChoice('auto'), validChoice(1.1), validChoice(9), validChoice('1'), validChoice(NaN)], [true, true, false, false, false]);
  assert.deepEqual([stepZoom(1.33, 1), stepZoom(1.33, -1), stepZoom(2, 1), stepZoom(0.8, -1), stepZoom(1, 1)], [1.5, 1.25, 2, 0.8, 1.1]);
});

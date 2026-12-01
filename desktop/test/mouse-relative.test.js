// Mouse "Jogo" (relativo) e as teclas novas: protocolo, servidor, xdotool e scan codes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const wire = require('../shared/control-wire');
const model = require('../shared/gamepad');
const { createControl } = require('../../server/control');
const { createXdotoolInput } = require('../xdotool-input');
const { codeForScan } = require('../input');

const MOUSE = { keyboard: false, mouse: true, gamepad: false };

test('mrel: só com o mouse liberado e totais inteiros dentro do limite', () => {
  assert.equal(model.kindDevice('mrel'), 'mouse');
  assert.deepEqual(wire.cleanInput({ kind: 'mrel', rx: 12, ry: -40 }, MOUSE), { kind: 'mrel', rx: 12, ry: -40 });
  assert.equal(wire.cleanInput({ kind: 'mrel', rx: 12, ry: -40 }, { keyboard: true, mouse: false, gamepad: false }), null);
  for (const bad of [{ rx: 1.5, ry: 0 }, { rx: NaN, ry: 0 }, { rx: 1e13, ry: 0 }, { rx: '3', ry: 0 }, { rx: 1 }])
    assert.equal(wire.cleanInput({ kind: 'mrel', ...bad }, MOUSE), null, JSON.stringify(bad));
});

test('mrel no canal rápido: binário de ida e volta, e "move" continua igual', () => {
  const p = { v: 1, session: 's', epoch: 2, seq: 9, lane: 'move', input: { kind: 'mrel', rx: -123456, ry: 789 } };
  const data = wire.encodeFast(p);
  assert.equal(data.byteLength, 36);
  assert.equal(new DataView(data).getUint32(0), 0x57530103);
  assert.deepEqual(wire.decodeFast(data, MOUSE, 's'), p);
  assert.equal(wire.decodeFast(data, { mouse: false }, 's'), null);
  const move = { v: 1, session: 's', epoch: 2, seq: 10, lane: 'move', input: { kind: 'move', x: 0.25, y: 0.5 } };
  assert.deepEqual(wire.decodeFast(wire.encodeFast(move), MOUSE, 's'), move);
  assert.equal(wire.encodeFast({ ...p, input: { kind: 'mrel', rx: 0.5, ry: 0 } }), null);
});

test('receptor: mrel chega pelos dois canais, o atrasado não volta', () => {
  const got = [];
  const r = wire.createReceiver({ session: 's', devices: MOUSE, deliver: (i) => got.push(i), now: () => 0 });
  const held = { keys: [], buttons: [] };
  assert.ok(r.accept({ v: 1, session: 's', epoch: 1, seq: 1, lane: 'event', input: { kind: 'mrel', rx: 5, ry: 5 }, held }));
  assert.ok(r.accept({ v: 1, session: 's', epoch: 1, seq: 3, lane: 'move', input: { kind: 'mrel', rx: 30, ry: 10 } }));
  assert.equal(r.accept({ v: 1, session: 's', epoch: 1, seq: 2, lane: 'move', input: { kind: 'mrel', rx: 20, ry: 8 } }), false);
  assert.deepEqual(got, [{ kind: 'mrel', rx: 5, ry: 5 }, { kind: 'mrel', rx: 30, ry: 10 }]);
});

test('servidor: repassa o que o app de quem transmite sabe fazer, e aceita mrel no formato antigo', () => {
  const sent = [], users = new Map();
  const service = createControl({ io: { to: (id) => ({ emit: (event, value) => sent.push({ id, event, value }) }) }, users,
    ownsStream: (u, id) => id === u.id, allow: () => true, logEvent: () => {}, schedule: false });
  const add = (id) => {
    users.set(id, { id, name: id }); const handlers = {};
    service.attach({ id, on: (event, handler) => { handlers[event] = handler; } });
    return (event, value) => { let reply; handlers[event](value, (v) => { reply = v; }); return reply; };
  };
  const owner = add('host'), a = add('a');
  assert.equal(owner('control:grant', { to: 'a', stream: 'host', devices: { mouse: true }, features: ['mrel', 'outra', 7] }).ok, true);
  const granted = sent.find((m) => m.event === 'control:granted');
  assert.deepEqual(granted.value.features, ['mrel']);
  const count = sent.length;
  a('control:input', { stream: 'host', kind: 'mrel', rx: 10, ry: -2 });
  a('control:input', { stream: 'host', kind: 'mrel', rx: 1.5, ry: 0 });
  assert.equal(sent.length, count + 1);
  assert.equal(sent.at(-1).value.rx, 10);
  assert.equal(sent.at(-1).value.ry, -2);
  // App antigo: sem lista, sem modo Jogo.
  const b = add('b');
  assert.equal(owner('control:grant', { to: 'b', stream: 'host', devices: { keyboard: true } }).ok, true);
  assert.deepEqual(sent.filter((m) => m.event === 'control:granted').at(-1).value.features, []);
  void b;
});

test('xdotool: movimento relativo soma o que ainda não foi enviado', () => {
  const lines = [];
  const proc = new EventEmitter();
  proc.stdin = Object.assign(new EventEmitter(), { writable: true, write: (l) => { lines.push(l); return true; }, end() {}, destroy() {} });
  proc.kill = () => {};
  proc.stdout = Object.assign(new EventEmitter(), { setEncoding() {} });
  const x = createXdotoolInput({ keyNames: {}, spawn: () => proc, check: () => ({ status: 0 }), now: () => 0,
    schedule: () => null, cancel: () => {} });
  assert.equal(x.moveRelative(3, 4), true); // vai na hora
  x.moveRelative(5, -1); x.moveRelative(2, 2); // esperam a confirmação: viram um só
  assert.equal(x.moveRelative(1.5, 0), false);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^mousemove_relative -- 3 4 /);
  proc.stdout.emit('data', 'X=1\nY=1\nSCREEN=0\nWINDOW=1\n');
  assert.match(lines[1], /^mousemove_relative -- 7 1 /);
  x.close();
});

test('teclas: F13–F24 e as de mídia no Windows', () => {
  assert.equal(codeForScan(0x64, false), 'F13');
  assert.equal(codeForScan(0x76, false), 'F24');
  assert.equal(codeForScan(0x22, true), 'MediaPlayPause');
  assert.equal(codeForScan(0x20, true), 'AudioVolumeMute');
  assert.equal(codeForScan(0x20, false), 'KeyD');
});

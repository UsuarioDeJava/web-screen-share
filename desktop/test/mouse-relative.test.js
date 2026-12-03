// Mouse por movimento (relativo) e as teclas novas: protocolo, servidor, xdotool e scan codes.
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

test('posição do mouse de lá: formato, sessão e limites', () => {
  const base = { v: 1, session: 's', seq: 1, w: 1920, h: 1080 };
  assert.deepEqual(wire.cleanCursor({ ...base, x: 0.5, y: 0.25, rx: 10, ry: -3, extra: 1 }, 's'),
    { v: 1, session: 's', seq: 1, w: 1920, h: 1080, x: 0.5, y: 0.25, rx: 10, ry: -3 });
  assert.deepEqual(wire.cleanCursor({ ...base, x: 0.1, y: 0.2 }, 's'), { v: 1, session: 's', seq: 1, w: 1920, h: 1080, x: 0.1, y: 0.2 });
  assert.deepEqual(wire.cleanCursor({ ...base, out: true, x: 3 }, 's'), { v: 1, session: 's', seq: 1, w: 1920, h: 1080, out: true });
  for (const bad of [{ session: 'outra' }, { v: 2 }, { seq: 0 }, { seq: 1.5 }, { w: 0 }, { h: Infinity }, { x: 1.2 },
    { x: undefined }, { rx: 1 }, { rx: 1.5, ry: 2 }, { rx: 2e12, ry: 0 }])
    assert.equal(wire.cleanCursor({ ...base, x: 0.5, y: 0.5, ...bad }, 's'), null, JSON.stringify(bad));
});

test('servidor: a posição do mouse de lá só vai para quem tem o mouse e o recurso; modo relativo', () => {
  const sent = [], users = new Map();
  const service = createControl({ io: { to: (id) => ({ emit: (event, value) => sent.push({ id, event, value }) }) }, users,
    ownsStream: (u, id) => id === u.id, allow: () => true, logEvent: () => {}, schedule: false });
  const add = (id) => {
    users.set(id, { id, name: id }); const handlers = {};
    service.attach({ id, on: (event, handler) => { handlers[event] = handler; } });
    return (event, value) => { let reply; handlers[event](value, (v) => { reply = v; }); return reply; };
  };
  const owner = add('host'), a = add('a'), b = add('b');
  const grant = owner('control:grant', { to: 'a', stream: 'host', devices: { mouse: true }, protocol: 1, features: ['mrel', 'cursor'] });
  assert.equal(grant.ok, true);
  assert.deepEqual(sent.find((m) => m.event === 'control:granted').value.features, ['mrel', 'cursor']);
  const packet = { v: 1, session: grant.session, seq: 1, w: 100, h: 50, x: 0.5, y: 0.5, rx: 4, ry: 2 };
  sent.length = 0;
  owner('control:pointer', { to: 'a', stream: 'host', packet });
  assert.deepEqual(sent, [{ id: 'a', event: 'control:pointer', value: { from: 'host', stream: 'host', packet } }]);
  owner('control:pointer', { to: 'a', stream: 'host', packet: { ...packet, session: 'outra' } });
  owner('control:pointer', { to: 'a', stream: 'outra', packet });
  owner('control:pointer', { to: 'a', stream: 'host', packet: { ...packet, x: 9 } });
  b('control:pointer', { to: 'a', stream: 'host', packet });
  assert.equal(sent.length, 1);
  // App de lá sem o recurso (ou só teclado): nada.
  const old = owner('control:grant', { to: 'b', stream: 'host', devices: { keyboard: true }, protocol: 1, features: ['mrel', 'cursor'] });
  owner('control:pointer', { to: 'b', stream: 'host', packet: { ...packet, session: old.session } });
  assert.equal(sent.filter((m) => m.event === 'control:pointer').length, 1);
  // O modo: relative só junto com on.
  a('control:mode', { stream: 'host', on: true, relative: true });
  assert.deepEqual(sent.at(-1), { id: 'host', event: 'control:mode', value: { from: 'a', stream: 'host', on: true, relative: true } });
  a('control:mode', { stream: 'host', on: false, relative: true });
  assert.deepEqual(sent.at(-1).value, { from: 'a', stream: 'host', on: false, relative: false });
});

test('passar de monitor por coordenada: o pedido, o receptor e o aviso de mouse preso por um jogo', () => {
  assert.deepEqual(wire.cleanInput({ kind: 'cross', dir: 'right', x: 1 }, MOUSE), { kind: 'cross', dir: 'right' });
  for (const dir of ['diagonal', '', undefined, 1]) assert.equal(wire.cleanInput({ kind: 'cross', dir }, MOUSE), null);
  assert.equal(wire.cleanInput({ kind: 'cross', dir: 'left' }, { keyboard: true, mouse: false, gamepad: false }), null);
  assert.equal(model.kindDevice('cross'), 'mouse');
  // O receptor entrega o pedido pelo canal confiável (nunca pelo rápido).
  const got = [];
  const r = wire.createReceiver({ session: 's', devices: MOUSE, deliver: (v) => got.push(v), now: () => 0 });
  const held = { keys: [], buttons: [], pad: null };
  assert.ok(r.accept({ v: 1, session: 's', epoch: 1, seq: 1, lane: 'event', input: { kind: 'cross', dir: 'up' }, held }));
  assert.equal(r.accept({ v: 1, session: 's', epoch: 1, seq: 2, lane: 'move', input: { kind: 'cross', dir: 'up' } }), false);
  assert.deepEqual(got, [{ kind: 'cross', dir: 'up' }]);
  // Depois de passar, a posição nova volta com cross.
  assert.deepEqual(wire.cleanCursor({ v: 1, session: 's', seq: 1, w: 10, h: 10, x: 0.1, y: 0.2, cross: true }, 's'),
    { v: 1, session: 's', seq: 1, w: 10, h: 10, x: 0.1, y: 0.2, cross: true });
  assert.equal(wire.cleanCursor({ v: 1, session: 's', seq: 1, w: 10, h: 10, out: true, cross: true }, 's').cross, undefined);
  // Servidor: o recurso passa e o aviso de mouse preso vai só para quem tem o mouse.
  const sent = [], users = new Map();
  const service = createControl({ io: { to: (id) => ({ emit: (event, value) => sent.push({ id, event, value }) }) }, users,
    ownsStream: (u, id) => id === u.id, allow: () => true, logEvent: () => {}, schedule: false });
  const add = (id) => {
    users.set(id, { id, name: id }); const handlers = {};
    service.attach({ id, on: (event, handler) => { handlers[event] = handler; } });
    return (event, value) => { let reply; handlers[event](value, (v) => { reply = v; }); return reply; };
  };
  const owner = add('host'); add('a'); add('b');
  owner('control:grant', { to: 'a', stream: 'host', devices: { mouse: true }, protocol: 1, features: ['mrel', 'cursor', 'cross'] });
  owner('control:grant', { to: 'b', stream: 'host', devices: { gamepad: true }, protocol: 1 });
  assert.deepEqual(sent.find((m) => m.event === 'control:granted' && m.id === 'a').value.features, ['mrel', 'cursor', 'cross']);
  sent.length = 0;
  owner('control:captured', { captured: true });
  owner('control:captured', { captured: 'sim' });
  assert.deepEqual(sent, [
    { id: 'a', event: 'control:captured', value: { stream: 'host', captured: true } },
    { id: 'a', event: 'control:captured', value: { stream: 'host', captured: false } },
  ]);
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

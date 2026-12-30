// O monitoramento ligado pela administração (server/monitor.js) e o resumo dele (monitor-summary.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMonitor, cleanText, readNetwork } = require('../monitor');
const { summarize } = require('../monitor-summary');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, ms = 3000) { for (let t = 0; t < ms; t += 10) { const v = await check(); if (v) return v; await sleep(10); } return assert.fail('demorou'); }

// Uma sala de mentira: as pessoas, os sockets e o que cada um recebeu.
function room(options = {}) {
  const directory = options.directory || fs.mkdtempSync(path.join(os.tmpdir(), 'wss-mon-'));
  const users = new Map(), sockets = new Map();
  const world = { lost: 0, streams: [], at: 0 };
  const sampler = () => ({ close() {}, async sample() {
    const lost = world.lost; world.lost = 0;
    const streams = new Map(world.streams.map((s) => [s.stream, { session: 'a', in: { kb: 1200, pk: 1000, lost, jit: 1, err: lost ? 1 : 0, rtcp: 2 }, out: { readers: 1, kb: 1200, pk: 1000, lost: 0, worst: 0, drop: 0 } }]));
    return { at: Date.now(), streams, sys: { cpu: 10, loop: 12, rcvbuf: 0, drops: 0 } };
  } });
  const monitor = createMonitor({ directory, users, io: { sockets: { sockets } }, allow: () => true, version: '5.7.0', every: 10, sampler, streams: () => world.streams, summary: async () => ({ version: '5.7.0' }), ...options });
  function join(id, user = {}) {
    const socket = new EventEmitter();
    const client = { got: [], emit: (event, data) => { client.got.push([event, data]); return true; }, id, data: {}, on: (event, fn) => socket.on(event, fn),
      send: (event, data) => new Promise((resolve) => { socket.emit(event, data, resolve); }), last: (event) => client.got.filter(([e]) => e === event).at(-1)?.[1] };
    sockets.set(id, client); users.set(id, { id, name: id, room: 'sala', clientId: `c-${id}`, ...user });
    monitor.attach(client); monitor.joined(client);
    return client;
  }
  function leave(id) { sockets.delete(id); users.delete(id); monitor.left(id); }
  const read = (id) => JSON.parse(fs.readFileSync(monitor.file(id).path, 'utf8'));
  return { directory, users, sockets, world, monitor, join, leave, read };
}
const batch = (key, seq, extra = {}) => ({ key, page: 'p', seq, offset: 0, ...extra });

test('liga com a permissão, junta servidor, pessoa e quem assiste, e salva um arquivo com o resumo', async () => {
  const r = room();
  const ana = r.join('ana'), bruno = r.join('bruno'), caio = r.join('caio');
  bruno.data.diagnosticsEnabled = true; // o Caio não compartilha dados: fica de fora
  r.world.streams = [{ stream: 'pub_1', ownerId: 'ana', source: 'game' }];
  const { id } = r.monitor.start('Dono', { id: 'ana', minutes: 30 });
  const ask = ana.last('monitor:ask');
  assert.deepEqual([ask.kind, ask.seconds, ask.by, ask.again], ['monitor', 1800, 'Dono', undefined]);
  assert.equal(r.monitor.state().runs[0].status, 'waiting');
  assert.deepEqual(await bruno.send('monitor:data', batch(ask.key, 0)), { stop: true }, 'antes da permissão, nada entra');
  ana.send('monitor:answer', { key: ask.key, yes: true, app: '5.7.0', deep: true });
  await until(() => r.monitor.state().runs[0].live?.points.length > 3);
  const watch = await until(() => bruno.last('monitor:watch'));
  await until(() => bruno.last('monitor:watch').streams.length === 2);
  assert.deepEqual(bruno.last('monitor:watch').streams, ['ana', 'obs:pub_1']);
  assert.equal(caio.last('monitor:watch'), undefined);
  r.world.lost = 30;
  // O relógio da Ana está 5 s adiantado: o servidor acerta.
  const local = Date.now() + 5000;
  const data = batch(ask.key, 0, { offset: -5000, series: { 'relay.stream': { f: ['ilost', 'keys'], r: [[local, 0, 1], [local + 1000, 'x', 2]] }, '../x': { f: ['a'], r: [[local, 1]] }, bad: { f: ['a b'], r: [[local, 1]] } },
    events: [[local, 'log-warn', 'caiu em 192.168.0.10 e https://casa.example/x?token=1'], [local, 'NÃO', 'x']], info: { app: { pc: { ip: '10.0.0.7', cpu: 'Ryzen' } } } });
  assert.deepEqual(await ana.send('monitor:data', data), { ok: true });
  assert.deepEqual(await ana.send('monitor:data', data), { ok: true }, 'o mesmo lote de novo é aceito');
  assert.deepEqual(await bruno.send('monitor:data', batch(watch.key, 0, { series: { 'watch.1': { f: ['fps'], r: [[Date.now(), 60]] } } })), { ok: true });
  assert.deepEqual(await caio.send('monitor:data', batch(ask.key, 0, { series: { 'watch.1': { f: ['fps'], r: [[Date.now(), 60]] } } })), { stop: true });
  assert.deepEqual(r.monitor.mark(id), { ok: true });
  await until(() => r.monitor.state().runs[0].live.lost === 30);
  await sleep(60);
  const stopped = await r.monitor.stop(id);
  assert.equal(stopped.id, id);
  assert.equal(ana.last('monitor:stop').key, ask.key);
  assert.ok(bruno.last('monitor:stop'));
  assert.equal(r.monitor.state().runs.length, 0);

  const doc = r.read(id);
  assert.equal(doc.schema, 'wss-monitor/1');
  assert.deepEqual(doc.people, { target: 'ana', viewer1: 'bruno' });
  assert.equal(doc.series['target.relay.stream'].r.length, 2, 'o lote repetido não entrou duas vezes');
  assert.ok(doc.series['target.relay.stream'].r.every(([t]) => t >= 0 && t < 5000), 'na hora do servidor, a partir do começo');
  assert.equal(doc.series['target.relay.stream'].r[1][1], null);
  assert.ok(!Object.keys(doc.series).some((k) => /bad|\.\./.test(k)));
  assert.ok(doc.series['viewer1.watch.1'] && doc.series['server.in1'] && doc.series['server.out1'] && doc.series['server.sys']);
  const text = JSON.stringify(doc);
  assert.ok(!/192\.168|10\.0\.0\.7|token=|casa\.example/.test(text), 'sem endereços');
  assert.equal(doc.info.target.app.pc.cpu, 'Ryzen');
  assert.equal(doc.info.server.version, '5.7.0');
  assert.equal(doc.summary.lost, 30);
  assert.equal(doc.summary.bursts.length, 1);
  assert.equal(doc.summary.marks.length, 1);
  const [record] = r.monitor.state().records;
  assert.deepEqual([record.name, record.by, record.kind, record.summary.bursts, record.summary.lost], ['ana', 'Dono', 'monitor', 1, 30]);
  assert.match(r.monitor.file(id).name, /^wss-monitoramento-ana-[\d-]{16}\.json$/);
  assert.deepEqual(await r.monitor.remove(id), { ok: true });
  assert.equal(r.monitor.file(id), null);
  assert.deepEqual(fs.readdirSync(path.join(r.directory, 'monitor')), ['index.json']);
  await r.monitor.close();
});

test('o que se perdeu no caminho e voltou no reenvio aparece separado', async () => {
  const r = room();
  const ana = r.join('ana');
  r.world.streams = [{ stream: 'pub_1', ownerId: 'ana', source: 'game' }];
  const { id } = r.monitor.start('Dono', { id: 'ana', minutes: 30 });
  const { key } = ana.last('monitor:ask');
  ana.send('monitor:answer', { key, yes: true, app: '5.7.1', deep: true });
  await until(() => r.monitor.state().runs[0].live?.points.length > 3);
  r.world.lost = 4;
  await until(() => r.monitor.state().runs[0].live.lost === 4);
  const at = Date.now(), again = (seq, rows) => ana.send('monitor:data', batch(key, seq, { series: { 'relay.stream': { f: ['nack', 'resent'], r: rows } } }));
  await again(0, [[at, 20, 10], [at + 1000, 0, 0]]);
  let live = r.monitor.state().runs[0].live;
  assert.deepEqual([live.lost, live.back, live.bursts], [4, 6, 1], 'os 4 perdidos também foram reenviados, tarde');
  assert.equal(live.points.reduce((n, p) => n + p[3], 0) >= 6, true);
  // Segundos vizinhos são a mesma rajada, em qualquer ordem de chegada; um distante é outra.
  await again(1, [[at + 9000, 3, 3], [at + 2000, 3, 3], [at + 7000, 3, 3], [at + 4000, 3, 3], [at + 8000, 3, 3]]);
  live = r.monitor.state().runs[0].live;
  assert.deepEqual([live.back, live.bursts], [21, 2]);
  await r.monitor.stop(id);
  assert.equal(r.read(id).summary.back, 21);
});

test('recusar, não responder e parar do lado da pessoa', async () => {
  const r = room({ waitAnswer: 60 });
  const ana = r.join('ana');
  assert.ok(r.monitor.start(null, { id: 'ana', minutes: 7 }).error);
  assert.ok(r.monitor.start(null, { id: 'ninguem', minutes: 10 }).error);
  r.monitor.start(null, { id: 'ana', minutes: 10 });
  assert.ok(r.monitor.start(null, { id: 'ana', minutes: 10 }).error, 'um pedido por vez para a mesma pessoa');
  ana.send('monitor:answer', { key: ana.last('monitor:ask').key, yes: false });
  await until(() => r.monitor.state().last?.status === 'refused' && !r.monitor.state().runs.length);
  r.monitor.start(null, { id: 'ana', minutes: 10 });
  await until(() => r.monitor.state().last?.status === 'silent' && !r.monitor.state().runs.length);
  assert.equal(r.monitor.state().records.length, 0);
  r.monitor.start(null, { id: 'ana', minutes: 0 });
  const { key } = ana.last('monitor:ask');
  ana.send('monitor:answer', { key, yes: true });
  await until(() => r.monitor.state().runs[0].live?.points.length > 1);
  assert.equal(r.monitor.state().runs[0].until, null, 'até eu parar');
  ana.send('monitor:answer', { key, yes: false });
  await until(() => r.monitor.state().last?.status === 'person');
  assert.equal(r.monitor.state().records[0].ended, 'person', 'o que já tinha ficou salvo');
  await r.monitor.close();
});

test('a pessoa cai e volta: segue sem perguntar; outra pessoa não entra no lugar', async () => {
  const r = room();
  const ana = r.join('ana');
  r.monitor.start(null, { id: 'ana', minutes: 10 });
  const { key } = ana.last('monitor:ask');
  ana.send('monitor:answer', { key, yes: true });
  await until(() => r.monitor.state().runs[0].status === 'running');
  r.leave('ana');
  assert.equal(r.monitor.state().runs[0].status, 'away');
  const other = r.join('outra', { name: 'ana' });
  assert.equal(other.last('monitor:ask'), undefined, 'o mesmo nick em outro navegador não basta');
  assert.deepEqual(await other.send('monitor:data', batch(key, 1)), { stop: true });
  const back = r.join('ana-2', { name: 'ana', clientId: 'c-ana' });
  assert.equal(back.last('monitor:ask').again, true);
  back.send('monitor:answer', { key, yes: true });
  assert.deepEqual(await back.send('monitor:data', batch(key, 1, { series: { page: { f: ['rtt'], r: [[Date.now(), 9]] } } })), { ok: true });
  const { id } = r.monitor.state().runs[0];
  await r.monitor.stop(id);
  assert.deepEqual(r.read(id).events.map((e) => e[2]).filter((t) => ['left', 'back'].includes(t)), ['left', 'back']);
  await r.monitor.close();
});

test('o tempo acaba sozinho e o que ficou pela metade é montado na volta do servidor', async () => {
  const r = room();
  const ana = r.join('ana');
  r.monitor.start(null, { id: 'ana', minutes: 10 });
  ana.send('monitor:answer', { key: ana.last('monitor:ask').key, yes: true });
  await until(() => r.monitor.state().runs[0].live?.points.length > 1);
  const run = r.monitor.state().runs[0];
  assert.ok(Math.abs(run.until - run.startedAt - 600000) < 5);
  // Um que o servidor não chegou a fechar (caiu a energia): a última linha pela metade.
  const dir = path.join(r.directory, 'monitor'), start = Date.now() - 60000;
  fs.writeFileSync(path.join(dir, 'aaaaaaaaaaaaaaaa.ndjson'), [{ start, name: 'Bia', by: null }, { who: 'server', series: { 'server.in1': { f: ['pk', 'lost'], r: [[start + 1000, 500, 4]] } }, events: [] }].map((l) => JSON.stringify(l)).join('\n') + '\n{"who":"ser');
  fs.writeFileSync(path.join(dir, 'bbbbbbbbbbbbbbbb.ndjson'), 'lixo');
  const again = createMonitor({ directory: r.directory, users: r.users, io: { sockets: { sockets: r.sockets } }, allow: () => true });
  await again.ready();
  const saved = again.state().records.find((x) => x.name === 'Bia');
  assert.equal(saved.ended, 'restart');
  assert.equal(saved.summary.lost, 4);
  assert.ok(!fs.existsSync(path.join(dir, 'bbbbbbbbbbbbbbbb.ndjson')));
  await again.close();
  await r.monitor.close();
});

test('o tempo escolhido termina o monitoramento e salva', async () => {
  const r = room({ sampler: () => ({ close() {}, sample: async () => ({ at: Date.now() + 11 * 60000, streams: new Map(), sys: {} }) }) });
  const ana = r.join('ana');
  r.monitor.start(null, { id: 'ana', minutes: 10 });
  ana.send('monitor:answer', { key: ana.last('monitor:ask').key, yes: true });
  await until(() => r.monitor.state().records.length);
  assert.equal(r.monitor.state().records[0].ended, 'time');
  assert.equal(ana.last('monitor:stop').reason, 'time');
  await r.monitor.close();
});

test('os testes pedidos: chegam em partes, na ordem, e viram arquivo', async () => {
  const r = room();
  const ana = r.join('ana'), bruno = r.join('bruno');
  assert.ok(r.monitor.request(null, { id: 'ana', kind: 'senha' }).error);
  r.monitor.request('Dono', { id: 'ana', kind: 'connection' });
  const { key, kind } = ana.last('monitor:ask');
  assert.equal(kind, 'connection');
  assert.deepEqual(await ana.send('monitor:result', { key, part: 0, text: 'x' }), { stop: true }, 'só depois de permitir');
  ana.send('monitor:answer', { key, yes: true });
  assert.deepEqual(await bruno.send('monitor:result', { key, part: 0, text: 'x', last: true }), { stop: true }, 'só a pessoa pedida');
  assert.deepEqual(await ana.send('monitor:result', { key, part: 0, text: 'Teste de ' }), { ok: true });
  assert.deepEqual(await ana.send('monitor:result', { key, part: 1, text: 'conexão', last: true }), { ok: true });
  const [record] = await until(() => r.monitor.state().records.length && !r.monitor.state().runs.length && r.monitor.state().records);
  assert.equal(record.kind, 'connection');
  const file = r.monitor.file(record.id);
  assert.match(file.name, /^wss-conexao-ana-[\d-]{16}\.txt$/);
  assert.equal(fs.readFileSync(file.path, 'utf8'), 'Teste de conexão');
  r.monitor.request(null, { id: 'ana', kind: 'log' });
  const log = ana.last('monitor:ask').key;
  ana.send('monitor:answer', { key: log, yes: true });
  await ana.send('monitor:result', { key: log, error: 'nothing' });
  await until(() => r.monitor.state().last.status === 'nothing');
  r.monitor.request(null, { id: 'ana', kind: 'stream' });
  const stream = ana.last('monitor:ask').key;
  ana.send('monitor:answer', { key: stream, yes: true });
  await ana.send('monitor:result', { key: stream, part: 3, text: 'fora de ordem' });
  await until(() => r.monitor.state().last.status === 'failed');
  await r.monitor.close();
});

test('os contadores do sistema: UDP recusado e a fila dos soquetes', async () => {
  const files = {
    '/proc/net/dev': 'Inter-|\n face |\n    lo: 10 1 0 0 0 0 0 0 10 1 0 0 0 0 0 0\n  eth0: 5000 9 0 0 0 0 0 0 7000 8 0 0 0 0 0 0\n',
    '/proc/net/snmp': 'Udp: InDatagrams NoPorts InErrors OutDatagrams RcvbufErrors SndbufErrors\nUdp: 100 0 3 90 2 0\nUdpLite: InDatagrams\nUdpLite: 0\n',
    '/proc/net/udp': '   sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode ref pointer drops\n 10: 0100007F:1FFD 00000000:0000 07 00000000:00000400 00:00000000 00000000 0 0 229 2 0000 5\n 11: 0100007F:0D96 00000000:0000 07 00000000:00000000 00:00000000 00000000 0 0 230 2 0000 2\n',
  };
  assert.deepEqual(await readNetwork(async (f) => files[f]), { rx: 5000, tx: 7000, udpin: 100, udpout: 90, udperr: 3, rcvbuf: 2, sndbuf: 0, drops: 7, waiting: 1024 });
  assert.equal(cleanText('de 2001:db8:0:1:2:3:4:5 às 21:30:45'), 'de [ip] às 21:30:45');
});

// ---------- o resumo ----------
// Um registro de 60 s com 1000 pacotes por segundo; change(t, linhas) muda o segundo t.
function record(change, extra = {}) {
  const series = { 'server.in1': { f: ['pk', 'lost', 'err'], r: [] }, 'server.sys': { f: ['cpu', 'loop', 'rcvbuf', 'drops'], r: [] }, 'server.others': { f: ['streams', 'pk', 'lost'], r: [] },
    'target.relay.stream': { f: ['ilost', 'igap', 'ogap', 'ofail', 'keys', 'keykb', 'opeak', 'nack', 'resent', 'rtt'], r: [] }, 'target.pc': { f: ['cpu', 'lag'], r: [] },
    'target.nic': { f: ['up', 'odisc', 'oerr', 'tcpagain'], r: [] }, 'target.udp': { f: ['sent', 'lost'], r: [] },
    'target.ping.gateway': { f: ['ms'], r: [] }, 'target.ping.isp': { f: ['ms'], r: [] }, 'target.ping.server': { f: ['ms'], r: [] } };
  for (let i = 0; i < 60; i += 1) {
    const now = { in1: { pk: 1000, lost: 0, err: 0 }, sys: { cpu: 10, loop: 12, rcvbuf: 0, drops: 0 }, others: { streams: 1, pk: 500, lost: 0 }, relay: { ilost: 0, igap: 17, ogap: 17, ofail: 0, keys: i % 20 === 0 ? 1 : 0, keykb: i % 20 === 0 ? 100 : 0, opeak: 60, nack: 0, resent: 0, rtt: 20 },
      pc: { cpu: 30, lag: 5 }, nic: { up: 1500 + (i % 7) * 10, odisc: 0, oerr: 0, tcpagain: 0 }, udp: { sent: 10, lost: 0 }, gateway: { ms: 2 }, isp: { ms: 9 }, server: { ms: 20 } };
    change(i, now);
    const put = (name, v) => series[name].r.push([i * 1000, ...series[name].f.map((k) => v[k])]);
    put('server.in1', now.in1); put('server.sys', now.sys); put('server.others', now.others); put('target.relay.stream', now.relay); put('target.pc', now.pc); put('target.nic', now.nic); put('target.udp', now.udp);
    put('target.ping.gateway', now.gateway); put('target.ping.isp', now.isp); put('target.ping.server', now.server);
  }
  return { durationMs: 60000, series, events: [], ...extra };
}
const at30 = (change) => (i, now) => { if (i === 30 || i === 31) { now.in1.lost = 25; change(now); } };

test('sem perda, sem rajada; perdas seguidas são uma rajada só', () => {
  assert.deepEqual(summarize(record(() => {})).bursts, []);
  const s = summarize(record((i, now) => { if ([10, 11, 13, 40].includes(i)) now.in1.lost = 5; }));
  assert.deepEqual(s.bursts.map((b) => [b.at, b.ms, b.lost]), [[10000, 4000, 15], [40000, 1000, 5]]);
  assert.equal(s.lost, 20);
  assert.equal(s.lossPct, 0.03);
  assert.equal(summarize({ durationMs: 5000, series: {}, events: [] }).stream, false);
});

test('perda recuperada pelo reenvio também é rajada, sem contar como perdida', () => {
  const s = summarize(record((i, now) => { if (i === 10) now.relay.resent = 12; if (i === 40) { now.relay.resent = 12; now.in1.lost = 5; } }));
  assert.deepEqual(s.bursts.map((b) => [b.at, b.lost, b.back]), [[10000, 0, 12], [40000, 5, 7]]);
  assert.deepEqual([s.lost, s.back], [5, 19]);
  // Um app antigo, sem os números do repasse: como antes.
  const old = record((i, now) => { if (i === 10) now.in1.lost = 5; });
  delete old.series['target.relay.stream'];
  assert.deepEqual(summarize(old).bursts.map((b) => [b.lost, b.back]), [[5, 0]]);
});

test('a origem de cada rajada, pelo que mais aconteceu no mesmo instante', () => {
  const cause = (change, extra) => { const s = summarize(record(at30(change), extra)); assert.equal(s.bursts.length, 1); return s.bursts[0].cause; };
  assert.equal(cause((n) => { n.relay.ilost = 25; }), 'origin');
  assert.equal(cause((n) => { n.sys.rcvbuf = 40; }), 'server');
  assert.equal(cause((n) => { n.others.lost = 12; }), 'server', 'outra transmissão perdeu junto e a rede da pessoa estava bem');
  assert.equal(cause((n) => { n.others.lost = 12; n.udp.lost = 3; }), 'internet');
  assert.equal(cause((n) => { n.pc.lag = 900; }), 'app');
  assert.equal(cause((n) => { n.relay.ogap = 800; }), 'app');
  assert.equal(cause((n) => { n.gateway.ms = null; n.isp.ms = null; n.server.ms = null; n.udp.lost = 4; }), 'lan', 'o roteador também parou');
  assert.equal(cause((n) => { n.gateway.ms = 180; }), 'lan');
  assert.equal(cause(() => {}, { events: [[29500, 'target', 'wifi-roam', '']] }), 'lan');
  assert.equal(cause((n) => { n.nic.up = 4000; n.udp.lost = 2; }), 'upload');
  assert.equal(cause((n) => { n.server.ms = null; n.udp.lost = 5; }), 'internet');
  assert.equal(cause((n) => { n.nic.tcpagain = 40; }), 'internet');
  assert.equal(cause((n) => { n.relay.keys = 1; n.relay.keykb = 300; n.relay.opeak = 200; }), 'peak');
  assert.equal(cause(() => {}), 'unknown');
  // Quadro-chave a cada 2 s: um por perto não quer dizer nada.
  assert.equal(summarize(record((i, now) => { now.relay.keys = i % 2; now.relay.keykb = 100; if (i === 30) now.in1.lost = 9; })).bursts[0].cause, 'unknown');
  // Um roteador que não responde a ping nunca vira culpado.
  assert.equal(summarize(record((i, now) => { now.gateway.ms = null; if (i === 30) now.in1.lost = 9; })).bursts[0].cause, 'unknown');
});

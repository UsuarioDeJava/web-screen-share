// O PC no monitoramento da administração: o medidor do repasse, as sondas de rede e o que sai do app.
const test = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createRelayMeter, rttFrom, FIELDS } = require('../relay-meter');
const { createPing, createStunProbe, createNicCounters, parsePingLine, nicDelta, readProc, psLoop, NIC_FIELDS } = require('../net-probe');
const { createMonitor, cleanLine } = require('../monitor');
const { createActivityLog } = require('../activity-log');
const { receiverReport, receiverLoss } = require('../obs-rtp');
const { createConnectionInfo } = require('../connection-info');
const { createNetPath } = require('../net-path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rtp = (seq, ts, size = 1000) => { const b = Buffer.alloc(size); b[0] = 0x80; b.writeUInt16BE(seq & 0xffff, 2); b.writeUInt32BE(ts, 4); return b; };

test('o medidor conta o que entrou, faltou e saiu, com o pico e a maior pausa', () => {
  let t = 1000;
  const meter = createRelayMeter({ now: () => t, clock: () => 0 });
  const row = () => Object.fromEntries(FIELDS.map((k, i) => [k, taken[i]]));
  let taken;
  for (let i = 0; i < 10; i += 1) meter.input(rtp(65530 + i, 1), i === 0); // um quadro-chave de 10 pacotes, com a volta do contador
  t += 16; meter.input(rtp(65544, 2), false); // faltaram 4
  t += 300; meter.input(rtp(65545, 3), false);
  meter.output(1000, t - 7, true); t += 60; meter.output(1000, t, false);
  meter.nack('resent'); meter.nack('old'); meter.nack('held', 3);
  meter.report({ fraction: 0.125, lost: 4, jitter: 900, lsr: 0, dlsr: 0 });
  meter.pli(); meter.keyRequest();
  taken = meter.take({ factor: 1.5, queued: 2048 });
  const r = row();
  assert.deepEqual([r.ipk, r.ilost, r.igap, r.frames, r.keys, r.keykb, r.fmax], [12, 4, 300, 2, 1, 9.8, 9.8]);
  assert.equal(r.ipeak, 10.7);
  assert.deepEqual([r.opk, r.ofail, r.ogap, r.wait, r.factor, r.queue], [1, 1, 60, 7, 1.5, 2]);
  assert.deepEqual([r.nack, r.resent, r.nold, r.nheld], [5, 1, 1, 3]);
  assert.deepEqual([r.rrlost, r.rrcum, r.rrjit, r.rtt, r.pli, r.kreq], [12.5, 4, 10, null, 1, 1]);
  t += 900;
  taken = meter.take({});
  assert.deepEqual([row().ipk, row().igap, row().ogap], [0, 960, 900], 'parado agora: a pausa já conta');
});

test('a ida e volta pelo relatório do servidor', () => {
  const at = Date.UTC(2026, 11, 26, 12, 0, 0, 500);
  const mid = (ms) => (((Math.floor(ms / 1000) + 2208988800) & 0xffff) * 65536 + Math.floor((ms % 1000) * 65.536)) >>> 0;
  assert.equal(Math.round(rttFrom(mid(at - 80), Math.round(30 * 65.536), at)), 50);
  assert.equal(rttFrom(0, 0, at), null);
  assert.equal(rttFrom(mid(at + 90), 0, at), null, 'um relógio que não bate não vira número');
  const bytes = Buffer.alloc(32); bytes[0] = 0x81; bytes[1] = 201; bytes.writeUInt16BE(7, 2); bytes.writeUInt32BE(77, 8); bytes[12] = 64; bytes.writeIntBE(9, 13, 3); bytes.writeUInt32BE(180, 20); bytes.writeUInt32BE(5, 24); bytes.writeUInt32BE(6, 28);
  assert.deepEqual(receiverReport(bytes, 77), { fraction: 0.25, lost: 9, jitter: 180, lsr: 5, dlsr: 6 });
  assert.equal(receiverLoss(bytes, 77), 0.25);
  assert.equal(receiverLoss(bytes, 78), null);
});

test('as linhas do ping, em qualquer língua', () => {
  const read = (line) => parsePingLine(line, true);
  assert.equal(read('Resposta de 192.168.0.1: bytes=32 tempo<1ms TTL=64'), 1);
  assert.equal(read('Reply from 1.1.1.1: bytes=32 time=12ms TTL=56'), 12);
  assert.equal(read('64 bytes from 1.1.1.1: icmp_seq=3 ttl=56 time=9.42 ms'), 9.42);
  assert.equal(read('Esgotado o tempo limite do pedido.'), null);
  assert.equal(read('Request timed out.'), null);
  assert.equal(read('no answer yet for icmp_seq=4'), null);
  assert.equal(read('   '), undefined);
  assert.equal(parsePingLine('Disparando 1.1.1.1 com 32 bytes de dados:', false), undefined);
});

test('o ping contínuo: pula o cabeçalho, conta as faltas e começa outra rodada', async () => {
  const started = [], results = [];
  const spawn = (file, args) => { const p = new EventEmitter(); p.stdout = new PassThrough(); p.kill = () => { p.killed = true; }; p.file = file; p.args = args; started.push(p); return p; };
  let clock = 100000;
  const ping = createPing({ target: '10.0.0.1', spawn, platform: 'win32', onResult: (at, ms) => results.push([at, ms]), now: () => clock });
  assert.match(started[0].file, /System32\\PING\.EXE$/);
  assert.deepEqual(started[0].args, ['-n', '600', '-w', '1000', '10.0.0.1']);
  started[0].stdout.write('\r\nDisparando 10.0.0.1 com 32 bytes de dados:\r\nResposta de 10.0.0.1: bytes=32 tempo=4ms TTL=64\r\nEsgotado o tempo ');
  started[0].stdout.write('limite do pedido.\r\n');
  await sleep(10);
  assert.deepEqual(results, [[99996, 4], [99000, null]]);
  clock += 600000;
  started[0].emit('exit', 0);
  await sleep(10);
  assert.equal(started.length, 2, 'a rodada acabou: outra começa');
  ping.stop();
  assert.ok(started[1].killed);
  started[1].emit('exit', 0);
  await sleep(10);
  assert.equal(started.length, 2);
});

test('as sondas UDP: cada segundo diz quantas foram e quantas não voltaram', async () => {
  const server = dgram.createSocket('udp4');
  let n = 0;
  server.on('message', (msg, from) => { n += 1; if (n % 5 === 0) return; const reply = Buffer.from(msg); reply.writeUInt16BE(0x0101, 0); server.send(reply, from.port, from.address); });
  await new Promise((r) => server.bind(0, '127.0.0.1', r));
  const seconds = [];
  const probe = createStunProbe({ host: '127.0.0.1', port: server.address().port, every: 20, timeout: 300, onSecond: (s) => seconds.push(s) });
  await sleep(2700);
  probe.stop();
  server.close();
  const full = seconds[1] || seconds[0];
  assert.ok(full.sent >= 30 && full.lost >= full.sent * 0.12 && full.lost <= full.sent * 0.3, JSON.stringify(seconds));
  assert.ok(full.min >= 0 && full.max < 100);
});

test('os contadores da placa: a diferença por segundo, e um contador que zerou não vale', () => {
  assert.deepEqual(nicDelta([1024, 2048, 1, 1], [3072, 2048, 5, 0]), [2, 0, 4, null]);
  assert.equal(nicDelta(null, [1]), null);
  const files = { '/proc/net/dev': 'x\ny\n  eth0: 100 1 2 3 0 0 0 0 200 4 5 6 0 0 0 0\n', '/proc/net/snmp': 'Tcp: OutSegs RetransSegs\nTcp: 50 3\nUdp: InDatagrams InErrors OutDatagrams RcvbufErrors\nUdp: 7 1 8 2\n' };
  const row = readProc('eth0', (f) => files[f]);
  assert.deepEqual(Object.fromEntries(NIC_FIELDS.map((k, i) => [k, row[i]])), { up: 200, down: 100, upk: 4, dpk: 1, odisc: 6, oerr: 5, idisc: 3, ierr: 2, tcpout: 50, tcpagain: 3, udpout: 8, udpin: 7, udpdisc: 2, udperr: 1 });
  assert.equal(readProc('wlan9', (f) => files[f]), null);
  assert.match(psLoop('7; calc', 'x'), /^\$i=0;\$p=0\n/, 'só números entram no comando');
});

test('o que vai do log: sem pastas, endereços e nomes; o resto como está', () => {
  assert.equal(cleanLine('Print salvo em C:\\Users\\Maria Silva\\Pictures\\WSS.'), 'Print salvo em [pasta].');
  assert.equal(cleanLine('erro em /home/maria/x.txt (13)'), 'erro em [pasta] (13)');
  assert.equal(cleanLine('caiu em 192.168.0.10:3000 e 2001:db8:0:1:2:3:4:5'), 'caiu em [ip] e [ip]');
  assert.equal(cleanLine('janela “Banco - Conta” às 21:30:45'), 'janela "…" às 21:30:45');
  assert.equal(cleanLine('OBS até o app: 40 pacotes perdidos e 20 ms sem chegar nada nos últimos 10 s.'), 'OBS até o app: 40 pacotes perdidos e 20 ms sem chegar nada nos últimos 10 s.');
});

test('o monitor do app junta tudo, só com ele ligado, e devolve o que juntou uma vez', async () => {
  const activity = createActivityLog();
  activity.add({ category: 'stream', message: 'antes de ligar' });
  const calls = [];
  let source = null;
  const relay = { measure: (on) => calls.push(on), measured: () => source && { source, codec: 'H264', state: 'connected', route: 'host/relay/udp', row: FIELDS.map((_, i) => i) } };
  const stopped = [];
  const probe = (name) => (options) => { options.onResult?.(Date.now(), 3); options.onSample?.(Date.now(), NIC_FIELDS.map(() => 1)); options.onSecond?.({ at: Date.now(), sent: 10, lost: 1, min: 1, avg: 2, max: 3 }); return { stop: () => stopped.push(name) }; };
  let bssid = 'a';
  const monitor = createMonitor({ relays: [['stream', relay]], activity, every: 20, targets: async () => ({ gateway: '192.168.0.1', isp: null, server: '203.0.113.9', nic: { name: 'eth0', index: 3 } }), info: async () => ({ app: { version: '5.7.0' } }),
    wifi: async () => ({ signal: 80, receiveMbps: 866, transmitMbps: 400, channel: 44, radio: '802.11ac', band: '5 GHz', bssid }), metrics: () => [{ type: 'Browser', cpu: { percentCPUUsage: 7 } }],
    gpu: { read: async () => ({ available: true, sampledAt: Date.now(), devices: [{ encoderUtilization: 20 }] }) }, probes: { createPing: probe('ping'), createStunProbe: probe('udp'), createNicCounters: probe('nic') } });
  assert.equal(monitor.read(), null);
  await monitor.start({ origin: 'https://sala.example', probe: { port: 3000 } });
  assert.deepEqual(calls, [true]);
  source = 'game';
  activity.add({ category: 'stream', message: 'Transmissão trocada para Banco - Conta.', safe: 'Transmissão trocada para window.' });
  activity.add({ category: 'people', message: 'Fulano entrou na sala.' });
  await sleep(150);
  bssid = 'b';
  await sleep(250);
  const got = monitor.read();
  assert.deepEqual(Object.keys(got.series).sort(), ['gpu', 'nic', 'pc', 'ping.gateway', 'ping.server', 'relay.stream', 'udp', 'wifi']);
  assert.deepEqual(got.series['relay.stream'].f, FIELDS);
  assert.ok(got.series.pc.r.length > 5);
  assert.equal(got.info.app.version, '5.7.0');
  const types = got.events.map((e) => `${e[1]}: ${e[2]}`);
  assert.ok(types.includes('relay: game · H264 · connected · host/relay/udp') && types.includes('wifi: 802.11ac · 5 GHz') && types.includes('wifi-roam: '), JSON.stringify(types));
  assert.ok(types.includes('log-info: Transmissão trocada para window.'));
  assert.ok(!/antes de ligar|Fulano|Banco|192\.168|203\.0/.test(JSON.stringify(got)));
  assert.ok((monitor.read().series.pc?.r.length || 0) < 5, 'o que já foi lido não volta');
  monitor.stop();
  assert.deepEqual(calls, [true, false]);
  assert.deepEqual(stopped.sort(), ['nic', 'ping', 'ping', 'udp']);
  assert.equal(monitor.read(), null);
  const log = monitor.log();
  assert.deepEqual(log.rows.map((r) => r.message), ['antes de ligar', 'Transmissão trocada para window.']);
});

test('o ponto de acesso do Wi-Fi só aparece para o app', async () => {
  const out = 'Name : Wi-Fi\n    Estado                 : conectado\n    SSID                   : Casa\n    AP BSSID               : a4:2b:b0:c1:d2:e3\n    Sinal                  : 71%\n';
  const wifi = await createConnectionInfo({ platform: 'win32', run: async () => ({ stdout: out }) }).wifi();
  assert.equal(wifi.bssid, 'a4:2b:b0:c1:d2:e3');
  assert.equal(wifi.signal, 71);
  assert.equal(await createConnectionInfo({ platform: 'linux' }).wifi(), null);
});

// Os programas de verdade do Windows (monitor-check.yml): o que os de mentira não provam.
test('no Windows: o ping, a rota e os contadores do sistema', { skip: process.platform !== 'win32' }, async (t) => {
  const pings = [], rows = [];
  const ping = createPing({ target: '127.0.0.1', onResult: (at, ms) => pings.push(ms) });
  const found = await createNetPath().targets('http://1.1.1.1');
  t.diagnostic(`roteador ${Boolean(found.gateway)}, placa ${JSON.stringify(found.nic)}`);
  assert.ok(found.gateway && found.nic?.index > 0 && found.server === '1.1.1.1');
  const nic = createNicCounters({ ...found.nic, onSample: (at, row) => rows.push(row) });
  for (let i = 0; i < 300 && (rows.length < 4 || pings.length < 4); i += 1) await sleep(100);
  ping.stop(); nic.stop();
  t.diagnostic(`ping ${JSON.stringify(pings)}`);
  t.diagnostic(`placa ${JSON.stringify(rows)}`);
  assert.ok(pings.length >= 4 && pings.every((ms) => ms !== null && ms < 100), 'o ping sai linha a linha, na hora');
  assert.ok(rows.length >= 4 && rows.every((row) => row.length === NIC_FIELDS.length && row.every((v) => v === null || v >= 0)));
  const count = rows.length;
  await sleep(2500);
  assert.equal(rows.length, count, 'parado, não conta mais');
});

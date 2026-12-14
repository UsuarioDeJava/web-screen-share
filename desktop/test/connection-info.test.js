const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { createConnectionInfo, parseNetsh, parseAdapters } = require('../connection-info');

const NETSH_EN = `
There is 1 interface on the system:

    Name                   : Wi-Fi
    Description            : Intel(R) Wi-Fi 6 AX201 160MHz
    State                  : connected
    SSID                   : MinhaRede
    Radio type             : 802.11ax
    Band                   : 5 GHz
    Channel                : 44
    Receive rate (Mbps)    : 1201
    Transmit rate (Mbps)   : 960
    Signal                 : 87%
`;
// Como sai no console do Windows em português (página de código trocando os acentos).
const NETSH_PT = `
    Nome                   : Wi-Fi
    Estado                 : conectado
    SSID                   : MinhaRede
    Tipo de r dio          : 802.11ac
    Banda                  : 2,4 GHz
    Canal                  : 6
    Taxa de recep\u0087Æo (Mbps)  : 144,4
    Taxa de transmissÆo (Mbps) : 130
    Sinal                  : 42%
`;

test('rede do PC: o Wi-Fi pelo netsh, em inglês e em português, sem o nome da rede', () => {
  const en = parseNetsh(NETSH_EN);
  assert.deepEqual(en, { radio: '802.11ax', band: '5 GHz', channel: 44, receiveMbps: 1201, transmitMbps: 960, signal: 87 });
  const pt = parseNetsh(NETSH_PT);
  assert.equal(pt.signal, 42);
  assert.equal(pt.channel, 6);
  assert.equal(pt.receiveMbps, 144.4);
  assert.equal(pt.transmitMbps, 130);
  assert.equal(pt.radio, '802.11ac');
  assert.ok(!JSON.stringify(pt).includes('MinhaRede'));
  assert.equal(parseNetsh('    State : disconnected'), null);
  assert.equal(parseNetsh(''), null);
});

test('rede do PC: as placas ligadas pelo Get-NetAdapter (uma ou várias)', () => {
  const one = parseAdapters('{"Name":"Ethernet","InterfaceDescription":"Intel(R) Ethernet I225-V","LinkSpeed":"2.5 Gbps","MediaType":"802.3","PhysicalMediaType":"802.3","Virtual":false}');
  assert.deepEqual(one, [{ name: 'Ethernet', description: 'Intel(R) Ethernet I225-V', linkSpeed: '2.5 Gbps', media: '802.3', virtual: false }]);
  const many = parseAdapters('[{"Name":"Wi-Fi","LinkSpeed":"1.2 Gbps","PhysicalMediaType":"Native 802.11"},{"Name":"Tailscale","LinkSpeed":"100 Gbps","Virtual":true}]');
  assert.equal(many.length, 2);
  assert.equal(many[1].virtual, true);
  assert.deepEqual(parseAdapters('não é json'), []);
});

test('rede do PC: DNS e a conexão TCP até o servidor, com o sistema e sem endereços', async () => {
  const server = await new Promise((resolve) => { const s = net.createServer((c) => c.end()).listen(0, '127.0.0.1', () => resolve(s)); });
  const port = server.address().port;
  const info = createConnectionInfo({ platform: 'linux', lookup: async () => [{ address: '10.0.0.5', family: 4 }], resolveProxy: async () => 'DIRECT', onBattery: () => false });
  const r = await info.inspect(`http://servidor.local:${port}`).catch((e) => e);
  assert.ok(r.dns && r.dns.v4 === 1 && Number.isFinite(r.dns.ms));
  assert.ok(!JSON.stringify(r).includes('10.0.0.5'), 'sem o endereço do DNS');
  assert.equal(r.proxy, 'direto');
  assert.equal(r.onBattery, false);
  assert.ok(r.cpu.cores > 0 && r.memory.totalMiB > 0);
  const local = await createConnectionInfo({ platform: 'linux' }).inspect(`http://127.0.0.1:${port}`);
  assert.equal(local.tcp.samples, 3);
  assert.ok(local.tcp.p50 >= 0);
  server.close();
  const closed = await createConnectionInfo({ platform: 'linux' }).inspect(`http://127.0.0.1:${port}`);
  assert.ok(closed.tcp.error, 'servidor fechado: o erro da conexão');
});

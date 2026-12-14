const test = require('node:test');
const assert = require('node:assert/strict');
const { createNetPath, ipClass, vpnOf, parseTrace, parseIgd, parseNatPmp, natVerdict } = require('../net-path');

test('classes de endereço: rede local, CGNAT, Tailscale e internet', () => {
  for (const [ip, cls] of [['192.168.0.1', 'lan'], ['10.1.2.3', 'lan'], ['172.16.0.1', 'lan'], ['172.32.0.1', 'public'],
    ['100.64.0.1', 'cgnat'], ['100.127.255.254', 'cgnat'], ['100.128.0.1', 'public'], ['127.0.0.1', 'loopback'],
    ['169.254.1.1', 'link'], ['8.8.8.8', 'public'], ['::ffff:192.168.0.5', 'lan'], ['fd7a:115c:a1e0::1', 'cgnat'],
    ['fe80::1', 'link'], ['fd00::1', 'lan'], ['2804:14c::1', 'public'], ['::1', 'loopback'], ['nada', null]]) {
    assert.equal(ipClass(ip), cls, ip);
  }
});

test('VPNs reconhecidas pelo nome da placa', () => {
  assert.equal(vpnOf({ name: 'Tailscale', description: 'Tailscale Tunnel' }), 'Tailscale');
  assert.equal(vpnOf({ name: 'Ethernet 3', description: 'ZeroTier Virtual Port' }), 'ZeroTier');
  assert.equal(vpnOf({ name: 'Radmin VPN', description: 'Famatech Radmin VPN Ethernet Adapter' }), 'Radmin VPN');
  assert.equal(vpnOf({ name: 'Hamachi', description: 'LogMeIn Hamachi Virtual Ethernet Adapter' }), 'Hamachi');
  assert.equal(vpnOf({ name: 'wt0', description: 'WireGuard Tunnel' }), 'NetBird');
  assert.equal(vpnOf({ name: 'wg0', description: '' }), 'WireGuard');
  assert.equal(vpnOf({ name: 'Ethernet', description: 'Realtek PCIe GbE Family Controller' }), null);
  assert.equal(vpnOf({ name: 'Wi-Fi', description: 'Intel(R) Wi-Fi 6 AX201 160MHz' }), null);
  assert.equal(vpnOf(null), null);
});

test('rota: tracert em português e traceroute', () => {
  const pt = '\r\nRastreando a rota para 1.1.1.1 com no m\xa0ximo 4 saltos\r\n\r\n'
    + '  1    <1 ms    <1 ms    <1 ms  192.168.0.1 \r\n  2     3 ms     2 ms     3 ms  100.72.0.1 \r\n'
    + '  3     *        *        *     Esgotado o tempo limite do pedido.\r\n  4     5 ms     4 ms     5 ms  200.160.0.10 \r\n\r\nRastreamento conclu\xa1do.\r\n';
  assert.deepEqual(parseTrace(pt).map((h) => [h.hop, h.cls]), [[1, 'lan'], [2, 'cgnat'], [3, null], [4, 'public']]);
  const linux = 'traceroute to 1.1.1.1 (1.1.1.1), 4 hops max, 60 byte packets\n 1  192.168.1.1  0.512 ms\n 2  *\n 3  187.50.1.1  4.1 ms\n';
  assert.deepEqual(parseTrace(linux).map((h) => h.cls), ['lan', null, 'public']);
});

test('UPnP e NAT-PMP: o endereço do roteador na internet', () => {
  const xml = `<?xml version="1.0"?><root><device><serviceList>
    <service><serviceType>urn:schemas-upnp-org:service:Layer3Forwarding:1</serviceType><controlURL>/l3f</controlURL></service>
    <service><serviceType>urn:schemas-upnp-org:service:WANIPConnection:1</serviceType><controlURL>/ctl/IPConn</controlURL></service>
  </serviceList></device></root>`;
  assert.deepEqual(parseIgd(xml, 'http://192.168.0.1:5000/rootDesc.xml'),
    [{ type: 'urn:schemas-upnp-org:service:WANIPConnection:1', url: 'http://192.168.0.1:5000/ctl/IPConn' }]);
  assert.equal(parseNatPmp(Buffer.from([0, 128, 0, 0, 0, 0, 1, 0, 100, 70, 3, 4])), '100.70.3.4');
  assert.equal(parseNatPmp(Buffer.from([0, 128, 0, 3, 0, 0, 1, 0, 0, 0, 0, 0])), null);
  assert.equal(parseNatPmp(Buffer.from([0, 0])), null);
});

test('veredito: CGNAT, NAT duplo e IP público, com certeza ou não', () => {
  assert.deepEqual(natVerdict({ internetVpn: 'Tailscale', wan: '100.70.1.1' }), { nat: 'vpn', sure: true, source: null });
  assert.deepEqual(natVerdict({ wan: '100.70.1.1', wanSource: 'upnp' }), { nat: 'cgnat', sure: true, source: 'upnp' });
  assert.deepEqual(natVerdict({ wan: '192.168.1.10', wanSource: 'natpmp' }), { nat: 'double', sure: true, source: 'natpmp' });
  assert.deepEqual(natVerdict({ wan: '187.10.20.30', wanSource: 'upnp', global: '187.10.20.30' }), { nat: 'none', sure: true, source: 'upnp' });
  assert.deepEqual(natVerdict({ wan: '187.10.20.30', wanSource: 'upnp', global: '191.5.6.7' }), { nat: 'cgnat', sure: false, source: 'netcheck' });
  const hops = (...ips) => ips.map((ip, i) => ({ hop: i + 1, ip, cls: ip ? ipClass(ip) : null }));
  assert.equal(natVerdict({ trace: hops('192.168.0.1', '100.72.0.1', '200.1.1.1') }).nat, 'cgnat');
  assert.equal(natVerdict({ trace: hops(null, '100.72.0.1') }).nat, 'cgnat');
  assert.equal(natVerdict({ trace: hops('192.168.1.1', '192.168.0.1', '200.1.1.1') }).nat, 'double');
  assert.equal(natVerdict({ trace: hops('192.168.0.1', '10.20.0.1', '200.1.1.1') }).nat, 'unknown');
  assert.deepEqual(natVerdict({ trace: hops('192.168.0.1', '187.1.1.1') }), { nat: 'none', sure: false, source: 'rota' });
  assert.equal(natVerdict({}).nat, 'unknown');
});

function fakePc({ upnpWan = '100.70.1.2', tailscaleUp = true } = {}) {
  const calls = [];
  const run = async (cmd, args) => {
    calls.push([cmd, ...args].join(' '));
    if (cmd === 'powershell.exe') {
      return { stdout: JSON.stringify({
        a: [{ Name: 'Ethernet', InterfaceDescription: 'Realtek PCIe GbE', ifIndex: 5 }, { Name: 'Tailscale', InterfaceDescription: 'Tailscale Tunnel', ifIndex: 9 }],
        r: [{ NextHop: '192.168.0.1', ifIndex: 5, RouteMetric: 0 }],
      }) };
    }
    if (cmd === 'tracert') return { stdout: '  1    <1 ms    <1 ms    <1 ms  192.168.0.1 \r\n  2     3 ms     2 ms     3 ms  100.72.0.1 \r\n' };
    if (/tailscale/.test(cmd) && args[0] === 'netcheck') {
      if (!tailscaleUp) throw new Error('sem tailscale');
      return { stdout: JSON.stringify({ UDP: true, IPv4: true, IPv6: false, MappingVariesByDestIP: true, UPnP: true, PMP: false, PCP: false, PreferredDERP: 26, GlobalV4: '191.5.6.7:41641' }) };
    }
    if (/tailscale/.test(cmd) && args[0] === 'ping') {
      const ip = args.at(-1);
      if (ip === '100.101.1.1') return { stdout: 'pong from pc-bia (100.101.1.1) via DERP(sao) in 41ms\npong from pc-bia (100.101.1.1) via DERP(sao) in 39ms\n' };
      if (ip === '100.101.1.2') return { stdout: 'pong from pc-caio (100.101.1.2) via DERP(sao) in 40ms\npong from pc-caio (100.101.1.2) via 192.168.0.20:41641 in 2ms\n' };
      if (ip === '100.101.1.3') return { stdout: 'pong from pc-duda (100.101.1.3) via peer-relay(187.1.2.3:40000:vni:4) in 12ms\n' };
      const err = new Error('sem resposta'); err.stdout = ''; throw err;
    }
    throw new Error(`inesperado: ${cmd}`);
  };
  const interfaces = () => ({
    Ethernet: [{ address: '192.168.0.10', family: 'IPv4', internal: false }],
    Tailscale: [{ address: '100.100.5.5', family: 'IPv4', internal: false }],
  });
  const sourceFor = async (ip) => (ipClass(ip) === 'cgnat' ? '100.100.5.5' : '192.168.0.10');
  return { calls, netPath: createNetPath({ platform: 'win32', run, interfaces, sourceFor, lookup: async () => ({ address: '100.90.0.1' }),
    upnp: async () => ({ found: true, wan: upnpWan }), natpmp: async () => ({ found: false, wan: null }) }) };
}

test('o caminho do PC: VPN até o servidor, CGNAT pelo roteador e nada de IP na resposta', async () => {
  const { netPath } = fakePc();
  const r = await netPath.inspect('https://servidor.tail1234.ts.net:3000');
  assert.deepEqual(r.vpns, ['Tailscale']);
  assert.deepEqual(r.server, { via: 'vpn', vpn: 'Tailscale' });
  assert.deepEqual(r.internet, { via: 'direct', vpn: null });
  assert.equal(r.nat, 'cgnat');
  assert.equal(r.sure, true);
  assert.equal(r.source, 'upnp');
  assert.deepEqual(r.router, { upnp: true, natpmp: false, wan: 'cgnat' });
  assert.deepEqual(r.trace, ['lan', 'cgnat']);
  assert.equal(r.tailscale.MappingVariesByDestIP, true);
  assert.equal(r.tailscale.global, 'public');
  assert.doesNotMatch(JSON.stringify(r), /\d+\.\d+\.\d+\.\d+/);

  const semUpnp = fakePc({ upnpWan: null, tailscaleUp: false });
  const r2 = await semUpnp.netPath.inspect('http://192.168.0.50:3000');
  assert.deepEqual(r2.server, { via: 'lan', vpn: null });
  assert.deepEqual([r2.nat, r2.sure, r2.source], ['cgnat', false, 'rota']);
  assert.equal(r2.tailscale, null);
});

test('cada ligação do Tailscale: direto, pelo DERP ou por peer relay', async () => {
  const { netPath } = fakePc();
  const r = await netPath.peers({ locals: ['100.100.5.5', '192.168.0.10'], remotes: ['100.101.1.1', '100.101.1.2', '100.101.1.3', '100.101.1.9', '192.168.0.30'] });
  assert.deepEqual(r.locals, { '100.100.5.5': { vpn: 'Tailscale' }, '192.168.0.10': { vpn: null } });
  const bia = r.remotes['100.101.1.1'];
  assert.deepEqual({ ...bia, ms: undefined }, { vpn: 'Tailscale', route: 'derp', relay: 'sao', ms: undefined, lan: false });
  assert.ok(bia.ms >= 39 && bia.ms <= 41);
  assert.equal(r.remotes['100.101.1.2'].route, 'direct');
  assert.equal(r.remotes['100.101.1.2'].lan, true);
  assert.equal(r.remotes['100.101.1.3'].route, 'peer-relay');
  assert.deepEqual(r.remotes['100.101.1.9'], { vpn: null, route: null });
  assert.equal(r.remotes['192.168.0.30'], undefined);
});

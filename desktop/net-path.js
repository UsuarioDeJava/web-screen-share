// O caminho da rede deste PC, para o teste de conexão (Configurações › Conexão):
//  - CGNAT e NAT duplo: o endereço que o roteador recebe na internet (UPnP ou NAT-PMP), com a
//    rota dos primeiros saltos como segunda pista e o netcheck do Tailscale para conferir;
//  - VPN: quais estão ligadas, se o caminho até o servidor ou a internet inteira passa por uma;
//  - no Tailscale, se cada ligação vai direto, por um peer relay ou pelo relé (DERP).
// Os endereços ficam aqui dentro: para a página só vão classes ("cgnat", "lan", "public") e nomes
// de VPN. As únicas consultas de fora do PC são ao roteador da casa e o netcheck do Tailscale.
//   createNetPath({ run, platform, interfaces, lookup, sourceFor, upnp, natpmp }) -> { inspect(origin), peers({ locals, remotes }), targets(origin) }
const os = require('node:os');
const dns = require('node:dns');
const net = require('node:net');
const dgram = require('node:dgram');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { parsePing } = require('./shared/network-diagnostics');

// ---------- endereços ----------
function v4(ip) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || '').replace(/^::ffff:/i, ''));
  return m && m.slice(1).every((n) => Number(n) <= 255) ? m.slice(1).map(Number) : null;
}
// loopback, lan (privado), cgnat (100.64.0.0/10, o mesmo bloco que o Tailscale e o NetBird
// usam), link (169.254), public.
function ipClass(ip) {
  const a = v4(ip);
  if (a) {
    if (a[0] === 127) return 'loopback';
    if (a[0] === 10 || (a[0] === 172 && a[1] >= 16 && a[1] <= 31) || (a[0] === 192 && a[1] === 168)) return 'lan';
    if (a[0] === 100 && a[1] >= 64 && a[1] <= 127) return 'cgnat';
    if (a[0] === 169 && a[1] === 254) return 'link';
    if (a[0] === 0 || a[0] >= 224) return null;
    return 'public';
  }
  const s = String(ip || '').toLowerCase();
  if (!net.isIPv6(s)) return null;
  if (s === '::1') return 'loopback';
  if (/^fe[89ab]/.test(s)) return 'link';
  if (/^fd7a:115c:a1e0:/.test(s)) return 'cgnat'; // a faixa IPv6 do Tailscale
  if (/^f[cd]/.test(s)) return 'lan';
  return 'public';
}
const isHome = (ip) => { const a = v4(ip); return Boolean(a && a[0] === 192 && a[1] === 168); };

// As VPNs que dá para reconhecer pelo nome da placa (no Windows, a descrição do Get-NetAdapter).
const VPNS = [
  ['Tailscale', /tailscale/i],
  ['ZeroTier', /zerotier|^zt[0-9a-z]{6,}$/i],
  ['Radmin VPN', /radmin/i],
  ['Hamachi', /hamachi|^ham\d+$/i],
  ['NetBird', /netbird|^wt\d+$/i],
  ['Cloudflare WARP', /cloudflare|\bwarp\b/i],
  ['WireGuard', /wireguard|^wg\d*$/i],
  ['OpenVPN', /openvpn|tap-windows/i],
  ['VPN', /^(tun|tap|ppp)\d+$/i],
];
function vpnOf(adapter) {
  if (!adapter) return null;
  for (const [name, re] of VPNS) if ((adapter.name && re.test(adapter.name)) || (adapter.description && re.test(adapter.description))) return name;
  return null;
}

// ---------- saídas de programas ----------
// tracert -d (Windows, em qualquer idioma) ou traceroute -n: o salto e o endereço que respondeu.
function parseTrace(text) {
  const hops = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*(\d{1,2})\s+(.*)$/.exec(line);
    if (!m) continue;
    const ips = m[2].match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g);
    const ip = ips ? ips[ips.length - 1] : null;
    hops.push({ hop: Number(m[1]), ip, cls: ip ? ipClass(ip) : null });
  }
  return hops;
}
// A descrição do roteador (UPnP): os serviços que dizem o endereço da internet.
function parseIgd(xml, location) {
  const text = String(xml || '');
  const base = (/<URLBase>\s*([^<\s]+)\s*<\/URLBase>/i.exec(text) || [])[1] || location;
  const out = [];
  for (const m of text.matchAll(/<service>([\s\S]*?)<\/service>/gi)) {
    const type = (/<serviceType>\s*([^<\s]+)\s*<\/serviceType>/i.exec(m[1]) || [])[1];
    const control = (/<controlURL>\s*([^<\s]+)\s*<\/controlURL>/i.exec(m[1]) || [])[1];
    if (!type || !control || !/:service:WAN(IP|PPP)Connection:\d$/i.test(type)) continue;
    try { out.push({ type, url: new URL(control, base).href }); } catch { /* endereço inválido */ }
  }
  return out;
}
function parseNatPmp(msg) {
  if (!msg || msg.length < 12 || msg[0] !== 0 || msg[1] !== 128 || msg.readUInt16BE(2) !== 0) return null;
  return `${msg[8]}.${msg[9]}.${msg[10]}.${msg[11]}`;
}
// Juntando as pistas. wan: o endereço que o roteador diz ter na internet; global: o que o
// netcheck do Tailscale viu de fora; trace: os primeiros saltos até a internet.
function natVerdict({ internetVpn = null, wan = null, wanSource = null, global = null, trace = null } = {}) {
  if (internetVpn) return { nat: 'vpn', sure: true, source: null };
  const wanClass = wan ? ipClass(wan) : null;
  if (wanClass === 'cgnat') return { nat: 'cgnat', sure: true, source: wanSource };
  if (wanClass === 'lan') return { nat: 'double', sure: true, source: wanSource };
  if (wanClass === 'public') {
    // O roteador tem endereço público, mas a internet vê outro: a operadora faz NAT mesmo assim.
    if (global && v4(global) && global !== wan) return { nat: 'cgnat', sure: false, source: 'netcheck' };
    return { nat: 'none', sure: true, source: wanSource };
  }
  const hops = (trace || []).filter((h) => h.cls);
  let lan = 0;
  while (hops[lan]?.cls === 'lan') lan += 1;
  const next = hops[lan];
  if (next?.cls === 'cgnat') return { nat: 'cgnat', sure: false, source: 'rota' };
  // Dois roteadores de casa em sequência (192.168.x.x e outro 192.168.x.x). Saltos 10.x depois
  // do roteador podem ser só a rede interna da operadora: não dá para afirmar nada.
  if (lan >= 2 && isHome(hops[0].ip) && isHome(hops[1].ip)) return { nat: 'double', sure: false, source: 'rota' };
  if (lan === 1 && next?.cls === 'public') return { nat: 'none', sure: false, source: 'rota' };
  return { nat: 'unknown', sure: false, source: null };
}

// ---------- rede ----------
// O endereço de origem que o sistema escolhe para um destino: diz por qual placa sai (UDP
// "conectado" não manda nenhum pacote).
function udpSource(ip) {
  return new Promise((resolve) => {
    let sock;
    const done = (v) => { try { sock?.close(); } catch { /* já fechado */ } resolve(v); };
    try { sock = dgram.createSocket(net.isIPv6(ip) ? 'udp6' : 'udp4'); } catch { resolve(null); return; }
    const timer = setTimeout(() => done(null), 1000);
    sock.once('error', () => { clearTimeout(timer); done(null); });
    try { sock.connect(9, ip, () => { clearTimeout(timer); let a = null; try { a = sock.address().address; } catch { /* sem endereço */ } done(a); }); }
    catch { clearTimeout(timer); done(null); }
  });
}
function httpText(url, { method = 'GET', headers = {}, body = null, timeout = 2500, max = 256 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, headers, timeout }, (res) => {
      let size = 0; const chunks = [];
      res.on('data', (c) => { size += c.length; if (size > max) { req.destroy(new Error('grande demais')); return; } chunks.push(c); });
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}
// UPnP: procura o roteador (SSDP) e pergunta o endereço dele na internet.
async function upnpWan({ localIp = null, wait = 1500 } = {}) {
  const locations = await new Promise((resolve) => {
    const found = new Set();
    let sock;
    try { sock = dgram.createSocket({ type: 'udp4', reuseAddr: true }); } catch { resolve([]); return; }
    const finish = () => { try { sock.close(); } catch { /* já fechado */ } resolve([...found].slice(0, 4)); };
    sock.on('error', finish);
    sock.on('message', (msg) => {
      const m = /^location:\s*(\S+)/im.exec(msg.toString('latin1'));
      if (m) found.add(m[1]);
    });
    sock.bind(0, localIp || undefined, () => {
      try { if (localIp) sock.setMulticastInterface(localIp); sock.setMulticastTTL(2); } catch { /* segue com o padrão */ }
      for (const st of ['urn:schemas-upnp-org:device:InternetGatewayDevice:1', 'urn:schemas-upnp-org:device:InternetGatewayDevice:2', 'urn:schemas-upnp-org:service:WANIPConnection:1']) {
        const msg = Buffer.from(`M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 1\r\nST: ${st}\r\n\r\n`);
        sock.send(msg, 1900, '239.255.255.250', () => {});
      }
      setTimeout(finish, wait);
    });
  });
  for (const location of locations) {
    let url;
    try { url = new URL(location); } catch { continue; }
    // Só o roteador da casa: nada de seguir um endereço de fora da rede local.
    if (url.protocol !== 'http:' || !['lan', 'link'].includes(ipClass(url.hostname))) continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      const desc = await httpText(url.href);
      for (const svc of parseIgd(desc.text, url.href)) {
        if (!['lan', 'link'].includes(ipClass(new URL(svc.url).hostname))) continue;
        const body = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:GetExternalIPAddress xmlns:u="${svc.type}"/></s:Body></s:Envelope>`;
        // eslint-disable-next-line no-await-in-loop
        const res = await httpText(svc.url, { method: 'POST', body, headers: { 'Content-Type': 'text/xml; charset="utf-8"', SOAPAction: `"${svc.type}#GetExternalIPAddress"` } });
        const ip = (/<NewExternalIPAddress>\s*([^<\s]*)\s*</i.exec(res.text) || [])[1];
        if (v4(ip) && ip !== '0.0.0.0') return { found: true, wan: ip };
      }
      return { found: true, wan: null };
    } catch { /* o próximo, se houver */ }
  }
  return { found: locations.length > 0, wan: null };
}
// NAT-PMP: um pacote ao roteador, que responde com o endereço dele na internet.
function natPmpWan(gateway) {
  return new Promise((resolve) => {
    if (!v4(gateway)) { resolve({ found: false, wan: null }); return; }
    let sock;
    try { sock = dgram.createSocket('udp4'); } catch { resolve({ found: false, wan: null }); return; }
    const timers = [];
    const finish = (v) => { timers.forEach(clearTimeout); try { sock.close(); } catch { /* já fechado */ } resolve(v); };
    sock.on('error', () => finish({ found: false, wan: null }));
    sock.on('message', (msg, rinfo) => { if (rinfo.address === gateway) { const ip = parseNatPmp(msg); finish({ found: true, wan: ip && ip !== '0.0.0.0' ? ip : null }); } });
    const ask = () => sock.send(Buffer.from([0, 0]), 5351, gateway, () => {});
    try { ask(); } catch { finish({ found: false, wan: null }); return; }
    timers.push(setTimeout(ask, 250), setTimeout(ask, 750), setTimeout(() => finish({ found: false, wan: null }), 1500));
  });
}

function createNetPath({
  run = promisify(execFile), platform = process.platform, interfaces = () => os.networkInterfaces(),
  lookup = dns.promises.lookup, sourceFor = udpSource, upnp = upnpWan, natpmp = natPmpWan,
  programFiles = process.env.ProgramFiles || 'C:\\Program Files',
} = {}) {
  const tailscale = platform === 'win32' ? path.join(programFiles, 'Tailscale', 'tailscale.exe') : 'tailscale';
  const powershell = (command) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
    { timeout: 7000, maxBuffer: 256 * 1024, windowsHide: true });

  // As placas ligadas (nome e descrição) e o roteador da rota padrão de cada uma. A leitura vale
  // 30 s: o teste pede de novo logo depois, para as conexões abertas.
  let lastRead = null;
  async function adaptersAndRoutes() {
    if (lastRead && Date.now() - lastRead.at < 30000) return lastRead.value;
    const value = await readAdaptersAndRoutes();
    lastRead = { at: Date.now(), value };
    return value;
  }
  async function readAdaptersAndRoutes() {
    if (platform === 'win32') {
      try {
        const { stdout } = await powershell("$a = @(Get-NetAdapter | Where-Object Status -eq 'Up' | Select-Object Name,InterfaceDescription,ifIndex); "
          + "$r = @(Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Select-Object NextHop,ifIndex,RouteMetric); "
          + '@{ a = $a; r = $r } | ConvertTo-Json -Compress -Depth 3');
        const data = JSON.parse(stdout);
        const list = [].concat(data.a || []).filter(Boolean);
        const adapters = list.map((a) => ({ name: String(a.Name || ''), description: String(a.InterfaceDescription || ''), index: a.ifIndex }));
        const routes = [].concat(data.r || []).filter(Boolean).map((r) => ({ gateway: r.NextHop, adapter: adapters.find((a) => a.index === r.ifIndex) || null, metric: r.RouteMetric }));
        return { adapters, routes };
      } catch { return { adapters: [], routes: [] }; }
    }
    const adapters = Object.keys(interfaces()).map((name) => ({ name, description: '' }));
    let routes = [];
    try {
      if (platform === 'linux') {
        const { stdout } = await run('ip', ['-j', 'route', 'show', 'default'], { timeout: 3000, maxBuffer: 65536 });
        routes = JSON.parse(stdout).map((r) => ({ gateway: r.gateway, adapter: adapters.find((a) => a.name === r.dev) || null, metric: r.metric || 0 }));
      } else if (platform === 'darwin') {
        const { stdout } = await run('route', ['-n', 'get', 'default'], { timeout: 3000, maxBuffer: 65536 });
        const gw = (/gateway:\s*(\S+)/.exec(stdout) || [])[1]; const dev = (/interface:\s*(\S+)/.exec(stdout) || [])[1];
        if (gw) routes = [{ gateway: gw, adapter: adapters.find((a) => a.name === dev) || null, metric: 0 }];
      }
    } catch { /* sem rota padrão conhecida */ }
    return { adapters, routes };
  }
  // A placa que tem este endereço.
  function adapterFor(ip, adapters) {
    if (!ip) return null;
    const plain = String(ip).replace(/^::ffff:/i, '').replace(/%.*$/, '');
    for (const [name, list] of Object.entries(interfaces())) {
      if ((list || []).some((a) => a.address === plain)) return adapters.find((a) => a.name === name) || { name, description: '' };
    }
    return null;
  }
  async function trace() {
    try {
      const { stdout } = platform === 'win32'
        ? await run('tracert', ['-d', '-h', '4', '-w', '700', '1.1.1.1'], { timeout: 14000, maxBuffer: 65536, windowsHide: true, encoding: 'latin1' })
        : await run('traceroute', ['-n', '-m', '4', '-q', '1', '-w', '1', '1.1.1.1'], { timeout: 9000, maxBuffer: 65536 });
      return parseTrace(stdout);
    } catch (err) { return err?.stdout ? parseTrace(err.stdout) : null; }
  }
  async function netcheck() {
    try {
      const { stdout } = await run(tailscale, ['netcheck', '--format=json'], { timeout: 12000, maxBuffer: 256 * 1024, windowsHide: true });
      const d = JSON.parse(stdout);
      const bool = (v) => (typeof v === 'boolean' ? v : null);
      const global = typeof d.GlobalV4 === 'string' ? d.GlobalV4.replace(/:\d+$/, '') : null;
      return { UDP: bool(d.UDP), IPv4: bool(d.IPv4), IPv6: bool(d.IPv6), MappingVariesByDestIP: bool(d.MappingVariesByDestIP),
        HairPinning: bool(d.HairPinning), UPnP: bool(d.UPnP), PMP: bool(d.PMP), PCP: bool(d.PCP),
        PreferredDERP: Number.isFinite(d.PreferredDERP) ? d.PreferredDERP : null, global };
    } catch { return null; }
  }

  async function inspect(origin) {
    let host = null;
    try { host = new URL(origin).hostname.replace(/^\[|\]$/g, ''); } catch { /* sem servidor */ }
    const [{ adapters, routes }, ts, hops, serverIp] = await Promise.all([
      adaptersAndRoutes(), netcheck(), trace(),
      host ? (net.isIP(host) ? host : lookup(host).then((r) => r.address).catch(() => null)) : null,
    ]);
    const vpns = [...new Set(adapters.map(vpnOf).filter(Boolean))];
    // A internet: por qual placa sai um pacote para fora.
    const internetSource = await sourceFor('1.1.1.1');
    const internetAdapter = adapterFor(internetSource, adapters);
    const internetVpn = vpnOf(internetAdapter);
    // O servidor: por qual placa e com que tipo de endereço.
    const serverClass = serverIp ? ipClass(serverIp) : null;
    const serverAdapter = serverIp && serverClass !== 'loopback' ? adapterFor(await sourceFor(serverIp), adapters) : null;
    let serverVpn = vpnOf(serverAdapter);
    if (!serverVpn && serverClass === 'cgnat' && ts) serverVpn = 'Tailscale';
    const server = !serverIp ? null : {
      via: serverClass === 'loopback' ? 'local' : serverVpn ? 'vpn' : ['lan', 'link'].includes(serverClass) ? 'lan' : serverClass === 'cgnat' ? 'vpn' : 'internet',
      vpn: serverVpn || (serverClass === 'cgnat' ? 'VPN' : null),
    };
    // O roteador da casa: o da rota padrão que não é de VPN, com a menor métrica.
    const home = routes.filter((r) => r.gateway && r.gateway !== '0.0.0.0' && !vpnOf(r.adapter)).sort((a, b) => (a.metric || 0) - (b.metric || 0))[0] || null;
    const homeSource = home ? await sourceFor(home.gateway) : null;
    const [up, pmp] = internetVpn ? [null, null] : await Promise.all([
      upnp({ localIp: v4(homeSource) ? homeSource : null }).catch(() => null),
      home ? natpmp(home.gateway).catch(() => null) : null,
    ]);
    const wan = up?.wan || pmp?.wan || null;
    const verdict = natVerdict({ internetVpn, wan, wanSource: up?.wan ? 'upnp' : pmp?.wan ? 'natpmp' : null, global: ts?.global || null, trace: hops });
    return {
      vpns,
      internet: { via: internetVpn ? 'vpn' : 'direct', vpn: internetVpn },
      server,
      router: { upnp: up ? up.found : null, natpmp: pmp ? pmp.found : null, wan: wan ? ipClass(wan) : null },
      trace: hops ? hops.map((h) => h.cls || '*') : null,
      ...verdict,
      tailscale: ts ? { ...ts, global: ts.global ? ipClass(ts.global) : null } : null,
    };
  }

  // Para cada endereço local, a VPN da placa; para cada endereço remoto do Tailscale, por onde a
  // ligação vai agora (tailscale ping).
  async function peers({ locals = [], remotes = [] } = {}) {
    const { adapters } = await adaptersAndRoutes();
    const out = { locals: {}, remotes: {} };
    for (const ip of locals) out.locals[ip] = { vpn: vpnOf(adapterFor(ip, adapters)) };
    const tsIps = remotes.filter((ip) => ipClass(ip) === 'cgnat').slice(0, 6);
    await Promise.all(tsIps.map(async (ip) => {
      let output = '';
      try { output = (await run(tailscale, ['ping', '--c', '3', '--timeout', '2s', ip], { timeout: 9000, maxBuffer: 16384, windowsHide: true })).stdout; }
      catch (err) { output = err?.stdout || ''; }
      const m = parsePing(output);
      if (!m.samples.length) { out.remotes[ip] = { vpn: null, route: null }; return; }
      const last = /\bvia (\S+?) in /.exec(String(output).trim().split(/\r?\n/).filter((l) => /\bvia\b/.test(l)).pop() || '');
      const where = last && m.route === 'direct' ? ipClass(last[1].replace(/:\d+$/, '').replace(/^\[|\]$/g, '')) : null;
      out.remotes[ip] = { vpn: 'Tailscale', route: m.route, relay: m.relay, ms: m.latency?.p50 ?? null, lan: where === 'lan' };
    }));
    return out;
  }
  // Os endereços por onde o vídeo passa, para as sondas do monitoramento (monitor.js): só dentro do
  // app, nunca para a página. isp: o primeiro salto depois do roteador.
  async function targets(origin) {
    let host = null;
    try { host = new URL(origin).hostname.replace(/^\[|\]$/g, ''); } catch { /* sem servidor */ }
    const [{ adapters, routes }, hops, serverIp] = await Promise.all([
      adaptersAndRoutes(), trace(), host ? (net.isIP(host) ? host : lookup(host).then((r) => r.address).catch(() => null)) : null,
    ]);
    const home = routes.filter((r) => r.gateway && r.gateway !== '0.0.0.0' && !vpnOf(r.adapter)).sort((a, b) => (a.metric || 0) - (b.metric || 0))[0] || null;
    const gateway = home?.gateway || null;
    const isp = (hops || []).find((h) => h.ip && h.ip !== gateway && ipClass(h.ip) !== 'lan')?.ip || null;
    return { gateway, isp, server: serverIp && ipClass(serverIp) !== 'loopback' ? serverIp : null,
      nic: home?.adapter ? { name: home.adapter.name, index: home.adapter.index || null } : null,
      serverVpn: serverIp ? vpnOf(adapterFor(await sourceFor(serverIp), adapters)) : null };
  }
  return { inspect, peers, targets };
}

module.exports = { createNetPath, ipClass, vpnOf, parseTrace, parseIgd, parseNatPmp, natVerdict };

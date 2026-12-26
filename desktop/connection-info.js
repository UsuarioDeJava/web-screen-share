// O PC visto pelo teste de conexão (Configurações › Conexão): sistema, processador, memória,
// bateria, as placas de rede ligadas (cabo ou Wi-Fi, velocidade do link, se é virtual como a
// do Tailscale), o sinal do Wi-Fi e o caminho até o servidor sem o navegador no meio (o tempo
// do DNS e da conexão TCP). Nada de endereço IP, MAC, nome da rede ou do PC.
//   createConnectionInfo({ run, platform, lookup, connect, onBattery, resolveProxy }) -> { inspect(origin) }
//   parseNetsh(texto) e parseAdapters(json) para os testes.
require('./shared/i18n'); // __ e __n (textos traduzidos)
const os = require('node:os');
const dns = require('node:dns');
const net = require('node:net');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const round = (n, d = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
function stats(list) {
  const v = list.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const at = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  return { min: round(v[0]), p50: round(at(0.5)), max: round(v[v.length - 1]), samples: v.length };
}

// "netsh wlan show interfaces" em inglês ou português (a saída vem na página de código do
// console, então os acentos podem vir trocados: os nomes casam sem depender deles).
function parseNetsh(text) {
  const t = String(text || '');
  const pick = (re) => { const m = re.exec(t); return m ? m[1].trim() : null; };
  const state = pick(/^\s*(?:State|Estado)\s*:\s*(.+)$/im);
  if (!state || !/connected|conectad/i.test(state) || /disconnected|desconectad/i.test(state)) return null;
  const num = (re) => { const v = pick(re); const n = v == null ? NaN : Number(v.replace(',', '.')); return Number.isFinite(n) ? n : null; };
  return {
    radio: pick(/^\s*(?:Radio type|Tipo de r.{1,2}dio)\s*:\s*(.+)$/im),
    band: pick(/^\s*(?:Band|Banda)\s*:\s*(.+)$/im),
    channel: num(/^\s*(?:Channel|Canal)\s*:\s*(\d+)/im),
    receiveMbps: num(/^\s*(?:Receive rate|Taxa de recep.{1,4}o)\s*\(Mbps\)\s*:\s*([\d.,]+)/im),
    transmitMbps: num(/^\s*(?:Transmit rate|Taxa de transmiss.{1,3}o)\s*\(Mbps\)\s*:\s*([\d.,]+)/im),
    signal: num(/^\s*(?:Signal|Sinal)\s*:\s*(\d+)\s*%/im),
  };
}
// Get-NetAdapter em JSON (um objeto ou uma lista): só o que diz o tipo e a velocidade.
function parseAdapters(json) {
  let list;
  try { list = JSON.parse(String(json || '').trim() || '[]'); } catch { return []; }
  if (!Array.isArray(list)) list = [list];
  const text = (v, n = 80) => (typeof v === 'string' ? v.slice(0, n) : null);
  return list.filter(Boolean).slice(0, 12).map((a) => ({
    name: text(a.Name, 40),
    description: text(a.InterfaceDescription),
    linkSpeed: text(a.LinkSpeed, 24),
    media: text(a.PhysicalMediaType, 40) || text(a.MediaType, 40),
    virtual: a.Virtual === true,
  }));
}

function createConnectionInfo({
  run = promisify(execFile), platform = process.platform, lookup = dns.promises.lookup,
  connect = (port, host) => net.connect({ port, host }), onBattery = () => null, resolveProxy = async () => null,
} = {}) {
  const powershell = (command) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
    { timeout: 6000, maxBuffer: 256 * 1024, windowsHide: true });
  async function adapters() {
    if (platform === 'win32') {
      try {
        const { stdout } = await powershell("Get-NetAdapter | Where-Object Status -eq 'Up' | Select-Object Name,InterfaceDescription,LinkSpeed,MediaType,PhysicalMediaType,Virtual | ConvertTo-Json -Compress");
        return parseAdapters(stdout);
      } catch { return null; }
    }
    // Fora do Windows: só os nomes das interfaces ligadas (sem velocidade).
    return Object.entries(os.networkInterfaces()).filter(([, list]) => list.some((a) => !a.internal))
      .slice(0, 12).map(([name]) => ({ name: name.slice(0, 40), description: null, linkSpeed: null, media: null, virtual: /^(tailscale|utun|tun|wg|docker|br-|veth)/i.test(name) }));
  }
  async function wifi() {
    if (platform !== 'win32') return null;
    try {
      const { stdout } = await run('netsh', ['wlan', 'show', 'interfaces'], { timeout: 5000, maxBuffer: 64 * 1024, windowsHide: true, encoding: 'latin1' });
      return parseNetsh(stdout);
    } catch { return null; }
  }
  // O Wi-Fi agora, com o ponto de acesso: só para o app notar a troca de um para outro (monitor.js).
  async function wifiNow() {
    if (platform !== 'win32') return null;
    try {
      const { stdout } = await run('netsh', ['wlan', 'show', 'interfaces'], { timeout: 4000, maxBuffer: 64 * 1024, windowsHide: true, encoding: 'latin1' });
      const info = parseNetsh(stdout);
      return info && { ...info, bssid: (/^\s*(?:AP )?BSSID\s*:\s*([0-9a-f:]{17})/im.exec(stdout) || [])[1] || null };
    } catch { return null; }
  }
  async function dnsTime(host) {
    if (net.isIP(host)) return { ms: 0, ip: true };
    const began = performance.now();
    try {
      const list = await Promise.race([lookup(host, { all: true }), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000))]);
      return { ms: round(performance.now() - began), v4: list.filter((a) => a.family === 4).length, v6: list.filter((a) => a.family === 6).length };
    } catch (err) { return { ms: round(performance.now() - began), error: err.code || err.message }; }
  }
  // A conexão TCP até a porta do servidor, três vezes: o tempo de ida e volta da rede, sem
  // TLS nem HTTP.
  async function tcpTime(host, port) {
    const samples = [];
    let error = null;
    for (let i = 0; i < 3; i += 1) {
      const began = performance.now();
      // eslint-disable-next-line no-await-in-loop
      const ok = await new Promise((resolve) => {
        const sock = connect(port, host);
        const timer = setTimeout(() => { sock.destroy(); error = 'timeout'; resolve(false); }, 4000);
        sock.once('connect', () => { clearTimeout(timer); sock.destroy(); resolve(true); });
        sock.once('error', (err) => { clearTimeout(timer); error = err.code || err.message; resolve(false); });
      });
      if (ok) samples.push(performance.now() - began);
    }
    return { ...stats(samples), ...(samples.length ? {} : { error }) };
  }

  async function inspect(origin) {
    let url;
    try { url = new URL(origin); } catch { return { error: __('Endereço do servidor inválido.') }; }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80);
    const [adapterList, wifiInfo, dnsInfo, proxy] = await Promise.all([adapters(), wifi(), dnsTime(host), resolveProxy(origin).catch(() => null)]);
    const tcp = await tcpTime(host, port);
    const cpus = os.cpus();
    return {
      os: { platform, release: os.release(), arch: os.arch(), version: typeof os.version === 'function' ? os.version().slice(0, 80) : null },
      cpu: { model: cpus[0]?.model?.trim().slice(0, 80) || null, cores: cpus.length },
      memory: { totalMiB: Math.round(os.totalmem() / 1048576), freeMiB: Math.round(os.freemem() / 1048576) },
      onBattery: onBattery(),
      adapters: adapterList,
      wifi: wifiInfo,
      dns: dnsInfo,
      tcp,
      proxy: proxy == null ? null : /^DIRECT$/i.test(String(proxy).trim()) ? 'direto' : 'proxy', // i18n-ok
    };
  }
  return { inspect, wifi: wifiNow };
}

module.exports = { createConnectionInfo, parseNetsh, parseAdapters };

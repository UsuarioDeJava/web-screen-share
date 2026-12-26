// As sondas de rede do monitoramento que a administração liga (monitor.js): ping contínuo até o
// roteador, a operadora e o servidor, pacotes pequenos pelo mesmo caminho do vídeo (STUN, UDP) e os
// contadores da placa de rede. Os endereços ficam aqui dentro: para fora vão só os números.
//   createPing({ target, spawn, platform, onResult(at, ms|null) }) -> { stop }
//   createStunProbe({ host, port, onSecond({ at, sent, lost, min, avg, max }) }) -> { stop }
//   createNicCounters({ index, name, spawn, platform, onSample({ at, ...}) }) -> { stop }
const crypto = require('node:crypto');
const dgram = require('node:dgram');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn: spawnProcess } = require('node:child_process');

const PING_ROUND = 600; // cada processo de ping vive isto: se o app cair, ele não fica para sempre
const COOKIE = 0x2112a442;
const round = (n, d = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
const system32 = (file) => path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', file);

// Uma linha do ping (Windows em qualquer língua, ou Linux): o tempo em ms, null sem resposta, ou
// undefined se a linha não é de um ping. started: já passou o cabeçalho.
function parsePingLine(line, started) {
  const text = String(line || '').trim();
  if (!text || !started) return undefined;
  const m = /[=<]\s*(\d+(?:[.,]\d+)?)\s*ms/i.exec(text);
  if (m) return Number(m[1].replace(',', '.'));
  return null;
}
function lines(stream, onLine) {
  let rest = '';
  stream.setEncoding('latin1');
  stream.on('data', (chunk) => {
    const parts = (rest + chunk).split(/\r?\n/);
    rest = parts.pop().slice(-4096);
    for (const line of parts) onLine(line);
  });
}

function createPing({ target, spawn = spawnProcess, platform = process.platform, onResult, now = Date.now }) {
  let child = null, stopped = false, timer = null, fails = 0;
  function run() {
    if (stopped) return;
    const [file, args] = platform === 'win32' ? [system32('PING.EXE'), ['-n', String(PING_ROUND), '-w', '1000', target]]
      : platform === 'darwin' ? ['/sbin/ping', ['-n', '-c', String(PING_ROUND), target]] : ['ping', ['-n', '-O', '-c', String(PING_ROUND), target]];
    let started = false, count = 0;
    const began = now();
    try { child = spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { child = null; return; }
    const mine = child;
    lines(child.stdout, (line) => {
      if (stopped || mine !== child) return;
      // A primeira linha com texto é o cabeçalho; depois da última resposta vem o resumo.
      if (!started) { if (line.trim()) started = true; return; }
      if (count >= PING_ROUND) return;
      const ms = parsePingLine(line, true);
      if (ms === undefined) return;
      count += 1;
      // A linha de "sem resposta" sai um segundo depois do envio.
      onResult(ms === null ? now() - 1000 : now() - Math.round(ms), ms);
    });
    const again = () => {
      if (stopped || mine !== child) return;
      child = null;
      // Um ping que nem começa (bloqueado, sem o programa) não fica tentando sem parar.
      fails = now() - began < 5000 ? fails + 1 : 0;
      if (fails < 4) { timer = setTimeout(run, fails ? 5000 : 0); timer.unref?.(); }
    };
    child.once('error', again);
    child.once('exit', again);
  }
  run();
  return { stop() { stopped = true; clearTimeout(timer); try { child?.kill(); } catch { /* já saiu */ } child = null; } };
}

// Um pedido STUN (Binding) a cada 100 ms até o TURN do servidor, por onde o vídeo passa. Cada
// segundo sai com quantos foram e quantos ficaram sem resposta.
function createStunProbe({ host, port, onSecond, every = 100, timeout = 1500, now = Date.now, socket = (type) => dgram.createSocket(type) }) {
  const pending = new Map(); // id -> { at, second }
  const seconds = new Map(); // segundo -> { sent, lost, times }
  let closed = false;
  const sock = socket(net.isIPv6(host) ? 'udp6' : 'udp4');
  const second = (n) => { let s = seconds.get(n); if (!s) seconds.set(n, s = { sent: 0, lost: 0, times: [] }); return s; };
  sock.on('error', () => {});
  sock.on('message', (msg) => {
    if (msg.length < 20 || msg.readUInt32BE(4) !== COOKIE) return;
    const id = msg.toString('hex', 8, 20), p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    second(p.second).times.push(performance.now() - p.mono);
  });
  const timer = setInterval(() => {
    const at = now(), id = crypto.randomBytes(12), packet = Buffer.alloc(20);
    packet.writeUInt16BE(1, 0); packet.writeUInt32BE(COOKIE, 4); id.copy(packet, 8);
    const n = Math.floor(at / 1000);
    second(n).sent += 1;
    pending.set(id.toString('hex'), { at, mono: performance.now(), second: n });
    try { sock.send(packet, port, host, () => {}); } catch { /* sem rede: conta como perdido */ }
    for (const [key, p] of pending) { if (at - p.at < timeout) break; pending.delete(key); second(p.second).lost += 1; }
    for (const [key, s] of seconds) {
      if (key * 1000 + 1000 + timeout > at) break;
      seconds.delete(key);
      const t = s.times;
      onSecond({ at: key * 1000, sent: s.sent, lost: s.lost, min: t.length ? round(Math.min(...t)) : null, avg: t.length ? round(t.reduce((a, b) => a + b, 0) / t.length) : null, max: t.length ? round(Math.max(...t)) : null });
    }
  }, every);
  timer.unref?.();
  return { stop() { if (closed) return; closed = true; clearInterval(timer); try { sock.close(); } catch { /* já fechado */ } } };
}

// O que a placa de rede (de todos os programas) e o sistema contaram no último segundo.
const NIC_FIELDS = ['up', 'down', 'upk', 'dpk', 'odisc', 'oerr', 'idisc', 'ierr', 'tcpout', 'tcpagain', 'udpout', 'udpin', 'udpdisc', 'udperr'];
const psLoop = (index, pid) => [
  `$i=${Number(index) || 0};$p=${Number(pid) || 0}`,
  'function nic { [Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { try { $_.GetIPProperties().GetIPv4Properties().Index -eq $i } catch { $false } } | Select-Object -First 1 }',
  '$a=nic;$g=[Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties()',
  'while($true){'
  + 'try{$null=[Diagnostics.Process]::GetProcessById($p)}catch{exit};'
  + 'try{$s=$a.GetIPStatistics();$t=$g.GetTcpIPv4Statistics();$u=$g.GetUdpIPv4Statistics();'
  + "[Console]::Out.WriteLine((@($s.BytesSent,$s.BytesReceived,$s.UnicastPacketsSent,$s.UnicastPacketsReceived,$s.OutgoingPacketsDiscarded,$s.OutgoingPacketsWithErrors,$s.IncomingPacketsDiscarded,$s.IncomingPacketsWithErrors,$t.SegmentsSent,$t.SegmentsResent,$u.DatagramsSent,$u.DatagramsReceived,$u.IncomingDatagramsDiscarded,$u.IncomingDatagramsWithErrors) -join ','));"
  + '[Console]::Out.Flush()}catch{$a=nic};'
  + 'Start-Sleep -Milliseconds 1000}',
].join('\n');

// Linux: os mesmos números, de /proc.
function readProc(name, read = (file) => fs.readFileSync(file, 'utf8')) {
  const row = read('/proc/net/dev').split('\n').map((l) => l.trim().split(/:\s*/)).find((p) => p.length === 2 && p[0] === name)?.[1].split(/\s+/).map(Number);
  if (!row) return null;
  const table = {};
  const snmp = read('/proc/net/snmp').split('\n');
  for (let i = 0; i + 1 < snmp.length; i += 2) {
    const keys = snmp[i].split(' '), values = snmp[i + 1].split(' ');
    table[keys[0]] = Object.fromEntries(keys.slice(1).map((k, n) => [k, Number(values[n + 1])]));
  }
  const tcp = table['Tcp:'] || {}, udp = table['Udp:'] || {};
  return [row[8], row[0], row[9], row[1], row[11], row[10], row[3], row[2], tcp.OutSegs, tcp.RetransSegs, udp.OutDatagrams, udp.InDatagrams, udp.RcvbufErrors, udp.InErrors];
}

// A diferença entre duas leituras: bytes viram KB; um contador que voltou a zero não vale.
function nicDelta(before, after) {
  if (!before || !after) return null;
  return after.map((v, i) => { const d = v - before[i]; return !Number.isFinite(d) || d < 0 ? null : i < 2 ? round(d / 1024) : d; });
}

function createNicCounters({ index, name, onSample, spawn = spawnProcess, platform = process.platform, now = Date.now, read = readProc }) {
  let last = null, child = null, timer = null, stopped = false;
  const got = (values) => {
    const row = nicDelta(last, values);
    last = values;
    if (row && !stopped) onSample(now(), row);
  };
  if (platform === 'win32' && index) {
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', psLoop(index, process.pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      child.on('error', () => {});
      lines(child.stdout, (line) => { const values = line.trim().split(',').map(Number); if (values.length === NIC_FIELDS.length && values.every(Number.isFinite)) got(values); });
    } catch { child = null; }
  } else if (platform === 'linux' && name) {
    timer = setInterval(() => { try { const values = read(name); if (values) got(values); } catch { /* sem /proc */ } }, 1000);
    timer.unref?.();
  }
  return { stop() { stopped = true; clearInterval(timer); try { child?.kill(); } catch { /* já saiu */ } child = null; } };
}

module.exports = { createPing, createStunProbe, createNicCounters, parsePingLine, nicDelta, readProc, psLoop, NIC_FIELDS };

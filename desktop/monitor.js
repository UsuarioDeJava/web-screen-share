// O PC de quem transmite no monitoramento que a administração liga (server/monitor.js): de segundo em
// segundo, o repasse da transmissão (relay-meter.js), as sondas da rede (net-probe.js), a placa de
// rede, o Wi-Fi, o processador e a placa de vídeo, e as linhas do log do app sobre transmissão,
// conexão e erros. A sala pede, lê de poucos em poucos segundos e manda ao servidor. Nada de
// endereço IP, nome de rede, título de janela ou arquivo.
//   createMonitor({ relays, targets, info, activity, metrics, gpu, wifi, ... }) -> { start(options), read(), stop(), active(), log() }
//   read() -> { series: { nome: { f: [campos], r: [[hora, ...valores]] } }, events: [[hora, tipo, texto]], info }
const os = require('node:os');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const { FIELDS: RELAY_FIELDS } = require('./relay-meter');
const { createPing, createStunProbe, createNicCounters, NIC_FIELDS } = require('./net-probe');

const KEEP = 900; // linhas guardadas por série enquanto a sala não lê (15 min sem conexão)
const IDLE = 20 * 60000; // sem ninguém lendo por este tempo, desliga sozinho
const PC_FIELDS = ['cpu', 'core', 'free', 'lag', 'appcpu', 'gpucpu', 'pagecpu'];
const WIFI_FIELDS = ['signal', 'rx', 'tx', 'channel'];
const GPU_FIELDS = ['enc', 'sessions', 'fps', 'ms', 'memfree'];
// As linhas do log que interessam: sem quem entrou e saiu, sem chat e sem o que é do PC da pessoa.
const LOG_CATEGORIES = new Set(['stream', 'connection', 'error', 'control']);

// Uma linha do log sem o que é da pessoa: pastas, arquivos, endereços e o que está entre aspas.
function cleanLine(text) {
  return String(text || '')
    .replace(/\b[a-z]+:\/\/[^\s"'<>]+/gi, '[endereço]')
    .replace(/(?:[A-Za-z]:\\|\\\\)[^\n"'<>|]*?(?=(?:\s*[(;,]|\.\s|\.$|$))/g, '[pasta]')
    .replace(/(^|[\s(])\/(?:home|Users|root|tmp|mnt|media)\/[^\s"')]+/g, '$1[pasta]')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '[ip]')
    .replace(/(?<![\w:])(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4}(?![\w:])/gi, '[ip]')
    .replace(/[“"«][^”"»]{1,200}[”"»]/g, '"…"')
    .slice(0, 400);
}

function createMonitor({ relays = [], targets = async () => ({}), info = async () => null, activity = null, metrics = () => [], gpu = null, wifi = async () => null,
  now = Date.now, every = 1000, probes = { createPing, createStunProbe, createNicCounters }, cpus = () => os.cpus(), freemem = () => os.freemem() } = {}) {
  let run = null;

  function series(r, name, fields) {
    let s = r.series.get(name);
    if (!s) r.series.set(name, s = { f: fields, r: [] });
    return s.r;
  }
  function row(r, name, fields, at, values) {
    if (r !== run) return;
    const rows = series(r, name, fields);
    rows.push([Math.round(at), ...values.map((v) => (Number.isFinite(v) ? v : null))]);
    if (rows.length > KEEP) rows.splice(0, rows.length - KEEP);
  }
  function event(r, type, text, at = now()) {
    if (r !== run) return;
    r.events.push([Math.round(at), type, text]);
    if (r.events.length > KEEP) r.events.shift();
  }

  function readCpu(r) {
    const list = cpus().map((c) => ({ idle: c.times.idle, all: Object.values(c.times).reduce((a, b) => a + b, 0) }));
    const prev = r.cpu;
    r.cpu = list;
    if (!prev || prev.length !== list.length) return [null, null];
    const use = list.map((c, i) => { const all = c.all - prev[i].all; return all > 0 ? 100 * (1 - (c.idle - prev[i].idle) / all) : 0; });
    return [use.reduce((a, b) => a + b, 0) / use.length, Math.max(...use)].map((v) => Math.round(v));
  }

  function tick(r) {
    if (r !== run) return;
    const at = now();
    if (at - r.readAt > IDLE) { stop(); return; }
    r.n += 1;
    for (const [name, relay] of relays) {
      let m = null;
      try { m = relay.measured(); } catch { /* o repasse está fechando */ }
      const before = r.relay.get(name);
      if (!m) { if (before) { r.relay.delete(name); event(r, 'relay-off', name); } continue; }
      // A fonte, o codec, o estado e o tipo do caminho: um evento quando mudam.
      const key = [m.source, m.codec, m.state, m.route].join('|');
      if (before !== key) { r.relay.set(name, key); event(r, 'relay', `${m.source} · ${m.codec || '?'} · ${m.state || '?'} · ${m.route || '?'}`); }
      row(r, `relay.${name}`, RELAY_FIELDS, at, m.row);
    }
    const [cpu, core] = readCpu(r);
    const lag = Math.round(r.lag.max / 1e6);
    r.lag.reset();
    let app = [null, null, null];
    if (r.n % 5 === 0) {
      const sum = (type) => Math.round((r.metrics || []).filter((m) => m.type === type).reduce((a, m) => a + (Number(m.cpu?.percentCPUUsage) || 0), 0));
      try { r.metrics = metrics(); app = [sum('Browser'), sum('GPU'), sum('Tab')]; /* i18n-ok */ } catch { /* sem as métricas */ }
    }
    row(r, 'pc', PC_FIELDS, at, [cpu, core, Math.round(freemem() / 1048576), lag, ...app]);
    if (r.n % 5 === 1) void readWifi(r);
    if (gpu && r.n % 5 === 3) void readGpu(r);
  }
  async function readWifi(r) {
    if (r.wifiBusy || r.wifiOff > now()) return;
    r.wifiBusy = true;
    const w = await wifi().catch(() => null);
    r.wifiBusy = false;
    // Sem Wi-Fi ligado: confere de novo de minuto em minuto.
    if (!w) { r.wifiOff = now() + 60000; return; }
    // Trocou de ponto de acesso (o nome e o endereço dele não saem daqui).
    if (r.bssid && w.bssid && r.bssid !== w.bssid) event(r, 'wifi-roam', '');
    r.bssid = w.bssid || r.bssid;
    const kind = [w.radio, w.band].filter(Boolean).join(' · ');
    if (kind && kind !== r.wifiKind) { r.wifiKind = kind; event(r, 'wifi', kind); }
    row(r, 'wifi', WIFI_FIELDS, now(), [w.signal, w.receiveMbps, w.transmitMbps, w.channel]);
  }
  async function readGpu(r) {
    if (r.gpuBusy || r.gpuOff) return;
    r.gpuBusy = true;
    const g = await gpu.read().catch(() => null);
    r.gpuBusy = false;
    if (!g?.available) { r.gpuOff = true; return; }
    const d = g.devices[0];
    if (d) row(r, 'gpu', GPU_FIELDS, g.sampledAt, [d.encoderUtilization, d.encoderSessions, d.encoderAverageFps, d.encoderLatencyMs, d.memoryFreeMiB]);
  }
  function readLog(r) {
    if (r !== run || !activity) return;
    const changes = activity.changes(r.cursor);
    if (!changes.reset || !r.cursor) for (const line of r.cursor ? changes.rows : []) if (LOG_CATEGORIES.has(line.category)) event(r, `log-${line.level}`, cleanLine(line.safe ?? line.message), Date.parse(line.at));
    r.cursor = { epoch: changes.epoch, lastId: changes.lastId };
  }

  // probe: { host, port } do TURN do servidor, para as sondas UDP. O resto o app descobre.
  async function start({ origin, probe = null } = {}) {
    if (run) { run.readAt = now(); return true; }
    const r = run = { n: 0, readAt: now(), series: new Map(), events: [], info: null, relay: new Map(), lag: monitorEventLoopDelay({ resolution: 10 }), probes: [], cursor: null, wifiOff: 0 };
    r.lag.enable();
    for (const [, relay] of relays) relay.measure(true);
    readLog(r);
    r.unlisten = activity?.subscribe(() => readLog(r)) || null;
    readCpu(r);
    r.timer = setInterval(() => tick(r), every);
    r.timer.unref?.();
    void Promise.resolve(info()).then((v) => { if (r === run) r.info = v; }, () => {});
    let t = {};
    try { t = await targets(origin) || {}; } catch { /* sem as rotas: fica sem o ping */ }
    if (r !== run) return false;
    const add = (make) => { try { r.probes.push(make()); } catch { /* esta sonda não liga */ } };
    for (const [name, target] of [['gateway', t.gateway], ['isp', t.isp], ['server', t.server]]) {
      if (target) add(() => probes.createPing({ target, onResult: (at, ms) => row(r, `ping.${name}`, ['ms'], at, [ms]) }));
    }
    if (t.server && probe) {
      add(() => probes.createStunProbe({ host: t.server, port: probe.port, onSecond: (s) => row(r, 'udp', ['sent', 'lost', 'min', 'avg', 'max'], s.at, [s.sent, s.lost, s.min, s.avg, s.max]) }));
    }
    if (t.nic) add(() => probes.createNicCounters({ ...t.nic, onSample: (at, values) => row(r, 'nic', NIC_FIELDS, at, values) }));
    event(r, 'probes', ['gateway', 'isp', 'server'].filter((k) => t[k]).join(', ') + (t.serverVpn ? ` · ${t.serverVpn}` : ''));
    return true;
  }
  function read() {
    const r = run;
    if (!r) return null;
    r.readAt = now();
    const out = { series: Object.fromEntries([...r.series].filter(([, s]) => s.r.length)), events: r.events, info: r.info };
    r.series = new Map(); r.events = []; r.info = null;
    return out;
  }
  function stop() {
    const r = run;
    if (!r) return;
    run = null;
    clearInterval(r.timer);
    r.lag.disable();
    r.unlisten?.();
    for (const p of r.probes) p.stop();
    for (const [, relay] of relays) relay.measure(false);
  }
  // O log do app para a administração: as mesmas linhas do arquivo exportado, sem as da pessoa.
  function log() {
    if (!activity) return null;
    const pick = (rows) => rows.filter((line) => LOG_CATEGORIES.has(line.category) || line.category === 'system').map((line) => ({ at: line.at, level: line.level, category: line.category, message: cleanLine(line.safe ?? line.message) }));
    const data = activity.exported();
    return { exportedAt: new Date().toISOString(), version: data.version, startedAt: data.startedAt, omitted: data.omitted, rows: pick(data.rows),
      previous: data.previous ? { startedAt: data.previous.startedAt, savedAt: data.previous.savedAt, version: data.previous.version, closed: data.previous.closed, rows: pick(data.previous.rows) } : null };
  }
  return { start, read, stop, active: () => Boolean(run), log };
}

module.exports = { createMonitor, cleanLine, PC_FIELDS, WIFI_FIELDS, GPU_FIELDS };

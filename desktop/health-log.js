// Pistas pra travamentos no log do app: a placa de vídeo no início, o uso de processador e
// memória de cada parte do app de tempos em tempos (e logo quando algo foge do normal), e
// quando o próprio relógio do app atrasa (o PC ou o app ficaram parados).
require('./shared/i18n'); // __ e __n (textos traduzidos)
const os = require('node:os');

const VENDORS = { 0x10de: 'NVIDIA', 0x1002: 'AMD', 0x8086: 'Intel', 0x1414: __('Microsoft') };
const TYPES = { get Browser() { return __('principal'); }, GPU: 'GPU', get Tab() { return __('interface'); }, get Utility() { return __('serviço'); }, Zygote: 'zygote', Sandbox: 'sandbox' };
const SAMPLE_EVERY = 30000;
const QUIET_EVERY = 10 * 60000;

const mb = (kilobytes) => Math.round((kilobytes || 0) / 1024);
const size = (megabytes) => (megabytes >= 1024 ? `${WssI18n.number(megabytes / 1024, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GB` : `${megabytes} MB`);
const hex = (value) => `0x${Number(value || 0).toString(16).padStart(4, '0')}`;

function describeGpu(info, features = {}, crashed = false) {
  const devices = (info?.gpuDevice || []).slice(0, 4).map((d) => `${VENDORS[d.vendorId] || hex(d.vendorId)} ${hex(d.deviceId)}`
    + `${d.driverVersion ? `, driver ${d.driverVersion}` : ''}${d.active ? ` (${__('em uso')})` : ''}`);
  const vars = { gpu: devices.join('; ') || __('não informada'), decode: features.video_decode || '?', encode: features.video_encode || '?', compositing: features.gpu_compositing || '?' };
  return crashed ? __('Placa de vídeo depois da queda: decodificação {decode} · codificação {encode} · composição {compositing}.', vars)
    : __('Placa de vídeo: {gpu} · decodificação {decode} · codificação {encode} · composição {compositing}.', vars);
}

// Junta os processos do Electron por tipo: "GPU 12% · 350 MB; interface 8% · 420 MB; ...".
function summarize(metrics) {
  const groups = new Map();
  let total = 0;
  let busiest = 0;
  for (const m of metrics || []) {
    const name = m.type === 'Utility' && m.serviceName ? m.serviceName.replace(/^.*\./, '') : (TYPES[m.type] || m.type);
    const group = groups.get(name) || { cpu: 0, memory: 0, count: 0 };
    const cpu = Number(m.cpu?.percentCPUUsage) || 0;
    const memory = mb(m.memory?.workingSetSize);
    group.cpu += cpu; group.memory += memory; group.count++;
    groups.set(name, group);
    total += memory;
    busiest = Math.max(busiest, cpu);
  }
  const parts = [...groups.entries()].sort((a, b) => b[1].memory - a[1].memory).slice(0, 6)
    .map(([name, g]) => `${name}${g.count > 1 ? ` (${g.count})` : ''} ${Math.round(g.cpu)}% · ${size(g.memory)}`);
  return { text: parts.join('; '), total, busiest };
}

function createHealthLog({ app, log, sampleEvery = SAMPLE_EVERY, quietEvery = QUIET_EVERY, tick = 1000, stallAfter = 4000, now = Date.now }) {
  let timer = null;
  let expected = 0;
  let lastSample = 0;
  let lastLogged = 0;
  let loggedTotal = 0;

  function machine() {
    const free = Math.round(os.freemem() / 1048576);
    const all = Math.round(os.totalmem() / 1048576);
    return { free, all, text: __('PC com {free} livres de {total}', { free: size(free), total: size(all) }) };
  }

  function sample(reason) {
    let metrics;
    try { metrics = app.getAppMetrics(); } catch { return; }
    const usage = summarize(metrics);
    const pc = machine();
    const at = now();
    const unusual = usage.busiest >= 60 || usage.total >= 3072 || pc.free < pc.all * 0.08 || usage.total - loggedTotal >= 600;
    if (!reason && !unusual && at - lastLogged < quietEvery) return;
    lastLogged = at;
    loggedTotal = usage.total;
    log('system', `${reason ? `${reason}. ` : ''}${__('Uso do app: {usage}; total {total} · {pc}.', { usage: usage.text, total: size(usage.total), pc: pc.text })}`, reason || unusual ? 'warn' : 'info');
  }

  function loop() {
    const at = now();
    // O intervalo é de 1 s: chegar muito depois disso quer dizer que nem o processo
    // principal do app conseguiu rodar (o PC inteiro travou, ou o app).
    const late = at - expected;
    if (expected && late >= stallAfter) sample(__('O app ficou {seconds} s sem conseguir rodar', { seconds: WssI18n.number(late / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }));
    expected = at + tick;
    if (at - lastSample >= sampleEvery) { lastSample = at; sample(); }
  }

  return {
    async start() {
      try {
        const features = app.getGPUFeatureStatus();
        let info = null;
        let wait;
        try { info = await Promise.race([app.getGPUInfo('basic'), new Promise((resolve) => { wait = setTimeout(resolve, 3000); })]); }
        finally { clearTimeout(wait); }
        log('system', describeGpu(info, features));
      } catch {}
      try { app.getAppMetrics(); } catch {} // a primeira leitura de CPU sempre vem zerada
      lastSample = lastLogged = now();
      expected = now() + tick;
      timer = setInterval(loop, tick);
      timer.unref?.();
    },
    // Agora, com o motivo (a interface travou, o processo da placa caiu...).
    now(reason) { sample(reason); },
    gpu() { try { log('system', describeGpu(null, app.getGPUFeatureStatus(), true)); } catch {} },
    stop() { clearInterval(timer); timer = null; },
  };
}

module.exports = { createHealthLog, describeGpu, summarize };

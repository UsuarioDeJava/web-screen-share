// O que o monitoramento de uma transmissão (monitor.js) mostrou: acha as rajadas de perda até o
// servidor e, para cada uma, o que mais aconteceu no mesmo instante, do PC de quem transmite até o
// servidor. Só contas: recebe o registro montado e devolve o resumo.
//   summarize(registro) -> { seconds, lost, packets, lossPct, bursts: [{ at, ms, lost, cause, signs }], causes: { causa: quantas } }
// Causas: 'origin' (já chegou ao app faltando), 'app' (o app ou o PC travou), 'lan' (entre o PC e o
// roteador), 'internet' (do roteador ao servidor), 'upload' (o envio estava no limite), 'server'
// (o servidor não deu conta), 'peak' (só no pico do próprio vídeo) e 'unknown'.
const GAP = 2500; // ms: perdas mais perto que isso são a mesma rajada
const BEFORE = 2000, AFTER = 1500; // o que conta como "no mesmo instante"

const median = (list) => { const v = list.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : null; };
const high = (list, p = 0.95) => { const v = list.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(v.length * p))] : null; };
const sum = (list) => list.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
const max = (list) => list.reduce((a, b) => (Number.isFinite(b) && b > a ? b : a), 0);

// Uma série do registro como consulta: col('campo', de, até) -> valores naquele trecho.
function table(series) {
  if (!series || !series.r?.length) return null;
  const at = (name) => series.f.indexOf(name) + 1;
  return {
    rows: series.r,
    col(name, from = -Infinity, to = Infinity) {
      const i = at(name);
      if (!i) return [];
      return series.r.filter((r) => r[0] >= from && r[0] <= to).map((r) => r[i]);
    },
  };
}

// Um ping que nunca responde (bloqueado) não diz nada; um que responde quase sempre, sim.
function pingOf(series) {
  const t = table(series);
  if (!t) return null;
  const all = t.col('ms');
  const answered = all.filter(Number.isFinite);
  if (all.length < 20 || answered.length < all.length * 0.6) return null;
  const usual = median(answered);
  return { check(from, to) {
    const now = t.col('ms', from, to);
    if (!now.length) return null;
    const lost = now.filter((v) => !Number.isFinite(v)).length, worst = max(now);
    return { lost, of: now.length, worst, usual, bad: lost > 0 || worst > Math.max(usual * 4, usual + 40) };
  } };
}

function findBursts(main) {
  const bursts = [];
  for (const row of main.rows) {
    const lost = row[main.lostAt] || 0, broken = row[main.errAt] || 0;
    if (!(lost > 0) && !(broken > 0)) continue;
    const last = bursts.at(-1);
    if (last && row[0] - last.to <= GAP) { last.to = row[0]; last.lost += lost; last.broken += broken; last.peak = Math.max(last.peak, lost); } else bursts.push({ from: row[0], to: row[0], lost, broken, peak: lost });
  }
  return bursts;
}

function summarize(record) {
  const s = record.series || {};
  // A transmissão da pessoa que mais mandou (a tela; a câmera é a outra).
  const inbound = Object.keys(s).filter((k) => /^server\.in\d+$/.test(k)).sort((a, b) => sum(table(s[b])?.col('pk') || []) - sum(table(s[a])?.col('pk') || []));
  const seconds = Math.round((record.durationMs || 0) / 1000);
  const main = inbound.length ? table(s[inbound[0]]) : null;
  if (!main) return { seconds, stream: false, lost: 0, packets: 0, lossPct: 0, bursts: [], causes: {}, marks: [] };
  main.lostAt = s[inbound[0]].f.indexOf('lost') + 1; main.errAt = s[inbound[0]].f.indexOf('err') + 1;

  const sys = table(s['server.sys']), others = table(s['server.others']);
  const relay = table(s['target.relay.stream']) || table(s['target.relay.camera']);
  const pc = table(s['target.pc']), nic = table(s['target.nic']), udp = table(s['target.udp']);
  const pings = { gateway: pingOf(s['target.ping.gateway']), isp: pingOf(s['target.ping.isp']), server: pingOf(s['target.ping.server']) };
  const upUsual = nic ? high(nic.col('up'), 0.5) : null;
  const upTop = nic ? high(nic.col('up'), 0.98) : null;
  const udpAll = udp ? { sent: sum(udp.col('sent')), lost: sum(udp.col('lost')) } : null;
  const udpWorks = Boolean(udpAll && udpAll.sent > 100 && udpAll.lost < udpAll.sent * 0.5);
  const events = record.events || [];
  // Com quadro-chave a cada poucos segundos, sempre há um por perto: aí ele não explica nada.
  const keysRare = Boolean(relay) && sum(relay.col('keys')) * 10 < seconds;

  const bursts = findBursts(main).map((b) => {
    const from = b.from - BEFORE, to = b.to + AFTER, signs = {};
    // No servidor: o sistema jogou fora pacotes que tinham chegado, ou outra transmissão perdeu junto.
    if (sys) {
      const refused = sum(sys.col('rcvbuf', from, to)) + sum(sys.col('drops', from, to));
      if (refused) signs.serverRefused = refused;
      const loop = max(sys.col('loop', from, to)), cpu = max(sys.col('cpu', from, to));
      if (loop > 200) signs.serverLoopMs = Math.round(loop);
      if (cpu >= 90) signs.serverCpu = Math.round(cpu);
    }
    if (others) { const lost = sum(others.col('lost', from, to)); if (lost) signs.othersLost = lost; }
    if (relay) {
      const missing = sum(relay.col('ilost', from, to)), pause = max(relay.col('igap', from, to)), stuck = max(relay.col('ogap', from, to)), refused = sum(relay.col('ofail', from, to));
      if (missing) signs.originLost = missing;
      if (pause > 500) signs.originPauseMs = Math.round(pause);
      if (stuck > 500 && pause <= 500) signs.sendPauseMs = Math.round(stuck);
      if (refused) signs.sendRefused = refused;
      const keys = sum(relay.col('keys', from, b.to)), key = max(relay.col('keykb', from, b.to)), peak = max(relay.col('opeak', from, b.to)), usual = median(relay.col('opeak'));
      if (keys) signs.keyframes = { n: keys, kb: Math.round(key) };
      if (usual && peak > usual * 1.8) signs.peakKb = { now: Math.round(peak), usual: Math.round(usual) };
      const again = sum(relay.col('resent', from, to)), asked = sum(relay.col('nack', from, to));
      if (asked) signs.resend = { asked, sent: again };
      const rtt = max(relay.col('rtt', from, to)), rttUsual = median(relay.col('rtt'));
      if (rttUsual !== null && rtt > Math.max(rttUsual * 3, rttUsual + 60)) signs.rttMs = { now: Math.round(rtt), usual: Math.round(rttUsual) };
    }
    if (pc) {
      const lag = max(pc.col('lag', from, to)), cpu = max(pc.col('cpu', from, to));
      if (lag >= 200) signs.appLagMs = Math.round(lag);
      if (cpu >= 95) signs.pcCpu = Math.round(cpu);
    }
    if (nic) {
      const lost = sum(['odisc', 'oerr'].flatMap((k) => nic.col(k, from, to))), up = max(nic.col('up', from, to)), again = sum(nic.col('tcpagain', from, to)), usual = median(nic.col('tcpagain')) || 0;
      if (lost) signs.nicRefused = lost;
      // O envio do PC inteiro no topo do que ele fez em todo o registro, bem acima do normal.
      if (upTop && upUsual && up >= upTop * 0.97 && up > upUsual * 1.35) signs.uploadKbps = { now: Math.round(up * 8.192), usual: Math.round(upUsual * 8.192) };
      if (again > 5 && again > usual * 5) signs.otherTrafficLost = again;
    }
    for (const [name, ping] of Object.entries(pings)) { const p = ping?.check(from, to); if (p?.bad) signs[`${name}Ping`] = { lost: p.lost, of: p.of, worstMs: Math.round(p.worst), usualMs: Math.round(p.usual) }; } // i18n-ok
    if (udpWorks) { const sent = sum(udp.col('sent', from, to)), lost = sum(udp.col('lost', from, to)); if (lost) signs.probeLost = { lost, of: sent }; }
    if (events.some((e) => e[2] === 'wifi-roam' && e[0] >= from - 2000 && e[0] <= to)) signs.wifiRoam = true;

    const cause = signs.originLost && signs.originLost >= b.lost * 0.5 ? 'origin'
      : signs.serverRefused ? 'server'
        : signs.appLagMs || signs.sendPauseMs || signs.sendRefused ? 'app'
          : signs.gatewayPing || signs.wifiRoam || signs.nicRefused ? 'lan'
            : signs.uploadKbps ? 'upload'
              : signs.othersLost && !signs.probeLost ? 'server'
                : signs.probeLost || signs.serverPing || signs.ispPing || signs.otherTrafficLost ? 'internet'
                  : signs.peakKb || (signs.keyframes && keysRare) ? 'peak' : 'unknown';
    return { at: b.from, ms: b.to - b.from + 1000, lost: b.lost, broken: b.broken, peak: b.peak, cause, signs };
  });
  const causes = {};
  for (const b of bursts) causes[b.cause] = (causes[b.cause] || 0) + 1;
  const packets = sum(main.col('pk')), lost = sum(main.col('lost'));
  return { seconds, stream: true, packets, lost, lossPct: packets + lost ? Math.round((lost * 10000) / (packets + lost)) / 100 : 0, bursts, causes,
    probes: { gateway: Boolean(pings.gateway), isp: Boolean(pings.isp), server: Boolean(pings.server), udp: udpWorks },
    marks: events.filter((e) => e[2] === 'mark').map((e) => e[0]) };
}

module.exports = { summarize };

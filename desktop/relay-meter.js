// O repasse medido segundo a segundo, para o monitoramento que a administração liga (monitor.js).
// Só o vídeo: o que entra da origem (OBS, captura nativa ou câmera), o que sai até o servidor e o
// que o servidor responde. Desligado não custa nada: o repasse (obs-local.js) só conta com um
// medidor ligado.
//   createRelayMeter() -> { input, output, nack, report, keyRequest, take({ factor, queued }) }
const BUCKET = 50; // ms: o pico de um segundo é o maior pedaço destes
const NTP_EPOCH = 2208988800;

const FIELDS = [
  'ipk', 'ikb', 'ilost', 'igap', 'ipeak', // entrou: pacotes, KB, perdidos, maior pausa (ms), pico (KB em 50 ms)
  'frames', 'fmax', 'keys', 'keykb', // quadros, o maior (KB), quadros-chave e o maior deles (KB)
  'opk', 'okb', 'opeak', 'ogap', 'ofail', 'wait', // saiu: pacotes, KB, pico, maior pausa, recusados e maior espera na fila (ms)
  'factor', 'queue', // o ritmo do envio e o que ficou na fila (KB)
  'nack', 'resent', 'nold', 'ntwice', 'ngone', 'nheld', // pedidos de reenvio: atendidos ou por que não
  'rrlost', 'rrcum', 'rrjit', 'rtt', // o relatório do servidor: % perdido, perdidos no total, variação e ida e volta (ms)
  'pli', 'kreq', // pedidos de quadro-chave: do servidor e feitos à origem
];

const kb = (bytes) => Math.round(bytes / 102.4) / 10;
const round = (n, d = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);

// Ida e volta pelo relatório do servidor (RFC 3550): agora − quando saiu o nosso − quanto ele segurou.
function rttFrom(lsr, dlsr, at = Date.now()) {
  if (!lsr) return null;
  const mid = (((Math.floor(at / 1000) + NTP_EPOCH) & 0xffff) * 65536 + Math.floor((at % 1000) * 65.536)) >>> 0;
  const ms = ((mid - lsr - dlsr) >>> 0) / 65.536;
  return ms < 5000 ? round(ms) : null;
}

function peakOf() {
  let since = 0, bytes = 0, max = 0;
  return {
    add(at, size) { if (at - since >= BUCKET) { since = at; bytes = 0; } bytes += size; if (bytes > max) max = bytes; },
    take() { const v = max; max = 0; return v; },
  };
}

function createRelayMeter({ now = () => performance.now(), clock = Date.now } = {}) {
  const blank = () => ({ ipk: 0, ibytes: 0, ilost: 0, igap: 0, frames: 0, fmax: 0, keys: 0, keyMax: 0, opk: 0, obytes: 0, ogap: 0, ofail: 0, wait: 0,
    nack: 0, resent: 0, nold: 0, ntwice: 0, ngone: 0, nheld: 0, rrlost: null, rrjit: null, rtt: null, pli: 0, kreq: 0 });
  let c = blank();
  const inPeak = peakOf(), outPeak = peakOf();
  let seq = null, lastIn = 0, lastOut = 0, cum = null;
  let frame = null; // { ts, bytes, key }
  function closeFrame() {
    if (!frame) return;
    c.frames += 1;
    if (frame.bytes > c.fmax) c.fmax = frame.bytes;
    if (frame.key) { c.keys += 1; if (frame.bytes > c.keyMax) c.keyMax = frame.bytes; }
  }
  return {
    // Um pacote RTP de vídeo da origem; key: ele começa um quadro-chave.
    input(bytes, key) {
      const at = now(), n = bytes.readUInt16BE(2), ts = bytes.readUInt32BE(4);
      if (seq !== null) { const diff = (n - seq) & 0xffff; if (diff > 0 && diff < 0x8000) { c.ilost += diff - 1; seq = n; } } else seq = n;
      if (lastIn && at - lastIn > c.igap) c.igap = at - lastIn;
      lastIn = at;
      c.ipk += 1; c.ibytes += bytes.length;
      inPeak.add(at, bytes.length);
      if (!frame || frame.ts !== ts) { closeFrame(); frame = { ts, bytes: 0, key: false }; }
      frame.bytes += bytes.length;
      if (key) frame.key = true;
    },
    // Um pacote que saiu até o servidor; since: quando entrou na fila; ok: a conexão aceitou.
    output(size, since, ok) {
      const at = now();
      if (lastOut && at - lastOut > c.ogap) c.ogap = at - lastOut;
      lastOut = at;
      if (!ok) { c.ofail += 1; return; }
      c.opk += 1; c.obytes += size;
      outPeak.add(at, size);
      if (at - since > c.wait) c.wait = at - since;
    },
    // O servidor pediu pacotes de novo. why: resent (reenviado), old (velho demais), twice (já tinha
    // sido reenviado), gone (não está mais guardado) ou held (o envio já está no ritmo mais suave).
    nack(why, count = 1) { c.nack += count; c[why === 'resent' ? why : `n${why}`] += count; },
    report({ fraction, lost, jitter, lsr, dlsr }) {
      c.rrlost = Math.max(c.rrlost ?? 0, round(fraction * 100));
      c.rrjit = Math.max(c.rrjit ?? 0, round(jitter / 90));
      cum = lost;
      const rtt = rttFrom(lsr, dlsr, clock());
      if (rtt !== null) c.rtt = Math.max(c.rtt ?? 0, rtt);
    },
    pli() { c.pli += 1; },
    keyRequest() { c.kreq += 1; },
    now,
    // Os números desde a última leitura, na ordem de FIELDS.
    take({ factor = null, queued = 0 } = {}) {
      const at = now(), v = c;
      c = blank();
      // Parado agora: a pausa conta mesmo sem ter chegado o próximo pacote.
      const igap = lastIn ? Math.max(v.igap, at - lastIn) : v.igap, ogap = lastOut ? Math.max(v.ogap, at - lastOut) : v.ogap;
      return [v.ipk, kb(v.ibytes), v.ilost, Math.round(igap), kb(inPeak.take()), v.frames, kb(v.fmax), v.keys, kb(v.keyMax),
        v.opk, kb(v.obytes), kb(outPeak.take()), Math.round(ogap), v.ofail, round(v.wait), round(factor, 2), kb(queued),
        v.nack, v.resent, v.nold, v.ntwice, v.ngone, v.nheld, v.rrlost, cum, v.rrjit, v.rtt, v.pli, v.kreq];
    },
  };
}

module.exports = { createRelayMeter, rttFrom, FIELDS };

// Repasse do OBS/câmera: achar o começo de um quadro-chave nos pacotes RTP, os pedidos de
// quadro-chave (PLI/FIR) de quem assiste e o que o servidor relata (perda, NACK).
const test = require('node:test');
const assert = require('node:assert/strict');
const { keyframeStart, keyframeRequest, receiverLoss, nackedSequences, resendCheck } = require('../obs-rtp');

test('H.264: IDR e SPS sozinhos, em STAP-A e no primeiro pedaço do FU-A', () => {
  assert.equal(keyframeStart(Buffer.from([0x65, 1]), 'H264'), true, 'IDR');
  assert.equal(keyframeStart(Buffer.from([0x67, 1]), 'H264'), true, 'SPS');
  assert.equal(keyframeStart(Buffer.from([0x41, 1]), 'H264'), false, 'quadro comum');
  assert.equal(keyframeStart(Buffer.from([0x78, 0, 5, 0x67, 1, 2, 3, 4]), 'H264'), true, 'STAP-A com SPS');
  assert.equal(keyframeStart(Buffer.from([0x7c, 0x85, 1]), 'H264'), true, 'FU-A começando IDR');
  assert.equal(keyframeStart(Buffer.from([0x7c, 0x05, 1]), 'H264'), false, 'FU-A no meio');
});

test('AV1: o cabeçalho de sequência no começo do pacote (com e sem tamanho)', () => {
  assert.equal(keyframeStart(Buffer.from([0x18, 0x08, 0, 0]), 'AV1'), true, 'W=1');
  assert.equal(keyframeStart(Buffer.from([0x08, 3, 0x08, 0, 0, 5, 0x32]), 'AV1'), true, 'W=0, com tamanho');
  assert.equal(keyframeStart(Buffer.from([0x18, 0x32, 1]), 'AV1'), false, 'quadro comum');
  assert.equal(keyframeStart(Buffer.from([0x98, 0x08, 0]), 'AV1'), false, 'continuação (Z=1)');
});

test('pedido de quadro-chave: PLI e FIR, sozinhos ou em RTCP composto', () => {
  const rr = Buffer.from([0x81, 201, 0, 1, 0, 0, 0, 1]);
  const pli = Buffer.from([0x81, 206, 0, 2, 0, 0, 0, 1, 0, 0, 0, 2]);
  const fir = Buffer.from([0x84, 206, 0, 2, 0, 0, 0, 1, 0, 0, 0, 2]);
  const nack = Buffer.from([0x81, 205, 0, 2, 0, 0, 0, 1, 0, 0, 0, 2]);
  assert.equal(keyframeRequest(pli), true);
  assert.equal(keyframeRequest(fir), true);
  assert.equal(keyframeRequest(Buffer.concat([rr, pli])), true, 'composto: RR + PLI');
  assert.equal(keyframeRequest(Buffer.concat([rr, nack])), false, 'NACK não é pedido de quadro-chave');
  assert.equal(keyframeRequest(Buffer.from([0x80, 96, 0, 1])), false, 'pacote de mídia');
});

// RTCP de mentira: cabeçalho (V=2, contagem/FMT, tipo, tamanho em palavras - 1) + corpo.
const rtcp = (countOrFmt, type, body) => {
  const h = Buffer.alloc(4);
  h[0] = 0x80 | countOrFmt; h[1] = type; h.writeUInt16BE((4 + body.length) / 4 - 1, 2);
  return Buffer.concat([h, body]);
};
const u32 = (...values) => { const b = Buffer.alloc(4 * values.length); values.forEach((v, i) => b.writeUInt32BE(v >>> 0, 4 * i)); return b; };
const block = (ssrc, fraction) => { const b = Buffer.alloc(24); b.writeUInt32BE(ssrc >>> 0, 0); b[4] = fraction; return b; };

test('perda relatada: RR (e SR) com o relatório do nosso SSRC, sozinho ou composto', () => {
  const mine = 0xdeadbeef;
  const rr = rtcp(2, 201, Buffer.concat([u32(1), block(42, 200), block(mine, 64)]));
  assert.equal(receiverLoss(rr, mine), 0.25, 'segundo relatório do RR');
  assert.equal(receiverLoss(rr, 7), null, 'sem relatório desse SSRC');
  const sr = rtcp(1, 200, Buffer.concat([u32(1, 0, 0, 0, 0, 0), block(mine, 128)]));
  assert.equal(receiverLoss(sr, mine), 0.5, 'SR com relatório');
  const pli = rtcp(1, 206, u32(1, mine));
  assert.equal(receiverLoss(Buffer.concat([pli, rtcp(1, 201, Buffer.concat([u32(1), block(mine, 0)]))]), mine), 0, 'composto, perda zero');
  assert.equal(receiverLoss(pli, mine), null);
  assert.equal(receiverLoss(Buffer.from([0x81, 201, 0, 7, 0]), mine), null, 'cortado: ignora');
});

test('NACK: o pacote pedido e os da máscara (com volta do número de sequência)', () => {
  const mine = 1234;
  const fci = (pid, blp) => { const b = Buffer.alloc(4); b.writeUInt16BE(pid, 0); b.writeUInt16BE(blp, 2); return b; };
  const nack = rtcp(1, 205, Buffer.concat([u32(1, mine), fci(100, 0b101), fci(65535, 0b1)]));
  assert.deepEqual(nackedSequences(nack, mine), [100, 101, 103, 65535, 0]);
  assert.deepEqual(nackedSequences(nack, 99), [], 'de outro SSRC');
  assert.deepEqual(nackedSequences(rtcp(1, 206, u32(1, mine)), mine), [], 'PLI não é NACK');
});

test('prévia local: pacote com a extensão playout-delay 0/0, o resto igual', () => {
  const { withPlayoutDelay, PLAYOUT_DELAY_LINE } = require('../obs-rtp');
  const out = Buffer.from([0x80, 0xe0, 0x12, 0x34, 0, 0, 0x10, 0, 0xaa, 0xbb, 0xcc, 0xdd, 1, 2, 3, 4, 5]);
  const next = withPlayoutDelay(out);
  assert.equal(next.length, out.length + 8);
  assert.equal(next[0], 0x90, 'versão 2 com o bit de extensão');
  assert.deepEqual([...next.subarray(1, 12)], [...out.subarray(1, 12)], 'marcador, tipo, sequência, tempo e SSRC iguais');
  assert.deepEqual([...next.subarray(12, 20)], [0xbe, 0xde, 0, 1, 0x52, 0, 0, 0], 'extensão de um byte, id 5, mínimo e máximo 0');
  assert.deepEqual([...next.subarray(20)], [1, 2, 3, 4, 5], 'carga intacta');
  assert.equal(out[0], 0x80, 'o pacote original não muda');
  assert.match(PLAYOUT_DELAY_LINE, /^a=extmap:5 http:\/\/www\.webrtc\.org\/experiments\/rtp-hdrext\/playout-delay$/);
});

// node-datachannel 0.33.6: trilha coletada pelo GC continua na lista interna e o cleanup() da
// saída do app usava a memória liberada (o app travava ou caía ao fechar).
test('saída do app: cleanup() limpo depois de conexões fechadas e coletadas', (t) => {
  const path = require('node:path');
  const { spawnSync } = require('node:child_process');
  try { require.resolve('node-datachannel'); } catch { t.skip('node-datachannel não instalado'); return; }
  const script = `
    const rtc = require('node-datachannel');
    const { media, release } = require(${JSON.stringify(path.join(__dirname, '..', 'obs-rtp'))});
    (async () => {
      for (let i = 0; i < 4; i++) {
        const pc = new rtc.PeerConnection('t', { iceServers: [], disableAutoNegotiation: true, forceMediaTransport: true });
        const f = { kind: 'video', mid: '0', codec: 'H264', pt: 102, profile: 'packetization-mode=1;profile-level-id=42e02a', ssrc: 1 + i };
        const out = media(rtc, pc, f, i % 2 === 0);
        out.track.onMessage(() => {});
        await new Promise((resolve) => { pc.onLocalDescription(() => resolve()); pc.setLocalDescription('offer'); });
        pc.close();
        release(out.track);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
      global.gc(); global.gc();
      await new Promise((resolve) => setTimeout(resolve, 100));
      rtc.cleanup();
      process.stdout.write('ok');
    })();
  `;
  const run = spawnSync(process.execPath, ['--expose-gc', '-e', script], { cwd: path.join(__dirname, '..'), encoding: 'utf8', timeout: 20000 });
  assert.equal(run.signal, null, `sem travar nem cair (${run.signal} ${run.stderr.slice(-300)})`);
  assert.equal(run.status, 0, run.stderr.slice(-300));
  assert.equal(run.stdout, 'ok');
});

// Entrada do OBS: o x264 segurando quadros, B-frames, perda e pausa entre o OBS e o app.
const rtp = (seq, payload) => { const b = Buffer.alloc(12); b[0] = 0x80; b[1] = 102; b.writeUInt16BE(seq & 0xffff, 2); return Buffer.concat([b, payload]); };
const sei = (opts) => Buffer.concat([Buffer.from([0x06, 0x05, 0xff]), Buffer.alloc(16, 0xdc), Buffer.from(`x264 - core 164 r3108 - H.264/MPEG-4 AVC codec - options: ${opts}`, 'latin1'), Buffer.from([0x00, 0x80])]);

test('entrada: as opções do x264 e quantos quadros ele segura', () => {
  const { x264Options, x264Delay } = require('../obs-rtp');
  const normal = x264Options(sei('cabac=1 ref=3 threads=12 lookahead_threads=2 sliced_threads=0 bframes=3 rc_lookahead=10 keyint=250'));
  assert.equal(normal.options.bframes, '3');
  assert.equal(x264Delay(normal.options), 3 + 10 + 11, 'B-frames, lookahead e as threads de quadro');
  const zero = x264Options(sei('threads=12 sliced_threads=1 bframes=0 rc_lookahead=0 keyint=60'));
  assert.equal(x264Delay(zero.options), 0, 'zerolatency');
  // Dentro de um STAP-A, junto com o SPS.
  const sps = Buffer.from([0x67, 0x42, 0xe0, 0x2a]);
  const s = sei('bframes=0 rc_lookahead=40 threads=6 sliced_threads=0');
  const stap = Buffer.concat([Buffer.from([0x78, 0, sps.length]), sps, Buffer.from([s.length >> 8, s.length & 255]), s]);
  assert.equal(x264Delay(x264Options(stap).options), 45);
  assert.equal(x264Options(Buffer.from([0x65, 0x88, 0x84])), null, 'quadro comum: nada');
});

test('entrada: tipo do primeiro slice em NAL simples, STAP-A e começo de FU-A', () => {
  const { sliceKind } = require('../obs-rtp');
  assert.equal(sliceKind(Buffer.from([0x41, 0xa8, 0x00])), 'B');
  assert.equal(sliceKind(Buffer.from([0x41, 0xe0, 0x00])), 'P');
  assert.equal(sliceKind(Buffer.from([0x7c, 0x81, 0xa8, 0x00])), 'B', 'FU-A, primeiro pedaço');
  assert.equal(sliceKind(Buffer.from([0x7c, 0x01, 0xa8, 0x00])), null, 'FU-A, pedaço do meio');
  assert.equal(sliceKind(Buffer.from([0x78, 0, 3, 0x41, 0xa8, 0x00])), 'B', 'STAP-A');
  assert.equal(sliceKind(Buffer.from([0x67, 0x42])), null, 'SPS');
});

test('entrada: avisa uma vez do x264 e dos B-frames, e resume perda e pausa a cada 10 s', () => {
  const { createIngressWatch } = require('../obs-rtp');
  let t = 0;
  const seen = [];
  const watch = createIngressWatch({ codec: 'H264', warn: (w) => seen.push(w), now: () => t });
  const send = (seq, payload = Buffer.from([0x41, 0xe0, 0x00])) => watch.packet(rtp(seq, payload), payload);
  send(1, sei('bframes=2 rc_lookahead=0 threads=1 sliced_threads=0'));
  send(2); t = 20; send(3, Buffer.from([0x41, 0xa8, 0x00]));
  assert.deepEqual(seen.map((w) => w.type), ['x264'], 'com o x264 avisando, os B-frames não repetem o aviso');
  assert.equal(seen[0].frames, 2);
  t = 900; send(9); // 5 perdidos e 880 ms sem nada
  t = 10000; send(10);
  const summary = seen.find((w) => w.type === 'ingress');
  assert.equal(summary.lost, 5);
  assert.equal(summary.gapMs, 9100);
  // Fora de ordem não conta como perda; a volta do número de sequência também não.
  t = 10010; send(65535); send(10); t = 10020; send(65535); send(0);
  for (let i = 1; i <= 101; i += 1) { t = 10020 + i * 100; send(i); }
  assert.equal(seen.filter((w) => w.type === 'ingress').length, 1, 'sem perda nem pausa: sem resumo');
  const other = []; const nvenc = createIngressWatch({ codec: 'H264', warn: (w) => other.push(w), now: () => 0 });
  nvenc.packet(rtp(1, Buffer.from([0x41, 0xa8, 0x00])), Buffer.from([0x41, 0xa8, 0x00]));
  nvenc.packet(rtp(2, Buffer.from([0x41, 0xa8, 0x00])), Buffer.from([0x41, 0xa8, 0x00]));
  assert.deepEqual(other.map((w) => w.type), ['bframes'], 'sem o x264: B-frames, uma vez');
  const app = []; const native = createIngressWatch({ codec: 'H264', encoder: false, warn: (w) => app.push(w), now: () => 0 });
  native.packet(rtp(1, sei('bframes=3 rc_lookahead=40')), sei('bframes=3 rc_lookahead=40'));
  native.packet(rtp(2, Buffer.from([0x41, 0xa8, 0x00])), Buffer.from([0x41, 0xa8, 0x00]));
  assert.deepEqual(app, [], 'captura nativa e câmera: sem olhar o codificador');
});

test('reenvio: de novo se o primeiro também se perdeu, poucas vezes e só enquanto adianta', () => {
  const bytes = Buffer.alloc(20);
  bytes.writeUInt16BE(700, 2);
  const sent = { bytes, at: 1000, tries: 0, last: 0 };
  const ask = (now, seq = 700) => { const { why, send } = resendCheck(sent, seq, now); return `${why} ${send}`; };
  assert.equal(ask(1010), 'resent true');
  assert.equal(ask(1020), 'twice false', 'o primeiro reenvio ainda está a caminho');
  assert.equal(ask(1050), 'twice true');
  assert.equal(ask(1100), 'twice true');
  assert.equal(ask(1150), 'twice false', 'três vezes bastam');
  assert.equal(ask(1010, 701), 'gone false', 'outro pacote ocupou o lugar');
  assert.deepEqual(resendCheck(undefined, 5, 0), { why: 'gone', send: false });
  assert.deepEqual(resendCheck({ bytes, at: 1000, tries: 0, last: 0 }, 700, 1201), { why: 'old', send: false });
});

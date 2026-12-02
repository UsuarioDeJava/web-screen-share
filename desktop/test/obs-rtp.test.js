// Repasse do OBS/câmera: achar o começo de um quadro-chave nos pacotes RTP, os pedidos de
// quadro-chave (PLI/FIR) de quem assiste e o que o servidor relata (perda, NACK).
const test = require('node:test');
const assert = require('node:assert/strict');
const { keyframeStart, keyframeRequest, receiverLoss, nackedSequences } = require('../obs-rtp');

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

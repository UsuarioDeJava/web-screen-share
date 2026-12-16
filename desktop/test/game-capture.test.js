const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { H264Packetizer } = require('../shared/native-video/rtp-repair.cjs');
const { NativeFrameParser } = require('../shared/native-video/native-frame-protocol.cjs');

// Um quadro H.264 (Annex B) com um IDR grande, como o quadro-chave de um jogo em 1080p.
function bigKeyframe(bytes) {
  const nal = Buffer.alloc(bytes, 0x55);
  nal[0] = 0x65; // IDR
  return Buffer.concat([Buffer.from([0, 0, 0, 1, 0x67, 0x42, 0xe0, 0x2a]), Buffer.from([0, 0, 0, 1]), nal]);
}

test('captura de jogo: quadro-chave grande cabe (o motor da janela continua com 256 KB)', () => {
  const frame = bigKeyframe(1_500_000);
  assert.throws(() => new H264Packetizer(1, 0, { aggregate: true }).pack(frame, 0));
  const packer = new H264Packetizer(1, 65530, { aggregate: true, maxBytes: 4194304, maxPackets: 8192 });
  const packets = packer.pack(frame, 1234);
  assert.ok(packer.lastIsKey);
  assert.ok(packets.length > 1300 && packets.every((p) => p.length <= 1112));
  assert.equal(packets.at(-1)[1] & 0x80, 0x80); // marcador no último
  assert.equal(packets[6].readUInt16BE(2), 0); // a numeração dá a volta
  assert.throws(() => new H264Packetizer(1, 0, { maxBytes: 100 }));
});

test('captura de jogo: o leitor de quadros aceita até o limite pedido', () => {
  const frame = (length, sequence) => {
    const header = Buffer.alloc(32);
    header.write('WSSV', 0, 'ascii'); header.writeUInt16LE(4, 4); header.writeUInt32LE(length, 8); header.writeUInt32LE(sequence, 12);
    header.writeBigInt64LE(BigInt(1000 + sequence), 16); header.writeBigInt64LE(166667n, 24);
    return Buffer.concat([header, Buffer.alloc(length, 1)]);
  };
  assert.throws(() => new NativeFrameParser({ version: 4 }).push(frame(300000, 0)));
  const parser = new NativeFrameParser({ version: 4, maxPayload: 4194304 });
  const out = [];
  const bytes = frame(3_000_000, 0);
  for (let at = 0; at < bytes.length; at += 65536) out.push(...parser.push(bytes.subarray(at, at + 65536)));
  assert.equal(out.length, 1);
  assert.equal(out[0].payload.length, 3_000_000);
  assert.throws(() => new NativeFrameParser({ version: 4, maxPayload: 100 }));
});

test('captura de jogo: seletor e sala ligados ao app', () => {
  const root = path.join(__dirname, '..');
  const picker = fs.readFileSync(path.join(root, 'pages/picker.js'), 'utf8');
  assert.match(picker, /window\.picker\.choose\(selected,/);
  assert.match(picker, /window\.picker\.markGame\(id, game\)/);
  const html = fs.readFileSync(path.join(root, 'pages/picker.html'), 'utf8');
  // Telas, depois Janelas, depois Jogos; sem abas.
  assert.deepEqual([...html.matchAll(/class="group" data-kind="(\w+)"/g)].map((m) => m[1]), ['screen', 'window', 'game']);
  assert.doesNotMatch(html, /role="tablist"/);
  const preload = fs.readFileSync(path.join(root, 'picker-preload.js'), 'utf8');
  assert.match(preload, /markGame: \(id, game\) => ipcRenderer\.invoke\('picker:mark-game'/);
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  // A escolha de jogo vem da classificação do app, não da página.
  assert.match(main, /const game = kind === 'window' && !picker\.nativeWindow && gameOffered\(\) && picker\.kinds\.get\(source\.id\) === 'game'/);
  const files = require('../package.json').build;
  for (const f of ['game-capture.js', 'game-capture-host.cjs', 'game-audio-preload.js', 'native/bin/game-capture-worker.exe', 'native/obs-capture/**']) assert.ok(files.files.includes(f), f);
  assert.ok(files.asarUnpack.includes('native/obs-capture/**'));
});

// koffi.view cria memória "externa" no JS, que o Electron não deixa: o processo aborta (código
// 134). Foi o que derrubava o som só do programa. Ler memória do Windows sempre copiando.
test('nenhum arquivo do app usa koffi.view', () => {
  const root = path.join(__dirname, '..');
  const files = require('../package.json').build.files.filter((f) => /\.c?js$/.test(f));
  const offenders = files.filter((f) => fs.existsSync(path.join(root, f)) && /koffi\.view\(/.test(fs.readFileSync(path.join(root, f), 'utf8')));
  assert.deepEqual(offenders, []);
});

test('captura nativa: tela e janela pelo mesmo worker, com a qualidade escolhida', () => {
  const root = path.join(__dirname, '..');
  const { QUALITIES, DEFAULT_QUALITY } = require('../game-capture');
  const { normalizePreferences, CAPTURE_QUALITIES } = require('../preferences');
  assert.deepEqual(Object.keys(QUALITIES), CAPTURE_QUALITIES);
  assert.equal(normalizePreferences().captureQuality, DEFAULT_QUALITY);
  assert.equal(normalizePreferences({ captureQuality: '4k' }).captureQuality, DEFAULT_QUALITY);
  assert.equal(normalizePreferences({ captureQuality: '720p30', browserCapture: true }).browserCapture, true);
  for (const q of Object.values(QUALITIES)) assert.ok([30, 60].includes(q.fps) && q.bitrate >= 500000 && q.bitrate <= 50000000 && q.maxWidth <= 3840);
  const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
  assert.match(main, /native: game \|\| nativeOffered\(\)/);
  assert.match(main, /const nativeOffered = \(\) => gameOffered\(\) && windowAudio\.supported && !pendingPreferences\.browserCapture/);
  const host = fs.readFileSync(path.join(root, 'game-capture-host.cjs'), 'utf8');
  assert.match(host, /\['--run',source,String\(process\.pid\),config\.hookDir,/);
  const settings = fs.readFileSync(path.join(root, 'pages/settings.html'), 'utf8');
  assert.deepEqual([...settings.matchAll(/<option value="(\d+p\d+)"/g)].map((m) => m[1]), CAPTURE_QUALITIES);
});

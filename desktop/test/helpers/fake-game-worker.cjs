#!/usr/bin/env node
// Testes (Linux): faz o papel do game-capture-worker.exe --run. Manda os quadros de um H.264
// (Annex B com AUD, em WSS_FAKE_GAME_H264) no protocolo WSSV v4, espera o ACK de cada um e
// obedece aos pedidos de quadro-chave e de parar. WSS_FAKE_GAME_FAIL=hook: sai com 3 (o gancho
// não ligou); =encoder: sai com 1 na etapa "encoder" (sem codificador na placa). WSS_FAKE_GAME_RESIZE_MS: depois desse tempo, sai com 4 (o jogo mudou de tamanho).
// WSS_FAKE_GAME_KEYS: um arquivo que ganha uma linha por quadro-chave pedido.
// WSS_FAKE_GAME_PLAN: como cada vez que ele liga termina, em ordem ([{ after, code, stage, error }];
// {} fica no ar). WSS_FAKE_GAME_PLAN_COUNT: o arquivo que conta as vezes.
// follow:<x>,<y> (a "Ativa"): avisa a tela no stderr ({"event":"monitor",...}); com
// WSS_FAKE_FOLLOW_RECTS (lista de [x, y, largura, altura]) e WSS_FAKE_FOLLOW_SWITCH_MS, vai
// passando pelas telas da lista a cada tanto (como se o mouse mudasse de tela).
const fs = require('node:fs');
const args = process.argv.slice(2);
const report = { fake: true, args, frames: 0, keyRequests: 0 };
const done = (code, extra = {}) => { process.stderr.write(JSON.stringify({ ...report, ...extra }) + '\n'); process.exit(code); };
if (args[0] !== '--run' || args.length !== 8 || Number(args[2]) !== process.ppid
  || !/^(?:(?:game|window):\d+|(?:screen|follow):-?\d+,-?\d+)$/.test(args[1])) done(1, { error: 'invalid game capture invocation' });
if (args[1].startsWith('follow:')) {
  let rects = [];
  try { rects = JSON.parse(process.env.WSS_FAKE_FOLLOW_RECTS || '[]'); } catch {}
  if (!rects.length) rects = [[0, 0, 1280, 800]];
  const tell = (r, why) => process.stderr.write(JSON.stringify({ event: 'monitor', why, left: r[0], top: r[1], right: r[0] + r[2], bottom: r[1] + r[3] }) + '\n');
  tell(rects[0], 'start');
  const every = Number(process.env.WSS_FAKE_FOLLOW_SWITCH_MS) || 0;
  let at = 0;
  if (every && rects.length > 1) setInterval(() => { at = (at + 1) % rects.length; tell(rects[at], 'switch'); }, every).unref();
}
// WSS_FAKE_GAME_FAIL_SOURCE: só essa fonte (expressão regular) falha como o gancho (trocar transmissão).
const failSource = process.env.WSS_FAKE_GAME_FAIL_SOURCE ? new RegExp(process.env.WSS_FAKE_GAME_FAIL_SOURCE).test(args[1]) : false;
// WSS_FAKE_GAME_HOOK_FAIL=1: o gancho não pega no jogo e o worker segue pela janela dele.
if (process.env.WSS_FAKE_GAME_HOOK_FAIL === '1' && args[1].startsWith('game:')) process.stderr.write(JSON.stringify({ event: 'hook-failed', stage: 'map', error: 'Não achou a imagem do gancho (2).' }) + '\n');
if (process.env.WSS_FAKE_GAME_FAIL === 'hook' || failSource) setTimeout(() => done(3, { error: 'O gancho não carregou no jogo (anti-cheat ou permissão).', stage: 'load', fallback: true }), 300);
else if (process.env.WSS_FAKE_GAME_FAIL === 'encoder') setTimeout(() => done(1, { error: 'InvalidOperationException: nenhum codificador H.264 da placa aceitou', stage: 'encoder' }), 300);
else {
  const bytes = fs.readFileSync(process.env.WSS_FAKE_GAME_H264);
  const starts = [];
  for (let i = 0; i + 3 < bytes.length; i++) if (bytes[i] === 0 && bytes[i + 1] === 0 && bytes[i + 2] === 1) { starts.push(i > 0 && bytes[i - 1] === 0 ? i - 1 : i); i += 2; }
  const nalType = (at) => bytes[at + (bytes[at + 2] === 1 ? 3 : 4)] & 31;
  const units = [];
  let current = null;
  starts.forEach((at, n) => {
    if (nalType(at) === 9 || !current) { current = { from: at, key: false }; units.push(current); }
    if (nalType(at) === 5) current.key = true;
    current.to = starts[n + 1] ?? bytes.length;
  });
  const fps = Number(args[4]), duration = Math.round(1e7 / fps);
  // Horário em 100 ns a partir de 1 s no primeiro quadro, como o worker de verdade: um worker
  // novo (depois de mudar de tamanho) recomeça do mesmo ponto.
  let index = 0, sequence = 0, ticks = 10000000, stopping = false, waiting = null, acked = Buffer.alloc(0);
  process.on('SIGTERM', () => { stopping = true; });
  process.stdin.on('data', (b) => {
    acked = Buffer.concat([acked, b]);
    while (acked.length >= 12 && waiting) {
      const ack = acked.subarray(0, 12); acked = acked.subarray(12);
      if (ack.readUInt32LE(0) !== waiting.sequence) done(1, { error: 'native frame ACK sequence differs' });
      const flags = ack.readUInt32LE(4);
      if (flags & 1 && process.env.WSS_FAKE_GAME_KEYS) fs.appendFileSync(process.env.WSS_FAKE_GAME_KEYS, `${Date.now()}\n`);
      if (flags & 1) { report.keyRequests++; while (!units[index % units.length].key) index++; }
      if (flags & 4) stopping = true;
      const w = waiting; waiting = null; w.resolve();
    }
  });
  process.stdin.on('end', () => { stopping = true; });
  const resizeAt = Number(process.env.WSS_FAKE_GAME_RESIZE_MS) || 0;
  let plan = {};
  if (process.env.WSS_FAKE_GAME_PLAN) {
    fs.appendFileSync(process.env.WSS_FAKE_GAME_PLAN_COUNT, `${args[1]} ${process.env.WSS_NATIVE_RESUME || 0}\n`);
    const list = JSON.parse(process.env.WSS_FAKE_GAME_PLAN), times = fs.readFileSync(process.env.WSS_FAKE_GAME_PLAN_COUNT, 'utf8').trim().split('\n').length;
    plan = list[Math.min(times, list.length) - 1];
  }
  const started = Date.now();
  (async function loop() {
    let next = Date.now();
    while (!stopping) {
      if (plan.code !== undefined && Date.now() - started >= (plan.after || 0)) done(plan.code, { error: plan.error, stage: plan.stage });
      if (resizeAt && Date.now() - started > resizeAt) done(4, { error: 'O jogo mudou de tamanho.', stage: 'resized' });
      const unit = units[index % units.length]; index++;
      const payload = bytes.subarray(unit.from, unit.to);
      const header = Buffer.alloc(32);
      header.write('WSSV', 0, 'ascii'); header.writeUInt16LE(4, 4); header.writeUInt16LE(0, 6);
      header.writeUInt32LE(payload.length, 8); header.writeUInt32LE(sequence, 12);
      header.writeBigInt64LE(BigInt(ticks), 16); header.writeBigInt64LE(BigInt(duration), 24);
      const acknowledged = new Promise((resolve) => { waiting = { sequence, resolve }; });
      process.stdout.write(Buffer.concat([header, payload]));
      const timer = new Promise((resolve) => setTimeout(() => resolve('late'), 20000));
      if (await Promise.race([acknowledged, timer]) === 'late') done(1, { error: 'native frame pipe ACK deadline' });
      report.frames++; sequence++; ticks += duration;
      next += 1000 / fps;
      await new Promise((r) => setTimeout(r, Math.max(0, next - Date.now())));
    }
    done(0, { stopped: true });
  })();
}

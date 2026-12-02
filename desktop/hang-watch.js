// Vigia do processo principal: uma thread à parte anota no disco se ele ficar mais que `limit`
// ms sem responder (travado, o log normal não chega a ser salvo). Ao voltar, avisa quanto tempo
// ficou parado; se o app for encerrado travado, a próxima abertura encontra a anotação.
const fs = require('node:fs');
const { Worker } = require('node:worker_threads');

const WORKER = `
  const { workerData, parentPort } = require('node:worker_threads');
  const fs = require('node:fs');
  const { beat, base, file, limit } = workerData;
  let stuck = 0, checked = Date.now();
  setInterval(() => {
    const now = Date.now();
    // A própria thread também parou (PC suspenso): não conta.
    if (now - checked > 3000) { checked = now; return; }
    checked = now;
    const last = base + Atomics.load(beat, 0) * 100;
    if (!stuck && now - last > limit) { stuck = last; try { fs.writeFileSync(file, JSON.stringify({ since: last })); } catch {} }
    else if (stuck && last > stuck) {
      const seconds = Math.max(1, Math.round((now - stuck) / 1000)); stuck = 0;
      try { fs.rmSync(file, { force: true }); } catch {}
      parentPort.postMessage(seconds);
    }
  }, 250);
`;

// previous(since): a sessão anterior terminou travada. recovered(segundos): voltou a responder.
function watchMainThread({ file, limit = 8000, previous = () => {}, recovered = () => {} }) {
  try {
    const last = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (last && Number.isFinite(last.since)) previous(last.since);
  } catch {}
  try { fs.rmSync(file, { force: true }); } catch {}
  const beat = new Int32Array(new SharedArrayBuffer(4));
  const base = Date.now();
  const tick = () => Atomics.store(beat, 0, Math.floor((Date.now() - base) / 100));
  tick();
  const timer = setInterval(tick, 250);
  timer.unref?.();
  const worker = new Worker(WORKER, { eval: true, workerData: { beat, base, file, limit } });
  worker.on('message', (seconds) => recovered(seconds));
  worker.on('error', () => {});
  worker.unref();
  return { stop() { clearInterval(timer); worker.terminate().catch(() => {}); } };
}

module.exports = { watchMainThread };

// Um clipe grande sai do servidor rápido e sem travar o resto (server/replay.js), por HTTPS e com quem baixa
// atrasando um pouco. No Node 20, que era o do contêiner, o fetch recopiava tudo a cada pedaço: 5 minutos de
// vídeo levavam 13 minutos. O GitHub roda este teste no Node do contêiner (Dockerfile).
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { monitorEventLoopDelay } = require('node:perf_hooks');
const express = require('express');
const { createReplay } = require('../replay');

const NAME = `pub_${'ab'.repeat(16)}`;
const FRAMES = 3000, VIDEO = 35 * 1024, SOUND = 160, SIZE = FRAMES * (VIDEO + SOUND);

// Em outro processo, como o MediaMTX: um pedacinho de som e um quadro de vídeo por vez, mais rápido do que o
// servidor repassa. Era o som no meio que travava o fetch.
const MTX = `
  require('node:http').createServer((req, res) => {
    if (req.url.startsWith('/list')) { res.end(JSON.stringify([{ start: new Date(Date.now() - 60000).toISOString(), duration: 59 }])); return; }
    if (!req.url.startsWith('/get')) { res.end('{}'); return; }
    const video = Buffer.alloc(${VIDEO}, 7), sound = Buffer.alloc(${SOUND}, 9);
    let left = ${FRAMES};
    const more = () => {
      while (left > 0) {
        left -= 1;
        res.write(sound);
        if (!res.write(video)) { res.once('drain', more); return; }
      }
      res.end();
    };
    more();
  }).listen(0, '127.0.0.1', function () { process.send(this.address().port); });`;

// E quem baixa também, parando um instante a cada 8 MB, como um disco gravando.
const GET = `
  process.on('message', (url) => {
    const began = Date.now();
    require('node:https').get(url, { rejectUnauthorized: false }, (res) => {
      let n = 0, mark = 0;
      res.on('data', (part) => {
        n += part.length;
        if (n - mark > 8 << 20) { mark = n; res.pause(); setTimeout(() => res.resume(), 4); }
      });
      res.on('end', () => process.send({ n, ms: Date.now() - began }));
    });
  });
  process.send('pronto');`;

const run = (code) => new Promise((resolve) => {
  const child = spawn(process.execPath, ['-e', code], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  child.once('message', (value) => resolve({ child, value }));
});

// Um certificado só para este teste.
function certificate(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-tls-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

test('replay: um clipe grande sai rápido e o servidor continua respondendo', { timeout: 60000 }, async (t) => {
  const mtx = await run(MTX), client = await run(GET);
  t.after(() => { mtx.child.kill(); client.child.kill(); });

  const base = `http://127.0.0.1:${mtx.value}`, handlers = {};
  const replay = createReplay({ apiUrl: base, playbackUrl: base, streamPath: () => NAME });
  replay.attach({ id: 's', on: (event, fn) => { handlers[event] = fn; } }, () => true);
  await new Promise((resolve) => { handlers['replay:want']({ streams: ['x'] }, resolve); });
  const clip = await new Promise((resolve) => { handlers['replay:clip']({ stream: 'x', seconds: 30 }, resolve); });

  const app = express();
  app.get('/replay/:token', (req, res) => replay.serve(req, res));
  const web = https.createServer(certificate(t), app);
  await new Promise((resolve) => { web.listen(0, '127.0.0.1', resolve); });
  t.after(() => web.close());

  const lag = monitorEventLoopDelay({ resolution: 5 });
  lag.enable();
  const { n, ms } = await new Promise((resolve) => {
    client.child.once('message', resolve);
    client.child.send(`https://127.0.0.1:${web.address().port}${clip.url}`);
  });
  lag.disable();
  const stuck = lag.percentile(95) / 1e6;
  assert.equal(n, SIZE);
  assert.ok(ms < 6000, `${Math.round(SIZE / 1048576)} MB em ${ms} ms`);
  assert.ok(stuck < 40, `o servidor travou ${stuck.toFixed(0)} ms por vez`);
});

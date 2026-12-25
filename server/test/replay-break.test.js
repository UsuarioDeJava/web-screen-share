// Quando o MediaMTX ou quem baixa cai no meio do clipe, o servidor continua de pé e diz no log o que houve.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { createReplay } = require('../replay');

const NAME = `pub_${'cd'.repeat(16)}`;
const listen = (server) => new Promise((resolve) => { server.listen(0, '127.0.0.1', () => resolve(server.address().port)); });

// `send` é o que o MediaMTX faz com o pedido do clipe.
async function clip(t, send) {
  const mtx = http.createServer((req, res) => {
    if (req.url.startsWith('/list')) res.end(JSON.stringify([{ start: new Date(Date.now() - 60000).toISOString(), duration: 59 }]));
    else if (req.url.startsWith('/get')) send(res, req);
    else res.end('{}');
  });
  const base = `http://127.0.0.1:${await listen(mtx)}`, handlers = {}, lines = [];
  const replay = createReplay({ apiUrl: base, playbackUrl: base, streamPath: () => NAME, log: (line) => lines.push(line) });
  replay.attach({ id: 's', on: (event, fn) => { handlers[event] = fn; } }, () => true);
  await new Promise((resolve) => { handlers['replay:want']({ streams: ['x'] }, resolve); });
  const app = express();
  app.get('/replay/:token', (req, res) => replay.serve(req, res));
  const web = http.createServer(app), port = await listen(web);
  t.after(() => { for (const server of [mtx, web]) { server.closeAllConnections(); server.close(); } });
  const { url } = await new Promise((resolve) => { handlers['replay:clip']({ stream: 'x', seconds: 30 }, resolve); });
  const said = async (what) => { for (let i = 0; i < 100 && !lines.some((l) => what.test(l)); i++) await new Promise((r) => setTimeout(r, 20)); assert.match(lines.join('\n'), what); };
  return { url: `http://127.0.0.1:${port}${url}`, said };
}

test('replay: o MediaMTX cai no meio do clipe', async (t) => {
  const { url, said } = await clip(t, (res) => { res.write(Buffer.alloc(200000)); setTimeout(() => res.destroy(), 50); });
  await assert.rejects(fetch(url).then((res) => res.arrayBuffer()));
  await said(/parou no meio/);
});

test('replay: quem baixa desiste, e o MediaMTX para de mandar', async (t) => {
  let stopped;
  const over = new Promise((resolve) => { stopped = resolve; });
  const { url, said } = await clip(t, (res) => {
    const timer = setInterval(() => res.write(Buffer.alloc(100000)), 5);
    res.on('close', () => { clearInterval(timer); stopped(); });
  });
  const control = new AbortController(), res = await fetch(url, { signal: control.signal });
  await res.body.getReader().read();
  control.abort();
  await over;
  await said(/a conexão de quem baixava caiu|parou no meio/);
});

test('replay: o MediaMTX fechado responde 502', async (t) => {
  const { url, said } = await clip(t, (res) => res.destroy());
  assert.equal((await fetch(url)).status, 502);
  await said(/não foi possível pegar o clipe/);
});

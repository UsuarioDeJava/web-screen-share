// WSS Mobile: a porta do app do PC (pareamento, eventos e mensagens). A sala é de mentira.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createMobileLocal, localAddresses } = require('../mobile-local');

function setup({ answer = true } = {}) {
  let stored = [];
  const room = [];
  const mobile = createMobileLocal({
    port: 0, host: '127.0.0.1', askTimeout: 500, keepalive: 50, name: () => 'PC', addresses: () => ['192.168.0.10'],
    devices: { list: () => stored, save: (list) => { stored = list; } },
    ask: () => new Promise((resolve) => setTimeout(() => resolve(answer), 10)),
    toRoom: (value) => room.push(value),
  });
  const base = () => `http://127.0.0.1:${mobile.address().port}`;
  const call = async (path, { method = 'GET', body, token, headers = {} } = {}) => {
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base() + path, { method, headers, body });
    return { status: res.status, text: await res.text() };
  };
  // Lê o text/event-stream até achar n eventos.
  const events = (token) => new Promise((resolve, reject) => {
    const req = http.get(base() + '/mobile/events', { headers: { Authorization: `Bearer ${token}` } }, (res) => {
      if (res.statusCode !== 200) { res.resume(); resolve({ status: res.statusCode }); return; }
      const got = [];
      let buf = '';
      const waiters = [];
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          if (block.startsWith('data: ')) got.push(JSON.parse(block.slice(6)));
          waiters.splice(0).forEach((w) => w());
        }
      });
      const next = async (n) => { while (got.length < n) await new Promise((r) => waiters.push(r)); return got[n - 1]; };
      resolve({ status: 200, next, req, ended: new Promise((r) => res.on('close', r)) });
    });
    req.on('error', reject);
  });
  return { mobile, call, events, room, stored: () => stored };
}

const codeOf = (url) => new URL(url.replace('wssmobile://', 'http://x/')).searchParams.get('c');

test('pareia pelo QR, conecta, recebe e manda', async () => {
  const t = setup();
  t.mobile.room(true);
  const qr = t.mobile.pairing();
  await t.mobile.ready();
  assert.match(qr.url, /^wssmobile:\/\/pair\?h=192\.168\.0\.10&p=\d+&c=/);
  assert.equal((await t.call('/mobile')).text, JSON.stringify({ app: 'wss-mobile', name: 'PC', version: 1 }));
  assert.equal((await t.call('/mobile', { headers: { Origin: 'https://x' } })).status, 403);
  const paired = await t.call('/mobile/pair', { method: 'POST', body: JSON.stringify({ device: 'Moto', code: codeOf(qr.url) }) });
  assert.equal(paired.status, 200);
  const { token } = JSON.parse(paired.text);
  assert.equal((await t.call('/mobile/pair', { method: 'POST', body: JSON.stringify({ device: 'X', code: codeOf(qr.url) }) })).status, 403, 'código é de uso único');
  assert.equal((await t.events('0'.repeat(64))).status, 401);
  const stream = await t.events(token);
  const hello = await stream.next(1);
  assert.equal(hello.type, 'hello');
  assert.deepEqual(t.room.at(-1), { client: hello.client, type: 'open', device: 'Moto', address: '127.0.0.1' });
  assert.equal(t.mobile.devices()[0].connected, true);
  const sent = await t.call('/mobile/send', { method: 'POST', token, headers: { 'X-Client': hello.client }, body: JSON.stringify({ type: 'watch', stream: 'a', on: true }) });
  assert.equal(sent.status, 204);
  assert.deepEqual(t.room.at(-1), { client: hello.client, type: 'message', msg: { type: 'watch', stream: 'a', on: true } });
  assert.equal((await t.call('/mobile/send', { method: 'POST', token, headers: { 'X-Client': 'outro' }, body: '{"type":"x"}' })).status, 409);
  t.mobile.send(hello.client, { type: 'state', n: 1 });
  assert.deepEqual(await stream.next(2), { type: 'state', n: 1 });
  t.mobile.room(false);
  assert.deepEqual(await stream.next(3), { type: 'bye', reason: 'O app do PC saiu da sala.' });
  await stream.ended;
  assert.equal(t.room.at(-1).type, 'close');
  assert.equal(t.mobile.isOpen(), false);
  t.mobile.close();
});

test('IP digitado: o PC pergunta; recusou, 403', async () => {
  const t = setup({ answer: false });
  t.mobile.room(true); t.mobile.pairing(); await t.mobile.ready();
  assert.equal((await t.call('/mobile/pair', { method: 'POST', body: '{"device":"A"}' })).status, 403);
  t.mobile.close();
  const ok = setup({ answer: true });
  ok.mobile.room(true); ok.mobile.pairing(); await ok.mobile.ready();
  const r = await ok.call('/mobile/pair', { method: 'POST', body: '{"device":"A"}' });
  assert.equal(r.status, 200);
  // Fora da sala: 503 (a porta segue aberta enquanto o mesmo objeto está "na sala").
  ok.mobile.close();
});

test('pareamento com limite: tentativas por endereço e espera depois de recusado', async () => {
  const t = setup({ answer: false });
  t.mobile.room(true); t.mobile.pairing(); await t.mobile.ready();
  const pair = (body) => t.call('/mobile/pair', { method: 'POST', body: JSON.stringify(body) });
  assert.equal((await pair({ device: 'A' })).status, 403);
  const again = await pair({ device: 'A' });
  assert.equal(again.status, 429);
  assert.equal(again.text, 'Espere um minuto para pedir de novo.');
  for (let i = 0; i < 8; i += 1) assert.equal((await pair({ device: 'A', code: 'x'.repeat(32) })).status, 403);
  const many = await pair({ device: 'A', code: 'x'.repeat(32) });
  assert.equal(many.status, 429);
  assert.equal(many.text, 'Tentativas demais. Espere um minuto.');
  t.mobile.close();
});

test('remover derruba o celular conectado', async () => {
  const t = setup();
  t.mobile.room(true); const qr = t.mobile.pairing(); await t.mobile.ready();
  const { token } = JSON.parse((await t.call('/mobile/pair', { method: 'POST', body: JSON.stringify({ device: 'M', code: codeOf(qr.url) }) })).text);
  const stream = await t.events(token);
  await stream.next(1);
  t.mobile.remove(t.stored()[0].id);
  assert.equal((await stream.next(2)).reason, 'Celular removido no PC.');
  t.mobile.close();
});

test('IPs do QR: rede de casa primeiro, sem loopback nem 169.254', () => {
  assert.deepEqual(localAddresses({
    lo: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    tailscale0: [{ address: '100.101.102.103', family: 'IPv4', internal: false }],
    eth0: [{ address: '192.168.0.10', family: 'IPv4', internal: false }, { address: 'fe80::1', family: 'IPv6', internal: false }],
    apipa: [{ address: '169.254.3.4', family: 'IPv4', internal: false }],
  }), ['192.168.0.10', '100.101.102.103']);
});

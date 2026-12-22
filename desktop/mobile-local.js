// WSS Mobile: o celular vira uma tela a mais da sua sessão no app, pela rede local. Ele só
// fala com este PC: a sala manda as transmissões e a voz que recebe (WebRTC só na rede,
// sem STUN), e o chat, as reações e as marcações saem pela conexão do próprio app.
// Protocolo: PROTOCOLO.md da branch wss-mobile-app.
// - GET  /mobile          acha o PC (sem senha).
// - POST /mobile/pair     pareia: pelo código do QR (na hora) ou pelo IP digitado (o PC pergunta).
// - GET  /mobile/events   eventos da sala pro celular (text/event-stream), com o token.
// - POST /mobile/send     mensagem do celular pra sala (JSON), com o token e o X-Client.
// Só fica aberta com o app na sala e (celular pareado ou QR aberto nas Configurações).
require('./shared/i18n'); // __ e __n (textos traduzidos)
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');

// IPv4 da rede: primeiro os da rede de casa (192.168, 10, 172.16-31), depois o resto
// (Tailscale e afins). Sem loopback e sem 169.254. Vão no QR.
function localAddresses(interfaces = os.networkInterfaces()) {
  const found = [];
  for (const list of Object.values(interfaces)) {
    for (const item of list || []) {
      if (item.internal || (item.family !== 'IPv4' && item.family !== 4) || item.address.startsWith('169.254.')) continue;
      if (!found.includes(item.address)) found.push(item.address);
    }
  }
  const home = (ip) => /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
  return [...found.filter(home), ...found.filter((ip) => !home(ip))];
}

const PORT = 38218;
const CODE_TTL = 10 * 60 * 1000;
const ASK_TIMEOUT = 60 * 1000;
const ASK_COOLDOWN = 60 * 1000;
// Pareamento: por endereço, no máximo PAIR_TRIES pedidos por minuto (código ou IP); no PC,
// no máximo ASK_MAX perguntas a cada ASK_WINDOW, de qualquer endereço.
const PAIR_TRIES = 10;
const PAIR_WINDOW = 60 * 1000;
const ASK_MAX = 4;
const ASK_WINDOW = 10 * 60 * 1000;
const MAX_DEVICES = 20;
const MAX_CLIENTS = 4;
const KEEPALIVE = 15 * 1000;
const MAX_BACKLOG = 8 * 1024 * 1024; // celular que parou de ler: cai em vez de encher a memória

const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const cleanName = (value) => (typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60) : '') || __('Celular');

// devices: { list(), save(list) } com [{ id, name, tokenHash, addedAt }].
// ask(device, signal): pergunta no PC se aceita. toRoom({ client, type, ... }): manda pra sala.
function createMobileLocal({ devices, ask, toRoom = () => {}, name = () => os.hostname(), onChange = () => {}, port = PORT,
  addresses = localAddresses, askTimeout = ASK_TIMEOUT, keepalive = KEEPALIVE, host = '0.0.0.0' }) {
  let listener = null;
  let opening = null;
  let code = null;
  let asking = null;
  const cooldown = new Map();
  const tries = new Map(); // endereço -> [horários dos pedidos de pareamento]
  let asks = []; // horários das perguntas no PC
  const clients = new Map(); // id -> { res, device, address, timer }
  let inRoom = false;
  let codeTimer = null;

  const findDevice = (token) => {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const hash = Buffer.from(sha256(token), 'hex');
    return devices.list().find((d) => {
      const stored = Buffer.from(String(d.tokenHash || ''), 'hex');
      return stored.length === hash.length && crypto.timingSafeEqual(stored, hash);
    }) || null;
  };
  const bearer = (req) => /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1] || null;

  function addDevice(device) {
    const token = crypto.randomBytes(32).toString('hex');
    const list = [...devices.list(), { id: crypto.randomUUID(), name: cleanName(device), tokenHash: sha256(token), addedAt: Date.now() }];
    devices.save(list.slice(-MAX_DEVICES));
    onChange();
    sync();
    return token;
  }

  async function readBody(req, limit) {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > limit) return null;
    }
    return body;
  }

  // Conta o pedido do endereço; false se passou do limite.
  function allowTry(address) {
    const now = Date.now();
    if (tries.size > 1000) for (const [a, list] of tries) if (!list.some((t) => now - t < PAIR_WINDOW)) tries.delete(a);
    const list = (tries.get(address) || []).filter((t) => now - t < PAIR_WINDOW);
    if (list.length >= PAIR_TRIES) { tries.set(address, list); return false; }
    list.push(now);
    tries.set(address, list);
    return true;
  }

  async function pair(req, reply, res) {
    const address = req.socket.remoteAddress || '';
    if (!allowTry(address)) return reply(429, __('Tentativas demais. Espere um minuto.'));
    const raw = await readBody(req, 4096);
    if (raw === null) return reply(413, __('Pedido grande demais.'));
    let msg = {};
    try { msg = JSON.parse(raw || '{}'); } catch { return reply(400, __('Pedido inválido.')); }
    const device = cleanName(msg && msg.device);
    const json = (token) => reply(200, JSON.stringify({ token, name: name() }), 'application/json');
    if (typeof msg.code === 'string' && msg.code) {
      const given = Buffer.from(msg.code);
      const valid = code && Date.now() < code.until && given.length === code.value.length && crypto.timingSafeEqual(given, code.value);
      if (!valid) return reply(403, __('Código vencido. Abra o QR de novo no PC.'));
      code = null;
      return json(addDevice(device));
    }
    if (asking) return reply(429, __('Já tem um pedido esperando no PC.'));
    if ((cooldown.get(address) || 0) > Date.now()) return reply(429, __('Espere um minuto para pedir de novo.'));
    asks = asks.filter((t) => Date.now() - t < ASK_WINDOW);
    if (asks.length >= ASK_MAX) return reply(429, __('Pedidos demais. Use o QR do PC ou tente de novo em alguns minutos.'));
    asks.push(Date.now());
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), askTimeout);
    asking = { address };
    res.once('close', () => { if (!res.writableEnded) controller.abort(); });
    let accepted = null;
    try { accepted = await ask(device, controller.signal); } catch { accepted = null; }
    finally { clearTimeout(timer); asking = null; }
    if (controller.signal.aborted && accepted !== true) {
      cooldown.set(address, Date.now() + ASK_COOLDOWN);
      return reply(408, __('Ninguém respondeu no PC.'));
    }
    if (!accepted) {
      cooldown.set(address, Date.now() + ASK_COOLDOWN);
      return reply(403, __('Recusado no PC.'));
    }
    return json(addDevice(device));
  }

  function write(client, msg) {
    const { res } = client;
    if (res.destroyed || res.writableEnded) return false;
    if (res.writableLength > MAX_BACKLOG) { res.destroy(); return false; }
    res.write(`data: ${JSON.stringify(msg)}\n\n`);
    return true;
  }

  function drop(id, reason) {
    const client = clients.get(id);
    if (!client) return;
    clients.delete(id);
    clearInterval(client.timer);
    if (reason && !client.res.destroyed) write(client, { type: 'bye', reason });
    if (!client.res.writableEnded) client.res.end();
    toRoom({ client: id, type: 'close' });
  }

  function events(req, reply, res) {
    const device = findDevice(bearer(req));
    if (!device) return reply(401, __('Celular não pareado. Pareie de novo.'));
    if (!inRoom) return reply(503, __('Entre na sala no app do PC.'));
    // O mesmo celular reconectando troca a conexão antiga.
    for (const [id, c] of clients) if (c.device.id === device.id) drop(id);
    if (clients.size >= MAX_CLIENTS) return reply(429, __('Celulares demais conectados.'));
    const id = crypto.randomUUID();
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders?.();
    req.socket.setNoDelay?.(true);
    req.socket.setKeepAlive?.(true, 10000);
    // O endereço do PC na rede do celular: a sala usa nos candidatos (no lugar do .local).
    const pcAddress = String(req.socket.localAddress || '').replace(/^::ffff:/, '');
    const client = { res, device, address: pcAddress, timer: null };
    clients.set(id, client);
    client.timer = setInterval(() => { if (!res.destroyed) res.write(': ok\n\n'); }, keepalive);
    client.timer.unref?.();
    res.on('close', () => { if (clients.get(id) === client) drop(id); });
    write(client, { type: 'hello', client: id, name: name(), version: 1 });
    toRoom({ client: id, type: 'open', device: device.name, address: pcAddress });
  }

  async function send(req, reply) {
    const device = findDevice(bearer(req));
    if (!device) return reply(401, __('Celular não pareado. Pareie de novo.'));
    const id = String(req.headers['x-client'] || '');
    const client = clients.get(id);
    if (!client || client.device.id !== device.id) return reply(409, __('Conexão encerrada.'));
    const raw = await readBody(req, 256 * 1024);
    if (raw === null) return reply(413, __('Mensagem grande demais.'));
    let msg;
    try { msg = JSON.parse(raw); } catch { return reply(400, __('Mensagem inválida.')); }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.type !== 'string') return reply(400, __('Mensagem inválida.'));
    toRoom({ client: id, type: 'message', msg });
    return reply(204);
  }

  async function request(req, res) {
    const reply = (status, text = '', type = 'text/plain; charset=utf-8') => {
      if (!res.destroyed && !res.headersSent) res.writeHead(status, { 'Content-Type': type }).end(text);
    };
    // Página da web nenhuma fala com o app (igual ao OBS local e à câmera).
    if (req.headers.origin) return reply(403, __('Origem não permitida.'));
    const url = String(req.url || '').split('?')[0];
    if (url === '/mobile' && req.method === 'GET') return reply(200, JSON.stringify({ app: 'wss-mobile', name: name(), version: 1 }), 'application/json');
    if (url === '/mobile/pair' && req.method === 'POST') return pair(req, reply, res);
    if (url === '/mobile/events' && req.method === 'GET') return events(req, reply, res);
    if (url === '/mobile/send' && req.method === 'POST') return send(req, reply);
    return reply(404, __('Não encontrado.'));
  }

  function sync() {
    const wanted = inRoom && (devices.list().length > 0 || Boolean(code && Date.now() < code.until));
    if (wanted && !listener) open().catch((err) => console.error('Porta do celular:', err && err.message));
    else if (!wanted && listener) close();
  }

  async function open() {
    if (listener) return opening;
    const server = listener = http.createServer({ requestTimeout: 0, headersTimeout: 15000 }, (req, res) => {
      request(req, res).catch(() => { if (!res.headersSent && !res.destroyed) res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end(__('Falha na conexão.')); });
    });
    server.keepAliveTimeout = 30000;
    opening = new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
    try { await opening; } catch (err) { if (listener === server) listener = null; throw err; }
    return opening;
  }

  function close(reason = __('O app do PC saiu da sala.')) {
    for (const id of [...clients.keys()]) drop(id, reason);
    if (!listener) return;
    const server = listener;
    listener = null;
    server.close();
    server.closeAllConnections();
  }

  const deviceList = () => devices.list().map((d) => ({ id: d.id, name: d.name, addedAt: d.addedAt,
    connected: [...clients.values()].some((c) => c.device.id === d.id) }));

  return {
    room(on) {
      inRoom = Boolean(on);
      if (!inRoom) for (const id of [...clients.keys()]) drop(id, __('O app do PC saiu da sala.'));
      sync();
      onChange();
    },
    close() {
      inRoom = false;
      close();
    },
    // Da sala pro celular (client '*': todos).
    send(client, msg) {
      if (!msg || typeof msg !== 'object') return;
      if (client === '*') { for (const c of clients.values()) write(c, msg); return; }
      const c = clients.get(String(client));
      if (c) write(c, msg);
    },
    pairing() {
      code = { value: Buffer.from(crypto.randomBytes(24).toString('base64url')), until: Date.now() + CODE_TTL };
      clearTimeout(codeTimer);
      codeTimer = setTimeout(sync, CODE_TTL + 1000);
      codeTimer.unref?.();
      sync();
      const ips = addresses();
      return { inRoom, ips, port, url: `wssmobile://pair?h=${ips.join(',')}&p=${port}&c=${code.value.toString()}`, devices: deviceList() };
    },
    devices: deviceList,
    clients: () => clients.size,
    remove(id) {
      const list = devices.list();
      const next = list.filter((d) => d.id !== id);
      if (next.length === list.length) return false;
      devices.save(next);
      for (const [cid, c] of clients) if (c.device.id === id) drop(cid, __('Celular removido no PC.'));
      onChange();
      sync();
      return true;
    },
    isOpen: () => Boolean(listener),
    ready: () => opening,
    address: () => listener?.address() || null,
  };
}

module.exports = { createMobileLocal, localAddresses, PORT };

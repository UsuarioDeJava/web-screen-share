// A ligação deste servidor com o Jellyfin da casa: endereço, chave de API e certificado, postos no
// painel de administração e guardados em jellyfin.json, na pasta de dados (fora do backup). A chave
// dá administração no Jellyfin: não volta para o painel, não vai para a sala nem para o registro, e
// trocar o endereço pede a chave de novo (senão quem só tem o painel mandaria ela para outro lugar).
//
// Certificado: a verificação nunca é desligada. Acessando pelo IP, o certificado é conferido pelo
// nome do domínio dele (serverName); um que nenhuma autoridade assina vale só se for exatamente
// aquele em que a administração confiou (pin).
//   const client = createJellyfinClient({ file, log })
//     client.ready()            tem endereço, chave e usuário da biblioteca
//     client.info()             o que o painel vê
//     client.connect(raw)       testa e, dando certo, salva -> { ok, info } ou { error, cert? }
//     client.options(raw), client.remove()
//     client.json(caminho, { method, body }), client.request(caminho, { headers, signal })
require('./lang'); // __ na língua de quem pediu
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const path = require('node:path');
const tls = require('node:tls');

const HOST = /^(?=.{1,253}$)[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/i;
const KEY = /^[A-Za-z0-9_-]{16,128}$/;
const ID = /^[a-f0-9]{32}$/;
const MBPS = [0, 40, 20, 10, 8, 6, 4, 3, 2];
const UNTRUSTED = new Set(['DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY']);
const JSON_MAX = 32 * 1024 * 1024;

function cleanUrl(raw) {
  let text = typeof raw === 'string' ? raw.trim().slice(0, 300) : '';
  if (!text) return null;
  if (!/^[a-z]+:\/\//i.test(text)) text = `http://${text}`;
  let u;
  try { u = new URL(text); } catch { return null; }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password || !u.hostname) return null;
  // O endereço copiado do navegador traz /web/#/home: fica só a base.
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/web(\/.*)?$/, '').replace(/\/+$/, '')}`;
}
const cleanName = (raw) => (typeof raw === 'string' && HOST.test(raw.trim()) && !net.isIP(raw.trim()) ? raw.trim().toLowerCase() : '');
// Os nomes do certificado, sem repetir.
function certNames(cert) {
  const names = String(cert?.subjectaltname || '').split(/,\s*/).filter((n) => n.startsWith('DNS:')).map((n) => n.slice(4).toLowerCase());
  return [...new Set(names.length ? names : [String(cert?.subject?.CN || '').toLowerCase()])].filter((n) => cleanName(n.replace(/^\*\./, ''))).slice(0, 10);
}

function createJellyfinClient({ file, log = () => {}, timeoutMs = 10000 }) {
  let config = { url: '', key: '', serverName: '', pin: null, user: '', userName: '', maxMbps: 0, device: '' };
  let agent = null;
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    const pin = saved.pin && typeof saved.pin.pem === 'string' && typeof saved.pin.fingerprint === 'string' ? saved.pin : null;
    config = { url: cleanUrl(saved.url) || '', key: KEY.test(saved.key) ? saved.key : '', serverName: cleanName(saved.serverName), pin,
      user: ID.test(saved.user) ? saved.user : '', userName: String(saved.userName || '').slice(0, 100), maxMbps: MBPS.includes(saved.maxMbps) ? saved.maxMbps : 0, device: String(saved.device || '') };
  } catch (err) { if (err.code !== 'ENOENT') log('AVISO: não foi possível ler a configuração do Jellyfin.'); }
  if (!/^wss-[a-f0-9]{16}$/.test(config.device)) config.device = `wss-${crypto.randomBytes(8).toString('hex')}`;

  function save(next) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(next, null, 1), { mode: 0o600 });
      fs.renameSync(`${file}.tmp`, file);
    } catch { return false; }
    config = next;
    agent?.destroy();
    agent = null;
    return true;
  }

  function tlsOptions(cfg) {
    const { hostname } = new URL(cfg.url);
    const name = cfg.serverName || (net.isIP(hostname.replace(/^\[|\]$/g, '')) ? '' : hostname);
    if (!cfg.pin) return { servername: name, ...(cfg.serverName && { checkServerIdentity: (_host, cert) => tls.checkServerIdentity(cfg.serverName, cert) }) };
    return { servername: name, ca: [cfg.pin.pem], allowPartialTrustChain: true,
      checkServerIdentity: (_host, cert) => (cert.fingerprint256 === cfg.pin.fingerprint ? undefined : Object.assign(new Error('certificado diferente'), { code: 'WSS_CERT_CHANGED' })) }; // só no registro, i18n-ok
  }
  const auth = (cfg) => `MediaBrowser Client="Web Screen Share", Device="Web Screen Share", DeviceId="${cfg.device}", Version="1", Token="${cfg.key}"`;

  // Uma resposta do Jellyfin (http.IncomingMessage), com qualquer status.
  function request(route, { method = 'GET', headers = {}, body = null, signal, timeout = timeoutMs, cfg = config } = {}) {
    return new Promise((resolve, reject) => {
      const base = new URL(cfg.url);
      const secure = base.protocol === 'https:';
      let use;
      if (cfg === config) use = agent ||= secure ? new https.Agent({ keepAlive: true, ...tlsOptions(cfg) }) : new http.Agent({ keepAlive: true });
      else use = secure ? new https.Agent(tlsOptions(cfg)) : new http.Agent();
      const data = body === null ? null : Buffer.from(JSON.stringify(body));
      // Atrás de um proxy reverso, o nome escolhe o site: vai o do certificado, não o IP.
      const host = cfg.serverName ? `${cfg.serverName}${base.port ? `:${base.port}` : ''}` : base.host;
      const req = (secure ? https : http).request({ host: base.hostname.replace(/^\[|\]$/g, ''), port: base.port || (secure ? 443 : 80), path: `${base.pathname.replace(/\/$/, '')}${route}`, method, agent: use, signal,
        headers: { Host: host, Accept: '*/*', Authorization: auth(cfg), ...(data && { 'Content-Type': 'application/json', 'Content-Length': data.length }), ...headers } });
      const timer = setTimeout(() => req.destroy(Object.assign(new Error('sem resposta'), { code: 'ETIMEDOUT' })), timeout);
      req.on('response', (res) => { clearTimeout(timer); resolve(res); });
      req.on('error', (err) => { clearTimeout(timer); reject(err); });
      req.on('close', () => clearTimeout(timer));
      req.end(data);
    });
  }
  async function text(route, options = {}) {
    const res = await request(route, options);
    const signal = AbortSignal.timeout(options.timeout || timeoutMs);
    signal.addEventListener('abort', () => res.destroy(new Error('sem resposta')), { once: true });
    const parts = [];
    let size = 0;
    for await (const part of res) {
      size += part.length;
      if (size > JSON_MAX) { res.destroy(); throw new Error('resposta grande demais'); }
      parts.push(part);
    }
    if (res.statusCode < 200 || res.statusCode > 299) throw Object.assign(new Error(`HTTP ${res.statusCode}`), { status: res.statusCode });
    return Buffer.concat(parts).toString('utf8');
  }
  const json = async (route, options) => JSON.parse(await text(route, options));

  // Só lê o certificado que o endereço apresenta; nada é enviado por esta conexão.
  function peekCertificate(cfg) {
    return new Promise((resolve) => {
      const base = new URL(cfg.url);
      const done = (value) => { socket.destroy(); resolve(value); };
      const socket = tls.connect({ host: base.hostname.replace(/^\[|\]$/g, ''), port: Number(base.port) || 443, servername: tlsOptions(cfg).servername, rejectUnauthorized: false }, () => done(socket.getPeerCertificate()));
      socket.setTimeout(timeoutMs, () => done(null));
      socket.on('error', () => done(null));
    });
  }
  const pemOf = (cert) => `-----BEGIN CERTIFICATE-----\n${cert.raw.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;

  async function explain(err, cfg) {
    const code = err.code || '';
    if (err.status === 401 || err.status === 403) return { error: __('O Jellyfin não aceitou a chave de API.') };
    if (err.status >= 300 && err.status < 400) return { error: __('Esse endereço leva a outro. Use o endereço final do Jellyfin.') };
    if (err.status || err instanceof SyntaxError) return { error: __('Esse endereço respondeu, mas não parece ser o Jellyfin.') };
    if (code === 'ERR_TLS_CERT_ALTNAME_INVALID') {
      const names = certNames(err.cert || await peekCertificate(cfg));
      return { error: __('O certificado não é deste endereço. Confira pelo nome do domínio dele.'), cert: { names } };
    }
    if (code === 'WSS_CERT_CHANGED' || UNTRUSTED.has(code)) {
      const cert = await peekCertificate(cfg);
      if (!cert?.fingerprint256) return { error: __('Não foi possível ler o certificado do Jellyfin.') };
      return { error: cfg.pin ? __('O certificado do Jellyfin mudou. Confira a impressão digital antes de confiar no novo.') : __('O certificado não é de uma autoridade reconhecida. Confira a impressão digital antes de confiar.'),
        cert: { names: certNames(cert), fingerprint: cert.fingerprint256 } };
    }
    if (code === 'CERT_HAS_EXPIRED') return { error: __('O certificado do Jellyfin venceu. Renove e tente de novo.') };
    if (code === 'EPROTO' || code === 'HPE_INVALID_CONSTANT' || code === 'ECONNRESET') return { error: __('O endereço não respondeu como esperado. Confira se é http ou https.') };
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return { error: __('O servidor não encontrou esse endereço.') };
    return { error: __('O Jellyfin não respondeu nesse endereço.') };
  }
  const listUsers = async (cfg) => (await json('/Users', { cfg })).filter((u) => ID.test(u.Id)).map((u) => ({ id: u.Id, name: String(u.Name || '').slice(0, 100), admin: Boolean(u.Policy?.IsAdministrator) }));

  const info = () => ({ url: config.url, hasKey: Boolean(config.key), serverName: config.serverName, fingerprint: config.pin?.fingerprint || '', user: config.user, userName: config.userName, maxMbps: config.maxMbps, ready: ready() });
  function ready() { return Boolean(config.url && config.key && config.user); }

  async function connect(raw) {
    const url = cleanUrl(raw?.url);
    if (!url) return { error: __('Digite o endereço do Jellyfin, como http://192.168.0.10:8096.') };
    const typed = typeof raw.key === 'string' ? raw.key.trim() : '';
    if (typed && !KEY.test(typed)) return { error: __('Essa chave de API não é válida.') };
    if (!typed && (!config.key || url !== config.url)) return { error: __('Digite a chave de API do Jellyfin.') };
    const rawName = typeof raw.serverName === 'string' ? raw.serverName.trim() : '';
    if (rawName && !cleanName(rawName)) return { error: __('Esse nome de domínio não é válido.') };
    const next = { ...config, url, key: typed || config.key, serverName: url.startsWith('https:') ? cleanName(rawName) : '', pin: url === config.url ? config.pin : null };
    if (typeof raw.fingerprint === 'string' && raw.fingerprint && raw.fingerprint !== next.pin?.fingerprint) {
      const cert = await peekCertificate({ ...next, pin: null });
      // Entre a pessoa ler a impressão digital e confiar, o certificado tem de ser o mesmo.
      if (!cert?.raw || cert.fingerprint256 !== raw.fingerprint) return { error: __('O certificado do Jellyfin mudou. Tente conectar de novo.') };
      next.pin = { fingerprint: cert.fingerprint256, pem: pemOf(cert) };
    }
    let users;
    try { users = await listUsers(next); } catch (err) { return explain(err, next); }
    const same = url === config.url && users.find((u) => u.id === config.user);
    const only = same || (users.length === 1 ? users[0] : null);
    next.user = only ? only.id : '';
    next.userName = only ? only.name : '';
    if (!save(next)) return { error: __('Não foi possível salvar as configurações no servidor.') };
    return { ok: true, info: info(), users, reset: true };
  }
  async function users() {
    if (!config.url || !config.key) return { ok: true, info: info(), users: [] };
    try { return { ok: true, info: info(), users: await listUsers(config) }; } catch (err) { return { ...(await explain(err, config)), info: info(), users: [] }; }
  }
  async function options(raw) {
    const next = { ...config };
    if (raw?.maxMbps !== undefined) {
      if (!MBPS.includes(raw.maxMbps)) return { error: __('Configuração inválida.') };
      next.maxMbps = raw.maxMbps;
    }
    if (raw?.user !== undefined) {
      const list = await users();
      if (list.error) return list;
      const user = list.users.find((u) => u.id === raw.user);
      if (!user) return { error: __('Esse usuário não existe mais no Jellyfin.') };
      next.user = user.id;
      next.userName = user.name;
    }
    const reset = next.user !== config.user;
    return save(next) ? { ok: true, info: info(), reset } : { error: __('Não foi possível salvar as configurações no servidor.') };
  }
  function remove() {
    try { fs.rmSync(file, { force: true }); } catch { return { error: __('Não foi possível salvar as configurações no servidor.') }; }
    config = { url: '', key: '', serverName: '', pin: null, user: '', userName: '', maxMbps: 0, device: config.device };
    agent?.destroy();
    agent = null;
    return { ok: true, info: info(), reset: true };
  }

  return { ready, info, connect, users, options, remove, request, json, text, user: () => config.user, device: () => config.device, maxMbps: () => config.maxMbps };
}

module.exports = { createJellyfinClient, cleanUrl, certNames, MBPS };

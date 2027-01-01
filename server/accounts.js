// Contas da sala: só entra quem tem conta, criada pelo dono do servidor no painel de
// administração. Fica tudo num arquivo (accounts.json, na pasta de dados): as contas
// (nick, senha guardada como scrypt com sal, se tem administração) e as
// sessões abertas (só o hash do token: o token mesmo fica só no navegador/app da pessoa).
//
// A conta "Admin" (root) é criada na primeira vez. A senha dela é o ADMIN_PASSWORD, quando o
// servidor tem um; sem ele, uma senha aleatória que aparece no log do servidor/container.
// Ela só abre o painel: não entra na sala.
require('./lang'); // __ na língua de quem pediu
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { addressKey } = require('./address-key');

const MAX_NAME_LENGTH = 24;
const MIN_PASSWORD = 6;
const MAX_PASSWORD = 200;
const SESSION_DAYS = 60; // sessão sem uso há tantos dias expira (sessionDays, da administração; 0: nunca)
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_TRIES = 10; // por endereço (IPv6: o /64), a cada 5 min
// Por conta, de qualquer endereço: senhas erradas a cada 15 min. Alto o bastante para o dono
// da conta não ficar trancado por um ataque, baixo o bastante para tentar senhas de muitos
// endereços não adiantar.
const ACCOUNT_WINDOW_MS = 15 * 60 * 1000;
const ACCOUNT_MAX_FAILS = 30;
// scrypt usa 16 MB e dezenas de ms: no máximo 4 conferências ao mesmo tempo, e uma fila curta.
const CHECKS_AT_ONCE = 4;
const CHECKS_WAITING = 64;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

const cleanNick = (raw) => (typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH) : '');
// Nick repetido não pode: "Ana", "ana" e "ＡＮＡ" são o mesmo.
const nickKey = (nick) => cleanNick(nick).normalize('NFKC').toLocaleLowerCase('pt-BR');
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const newId = () => `a_${crypto.randomBytes(8).toString('hex')}`;
const newSecret = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
// Senha pra dar pra alguém (Admin e "Gerar senha" no painel): fácil de ler e digitar.
function readablePassword(length = 12) {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  return [...bytes].map((b) => chars[b % chars.length]).join('');
}

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
async function checkPassword(password, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const key = await scrypt(password, Buffer.from(salt, 'base64'));
  const expected = Buffer.from(hash, 'base64');
  return expected.length === key.length && crypto.timingSafeEqual(expected, key);
}
function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) return __('A senha precisa de pelo menos {MIN_PASSWORD} caracteres.', { MIN_PASSWORD });
  if (password.length > MAX_PASSWORD) return __('Senha grande demais.');
  return null;
}

function createAccounts({ file, log = console.log, now = Date.now, sessionDays = () => SESSION_DAYS } = {}) {
  let accounts = []; // { id, nick, password, admin, root, mustChange, obsKey, createdAt }
  let sessions = []; // { hash, account, createdAt, seenAt }
  let saveTimer = null;
  const tries = new Map(); // endereço -> [horários]
  const fails = new Map(); // conta (nick) -> [horários das senhas erradas]
  let checking = 0;
  const waiting = [];
  // Uma conferência de senha por vez na vaga (no máximo CHECKS_AT_ONCE); null: fila cheia.
  async function slot() {
    if (checking >= CHECKS_AT_ONCE) {
      if (waiting.length >= CHECKS_WAITING) return null;
      await new Promise((resolve) => waiting.push(resolve));
    } else checking += 1;
    return () => { const next = waiting.shift(); if (next) next(); else checking -= 1; };
  }
  const dummyHash = hashPassword(newSecret()); // pra nick que não existe levar o mesmo tempo

  function load() {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      accounts = Array.isArray(data.accounts) ? data.accounts.filter((a) => a && a.id && cleanNick(a.nick) && a.password) : [];
      sessions = Array.isArray(data.sessions) ? data.sessions.filter((s) => s && s.hash && s.account) : [];
    } catch (err) {
      if (err.code !== 'ENOENT') log(`AVISO: não deu pra ler as contas (${err.message}).`);
    }
    for (const a of accounts) {
      if (!a.obsKey) a.obsKey = newSecret(18);
      delete a.tester; // o "Usuário de testes" saiu: a marca antiga some do arquivo
    }
  }
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ accounts, sessions }, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch (err) {
      log(`AVISO: não deu pra salvar as contas (${err.message}).`);
    }
  }
  const saveSoon = () => { if (!saveTimer) saveTimer = setTimeout(saveNow, 1000); };

  const byId = (id) => accounts.find((a) => a.id === id) || null;
  const byNick = (nick) => {
    const key = nickKey(nick);
    return key ? accounts.find((a) => nickKey(a.nick) === key) || null : null;
  };
  const publicAccount = (a) => ({ id: a.id, nick: a.nick, admin: Boolean(a.admin || a.root), root: Boolean(a.root), mustChange: Boolean(a.mustChange), createdAt: a.createdAt });
  function nickProblem(nick, except = null) {
    const clean = cleanNick(nick);
    if (!clean) return __('Escolha um nick.');
    const other = byNick(clean);
    if (other && other.id !== except) return __('Já existe uma conta com esse nick.');
    return null;
  }

  // A conta Admin. Com a senha do servidor (fixed, o ADMIN_PASSWORD): a senha dela é essa,
  // conferida a cada início (mudou a variável, muda a senha e as sessões dela caem). Sem:
  // criada na primeira vez (ou com senha nova, se reset) com uma senha aleatória, que aparece
  // no log uma vez só.
  let rootFixed = false;
  function newRoot() {
    let nick = 'Admin'; // i18n-ok
    for (let i = 2; byNick(nick); i += 1) nick = `Admin${i}`; // i18n-ok
    const root = { id: newId(), nick, root: true, admin: true, createdAt: now(), obsKey: newSecret(18) };
    accounts.unshift(root);
    return root;
  }
  async function ensureRoot({ reset = false, fixed = null } = {}) {
    let root = accounts.find((a) => a.root);
    if (fixed && passwordProblem(fixed)) {
      log(`AVISO: o ADMIN_PASSWORD precisa de pelo menos ${MIN_PASSWORD} caracteres para ser a senha da conta Admin. Ela segue com a senha do log.`);
      fixed = null;
    }
    rootFixed = Boolean(fixed);
    if (fixed) {
      if (root && !root.mustChange && await checkPassword(fixed, root.password)) return null;
      const created = !root;
      if (!root) root = newRoot();
      root.password = await hashPassword(fixed);
      root.mustChange = false;
      revokeSessions(root.id);
      saveNow();
      log(`Conta de administração ${created ? 'criada' : 'atualizada'}: nick "${root.nick}", com a senha do ADMIN_PASSWORD.`);
      return { nick: root.nick, fixed: true };
    }
    if (root && !reset) return null;
    const password = readablePassword();
    if (!root) root = newRoot();
    root.password = await hashPassword(password);
    root.mustChange = true;
    revokeSessions(root.id);
    saveNow();
    const line = '='.repeat(64);
    log(line);
    log(`Conta de administração ${reset ? 'com senha nova' : 'criada'}: nick "${root.nick}", senha: ${password}`);
    log('Entre com ela em /admin (ou na página da sala) pra abrir a administração (no');
    log('primeiro acesso ela pede uma senha sua). Esta senha não aparece de novo: guarde ou troque.');
    log(line);
    return { nick: root.nick, password };
  }

  async function create({ nick, password, admin = false }) {
    const problem = nickProblem(nick) || passwordProblem(password);
    if (problem) return { error: problem };
    const account = { id: newId(), nick: cleanNick(nick), password: await hashPassword(password), admin: Boolean(admin), mustChange: true, createdAt: now(), obsKey: newSecret(18) };
    if (nickProblem(account.nick)) return { error: __('Já existe uma conta com esse nick.') }; // criada no meio
    accounts.push(account);
    saveNow();
    return { ok: true, account: publicAccount(account) };
  }

  // O painel muda: administração e senha (a nova vale como provisória: no
  // próximo acesso ela pede outra). A conta Admin não perde nada. Quem pode mudar o quê,
  // o admin.js decide.
  async function update(id, { admin, password } = {}) {
    const account = byId(id);
    if (!account) return { error: __('Essa conta não existe mais.') };
    if (password !== undefined) {
      const problem = passwordProblem(password);
      if (problem) return { error: problem };
      account.password = await hashPassword(password);
      account.mustChange = true;
      revokeSessions(id);
    }
    if (admin !== undefined && !account.root) account.admin = Boolean(admin);
    saveNow();
    return { ok: true, account: publicAccount(account) };
  }

  function remove(id) {
    const account = byId(id);
    if (!account) return { error: __('Essa conta não existe mais.') };
    if (account.root) return { error: __('A conta Admin não pode ser apagada.') };
    accounts = accounts.filter((a) => a !== account);
    revokeSessions(id);
    saveNow();
    return { ok: true };
  }

  function rename(id, nick) {
    const account = byId(id);
    if (!account) return { error: __('Essa conta não existe mais.') };
    const problem = nickProblem(nick, id);
    if (problem) return { error: problem };
    account.nick = cleanNick(nick);
    saveNow();
    return { ok: true, account: publicAccount(account) };
  }

  // A própria pessoa troca a senha (com a atual, menos no primeiro acesso, quando a atual
  // é a provisória que ela acabou de usar). As outras sessões dela caem.
  async function changePassword(id, { current, next, keepToken = null }) {
    const account = byId(id);
    if (!account) return { error: __('Essa conta não existe mais.') };
    if (account.root && rootFixed) return { error: __('A senha da conta Admin é o ADMIN_PASSWORD do servidor.') };
    if (!account.mustChange && !(await checkPassword(String(current || ''), account.password))) return { error: __('A senha atual não confere.') };
    const problem = passwordProblem(next);
    if (problem) return { error: problem };
    if (await checkPassword(next, account.password)) return { error: __('A senha nova precisa ser diferente da atual.') };
    account.password = await hashPassword(next);
    account.mustChange = false;
    revokeSessions(id, keepToken);
    saveNow();
    return { ok: true, account: publicAccount(account) };
  }

  // Muitas tentativas de um mesmo endereço (ou senhas erradas numa conta): espera uns minutos.
  const recent = (map, key, windowMs) => {
    const t = now();
    const list = (map.get(key) || []).filter((at) => t - at < windowMs);
    if (list.length) map.set(key, list); else map.delete(key);
    return list;
  };
  function sweep(map, windowMs) {
    if (map.size < 10000) return;
    for (const key of [...map.keys()]) recent(map, key, windowMs);
  }
  const TOO_MANY = { error: __('Muitas tentativas. Espere uns minutos e tente de novo.') };
  async function login(nick, password, address = '') {
    const where = addressKey(address);
    const who = nickKey(nick);
    sweep(tries, LOGIN_WINDOW_MS);
    sweep(fails, ACCOUNT_WINDOW_MS);
    if (recent(tries, where, LOGIN_WINDOW_MS).length >= LOGIN_MAX_TRIES) return TOO_MANY;
    if (who && recent(fails, who, ACCOUNT_WINDOW_MS).length >= ACCOUNT_MAX_FAILS) return TOO_MANY;
    tries.set(where, [...recent(tries, where, LOGIN_WINDOW_MS), now()]);
    const release = await slot();
    if (!release) return TOO_MANY;
    let ok = false;
    let account = null;
    try {
      account = byNick(nick);
      ok = account
        ? await checkPassword(String(password || ''), account.password)
        : (await checkPassword(String(password || ''), await dummyHash), false);
    } finally { release(); }
    if (!ok) {
      if (who) fails.set(who, [...recent(fails, who, ACCOUNT_WINDOW_MS), now()]);
      return { error: __('Nick ou senha errados.') };
    }
    tries.delete(where);
    fails.delete(who);
    const token = newSecret();
    sessions.push({ hash: sha256(token), account: account.id, createdAt: now(), seenAt: now() });
    saveSoon();
    return { ok: true, token, account: publicAccount(account) };
  }

  // A sessão do token (null se não vale mais). Marca o uso (pra expirar só as paradas).
  function resume(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const hash = sha256(token);
    const session = sessions.find((s) => s.hash === hash);
    if (!session) return null;
    const account = byId(session.account);
    const days = sessionDays();
    if (!account || (days > 0 && now() - session.seenAt > days * 24 * 3600 * 1000)) {
      sessions = sessions.filter((s) => s !== session);
      saveSoon();
      return null;
    }
    if (now() - session.seenAt > 3600000) { session.seenAt = now(); saveSoon(); }
    return publicAccount(account);
  }
  function logout(token) {
    if (typeof token !== 'string') return;
    const hash = sha256(token);
    const before = sessions.length;
    sessions = sessions.filter((s) => s.hash !== hash);
    if (sessions.length !== before) saveSoon();
  }
  function revokeSessions(id, exceptToken = null) {
    const keep = exceptToken ? sha256(exceptToken) : null;
    sessions = sessions.filter((s) => s.account !== id || s.hash === keep);
  }

  // Chave do OBS (o "Bearer Token" do WHIP): de quem é.
  const obsKeyOf = (id) => (byId(id) || {}).obsKey || null;
  const byObsKey = (key) => {
    if (typeof key !== 'string' || !key) return null;
    // O tamanho em bytes: com acentos, o mesmo número de letras ocupa mais, e a comparação falharia.
    const given = Buffer.from(key);
    const account = accounts.find((a) => {
      const own = Buffer.from(a.obsKey || '');
      return own.length === given.length && crypto.timingSafeEqual(own, given);
    });
    return account ? publicAccount(account) : null;
  };

  load();
  return {
    ensureRoot, rootPasswordFixed: () => rootFixed, create, update, remove, rename, changePassword, login, resume, logout, revokeSessions,
    list: () => accounts.map(publicAccount),
    get: (id) => { const a = byId(id); return a ? publicAccount(a) : null; },
    byNick: (nick) => { const a = byNick(nick); return a ? publicAccount(a) : null; },
    obsKeyOf, byObsKey, nickProblem, flush: saveNow,
  };
}

module.exports = { createAccounts, cleanNick, nickKey, readablePassword, passwordProblem, MIN_PASSWORD };

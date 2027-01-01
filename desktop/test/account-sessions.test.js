// Contas: o que acontece com as sessões abertas (sala e painel) quando a senha ou a conta muda.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const { createAdmin } = require('../../server/admin');
const { createAccounts } = require('../../server/accounts');
const { createAccountAuth } = require('../../server/account-auth');
const { createRoomConfig } = require('../../server/room-config');

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-sess-'));
  const accounts = createAccounts({ file: path.join(dir, 'accounts.json'), log() {} });
  await accounts.ensureRoot({ fixed: 'senha-do-dono' });
  const ana = (await accounts.create({ nick: 'Ana', password: 'provisoria', admin: true })).account;
  const bia = (await accounts.create({ nick: 'Bia', password: 'senha-da-bia' })).account;
  await accounts.changePassword(ana.id, { next: 'senha-da-ana' });
  const users = new Map(), sockets = new Map();
  const io = { sockets: { sockets } };
  const accountAuth = createAccountAuth({ io, accounts, users, removeUser: (s) => users.delete(s.id), allow: () => true, clientAddress: () => '192.0.2.9' });
  const app = express(), router = express.Router();
  createAdmin({ router, io, users, accounts, accountAuth, config: createRoomConfig(), moderate: {}, clearChat() {}, onSettings() {}, logEvent() {}, version: 'test', obsAvailable: false });
  app.use('/admin', router);
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => { accounts.flush(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const api = (action, data, cookie = '') => fetch(`http://127.0.0.1:${server.address().port}/admin/api/${action}`, data === undefined ? { headers: { cookie } }
    : { method: 'POST', headers: { cookie, 'Content-Type': 'application/json', 'X-WSS-Admin': '1' }, body: JSON.stringify(data) });
  const panel = async (nick, password) => {
    const res = await api('login', { nick, password });
    assert.equal(res.status, 200);
    return res.headers.get('set-cookie').split(';')[0];
  };
  const status = async (cookie) => (await api('state', undefined, cookie)).status;
  function connect(id) {
    const handlers = {};
    const socket = { id, data: {}, handshake: { headers: {} }, on: (event, fn) => { handlers[event] = fn; }, emit() {} };
    sockets.set(id, socket);
    accountAuth.attach(socket);
    return { socket, send: (event, msg) => new Promise((resolve) => { handlers[event](msg, resolve); }) };
  }
  return { accounts, accountAuth, users, ana, bia, api, panel, status, connect };
}

test('senha trocada pelo painel: as outras sessões do painel caem, a deste navegador e as de outras contas ficam', async (t) => {
  const { api, panel, status } = await setup(t);
  const here = await panel('Ana', 'senha-da-ana'), other = await panel('Ana', 'senha-da-ana'), root = await panel('Admin', 'senha-do-dono');
  assert.equal((await api('password', { current: 'errada', next: 'senha-nova' }, here)).status, 400);
  assert.equal(await status(other), 200, 'senha errada não derruba ninguém');
  assert.equal((await api('password', { current: 'senha-da-ana', next: 'senha-nova' }, here)).status, 200);
  assert.deepEqual([await status(here), await status(other), await status(root)], [200, 401, 200]);
});

test('senha trocada pela sala: todas as sessões do painel dessa conta caem', async (t) => {
  const { panel, status, connect } = await setup(t);
  const cookie = await panel('Ana', 'senha-da-ana');
  const room = connect('s1');
  assert.equal((await room.send('auth:login', { nick: 'Ana', password: 'senha-da-ana' })).ok, true);
  assert.equal((await room.send('auth:password', { current: 'senha-da-ana', next: 'senha-nova' })).ok, true);
  assert.equal(await status(cookie), 401);
});

test('outra conta na mesma conexão: sai da sala; a mesma conta de novo continua', async (t) => {
  const { accounts, users, ana, bia, connect } = await setup(t);
  const { socket, send } = connect('s1');
  const join = () => users.set('s1', { id: 's1', account: socket.data.account.id, admin: socket.data.account.admin });
  const { token } = await send('auth:login', { nick: 'Ana', password: 'senha-da-ana' });
  join();
  assert.equal((await send('auth:resume', { token })).ok, true);
  assert.equal(users.has('s1'), true, 'a mesma conta não sai');
  assert.equal((await send('auth:login', { nick: 'Bia', password: 'errada' })).ok, undefined);
  assert.equal(users.has('s1'), true, 'senha errada não tira da sala');
  assert.equal((await send('auth:login', { nick: 'Bia', password: 'senha-da-bia' })).ok, true);
  assert.equal(users.has('s1'), false, 'login em outra conta');
  join();
  assert.equal((await send('auth:resume', { token })).ok, true);
  assert.equal(users.has('s1'), false, 'sessão de outra conta');
  // Entra na outra conta enquanto a troca de senha da primeira ainda é conferida.
  const bias = (await accounts.login('Bia', 'senha-da-bia')).token;
  const changing = send('auth:password', { current: 'senha-da-ana', next: 'senha-nova' });
  await send('auth:resume', { token: bias });
  join();
  assert.equal((await changing).ok, true);
  assert.equal(socket.data.account.id, bia.id);
  assert.equal(users.get('s1').account, bia.id);
  assert.notEqual(ana.id, bia.id);
});

test('chave do OBS: errada com acentos e o mesmo tamanho é só recusada', async (t) => {
  const { accounts, ana } = await setup(t);
  const key = accounts.obsKeyOf(ana.id);
  assert.equal(accounts.byObsKey('é'.repeat(key.length)), null);
  assert.equal(accounts.byObsKey(key).id, ana.id);
});

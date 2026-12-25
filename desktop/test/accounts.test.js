const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createAccounts } = require('../../server/accounts');

const tempFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wss-acc-')), 'accounts.json');
const quiet = () => {};

test('contas: Admin criado uma vez, com senha no log; entra e troca a senha no primeiro acesso', async () => {
  const file = tempFile();
  const lines = [];
  const acc = createAccounts({ file, log: (l) => lines.push(l) });
  const root = await acc.ensureRoot();
  assert.equal(root.nick, 'Admin');
  assert.ok(lines.some((l) => l.includes(root.password)), 'a senha aparece no log');
  assert.equal(await acc.ensureRoot(), null, 'na segunda vez não cria de novo');
  const login = await acc.login('admin', root.password, 'ip1');
  assert.equal(login.ok, true);
  assert.equal(login.account.root, true);
  assert.equal(login.account.mustChange, true);
  assert.equal((await acc.changePassword(login.account.id, { next: '123' })).error, 'A senha precisa de pelo menos 6 caracteres.');
  assert.equal((await acc.changePassword(login.account.id, { next: root.password })).error, 'A senha nova precisa ser diferente da atual.');
  assert.equal((await acc.changePassword(login.account.id, { next: 'minha-senha', keepToken: login.token })).ok, true);
  assert.equal(acc.resume(login.token).mustChange, false, 'a sessão atual continua');
  // Depois do primeiro acesso, trocar exige a atual.
  assert.equal((await acc.changePassword(login.account.id, { current: 'errada', next: 'outra-senha' })).error, 'A senha atual não confere.');
  // Lê de novo do arquivo (o servidor reiniciou): tudo continua.
  acc.flush();
  const again = createAccounts({ file, log: quiet });
  assert.equal(again.resume(login.token).nick, 'Admin');
  assert.equal((await again.login('Admin', 'minha-senha', 'ip1')).ok, true);
  // Reset (variável ADMIN_RESET_PASSWORD): senha nova e as sessões caem.
  const reset = await again.ensureRoot({ reset: true });
  assert.notEqual(reset.password, root.password);
  assert.equal(again.resume(login.token), null);
});

test('contas: com o ADMIN_PASSWORD, ele é a senha do Admin; mudou a variável, muda a senha', async () => {
  const file = tempFile();
  const lines = [];
  const acc = createAccounts({ file, log: (l) => lines.push(l) });
  const root = await acc.ensureRoot({ fixed: 'senha-do-servidor' });
  assert.equal(root.nick, 'Admin');
  assert.equal(root.password, undefined, 'sem senha aleatória');
  assert.ok(lines.some((l) => l.includes('com a senha do ADMIN_PASSWORD')) && !lines.some((l) => l.includes('senha-do-servidor')), 'o log avisa sem mostrar a senha');
  assert.equal(acc.rootPasswordFixed(), true);
  const login = await acc.login('Admin', 'senha-do-servidor', 'ip1');
  assert.equal(login.ok, true);
  assert.equal(login.account.mustChange, false, 'a senha é a do dono: não pede outra');
  assert.equal((await acc.changePassword(login.account.id, { current: 'senha-do-servidor', next: 'outra-senha' })).error, 'A senha da conta Admin é o ADMIN_PASSWORD do servidor.');
  assert.equal(await acc.ensureRoot({ fixed: 'senha-do-servidor' }), null, 'mesma senha: nada muda');
  assert.ok(acc.resume(login.token), 'a sessão continua');
  // O servidor reinicia com outra senha: ela vale e as sessões do Admin caem.
  acc.flush();
  const again = createAccounts({ file, log: quiet });
  assert.equal((await again.ensureRoot({ fixed: 'senha-nova-do-servidor' })).fixed, true);
  assert.equal(again.resume(login.token), null);
  assert.equal((await again.login('Admin', 'senha-do-servidor', 'ip1')).ok, undefined);
  assert.equal((await again.login('Admin', 'senha-nova-do-servidor', 'ip2')).ok, true);
  // Sem a variável: a senha fica a última e o Admin troca pelo painel de novo.
  assert.equal(await again.ensureRoot(), null);
  assert.equal(again.rootPasswordFixed(), false);
  const id = again.list().find((a) => a.root).id;
  assert.equal((await again.changePassword(id, { current: 'senha-nova-do-servidor', next: 'minha-senha' })).ok, true);
  // Senha curta demais na variável: segue a senha aleatória do log.
  const short = createAccounts({ file: tempFile(), log: (l) => lines.push(l) });
  const made = await short.ensureRoot({ fixed: '123' });
  assert.ok(made.password && made.password !== '123', 'senha aleatória');
  assert.equal(short.rootPasswordFixed(), false);
  assert.ok(lines.some((l) => l.includes('precisa de pelo menos 6 caracteres')));
});

test('contas: nick único (sem diferenciar maiúsculas), criar, renomear, apagar', async () => {
  const acc = createAccounts({ file: tempFile(), log: quiet });
  await acc.ensureRoot();
  const ana = await acc.create({ nick: 'Ana', password: 'senha-ana' });
  assert.equal(ana.ok, true);
  assert.equal(ana.account.mustChange, true, 'conta nova: troca a senha no primeiro acesso');
  assert.equal((await acc.create({ nick: '  ana ', password: 'outra-senha' })).error, 'Já existe uma conta com esse nick.');
  assert.equal((await acc.create({ nick: 'ADMIN', password: 'outra-senha' })).error, 'Já existe uma conta com esse nick.');
  assert.equal((await acc.create({ nick: '', password: 'outra-senha' })).error, 'Escolha um nick.');
  assert.equal((await acc.create({ nick: 'Bia', password: '12' })).error, 'A senha precisa de pelo menos 6 caracteres.');
  const bia = await acc.create({ nick: 'Bia', password: 'senha-bia', admin: true });
  assert.equal(bia.account.admin, true);
  assert.equal(acc.rename(bia.account.id, 'ANA').error, 'Já existe uma conta com esse nick.');
  assert.equal(acc.rename(bia.account.id, 'bia').ok, true, 'o próprio nick com outra caixa pode');
  assert.equal(acc.rename(bia.account.id, 'Beatriz').account.nick, 'Beatriz');
  assert.equal((await acc.login('beatriz', 'senha-bia', 'ip')).ok, true);
  const root = acc.list().find((a) => a.root);
  assert.equal(acc.remove(root.id).error, 'A conta Admin não pode ser apagada.');
  assert.equal((await acc.update(root.id, { admin: false })).account.admin, true, 'o Admin não perde a administração');
  const session = await acc.login('Ana', 'senha-ana', 'ip');
  assert.equal(acc.remove(ana.account.id).ok, true);
  assert.equal(acc.resume(session.token), null, 'apagou: a sessão cai');
  assert.equal((await acc.login('Ana', 'senha-ana', 'ip')).error, 'Nick ou senha errados.');
});

test('contas: reset de senha pelo painel, sessões, chave do OBS e limite de tentativas', async () => {
  const acc = createAccounts({ file: tempFile(), log: quiet });
  const { account } = await acc.create({ nick: 'Caio', password: 'senha-caio' });
  const first = await acc.login('Caio', 'senha-caio', 'ip');
  await acc.changePassword(account.id, { next: 'senha-nova-caio', keepToken: first.token });
  assert.equal((await acc.update(account.id, { password: 'provisoria' })).account.mustChange, true);
  assert.equal(acc.resume(first.token), null, 'senha resetada: as sessões caem');
  const key = acc.obsKeyOf(account.id);
  assert.ok(key && key.length >= 20);
  assert.equal(acc.byObsKey(key).nick, 'Caio');
  assert.equal(acc.byObsKey('x'.repeat(key.length)), null);
  const second = await acc.login('Caio', 'provisoria', 'ip');
  acc.logout(second.token);
  assert.equal(acc.resume(second.token), null, 'saiu: a sessão some');
  for (let i = 0; i < 10; i += 1) await acc.login('Caio', 'errada', 'atacante');
  assert.match((await acc.login('Caio', 'provisoria', 'atacante')).error, /Muitas tentativas/);
  assert.equal((await acc.login('Caio', 'provisoria', 'outro-ip')).ok, true, 'outro endereço continua podendo');
});

test('contas: o "Usuário de testes" saiu (a marca antiga some e não volta)', async () => {
  const file = tempFile();
  const acc = createAccounts({ file, log: quiet });
  await acc.ensureRoot();
  const tess = await acc.create({ nick: 'Tess', password: 'senha-tess', tester: true });
  assert.equal('tester' in tess.account, false, 'criar ignora a marca');
  assert.equal('tester' in (await acc.update(tess.account.id, { tester: true })).account, false, 'mudar também');
  acc.flush();
  // Arquivo de antes (com a marca): ao abrir, ela some de tudo, inclusive do arquivo.
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.accounts.find((x) => x.nick === 'Tess').tester = true;
  fs.writeFileSync(file, JSON.stringify(data));
  const again = createAccounts({ file, log: quiet });
  assert.equal('tester' in again.byNick('tess'), false);
  assert.equal('tester' in (await again.login('Tess', 'senha-tess', 'ip')).account, false);
  again.flush();
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).accounts.some((x) => 'tester' in x), false);
});

test('contas: a sessão sai sozinha no tempo escolhido na administração, ou nunca', async () => {
  const file = tempFile();
  const day = 24 * 3600 * 1000;
  let at = 1e12, days = 7;
  const acc = createAccounts({ file, log: () => {}, now: () => at, sessionDays: () => days });
  await acc.create({ nick: 'Ana', password: 'senha-da-ana' });
  const enter = async () => (await acc.login('Ana', 'senha-da-ana', '1.1.1.1')).token;
  let token = await enter();
  at += 6 * day; assert.ok(acc.resume(token)); // usar renova
  at += 6 * day; assert.ok(acc.resume(token));
  at += 8 * day; assert.equal(acc.resume(token), null);
  token = await enter(); days = 0;
  at += 4000 * day; assert.ok(acc.resume(token));
});

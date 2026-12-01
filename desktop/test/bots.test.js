// Bots da sala (server/bots.js): criar com nome e token, conferir o token, trocar o token,
// renomear e apagar. O arquivo guarda só o hash do token.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createBots } = require('../../server/bots');

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wss-bots-')), 'bots.json');

test('cria o bot: o token aparece uma vez e confere; no arquivo só o hash', () => {
  const file = tmpFile();
  const bots = createBots({ file, log: () => {} });
  const { bot, token } = bots.create('  Música  ');
  assert.equal(bot.name, 'Música');
  assert.match(bot.id, /^[0-9a-f]{32}$/);
  assert.match(token, /^wssbot_[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(bots.verify(token), bot);
  assert.equal(bots.verify(token + 'x'), null);
  assert.equal(bots.verify('qualquer'), null);
  const saved = fs.readFileSync(file, 'utf8');
  assert.ok(!saved.includes(token), 'o token não fica no arquivo');
  // Abriu de novo (servidor reiniciou): o mesmo token vale.
  assert.equal(createBots({ file, log: () => {} }).verify(token).id, bot.id);
});

test('nome: obrigatório, sem repetir (maiúscula e acento contam igual)', () => {
  const bots = createBots({ file: tmpFile(), log: () => {} });
  assert.equal(bots.create('').error, 'Dê um nome para o bot.');
  bots.create('DJ');
  assert.equal(bots.create('dj').error, 'Já existe um bot com esse nome.');
  const other = bots.create('Rádio').bot;
  assert.equal(bots.rename(other.id, 'DJ').error, 'Já existe um bot com esse nome.');
  assert.equal(bots.rename(other.id, 'Rádio 2').bot.name, 'Rádio 2');
});

test('token novo: o antigo para de valer; apagar o bot apaga o token', () => {
  const bots = createBots({ file: tmpFile(), log: () => {} });
  const { bot, token } = bots.create('DJ');
  const fresh = bots.rotate(bot.id).token;
  assert.notEqual(fresh, token);
  assert.equal(bots.verify(token), null);
  assert.equal(bots.verify(fresh).id, bot.id);
  assert.equal(bots.remove(bot.id), true);
  assert.equal(bots.verify(fresh), null);
  assert.equal(bots.remove(bot.id), false);
  assert.deepEqual(bots.list(), []);
});

test('kit de bot: o ritmo do vídeo (bots/pacer.js) é o mesmo do app (desktop/pacer.js)', () => {
  const root = path.join(__dirname, '..', '..');
  assert.equal(fs.readFileSync(path.join(root, 'bots', 'pacer.js'), 'utf8'), fs.readFileSync(path.join(root, 'desktop', 'pacer.js'), 'utf8'));
});

test('perfil: cor e foto ficam salvas; apagar o bot apaga a foto', () => {
  const file = tmpFile();
  const bots = createBots({ file, log: () => {} });
  const { bot } = bots.create('DJ');
  assert.equal(bots.setColor(bot.id, 'azul').error, 'Cor inválida.');
  assert.equal(bots.setColor(bot.id, '#FF8800').bot.color, '#ff8800');
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(20, 1)]);
  assert.equal(bots.setAvatar(bot.id, png, 'text/html').error, 'Use uma foto PNG, JPG, WebP ou GIF.');
  const saved = bots.setAvatar(bot.id, png, 'image/png').bot;
  assert.match(saved.avatar, /^[0-9a-f]{32}$/);
  // Reiniciou: a cor e a foto continuam.
  const again = createBots({ file, log: () => {} });
  assert.equal(again.get(bot.id).color, '#ff8800');
  assert.deepEqual(again.avatar(bot.id).buf, png);
  assert.equal(again.avatar(bot.id).type, 'image/png');
  assert.equal(again.setColor(bot.id, null).bot.color, null);
  assert.equal(again.setAvatar(bot.id, null).bot.avatar, null);
  assert.equal(again.avatar(bot.id), null);
  again.setAvatar(bot.id, png, 'image/png');
  const photo = path.join(path.dirname(file), 'bot-avatars', bot.id);
  assert.ok(fs.existsSync(photo));
  again.remove(bot.id);
  assert.ok(!fs.existsSync(photo), 'a foto sai junto com o bot');
});

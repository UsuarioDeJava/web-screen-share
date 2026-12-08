// Comandos de bot (server/bot-commands.js): a lista que o bot registra e o que a pessoa digita.
const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanCommands, parseCommand, usage } = require('../../server/bot-commands');

const TOCAR = { name: 'tocar', description: 'Toca uma música', options: [
  { name: 'musica', description: 'Nome ou link', type: 'string', required: true },
] };
const VOLUME = { name: 'volume', description: 'Muda o volume', options: [
  { name: 'nivel', description: 'De 0 a 100', type: 'integer', required: true, min: 0, max: 100 },
  { name: 'suave', description: 'Aos poucos', type: 'boolean' },
] };
const MODO = { name: 'modo', description: 'Escolhe o modo', options: [
  { name: 'qual', description: 'O modo', choices: [{ name: 'Lo-fi', value: 'lofi' }, { name: 'Rock pesado', value: 'rock' }], required: true },
  { name: 'para', description: 'Para quem', type: 'user' },
] };
const PESO = { name: 'peso', description: 'Peso', options: [{ name: 'kg', description: 'Quilos', type: 'number', min: 0.5 }] };

test('registrar: confere nome, descrição, opções e tipos', () => {
  const { commands } = cleanCommands([TOCAR, VOLUME, MODO, { name: '  FILA ', description: ' Mostra   a fila ' }]);
  assert.deepEqual(commands.map((c) => c.name), ['tocar', 'volume', 'modo', 'fila']);
  assert.equal(commands[3].description, 'Mostra a fila');
  assert.deepEqual(commands[3].options, []);
  assert.deepEqual(commands[2].options[0], { name: 'qual', description: 'O modo', type: 'string', required: true,
    choices: [{ name: 'Lo-fi', value: 'lofi' }, { name: 'Rock pesado', value: 'rock' }] });
  assert.deepEqual(commands[1].options[0], { name: 'nivel', description: 'De 0 a 100', type: 'integer', required: true, min: 0, max: 100 });
  assert.equal(cleanCommands([{ name: 'música', description: 'Com acento' }]).commands[0].name, 'música');
  assert.deepEqual(cleanCommands([]).commands, []);
});

test('registrar: os erros dizem o que corrigir', () => {
  assert.equal(cleanCommands('x').error, 'Mande uma lista de comandos.');
  assert.match(cleanCommands([{ name: 'com espaço', description: 'x' }]).error, /^Nome de comando inválido: com espaço\./);
  assert.match(cleanCommands([{ name: '/tocar', description: 'x' }]).error, /^Nome de comando inválido/);
  assert.equal(cleanCommands([TOCAR, TOCAR]).error, 'Comando repetido: /tocar.');
  assert.equal(cleanCommands([{ name: 'a' }]).error, 'Falta a descrição de /a.');
  assert.match(cleanCommands([{ name: 'a', description: 'x', options: [{ name: 'b', description: 'y', type: 'data' }] }]).error, /tipo inválido na opção b/);
  assert.equal(cleanCommands([{ name: 'a', description: 'x', options: [{ name: 'b', description: 'y' }, { name: 'c', description: 'z', required: true }] }]).error,
    '/a: as opções obrigatórias vêm antes das opcionais.');
  assert.match(cleanCommands([{ name: 'a', description: 'x', options: [{ name: 'b', description: 'y', type: 'boolean', choices: ['x'] }] }]).error, /escolhas inválidas/);
  assert.match(cleanCommands([{ name: 'a', description: 'x', options: [{ name: 'b', description: 'y', type: 'integer', min: 5, max: 1 }] }]).error, /min e max/);
  assert.equal(cleanCommands(Array.from({ length: 51 }, (_, i) => ({ name: `c${i}`, description: 'x' }))).error, 'No máximo 50 comandos.');
  assert.match(cleanCommands([{ name: 'a', description: 'x', options: Array.from({ length: 11 }, (_, i) => ({ name: `o${i}`, description: 'y' })) }]).error, /no máximo 10 opções/);
});

test('usar: separa as opções, converte e confere', () => {
  const { commands } = cleanCommands([TOCAR, VOLUME, MODO, PESO, { name: 'fila', description: 'A fila' }]);
  const catalog = commands.map((command) => ({ to: 'bot1', bot: 'DJ', command }));
  const people = [{ id: 'p1', name: 'Ana Maria' }, { id: 'p2', name: 'Bruno' }];
  const findUser = (name) => people.find((p) => p.name.toLowerCase() === name.toLowerCase()) || null;
  const run = (text) => parseCommand(text, catalog, { findUser });

  assert.equal(run('oi'), null, 'não começa com /');
  assert.equal(run('/naoexiste x'), null, 'comando de ninguém: mensagem normal');
  const tocar = run('/tocar  never gonna   give you up ');
  assert.deepEqual(tocar.options, { musica: 'never gonna   give you up' }, 'a última opção de texto fica com o resto');
  assert.equal(tocar.entry.to, 'bot1');
  assert.equal(run('/TOCAR x').command.name, 'tocar');
  assert.equal(run('/tocar').error, 'Falta musica. Use /tocar <musica>.');
  assert.deepEqual(run('/volume 40 sim').options, { nivel: 40, suave: true });
  assert.deepEqual(run('/volume 40').options, { nivel: 40 });
  assert.deepEqual(run('/volume 0 não').options, { nivel: 0, suave: false });
  assert.equal(run('/volume 101').error, 'nivel vai de 0 a 100.');
  assert.equal(run('/volume 4.5').error, 'nivel precisa ser um número inteiro.');
  assert.equal(run('/volume dez').error, 'nivel precisa ser um número inteiro.');
  assert.equal(run('/volume 10 talvez').error, 'suave precisa ser sim ou não.');
  assert.equal(run('/volume 10 sim mais').error, 'Opções demais. Use /volume <nivel> [suave].');
  assert.deepEqual(run('/modo lofi').options, { qual: 'lofi' });
  assert.deepEqual(run('/modo "rock pesado" @Ana Maria').options, { qual: 'rock', para: { id: 'p1', name: 'Ana Maria' } });
  assert.deepEqual(run('/modo LO-FI bruno').options, { qual: 'lofi', para: { id: 'p2', name: 'Bruno' } });
  assert.equal(run('/modo jazz').error, 'qual: escolha entre Lo-fi ou Rock pesado.');
  assert.equal(run('/modo lofi @Carla').error, 'Ninguém chamado Carla na sala.');
  assert.deepEqual(run('/peso 2,5').options, { kg: 2.5 });
  assert.equal(run('/peso 0.1').error, 'kg precisa ser no mínimo 0.5.');
  assert.deepEqual(run('/fila').options, {});
  assert.equal(run('/fila agora').error, 'Opções demais. Use /fila.');
  assert.equal(usage(commands[2]), '/modo <qual> [para]');
});

test('usar: dois bots com o mesmo comando, vale o escolhido na lista', () => {
  const { commands } = cleanCommands([{ name: 'pular', description: 'Pula' }]);
  const catalog = [{ to: 'bot1', bot: 'DJ', command: commands[0] }, { to: 'bot2', bot: 'Rádio', command: commands[0] }];
  assert.equal(parseCommand('/pular', catalog).entry.to, 'bot1');
  assert.equal(parseCommand('/pular', catalog, { prefer: 'bot2' }).entry.to, 'bot2');
  assert.equal(parseCommand('/pular', catalog, { prefer: 'outro' }).entry.to, 'bot1');
});

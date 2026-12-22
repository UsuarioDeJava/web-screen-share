// Comandos de bot (API.md, "Comandos"): o bot registra a lista; quem está na sala digita
// /comando e vê a lista para completar. O servidor lê o que foi digitado, confere as opções
// e entrega ao bot já separado.
//
// cleanCommands(raw) -> { commands } ou { error }: a lista do bot, conferida.
// parseCommand(text, catalog, { prefer, findUser }) -> null (não é comando de nenhum bot),
//   { error } (falta opção, valor inválido...) ou { entry, command, options, args }.
//   catalog: [{ to, command }] (to: o id do bot na sala). findUser(nome) -> { id, name } ou null.
// usage(command): "/tocar <musica> [volume]".

const i18n = require('../desktop/shared/i18n'); // __ na língua de quem pediu (lang.js)
const MAX_COMMANDS = 50;
const MAX_OPTIONS = 10;
const MAX_CHOICES = 25;
const MAX_BYTES = 32 * 1024;
const TYPES = ['string', 'integer', 'number', 'boolean', 'user'];
const NAME = /^[\p{Ll}\p{Lo}\p{N}][\p{Ll}\p{Lo}\p{N}_-]{0,31}$/u;
// Sim e não nas línguas do app (sem acento: ver fold).
const YES = ['sim', 's', 'yes', 'y', 'true', '1', 'on', 'ligar', 'ligado', 'si', 'oui', 'ja', 'да', 'はい', '是'];
const NO = ['nao', 'n', 'no', 'false', '0', 'off', 'desligar', 'desligado', 'non', 'nein', 'нет', 'いいえ', '否', '不'];

const fold = (text) => String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const clean = (value, max) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const cleanName = (value) => {
  const name = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return NAME.test(name) ? name : null;
};
const finite = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

function cleanOption(raw, command) {
  const where = `/${command}`;
  if (!raw || typeof raw !== 'object') return { error: __('{where}: opção inválida.', { where }) };
  const name = cleanName(raw.name);
  if (!name) return { error: __('{where}: nome de opção inválido. Use letras minúsculas, números, - ou _, até 32.', { where }) };
  const description = clean(raw.description, 100);
  if (!description) return { error: __('{where}: falta a descrição da opção {name}.', { where, name }) };
  const type = raw.type === undefined ? 'string' : raw.type;
  if (!TYPES.includes(type)) return { error: __('{where}: tipo inválido na opção {name}. Use string, integer, number, boolean ou user.', { where, name }) };
  const option = { name, description, type, required: raw.required === true };
  if (type === 'integer' || type === 'number') {
    const min = finite(raw.min), max = finite(raw.max);
    if ((min !== undefined && type === 'integer' && !Number.isInteger(min)) || (max !== undefined && type === 'integer' && !Number.isInteger(max))
      || (min !== undefined && max !== undefined && min > max)) return { error: __('{where}: min e max inválidos na opção {name}.', { where, name }) };
    if (min !== undefined) option.min = min;
    if (max !== undefined) option.max = max;
  }
  if (raw.choices !== undefined) {
    if (!['string', 'integer', 'number'].includes(type) || !Array.isArray(raw.choices) || !raw.choices.length || raw.choices.length > MAX_CHOICES) {
      return { error: __('{where}: escolhas inválidas na opção {name}. Use de 1 a {MAX_CHOICES}, em string, integer ou number.', { where, name, MAX_CHOICES }) };
    }
    const choices = [];
    for (const c of raw.choices) {
      const label = clean(c && typeof c === 'object' ? c.name : c, 100);
      let value = c && typeof c === 'object' ? c.value : c;
      if (value === undefined) value = label;
      const ok = type === 'string' ? typeof value === 'string' && value.trim() && value.length <= 100
        : type === 'integer' ? Number.isSafeInteger(value) : Number.isFinite(value);
      if (!label || !ok) return { error: __('{where}: escolha inválida na opção {name}.', { where, name }) };
      if (choices.some((x) => fold(x.name) === fold(label))) return { error: __('{where}: escolha repetida na opção {name}: {label}.', { where, name, label }) };
      choices.push({ name: label, value: type === 'string' ? value.trim() : value });
    }
    option.choices = choices;
  }
  return { option };
}

function cleanCommands(raw) {
  if (!Array.isArray(raw)) return { error: __('Mande uma lista de comandos.') };
  if (raw.length > MAX_COMMANDS) return { error: __('No máximo {MAX_COMMANDS} comandos.', { MAX_COMMANDS }) };
  const commands = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return { error: __('Comando inválido.') };
    const name = cleanName(item.name);
    if (!name) return { error: __('Nome de comando inválido: {name}. Use letras minúsculas, números, - ou _, até 32.', { name: clean(String(item.name ?? ''), 40) || '?' }) };
    if (commands.some((c) => c.name === name)) return { error: __('Comando repetido: /{name}.', { name }) };
    const description = clean(item.description, 100);
    if (!description) return { error: __('Falta a descrição de /{name}.', { name }) };
    const rawOptions = item.options === undefined ? [] : item.options;
    if (!Array.isArray(rawOptions) || rawOptions.length > MAX_OPTIONS) return { error: __('/{name}: no máximo {MAX_OPTIONS} opções, numa lista.', { name, MAX_OPTIONS }) };
    const options = [];
    for (const o of rawOptions) {
      const res = cleanOption(o, name);
      if (res.error) return res;
      if (options.some((x) => x.name === res.option.name)) return { error: __('/{name}: opção repetida: {name2}.', { name, name2: res.option.name }) };
      if (res.option.required && options.some((x) => !x.required)) return { error: __('/{name}: as opções obrigatórias vêm antes das opcionais.', { name }) };
      options.push(res.option);
    }
    commands.push({ name, description, options });
  }
  if (Buffer.byteLength(JSON.stringify(commands)) > MAX_BYTES) return { error: __('A lista de comandos passa de 32 KB.') };
  return { commands };
}

const usage = (command) => [`/${command.name}`, ...command.options.map((o) => (o.required ? `<${o.name}>` : `[${o.name}]`))].join(' ');

// Um valor por vez: entre aspas ("assim mesmo") ou até o próximo espaço.
function takeToken(rest) {
  if (rest.startsWith('"')) {
    const end = rest.indexOf('"', 1);
    return end < 0 ? { value: rest.slice(1), rest: '' } : { value: rest.slice(1, end), rest: rest.slice(end + 1).trimStart() };
  }
  const m = /^(\S+)\s*([\s\S]*)$/.exec(rest);
  return { value: m[1], rest: m[2] };
}
const unquote = (text) => (/^"[\s\S]*"$/.test(text) && text.length > 1 ? text.slice(1, -1) : text);

function convert(option, raw, findUser) {
  const value = raw.trim();
  if (option.type === 'user') {
    const user = findUser ? findUser(value.replace(/^@/, '').trim()) : null;
    return user ? { value: { id: user.id, name: user.name } } : { error: __('Ninguém chamado {replace} na sala.', { replace: value.replace(/^@/, '') }) };
  }
  if (option.type === 'boolean') {
    const f = fold(value);
    if (YES.includes(f)) return { value: true };
    if (NO.includes(f)) return { value: false };
    return { error: __('{name} precisa ser sim ou não.', { name: option.name }) };
  }
  if (option.choices) {
    const f = fold(value);
    const choice = option.choices.find((c) => fold(c.name) === f || fold(String(c.value)) === f);
    if (choice) return { value: choice.value };
    const names = option.choices.map((c) => c.name);
    const list = names.length > 8 ? `${names.slice(0, 8).join(', ')}…` : new Intl.ListFormat(i18n.locale(), { type: 'disjunction' }).format(names);
    return { error: __('{option}: escolha entre {list}.', { option: option.name, list }) };
  }
  if (option.type === 'integer' || option.type === 'number') {
    const text = value.replace(',', '.');
    const number = option.type === 'integer' ? (/^[+-]?\d+$/.test(text) ? Number(text) : NaN) : (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN);
    if (!Number.isFinite(number) || (option.type === 'integer' && !Number.isSafeInteger(number))) {
      return { error: option.type === 'integer' ? __('{option} precisa ser um número inteiro.', { option: option.name }) : __('{option} precisa ser um número.', { option: option.name }) };
    }
    const { min, max } = option;
    if ((min !== undefined && number < min) || (max !== undefined && number > max)) {
      return { error: min !== undefined && max !== undefined ? __('{option} vai de {min} a {max}.', { option: option.name, min, max })
        : min !== undefined ? __('{option} precisa ser no mínimo {min}.', { option: option.name, min }) : __('{option} precisa ser no máximo {max}.', { option: option.name, max }) };
    }
    return { value: number };
  }
  return { value: value.slice(0, 500) };
}

function parseCommand(text, catalog, { prefer = null, findUser = null } = {}) {
  const m = /^\/(\S+)(?:\s+([\s\S]*))?$/u.exec(typeof text === 'string' ? text : '');
  if (!m) return null;
  const typed = m[1].toLowerCase();
  let entries = catalog.filter((e) => e.command.name === typed);
  if (!entries.length) entries = catalog.filter((e) => fold(e.command.name) === fold(typed));
  if (!entries.length) return null;
  const entry = entries.find((e) => e.to === prefer) || entries[0];
  const { command } = entry;
  const args = (m[2] || '').trim();
  const options = {};
  let rest = args;
  for (let i = 0; i < command.options.length; i += 1) {
    const option = command.options[i];
    const last = i === command.options.length - 1;
    let raw = '';
    if (rest) {
      // A última opção de texto (ou pessoa) fica com o resto da linha, com espaços.
      if (last && (option.type === 'string' || option.type === 'user') && !option.choices) { raw = unquote(rest); rest = ''; }
      else ({ value: raw, rest } = takeToken(rest));
    }
    if (!raw.trim()) {
      if (option.required) return { error: __('Falta {option}. Use {usage}.', { option: option.name, usage: usage(command) }) };
      continue;
    }
    const res = convert(option, raw, findUser);
    if (res.error) return { error: res.error };
    options[option.name] = res.value;
  }
  if (rest.trim()) return { error: __('Opções demais. Use {usage}.', { usage: usage(command) }) };
  return { entry, command, options, args };
}

module.exports = { cleanCommands, parseCommand, usage, fold, MAX_COMMANDS, MAX_OPTIONS, MAX_CHOICES };

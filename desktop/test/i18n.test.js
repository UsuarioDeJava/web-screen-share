// Idiomas: todo texto do app traduzido em todas as línguas, com as mesmas variáveis e
// marcações, e nenhum texto novo sem passar pela tradução.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const i18n = require('../shared/i18n');
const { collect, sources, loadDicts, ROOT } = require('../../scripts/i18n/keys');
const { analyze } = require('../../scripts/i18n/scan');
const { eager } = require('../../scripts/i18n/eager');

const { keys } = collect();
const dicts = loadDicts();
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');
const list = (items) => items.slice(0, 30).join('\n') + (items.length > 30 ? `\n… mais ${items.length - 30}` : '');

test('idiomas: cada língua tem todos os textos do app, e nenhum que não existe mais', () => {
  assert.ok(keys.size > 2500, `achou só ${keys.size} textos`);
  assert.equal(Object.keys(dicts).length, i18n.languages().length - 1);
  const bad = [];
  for (const [lang, dict] of Object.entries(dicts)) {
    for (const [key, info] of keys) if (!(key in dict)) bad.push(`${lang} falta (${info.where[0]}): ${key.slice(0, 90)}`);
    for (const key of Object.keys(dict)) if (!keys.has(key)) bad.push(`${lang} sobra: ${key.slice(0, 90)}`);
  }
  assert.equal(bad.length, 0, list(bad));
});

test('idiomas: a tradução mantém as variáveis, as marcações e as formas do plural', () => {
  const vars = (s) => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join(' ');
  const tags = (s) => (s.match(/<\/?\w+>/g) || []).sort().join(' ');
  const bad = [];
  for (const [lang, dict] of Object.entries(dicts)) {
    const forms = new Set(new Intl.PluralRules(lang).resolvedOptions().pluralCategories);
    for (const [key, info] of keys) {
      const value = dict[key];
      if (value === undefined) continue;
      const say = (why) => bad.push(`${lang} ${why} (${info.where[0]}): ${key.slice(0, 80)}`);
      if (info.other) {
        if (typeof value !== 'object') { say('sem plural'); continue; }
        // "many" do francês, do italiano e do espanhol é só para milhões: vale o "other".
        for (const form of forms) if (!value[form] && !value.other) say(`sem a forma ${form}`);
        if (lang === 'ru') for (const form of ['one', 'few', 'many']) if (!value[form]) say(`sem a forma ${form}`);
        const want = vars(`${key}${info.other}{n}`);
        for (const text of Object.values(value)) if (vars(`${text}{n}`) !== want) say(`variáveis de "${text.slice(0, 50)}"`);
        continue;
      }
      if (typeof value !== 'string' || !value.trim()) { say('vazio'); continue; }
      if (vars(value) !== vars(key)) say('variáveis');
      if (tags(value) !== tags(key)) say('marcações');
      if (/^\s/.test(key) !== /^\s/.test(value) || /\s$/.test(key) !== /\s$/.test(value)) say('espaço na ponta');
    }
  }
  assert.equal(bad.length, 0, list(bad));
});

test('idiomas: nenhum texto do código fora da tradução', () => {
  // Um texto novo: embrulhe com __('…'), ou diga por que não com "// i18n-ok" na linha (dado
  // que não aparece) ou em scripts/i18n/allow.json (palavra usada como valor).
  const bad = [];
  for (const file of sources()) {
    if (!/\.c?js$/.test(file)) continue;
    const src = fs.readFileSync(file, 'utf8');
    for (const f of analyze(src, rel(file)).out) if (['wrap', 'manual', 'html'].includes(f.decision)) bad.push(`${rel(file)}:${f.line} ${JSON.stringify(f.tok.value).slice(0, 100)}`);
  }
  assert.equal(bad.length, 0, list(bad));
});

test('idiomas: nas páginas, o texto vem antes do script que traduz o HTML', () => {
  const bad = [];
  for (const file of sources()) {
    if (!file.endsWith('.html')) continue;
    const src = fs.readFileSync(file, 'utf8');
    if (!/i18n\.js/.test(src)) { if (/<body/.test(src) && !/window-audio|game-audio|overlay/.test(file)) bad.push(`${rel(file)} não carrega a tradução`); continue; }
    if (/<script defer src="[^"]*i18n-dom\.js"/.test(src)) continue; // roda com a página toda lida
    const after = src.split(/<script src="[^"]*i18n-dom\.js"><\/script>/)[1];
    if (after === undefined) { bad.push(`${rel(file)} sem i18n-dom.js`); continue; }
    const text = after.replace(/<script[\s\S]*?<\/script>|<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, ' ').trim();
    if (/\p{L}{2}/u.test(text)) bad.push(`${rel(file)}: ${text.slice(0, 80)}`);
  }
  assert.equal(bad.length, 0, list(bad));
});

test('idiomas: o app e o servidor não traduzem na carga (a língua muda com ele aberto)', () => {
  const bad = [];
  for (const file of sources()) {
    if (!/^(desktop\/[^/]+\.c?js|server\/.+\.js)$/.test(rel(file))) continue;
    for (const line of eager(fs.readFileSync(file, 'utf8'))) bad.push(`${rel(file)}:${line}`);
  }
  assert.equal(bad.length, 0, list(bad));
});

test('idiomas: escolha da língua, plural e variáveis', () => {
  assert.equal(i18n.match('pt-PT'), 'pt-BR');
  assert.equal(i18n.match('en-US'), 'en');
  assert.equal(i18n.match('zh-TW'), 'zh-CN');
  assert.equal(i18n.match('ko'), null);
  assert.equal(i18n.system(['ko', 'fr-CA', 'en']), 'fr');
  assert.equal(i18n.system(['ko']), 'en');
  assert.equal(i18n.tr('en', 'Cancelar'), 'Cancel');
  assert.equal(i18n.tr('pt-BR', 'Cancelar'), 'Cancelar');
  assert.equal(i18n.tr('en', 'Um texto que não existe {x}', { x: 1 }), 'Um texto que não existe 1');
  assert.deepEqual([1, 2, 5, 21].map((n) => i18n.trn('ru', n, '{n} dia', '{n} dias')), ['1 день', '2 дня', '5 дней', '21 день']);
  assert.deepEqual([0, 1, 2].map((n) => i18n.trn('fr', n, '{n} dia', '{n} dias')), ['0 jour', '1 jour', '2 jours']);
  assert.equal(i18n.trn('ja', 3, '{n} dia', '{n} dias'), '3日間');
});

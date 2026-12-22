// Novidades (desktop/changelog.js): o CHANGELOG.md vira blocos, sem HTML; o intervalo do que a
// pessoa não viu; e o endereço da ideia no GitHub.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const c = require('../changelog');

const SAMPLE = `# Novidades

Introdução do arquivo (fica de fora).

## 2.1.0 — 2026-12-01

- **Câmera:** liga pelo app.
  Continua na linha de baixo.
- Item sem título, com \`código\` e [link](https://github.com/x/y/pull/1) e [ruim](javascript:alert(1)).
  - subitem um
  - **subitem** dois

## 2.0.0 — 2026-11-30

Versão grande, com **destaque**.

### Seção

- Um item.

## 1.9.0
- Sem data.
`;

test('versões, parágrafos, seções, itens e subitens', () => {
  const list = c.versions(SAMPLE);
  assert.deepEqual(list.map((v) => [v.version, v.date]), [['2.1.0', '2026-12-01'], ['2.0.0', '2026-11-30'], ['1.9.0', null]]);
  const [first] = list[0].blocks;
  assert.equal(first.type, 'ul');
  assert.deepEqual(first.items[0].inline, [{ text: 'Câmera:', bold: true }, { text: ' liga pelo app. Continua na linha de baixo.' }]);
  const second = first.items[1];
  assert.deepEqual(second.inline.find((p) => p.code), { text: 'código', code: true });
  assert.deepEqual(second.inline.find((p) => p.href), { text: 'link', href: 'https://github.com/x/y/pull/1' });
  assert.deepEqual(second.inline.find((p) => p.text === 'ruim'), { text: 'ruim' }, 'link que não é https vira texto');
  assert.equal(second.items.length, 2);
  assert.deepEqual(list[1].blocks.map((b) => b.type), ['p', 'h', 'ul']);
  assert.equal(c.count(list), 4);
});

test('o que a pessoa não viu: depois da versão de antes, até a de agora', () => {
  const list = c.versions(SAMPLE);
  assert.deepEqual(c.between(list, '1.9.0', '2.1.0').map((v) => v.version), ['2.1.0', '2.0.0']);
  assert.deepEqual(c.between(list, '2.0.0', '2.0.0').map((v) => v.version), []);
  assert.deepEqual(c.between(list, null, '2.0.0').map((v) => v.version), ['2.0.0']);
  assert.ok(c.compare('3.10.0', '3.9.9') > 0);
});

test('ideia: a issue do GitHub com o formulário preenchido', () => {
  const url = new URL(c.ideaUrl({ idea: 'Gravar trechos\ncom atalho', credit: '  @ana  ', version: '3.8.0' }));
  assert.equal(url.origin + url.pathname, 'https://github.com/UsuarioDeJava/web-screen-share/issues/new');
  assert.equal(url.searchParams.get('template'), 'ideia.yml');
  assert.equal(url.searchParams.get('title'), 'Ideia: Gravar trechos…');
  assert.equal(url.searchParams.get('ideia'), 'Gravar trechos\ncom atalho');
  assert.equal(url.searchParams.get('credito'), '@ana');
  assert.equal(url.searchParams.get('versao'), '3.8.0');
  assert.equal(new URL(c.ideaUrl({ idea: 'x'.repeat(5000) })).searchParams.get('ideia').length, 1500);
});

test('o CHANGELOG.md de verdade: toda versão tem conteúdo e a do app está lá', () => {
  const root = path.join(__dirname, '..', '..');
  const list = c.versions(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'));
  const version = require('../package.json').version;
  assert.equal(list[0].version, version, 'a versão do app no topo do CHANGELOG');
  for (const v of list) assert.ok(v.blocks.length, `${v.version} sem conteúdo`);
  const template = fs.readFileSync(path.join(root, '.github', 'ISSUE_TEMPLATE', 'ideia.yml'), 'utf8');
  for (const id of ['ideia', 'credito', 'versao']) assert.match(template, new RegExp(`id: ${id}\\b`), `o formulário tem o campo ${id}`);
});

test('novidades em cada língua: as versões desde a 5.2.0, com os mesmos itens e o assunto em português', () => {
  const list = c.read({ packaged: false });
  const items = (v) => v.blocks.filter((b) => b.type === 'ul').flatMap((b) => b.items);
  assert.equal(c.translated(list, 'pt-BR'), list);
  const wanted = list.filter((v) => c.compare(v.version, '5.2.0') >= 0);
  assert.ok(wanted.length);
  for (const { id } of require('../shared/i18n').languages().filter((l) => l.id !== 'pt-BR')) {
    const other = c.translated(list, id);
    assert.deepEqual(other.map((v) => v.version), wanted.map((v) => v.version), `shared/changelog/${id}.md sem alguma versão`);
    other.forEach((v, i) => {
      assert.equal(v.date, wanted[i].date);
      assert.equal(items(v).length, items(wanted[i]).length, `${id} ${v.version}: número de itens`);
      for (const entry of items(v)) { assert.ok(entry.source, `${id}: item sem o original`); assert.ok(entry.inline[0].bold, `${id}: item sem título`); }
    });
  }
});

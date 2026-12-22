// Novidades do app: lê o CHANGELOG.md (vai junto no instalador) e devolve as versões em
// blocos, sem HTML: a página monta tudo com textContent (nada do arquivo vira código).
// - versions(text): [{ version, date, blocks }], da mais nova pra mais antiga.
// - between(list, from, to): as versões depois de `from` até `to` (o que a pessoa não viu).
// Blocos: { type: 'p', inline } · { type: 'h', inline } · { type: 'ul', items: [{ inline, items }] }.
// inline: [{ text, bold?, code?, href? }] (links só pro GitHub do projeto ou https).
const fs = require('node:fs');
const path = require('node:path');

const REPO = 'https://github.com/UsuarioDeJava/web-screen-share';

const parts = (v) => String(v || '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
function compare(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

// **negrito**, `código` e [texto](link). O resto é texto puro.
function inline(text) {
  const out = [];
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m;
  while ((m = pattern.exec(text))) {
    if (m.index > last) out.push({ text: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ text: m[1], bold: true });
    else if (m[2] !== undefined) out.push({ text: m[2], code: true });
    else {
      const href = /^https:\/\//.test(m[4]) ? m[4] : null;
      out.push(href ? { text: m[3], href } : { text: m[3] });
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out.filter((p) => p.text);
}

function versions(text) {
  const list = [];
  let current = null;
  let para = null; // linhas do parágrafo em andamento
  let item = null; // item da lista em andamento: { raw, depth }
  let items = null; // a lista em andamento (itens de primeiro nível)
  const flushItem = () => {
    if (!item) return;
    const node = { inline: inline(item.raw.trim()), items: [] };
    if (item.depth > 0 && items.length) items[items.length - 1].items.push(node);
    else items.push(node);
    item = null;
  };
  const flushList = () => {
    flushItem();
    if (items && items.length) current.blocks.push({ type: 'ul', items });
    items = null;
  };
  const flushPara = () => {
    if (para && para.length) current.blocks.push({ type: 'p', inline: inline(para.join(' ').trim()) });
    para = null;
  };
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/\s+$/, '');
    const head = /^## (\d+\.\d+\.\d+)(?:\s+[—–-]\s+(\S.*))?$/.exec(line);
    if (head) {
      if (current) { flushPara(); flushList(); }
      current = { version: head[1], date: head[2] || null, blocks: [] };
      list.push(current);
      continue;
    }
    if (!current) continue; // o título e a introdução do arquivo
    if (!line.trim()) { flushPara(); flushItem(); continue; }
    const sub = /^### (.+)$/.exec(line);
    if (sub) { flushPara(); flushList(); current.blocks.push({ type: 'h', inline: inline(sub[1]) }); continue; }
    const bullet = /^(\s*)[-*] (.*)$/.exec(line);
    if (bullet) {
      flushPara();
      flushItem();
      if (!items) items = [];
      item = { raw: bullet[2], depth: bullet[1].length >= 2 ? 1 : 0 };
      continue;
    }
    if (item && /^\s+\S/.test(line)) { item.raw += ' ' + line.trim(); continue; } // continuação do item
    flushList();
    para = para || [];
    para.push(line.trim());
  }
  if (current) { flushPara(); flushList(); }
  return list.sort((a, b) => compare(b.version, a.version));
}

// O que mudou depois de `from` (exclusive) até `to` (inclusive). Sem `from`, só a `to`.
function between(list, from, to) {
  return list.filter((v) => compare(v.version, to) <= 0 && (from ? compare(v.version, from) > 0 : compare(v.version, to) === 0));
}

// O CHANGELOG.md: no instalador fica em resources/; rodando do código, na raiz do repositório.
function read({ packaged, resourcesPath }) {
  const file = packaged ? path.join(resourcesPath, 'CHANGELOG.md') : path.join(__dirname, '..', 'CHANGELOG.md');
  try { return versions(fs.readFileSync(file, 'utf8')); } catch { return []; }
}

// As novidades numa língua: shared/changelog/<língua>.md, com as mesmas versões e itens do
// CHANGELOG.md, na mesma ordem. Cada item leva o texto em português em `source` (o assunto e o
// ícone saem dele). Versões de antes dos idiomas (sem tradução) ficam de fora.
const plain = (entry) => [entry.inline, ...(entry.items || []).map((x) => x.inline)].flat().map((p) => p.text).join(' ');
function translated(list, lang, dir = path.join(__dirname, 'shared', 'changelog')) {
  if (!lang || lang === 'pt-BR') return list;
  let other = [];
  try { other = versions(fs.readFileSync(path.join(dir, `${lang}.md`), 'utf8')); } catch { return list; }
  const items = (v) => v.blocks.filter((b) => b.type === 'ul').flatMap((b) => b.items);
  return other.flatMap((v) => {
    const original = list.find((x) => x.version === v.version);
    if (!original) return [];
    const source = items(original);
    items(v).forEach((entry, i) => { if (source[i]) entry.source = plain(source[i]); });
    return [{ ...v, date: original.date }];
  });
}

// Quantos itens (cada "novidade") tem um conjunto de versões.
const count = (list) => list.reduce((n, v) => n + v.blocks.reduce((m, b) => m + (b.type === 'ul' ? b.items.length : 0), 0), 0);

// A sugestão de ideia: a página de uma issue nova no GitHub, com o formulário "Ideia"
// preenchido (a pessoa confirma lá, com a conta dela).
function ideaUrl({ idea, credit, version }) {
  const clean = (v, n) => String(v || '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n);
  const text = clean(idea, 1500);
  const firstLine = text.split('\n')[0].slice(0, 70);
  const params = new URLSearchParams({ template: 'ideia.yml', title: `Ideia: ${firstLine}${text.length > firstLine.length ? '…' : ''}`, ideia: text,
    credito: clean(credit, 80), versao: clean(version, 20) });
  return `${REPO}/issues/new?${params}`;
}

module.exports = { versions, between, read, translated, compare, count, ideaUrl, inline, REPO };

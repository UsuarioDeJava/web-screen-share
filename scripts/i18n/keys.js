// Junta as chaves de tradução do app: os textos dentro de __() / __n() / tr() / trn() no
// código e os textos do HTML (o que shared/i18n.js traduz na página). Uso:
//   node scripts/i18n/keys.js                  resumo: quantas chaves e o que falta em cada língua
//   node scripts/i18n/keys.js --json [arq]     todas as chaves (com onde aparecem)
//   node scripts/i18n/keys.js --missing <lang> as que faltam numa língua, em JSON
'use strict';
const fs = require('fs');
const path = require('path');
const { lex } = require('./lex');

const ROOT = path.resolve(__dirname, '..', '..');
const DICT_DIR = path.join(ROOT, 'desktop', 'shared', 'i18n');
const SKIP_DIRS = new Set(['node_modules', 'test', 'build', 'i18n', 'wallpapers-builtin', 'dist', 'vendor']);

function sources() {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walk(full); continue; }
      if (/\.(c?js|html)$/.test(entry.name)) out.push(full);
    }
  };
  for (const dir of ['public', 'server', 'desktop']) walk(path.join(ROOT, dir));
  return out.sort();
}

// ---------- código ----------
const CALLS = { __: [0], __k: [0], __n: [1, 2], tr: [1], trn: [2, 3], nodes: [0], say: [1] };
function jsKeys(src, file, add) {
  const { tokens, lineOf } = lex(src);
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.type !== 'name' || !CALLS[tk.value]) continue;
    const prev = tokens[i - 1];
    if (prev && prev.type === 'punct' && (prev.value === '.' || prev.value === '?.') && !['tr', 'trn', 'nodes'].includes(tk.value)) continue;
    if (tk.value === 'tr' || tk.value === 'trn') { if (!(prev && prev.type === 'punct' && prev.value === '.') && !/^(i18n|I18n|WssI18n)$/.test((tokens[i - 2] || {}).value || '')) { /* tr solto também vale */ } }
    const open = tokens[i + 1];
    if (!open || open.value !== '(') continue;
    // os argumentos no nível de cima
    const args = [];
    let depth = 0, current = [];
    for (let j = i + 2; j < tokens.length; j++) {
      const t = tokens[j];
      if (t.parent !== tk.parent) { current.push(t); continue; }
      if (t.type === 'punct' && (t.value === '(' || t.value === '[' || t.value === '{')) depth++;
      if (t.type === 'punct' && (t.value === ')' || t.value === ']' || t.value === '}')) {
        if (depth === 0) { args.push(current); break; }
        depth--;
      }
      if (depth === 0 && t.type === 'punct' && t.value === ',') { args.push(current); current = []; continue; }
      current.push(t);
    }
    const lit = (k) => {
      const a = args[k];
      if (!a || !a.length) return null;
      const t = a[0];
      if (a.filter((x) => x.parent === tk.parent).length !== 1) return null;
      if (t.type === 'str') return t.value;
      if (t.type === 'tpl' && !t.exprs.length) return t.quasis[0].cooked;
      return null;
    };
    const where = `${path.relative(ROOT, file)}:${lineOf(tk.start)}`;
    const idx = CALLS[tk.value];
    if (tk.value === '__' || tk.value === 'tr' || tk.value === 'nodes') {
      const key = lit(idx[0]);
      if (key !== null) add(key, { where });
      else if (args[idx[0]] && args[idx[0]].length) add(null, { where, dynamic: true });
    } else {
      const one = lit(idx[0]), other = lit(idx[1]);
      if (one !== null) add(one, { where, other });
      else add(null, { where, dynamic: true });
    }
  }
}

// ---------- HTML ----------
const ATTRS = ['aria-label', 'title', 'placeholder', 'data-tip', 'alt', 'aria-placeholder'];
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const decode = (s) => s.replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (a, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (a, n) => String.fromCharCode(parseInt(n, 16)));
function htmlKeys(src, file, add) {
  const lineOf = (pos) => src.slice(0, pos).split('\n').length;
  const where = (pos) => `${path.relative(ROOT, file)}:${lineOf(pos)}`;
  const re = /<!--[\s\S]*?-->|<![^>]*>|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?([a-zA-Z][\w-]*)((?:\s+[^\s=>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*\/?>|[^<]+/g;
  const stack = []; // { tag, no, html }
  let m;
  while ((m = re.exec(src))) {
    const tok = m[0];
    if (tok.startsWith('<!') || m[1]) continue;
    if (m[2]) {
      const tag = m[2].toLowerCase();
      const closing = tok.startsWith('</');
      if (closing) {
        for (let k = stack.length - 1; k >= 0; k--) if (stack[k].tag === tag) {
          const el = stack[k];
          stack.length = k;
          if (el.html !== null && !el.no) { const inner = norm(src.slice(el.html, m.index)); if (inner) add(inner, { where: where(el.html), html: true }); }
          break;
        }
        continue;
      }
      const attrs = {};
      for (const a of (m[3] || '').matchAll(/([^\s=>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      const parentNo = stack.some((s) => s.no || s.html !== null);
      const own = parentNo || attrs.translate === 'no' || ['code', 'pre'].includes(tag);
      const no = own || tag === 'textarea'; // o texto dele é de quem escreve; os atributos (placeholder), não
      if (!own) for (const a of ATTRS) if (attrs[a] && norm(attrs[a]) && /\p{L}/u.test(attrs[a])) add(norm(attrs[a]), { where: where(m.index), attr: a });
      if (!VOID.has(tag) && !tok.endsWith('/>')) stack.push({ tag, no, html: !no && 'data-i18n-html' in attrs ? m.index + tok.length : null });
      continue;
    }
    // texto
    if (stack.some((s) => s.no || s.html !== null)) continue;
    const text = norm(decode(tok));
    if (text && /\p{L}/u.test(text)) add(text, { where: where(m.index) });
  }
}

function collect() {
  const keys = new Map(); // key → { where: [], other, html, attr }
  const dynamic = [];
  for (const file of sources()) {
    const src = fs.readFileSync(file, 'utf8');
    const add = (key, info) => {
      if (key === null) { dynamic.push(info.where); return; }
      const k = keys.get(key) || { where: [] };
      k.where.push(info.where);
      if (info.other) k.other = info.other;
      if (info.html) k.html = true;
      keys.set(key, k);
    };
    if (file.endsWith('.html')) htmlKeys(src, file, add);
    else jsKeys(src, file, add);
  }
  return { keys, dynamic };
}

function loadDicts() {
  const i18n = require(path.join(ROOT, 'desktop', 'shared', 'i18n.js'));
  const out = {};
  for (const l of i18n.languages()) {
    if (l.id === i18n.SOURCE) continue;
    const file = path.join(DICT_DIR, `${l.id}.js`);
    delete require.cache[file];
    if (fs.existsSync(file)) require(file);
    out[l.id] = i18n.dict(l.id) || {};
  }
  return out;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const { keys, dynamic } = collect();
  if (args[0] === '--json') {
    const data = Object.fromEntries([...keys].map(([k, v]) => [k, v]));
    const text = JSON.stringify(data, null, 1);
    if (args[1]) fs.writeFileSync(args[1], text); else console.log(text);
  } else if (args[0] === '--missing') {
    const dicts = loadDicts();
    const d = dicts[args[1]] || {};
    console.log(JSON.stringify([...keys.keys()].filter((k) => !(k in d)), null, 1));
  } else {
    const dicts = loadDicts();
    const plural = [...keys.values()].filter((v) => v.other).length;
    console.log(`${keys.size} chaves (${plural} com plural), ${dynamic.length} chamadas com texto montado`);
    for (const [lang, d] of Object.entries(dicts)) {
      const missing = [...keys.keys()].filter((k) => !(k in d)).length;
      const stale = Object.keys(d).filter((k) => !keys.has(k)).length;
      console.log(`  ${lang}: faltam ${missing}, sobram ${stale}`);
    }
    if (dynamic.length) console.log('  texto montado (sem chave fixa):', dynamic.slice(0, 20).join(' '));
  }
}

module.exports = { collect, sources, loadDicts, ROOT, DICT_DIR };

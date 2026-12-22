// Um leitor de JavaScript só para os textos: acha cada string ('...', "...", `...`), com o
// que vem antes e depois, para o verificador e a extração dos idiomas (scripts/i18n). Não
// entende a gramática toda; sabe o bastante para separar comentário, regex, template e as
// expressões ${...} dentro dele.
//
//   lex(src) → { tokens, lineOf(pos) }
//   token: { type: 'name' | 'num' | 'punct' | 'str' | 'tpl' | 'regex', start, end, value }
//     str: value = o texto já sem as aspas (com os escapes resolvidos), quote
//     tpl: quasis [{ start, end, raw, cooked }] e exprs [{ start, end }] (os tokens das
//          expressões vêm logo depois, na lista, com parent = índice do template)
'use strict';

const KEYWORDS_BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
const PUNCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<', '>>'];

function cook(raw) {
  return raw.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|\r\n|[\s\S])/g, (all, e) => {
    if (e[0] === 'u') return String.fromCodePoint(parseInt(e[1] === '{' ? e.slice(2, -1) : e.slice(1), 16));
    if (e[0] === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
    if (e === '\n' || e === '\r\n') return '';
    return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' }[e] ?? e;
  });
}

function lex(src) {
  const tokens = [];
  const lineStarts = [0];
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (pos) => { let lo = 0, hi = lineStarts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (lineStarts[mid] <= pos) lo = mid; else hi = mid - 1; } return lo + 1; };

  let i = 0;
  let last = null; // o último token (um template conta como um só, mesmo com expressões dentro)
  const push = (tok) => { tokens.push(tok); last = tok; };
  const prevSig = () => last;
  const regexAllowed = () => {
    const p = prevSig();
    if (!p) return true;
    if (p.type === 'num' || p.type === 'str' || p.type === 'tpl' || p.type === 'regex') return false;
    if (p.type === 'name') return KEYWORDS_BEFORE_REGEX.has(p.value);
    if (p.type === 'punct') return !(p.value === ')' || p.value === ']' || p.value === '}' || p.value === '++' || p.value === '--');
    return true;
  };

  // Lê até o fim do arquivo ou até o '}' que fecha um ${ (depth 0); devolve onde parou.
  function run(stopAtBrace, parent) {
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\uFEFF' || c === '\u00A0' || c === '\u2028' || c === '\u2029') { i++; continue; }
      if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? src.length : e + 2; continue; }
      if (c === '#' && i === 0 && src[1] === '!') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '\'' || c === '"') {
        const start = i; i++;
        while (i < src.length && src[i] !== c) { if (src[i] === '\\') i++; else if (src[i] === '\n') break; i++; }
        i++;
        const raw = src.slice(start + 1, i - 1);
        push({ type: 'str', start, end: i, quote: c, raw, value: cook(raw), parent });
        continue;
      }
      if (c === '`') { readTemplate(parent); continue; }
      if (c === '/' && regexAllowed()) {
        const start = i; i++;
        let inClass = false;
        while (i < src.length) {
          const d = src[i];
          if (d === '\\') { i += 2; continue; }
          if (d === '\n') break;
          if (inClass) { if (d === ']') inClass = false; }
          else if (d === '[') inClass = true;
          else if (d === '/') break;
          i++;
        }
        i++;
        while (i < src.length && /[a-z]/i.test(src[i])) i++;
        push({ type: 'regex', start, end: i, value: src.slice(start, i), parent });
        continue;
      }
      if (/[A-Za-z_$\u00C0-\uFFFF]/.test(c) || (c === '\\' && src[i + 1] === 'u')) {
        const start = i;
        while (i < src.length && /[\w$\u00C0-\uFFFF]/.test(src[i])) i++;
        if (i === start) i++;
        push({ type: 'name', start, end: i, value: src.slice(start, i), parent });
        continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1]))) {
        const start = i;
        while (i < src.length && /[\w.]/.test(src[i])) { if ((src[i] === 'e' || src[i] === 'E') && (src[i + 1] === '+' || src[i + 1] === '-')) i++; i++; }
        push({ type: 'num', start, end: i, value: src.slice(start, i), parent });
        continue;
      }
      if (c === '{') { depth++; push({ type: 'punct', start: i, end: i + 1, value: '{', parent }); i++; continue; }
      if (c === '}') {
        if (stopAtBrace && depth === 0) return; // fecha o ${
        depth--; push({ type: 'punct', start: i, end: i + 1, value: '}', parent }); i++; continue;
      }
      let p = PUNCT.find((x) => src.startsWith(x, i));
      if (p === '?.' && /[0-9]/.test(src[i + 2])) p = null; // a?.5:1
      const v = p || c;
      push({ type: 'punct', start: i, end: i + v.length, value: v, parent });
      i += v.length;
    }
  }
  function readTemplate(parent) {
    const start = i;
    const tok = { type: 'tpl', start, end: start, quasis: [], exprs: [], parent };
    push(tok);
    const index = tokens.length - 1;
    i++;
    let qStart = i;
    while (i < src.length) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { tok.quasis.push({ start: qStart, end: i, raw: src.slice(qStart, i), cooked: cook(src.slice(qStart, i)) }); i++; break; }
      if (c === '$' && src[i + 1] === '{') {
        tok.quasis.push({ start: qStart, end: i, raw: src.slice(qStart, i), cooked: cook(src.slice(qStart, i)) });
        i += 2;
        const eStart = i;
        run(true, index);
        tok.exprs.push({ start: eStart, end: i });
        i++; // o '}'
        qStart = i;
        continue;
      }
      i++;
    }
    tok.end = i;
    tok.value = tok.quasis.map((q) => q.cooked).join('${}');
    last = tok;
  }
  run(false, -1);
  return { tokens, lineOf };
}

module.exports = { lex };

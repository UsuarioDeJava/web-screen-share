// Acha traduções feitas quando o arquivo carrega (fora de qualquer função): ficam na língua
// de quando o app abriu e não mudam quando a pessoa troca o idioma.
//   node scripts/i18n/eager.js arquivo.js [...]
'use strict';
const fs = require('fs');
const { lex } = require('./lex');

function eager(src) {
  const { tokens, lineOf } = lex(src);
  const out = [];
  // Pilha de aberturas do nível de cada token (templates contam como um nível só deles).
  const stacks = new Map(); // parent -> pilha
  const lazyStack = new Map();
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    const key = tk.parent ?? -1;
    if (!stacks.has(key)) {
      // Uma expressão de template herda a preguiça de onde o template está.
      const parentLazy = key >= 0 ? tokens[key].lazyHere : false;
      stacks.set(key, [{ lazy: parentLazy, start: i }]);
    }
    const stack = stacks.get(key);
    const top = stack[stack.length - 1];
    const prevSame = (() => { for (let j = i - 1; j >= 0; j--) if ((tokens[j].parent ?? -1) === key) return tokens[j]; return null; })();
    if (tk.type === 'punct' && (tk.value === '{' || tk.value === '(' || tk.value === '[')) {
      // Corpo de função: '{' depois de ')' ou '=>'; também 'class X {' conta como preguiçoso
      // só nos métodos (que caem na regra do ')').
      const fnBody = tk.value === '{' && prevSame && prevSame.type === 'punct' && (prevSame.value === ')' || prevSame.value === '=>');
      // A função que embrulha o arquivo inteiro, (() => { ... })() ou o molde (root, factory),
      // roda na carga: não conta como preguiçosa.
      const wrapper = fnBody && key === -1 && stack.length === 2 && stack[1].wrap;
      const wrap = tk.value === '(' && key === -1 && stack.length === 1 && (!prevSame || prevSame.type === 'str' || (prevSame.type === 'punct' && [';', ')', '}'].includes(prevSame.value)));
      stack.push({ lazy: top.lazy || (!wrapper && (fnBody || top.arrow)), arrow: false, start: i, wrap });
      continue;
    }
    if (tk.type === 'punct' && (tk.value === '}' || tk.value === ')' || tk.value === ']')) { if (stack.length > 1) stack.pop(); continue; }
    if (tk.type === 'punct' && tk.value === '=>') { top.arrow = true; continue; }
    if (tk.type === 'punct' && (tk.value === ';' || tk.value === ',')) { top.arrow = false; continue; }
    tk.lazyHere = top.lazy || top.arrow;
    if (tk.type === 'name' && (tk.value === '__' || tk.value === '__n') && !(top.lazy || top.arrow)) {
      const next = tokens[i + 1];
      if (next && next.value === '(' && !(prevSame && prevSame.value === '.')) out.push(lineOf(tk.start));
    }
  }
  return out;
}

if (require.main === module) {
  for (const file of process.argv.slice(2)) {
    const src = fs.readFileSync(file, 'utf8');
    for (const line of eager(src)) console.log(`${file}:${line} ${src.split('\n')[line - 1].trim().slice(0, 140)}`);
  }
}
module.exports = { eager };

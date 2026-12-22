// Acha os textos da tela que ainda não passam pela tradução (__ / __n) e, com --apply,
// embrulha os que são certeiros. Uso:
//   node scripts/i18n/scan.js arquivo.js [...]            lista o que falta
//   node scripts/i18n/scan.js --apply arquivo.js [...]    embrulha e lista o que ficou para revisar
// Um texto que não é da tela (comparação, chave, nome técnico...) e que o scanner confunde:
// marque a linha com // i18n-ok.
'use strict';
const fs = require('fs');
const path = require('path');
const { lex } = require('./lex');
// Textos que parecem português mas são dados (tipos, rotas, nomes de arquivo...), por arquivo.
const ROOT = path.resolve(__dirname, '..', '..');
const ALLOW = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'allow.json'), 'utf8')); } catch { return {}; } })();

const ACCENT = /[áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÇ]/;
const PT_WORDS = /(^|[^\p{L}])(o|a|os|as|de|do|da|dos|das|em|no|na|nos|nas|num|numa|para|pra|com|sem|não|você|vocês|que|um|uma|se|ao|aos|à|às|pelo|pela|pelos|pelas|mais|menos|já|ou|e|é|são|está|estão|foi|ser|ter|tem|têm|sua|seu|suas|seus|meu|minha|este|esta|estes|estas|isso|isto|esse|essa|deste|desta|desse|dessa|neste|nesta|nesse|nessa|dele|dela|aqui|ali|lá|agora|ainda|também|todos|todas|tudo|nada|nenhum|nenhuma|algum|alguma|cada|outro|outra|outros|outras|quem|como|quando|onde|até|por|nem|só|mas|pois|então|sobre|entre|após|antes|depois|sempre|nunca|muito|pouco|mesmo|qual|quais|porque|aqui)(?=$|[^\p{L}])/iu;
// Palavras com maiúscula que não são texto de tela (teclas, tipos, fontes, marcas).
const NON_UI = new Set(('Bypass Hamachi Back Start Guide Share Options Xbox Esc Touchpad Enter Escape Tab Shift Control Alt Meta Backspace Delete Insert Home End PageUp PageDown ArrowUp ArrowDown ArrowLeft ArrowRight Space ' +
  'Error TypeError RangeError SyntaxError AbortError NotAllowedError NotFoundError NotReadableError OverconstrainedError TimeoutError SecurityError InvalidStateError DataError QuotaExceededError ' +
  'Infinity NaN Object Array String Number Boolean Date Promise Map Set Symbol Function RegExp JSON Math Intl Proxy Reflect WeakMap WeakSet ' +
  'Bearer Basic Authorization Content Accept Origin Cookie Location Range Referer ' +
  'Arial Roboto Helvetica Inter Consolas Menlo Monaco Courier Georgia Verdana Tahoma Segoe Impact ' +
  'YouTube Xbox PlayStation OBS Discord Tailscale Windows Linux WebRTC Electron Chrome Chromium Firefox Safari Android iPhone MediaMTX Velopack Steam CasaOS GitHub Docker NVIDIA AMD Intel ' +
  'GET POST PUT PATCH DELETE HEAD OPTIONS Mozilla AppleWebKit KHTML Gecko Mobile').split(' '));
// Chamadas cujo argumento é técnico (nome de evento, seletor, chave...), em qualquer posição.
const TECH_CALLS = new Set(['includes', 'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', 'split', 'join', 'querySelector', 'querySelectorAll', 'getElementById', 'getElementsByClassName',
  'closest', 'matches', 'getAttribute', 'hasAttribute', 'removeAttribute', 'toggleAttribute', 'addEventListener', 'removeEventListener', 'on', 'off', 'once', 'to', 'in', 'join',
  'getItem', 'setItem', 'removeItem', 'require', 'createElement', 'createElementNS', 'contains', 'getPropertyValue', 'setProperty', 'removeProperty', 'fetch', 'has', 'get', 'delete',
  'test', 'exec', 'match', 'matchAll', 'search', 'URL', 'URLSearchParams', 'Symbol', 'RegExp', 'icon', 'svg', 'setIcon0', 'play', 'allow', 'debug', 'log', 'warn', 'info', 'trace',
  'handle', 'invoke', 'send', 'sendSync', 'exposeInMainWorld', 'executeJavaScript', 'appendSwitch', 'getPath', 'mark', 'measure', 'cssVar', 'matchMedia', 'Worker', 'importScripts',
  'postMessage', 'openDevTools', 'loadFile', 'loadURL', 'webContents', 'ipcMain', 'emitWithAck', 'timeout', 'Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent', 'PointerEvent',
  'fault', 'dispatch', 'track', 'listeners', 'Buffer', 'from', 'createHash', 'createHmac', 'digest', 'update', 'readFile', 'readFileSync', 'writeFile', 'writeFileSync', 'existsSync', 'mkdirSync',
  'join', 'resolve', 'basename', 'extname', 'dirname', 'spawn', 'execFile', 'execFileSync', 'exec', 'execSync', 'stat', 'statSync', 'unlink', 'rename', 'readdir', 'readdirSync',
  'createReadStream', 'createWriteStream', 'setHeader', 'header', 'type', 'status', 'use', 'route', 'param', 'sendFile', 'redirect', 'cookie', 'replaceAll', 'padStart', 'padEnd',
  'localeCompare', 'toggle', 'add', 'remove', 'replace', 'animate', 'getContext', 'toDataURL', 'toBlob', 'canPlayType', 'isTypeSupported', 'Blob', 'File', 'getComputedStyle',
  'defineProperty', 'hasOwnProperty', 'hasOwn', 'keydown', 'decode', 'encode', 'TextDecoder', 'TextEncoder', 'atob', 'btoa', 'encodeURIComponent', 'decodeURIComponent',
  'emit', 'broadcast', 'except', 'select', 'pick', 'field', 'channel', 'stopPropagation', 'mediaQuery', 'supports', 'escape', 'Intl', 'DateTimeFormat', 'NumberFormat', 'PluralRules', 'RelativeTimeFormat']);
// Nomes comuns que só são técnicos como método (res.status, classList.add...). Chamados soltos,
// costumam ser funções da própria tela (status('Salvo.')).
const METHOD_ONLY = new Set(['status', 'type', 'header', 'use', 'route', 'param', 'cookie', 'send', 'add', 'remove', 'toggle', 'replace', 'update', 'select',
  'pick', 'field', 'channel', 'track', 'mark', 'play', 'allow', 'handle', 'invoke', 'from', 'get', 'has', 'delete', 'test', 'search', 'match', 'timeout', 'dispatch',
  'listeners', 'resolve', 'join', 'escape', 'contains', 'to', 'in', 'on', 'off', 'once', 'emit', 'broadcast', 'except', 'info', 'warn', 'debug', 'log', 'trace', 'icon', 'measure', 'decode', 'encode']);
const techCall = (ctx) => TECH_CALLS.has(ctx.call) && !(METHOD_ONLY.has(ctx.call) && !ctx.method);
// Chamadas cujo argumento N é técnico e o resto é texto.
const TECH_ARGS = { el: [0, 1], iconButton: [0], setIcon: [0, 1], setAttribute: [0], emit: [0], on: [0], toggle: [0], cssVar: [0], notices: [], show: [], btn: [0, 1], button: [], div: [0], span: [0] };
// Propriedades e atributos que mostram texto.
const UI_PROPS = new Set(['textContent', 'innerText', 'title', 'placeholder', 'alt', 'label', 'text', 'hint', 'tip', 'error', 'message', 'msg', 'name', 'subtitle', 'caption', 'description',
  'status', 'feedback', 'note', 'reason', 'warning', 'detail', 'body', 'heading', 'confirm', 'cancel', 'okLabel', 'cancelLabel', 'empty', 'tooltip', 'ariaLabel', 'value', 'summary']);
const UI_ATTRS = new Set(['aria-label', 'title', 'placeholder', 'alt', 'data-tip', 'aria-description', 'aria-valuetext', 'aria-roledescription']);
const DONE_CALLS = new Set(['__', '__k', 'say', '__n', 't', 'tn', 'tr', 'trn', 'L', 'Ln', 'nodes']);
// Dentro destas chamadas (em qualquer nível) nada é texto de tela: relatório técnico, console.
const NO_UI_ANCESTORS = new Set(['fault', 'debug', 'trace', 'logEvent']);

// Palavra solta em minúsculas que parece português (estado, rótulo curto): revisar à mão,
// porque pode ser um valor comparado em outro lugar.
const PT_SUFFIX = /(ad[oa]s?|id[oa]s?|ando|endo|indo|ção|ções|mente|agem|ente|ura|ou|iu|eu|ões|ão|ã|ês|ório|ória|ável|ível|eiro|eira|inho|inha)$/;
const PT_SHORT = new Set('sim não erro teste foto fotos envio direta direto carga clipes clipe prints print tela telas janela janelas jogo jogos voz sala salas vídeo vídeos som áudio câmera microfone fila nada nenhum nenhuma hoje ontem agora segundos minutos horas dias semanas meses anos sempre nunca ligado desligado aberto fechado cheio vazio alto baixo médio grande pequeno rápido lento nova novo novos novas outro outra outros outras padrão'.split(' '));
function looksText(raw) {
  const v = raw.replace(/\$\{\}/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[\u2190-\u2bff\u3030•·+]\s+/u, ''); // "↑ Cima"
  if (!/\p{L}{2}/u.test(v)) return false;
  if (/^[MmLlHhVvCcSsQqTtAaZz][MmLlHhVvCcSsQqTtAaZz\d\s.,-]*$/.test(v) && /\d/.test(v)) return false; // caminho SVG
  if (/^(https?|wss?|file|data|blob|mailto|wss-[a-z]+):/i.test(v) || /^\/\/|^www\./.test(v)) return false;
  if (/^[#.[/\\@*:>~+]/.test(v) && !ACCENT.test(v)) return false;
  if (/[{};]/.test(v) && /[:=]/.test(v) && !ACCENT.test(v)) return false;
  if (/^[\w$.:/-]+$/.test(v) && !/^\p{Lu}\p{Ll}+$/u.test(v) && !ACCENT.test(v)) return false;
  if (/^\p{Lu}[\p{Lu}\d_]*$/u.test(v)) return false; // SIGLA ou CONSTANTE
  if (/^[a-z]+[A-Z]\w*$/.test(v)) return false; // camelCase
  if (/<\/?[a-z][^>]*>/i.test(v) && !ACCENT.test(v.replace(/<[^>]*>/g, ''))) return false;
  if (ACCENT.test(v)) return true;
  if (/\s/.test(v) && PT_WORDS.test(v)) return true;
  // Frase com alguma palavra de cara portuguesa (terminação ou palavra comum).
  if (/\s/.test(v) && v.split(/[^\p{L}]+/u).some((w) => w.length > 2 && /^\p{L}+$/u.test(w) && (PT_SUFFIX.test(w.toLowerCase()) || PT_SHORT.has(w.toLowerCase())) && !NON_UI.has(w))) return true;
  if (/^\p{Lu}\p{Ll}+$/u.test(v)) return !NON_UI.has(v);
  if (/^\p{Lu}\p{Ll}+( [\p{Ll}\d·]+)+[.…:!?]?$/u.test(v)) return true;
  if (/…$/.test(v)) return true;
  if (/\s/.test(v) && /\p{L}[.!?]$/u.test(v) && /\p{Ll}{3}/u.test(v) && /^\p{Lu}/u.test(v)) return true; // frase com ponto final
  return false;
}

// Contexto de um token: chamada/objeto/atribuição/comparação em volta.
function context(tokens, idx) {
  const me = tokens[idx];
  const same = (k) => tokens[k] && tokens[k].parent === me.parent;
  const prevIdx = (k) => { for (let j = k - 1; j >= 0; j--) if (same(j)) return j; return -1; };
  const nextIdx = (k) => { for (let j = k + 1; j < tokens.length; j++) if (same(j)) return j; return -1; };
  // O fim real de um template são os tokens dele; o próximo irmão vem depois.
  const after = (k) => { let j = k + 1; while (j < tokens.length && tokens[j].parent !== me.parent) j++; return j < tokens.length ? j : -1; };
  const p1 = prevIdx(idx), p2 = p1 >= 0 ? prevIdx(p1) : -1, p3 = p2 >= 0 ? prevIdx(p2) : -1;
  const n1 = after(idx);
  const P = (k) => (k >= 0 ? tokens[k] : null);
  const ctx = { prev: P(p1), prev2: P(p2), prev3: P(p3), next: P(n1), next2: n1 >= 0 ? P(after(n1)) : null };
  // O que abre em volta (no mesmo nível de template).
  let depth = 0, commas = 0, opener = -1, propKey = null, sawColon = false;
  for (let j = p1; j >= 0; j = prevIdx(j)) {
    const tk = tokens[j];
    if (tk.type !== 'punct') {
      if (depth === 0 && sawColon && propKey === null && (tk.type === 'name' || tk.type === 'str')) propKey = tk.value;
      continue;
    }
    const v = tk.value;
    if (v === ')' || v === ']' || v === '}') depth++;
    else if (v === '(' || v === '[' || v === '{') { if (depth === 0) { opener = j; break; } depth--; }
    else if (depth === 0 && v === ',') { commas++; if (propKey === null) sawColon = false; }
    else if (depth === 0 && v === ':' && commas === 0 && propKey === null) sawColon = true;
    else if (depth === 0 && v === '?' && sawColon && propKey === null) sawColon = false; // a ? b : c
  }
  ctx.opener = P(opener);
  ctx.argIndex = commas;
  if (opener >= 0 && tokens[opener].value === '(') {
    const b = P(prevIdx(opener));
    if (b && b.type === 'name') {
      ctx.call = b.value;
      const bb = P(prevIdx(prevIdx(opener)));
      ctx.method = !!(bb && bb.type === 'punct' && (bb.value === '.' || bb.value === '?.'));
      const obj = ctx.method ? P(prevIdx(prevIdx(prevIdx(opener)))) : null;
      ctx.object = obj && obj.type === 'name' ? obj.value : null;
    }
  }
  if (opener >= 0 && tokens[opener].value === '{') ctx.prop = propKey;
  // As chamadas em volta, de dentro para fora (atravessando templates).
  ctx.ancestors = [];
  let k = opener, owner = me.parent;
  for (let guard = 0; guard < 60; guard++) {
    if (k < 0) {
      if (owner < 0) break;
      k = owner; owner = tokens[owner].parent; // o template que contém: continua de fora dele
      const c = context.lite(tokens, k);
      if (c.call) ctx.ancestors.push(c.call);
      k = c.opener; owner = c.parent;
      continue;
    }
    const c = context.lite(tokens, k);
    if (tokens[k].value === '(' && c.callee) ctx.ancestors.push(c.callee);
    k = c.opener; owner = c.parent;
  }
  return ctx;
}
// O que abre em volta de um token (só o necessário para subir), e o nome antes de um '('.
context.lite = (tokens, idx) => {
  const me = tokens[idx];
  const same = (k) => tokens[k] && tokens[k].parent === me.parent;
  const prevIdx = (k) => { for (let j = k - 1; j >= 0; j--) if (same(j)) return j; return -1; };
  let callee = null;
  if (me.type === 'punct' && me.value === '(') { const b = tokens[prevIdx(idx)]; if (b && b.type === 'name') callee = b.value; }
  let depth = 0, opener = -1;
  for (let j = prevIdx(idx); j >= 0; j = prevIdx(j)) {
    const tk = tokens[j];
    if (tk.type !== 'punct') continue;
    if (tk.value === ')' || tk.value === ']' || tk.value === '}') depth++;
    else if (tk.value === '(' || tk.value === '[' || tk.value === '{') { if (depth === 0) { opener = j; break; } depth--; }
  }
  let call = null;
  if (opener >= 0 && tokens[opener].value === '(') { const b = tokens[prevIdx(opener)]; if (b && b.type === 'name') call = b.value; }
  return { opener, parent: me.parent, callee, call };
};

function ptWord(v) {
  if (!/^[a-zà-ú]+( [a-zà-ú]+){0,3}$/.test(v) || /^[dgimsuyv]{1,4}$/.test(v)) return false;
  return v.split(' ').some((w) => w.length > 2 && (PT_SUFFIX.test(w) || PT_SHORT.has(w)));
}

function classify(tok, ctx, line) {
  if (/i18n-ok/.test(line)) return ['skip', 'marcado i18n-ok'];
  const text = tok.type === 'str' ? tok.value : tok.value;
  if (ctx.call && DONE_CALLS.has(ctx.call) && (!ctx.method || ctx.call === 'nodes')) return ['done', ctx.call];
  if (ctx.ancestors && ctx.ancestors.some((c) => NO_UI_ANCESTORS.has(c))) return ['skip', 'relatório técnico'];
  // O log do servidor (Docker) é de quem cuida dele: fica em português.
  if (ctx.server && ctx.ancestors && ctx.ancestors.includes('log')) return ['skip', 'log do servidor'];
  if (!looksText(text)) {
    const plain = tok.type === 'tpl' ? text.replace(/\$\{\}/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().replace(/[^a-zà-ú ]/g, '').trim() : text;
    if (ptWord(plain)) {
      const pv0 = ctx.prev && ctx.prev.value, nv0 = ctx.next && ctx.next.value;
      if (['===', '!==', '==', '!='].includes(pv0) || ['===', '!==', '==', '!='].includes(nv0) || pv0 === 'case') return ['skip', 'comparação'];
      if (ctx.call && (techCall(ctx) && !TECH_ARGS[ctx.call])) return ['skip', `chamada ${ctx.call}`];
      return ['manual', 'palavra'];
    }
    return ['skip', 'não parece texto'];
  }
  const pv = ctx.prev && ctx.prev.value, nv = ctx.next && ctx.next.value;
  if (['===', '!==', '==', '!='].includes(pv) || ['===', '!==', '==', '!='].includes(nv)) return ['skip', 'comparação'];
  if (pv === 'case') return ['skip', 'case'];
  if (nv === ':' && ctx.opener && ctx.opener.value === '{' && (pv === '{' || pv === ',')) return ['skip', 'chave de objeto'];
  if (nv === 'in') return ['skip', 'in'];
  if (pv === 'import' || pv === 'from') return ['skip', 'import'];
  if (ctx.call) {
    if (ctx.object === 'console') return ['skip', 'console'];
    const tech = TECH_ARGS[ctx.call];
    if (tech && tech.includes(ctx.argIndex)) return ['skip', `${ctx.call} arg ${ctx.argIndex}`];
    if (ctx.call === 'setAttribute' && ctx.argIndex === 1) return ['wrap', 'atributo'];
    if (techCall(ctx) && !tech) return ['skip', `chamada ${ctx.call}`];
  }
  if (tok.type === 'tpl' && /<\/?[a-z][^>]*>/i.test(text)) return ['manual', 'template com HTML'];
  if (tok.type === 'tpl' && /===?\s*1\s*\?/.test(text)) return ['manual', 'plural'];
  return ['wrap', ctx.call ? `${ctx.call}(${ctx.argIndex})` : ctx.prop ? `${ctx.prop}:` : pv === '=' && ctx.prev2 ? `${ctx.prev2.value} =` : pv || ''];
}

function analyze(src, file) {
  const listed = file ? ALLOW[path.relative(ROOT, path.resolve(file)).split(path.sep).join('/')] : null;
  if (listed === '*') return { tokens: [], out: [] }; // arquivo de dados: nada é texto de tela
  const allow = new Set(Array.isArray(listed) ? listed : []);
  const server = /(^|[\\/])server[\\/]/.test(file || '');
  const { tokens, lineOf } = lex(src);
  const lines = src.split('\n');
  const out = [];
  // Trechos entre "i18n-off" e "i18n-on" (comentários) ficam de fora: registro técnico.
  const off = new Set();
  let skipping = false;
  lines.forEach((l, i) => { if (/i18n-off/.test(l)) skipping = true; if (skipping) off.add(i + 1); if (/i18n-on/.test(l)) skipping = false; });
  tokens.forEach((tok, idx) => {
    if (tok.type !== 'str' && tok.type !== 'tpl') return;
    if (off.has(lineOf(tok.start))) return;
    const ctx = context(tokens, idx);
    ctx.server = server;
    const line = lineOf(tok.start);
    const [decision, reason] = allow.has(tok.value) ? ['skip', 'permitido'] : classify(tok, ctx, lines[line - 1] || '');
    out.push({ tok, idx, line, decision, reason, ctx });
    if (!allow.has(tok.value) && !/i18n-ok/.test(lines[line - 1] || '')) for (const text of htmlTexts(tok)) out.push({ tok: { ...tok, value: text }, idx, line, decision: 'html', reason: 'texto dentro de HTML', ctx });
  });
  return { tokens, out };
}

// O texto escrito dentro de um HTML montado no código: aria-label="Fechar", <b>Fechar</b>.
function htmlTexts(tok) {
  const s = tok.type === 'str' ? tok.value : tok.quasis.map((q) => q.cooked).join('\u0001');
  if (!/<\w/.test(s)) return [];
  const found = [...s.matchAll(/(?<![-\w])(?:aria-label|title|placeholder|data-tip|alt)="([^"\u0001]+)"/g), ...s.matchAll(/>([^<>\u0001]+)</g)].map((m) => m[1].replace(/\s+/g, ' ').trim());
  return found.filter((x) => /\p{L}{2}/u.test(x) && !/^\p{Lu}+$/u.test(x) && !NON_UI.has(x));
}

// O nome do {marcador} a partir da expressão: u.name → name, fmt(x) → fmt; repetidos ganham número.
function placeholderNames(exprs) {
  const used = new Map();
  return exprs.map((e, k) => {
    const s = e.trim();
    let m = /([A-Za-z_$][\w$]*)\s*(?:\?\.|\.)?\s*$/.exec(s.replace(/\(\s*\)$/, ''));
    if (/^[\w$.?]+$/.test(s)) m = /([A-Za-z_$][\w$]*)$/.exec(s);
    else { const call = /^([A-Za-z_$][\w$]*)(?:\.[A-Za-z_$][\w$]*)*\(/.exec(s); if (call) m = [0, (/([A-Za-z_$][\w$]*)\($/.exec(s.slice(0, s.indexOf('(') + 1)) || [0, call[1]])[1]]; }
    let name = (m && m[1]) || `v${k}`;
    if (['length', 'size', 'value'].includes(name)) { const parts = s.split(/\??\./); if (parts.length > 1) name = parts[parts.length - 2].replace(/\W/g, '') || name; }
    if (name === 'length' || name === 'size') name = 'n';
    const count = used.get(name) || 0;
    used.set(name, count + 1);
    return count ? `${name}${count + 1}` : name;
  });
}
const quote = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}'`;

function wrapEdit(src, f) {
  const tok = f.tok;
  if (tok.type === 'str') return { start: tok.start, end: tok.end, text: `__(${src.slice(tok.start, tok.end)})` };
  const exprs = tok.exprs.map((e) => src.slice(e.start, e.end));
  if (!exprs.length) return { start: tok.start, end: tok.end, text: `__(${quote(tok.quasis[0].cooked)})` };
  const names = placeholderNames(exprs);
  let key = '';
  tok.quasis.forEach((q, k) => { key += q.cooked; if (k < names.length) key += `{${names[k]}}`; });
  const props = names.map((n, k) => (exprs[k].trim() === n ? n : `${n}: ${exprs[k].trim()}`));
  return { start: tok.start, end: tok.end, text: `__(${quote(key)}, { ${props.join(', ')} })` };
}

function apply(src, findings) {
  // Só os de fora: um texto dentro de um template que também vai ser embrulhado entra na expressão
  // (a expressão é copiada como está, então os de dentro são embrulhados antes, de trás pra frente).
  const edits = [];
  for (const f of findings) if (f.decision === 'wrap') edits.push(f);
  edits.sort((a, b) => b.tok.start - a.tok.start);
  let out = src;
  // Os de dentro primeiro (começam depois): embrulhando de trás pra frente, a expressão do
  // template de fora já está atualizada quando ele é embrulhado? Não: as posições do de fora
  // mudam. Então: embrulha os mais internos (maior start) primeiro e recalcula os de fora a
  // partir do texto novo.
  for (const f of edits) {
    if (f.tok.type === 'tpl' && edits.some((g) => g !== f && g.tok.start > f.tok.start && g.tok.end <= f.tok.end)) {
      f.redo = true; // tem texto embrulhado dentro: refaz depois com o arquivo novo
      continue;
    }
    const e = wrapEdit(out, f);
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  return { out, redo: edits.filter((f) => f.redo).length };
}

function applyAll(src, file) {
  let out = src;
  for (let round = 0; round < 6; round++) {
    const { out: findings } = analyze(out, file);
    const todo = findings.filter((f) => f.decision === 'wrap');
    if (!todo.length) break;
    const r = apply(out, findings);
    out = r.out;
    if (!r.redo) break;
  }
  return out;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const doApply = args.includes('--apply');
  const all = args.includes('--all');
  for (const file of args.filter((a) => !a.startsWith('--'))) {
    let src = fs.readFileSync(file, 'utf8');
    if (doApply) { src = applyAll(src, file); fs.writeFileSync(file, src); }
    const { out } = analyze(src, file);
    for (const f of out) {
      if (f.decision === 'skip' && !all) continue;
      if (f.decision === 'done' && !all) continue;
      const text = f.tok.type === 'str' ? f.tok.value : f.tok.value;
      console.log(`${file}:${f.line} [${f.decision}] ${f.reason} :: ${JSON.stringify(text).slice(0, 140)}`);
    }
  }
}

module.exports = { analyze, looksText, applyAll, placeholderNames };

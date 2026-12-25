// Idiomas: a mesma tradução na sala, nas páginas do app e no servidor.
//
// O texto fica no código em português e é a própria chave. Cada língua tem um dicionário em
// i18n/<língua>.js ({ 'Compartilhar tela': 'Share screen', ... }); o que não estiver no
// dicionário sai em português (o verificador em scripts/i18n acusa o que falta).
//
//   __('{name} entrou na sala', { name })   o texto na língua atual (t na API)
//   __n(n, '{n} pessoa', '{n} pessoas')     plural (no dicionário: { one, few, many, other })
//   tr(lang, texto, vars), trn(lang, n, ...) numa língua escolhida (servidor, por conexão)
//   translateDom(root)                      o HTML: texto, aria-label, title, placeholder,
//                                           data-tip e alt. data-i18n-html: o conteúdo todo
//                                           (com as marcações) numa frase só; translate="no":
//                                           fica como está.
//   lang(), locale(), languages(), match(tag), add(lang, dict), use(lang), date(), number()
//
// No navegador a língua vem de: o app do PC (window.wssLang, pela preload) > a escolhida
// (localStorage wss-lang) > quem já usava o app antes dos idiomas fica em português > a do
// navegador > inglês. O dicionário da língua carrega na hora, antes dos outros scripts.
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  // Também no Node: os arquivos da sala que rodam lá (testes, servidor) usam WssI18n.locale().
  if (!root.WssI18n) root.WssI18n = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  const SOURCE = 'pt-BR';
  const LANGUAGES = [
    { id: 'pt-BR', name: 'Português (Brasil)' },
    { id: 'en', name: 'English' },
    { id: 'es', name: 'Español' },
    { id: 'fr', name: 'Français' },
    { id: 'de', name: 'Deutsch' },
    { id: 'it', name: 'Italiano' },
    { id: 'ru', name: 'Русский' },
    { id: 'ja', name: '日本語' },
    { id: 'zh-CN', name: '简体中文' },
  ];
  const IDS = new Set(LANGUAGES.map((l) => l.id));
  const dicts = Object.create(null);
  const rules = Object.create(null);
  let current = SOURCE;

  // 'pt-PT' → pt-BR, 'en-US' → en, 'zh-TW' → zh-CN, 'es-419' → es; null se não tem.
  function match(tag) {
    if (typeof tag !== 'string' || !tag) return null;
    if (IDS.has(tag)) return tag;
    const low = tag.toLowerCase();
    for (const id of IDS) if (id.toLowerCase() === low) return id;
    const base = low.split(/[-_]/)[0];
    if (base === 'pt') return 'pt-BR';
    if (base === 'zh') return 'zh-CN';
    for (const id of IDS) if (id.toLowerCase() === base) return id;
    return null;
  }
  const valid = (lang) => IDS.has(lang);
  // A do navegador (ou do sistema), entre as que o app tem; inglês se nenhuma.
  function system(tags) {
    const list = tags || (typeof navigator !== 'undefined' && (navigator.languages || [navigator.language])) || [];
    for (const tag of list) { const m = match(tag); if (m) return m; }
    return 'en';
  }

  function add(lang, table) {
    if (!valid(lang) || !table || typeof table !== 'object') return;
    dicts[lang] = Object.assign(dicts[lang] || Object.create(null), table);
  }
  // Node (servidor e app do PC): carrega o dicionário da língua quando precisa.
  function ensure(lang) {
    if (lang === SOURCE || dicts[lang] || typeof require !== 'function' || typeof __dirname !== 'string') return;
    try { require(`${__dirname}/i18n/${lang}.js`); } catch { /* sem dicionário: português */ }
  }

  const fill = (text, vars) => (vars ? String(text).replace(/\{(\w+)\}/g, (all, name) => (Object.prototype.hasOwnProperty.call(vars, name) && vars[name] !== undefined && vars[name] !== null ? String(vars[name]) : all)) : String(text));
  function tr(lang, key, vars) {
    const l = valid(lang) ? lang : SOURCE;
    if (l !== SOURCE) ensure(l);
    const v = l === SOURCE ? undefined : dicts[l] && dicts[l][key];
    return fill(typeof v === 'string' && v ? v : key, vars);
  }
  function pluralOf(lang, n) {
    if (lang === SOURCE) return n === 1 ? 'one' : 'other'; // como o app sempre fez: 0 é plural
    try { return (rules[lang] = rules[lang] || new Intl.PluralRules(lang)).select(n); } catch { return n === 1 ? 'one' : 'other'; }
  }
  function trn(lang, n, one, other, vars) {
    const l = valid(lang) ? lang : SOURCE;
    if (l !== SOURCE) ensure(l);
    const all = Object.assign({ n }, vars);
    const v = l === SOURCE ? undefined : dicts[l] && dicts[l][one];
    if (v && typeof v === 'object') {
      const form = v[pluralOf(l, n)] || v.other || v.one;
      if (form) return fill(form, all);
    }
    if (typeof v === 'string' && v) return fill(v, all);
    return fill(n === 1 ? one : other, all);
  }
  // No servidor cada pedido tem a sua língua (server/lang.js); fora dele vale a escolhida.
  let provider = null;
  const now = () => { const l = provider && provider(); return valid(l) ? l : current; };
  const context = (fn) => { provider = typeof fn === 'function' ? fn : null; };
  const t = (key, vars) => tr(now(), key, vars);
  const tn = (n, one, other, vars) => trn(now(), n, one, other, vars);

  // Uma frase com elementos no meio (um nome em negrito, teclas...): a tradução decide onde
  // eles entram. nodes('Respondendo a {name}', { name: <b> }) → ['Respondendo a ', <b>].
  // Um valor pode ser texto, um nó ou uma lista de nós.
  function nodes(key, vars = {}) {
    const text = vars && typeof vars === 'object' ? t(key, Object.fromEntries(Object.entries(vars).filter(([, v]) => typeof v === 'string' || typeof v === 'number'))) : t(key);
    const out = [];
    for (const [k, part] of text.split(/\{(\w+)\}/).entries()) {
      if (k % 2 === 0) { if (part) out.push(part); continue; }
      const v = vars[part];
      if (Array.isArray(v)) out.push(...v);
      else if (v && typeof v === 'object') out.push(v);
      else out.push(`{${part}}`);
    }
    return out;
  }

  // Nomes de teclas num atalho ("Ctrl+Shift+S" → "Strg+Umschalt+S"). Chamar duas vezes não muda nada.
  const keys = (text) => String(text ?? '').replace(/\b(?:Ctrl|Shift|Delete|Del|Esc)\b|Espaço|Botão do meio/g, (w) => t(w === 'Delete' ? 'Del' : w));

  // A localidade para datas e números (Intl).
  const locale = (lang = now()) => (valid(lang) ? lang : SOURCE);
  // Configurações › Aparência › Formato da hora: 'auto' (o da língua), '24' ou '12'. Quem mostra
  // uma hora usa times() no lugar de locale().
  let clockMode = 'auto';
  const clock = (mode) => { if (mode !== undefined) clockMode = mode === '24' || mode === '12' ? mode : 'auto'; return clockMode; };
  const times = (lang) => `${locale(lang)}${clockMode === '24' ? '-u-hc-h23' : clockMode === '12' ? '-u-hc-h12' : ''}`;
  const date = (value, options, lang) => { try { return new Date(value).toLocaleString(locale(lang), options); } catch { return String(value); } };
  const number = (value, options, lang) => { try { return Number(value).toLocaleString(locale(lang), options); } catch { return String(value); } };

  // ---------- o HTML ----------
  const ATTRS = ['aria-label', 'title', 'placeholder', 'data-tip', 'alt', 'aria-placeholder'];
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const has = (key) => current !== SOURCE && dicts[current] && typeof dicts[current][key] === 'string' && dicts[current][key];
  let pageDone = false;
  function translateDom(rootNode) {
    if (!rootNode || typeof document === 'undefined') return;
    if (rootNode.nodeType === 9) { if (pageDone) return; pageDone = true; }
    if (current === SOURCE) return;
    const doc = rootNode.ownerDocument || rootNode;
    const skip = (el) => !!(el && el.closest && el.closest('[translate="no"], script, style, code, pre, textarea'));
    const visit = (node) => {
      if (node.nodeType === 1) {
        const el = node;
        if (el.closest && el.closest('[translate="no"]')) return;
        if (el.hasAttribute('data-i18n-html')) {
          const key = norm(el.innerHTML);
          if (has(key)) el.innerHTML = dicts[current][key];
        }
        for (const a of ATTRS) {
          const value = el.getAttribute(a);
          if (value && has(norm(value))) el.setAttribute(a, dicts[current][norm(value)]);
        }
        if (el.tagName === 'TEMPLATE') visit(el.content);
        if (el.hasAttribute('data-i18n-html')) return;
      }
      if (node.nodeType === 3) {
        const raw = node.nodeValue;
        const key = norm(raw);
        if (key && has(key) && !skip(node.parentElement)) {
          const lead = raw.match(/^\s*/)[0], tail = raw.match(/\s*$/)[0];
          node.nodeValue = lead + dicts[current][key] + tail;
        }
        return;
      }
      for (let c = node.firstChild; c; c = c.nextSibling) visit(c);
    };
    visit(rootNode.nodeType === 9 ? doc.documentElement : rootNode);
  }

  function use(lang) { current = valid(lang) ? lang : SOURCE; if (current !== SOURCE) ensure(current); return current; }

  // ---------- no navegador: escolhe a língua e carrega o dicionário ----------
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    const read = (key) => { try { return root.localStorage.getItem(key); } catch { return null; } };
    const write = (key, value) => { try { root.localStorage.setItem(key, value); } catch { /* sem armazenamento */ } };
    try { clock(JSON.parse(read('wss-prefs') || '{}').clock); } catch { /* sem as opções da sala */ }
    const pick = () => {
      if (valid(root.wssLang)) return root.wssLang;
      // Janela aberta pela sala (editor de cenas, Galeria): a mesma língua dela.
      try { const o = root.opener && root.opener !== root && root.opener.WssI18n; if (o && valid(o.lang())) return o.lang(); } catch { /* outra origem */ }
      const saved = read('wss-lang');
      if (valid(saved)) return saved;
      if (saved !== 'auto') {
        // Quem já usava o app antes dos idiomas continua em português; quem chega agora segue
        // a língua do navegador (e isso fica guardado como "auto").
        let old = false;
        try { for (let i = 0; i < root.localStorage.length; i++) if (/^wss-/.test(root.localStorage.key(i))) { old = true; break; } } catch { /* sem armazenamento */ }
        if (old) { write('wss-lang', SOURCE); return SOURCE; }
        write('wss-lang', 'auto');
      }
      return system();
    };
    current = pick();
    document.documentElement.lang = current;
    // O servidor responde nesta língua (server/lang.js).
    try { if (/^https?:$/.test(root.location.protocol)) document.cookie = `wss-lang=${current}; path=/; max-age=31536000; samesite=lax`; } catch { /* sem cookies */ }
    if (current !== SOURCE && !dicts[current] && document.readyState === 'loading') {
      const src = (document.currentScript && document.currentScript.src) || '';
      const base = src.replace(/i18n\.js(?:[?#].*)?$/, '');
      document.write(`<script src="${base}i18n/${current}.js"></scr` + 'ipt>');
    }
    // O HTML da página: i18n-dom.js (antes dos scripts do fim do body) ou, sem ele, quando
    // termina de ler.
    document.addEventListener('DOMContentLoaded', () => translateDom(document), { once: true });
  }

  // __('texto') e __n(n, 'um', 'vários'): os atalhos que o código usa (t é nome de variável
  // em muito lugar; __ não colide com nada).
  if (typeof root.__ !== 'function') root.__ = t;
  if (typeof root.__n !== 'function') root.__n = tn;
  // Só marca um texto para tradução (o valor fica em português; quem mostra traduz com __).
  if (typeof root.__k !== 'function') root.__k = (key) => key;

  return {
    SOURCE,
    t, tn, tr, trn, add, use, context, match, locale, clock, times, date, number, nodes, keys, translateDom,
    lang: () => current,
    languages: () => LANGUAGES.map((l) => ({ ...l })),
    system,
    // A escolha no navegador: 'auto' (a do navegador) ou uma língua. O app do PC guarda a dele.
    choice() { try { const v = root.localStorage.getItem('wss-lang'); return valid(v) ? v : 'auto'; } catch { return 'auto'; } },
    save(lang) {
      if (lang !== 'auto' && !valid(lang)) return false;
      try { root.localStorage.setItem('wss-lang', lang); } catch { return false; }
      return true;
    },
    has: (lang, key) => !!(dicts[lang] && Object.prototype.hasOwnProperty.call(dicts[lang], key)),
    dict: (lang) => dicts[lang] || null,
  };
});

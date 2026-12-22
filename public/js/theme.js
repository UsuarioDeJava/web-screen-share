// Tema da sala: um CSS próprio aplicado por cima de tudo (como os temas do Discord). Os temas
// importados (Configurações › Aplicativo › Tema) ficam neste navegador/app; o ativo carrega
// no <head>, antes de desenhar a página, pra não piscar o tema padrão. Veja THEMES.md.
//   WssTheme.add({ name, css }) / use(id | null) / remove(id) / summary()
//   Os temas que vêm com o app (public/themes) ficam sempre na lista; use() com um deles
//   busca o CSS (devolve uma promessa).
//   WssTheme.set(css) e WssTheme.clear(): o mesmo pelo console.
(() => {
  const KEY = 'wss-theme-css'; // o CSS do tema ativo (é o que carrega logo no início)
  const LIST = 'wss-themes'; // os temas importados: [{ id, name, author, css, at }]
  const ACTIVE = 'wss-theme-active';
  const MAX_BYTES = 512 * 1024;
  const MAX_THEMES = 24;
  const style = document.getElementById('wss-theme');
  // Os temas que vêm com o app: o CSS fica em public/themes (o papel de parede também).
  const BUILTIN = {
    vidro: { name: __('Vidro'), author: 'Web Screen Share', url: '/themes/vidro.css',
      colors: { bg: '#5b4b49', panel: '#3a3b3f', text: '#ebebeb', accent: '#2075f3', accent2: '#4a9eff' } },
  };
  const builtin = (id) => (id && Object.hasOwn(BUILTIN, id) ? BUILTIN[id] : null);
  const read = (key) => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const write = (key, value) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch (error) {
      if (value !== null && /quota/i.test(`${error && error.name} ${error && error.message}`)) {
        throw new Error(__('Não há espaço para guardar o tema. Remova um tema e tente de novo.'));
      }
      throw new Error(__('Não foi possível guardar o tema neste navegador.'));
    }
  };
  const apply = (css) => { if (style && style.textContent !== css) style.textContent = css; };
  apply(read(KEY) || '');

  const valid = (t) => t && typeof t.id === 'string' && typeof t.name === 'string' && typeof t.css === 'string';
  function load() {
    try {
      const list = JSON.parse(read(LIST) || '[]');
      return Array.isArray(list) ? list.filter(valid) : [];
    } catch { return []; }
  }
  const newId = () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

  // O nome e o autor: @name e @author no comentário do começo do arquivo (THEMES.md).
  function meta(css) {
    const head = css.slice(0, 4000);
    const pick = (tag) => {
      const m = head.match(new RegExp(`@${tag}[ \\t]+([^\\n*]+)`));
      return m ? m[1].trim().slice(0, 60) : '';
    };
    return { name: pick('name'), author: pick('author') };
  }
  // As cores da miniatura: só valores de cor (nada de url()).
  function colors(css) {
    const last = (name) => {
      const re = new RegExp(`--${name}\\s*:\\s*([^;{}]+)`, 'g');
      let value = '';
      for (let m = re.exec(css); m; m = re.exec(css)) value = m[1].trim();
      return value;
    };
    const color = (v) => (/^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%/]+\)|[a-z]{3,20})$/i.test(v) ? v : '');
    const channels = (v) => (/^\d{1,3}\s+\d{1,3}\s+\d{1,3}$/.test(v) ? `rgb(${v})` : '');
    return {
      bg: color(last('bg')),
      panel: color(last('panel')),
      text: color(last('text')),
      accent: color(last('accent')) || channels(last('accent-rgb')),
      accent2: color(last('accent-2')) || channels(last('accent-2-rgb')),
    };
  }

  const activeId = () => {
    const id = read(ACTIVE);
    return id && (builtin(id) || load().some((t) => t.id === id)) ? id : null;
  };
  function summary() {
    const active = activeId();
    return {
      active,
      css: read(KEY) || '',
      // As páginas do app aplicam o mesmo CSS; os url() dele são da sala.
      base: `${location.origin}/`,
      themes: [
        ...Object.entries(BUILTIN).map(([id, t]) => ({ id, name: t.name, author: t.author, colors: t.colors, builtin: true })),
        ...load().map((t) => ({ id: t.id, name: t.name, author: t.author || '', colors: colors(t.css), size: t.css.length })),
      ],
    };
  }
  function activate(id, css) {
    write(KEY, css || null);
    write(ACTIVE, id || null);
    apply(css || '');
    return summary();
  }
  async function fetchBuiltin(id) {
    const res = await fetch(BUILTIN[id].url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(__('Não foi possível carregar o tema. Tente de novo.'));
    return res.text();
  }
  function use(id) {
    if (builtin(id)) return fetchBuiltin(id).then((css) => activate(id, css));
    const theme = id ? load().find((t) => t.id === id) : null;
    if (id && !theme) throw new Error(__('Esse tema não existe mais.'));
    return activate(theme ? theme.id : null, theme ? theme.css : null);
  }
  // Importar: um tema com o mesmo nome é trocado pela versão nova.
  function add({ name, css, use: activate = true } = {}) {
    const text = String(css || '').replace(/^﻿/, '');
    if (!text.trim()) throw new Error(__('O arquivo está vazio.'));
    if (new Blob([text]).size > MAX_BYTES) throw new Error(__('O tema pode ter até 512 KB.'));
    if (!text.includes('{') || /<\s*(script|html|body)\b/i.test(text)) throw new Error(__('O arquivo não parece um tema CSS.'));
    const info = meta(text);
    const title = (info.name || String(name || '').replace(/\.css$/i, '').trim() || __('Tema')).slice(0, 60);
    const list = load();
    const same = list.find((t) => t.name.toLowerCase() === title.toLowerCase());
    if (!same && list.length >= MAX_THEMES) throw new Error(__('Dá para guardar até {MAX_THEMES} temas. Remova um para importar outro.', { MAX_THEMES }));
    const theme = { id: same ? same.id : newId(), name: title, author: info.author, css: text, at: Date.now() };
    const next = same ? list.map((t) => (t.id === same.id ? theme : t)) : [...list, theme];
    write(LIST, JSON.stringify(next));
    if (activate || activeId() === theme.id) return { ...use(theme.id), added: theme.id };
    return { ...summary(), added: theme.id };
  }
  function remove(id) {
    if (builtin(id)) return summary(); // os que vêm com o app ficam
    const list = load();
    if (!list.some((t) => t.id === id)) return summary();
    if (activeId() === id) use(null);
    write(LIST, JSON.stringify(list.filter((t) => t.id !== id)));
    return summary();
  }

  // Um CSS posto pelo console antes desta tela vira um tema da lista.
  try {
    const css = read(KEY);
    if (css && css.trim() && !activeId()) add({ name: __('Tema próprio'), css });
  } catch { /* sem espaço: continua aplicado, só não entra na lista */ }

  // Um tema do app que mudou numa versão nova: o ativo se atualiza sozinho.
  const startId = read(ACTIVE);
  if (builtin(startId)) {
    fetchBuiltin(startId).then((css) => {
      if (read(ACTIVE) === startId && css !== read(KEY)) { try { write(KEY, css); } catch { /* vale nesta aba */ } apply(css); }
    }).catch(() => {});
  }

  // Outra janela desta sala (o editor de cenas) segue a troca na hora.
  window.addEventListener('storage', (event) => {
    if (event.key === KEY || event.key === null) apply(read(KEY) || '');
  });

  window.WssTheme = Object.freeze({
    get: () => read(KEY) || '',
    summary,
    add,
    use,
    remove,
    set: (css) => add({ name: __('Tema próprio'), css }),
    clear: () => use(null),
  });
})();

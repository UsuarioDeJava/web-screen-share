// Temas: o exemplo (themes/example.css) e o guia (THEMES.md) cobrem todas as variáveis da sala,
// os seletores do exemplo existem, as páginas do app usam os mesmos padrões da sala e seguem o
// tema inteiro, e os pedidos de tema das Configurações são validados.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { validateRoomAction } = require('../room-settings');

const REPO = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(REPO, file), 'utf8');
const rootBlock = (css) => {
  const start = css.indexOf(':root {');
  return css.slice(start, css.indexOf('\n}\n', start));
};
const tokensOf = (css) => {
  const out = new Map();
  const re = /^\s*(--[\w-]+)\s*:\s*([^;]+);/gm;
  for (let m = re.exec(css); m; m = re.exec(css)) out.set(m[1], m[2].replace(/\/\*.*?\*\//g, '').trim());
  return out;
};
const room = tokensOf(rootBlock(read('public/css/style.css')));

test('example.css define todas as variáveis da sala, e só elas', () => {
  const example = tokensOf(rootBlock(read('themes/example.css')));
  assert.ok(room.size > 50);
  for (const name of room.keys()) assert.ok(example.has(name), `falta ${name} no example.css`);
  for (const name of example.keys()) assert.ok(room.has(name), `${name} não existe na sala`);
});

test('THEMES.md documenta todas as variáveis da sala', () => {
  const guide = read('THEMES.md');
  for (const name of room.keys()) assert.ok(guide.includes(`\`${name}\``), `falta ${name} no THEMES.md`);
});

test('os seletores do example.css existem no app', () => {
  const example = read('themes/example.css');
  const css = ['public/css/style.css', 'public/css/admin.css', 'public/css/scene.css', 'desktop/pages/common.css', 'desktop/pages/settings.css',
    'desktop/pages/changelog.css', 'desktop/pages/picker.css', 'desktop/shared/gamepad.css'].map(read).join('\n');
  const body = example.slice(example.indexOf('Seletores estáveis'));
  const classes = new Set([...body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]));
  assert.ok(classes.size > 30);
  for (const name of classes) assert.match(css, new RegExp(`\\.${name}(?![\\w-])`), `.${name} não existe`);
});

test('as páginas do app usam os mesmos padrões da sala', () => {
  const common = tokensOf(rootBlock(read('desktop/pages/common.css')));
  const shared = ['--ink-rgb', '--shade-rgb', '--surface-rgb', '--accent-rgb', '--accent-2-rgb', '--violet-rgb', '--live-rgb', '--ok-rgb', '--warn-rgb',
    '--bg', '--main', '--panel', '--panel-hover', '--text', '--text-soft', '--muted', '--faint', '--on-accent', '--accent', '--accent-2',
    '--accent-text', '--accent-2-text', '--live', '--live-text', '--ok', '--ok-text', '--warn', '--warn-text', '--grad-1', '--grad-2', '--grad-3',
    '--grad', '--grad-soft', '--radius-scale', '--font', '--mono'];
  for (const name of shared) assert.equal(common.get(name), room.get(name), name);
});

test('pedidos de tema das Configurações', () => {
  assert.deepEqual(validateRoomAction({ type: 'theme-add', name: 'rosa.css', css: ':root { --accent: #f0f; }' }),
    { type: 'theme-add', name: 'rosa.css', css: ':root { --accent: #f0f; }' });
  assert.throws(() => validateRoomAction({ type: 'theme-add', name: 'x.css', css: 'a'.repeat(600001) }), /512 KB/);
  assert.throws(() => validateRoomAction({ type: 'theme-add', name: 'x.css', css: '' }), /512 KB/);
  assert.deepEqual(validateRoomAction({ type: 'theme-use', id: null }), { type: 'theme-use', id: null });
  assert.deepEqual(validateRoomAction({ type: 'theme-use', id: 'tmabc123' }), { type: 'theme-use', id: 'tmabc123' });
  assert.throws(() => validateRoomAction({ type: 'theme-use', id: '../x' }), /Configuração inválida/);
  assert.deepEqual(validateRoomAction({ type: 'theme-remove', id: 'tmabc123' }), { type: 'theme-remove', id: 'tmabc123' });
  assert.throws(() => validateRoomAction({ type: 'theme-remove', id: null }), /Configuração inválida/);
});

test('o Vidro, que vem com o app: só variáveis da sala, com o papel de parede no servidor', () => {
  const css = read('public/themes/vidro.css');
  const theme = tokensOf(rootBlock(css));
  assert.ok(theme.size > 30);
  for (const name of theme.keys()) assert.ok(room.has(name), `${name} não existe na sala`);
  assert.match(css, /@name Vidro/);
  assert.match(theme.get('--wallpaper'), /\/themes\/vidro\.jpg/);
  assert.ok(fs.statSync(path.join(REPO, 'public/themes/vidro.jpg')).size > 50000);
  // O theme.js aponta para o arquivo.
  assert.match(read('public/js/theme.js'), /url: '\/themes\/vidro\.css'/);
});

test('todas as telas do app seguem o tema inteiro', () => {
  for (const name of ['settings', 'picker', 'changelog', 'splash', 'setup']) {
    const html = read(`desktop/pages/${name}.html`);
    assert.match(html, new RegExp(`data-wss-page="${name}"`), `${name}: data-wss-page`);
    assert.match(html, /src="\.\.\/shared\/theme-tokens\.js"/, `${name}: theme-tokens.js`);
    assert.match(html, /img-src 'self' data: http: https:[^;"]*;[^"]*font-src 'self' data: http: https:/, `${name}: imagens e fontes do tema`);
    assert.match(html, /class="[^"]*\bwss-window\b/, `${name}: o cartão de vidro`);
  }
  for (const [file, name] of [['public/index.html', 'room'], ['public/scene-editor.html', 'scene-editor'], ['public/admin.html', 'admin']]) {
    assert.match(read(file), new RegExp(`data-wss-page="${name}"`), file);
  }
});

test('o cartão do controle usa as cores do tema (fora as cores dos botões do controle)', () => {
  const css = read('desktop/shared/gamepad.css')
    .split('\n')
    .filter((line) => !/data-glyph|\.ps-|\.xb-|\.gpad-icon text/.test(line))
    .join('\n')
    .replace(/var\(--[\w-]+,\s*(#[0-9a-f]{3,8}|[\d\s.]+)\)/gi, 'var()');
  const left = css.match(/#[0-9a-f]{3,8}\b|rgba?\(\s*\d[^)]*\)/gi) || [];
  assert.deepEqual(left, []);
});

test('o tema nas páginas do app: url() relativo vira o endereço da sala', () => {
  const src = read('desktop/shared/theme-tokens.js');
  const sheets = [];
  const window = {};
  class CSSStyleSheet { replaceSync(text) { this.text = text; } }
  const document = { adoptedStyleSheets: [] };
  Object.defineProperty(document, 'adoptedStyleSheets', { get: () => sheets.slice(), set: (v) => { sheets.length = 0; sheets.push(...v); } });
  new Function('window', 'document', 'CSSStyleSheet', src)(window, document, CSSStyleSheet);
  window.WssThemeTokens.apply(':root { --wallpaper: url("/themes/a.jpg"); --b: url(c.png); --c: url(data:image/png;base64,AA); --d: url(https://x.example/y.png); }', 'http://sala:3100/');
  const text = sheets.at(-1).text;
  assert.match(text, /url\("http:\/\/sala:3100\/themes\/a\.jpg"\)/);
  assert.match(text, /url\("http:\/\/sala:3100\/c\.png"\)/);
  assert.match(text, /url\(data:image\/png;base64,AA\)/);
  assert.match(text, /url\("https:\/\/x\.example\/y\.png"\)/);
  // Trocar de tema troca a folha (não acumula).
  window.WssThemeTokens.apply('', 'http://sala:3100/');
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].text, '');
});

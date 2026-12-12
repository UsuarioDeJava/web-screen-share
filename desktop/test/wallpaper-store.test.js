// Wallpapers para baixar: as fontes do GitHub, a lista (só as pastas que são wallpaper),
// baixar conferindo o hash do git, atualizar e remover. Um GitHub de mentira responde.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWallpaperStore, parseSource } = require('../wallpaper-store');

const gitSha = (buf) => crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');

function fakeGithub(files) {
  const calls = { api: 0, raw: 0 };
  const state = { files: { ...files }, tamper: null, rootSha: 'root1' };
  const tree = () => {
    const entries = [];
    const dirs = new Set();
    for (const [p, content] of Object.entries(state.files)) {
      const buf = Buffer.from(content);
      entries.push({ path: p, type: 'blob', sha: gitSha(buf), size: buf.length });
      const parts = p.split('/');
      for (let i = 1; i < parts.length; i += 1) dirs.add(parts.slice(0, i).join('/'));
    }
    for (const d of dirs) {
      const inside = Object.entries(state.files).filter(([p]) => p.startsWith(`${d}/`)).map(([p, c]) => p + c).join('|');
      entries.push({ path: d, type: 'tree', sha: crypto.createHash('sha1').update(inside).digest('hex') });
    }
    return { sha: state.rootSha, tree: entries, truncated: false };
  };
  const fetch = async (url) => {
    const u = new URL(url);
    if (u.hostname === 'api.github.com') {
      calls.api += 1;
      if (!u.pathname.startsWith('/repos/dono/wall/git/trees/')) return new Response('{}', { status: 404 });
      return new Response(JSON.stringify(tree()), { headers: { 'content-type': 'application/json' } });
    }
    if (u.hostname === 'raw.githubusercontent.com') {
      calls.raw += 1;
      const p = decodeURIComponent(u.pathname.split('/').slice(4).join('/'));
      if (!(p in state.files)) return new Response('nada', { status: 404 });
      const body = state.tamper === p ? 'mexido' : state.files[p];
      return new Response(body);
    }
    return new Response('', { status: 404 });
  };
  return { fetch, calls, state };
}

function setup(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-store-'));
  let saved = { sources: [parseSource('dono/wall')], installs: {} };
  const gh = fakeGithub(files);
  const store = createWallpaperStore({ dir, fetch: gh.fetch, state: { get: () => saved, set: (v) => { saved = v; } } });
  return { dir, store, gh, saved: () => saved };
}

const FILES = {
  'README.md': '# wallpapers',
  'index.html': '<p>galeria</p>',
  'lyric-wallpaper/project.json': `﻿${JSON.stringify({ title: 'Lyric Stage', type: 'web', file: 'index.html', preview: 'preview.gif' })}`,
  'lyric-wallpaper/index.html': '<!doctype html><title>letra</title>',
  'lyric-wallpaper/js/main.js': 'console.log(1)',
  'lyric-wallpaper/preview.gif': 'GIF89a',
  'dev/lyric-wallpaper/tests.html': '<p>teste</p>',
  'dev/lyric-wallpaper/index.html': '<p>teste</p>',
  'docs/index.html': '<p>docs</p>',
  'cidade/project.json': JSON.stringify({ title: 'Cidade', type: 'scene' }),
  'pacote/onda/index.html': '<p>onda</p>',
  'pacote/onda/sub/index.html': '<p>dentro</p>',
  '.github/workflows/x.yml': 'on: push',
};

test('links aceitos', () => {
  assert.deepEqual(parseSource('dono/wall'), { repo: 'dono/wall', branch: '', path: '' });
  assert.deepEqual(parseSource('https://github.com/dono/wall.git'), { repo: 'dono/wall', branch: '', path: '' });
  assert.deepEqual(parseSource('github.com/dono/wall/tree/main/pacote/onda'), { repo: 'dono/wall', branch: 'main', path: 'pacote/onda' });
  assert.deepEqual(parseSource('https://github.com/dono/wall/blob/dev/x/project.json'), { repo: 'dono/wall', branch: 'dev', path: 'x' });
  for (const bad of ['', 'nada', 'https://gitlab.com/a/b', 'https://github.com/so-dono', 'file:///etc/passwd', 'https://github.com/a/b/tree/ma..in/x']) {
    assert.throws(() => parseSource(bad), /Link inválido/);
  }
});

test('a lista: só as pastas que são wallpaper, com nome, tipo e prévia', async () => {
  const { store, gh } = setup(FILES);
  const { items, errors } = await store.list();
  assert.deepEqual(errors, []);
  assert.deepEqual(items.map((i) => i.dir), ['cidade', 'lyric-wallpaper', 'pacote/onda']);
  const lyric = items.find((i) => i.dir === 'lyric-wallpaper');
  assert.equal(lyric.title, 'Lyric Stage');
  assert.equal(lyric.id, 'lyric-wallpaper');
  assert.equal(lyric.supported, true);
  assert.equal(lyric.preview, 'https://raw.githubusercontent.com/dono/wall/HEAD/lyric-wallpaper/preview.gif');
  assert.equal(items.find((i) => i.dir === 'cidade').supported, false);
  assert.equal(items.find((i) => i.dir === 'pacote/onda').id, 'onda');
  // De novo: vem da memória (uma chamada da API só).
  await store.list();
  assert.equal(gh.calls.api, 1);
});

test('baixar, ver atualização, atualizar e remover', async () => {
  const { dir, store, gh, saved } = setup(FILES);
  await store.list();
  const res = await store.install('dono/wall', 'lyric-wallpaper');
  assert.deepEqual(res, { ok: true, id: 'lyric-wallpaper' });
  assert.equal(fs.readFileSync(path.join(dir, 'lyric-wallpaper', 'js', 'main.js'), 'utf8'), 'console.log(1)');
  assert.ok(fs.existsSync(path.join(dir, 'lyric-wallpaper', 'project.json')));
  assert.equal(fs.readdirSync(dir).filter((n) => n.startsWith('.')).length, 0, 'sem pasta temporária sobrando');
  let lyric = (await store.list()).items.find((i) => i.dir === 'lyric-wallpaper');
  assert.equal(lyric.installed, true);
  assert.equal(lyric.update, false);
  // Mudou no GitHub: aparece a atualização.
  gh.state.files['lyric-wallpaper/js/main.js'] = 'console.log(2)';
  lyric = (await store.list(true)).items.find((i) => i.dir === 'lyric-wallpaper');
  assert.equal(lyric.update, true);
  await store.install('dono/wall', 'lyric-wallpaper');
  assert.equal(fs.readFileSync(path.join(dir, 'lyric-wallpaper', 'js', 'main.js'), 'utf8'), 'console.log(2)');
  assert.equal((await store.list()).items.find((i) => i.dir === 'lyric-wallpaper').update, false);
  // Remover: só o que o app baixou.
  fs.mkdirSync(path.join(dir, 'meu'));
  assert.throws(() => store.remove('meu'), /não foi baixado pelo app/);
  assert.throws(() => store.remove('../fora'), /não foi baixado pelo app/);
  store.remove('lyric-wallpaper');
  assert.equal(fs.existsSync(path.join(dir, 'lyric-wallpaper')), false);
  assert.equal(saved().installs['lyric-wallpaper'], undefined);
  assert.ok(fs.existsSync(path.join(dir, 'meu')));
});

test('arquivo mexido no caminho: não instala nada', async () => {
  const { dir, store, gh } = setup(FILES);
  gh.state.tamper = 'lyric-wallpaper/js/main.js';
  await assert.rejects(store.install('dono/wall', 'lyric-wallpaper'), /chegou diferente/);
  assert.deepEqual(fs.readdirSync(dir), [], 'nem a pasta, nem a temporária');
});

test('pasta com o mesmo nome posta à mão: não sobrescreve', async () => {
  const { dir, store } = setup(FILES);
  fs.mkdirSync(path.join(dir, 'lyric-wallpaper'));
  fs.writeFileSync(path.join(dir, 'lyric-wallpaper', 'meu.txt'), 'meu');
  const lyric = (await store.list()).items.find((i) => i.dir === 'lyric-wallpaper');
  assert.equal(lyric.taken, true);
  await assert.rejects(store.install('dono/wall', 'lyric-wallpaper'), /Já existe uma pasta/);
  assert.ok(fs.existsSync(path.join(dir, 'lyric-wallpaper', 'meu.txt')));
});

test('cena não baixa; fonte que não existe avisa', async () => {
  const { store } = setup(FILES);
  await assert.rejects(store.install('dono/wall', 'cidade'), /não roda no app/);
  store.addSource('https://github.com/outro/nada');
  assert.throws(() => store.addSource('outro/nada'), /já está na lista/);
  const { errors } = await store.list();
  assert.deepEqual(errors, [{ source: 'outro/nada', error: 'Repositório não encontrado.' }]);
  store.removeSource('outro/nada');
  assert.deepEqual(store.sources().map((s) => s.label), ['dono/wall']);
});

test('nomes que o Windows não aceita: não instala', async () => {
  const { dir, store } = setup({ 'w/index.html': '<p>x</p>', 'w/a:b.js': 'x' });
  await assert.rejects(store.install('dono/wall', 'w'), /nomes que o Windows não aceita/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

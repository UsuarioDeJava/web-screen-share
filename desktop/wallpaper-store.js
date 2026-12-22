// Wallpapers para baixar (Configurações › Aparência): fontes do GitHub, como a loja do CasaOS
// Plus. Uma fonte é um repositório inteiro (ou uma pasta dele); o app lê a árvore dele numa
// chamada só e lista as pastas que são wallpaper: com project.json (Wallpaper Engine) ou com
// index.html (fora da raiz da fonte, que costuma ser uma página de demonstração). Pastas de
// teste e documentação ficam de fora, e só vale a mais de fora (os arquivos de um wallpaper
// não viram outros). O nome, o tipo e a prévia vêm do project.json.
//
// Baixar copia a pasta para a pasta de wallpapers do app, arquivo por arquivo pelo
// raw.githubusercontent.com (não conta no limite da API), conferindo cada um com o hash do
// git; vai para uma pasta oculta e só troca de lugar no fim (uma atualização não deixa o
// wallpaper pela metade). O app guarda de onde cada um veio (o hash da pasta no GitHub) para
// mostrar quando tem versão nova, e só remove os que ele mesmo baixou.
require('./shared/i18n'); // __ e __n (textos traduzidos)
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { Readable, Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const DEFAULT_SOURCES = ['UsuarioDeJava/WE-Wallpapers'];
const MAX_SOURCES = 20;
const MAX_ITEMS = 100; // por fonte
const MAX_FILES = 3000; // por wallpaper
const MAX_FILE = 300 * 1024 * 1024;
const MAX_TOTAL = 800 * 1024 * 1024;
const CACHE_MS = 10 * 60 * 1000;
const SKIP = new Set(['test', 'tests', 'testdata', 'fixtures', 'mock', 'mocks', 'node_modules', 'docs', 'doc', 'examples', 'example', 'dev']);
const PREVIEWS = ['preview.gif', 'preview.png', 'preview.jpg', 'preview.jpeg', 'preview.webp'];
const REPO = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const BRANCH = /^[A-Za-z0-9._/-]{1,200}$/;
// Nomes que o Windows não aceita (num caminho de arquivo baixado, a instalação para).
const BAD_NAME = /[<>:"|?*\\\u0000-\u001f]|^\.{1,2}$|[. ]$/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

const errorText = {
  get link() { return __('Link inválido. Use o endereço de um repositório do GitHub.'); },
  get notFound() { return __('Repositório não encontrado.'); },
  get rate() { return __('O GitHub limitou as consultas. Tente de novo em alguns minutos.'); },
  get net() { return __('Não foi possível falar com o GitHub. Confira a internet.'); },
};

// "owner/repo", "https://github.com/owner/repo", ".../tree/<ramo>/<pasta>", ".../blob/..."
// (vira a pasta do arquivo). -> { repo, branch, path }
function parseSource(raw) {
  let text = String(raw || '').trim();
  if (!text) throw new Error(errorText.link);
  if (/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(text)) text = `https://github.com/${text}`;
  if (/^(www\.)?github\.com\//i.test(text)) text = `https://${text}`;
  let url;
  try { url = new URL(text); } catch { throw new Error(errorText.link); }
  if (!/^https?:$/.test(url.protocol) || !/^(www\.)?github\.com$/i.test(url.hostname)) throw new Error(errorText.link);
  const parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  if (parts.length < 2) throw new Error(errorText.link);
  const repo = `${parts[0]}/${parts[1].replace(/\.git$/i, '')}`;
  if (!REPO.test(repo)) throw new Error(errorText.link);
  let branch = '';
  let dir = '';
  if ((parts[2] === 'tree' || parts[2] === 'blob') && parts[3]) {
    branch = parts[3];
    const rest = parts.slice(4);
    if (parts[2] === 'blob') rest.pop();
    dir = rest.join('/');
  }
  if (branch && (!BRANCH.test(branch) || branch.includes('..'))) throw new Error(errorText.link);
  if (dir.split('/').some((p) => p === '..' || p === '.')) throw new Error(errorText.link);
  return { repo, branch, path: dir };
}
const sourceKey = (s) => `${s.repo}${s.branch ? `@${s.branch}` : ''}${s.path ? `:${s.path}` : ''}`;
const sourceLabel = (s) => `${s.repo}${s.path ? `/${s.path}` : ''}`;
const rawUrl = (s, ref, p) => `https://raw.githubusercontent.com/${s.repo}/${encodeURIComponent(ref)}/${p.split('/').map(encodeURIComponent).join('/')}`;
const mediaUrl = (s, ref, p) => `https://media.githubusercontent.com/media/${s.repo}/${encodeURIComponent(ref)}/${p.split('/').map(encodeURIComponent).join('/')}`;

function skipped(rel) {
  return rel.split('/').some((part) => part.startsWith('.') || SKIP.has(part.toLowerCase()));
}
function hasAncestor(dir, set) {
  while (dir) {
    dir = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : '';
    if (set.has(dir)) return true;
  }
  return false;
}
// O nome da pasta no PC (o da pasta no GitHub, ou o do repositório para a raiz).
function folderName(src, dir) {
  const name = (dir ? dir.slice(dir.lastIndexOf('/') + 1) : src.repo.split('/')[1]).trim();
  return BAD_NAME.test(name) || RESERVED.test(name) || name.startsWith('.') || name.length > 120 ? null : name;
}

// Das entradas da árvore (git/trees?recursive=1), as pastas que são wallpaper.
function discover(src, tree) {
  const prefix = src.path ? `${src.path}/` : '';
  const files = new Map(); // pasta -> Set de nomes
  const treeSha = new Map([['', tree.sha]]);
  for (const e of tree.tree || []) {
    if (e.type === 'tree') { treeSha.set(e.path, e.sha); continue; }
    if (e.type !== 'blob' || (prefix && !e.path.startsWith(prefix))) continue;
    const cut = e.path.lastIndexOf('/');
    const dir = cut < 0 ? '' : e.path.slice(0, cut);
    if (skipped(prefix ? dir.slice(prefix.length) : dir)) continue;
    if (!files.has(dir)) files.set(dir, new Set());
    files.get(dir).add(e.path.slice(cut + 1));
  }
  const found = new Set();
  for (const [dir, names] of files) {
    if (names.has('project.json') || (names.has('index.html') && dir !== src.path)) found.add(dir);
  }
  const dirs = [...found].filter((d) => !hasAncestor(d, found)).sort((a, b) => a.localeCompare(b));
  return dirs.slice(0, MAX_ITEMS).map((dir) => {
    const names = files.get(dir);
    const preview = PREVIEWS.find((p) => names.has(p)) || null;
    return { dir, id: folderName(src, dir), sha: treeSha.get(dir) || null, hasProject: names.has('project.json'), preview };
  });
}

// rewrite: troca os endereços do GitHub (testes: um GitHub de mentira).
function createWallpaperStore({ dir, fetch: fetchFn = globalThis.fetch, state, userAgent = 'web-screen-share', rewrite = (url) => url }) {
  // state.get() -> { sources: [ {repo, branch, path} ], installs: { id: {repo, branch, path, dir, sha} } }
  const cache = new Map(); // chave da fonte -> { at, ref, tree, items }
  const busy = new Map(); // id -> promessa da instalação
  const read = () => {
    const s = state.get() || {};
    return { sources: Array.isArray(s.sources) ? s.sources : DEFAULT_SOURCES.map(parseSource), installs: s.installs && typeof s.installs === 'object' ? s.installs : {} };
  };
  const write = (next) => state.set(next);

  async function request(url, { json = false, api = false, signal } = {}) {
    let res;
    try {
      res = await fetchFn(rewrite(url), { headers: { 'User-Agent': userAgent, ...(api ? { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } : {}) }, signal: signal || AbortSignal.timeout(30000) });
    } catch { throw new Error(errorText.net); }
    if (res.status === 404) throw new Error(errorText.notFound);
    if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) throw new Error(errorText.rate);
    if (!res.ok) throw new Error(__('O GitHub respondeu {status}.', { status: res.status }));
    return json ? res.json() : res;
  }

  async function project(src, ref, dir) {
    try {
      const res = await request(rawUrl(src, ref, dir ? `${dir}/project.json` : 'project.json'));
      const text = (await res.text()).replace(/^﻿/, '');
      if (text.length > 1024 * 1024) return null;
      const p = JSON.parse(text);
      return p && typeof p === 'object' ? p : null;
    } catch { return null; }
  }

  async function load(src, force) {
    const key = sourceKey(src);
    const hit = cache.get(key);
    if (hit && !force && Date.now() - hit.at < CACHE_MS) return hit;
    const ref = src.branch || 'HEAD';
    const tree = await request(`https://api.github.com/repos/${src.repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, { json: true, api: true });
    const found = discover(src, tree);
    // O nome, o tipo e a prévia: do project.json (até 6 de uma vez).
    const items = [];
    let next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < found.length) {
        const f = found[next++];
        const p = f.hasProject ? await project(src, ref, f.dir) : null;
        const type = String((p && p.type) || 'web').toLowerCase();
        const pv = p && typeof p.preview === 'string' && p.preview.trim() && !p.preview.includes('..') ? p.preview.trim() : f.preview;
        items.push({ ...f, title: (p && typeof p.title === 'string' && p.title.trim().slice(0, 120)) || f.id || f.dir, type,
          supported: type === 'web' || type === 'video', preview: pv ? (/^https:\/\//.test(pv) ? pv : rewrite(rawUrl(src, ref, f.dir ? `${f.dir}/${pv}` : pv))) : null });
      }
    }));
    items.sort((a, b) => a.dir.localeCompare(b.dir));
    const entry = { at: Date.now(), ref, tree, items };
    cache.set(key, entry);
    return entry;
  }

  const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };

  // A lista de todas as fontes: { items: [...], errors: [{ source, error }] }.
  async function list(force = false) {
    const { sources, installs } = read();
    const out = [];
    const errors = [];
    await Promise.all(sources.map(async (src) => {
      try {
        const { items } = await load(src, force);
        for (const it of items) {
          const mine = it.id && installs[it.id] && sourceKey(installs[it.id]) === sourceKey(src) && installs[it.id].dir === it.dir;
          const there = it.id ? exists(path.join(dir, it.id)) : false;
          out.push({ source: sourceKey(src), sourceLabel: sourceLabel(src), dir: it.dir, id: it.id, title: it.title, type: it.type, supported: it.supported && Boolean(it.id),
            preview: it.preview, installed: Boolean(mine && there), update: Boolean(mine && there && it.sha && installs[it.id].sha !== it.sha),
            taken: Boolean(there && !mine), installing: busy.has(it.id) });
        }
      } catch (err) { errors.push({ source: sourceLabel(src), error: err.message }); }
    }));
    out.sort((a, b) => (a.source === b.source ? a.dir.localeCompare(b.dir) : sources.findIndex((s) => sourceKey(s) === a.source) - sources.findIndex((s) => sourceKey(s) === b.source)));
    return { items: out, errors };
  }

  function sources() { return read().sources.map((s) => ({ key: sourceKey(s), label: sourceLabel(s), isDefault: DEFAULT_SOURCES.includes(sourceKey(s)) })); }
  function addSource(link) {
    const src = parseSource(link);
    const now = read();
    if (now.sources.some((s) => sourceKey(s) === sourceKey(src))) throw new Error(__('Essa fonte já está na lista.'));
    if (now.sources.length >= MAX_SOURCES) throw new Error(__('No máximo {MAX_SOURCES} fontes.', { MAX_SOURCES }));
    write({ ...now, sources: [...now.sources, src] });
    return sources();
  }
  function removeSource(key) {
    const now = read();
    write({ ...now, sources: now.sources.filter((s) => sourceKey(s) !== key) });
    cache.delete(key);
    return sources();
  }

  // Um arquivo baixado, conferido com o hash do git (ou, guardado no Git LFS, com o tamanho).
  async function download(src, ref, entry, file, budget) {
    const res = await request(rawUrl(src, ref, entry.path), { signal: AbortSignal.timeout(10 * 60000) });
    const tmp = `${file}.part`;
    const hash = crypto.createHash('sha1');
    hash.update(`blob ${entry.size}\0`);
    let bytes = 0;
    const head = [];
    const counter = new Transform({
      transform(chunk, _enc, done) {
        bytes += chunk.length;
        budget.used += chunk.length;
        if (bytes > MAX_FILE || budget.used > MAX_TOTAL) { done(new Error(__('O wallpaper é grande demais para baixar.'))); return; }
        if (head.length < 1 && bytes <= 200) head.push(Buffer.from(chunk));
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(tmp));
    if (hash.digest('hex') !== entry.sha) throw new Error(__('Um arquivo chegou diferente do GitHub. Tente de novo.'));
    // Git LFS: no git fica só um ponteiro; o arquivo de verdade vem do media.githubusercontent.
    const start = head.length ? head[0].toString('utf8', 0, Math.min(head[0].length, 200)) : '';
    if (start.startsWith('version https://git-lfs.github.com/spec/v1')) {
      const size = Number((/size (\d+)/.exec(fs.readFileSync(tmp, 'utf8')) || [])[1]);
      const media = await request(mediaUrl(src, ref, entry.path), { signal: AbortSignal.timeout(10 * 60000) });
      let got = 0;
      const lfs = new Transform({
        transform(chunk, _enc, done) {
          got += chunk.length;
          budget.used += chunk.length;
          if (got > MAX_FILE || budget.used > MAX_TOTAL) { done(new Error(__('O wallpaper é grande demais para baixar.'))); return; }
          done(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(media.body), lfs, fs.createWriteStream(tmp));
      if (Number.isFinite(size) && got !== size) throw new Error(__('Um arquivo chegou diferente do GitHub. Tente de novo.'));
    }
    fs.renameSync(tmp, file);
  }

  async function install(sourceKeyValue, itemDir) {
    const src = read().sources.find((s) => sourceKey(s) === sourceKeyValue);
    if (!src) throw new Error(__('Essa fonte não está mais na lista.'));
    const entry = await load(src, false);
    let item = entry.items.find((i) => i.dir === itemDir);
    let tree = entry;
    if (!item) { tree = await load(src, true); item = tree.items.find((i) => i.dir === itemDir); }
    if (!item || !item.id) throw new Error(__('Esse wallpaper não está mais na fonte.'));
    if (!item.supported) throw new Error(__('Esse tipo de wallpaper não roda no app.'));
    if (busy.has(item.id)) return busy.get(item.id);
    const { installs } = read();
    const target = path.join(dir, item.id);
    const mine = installs[item.id] && sourceKey(installs[item.id]) === sourceKey(src) && installs[item.id].dir === item.dir;
    if (exists(target) && !mine) throw new Error(__('Já existe uma pasta com esse nome na pasta de wallpapers.'));
    const job = (async () => {
      const prefix = item.dir ? `${item.dir}/` : '';
      const blobs = (tree.tree.tree || []).filter((e) => e.type === 'blob' && e.path.startsWith(prefix)
        && !e.path.slice(prefix.length).split('/').some((p) => p.startsWith('.git')));
      if (!blobs.length) throw new Error(__('Esse wallpaper está vazio.'));
      if (blobs.length > MAX_FILES) throw new Error(__('O wallpaper tem arquivos demais para baixar.'));
      if (blobs.reduce((n, b) => n + (b.size || 0), 0) > MAX_TOTAL) throw new Error(__('O wallpaper é grande demais para baixar.'));
      for (const b of blobs) {
        const parts = b.path.slice(prefix.length).split('/');
        if (parts.some((p) => !p || BAD_NAME.test(p) || RESERVED.test(p))) throw new Error(__('O wallpaper tem arquivos com nomes que o Windows não aceita.'));
      }
      fs.mkdirSync(dir, { recursive: true });
      const temp = fs.mkdtempSync(path.join(dir, `.baixando-${item.id.replace(/[^\w-]/g, '_').slice(0, 40)}-`));
      try {
        const budget = { used: 0 };
        let next = 0;
        await Promise.all(Array.from({ length: 6 }, async () => {
          while (next < blobs.length) {
            const b = blobs[next++];
            const file = path.join(temp, ...b.path.slice(prefix.length).split('/'));
            if (path.relative(temp, file).startsWith('..')) throw new Error(__('O wallpaper tem arquivos com nomes que o Windows não aceita.'));
            fs.mkdirSync(path.dirname(file), { recursive: true });
            await download(src, tree.ref, b, file, budget);
          }
        }));
        // Troca de lugar no fim: a versão de antes sai só com a nova inteira.
        let old = null;
        if (exists(target)) { old = `${temp}-antigo`; fs.renameSync(target, old); }
        fs.renameSync(temp, target);
        if (old) fs.rmSync(old, { recursive: true, force: true });
      } catch (err) {
        fs.rmSync(temp, { recursive: true, force: true });
        throw err;
      }
      const now = read();
      write({ ...now, installs: { ...now.installs, [item.id]: { ...src, dir: item.dir, sha: item.sha, at: Date.now() } } });
      return { ok: true, id: item.id };
    })().finally(() => busy.delete(item.id));
    busy.set(item.id, job);
    return job;
  }

  // Só os que o app baixou (uma pasta posta à mão fica).
  function remove(id) {
    const now = read();
    if (typeof id !== 'string' || !now.installs[id] || !folderName({ repo: 'x/x' }, id)) throw new Error(__('Esse wallpaper não foi baixado pelo app.'));
    if (busy.has(id)) throw new Error(__('Espere o download terminar.'));
    const target = path.join(dir, id);
    if (path.dirname(target) !== path.resolve(dir)) throw new Error(__('Esse wallpaper não foi baixado pelo app.'));
    fs.rmSync(target, { recursive: true, force: true });
    const installs = { ...now.installs };
    delete installs[id];
    write({ ...now, installs });
    return { ok: true };
  }

  async function action(value) {
    const v = value && typeof value === 'object' ? value : {};
    if (v.type === 'list') return { ...(await list(v.force === true)), sources: sources() };
    if (v.type === 'sources') return { sources: sources() };
    if (v.type === 'add-source') return { sources: addSource(v.link) };
    if (v.type === 'remove-source' && typeof v.key === 'string') return { sources: removeSource(v.key) };
    if (v.type === 'install' && typeof v.source === 'string' && typeof v.dir === 'string') return install(v.source, v.dir);
    if (v.type === 'remove') return remove(v.id);
    throw new Error(__('Ação inválida.'));
  }

  return { list, sources, addSource, removeSource, install, remove, action };
}

module.exports = { createWallpaperStore, parseSource, discover, DEFAULT_SOURCES };

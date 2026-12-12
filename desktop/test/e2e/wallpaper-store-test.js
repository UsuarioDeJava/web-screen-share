// Baixar wallpapers (Configurações › Aparência), no app: um GitHub de mentira (WSS_FAKE_GITHUB)
// serve a fonte padrão (UsuarioDeJava/WE-Wallpapers) a partir de uma pasta: a do clone do
// repositório em REPO_DIR (padrão /home/user/usuariodejava/we-wallpapers) ou, sem ele, uns
// wallpapers gerados aqui. Confere: a lista com as prévias (sem a pasta dev/), baixar já pondo
// para rodar, os arquivos conferidos na pasta do app, link inválido e fonte que não existe,
// remover (volta para nenhum). Precisa do servidor (sh obs-env.sh). SHOTS=pasta tira capturas.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { _electron: electron } = require('./playwright.cjs');
const { appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '../..');
const BASE = `http://localhost:${process.env.WSS_PORT || '3002'}`;
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, timeout = 10000) => { const end = Date.now() + timeout; for (;;) { const v = await fn().catch(() => null); if (v || Date.now() > end) return v; await sleep(150); } };

// A pasta da fonte: o clone de verdade, ou wallpapers gerados.
function repoDir() {
  const real = process.env.REPO_DIR || '/home/user/usuariodejava/we-wallpapers';
  if (fs.existsSync(path.join(real, 'lyric-wallpaper', 'project.json'))) return { dir: real, real: true };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-fake-repo-'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const put = (p, c) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), c); };
  for (const [id, title] of [['lyric-wallpaper', 'Lyric Stage'], ['plexus-wallpaper', 'Neural Plexus'], ['star-wallpaper', 'Starry Orbit']]) {
    put(`${id}/project.json`, JSON.stringify({ title, type: 'web', file: 'index.html', preview: 'preview.png' }));
    put(`${id}/index.html`, `<!doctype html><html><head><meta charset="utf-8"></head><body style="background:#123"><script src="js/main.js"></script></body></html>`);
    put(`${id}/js/main.js`, `window.${id.split('-')[0]} = 1;`);
    put(`${id}/preview.png`, png);
  }
  put('dev/lyric-wallpaper/tests.html', '<p>teste</p>');
  put('README.md', '# wallpapers');
  return { dir, real: false };
}

function walk(dir, rel = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (e.name === '.git') continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push({ path: p, type: 'tree' }, ...walk(dir, p));
    else out.push({ path: p, type: 'blob' });
  }
  return out;
}
function treeOf(dir) {
  const entries = walk(dir);
  for (const e of entries) {
    if (e.type === 'blob') {
      const buf = fs.readFileSync(path.join(dir, e.path));
      e.size = buf.length;
      e.sha = crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
    }
  }
  for (const e of entries) {
    if (e.type === 'tree') e.sha = crypto.createHash('sha1').update(entries.filter((x) => x.type === 'blob' && x.path.startsWith(`${e.path}/`)).map((x) => x.path + x.sha).join('|')).digest('hex');
  }
  return { sha: 'raiz', tree: entries, truncated: false };
}

(async () => {
  const errors = [];
  const repo = repoDir();
  let apiCalls = 0;
  const TYPES = { '.png': 'image/png', '.gif': 'image/gif', '.jpg': 'image/jpeg', '.json': 'application/json', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
  const fake = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    let m = /^\/api\/repos\/([^/]+)\/([^/]+)\/git\/trees\/([^/]+)$/.exec(url.pathname);
    if (m) {
      apiCalls += 1;
      if (`${m[1]}/${m[2]}`.toLowerCase() !== 'usuariodejava/we-wallpapers') { res.writeHead(404); res.end('{"message":"Not Found"}'); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(treeOf(repo.dir)));
      return;
    }
    m = /^\/raw\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(url.pathname);
    if (m && `${m[1]}/${m[2]}`.toLowerCase() === 'usuariodejava/we-wallpapers') {
      const file = path.join(repo.dir, ...decodeURIComponent(m[4]).split('/'));
      if (!file.startsWith(repo.dir + path.sep) || !fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
      return;
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const FAKE = `http://127.0.0.1:${fake.address().port}`;
  console.log(`fonte: ${repo.real ? `o clone em ${repo.dir}` : 'wallpapers gerados'}`);

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-store-e2e-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE, WSS_FAKE_GITHUB: FAKE } });
  try {
    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(e.message));
    await win.setViewportSize({ width: 1500, height: 880 }).catch(() => {});
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', `Ana${Date.now() % 1000}`); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 3000 }).catch(() => {});

    const settings = await appSettings(app, win, 'appearance');
    settings.on('pageerror', (e) => errors.push(`settings: ${e.message}`));
    await settings.waitForSelector('#wallpaper-store-card:not([hidden]) .wallpaper-store-item', { timeout: 15000 });
    const tiles = () => settings.$$eval('.wallpaper-store-item', (els) => els.map((e) => ({ name: e.querySelector('.wallpaper-name').textContent,
      why: e.querySelector('.wallpaper-why')?.textContent || '', buttons: [...e.querySelectorAll('.wallpaper-store-actions .btn')].map((b) => b.textContent),
      remove: Boolean(e.querySelector('.wallpaper-store-actions .wallpaper-store-remove')), current: e.classList.contains('is-current') })));
    let list = await tiles();
    check(list.map((t) => t.name).join(',') === 'Lyric Stage,Neural Plexus,Starry Orbit', `a lista da fonte, sem a pasta dev/ (${list.map((t) => t.name).join(', ')})`);
    check(list.every((t) => t.buttons.join() === 'Baixar' && !t.why), 'cada um com Baixar, sem a fonte escrita (só tem uma)');
    await settings.locator('#wallpaper-store-card').scrollIntoViewIfNeeded();
    check(await until(() => settings.evaluate(() => [...document.querySelectorAll('.wallpaper-store-item img')].every((i) => i.complete && i.naturalWidth > 0)), 20000), 'as prévias carregam');
    const sources = await settings.$$eval('#wallpaper-sources li span', (els) => els.map((e) => e.textContent));
    check(sources.join() === 'UsuarioDeJava/WE-Wallpapers', `a fonte padrão (${sources.join()})`);
    check(await settings.$$eval('#wallpaper-store-card [title]', (els) => els.length) === 0, 'sem balão nativo');
    if (SHOTS) await settings.locator('#wallpaper-store-card').screenshot({ path: path.join(SHOTS, 'store-card.png') });

    // Baixar: vai pra pasta do app e já roda.
    await settings.locator('.wallpaper-store-item', { hasText: 'Lyric Stage' }).locator('.btn', { hasText: 'Baixar' }).click();
    const done = await until(async () => { const t = (await tiles()).find((x) => x.name === 'Lyric Stage'); return t && t.current && t.buttons.join() === 'Em uso' && t.remove ? t : null; }, 60000);
    check(Boolean(done), `baixou e está em uso (${JSON.stringify((await tiles()).find((x) => x.name === 'Lyric Stage'))})`);
    const folder = path.join(userData, 'wallpapers', 'lyric-wallpaper');
    const want = walk(path.join(repo.dir, 'lyric-wallpaper')).filter((e) => e.type === 'blob').map((e) => e.path).sort();
    const got = fs.existsSync(folder) ? walk(folder).filter((e) => e.type === 'blob').map((e) => e.path).sort() : [];
    check(got.length === want.length && got.every((p, i) => p === want[i]), `os ${want.length} arquivos na pasta do app`);
    check(fs.readdirSync(path.join(userData, 'wallpapers')).every((n) => !n.startsWith('.')), 'sem pasta temporária sobrando');
    check(await settings.evaluate(() => document.querySelector('.wallpaper-option[aria-checked="true"] .wallpaper-name')?.textContent) === 'Lyric Stage', 'marcado na lista dos wallpapers');
    await win.waitForSelector('#wp-layer.wp-ready iframe', { timeout: 15000 });
    check(true, 'roda atrás da sala');
    if (repo.real) {
      const ns = await until(async () => {
        for (const f of win.frames()) { if (f === win.mainFrame()) continue; const v = await f.evaluate(() => typeof window.Lyric).catch(() => null); if (v === 'object') return v; }
        return null;
      }, 15000);
      check(ns === 'object', 'o Lyric Stage de verdade carrega no app');
    }
    if (SHOTS) { await sleep(1500); await win.screenshot({ path: path.join(SHOTS, 'store-room.png') }); }

    // Fontes: link inválido; uma que não existe.
    await settings.fill('#wallpaper-source-link', 'https://gitlab.com/a/b');
    await settings.click('#wallpaper-source-add');
    check(await until(() => settings.evaluate(() => document.getElementById('wallpaper-store-status').textContent === 'Link inválido. Use o endereço de um repositório do GitHub.')), 'link inválido avisa');
    await settings.fill('#wallpaper-source-link', 'github.com/outra/pessoa');
    await settings.click('#wallpaper-source-add');
    check(await until(() => settings.evaluate(() => /outra\/pessoa: Repositório não encontrado\./.test(document.getElementById('wallpaper-store-status').textContent))), 'fonte que não existe avisa');
    check(await settings.$$eval('#wallpaper-sources li', (els) => els.length) === 2, 'a fonte entra na lista');
    await settings.locator('#wallpaper-sources li', { hasText: 'outra/pessoa' }).locator('button').click();
    check(await until(() => settings.evaluate(() => document.querySelectorAll('#wallpaper-sources li').length === 1)), 'remover a fonte');
    check(apiCalls <= 3, `a lista vem da memória: ${apiCalls} chamadas da API`);

    // Remover o baixado: some da pasta e volta pra nenhum.
    await settings.locator('.wallpaper-store-item', { hasText: 'Lyric Stage' }).locator('.wallpaper-store-remove').click();
    check(await until(async () => { const t = (await tiles()).find((x) => x.name === 'Lyric Stage'); return t && t.buttons.join() === 'Baixar'; }), 'removido: Baixar de novo');
    check(!fs.existsSync(folder), 'a pasta saiu');
    check(await until(() => win.evaluate(() => !document.querySelector('#wp-layer iframe'))), 'na sala, nenhum');
    check(!errors.length, `sem erros (${errors.join(' | ')})`);
  } finally {
    await Promise.race([app.close(), sleep(5000)]);
    fake.close();
  }
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

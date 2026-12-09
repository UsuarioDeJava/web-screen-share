// Atualização pelo Velopack (Windows) e a passagem do instalador antigo para ele. O módulo
// velopack (nativo) é de mentira; as pastas são de verdade, numa pasta temporária.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { EventEmitter } = require('node:events');
const vp = require('../velopack');

function fakeVelopack({ latest = null, pending = null, current = '4.2.0' } = {}) {
  const calls = { latest, pending, current, applied: [], downloads: 0, sources: [], failDownload: false };
  class FileSource { constructor(p) { this.path = p; } }
  class HttpSource { constructor(url, options) { this.url = url; this.options = options; } }
  class UpdateManager {
    constructor(source) { calls.sources.push(source); }
    async checkForUpdatesAsync() {
      return calls.latest ? { TargetFullRelease: { Version: calls.latest, FileName: `WebScreenShare-${calls.latest}-full.nupkg` }, DeltasToTarget: [], IsDowngrade: false } : null;
    }
    async downloadUpdateAsync(info, progress) {
      calls.downloads += 1;
      progress(10); progress(10); progress(100);
      if (calls.failDownload) throw new Error('caiu');
    }
    getUpdatePendingRestart() { return calls.pending; }
    getCurrentVersion() { return calls.current; }
    waitExitThenApplyUpdate(asset, silent, restart, restartArgs) { calls.applied.push([asset.Version, silent, restart]); calls.restartArgs = restartArgs; }
  }
  const VelopackApp = { build: () => ({ setAutoApplyOnStartup(v) { calls.autoApply = v; return this; }, run() { calls.ran = true; } }) };
  return { module: { FileSource, HttpSource, UpdateManager, VelopackApp }, calls };
}

function tempRoot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-vp-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Uma instalação do Velopack: <raiz>\Update.exe, <raiz>\current\Web Screen Share.exe.
function velopackInstall(t) {
  const root = path.join(tempRoot(t), 'WebScreenShare');
  fs.mkdirSync(path.join(root, 'current'), { recursive: true });
  fs.mkdirSync(path.join(root, 'packages'));
  fs.writeFileSync(path.join(root, 'Update.exe'), '');
  fs.writeFileSync(path.join(root, 'current', 'Web Screen Share.exe'), 'x'.repeat(4096));
  return vp.velopackLayout(path.join(root, 'current', 'Web Screen Share.exe'));
}

function fakeApp(version = '4.2.0') {
  return Object.assign(new EventEmitter(), { quits: 0, getVersion: () => version, quit() { this.quits += 1; }, getPath: () => '' });
}

test('onde está instalado: Velopack (current + Update.exe), instalador antigo (desinstalador ao lado) ou nenhum', (t) => {
  const layout = velopackInstall(t);
  assert.ok(layout);
  assert.equal(path.basename(layout.current), 'current');
  assert.equal(layout.exe, path.join(layout.root, 'current', 'Web Screen Share.exe'));
  assert.equal(vp.nsisLayout(layout.exe), null);
  const old = tempRoot(t);
  fs.writeFileSync(path.join(old, 'Web Screen Share.exe'), '');
  assert.equal(vp.nsisLayout(path.join(old, 'Web Screen Share.exe')), null);
  fs.writeFileSync(path.join(old, 'Uninstall Web Screen Share.exe'), '');
  assert.equal(vp.nsisLayout(path.join(old, 'Web Screen Share.exe')).dir, old);
  assert.equal(vp.velopackLayout(path.join(old, 'Web Screen Share.exe')), null);
  assert.equal(vp.velopackLayout(path.join(tempRoot(t), 'current', 'Web Screen Share.exe')), null, 'current sem Update.exe: não é do Velopack');
});

test('ganchos do Velopack: só no Windows; com --veloapp-* o processo sai', () => {
  const fake = fakeVelopack();
  assert.equal(vp.runVelopackHooks({ platform: 'linux', argv: ['x', '--veloapp-install', '4.2.0'], load: () => fake.module }), false);
  assert.equal(fake.calls.ran, undefined);
  assert.equal(vp.runVelopackHooks({ platform: 'win32', argv: ['x'], env: {}, load: () => fake.module, layout: () => null }), false, 'fora do Velopack nem carrega');
  assert.equal(fake.calls.ran, undefined);
  assert.equal(vp.runVelopackHooks({ platform: 'win32', argv: ['x'], env: {}, load: () => fake.module, layout: () => ({}) }), false);
  assert.equal(fake.calls.ran, true);
  assert.equal(fake.calls.autoApply, false, 'quem aplica a versão baixada ao abrir é o app (com a janela da instalação)');
  assert.equal(vp.runVelopackHooks({ platform: 'win32', argv: ['x', '--veloapp-updated', '4.2.1'], env: {}, load: () => fake.module, layout: () => null }), true);
  assert.equal(vp.runVelopackHooks({ platform: 'win32', argv: ['x', '--veloapp-install', '4.2.0'], env: {}, load: () => { throw new Error('sem módulo'); } }), true, 'sem o módulo, o gancho sai mesmo assim');
});

test('Velopack: acha, baixa em segundo plano e Reiniciar aplica e abre de novo', async (t) => {
  const layout = velopackInstall(t);
  const fake = fakeVelopack({ latest: '4.2.1' });
  const app = fakeApp();
  const shown = [];
  const u = vp.createVelopackUpdater({ app, layout, load: () => fake.module, show: (args) => shown.push(args) });
  const events = [];
  for (const name of ['update-available', 'download-progress', 'update-downloaded', 'error']) u.on(name, (v) => events.push([name, v]));
  assert.deepEqual(await u.checkForUpdates(), { updateInfo: { version: '4.2.1' } });
  assert.equal(fake.calls.sources[0].url, vp.FEED, 'as releases do GitHub, pelo link da mais nova (sem a API)');
  assert.equal(fake.calls.sources[0].options.TimeoutMilliseconds, 30000, 'procurar não fica preso');
  await u.downloadUpdate();
  assert.equal(fake.calls.sources[1].options, undefined, 'baixar não tem tempo limite');
  assert.deepEqual(events, [
    ['update-available', { version: '4.2.1' }],
    ['download-progress', { percent: 8 }],
    ['download-progress', { percent: 80 }],
    ['download-progress', { percent: 100 }],
    ['update-downloaded', { version: '4.2.1' }],
  ]);
  u.quitAndInstall();
  assert.deepEqual(fake.calls.applied, [['4.2.1', true, true]], 'calado (a janela é a nossa) e abre de novo');
  assert.equal(app.quits, 1);
  assert.equal(shown[0][0], '--update');
  assert.deepEqual(shown[0].slice(1, 3), ['4.2.1', layout.root]);
  assert.equal(shown[0].length, 4, 'o Velopack abre o app sozinho');
  app.emit('will-quit');
  assert.equal(fake.calls.applied.length, 1, 'não aplica duas vezes');
});

test('Velopack: fechar o app com a versão baixada aplica sem abrir (e deixa a marca)', async (t) => {
  const layout = velopackInstall(t);
  const fake = fakeVelopack({ latest: '4.2.1' });
  const app = fakeApp();
  const u = vp.createVelopackUpdater({ app, layout, load: () => fake.module, show: () => {} });
  app.emit('will-quit');
  assert.deepEqual(fake.calls.applied, [], 'nada baixado: nada a aplicar');
  await u.checkForUpdates();
  await u.downloadUpdate();
  app.emit('will-quit');
  assert.deepEqual(fake.calls.applied, [['4.2.1', true, false]]);
  const marker = JSON.parse(fs.readFileSync(path.join(layout.root, vp.MARKER), 'utf8'));
  assert.equal(marker.version, '4.2.1');
});

test('Velopack: sem versão nova devolve null; download que falha avisa pelo evento', async (t) => {
  const layout = velopackInstall(t);
  const fake = fakeVelopack();
  const u = vp.createVelopackUpdater({ app: fakeApp(), layout, load: () => fake.module, show: () => {} });
  assert.equal(await u.checkForUpdates(), null);
  await assert.rejects(u.downloadUpdate());
  fake.calls.latest = '4.3.0';
  fake.calls.failDownload = true;
  await u.checkForUpdates();
  const errors = [];
  u.on('error', (e) => errors.push(e.message));
  await assert.rejects(u.downloadUpdate());
  assert.deepEqual(errors, ['caiu']);
  u.setFeedURL({ url: 'C:\\feed' });
  await u.checkForUpdates();
  assert.equal(fake.calls.sources.at(-1).path, 'C:\\feed', 'testes: pasta local no lugar das releases');
});

test('ao abrir: versão baixada e não aplicada é aplicada antes de tudo', (t) => {
  const layout = velopackInstall(t);
  const fake = fakeVelopack({ pending: { Version: '4.2.1' } });
  const shown = [];
  assert.equal(vp.applyAtStartup({ version: '4.2.0', layout, load: () => fake.module, show: (a) => shown.push(a) }), true);
  assert.deepEqual(fake.calls.applied, [['4.2.1', true, true]]);
  assert.equal(shown[0][0], '--update');
  const none = fakeVelopack({ pending: null });
  assert.equal(vp.applyAtStartup({ version: '4.2.0', layout, load: () => none.module, show: () => {} }), false);
  const old = fakeVelopack({ pending: { Version: '4.2.0' } });
  assert.equal(vp.applyAtStartup({ version: '4.2.0', layout, load: () => old.module, show: () => {} }), false, 'a mesma versão não conta');
  assert.equal(vp.applyAtStartup({ version: '4.2.0', layout: null }), false, 'fora do Velopack: nada');
});

test('ao abrir pelo Windows com "começar na bandeja": aplica sem a janela da instalação e abre escondido', (t) => {
  const layout = velopackInstall(t);
  const fake = fakeVelopack({ pending: { Version: '4.2.1' } });
  assert.equal(vp.applyAtStartup({ version: '4.2.0', layout, load: () => fake.module, show: () => assert.fail('janela da instalação'), hidden: true }), true);
  assert.deepEqual(fake.calls.applied, [['4.2.1', true, true]]);
  assert.deepEqual(fake.calls.restartArgs, ['--hidden']);
  const shown = fakeVelopack({ pending: { Version: '4.2.1' } });
  vp.applyAtStartup({ version: '4.2.0', layout, load: () => shown.module, show: () => {}, hidden: false });
  assert.deepEqual(shown.calls.restartArgs, [], 'aberto por alguém: abre normal');
});

test('ao abrir: fechou e abriu enquanto o Velopack troca a versão, espera e abre a nova (uma vez só)', (t) => {
  const layout = velopackInstall(t);
  const fake = fakeVelopack();
  const marker = path.join(layout.root, vp.MARKER);
  fs.writeFileSync(marker, JSON.stringify({ version: '4.2.1', at: 1000 }));
  const shown = [];
  assert.equal(vp.applyAtStartup({ version: '4.2.0', layout, load: () => fake.module, show: (a) => shown.push(a), now: () => 1000 + 30000 }), true);
  assert.deepEqual(shown[0].slice(0, 3), ['--update', '4.2.1', layout.root]);
  assert.equal(shown[0][4], layout.exe, 'abre o app quando o Update.exe terminar');
  assert.equal(fs.existsSync(marker), false, 'a marca sai: se a troca falhou, a próxima abertura não espera de novo');
  fs.writeFileSync(marker, JSON.stringify({ version: '4.2.1', at: 1000 }));
  assert.equal(vp.applyAtStartup({ version: '4.2.0', layout, load: () => fake.module, show: () => assert.fail('marca velha'), now: () => 1000 + 10 * 60000 }), false);
  fs.writeFileSync(marker, JSON.stringify({ version: '4.2.1', at: 1000 }));
  const applied = fakeVelopack({ current: '4.2.1' });
  assert.equal(vp.applyAtStartup({ version: '4.2.0', layout, load: () => applied.module, show: () => assert.fail('já é a nova'), now: () => 2000 }), false, 'vale a versão que o Velopack instalou');
  assert.equal(fs.existsSync(marker), false);
});

// --- Passagem do instalador antigo ---

function fakeNet(files) {
  const requests = [];
  return {
    requests,
    async fetch(url) {
      requests.push(url);
      const name = url.split('/').pop();
      if (!(name in files)) return { ok: false, status: 404 };
      const body = files[name];
      if (typeof body === 'object' && !Buffer.isBuffer(body)) return { ok: true, status: 200, json: async () => body };
      const bytes = Buffer.from(body);
      let sent = false;
      return {
        ok: true, status: 200,
        headers: { get: (h) => (h.toLowerCase() === 'content-length' ? String(bytes.length) : null) },
        body: { getReader: () => ({ read: async () => {
          if (sent) return { done: true };
          sent = true;
          return { done: false, value: new Uint8Array(bytes) };
        } }) },
      };
    },
  };
}

function nsisInstall(t) {
  const dir = tempRoot(t);
  fs.writeFileSync(path.join(dir, 'Web Screen Share.exe'), 'x'.repeat(2048));
  fs.writeFileSync(path.join(dir, 'Uninstall Web Screen Share.exe'), '');
  return vp.nsisLayout(path.join(dir, 'Web Screen Share.exe'));
}

const feedJson = (...versions) => ({ Assets: versions.map((v) => ({ PackageId: 'WebScreenShare', Version: v, Type: 'Full', FileName: `WebScreenShare-${v}-full.nupkg` })) });

test('passagem: versão nova de verdade vira o aviso normal; Reiniciar passa para o Velopack e abre', async (t) => {
  const layout = nsisInstall(t);
  const userData = tempRoot(t);
  const net = fakeNet({ 'releases.win.json': feedJson('4.2.0', '4.2.1'), 'Web-Screen-Share-Setup-4.2.1.exe': 'SETUP' });
  const app = fakeApp('4.2.0');
  const started = [];
  const u = vp.createBridgeUpdater({ app, net, layout, userData, start: (o) => started.push(o) });
  const events = [];
  for (const name of ['update-available', 'download-progress', 'update-downloaded']) u.on(name, (v) => events.push([name, v]));
  assert.deepEqual(await u.checkForUpdates(), { updateInfo: { version: '4.2.1' } });
  assert.equal(net.requests[0], `${vp.FEED}/releases.win.json`);
  await u.downloadUpdate();
  const file = path.join(userData, 'velopack', 'Web-Screen-Share-Setup-4.2.1.exe');
  assert.equal(fs.readFileSync(file, 'utf8'), 'SETUP');
  assert.deepEqual(events.map((e) => e[0]), ['update-available', 'download-progress', 'update-downloaded']);
  u.quitAndInstall();
  assert.equal(started.length, 1);
  assert.equal(started[0].restart, true);
  assert.equal(started[0].setup, file);
  assert.equal(started[0].version, '4.2.1');
  assert.equal(app.quits, 1);
  app.emit('will-quit');
  assert.equal(started.length, 1, 'não roda duas vezes');
});

test('passagem: mesma versão (chegou pelo caminho antigo) baixa quieto e passa ao fechar, sem abrir', async (t) => {
  const layout = nsisInstall(t);
  const userData = tempRoot(t);
  const net = fakeNet({ 'releases.win.json': feedJson('4.2.0'), 'Web-Screen-Share-Setup-4.2.0.exe': 'SETUP' });
  const app = fakeApp('4.2.0');
  const started = [];
  const events = [];
  const u = vp.createBridgeUpdater({ app, net, layout, userData, getAuto: () => true, start: (o) => started.push(o) });
  u.on('update-available', () => events.push('available'));
  u.on('download-progress', () => events.push('progress'));
  assert.deepEqual(await u.checkForUpdates(), { updateInfo: { version: '4.2.0' } });
  for (let i = 0; i < 20 && !fs.existsSync(path.join(userData, 'velopack', 'Web-Screen-Share-Setup-4.2.0.exe')); i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(events, [], 'nenhum aviso na sala');
  app.emit('will-quit');
  assert.equal(started.length, 1);
  assert.equal(started[0].restart, false);
});

test('passagem: com as automáticas desligadas, a mesma versão não baixa nada', async (t) => {
  const net = fakeNet({ 'releases.win.json': feedJson('4.2.0'), 'Web-Screen-Share-Setup-4.2.0.exe': 'SETUP' });
  const app = fakeApp('4.2.0');
  const started = [];
  const u = vp.createBridgeUpdater({ app, net, layout: nsisInstall(t), userData: tempRoot(t), getAuto: () => false, start: (o) => started.push(o) });
  await u.checkForUpdates();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(net.requests.length, 1);
  app.emit('will-quit');
  assert.deepEqual(started, []);
});

test('passagem: o script conta as tentativas e desiste depois de algumas (fica no caminho antigo)', (t) => {
  const userData = tempRoot(t);
  const layout = nsisInstall(t);
  const runs = [];
  const shown = [];
  const launch = (options) => { runs.push(options); return 4321; };
  for (let i = 0; i < vp.MIGRATE_TRIES; i++) {
    assert.equal(vp.migrationState(userData).gaveUp, false);
    vp.startMigration({ setup: 'C:\\s.exe', layout, userData, restart: i === 0, version: '4.2.1', launch, show: (a) => shown.push(a), temp: tempRoot(t), target: vp.velopackRoot('C:\\L') });
  }
  assert.equal(vp.migrationState(userData).gaveUp, true);
  const args = runs[0].args;
  assert.ok(args.includes('-File'));
  assert.equal(args[args.indexOf('-Restart') + 1], '1');
  assert.equal(args[args.indexOf('-OldDir') + 1], layout.dir);
  assert.equal(args[args.indexOf('-NewExe') + 1], path.join('C:\\L', 'WebScreenShare', 'current', 'Web Screen Share.exe'));
  assert.equal(runs[1].args[runs[1].args.indexOf('-Restart') + 1], '0');
  assert.ok(!Object.keys(runs[0].env).some((k) => k.toLowerCase() === 'psmodulepath'), 'sem o PSModulePath do PowerShell 7');
  assert.equal(shown.length, 1, 'a janela da instalação só quando alguém espera (Reiniciar)');
  assert.deepEqual(shown[0].slice(0, 3), ['4.2.1', 4321, path.join('C:\\L', 'WebScreenShare', 'current')]);
});

test('passagem: o PowerShell escondido é aberto por outro, curto, que devolve o PID', () => {
  const calls = [];
  const run = (cmd, args, options) => { calls.push({ cmd, args, options }); return { status: 0, stdout: 'aviso qualquer\r\n5150\r\n', stderr: '' }; };
  const pid = vp.launchPowerShell({ ps: 'C:\\ps.exe', args: ['-File', "C:\\Users\\O'Neil\\a b.ps1", '-Restart', '1'], env: {}, cwd: 'C:\\T', run });
  assert.equal(pid, 5150);
  const encoded = calls[0].args[calls[0].args.indexOf('-EncodedCommand') + 1];
  const command = Buffer.from(encoded, 'base64').toString('utf16le');
  assert.match(command, /Start-Process -FilePath 'C:\\ps\.exe' -WindowStyle Hidden -PassThru/);
  assert.ok(command.includes(`-ArgumentList '"-File" "C:\\Users\\O''Neil\\a b.ps1" "-Restart" "1"'`), command);
  assert.equal(calls[0].options.windowsHide, true);
  assert.throws(() => vp.launchPowerShell({ ps: 'p', args: [], env: {}, cwd: 'c', run: () => ({ status: 1, stdout: '', stderr: 'bloqueado' }) }), /bloqueado/);
});

test('passagem: o script do PowerShell é só ASCII (o Windows PowerShell 5 lê sem BOM como ANSI)', () => {
  assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(vp.MIGRATE_SCRIPT));
  for (const part of ['--silent', '/S --updated --keep-shortcuts _?=', 'Quick Launch', '$lnk.Save()', "Start-Process -FilePath $NewExe"]) assert.ok(vp.MIGRATE_SCRIPT.includes(part), part);
  const install = vp.MIGRATE_SCRIPT.indexOf('--silent');
  const uninstall = vp.MIGRATE_SCRIPT.indexOf('--keep-shortcuts');
  assert.ok(install < uninstall, 'só tira a instalação antiga depois que a nova deu certo');
});

// --- updates.js com o Velopack ---

test('updates.js com o Velopack: aviso, baixa e Reiniciar aplica pelo Velopack', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const layout = velopackInstall(t);
  const fake = fakeVelopack({ latest: '4.2.1' });
  const app = fakeApp('4.2.0');
  const electron = { app, net: {}, shell: { openExternal() {} }, Notification: { isSupported: () => false } };
  const load = Module._load;
  Module._load = function (request, ...rest) { return request === 'electron' ? electron : load.call(this, request, ...rest); };
  delete require.cache[require.resolve('../updates')];
  const { createUpdates } = require('../updates');
  Module._load = load;
  process.env.WSS_UPDATE_MODE = 'install';
  const sent = [];
  const updates = createUpdates({ getWindow: () => null, send: (s) => sent.push(s), getAuto: () => false,
    loadUpdater: () => vp.createVelopackUpdater({ app, layout, load: () => fake.module, show: () => {} }) });
  updates.listen();
  assert.deepEqual(await updates.check(), { result: 'available', version: '4.2.1', current: '4.2.0' });
  updates.act();
  for (let i = 0; i < 200 && sent.at(-1).state !== 'installing'; i++) await new Promise(setImmediate); // baixa e tenta preparar
  assert.equal(sent.at(-1).state, 'installing');
  t.mock.timers.tick(1500);
  assert.deepEqual(fake.calls.applied, [['4.2.1', true, true]]);
  assert.equal(app.quits, 1);
  delete process.env.WSS_UPDATE_MODE;
});

test('self-test: fora do Velopack pula; instalado, o módulo carrega e a versão bate', (t) => {
  const layout = velopackInstall(t);
  assert.equal(vp.selfTest({ version: '4.2.0', layout: null }), 'skip');
  const make = (v) => ({ FileSource: class {}, UpdateManager: class { getCurrentVersion() { return v; } } });
  assert.equal(vp.selfTest({ version: '4.2.0', layout, load: () => make('4.2.0') }), 'ok');
  assert.match(vp.selfTest({ version: '4.2.0', layout, load: () => make('4.1.0') }), /4\.1\.0/);
  assert.equal(vp.selfTest({ version: '4.2.0', layout, load: () => { throw new Error('sem módulo'); } }), 'sem módulo');
});

test('limpeza depois da passagem: tira o Setup baixado e deixa o log', (t) => {
  const userData = tempRoot(t);
  const dir = path.join(userData, 'velopack');
  fs.mkdirSync(dir);
  for (const name of ['Web-Screen-Share-Setup-4.2.0.exe', 'Web-Screen-Share-Setup-4.2.1.exe.part', 'migrate.log', 'migrate.json']) fs.writeFileSync(path.join(dir, name), '');
  vp.cleanMigration(userData);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['migrate.json', 'migrate.log']);
  vp.cleanMigration(tempRoot(t)); // sem a pasta: nada
});

test('passagem ao abrir: com o Setup já baixado (o app não fechou de verdade), passa antes de abrir', (t) => {
  const layout = nsisInstall(t);
  const userData = tempRoot(t);
  const started = [];
  const start = (o) => started.push(o);
  assert.equal(vp.migrateAtStartup({ userData, version: '4.2.0', layout, start }), false, 'nada baixado: abre');
  const dir = path.join(userData, 'velopack');
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'Web-Screen-Share-Setup-4.2.1.exe.part'), '');
  assert.equal(vp.migrateAtStartup({ userData, version: '4.2.0', layout, start }), false, 'baixando pela metade: abre');
  fs.writeFileSync(path.join(dir, 'Web-Screen-Share-Setup-4.2.1.exe'), 'S');
  fs.writeFileSync(path.join(dir, 'Web-Screen-Share-Setup-4.2.2.exe'), 'S');
  assert.equal(vp.migrateAtStartup({ userData, version: '4.2.0', layout, start }), true);
  assert.equal(started[0].version, '4.2.2', 'o mais novo');
  assert.equal(started[0].restart, true, 'com a janela da instalação, e abre o app novo');
  assert.equal(vp.migrateAtStartup({ userData, version: '4.3.0', layout, start }), false, 'Setup mais velho que o app: abre');
  assert.equal(vp.migrateAtStartup({ userData, version: '4.2.0', layout: null, start }), false, 'fora do instalador antigo: nada');
  fs.writeFileSync(path.join(dir, 'migrate.json'), JSON.stringify({ tries: vp.MIGRATE_TRIES }));
  assert.equal(vp.migrateAtStartup({ userData, version: '4.2.0', layout, start }), false, 'desistiu: fica no caminho antigo');
});

// --- Versão preparada (como no Chrome) ----------------------------------------------------

const zlib = require('node:zlib');

// Um zip como o .nupkg do Velopack (deflate ou guardado; zip64 opcional).
function makeZip(entries, { zip64 = false } = {}) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.from(e.data);
    const method = e.store ? 0 : 8;
    const comp = method === 8 ? zlib.deflateRawSync(data) : data;
    const crc = (vp.crc32(data) ^ (e.badCrc ? 1 : 0)) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
    locals.push(local, name, comp);
    let extra = Buffer.alloc(0);
    if (zip64) {
      extra = Buffer.alloc(28);
      extra.writeUInt16LE(1, 0); extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(data.length), 4); extra.writeBigUInt64LE(BigInt(comp.length), 12); extra.writeBigUInt64LE(BigInt(offset), 20);
    }
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(45, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(method, 10);
    c.writeUInt32LE(crc, 16);
    c.writeUInt32LE(zip64 ? 0xffffffff : comp.length, 20); c.writeUInt32LE(zip64 ? 0xffffffff : data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt16LE(extra.length, 30);
    c.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
    central.push(c, name, extra);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const tail = [];
  if (zip64) {
    const rec = Buffer.alloc(56);
    rec.writeUInt32LE(0x06064b50, 0); rec.writeBigUInt64LE(44n, 4); rec.writeUInt16LE(45, 12); rec.writeUInt16LE(45, 14);
    rec.writeBigUInt64LE(BigInt(entries.length), 24); rec.writeBigUInt64LE(BigInt(entries.length), 32);
    rec.writeBigUInt64LE(BigInt(cd.length), 40); rec.writeBigUInt64LE(BigInt(offset), 48);
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0); loc.writeBigUInt64LE(BigInt(offset + cd.length), 8); loc.writeUInt32LE(1, 16);
    tail.push(rec, loc);
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(zip64 ? 0xffff : entries.length, 8); eocd.writeUInt16LE(zip64 ? 0xffff : entries.length, 10);
  eocd.writeUInt32LE(zip64 ? 0xffffffff : cd.length, 12); eocd.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  return Buffer.concat([...locals, cd, ...tail, eocd]);
}

const nuspec = (v) => `<?xml version="1.0"?><package><metadata><id>WebScreenShare</id><version>${v}</version></metadata></package>`;
const BIG = Buffer.alloc(300000, 'asar ');
function packageEntries(version, { updater = 'UPDATE-EXE', stub = 'STUB-EXE', extra = [] } = {}) {
  return [
    { name: '[Content_Types].xml', data: '<Types/>' },
    { name: '_rels/.rels', data: '<Relationships/>' },
    { name: 'WebScreenShare.nuspec', data: nuspec(version) },
    { name: 'lib/app/', data: '', store: true },
    { name: 'lib/app/Web Screen Share.exe', data: `app ${version}` },
    { name: 'lib/app/resources/app.asar', data: BIG },
    { name: 'lib/app/locales/pt-BR.pak', data: 'pak', store: true },
    { name: 'lib/app/vazio.txt', data: '', store: true },
    { name: 'lib/app/Squirrel.exe', data: updater },
    { name: 'lib/app/Web Screen Share_ExecutionStub.exe', data: stub },
    ...extra,
  ];
}

// Instalação do Velopack com o Update.exe e o atalho da raiz iguais aos do pacote.
function stagedInstall(t, installed = '4.2.0') {
  const layout = velopackInstall(t);
  fs.writeFileSync(path.join(layout.root, 'Update.exe'), 'UPDATE-EXE');
  fs.writeFileSync(path.join(layout.root, 'Web Screen Share.exe'), 'STUB-EXE');
  fs.writeFileSync(path.join(layout.current, 'sq.version'), nuspec(installed));
  return layout;
}
function writePackage(layout, version, options, zipOptions) {
  const file = path.join(layout.packages, `WebScreenShare-${version}-full.nupkg`);
  fs.writeFileSync(file, makeZip(packageEntries(version, options), zipOptions));
  return file;
}
const tree = (dir) => {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r); else out.push(r);
    }
  };
  walk(dir, '');
  return out.sort();
};

test('versão preparada: o pacote extraído ao lado como o Velopack faz (lib/app, .nuspec como sq.version)', async (t) => {
  for (const zip64 of [false, true]) {
    const layout = stagedInstall(t);
    const file = writePackage(layout, '4.2.1', {}, { zip64 });
    const progress = [];
    const staged = await vp.stageUpdate({ layout, version: '4.2.1', packageFile: file, progress: (p) => progress.push(p) });
    assert.equal(staged.dir, path.join(layout.root, vp.STAGED, '4.2.1'));
    assert.deepEqual(tree(staged.dir), ['Web Screen Share.exe', 'locales/pt-BR.pak', 'resources/app.asar', 'sq.version', 'vazio.txt'],
      `só lib/app, sem o Update.exe nem o atalho da raiz (zip64: ${zip64})`);
    assert.equal(fs.readFileSync(path.join(staged.dir, 'sq.version'), 'utf8'), nuspec('4.2.1'));
    assert.deepEqual(fs.readFileSync(path.join(staged.dir, 'resources', 'app.asar')), BIG);
    assert.equal(fs.readFileSync(path.join(staged.dir, 'Web Screen Share.exe'), 'utf8'), 'app 4.2.1');
    assert.equal(progress.at(-1), 1);
    assert.equal(vp.installedVersion(layout), '4.2.0');
    assert.deepEqual(vp.readStaged(layout), { version: '4.2.1', dir: staged.dir });
    assert.equal(vp.readStaged(layout, '4.2.1'), null, 'já instalada: nada a trocar');
    assert.equal(fs.readdirSync(path.join(layout.root, vp.STAGED)).some((n) => n.endsWith('.part')), false);
  }
});

test('versão preparada: pacote estragado, outro Update.exe ou caminho estranho não preparam (fica o Velopack)', async (t) => {
  const layout = stagedInstall(t);
  const cases = [
    [{ extra: [{ name: 'lib/app/estragado.bin', data: 'abc', badCrc: true }] }, /diferente do pacote/],
    [{ updater: 'OUTRO-UPDATE' }, /outro Update\.exe/],
    [{ extra: [{ name: 'lib/app/../../fora.txt', data: 'x' }] }, /caminho estranho/],
  ];
  for (const [options, error] of cases) {
    const file = writePackage(layout, '4.2.1', options);
    await assert.rejects(vp.stageUpdate({ layout, version: '4.2.1', packageFile: file }), error);
    assert.equal(vp.readStaged(layout), null);
    const left = fs.existsSync(path.join(layout.root, vp.STAGED)) ? fs.readdirSync(path.join(layout.root, vp.STAGED)) : [];
    assert.deepEqual(left.filter((n) => n !== 'swap.log'), [], `nada pela metade (${error})`);
  }
  assert.equal(fs.existsSync(path.join(layout.root, 'fora.txt')), false);
  assert.equal(fs.existsSync(path.join(path.dirname(layout.root), 'fora.txt')), false);
});

test('versão preparada: o atalho da raiz de outra versão vai junto, em wss-root (a troca põe na raiz)', async (t) => {
  const layout = stagedInstall(t);
  const staged = await vp.stageUpdate({ layout, version: '4.2.1', packageFile: writePackage(layout, '4.2.1', { stub: 'STUB 4.2.1' }) });
  assert.deepEqual(tree(staged.dir), ['Web Screen Share.exe', 'locales/pt-BR.pak', 'resources/app.asar', 'sq.version', 'vazio.txt', `${vp.ROOT_DIR}/Web Screen Share.exe`]);
  assert.equal(fs.readFileSync(path.join(staged.dir, vp.ROOT_DIR, 'Web Screen Share.exe'), 'utf8'), 'STUB 4.2.1');
  assert.equal(fs.readFileSync(path.join(layout.root, 'Web Screen Share.exe'), 'utf8'), 'STUB-EXE', 'a raiz só muda na troca');
  // Sem o Update.exe no pacote, não dá para saber se é o mesmo programa: fica o Velopack.
  const entries = packageEntries('4.2.2', { stub: 'STUB 4.2.2' }).filter((e) => !e.name.endsWith('Squirrel.exe'));
  const file = path.join(layout.packages, 'WebScreenShare-4.2.2-full.nupkg');
  fs.writeFileSync(file, makeZip(entries));
  await assert.rejects(vp.stageUpdate({ layout, version: '4.2.2', packageFile: file }), /outro Web Screen Share\.exe/);
});

test('versão preparada: uma mais nova substitui a anterior; ao abrir, as sobras saem', async (t) => {
  const layout = stagedInstall(t);
  await vp.stageUpdate({ layout, version: '4.2.1', packageFile: writePackage(layout, '4.2.1') });
  await vp.stageUpdate({ layout, version: '4.2.2', packageFile: writePackage(layout, '4.2.2') });
  const base = path.join(layout.root, vp.STAGED);
  assert.deepEqual(fs.readdirSync(base).sort(), ['4.2.2', 'ready.json', 'swap.log']);
  // Trocou (a 4.2.2 virou a current) e sobrou a pasta antiga e uma extração pela metade.
  fs.renameSync(path.join(base, '4.2.2'), path.join(base, 'old-1'));
  fs.mkdirSync(path.join(base, '4.2.3.part'));
  fs.writeFileSync(path.join(layout.current, 'sq.version'), nuspec('4.2.2'));
  delete require.cache[require.resolve('../velopack')]; // outra abertura do app
  await require('../velopack').cleanStaged(layout, { installed: '4.2.2' });
  assert.deepEqual(fs.readdirSync(base), ['swap.log'], 'só o log fica');
});

test('Velopack com a versão preparada: Reiniciar e fechar só trocam as pastas (install-splash --swap)', async (t) => {
  const layout = stagedInstall(t);
  writePackage(layout, '4.2.1');
  const fake = fakeVelopack({ latest: '4.2.1' });
  const app = fakeApp();
  const shown = [];
  const u = vp.createVelopackUpdater({ app, layout, load: () => fake.module, show: (args) => { shown.push(args); return true; } });
  const percents = [];
  u.on('download-progress', (p) => percents.push(p.percent));
  await u.checkForUpdates();
  await u.downloadUpdate();
  assert.equal(vp.readStaged(layout).version, '4.2.1', 'pronta antes do aviso');
  assert.deepEqual([percents[0], percents.includes(80), percents.at(-1)], [8, true, 100]);
  u.quitAndInstall();
  assert.deepEqual(shown, [['--swap', process.pid, layout.root, '4.2.1', layout.exe]]);
  assert.deepEqual(fake.calls.applied, [], 'o Velopack não precisa extrair nada');
  assert.equal(app.quits, 1);
  app.emit('will-quit');
  assert.equal(shown.length, 1, 'uma troca só');

  // Fechar o app (sem Reiniciar): troca sem abrir.
  const app2 = fakeApp();
  const shown2 = [];
  const u2 = vp.createVelopackUpdater({ app: app2, layout, load: () => fake.module, show: (args) => { shown2.push(args); return true; } });
  await u2.checkForUpdates();
  await u2.downloadUpdate();
  app2.emit('will-quit');
  assert.deepEqual(shown2, [['--swap', process.pid, layout.root, '4.2.1']]);
  assert.deepEqual(fake.calls.applied, []);

  // A troca não abriu (sem o install-splash): o Velopack aplica do jeito dele.
  const app3 = fakeApp();
  const u3 = vp.createVelopackUpdater({ app: app3, layout, load: () => fake.module, show: () => false });
  await u3.checkForUpdates();
  await u3.downloadUpdate();
  app3.emit('will-quit');
  assert.deepEqual(fake.calls.applied, [['4.2.1', true, false]]);
});

test('Velopack sem como preparar (pacote diferente): o aviso vem igual e aplica pelo Velopack', async (t) => {
  const layout = stagedInstall(t);
  writePackage(layout, '4.2.1', { updater: 'OUTRO' });
  const fake = fakeVelopack({ latest: '4.2.1' });
  const app = fakeApp();
  const u = vp.createVelopackUpdater({ app, layout, load: () => fake.module, show: () => true });
  let downloaded = null;
  u.on('update-downloaded', (v) => { downloaded = v; });
  await u.checkForUpdates();
  await u.downloadUpdate();
  assert.deepEqual(downloaded, { version: '4.2.1' });
  assert.equal(vp.readStaged(layout), null);
  u.quitAndInstall();
  assert.deepEqual(fake.calls.applied, [['4.2.1', true, true]]);
  assert.match(fs.readFileSync(path.join(layout.root, vp.STAGED, 'swap.log'), 'utf8'), /não preparou a 4\.2\.1: outro Update\.exe/);
});

test('ao abrir com a versão preparada: troca antes de carregar o resto, só a primeira instância', async (t) => {
  const layout = stagedInstall(t);
  const started = [];
  const start = (o) => { started.push(o); return true; };
  const base = { platform: 'win32', packaged: true, argv: ['app'], layout, start };
  assert.equal(vp.swapAtStartup({ ...base, lock: () => assert.fail('sem versão preparada nem pede a trava') }), false);
  await vp.stageUpdate({ layout, version: '4.2.1', packageFile: writePackage(layout, '4.2.1') });
  assert.equal(vp.swapAtStartup({ ...base, lock: () => false }), false, 'o app já está aberto: troca quando ele fechar');
  assert.equal(vp.swapAtStartup({ ...base, packaged: false, lock: () => true }), false);
  assert.equal(vp.swapAtStartup({ ...base, argv: ['app', '--self-test'], lock: () => true }), false);
  assert.equal(vp.swapAtStartup({ ...base, platform: 'linux', lock: () => true }), false);
  assert.deepEqual(started, []);
  assert.equal(vp.swapAtStartup({ ...base, lock: () => true }), true);
  assert.equal(started.length, 1);
  assert.equal(started[0].exe, layout.exe, 'abre o app de novo depois de trocar');
  assert.equal(started[0].staged.version, '4.2.1');
  const args = [];
  assert.equal(vp.startSwap({ layout, staged: started[0].staged, show: (a) => { args.push(a); return true; } }), true);
  assert.deepEqual(args, [['--swap', process.pid, layout.root, '4.2.1']]);
  // Aberto pelo Windows com "começar na bandeja": troca e abre de novo escondido.
  assert.equal(started[0].hidden, false);
  assert.equal(vp.swapAtStartup({ ...base, argv: ['app', '--hidden'], lock: () => true }), true);
  assert.equal(started[1].hidden, true);
  args.length = 0;
  vp.startSwap({ layout, staged: started[1].staged, exe: started[1].exe, hidden: true, show: (a) => { args.push(a); return true; } });
  assert.deepEqual(args, [['--swap', process.pid, layout.root, '4.2.1', layout.exe, '--hidden']]);
});

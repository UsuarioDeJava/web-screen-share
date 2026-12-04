// Atualização do app instalado no Windows, pelo Velopack (desde a 4.2). O app fica em
// %LocalAppData%\WebScreenShare\current e a versão nova é baixada em segundo plano (só a
// diferença, quando dá); para aplicar, o Velopack troca a pasta current inteira com o app
// fechado, em segundos. Reiniciar aplica e abre de novo; fechar o app com a versão nova
// baixada aplica sem abrir, e na próxima vez ele já abre atualizado. A janela da
// instalação (native/install-splash.cs) aparece enquanto troca, quando alguém espera.
// Também a passagem das instalações antigas (instalador NSIS, até a 4.1) para o Velopack:
// a versão nova chega a elas pelo caminho antigo (electron-updater) e, nela, o app baixa o
// Setup do Velopack, instala calado, tira a instalação antiga e acerta os atalhos.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { EventEmitter } = require('events');

const RELEASES = 'https://github.com/UsuarioDeJava/web-screen-share/releases';
const FEED = `${RELEASES}/latest/download`;
const EXE = 'Web Screen Share.exe';
const PACK_ID = 'WebScreenShare';
const UNINSTALLER = 'Uninstall Web Screen Share.exe';
const setupName = (version) => `Web-Screen-Share-Setup-${version}.exe`;
const CHECK_TIMEOUT = 30000;
const MARKER = 'wss-apply.json'; // aplicando ao fechar: { version, at }
const MARKER_FRESH = 2 * 60 * 1000;
const MIGRATE_TRIES = 3;

// 1.10.0 > 1.9.3; o que vier depois de "-" não conta.
function isNewer(candidate, current) {
  const parts = (v) => String(v).split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const a = parts(candidate);
  const b = parts(current);
  for (let i = 0; i < 3; i += 1) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

// Instalado pelo Velopack: <raiz>\current\Web Screen Share.exe, com o Update.exe na raiz.
function velopackLayout(execPath = process.execPath, exists = fs.existsSync) {
  const current = path.dirname(execPath);
  if (path.basename(current).toLowerCase() !== 'current') return null;
  const root = path.dirname(current);
  if (!exists(path.join(root, 'Update.exe'))) return null;
  return { root, current, exe: path.join(current, EXE), packages: path.join(root, 'packages') };
}

// Instalado pelo instalador antigo (NSIS): o desinstalador fica junto do app.
function nsisLayout(execPath = process.execPath, exists = fs.existsSync) {
  const dir = path.dirname(execPath);
  const uninstaller = path.join(dir, UNINSTALLER);
  return exists(uninstaller) ? { dir, exe: path.join(dir, EXE), uninstaller } : null;
}

function velopackRoot(localAppData = process.env.LOCALAPPDATA || '') {
  const root = path.join(localAppData, PACK_ID);
  return { root, current: path.join(root, 'current'), exe: path.join(root, 'current', EXE) };
}

function dirSizeKb(dir) {
  let total = 0;
  const walk = (d) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else { try { total += fs.statSync(p).size; } catch {} }
    }
  };
  walk(dir);
  return Math.round(total / 1024);
}

// A janela da instalação, copiada para a pasta temporária (a pasta do app é trocada ou
// apagada enquanto ela está aberta). args: os do install-splash.exe.
function showInstallWindow(args, { source = path.join(process.resourcesPath || '', 'app.asar.unpacked', 'native', 'bin', 'install-splash.exe'), temp = require('os').tmpdir(), run = spawn } = {}) {
  const copy = path.join(temp, 'wss-install-splash.exe');
  try { fs.copyFileSync(source, copy); } catch { if (!fs.existsSync(copy)) return false; } // aberta: usa a que está lá
  try {
    // cwd fora da pasta do app: uma pasta que é o diretório de trabalho de um processo não
    // pode ser renomeada nem apagada (e o Velopack troca a current inteira).
    run(copy, args.map(String), { detached: true, stdio: 'ignore', cwd: temp }).unref();
    return true;
  } catch { return false; }
}

// --- Primeira coisa do app ------------------------------------------------------------
// Os ganchos do Velopack (--veloapp-install, --veloapp-updated...) rodam o app só para isso
// e saem; o resto segue. Devolve true se o processo é de um gancho e tem que sair já.
let restartedByUpdate = false;
function runVelopackHooks({ argv = process.argv, env = process.env, platform = process.platform, load = () => require('velopack'), layout = () => velopackLayout() } = {}) {
  if (platform !== 'win32') return false;
  const hook = argv.some((a) => /^--veloapp-/i.test(a));
  restartedByUpdate = Boolean(env.VELOPACK_RESTART);
  if (!hook && !layout()) return false;
  try {
    load().VelopackApp.build().setAutoApplyOnStartup(false).run();
  } catch (err) {
    console.error('Velopack:', err && err.message);
  }
  return hook;
}

// --- Ao abrir ---------------------------------------------------------------------------
// Antes de abrir qualquer janela. Devolve true quando o app tem que fechar já: o Velopack
// está trocando a versão (fechou e abriu de novo em seguida) ou há uma versão baixada e
// ainda não aplicada (aplica agora e abre de novo).
function applyAtStartup({ version: appVersion, load = () => require('velopack'), layout = velopackLayout(), show = showInstallWindow, now = Date.now } = {}) {
  if (!layout) return false;
  // A versão instalada pelo Velopack (a do app é a mesma, mas quem troca a pasta é ele).
  let manager = null;
  let version = appVersion;
  try {
    const { UpdateManager, FileSource } = load();
    manager = new UpdateManager(new FileSource(layout.packages));
    version = manager.getCurrentVersion() || appVersion;
  } catch (err) {
    console.error('Velopack ao abrir:', err && err.message);
  }
  const markerFile = path.join(layout.root, MARKER);
  let marker = null;
  try { marker = JSON.parse(fs.readFileSync(markerFile, 'utf8')); } catch {}
  if (marker) {
    try { fs.unlinkSync(markerFile); } catch {}
    if (now() - Number(marker.at) < MARKER_FRESH && isNewer(marker.version, version)) {
      show(['--update', marker.version, layout.root, dirSizeKb(layout.current), layout.exe]);
      return true;
    }
  }
  if (restartedByUpdate || !manager) return false; // acabou de aplicar (ou falhou): abre
  try {
    const pending = manager.getUpdatePendingRestart();
    if (!pending || !isNewer(pending.Version, version)) return false;
    show(['--update', pending.Version, layout.root, dirSizeKb(layout.current)]);
    manager.waitExitThenApplyUpdate(pending, true, true);
    return true;
  } catch (err) {
    console.error('Velopack ao abrir:', err && err.message);
    return false;
  }
}

// Sobras da passagem do instalador antigo: o Setup baixado (o log fica).
function cleanMigration(userData) {
  const dir = path.join(userData, 'velopack');
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names) {
    if (/^Web-Screen-Share-Setup-.*\.exe(\.part)?$/.test(name)) { try { fs.unlinkSync(path.join(dir, name)); } catch {} }
  }
}

// --self-test do app instalado: o módulo nativo carrega e lê a versão instalada.
function selfTest({ version, layout = velopackLayout(), load = () => require('velopack') } = {}) {
  if (!layout) return 'skip';
  try {
    const { UpdateManager, FileSource } = load();
    const installed = new UpdateManager(new FileSource(layout.packages)).getCurrentVersion();
    return installed === version ? 'ok' : `versão instalada ${installed}, app ${version}`;
  } catch (err) {
    return (err && err.message) || String(err);
  }
}

// --- Atualizador (Velopack instalado) --------------------------------------------------
// Mesmo jeito do electron-updater (updates.js não muda): checkForUpdates, downloadUpdate,
// quitAndInstall e os eventos update-available, download-progress, update-downloaded e error.
function createVelopackUpdater({ app, feed = FEED, layout = velopackLayout(), load = () => require('velopack'), show = showInstallWindow }) {
  const u = new EventEmitter();
  u.autoInstallOnAppQuit = true;
  let base = feed;
  let checker = null;
  let downloader = null;
  let found = null; // UpdateInfo da última procura
  let ready = null; // VelopackAsset baixado
  let applying = false;

  const source = (timeout) => {
    const { HttpSource, FileSource } = load();
    if (!/^https?:/i.test(base)) return new FileSource(base);
    return timeout ? new HttpSource(base, { Headers: [], TimeoutMilliseconds: timeout }) : new HttpSource(base);
  };
  const forCheck = () => checker || (checker = new (load().UpdateManager)(source(CHECK_TIMEOUT)));
  const forDownload = () => downloader || (downloader = new (load().UpdateManager)(source(0)));

  u.setFeedURL = (options) => { base = (options && options.url) || base; checker = null; downloader = null; };

  u.checkForUpdates = async () => {
    const info = await forCheck().checkForUpdatesAsync();
    found = info && info.TargetFullRelease ? info : null;
    if (!found) return null;
    const version = found.TargetFullRelease.Version;
    u.emit('update-available', { version });
    return { updateInfo: { version } };
  };

  u.downloadUpdate = async () => {
    const info = found;
    if (!info) throw new Error('Nenhuma versão nova para baixar.');
    const version = info.TargetFullRelease.Version;
    try {
      let last = -1;
      await forDownload().downloadUpdateAsync(info, (percent) => {
        const p = Math.floor(Number(percent) || 0);
        if (p === last) return;
        last = p;
        u.emit('download-progress', { percent: p });
      });
      ready = info.TargetFullRelease;
      u.emit('update-downloaded', { version });
    } catch (err) {
      u.emit('error', err);
      throw err;
    }
  };

  // Reiniciar: o Velopack espera o app fechar, troca a versão e abre de novo.
  u.quitAndInstall = () => {
    if (!ready || applying) return;
    try {
      show(['--update', ready.Version, layout.root, dirSizeKb(layout.current)]);
      forDownload().waitExitThenApplyUpdate(ready, true, true);
      applying = true;
    } catch (err) {
      u.emit('error', err);
      return;
    }
    app.quit();
  };

  // Fechou o app com a versão nova baixada: aplica sem abrir.
  app.on('will-quit', () => {
    if (applying || !ready || !u.autoInstallOnAppQuit) return;
    try {
      fs.writeFileSync(path.join(layout.root, MARKER), JSON.stringify({ version: ready.Version, at: Date.now() }));
      forDownload().waitExitThenApplyUpdate(ready, true, false);
      applying = true;
    } catch (err) {
      console.error('Aplicar ao fechar:', err && err.message);
    }
  });
  return u;
}

// --- Passagem do instalador antigo para o Velopack -------------------------------------
// O script roda depois que o app fecha (PowerShell, escondido): instala pelo Setup do
// Velopack sem perguntar nada; só se deu certo, passa para a nova os atalhos que ainda
// apontam para a antiga (o app fixado na barra de tarefas, numa pasta oculta, por exemplo)
// e tira a instalação antiga (sem apagar os dados nem os atalhos).
const MIGRATE_SCRIPT = String.raw`param([int]$AppPid, [string]$Setup, [string]$OldDir, [string]$NewExe, [int]$Restart, [string]$Log)
$ErrorActionPreference = 'Stop'
function Note($m) { try { [System.IO.File]::AppendAllText($Log, [DateTime]::Now.ToString('s') + ' ' + $m + [Environment]::NewLine) } catch {} }
$old = Join-Path $OldDir 'Web Screen Share.exe'
Note ('inicio, app ' + $AppPid + ', reabrir ' + $Restart)
try {
  if ($AppPid -gt 0) { try { Wait-Process -Id $AppPid -Timeout 60 -ErrorAction SilentlyContinue } catch {} }
  $p = Start-Process -FilePath $Setup -ArgumentList '--silent' -PassThru -Wait
  Note ('setup ' + $p.ExitCode)
  if ($p.ExitCode -ne 0 -or -not (Test-Path -LiteralPath $NewExe)) { throw ('setup ' + $p.ExitCode) }
  $shell = New-Object -ComObject WScript.Shell
  $places = @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('StartMenu'), (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch'))
  foreach ($place in $places) {
    if (-not $place -or -not (Test-Path -LiteralPath $place)) { continue }
    Get-ChildItem -LiteralPath $place -Filter '*.lnk' -Recurse -Force -ErrorAction SilentlyContinue | ForEach-Object {
      try {
        $lnk = $shell.CreateShortcut($_.FullName)
        if ($lnk.TargetPath -and ($lnk.TargetPath -ieq $old)) {
          $lnk.TargetPath = $NewExe
          $lnk.WorkingDirectory = Split-Path -Parent $NewExe
          $lnk.IconLocation = $NewExe + ',0'
          $lnk.Save()
          Note ('atalho ' + $_.FullName)
        }
      } catch {}
    }
  }
  $un = Join-Path $OldDir 'Uninstall Web Screen Share.exe'
  if (Test-Path -LiteralPath $un) {
    $tmp = Join-Path $env:TEMP 'wss-old-uninstall.exe'
    Copy-Item -LiteralPath $un -Destination $tmp -Force
    $u = Start-Process -FilePath $tmp -ArgumentList ('/S --updated --keep-shortcuts _?=' + $OldDir) -PassThru -Wait
    Note ('uninstall ' + $u.ExitCode)
    Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
  }
  Note 'ok'
  if ($Restart -eq 1) { Start-Process -FilePath $NewExe }
  exit 0
} catch {
  Note ('falhou: ' + $_)
  if ($Restart -eq 1) {
    if (Test-Path -LiteralPath $old) { Start-Process -FilePath $old } elseif (Test-Path -LiteralPath $NewExe) { Start-Process -FilePath $NewExe }
  }
  exit 1
}
`;

// O rastro da passagem (userData\velopack\migrate.log), junto com o do script.
function note(userData, message) {
  try {
    const dir = path.join(userData, 'velopack');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'migrate.log'), `${new Date().toISOString()} app: ${message}\n`);
  } catch {}
}

function migrationState(userData) {
  const dir = path.join(userData, 'velopack');
  const file = path.join(dir, 'migrate.json');
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
  return {
    dir,
    tries: Number(data.tries) || 0,
    gaveUp: (Number(data.tries) || 0) >= MIGRATE_TRIES,
    count() {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ tries: (Number(data.tries) || 0) + 1 }));
    },
  };
}

// Um PowerShell escondido, com console próprio, fora do app: aberto por outro PowerShell,
// curto e esperado aqui. Destacado direto pelo Node (sem console) o PowerShell morre sem
// rodar nada; preso ao app, morre junto quando o app fecha. Devolve o PID dele.
function launchPowerShell({ ps, args, env, cwd, run = spawnSync }) {
  const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
  const line = args.map((a) => `"${String(a)}"`).join(' ');
  const command = `$p = Start-Process -FilePath ${q(ps)} -WindowStyle Hidden -PassThru -WorkingDirectory ${q(cwd)} -ArgumentList ${q(line)}; $p.Id`;
  const r = run(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')],
    { windowsHide: true, timeout: 20000, env, cwd, encoding: 'utf8' });
  const pid = parseInt(String((r && r.stdout) || '').trim().split(/\s+/).pop(), 10);
  if (!r || r.status !== 0 || !pid) throw new Error(`PowerShell não começou (${r && r.status}): ${String((r && (r.stderr || r.error)) || '').trim().slice(0, 300)}`);
  return pid;
}

// Roda a passagem: o script espera o app fechar. restart: abre o app novo no fim.
function startMigration({ setup, layout, userData, restart, pid = process.pid, show = showInstallWindow, launch = launchPowerShell, temp = require('os').tmpdir(), target = velopackRoot(), version }) {
  const state = migrationState(userData);
  state.count();
  const script = path.join(temp, 'wss-migrate.ps1');
  fs.writeFileSync(script, MIGRATE_SCRIPT);
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  note(userData, `passagem para o Velopack (${version}), reabrir: ${restart ? 'sim' : 'não'}`);
  // Sem o PSModulePath do PowerShell 7 (se o app foi aberto por ele): o 5 acha os próprios
  // comandos.
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
  const child = launch({ ps, env, cwd: temp, args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    '-AppPid', String(pid), '-Setup', setup, '-OldDir', layout.dir, '-NewExe', target.exe, '-Restart', restart ? '1' : '0',
    '-Log', path.join(state.dir, 'migrate.log')] });
  note(userData, `script da passagem rodando (PowerShell ${child})`);
  if (restart) show([version, child, target.current, dirSizeKb(layout.dir)]);
  return child;
}

// Ao abrir, ainda no instalador antigo, com o Setup do Velopack já baixado (o app não fechou
// de verdade depois: ficou na bandeja ou o PC desligou): passa agora, com a janela da
// instalação, e abre o app novo. Devolve true quando o app tem que fechar já.
function migrateAtStartup({ userData, version, layout = nsisLayout(), start = startMigration }) {
  if (!layout || !userData) return false;
  const state = migrationState(userData);
  if (state.gaveUp) return false;
  let names = [];
  try { names = fs.readdirSync(state.dir); } catch { return false; }
  const setups = names.map((n) => /^Web-Screen-Share-Setup-(.+)\.exe$/.exec(n)).filter(Boolean)
    .map((m) => ({ version: m[1], file: path.join(state.dir, m[0]) }));
  if (!setups.length) return false;
  const best = setups.reduce((a, b) => (isNewer(b.version, a.version) ? b : a));
  if (isNewer(version, best.version)) return false; // Setup de uma versão mais velha que esta
  try {
    start({ setup: best.file, layout, userData, restart: true, version: best.version });
    return true;
  } catch (err) {
    note(userData, `não começou a passagem ao abrir: ${err && err.message}`);
    return false;
  }
}

// Ainda no instalador antigo: a "versão nova" é a do Velopack. Mesmo jeito do electron-updater.
// Versão nova de verdade: aviso normal, baixa (o Setup) e Reiniciar passa para o Velopack.
// Mesma versão (acabou de chegar pelo caminho antigo): com as automáticas ligadas, baixa
// quieto e passa ao fechar o app.
function createBridgeUpdater({ app, net, feed = FEED, layout = nsisLayout(), getAuto = () => true, userData = app.getPath('userData'), start = startMigration }) {
  const u = new EventEmitter();
  u.autoInstallOnAppQuit = true;
  let base = feed;
  let latest = null; // versão do Velopack na release mais nova
  let setup = null; // Setup baixado: { version, file }
  let downloading = null;
  let started = false;

  u.setFeedURL = (options) => { base = (options && options.url) || base; };

  async function readLatest() {
    const res = await net.fetch(`${base.replace(/\/+$/, '')}/releases.win.json`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const feedJson = await res.json();
    const full = (feedJson.Assets || []).filter((a) => a && a.Type === 'Full' && a.Version);
    if (!full.length) throw new Error('releases.win.json sem versões');
    return full.map((a) => a.Version).reduce((a, b) => (isNewer(b, a) ? b : a));
  }

  async function download(version, progress) {
    const dir = migrationState(userData).dir;
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, setupName(version));
    if (setup && setup.version === version && fs.existsSync(file)) return setup;
    const part = `${file}.part`;
    const res = await net.fetch(`${base.replace(/\/+$/, '')}/${setupName(version)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const out = fs.createWriteStream(part);
    let got = 0;
    let last = -1;
    try {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length;
        if (!out.write(Buffer.from(value))) await new Promise((r) => out.once('drain', r));
        const p = total ? Math.floor((got / total) * 100) : 0;
        if (progress && p !== last) { last = p; progress(p); }
      }
    } finally {
      await new Promise((r) => out.end(r));
    }
    if (!got || (total && got !== total)) { try { fs.unlinkSync(part); } catch {} throw new Error('Download incompleto.'); }
    fs.renameSync(part, file);
    setup = { version, file };
    return setup;
  }

  u.checkForUpdates = async () => {
    latest = await readLatest();
    if (isNewer(latest, app.getVersion())) {
      u.emit('update-available', { version: latest });
      return { updateInfo: { version: latest } };
    }
    // Mesma versão: prepara a passagem em segundo plano.
    if (getAuto() && !setup && !downloading && !migrationState(userData).gaveUp) {
      note(userData, `baixando o Setup ${latest}`);
      downloading = download(latest)
        .then(() => note(userData, `Setup ${latest} baixado`), (err) => note(userData, `não baixou o Setup: ${err && err.message}`))
        .finally(() => { downloading = null; });
    }
    return { updateInfo: { version: latest } };
  };

  u.downloadUpdate = async () => {
    if (!latest) throw new Error('Nenhuma versão nova para baixar.');
    try {
      const done = await download(latest, (percent) => u.emit('download-progress', { percent }));
      u.emit('update-downloaded', { version: done.version });
    } catch (err) {
      u.emit('error', err);
      throw err;
    }
  };

  u.quitAndInstall = () => {
    if (!setup || started) return;
    try {
      start({ setup: setup.file, layout, userData, restart: true, version: setup.version });
      started = true;
    } catch (err) {
      note(userData, `não começou a passagem: ${err && err.message}`);
      u.emit('error', err);
      return;
    }
    app.quit();
  };

  app.on('will-quit', () => {
    if (started || !setup || !u.autoInstallOnAppQuit) return;
    try {
      start({ setup: setup.file, layout, userData, restart: false, version: setup.version });
      started = true;
    } catch (err) {
      note(userData, `não começou a passagem ao fechar: ${err && err.message}`);
    }
  });
  return u;
}

module.exports = {
  FEED, PACK_ID, EXE, MARKER, MIGRATE_TRIES, MIGRATE_SCRIPT, setupName, isNewer,
  velopackLayout, nsisLayout, velopackRoot, migrationState, cleanMigration, selfTest, dirSizeKb,
  showInstallWindow, runVelopackHooks, applyAtStartup, migrateAtStartup, startMigration, launchPowerShell,
  createVelopackUpdater, createBridgeUpdater,
};

// Atualização do app instalado no Windows, pelo Velopack (desde a 4.2). O app fica em
// %LocalAppData%\WebScreenShare\current e a versão nova é baixada em segundo plano (só a
// diferença, quando dá). Como no Chrome, o app já deixa ela extraída numa pasta ao lado
// enquanto roda (desde a 4.2.4): aplicar é só trocar as pastas, em menos de um segundo, no
// Reiniciar, ao fechar o app ou ao abrir de novo. Sem a versão preparada, o Velopack aplica
// do jeito dele (extrai com o app fechado, em segundos), com a janela da instalação
// (native/install-splash.cs) quando alguém espera.
// Também a passagem das instalações antigas (instalador NSIS, até a 4.1) para o Velopack:
// a versão nova chega a elas pelo caminho antigo (electron-updater) e, nela, o app baixa o
// Setup do Velopack, instala calado, tira a instalação antiga e acerta os atalhos.
// i18n-off: notas e erros internos da troca de versão (vão para o log). Os dois que a pessoa vê passam por __.
require('./shared/i18n'); // __ e __n (textos traduzidos)
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawn, spawnSync } = require('child_process');
const { EventEmitter } = require('events');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');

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
  // A cópia que já está lá, igual: usa ela (uma cópia nova passa de novo pelo antivírus).
  let same = false;
  try { same = fs.readFileSync(copy).equals(fs.readFileSync(source)); } catch {}
  if (!same) { try { fs.copyFileSync(source, copy); } catch { if (!fs.existsSync(copy)) return false; } } // aberta: usa a que está lá
  try {
    // cwd fora da pasta do app: uma pasta que é o diretório de trabalho de um processo não
    // pode ser renomeada nem apagada (e o Velopack troca a current inteira).
    run(copy, args.map(String), { detached: true, stdio: 'ignore', cwd: temp }).unref();
    return true;
  } catch { return false; }
}

// --- Versão nova preparada, como no Chrome ---------------------------------------------
// Baixada a versão nova, o app extrai o pacote inteiro numa pasta ao lado
// (<raiz>\wss-staged\<versão>) enquanto continua aberto, do mesmo jeito que o Velopack faz
// ao aplicar: os arquivos de lib\<x>\ e o .nuspec como sq.version. Aí aplicar é só trocar o
// nome de duas pastas (install-splash.exe --swap, com o app fechado), em menos de um
// segundo: no Reiniciar, ao fechar o app ou ao abrir de novo. Se algo não bater (o pacote
// com outro Update.exe, falha ao extrair, a troca não deu), fica o jeito do Velopack.
const STAGED = 'wss-staged';
// O fs do Electron trata qualquer caminho com .asar como um pacote (e não deixa gravar o
// resources\app.asar da versão nova): aqui, o fs de verdade.
const ofs = (() => { try { return require('original-fs'); } catch { return fs; } })();
const LIB_DIR = /lib[\\/][^\\/]*[\\/]/;
const STUB = /_ExecutionStub\.exe$/;
// Os arquivos da raiz que mudam com a versão (o atalho Web Screen Share.exe, que leva a
// versão do app nos recursos): ficam nesta pasta da preparada e a troca põe na raiz.
const ROOT_DIR = 'wss-root';

const crcTable = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
// CRC-32 do zip (o do zlib quando tem: Node 22).
function crc32(buf, crc = 0) {
  if (zlib.crc32) return zlib.crc32(buf, crc);
  let c = ~crc;
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

// As entradas do zip (o .nupkg), pelo diretório central: nome, compressão, CRC, tamanhos e
// onde começa cada uma. Zip64 também (o Velopack usa em pacotes grandes).
async function zipEntries(file) {
  const fh = await ofs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const tailLen = Math.min(size, 22 + 65535);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, size - tailLen);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i -= 1) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw new Error('pacote sem o diretório do zip');
    let count = tail.readUInt16LE(eocd + 10);
    let cdSize = tail.readUInt32LE(eocd + 12);
    let cdOffset = tail.readUInt32LE(eocd + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      const loc = eocd - 20;
      if (loc < 0 || tail.readUInt32LE(loc) !== 0x07064b50) throw new Error('pacote zip64 sem o localizador');
      const rec = Buffer.alloc(56);
      await fh.read(rec, 0, 56, Number(tail.readBigUInt64LE(loc + 8)));
      if (rec.readUInt32LE(0) !== 0x06064b50) throw new Error('pacote zip64 estragado');
      count = Number(rec.readBigUInt64LE(32));
      cdSize = Number(rec.readBigUInt64LE(40));
      cdOffset = Number(rec.readBigUInt64LE(48));
    }
    const cd = Buffer.alloc(cdSize);
    await fh.read(cd, 0, cdSize, cdOffset);
    const entries = [];
    let p = 0;
    for (let i = 0; i < count; i += 1) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new Error('diretório do zip estragado');
      const method = cd.readUInt16LE(p + 10);
      const crc = cd.readUInt32LE(p + 16);
      let csize = cd.readUInt32LE(p + 20);
      let usize = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      let offset = cd.readUInt32LE(p + 42);
      const name = cd.toString('utf8', p + 46, p + 46 + nameLen);
      let e = p + 46 + nameLen;
      const end = e + extraLen;
      while (e + 4 <= end) {
        const id = cd.readUInt16LE(e);
        const len = cd.readUInt16LE(e + 2);
        if (id === 1) { // zip64: o que não coube em 32 bits, nessa ordem
          let q = e + 4;
          if (usize === 0xffffffff) { usize = Number(cd.readBigUInt64LE(q)); q += 8; }
          if (csize === 0xffffffff) { csize = Number(cd.readBigUInt64LE(q)); q += 8; }
          if (offset === 0xffffffff) { offset = Number(cd.readBigUInt64LE(q)); q += 8; }
        }
        e += 4 + len;
      }
      entries.push({ name, method, crc, csize, usize, offset });
      p = end + commentLen;
    }
    return entries;
  } finally {
    await fh.close();
  }
}

// Extrai uma entrada para dest, conferindo tamanho e CRC.
async function extractEntry(file, fh, entry, dest, onBytes = () => {}) {
  if (entry.method !== 0 && entry.method !== 8) throw new Error(`compressão ${entry.method} em ${entry.name}`);
  await ofs.promises.mkdir(path.dirname(dest), { recursive: true });
  if (!entry.csize) {
    if (entry.usize) throw new Error(`entrada vazia: ${entry.name}`);
    await ofs.promises.writeFile(dest, Buffer.alloc(0));
    return;
  }
  const head = Buffer.alloc(30);
  await fh.read(head, 0, 30, entry.offset);
  if (head.readUInt32LE(0) !== 0x04034b50) throw new Error(`entrada estragada: ${entry.name}`);
  const start = entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  let crc = 0;
  let size = 0;
  const check = new Transform({
    transform(chunk, _enc, done) { crc = crc32(chunk, crc); size += chunk.length; onBytes(chunk.length); done(null, chunk); },
  });
  const steps = [ofs.createReadStream(file, { start, end: start + entry.csize - 1, highWaterMark: 1 << 20 })];
  if (entry.method === 8) steps.push(zlib.createInflateRaw());
  await pipeline(...steps, check, ofs.createWriteStream(dest));
  if (size !== entry.usize || (crc >>> 0) !== entry.crc) throw new Error(`arquivo diferente do pacote: ${entry.name}`);
}

// O arquivo em disco é igual à entrada do pacote (tamanho e CRC)?
async function sameAsEntry(file, entry) {
  let st;
  try { st = await ofs.promises.stat(file); } catch { return false; }
  if (st.size !== entry.usize) return false;
  let crc = 0;
  for await (const chunk of ofs.createReadStream(file, { highWaterMark: 1 << 20 })) crc = crc32(chunk, crc);
  return (crc >>> 0) === entry.crc;
}

// A versão instalada, direto do sq.version (sem carregar o Velopack).
function installedVersion(layout) {
  try {
    const m = /<version>\s*([^<\s]+)\s*<\/version>/i.exec(ofs.readFileSync(path.join(layout.current, 'sq.version'), 'utf8'));
    return m ? m[1] : null;
  } catch { return null; }
}

// A versão preparada e pronta para trocar, se for mais nova que a instalada.
function readStaged(layout, installed = installedVersion(layout)) {
  if (!layout) return null;
  let ready = null;
  try { ready = JSON.parse(ofs.readFileSync(path.join(layout.root, STAGED, 'ready.json'), 'utf8')); } catch { return null; }
  const version = ready && typeof ready.version === 'string' ? ready.version : null;
  if (!version || !/^[0-9][0-9A-Za-z.+-]*$/.test(version) || !installed || !isNewer(version, installed)) return null;
  const dir = path.join(layout.root, STAGED, version);
  if (!ofs.existsSync(path.join(dir, 'sq.version')) || !ofs.existsSync(path.join(dir, EXE))) return null;
  return { version, dir };
}

function stagedNote(layout, message) {
  try {
    ofs.mkdirSync(path.join(layout.root, STAGED), { recursive: true });
    ofs.appendFileSync(path.join(layout.root, STAGED, 'swap.log'), `${new Date().toISOString()} app: ${message}\n`);
  } catch {}
}

// Tira de wss-staged o que não serve mais: versões preparadas que não são a keep, as pastas
// antigas das trocas e extrações pela metade (o swap.log fica).
async function pruneStaged(layout, keep, rm = (p) => ofs.promises.rm(p, { recursive: true, force: true })) {
  const base = path.join(layout.root, STAGED);
  let names = [];
  try { names = await ofs.promises.readdir(base); } catch { return; }
  for (const name of names) {
    if (name === 'swap.log') continue;
    if (keep && (name === keep || name === 'ready.json')) continue;
    try { await rm(path.join(base, name)); } catch {}
  }
}

// Ao abrir: o que sobrou das trocas e das versões já aplicadas (pelo Velopack, inclusive).
// Uma vez por abertura; a preparação espera terminar.
const cleaning = new Map(); // raiz -> a limpeza desta abertura
function cleanStaged(layout, { installed = installedVersion(layout), rm } = {}) {
  if (!layout) return Promise.resolve();
  if (!cleaning.has(layout.root)) {
    const keep = readStaged(layout, installed);
    cleaning.set(layout.root, pruneStaged(layout, keep && keep.version, rm));
  }
  return cleaning.get(layout.root);
}

// Prepara a versão baixada (o pacote inteiro em packages\). progress(0..1). Devolve
// { version, dir }; joga erro se não der (aí aplica o Velopack).
async function stageUpdate({ layout, version, packageFile, progress = () => {} }) {
  if (!layout) throw new Error('fora da instalação do Velopack');
  if (!/^[0-9][0-9A-Za-z.+-]*$/.test(version)) throw new Error(`versão estranha: ${version}`);
  await cleanStaged(layout);
  const base = path.join(layout.root, STAGED);
  const dir = path.join(base, version);
  const part = `${dir}.part`;
  const entries = await zipEntries(packageFile);
  const nuspec = entries.find((e) => e.name.endsWith('.nuspec'));
  if (!nuspec) throw new Error('pacote sem o .nuspec');
  if (entries.some((e) => /\.__symlink$/.test(e.name))) throw new Error('pacote com links');
  const updaterIdx = entries.findIndex((e) => e.name.endsWith('Squirrel.exe'));
  // O Velopack troca também o Update.exe e os atalhos da raiz: só prepara se o pacote trouxer
  // os mesmos que já estão lá.
  if (updaterIdx >= 0 && !(await sameAsEntry(path.join(layout.root, 'Update.exe'), entries[updaterIdx]))) throw new Error('outro Update.exe no pacote');
  const files = [];
  for (const [i, e] of entries.entries()) {
    if (i === updaterIdx || !LIB_DIR.test(e.name) || /[\\/]$/.test(e.name)) continue;
    const rel = e.name.replace(LIB_DIR, '').replace(/[\\/]+/g, path.sep);
    if (!rel || rel.split(path.sep).some((seg) => seg === '..' || seg === '') || path.isAbsolute(rel)) throw new Error(`caminho estranho no pacote: ${e.name}`);
    if (STUB.test(rel)) {
      // O atalho da raiz é o do Velopack com os recursos do app (a versão muda a cada uma):
      // com o mesmo Update.exe, é o mesmo programa, e vai junto para a troca pôr na raiz.
      const name = path.basename(rel).replace(STUB, '.exe');
      if (await sameAsEntry(path.join(layout.root, name), e)) continue;
      if (updaterIdx < 0) throw new Error(`outro ${name} no pacote`);
      files.push({ entry: e, rel: path.join(ROOT_DIR, name) });
      continue;
    }
    files.push({ entry: e, rel });
  }
  if (!files.some((f) => f.rel.toLowerCase() === EXE.toLowerCase())) throw new Error(`pacote sem o ${EXE}`);
  const total = files.reduce((n, f) => n + f.entry.usize, 0) || 1;
  let done = 0;
  let last = -1;
  const onBytes = (n) => {
    done += n;
    const p = Math.floor((done / total) * 100);
    if (p !== last) { last = p; progress(p / 100); }
  };
  await ofs.promises.rm(part, { recursive: true, force: true });
  await ofs.promises.mkdir(part, { recursive: true });
  const fh = await ofs.promises.open(packageFile, 'r');
  try {
    await extractEntry(packageFile, fh, nuspec, path.join(part, 'sq.version'));
    for (const f of files) await extractEntry(packageFile, fh, f.entry, path.join(part, f.rel), onBytes);
  } catch (err) {
    await fh.close().catch(() => {});
    await ofs.promises.rm(part, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
  await fh.close();
  await ofs.promises.rm(dir, { recursive: true, force: true });
  await ofs.promises.rename(part, dir);
  await ofs.promises.writeFile(path.join(base, 'ready.json'), JSON.stringify({ version, files: files.length + 1, at: Date.now() }));
  await pruneStaged(layout, version); // uma preparada antes desta sai
  stagedNote(layout, `versão ${version} preparada (${files.length} arquivos, ${Math.round(total / 1048576)} MB)`);
  return { version, dir };
}

// Abre a troca: o install-splash.exe (copiado para a pasta temporária) espera este processo
// fechar e troca as pastas; com exe, abre o app novo em seguida (e mostra a janela da
// instalação só se demorar).
// hidden: aberto pelo Windows com "começar na bandeja": abre de novo com --hidden, e a
// janela da instalação não aparece.
function startSwap({ layout, staged, exe = null, hidden = false, pid = process.pid, show = showInstallWindow }) {
  const args = ['--swap', pid, layout.root, staged.version];
  if (exe) args.push(exe);
  if (exe && hidden) args.push('--hidden');
  const ok = show(args);
  stagedNote(layout, ok ? `trocando para a ${staged.version}${exe ? (hidden ? ' e abrindo na bandeja' : ' e abrindo') : ' ao fechar'} (app aberto há ${Math.round(process.uptime() * 1000)} ms)` : 'não abriu a troca');
  return ok;
}

// Primeira coisa do app (antes de carregar o resto): com uma versão preparada, troca agora
// e abre de novo (escondido, se o Windows abriu com --hidden). Só a primeira instância (com o
// app já aberto, a troca fica para quando ele fechar). Devolve true quando o app tem que sair já.
function swapAtStartup({ platform = process.platform, packaged, argv = process.argv, layout = platform === 'win32' ? velopackLayout() : null, lock, start = startSwap } = {}) {
  if (platform !== 'win32' || !packaged || !layout || argv.includes('--self-test')) return false;
  const staged = readStaged(layout);
  if (!staged || !lock()) return false;
  return start({ layout, staged, exe: layout.exe, hidden: argv.includes('--hidden') });
}

// --- Primeira coisa do app ------------------------------------------------------------
// Os ganchos do Velopack (--veloapp-install, --veloapp-updated...) rodam o app só para isso
// e saem; o resto segue. Devolve true se o processo é de um gancho e tem que sair já.
let restartedByUpdate = false;
// Ao desinstalar, tira o atalho WSS do Menu Iniciar (o Velopack só tira os que ele criou).
function runVelopackHooks({ argv = process.argv, env = process.env, platform = process.platform, load = () => require('velopack'), layout = () => velopackLayout(),
  onUninstall = () => require('./start-alias').removeStartAlias() } = {}) {
  if (platform !== 'win32') return false;
  const hook = argv.some((a) => /^--veloapp-/i.test(a));
  restartedByUpdate = Boolean(env.VELOPACK_RESTART);
  if (!hook && !layout()) return false;
  try {
    const builder = load().VelopackApp.build();
    if (typeof builder.onBeforeUninstallFastCallback === 'function') builder.onBeforeUninstallFastCallback(() => { try { onUninstall(); } catch { /* segue a desinstalação */ } });
    builder.setAutoApplyOnStartup(false).run();
  } catch (err) {
    console.error('Velopack:', err && err.message);
  }
  return hook;
}

// --- Ao abrir ---------------------------------------------------------------------------
// Antes de abrir qualquer janela. Devolve true quando o app tem que fechar já: o Velopack
// está trocando a versão (fechou e abriu de novo em seguida) ou há uma versão baixada e
// ainda não aplicada (aplica agora e abre de novo). hidden: aberto pelo Windows com "começar
// na bandeja": aplica sem a janela da instalação e abre de novo com --hidden.
function applyAtStartup({ version: appVersion, load = () => require('velopack'), layout = velopackLayout(), show = showInstallWindow, now = Date.now, hidden = process.argv.includes('--hidden') } = {}) {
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
    if (!hidden) show(['--update', pending.Version, layout.root, dirSizeKb(layout.current)]);
    manager.waitExitThenApplyUpdate(pending, true, true, hidden ? ['--hidden'] : []);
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
function createVelopackUpdater({ app, feed = FEED, layout = velopackLayout(), load = () => require('velopack'), show = showInstallWindow, stage = stageUpdate }) {
  const u = new EventEmitter();
  u.autoInstallOnAppQuit = true;
  let base = feed;
  let checker = null;
  let downloader = null;
  let found = null; // UpdateInfo da última procura
  let ready = null; // VelopackAsset baixado
  let staged = null; // { version, dir }: a versão baixada já extraída ao lado, pronta para trocar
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
    if (!info) throw new Error(__('Nenhuma versão nova para baixar.'));
    const version = info.TargetFullRelease.Version;
    try {
      // O progresso: baixar vai até 80%; preparar (extrair ao lado), o resto.
      let last = -1;
      const progress = (p) => {
        if (p === last) return;
        last = p;
        u.emit('download-progress', { percent: p });
      };
      await forDownload().downloadUpdateAsync(info, (percent) => progress(Math.floor((Number(percent) || 0) * 0.8)));
      ready = info.TargetFullRelease;
      staged = null;
      try {
        staged = await stage({ layout, version, packageFile: path.join(layout.packages, ready.FileName), progress: (f) => progress(80 + Math.floor(f * 20)) });
      } catch (err) {
        stagedNote(layout, `não preparou a ${version}: ${err && err.message}`);
      }
      progress(100);
      u.emit('update-downloaded', { version });
    } catch (err) {
      u.emit('error', err);
      throw err;
    }
  };

  // Reiniciar: com a versão preparada, troca as pastas e abre de novo na hora; sem, o
  // Velopack espera o app fechar, aplica e abre de novo.
  u.quitAndInstall = () => {
    if (!ready || applying) return;
    if (staged && startSwap({ layout, staged, exe: layout.exe, show })) {
      applying = true;
      app.quit();
      return;
    }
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

  // Fechou o app com a versão nova baixada: aplica sem abrir (preparada: só troca as pastas).
  app.on('will-quit', () => {
    if (applying || !ready || !u.autoInstallOnAppQuit) return;
    if (staged && startSwap({ layout, staged, show })) {
      applying = true;
      return;
    }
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
    if (!got || (total && got !== total)) { try { fs.unlinkSync(part); } catch {} throw new Error(__('Download incompleto.')); }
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
    if (!latest) throw new Error(__('Nenhuma versão nova para baixar.'));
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
  STAGED, ROOT_DIR, crc32, zipEntries, stageUpdate, readStaged, installedVersion, cleanStaged, startSwap, swapAtStartup,
};
// i18n-on

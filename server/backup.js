// Backup do servidor pelo painel: um arquivo .tar.gz com as contas, os perfis, as salas, as
// configurações, os bots, as cenas, a moderação e o histórico do chat (com ou sem as imagens e
// os arquivos). Restaurar confere o arquivo inteiro antes, guarda ao lado e troca na próxima
// partida, antes de qualquer coisa abrir os dados; o que estava no lugar vai para
// before-restore/. O que o backup não tem fica como está.
//   const backup = createBackup({ dir, parts, version, flush })
//     parts: { nome no backup: { path, dir: boolean, uploads: boolean } }
//     backup.write(destino, { uploads }) -> Promise   (o .tar.gz, sem carregar tudo na memória)
//     backup.receive(origem) -> Promise<{ ok, at, version, files, bytes, uploads } | { error }>
//     backup.commit() -> { ok } ou { error }          (na próxima partida, troca)
//   applyRestore({ dir, parts, log })                 (na partida)
//   Sem o formato tar de fora: aqui só entram arquivos comuns, com nomes conhecidos.
require('./lang'); // __ na língua de quem pediu
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { once } = require('node:events');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

const APP = 'web-screen-share';
const MANIFEST = 'backup.json';
const BLOCK = 512;
const MAX_BYTES = 200 * 1024 ** 3; // defesa contra um .gz que cresce sem fim
const FREE_MIN = 512 * 1024 * 1024;
const staging = (dir) => path.join(dir, '.restore');
// Dentro de uma pasta: até dois níveis, nomes simples (sem ".." nem barra invertida).
const INNER = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,80}(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,80})?$/;

function header(name, size, mtime) {
  const b = Buffer.alloc(BLOCK);
  b.write(name, 0, 100, 'utf8');
  b.write('0000600\0', 100); b.write('0000000\0', 108); b.write('0000000\0', 116);
  // Tamanho em octal; de 8 GB para cima, em binário (o jeito do GNU tar).
  if (size < 8 ** 11) b.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
  else { b[124] = 0x80; b.writeBigUInt64BE(BigInt(size), 128); }
  b.write(`${Math.floor(mtime / 1000).toString(8).padStart(11, '0')}\0`, 136);
  b.write('        ', 148); b.write('0', 156); b.write('ustar\0', 257); b.write('00', 263);
  let sum = 0;
  for (const v of b) sum += v;
  b.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return b;
}
function parseHeader(b) {
  let sum = 0;
  for (let i = 0; i < BLOCK; i += 1) sum += i >= 148 && i < 156 ? 32 : b[i];
  if (parseInt(b.toString('latin1', 148, 156), 8) !== sum) return null;
  const text = (from, to) => { const s = b.toString('utf8', from, to); const end = s.indexOf('\0'); return end < 0 ? s : s.slice(0, end); };
  const size = b[124] === 0x80 ? Number(b.readBigUInt64BE(128)) : parseInt(text(124, 136), 8);
  return { name: text(0, 100), size, type: String.fromCharCode(b[156]) };
}
const padding = (size) => (BLOCK - (size % BLOCK)) % BLOCK;

// Os arquivos de uma parte: [{ name (no backup), file }].
function listPart(name, part) {
  if (!part.dir) return fs.existsSync(part.path) ? [{ name, file: part.path }] : [];
  const out = [];
  const walk = (dir, prefix, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const inner = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) { if (depth < 1) walk(path.join(dir, e.name), inner, depth + 1); } else if (e.isFile() && INNER.test(inner) && !/\.(tmp|part)$/.test(e.name)) out.push({ name: `${name}/${inner}`, file: path.join(dir, e.name) });
    }
  };
  walk(part.path, '', 0);
  return out;
}

function createBackup({ dir, parts, version = 'dev', flush = async () => {}, now = Date.now }) {
  let busy = false;

  async function* content({ uploads }) {
    const entry = function* entry(name, data, mtime) { yield header(name, data.length, mtime); yield data; if (padding(data.length)) yield Buffer.alloc(padding(data.length)); };
    yield* entry(MANIFEST, Buffer.from(JSON.stringify({ app: APP, v: 1, version, at: now(), uploads })), now());
    for (const [name, part] of Object.entries(parts)) {
      if (part.uploads && !uploads) continue;
      for (const { name: at, file } of listPart(name, part)) {
        let handle;
        try { handle = await fs.promises.open(file, 'r'); } catch { continue; } // saiu agora
        try {
          const { size, mtimeMs } = await handle.stat();
          if (size < 4 * 1024 * 1024) { yield* entry(at, await handle.readFile(), mtimeMs); continue; }
          yield header(at, size, mtimeMs);
          let left = size;
          while (left > 0) {
            const { bytesRead, buffer } = await handle.read(Buffer.allocUnsafe(Math.min(left, 1024 * 1024)), 0, Math.min(left, 1024 * 1024), size - left);
            // Encolheu no meio: completa com zeros para o resto do backup continuar certo.
            if (!bytesRead) { yield Buffer.alloc(Math.min(left, 1024 * 1024)); left -= Math.min(left, 1024 * 1024); continue; }
            yield buffer.subarray(0, bytesRead);
            left -= bytesRead;
          }
          if (padding(size)) yield Buffer.alloc(padding(size));
        } finally { await handle.close(); }
      }
    }
    yield Buffer.alloc(BLOCK * 2);
  }
  async function write(target, { uploads = true } = {}) {
    await flush();
    await pipeline(Readable.from(content({ uploads })), zlib.createGzip({ level: 6 }), target);
  }

  // De que parte é um nome do backup (null: não é nosso).
  function partOf(name) {
    const [top, ...rest] = name.split('/');
    const part = Object.hasOwn(parts, top) ? parts[top] : null;
    if (!part) return null;
    if (!part.dir) return rest.length ? null : part;
    return rest.length && INNER.test(rest.join('/')) ? part : null;
  }

  async function receive(source) {
    if (busy) return { error: __('Já tem um backup sendo enviado. Espere terminar.') };
    busy = true;
    const root = staging(dir), incoming = path.join(root, 'incoming');
    const bad = (message) => Object.assign(Error(message), { friendly: true });
    const invalid = () => bad(__('Esse arquivo não é um backup do Web Screen Share, ou está incompleto.'));
    let manifest = null, files = 0, bytes = 0, free = Infinity, broken = null, out = null, current = null, left = 0, pad = 0, ended = false;
    let buffer = Buffer.alloc(0);
    const closeOut = async () => {
      if (!out) return;
      const stream = out;
      out = null;
      stream.end();
      await once(stream, 'close');
      if (broken) throw broken;
      if (current.name.endsWith('.json')) { try { JSON.parse(await fs.promises.readFile(current.file, 'utf8')); } catch { throw invalid(); } }
    };
    try {
      await fs.promises.rm(root, { recursive: true, force: true });
      await fs.promises.mkdir(incoming, { recursive: true });
      free = await fs.promises.statfs(dir).then((s) => s.bavail * s.bsize, () => Infinity);
      const gunzip = zlib.createGunzip();
      const feeding = pipeline(source, gunzip).catch((error) => { gunzip.destroy(error); });
      for await (const chunk of gunzip) {
        buffer = buffer.length ? Buffer.concat([buffer, chunk]) : chunk;
        for (;;) {
          if (left > 0) {
            if (!buffer.length) break;
            const piece = buffer.subarray(0, Math.min(left, buffer.length));
            buffer = buffer.subarray(piece.length);
            left -= piece.length;
            if (!out.write(piece) && !broken) await once(out, 'drain').catch(() => {});
            if (broken) throw broken;
            if (!left) await closeOut();
            continue;
          }
          if (pad) { const skip = Math.min(pad, buffer.length); buffer = buffer.subarray(skip); pad -= skip; if (pad) break; }
          if (ended) { buffer = Buffer.alloc(0); break; }
          if (buffer.length < BLOCK) break;
          const block = buffer.subarray(0, BLOCK);
          if (block.every((v) => v === 0)) { ended = true; continue; }
          const h = parseHeader(block);
          if (!h || !Number.isSafeInteger(h.size) || h.size < 0 || (h.type !== '0' && h.type !== '\0')) throw invalid();
          const first = !manifest && !files;
          if (first ? h.name !== MANIFEST : !partOf(h.name)) throw invalid();
          buffer = buffer.subarray(BLOCK);
          files += 1;
          bytes += h.size;
          if (bytes > MAX_BYTES) throw invalid();
          free -= h.size;
          if (free < FREE_MIN) throw bad(__('O servidor não tem espaço para esse backup.'));
          const file = path.join(incoming, ...h.name.split('/'));
          await fs.promises.mkdir(path.dirname(file), { recursive: true });
          current = { name: h.name, file };
          out = fs.createWriteStream(file, { mode: 0o600 });
          out.on('error', (e) => { broken = e; });
          left = h.size;
          pad = padding(h.size);
          if (!left) { const empty = current; current = { ...current, name: '' }; await closeOut(); current = empty; }
          if (first) {
            // O índice vem primeiro e é pequeno: confere antes de aceitar o resto.
            if (h.size > 4096) throw invalid();
            manifest = { file };
          }
        }
        if (manifest && !manifest.app && !left && !out) {
          const raw = JSON.parse(await fs.promises.readFile(manifest.file, 'utf8'));
          if (raw.app !== APP || raw.v !== 1 || !Number.isFinite(raw.at)) throw invalid();
          manifest = { app: APP, at: raw.at, version: String(raw.version || '').slice(0, 20), uploads: raw.uploads === true };
        }
      }
      await feeding;
      if (!ended || !manifest?.app || files < 2) throw invalid();
      const summary = { at: manifest.at, version: manifest.version, uploads: manifest.uploads, files: files - 1, bytes };
      await fs.promises.writeFile(path.join(root, 'checked.json'), JSON.stringify(summary));
      return { ok: true, ...summary };
    } catch (error) {
      out?.destroy();
      await fs.promises.rm(root, { recursive: true, force: true }).catch(() => {});
      return { error: error.friendly ? error.message : error.code === 'ENOSPC' ? __('O servidor não tem espaço para esse backup.') : __('Esse arquivo não é um backup do Web Screen Share, ou está incompleto.') };
    } finally { busy = false; }
  }
  // Confirmado: na próxima partida, os arquivos conferidos entram no lugar.
  function commit() {
    const root = staging(dir);
    if (busy || !fs.existsSync(path.join(root, 'checked.json'))) return { error: __('Envie o backup de novo.') };
    fs.renameSync(path.join(root, 'checked.json'), path.join(root, 'apply.json'));
    return { ok: true };
  }
  return { write, receive, commit };
}

// Move, mesmo para outro disco (o histórico pode morar em outro, CHAT_ARCHIVE_DIR).
function move(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(from, to); } catch (err) {
    if (err.code !== 'EXDEV' && err.code !== 'EBUSY') throw err;
    // Uma pasta montada (volume) não troca de lugar: vai o conteúdo dela.
    fs.cpSync(from, to, { recursive: true, force: true });
    for (const name of fs.statSync(from).isDirectory() ? fs.readdirSync(from) : []) fs.rmSync(path.join(from, name), { recursive: true, force: true });
    if (err.code === 'EXDEV') fs.rmSync(from, { recursive: true, force: true });
  }
}
function applyRestore({ dir, parts, log = console.log }) {
  const root = staging(dir);
  if (!fs.existsSync(path.join(root, 'apply.json'))) { fs.rmSync(root, { recursive: true, force: true }); return false; }
  const incoming = path.join(root, 'incoming'), before = path.join(dir, 'before-restore');
  const names = Object.keys(parts).filter((name) => fs.existsSync(path.join(incoming, name)));
  // Uma queda no meio continua daqui: o que já entrou não está mais em incoming.
  if (!fs.existsSync(path.join(root, 'started'))) { fs.rmSync(before, { recursive: true, force: true }); fs.writeFileSync(path.join(root, 'started'), ''); }
  for (const name of names) {
    const { path: target } = parts[name];
    if (fs.existsSync(target) && !fs.existsSync(path.join(before, name))) move(target, path.join(before, name));
    else if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    move(path.join(incoming, name), target);
  }
  fs.rmSync(root, { recursive: true, force: true });
  log(`Backup restaurado (${names.length} partes). O que estava aqui antes ficou em ${before}.`);
  return true;
}

module.exports = { createBackup, applyRestore };

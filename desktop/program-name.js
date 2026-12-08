// O nome de um programa pelo .exe: a descrição do arquivo ("Google Chrome"), senão o nome do
// produto, senão o nome do .exe. Lê o recurso de versão direto do arquivo (só o cabeçalho e o
// que interessa, sem carregar o .exe inteiro). Guardado por caminho.
//   programName(exePath) -> 'Google Chrome' | '' (sem caminho)
const fs = require('node:fs');
const path = require('node:path');

const RT_VERSION = 16;
const MAX_VERSION = 64 * 1024;

// Lê o arquivo aos pedaços, pela posição no disco ou pelo endereço do recurso (RVA).
function versionBlock(fd) {
  const read = (pos, len) => {
    const buf = Buffer.alloc(len);
    const n = fs.readSync(fd, buf, 0, len, pos);
    if (n < len) throw Error('curto');
    return buf;
  };
  const dos = read(0, 64);
  if (dos.toString('latin1', 0, 2) !== 'MZ') return null;
  const pe = dos.readUInt32LE(0x3c);
  const head = read(pe, 24);
  if (head.toString('latin1', 0, 4) !== 'PE\0\0') return null;
  const sections = head.readUInt16LE(6);
  const optSize = head.readUInt16LE(20);
  const opt = read(pe + 24, optSize);
  const magic = opt.readUInt16LE(0);
  const dirs = magic === 0x20b ? 112 : magic === 0x10b ? 96 : -1;
  if (dirs < 0 || opt.length < dirs + 24) return null;
  const rsrcRva = opt.readUInt32LE(dirs + 16);
  if (!rsrcRva) return null;
  const table = read(pe + 24 + optSize, sections * 40);
  const list = [];
  for (let i = 0; i < sections; i++) {
    const o = i * 40;
    list.push({ va: table.readUInt32LE(o + 12), size: Math.max(table.readUInt32LE(o + 8), table.readUInt32LE(o + 16)), raw: table.readUInt32LE(o + 20) });
  }
  const at = (rva, len) => {
    const s = list.find((x) => rva >= x.va && rva < x.va + x.size);
    if (!s) throw Error('fora');
    return read(s.raw + (rva - s.va), len);
  };
  // A árvore dos recursos: tipo (16 = versão) > nome > idioma > dados.
  const entries = (offset) => {
    const dir = at(rsrcRva + offset, 16);
    const count = dir.readUInt16LE(12) + dir.readUInt16LE(14);
    const buf = at(rsrcRva + offset + 16, count * 8);
    return Array.from({ length: Math.min(count, 256) }, (_, i) => ({ id: buf.readUInt32LE(i * 8), to: buf.readUInt32LE(i * 8 + 4) }));
  };
  const type = entries(0).find((e) => e.id === RT_VERSION && e.to & 0x80000000);
  if (!type) return null;
  const name = entries(type.to & 0x7fffffff).find((e) => e.to & 0x80000000);
  if (!name) return null;
  const lang = entries(name.to & 0x7fffffff)[0];
  if (!lang || lang.to & 0x80000000) return null;
  const data = at(rsrcRva + lang.to, 16);
  const size = Math.min(data.readUInt32LE(4), MAX_VERSION);
  return size ? at(data.readUInt32LE(0), size) : null;
}

// VS_VERSIONINFO: blocos aninhados (tamanho, tamanho do valor, tipo, chave em UTF-16, valor,
// filhos), alinhados a 4 bytes.
function parseBlock(buf, off, end) {
  const align = (n) => (n + 3) & ~3;
  const length = buf.readUInt16LE(off);
  const stop = Math.min(off + length, end);
  if (length < 6 || stop <= off + 6) return null;
  const valueLength = buf.readUInt16LE(off + 2);
  const text = buf.readUInt16LE(off + 4) === 1;
  let p = off + 6;
  let key = '';
  while (p + 1 < stop) { const c = buf.readUInt16LE(p); p += 2; if (!c) break; key += String.fromCharCode(c); }
  p = align(p);
  let value = '';
  if (text && valueLength) {
    let q = p;
    while (q + 1 < stop) { const c = buf.readUInt16LE(q); q += 2; if (!c) break; value += String.fromCharCode(c); }
  }
  p = align(p + (text ? valueLength * 2 : valueLength));
  const children = [];
  while (p + 6 <= stop) {
    const child = parseBlock(buf, p, stop);
    if (!child) break;
    children.push(child);
    p = align(p + child.length);
  }
  return { key, value, length, children };
}

function versionStrings(block) {
  const root = parseBlock(block, 0, block.length);
  const out = {};
  for (const info of root?.children || []) {
    if (info.key !== 'StringFileInfo') continue;
    for (const table of info.children) {
      for (const s of table.children) if (s.value.trim() && !out[s.key]) out[s.key] = s.value.trim();
    }
  }
  return out;
}

function readName(exePath) {
  const exe = path.win32.basename(exePath).replace(/\.exe$/i, '');
  let fd = null;
  try {
    fd = fs.openSync(exePath, 'r');
    const block = versionBlock(fd);
    const strings = block ? versionStrings(block) : {};
    const name = [strings.FileDescription, strings.ProductName].find((v) => v && v.length <= 80 && v.toLowerCase() !== `${exe}.exe`.toLowerCase());
    return name || exe;
  } catch {
    return exe;
  } finally {
    if (fd !== null) try { fs.closeSync(fd); } catch {}
  }
}

const cache = new Map();
function programName(exePath) {
  if (typeof exePath !== 'string' || !exePath) return '';
  const key = exePath.toLowerCase();
  if (!cache.has(key)) {
    if (cache.size > 200) cache.clear();
    cache.set(key, readName(exePath));
  }
  return cache.get(key);
}

module.exports = { programName, versionStrings };

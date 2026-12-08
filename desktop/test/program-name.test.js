const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { programName, versionStrings } = require('../program-name');

// Um VS_VERSIONINFO montado à mão: blocos com tamanho, tipo, chave em UTF-16 e filhos.
function block(key, { text = null, children = [] } = {}) {
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  const keyBuf = Buffer.from(`${key}\0`, 'utf16le');
  const value = text === null ? Buffer.alloc(0) : Buffer.from(`${text}\0`, 'utf16le');
  const head = Buffer.alloc(6);
  const body = Buffer.concat([pad(Buffer.concat([head, keyBuf])), pad(value), ...children.map(pad)]);
  body.writeUInt16LE(body.length, 0);
  body.writeUInt16LE(text === null ? 0 : value.length / 2, 2);
  body.writeUInt16LE(text === null ? 0 : 1, 4);
  return body;
}

test('programa: a descrição do arquivo, senão o nome do produto', () => {
  const info = (strings) => block('VS_VERSION_INFO', { children: [block('StringFileInfo', { children: [block('040904b0', {
    children: Object.entries(strings).map(([k, v]) => block(k, { text: v })) })] })] });
  assert.deepEqual(versionStrings(info({ CompanyName: 'Google LLC', FileDescription: 'Google Chrome', ProductName: 'Google Chrome' })),
    { CompanyName: 'Google LLC', FileDescription: 'Google Chrome', ProductName: 'Google Chrome' });
  assert.equal(versionStrings(info({ FileDescription: ' ', ProductName: 'Discord' })).ProductName, 'Discord');
  assert.deepEqual(versionStrings(Buffer.alloc(4)), {});
});

test('programa: lê o .exe de verdade; sem versão ou sem arquivo, o nome do .exe', (t) => {
  assert.equal(programName(''), '');
  assert.equal(programName('C:\\Jogos\\Fortnite.exe'), 'Fortnite');
  const vendor = path.join(__dirname, '..', 'node_modules', 'electron-winstaller', 'vendor');
  if (!fs.existsSync(path.join(vendor, '7z.exe'))) { t.diagnostic('sem os .exe do electron-winstaller'); return; }
  assert.equal(programName(path.join(vendor, '7z.exe')), '7-Zip Console');
  assert.equal(programName(path.join(vendor, 'nuget.exe')), 'NuGet');
  assert.equal(programName(path.join(vendor, 'StubExecutable.exe')), 'StubExecutable');
});

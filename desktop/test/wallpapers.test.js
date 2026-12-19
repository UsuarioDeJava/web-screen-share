const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createWallpapers, catalog, withShim } = require('../wallpapers');

function folder(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-wall-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(dir, ...name.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
  return dir;
}
const project = (p) => JSON.stringify(p);

test('wallpapers: o que roda primeiro, em ordem de nome; cena e aplicativo com o motivo', (t) => {
  const dir = folder(t, {
    'Fogo/project.json': `﻿${project({ type: 'web', title: 'Fogo', preview: 'preview.gif', general: { properties: { cor: { type: 'color', value: '1 0 0' } } } })}`,
    'Fogo/index.html': '<html></html>', 'Fogo/preview.gif': 'GIF',
    'Chuva/project.json': project({ type: 'video', title: 'Chuva', file: 'chuva.mp4' }), 'Chuva/chuva.mp4': '1234567890',
    'Cena/project.json': project({ type: 'scene', title: 'Cena' }),
    'App/project.json': project({ type: 'application', title: 'App' }),
    'Página/index.html': '<p>oi</p>', 'Página/preview.png': 'PNG',
    'wall 10/clip.webm': 'x', 'wall 2/clip.webm': 'y',
    'Vazia/notas.txt': 'nada',
    'solto_novo.mp4': '12345',
    '.oculto/index.html': 'x', 'notas.txt': 'x',
  });
  const items = catalog(dir);
  assert.deepEqual(items.map((i) => i.id), ['Chuva', 'Fogo', 'Página', 'solto_novo.mp4', 'wall 2', 'wall 10', 'App', 'Cena', 'Vazia']);
  const fogo = items.find((i) => i.id === 'Fogo');
  assert.equal(fogo.type, 'web');
  assert.equal(fogo.file, 'wss-wallpaper://local/Fogo/index.html');
  assert.equal(fogo.base, 'wss-wallpaper://local/Fogo/');
  assert.equal(fogo.preview, 'wss-wallpaper://local/Fogo/preview.gif');
  assert.equal(fogo.project.general.properties.cor.value, '1 0 0', 'o project.json salvo com BOM');
  const chuva = items.find((i) => i.id === 'Chuva');
  assert.equal(chuva.size, 10);
  assert.equal(items.find((i) => i.id === 'Página').file, 'wss-wallpaper://local/P%C3%A1gina/index.html');
  assert.equal(items.find((i) => i.id === 'Página').preview, 'wss-wallpaper://local/P%C3%A1gina/preview.png');
  const solto = items.find((i) => i.id === 'solto_novo.mp4');
  assert.equal(solto.title, 'solto novo');
  assert.equal(solto.file, 'wss-wallpaper://local/solto_novo.mp4');
  assert.deepEqual(['App', 'Cena', 'Vazia'].map((id) => items.find((i) => i.id === id).reason), ['application', 'scene', 'unsupported']);
  assert.ok(items.filter((i) => !i.supported).every((i) => !i.file));
  assert.deepEqual(catalog(path.join(dir, 'não existe')), []);
});

test('wallpapers: o protocolo serve só de dentro da pasta, com Range', async (t) => {
  const dir = folder(t, { 'Fogo/index.html': '<html>fogo</html>', 'Fogo/js/app.js': 'x()', 'Chuva/chuva.mp4': '0123456789', 'fora.txt': 'x' });
  const outside = folder(t, { 'segredo.txt': 'não' });
  const w = createWallpapers({ dir });
  const get = (url, headers = {}) => w.protocol(new Request(url, { headers }));
  let res = await get('wss-wallpaper://local/Fogo/index.html');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(await res.text(), '<html>fogo</html>');
  assert.equal(await (await get('wss-wallpaper://local/Fogo/js/app.js')).text(), 'x()');
  res = await get('wss-wallpaper://local/Chuva/chuva.mp4', { range: 'bytes=2-5' });
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('content-range'), 'bytes 2-5/10');
  assert.equal(await res.text(), '2345');
  assert.equal((await get('wss-wallpaper://local/Chuva/chuva.mp4', { range: 'bytes=50-' })).status, 416);
  for (const url of ['wss-wallpaper://local/Fogo/%2E%2E/%2E%2E/x', `wss-wallpaper://local/..%2F..%2F${encodeURIComponent(outside)}`, 'wss-wallpaper://local/Fogo',
    'wss-wallpaper://local/', 'wss-wallpaper://local/Fogo/nada.html', 'wss-wallpaper://outro/Fogo/index.html']) {
    assert.equal((await get(url)).status, 404, url);
  }
  // Um atalho de dentro da pasta para fora dela: não.
  try { fs.symlinkSync(outside, path.join(dir, 'link')); } catch { return; }
  assert.equal((await get('wss-wallpaper://local/link/segredo.txt')).status, 404);
});

test('wallpapers: a página do wallpaper pelo frame, com a API do Wallpaper Engine no começo', async (t) => {
  const latin = Buffer.from('<!doctype html><html><head><title>Ca\xe7a</title></head><body>\xe1</body></html>', 'latin1');
  const dir = folder(t, { 'Fogo/index.html': '<!DOCTYPE html><html lang="pt"><head><meta charset="utf-8"></head><body>fogo é</body></html>',
    'Fogo/js/app.js': 'x()', 'Fogo/outra.htm': 'sem nada', 'Velho/index.html': latin });
  const w = createWallpapers({ dir });
  const get = (url, init = {}) => w.protocol(new Request(url, init));
  let res = await get('wss-wallpaper://frame/local/Fogo/index.html');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  let html = await res.text();
  assert.ok(html.startsWith('<!DOCTYPE html><html lang="pt"><head><script>'), html.slice(0, 80));
  assert.ok(html.endsWith('</script><meta charset="utf-8"></head><body>fogo é</body></html>'));
  assert.match(html, /wallpaperRegisterAudioListener/);
  assert.doesNotMatch(html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')), /<\/script|[^\x00-\x7f]/, 'o script inteiro em ASCII, sem fechar antes da hora');
  assert.equal(Number(res.headers.get('content-length')), Buffer.byteLength(html));
  // Os outros arquivos pelo frame, como estão.
  assert.equal(await (await get('wss-wallpaper://frame/local/Fogo/js/app.js')).text(), 'x()');
  assert.match(await (await get('wss-wallpaper://frame/local/Fogo/outra.htm')).text(), /^<script>[\s\S]*<\/script>sem nada$/);
  // Outra codificação: só os bytes onde o script entra mudam.
  const old = Buffer.from(await (await get('wss-wallpaper://frame/local/Velho/index.html')).arrayBuffer());
  const at = old.indexOf('<script>');
  assert.equal(at, latin.indexOf('<title>'));
  assert.deepEqual(Buffer.concat([old.subarray(0, at), old.subarray(old.indexOf('</script>') + 9)]), latin);
  // UTF-16 com a marca: pelo texto.
  const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('<html><head></head>oi</html>', 'utf16le')]);
  const out16 = withShim(u16);
  assert.match(out16.toString('utf16le', 2), /^<html><head><script>[\s\S]*<\/script><\/head>oi<\/html>$/);
  // Só de dentro da pasta, e o local continua sem o script.
  for (const url of ['wss-wallpaper://frame/local/Fogo/%2E%2E/%2E%2E/x', 'wss-wallpaper://frame/Fogo/index.html', 'wss-wallpaper://frame/local/', 'wss-wallpaper://frame/builtin/index.html']) {
    assert.equal((await get(url)).status, 404, url);
  }
  html = await (await get('wss-wallpaper://local/Fogo/index.html')).text();
  assert.doesNotMatch(html, /<script>/);
  res = await get('wss-wallpaper://frame/local/Fogo/index.html', { method: 'HEAD' });
  assert.equal(res.status, 200);
});

test('wallpapers: arquivos das opções, só os escolhidos', async (t) => {
  const dir = folder(t, {});
  const pics = folder(t, { 'a.jpg': 'A', 'b.png': 'B', 'c.txt': 'C', 'sub/d.jpg': 'D', 'clip.mp4': 'V' });
  let saved = [];
  const w = createWallpapers({ dir, picks: { get: () => saved, set: (list) => { saved = list; } } });
  const fetchPick = (file) => w.protocol(new Request(w.pickUrl(file)));
  assert.equal((await fetchPick(path.join(pics, 'a.jpg'))).status, 404, 'nada escolhido ainda');
  const picked = w.addPick(path.join(pics, 'a.jpg'), 'file');
  assert.equal(picked, path.resolve(pics, 'a.jpg').replace(/\\/g, '/'));
  assert.equal(await (await fetchPick(path.join(pics, 'a.jpg'))).text(), 'A');
  assert.equal((await fetchPick(path.join(pics, 'b.png'))).status, 404, 'o vizinho não');
  w.addPick(pics, 'directory');
  assert.equal(await (await fetchPick(path.join(pics, 'b.png'))).text(), 'B', 'na pasta escolhida: as imagens');
  assert.equal(await (await fetchPick(path.join(pics, 'clip.mp4'))).text(), 'V', 'e os vídeos');
  assert.equal((await fetchPick(path.join(pics, 'c.txt'))).status, 404, 'o resto não');
  assert.equal((await fetchPick(path.join(pics, 'sub', 'd.jpg'))).status, 404, 'nem o que está em subpastas');
  const list = w.folder(pics).map((f) => path.basename(f));
  assert.deepEqual(list, ['a.jpg', 'b.png', 'clip.mp4']);
  assert.equal(w.folder(path.join(pics, 'sub')), null, 'pasta que não foi escolhida');
  for (let i = 0; i < 120; i += 1) w.addPick(path.join(pics, `x${i}.jpg`), 'file');
  assert.equal(saved.length, 100, 'até 100 escolhas guardadas');
});

test('ações de wallpaper da sala', () => {
  const { validateRoomAction } = require('../room-settings');
  for (const type of ['wallpaper-list', 'wallpaper-folder', 'wallpaper-customize']) assert.deepEqual(validateRoomAction({ type, extra: 1 }), { type });
  assert.deepEqual(validateRoomAction({ type: 'wallpaper-use', id: null }), { type: 'wallpaper-use', id: null });
  assert.deepEqual(validateRoomAction({ type: 'wallpaper-use', id: 'Ondas (azul).mp4' }), { type: 'wallpaper-use', id: 'Ondas (azul).mp4' });
  for (const id of ['', '..', '.', 'a/b', 'a\\b', 'a\0', 'x'.repeat(256), 5]) assert.throws(() => validateRoomAction({ type: 'wallpaper-use', id }), /Configuração inválida/);
});

test('os wallpapers que vêm com o app', async () => {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-wp-user-'));
  const builtinDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-wp-builtin-'));
  fs.mkdirSync(path.join(builtinDir, 'palco', 'js'), { recursive: true });
  fs.writeFileSync(path.join(builtinDir, 'palco', 'project.json'), JSON.stringify({ title: 'Palco', type: 'web', file: 'index.html', preview: 'preview.png' }));
  fs.writeFileSync(path.join(builtinDir, 'palco', 'index.html'), '<p>palco</p>');
  fs.writeFileSync(path.join(builtinDir, 'palco', 'js', 'a.js'), 'x');
  fs.writeFileSync(path.join(builtinDir, 'README.md'), '# leia');
  fs.writeFileSync(path.join(builtinDir, 'segredo.txt'), 'nao');
  fs.mkdirSync(path.join(user, 'meu'));
  fs.writeFileSync(path.join(user, 'meu', 'index.html'), '<p>meu</p>');
  const wp = createWallpapers({ dir: user, builtinDir });
  const items = wp.catalog();
  assert.deepEqual(items.map((i) => i.id), ['meu', 'wss:palco']);
  const palco = items[1];
  assert.equal(palco.builtin, true);
  assert.equal(palco.title, 'Palco');
  assert.equal(palco.file, 'wss-wallpaper://builtin/palco/index.html');
  assert.equal(palco.base, 'wss-wallpaper://builtin/palco/');
  assert.equal(palco.preview, 'wss-wallpaper://builtin/palco/preview.png');
  const get = (url) => wp.protocol(new Request(url));
  assert.equal(await (await get('wss-wallpaper://builtin/palco/js/a.js')).text(), 'x');
  for (const bad of ['wss-wallpaper://builtin/palco/..%2fsegredo.txt', 'wss-wallpaper://builtin/%2e%2e/segredo.txt', 'wss-wallpaper://local/..%2f' + encodeURIComponent(path.basename(builtinDir)) + '/segredo.txt']) {
    assert.equal((await get(bad)).status, 404, bad);
  }
  assert.equal((await get('wss-wallpaper://local/palco/index.html')).status, 404, 'a pasta de dados não alcança os do app');
});

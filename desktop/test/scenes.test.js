// Cenas das transmissões (estilo OBS): o formato e as mudanças (public/js/scene-model.js) e o
// servidor de ponta a ponta: a cena no ar chegando na sala, moderadores entrando e saindo, a
// imagem da cena e tudo voltando depois de o servidor reiniciar.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const M = require('../../public/js/scene-model');
const ioClient = require('../../node_modules/socket.io/client-dist/socket.io.js');

const ROOT = path.resolve(__dirname, '..', '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('modelo: camadas limpas (limites, tipos, imagem só do servidor)', () => {
  const text = M.cleanLayer({ type: 'text', text: 'Olá', size: 9999, color: '#FF00AA', x: 9, font: 'comic', enter: 'voar' });
  assert.equal(text.size, 400);
  assert.equal(text.color, '#ff00aa');
  assert.equal(text.x, 2);
  assert.equal(text.font, 'sans');
  assert.equal(text.enter, 'fade');
  assert.equal(text.name, 'Olá');
  assert.equal(M.cleanLayer({ type: 'image', src: 'https://fora.com/x.png' }), null);
  assert.equal(M.cleanLayer({ type: 'image', src: '/scene-asset/../segredo.png' }), null);
  const image = M.cleanLayer({ type: 'image', src: '/scene-asset/0123456789abcdef0123456789abcdef.webp', ar: 0, w: 5 });
  assert.equal(image.ar, 0.02);
  assert.equal(image.w, 3);
  assert.equal(M.cleanLayer({ type: 'script' }), null);
  assert.equal(M.cleanLayer({ type: 'clock', tz: 'Nao/Existe' }).tz, 'America/Sao_Paulo');
  const shape = M.cleanLayer({ type: 'shape', fill2: 'nada', text: 'some' });
  assert.equal(shape.fill2, '');
  assert.equal(shape.text, undefined);
});

test('modelo: mudanças, limites e moderadores só pela dona', () => {
  const doc = M.cleanDoc(null);
  const scene = doc.scenes[0].id;
  const add = M.apply(doc, { t: 'layer:add', scene, layer: { type: 'text', text: 'A' } });
  assert.equal(add.t, 'layer:add');
  const set = M.apply(doc, { t: 'layer:set', scene, id: add.layer.id, patch: { type: 'image', x: 0.1, id: 'outro' } });
  assert.equal(set.layer.type, 'text', 'o tipo não muda');
  assert.equal(set.layer.id, add.layer.id);
  assert.equal(set.layer.x, 0.1);
  for (let i = 1; i < M.LIMITS.layers; i += 1) M.apply(doc, { t: 'layer:add', scene, layer: { type: 'shape' } });
  assert.match(M.apply(doc, { t: 'layer:add', scene, layer: { type: 'shape' } }).error, /até 60 camadas/);
  assert.match(M.apply(doc, { t: 'scene:del', scene }).error, /última cena/);
  const second = M.apply(doc, { t: 'scene:add', data: { name: 'Intervalo', layers: [{ type: 'text', text: 'Já volto' }] } });
  assert.equal(doc.scenes.length, 2);
  assert.equal(M.apply(doc, { t: 'scene:live', scene: second.data.id }).scene, second.data.id);
  assert.equal(M.liveScene(doc).name, 'Intervalo');
  M.apply(doc, { t: 'scene:del', scene: second.data.id });
  assert.equal(doc.active, null, 'apagar a cena no ar tira do ar');
  assert.match(M.apply(doc, { t: 'mods:add', mod: { key: 'n:bia', name: 'Bia' } }).error, /Só quem transmite/);
  assert.equal(M.apply(doc, { t: 'mods:add', mod: { key: 'n:bia', name: 'Bia' } }, { owner: true }).t, 'mods:add');
  assert.deepEqual(doc.mods, [{ key: 'n:bia', name: 'Bia' }]);
  // O resultado aplicado do outro lado deixa igual.
  const copy = JSON.parse(JSON.stringify(doc));
  const order = M.apply(doc, { t: 'layer:order', scene, ids: [...doc.scenes[0].layers.map((l) => l.id)].reverse() });
  M.applyResult(copy, order);
  assert.deepEqual(copy.scenes[0].layers.map((l) => l.id), doc.scenes[0].layers.map((l) => l.id));
});

test('modelo: relógio, contagem regressiva e cronômetro', () => {
  const now = Date.UTC(2026, 11, 4, 18, 30, 5);
  assert.equal(M.liveText(M.cleanLayer({ type: 'clock', format: 'hm', tz: 'UTC' }), now, 0), '18:30');
  assert.equal(M.liveText(M.cleanLayer({ type: 'clock', format: 'hms', tz: 'America/Sao_Paulo' }), now, 0), '15:30:05');
  const countdown = M.cleanLayer({ type: 'timer', mode: 'countdown', target: now + 90500, done: 'Começou!' });
  assert.equal(M.liveText(countdown, now, 0), '01:31');
  assert.equal(M.liveText(countdown, now + 100000, 0), 'Começou!');
  assert.equal(M.liveText(M.cleanLayer({ type: 'timer', mode: 'live' }), now, now - 3723000), '1:02:03');
  const watch = M.cleanLayer({ type: 'timer', mode: 'stopwatch', acc: 5000, run: true, start: now - 10000 });
  assert.equal(M.liveText(watch, now, 0), '00:15');
});

// ---------- servidor ----------
let server, base, dataDir;
const sockets = [];
async function start(extra = {}) {
  const port = 20000 + Math.floor(Math.random() * 20000);
  base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(port), DATA_DIR: dataDir, ROOM_COOKIE_SECURE: '0', MEDIAMTX_WEBRTC_URL: '', MEDIAMTX_API_URL: '', LOCAL_TURN_SECRET: '', ...extra } });
  let out = '';
  server.stdout.on('data', (d) => { out += d; });
  for (let i = 0; i < 100 && !/Servidor rodando/.test(out); i++) await sleep(50);
  assert.match(out, /Servidor rodando/);
}
async function stop() {
  for (const c of sockets.splice(0)) c.close();
  await new Promise((resolve) => { server.once('exit', resolve); server.kill('SIGTERM'); });
}
const ask = (c, event, data) => new Promise((resolve) => c.emit(event, data, resolve));
async function join(name) {
  const c = ioClient(base, { transports: ['websocket'], forceNew: true, reconnection: false });
  c.events = [];
  c.onAny((event, ...args) => c.events.push({ event, data: args[0] }));
  sockets.push(c);
  await new Promise((r) => c.on('connect', r));
  const res = await ask(c, 'join', { name, clientId: `${name}-id` });
  assert.ok(res && res.me, JSON.stringify(res));
  assert.equal(res.scenes, 1);
  c.me = res.me;
  return c;
}
const until = async (check, label, ms = 3000) => {
  for (let t = 0; t < ms; t += 25) { if (check()) return; await sleep(25); }
  assert.fail(`esperando: ${label}`);
};
const last = (c, event) => c.events.filter((e) => e.event === event).at(-1)?.data;

before(() => { dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-scenes-')); });
after(async () => {
  if (server && server.exitCode === null) await stop();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('servidor: a cena no ar, moderadores, a imagem e o arquivo', async () => {
  await start();
  const ana = await join('Ana');
  const bia = await join('Bia');
  const caio = await join('Caio');
  ana.emit('share', true);
  const open = await ask(ana, 'scene:open', {});
  assert.ok(open.ok, JSON.stringify(open));
  assert.equal(open.owner.self, true);
  const scene = open.doc.scenes[0].id;
  // A Bia ainda não pode.
  assert.match((await ask(bia, 'scene:open', { owner: ana.me.id })).error, /Só quem transmite e os moderadores/);
  const added = await ask(ana, 'scene:op', { key: open.key, op: { t: 'layer:add', scene, layer: { type: 'text', text: 'Bem-vindos' } } });
  assert.ok(added.ok);
  assert.ok((await ask(ana, 'scene:op', { key: open.key, op: { t: 'scene:live', scene } })).ok);
  await until(() => last(caio, 'scene:live')?.layers?.length === 1, 'a sala recebe a cena no ar');
  assert.equal(last(caio, 'scene:live').owner, ana.me.id);
  assert.equal(last(caio, 'scene:live').layers[0].text, 'Bem-vindos');
  // Moderador: a Bia (pelo id dela na sala).
  const mod = await ask(ana, 'scene:op', { key: open.key, op: { t: 'mods:add', user: bia.me.id } });
  assert.deepEqual(mod.op.mod, { key: 'n:bia', name: 'Bia' });
  await until(() => last(bia, 'scene:access')?.owners?.includes(ana.me.id), 'a Bia fica sabendo');
  assert.ok(!(last(caio, 'scene:access')?.owners || []).length, 'o Caio não');
  const biaOpen = await ask(bia, 'scene:open', { owner: ana.me.id });
  assert.ok(biaOpen.ok);
  assert.equal(biaOpen.owner.self, false);
  assert.match((await ask(bia, 'scene:op', { key: biaOpen.key, op: { t: 'mods:add', user: caio.me.id } })).error, /Só quem transmite/);
  const edit = await ask(bia, 'scene:op', { key: biaOpen.key, op: { t: 'layer:set', scene, id: added.op.layer.id, patch: { text: 'Oi da Bia' } } });
  assert.ok(edit.ok);
  await until(() => ana.events.some((e) => e.event === 'scene:op' && e.data.by === 'Bia'), 'a Ana vê a mudança da Bia');
  await until(() => last(caio, 'scene:live')?.layers?.[0]?.text === 'Oi da Bia', 'a sala vê a mudança');
  // Imagem da cena: autorização, envio por HTTP e o endereço público.
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000002000000010806000000f478d4fa0000000d49444154789c63f8cfc0f01f0005fe02fe8f7ec7e10000000049454e44ae426082', 'hex');
  const permit = await ask(bia, 'asset:permit', 'scene');
  assert.ok(permit.ok, JSON.stringify(permit));
  const up = await (await fetch(`${base}${permit.url}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${permit.token}` }, body: png })).json();
  assert.match(up.url, /^\/scene-asset\/[a-f0-9]{32}\.png$/);
  assert.equal(up.width, 2);
  assert.equal(up.height, 1);
  const got = await fetch(`${base}${up.url}`);
  assert.equal(got.status, 200);
  assert.match(got.headers.get('cache-control'), /immutable/);
  assert.match((await ask(caio, 'asset:permit', 'scene')).error, /Abra a cena/);
  assert.ok((await ask(ana, 'scene:op', { key: open.key, op: { t: 'layer:add', scene, layer: { type: 'image', src: up.url, ar: 2 } } })).ok);
  // Tirar a Bia: o editor dela fecha.
  assert.ok((await ask(ana, 'scene:op', { key: open.key, op: { t: 'mods:del', key: 'n:bia' } })).ok);
  await until(() => bia.events.some((e) => e.event === 'scene:closed'), 'o editor da Bia fecha');
  assert.ok((await ask(bia, 'scene:op', { key: biaOpen.key, op: { t: 'layer:del', scene, id: added.op.layer.id } })).closed);
  await until(() => !last(bia, 'scene:access').owners.length, 'o botão some');
  // O servidor reinicia: a cena e o arquivo da imagem continuam.
  await stop();
  await start();
  const caio2 = await join('Caio');
  const ana2 = await join('Ana');
  await until(() => last(caio2, 'scene:live')?.owner === ana2.me.id && last(caio2, 'scene:live').layers.length === 2, 'a cena volta depois de reiniciar');
  assert.equal((await fetch(`${base}${up.url}`)).status, 200);
  await stop();
});

test('modelo: página da web só https, corte da imagem e bot de moderador', () => {
  const web = M.cleanLayer({ type: 'web', url: ' https://exemplo.com/chat?canal=a ', zoom: 9 });
  assert.equal(web.url, 'https://exemplo.com/chat?canal=a');
  assert.equal(web.zoom, 3);
  assert.equal(web.name, 'exemplo.com');
  for (const bad of ['http://exemplo.com', 'javascript:alert(1)', 'https://user:senha@exemplo.com', 'data:text/html,oi']) assert.equal(M.cleanLayer({ type: 'web', url: bad }).url, '', bad);
  const img = M.cleanLayer({ type: 'image', src: '/scene-asset/0123456789abcdef0123456789abcdef.png', cropL: 0.7, cropR: 0.7, cropT: -1, cropB: 2 });
  assert.equal(img.cropL, 0.7);
  assert.ok(Math.abs(img.cropR - 0.25) < 1e-9, 'sobra pelo menos 5% da largura');
  assert.equal(img.cropT, 0);
  assert.equal(img.cropB, 0.95);
  const doc = M.cleanDoc({ mods: [{ key: 'b:abc123', name: 'Placar' }, { key: 'x:nada', name: 'X' }] });
  assert.deepEqual(doc.mods, [{ key: 'b:abc123', name: 'Placar' }]);
});

test('servidor: bot moderador muda texto, imagem, endereço e visibilidade da cena', async (t) => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-scenes-bot-')); // sem as cenas do teste de cima
  await start({ ADMIN_PASSWORD: 'segredo123' });
  let bot = null;
  t.after(async () => { await bot?.close(); if (server.exitCode === null) await stop(); });
  let cookie = '';
  const admin = async (action, body) => {
    const res = await fetch(`${base}/admin/api/${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1', cookie }, body: JSON.stringify(body) });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return res.json();
  };
  assert.ok((await admin('login', { password: 'segredo123' })).ok);
  const { token } = await admin('bot-create', { name: 'Placar' });
  const ana = await join('Ana');
  const caio = await join('Caio');
  const { WssBot } = require('../../bots/wss-bot');
  bot = new WssBot({ server: base, token });
  const me = await bot.connect();
  ana.emit('share', true);
  const open = await ask(ana, 'scene:open', {});
  const scene = open.doc.scenes[0].id;
  const add = async (layer) => (await ask(ana, 'scene:op', { key: open.key, op: { t: 'layer:add', scene, layer } })).op.layer;
  const score = await add({ type: 'text', text: '0 x 0', name: 'Placar' });
  await add({ type: 'web', name: 'Chat', url: 'https://exemplo.com/a' });
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000002000000010806000000f478d4fa0000000d49444154789c63f8cfc0f01f0005fe02fe8f7ec7e10000000049454e44ae426082', 'hex');
  assert.ok((await ask(ana, 'scene:op', { key: open.key, op: { t: 'scene:live', scene } })).ok);

  // Sem ser moderador, nada.
  assert.match((await bot.sceneLayer('Ana', 'Placar', { text: '1 x 0' })).error, /não é moderador/);
  assert.match((await bot.sceneImage(png)).error, /não é moderador/);
  // A Ana põe o bot de moderador (ele aparece com a chave do bot).
  const mod = await ask(ana, 'scene:op', { key: open.key, op: { t: 'mods:add', user: me.id } });
  assert.match(mod.op.mod.key, /^b:/);
  const list = await bot.scenes();
  assert.equal(list.owners.length, 1);
  assert.equal(list.owners[0].name, 'Ana');
  assert.deepEqual(list.owners[0].scenes[0].layers.map((l) => l.name), ['Placar', 'Chat']);

  // Texto: a sala vê na hora; o editor da Ana recebe a mudança com o nome do bot.
  const res = await bot.sceneLayer('ana', 'placar', { text: '1 x 0' });
  assert.equal(res.layer.text, '1 x 0');
  await until(() => last(caio, 'scene:live')?.layers?.find((l) => l.id === score.id)?.text === '1 x 0', 'a sala vê o placar novo');
  assert.ok(ana.events.some((e) => e.event === 'scene:op' && e.data.by === me.name));
  assert.equal((await bot.sceneLayer('Ana', 'Placar', { visible: false })).layer.visible, false);
  // Imagem: o bot manda e troca; só imagens do servidor.
  const up = await bot.sceneImage(png);
  assert.match(up.url, /^\/scene-asset\/[a-f0-9]{32}\.png$/);
  const pic = await add({ type: 'image', name: 'Logo', src: up.url, ar: 2 });
  assert.match((await bot.sceneLayer('Ana', 'Logo', { src: '/scene-asset/' + 'f'.repeat(32) + '.png' })).error, /Imagem não encontrada/);
  assert.equal((await bot.sceneLayer('Ana', pic.id, { src: up.url })).layer.src, up.url);
  // Página da web: só https.
  assert.match((await bot.sceneLayer('Ana', 'Chat', { url: 'http://exemplo.com' })).error, /https/);
  assert.equal((await bot.sceneLayer('Ana', 'Chat', { url: 'https://exemplo.com/b' })).layer.url, 'https://exemplo.com/b');
  assert.match((await bot.sceneLayer('Ana', 'Placar', { url: 'https://x.com' })).error, /página da web/);
  assert.match((await bot.sceneLayer('Caio', 'Placar', { text: 'x' })).error, /não é moderador/);
  // Tirou o bot: acabou.
  assert.ok((await ask(ana, 'scene:op', { key: open.key, op: { t: 'mods:del', key: mod.op.mod.key } })).ok);
  assert.match((await bot.sceneLayer('Ana', 'Placar', { text: '2 x 0' })).error, /não é moderador/);
});

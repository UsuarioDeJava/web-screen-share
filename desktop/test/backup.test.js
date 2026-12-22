// Backup do painel: baixar e restaurar de verdade (contas, conversas, canais e arquivos) e
// recusar o que não é um backup.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Writable, Readable } = require('node:stream');
const { createBackup, applyRestore } = require('../../server/backup');
const { createRoomServer } = require('./helpers/room-server.cjs');

const closing = [];
after(async () => { for (const f of closing) await f(); });
const temp = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-backup-')); closing.push(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const sink = () => { const chunks = []; const s = new Writable({ write(c, _e, done) { chunks.push(c); done(); } }); s.result = () => Buffer.concat(chunks); return s; };
const partsIn = (dir) => ({ 'rooms.json': { path: path.join(dir, 'rooms.json') }, 'chat-archive': { path: path.join(dir, 'chat-archive'), dir: true }, 'chat-files': { path: path.join(dir, 'chat-files'), dir: true, uploads: true } });

test('ida e volta: volta igual, com arquivo grande, e o que estava antes fica guardado', async () => {
  const from = temp(), to = temp();
  const big = Buffer.alloc(5 * 1024 * 1024 + 321); for (let i = 0; i < big.length; i += 997) big[i] = i % 251;
  fs.writeFileSync(path.join(from, 'rooms.json'), '{"rooms":[1]}');
  fs.mkdirSync(path.join(from, 'chat-archive', 'f_abc'), { recursive: true });
  fs.writeFileSync(path.join(from, 'chat-archive', 'f_abc', '000000000000001.json'), '{"v":1,"messages":[]}');
  fs.mkdirSync(path.join(from, 'chat-files'));
  fs.writeFileSync(path.join(from, 'chat-files', 'a'.repeat(32)), big);
  fs.writeFileSync(path.join(from, 'chat-files', `${'b'.repeat(32)}.part`), 'pela metade');
  fs.writeFileSync(path.join(from, 'segredo.key'), 'não vai');
  const out = sink();
  await createBackup({ dir: from, parts: partsIn(from), version: '9' }).write(out, { uploads: true });
  fs.writeFileSync(path.join(to, 'rooms.json'), '{"rooms":["antiga"]}');
  fs.mkdirSync(path.join(to, 'chat-archive', 'f_velho'), { recursive: true });
  const target = createBackup({ dir: to, parts: partsIn(to) });
  assert.match(target.commit().error, /Envie/);
  const got = await target.receive(Readable.from([out.result()]));
  assert.deepEqual([got.ok, got.version, got.uploads, got.files], [true, '9', true, 3]);
  assert.equal(fs.readFileSync(path.join(to, 'rooms.json'), 'utf8'), '{"rooms":["antiga"]}', 'nada muda antes de confirmar');
  assert.equal(applyRestore({ dir: to, parts: partsIn(to), log() {} }), false, 'sem confirmar, a partida descarta');
  await target.receive(Readable.from([out.result()]));
  assert.deepEqual(target.commit(), { ok: true });
  assert.equal(applyRestore({ dir: to, parts: partsIn(to), log() {} }), true);
  assert.equal(fs.readFileSync(path.join(to, 'rooms.json'), 'utf8'), '{"rooms":[1]}');
  assert.deepEqual(fs.readFileSync(path.join(to, 'chat-files', 'a'.repeat(32))), big);
  assert.deepEqual(fs.readdirSync(path.join(to, 'chat-archive')), ['f_abc'], 'a pasta é a do backup');
  assert.equal(fs.readFileSync(path.join(to, 'before-restore', 'rooms.json'), 'utf8'), '{"rooms":["antiga"]}');
  assert.equal(fs.existsSync(path.join(to, '.restore')), false);
  assert.equal(fs.existsSync(path.join(to, 'segredo.key')), false);
});

test('recusa: outro arquivo, cortado, nome fora das partes e JSON quebrado', async () => {
  const from = temp(), to = temp();
  fs.writeFileSync(path.join(from, 'rooms.json'), JSON.stringify({ rooms: [], fill: 'x'.repeat(3000) }));
  const out = sink();
  await createBackup({ dir: from, parts: partsIn(from) }).write(out);
  const good = zlib.gunzipSync(out.result());
  const target = createBackup({ dir: to, parts: partsIn(to) });
  const refuse = async (buf, why) => { assert.match((await target.receive(Readable.from([buf]))).error || '', /não é um backup/, why); assert.equal(fs.existsSync(path.join(to, '.restore')), false, why); };
  await refuse(Buffer.from('isto não é um backup'), 'texto');
  await refuse(zlib.gzipSync(Buffer.from('x'.repeat(5000))), 'gzip de outra coisa');
  await refuse(out.result().subarray(0, out.result().length - 200), 'cortado');
  await refuse(zlib.gzipSync(good.subarray(0, good.length - 1024)), 'sem o fim');
  // O nome da segunda entrada trocado (com a conta de conferência refeita).
  const rename = (name) => { const b = Buffer.from(good); const at = 1024; b.fill(0, at, at + 100); b.write(name, at); b.write('        ', at + 148); let sum = 0; for (let i = 0; i < 512; i += 1) sum += b[at + i]; b.write(`${sum.toString(8).padStart(6, '0')}\0 `, at + 148); return zlib.gzipSync(b); };
  assert.equal((await target.receive(Readable.from([rename('rooms.json')]))).ok, true, 'o nome certo passa');
  for (const name of ['../fora.json', '/etc/passwd', 'chat-archive/../../x', 'turn-secret', 'chat-files/a/b/c']) await refuse(rename(name), name);
  const broken = Buffer.from(good); broken.write('{{{{', 1536);
  await refuse(zlib.gzipSync(broken), 'JSON quebrado');
});

test('no servidor: só o dono baixa; restaurar traz contas, conversas e arquivos de volta', async () => {
  const room = await createRoomServer({ accounts: true });
  closing.push(room.close);
  for (const n of ['Ana', 'Bia']) await room.account(n);
  await room.account('Chefe', { admin: true });
  let ana = await room.join('Ana');
  const talk = (await room.ask(ana, 'direct:open', { name: 'Bia' })).talk.id;
  const permit = await room.ask(ana, 'chat:file-permit', { name: 'nota.txt', size: 5 });
  const { file } = await (await fetch(room.base + permit.url, { method: 'POST', headers: { Authorization: `Bearer ${permit.token}` }, body: 'texto' })).json();
  assert.ok((await room.ask(ana, 'chat:send', { room: talk, text: 'guarda isso', files: [file] })).ok);
  assert.equal((await fetch(`${room.base}/admin/api/backup`)).status, 401);
  const res = await room.admin('backup?uploads=1', undefined, true);
  assert.match(res.headers.get('content-disposition'), /wss-backup-\d{4}-\d\d-\d\d\.tar\.gz/);
  const saved = Buffer.from(await res.arrayBuffer());
  // Depois do backup: a Bia some e a conversa muda.
  const { accounts } = await room.admin('state');
  assert.ok((await room.admin('account-delete', { id: accounts.find((a) => a.nick === 'Bia').id })).ok);
  const cookie = room.cookie();
  const send = await fetch(`${room.base}/admin/api/backup-restore`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-WSS-Admin': '1', cookie }, body: saved });
  const checked = await send.json();
  assert.equal(checked.ok, true, JSON.stringify(checked));
  assert.deepEqual(await room.admin('backup-apply', {}), { ok: true, restarting: false }, 'fora do container, quem reinicia é a pessoa');
  await room.restart();
  ana = await room.join('Ana');
  const bia = await room.join('Bia');
  assert.deepEqual(bia.joined.direct.map((t) => [t.name, t.unread]), [['Ana', 1]]);
  const { chat } = await room.ask(bia, 'chat:history', { room: talk });
  assert.deepEqual([chat[0].text, chat[0].files[0].name], ['guarda isso', 'nota.txt']);
  assert.equal(await (await fetch(room.base + chat[0].files[0].url)).text(), 'texto');
  // Conta com administração que não é a do dono: o painel abre, o backup não.
  room.forget();
  assert.ok((await room.admin('login', { nick: 'Chefe', password: 'senha-Chefe' })).ok);
  assert.equal((await room.admin('backup', undefined, true)).status, 403);
  assert.equal((await room.admin('state')).server.backup, false);
});

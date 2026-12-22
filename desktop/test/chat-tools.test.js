// Chat no servidor: apagar, "digitando", arquivos, buscar e abrir em volta de uma mensagem.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRoomServer } = require('./helpers/room-server.cjs');

let room, ana, bia, text;
before(async () => {
  room = await createRoomServer();
  const made = await room.admin('room-create', { name: 'geral-texto', kind: 'text' });
  text = made.room.id;
  ana = await room.join('Ana');
  bia = await room.join('Bia');
});
after(() => room.close());
const send = async (c, data) => { let res; for (let i = 0; i < 40; i++) { res = await room.ask(c, 'chat:send', data); if (!/Aguarde/.test(res.error || '')) break; await room.sleep(260); } assert.ok(res.ok, JSON.stringify(res)); return res.id; };
const history = async (c, data) => (await room.ask(c, 'chat:history', data));
async function upload(c, name, body, { size = body.length } = {}) {
  const permit = await room.ask(c, 'chat:file-permit', { name, size });
  if (permit.error) return permit;
  const res = await fetch(`${room.base}${permit.url}`, { method: 'POST', headers: { Authorization: `Bearer ${permit.token}`, 'Content-Type': 'application/octet-stream' }, body });
  return { status: res.status, ...(await res.json()) };
}

test('apagar: só a própria; some para todos e a resposta fica sem o trecho', async () => {
  const id = await send(ana, 'segredo da Ana');
  const answer = await send(bia, { text: 'resposta', replyTo: id });
  assert.match((await room.ask(bia, 'chat:delete', { id })).error, /suas mensagens/);
  assert.deepEqual(await room.ask(ana, 'chat:delete', { id }), { ok: true });
  const gone = await room.until(() => room.got(bia, 'chat:deleted')[0], 'chat:deleted');
  assert.deepEqual([gone.id, gone.name, gone.room], [id, 'Ana', 'sala']);
  const { chat } = await history(ana, { room: 'sala' });
  assert.equal(chat.some((m) => m.id === id), false);
  const kept = chat.find((m) => m.id === answer);
  assert.deepEqual(kept.replyTo, { id, name: 'Ana', text: '', deleted: true });
  assert.match((await room.ask(ana, 'chat:delete', { id })).error, /não está mais/);
});

test('digitando: vai para os outros, com a sala, e não fica guardado', async () => {
  bia.events.length = 0; ana.events.length = 0;
  ana.emit('chat:typing', { room: text });
  ana.emit('chat:typing', { room: text, on: false });
  await room.until(() => room.got(bia, 'chat:typing').length === 2, 'digitando');
  assert.deepEqual(room.got(bia, 'chat:typing').map((t) => [t.name, t.room, t.on]), [['Ana', text, true], ['Ana', text, false]]);
  assert.equal(room.got(ana, 'chat:typing').length, 0, 'não volta para quem digita');
  ana.emit('chat:typing', { room: 'd_000000000000000000000000' });
  await room.sleep(100);
  assert.equal(room.got(bia, 'chat:typing').length, 2, 'sala que não existe: nada');
});

test('arquivos: sobem, baixam com o nome certo e só abrem os tipos seguros', async () => {
  const body = Buffer.from('conteúdo de teste '.repeat(5000));
  const up = await upload(ana, '../pasta/Relatório "final".zip', body);
  assert.equal(up.status, 200, JSON.stringify(up));
  assert.deepEqual([up.file.name, up.file.size, up.file.kind], ['Relatório _final_.zip', body.length, 'file']);
  const id = await send(ana, { text: '', files: [{ url: up.file.url, name: 'mentira.exe', size: 1 }] });
  const msg = await room.until(() => room.got(bia, 'chat:message').find((m) => m.id === id), 'a mensagem');
  assert.deepEqual(msg.files, [up.file], 'o nome e o tamanho são os do servidor');
  const res = await fetch(room.base + up.file.url);
  assert.equal(res.headers.get('content-type'), 'application/octet-stream');
  assert.match(res.headers.get('content-disposition'), /^attachment; .*filename\*=UTF-8''Relat%C3%B3rio/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), body);
  // Uma página nunca abre como página.
  const html = await upload(ana, 'pagina.html', Buffer.from('<script>alert(1)</script>'));
  assert.equal((await fetch(room.base + html.file.url)).headers.get('content-type'), 'application/octet-stream');
  // Vídeo abre na sala, com pedaços (para avançar); com ?download, baixa.
  const video = await upload(ana, 'clipe.mp4', Buffer.alloc(3000, 7));
  assert.equal(video.file.kind, 'video');
  const part = await fetch(room.base + video.file.url, { headers: { Range: 'bytes=100-199' } });
  assert.deepEqual([part.status, part.headers.get('content-type'), (await part.arrayBuffer()).byteLength], [206, 'video/mp4', 100]);
  assert.match((await fetch(`${room.base}${video.file.url}?download`)).headers.get('content-disposition'), /^attachment/);
});

test('arquivos: limite do painel, tamanho mentiroso, código usado e endereço inventado', async () => {
  assert.ok((await room.admin('settings', { settings: { fileLimitMb: 1 } })).ok);
  assert.match((await upload(ana, 'grande.bin', Buffer.alloc(10), { size: 2 * 1048576 })).error, /1 MB/);
  const permit = await room.ask(ana, 'chat:file-permit', { name: 'a.txt', size: 5 });
  const put = (body) => fetch(room.base + permit.url, { method: 'POST', headers: { Authorization: `Bearer ${permit.token}` }, body });
  assert.equal((await put('muito mais que cinco')).status, 400);
  assert.equal((await put('cinco')).status, 401, 'o código vale uma vez');
  assert.match((await room.ask(ana, 'chat:send', { text: 'x', files: [{ url: `/chat-file/${'a'.repeat(32)}/x.txt` }] })).error, /não chegaram/);
  assert.ok((await room.admin('settings', { settings: { fileLimitMb: 0 } })).ok);
  assert.match((await upload(ana, 'a.txt', Buffer.from('oi'))).error, /desligado/);
  assert.ok((await room.admin('settings', { settings: { fileLimitMb: 100 } })).ok);
  assert.equal(fs.readdirSync(path.join(room.dataDir, 'chat-files')).some((f) => f.endsWith('.part')), false, 'nada pela metade');
});

test('canal de texto: buscar, abrir em volta, voltar para o fim e apagar no histórico em arquivo', async () => {
  // 260 mensagens direto nos arquivos do servidor (mandar uma por uma demoraria).
  await room.stop();
  const file = path.join(room.dataDir, 'chat.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const first = Date.now() - 1e6;
  saved.rooms[text] = Array.from({ length: 260 }, (_, i) => ({ id: first + i, name: i % 2 ? 'Ana' : 'Bia', author: i % 2 ? 'n:ana' : 'n:bia', at: first + i,
    text: i === 20 ? 'A Reunião é às 15h' : `mensagem ${i}`, ...(i === 40 ? { replyTo: { id: first + 21, name: 'Ana', text: 'mensagem 21' } } : {}) }));
  fs.writeFileSync(file, JSON.stringify(saved));
  await room.restart();
  ana = await room.join('Ana'); bia = await room.join('Bia');
  const ids = (page) => page.chat.map((m) => m.id - first);
  const search = async (q, extra) => { const res = await room.ask(ana, 'chat:search', { room: text, q, ...extra }); return { ids: res.results.map((m) => m.id - first), more: res.more }; };
  assert.deepEqual(await search('REUNIAO 15h'), { ids: [20], more: false }, 'sem acento nem maiúscula');
  assert.deepEqual(await search('@ana mensagem 21'), { ids: [221, 219, 217, 215, 213, 211, 121, 21], more: false }, 'de uma pessoa, da mais nova para a mais antiga');
  const page = await search('mensagem');
  assert.deepEqual([page.ids.length, page.ids[0], page.more], [40, 259, true]);
  assert.equal((await search('mensagem', { before: first + page.ids.at(-1) })).ids[0], 219);
  assert.deepEqual((await room.ask(ana, 'chat:search', { room: text, q: '  ' })).results, []);
  // Em volta da mensagem 20 e depois para a frente, sem pular nem repetir, até o fim.
  const around = await history(ana, { room: text, around: first + 20 });
  assert.ok(ids(around).includes(20) && around.newer && !around.more, JSON.stringify([ids(around)[0], around.more, around.newer]));
  let seen = ids(around), next = around;
  while (next.newer) { next = await history(ana, { room: text, after: first + seen.at(-1) }); seen = seen.concat(ids(next)); }
  assert.deepEqual(seen, Array.from({ length: 260 }, (_, i) => i));
  // Apagar uma antiga: some da busca e do arquivo, e a resposta a ela perde o trecho.
  assert.match((await room.ask(bia, 'chat:delete', { room: text, id: first + 21 })).error, /suas mensagens/);
  assert.deepEqual(await room.ask(ana, 'chat:delete', { room: text, id: first + 21 }), { ok: true });
  assert.deepEqual((await search('"mensagem 21"')).ids, []);
  const reply = (await history(ana, { room: text, around: first + 40 })).chat.find((m) => m.id === first + 40);
  assert.deepEqual(reply.replyTo, { id: first + 21, name: 'Ana', text: '', deleted: true });
  await room.restart();
  ana = await room.join('Ana'); bia = await room.join('Bia');
  const again = await history(ana, { room: text, around: first + 22 });
  assert.equal(ids(again).includes(21), false, 'continua apagada depois de reiniciar');
});

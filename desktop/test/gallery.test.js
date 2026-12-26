const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createGallery, fromName } = require('../gallery');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-'));

test('galeria: quem e quando pelo nome, o jogo pela pasta do momento', () => {
  const a = fromName('clip', 'Ana clipe 2026-12-07 10.42.15.mp4', 'Fortnite_07-12-26_10-42');
  assert.deepEqual(a.people, ['Ana']);
  assert.equal(a.game, 'Fortnite');
  assert.equal(new Date(a.savedAt).getHours(), 10);
  const b = fromName('print', 'Bia 2026-12-07 10.42.15 (2).png', '07-12-26_10-42');
  assert.deepEqual(b.people, ['Bia']);
  assert.equal(b.game, '');
  assert.equal(fromName('clip', 'qualquer.mp4', '').savedAt, null);
});

test('galeria: o nome novo dos clipes traz o que aparece, quem e quando', () => {
  const a = fromName('clip', 'Google Chrome_Ana_08-12-26_17-03-48.mp4', 'Fortnite_08-12-26_17-03');
  assert.deepEqual(a.people, ['Ana']);
  assert.equal(a.game, 'Google Chrome');
  assert.equal(new Date(a.savedAt).getFullYear(), 2026);
  assert.equal(new Date(a.savedAt).getSeconds(), 48);
  const b = fromName('clip', 'Bia_08-12-26_17-03-48 (2).mp4', 'Fortnite_08-12-26_17-03');
  assert.deepEqual(b.people, ['Bia']);
  assert.equal(b.game, 'Fortnite');
  assert.deepEqual(fromName('clip', 'Tela-1_Cid_08-12-26_17-03-48.mp4', '').people, ['Cid']);
});

test('galeria: lê as pastas e um nível de subpastas, só vídeos e imagens', async () => {
  const clip = tmp(); const print = tmp(); const data = tmp();
  fs.writeFileSync(path.join(clip, 'Ana clipe 2026-12-07 10.42.15.mp4'), 'a');
  fs.mkdirSync(path.join(clip, 'Fortnite_07-12-26_10-42'));
  fs.writeFileSync(path.join(clip, 'Fortnite_07-12-26_10-42', 'Bia clipe 2026-12-07 10.42.20.mp4'), 'bb');
  fs.mkdirSync(path.join(clip, 'a', 'b'), { recursive: true });
  fs.writeFileSync(path.join(clip, 'a', 'b', 'fundo.mp4'), 'x'); // dois níveis: fora
  fs.writeFileSync(path.join(clip, 'notas.txt'), 'nao');
  fs.writeFileSync(path.join(print, 'Ana 2026-12-07 10.43.00.jpg'), 'jpg');
  const g = createGallery({ dirs: () => ({ clip, print }), dataDir: data });
  const items = await g.list();
  assert.deepEqual(items.map((i) => `${i.kind}:${i.folder}/${i.name}`).sort(), [
    'clip:/Ana clipe 2026-12-07 10.42.15.mp4', 'clip:Fortnite_07-12-26_10-42/Bia clipe 2026-12-07 10.42.20.mp4', 'print:/Ana 2026-12-07 10.43.00.jpg']);
  const bia = items.find((i) => i.people[0] === 'Bia');
  assert.equal(bia.game, 'Fortnite');
  const file = await g.file(bia.id);
  assert.equal(file.size, 2);
  assert.equal(file.type, 'video/mp4');
  assert.equal(await g.file('../../etc/passwd'), null);
  assert.equal(await g.file('0'.repeat(24)), null);
});

test('galeria: o que o app salvou guarda jogo, quem aparece, duração e miniatura', async () => {
  const clip = tmp(); const data = tmp();
  const abs = path.join(clip, 'x.mp4');
  fs.writeFileSync(abs, 'abc');
  const g = createGallery({ dirs: () => ({ clip, print: null }), dataDir: data });
  const id = g.record('clip', abs, { game: 'Valorant', people: ['Cid'], seconds: 30 });
  assert.equal(id, g.idOf('clip', abs));
  assert.equal(g.record('clip', path.join(os.tmpdir(), 'fora.mp4'), {}), null);
  assert.equal(await g.setThumb(id, Buffer.from([1, 2, 3])), false); // não é JPEG
  assert.equal(await g.setThumb(id, Buffer.from([0xff, 0xd8, 0xff, 0xd9])), true);
  const [item] = await g.list();
  assert.equal(item.game, 'Valorant');
  assert.deepEqual(item.people, ['Cid']);
  assert.equal(item.seconds, 30);
  assert.equal(item.thumb, true);
  let trashed = null;
  await g.remove(id, async (file) => { trashed = file; fs.unlinkSync(file); });
  assert.equal(trashed, abs);
  assert.deepEqual(await g.list(), []);
});

test('galeria: pedidos juntos usam a mesma leitura, e a miniatura pronta é achada', async () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createGallery } = require('../gallery');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-'));
  const clips = path.join(root, 'clips');
  const data = path.join(root, 'data');
  fs.mkdirSync(clips); fs.mkdirSync(data);
  for (let i = 0; i < 40; i += 1) fs.writeFileSync(path.join(clips, `Jogo_Ana_01-02-26_10-00-${String(i).padStart(2, '0')}.mp4`), 'x');
  const g = createGallery({ dirs: () => ({ clip: clips, print: null }), dataDir: data });
  const first = await g.list();
  fs.mkdirSync(path.join(data, 'gallery-thumbs'), { recursive: true });
  fs.writeFileSync(path.join(data, 'gallery-thumbs', `${first[0].id}.jpg`), 'jpg');
  g.invalidate();
  const [a, b] = [g.list(), g.list()];
  assert.equal(a, b, 'a mesma leitura');
  const items = await a;
  assert.equal(items.length, 40);
  assert.equal(items.find((i) => i.id === first[0].id).thumb, true);
  assert.equal(items.filter((i) => i.thumb).length, 1);
});

test('galeria: a lista sai da memória na hora e o disco é lido por trás; mudou, avisa', async () => {
  const { createGallery } = require('../gallery');
  const clips = tmp(); const data = tmp();
  fs.writeFileSync(path.join(clips, 'Jogo_Ana_01-02-26_10-00-00.mp4'), 'x');
  let changes = 0;
  const g = createGallery({ dirs: () => ({ clip: clips, print: null }), dataDir: data, rescanMs: 50, onChange: () => { changes += 1; } });
  const first = await g.list();
  assert.equal(first.length, 1);
  fs.writeFileSync(path.join(clips, 'Jogo_Ana_01-02-26_10-00-01.mp4'), 'x');
  // Logo depois: a mesma lista, sem ler o disco.
  assert.equal(await g.list(), first);
  await new Promise((r) => setTimeout(r, 80));
  // Velha: sai da memória e lê por trás; a leitura acha o arquivo novo e avisa.
  assert.equal((await g.list()).length, 1);
  for (let i = 0; i < 50 && !changes; i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(changes >= 1);
  assert.equal((await g.list()).length, 2);
  // O que o app grava lê de novo antes de responder.
  const file = path.join(clips, 'Jogo_Ana_01-02-26_10-00-02.mp4');
  fs.writeFileSync(file, 'x');
  g.record('clip', file, { game: 'Jogo' });
  assert.equal((await g.list()).length, 3);
});

test('galeria: a pasta mudou por fora do app (vigiada): avisa e a lista lê de novo', async () => {
  const { createGallery } = require('../gallery');
  const clips = tmp(); const data = tmp();
  fs.mkdirSync(path.join(clips, 'Momento'));
  fs.writeFileSync(path.join(clips, 'Jogo_Ana_01-02-26_10-00-00.mp4'), 'x');
  let changes = 0;
  const g = createGallery({ dirs: () => ({ clip: clips, print: null }), dataDir: data, rescanMs: 60000, onChange: () => { changes += 1; } });
  assert.equal((await g.list()).length, 1);
  fs.writeFileSync(path.join(clips, 'Momento', 'Jogo_Bia_01-02-26_10-00-05.mp4'), 'x');
  for (let i = 0; i < 300 && !changes; i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(changes >= 1, 'avisou');
  assert.equal((await g.list()).length, 2, 'e a lista tem o novo, dentro da pasta do momento');
});

test('galeria: clipes com voz em pasta própria, na raiz e dentro de um momento; apagar leva a voz e a pasta', async () => {
  const { trimVoice } = require('../gallery');
  const { wav } = require('../../public/js/voice-clip');
  const clips = tmp(); const data = tmp();
  const put = (rel, bytes) => { fs.mkdirSync(path.dirname(path.join(clips, rel)), { recursive: true }); fs.writeFileSync(path.join(clips, rel), bytes); };
  const voz = Buffer.from(wav(new Int16Array(48000).map((_, i) => i % 1000), 48000, { comment: 'Início do vídeo: 2026-12-15T13:24:19.000Z' }));
  put('Fortnite_Ana_15-12-26_13-24-19/Fortnite_Ana_15-12-26_13-24-19.mp4', 'video-a');
  put('Fortnite_Ana_15-12-26_13-24-19/Fortnite_Ana_15-12-26_13-24-19_voz.wav', voz);
  put('Fortnite_15-12-26_13-30/Bia_15-12-26_13-30-02/Bia_15-12-26_13-30-02.mp4', 'video-b');
  put('Fortnite_15-12-26_13-30/Bia_15-12-26_13-30-02/Bia_15-12-26_13-30-02_voz.wav', voz);
  put('Fortnite_15-12-26_13-30/Cid_15-12-26_13-30-02.mp4', 'video-c'); // do jeito antigo, direto no momento
  put('Fortnite_15-12-26_13-30/qualquer/outra.mp4', 'nao'); // pasta qualquer dentro do momento: fora
  const g = createGallery({ dirs: () => ({ clip: clips, print: null }), dataDir: data });
  const list = await g.list();
  const by = Object.fromEntries(list.map((i) => [i.name, i]));
  assert.deepEqual(Object.keys(by).sort(), ['Bia_15-12-26_13-30-02.mp4', 'Cid_15-12-26_13-30-02.mp4', 'Fortnite_Ana_15-12-26_13-24-19.mp4'], 'só os vídeos; a pasta que não é de clipe fica de fora');
  assert.equal(by['Fortnite_Ana_15-12-26_13-24-19.mp4'].folder, '', 'a pasta do clipe na raiz não vira um momento');
  assert.equal(by['Bia_15-12-26_13-30-02.mp4'].folder, 'Fortnite_15-12-26_13-30', 'dentro de um momento, agrupa no momento');
  assert.equal(by['Cid_15-12-26_13-30-02.mp4'].folder, 'Fortnite_15-12-26_13-30');
  assert.equal(by['Fortnite_Ana_15-12-26_13-24-19.mp4'].voice, true);
  assert.equal(by['Bia_15-12-26_13-30-02.mp4'].voice, true);
  assert.equal(by['Cid_15-12-26_13-30-02.mp4'].voice, false);
  assert.equal((await g.file(by['Bia_15-12-26_13-30-02.mp4'].id)).size, 7, 'o arquivo dentro da pasta do clipe abre');
  // A voz de cada clipe (para tocar junto na Galeria): o WAV ao lado; sem voz, nada.
  const biaVoice = await g.file(by['Bia_15-12-26_13-30-02.mp4'].id, 'voice');
  assert.deepEqual([biaVoice.type, biaVoice.size, path.basename(biaVoice.path)], ['audio/wav', voz.length, 'Bia_15-12-26_13-30-02_voz.wav']);
  assert.equal(await g.file(by['Cid_15-12-26_13-30-02.mp4'].id, 'voice'), null);
  // O início do vídeo que o app salvou (alinha os clipes do momento) e o corte que o adianta.
  const biaAbs = path.join(clips, 'Fortnite_15-12-26_13-30/Bia_15-12-26_13-30-02/Bia_15-12-26_13-30-02.mp4');
  const biaId = g.record('clip', biaAbs, { start: 1765805402000.5, seconds: 30 });
  assert.equal((await g.list()).find((i) => i.id === biaId).start, 1765805402000.5);
  g.trimmed(biaId, 10, 2.25);
  assert.equal((await g.list()).find((i) => i.id === biaId).start, 1765805404251, 'cortado a partir de 2,25 s: começa 2,25 s depois');
  assert.equal((await g.list()).find((i) => i.name === 'Cid_15-12-26_13-30-02.mp4').start, null, 'sem o início salvo: null');
  // Cortar o vídeo corta a voz no mesmo trecho, e o início anda junto.
  const bia = path.join(clips, 'Fortnite_15-12-26_13-30/Bia_15-12-26_13-30-02');
  assert.equal(await trimVoice(path.join(bia, 'Bia_15-12-26_13-30-02.mp4'), 0.25, 0.75), true);
  const cut = fs.readFileSync(path.join(bia, 'Bia_15-12-26_13-30-02_voz.wav'));
  const at = cut.indexOf('data');
  assert.equal(cut.readUInt32LE(at + 4), 24000 * 2, 'meio segundo de voz');
  assert.equal(cut.readInt16LE(at + 8), 12000 % 1000, 'começa na amostra de 0,25 s');
  assert.match(cut.toString('utf8'), /2026-12-15T13:24:19\.250Z/, 'o início no comentário anda 0,25 s');
  assert.equal(await trimVoice(path.join(clips, 'Fortnite_15-12-26_13-30/Cid_15-12-26_13-30-02.mp4'), 0, 1), false, 'sem voz, nada');
  // Apagar: o vídeo e a voz vão para a lixeira e a pasta do clipe some.
  const trashed = [];
  const trash = async (file) => { trashed.push(path.relative(clips, file)); fs.rmSync(file); };
  await g.remove(by['Bia_15-12-26_13-30-02.mp4'].id, trash);
  assert.equal(trashed.length, 2);
  assert.equal(fs.existsSync(bia), false, 'a pasta do clipe sumiu');
  assert.equal(fs.existsSync(path.join(clips, 'Fortnite_15-12-26_13-30')), true, 'o momento fica');
  await g.remove(by['Cid_15-12-26_13-30-02.mp4'].id, trash);
  assert.equal(fs.existsSync(path.join(clips, 'Fortnite_15-12-26_13-30')), true, 'apagar um clipe do momento não apaga o momento');
});

test('galeria: um arquivo de voz por pessoa, com o nome de cada uma; cortar, contar o espaço e apagar levam todos', async () => {
  const { trimVoice, voiceFor } = require('../gallery');
  const { wav } = require('../../public/js/voice-clip');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gallery-'));
  const clips = path.join(root, 'clips'), stem = 'Fortnite_Ana_26-12-26_13-24-19', dir = path.join(clips, stem);
  fs.mkdirSync(dir, { recursive: true });
  const used = new Set(), names = ['Zé: "o" <1>', 'Ana', 'ana'], files = names.map((n) => voiceFor(stem, n, used));
  assert.deepEqual(files, [`${stem}_voz_Zé_ _o_ _1_.wav`, `${stem}_voz_Ana.wav`, `${stem}_voz_ana (2).wav`]);
  fs.writeFileSync(path.join(dir, `${stem}.mp4`), 'video');
  files.forEach((f, n) => fs.writeFileSync(path.join(dir, f), wav(new Int16Array(48000).fill(n + 1), 48000, { comment: 'Início do vídeo: 2026-12-26T13:24:19.000Z', artist: names[n] })));
  const g = createGallery({ dirs: () => ({ clip: clips, print: null }), dataDir: path.join(root, 'data') });
  fs.mkdirSync(path.join(root, 'data'), { recursive: true });
  let [clip] = await g.list();
  // Sem o que o app guardou (a pasta veio de outro PC): os nomes dos arquivos.
  assert.deepEqual([clip.voice, [...clip.voices].sort()], [true, ['Ana', 'Zé_ _o_ _1_', 'ana (2)'].sort()]);
  g.record('clip', path.join(dir, `${stem}.mp4`), { seconds: 1, savedAt: 1000, voices: files.map((file, n) => ({ file, name: names[n] })) });
  [clip] = await g.list();
  assert.deepEqual(clip.voices, names, 'na ordem em que foram salvas');
  for (const n of [0, 1, 2]) assert.equal(path.basename((await g.file(clip.id, 'voice', String(n))).path), files[n]);
  assert.equal(await g.file(clip.id, 'voice', 3), null);
  assert.equal(path.basename((await g.file(clip.id, 'voice')).path), files[0], 'sem dizer qual, a primeira');
  assert.equal(await trimVoice(path.join(dir, `${stem}.mp4`), 0.25, 0.75), true);
  for (const [n, f] of files.entries()) {
    const buf = fs.readFileSync(path.join(dir, f)), data = buf.indexOf('data');
    assert.equal(buf.readUInt32LE(data + 4), 48000); assert.equal(buf.readInt16LE(data + 8), n + 1);
    assert.ok(buf.includes(names[n]) && buf.includes('2026-12-26T13:24:19.250Z'));
  }
  const gone = [];
  assert.equal(await g.makeRoom(100, async (f) => { gone.push(path.basename(f)); fs.unlinkSync(f); }), 1, 'as vozes contam no espaço');
  assert.deepEqual(gone.sort(), [`${stem}.mp4`, ...files].sort());
  assert.ok(!fs.existsSync(dir), 'e a pasta some');
});

test('galeria: os outros modelos de nome também dizem o jogo, quem e quando', () => {
  const a = fromName('clip', '2026-12-08_17-03-48_Google Chrome_Ana.mp4', '');
  assert.deepEqual([a.game, a.people, new Date(a.savedAt).getSeconds()], ['Google Chrome', ['Ana'], 48]);
  const b = fromName('print', '2026-12-08_17-03-48_Bia (2).png', '');
  assert.deepEqual([b.game, b.people, new Date(b.savedAt).getDate()], ['', ['Bia'], 8]);
  const c = fromName('clip', 'Counter-Strike 2_2026-12-08_17-03-48.mp4', '');
  assert.deepEqual([c.game, c.people, new Date(c.savedAt).getHours()], ['Counter-Strike 2', [], 17]);
});

test('galeria: o espaço para os clipes tira só os mais antigos que o app salvou', async () => {
  const clip = tmp(), data = tmp(), gone = [];
  const g = createGallery({ dirs: () => ({ clip, print: null }), dataDir: data });
  const trash = async (file) => { gone.push(path.basename(file)); fs.unlinkSync(file); };
  const add = (name, kb, at) => { const abs = path.join(clip, name); fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, Buffer.alloc(kb * 1024)); return at ? g.record('clip', abs, { people: ['Ana'], savedAt: at }) : null; };
  add('da pessoa.mp4', 500); // não foi o app que salvou
  add('velho/velho.mp4', 10, 1000); fs.writeFileSync(path.join(clip, 'velho', 'velho_voz.wav'), Buffer.alloc(30 * 1024)); // com a voz: 40 KB
  add('meio.mp4', 20, 2000);
  const last = add('novo.mp4', 60, 3000);
  assert.equal(await g.makeRoom(0, trash, [last]), 0); // sem limite
  assert.equal(await g.makeRoom(120 * 1024, trash, [last]), 0); // cabe
  assert.equal(await g.makeRoom(90 * 1024, trash, [last]), 1);
  assert.deepEqual(gone, ['velho.mp4', 'velho_voz.wav']);
  assert.equal(await g.makeRoom(10 * 1024, trash, [last]), 1); // o que acabou de salvar fica, mesmo maior que o limite
  assert.deepEqual(fs.readdirSync(clip).sort(), ['da pessoa.mp4', 'novo.mp4']);
  const busy = add('preso.mp4', 50, 1500);
  assert.ok(busy);
  assert.equal(await g.makeRoom(70 * 1024, async () => { throw new Error('em uso'); }, [last]), 0);
  assert.ok(fs.existsSync(path.join(clip, 'preso.mp4')));
});

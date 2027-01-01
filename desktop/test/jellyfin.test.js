// O Jellyfin juntos: a ligação com o servidor da casa (endereço, chave, certificado), a biblioteca, a
// atividade na sala e o vídeo que passa por aqui, com um Jellyfin de mentira.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRoomServer } = require('./helpers/room-server.cjs');
const { createFakeJellyfin, id, KEY } = require('./helpers/fake-jellyfin.cjs');
const { cleanUrl } = require('../../server/jellyfin-client');
const { deviceProfile, parsePlaylist, parseMaster } = require('../../server/jellyfin');
const { readInit, readStart, segmentAt } = require('../../public/js/jellyfin-player');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(30); } return null; };

test('jellyfin: o endereço digitado vira a base', () => {
  assert.equal(cleanUrl('192.168.0.10:8096'), 'http://192.168.0.10:8096');
  assert.equal(cleanUrl(' https://tv.exemplo.com/web/#/home '), 'https://tv.exemplo.com');
  assert.equal(cleanUrl('https://exemplo.com/jellyfin/web/index.html'), 'https://exemplo.com/jellyfin');
  for (const bad of ['', 'file:///etc/passwd', 'javascript:alert(1)', 'http://a:b@c.com', null, 5]) assert.equal(cleanUrl(bad), null, String(bad));
});

test('jellyfin: a lista de trechos e o que o navegador toca', () => {
  assert.deepEqual(parsePlaylist('#EXTM3U\n#EXT-X-MAP:URI="i.mp4?a=1"\n#EXTINF:6.000000, nodesc\n0.mp4\n#EXTINF:2.5,\n1.mp4\n'), { init: 'i.mp4?a=1', urls: ['0.mp4', '1.mp4'], durations: [6, 2.5] });
  assert.deepEqual(parseMaster('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="avc1.1,mp4a.2",RESOLUTION=1x1\nmain.m3u8?x\n'), { codecs: 'avc1.1,mp4a.2', url: 'main.m3u8?x' });
  const plain = deviceProfile([], { bitrate: 1 });
  assert.equal(plain.DirectPlayProfiles.length, 1);
  assert.equal(plain.DirectPlayProfiles[0].VideoCodec, 'h264');
  assert.equal(deviceProfile(['hevc', 'ac3'], { bitrate: 1 }).TranscodingProfiles[0].VideoCodec, 'h264,hevc', 'converte para o H.264, que é o primeiro');
});

test('jellyfin: o tempo de dentro de um trecho, e o som que começa antes do zero', () => {
  const box = (type, ...parts) => { const body = Buffer.concat(parts); const head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8); head.write(type, 4, 'latin1'); return Buffer.concat([head, body]); };
  const u32 = (...n) => { const b = Buffer.alloc(n.length * 4); n.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
  const trak = (n, scale, kind) => box('trak', box('tkhd', u32(0, 0, 0, n)), box('mdia', box('mdhd', u32(0, 0, 0, scale)), box('hdlr', u32(0, 0), Buffer.from(kind))));
  const init = box('moov', trak(1, 16000, 'vide'), trak(2, 48000, 'soun'));
  const exact = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
  const tracks = readInit(exact(init));
  assert.deepEqual([...tracks], [[1, { scale: 16000, video: true }], [2, { scale: 48000, video: false }]]);
  const traf = (n, hi, lo) => box('traf', box('tfhd', u32(0, n)), box('tfdt', u32(0x01000000, hi, lo)));
  const data = exact(box('moof', traf(2, 0xffffffff, 0xfffffc00), traf(1, 0, 16000 * 130)));
  assert.equal(readStart(data, tracks), 130);
  const fixed = Buffer.from(data);
  assert.equal(fixed.readBigUInt64BE(fixed.indexOf('tfdt') + 8), 0n, 'o negativo vira zero');
  const starts = [0, 6, 12, 18];
  assert.deepEqual([0, 5.9, 6, 13, 99].map((t) => segmentAt(starts, t)), [0, 0, 1, 2, 3]);
});

test('jellyfin: na sala, da configuração ao vídeo, sem a chave sair do servidor', async () => {
  const jf = await createFakeJellyfin();
  const room = await createRoomServer();
  try {
    const admin = (action, data) => room.admin(action, data);
    const ana = await room.join('Ana'), bia = await room.join('Bia');
    assert.equal(ana.joined.settings.jellyfin, false);
    assert.match((await room.ask(ana, 'jf:start', {})).error, /não está configurado/);

    assert.match((await admin('jellyfin-connect', { url: jf.url, key: 'chave-errada-0000000' })).error, /não aceitou a chave/);
    const made = await admin('jellyfin-connect', { url: jf.url, key: jf.key });
    assert.ok(made.ok, JSON.stringify(made));
    assert.equal(made.info.ready, false, 'com mais de um usuário, a pessoa escolhe de quem é a biblioteca');
    assert.ok((await admin('jellyfin-options', { user: id(91) })).ok);
    const state = await admin('jellyfin-state', {});
    assert.deepEqual([state.info.ready, state.info.hasKey, state.info.userName], [true, true, 'sala']);
    assert.ok(!JSON.stringify([made, state]).includes(KEY), 'a chave não volta para o painel');
    // Outro endereço pede a chave de novo: senão ela iria para quem o painel mandasse.
    assert.match((await admin('jellyfin-connect', { url: 'http://127.0.0.1:9' })).error, /Digite a chave/);
    assert.ok(await until(() => room.got(ana, 'room:settings').some((m) => (m.data || m).jellyfin === true)), 'a sala fica sabendo');

    const { id: session } = await room.ask(ana, 'jf:start', {});
    const ask = (who, event, data) => room.ask(who, event, { id: session, ...data });
    const home = await ask(ana, 'jf:browse', {});
    assert.deepEqual(home.libraries.map((l) => l.name), ['Filmes', 'Séries'], 'música fica de fora');
    assert.ok(!home.items.some((i) => i.name === 'Escondido'), 'só o que o usuário da sala vê');
    assert.deepEqual((await ask(ana, 'jf:browse', { parent: id(20) })).items.map((i) => i.type), ['season', 'season']);
    const [episode] = (await ask(ana, 'jf:browse', { parent: id(21) })).items;
    assert.deepEqual([episode.name, episode.season, episode.episode], ['Piloto', 1, 1]);
    assert.deepEqual((await ask(ana, 'jf:browse', { search: 'noite' })).items.map((i) => i.name), ['Noite Clara']);
    assert.match((await ask(bia, 'jf:browse', {})).error, /Só quem abriu/);
    assert.match((await ask(bia, 'jf:load', { item: id(10) })).error, /Só quem abriu/);
    assert.match((await ask(ana, 'jf:load', { item: id(30) })).error, /não está mais na biblioteca/);
    assert.match((await ask(ana, 'jf:load', { item: '../Users' })).error, /não está mais na biblioteca/);

    // As capas: só com a assinatura.
    const art = home.items.find((i) => i.art).art;
    assert.equal((await fetch(room.base + art)).headers.get('content-type'), 'image/gif');
    assert.equal((await fetch(room.base + art.replace(/.$/, (c) => (c === '0' ? '1' : '0')))).status, 404);

    // Um que o navegador toca: o arquivo, com pulos.
    assert.ok((await ask(ana, 'jf:load', { item: id(10) })).ok);
    const file = await ask(ana, 'jf:stream', { caps: ['opus', 'inventado'] });
    assert.deepEqual([file.mode, file.duration, file.audio.length, file.subs.map((t) => t.text)], ['file', 40, 2, [true, false]]);
    const part = await fetch(`${room.base}${file.url}/file`, { headers: { Range: 'bytes=3-5' } });
    assert.deepEqual([part.status, part.headers.get('content-range'), await part.text()], [206, 'bytes 3-5/10', '345']);
    assert.match(await (await fetch(`${room.base}${file.url}/sub-3.vtt`)).text(), /Olá da legenda/);
    for (const bad of ['sub-4.vtt', 'sub-9.vtt', '0.mp4', 'index.m3u8', '..%2f..%2fUsers']) assert.equal((await fetch(`${room.base}${file.url}/${bad}`)).status, 404, bad);

    // Um convertido: os trechos. Quem pede igual divide a mesma conversão.
    assert.ok((await ask(ana, 'jf:load', { item: id(11) })).ok);
    assert.equal((await fetch(`${room.base}${file.url}/file`)).status, 404, 'o código do vídeo anterior acaba');
    const before = jf.requests.filter((r) => r.includes('PlaybackInfo')).length;
    const [a, b] = await Promise.all([ask(ana, 'jf:stream', { caps: [] }), ask(bia, 'jf:stream', { caps: [] })]);
    assert.equal(jf.requests.filter((r) => r.includes('PlaybackInfo')).length, before + 1);
    assert.deepEqual([a.mode, a.durations, a.codecs], ['hls', [6, 6, 3], 'avc1.640028,mp4a.40.2']);
    assert.notEqual(a.url, b.url, 'um código por pessoa');
    assert.equal(await (await fetch(`${room.base}${b.url}/1.mp4`)).text(), 'trecho 1');
    assert.equal(await (await fetch(`${room.base}${b.url}/init.mp4`)).text(), 'trecho -1');
    const list = await (await fetch(`${room.base}${a.url}/index.m3u8`)).text();
    assert.match(list, /#EXT-X-MAP:URI="init\.mp4"\n#EXTINF:6\.000000,\n0\.mp4/);

    // Nada do Jellyfin chega à sala: nem a chave, nem o endereço, nem o caminho do arquivo.
    const seen = JSON.stringify([ana.events, bia.events, a, b, file, home, list]);
    for (const secret of [KEY, jf.url.slice(7), 'segredo.mkv', 'play1']) assert.ok(!seen.includes(secret), secret);
    assert.ok(!jf.requests.some((r) => /hls1|main\.m3u8|master|Subtitles/.test(r) && r.includes(KEY)), 'a chave vai no cabeçalho, não no endereço');

    // A Bia sai: o código dela morre na hora; o da Ana segue.
    bia.close();
    assert.ok(await until(async () => (await fetch(`${room.base}${b.url}/1.mp4`)).status === 404));
    assert.equal((await fetch(`${room.base}${a.url}/1.mp4`)).status, 200);
    // Encerrou: a conversão para no Jellyfin.
    assert.ok((await ask(ana, 'jf:stop')).ok);
    assert.equal((await fetch(`${room.base}${a.url}/1.mp4`)).status, 404);
    assert.ok(await until(() => jf.state.stopped.length));

    const saved = path.join(room.dataDir, 'jellyfin.json');
    if (process.platform !== 'win32') assert.equal(fs.statSync(saved).mode & 0o077, 0, 'só o servidor lê o arquivo da chave');
    assert.ok(!room.log().includes(KEY), 'nem para o registro');
    // Sai quando a administração desconecta.
    assert.ok((await admin('jellyfin-remove', {})).ok);
    assert.ok(!fs.existsSync(saved));
  } finally { await room.close(); await jf.close(); }
});

test('jellyfin: pausa de qualquer pessoa, fila aberta, espera de quem assiste e fim do vídeo', async () => {
  const { createJellyfin } = require('../../server/jellyfin');
  const users = new Map(), sent = [], handlers = new Map();
  let clock = 1e6;
  const items = { [id(10)]: { Id: id(10), Type: 'Movie', Name: 'Mar', RunTimeTicks: 1e9 }, [id(11)]: { Id: id(11), Type: 'Movie', Name: 'Noite', RunTimeTicks: 1e9 }, [id(20)]: { Id: id(20), Type: 'Series', Name: 'Série' } };
  const client = { ready: () => true, user: () => id(91), device: () => 'wss', maxMbps: () => 8, request: async () => ({ resume() {} }),
    json: async (route, options) => {
      if (route.startsWith('/Items?')) { const it = items[new URLSearchParams(route.slice(7)).get('ids')]; return { Items: it ? [it] : [] }; }
      client.asked = options.body;
      return { PlaySessionId: 'p', MediaSources: [{ Id: id(10), SupportsDirectPlay: true, RunTimeTicks: 1e9, MediaStreams: [] }] };
    } };
  const jf = createJellyfin({ client, io: { to: () => ({ emit: (event, data) => sent.push({ event, data }) }) }, users, roomKey: (r) => r, allow: () => true, now: () => clock, holdMs: 400, holdAfterFirstMs: 60 });
  const join = (name) => {
    users.set(name, { id: name, name, room: 'sala' });
    jf.attach({ id: name, on: (event, fn) => handlers.set(`${name}:${event}`, fn) });
    return (event, msg = {}) => new Promise((resolve) => handlers.get(`${name}:${event}`)({ id: session, ...msg }, resolve));
  };
  let session = null;
  const ana = join('Ana'), bia = join('Bia');
  const last = () => sent.filter((m) => m.event === 'jf:state').at(-1).data;
  session = (await ana('jf:start')).id;
  assert.match((await ana('jf:load', { item: id(20) })).error, /não está mais na biblioteca/, 'uma série não toca: só os episódios');
  assert.match((await bia('jf:load', { item: id(10), queue: true })).error, /Só quem abriu/);
  await ana('jf:options', { openQueue: true });
  assert.ok((await bia('jf:load', { item: id(10), queue: true })).ok, 'com a fila aberta e nada tocando, começa');
  assert.match((await bia('jf:load', { item: id(11) })).error, /Só quem abriu/, 'mas não troca o vídeo');
  // Parado no começo até os dois terem o que tocar.
  assert.equal((await ana('jf:stream', { caps: [], mbps: 20 })).mode, 'file');
  assert.equal(client.asked.MaxStreamingBitrate, 8e6, 'não passa do limite do painel');
  await bia('jf:stream', { caps: [] });
  clock += 3000;
  await ana('jf:ready', { seq: last().seq });
  assert.deepEqual([last().hold, last().pos], [true, 0]);
  await bia('jf:ready', { seq: last().seq });
  assert.deepEqual([last().hold, last().pos, last().at], [false, 0, clock], 'o relógio só anda com os dois prontos');
  clock += 10000;
  await bia('jf:pause', { pos: 9.5 });
  assert.deepEqual([last().playing, last().pos, last().last.name], [false, 9.5, 'Bia']);
  assert.match((await bia('jf:seek', { pos: 50 })).error, /Só quem abriu/);
  await ana('jf:controllers', { user: 'Bia', on: true });
  assert.ok((await bia('jf:seek', { pos: 50 })).ok);
  await bia('jf:play');
  // Um pulo com uma pessoa lenta: depois de um tempo, segue sem ela.
  await ana('jf:seek', { pos: 90 });
  await ana('jf:ready', { seq: last().seq });
  assert.equal(last().hold, true);
  await sleep(120);
  assert.equal(last().hold, false);
  await ana('jf:load', { item: id(11), queue: true });
  const playing = last().video.uid;
  await bia('jf:ended', { video: playing });
  assert.equal(last().video.uid, playing, 'longe do fim, não pula');
  clock += 9000;
  await bia('jf:ended', { video: playing });
  await ana('jf:ended', { video: playing });
  assert.deepEqual([last().video.title, last().queue.length], ['Noite', 0], 'passa uma vez só');
  await ana('jf:pause');
  assert.equal(last().hold, false);
  await ana('jf:stop');
  assert.equal(sent.at(-1).event, 'jf:closed');
});

test('jellyfin: o certificado de um domínio, acessado pelo IP, e um sem autoridade', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-jf-cert-'));
  const openssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'ignore' });
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '2', '-subj', '/CN=Autoridade de teste');
  const issue = (name) => {
    openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${name}`);
    fs.writeFileSync(path.join(dir, 'ext'), `subjectAltName=DNS:${name}`);
    openssl('x509', '-req', '-in', `${name}.csr`, '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', `${name}.crt`, '-days', '2', '-extfile', 'ext');
    return { key: fs.readFileSync(path.join(dir, `${name}.key`)), cert: fs.readFileSync(path.join(dir, `${name}.crt`)) };
  };
  const good = issue('tv.exemplo.com'), other = issue('outro.exemplo.com');
  const jf = await createFakeJellyfin({ tls: good });
  // Um servidor que conhece a autoridade (como as de verdade) e um que não conhece.
  const known = await createRoomServer({ env: { NODE_EXTRA_CA_CERTS: path.join(dir, 'ca.crt') } });
  const unknown = await createRoomServer();
  try {
    const first = await known.admin('jellyfin-connect', { url: jf.url, key: jf.key });
    assert.match(first.error, /não é deste endereço/);
    assert.deepEqual(first.cert, { names: ['tv.exemplo.com'] });
    assert.equal(jf.requests.length, 0, 'a chave não foi antes de conferir o certificado');
    assert.match((await known.admin('jellyfin-connect', { url: jf.url, key: jf.key, serverName: 'errado.exemplo.com' })).error, /não é deste endereço/);
    const ok = await known.admin('jellyfin-connect', { url: jf.url, key: jf.key, serverName: 'tv.exemplo.com' });
    assert.ok(ok.ok, JSON.stringify(ok));
    assert.match(jf.hosts.at(-1), /^tv\.exemplo\.com:\d+$/, 'o nome do domínio também vai no pedido, para um proxy reverso');

    const self = await unknown.admin('jellyfin-connect', { url: jf.url, key: jf.key, serverName: 'tv.exemplo.com' });
    assert.match(self.error, /não é de uma autoridade/);
    assert.match(self.cert.fingerprint, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    assert.match((await unknown.admin('jellyfin-connect', { url: jf.url, key: jf.key, fingerprint: self.cert.fingerprint.replace(/^../, '00') })).error, /mudou/);
    assert.ok((await unknown.admin('jellyfin-connect', { url: jf.url, key: jf.key, fingerprint: self.cert.fingerprint })).ok);
    assert.ok((await unknown.admin('jellyfin-options', { user: id(91) })).ok);
    // Trocaram o certificado: não conversa mais com ele até a pessoa confirmar.
    const count = jf.requests.length;
    jf.server.setSecureContext(other);
    jf.server.closeAllConnections();
    assert.match((await unknown.admin('jellyfin-state', {})).error, /mudou/);
    assert.equal(jf.requests.length, count);
  } finally { await known.close(); await unknown.close(); await jf.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// Um Jellyfin de mentira para os testes: a parte da API que o servidor da sala usa, com a chave
// conferida e dentro dos endereços de vídeo, como o de verdade faz (12.x).
//   const jf = await createFakeJellyfin({ tls: { key, cert }, media: { file, init, segments } })
//   jf.url, jf.key, jf.requests (método e endereço de cada pedido), jf.hosts, jf.close()
const http = require('node:http');
const https = require('node:https');

const KEY = '0123456789abcdef0123456789abcdef';
const id = (n) => String(n).padStart(32, 'a');
const ITEMS = [
  { Id: id(1), Type: 'CollectionFolder', Name: 'Filmes', CollectionType: 'movies' },
  { Id: id(2), Type: 'CollectionFolder', Name: 'Séries', CollectionType: 'tvshows' },
  { Id: id(3), Type: 'CollectionFolder', Name: 'Músicas', CollectionType: 'music' },
  { Id: id(10), Type: 'Movie', Name: 'Mar Aberto', ProductionYear: 2021, RunTimeTicks: 400000000, ImageTags: { Primary: 'capa1' }, parent: id(1) },
  { Id: id(11), Type: 'Movie', Name: 'Noite Clara', ProductionYear: 2019, RunTimeTicks: 400000000, ImageTags: {}, parent: id(1), convert: true },
  { Id: id(20), Type: 'Series', Name: 'Estação Norte', ProductionYear: 2020, ImageTags: {}, parent: id(2) },
  { Id: id(21), Type: 'Season', Name: 'Temporada 1', SeriesId: id(20), parent: id(20) },
  { Id: id(22), Type: 'Season', Name: 'Temporada 2', SeriesId: id(20), parent: id(20) },
  { Id: id(23), Type: 'Episode', Name: 'Piloto', SeriesName: 'Estação Norte', SeriesId: id(20), ParentIndexNumber: 1, IndexNumber: 1, RunTimeTicks: 400000000, parent: id(21) },
  // Um que o usuário da sala não pode ver.
  { Id: id(30), Type: 'Movie', Name: 'Escondido', RunTimeTicks: 400000000, parent: id(1), hidden: true },
];

async function createFakeJellyfin({ tls = null, media = null, port = 0 } = {}) {
  const requests = [], hosts = [];
  const state = { key: KEY, stopped: [] };
  const handler = (req, res) => {
    const u = new URL(req.url, 'http://x');
    requests.push(`${req.method} ${u.pathname}${u.search}`);
    hosts.push(req.headers.host);
    const json = (value) => { const b = Buffer.from(JSON.stringify(value)); res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': b.length }); res.end(b); };
    const bytes = (data, type) => {
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      if (!m) { res.writeHead(200, { 'Content-Type': type, 'Content-Length': data.length, 'Accept-Ranges': 'bytes' }); res.end(data); return; }
      const from = Number(m[1]), to = m[2] ? Math.min(Number(m[2]), data.length - 1) : data.length - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Length': to - from + 1, 'Content-Range': `bytes ${from}-${to}/${data.length}`, 'Accept-Ranges': 'bytes' });
      res.end(data.subarray(from, to + 1));
    };
    if (/\/Images\//.test(u.pathname)) { bytes(Buffer.from('R0lGODlhAQABAAAAACw=', 'base64'), 'image/gif'); return; }
    const token = /Token="([^"]*)"/.exec(req.headers.authorization || '')?.[1];
    if (token !== state.key) { res.writeHead(401); res.end(); return; }
    const user = u.searchParams.get('userId');
    const visible = ITEMS.filter((it) => !it.hidden || user !== id(91));
    const answer = (list) => json({ Items: list.map(({ parent, hidden, convert, ...it }) => it), TotalRecordCount: list.length });
    let m;
    if (u.pathname === '/Users') { json([{ Id: id(90), Name: 'dono', Policy: { IsAdministrator: true } }, { Id: id(91), Name: 'sala', Policy: {} }]); return; }
    if (u.pathname === '/UserViews') { answer(visible.filter((it) => it.Type === 'CollectionFolder')); return; }
    if (u.pathname === '/Items') {
      const ids = u.searchParams.get('ids'), search = u.searchParams.get('searchTerm')?.toLowerCase(), parent = u.searchParams.get('parentId'), types = u.searchParams.get('includeItemTypes')?.split(',');
      answer(visible.filter((it) => (!ids || ids === it.Id) && (!search || it.Name.toLowerCase().includes(search)) && (!parent || it.parent === parent) && (!types || types.includes(it.Type))));
      return;
    }
    if (/^\/Shows\/\w+\/Seasons$/.test(u.pathname)) { answer(visible.filter((it) => it.Type === 'Season')); return; }
    if (/^\/Shows\/\w+\/Episodes$/.test(u.pathname)) { answer(visible.filter((it) => it.Type === 'Episode' && it.parent === (u.searchParams.get('seasonId') || it.parent))); return; }
    if ((m = /^\/Items\/(\w+)\/PlaybackInfo$/.exec(u.pathname))) {
      const item = ITEMS.find((it) => it.Id === m[1]);
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        const want = JSON.parse(body);
        state.playback = want;
        const convert = item.convert || want.EnableDirectPlay === false || want.AudioStreamIndex === 2;
        json({ PlaySessionId: `play${requests.length}`, MediaSources: [{ Id: item.Id, Container: 'mp4', RunTimeTicks: item.RunTimeTicks, SupportsDirectPlay: !convert, DefaultAudioStreamIndex: 1, Path: '/filmes/segredo.mkv',
          ...(convert && { TranscodingUrl: `/videos/${item.Id}/master.m3u8?PlaySessionId=play1&ApiKey=${state.key}&AudioStreamIndex=${want.AudioStreamIndex ?? 1}` }),
          MediaStreams: [{ Index: 0, Type: 'Video', Codec: 'h264' }, { Index: 1, Type: 'Audio', Language: 'por', DisplayTitle: 'Português' }, { Index: 2, Type: 'Audio', Language: 'eng', DisplayTitle: 'Inglês' },
            { Index: 3, Type: 'Subtitle', Language: 'por', DisplayTitle: 'Português', IsTextSubtitleStream: true }, { Index: 4, Type: 'Subtitle', Language: 'eng', DisplayTitle: 'PGS', IsTextSubtitleStream: false }] }] });
      });
      return;
    }
    if (/\/master\.m3u8$/.test(u.pathname)) { res.end(`#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="${media?.codecs || 'avc1.640028,mp4a.40.2'}"\nmain.m3u8${u.search}\n`); return; }
    if (/\/main\.m3u8$/.test(u.pathname)) {
      const durations = media?.durations || [6, 6, 3];
      res.end(['#EXTM3U', '#EXT-X-TARGETDURATION:6', `#EXT-X-MAP:URI="hls1/main/-1.mp4${u.search}"`, ...durations.flatMap((d, i) => [`#EXTINF:${d}, nodesc`, `hls1/main/${i}.mp4${u.search}`]), '#EXT-X-ENDLIST', ''].join('\n'));
      return;
    }
    if ((m = /\/hls1\/main\/(-?\d+)\.mp4$/.exec(u.pathname))) { bytes(media ? (m[1] === '-1' ? media.init : media.segments[Number(m[1])]) : Buffer.from(`trecho ${m[1]}`), 'video/mp4'); return; }
    if (/^\/Videos\/\w+\/stream$/.test(u.pathname)) { bytes(media ? media.file : Buffer.from('0123456789'), 'video/mp4'); return; }
    if (/\/Subtitles\/3\/0\/Stream\.vtt$/.test(u.pathname)) { bytes(Buffer.from('WEBVTT\n\n00:00.000 --> 00:39.000\nOlá da legenda\n'), 'text/vtt'); return; }
    if (u.pathname === '/Videos/ActiveEncodings' && req.method === 'DELETE') { state.stopped.push(u.searchParams.get('playSessionId')); res.writeHead(204); res.end(); return; }
    res.writeHead(404);
    res.end();
  };
  const server = tls ? https.createServer(tls, handler) : http.createServer(handler);
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { url: `${tls ? 'https' : 'http'}://127.0.0.1:${server.address().port}`, key: KEY, id, requests, hosts, state, server,
    close: () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }) };
}
module.exports = { createFakeJellyfin, id, KEY };

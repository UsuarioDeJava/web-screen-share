// Bot de música de exemplo: comandos com / no chat da sala (a sala completa enquanto a
// pessoa digita), toca na voz e transmite um visualizador. Precisa do ffmpeg (e do yt-dlp
// pra links do YouTube etc.) no PATH.
//
//   WSS_SERVER=https://sala:3000 WSS_BOT_TOKEN=wssbot_... node exemplos/musica.js
//   (WSS_INSECURE=1 se o servidor usa o certificado autoassinado da imagem Docker)
//
// No chat: /tocar <musica>, /pular, /parar, /fila (só quem pediu vê), /pausar, /continuar.
// Arquivos só da pasta WSS_MUSICAS (padrão: ./musicas): quem está na sala não abre
// outros arquivos do seu PC.
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { WssBot } = require('../wss-bot');

const bot = new WssBot({ server: process.env.WSS_SERVER, token: process.env.WSS_BOT_TOKEN, insecure: process.env.WSS_INSECURE === '1' });
const VISUALIZER = process.env.WSS_VISUALIZER !== '0';
const MUSIC_DIR = path.resolve(process.env.WSS_MUSICAS || 'musicas');
const queue = [];
let current = null; // { info, ffmpeg, startedAt, pausedAt, offset }
let voice = null;
let stream = null;

const run = (cmd, args) => new Promise((resolve, reject) => {
  execFile(cmd, args, { maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
});

// Nome, artista, capa e duração: do yt-dlp (links) ou do ffprobe (arquivos).
async function describe(input) {
  if (/^https?:\/\//i.test(input)) {
    const data = JSON.parse(await run('yt-dlp', ['-j', '--no-playlist', '-f', 'bestaudio/best', input]));
    return { input: data.url, title: data.track || data.title || input, artist: data.artist || data.uploader || '',
      album: data.album || '', cover: data.thumbnail || null, duration: Number(data.duration) || null };
  }
  const file = path.resolve(MUSIC_DIR, input);
  if (!file.startsWith(MUSIC_DIR + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) throw Error('Arquivo não encontrado.');
  input = file;
  const data = JSON.parse(await run('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', input]));
  const tags = Object.fromEntries(Object.entries((data.format && data.format.tags) || {}).map(([k, v]) => [k.toLowerCase(), v]));
  let cover = null;
  if ((data.streams || []).some((s) => s.disposition && s.disposition.attached_pic)) {
    const jpg = await new Promise((resolve) => {
      const p = spawn('ffmpeg', ['-v', 'quiet', '-i', input, '-an', '-vf', 'scale=300:-2', '-frames:v', '1', '-f', 'mjpeg', 'pipe:1']);
      const chunks = []; p.stdout.on('data', (c) => chunks.push(c)); p.on('close', () => resolve(Buffer.concat(chunks)));
    });
    if (jpg.length && jpg.length < 150000) cover = `data:image/jpeg;base64,${jpg.toString('base64')}`;
  }
  return { input, title: tags.title || path.basename(input), artist: tags.artist || '', album: tags.album || '', cover,
    duration: Number(data.format && data.format.duration) || null };
}

function publishNowPlaying() {
  if (!current) { bot.nowPlaying(null); return; }
  const position = current.pausedAt ? current.offset : current.offset + (Date.now() - current.startedAt) / 1000;
  const { title, artist, album, cover, duration } = current.info;
  bot.nowPlaying({ title, artist, album, cover, duration, position, paused: Boolean(current.pausedAt) });
}

// Um ffmpeg por música (e por retomar depois de pausar, a partir de onde parou).
function spawnFfmpeg(info, from = 0) {
  const args = ['-hide_banner', '-loglevel', 'error', '-re', ...(from > 0 ? ['-ss', from.toFixed(2)] : []), '-i', info.input,
    '-map', '0:a:0', '-c:a', 'libopus', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-payload_type', '111',
    '-f', 'rtp', `rtp://127.0.0.1:${voice.port}?pkt_size=1200`];
  if (stream) {
    args.push('-filter_complex', '[0:a]showwaves=s=1280x720:mode=cline:rate=30:colors=0x7a5cff|0x2fc2ff:scale=sqrt,format=yuv420p[v]',
      '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'zerolatency', '-profile:v', 'baseline',
      '-g', '60', '-b:v', '1500k', '-bsf:v', 'dump_extra', '-payload_type', '96',
      '-f', 'rtp', `rtp://127.0.0.1:${stream.videoPort}?pkt_size=1200`);
  }
  const ffmpeg = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
  ffmpeg.stderr.on('data', (d) => process.stderr.write(d));
  ffmpeg.on('close', () => { if (current && current.ffmpeg === ffmpeg) next(); });
  return ffmpeg;
}

async function play(info) {
  if (!voice) voice = await bot.joinVoice();
  if (VISUALIZER && !stream) stream = await bot.startStream();
  current = { info, ffmpeg: null, startedAt: Date.now(), pausedAt: 0, offset: 0 };
  current.ffmpeg = spawnFfmpeg(info);
  publishNowPlaying();
  bot.say(`Tocando: ${info.title}${info.artist ? ` · ${info.artist}` : ''}`);
}

async function next() {
  current = null;
  const info = queue.shift();
  if (info) { await play(info).catch((e) => bot.say(`Não foi possível tocar: ${e.message}`)); return; }
  publishNowPlaying();
  await bot.leaveVoice(); voice = null;
  await bot.stopStream(); stream = null;
}

// Os comandos que a sala mostra ao digitar / (nome, descrição e opções).
const COMMANDS = [
  { name: 'tocar', description: 'Toca uma música ou põe na fila', options: [
    { name: 'musica', description: 'Link ou arquivo da pasta de músicas', type: 'string', required: true }] },
  { name: 'pular', description: 'Pula para a próxima da fila' },
  { name: 'parar', description: 'Para e limpa a fila' },
  { name: 'fila', description: 'Mostra a fila só para você' },
  { name: 'pausar', description: 'Pausa a música' },
  { name: 'continuar', description: 'Continua de onde parou' },
];

const handlers = {
  // cmd: o comando (bot.reply e bot.react respondem e reagem na mensagem dele).
  async tocar(cmd) {
    const info = await describe(cmd.options.musica);
    if (current) { queue.push(info); return bot.reply(cmd, `Na fila (${queue.length}): ${info.title}`); }
    await play(info);
    bot.react(cmd, '▶️');
  },
  async pular(cmd) {
    if (!current) return bot.reply(cmd, 'Nada tocando.', { private: true });
    const f = current.ffmpeg;
    current.ffmpeg = null;
    if (f) f.kill('SIGKILL');
    bot.react(cmd, '⏭️');
    await next();
  },
  async parar(cmd) { queue.length = 0; if (current) { const f = current.ffmpeg; current = null; if (f) f.kill('SIGKILL'); } bot.react(cmd, '⏹️'); await next(); },
  fila(cmd) { bot.reply(cmd, queue.length ? queue.map((q, i) => `${i + 1}. ${q.title}`).join(' · ') : 'A fila está vazia.', { private: true }); },
  pausar(cmd) {
    if (!current || current.pausedAt) return bot.reply(cmd, 'Nada tocando.', { private: true });
    bot.react(cmd, '⏸️');
    const f = current.ffmpeg;
    current.ffmpeg = null;
    f.kill('SIGKILL');
    current.offset += (Date.now() - current.startedAt) / 1000;
    current.pausedAt = Date.now();
    publishNowPlaying();
  },
  continuar(cmd) {
    if (!current || !current.pausedAt) return bot.reply(cmd, 'Nada pausado.', { private: true });
    bot.react(cmd, '▶️');
    current.ffmpeg = spawnFfmpeg(current.info, current.offset);
    current.startedAt = Date.now();
    current.pausedAt = 0;
    publishNowPlaying();
  },
};

bot.on('command', async (cmd) => {
  try { await handlers[cmd.name](cmd); } catch (e) { bot.reply(cmd, `Erro: ${e.message}`, { private: true }); }
});
// Caiu e voltou: o kit refaz a voz, a transmissão e o "tocando agora" sozinho.
bot.on('media', ({ kind, state, error }) => { if (state !== 'connected') console.log(`${kind}: ${state}${error ? ` (${error.message})` : ''}`); });
bot.on('removed', (reason) => {
  console.error(reason === 'replaced' ? 'O mesmo bot entrou de outro lugar.' : 'Tirado da sala: o token mudou ou o bot foi apagado.');
  if (current && current.ffmpeg) current.ffmpeg.kill('SIGKILL');
  process.exit(1);
});

bot.commands(COMMANDS).then((res) => { if (res.error) console.error(`Comandos: ${res.error}`); });
bot.connect().then((me) => console.log(`Na sala como ${me.name}.`), (e) => { console.error(e.message); process.exit(1); });
process.on('SIGINT', async () => { if (current && current.ffmpeg) current.ffmpeg.kill('SIGKILL'); await bot.close(); process.exit(0); });

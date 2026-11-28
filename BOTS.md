# Bots

Um bot é um programa que entra na sala com um token: fala no chat, entra na voz com áudio,
transmite vídeo e mostra o que está tocando (capa, nome, artista e o tempo) pra todo mundo.
O exemplo pronto é um bot de música (`bots/exemplos/musica.js`).

## Criar o bot

Na administração (`/admin`), em **Bots**, dê um nome e clique em **Criar**. O token aparece
uma vez só: copie e guarde. **Gerar outro token** invalida o antigo na hora; **Apagar** tira o
bot (e o derruba da sala, se estiver nela).

## Rodar o bot de música de exemplo

Precisa do Node 18+, do `ffmpeg` e, pra tocar links (YouTube e afins), do `yt-dlp`.

```sh
cd bots
npm install
WSS_SERVER=https://sua-sala:3000 WSS_BOT_TOKEN=wssbot_... node exemplos/musica.js
```

`WSS_INSECURE=1` aceita o certificado autoassinado da imagem Docker (quando não tem o do
Tailscale). `WSS_VISUALIZER=0` desliga o vídeo (só a voz). `WSS_MUSICAS` é a pasta dos
arquivos (padrão: `./musicas`); fora dela o bot não abre nada.

No chat da sala: `!tocar <link ou arquivo>`, `!pular`, `!parar`, `!fila`, `!pausar`,
`!continuar`. Quem está na voz ouve a música (com o volume de cada um, como as pessoas), o
visualizador aparece como uma transmissão e a faixa embaixo da barra de cima mostra a
música atual.

## Usar no seu bot (Node)

```js
const { WssBot } = require('./wss-bot');
const bot = new WssBot({ server: 'https://sua-sala:3000', token: process.env.WSS_BOT_TOKEN });
await bot.connect();                         // entra na sala (etiqueta BOT na lista)
bot.on('chat', ({ name, text }) => {});      // mensagens do chat
await bot.say('Oi!');

const voice = await bot.joinVoice();         // { port, payloadType: 111 }
// mande RTP Opus 48 kHz pra 127.0.0.1:voice.port, ex.:
// ffmpeg -re -i musica.mp3 -c:a libopus -ar 48000 -ac 2 -payload_type 111 -f rtp rtp://127.0.0.1:PORTA

const stream = await bot.startStream();      // { videoPort, videoPayloadType: 96 }
// RTP H.264 (com SPS/PPS em cada quadro-chave: -bsf:v dump_extra) pra 127.0.0.1:stream.videoPort

bot.nowPlaying({ title, artist, album, cover, duration, position, paused }); // null tira o banner
await bot.leaveVoice(); await bot.stopStream(); await bot.close();
```

Dá pra entrar na voz antes de ter o que tocar: até o áudio chegar (e nas pausas, entre uma
música e outra) o kit manda silêncio; na transmissão, um quadro preto até o vídeo começar.
Cada ffmpeg novo (outra música, retomar de onde parou com `-ss`) continua a mesma voz.

`cover`: `https://...` ou `data:image/...` (PNG, JPEG ou WebP, até ~300 KB; o servidor guarda).
`duration` e `position` em segundos: a sala conta o tempo sozinha; mande de novo ao pausar,
continuar ou pular pra outro ponto.

### Junto com um bot do Discord

O bot do Discord continua igual; ele só ganha um `WssBot` com o token da sala e, a cada
música, manda a mesma fonte também pra porta da voz da sala:

```js
// onde o seu bot começa a tocar uma música (url direta do áudio, título, capa...)
const wssAudio = spawn('ffmpeg', ['-re', '-ss', String(posicao), '-i', url, '-vn', '-c:a', 'libopus',
  '-ar', '48000', '-ac', '2', '-payload_type', '111', '-f', 'rtp', `rtp://127.0.0.1:${voice.port}`]);
bot.nowPlaying({ title, artist, cover: thumbnail, duration, position: posicao });
// pular/parar: wssAudio.kill(); pausar: mate e, ao continuar, comece outro com -ss na posição
```

Serve com `@discordjs/voice` ou com Lavalink (aí a `url` é a da faixa que o Lavalink está
tocando). Os comandos podem vir dos dois chats: o do Discord e o da sala (`bot.on('chat')`).

## A API por baixo (outras linguagens)

- **Sala e chat**: Socket.IO no endereço da sala, com `auth: { bot: "<token>" }`. Chega
  `bot:ready` (`{ id, name }`) e as mensagens em `chat:message`; manda com `chat:send` (o
  texto) e `bot:now-playing` (o objeto acima, ou `null`).
- **Voz**: WHIP em `POST /bot/voice` com `Authorization: Bearer <token>` (só áudio Opus).
- **Transmissão**: WHIP em `POST /bot/stream` (vídeo H.264 ou AV1, áudio Opus opcional).
- Pra sair: `DELETE` no `Location` que o WHIP devolveu.
- O servidor espera o primeiro pacote de cada trilha por uns 2 s depois de conectar; sem
  nada pra mandar ainda, mande silêncio (Opus `f8 ff fe` a cada 20 ms).

Os ICE servers (TURN da sala) vêm de `GET /ice-servers`. Qualquer cliente WHIP serve (o OBS,
o `whipsink` do GStreamer, aiortc no Python…).

# Bots

Um bot é um programa que entra na sala com um token: fala, responde e reage no chat, registra
comandos com `/` (a sala completa enquanto a pessoa digita), entra na voz com áudio, transmite
vídeo e mostra o que está tocando (capa, nome, artista e o tempo) pra todo mundo.
O exemplo pronto é um bot de música (`bots/exemplos/musica.js`). A referência completa
está no [API.md](API.md).

## Criar o bot

Na administração (`/admin`), em **Bots**, dê um nome e clique em **Criar**. O token aparece
uma vez só: copie e guarde. **Gerar outro token** invalida o antigo na hora; **Apagar** tira o
bot (e o derruba da sala, se estiver nela). **Editar perfil** troca o nome, a cor do nome e a
foto (PNG, JPG, WebP ou GIF, até 5 MB): cor e foto mudam na sala na hora; com o nome novo, o
bot reconecta sozinho (o kit volta em 1 s).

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

No chat da sala, digite `/`: aparecem `/tocar`, `/pular`, `/parar`, `/fila`, `/pausar` e
`/continuar`, com a descrição de cada um. Setas, clique ou Tab completam; `/tocar` pede a
`musica` (o link ou o nome do arquivo). O bot reage ao comando (▶️, ⏭️, ⏸️...) ou responde a
ele; `/fila` responde só pra quem pediu. Quem está na voz ouve a música (com o volume de cada um, como as pessoas), o
visualizador aparece como uma transmissão e a barra de cima mostra a música atual (o
lugar muda em Configurações > Aplicativo > Tocando agora).
No app do PC, com você na voz junto com o bot, a música também vai para o controle de mídia do
Windows: nome, artista, capa e o tempo aparecem no painel de volume, na tela de bloqueio e em
programas como o Wallpaper Engine. Os botões de lá não controlam o bot.

## Usar no seu bot (Node)

```js
const { WssBot } = require('./wss-bot');
const bot = new WssBot({ server: 'https://sua-sala:3000', token: process.env.WSS_BOT_TOKEN });
await bot.connect();                         // entra na sala (etiqueta BOT na lista)
bot.on('chat', (msg) => {});                 // mensagens do chat: { id, name, text, replyTo... }
await bot.commands([{ name: 'dado', description: 'Rola um dado',
  options: [{ name: 'lados', description: 'Quantos lados', type: 'integer', min: 2, max: 100 }] }]);
bot.on('command', (cmd) => {                 // /dado 20: { name: 'dado', options: { lados: 20 }, user }
  bot.reply(cmd, `🎲 ${1 + Math.floor(Math.random() * (cmd.options.lados || 6))}`);
});
await bot.reply(cmd, 'Só você vê', { private: true }); // resposta só pra quem usou o comando
await bot.say('Oi!');
await bot.reply(msg, 'Oi!');                 // responde à mensagem
await bot.react(msg, '👍');                  // reage (de novo: tira a reação)
await bot.edit(id, 'Oi, gente!');            // edita uma mensagem do bot (id vem do say/reply)
await bot.delete(id);                        // apaga uma mensagem do bot
bot.typing();                                // "está digitando", até a resposta chegar
bot.on('reaction', ({ id, emoji, name, on }) => {}); // reações no chat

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
tocando). Os comandos podem vir dos dois chats: os do Discord e os da sala (`bot.commands` e
`bot.on('command')`, com os mesmos nomes).

## Referência

Tudo o que o kit faz, o que cada chamada devolve, os limites, os erros comuns e o protocolo
pra fazer o bot em outra linguagem: [API.md](API.md).

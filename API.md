# API de bots

Referência completa pra montar um bot da sala: o que mandar, o que volta, os limites e os
erros. O guia rápido (criar o bot, rodar o bot de música de exemplo, juntar com o bot do
Discord) está no [BOTS.md](BOTS.md).

```
seu bot ──Socket.IO (token)──▶ sala: lista, chat, "tocando agora"
   │
   ├─ ffmpeg ──RTP──▶ 127.0.0.1:porta ──kit (WHIP)──▶ voz da sala      (Opus)
   └─ ffmpeg ──RTP──▶ 127.0.0.1:porta ──kit (WHIP)──▶ transmissão      (H.264)
```

## Antes de começar

- **Servidor**: voz e transmissão de bot precisam do servidor de mídia (a imagem Docker já
  vem com ele). Sem ele, o bot entra na sala e usa o chat e o "tocando agora", mas
  `POST /bot/voice` e `/bot/stream` respondem 404.
- **Bot**: crie no painel (`/admin` > **Bots**). O token (`wssbot_...`) aparece uma vez só.
  Guarde fora do código (variável de ambiente). **Gerar outro token** e **Apagar** tiram o
  bot da sala na hora.
- **No PC do bot**: Node 18+ e `ffmpeg` (e `yt-dlp` pra tocar links).
- **HTTPS autoassinado** (imagem Docker sem o certificado do Tailscale): `insecure: true` no
  kit. Com o certificado do Tailscale, não precisa.

## Kit em Node (recomendado)

```sh
cd bots && npm install    # node-datachannel e socket.io-client
```

```js
const { spawn } = require('node:child_process');
const { WssBot } = require('./wss-bot');

const bot = new WssBot({ server: 'https://sala.exemplo.ts.net:3000', token: process.env.WSS_BOT_TOKEN });

bot.on('chat', async (msg) => {
  if (msg.text === '!oi') await bot.reply(msg, `Oi, ${msg.name}!`);
  if (msg.text === '!ping') await bot.react(msg, '🏓');
});
bot.on('removed', (reason) => process.exit(1)); // token trocado, apagado ou entrou de outro lugar

await bot.connect();                                   // { id, name }
const { port } = await bot.joinVoice();                // a porta local da voz
spawn('ffmpeg', ['-re', '-i', 'musica.mp3', '-vn', '-c:a', 'libopus', '-ar', '48000', '-ac', '2',
  '-payload_type', '111', '-f', 'rtp', `rtp://127.0.0.1:${port}?pkt_size=1200`]);
const r = await bot.nowPlaying({ title: 'Música', artist: 'Banda', duration: 215, position: 0 });
if (r.error) console.error(r.error);
```

### `new WssBot({ server, token, insecure })`

| Opção | Tipo | |
|---|---|---|
| `server` | string | Endereço da sala, o mesmo do navegador (`https://host:porta`). |
| `token` | string | O token do painel. |
| `insecure` | boolean | Aceita certificado autoassinado. Padrão `false`. |

Sem `server` ou `token`: lança `WssBotError`.

### Métodos

| Método | Retorno | Detalhes |
|---|---|---|
| `connect()` | `Promise<{ id, name }>` | Entra na sala. Rejeita com `WssBotError` (`status: 401`) se o token não vale. Chame uma vez só. |
| `say(texto, { replyTo })` | `Promise<{ ok: true, id } \| { error }>` | Manda no chat. `replyTo`: o `id` da mensagem respondida. `id`: o da mensagem nova. Nunca rejeita. |
| `reply(mensagem, texto)` | `Promise<{ ok: true, id } \| { error }>` | Responde à mensagem (a do evento `chat` ou o `id` dela). Nunca rejeita. |
| `react(mensagem, emoji, on?)` | `Promise<{ ok: true, on } \| { error }>` | Reage com um emoji (qualquer um, com tom de pele e bandeiras). Sem `on`, liga ou desliga; `true`/`false` força. Nunca rejeita. |
| `edit(mensagem, texto)` | `Promise<{ ok: true } \| { error }>` | Edita uma mensagem do próprio bot. Nunca rejeita. |
| `nowPlaying(info \| null)` | `Promise<{ ok: true, nowPlaying } \| { error }>` | Mostra o que está tocando (veja [Tocando agora](#tocando-agora)). `null` tira. Nunca rejeita. |
| `joinVoice()` | `Promise<{ port, payloadType: 111 }>` | Entra na voz. Chamar de novo com a voz ligada devolve a mesma porta. |
| `leaveVoice()` | `Promise<void>` | Sai da voz. |
| `startStream({ audio })` | `Promise<{ videoPort, videoPayloadType: 96, audioPort?, audioPayloadType? }>` | Começa a transmissão. `audio: true` dá também uma porta de áudio (o som da transmissão, separado da voz). Chamar de novo devolve as mesmas portas. |
| `stopStream()` | `Promise<void>` | Para a transmissão. |
| `voiceUsers()` | `Pessoa[]` | Quem está na voz agora (sem bots). Bom pra sair quando ficar vazio. |
| `close()` | `Promise<void>` | Sai de tudo e desconecta. |

`joinVoice()` e `startStream()` rejeitam com `WssBotError` quando o servidor recusa:
`status` 401 (token), 404 (sem servidor de mídia), 429 (muitas tentativas), 502/503
(servidor de mídia fora ou ocupado). Uma voz e uma transmissão por bot.

### Propriedades

| Propriedade | |
|---|---|
| `me` | `{ id, name }` do bot (o nome pode ganhar ` (2)` se já houver alguém com o mesmo). |
| `users` | `Map<id, Pessoa>` com quem está na sala (o bot fica de fora), sempre atualizado. |
| `serverOffset` | Relógio do servidor menos o daqui, em ms. |

### Eventos

| Evento | Argumentos | Quando |
|---|---|---|
| `ready` | `{ id, name }` | Entrou na sala (e a cada volta depois de cair). |
| `chat` | `Mensagem` | Mensagem nova no chat (as do próprio bot não chegam). |
| `chat-edited` | `{ id, text, edited }` | Alguém editou uma mensagem (inclui as do bot). |
| `reaction` | `{ id, emoji, name, on, reactions }` | Alguém reagiu (`on: true`) ou tirou a reação (`on: false`). `reactions`: a lista inteira da mensagem. Inclui as do bot. |
| `user-joined` | `Pessoa` | Alguém entrou (inclui transmissões do OBS e de bots). |
| `user-updated` | `Pessoa` | Alguém mudou (entrou/saiu da voz, mutou, começou a transmitir...). |
| `user-left` | `Pessoa` | Alguém saiu. |
| `media` | `{ kind: 'voice' \| 'stream', state, error? }` | `state`: `connected`, `reconnecting` ou `closed`. |
| `removed` | `reason` | Tirado da sala: `'token'` (gerou outro), `'deleted'` (apagado) ou `'replaced'` (o mesmo token entrou de outro lugar). Não volta sozinho; a voz e a transmissão param. |
| `disconnect` | `reason` | A conexão com a sala caiu (o kit volta sozinho, menos depois de `removed`). |
| `error` | `Error` | Falha sem volta (ex.: token recusado ao reconectar). Sem ouvinte, não derruba o processo. |

### O que o kit faz sozinho

- **Cair e voltar**: a conexão da sala volta sozinha. Se o servidor reiniciou (uma
  atualização do container, por exemplo), refaz a voz e a transmissão e manda de novo o
  "tocando agora" com o tempo certo. As portas locais não mudam: o ffmpeg continua rodando.
- **Silêncio e quadro preto**: o servidor espera o primeiro pacote de cada trilha só uns
  2 s. Até o áudio chegar (e nas pausas, entre músicas), a voz manda silêncio; a
  transmissão manda um quadro preto até o vídeo começar.
- **Numeração contínua**: cada ffmpeg novo (outra música, retomar com `-ss`) continua a
  mesma voz e a mesma transmissão, sem cortar o começo.
- **Ritmo do vídeo**: os quadros saem espalhados (sem rajadas que somem no caminho).

## Áudio e vídeo (RTP local)

Mande RTP por UDP pra `127.0.0.1:<porta>` devolvida pelo kit. SSRC, numeração e payload
type podem ser quaisquer: o kit reescreve. O que importa é o codec:

| Trilha | Codec | Recomendado |
|---|---|---|
| Voz | Opus, 48 kHz | estéreo, 96–128 kb/s, quadros de 20 ms (o padrão do ffmpeg) |
| Transmissão | H.264, packetization-mode 1 | baseline, sem B-frames, SPS/PPS em cada quadro-chave, chave a cada 2 s |
| Áudio da transmissão | Opus, 48 kHz | igual à voz |

Sempre `-re` (tempo real) num arquivo ou link: sem ele, o ffmpeg manda a música inteira em
segundos. Use `pkt_size=1200`.

**Voz de um arquivo ou link** (o link direto do áudio; pegue com `yt-dlp -g -f bestaudio <url>`):

```sh
ffmpeg -re -ss <segundos> -i <arquivo-ou-url> -vn -c:a libopus -b:a 128k -ar 48000 -ac 2 \
  -payload_type 111 -f rtp "rtp://127.0.0.1:<porta>?pkt_size=1200"
```

**Voz de um áudio que o seu programa já tem** (PCM 16 bits, 48 kHz, estéreo, na entrada do
ffmpeg; o mesmo que vai pro Discord, por exemplo):

```sh
ffmpeg -f s16le -ar 48000 -ac 2 -i pipe:0 -c:a libopus -b:a 128k \
  -payload_type 111 -f rtp "rtp://127.0.0.1:<porta>?pkt_size=1200"
```

**Visualizador de áudio na transmissão** (junto com a voz, no mesmo ffmpeg):

```sh
ffmpeg -re -i <fonte> \
  -map 0:a:0 -c:a libopus -b:a 128k -ar 48000 -ac 2 -payload_type 111 -f rtp "rtp://127.0.0.1:<porta da voz>?pkt_size=1200" \
  -filter_complex "[0:a]showwaves=s=1280x720:mode=cline:rate=30,format=yuv420p[v]" -map "[v]" \
  -c:v libx264 -preset veryfast -tune zerolatency -profile:v baseline -bf 0 -g 60 -b:v 1500k \
  -bsf:v dump_extra -payload_type 96 -f rtp "rtp://127.0.0.1:<porta do vídeo>?pkt_size=1200"
```

**Pausar e continuar**: pare o ffmpeg e, ao continuar, comece outro com `-ss <posição>`
(o kit segura a voz com silêncio no meio). Mande `nowPlaying` com `paused: true` e depois
sem, com a posição.

## Tocando agora

`nowPlaying(info)` mostra a música pra todo mundo na sala, com a capa de fundo e o tempo
correndo: na barra de cima, por padrão (cada pessoa escolhe o lugar em Configurações >
Aplicativo > Tocando agora). Se mais de um bot mandar, vale o que está na voz.

| Campo | Tipo | Regra |
|---|---|---|
| `title` | string | **Obrigatório.** Até 120 caracteres. |
| `artist` | string | Até 120. Sem ele, aparece o nome do bot. |
| `album` | string | Até 120 (aparece ao passar o mouse). |
| `cover` | string | `https://...` (até 2000 caracteres, sem espaços, aspas, `<>` ou `\`) ou `data:image/png\|jpeg\|webp\|gif;base64,...` (até 400 mil caracteres, ~300 KB). Fora disso a capa fica de fora (`cover: null` na resposta) e o resto vale. |
| `duration` | number | Segundos, de 0 a 86400. Sem ele, só o tempo corrido aparece. |
| `position` | number | Segundos, de 0 a 86400. Padrão 0. |
| `paused` | boolean | `true` para o relógio. |

A sala conta o tempo sozinha a partir de `position` (com o relógio do servidor): mande de
novo só quando mudar (nova música, pausar, continuar, pular pra outro ponto).

Respostas:

- `{ ok: true, nowPlaying }`: o que a sala está mostrando. Vem com `at`, a hora do
  servidor, em ms.
- `{ error: 'Falta o title (o nome da música).' }`: nada muda.
- `{ error: 'Muitas atualizações seguidas: no máximo 20 a cada 10 s.' }`
- `{ error: 'Sem conexão com a sala (manda de novo ao voltar).' }`: o kit manda sozinho ao
  reconectar.

## Formatos

**Pessoa** (em `users`, `user-joined`, `user-updated`, `user-left`):

```js
{
  id: 'Azvj1oOUVk4rTtucAAAC', // muda a cada entrada
  name: 'Ana',
  sharing: false,             // transmitindo a tela
  voice: { muted: false, deafened: false },  // só se estiver na voz (bots: + path)
  bot: true,                  // só em bots
  nowPlaying: { ... },        // só em bots, com o "tocando agora"
  kind: 'obs', stream: 'bot_...', ownerId: '...',  // transmissão do OBS ou de bot (entrada à parte)
  // e ainda: since, hue, color, avatar, style, look (aparência na sala)
}
```

A transmissão de um bot aparece como uma entrada à parte (`kind: 'obs'`, `bot: true`,
`ownerId` = o `id` do bot), como as do OBS.

**Mensagem** (evento `chat`):

```js
{ id: 1764348000123, name: 'Ana', text: '!tocar musica.mp3', at: 1764348000123, color: '#7a5cff', bot: true /* só se for bot */,
  replyTo: { id, name, text },          // só se for resposta (text: um trecho da respondida)
  edited: 1764348060000,                // só se foi editada
  image: { url: '/chat-image/<hash>.png', width: 1280, height: 720 }, // só se tiver imagem
  reactions: [{ emoji: '👍', names: ['Ana', 'Bruno'] }] } // só se tiver reações
```

`text` vem limpo: sem caracteres de controle, até 500 caracteres. Compare comandos com
`text.trim()`. Uma mensagem com imagem pode vir com `text` vazio; a imagem fica no servidor
(`url` é o caminho dela).

## Limites

| O quê | Limite | Erro |
|---|---|---|
| Mensagem no chat | 500 caracteres (o resto é cortado) | `Mensagem vazia.` |
| Mensagens no chat | 5 a cada 5 s | `Aguarde um instante para mandar mais mensagens.` |
| Reações | 15 a cada 5 s; até 20 emojis diferentes por mensagem | `Aguarde um instante para reagir de novo.` / `Essa mensagem já tem reações demais.` |
| Edições | 5 a cada 5 s; só as mensagens do próprio bot, enquanto estão no histórico | `Você só pode editar as suas mensagens.` / `Essa mensagem não está mais no chat.` |
| "Tocando agora" | 20 a cada 10 s | `Muitas atualizações seguidas: no máximo 20 a cada 10 s.` |
| Nome do bot | 24 caracteres | (no painel) |
| Bots no servidor | 20 | (no painel) |
| Conexões de mídia / ICE | 120 por minuto (`TURN_ISSUE_PER_MINUTE`) | HTTP 429, com `Retry-After` |
| Voz / transmissão | uma de cada por bot | outra tentativa substitui a anterior |

## Erros comuns

| Sintoma | Causa | Solução |
|---|---|---|
| `connect()` rejeita com "Token de bot inválido." | Token errado, gerado outro ou bot apagado | Copie o token de novo no painel (**Gerar outro token**). |
| `joinVoice()` rejeita com 404 | Servidor sem o servidor de mídia | Use a imagem Docker (ou configure o MediaMTX, veja o README). |
| Erro de certificado (`self-signed certificate`) | HTTPS autoassinado da imagem Docker | `insecure: true`, ou o certificado do Tailscale no servidor. |
| O bot está na voz mas ninguém ouve | ffmpeg mandando pra outra porta, outro codec (não Opus) ou sem `-re` | Use a porta de `joinVoice()`, `-c:a libopus -ar 48000`, `-re`. |
| Música acelerada ou cortada | Sem `-re`, ou dois ffmpeg na mesma porta | Um ffmpeg por vez, com `-re` (pare o anterior antes de começar o próximo). |
| Transmissão preta | Vídeo sem SPS/PPS em cada quadro-chave, com B-frames ou perfil que o navegador não abre | `-profile:v baseline -bf 0 -bsf:v dump_extra -g 60`. |
| Transmissão fica num quadrado preto pequeno | Nenhum vídeo chegou ainda (é o quadro de espera do kit) | Confira o ffmpeg do vídeo e a `videoPort`. |
| O banner não aparece | Sem `title`, ou mandado antes de `connect()` | Veja o `error` da resposta de `nowPlaying`. |
| O tempo do banner pula | `position` desatualizada | Mande `position` certa só ao mudar (pausar, continuar, pular). |
| O bot aparece como "DJ (2)" | Já havia alguém com o mesmo nome | Renomeie o bot ou a pessoa. |
| O bot cai sozinho e não volta (`removed`) | Gerou outro token, apagou, ou o mesmo token entrou em outro programa | Um programa por token. |
| `Aguarde um instante para mandar mais mensagens.` | Mais de 5 mensagens em 5 s | Junte as respostas numa mensagem (até 500 caracteres). |

## Protocolo (outras linguagens)

O kit é só uma camada sobre isto. Qualquer cliente Socket.IO v4 e WHIP serve (Python:
`python-socketio` + `aiortc`; GStreamer: `whipsink`).

### Sala (Socket.IO v4)

Conecte no endereço da sala com `auth: { bot: '<token>' }` (WebSocket). Token errado:
`connect_error` com a mensagem `Token de bot inválido.`.

| Recebe | Dados |
|---|---|
| `bot:ready` | `{ id, name, users: Pessoa[], now, boot, room }`. `now`: hora do servidor (ms). `boot` muda quando o servidor reinicia: refaça a voz e a transmissão. `room`: `{ id, name }`, a sala do bot (escolhida na administração; sem escolha, a primeira). `users` e os eventos abaixo são só dessa sala. |
| `room:moved` | `{ room, users: Pessoa[], chat, how }`: a administração mudou o bot de sala (ou apagou a dele). Troque a lista de pessoas por `users`. |
| `chat:message` | `Mensagem` (inclui as do próprio bot), com `room`: o bot recebe só o chat da sala dele |
| `chat:edited` | `{ id, text, edited }` |
| `chat:reaction` | `{ id, emoji, name, on, reactions }` |
| `user:joined` / `user:updated` | `Pessoa` |
| `user:left` | `{ id }` |
| `bot:removed` | `{ reason: 'token' \| 'deleted' \| 'replaced' }`, logo antes de o servidor desconectar |

| Manda | Dados | Resposta (ack) |
|---|---|---|
| `chat:send` | o texto (string) ou `{ text, replyTo }` | `{ ok: true, id }` ou `{ error }` |
| `chat:edit` | `{ id, text }` | `{ ok: true }` ou `{ error }` |
| `chat:react` | `{ id, emoji, on? }` | `{ ok: true, on }` ou `{ error }` |
| `bot:now-playing` | o objeto do "tocando agora" ou `null` | `{ ok: true, nowPlaying }` ou `{ error }` |

Desconectado com o motivo `io server disconnect` **sem** `bot:removed` antes: o servidor
está reiniciando. Conecte de novo depois de 1 s (o Socket.IO não tenta sozinho nesse caso).

### Voz e transmissão (WHIP)

Todas as rotas com `Authorization: Bearer <token>`.

| Rota | Corpo | Resposta |
|---|---|---|
| `GET /ice-servers` | | `RTCIceServer[]` (o TURN da sala). Use na sua conexão. |
| `POST /bot/voice` | oferta SDP (`application/sdp`), só envio, uma trilha Opus | `201` + resposta SDP; `Location` da sessão |
| `POST /bot/stream` | oferta SDP, só envio: vídeo (H.264; VP8, VP9 e AV1 também passam) e, se quiser, uma trilha Opus | `201` + resposta SDP; `Location` |
| `PATCH <Location>` | `application/trickle-ice-sdpfrag` | `204` |
| `DELETE <Location>` | | sai da voz / para a transmissão |

Respostas de erro: `401 { error: 'Token de bot inválido.' }`, `403 { error: 'Sessão de outro
bot.' }` (PATCH/DELETE com o `Location` de outro bot), `404` (sem servidor de mídia),
`429` (com `Retry-After`), `502 Servidor de mídia indisponível`, `503 Servidor de mídia
ocupado` (`Retry-After: 1`).

- Mande o primeiro pacote de cada trilha em até 2 s depois de conectar (silêncio Opus:
  `f8 ff fe`, a cada 20 ms), senão a sessão fecha.
- Um novo `POST` substitui a sessão anterior do mesmo tipo.
- A voz aparece na sala (em `voice` do bot) quando o servidor de mídia confirma o áudio,
  em até ~2 s; a transmissão aparece como uma entrada à parte. Quem está na voz ouve pelo
  servidor (WHEP), cada um com o próprio volume.
- A conexão caiu (ICE `failed`) ou `boot` mudou: faça o `POST` de novo.

## Checklist

1. Bot criado no painel, token numa variável de ambiente.
2. `await bot.connect()` antes de tudo. Trate `removed` (encerrar ou avisar).
3. `joinVoice()` / `startStream()` e só então o ffmpeg, com `-re` e a porta devolvida.
4. Um ffmpeg por porta; pare o anterior antes do próximo.
5. `nowPlaying` com `title` (e `duration`/`position`) a cada música, pausa e retomada;
   confira o `error`.
6. Respostas no chat: no máximo 5 a cada 5 s.
7. Ao terminar a fila: `nowPlaying(null)`, `leaveVoice()`, `stopStream()`.

# API de bots

Referência completa pra montar um bot da sala: o que mandar, o que volta, os limites e os
erros. O guia rápido (criar o bot, rodar o bot de música de exemplo, juntar com o bot do
Discord) está no [BOTS.md](BOTS.md).

```
seu bot ──Socket.IO (token)──▶ sala: lista, chat, comandos com /, "tocando agora"
   │
   ├─ ffmpeg ──RTP──▶ 127.0.0.1:porta ──kit (WHIP)──▶ voz da sala      (Opus)
   └─ ffmpeg ──RTP──▶ 127.0.0.1:porta ──kit (WHIP)──▶ transmissão      (H.264)
```

O que um bot faz:

- **Chat**: lê, manda, responde, edita as próprias mensagens e reage com emoji.
- **Comandos com `/`**: registra os comandos (nome, descrição e opções); quem digita `/` no chat
  vê a lista e completa com clique, setas e Tab. O bot recebe cada uso já com as opções
  separadas e conferidas, e responde pra todos ou só pra quem usou.
- **Voz**: toca áudio pra quem está na voz (cada um com o próprio volume).
- **Transmissão**: vídeo (um visualizador, por exemplo), como uma transmissão da sala.
- **Tocando agora**: a música atual com capa e tempo, na barra de cima de todo mundo.

## Antes de começar

- **Servidor**: voz e transmissão de bot precisam do servidor de mídia (a imagem Docker já
  vem com ele). Sem ele, o bot entra na sala e usa o chat, os comandos e o "tocando agora",
  mas `POST /bot/voice` e `/bot/stream` respondem 404.
- **Bot**: crie no painel (`/admin` > **Bots**). O token (`wssbot_...`) aparece uma vez só.
  Guarde fora do código (variável de ambiente). **Gerar outro token** e **Apagar** tiram o
  bot da sala na hora. A sala do bot também se escolhe no painel (sem escolha: a primeira).
- **No PC do bot**: Node 18+ e `ffmpeg` (e `yt-dlp` pra tocar links). Só o chat e os comandos
  não precisam do `ffmpeg`.
- **HTTPS autoassinado** (imagem Docker sem o certificado do Tailscale): `insecure: true` no
  kit. Com o certificado do Tailscale, não precisa.

## Kit em Node (recomendado)

O kit é o `bots/wss-bot.js` (copie a pasta `bots` pro seu projeto, ou use direto dela).

```sh
cd bots && npm install    # node-datachannel e socket.io-client
```

```js
const { spawn } = require('node:child_process');
const { WssBot } = require('./wss-bot');

const bot = new WssBot({ server: 'https://sala.exemplo.ts.net:3000', token: process.env.WSS_BOT_TOKEN });

// Comandos: a sala mostra a lista quando alguém digita /.
bot.commands([
  { name: 'tocar', description: 'Toca uma música', options: [
    { name: 'musica', description: 'Link ou nome do arquivo', type: 'string', required: true }] },
  { name: 'volume', description: 'Muda o volume', options: [
    { name: 'nivel', description: 'De 0 a 100', type: 'integer', required: true, min: 0, max: 100 }] },
  { name: 'fila', description: 'Mostra a fila só pra você' },
]);

bot.on('command', async (cmd) => {
  if (cmd.name === 'tocar') await bot.reply(cmd, `Tocando ${cmd.options.musica}`);
  if (cmd.name === 'volume') await bot.react(cmd, '🔊');
  if (cmd.name === 'fila') await bot.reply(cmd, 'A fila está vazia.', { private: true });
});
bot.on('chat', async (msg) => {
  if (msg.command) return;                       // os usos de comando chegam no 'command'
  if (msg.text.trim() === 'oi') await bot.reply(msg, `Oi, ${msg.name}!`);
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
| `commands(lista)` | `Promise<{ ok: true, commands } \| { error }>` | Registra os comandos (veja [Comandos](#comandos)). Troca a lista inteira; `[]` tira todos. Pode chamar antes de `connect()`: registra ao entrar e resolve com a resposta. O kit registra de novo sozinho a cada volta. Nunca rejeita. |
| `say(texto, { replyTo, private })` | `Promise<{ ok: true, id, private? } \| { error }>` | Manda no chat. `replyTo`: o `id` da mensagem respondida. `private: true` (com o `replyTo` de um uso de comando): só quem usou vê. `id`: o da mensagem nova. Nunca rejeita. |
| `reply(mensagem, texto, { private })` | `Promise<{ ok: true, id, private? } \| { error }>` | Responde à mensagem ou ao uso de comando (o objeto do evento ou o `id`). `private: true`: só quem usou o comando vê. Nunca rejeita. |
| `react(mensagem, emoji, on?)` | `Promise<{ ok: true, on } \| { error }>` | Reage com um emoji (qualquer um, com tom de pele e bandeiras). Serve pra um uso de comando também. Sem `on`, liga ou desliga; `true`/`false` força. Nunca rejeita. |
| `edit(mensagem, texto)` | `Promise<{ ok: true } \| { error }>` | Edita uma mensagem do próprio bot. Nunca rejeita. |
| `delete(mensagem)` | `Promise<{ ok: true } \| { error }>` | Apaga uma mensagem do próprio bot. Nunca rejeita. |
| `typing(on?)` | nada | Mostra "está digitando" na sala. Some em 6 s ou quando a mensagem chega; `false` tira antes. |
| `nowPlaying(info \| null)` | `Promise<{ ok: true, nowPlaying } \| { error }>` | Mostra o que está tocando (veja [Tocando agora](#tocando-agora)). `null` tira. Nunca rejeita. |
| `scenes()`, `sceneLayer(dono, camada, mudança)`, `sceneImage(buffer)` | `Promise<…>` | Mudam a cena de quem pôs o bot de moderador (veja [Cenas](#cenas)). Nunca rejeitam. |
| `joinVoice()` | `Promise<{ port, payloadType: 111 }>` | Entra na voz. Chamar de novo com a voz ligada devolve a mesma porta. |
| `leaveVoice()` | `Promise<void>` | Sai da voz. |
| `startStream({ audio })` | `Promise<{ videoPort, videoPayloadType: 96, audioPort?, audioPayloadType? }>` | Começa a transmissão. `audio: true` dá também uma porta de áudio (o som da transmissão, separado da voz). Chamar de novo devolve as mesmas portas. |
| `stopStream()` | `Promise<void>` | Para a transmissão. |
| `voiceUsers()` | `Pessoa[]` | Quem está na voz agora (sem bots). Bom pra sair quando ficar vazio. |
| `close()` | `Promise<void>` | Sai de tudo e desconecta. |

`joinVoice()` e `startStream()` rejeitam com `WssBotError` quando o servidor recusa:
`status` 401 (token), 404 (sem servidor de mídia), 429 (muitas tentativas), 502/503
(servidor de mídia fora ou ocupado). Uma voz e uma transmissão por bot.

Os erros da sala chegam em português. Para recebê-los em outra língua, mande o cabeçalho
`Accept-Language` na conexão (`en`, `es`, `fr`, `de`, `it`, `ru`, `ja` ou `zh-CN`).

Os métodos que "nunca rejeitam" devolvem `{ error: 'Sem conexão com a sala.' }` quando o bot
está desconectado. Menos dois: o `nowPlaying` fica guardado e vai ao voltar; o `commands`
espera a volta e resolve com a resposta de lá.

### Propriedades

| Propriedade | |
|---|---|
| `me` | `{ id, name }` do bot (o nome pode ganhar ` (2)` se já houver alguém com o mesmo). O `id` muda a cada entrada. |
| `room` | `{ id, name }`: a sala do bot (muda com `room-moved`). |
| `users` | `Map<id, Pessoa>` com quem está na sala (o bot fica de fora), sempre atualizado. |
| `serverOffset` | Relógio do servidor menos o daqui, em ms. |

### Eventos

| Evento | Argumentos | Quando |
|---|---|---|
| `ready` | `{ id, name }` | Entrou na sala (e a cada volta depois de cair). |
| `command` | `Uso de comando` | Alguém usou um comando do bot (veja [Receber um uso](#receber-um-uso)). |
| `chat` | `Mensagem` | Mensagem nova no chat (as do próprio bot não chegam). Os usos de comando também chegam aqui, com `command`: ignore os que têm `msg.command` se já trata o `command`. |
| `chat-edited` | `{ id, text, edited }` | Alguém editou uma mensagem (inclui as do bot). |
| `chat-deleted` | `{ id, name }` | Uma mensagem foi apagada (`name`: de quem era). |
| `reaction` | `{ id, emoji, name, on, reactions }` | Alguém reagiu (`on: true`) ou tirou a reação (`on: false`). `reactions`: a lista inteira da mensagem. Inclui as do bot. |
| `user-joined` | `Pessoa` | Alguém entrou (inclui transmissões do OBS e de bots). |
| `user-updated` | `Pessoa` | Alguém mudou (entrou/saiu da voz, mutou, começou a transmitir...). |
| `user-left` | `Pessoa` | Alguém saiu. |
| `room-moved` | `{ room, users, chat }` | A administração mudou o bot de sala (ou apagou a dele). `users` e `bot.users` já são os da sala nova; `chat`, o histórico dela. Os comandos vão junto. |
| `media` | `{ kind: 'voice' \| 'stream', state, error? }` | `state`: `connected`, `reconnecting` ou `closed`. |
| `removed` | `reason` | Tirado da sala: `'token'` (gerou outro), `'deleted'` (apagado) ou `'replaced'` (o mesmo token entrou de outro lugar). Não volta sozinho; a voz e a transmissão param. |
| `disconnect` | `reason` | A conexão com a sala caiu (o kit volta sozinho, menos depois de `removed`). |
| `error` | `Error` | Falha sem volta (ex.: token recusado ao reconectar; lista de comandos recusada ao voltar). Sem ouvinte, não derruba o processo. |

### O que o kit faz sozinho

- **Cair e voltar**: a conexão da sala volta sozinha. Se o servidor reiniciou (uma
  atualização do container, por exemplo), refaz a voz e a transmissão e manda de novo o
  "tocando agora" com o tempo certo. As portas locais não mudam: o ffmpeg continua rodando.
- **Comandos**: registra de novo a cada entrada (o servidor esquece quando o bot sai).
- **Silêncio e quadro preto**: o servidor espera o primeiro pacote de cada trilha só uns
  2 s. Até o áudio chegar (e nas pausas, entre músicas), a voz manda silêncio; a
  transmissão manda um quadro preto até o vídeo começar.
- **Numeração contínua**: cada ffmpeg novo (outra música, retomar com `-ss`) continua a
  mesma voz e a mesma transmissão, sem cortar o começo.
- **Ritmo do vídeo**: os quadros saem espalhados (sem rajadas que somem no caminho).

## Comandos

### Como fica na sala

1. A pessoa digita `/` no chat: aparece a lista dos comandos dos bots da sala, com a
   descrição e o nome do bot. O que ela digita depois da `/` filtra a lista.
2. **Setas** pra cima e pra baixo escolhem; **Tab**, **Enter** ou **clique** completam
   (`/volume `). **Esc** fecha.
3. Escolhido o comando, a lista mostra as opções dele (`/volume nivel`), com a opção atual
   em destaque e a descrição dela embaixo. Opção com escolhas, sim ou não, ou pessoa mostra
   as possibilidades, que se completam do mesmo jeito.
4. **Enter** manda. O servidor confere as opções: se falta uma obrigatória ou um valor não
   vale, a mensagem não sai, o texto fica no campo e aparece o erro (veja
   [Erros que a pessoa vê](#erros-que-a-pessoa-vê)).
5. O uso aparece no chat pra todo mundo, com o `/nome` destacado (como uma mensagem normal
   da pessoa), e o bot recebe o evento `command`.

Comando sem opção obrigatória: digitar o nome inteiro (`/fila`) e dar Enter já manda. Vale
também no chat em tela cheia e no chat de outra sala (com os comandos dos bots de lá).

### Registrar

`bot.commands(lista)`: a lista inteira, sempre (registrar de novo troca tudo; `[]` tira
todos). A sala atualiza na hora pra quem estiver digitando.

```js
const res = await bot.commands([
  { name: 'modo', description: 'Escolhe o modo de tocar', options: [
    { name: 'qual', description: 'O modo', required: true, choices: [
      { name: 'Lo-fi', value: 'lofi' }, { name: 'Rock pesado', value: 'rock' }] },
    { name: 'para', description: 'Pra quem dedicar', type: 'user' },
  ] },
]);
if (res.error) console.error(res.error); // a lista toda é recusada; nada muda
```

**Comando**

| Campo | Tipo | Regra |
|---|---|---|
| `name` | string | **Obrigatório.** 1 a 32 caracteres: letras minúsculas (com acento), números, `-` e `_`; começa com letra ou número. Maiúsculas viram minúsculas. Sem a `/`. Único no bot. |
| `description` | string | **Obrigatória.** 1 a 100 caracteres. Aparece na lista. |
| `options` | `Opção[]` | Até 10. As obrigatórias vêm antes das opcionais. Sem `options`: comando sem opção. |

**Opção**

| Campo | Tipo | Regra |
|---|---|---|
| `name` | string | **Obrigatório.** Mesmas regras do nome do comando. Único no comando. É a chave em `cmd.options`. |
| `description` | string | **Obrigatória.** 1 a 100 caracteres. Aparece embaixo da linha do comando enquanto a pessoa preenche. |
| `type` | string | `string` (padrão), `integer`, `number`, `boolean` ou `user`. |
| `required` | boolean | `true`: sem ela, a mensagem não sai. Padrão `false`. |
| `choices` | `{ name, value }[]` | Só em `string`, `integer` e `number`. De 1 a 25. `name`: o que aparece e o que a pessoa digita (1 a 100 caracteres, sem repetir). `value`: o que o bot recebe (string de até 100, inteiro ou número, conforme o `type`; sem `value`, vale o `name`). Em `string`, pode ser só o texto: `choices: ['pop', 'rock']`. |
| `min`, `max` | number | Só em `integer` e `number`. Limites aceitos (inclusive). |

**Tipos**

| `type` | A pessoa digita | O bot recebe |
|---|---|---|
| `string` | Texto. A **última** opção de texto (sem `choices`) fica com o resto da linha, com espaços. Nas outras: uma palavra, ou várias entre aspas (`"duas palavras"`). | string, até 500 caracteres |
| `integer` | `42`, `-3` | number (inteiro) |
| `number` | `2.5` ou `2,5` | number |
| `boolean` | `sim`/`não`, `s`/`n`, `true`/`false`, `on`/`off`, `ligar`/`desligar`, `1`/`0` (sem diferença de maiúscula ou acento) | `true` / `false` |
| `user` | O nome de alguém da sala, com ou sem `@` (a lista completa). Nome com espaço: na última opção, direto; nas outras, entre aspas. | `{ id, name }` da pessoa (bots valem) |
| com `choices` | O `name` ou o `value` de uma escolha (sem diferença de maiúscula ou acento). Com espaço: entre aspas (a lista já põe). | o `value` da escolha |

Opção opcional que a pessoa não preencheu não aparece em `cmd.options`.

### Receber um uso

```js
bot.on('command', async (cmd) => {
  // /modo "Rock pesado" @Bia
  cmd.id;       // 1764348000123: o id da mensagem do uso no chat (pra responder e reagir)
  cmd.name;     // 'modo'
  cmd.options;  // { qual: 'rock', para: { id: 'Azvj1oOUVk4rTtucAAAC', name: 'Bia' } }
  cmd.args;     // '"Rock pesado" @Bia' (o que veio depois do nome, como foi digitado)
  cmd.text;     // '/modo "Rock pesado" @Bia'
  cmd.user;     // { id, name }: quem usou (o id muda a cada entrada da pessoa; o nome é único na sala)
  cmd.at;       // hora do servidor (ms)
  cmd.room;     // id da sala
});
```

O servidor já conferiu tudo: as obrigatórias estão lá, os números estão nos limites, as
escolhas são das suas `choices` e as pessoas estão na sala. O bot não recebe uso com erro.

Dois bots com o mesmo comando: vale o que a pessoa escolheu na lista (cada linha mostra o
bot); digitado sem escolher, vai pro bot que entrou primeiro.

### Responder

| Como | Quem vê | Detalhes |
|---|---|---|
| `bot.reply(cmd, texto)` | Todos | Resposta comum, com a citação do uso em cima. |
| `bot.reply(cmd, texto, { private: true })` | Só quem usou | Marcada com **Só você vê**. Não fica no histórico (some ao recarregar), não recebe reação nem resposta e não se edita. Vale até 15 minutos depois do uso, só pros usos de comandos deste bot. |
| `bot.react(cmd, '✅')` | Todos | Reage no uso. Bom pra confirmar sem encher o chat. |
| `bot.say(texto)` | Todos | Mensagem solta, sem citação. |

Respostas privadas contam no limite de mensagens do bot (5 a cada 5 s), como as outras.

### Erros que a pessoa vê

Aparecem embaixo do campo do chat; a mensagem não sai e o texto fica pra corrigir.

| Situação | Erro |
|---|---|
| Falta uma opção obrigatória | `Falta musica. Use /tocar <musica>.` |
| `integer` com outro valor | `nivel precisa ser um número inteiro.` |
| `number` com outro valor | `peso precisa ser um número.` |
| Fora de `min`/`max` | `nivel vai de 0 a 100.` (ou `precisa ser no mínimo X.` / `no máximo X.`) |
| `boolean` com outro valor | `suave precisa ser sim ou não.` |
| Fora das `choices` | `qual: escolha entre Lo-fi ou Rock pesado.` |
| `user` que não está na sala | `Ninguém chamado Carla na sala.` |
| Opções a mais | `Opções demais. Use /volume <nivel> [suave].` |

Na linha de uso, `<opção>` é obrigatória e `[opção]` é opcional.

### Erros ao registrar

`commands()` resolve com `{ error }` e a lista inteira fica de fora (a anterior continua):

| Erro | Causa |
|---|---|
| `Mande uma lista de comandos.` | Não é uma lista. |
| `No máximo 50 comandos.` | Mais de 50. |
| `Nome de comando inválido: X. Use letras minúsculas, números, - ou _, até 32.` | Nome com espaço, `/`, símbolo ou comprido demais. |
| `Comando repetido: /x.` | Dois comandos com o mesmo nome. |
| `Falta a descrição de /x.` | Sem `description`. |
| `/x: no máximo 10 opções, numa lista.` | `options` não é lista ou tem mais de 10. |
| `/x: nome de opção inválido...` / `/x: falta a descrição da opção y.` / `/x: opção repetida: y.` | Opção mal formada. |
| `/x: tipo inválido na opção y. Use string, integer, number, boolean ou user.` | `type` desconhecido. |
| `/x: as opções obrigatórias vêm antes das opcionais.` | Uma obrigatória depois de uma opcional. |
| `/x: escolhas inválidas na opção y...` / `/x: escolha inválida na opção y.` / `/x: escolha repetida na opção y: Z.` | `choices` vazio, com mais de 25, em `boolean`/`user`, com `value` do tipo errado ou nome repetido. |
| `/x: min e max inválidos na opção y.` | `min` maior que `max`, ou não inteiro num `integer`. |
| `A lista de comandos passa de 32 KB.` | Descrições e escolhas demais. |
| `Aguarde um instante para registrar os comandos de novo.` | Mais de 5 registros em 10 s. |

### Regras

- Bots não usam comandos: uma mensagem de bot que começa com `/` é uma mensagem comum.
- `/` com um nome que nenhum bot da sala tem é uma mensagem comum (sem erro).
- O uso de comando não se edita (`Não é possível editar um comando.`).
- Os comandos valem enquanto o bot está na sala; quando ele sai, somem da lista. No
  histórico, os usos antigos continuam com o `/nome` destacado.
- Cada pessoa vê os comandos dos bots da sala do chat aberto.

### Exemplo completo

Um bot só de chat (sem `ffmpeg`), com os cinco tipos de opção:

```js
const { WssBot } = require('./wss-bot');
const bot = new WssBot({ server: process.env.WSS_SERVER, token: process.env.WSS_BOT_TOKEN });
const votos = new Map(); // nome -> opção

bot.commands([
  { name: 'dado', description: 'Rola um dado', options: [
    { name: 'lados', description: 'Quantos lados', type: 'integer', min: 2, max: 1000 }] },
  { name: 'votar', description: 'Vota no jogo da noite', options: [
    { name: 'jogo', description: 'O jogo', required: true, choices: ['Fortnite', 'Minecraft', 'Valorant'] }] },
  { name: 'placar', description: 'Mostra os votos só pra você' },
  { name: 'dividir', description: 'Divide a conta', options: [
    { name: 'total', description: 'O valor, em reais', type: 'number', required: true, min: 0.01 },
    { name: 'pessoas', description: 'Pra quantas pessoas', type: 'integer', required: true, min: 1, max: 50 },
    { name: 'gorjeta', description: 'Mais 10%', type: 'boolean' }] },
  { name: 'abraco', description: 'Manda um abraço', options: [
    { name: 'pessoa', description: 'Pra quem', type: 'user', required: true }] },
]).then((res) => { if (res.error) console.error(res.error); });

bot.on('command', async (cmd) => {
  const o = cmd.options;
  if (cmd.name === 'dado') return bot.reply(cmd, `🎲 ${1 + Math.floor(Math.random() * (o.lados || 6))}`);
  if (cmd.name === 'votar') { votos.set(cmd.user.name, o.jogo); return bot.react(cmd, '🗳️'); }
  if (cmd.name === 'placar') {
    const conta = {};
    for (const jogo of votos.values()) conta[jogo] = (conta[jogo] || 0) + 1;
    const texto = Object.entries(conta).map(([j, n]) => `${j}: ${n}`).join(' · ') || 'Ninguém votou ainda.';
    return bot.reply(cmd, texto, { private: true });
  }
  if (cmd.name === 'dividir') {
    const cada = (o.total * (o.gorjeta ? 1.1 : 1)) / o.pessoas;
    return bot.reply(cmd, `R$ ${cada.toFixed(2).replace('.', ',')} pra cada`);
  }
  if (cmd.name === 'abraco') return bot.say(`🤗 ${cmd.user.name} mandou um abraço pra @${o.pessoa.name}`);
});

bot.on('removed', () => process.exit(1));
bot.connect().then((me) => console.log(`Na sala como ${me.name}.`), (e) => { console.error(e.message); process.exit(1); });
```

O bot de música (`bots/exemplos/musica.js`) usa os comandos também: `/tocar`, `/pular`,
`/parar`, `/fila` (resposta só pra quem pediu), `/pausar` e `/continuar`.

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

## Cenas

Quem transmite pode pôr o bot como moderador da cena (no editor de cenas, em Moderadores).
A partir daí o bot muda as camadas da cena dessa pessoa: o texto de uma camada de texto, a
imagem de uma camada de imagem, o endereço de uma página da web e se a camada aparece. Serve
para placar, enquete, contador de inscritos, a arte da música tocando e o que mais der.

```js
const { owners } = await bot.scenes();             // de quem o bot é moderador, com as cenas e camadas
await bot.sceneLayer('Ana', 'Placar', { text: '2 x 1' });
await bot.sceneLayer('Ana', 'Placar', { visible: false });
const img = await bot.sceneImage(fs.readFileSync('capa.png'));
await bot.sceneLayer('Ana', 'Capa', { src: img.url });
await bot.sceneLayer('Ana', 'Chat da Twitch', { url: 'https://www.twitch.tv/embed/canal/chat?parent=sala.exemplo.com' });
```

| Método | Retorno | Detalhes |
|---|---|---|
| `scenes()` | `Promise<{ owners } \| { error }>` | `owners`: `[{ id, name, live, scenes: [{ id, name, layers: [{ id, name, type, visible, text?, src?, url? }] }] }]`, só de quem está na sala do bot. `live`: o `id` da cena no ar. |
| `sceneLayer(dono, camada, mudança)` | `Promise<{ ok: true, layer } \| { error }>` | `dono`: o `id` ou o nick. `camada`: o `id` ou o nome (sem diferenciar maiúsculas). `mudança`: `{ text, visible, src, url, scene }`; sem `scene` (id ou nome), muda a cena no ar. |
| `sceneImage(buffer)` | `Promise<{ ok: true, url, width, height } \| { error }>` | PNG, JPG, WebP ou GIF até 2 MB e 4096 px de lado. Use o `url` em `sceneLayer(..., { src })`. |

Regras: `text` só em camada de texto (até 600 caracteres), `src` só em imagem e com um
endereço do próprio servidor (o que `sceneImage` devolve ou outra imagem das cenas), `url` só
em página da web e com `https://`. Até 30 mudanças a cada 10 s e 10 imagens por minuto. Quem
transmite tira o bot de moderador quando quiser; aí tudo responde `{ error }`.

## Tocando agora

`nowPlaying(info)` mostra a música pra todo mundo na sala, com a capa de fundo e o tempo
correndo: na barra de cima, por padrão (cada pessoa escolhe o lugar em Configurações >
Aplicativo > Tocando agora). Se mais de um bot mandar, vale o que está na voz. No app do PC,
quem está na voz com o bot vê a música também no controle de mídia do Windows.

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

Mande o `nowPlaying` logo ao abrir o ffmpeg. Se o som demorar a começar (um link demora
mais que um arquivo), o kit manda de novo no primeiro pacote de som, e o tempo vale de
quando o som começa. Quem ouve na voz também desconta o atraso do som até ele: a letra
dos wallpapers e o tempo no controle de mídia do Windows seguem o que se ouve.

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
  playing: 'Fortnite',        // só se a pessoa mostra o jogo que está jogando
  kind: 'obs', stream: 'bot_...', ownerId: '...',  // transmissão do OBS ou de bot (entrada à parte)
  source: 'game', title: 'Fortnite',  // transmissão pelo app: app, game ou camera; title é o que vai nela
  // e ainda: since, hue, color, avatar, style, look (aparência na sala)
}
```

A transmissão de um bot aparece como uma entrada à parte (`kind: 'obs'`, `bot: true`,
`ownerId` = o `id` do bot), como as do OBS.

**Mensagem** (evento `chat`):

```js
{ id: 1764348000123, name: 'Ana', text: '/tocar musica.mp3', at: 1764348000123, color: '#7a5cff',
  bot: true,                            // só se for bot
  command: { name: 'tocar', bot: 'DJ', to: '<id do bot na sala>' }, // só se for uso de comando
  replyTo: { id, name, text },          // só se for resposta (text: um trecho da respondida)
  edited: 1764348060000,                // só se foi editada
  image: { url: '/chat-image/<hash>.png', width: 1280, height: 720 }, // só se tiver imagem
  images: [{ url, width, height }, ...], // só com 2 a 10 imagens (o mosaico); image é a primeira
  files: [{ url: '/chat-file/<id>/manual.pdf', name, size, kind }], // só com arquivos (até 10); kind: video, audio, pdf ou file
  reactions: [{ emoji: '👍', names: ['Ana', 'Bruno'] }] } // só se tiver reações
```

`text` vem limpo: sem caracteres de controle, até 500 caracteres. Compare comandos de texto
com `text.trim()`. Uma mensagem com imagem ou arquivo pode vir com `text` vazio; a imagem fica no
servidor (`url` é o caminho dela). Com várias imagens, `images` traz todas, na ordem.
`command.to` compara com `bot.me.id` pra saber se o uso é
deste bot (no histórico de antes do servidor reiniciar, vem sem `to`).

**Uso de comando** (evento `command`): veja [Receber um uso](#receber-um-uso).

## Limites

| O quê | Limite | Erro |
|---|---|---|
| Mensagem no chat | 500 caracteres (o resto é cortado) | `Mensagem vazia.` |
| Mensagens no chat (inclui respostas privadas) | 5 a cada 5 s | `Aguarde um instante para mandar mais mensagens.` |
| Reações | 15 a cada 5 s; até 20 emojis diferentes por mensagem | `Aguarde um instante para reagir de novo.` / `Essa mensagem já tem reações demais.` |
| Edições | 5 a cada 5 s; só as mensagens do próprio bot, enquanto estão no histórico | `Você só pode editar as suas mensagens.` / `Essa mensagem não está mais no chat.` |
| Comandos por bot | 50, com até 10 opções e 25 escolhas por opção; a lista toda até 32 KB | veja [Erros ao registrar](#erros-ao-registrar) |
| Registros de comandos | 5 a cada 10 s | `Aguarde um instante para registrar os comandos de novo.` |
| Resposta privada | até 15 min depois do uso; só pros usos deste bot | `A resposta privada só vale para um comando deste bot, em até 15 minutos.` / `Quem usou o comando saiu da sala.` |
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
| O `/` não mostra os comandos do bot | `commands()` com `error`, bot em outra sala, ou o bot caiu | Confira a resposta de `commands()` e a sala do bot no painel. |
| O comando chega duas vezes no bot | Tratando no `chat` e no `command` | No `chat`, ignore as mensagens com `msg.command`. |
| O bot não recebe o uso | A pessoa escolheu o mesmo comando de outro bot, ou digitou com erro (a mensagem não saiu) | Nomes de comando diferentes entre os bots da sala. |
| `A resposta privada só vale...` | `private: true` sem o `id` de um uso de comando deste bot, ou depois de 15 min | Responda com o objeto do evento `command` (`bot.reply(cmd, texto, { private: true })`). |
| O bot está na voz mas ninguém ouve | ffmpeg mandando pra outra porta, outro codec (não Opus) ou sem `-re` | Use a porta de `joinVoice()`, `-c:a libopus -ar 48000`, `-re`. |
| Música acelerada ou cortada | Sem `-re`, ou dois ffmpeg na mesma porta | Um ffmpeg por vez, com `-re` (pare o anterior antes de começar o próximo). |
| Transmissão preta | Vídeo sem SPS/PPS em cada quadro-chave, com B-frames ou perfil que o navegador não abre | `-profile:v baseline -bf 0 -bsf:v dump_extra -g 60`. |
| Transmissão fica num quadrado preto pequeno | Nenhum vídeo chegou ainda (é o quadro de espera do kit) | Confira o ffmpeg do vídeo e a `videoPort`. |
| O banner não aparece | Sem `title`, ou mandado antes de `connect()` | Veja o `error` da resposta de `nowPlaying`. |
| O tempo do banner pula | `position` desatualizada | Mande `position` certa só ao mudar (pausar, continuar, pular). |
| O bot aparece como "DJ (2)" | Já havia alguém com o mesmo nome | Renomeie o bot ou a pessoa. |
| O bot cai sozinho e não volta (`removed`) | Gerou outro token, apagou, ou o mesmo token entrou em outro programa | Um programa por token. |
| `Aguarde um instante para mandar mais mensagens.` | Mais de 5 mensagens em 5 s | Junte as respostas numa mensagem (até 500 caracteres), ou reaja em vez de responder. |

## Protocolo (outras linguagens)

O kit é só uma camada sobre isto. Qualquer cliente Socket.IO v4 e WHIP serve (Python:
`python-socketio` + `aiortc`; GStreamer: `whipsink`).

### Sala (Socket.IO v4)

Conecte no endereço da sala com `auth: { bot: '<token>' }` (WebSocket). Token errado:
`connect_error` com a mensagem `Token de bot inválido.`.

| Recebe | Dados |
|---|---|
| `bot:ready` | `{ id, name, users: Pessoa[], now, boot, room }`. `now`: hora do servidor (ms). `boot` muda quando o servidor reinicia: refaça a voz e a transmissão. `room`: `{ id, name }`, a sala do bot (escolhida na administração; sem escolha, a primeira). `users` e os eventos abaixo são só dessa sala. Registre os comandos de novo a cada `bot:ready`. |
| `room:moved` | `{ room, users: Pessoa[], chat, how }`: a administração mudou o bot de sala (ou apagou a dele). Troque a lista de pessoas por `users`. Os comandos vão junto. |
| `bot:command` | `Uso de comando`: `{ id, name, options, args, text, user: { id, name }, at, room }` |
| `chat:message` | `Mensagem` (inclui as do próprio bot e os usos de comando, com `command`), com `room`: o bot recebe só o chat da sala dele |
| `chat:edited` | `{ id, text, edited }` |
| `chat:reaction` | `{ id, emoji, name, on, reactions }` |
| `chat:deleted` | `{ id, name }` (`name`: de quem era). As respostas a ela ficam com `replyTo: { id, name, text: '', deleted: true }`. |
| `chat:commands-changed` | `{ room }`: a lista de comandos da sala mudou (pode ignorar). |
| `user:joined` / `user:updated` | `Pessoa` |
| `user:left` | `{ id }` |
| `bot:removed` | `{ reason: 'token' \| 'deleted' \| 'replaced' }`, logo antes de o servidor desconectar |

| Manda | Dados | Resposta (ack) |
|---|---|---|
| `bot:commands` | a lista de `Comando` (`[]` tira todos) | `{ ok: true, commands }` (a lista como ficou) ou `{ error }` |
| `chat:send` | o texto (string), `{ text, replyTo }` ou `{ text, replyTo, private: true }` (`replyTo`: o `id` de um uso de comando) | `{ ok: true, id }`, `{ ok: true, id, private: true }` ou `{ error }` |
| `chat:edit` | `{ id, text }` | `{ ok: true }` ou `{ error }` |
| `chat:delete` | `{ id }` (só as do bot) | `{ ok: true }` ou `{ error }` |
| `chat:typing` | `{ on }` | sem resposta |
| `chat:react` | `{ id, emoji, on? }` | `{ ok: true, on }` ou `{ error }` |
| `bot:now-playing` | o objeto do "tocando agora" ou `null` | `{ ok: true, nowPlaying }` ou `{ error }` |
| `scene:list` | `{}` | `{ owners }` (veja [Cenas](#cenas)) ou `{ error }` |
| `scene:layer` | `{ owner, layer, scene?, text?, visible?, src?, url? }` | `{ ok: true, layer }` ou `{ error }` |
| `scene:image` | a imagem (binário) | `{ ok: true, url, width, height }` ou `{ error }` |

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
2. `bot.commands([...])` com nome, descrição e opções; confira o `error` da resposta.
3. `await bot.connect()`. Trate `removed` (encerrar ou avisar).
4. `bot.on('command')` pros comandos; no `chat`, ignore as mensagens com `msg.command`.
5. Respostas que só interessam a quem pediu: `bot.reply(cmd, texto, { private: true })`.
6. `joinVoice()` / `startStream()` e só então o ffmpeg, com `-re` e a porta devolvida.
7. Um ffmpeg por porta; pare o anterior antes do próximo.
8. `nowPlaying` com `title` (e `duration`/`position`) a cada música, pausa e retomada;
   confira o `error`.
9. Respostas no chat: no máximo 5 a cada 5 s (reagir no uso não conta).
10. Ao terminar a fila: `nowPlaying(null)`, `leaveVoice()`, `stopStream()`.

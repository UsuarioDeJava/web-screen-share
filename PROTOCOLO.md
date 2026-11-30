# Protocolo celular ↔ app do PC (WSS Mobile)

O celular é uma tela a mais da sessão que está aberta no app do PC. Ele **só fala com o
PC**: o PC repassa as transmissões e a voz que já recebe, e o que o celular faz (chat,
reação, marcação, voz) sai pela conexão do PC com a sala.

## Porta

- **HTTP em `0.0.0.0:38218`** (TCP), aberta só com o app na sala e (celular pareado ou QR
  aberto). O celular digita só o IP.
- Recusar requisição com `Origin`. Erros em `text/plain`, curtos, em português.
- Mídia: WebRTC entre a **página da sala** (Electron) e o WebView do celular, sem
  STUN/TURN (`iceServers: []`). Os dois lados trocam o nome `.local` dos candidatos por um
  IP: o PC usa o endereço local da conexão do celular; o celular, o IP dele na rede do PC.

## Endpoints

| | |
|---|---|
| `GET /mobile` | Sem senha. `200 {"app":"wss-mobile","name":"<PC>","version":1}` |
| `POST /mobile/pair` | `{"device","code"?}`. Com `code` do QR: na hora. Sem: o PC pergunta *Conectar o celular "<device>"?* (até 60 s; `403` recusou, `408` ninguém respondeu, `429` já tem pedido). `200 {"token":"<64 hex>","name"}`. Guardar só o hash do token, por aparelho, com **Remover**. |
| `GET /mobile/events` | `Bearer`. `text/event-stream`, uma mensagem JSON por `data:`; `: ok` a cada 15 s. `401` não pareado, `503` fora da sala. O primeiro evento é `{"type":"hello","client":"<id>","name","version":1}`. |
| `POST /mobile/send` | `Bearer` + `X-Client: <id do hello>`, corpo JSON `{"type":…}` (até 256 KB). `204`; `409` se aquela conexão de eventos acabou (o celular reconecta). |

QR: `wssmobile://pair?h=<IPv4s separados por vírgula>&p=38218&c=<código>` (24 bytes
base64url, uso único, 10 min).

## Mensagens (JSON)

### PC → celular (`/mobile/events`)

- `hello` — da porta, ao conectar.
- `state` — `{me:{id,name}, users:[{id,name,kind,source,bot,sharing,voice:{muted,deafened}|null,color,hue,ownerId}], streams:[{id,name,kind,source,mine,watching}], voice:{joined,joining,muted,deafened,noMic,phone}, reactions:[…]}`. Na resposta ao `hello` e a cada mudança.
- `chat` — `{history:[{id,name,text,at,bot?}]}` (últimas 200), na resposta ao `hello`.
- `room` — `{event, data}`: os eventos da sala como vieram do servidor, só estes:
  `chat:message`, `chat:cleared`, `react`, `draw`, `draw:undo`, `draw:clear`, `draw:release`, `ping`.
- `rtc` — `{id, sdp}` (oferta) · `{id, candidate}` · `{id, close:true, error?}`. `id` é
  `stream:<id da transmissão>` ou `voice`. **O PC sempre oferece.**
- `reply` — `{ref, error?}`: a resposta de um `emit` que levou `ref`.
- `bye` — `{reason}`: a porta vai fechar (saiu da sala, celular removido).

### Celular → PC (`/mobile/send`)

- `hello` — pede `state` e `chat`.
- `watch` — `{stream, on}`. `on:true`: o PC oferece `rtc` `stream:<id>` com um vídeo e um
  áudio `sendonly`, com as faixas que a sala recebe dessa transmissão (troca por
  `replaceTrack` quando ela reconecta). Se o PC não estava assistindo, passa a assistir e
  para de novo quando o celular sai. Assistida pelo celular, ela não congela com o app na bandeja.
- `rtc` — `{id, sdp}` (resposta) · `{id, candidate}` · `{id, close:true}`.
- `emit` — `{event, data, ref?}`, emitido no socket da sala como se fosse do PC. Só:
  `chat:send` (texto; o ack volta em `reply`), `react` `{stream,emoji}`,
  `draw` `{stream,id,points,end}`, `ping` `{stream,x,y}`, `draw:release`.
- `voice` — `{action}`: `join`, `leave`, `mic` (liga/desliga), `deafen`, e
  `phone` `{on}`: a voz vai pro celular. O PC oferece `rtc` `voice` com um áudio
  `sendrecv`: manda a voz de todo mundo misturada, e o áudio que volta do celular entra no
  lugar do microfone do PC. Enquanto isso o PC não toca a voz. `on:false` volta tudo.

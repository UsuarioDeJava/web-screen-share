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
- `state` — `{me:{id,name}, users:[{id,name,kind,source,bot,sharing,voice:{muted,deafened}|null,color,hue,ownerId,playing?}], streams:[{id,name,kind,source,mine,watching}], voice:{joined,joining,muted,deafened,noMic,phone}, camera:{on,phone}, room?:{id,name}, features?:["chat-reply"], reactions:[…]}`. Na resposta ao `hello` e a cada mudança. `camera.phone` é o `client` (do `hello`) quando a câmera no ar é a **deste** celular; senão `null`.
- `chat` — `{history:[mensagem]}` (últimas 200), na resposta ao `hello` e quando o PC troca
  de sala. Mensagem: `{id,name,text,at,bot?,private?,edited?,replyTo?:{id,name,text},
  reactions?:[{emoji,names}],command?:{name},image?:{url,width,height},share?:{kind,owner,game?,at?,to?}}`.
  Imagem e clipe aparecem só como cartão: o arquivo fica no servidor.
- `room` — `{event, data}`: os eventos da sala como vieram do servidor, só estes:
  `chat:message`, `chat:edited` `{id,text,edited}`, `chat:reaction` `{id,emoji,name,on,reactions}`,
  `chat:cleared`, `react`, `draw`, `draw:undo`, `draw:clear`, `draw:release`, `ping`. Só os
  da sala em que o PC está.
- `rtc` — `{id, sdp}` (oferta) · `{id, candidate}` · `{id, close:true, error?}`. `id` é
  `stream:<id da transmissão>`, `voice` ou `camera`. **O PC sempre oferece.**
- `camera` — `{on:true, facing:"user"|"environment"}`: abrir a câmera **sem perguntar**
  (`getUserMedia` com `facingMode`, ideal 1280×720, 30 fps). Logo depois vem `rtc`
  `camera` com uma oferta de **um vídeo `recvonly`** do lado do PC; se chegar antes da
  câmera abrir, o celular guarda e responde quando abrir (`replaceTrack` e
  `direction = 'sendonly'`). Qualquer codec: o PC recodifica pra sala. O PC espera até
  15 s. `{on:false}`: parar a câmera e fechar a conexão `camera`.
- `reply` — `{ref, error?}`: a resposta de um `emit` que levou `ref`.
- `bye` — `{reason}`: a porta vai fechar (saiu da sala, celular removido).

### Celular → PC (`/mobile/send`)

- `hello` — `{features:["camera"]}`: pede `state` e `chat`. Sem `features` (versão
  antiga), o PC não oferece a câmera desse celular.
- `watch` — `{stream, on}`. `on:true`: o PC oferece `rtc` `stream:<id>` com um vídeo e um
  áudio `sendonly`, com as faixas que a sala recebe dessa transmissão (troca por
  `replaceTrack` quando ela reconecta). Se o PC não estava assistindo, passa a assistir e
  para de novo quando o celular sai. Assistida pelo celular, ela não congela com o app na bandeja.
- `rtc` — `{id, sdp}` (resposta) · `{id, candidate}` · `{id, close:true}`.
- `emit` — `{event, data, ref?}`, emitido no socket da sala como se fosse do PC. Só:
  `chat:send` (texto, ou `{text, replyTo}` quando o estado tem `features: ["chat-reply"]`;
  o ack volta em `reply`), `chat:edit` `{id,text}` (as suas), `chat:react` `{id,emoji}`
  (liga ou desliga), `react` `{stream,emoji}`,
  `draw` `{stream,id,points,end}`, `ping` `{stream,x,y}`, `draw:release`.
- `voice` — `{action}`: `join`, `leave`, `mic` (liga/desliga), `deafen`, e
  `phone` `{on}`: a voz vai pro celular. O PC oferece `rtc` `voice` com um áudio
  `sendrecv`: manda a voz de todo mundo misturada, e o áudio que volta do celular entra no
  lugar do microfone do PC. Enquanto isso o PC não toca a voz. `on:false` volta tudo.
- `camera` — `{on:false, error?}`: a câmera parou do lado do celular. `error`:
  `"Sem permissão da câmera no celular."` · `"A câmera do celular não abriu."` (ocupada,
  falhou ou caiu) · `"O WSS Mobile saiu da tela."` (o Android corta a câmera com o app no
  fundo ou a tela apagada). Sem `error`: a pessoa desligou no celular.

## Câmera no celular

- A permissão `CAMERA` do Android é pedida **uma vez**, ao parear ou na primeira abertura
  ("Pra o PC poder ligar a câmera do celular"). Depois o WebView concede o vídeo sozinho;
  sem a permissão, nega na hora e o celular responde com o erro de permissão.
- Com a câmera ligada: aviso fixo **Câmera ligada pelo PC** com **Desligar**, e a tela
  fica acesa. A tela gira com o celular (mesmo com a rotação travada) e a
  imagem tomba junto: deitado, sai deitada. Se o Android não girar a imagem sozinho, o
  celular reabre a câmera e troca a faixa na mesma conexão (`replaceTrack`); a resolução
  muda no meio, e o PC precisa aceitar. Câmera e voz pelo celular podem ficar ligadas juntas (`camera` e `voice`).

## Voz no celular

- **Entrar na voz** pelo celular já passa a voz toda pra ele (som e microfone). O botão do
  celular devolve pro PC.
- O som sai como **mídia** (fone bluetooth em A2DP, sem "modo de chamada"): o app volta o
  áudio do Android pro modo normal quando o microfone do WebView tenta trocar. Com fone
  (bluetooth, com fio, USB), o microfone vai sem cancelamento de eco; no alto-falante, com.
- Com fone bluetooth, o microfone é o do celular (o do fone só funciona no modo de ligação).

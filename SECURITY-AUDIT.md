# Auditoria de segurança — Web Screen Share

- **Alvo:** branch `main` no commit `49af73c` (a imagem `ghcr.io/usuariodejava/web-screen-share` que está no ar).
- **Cenário:** servidor na internet com IP público, TCP 3100 do roteador → porta 3000 do container; UDP do TURN vai ser aberto em seguida. Considerados os dois modos: `ACCOUNTS=on` e contas desligadas.
- **Método:** leitura do servidor (`server/`), do entrypoint e do compose (`docker/`, `Dockerfile`, `docker-compose.yml`), das páginas (`public/`) e do app Electron (`desktop/`). Cada problema de servidor foi provado numa cópia local (`node server/index.js` em `localhost`, com `DATA_DIR` temporário). Nada foi testado contra o servidor público.
- **Correções já aplicadas** no branch `claude/security-audit`, um commit por grupo, com testes (seção "Correções aplicadas e testes", no fim).

## Resumo

| Gravidade | Qtde | Itens |
| --- | --- | --- |
| Crítica | 1 | C1 |
| Alta | 5 | A1, A2, A3, A4, A5 |
| Média | 7 | M1 a M7 |
| Baixa | 8 | B1 a B8 |

Estado: **corrigido no branch** = C1 parcial (o que é código), A1–A5, M2, M3 (parcial), B1. **Pendente** (exige configuração, versão nova do app ou mudança maior) = C1 (configuração), M1 (parte), M3 (CSP de scripts), M4, M5, M6, M7, B2–B8. O `SECURITY-FIXES-PROMPT.md` traz o passo a passo de tudo.

As mais graves, em uma linha:

1. **C1** — Com as contas desligadas, qualquer pessoa na internet entra na sala, assiste às telas, publica vídeo pelo OBS com qualquer nick e usa tudo que um participante usa.
2. **A1** — `/diag/down` e `/diag/up` sem login: qualquer um puxa ou envia 1 GB a cada 10 min por endereço (ilimitado com IPv6), saturando o upload de casa.
3. **A2** — Socket.IO aceitava conexões sem limite e mensagens de 8 MB antes do login: 30 conexões anônimas levaram o servidor de 89 MB para 334 MB de memória.
4. **A4** — A galeria repassava o `Content-Type` escolhido pelo app de outra pessoa: um app mexido entrega HTML que roda como a própria sala (XSS), rouba o token da sessão e, no app de desktop, alcança a ponte que controla o PC.
5. **A5** — Imagens do chat e das cenas sem teto de disco: uma conexão grava 80 MB por minuto que só saíam depois de um dia.

---

## Crítica

### C1. Contas desligadas + servidor na internet = sala aberta a qualquer um

- **Onde:** `server/index.js:30` (`ACCOUNTS_ON`), `server/index.js:873-887` (`authorizePublish`/`authorizeView` liberam tudo sem contas), `server/index.js:691` (`publicationAuth` = `OBS_PUBLISH_TOKEN`, opcional), `server/obs.js:75` (`POST /obs/:nick`), `docker-compose.yml` (`ACCOUNTS` comentado por padrão, `OBS_PUBLISH_TOKEN` comentado).
- **Pré-condição:** sem login, pela internet, com `ACCOUNTS` desligado (o padrão do compose e da loja do CasaOS).
- **Ataque:**
  1. Abrir `https://IP:3100/` e escolher qualquer nick (inclusive o de alguém que saiu, ou um parecido com outro: "Аna" com A cirílico).
  2. Assistir às telas, ouvir a voz, ler e escrever no chat de todas as salas (`chat:history`, `chat:send` com `room`).
  3. Sem nem abrir a página: `POST /obs/<nick>` com um SDP publica vídeo na sala com o nick escolhido (aparece como participante transmitindo); `POST /mtx/<caminho>/whep` assiste a qualquer transmissão do OBS.
  4. A partir daí, todos os itens marcados "com nick" deste relatório (M4, A5 etc.) viram "sem login".
- **Prova local** (MediaMTX falso que responde 201, só para ver o pedido chegar):
  ```sh
  LOCAL_TURN_SECRET=x MEDIAMTX_WEBRTC_URL=http://127.0.0.1:18889 MEDIAMTX_API_URL=http://127.0.0.1:18889 PORT=3903 node server/index.js
  curl -si -X POST -H 'Content-Type: application/sdp' --data-binary $'v=0\r\n' localhost:3903/obs/Admin
  # HTTP/1.1 201 Created
  # Link: <turn:localhost:3903?transport=udp>; rel="ice-server"; username="1797653469:wss-..."; credential="..."
  curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/sdp' --data-binary 'v=0' localhost:3903/mtx/obs_41646d696e/whep   # 201
  ```
- **Impacto:** perda total de confidencialidade da sala (telas, voz, chat), publicação de conteúdo abusivo com nome de outra pessoa, e superfície completa para DoS e para os ataques "com nick".
- **Correção:**
  1. **Agora, no servidor:** `ACCOUNTS=on` no compose (o painel cria as contas; a senha do Admin aparece uma vez no log). Com contas, `/obs/<nick>` exige a chave da conta e o WHEP exige sessão.
  2. Se precisar manter sem contas por um tempo: deixar o servidor só na rede local/Tailscale (fechar a porta no roteador) e definir `OBS_PUBLISH_TOKEN` (32+ caracteres aleatórios).
  3. Código (opcional, ver prompt): recusar `/obs/<nick>` sem contas e sem token, a menos que `OBS_OPEN_PUBLISH=1`.

---

## Alta

### A1. Teste de conexão (`/diag/down`, `/diag/up`) aberto a qualquer um — **corrigido**

- **Onde:** `server/diag.js:46` e `:71` (rotas), `server/index.js:1024` (`diag.routes(app)` sem nenhuma checagem).
- **Pré-condição:** sem login, mesmo com `ACCOUNTS=on`.
- **Ataque:** repetir `GET /diag/down?bytes=50331648` e `POST /diag/up` com 48 MB. A cota era 1 GB a cada 10 min **por endereço**, sem teto global; com IPv6, cada endereço do /64 é uma cota nova. Algumas máquinas saturam o upload de uma conexão residencial e derrubam a transmissão de todo mundo.
- **Prova local:**
  ```sh
  ACCOUNTS=on PORT=3902 node server/index.js
  curl -s -o /dev/null -w 'down %{http_code} %{size_download}\n' 'localhost:3902/diag/down?bytes=50000000'   # down 200 50000000
  head -c 40000000 /dev/zero | curl -s -X POST --data-binary @- localhost:3902/diag/up                  # {"bytes":40000000,...}
  ```
- **Impacto:** negação de serviço por banda, sem login.
- **Correção aplicada (`ac6ef0e`):** download e upload exigem `Authorization: Bearer <token>` emitido pelo evento `diag:permit`, só para quem entrou na sala (2 min, 8 usos); no máximo 4 transferências no servidor inteiro; cota do IPv6 pelo /64 (`server/address-key.js`). `public/js/connection-test.js` pede a autorização antes de medir. `/diag/ping` continua aberto (204, sem corpo).

### A2. Socket.IO sem limite de conexões e com mensagens de 8 MB antes do login — **corrigido**

- **Onde:** `server/index.js:378` (`maxHttpBufferSize: 8e6`), `server/index.js:1412` (nenhum limite por endereço ou total).
- **Pré-condição:** sem login, mesmo com `ACCOUNTS=on`.
- **Ataque:** abrir centenas de conexões WebSocket em `/socket.io/` e mandar mensagens de ~8 MB para um evento qualquer. Cada mensagem é lida e analisada inteira antes de ser descartada.
- **Prova local** (`poc3.js`, 30 conexões anônimas × 4 mensagens de 7,5 MB):
  ```
  RSS antes: 89 MB
  Pico de RSS com 30 conexões anônimas x 4 mensagens de 7,5 MB: 334 MB
  ```
  Script: conectar com `socket.io/client-dist/socket.io.js` (`transports: ['websocket']`) e `emit('qualquer-coisa', 'x'.repeat(7.5*1024*1024))`. Depois da correção: o servidor fica em 64 MB e as conexões caem.
- **Impacto:** esgotamento de memória e queda do container (derruba todos, OBS inclusive).
- **Correção aplicada (`415db9a`):** `maxHttpBufferSize: 3e6` (o maior pedaço legítimo é o de 1 MB da galeria); até 32 conexões por endereço (IPv6: /64) e 2048 no total (`server/socket-limits.js`, variáveis `SOCKET_MAX_PER_ADDRESS` e `SOCKET_MAX_TOTAL`).

### A3. Dependências com DoS conhecidos — **corrigido**

- **Onde:** `package-lock.json` (engine.io 6.6.10, ws 8.21.3, socket.io-adapter 2.5.8, body-parser 1.20.8).
- **Pré-condição:** sem login.
- **Falhas:** GHSA-v775-f652-7rv6 e GHSA-c8pq-854x-25q2 (engine.io: queda por erro no upgrade e esgotamento de memória), GHSA-37g9-w4hg-h9qr (ws: memória com pongs automáticos), GHSA-27r3-jxmh-p828 (body-parser: DoS com bytes depois de corpo comprimido).
- **Prova:** `npm audit` → "4 high severity vulnerabilities".
- **Correção aplicada (`8f03cab`):** `npm audit fix` (engine.io 6.6.13, ws 8.23.4, socket.io-adapter 2.5.9, body-parser 1.20.9). `npm audit` → 0. Sem dependências novas. O app de desktop (`desktop/package.json`) só tem Electron e electron-builder como dependências de build; não foi auditado pela rede.

### A4. XSS no domínio da sala pela galeria — **corrigido**

- **Onde:** `server/gallery.js:192` e `:211` (`Content-Type` = `first.type` / `r.type`, vindos do app de quem tem a galeria), `:213` (nome do download vindo do mesmo app), sem `nosniff`.
- **Pré-condição:** com nick (contas desligadas) ou com conta; a vítima precisa abrir o endereço do item (abrir a imagem numa aba, ou baixar).
- **Ataque:**
  1. O atacante entra na sala com um cliente próprio, liga a galeria (`gallery:state {on:true}`) e responde a `gallery:read` com `{ data: '<script>…</script>', type: 'text/html' }`.
  2. A vítima abre a galeria do atacante; o servidor entrega `/gallery/<chave>/<id>/media` como `text/html` no domínio da sala.
  3. O script roda como a sala: lê `localStorage['wss-session']` (token da conta, 60 dias). Com o token de uma conta com administração, `POST /admin/api/login {"session": …}` abre o painel.
  4. No app de desktop, a página da sala tem a ponte `window.wssDesktop`: o script pode declarar um controle remoto falso (`desktop:control-state`) e mandar teclas e cliques para o PC da vítima (`desktop:input-batch`).
  5. Variante: no "Baixar", o nome do arquivo vinha do atacante (`clipe.exe` com tipo `application/x-msdownload`).
- **Prova local** (`poc1.js`, contas desligadas):
  ```
  [galeria] http://localhost:3901/gallery/J2qq…/aaaaaaaaaaaaaaaaaaaaaaaa/media 200 text/html null <script>alert(document.domain)</script>
  ```
  Depois da correção: `404`, com `X-Content-Type-Options: nosniff`.
- **Impacto:** roubo de conta (inclusive de administração) e, no app de desktop, controle do mouse e do teclado do PC da vítima.
- **Correção aplicada (`0e928d4`):** só passam `video/mp4`, `image/png`, `image/jpeg`, `image/webp` (mídia) e `audio/wav` (voz); qualquer outro tipo dá 404. Todas as respostas da galeria levam `X-Content-Type-Options: nosniff` e `Content-Security-Policy: default-src 'none'; sandbox`. O nome baixado termina sempre com a extensão do tipo.

### A5. Imagens do chat e das cenas sem teto de disco — **corrigido**

- **Onde:** `server/chat-images.js:17` (`store`) e `:51` (só apaga as soltas depois de 1 dia), `server/scenes.js:188` (`storeAsset`, idem), `server/index.js:1027` (limpeza a cada 6 h).
- **Pré-condição:** com nick (contas desligadas = sem login) ou com conta.
- **Ataque:** pedir `asset:permit 'chat'` (10 por minuto por conexão) e mandar PNGs de 8 MB diferentes em `/asset-upload`, sem nunca usar no chat. Várias conexões multiplicam. O mesmo com `asset:permit 'scene'` (20 por minuto).
- **Prova local** (`poc2.js`):
  ```
  Em 1 minuto, 1 conexão gravou 80 MB em 10 arquivos nunca usados no chat
  ```
- **Impacto:** disco cheio em `/data` (onde ficam contas, chat e configurações): o servidor deixa de salvar e pode corromper estado.
- **Correção aplicada (`21233f8`):** teto da pasta (`CHAT_IMAGES_MAX_MB`, padrão 2048; `SCENE_ASSETS_MAX_MB`, padrão 1024), as que nada usa saem depois de 1 hora, limpeza a cada 10 min (`server/disk-quota.js`).

---

## Média

### M1. Credenciais TURN para quem não entrou e sem cota nas rotas de publicação — **cota corrigida; login pendente**

- **Onde:** `server/index.js:321` (`GET /ice-servers` sem login, mesmo com contas), `server/obs.js:25` (`credentialLimit` padrão é "passa tudo") e `server/index.js:679` (o `setupObs` nunca recebia `credentialLimit`).
- **Pré-condição:** sem login.
- **Ataque:** pegar credenciais em `/ice-servers` (120/min por endereço) ou nas rotas de publicação aceitas (`POST /obs/<nick>` sem contas e sem token, `/obs-publish/...`, `/bot/...`), cuja resposta 201 traz credenciais no cabeçalho `Link` sem nenhuma cota. Com duas alocações TURN, dois clientes do atacante retransmitem dados entre si pelo servidor (o coturn só alcança 127.0.0.1, então não há SSRF, mas há uso de banda). Cada credencial tem `user-quota=16` alocações; o total é 128.
- **Prova local:**
  ```sh
  ACCOUNTS=on LOCAL_TURN_SECRET=x … PORT=3904 node server/index.js
  curl -s localhost:3904/ice-servers   # [{"urls":["turn:localhost:3904?transport=udp",…],"username":"…","credential":"…"}]
  for i in $(seq 300); do curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'Authorization: Bearer x' -H 'Content-Type: application/sdp' --data-binary v=0 localhost:3904/obs/Admin; done | sort | uniq -c   # 300 401 (nenhum 429)
  ```
- **Impacto:** uso da banda do servidor como retransmissor e esgotamento das 128 alocações (quem precisa do TURN de verdade não conecta).
- **Correção:** aplicada (`1d181d3`): a mesma cota do `/ice-servers` vale para as rotas de publicação, IPv6 pelo /64. **Pendente:** com contas, exigir sessão no `/ice-servers` (precisa de versão nova do app, porque `desktop/obs-local.js:146` pede `/ice-servers` sem sessão); definir `TURN_MAX_BPS`/`TURN_BPS_CAPACITY`. Detalhes no prompt.

### M2. Força bruta distribuída em contas e scrypt sem limite de simultâneas — **corrigido**

- **Onde:** `server/accounts.js:194` (`tooMany`, só por endereço exato) e `:200` (`login`).
- **Pré-condição:** sem login, `ACCOUNTS=on`.
- **Ataque:** 10 tentativas a cada 5 min por endereço, sem limite por conta nem global. Com muitos endereços (ou trocando dentro do /64 do IPv6) não há limite. Cada tentativa roda um scrypt (N=16384, 16 MB, dezenas de ms) sem limite de simultâneas: muitas ao mesmo tempo esgotam CPU e memória. Senha mínima: 6 caracteres.
- **Prova:** leitura do código; o teste novo `contas: senhas erradas de muitos endereços…` falhava antes da correção (30 senhas erradas de 30 endereços e a 31ª tentativa ainda era conferida).
- **Correção aplicada (`06dabd5`):** até 30 senhas erradas por conta a cada 15 min, de qualquer endereço (alto o bastante para o dono não ficar trancado, que ainda usa a sessão aberta); no máximo 4 conferências ao mesmo tempo com fila de 64; endereço IPv6 pelo /64; os mapas de tentativas se limpam.

### M3. Sem cabeçalhos de segurança — **corrigido em parte**

- **Onde:** `server/index.js:92` (nenhum cabeçalho; só o `/admin` tinha `X-Frame-Options: DENY`).
- **Pré-condição:** sem login (clickjacking, sniffing).
- **Problema:** a sala podia ser posta num iframe de outro site; respostas sem `nosniff`; endereços com chave (`/gallery/<chave>`, `/replay/<chave>`) podiam ir no `Referer`; `X-Powered-By: Express`. E não há CSP de scripts, a principal barreira contra XSS — importante porque um XSS na sala alcança a ponte do app de desktop.
- **Prova:** `curl -si localhost:3902/ | head` → só `X-Powered-By`, `Content-Type`, `ETag`.
- **Correção aplicada (`1abc9c5`):** `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'; object-src 'none'; base-uri 'self'`, HSTS só com certificado de verdade, sem `X-Powered-By` (`server/security-headers.js`).
- **Pendente:** `script-src 'self'`. Hoje não dá: `public/js/wallpaper.js:242` monta os wallpapers HTML em `srcdoc`, que herda a CSP da sala e teria os scripts deles bloqueados. Caminho no prompt (Report-Only primeiro, depois mover o wallpaper para um iframe com `src` no protocolo `wss-wallpaper://`).

### M4. Sem contas, a identidade é o nick: editar mensagens e assumir a cena de outra pessoa

- **Onde:** `server/index.js:550` (`authorOf` = `n:<nick>`), `:1157` (editar só confere o autor), `server/scenes.js:20` (`keyOf` = `n:<nick>`; moderadores também por nick), reações por nome (`:1184`).
- **Pré-condição:** com nick, contas desligadas.
- **Ataque:** esperar Alice sair; entrar como "alice"; `chat:edit` nas mensagens dela (inclusive as do histórico salvo); `scene:open` abre a cena dela como dona; se o nick de um moderador estiver livre, entrar com ele edita a cena de outra pessoa.
- **Prova local** (`poc2.js`):
  ```
  Eve entrou como alice -> editar a mensagem da Alice: {"ok":true}
  scene:open (dona da cena da Alice): {"ok":true,"key":"n:alice",…}
  ```
- **Impacto:** falsificação de identidade e de mensagens já enviadas.
- **Correção:** `ACCOUNTS=on` (a identidade passa a ser a conta). Opcional sem contas: chave por navegador (prompt, item 2.4).

### M5. App de desktop: confiança no certificado e HTTP aceitos sem aviso forte

- **Onde:** `desktop/main.js:3047` (`certificate-error`), `desktop/main.js:351` (`normalizeServer` aceita `http://` para qualquer host).
- **Pré-condição:** mesma rede da vítima (Wi-Fi público, rede da faculdade) ou controle de DNS; precisa do app de desktop.
- **Ataque:** com o certificado autoassinado da imagem, o app pergunta uma vez e guarda a impressão digital. Se ela muda (um atacante no meio do caminho com certificado próprio), aparece **o mesmo diálogo** da primeira vez, com "Confiar neste servidor". Quem está acostumado a aceitar aceita. Com `http://` não há nem diálogo. A página falsa, no domínio do servidor, ganha a ponte completa: controle de teclado e mouse (`desktop:control-state` + `desktop:input-batch`), salvar arquivos, abrir pastas, publicar a tela.
- **Prova:** leitura do código (o fluxo do Electron não roda neste ambiente).
- **Impacto:** controle do PC de quem usa o app.
- **Correção:** certificado de verdade no servidor (domínio + Let's Encrypt, ou `tailscale cert`), que também acaba com o aviso no navegador. No app: quando a impressão digital guardada muda, aviso de erro com "Cancelar" como padrão; recusar `http://` fora de localhost, rede local e Tailscale. Exige versão nova do app (código no prompt).

### M6. Senha do painel sem tamanho mínimo e limite global que tranca o dono

- **Onde:** `server/admin-sessions.js:6-8` (qualquer `ADMIN_PASSWORD`; limite 6/min por endereço e 30/min global).
- **Pré-condição:** sem login, contas desligadas com `ADMIN_PASSWORD` definido.
- **Ataque:** com uma senha curta, 30 tentativas por minuto (43 mil por dia) de endereços diferentes acabam achando. E 30 tentativas erradas por minuto de qualquer lugar deixam o dono recebendo 429.
- **Impacto:** acesso ao painel (expulsar, apagar chat, mexer em bots e salas) ou painel indisponível.
- **Correção:** com `ACCOUNTS=on` o `ADMIN_PASSWORD` deixa de valer. Sem contas: senha aleatória de 20+ caracteres; código para avisar no log quando tiver menos de 16 (prompt).

### M7. Container rodando como root, sem `cap_drop` nem `no-new-privileges`

- **Onde:** `Dockerfile` (sem `USER`), `docker-compose.yml` e `casaos-store/Apps/web-screen-share/docker-compose.yml`.
- **Pré-condição:** uma falha de execução de código no Node, coturn ou MediaMTX.
- **Impacto:** root dentro do container com todas as capacidades padrão do Docker; mais fácil escalar.
- **Correção:** `security_opt: [no-new-privileges:true]` e `cap_drop: [ALL]` no compose (testar; o `SHM_SIZE` por remount já não funciona sem privilégio). Trocar para usuário sem root exige migrar a dona dos arquivos em `/data` (prompt).

---

## Baixa

### B1. Resumo do servidor e busca de galeria por nome sem login — **corrigido**

- **Onde:** `server/diag.js:91` (`diag:server`), `server/gallery.js:130` (`gallery:find`).
- **Pré-condição:** sem login, inclusive com `ACCOUNTS=on`.
- **Prova** (`poc1.js`): `diag:server -> {"node":"v22.23.5","cpus":4,"load":[…],"memory":{…},"storage":{…},"people":0,"rooms":1,…}`.
- **Impacto:** versão do Node, carga, memória, disco, quantas pessoas e transmissões, e se um nick está online com galeria.
- **Correção aplicada (`ac6ef0e`):** os dois exigem estar na sala.

### B2. Encerrar uma publicação OBS pelo endereço antigo sem a chave (contas ligadas)

- **Onde:** `server/obs.js:126` (`sessionAuth`: para `obs_*`, usa `publicationAuth`, que com contas é "passa tudo", `server/index.js:691`).
- **Pré-condição:** sem login, `ACCOUNTS=on`, e saber o UUID da sessão WHIP (só volta no `Location` para quem publicou).
- **Prova:** `curl -X DELETE localhost:3904/mtx/obs_41646d696e/whip/11111111-1111-1111-1111-111111111111` → 201 repassado ao MediaMTX.
- **Correção:** exigir a chave da conta também em `PATCH`/`DELETE` de `obs_*` (prompt).

### B3. Salas temporárias sem limite por endereço

- **Onde:** `server/rooms.js` (`createTemp`: 30 no total), `server/index.js` (`room:create`, 4 por minuto por conexão).
- **Pré-condição:** com nick ou conta.
- **Impacto:** cada conexão segura uma sala temporária (ao criar outra, a anterior fica vazia e some), mas 30 conexões da mesma pessoa ocupam todas as vagas e ninguém mais cria sala.
- **Correção:** no máximo 2 temporárias ocupadas por endereço (IPv6: /64) ou por conta (prompt).

### B4. O IP público de cada pessoa vai para os outros da sala

- **Onde:** `server/index.js:1829` (`address: clientAddress(socket)` em cada `signal`) e `server/control.js` (`peerAddress`).
- **Pré-condição:** com nick ou conta.
- **Impacto:** com o servidor na internet, quem está na sala vê o IP de casa dos outros (o WebRTC direto já expõe isso em parte). Aceitável numa sala de confiança; registrar.

### B5. Versão exposta em `/status` e `/version`

- **Pré-condição:** sem login.
- **Impacto:** facilita saber se o servidor está desatualizado. Aceitável (a sala usa para avisar de versão nova).

### B6. App de desktop: porta do celular escuta em toda a rede local

- **Onde:** `desktop/mobile-local.js` (`host = '0.0.0.0'`, pareamento pelo IP pergunta no PC; o intervalo de 30 s só vale depois de uma recusa).
- **Pré-condição:** mesma rede local que o PC com o app, com pareamento ativo.
- **Impacto:** alguém na rede pode repetir pedidos de pareamento e insistir no diálogo; pareado, manda mensagens para a sala como o celular. O pareamento por QR usa código aleatório de 24 bytes.
- **Correção:** intervalo também entre pedidos ignorados (sem resposta) e limite por hora (prompt, opcional).

### B7. Temas `.css` importados valem também no painel `/admin`

- **Onde:** `public/js/theme.js` (o tema do `localStorage` do domínio vale em todas as páginas, inclusive `admin.html`).
- **Pré-condição:** a própria pessoa importar um tema malicioso (engenharia social).
- **Impacto:** CSS não roda script, mas pode carregar imagens externas (rastreio) e esconder ou disfarçar botões do painel.
- **Correção:** não aplicar temas importados no `/admin` (opcional).

### B8. Senha inicial do Admin no log do container

- **Onde:** `server/accounts.js` (`ensureRoot`).
- **Impacto:** quem lê os logs do CasaOS/Docker vê a senha provisória até ela ser trocada (o primeiro acesso obriga a trocar). Por desenho; trocar logo após ligar `ACCOUNTS=on`.

---

## O que foi verificado e está OK

Para a sessão principal não refazer:

- **Travessia de caminho:** `express.static`, `static-gzip.inside` (rejeita `..`, partes com ponto e `\0`), `/settings/:file` (lista fixa), `/chat-image/:file` e `/scene-asset/:file` (regex `^[a-f0-9]{32}\.(png|gif|webp|jpg)$`), `/avatar/:hash` (mapa em memória). Testado com `--path-as-is` e `%2f`/`%2e%2e`: todos 404.
- **Uploads:** `/asset-upload` só com autorização de uso único (256 bits) ligada à conexão e ao usuário, teto de tamanho por tipo, um buffer só, tempo máximo; tipo conferido pelos bytes (PNG/JPG/WebP/GIF) e dimensões do cabeçalho. Fotos de perfil e imagens do chat servidas com o tipo certo e `nosniff`.
- **Painel `/admin`:** cookie `__Host-wss-admin` com `HttpOnly`, `SameSite=Strict`, `Secure` (padrão), token de 256 bits guardado só como hash, validade de 8 h com relógio de parede e monotônico; POSTs exigem `Content-Type: application/json` e `X-WSS-Admin: 1` (CSRF); comparação em tempo constante (`timingSafeEqual` sobre SHA-256); JSON até 4 KB; `X-Forwarded-For` ignorado; sem contas e sem `ADMIN_PASSWORD`, o painel fica desligado (503). Com contas, a administração é conferida a cada pedido.
- **Contas:** scrypt com sal de 16 bytes, comparação em tempo constante, hash falso para nick inexistente (mesmo tempo), tokens de sessão de 256 bits guardados como SHA-256, expiração de 60 dias sem uso, troca de senha derruba as outras sessões, nick único com NFKC.
- **Bots e OBS:** tokens de bot de 256 bits guardados como hash, comparação constante; chave de OBS por conta de 144 bits, comparação constante; credenciais individuais de publicação (`pub_*`) de 256 bits, expiram e caem quando a pessoa sai.
- **TURN (coturn):** retransmite só UDP e só para `127.0.0.1` (`denied-peer-ip` tudo + `allowed-peer-ip=127.0.0.1`, `relay-ip=127.0.0.1`), `no-tcp-relay` (sem acesso à API TCP do MediaMTX), `no-cli`, sem TLS/DTLS próprios, cotas de alocação, credenciais com HMAC e validade, configuração validada contra injeção de diretivas (`server/turn-config.js`). Não há SSRF para a rede local pela retransmissão.
- **MediaMTX:** tudo em `127.0.0.1` (API 9997 com senha aleatória por início, playback 9996, WebRTC 8889), só os caminhos `obs_|pub_|bot_|botv_`, RTSP/RTMP/HLS/SRT desligados, `MEDIAMTX_PUBLIC_HOST` validado. O compose só publica 3000/tcp e 3478/udp. O Node não repassa o `Authorization` do cliente ao MediaMTX; respostas com teto de tamanho e tempo.
- **Controle remoto:** só quem transmite concede, na mesma sala, por dispositivo, com sessão aleatória; comandos conferidos por concessão, sessão e transmissão; teclas por regex, coordenadas de 0 a 1; revogação ao sair, trocar de sala ou parar.
- **Página da sala:** nenhum `innerHTML` com dado de outra pessoa (só ícones fixos); nicks, chat, salas, cartões e respostas de bot por `textContent`; links do chat só `http(s)`, com `noopener noreferrer`; capa de bot só `https://` ou `/bot-cover/<hash>`; camadas de cena e estilo do mouse validados no servidor (listas fixas, regex de cor, `ASSET` para imagens); wallpapers HTML em iframe `sandbox="allow-scripts"` sem `allow-same-origin`.
- **App Electron:** `contextIsolation: true` e `sandbox: true` em todas as janelas, sem `nodeIntegration`; os IPC da ponte conferem `fromServer` (janela principal + origem do servidor configurado) ou o remetente da janela própria (seletor, sobreposição); navegação e janelas novas presas ao servidor, `shell.openExternal` só com `http(s)`; permissões (câmera, tela, notificações) só para a origem do servidor; `wss-gallery://` exige chave secreta; `wss-wallpaper://` preso à pasta (com `realpath`) e às escolhas da pessoa, só imagem e vídeo; servidores locais de OBS e câmera em `127.0.0.1` com token e recusando `Origin`.
- **Outros:** `socket-guard` impede que um evento derrube o servidor; tokens de replay de uso único (1 min) e de galeria por quem assiste; nenhum segredo versionado no git (`git ls-files` sem `.env`, chaves ou certificados).

---

## Correções aplicadas e testes

Commits no branch `claude/security-audit` (a partir de `main` `49af73c`):

| Commit | Item | Arquivos |
| --- | --- | --- |
| `8f03cab` | A3 | `package-lock.json` |
| `1abc9c5` | M3 | `server/security-headers.js`, `server/index.js` |
| `ac6ef0e` | A1, B1 | `server/diag.js`, `server/gallery.js`, `server/index.js`, `public/js/connection-test.js`, `desktop/test/diag.test.js` |
| `0e928d4` | A4 | `server/gallery.js`, `desktop/test/gallery-relay.test.js` |
| `415db9a` | A2 | `server/address-key.js`, `server/socket-limits.js`, `server/diag.js`, `server/index.js` |
| `21233f8` | A5 | `server/disk-quota.js`, `server/chat-images.js`, `server/scenes.js`, `server/index.js` |
| `1d181d3` | M1 (cota) | `server/index.js` |
| `06dabd5` | M2 | `server/accounts.js`, `desktop/test/security.test.js` |
| `4b1db41` | A2 (ajuste) | `public/js/gallery.js`: o índice da galeria cabe no novo teto de 3 MB por mensagem |

Tudo é do servidor (sai com a imagem Docker); nenhuma correção aplicada exige versão nova do app de desktop.

**Testes:** `node --test desktop/test/*.test.js` (com `npm ci` na raiz e em `bots/`):

```
# tests 309
# pass 306
# fail 1
# cancelled 1
# skipped 1
```

As duas que não passam ("trocar transmissão: a fonte nova entra no lugar…" e "captura nativa: tela e janela pelo mesmo worker…") dependem da captura nativa e falham igual no `main` neste ambiente. Testes novos: `desktop/test/security.test.js` (7), mais 2 em `diag.test.js` e 1 em `gallery-relay.test.js`.

**Conferido na página real** (Playwright, contas desligadas): a sala abre e entra sem erros no console; o teste de conexão completo (`WssConnectionTest.run`) mede download e upload com a autorização nova (passo "speed" = ok).

Scripts das provas (`poc1.js` a `poc3.js` e o MediaMTX falso) ficaram fora do repositório; o essencial de cada um está transcrito acima.

# Prompt: aplicar as correções de segurança

> Cole este arquivo inteiro numa sessão do repositório `usuariodejava/web-screen-share`. Ele é autossuficiente: o relatório completo, com as provas, está em `SECURITY-AUDIT.md` no branch `claude/security-audit`.

Você vai aplicar as correções da auditoria de segurança do Web Screen Share. O servidor está **na internet agora** (IP público, TCP 3100 do roteador → porta 3000 do container; a porta UDP do TURN vai ser aberta). A imagem no ar é a do `docker-compose.yml`, construída a partir do `main`.

Regras:

- Siga o `CLAUDE.md`: todo texto na tela é curto e direto, "Não foi possível…", "para" (não "pra"), sem atributo `title`, avisos em uma frase com a ação.
- Não adicione dependências npm.
- Rode os testes depois de cada etapa: `npm ci` na raiz e em `bots/`, depois `node --test desktop/test/*.test.js`. No ambiente de nuvem, duas falham também no `main` porque dependem da captura nativa ("trocar transmissão: a fonte nova entra no lugar…" e "captura nativa: tela e janela pelo mesmo worker…"); qualquer outra falha é regressão.

A ordem abaixo é a de urgência: primeiro o que o dono faz no servidor sem código, depois o que já está pronto no branch, depois o resto.

---

## Etapa 0 — no servidor, agora (sem código)

Passe isto ao dono do servidor. É o que mais reduz o risco hoje.

1. **Ligar as contas.** No `docker-compose.yml` (ou no CasaOS), `ACCOUNTS=on`. Ao subir, o log mostra uma vez a senha provisória da conta "Admin": entrar em `/admin`, trocar a senha e criar as contas das pessoas. Sem isso, qualquer um na internet entra na sala, assiste às telas, ouve a voz e publica vídeo pelo OBS com qualquer nick (item C1). Com contas, o `ADMIN_PASSWORD` e o `OBS_PUBLISH_TOKEN` deixam de valer.
2. **Se for manter sem contas por algum motivo:** fechar a porta no roteador e usar só pela rede local ou Tailscale. Se mesmo assim ficar exposto: `OBS_PUBLISH_TOKEN` com 32+ caracteres aleatórios e `ADMIN_PASSWORD` com 20+ caracteres aleatórios (`openssl rand -base64 24`).
3. **Portas no roteador:** só **TCP 3100 → servidor:3000** e, quando for usar OBS, **UDP 3100 → servidor:3000**. Os dois com o mesmo número (o TURN usa a porta que o navegador vê). **Não** encaminhar 3478/tcp, 8189/udp (só com `MEDIAMTX_PUBLIC_HOST`), 8889, 9996 ou 9997. O compose já não publica essas portas; não adicione.
4. **Banda do TURN:** com o UDP aberto, quem tem credencial pode usar o servidor como retransmissor. Definir `TURN_MAX_BPS` (bytes/s por alocação, ex.: `2500000` = 20 Mbps) e `TURN_BPS_CAPACITY` (o total, ex.: 80% do upload da casa em bytes/s).
5. **Certificado de verdade.** Um domínio (DDNS serve) com Let's Encrypt, ou `tailscale cert`, deixando `NOME.crt` + `NOME.key` na pasta de dados (ver README). Acaba com o aviso do navegador e com o "Confiar neste servidor" do app, que é o que permite a um atacante na mesma rede se passar pelo servidor (item M5).
6. **Conferir os IPs no log.** Ao entrar, o log mostra `Fulano entrou na sala Geral (IP)`. Se todos aparecem como o mesmo IP (por exemplo `172.17.0.1`, o gateway do Docker, o que acontece com o proxy do Docker em IPv6 ou ao acessar pelo IP público de dentro da rede), os limites por endereço vão contar todo mundo junto: subir `SOCKET_MAX_PER_ADDRESS` (ex.: `512`) até resolver a origem dos IPs. O mesmo vale se puser um proxy reverso (Caddy, nginx) na frente.

---

## Etapa 1 — integrar o branch `claude/security-audit` (só imagem Docker)

O branch tem 9 commits a partir de `main` `49af73c`, todos do servidor ou de páginas servidas por ele (nenhum exige versão nova do app de desktop):

| Commit | O que faz |
| --- | --- |
| `8f03cab` | `npm audit fix`: engine.io 6.6.13, ws 8.23.4, socket.io-adapter 2.5.9, body-parser 1.20.9 (DoS conhecidos, sem login). |
| `1abc9c5` | `server/security-headers.js`: nosniff, Referrer-Policy, X-Frame-Options SAMEORIGIN, CSP `frame-ancestors 'self'; object-src 'none'; base-uri 'self'`, HSTS só com certificado de verdade, sem X-Powered-By. |
| `ac6ef0e` | `/diag/down` e `/diag/up` exigem a autorização `diag:permit` (só quem está na sala), no máximo 4 ao mesmo tempo, cota do IPv6 pelo /64; `diag:server` e `gallery:find` exigem estar na sala; `public/js/connection-test.js` pede a autorização. |
| `0e928d4` | Galeria: só `video/mp4`, `image/png|jpeg|webp` e `audio/wav` passam; nosniff e CSP sandbox; nome baixado com a extensão do tipo. |
| `415db9a` | Socket.IO: mensagens até 3 MB (era 8 MB); até 32 conexões por endereço e 2048 no total (`SOCKET_MAX_PER_ADDRESS`, `SOCKET_MAX_TOTAL`); `server/address-key.js`. |
| `21233f8` | Teto de disco para imagens do chat (`CHAT_IMAGES_MAX_MB`, 2048) e das cenas (`SCENE_ASSETS_MAX_MB`, 1024); as não usadas saem depois de 1 h, limpeza a cada 10 min. |
| `1d181d3` | A cota de credenciais TURN vale para `/obs`, `/obs-publish` e `/bot` (antes não tinha cota); IPv6 pelo /64. |
| `06dabd5` | Contas: até 30 senhas erradas por conta a cada 15 min, no máximo 4 scrypt simultâneos (fila 64), IPv6 pelo /64; `desktop/test/security.test.js`. |
| `4b1db41` | Galeria: o índice enviado pelo app vai com até 5000 itens e 2,5 MB (cabe no novo teto do socket). |

Como integrar:

```sh
git fetch origin claude/security-audit
git checkout main
git merge --no-ff origin/claude/security-audit   # ou cherry-pick na ordem da tabela
npm ci && (cd bots && npm ci)
node --test desktop/test/*.test.js
npm audit   # deve dar 0
```

Depois de publicar a imagem, o dono atualiza o container (`docker compose pull && docker compose up -d`).

### O que pode quebrar e como conferir

- **Limite de conexões (32 por endereço):** várias pessoas atrás do mesmo IP (CGNAT de operadora, uma casa com muita gente, proxy reverso, proxy do Docker) dividem o limite. Cada pessoa usa de 1 a 3 conexões (sala, janela da galeria/cenas, receptor do controle). Conferir pelo log (Etapa 0, item 6) e ajustar `SOCKET_MAX_PER_ADDRESS`.
- **Mensagens de até 3 MB:** apps muito antigos que mandavam a foto de perfil pelo socket (antes do `/asset-upload`) não conseguem trocar fotos acima de ~3 MB. As páginas atuais usam HTTP.
- **Teste de conexão:** só funciona com a pessoa dentro da sala; antes de entrar, download e upload mostram "Entre na sala para testar a conexão." Conferir: entrar na sala, Configurações › Conexão e testes, rodar o teste; o passo de velocidade deve medir download e upload.
- **Galeria:** abrir a galeria de outra pessoa (clipe e print), tocar, baixar. Um app antigo que mande outro tipo de arquivo deixa de funcionar para aquele item (404).
- **Imagens do chat:** imagens que saíram do histórico (além do limite de mensagens) passam a sumir do disco depois de 1 hora, não 1 dia; quem ainda está com a mensagem na tela vê a imagem quebrada.
- **Cabeçalhos:** a página de Configurações no navegador abre num iframe da própria sala (`/settings/settings.html`), permitido por `frame-ancestors 'self'`. Conferir que abre.

---

## Etapa 2 — correções de servidor que faltam (só imagem Docker)

Cada item com o código. Faça um commit por item, com teste.

### 2.1 `/ice-servers` só com sessão, quando houver contas (M1)

Hoje qualquer um pega credenciais TURN em `/ice-servers`, mesmo com `ACCOUNTS=on`. O app de desktop (`desktop/obs-local.js:146`) pede `/ice-servers` sem sessão, então a exigência entra **desligada** (variável `ICE_REQUIRE_LOGIN=1`) e só deve ser ligada depois que a versão do app da Etapa 3.3 estiver com todo mundo.

`server/index.js`, logo antes de `app.get('/ice-servers', …)`:

```js
// Com contas, as credenciais do TURN só para quem tem sessão (a sala manda o token) ou para a
// publicação do app (credencial individual). ICE_REQUIRE_LOGIN=1 liga; o app antigo não manda nada.
const ICE_REQUIRE_LOGIN = process.env.ICE_REQUIRE_LOGIN === '1';
function iceAllowed(req) {
  if (!accounts || !ICE_REQUIRE_LOGIN) return true;
  const account = accounts.resume(bearer(req));
  if (account && !account.root) return true;
  const path = req.get('x-wss-publication');
  return typeof path === 'string' && obsPublishers.accepts(path, req.get('authorization'));
}
const requireIceLogin = (req, res, next) => (iceAllowed(req) ? next()
  : res.status(401).set('Cache-Control', 'no-store').json({ error: 'Entre com a sua conta.' }));
```

E trocar a rota para `app.get('/ice-servers', requireIceLogin, limitCredentialRequests, (req, res) => { … })`.

`public/js/ice-servers.js`, na chamada `fetch('/ice-servers', …)` (linha 19), mandar o token da sala quando houver:

```js
const session = (() => { try { return globalThis.localStorage?.getItem('wss-session') || ''; } catch { return ''; } })();
const response = await fetch('/ice-servers', { cache: 'no-store', signal: controller.signal,
  headers: session ? { Authorization: `Bearer ${session}` } : {} });
```

Teste (em `desktop/test/security.test.js`, servidor com `ACCOUNTS=on`, `LOCAL_TURN_SECRET=x`, `ICE_REQUIRE_LOGIN=1`): sem token → 401; com o token de `auth:login` de uma conta normal → 200 com `turn:`; com o token da conta Admin (root) → 401; sem `ICE_REQUIRE_LOGIN` → 200 como hoje.

### 2.2 Encerrar publicação do endereço antigo só com a chave (B2)

`server/obs.js`, trocar `sessionAuth` (linha ~126):

```js
// PATCH/DELETE de uma sessão do endereço antigo (/obs/<nick>): com contas, só a chave da conta dona do nick.
const legacyOwner = (req, res, next) => {
  const nick = cleanName(nickFor(req.params.pathId));
  const auth = authorizePublish(req, nick);
  if (!auth || auth.status || cleanName(auth.nick) !== nick) return res.status(401).set('Cache-Control', 'no-store').end();
  next();
};
const sessionAuth = (req, res, next) => req.params.kind === 'whip'
  ? credentialLimit(req, res, () => (req.params.pathId.startsWith('pub_') ? publisherAuth
    : /^botv?_/.test(req.params.pathId) ? botAuth
    : (rq, rs, nx) => publicationAuth(rq, rs, () => legacyOwner(rq, rs, nx)))(req, res, next)) : next();
```

Sem contas, `authorizePublish` devolve `{ nick }` e nada muda. Observação: com o OBS desligado no painel, `authorizePublish` responde 403, então o `DELETE` também é recusado (a transmissão cai sozinha pelo MediaMTX). Teste: com contas, `DELETE /mtx/obs_<hex>/whip/<uuid>` sem chave → 401; com a chave da conta do nick → repassa.

### 2.3 Endereço antigo do OBS fechado sem contas e sem token (C1, parte de código)

A sala atual usa as credenciais individuais (`/obs-publish/…`); o `/obs/<nick>` aberto só serve a quem configurou o OBS à mão. `server/index.js`, no `setupObs({ … })`, trocar `publicationAuth`:

```js
publicationAuth: accounts ? (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }
  : obsAuth.enabled ? obsAuth.middleware
  : process.env.OBS_OPEN_PUBLISH === '1' ? (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }
  : (_req, res) => res.status(403).set('Cache-Control', 'no-store').type('text/plain')
    .send('Use o endereço e o token de Configurações > Conexão e testes.'),
```

Documentar `OBS_OPEN_PUBLISH=1` no `docker-compose.yml` (comentado) e no README, como "deixa o endereço antigo do OBS aberto sem contas e sem token; só na rede local". Teste: sem contas e sem token, `POST /obs/Fulano` → 403; com `OBS_OPEN_PUBLISH=1` → repassa; com `OBS_PUBLISH_TOKEN` → exige o Bearer.

### 2.4 Sem contas: identidade por navegador, não só pelo nick (M4, opcional)

Com `ACCOUNTS=on` não é necessário. Sem contas, hoje quem entra com o nick de alguém que saiu edita as mensagens dessa pessoa e assume a cena dela. Esboço:

- `public/js/app.js`: uma chave persistente por navegador, mandada no `join`:
  ```js
  const ownerKey = (() => {
    try {
      let key = localStorage.getItem('wss-owner-key');
      if (!/^[a-f0-9]{64}$/.test(key || '')) {
        key = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
        localStorage.setItem('wss-owner-key', key);
      }
      return key;
    } catch { return ''; }
  })();
  // no socket.emit('join', { … }) acrescentar: ownerKey
  ```
- `server/index.js`, no `join`: `if (!account && /^[a-f0-9]{64}$/.test(payload.ownerKey || '')) user.ownerTag = crypto.createHash('sha256').update(payload.ownerKey).digest('hex').slice(0, 16);`
- `authorOf` (linha ~550) e `keyOf` de `server/scenes.js`: sem conta, `n:<nick>#<ownerTag>` (sem `ownerTag`, `n:<nick>#-`). Mensagens antigas (`n:<nick>`) deixam de ser editáveis; cenas antigas `n:<nick>` passam para a chave nova na primeira vez que o dono do nick abre a própria cena.
- Teste: Alice manda e sai; outra conexão entra como "alice" com outra `ownerKey` → `chat:edit` responde "Você só pode editar as suas mensagens."; a mesma `ownerKey` consegue.

### 2.5 Aviso de senha curta no painel (M6)

`server/index.js`, junto dos outros avisos do fim do arquivo:

```js
if (!accounts && process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length < 16)
  logEvent('AVISO: o ADMIN_PASSWORD tem menos de 16 caracteres. Use uma senha aleatória maior ou ligue as contas (ACCOUNTS=on).');
```

### 2.6 Salas temporárias por endereço (B3)

`server/rooms.js`, `createTemp(rawName, by, owner = null, perOwner = 2)`: antes de criar, `if (owner && [...temp.values()].filter((r) => r.owner === owner).length >= perOwner) return { error: 'Limite de salas temporárias atingido. Tente de novo mais tarde.' };` e guardar `owner` na sala. `server/index.js`, no `room:create`: `rooms.createTemp(msg && msg.name, user.id, user.account ? \`a:${user.account}\` : addressKey(socket.handshake.address))`. Teste em `desktop/test/rooms.test.js`: a terceira sala do mesmo dono é recusada; de outro dono, aceita.

### 2.7 Container com menos privilégios (M7)

Em `docker-compose.yml` e `casaos-store/Apps/web-screen-share/docker-compose.yml`, no serviço:

```yaml
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
```

Testar com `docker compose up` numa cópia: o log deve mostrar o servidor rodando, "TURN embutido ativo" e "Transmissão pelo OBS ativa". Se a pasta de dados montada pertencer a outro usuário e der erro de permissão, acrescentar `cap_add: [CHOWN, DAC_OVERRIDE, FOWNER]`. O `SHM_SIZE` por remount já exige contêiner privilegiado; o `shm_size: 2gb` do compose continua valendo. Trocar para usuário sem root (`USER node`) exige migrar a dona dos arquivos em `/data` e fica para depois.

### 2.8 Preparar a CSP de scripts (M3, primeira parte)

A principal barreira contra XSS é `script-src 'self'`. Antes de aplicar, medir o que quebraria: localmente, acrescentar em `server/security-headers.js` o cabeçalho `Content-Security-Policy-Report-Only` com:

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' blob: data: wss-gallery: wss-wallpaper:; connect-src 'self' wss: https: wss-gallery: wss-wallpaper:; font-src 'self' data:; frame-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'
```

Abrir a sala, a galeria, o editor de cenas, o painel e as Configurações com Playwright (`require('playwright')`, `chromium.launch()`), usar tudo, e coletar as violações do console (`page.on('console')`, mensagens com "Content Security Policy"). Ajustar a política até sobrar só o wallpaper HTML (`public/js/wallpaper.js:242`, `frame.srcdoc` herda a CSP da sala e tem scripts próprios). Não publicar o Report-Only sem `report-uri`; a etapa 3.4 resolve o wallpaper e libera a política de verdade.

---

## Etapa 3 — exige versão nova do app de desktop

O app carrega a sala do servidor, então tudo das etapas 1 e 2 chega sem atualizar o app. Estes itens mudam o próprio app (`desktop/`) e saem numa versão nova.

### 3.1 Certificado que muda: aviso de erro, "Cancelar" como padrão (M5)

`desktop/main.js`, no `app.on('certificate-error', …)` (linha ~3047), depois do `if (config.trusted[host] === certificate.fingerprint)`:

```js
// Já confiava em outro certificado para este servidor: pode ser alguém no meio do caminho.
if (config.trusted[host]) {
  if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
  const choice = dialog.showMessageBoxSync(mainWindow, {
    type: 'error',
    buttons: ['Cancelar', 'Confiar no certificado novo'],
    defaultId: 0,
    cancelId: 0,
    title: 'Certificado do servidor mudou',
    message: `O certificado de ${host} mudou. Se você não trocou o certificado do servidor, cancele.`,
    detail: `Impressão digital nova:\n${certificate.fingerprint}`,
  });
  if (choice !== 1) { declined.add(certificate.fingerprint); callback(false); return; }
  config.trusted[host] = certificate.fingerprint;
  saveConfig();
  callback(true);
  return;
}
```

### 3.2 `http://` só na rede local (M5)

`desktop/main.js`, `normalizeServer` (linha ~351): aceitar `http:` só para localhost, IPs privados, Tailscale e `.local`/`.ts.net`:

```js
const LOCAL_HOST = /^(localhost|127(\.\d+){3}|10(\.\d+){3}|192\.168(\.\d+){2}|172\.(1[6-9]|2\d|3[01])(\.\d+){2}|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])(\.\d+){2}|\[::1\]|[^.]+\.local|.+\.ts\.net)$/i;
// em normalizeServer, depois do new URL(text):
if (url.protocol === 'http:' && !LOCAL_HOST.test(url.hostname)) return null;
```

E no `setup:connect`, quando o texto começar com `http://` e for recusado por isso, responder `{ error: 'Use https:// para servidores fora da rede local.' }`. Um servidor já salvo com `http://` público continua abrindo (não mexer em `config.server` existente), mas o campo não aceita um novo.

### 3.3 `/ice-servers` com a credencial da publicação (par do 2.1)

`desktop/obs-local.js`, em `publish(row)` (linha ~146):

```js
const { url, token } = row.info;
const publication = 'pub_' + new URL(url).pathname.split('/').pop();
const iceResponse = await fetch(new URL('/ice-servers', url).href, { redirect: 'error', signal: AbortSignal.timeout(6000),
  headers: { Authorization: `Bearer ${token}`, 'X-WSS-Publication': publication } });
```

Depois que esta versão estiver com todos, o dono liga `ICE_REQUIRE_LOGIN=1`.

### 3.4 Wallpaper HTML fora da CSP da sala (M3, segunda parte)

Trocar o `srcdoc` de `public/js/wallpaper.js` por um iframe com `src` no protocolo do app: o handler `wss-wallpaper://` (`desktop/wallpapers.js`, `protocol`) passa a servir o `index.html` do wallpaper com o `<base>` e o shim já injetados (o que hoje faz `prepare()` no navegador), e a página só cria `<iframe sandbox="allow-scripts" src="wss-wallpaper://local/<id>/index.html">`. Documento de outra origem não herda a CSP da sala. Com isso, aplicar a política medida em 2.8 como `Content-Security-Policy` de verdade (servidor) e conferir sala, galeria, cenas, painel e Configurações no navegador e no app. No navegador comum (sem o app), os wallpapers HTML não existem.

### 3.5 Pareamento do celular (B6, opcional)

`desktop/mobile-local.js`, em `pair()`: aplicar o intervalo por endereço também quando o pedido expira sem resposta (`controller.signal.aborted`), e no máximo 5 pedidos por endereço por hora.

---

## O que muda no compose e nas variáveis

| Variável | Padrão | Para quê |
| --- | --- | --- |
| `ACCOUNTS=on` | desligado | **Ligar já** (Etapa 0). |
| `SOCKET_MAX_PER_ADDRESS` | 32 | Conexões Socket.IO por endereço (IPv6: /64). Subir se muita gente usa o mesmo IP ou há proxy na frente. |
| `SOCKET_MAX_TOTAL` | 2048 | Conexões Socket.IO no servidor inteiro. |
| `CHAT_IMAGES_MAX_MB` | 2048 | Teto da pasta de imagens do chat (16 a 1048576). |
| `SCENE_ASSETS_MAX_MB` | 1024 | Teto da pasta de imagens das cenas (16 a 1048576). |
| `TURN_MAX_BPS`, `TURN_BPS_CAPACITY` | 0 (sem limite) | Definir com o UDP aberto (Etapa 0, item 4). |
| `ICE_REQUIRE_LOGIN` | desligado | Etapa 2.1; ligar só depois do app da 3.3. |
| `OBS_OPEN_PUBLISH` | desligado | Etapa 2.3; só para quem usa o endereço antigo do OBS sem contas, na rede local. |

Acrescentar as novas ao `docker-compose.yml` (comentadas, com uma linha de explicação cada, no estilo das que já existem) e ao README.

## Resumo para o dono

- **Já, sem esperar código:** `ACCOUNTS=on`, só TCP/UDP 3100 no roteador, `TURN_MAX_BPS`/`TURN_BPS_CAPACITY`, certificado de verdade.
- **Com a imagem nova (etapas 1 e 2):** atualizar o container; nada muda no app de desktop.
- **Com a versão nova do app (etapa 3):** atualizar o app em todos os PCs; depois ligar `ICE_REQUIRE_LOGIN=1`.

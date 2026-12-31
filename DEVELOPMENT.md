# Desenvolvimento do aplicativo desktop

O app Electron carrega a sala do servidor configurado. As mudanças em `desktop/`
funcionam no cliente local; alterações em `public/` precisam ser servidas pelo servidor.

### Ponto 83 — teste em outros PCs

Na simulação local de 768 kbit/s e 4% de perda, o receptor chegou a passar 3,675 s sem apresentar um quadro novo. Ao configurar o limite total de upload do transmissor em 1,5 Mbit/s, o p95 da idade da imagem ficou entre 747 e 841 ms em três rodadas, com redução de resolução.

Na validação externa, repetir a mesma cena e o mesmo perfil com o limite de upload habitual e com um limite menor. Registrar rota, resolução, congelamentos e resposta aos comandos nas duas condições. O ganho em uma partida entre PCs segue em aberto.

## Preparar e executar

Use Node.js 22.12 ou superior para desenvolver esta versão do Electron.
Na raiz do repositório:

```powershell
npm ci
npm --prefix desktop ci
$env:WSS_SERVER = 'http://localhost:3000'
$env:WSS_USER_DATA = Join-Path $env:TEMP 'web-screen-share-dev'
npm --prefix desktop start
```

Substitua `WSS_SERVER` pelo endereço do seu servidor existente. Para testar com o
servidor deste checkout, execute `npm start` em outro terminal na raiz.
O perfil separado evita modificar as preferências do aplicativo instalado.
As opções usam variáveis de ambiente; o projeto não carrega `.env` automaticamente.

## Configurações

A engrenagem ao lado do usuário, o clique no avatar/nome e **Ctrl+,** abrem uma única
página local. A sala continua conectada. Ela abre como popup dentro da janela principal
(`settings-panel.js`): um `WebContentsView` transparente do tamanho da área da janela
(menos a barra de título própria, no modo sem bordas), e a página desenha o fundo
escurecido e o painel no meio. Fecha no ×, no Esc, clicando fora ou no Ctrl+, (IPC
`settings:close`); minimiza e redimensiona com a janela. Nos testes, a página aparece
em `webContents.getAllWebContents()`, não em `BrowserWindow.getAllWindows()`. As seções
reúnem:

- Perfil: foto, remoção de foto, cores prontas, personalizada e automática.
- Ponteiro e controle: compartilhar cursor, mostrar outros cursores, sons de eventos
  e os controles de permissão já disponíveis na sala.
- Aplicativo: tela cheia, aceleração gráfica, marcações e limites do registro.
- Conexão e testes: servidor, diagnóstico existente de TURN/codecs/OBS e cópia do resultado.
- OBS e overlays: endereço WHIP, aviso de certificado e monitor das marcações,
  incluindo Desligado. O botão OBS deixa a tela principal do app.
- Log em tempo real e atalhos do app e da sala.

As preferências nativas ficam no `config.json` do perfil. Servidor, modo de tela cheia
 e aceleração são aplicados após **Reiniciar e aplicar**; salvar não desconecta a sala.
Foto, cor, ponteiro e sons usam os controles e o armazenamento existentes da página
conectada. A escolha do monitor OBS é salva e aplicada imediatamente. Para captura
pelo app, as marcações continuam seguindo a tela escolhida no seletor de captura.
Qualidade, volume e dispositivos de voz permanecem nos controles das transmissões.

O arquivo de configuração é salvo por substituição atômica: a gravação temporária
precisa terminar antes de substituir o JSON anterior. Erros de leitura são registrados
em vez de ignorados silenciosamente. Ao sair da tela cheia, o app verifica novamente
os monitores para evitar restaurar a janela fora das telas disponíveis.

A sala atualizada expõe `wssRoomSettings` versão 1, com leitura de estado e comandos
explícitos. O adaptador antigo de DOM permanece como compatibilidade para servidores
anteriores. Uploads, cores e outros comandos não compartilham mais uma única fila;
leituras e revogação de controle não esperam um upload lento. Fechar o painel ou navegar
cancela a espera local das operações pendentes; um envio já aceito pelo servidor pode
concluir normalmente.

As conversões de cor e a paleta de avatar usam `desktop/shared/color.js`, carregado
também pela sala em `/js/color.js`. A paleta é reutilizada enquanto o endereço/hash da
foto não muda. A imagem Docker inclui esse módulo compartilhado e o instalador inclui
`shared/**`. Para usar o novo contrato e o diagnóstico de vídeo na sala remota, atualize
também os arquivos do servidor/interface; as mudanças não são publicadas automaticamente.

Contas: `server/accounts.js` (contas e sessões em `accounts.json` na pasta de dados,
senhas em scrypt, só o hash do token de cada sessão, nick único sem diferenciar
maiúsculas, limite de tentativas de login), `server/room-config.js` (as configurações da
sala que o painel muda, em `settings.json`) e `server/admin.js` (os eventos `auth:*` e
`admin:*` do socket). Com contas, o `join` só aceita um socket que entrou antes
(`auth:login` ou `auth:resume`), e o nick é o da conta; o WHIP do OBS exige a chave da
conta (Bearer) e o WHEP, a sessão. Na página, `public/js/admin.js` monta o painel e o
`app.js` cuida da entrada (token em `localStorage`, `wss-session`). As contas só ligam
com `ACCOUNTS=on` (sem ela, fica o modo sem contas de sempre, em que os testes antigos
rodam); `DATA_DIR` diz onde ficam os arquivos (fora do container, `data/` na raiz do
projeto); com `ADMIN_PASSWORD`, ele é a senha do Admin (conferida a cada início); sem ele,
`ADMIN_RESET_PASSWORD=1` dá uma senha nova pro Admin no log.

Só o som deste programa (transmitindo uma janela): `desktop/window-audio-worker.js` roda
num `utilityProcess` e usa o loopback por processo do Windows (`ActivateAudioInterfaceAsync`
com `VAD\Process_Loopback`, pela koffi) pro processo dono da janela e os filhos dele;
manda PCM 16 bits estéreo 48 kHz pro app (`desktop/window-audio.js`), que repassa pra
sala (`desktop:window-audio-pcm`). A sala toca isso num AudioWorklet
(`public/js/pcm-worklet.js`) e troca a faixa de áudio da transmissão pela dele; se não
der, fica o loopback do PC. Nos testes fora do Windows, `WSS_FAKE_WINDOW_AUDIO=1` manda
um tom de 440 Hz e `WSS_FAKE_WINDOW_AUDIO=error` finge a recusa do Windows. O Electron
ainda não tem isso pronto (electron/electron#54628); quando tiver, dá pra trocar.

Um mouse só no controle remoto: `desktop/system-cursor.js` (Windows, user32 pela koffi)
deixa os cursores do sistema transparentes enquanto alguém com o mouse liberado está no
modo controle (`control:mode`, repassado pelo servidor) e lê o formato atual
(`GetCursorInfo`), que vai pra quem controla (`control:cursor`, nomes de cursor do CSS).
A camada desenha o mouse de quem transmite (ela fica fora da captura). Um arquivo
`cursor-hidden` na pasta de dados marca o mouse escondido: a próxima abertura do app
devolve. Nos testes fora do Windows, `WSS_FAKE_SYSTEM_CURSOR=1` finge esse cursor
(`WSS_FAKE_CURSOR_SHAPE` escolhe o formato).

O estilo do mouse e das marcações (setinhas, efeitos, rastros, cliques, pings, pincéis,
o editor com prévia e os pacotes) fica em `desktop/shared/fx.js` e `fx.css`, servidos à
sala em `/js/fx.js` e `/css/fx.css` e usados direto pela camada (`overlay.html`) e pelas
Configurações (aba Mouse e efeitos). O servidor só confere o formato do estilo
(`cleanStyle`); o catálogo e a validação dos valores (`normalize`) ficam no fx.js. Nas
páginas do app vale CSP sem `unsafe-inline`: nada de atributo `style` em HTML montado por
string (use atributos SVG ou `element.style`).

Imagens próprias (setinha e ping): `desktop/shared/fx-image.js` (servido em
`/js/fx-image.js`) lê .cur/.ani (com a ponta do arquivo), reduz até 128 px e junta
animações em APNG; as partes só de bytes têm teste no Node (`desktop/test/fx-image.test.js`).
A sala manda pelo evento `fx:image` (até 2 MB e 256 px, no mesmo armazenamento das
fotos) e o servidor devolve `cursorImg`/`pingImg` na lista; o estilo guarda só a ponta
(`hx`, `hy`, em %). As Configurações do app usam as ações `fx-image` e `fx-image-remove`.

O mouse de quem assiste só é enviado na transmissão "ativa" (a última clicada; clicar
fora, trocar de programa ou esconder a página desativa), e cada transmissão tem o seu
liga/desliga (`wss-cursor-streams`, por nick de quem transmite). Tudo isso é só no
navegador de quem assiste.

## Configurações (app e navegador)

Uma página só: `desktop/pages/settings.html` (+ `settings.js`, `settings.css`,
`common.css`). No app ela abre pela janela de Configurações, com o `settings-preload.js`
(IPC). No navegador, o servidor entrega a mesma página em `/settings/` (e
`desktop/shared` em `/shared/`) e a sala abre ela num `<dialog>` com iframe
(`openSettings(section)` no `app.js`); `settings-web.js` faz o papel do preload: lê e
muda a sala pelo `window.wssRoomSettings` dela e esconde o que tem `data-app-only`.
Tudo que abre configuração na sala chama `openSettings('profile' | 'fx' | 'pointer' |
'connection' | 'obs' | 'shortcuts')`, que no app vai pro `wssDesktop.openSettings`.
Coisa nova nas Configurações: se só funciona no app, marque com `data-app-only`.

## Temas

O CSS da sala (`public/css/style.css`, `admin.css`, `scene.css`) e o das páginas do app
(`desktop/pages/common.css`, `settings.css`, `desktop/shared/fx.css`, `image-editor.css`)
não usa cor solta: tudo sai das variáveis do `:root`, com os mesmos nomes nos dois lados
(transparências como `rgb(var(--ink-rgb) / 0.08)`, cantos como
`calc(10px * var(--radius-scale))`). Cor nova entra como variável, senão um tema não
alcança. Os temas importados ficam no `localStorage` da sala (`public/js/theme.js`); o ativo
vai em `<style id="wss-theme">` (o último do `<head>`). As Configurações e o seletor de tela
recebem o CSS do ativo e aplicam só as variáveis do `:root` (`desktop/shared/theme-tokens.js`).
As variáveis, o papel de parede e os seletores estáveis estão em [THEMES.md](THEMES.md).

## Idiomas

Todo texto que aparece passa pela tradução, e o teste `desktop/test/i18n.test.js` acusa o que
faltar. Como escrever um texto novo e onde ficam as traduções: `scripts/i18n/README.md`.

## Versões e novidades

Toda versão nova do app (`desktop/package.json`) ganha a sua seção `## x.y.z — data` no
`CHANGELOG.md`, com o que muda pra quem usa (sala e app, com o crédito dos PRs). O workflow
**Release notes** (`scripts/release-notes.js`) põe essa seção nas notas da release
`desktop-vx.y.z` depois de cada build do app, e atualiza todas as releases quando o
`CHANGELOG.md` muda.

## Tela cheia e diagnóstico gráfico

O padrão continua sendo a tela cheia nativa. No Windows também estão disponíveis:

- **Sem bordas:** janela sem moldura que cobre o monitor inteiro e oculta a barra
  local, mantendo a aceleração de hardware. Não chama `setFullScreen()`.
- **Em janela:** fullscreen HTML dentro da janela; F11 maximiza/restaura.

No modo sem bordas, Esc/F11 restauram a posição, tamanho e maximização anteriores.
A prioridade sobre outras janelas é removida ao perder o foco. É uma alternativa
para comparar engasgos de apresentação em tela cheia; os testes de geometria e
restauração não comprovam desempenho de vídeo em todas as combinações de GPU/monitor.

Sobrescritas opcionais para uma execução:

```powershell
$env:WSS_BORDERLESS_FULLSCREEN = '1'
# Ou WSS_WINDOWED_FULLSCREEN=1 para o modo em janela.
# WSS_DISABLE_HARDWARE_ACCELERATION=1 desativa a aceleração para diagnóstico.
npm --prefix desktop start
```

A desativação global da aceleração pode aumentar a carga de CPU e piorar o vídeo.
O reinício pelo painel remove as sobrescritas gráficas e de servidor para usar as
preferências salvas; `WSS_USER_DATA` é preservado. Feche a instância anterior antes
 de iniciar outra com o mesmo perfil. `--settings` abre o painel ao iniciar.

## Log

O registro resume eventos Socket.IO, participantes, transmissões, visualizações,
conexões WebRTC/ICE, reconexões e erros da interface/processos. Cada linha contém
horário, direção, categoria e nível. O histórico fica em memória até exportar JSON.
Há busca, filtros, pausa da visualização sem interromper o registro e limpeza.

O limite é configurável entre 500, 1000, 2000 e 5000 eventos. São aceitos até 100
novos eventos por segundo; excessos são contabilizados. Atualizações visuais são
agrupadas em 250 ms e enviam somente os eventos novos. O buffer circular mantém o limite
sem deslocar o histórico a cada evento, e a tabela preserva as linhas já renderizadas.
Ocultar a aba, pausar, fechar ou minimizar o painel suspende o envio de atualizações.
Retomar sincroniza os eventos pendentes; uma limpeza ou histórico excedido solicita uma
ressincronização completa. A coleta do registro continua ativa na memória durante a pausa.

O log cobre o que este cliente observa durante a execução, não o histórico completo
 do servidor. O observador não copia conteúdo de chat, áudio/vídeo, SDP ou candidatos
ICE completos. Mensagens conhecidas com credenciais são sanitizadas antes do registro.

## Progresso do vídeo

Conexões recebidas ativas consultam estatísticas a cada dois segundos, sem sobrepor
consultas. Ao pausar/ocultar o vídeo ou desconectar, a observação de progresso é reiniciada.
Os detalhes mostram quadros decodificados, descartados, congelamentos e tempo médio de
decodificação, quando fornecidos pelo navegador.

Uma recuperação só é sugerida quando os bytes de vídeo continuam chegando sem novos
quadros decodificados por pelo menos 12 segundos. Tela estática sem novos bytes não
provoca reconexão. Reconexões dessa recuperação são limitadas a uma por minuto por
transmissão. O mecanismo não tenta corrigir engasgos de apresentação da GPU quando a
decodificação continua avançando; esses casos ainda precisam de comparação no hardware.

## Som capturado com buracos

O loopback por processo do Windows estraga depois de um tempo: troca pedaços do som por silêncio,
em blocos de 10 ms, várias vezes por segundo. É um defeito do Windows, que a captura de som por
programa do OBS também tem (issue 8064 do obs-studio); uma captura nova volta limpa.
`desktop/steady-capture.js` procura trechos de 4 a 120 ms de silêncio total no meio do som e, com
cinco em 10 s, abre outra captura, espera ela mandar som e troca. Se trocar não resolver, tenta
cada vez menos (30 s, 1 min, 2 min, até 10 min). Cada troca vai para o registro do app.

Nos testes: `WSS_FAKE_AUDIO_BREAKS=ms` estraga a primeira captura de mentira depois desse tempo,
`WSS_FAKE_AUDIO_PPM` atrasa ou adianta o relógio do tom, e `WSS_AUDIO_REOPEN_MS` força a troca de
tempos em tempos (usado no Windows do GitHub).

O envio do som (`game-capture-host.cjs`) completa com 20 ms de silêncio quando não chegou nada.
Antes de completar, lê as mensagens pendentes: depois de uma parada, os timers do Node rodam antes
delas, e o som que já tinha chegado virava silêncio.

## A captura parou no meio

O worker manda um quadro por vez e espera o app confirmar (`native-frame-pipe.cs`), por até 20 s: um
PC engasgado atrasa a confirmação, e isso não é motivo para parar. Se ele sair por outro erro (a placa
reiniciou, o gancho saiu do jogo), o `game-capture-host.cjs` liga outro na mesma publicação, com
esperas crescentes, por até 3 minutos sem imagem. Só encerra quando o worker diz que o jogo ou a janela
fechou (etapa `exit`, ou `window` ao religar). Um jogo em "Não respondendo" não derruba a captura: ela
segue com a última imagem.

Nos testes: `WSS_FAKE_GAME_PLAN` diz como cada worker de mentira termina. No Windows do GitHub, o
`game-capture-check.yml` trava um jogo de teste (`--probe <fonte> <gancho> --hang`) e atrasa a confirmação.

## Quadros-chave da captura nativa

Um quadro-chave leva a imagem inteira e, com pouca banda para ele, sai borrado: cada um aparece
como uma queda rápida de qualidade. Por isso eles saem só quando alguém precisa. A placa fica com
um intervalo longo (`ApplicationGopPictures`, em `game-capture-worker.cs`; o padrão da NVIDIA é um
por segundo a 60 fps), e o repasse (`obs-local.js`) ignora o pedido automático do MediaMTX, que vem
a cada 2 s. Quem pede é a página de quem assiste (`obs:need-key`), ao entrar ou quando o navegador
perde um pedaço do vídeo, e o servidor leva até o app de quem transmite (`obs:keyframe`). Com o
replay gravando, sai um a cada 10 s, porque o clipe começa no quadro-chave anterior. O
`public/js/stream-probe.js` (Salvar diagnóstico) mede tudo isso: `dipsAtKeyframes` diz quantos
vieram com queda e quanto.

## Perda de pacotes até o servidor

A imagem leva um MediaMTX compilado com um ajuste (`docker/mediamtx`). O original pede um pacote
perdido de novo num relógio de 100 ms, só no vídeo, e espera por ele contando pacotes (64). A
14 Mb/s esses 64 passam em 36 ms: o reenvio chegava tarde e o quadro quebrava. No áudio eles são
1,3 s: um pacote perdido calava o som e deixava a transmissão com mais de 1 s de atraso.

| Arquivo | O que faz |
| --- | --- |
| `webrtc/inbound_reorder.go` | põe os pacotes em ordem, espera por tempo (200 ms) e diz o que pedir de novo |
| `mediamtx.patch` | liga isso no MediaMTX e aceita no SRTP o pacote que chega atrasado |
| `build.sh` | baixa o código da versão fixada, aplica o ajuste, testa e compila (Go 1.27) |
| `loss-test.js` | publica com o repasse do app, joga pacotes fora no caminho e confere o que chegou |

    sh docker/mediamtx/build.sh /tmp/mediamtx
    node docker/mediamtx/loss-test.js /tmp/mediamtx

Para mudar de versão, troque `VERSION` no `build.sh` e rode os dois. Se o patch não entrar, refaça-o
sobre os arquivos novos. O `room-tests.yml` compila pelo Dockerfile e roda o teste a cada envio.

## Monitoramento pela administração

`server/monitor.js` conduz: pede a permissão à sala (`monitor:ask`), junta os lotes
(`monitor:data`) da pessoa e de quem assiste, mede o servidor a cada segundo (API do MediaMTX,
`/proc/net/snmp` e `/proc/net/udp`) e grava linha a linha em `monitor/<id>.ndjson`. No fim monta
um JSON com uma tabela por série (`{ f: campos, r: [[ms desde o começo, ...]] }`), os eventos e o
resumo de `server/monitor-summary.js`, que procura, para cada rajada de perda, o que mais aconteceu
no mesmo instante. Um `.ndjson` que sobrou de uma queda é montado quando o servidor volta.

| Série | De onde vem |
| --- | --- |
| `server.in1`, `server.out1`, `server.others`, `server.sys` | MediaMTX e sistema (`server/monitor.js`) |
| `target.relay.stream`, `target.relay.camera` | o repasse do app (`desktop/relay-meter.js`) |
| `target.ping.*`, `target.udp`, `target.nic` | as sondas de rede (`desktop/net-probe.js`) |
| `target.pc`, `target.wifi`, `target.gpu` | o PC (`desktop/monitor.js`) |
| `target.page`, `target.send.*`, `target.watch.*`, `viewerN.watch.*` | a página (`public/js/monitor.js`) |

O medidor do repasse só existe com o monitoramento ligado. As sondas usam os programas do
sistema; o `.github/workflows/monitor-check.yml` confere no Windows.

## Verificar

A cada envio, o `.github/workflows/room-tests.yml` roda os testes de unidade
(`sh scripts/test-unit.sh`) e os de navegador da sala (`scripts/test-room.sh`), que ele copia do
branch dos testes de ponta a ponta. O resumo da execução mostra cada teste e o tempo.

Na raiz:

```powershell
node --test desktop/test/borderless-fullscreen.test.js desktop/test/settings.test.js desktop/test/reliability.test.js desktop/test/gamepad.test.js
node --test desktop/test/gamepad-setup.test.js
```

No Windows com sessão gráfica, a partir de `desktop/`:

```powershell
.\node_modules\.bin\electron.cmd test/fullscreen-smoke.cjs
.\node_modules\.bin\electron.cmd test/settings-smoke.cjs
.\node_modules\.bin\electron.cmd test/room-settings-smoke.cjs
.\node_modules\.bin\electron.cmd test/stream-overlay-smoke.cjs
```

Os testes Electron usam portas e perfis temporários isolados. O teste de configurações
da sala inicia o servidor real deste checkout pelo executável `node` no PATH e valida perfil/foto,
ponteiro/sons, diagnósticos, versões, OBS e persistência de monitor. Os testes não
iniciam uma transmissão OBS real nem concedem controle remoto de um PC real.

`stream-overlay-smoke.cjs` usa dois clientes e vídeo WebRTC real gerado por um canvas
animado. Nenhuma imagem da tela do usuário é capturada. Verifica que desativar e reativar
overlays atualiza a sala sem trocar a captura, que salvar opções não relacionadas não
recria o overlay, e que o receptor continua decodificando quadros em fullscreen do vídeo,
após Esc e em F11. O seletor/IPC é exercitado com uma fonte sintética, sem acionar a
captura nativa do Chromium. Não é um benchmark de captura real, áudio ou GPU/VRR.

`WSS_TEST_SCREENSHOT_DIR` permite salvar capturas das páginas durante os testes.
Esses arquivos são opcionais e não fazem parte do instalador. O autoteste original
`--self-test` verifica carregamento e gancho de teclado; ele simula uma tecla no Windows
 e não mede reprodução de vídeo.

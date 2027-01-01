# Testes de ponta a ponta (temporário)

Testes que rodam o app de verdade (Electron) e a sala no Linux, com um worker de captura de
mentira (`desktop/test/helpers/fake-game-worker.cjs`), o MediaMTX e o servidor na porta 3002.
Foram usados antes de cada publicação das versões 3.2 a 3.4.2.

**Esta pasta mora só no branch `claude/web-interface-pc-streaming-xp75m8` e não deve entrar no
`main`.** Pra usar em outro branch, sem commitar:

    git fetch origin claude/web-interface-pc-streaming-xp75m8
    git checkout origin/claude/web-interface-pc-streaming-xp75m8 -- desktop/test/e2e
    git reset -q desktop/test/e2e     # tira do stage: fica só na pasta, sem ir pro commit

## Preparar (uma vez por máquina)

- `npm ci` em `desktop` (o Electron dos testes é o do `desktop/node_modules`).
- Playwright e Chromium: na sessão na nuvem já vêm instalados. Nunca rode `playwright install`.
- MediaMTX v1.21.2 (linux_amd64) em `bin/mediamtx` (a pasta `bin/` fica fora do git):

      mkdir -p bin && curl -sL https://github.com/bluenviron/mediamtx/releases/download/v1.21.2/mediamtx_v1.21.2_linux_amd64.tar.gz | tar xz -C bin mediamtx

- Tela virtual: `Xvfb :99 -screen 0 1920x1080x24 &` (e o `openbox` instalado).
- Controle remoto com o app recebendo: `xdotool` (é ele que mexe no mouse no Linux) e uma
  segunda tela virtual para quem controla: `Xvfb :98 -screen 0 1600x900x24 &`. O teste do
  automático e da passagem de monitor usa ainda uma tela larga para quem transmite (os dois
  monitores de mentira cabem nela): `Xvfb :97 -screen 0 3520x1080x24 &`.

## No GitHub

O `.github/workflows/room-tests.yml` do branch em trabalho copia esta pasta a cada envio e roda
os testes de navegador da sala pelo `scripts/test-room.sh`. Mudou um texto ou uma tela que um
teste confere? Atualize o teste aqui antes de enviar o outro branch.

## Rodar (desta pasta)

    sh obs-env.sh                                   # sobe MediaMTX + servidor (logs em /tmp/wss-e2e)
    DISPLAY=:99 sh with-wm.sh node native-capture-test.js
    DISPLAY=:99 sh with-wm.sh node game-capture-test.js
    DISPLAY=:99 sh with-wm.sh node watch-log-test.js
    DISPLAY=:99 sh with-wm.sh node window-audio-test.js
    node self-preview-test.js                       # só navegador
    node chat-test.js                               # só navegador
    node bot-commands-test.js                       # sobe um servidor próprio (não precisa do obs-env.sh)
    node chat-tools-test.js                         # sobe um servidor próprio, com contas
    node chat-motion-test.js                        # sobe um servidor próprio
    node grid-steady-test.js                        # sobe um servidor próprio
    node backup-panel-test.js                       # sobe um servidor próprio, com contas
    node room-chat-test.js                          # só navegador
    node own-cursor-fx-test.js                      # só navegador
    DISPLAY=:99 sh with-wm.sh node mic-settings-test.js
    DISPLAY=:99 sh with-wm.sh node image-editor-test.js
    node fx-editor-test.js                          # só navegador
    node gamepad-panel-test.js                      # só navegador
    DISPLAY=:99 sh with-wm.sh node scene-test.js
    DISPLAY=:99 sh with-wm.sh node theme-test.js
    DISPLAY=:99 sh with-wm.sh node picker-settings-test.js
    DISPLAY=:99 sh with-wm.sh node mobile-test.js
    DISPLAY=:99 sh with-wm.sh node camera-test.js
    DISPLAY=:99 sh with-wm.sh node changelog-test.js
    DISPLAY=:99 sh with-wm.sh node wallpaper-test.js     # com ADMIN_PASSWORD=teste sh obs-env.sh
    DISPLAY=:99 sh with-wm.sh node notices-test.js
    DISPLAY=:99 sh with-wm.sh node wallpaper-store-test.js
    DISPLAY=:99 sh with-wm.sh node app-files-test.js
    DISPLAY=:99 sh with-wm.sh node keyframes-test.js
    DISPLAY=:99 sh with-wm.sh node admin-window-test.js  # sobe um servidor próprio, com contas

Cada um termina com `TUDO OK` (o `window-audio-test.js` termina com `Tudo certo`) ou com o
número de falhas. Antes de publicar uma mudança na captura, na sala ou na prévia: rode
`native-capture-test.js`, `game-capture-test.js` e `self-preview-test.js`; mexendo no seletor,
no celular (WSS Mobile), na câmera e no microfone ou nas novidades, também os quatro de baixo. Rode também os
testes de unidade: `node --test desktop/test/*.test.js`, da raiz.

- `chat-tools-test.js` (só navegador): o chat da 5.3: digitando, arquivos (bandeja, envio,
  cancelar, baixar, limite do painel), apagar, buscar e abrir no histórico, conversas diretas e
  a moderação pelo menu da pessoa.

- `chat-motion-test.js` (só navegador): abrir, fechar e trocar o chat de lugar não faz a janela
  rolar, medido a cada quadro.

- `grid-steady-test.js` (só navegador): os quadros não tremem ao começar ou voltar a assistir, com a
  barra de rolagem à vista, medido a cada quadro; e 70 tamanhos de janela, com e sem uma fixada.

- `backup-panel-test.js` (só navegador): baixar o backup pelo painel, mudar as coisas e restaurar,
  com o servidor reiniciando.

- `admin-window-test.js`: a administração numa janela do app, com a conta certa, e a bolinha da
  conexão na foto.

- `keyframes-test.js`: na captura nativa, quadro-chave só quando alguém entra, e o Salvar
  diagnóstico do menu do quadro.

- `app-files-test.js`: os arquivos do chat no app: baixar, abrir o PDF no navegador do sistema e
  mandar.

- `native-capture-test.js`: tela e janela pela captura nativa, som do PC sem a sala, qualidade
  chegando no worker, prévia direto da tela (o servidor só com quem assiste), × e
  Assistir, volta pra captura do navegador, sem codificador, captura antiga no Experimental.
  A Cris, um cliente da sala por fora, confere o nome escondido de cada transmissão (o dos
  clipes): "Tela-1" na tela e o programa na janela, que a sala não mostra.
- `game-capture-test.js`: jogo pelo seletor, etiqueta Jogo, som do jogo, quem entra depois, o
  gancho que não pega, o jogo que muda de tamanho (o worker novo recomeça o relógio dele, como
  o de verdade: com o MediaMTX gravando, o vídeo não volta no tempo e o som continua), "É
  jogo"/"Não é jogo".
- `watch-log-test.js`: log salvo no disco, decodificador no log, sessão derrubada à força.
- `window-audio-test.js`: "Só o som deste programa".
- `self-preview-test.js`: × e Assistir na prévia da captura do navegador.
- `picker-settings-test.js`: o seletor de telas em popup, a engrenagem do perfil (o seletor
  some e volta), o perfil liberado com o seletor aberto, clique fora fecha.
- `mobile-test.js`: WSS Mobile com um celular de mentira (o lado nativo é o Node, o WebView é
  uma página): pareia pelo QR, estado (com a sala e o "responder") e chat, mensagem saindo como
  a pessoa do PC, resposta presa à mensagem de outra pessoa, os erros de editar e reagir chegando
  ao celular, transmissão por WebRTC com som, voz nos dois sentidos com o PC calado (com
  "Apertar para falar" configurado no PC, a voz do celular passa), Remover derruba.
- `changelog-test.js`: a tela de novidades depois de atualizar (WSS_CHANGELOG_FROM), as
  versões puladas, "Ver todas", a ideia abrindo o GitHub preenchido, não abre de novo, "Ver
  novidades" nas Configurações e instalação nova sem tela.
- `camera-test.js`: câmera do PC (vista por outra pessoa com a etiqueta Câmera), câmera e tela
  juntas, troca do microfone com a voz ligada, câmera do celular de mentira (de trás, sem
  confirmar), girando no meio (1280 × 720 para 720 × 1280 e de volta, sem travar nem esticar)
  e desligada por ele.

O app abre com `--use-fake-device-for-media-stream` (câmera e microfone de mentira). Sem
microfone liberado, o Chromium esconde o IP atrás de um nome `.local`, que no contêiner nem
sempre resolve, e a voz entre o app e o navegador falha às vezes.

## Apagar depois

Quando não precisar mais, apague o branch. Como a pasta nunca entrou no `main`, isso tira do
repositório e do histórico:

    git push origin --delete claude/web-interface-pc-streaming-xp75m8

Os commits soltos ainda abrem pelo SHA no GitHub por um tempo e somem sozinhos depois.

Se algum dia essa pasta tiver ido pro `main` por engano:

    git filter-repo --path desktop/test/e2e --invert-paths
    git push --force origin main
    git push --force --tags origin

Use `pip install git-filter-repo` se precisar, e faça isso num clone novo.

Testes da 4.0 (salas, Ativa e monitor virtual):

    DISPLAY=:99 sh with-wm.sh node rooms-test.js            # salas no navegador (3 pessoas, voz, chat, celular)
    DISPLAY=:99 sh with-wm.sh node app-rooms-test.js        # captura nativa trocando de sala junto
    DISPLAY=:99 sh with-wm.sh node virtual-follow-test.js   # seletor: Ativa e Monitor virtual (de mentira)
    DISPLAY=:99 sh with-wm.sh node mouse-game-test.js       # botão do mouse por transmissão
    DISPLAY=:99 sh with-wm.sh node app-mouse-move-test.js   # mouse preso com quem controla no app
    DISPLAY=:99 sh with-wm.sh node host-mouse-move-test.js  # o app recebendo o controle (xdotool e :98)
    DISPLAY=:97 sh with-wm.sh node host-auto-cross-test.js  # automático e passagem de monitor (:97 e :98)

- `rooms-test.js`: criar sala temporária pelo +, o ícone e o balão "Temporária", transmissão só
  na sala, o chat de cada sala (com a não lida para quem está em outra), voz indo junto, a temporária sumindo, menu das salas e o celular.
- `app-rooms-test.js`: a captura nativa (pelo servidor de mídia) muda de sala com a pessoa, a
  prévia local continua.
- `look-frames-test.js`: estilo do nick e moldura nas Configurações do app (a Ana) e o
  Bruno vendo na sala, teclado nas opções, o molde no app e no navegador. Com
  `WSS_FRAME_PNG` (uma imagem de 500 × 500 no formato do molde), também a moldura
  personalizada: enviar, chegar ao Bruno, 256 × 256 e remover.
- `preview-latency-test.js`: a prévia direta da captura nativa (tela) e quanto ela atrasa:
  quadrado trocando de cor lido quadro a quadro e fotos da tela inteira com um contador, na
  sala e dentro da prévia (sem a camada de marcações forçada: no Xvfb ela cobre a tela).
- `cursor-frames-test.js`: o mouse de quem assiste, com a moldura do perfil, na sala de quem
  transmite e na camada de marcações (captura nativa). Com `WSS_FRAME_PNG`, também a
  moldura personalizada.
- `own-cursor-fx-test.js` (só navegador): o efeito animado na sua própria setinha. O Bruno,
  com "Pulsando", assiste a Ana e o cursor dele troca de quadro sozinho, com o mesmo tamanho
  e a mesma ponta; com "reduzir movimento", fica parado; o Arco-íris dos outros muda de cor.
- `jellyfin-test.js`: o Jellyfin juntos inteiro, do painel ao encerrar, com um Jellyfin de mentira
  (`../helpers/fake-jellyfin.cjs`) e vídeos de verdade em `jellyfin-media`. Sobe o próprio servidor.
- `youtube-marks-test.js`: o mouse dos outros, o ping, o desenho e as reações por cima do YouTube
  juntos, no mesmo ponto da imagem em quadros de formatos diferentes, com o clique livre para o
  player. Sobe o próprio servidor, com um oEmbed de mentira.
- `monitor-test.js`: o monitoramento pela administração, com uma transmissão pelo app, perda de
  propósito, queda da sala, o arquivo baixado e os testes pedidos de longe. Precisa do MediaMTX
  no ar (`obs-env.sh`); sobe o próprio servidor. Usa `whip-publisher.cjs`, o OBS de mentira.
- `obs-whip-test.js`: um publicador WHIP que faz como o OBS (cada quadro de uma vez) no
  repasse do app, com o vídeo de teste do x264: a prévia toca, a sala avisa do Tune
  zerolatency, e perda e pausa entre o OBS e o app vão pro log.
- `media-session-test.js` (com `ADMIN_PASSWORD=teste sh obs-env.sh`): um bot de verdade na voz,
  tocando. No app, na voz com ele, a música vai para a sessão de mídia (título, artista, álbum,
  capa e o tempo), pausa junto, troca de música, e some com a voz silenciada, com o bot fora da
  voz e fora da voz; no navegador, nada.
- `relay-reconnect-test.js`: o repasse do app aguenta quedas. O servidor de mídia derruba a
  sessão do repasse e o app publica de novo sozinho, com a queda e a volta no log; o servidor
  da sala reinicia e a transmissão continua num caminho novo. Quem assiste volta a ver e o
  OBS não desconecta do app em nenhum dos dois. A câmera do app também volta sozinha depois
  do reinício da sala.
- `keys-test.js`: atalhos remapeáveis e apertar para falar. No navegador: trocar a tecla da
  voz em Configurações › Atalhos, a sala usa a nova e a lista mostra ela, conflitos dão erro,
  tirar a tecla e restaurar os padrões; apertar para falar com a tecla na página. No app: os
  atalhos globais (Ctrl ou Alt, ou uma F), os da voz valendo só na voz, o de revogar
  aparecendo na sala com a tecla nova, e o microfone ligado e desligado pelo atalho global.
- `notify-test.js`: notificações com o app em segundo plano. Alguém marca você no chat (na sua
  sala ou em outra) e alguém começa a transmitir; com o app em foco, nada; cada aviso
  desliga em Configurações › Notificações; clicar numa menção abre o chat
  daquela sala.
- `bot-commands-test.js`: comandos de bot com /. Um servidor próprio (com a senha da
  administração para criar o bot) e o kit de bots: sem bot, o / não abre lista; o bot registra
  os comandos e a Ana vê a lista com a descrição e o bot, filtra, completa com Tab, Enter,
  setas e clique, passa pelas opções (escolhas entre aspas, a pessoa da sala), recebe o erro
  de valor inválido sem mandar; o bot recebe as opções separadas; a Bia vê o /nome destacado;
  a resposta só para a Ana aparece marcada, sem ações, e a Bia não vê; Esc fecha; o bot saiu:
  a lista some.
- `chat-image-test.js`: imagens no chat. Escolher pelo botão, colar e arrastar; a imagem vai
  junto da próxima mensagem, com ou sem texto; a Bia vê a miniatura no tamanho certo e abre
  ela inteira, que cabe no chat sem rolagem para o lado, mesmo estreito, e sem fundo depois de
  carregar; imagem grande demais diminui antes de enviar; arquivo que não é imagem dá erro.
- `presence-test.js`: "Jogando X" na lista. O app avisa o jogo na frente (de mentira: a
  detecção é do Windows) e a Bia vê embaixo do nick; saiu do jogo, some; Configurações ›
  Atividade desliga e liga de novo.
- `activity-games-test.js` (com `with-wm.sh`): Configurações › Atividade no app: os jogos vistos,
  com ícone e nome de verdade, a busca, "Não é jogo" e a volta para a lista, esquecer.
- `clip-test.js` (com `with-wm.sh`): replay e clipes, em MP4. O gravador local num canvas
  (clip-buffer.js, hoje desligado na sala): o clipe de 3 s começa do zero num quadro-chave e
  toca. Na sala, o replay é pelo servidor (o MediaMTX grava o original, `mtx-test.yml`): a Ana
  transmite pelo app (captura de jogo de mentira) e a Bia, no navegador, vê tudo desligado,
  liga o Replay no topo e o da transmissão, vê o indicador e salva pelo botão, pela tecla R e
  pelo "Salvar todos" um MP4 inteiro, com índice, com o nome do jogo que a Ana transmite
  ("Jogo de teste…_Ana_08-12-26_17-03-48.mp4"), na resolução da transmissão, que abre e pula
  para o fim; recarregou ou a transmissão caiu e voltou: volta a gravar sozinho, sem deixar
  caminho vazio no MediaMTX. No app da
  Ana: sem pasta, não salva e abre as Configurações; escolher a pasta mostra o aviso de que a
  sala vê; Configurações › Clipes e prints sem qualidade nem memória (o replay é pelo
  servidor), os atalhos globais, print na pasta, a própria tela gravando com a prévia fechada e
  salva pelos atalhos, e o "Salvar todos" numa pasta com o nome do que ela transmite. A Carla, no
  navegador, transmite pela captura do navegador, que não grava replay pelo servidor.
- `gallery-test.js` (com `with-wm.sh`): a Galeria. Um clipe de verdade (com o índice para
  pular e quadros de 33 e 66 ms) nas pastas da Ana, num momento do Salvar todos e solto, e um
  print. A Bia, no navegador, vê o botão e o ícone da Ana na lista e abre a galeria dela numa
  janela própria (abas, momentos, miniaturas feitas no app da Ana, filtros de jogo e pessoa),
  toca um clipe vindo do PC da Ana em pedaços de até 1 MB e pula para o fim. O player: K pausa,
  . e , andam exatamente um quadro, < e > e o menu mudam a velocidade, → pula 5 s, M tira o
  som, Repetir, a prévia do quadro na barra, F enche a tela, Salvar quadro baixa o PNG e
  Shift+N/Shift+P passam de clipe. Baixa o arquivo inteiro e compartilha no chat a partir de
  0:07. O trecho: A e B marcam 0:03 a 0:06 na barra, tocando para no B, Baixar trecho baixa só
  o pedaço (um MP4 menor, que toca), compartilha o trecho e Delete tira; o botão de novo usa a
  mesma janela e fechar a janela solta o botão. A Ana, no app, abre o cartão (com o quadro do
  momento e o tempo) na janela da própria galeria, já em 0:07; o cartão do trecho abre com o
  trecho marcado e para no fim; Cortar (com confirmação) troca o arquivo pelo trecho, que toca
  com a duração nova; apaga um print e salva um quadro, que vira print na pasta e aparece na
  galeria; com a Ana fora, o cartão avisa e o botão some no navegador.
- `prefs-test.js` (com `with-wm.sh`): as opções novas das Configurações. O nome da aba aberta
  embaixo do título. No navegador: texto grande no chat, imagem só ao clicar (chega sem
  baixar, o primeiro clique mostra, o segundo abre), GIF parado até o mouse passar por cima,
  sons por evento e volume, abrir transmissões sozinho, começar com som e a qualidade padrão,
  os filtros do microfone pegando o microfone de novo na voz, e valor inválido recusado. No
  app: tamanho da interface salvo e mantido ao recarregar, sem "Abrir com o Windows" fora
  dele, aviso de mensagem comum com o app atrás e print em JPG salvo como .jpg.
- `code-lens-test.js` (só navegador): ler códigos numa transmissão, com códigos QR desenhados
  pelo `qrcode-generator` do projeto (quadradinhos, bolinhas e claro no escuro): a luz pinta
  cada código aos poucos, e o quadradinho e o cartão só vêm com ele lido inteiro; o contorno em
  cima dele, abrir o link, o YouTube na sala e na fila, copiar o texto, a senha do Wi-Fi e o Pix, e-mail, vários de uma vez sem um cartão cobrir o outro,
  código pequeno, sem código, tela cheia, Q e Esc, o quadro estreito com o item no menu ⋯ e a
  transmissão acabando. Os outros formatos não têm imagem de teste. `WSS_BASE` troca o
  servidor e `SHOTS` guarda as fotos.
- `youtube-saved-test.js` (só navegador; servidor próprio): o cartão Continuar assistindo de …?, só para
  quem pôs o vídeo, a fila salva com nome, a lista no quadro vazio, a aba Salvas, apagar segurando e tudo
  de volta depois de o servidor reiniciar. Com `SHOTS=pasta`, também as fotos no tema claro.
- `youtube-host-test.js` (só navegador; servidor próprio): passar o YouTube para outra pessoa pelo menu, e
  ele passando sozinho quando o dono fecha o quadro ou cai (leva uns 30 s: a espera pela volta).
- `youtube-add-test.js` (só navegador; servidor próprio): pôr um vídeo do YouTube na sala por
  fora do quadro: Ctrl+V em qualquer lugar, um link largado na sala, o popup do link no chat (mouse, teclado e toque),
  quem não controla, o interruptor Todos podem adicionar à fila e dois YouTubes abertos (a
  pessoa escolhe).
- `settings-profile-test.js` (só navegador; servidores próprios, com e sem contas): Configurações ›
  Perfil: a foto como botão (sem foto, abre a escolha do arquivo; com foto, o menu) e o nome como
  editor do nick, com nick repetido, Esc, teclado e toque.
- `space-key-test.js` (só navegador; servidor próprio): o Espaço não repete o clique do mouse num
  botão, pausa e continua o YouTube, é espaço no chat e é do apertar para falar quando escolhido.
- `voice-volume-test.js` (só navegador; servidor próprio): o volume da voz de cada pessoa na
  lista: o balão com a porcentagem, a rodinha no microfone, silenciar sem mexer na porcentagem
  e tudo guardado ao recarregar.
- `youtube-app-test.js` (com `with-wm.sh`; precisa do `xdotool`; servidor próprio): no app, o
  Ctrl+V do teclado do sistema e uma miniatura arrastada da janela de um navegador.
- `virtual-follow-test.js`: os cartões Ativa e Monitor virtual, os avisos de troca de tela do
  worker (WSS_FAKE_FOLLOW_RECTS), a instalação e o ligar/desligar do monitor de mentira
  (WSS_FAKE_VDISPLAY=1) e a prévia sem "Parar de assistir".
- `mouse-game-test.js` e `app-mouse-move-test.js`: o botão do mouse em cada transmissão
  (coordenada ou movimento, guardado por transmissão) e o mouse preso, com quem controla no
  navegador e no app.
- `fx-voice-preview-test.js`: cada reação à voz na prévia das Configurações (navegador): a
  fala de mentira roda e a ponta do mouse fica no lugar (só Pular sobe); fotos de cada uma.
- `host-auto-cross-test.js`: o app dos dois lados; o botão começa no automático, encostar e
  segurar na borda passa o mouse para o monitor vizinho (WSS_FAKE_DISPLAYS) com a camada junto
  e o mouse de quem controla no mesmo lugar da imagem, um jogo prendendo o mouse
  (WSS_FAKE_CURSOR_CAPTURED) prende o de quem controla sozinho e soltar volta para coordenada,
  e a coordenada escolhida à mão não passa de monitor.
- `host-mouse-move-test.js`: o app transmitindo e recebendo o controle; o mouse por movimento
  mexendo de verdade, sem pausa por engano e sem cair com o app ocupado, a prioridade de quem
  transmite, o mouse dela aparecendo no vídeo por movimento e o de quem controla visível por
  coordenada.
- `options-test.js` (servidor próprio): as opções da sala nas Configurações, no navegador: cada uma
  na aba certa, todos os valores mudam sem erro e ficam salvos (`options-helper.js`), e o que elas
  fazem: hora, emojis, chat que recolhe, não perturbe, canto dos avisos, tela cheia, YouTube sem abrir
  sozinho, volumes de voz e do microfone, saídas separadas, efeitos das datas.
- `options-app-test.js` (com `with-wm.sh`, servidor próprio): o mesmo no app, mais o aviso dos clipes
  no canto escolhido, o corretor ortográfico, o espaço para os clipes e o nome dos arquivos.
- `media-key-test.js` (`dbus-run-session -- sh with-wm.sh node media-key-test.js`): a tecla de mídia
  pausa e continua o YouTube para a sala, pelo controle de mídia do sistema.
- `snow-test.js` (servidor próprio): a neve do Natal. Fica atrás de tudo e sem pegar cliques;
  acumula nos quadros, no chão e, com o chat no meio, nas imagens, nas fotos e no campo; rolar e
  anexar jogam ela para cima; empurrar com o mouse faz montes; pegar, rolar e empilhar monta um
  boneco, que vem inteiro pela bola de baixo.
- `festive-test.js`: datas festivas na sala, com a hora do servidor de mentira (/api/time): no
  Natal, a primeira entrada põe o gorro e a neve cai, trocar depois não volta e só o gorro das
  festivas aparece nas Configurações; passada a data, volta a moldura de antes; no dia 31, a
  contagem e, à meia-noite de Brasília, "Feliz 2027!" com fogos.
- `game-overlay-test.js` (com `with-wm.sh`): com o monitor das marcações do OBS em Desligado, a
  captura nativa de jogo abre a camada de marcações e o mouse de quem assiste chega nela; a
  camada cobre só a janela (de mentira: WSS_FAKE_WINDOW_RECT_FILE) e vai junto quando ela
  muda de lugar e de tamanho, some com ela minimizada e volta; o monitor do OBS guardado com outro id (o Windows renumera as telas) é achado pelo nome e
  pelo lugar.
- `chat-test.js` (só navegador): responder pela ação da mensagem, o @ com a lista da sala
  (teclado e clique), a menção destacada pra quem foi citado, editar (pela ação, pela seta pra
  cima e Esc cancelando), reagir pelo seletor e pela reação dos outros, a citação levando à
  mensagem, o chat recolhível que não some escolhendo a reação e, no celular, tocar na
  mensagem mostrando as ações.
- `room-chat-test.js` (só navegador): o chat de cada sala, pelo botão dela na lista (sem o
  botão único no computador): a não lida no botão da outra sala, abrir o chat de outra sala
  (título, campo, botão aceso), responder com @ de quem está lá, reagir e editar chegando
  para quem está nela, o chat da sua sala só com o dela e clicar de novo fechando.
- `mic-settings-test.js`: o microfone da voz em Configurações › Aplicativo › Voz, no navegador
  (o popup) e no app (a janela dele, pela ponte com a sala), com os microfones de mentira do
  Chromium: a lista com os nomes, a escolha salva na sala, a voz entrando com ele e a volta ao
  padrão do sistema.
- `image-editor-test.js`: o editor de imagem das Configurações. No navegador, a foto (começa num
  quadrado, a alça recorta, girar, endireitar e os ajustes, aplicar chega na sala, Editar foto
  abre a de agora), a setinha PNG (recorte em pixels inteiros, a aba Clique marcada, o clique e
  a seta do teclado marcam o ponto, a miniatura abre de novo na aba Clique e Centro muda só o
  ponto), a animada continuando animada (APNG) e o ping sem a aba Clique. No app, o editor na
  janela de Configurações e a imagem de agora vindo da sala pela ponte (Editar foto e a
  miniatura da setinha).
- `gamepad-panel-test.js` (só navegador): Meu gamepad sem controle mostra só um aviso curto; com um
  controle de mentira (pelo getGamepads), aparece o controle desenhado e o preset; desconectou,
  volta o aviso.
- `fx-editor-test.js` (só navegador): Ponteiro e marcações em abas: as cinco abas e a aba lembrada,
  os pacotes rolando pela seta, tamanho e contorno, efeitos, clique e pincel chegando na sala, e
  a aba Ping (estilos, emoji, som e a imagem própria no editor na aba Posição, com o lugar salvo
  e a sala desenhando a imagem no lugar).
- `scene-test.js`: a cena da transmissão e os moderadores com três pessoas no navegador:
  o editor na janela própria (pop-up), montar a cena (texto arrastado grudando no meio,
  forma, relógio, contagem regressiva, imagem e chat), guardar uma camada na margem fora do
  quadro e pegá-la de novo, pôr no ar e quem assiste ver por cima do vídeo (com o chat da
  sala, sem a camada guardada), o moderador ganhando o botão e editando junto, apagar e
  Ctrl+Z, tirar o moderador fechando a janela dele, a janela fechando com a sala recarregando,
  o editor por cima da sala sem pop-up e a cena voltando ao transmitir de novo. No app, o
  editor abre numa janela própria do Electron, sem a ponte da sala.
- `theme-test.js`: temas no navegador e no app: importar um .css em Configurações › Aplicativo ›
  Tema (o nome e o autor do cabeçalho), um arquivo que não é tema dando erro, um tema claro, a
  sala, as Configurações, o popup do ping, o editor de imagem, o editor de cenas (trocando junto
  com ele aberto) e o seletor de tela do app seguindo o tema, o tema ficando depois de recarregar,
  remover o ativo voltando ao Padrão e o `themes/example.css` do repositório importando inteiro.
  Com o Vidro, o tema inteiro (não só as cores) nas Configurações, no seletor de tela, nas
  novidades, na janela de início e na tela do servidor do app, com o papel de parede vindo da sala.
- `wallpaper-test.js` (com `ADMIN_PASSWORD=teste sh obs-env.sh`; precisa do `ffmpeg`): a pasta
  de wallpapers do app com um web do Wallpaper Engine (project.json com opções), um vídeo solto
  e uma cena. Nas Configurações › Aparência: a lista com as miniaturas, a cena sem rodar,
  escolher, Personalizar. Na sala: o web atrás de tudo e isolado (sem a sala, o app e a galeria,
  nem por um worker; com scripts de fora), as opções, o som do app (WSS_FAKE_WINDOW_AUDIO=1) em
  128 valores só enquanto ouve, a música do bot só com você na voz, o mouse, Escurecer, o limite
  de FPS (30 de verdade), a pausa no modo econômico, na bandeja e minimizado (sem captura do
  som), o vídeo mudo em loop, Nenhum e nada fora da pasta. Com SHOTS=pasta, tira as capturas.
- `notices-test.js`: os avisos dentro da sala (notices.js) no app e no navegador: o toast de
  antes vira aviso no canto das transmissões, fica com o mouse em cima e fecha no X; a prévia
  do chat fechado (as 3 últimas, "N mensagens novas", clicar abre o chat, menção em destaque);
  a menção em outra sala; com o app na frente o aviso aparece nele, minimizado vai pro Windows;
  a versão nova do app fica até fechar (fechada vira o link do rodapé e volta pronta); desligar
  a prévia; no navegador o card sem as opções do Windows. Os testes que liam o `#toast` agora
  leem o `#notices`.
- `wallpaper-store-test.js`: Baixar wallpapers no app, com um GitHub de mentira
  (WSS_FAKE_GITHUB) servindo a fonte padrão a partir do clone do WE-Wallpapers (REPO_DIR,
  padrão /home/user/usuariodejava/we-wallpapers) ou de wallpapers gerados: a lista sem a
  pasta dev/, as prévias, baixar já pondo para rodar (o Lyric Stage de verdade carrega), os
  arquivos na pasta do app, link inválido, fonte que não existe e remover.
- No Windows de verdade, a atualização pelo Velopack é testada no CI (velopack-check.yml):
  instalar pelo Setup, atualizar pela janela de início e ao fechar, e a passagem do
  instalador antigo para o Velopack.
- No Windows de verdade, a Ativa e o monitor virtual são testados no CI (game-capture-check.yml,
  passo "Virtual display and Ativa capture"): instala o driver, liga o monitor, captura, troca
  de tela sem quadro preto e desliga.

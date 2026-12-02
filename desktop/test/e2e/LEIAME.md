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
  segunda tela virtual para o navegador de quem controla: `Xvfb :98 -screen 0 1600x900x24 &`.

## Rodar (desta pasta)

    sh obs-env.sh                                   # sobe MediaMTX + servidor (logs em /tmp/wss-e2e)
    DISPLAY=:99 sh with-wm.sh node native-capture-test.js
    DISPLAY=:99 sh with-wm.sh node game-capture-test.js
    DISPLAY=:99 sh with-wm.sh node watch-log-test.js
    DISPLAY=:99 sh with-wm.sh node window-audio-test.js
    node self-preview-test.js                       # só navegador
    DISPLAY=:99 sh with-wm.sh node host-mouse-move-test.js   # precisa do xdotool e do :98

Cada um termina com `TUDO OK` (o `window-audio-test.js` termina com `Tudo certo`) ou com o
número de falhas. Antes de publicar uma mudança na captura, na sala ou na prévia: rode
`native-capture-test.js`, `game-capture-test.js` e `self-preview-test.js`. Rode também os
testes de unidade: `node --test desktop/test/*.test.js`, da raiz.

- `native-capture-test.js`: tela e janela pela captura nativa, som do PC sem a sala, qualidade
  chegando no worker, prévia local (do próprio PC, o servidor só com quem assiste), × e
  Assistir, volta pra captura do navegador, sem codificador, captura antiga no Experimental.
- `game-capture-test.js`: jogo pelo seletor, etiqueta Jogo, som do jogo, quem entra depois, o
  gancho que não pega, o jogo que muda de tamanho, "É jogo"/"Não é jogo".
- `watch-log-test.js`: log salvo no disco, decodificador no log, sessão derrubada à força.
- `window-audio-test.js`: "Só o som deste programa".
- `self-preview-test.js`: × e Assistir na prévia da captura do navegador.
- `host-mouse-move-test.js`: o app transmitindo e recebendo o controle; mouse por movimento
  mexendo de verdade, sem pausa por engano, sem cair com o app ocupado, a prioridade de quem
  transmite e o mouse de quem controla visível por coordenada.
- `mouse-game-test.js` e `app-mouse-move-test.js`: o botão do mouse por transmissão e o mouse
  preso, com quem controla no navegador e no app.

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

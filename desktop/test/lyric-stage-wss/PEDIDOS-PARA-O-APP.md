# Pedidos para o app

Pedidos do Lyric Stage WSS para o chat do app. Cada um vai do jeito que é para colar lá.

## 1. Chat e barra de pessoas abertos sem fixar no espaço da sala

No `computeLayout()` de `public/js/wallpaper.js`, o espaço da sala só conta o chat e a barra de pessoas quando estão fixados, porque aí eles tiram a largura da `.stage`. Quando a pessoa abre o chat ou a lista de pessoas sem fixar, o painel desliza por cima da sala (`.app.chat-shown:not(.chat-docked) .chat` e a `.sidebar` aberta sem `sidebar-docked`), e o wallpaper não fica sabendo: as letras do Lyric Stage WSS continuam atrás do painel.

O que pedir:

- Em `computeLayout()`, quando o chat estiver à mostra sem estar fixado, acrescentar o retângulo dele em `avoid` com `kind: 'panel'`. O mesmo para a barra de pessoas aberta sem fixar.
- Usar o retângulo final do painel, não o do meio da animação de entrada: o `scheduleLayout()` já confere de novo depois de 320 ms, então basta o `add()` pegar o `getBoundingClientRect()` do painel como faz com as transmissões.
- Quando o painel fechar, ele sai de `avoid` no aviso seguinte, como já acontece com as transmissões.
- Observar a classe `chat-shown` e a abertura da `.sidebar` no `MutationObserver` que já existe, se elas não estiverem cobertas pelos atributos observados em `#app`.

O wallpaper já trata qualquer `kind` como algo a evitar: não precisa mudar nada nele para isso funcionar.

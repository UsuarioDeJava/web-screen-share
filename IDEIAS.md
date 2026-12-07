# Ideias pro futuro

Coisas pedidas que ainda não foram feitas.

## Feito

- **Personalização do mouse e das marcações** (setinhas, tamanhos, efeitos,
  rastros, animações de clique e rodinha, estilos e sons do ping, pincéis
  e espessuras, prévia ao vivo e pacotes prontos): no **Perfil**, aba **Mouse e
  efeitos** (no app, em **Configurações**). Veja o item 14 do README.
- **Mais opções e imagem própria**: setinha e ping com imagem sua (PNG, GIF, WebP,
  .cur e .ani do Windows), cor do contorno, mais setinhas, efeitos, rastros,
  cliques, pings, sons e pincéis; as repetidas saíram.
- **Animações de clique paradas onde clicou** (não vão junto do mouse).
- **Transmissão ativa/inativa**: o seu mouse só aparece na transmissão que você clicou,
  com um botão em cada uma pra desligar só nela.
- **Controlando: um mouse só** (app 2.0, Windows): o mouse de quem é controlado some
  da captura e o seu fica com o formato dele (seta, texto, mãozinha...).
- **Só o som do programa da janela** (app 2.0, experimental, Windows 10 2004+): quando o
  Electron tiver isso pronto (electron/electron#54628), trocar a captura própria pela
  dele.

## Planejado

- **Galeria** (clipes e prints de quem está online na sala), em três etapas:
  1. **A sua galeria, no app:** o app guarda uma lista do que ele mesmo salvou (arquivo,
     tipo, data, jogo, quem aparece, duração e uma miniatura feita na hora de salvar) e
     mostra numa janela própria: abas Clipes e Prints, os momentos do **Salvar todos**
     juntos, filtros de data, jogo e pessoa, player, abrir na pasta e apagar. Dá para
     importar o que já está nas pastas pelo nome dos arquivos e das pastas. Botão
     **Galeria** no topo e **Ver galeria** em cada pessoa da lista; mostrar a sua galeria
     à sala começa desligado, com um aviso na primeira vez.
  2. **A galeria dos outros, ao vivo:** a lista e as miniaturas de quem está online chegam
     pelo servidor da sala. O clipe toca direto do PC de quem salvou, sem cópia no
     servidor: o player pede só o pedaço que vai tocar (alguns segundos à frente), o
     servidor repassa o pedido ao app da pessoa e devolve os bytes. Avançar e voltar
     pedem o pedaço daquele ponto; o clipe ganha um índice ao ser salvo para isso ser
     na hora. Funciona no app e no navegador. Botão **Baixar** para guardar no seu PC.
     Se pesar na internet do servidor, dá para passar a ir direto de PC para PC depois,
     com a mesma tela.
  3. **Compartilhar no chat:** no clipe ou print aberto na galeria, **Compartilhar no
     chat** manda um cartão (miniatura, jogo, duração e de quem é). Quem clica abre a
     galeria naquele clipe, já tocando. Só toca com a pessoa online; offline, o cartão
     avisa. Compartilhar libera aquele clipe para a sala mesmo com a galeria fechada.

## Talvez depois

- Som no clique, além do ping.
- Efeito animado também na sua própria setinha (hoje ela é o cursor do sistema, sem
  atraso, e a animação só os outros veem).

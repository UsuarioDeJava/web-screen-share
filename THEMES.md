# Temas

Um tema é um arquivo **.css** que muda o visual da sala, como os temas do Discord. Em
**Configurações › Aparência › Tema**, **Importar tema** adiciona o arquivo e já aplica;
clicar num tema troca na hora, e **Padrão** volta ao visual original. Cada tema importado
fica salvo neste navegador ou app (até 24 temas de até 512 KB cada); importar de novo um
tema com o mesmo nome troca pela versão nova.

O app já vem com o **Vidro**, no estilo do CasaOS: painéis de vidro cinza desfocados por
cima do papel de parede padrão do CasaOS, o azul dele e cantos de 10 px. O CSS dele fica em
[public/themes/vidro.css](public/themes/vidro.css) e é um bom exemplo de tema com seletores.
Os temas que vêm com o app não saem da lista e se atualizam sozinhos com o servidor.

O [themes/example.css](themes/example.css) é um tema completo com **tudo** o que dá pra
mudar: todas as variáveis (com o padrão de cada uma no comentário) e todos os seletores
estáveis com um exemplo. Importe pra ver ou copie e mude.

## Onde o tema vale

O tema vale **inteiro** (variáveis e seletores) em todo o app:

| Parte | `data-wss-page` |
| --- | --- |
| Sala e tela de entrada | `room` |
| Editor de cenas (janela própria) | `scene-editor` |
| Administração | `admin` |
| Configurações (com Ponteiro e marcações, o editor de imagem e Meu gamepad) | `settings` |
| Seletor de tela do app | `picker` |
| Novidades do app | `changelog` |
| Janela de início do app | `splash` |
| Tela do servidor do app | `setup` |

O `<html>` de cada tela tem o `data-wss-page` da tabela: um tema pode mexer numa tela só,
por exemplo `[data-wss-page="settings"] .sheet { ... }`. A janela de início e a tela do
servidor abrem antes da sala, então usam o tema da última vez que ela abriu.

As janelas do app que ficam por cima da sala (Configurações, seletor de tela, novidades) não
conseguem desfocar a sala que está atrás delas. Por isso, com um `--wallpaper` no tema, o
cartão delas (`.wss-window`) desenha o mesmo papel de parede, alinhado com o da sala e
desfocado com `--blur`: dê a ele um fundo translúcido (como o `--main` do Vidro) e ele vira
vidro. Sem papel de parede, nada muda.

O tema muda só o que **você** vê. As camadas da cena de uma transmissão, as cores do mouse
e as molduras de cada pessoa continuam como quem escolheu.

## Criar um tema

Comece pelo cabeçalho (o nome e o autor aparecem na lista) e mude as variáveis no `:root`.
Só com elas o app inteiro já muda; os seletores (veja abaixo) vão além.

```css
/**
 * @name Rosa neon
 * @author Seu nome
 */
:root {
  --accent-rgb: 236 72 153;
  --accent-2-rgb: 251 146 60;
  --accent-3-rgb: 244 114 182;
  --violet-rgb: 168 85 247;
  --accent: #ec4899;
  --accent-2: #fb923c;
  --accent-hover: #f472b6;
  --accent-text: #fbcfe8;
  --accent-2-text: #fed7aa;
  --grad-1: #be185d;
  --grad-2: #c2410c;
  --grad-3: #9a3412;
  --bg: #12060d;
  --main: #1a0a14;
  --panel: #2a1020;
  --panel-hover: #3a1630;
  --surface-rgb: 30 10 22;
  --radius-scale: 0.5;
}
```

Regras pra o tema ficar bom em tudo:

1. **Defina tudo no `:root`.** Várias variáveis são montadas a partir de outras ali mesmo
   (por exemplo, `--glass` usa `--surface-rgb`) e só recalculam se a mudança for no `:root`.
2. **Contraste.** `--text` sobre `--bg` e `--panel` com pelo menos 7:1; `--muted` e
   `--faint` com pelo menos 4.5:1; `--on-accent` sobre `--grad-1`, `--grad-2` e `--grad-3`
   com pelo menos 4.5:1. Os tons `*-text` aparecem sobre fundos tingidos com a própria cor.
3. **Tema claro.** Troque também `color-scheme: light`, `--ink-rgb` (os realces passam a
   ser escuros), `--surface-rgb` (os vidros ficam claros), `--sidebar`, `--tile-bg`, os textos
   e todos os tons `*-text` (escuros, pra ler sobre fundo claro). Deixe `--video-bg` escuro.
4. **Imagens** entram por `url("https://...")`, `data:` ou um caminho do servidor da sala
   (`url("/themes/vidro.jpg")`); **fontes** de fora, por `@font-face` com o `url()` do arquivo
   da fonte. O `@import` só vale na sala: nas outras telas do app ele é ignorado.
5. Só CSS: nada de HTML ou script. Até 512 KB.

### Tema claro (exemplo)

```css
/** @name Claro */
:root {
  color-scheme: light;
  --ink-rgb: 20 24 40;
  --shade-rgb: 70 80 110;
  --surface-rgb: 250 251 254;
  --bg: #eef1f7;
  --main: #f6f7fb;
  --sidebar: rgb(255 255 255 / 0.92);
  --panel: #ffffff;
  --panel-hover: #f0f2f8;
  --tile-bg: linear-gradient(180deg, #ffffff, #f2f4f9);
  --video-bg: #1a1d29;
  --text: #141828;
  --text-soft: #2a3045;
  --muted: #4c5370;
  --faint: #5b627c;
  --accent-text: #3340c0;
  --accent-2-text: #0a6a94;
  --violet-text: #5b3cc4;
  --live-text: #b4122f;
  --ok-text: #0f7a45;
  --warn-text: #8a5a00;
}
```

### Pedir um tema pra uma IA

Mande este arquivo e o `themes/example.css` junto com um pedido assim:

> Crie um tema para o Web Screen Share seguindo o THEMES.md e o example.css em anexo. Quero: *(descreva:
> cores, claro ou escuro, papel de parede, cantos mais ou menos redondos...)*. Comece pelo
> cabeçalho com `@name`, mude as variáveis no `:root`, respeite as regras de contraste e
> responda só com o conteúdo do arquivo `.css`.

Salve a resposta num arquivo `.css` e importe nas Configurações.

## Variáveis

Defina sempre no `:root`: várias variáveis são montadas a partir de outras ali mesmo
(por exemplo, `--glass` usa `--surface-rgb`), e só recalculam se a mudança for no
`:root`.

### Canais de cor (transparências)

Valores `R G B` separados por espaço. Usados como `rgb(var(--ink-rgb) / 0.08)`.

| Variável | Pra quê |
| --- | --- |
| `--ink-rgb` | Realces sobre o fundo: hover, bordas, a grade fina. Num tema claro, vira escuro. |
| `--shade-rgb` | Sombras e campos afundados (inputs). |
| `--surface-rgb` | Vidro escuro: barras por cima do vídeo, fundo dos diálogos e da lista no celular. |
| `--accent-rgb`, `--accent-2-rgb`, `--accent-3-rgb`, `--violet-rgb` | Os tons do destaque (o degradê vai do violeta ao accent-2). |
| `--live-rgb`, `--ok-rgb`, `--warn-rgb` | AO VIVO e erro, sucesso, aviso. |

### Cores e superfícies

| Variável | Pra quê |
| --- | --- |
| `--bg` | Fundo da página. |
| `--main` | Fundo das janelas: Configurações, seletor de tela, novidades, editor de cenas, editor de imagem. |
| `--app-bg` | O fundo inteiro (padrão: duas luzes em degradê sobre `--bg`). |
| `--sidebar`, `--panel`, `--panel-hover`, `--glass`, `--glass-strong` | Lista de pessoas e chat, cartões, diálogos. |
| `--tile-bg` | Fundo de cada transmissão (a barra de baixo). |
| `--video-bg` | Atrás do vídeo (as faixas quando a proporção não bate). |
| `--border`, `--border-strong` | Bordas. |
| `--text`, `--text-soft`, `--muted`, `--faint` | Texto, do mais forte pro mais apagado. Mantenha `--faint` com contraste de pelo menos 4.5:1 sobre `--bg`. |
| `--on-accent` | Texto em cima do destaque (botão Compartilhar, Entrar). |
| `--accent`, `--accent-2`, `--accent-hover` | Destaque. |
| `--accent-text`, `--accent-2-text`, `--violet-text`, `--live-text`, `--ok-text`, `--warn-text` | Texto colorido em cima das etiquetas tingidas. |
| `--live`, `--live-2`, `--live-hover`, `--ok`, `--warn` | Estados. |
| `--grad-1`, `--grad-2`, `--grad-3` | As três cores do degradê dos botões principais (texto branco em cima: mantenha contraste de 4.5:1). |
| `--grad`, `--grad-soft`, `--grad-danger` | Degradê dos botões principais, da borda dos cartões e do botão de perigo. |
| `--glow` | Sombra dos botões principais. Padrão: elevação neutra. Pro neon: `0 0 24px -6px rgb(var(--accent-3-rgb) / 0.7)`. |

### Papel de parede e fundo

| Variável | Padrão | Pra quê |
| --- | --- | --- |
| `--wallpaper` | `none` | A imagem: `url(...)` ou um `linear-gradient(...)`. |
| `--wallpaper-size` | `cover` | Como `background-size`. |
| `--wallpaper-position` | `center` | Como `background-position`. |
| `--wallpaper-opacity` | `1` | Transparência da imagem. |
| `--wallpaper-blur` | `0px` | Desfoque. |
| `--wallpaper-dim` | `0` | Escurece a imagem, de 0 a 1. |
| `--bg-pattern` | a grade fina | O desenho atrás da entrada e das transmissões (`none` tira). |
| `--bg-pattern-size` | `44px 44px` | Tamanho de cada quadradinho. |

### Forma e letra

| Variável | Padrão | Pra quê |
| --- | --- | --- |
| `--radius-scale` | `1` | Multiplica todos os cantos arredondados: `0` deixa tudo quadrado, `1.5` mais redondo. Formato de pílula continua pílula. |
| `--radius` | `14px × escala` | Cartões e transmissões. |
| `--font` | fonte do sistema | Toda a interface. Pra uma fonte de fora, declare ela com `@font-face` no tema. |
| `--mono` | monoespaçada do sistema | Estatísticas e endereços. |
| `--blur` | `blur(16px) saturate(150%)` | O desfoque dos painéis de vidro. |

Num tema claro, mude também `color-scheme: light` no `:root` (barras de rolagem,
campos e seletores nativos acompanham).

## Seletores estáveis

Pra ir além das variáveis, estes nomes de classe são a "API" do tema e não mudam sem
aviso no CHANGELOG:

| Parte | Seletor |
| --- | --- |
| Tela de entrada | `.login`, `.login-card`, `.login-logo` |
| A sala inteira | `.app` |
| Lista de pessoas e de salas | `.sidebar`, `.sidebar-head`, `.user-list`, `.user`, `.me`, `.room` |
| Barra de cima | `.topbar` |
| Área das transmissões | `.stage`, `.grid`, `.empty` (ninguém transmitindo) |
| Uma transmissão | `.tile`, `.tile-media`, `.tile-bar`, `.tile-end`, `.live-badge` |
| Arrastar uma transmissão | `.tile-grip` (o pegador na barra), `.tile.is-drag-source` (a prévia no lugar), `.tile-ghost` (a miniatura que acompanha o mouse) |
| Chat | `.chat`, `.chat-list`, `.chat-msg`, `.chat-form` |
| Diálogos (perfil, OBS, atalhos) | `.dialog`, `.dialog-card` |
| Botões e avatares | `.btn`, `.btn-primary`, `.btn-danger`, `.icon-btn`, `.avatar` |
| Painel de administração | `.admin`, `.admin-card` |
| Tocando agora | `.now-playing`, com `.np-top`, `.np-strip`, `.np-bottom`, `.np-float` ou `.np-side` |
| Editor de cenas | `.sce` (`.sce-win` na janela própria), `.sce-head`, `.sce-left`, `.sce-right`, `.sce-stagewrap`, `.sce-stage` |
| Janelas do app (Configurações, seletor de tela, novidades, início, cartão da tela do servidor) | `.wss-window` |
| Meu gamepad | `.gpad-view`, `.gamepad-empty` |
| Barra de título do app no Windows | `#wss-window-bar` (use `html #wss-window-bar` para passar na frente da regra do app) |

Não mexa em `.scn` e `.scn-*`: são as camadas da cena que quem transmite montou.

## Pelo console

Na sala (no app, Ctrl+Shift+I), `WssTheme` faz o mesmo que a tela:

```js
WssTheme.add({ name: 'Teste', css: ':root { --accent: #ec4899; }' }); // importa e aplica
WssTheme.summary();   // os temas e qual está ativo
WssTheme.use(null);   // volta ao Padrão
```

O CSS do tema ativo fica no `localStorage` (`wss-theme-css`, aplicado no `<head>` antes de a
página aparecer) e a lista em `wss-themes`.

## Wallpapers animados (só no app)

Além do papel de parede do tema, o app põe um **wallpaper animado** atrás da sala, como o
Wallpaper Engine. Em **Configurações › Aparência › Wallpaper**, **Abrir pasta** abre a pasta
`wallpapers` do app; coloque lá e escolha na lista. **Nenhum** volta ao fundo do tema.

O que entra na pasta:

- Um wallpaper **web** do Wallpaper Engine: a pasta inteira dele, com o `project.json` e o
  `index.html`. Também serve qualquer pasta com um `index.html`.
- Um wallpaper de **vídeo** do Wallpaper Engine, ou um vídeo solto (`.mp4`, `.webm`, `.m4v`,
  `.ogv`, `.mov`).
- Cenas e aplicativos do Wallpaper Engine aparecem na lista, mas não rodam: só funcionam no
  próprio Wallpaper Engine.

A prévia da lista é a do `project.json` (ou um `preview.*` na pasta); sem ela, um quadro do
vídeo.

O app já vem com o **Lyric Stage WSS**, desligado: a letra da música do bot em estilo
cinético, no espaço livre da sala, longe das transmissões, do chat e da lista de pessoas.

**Baixar wallpapers**, logo abaixo, lista os wallpapers de repositórios do GitHub. Já vem com
o [WE-Wallpapers](https://github.com/UsuarioDeJava/WE-Wallpapers). **Baixar** copia o
wallpaper para a pasta e já põe para rodar. Com versão nova no GitHub, aparece **Atualizar**;
a lixeira remove os que foram baixados por aqui. Em **Fontes**, cole o link de outro
repositório, ou de uma pasta dele: entram as pastas com `project.json` ou `index.html`.

**Personalizar** fecha as Configurações e abre o painel na sala, com as opções do wallpaper
(as do `project.json`, mudando na hora) e, em **Geral**:

- **Escurecer**: o escurecido por cima do wallpaper, para o texto da sala continuar legível
  (30% no começo). Vale no lugar do `--wallpaper-dim` do tema.
- **Limite de FPS** (web): sem limite no começo; 144, 120, 60 ou 30 para gastar menos.
- **Som do vídeo** e **Volume** (vídeo): o vídeo começa mudo.

As opções de arquivo e de pasta abrem a janela do Windows; o wallpaper só lê o que você
escolheu ali. A escolha e as opções ficam salvas neste app.

O que o wallpaper recebe, como no Wallpaper Engine:

- **Som**: o som do próprio app (pessoas na voz, bots, transmissões), em 128 valores, pelo
  `wallpaperRegisterAudioListener`. O app só captura o som enquanto um wallpaper que pediu
  o som está rodando; os outros não ligam a captura. Precisa do Windows 10 2004 ou mais novo.
- **Música**: o que o bot está tocando, com você na voz junto com ele, pelos
  `wallpaperRegisterMedia…Listener` (título, artista, disco, capa com as cores, tocando ou
  pausado e o tempo). Fora da voz, nada.
- **Mouse**: o movimento em qualquer lugar; o clique só no fundo vazio da sala.
- **Espaço da sala** (só no WSS): `window.wssRegisterLayoutListener(cb)` recebe
  `{ width, height, free, avoid }` na hora e a cada mudança, em px da janela. `free` é a área
  das transmissões, sem o topo e sem a barra de pessoas e o chat fixados; com o chat no meio
  da tela e sem transmissões, é a área inteira embaixo do topo. `avoid` lista o que cobre o
  wallpaper dentro dela, com `kind`: `stream`, `text` (o "ninguém transmitindo"), `music` (o
  tocando agora), `chat` (a coluna das mensagens do chat no meio) e `panel` (o chat ou a lista
  de pessoas abertos por cima).

O wallpaper pausa com o app minimizado ou na bandeja, com uma transmissão em tela cheia, no
modo econômico e com "reduzir movimento" no Windows.

Um wallpaper roda isolado: acessa a internet (fontes, bibliotecas, letras de músicas), mas
não alcança a sala, o app, a sua galeria nem arquivos fora da pasta dele e do que você
escolheu. Mesmo assim, use wallpapers de quem você confia.

## Ainda fora do tema

- A animação do instalador do Windows: é gravada junto com o app.
- As cores dos botões desenhados do controle (A, B, X, Y e as formas do PlayStation): são as
  do controle de verdade.
- As cores dos efeitos do mouse (setinha, rastro, ping, pincel): são escolha de cada
  pessoa no perfil e aparecem pros outros do jeito que ela escolheu.

## Segurança

Um tema é CSS: pode carregar imagens e fontes de qualquer endereço (quem hospeda fica
sabendo que você abriu a sala). Use só temas de quem você confia, como nos temas do
Discord.

# WSS Mobile

App Android que vira uma tela a mais da sua sessão no app do PC do Web Screen Share, pela
rede local. Você assiste as transmissões (com som), usa o chat, entra na voz (ouvindo e
falando pelo celular), reage e marca a tela, como se estivesse no PC.

O celular só fala com o app do PC; o PC repassa o que recebe da sala. Configurações, nome
e senha continuam só no PC.

O celular também serve de **câmera**: o PC liga a câmera da frente ou de trás e ela vai
pra sala junto com a tela. É o único app Android do Web Screen Share (o WSS Câmera ficou
dentro dele).

## Usar

1. No PC: **Configurações › Conexão › Conectar celular** (com o app na sala).
2. No celular: **Ler QR do PC**, ou digite o IP mostrado ali (o PC pergunta se aceita).
3. Permita a câmera quando o app pedir (uma vez só).
4. Câmera: no PC, **Câmera** na barra de cima, escolha **Celular · … (frente/trás)** e
   **Ligar câmera**. No celular aparece **Câmera ligada pelo PC**, com **Desligar**.

## Build

O APK sai do GitHub Actions a cada push nesta branch (artefato `mobile-apk`).
Local: `./gradlew assembleRelease` (precisa do Android SDK).

- `app/src/main/java/…/` — a parte nativa: conexão com o PC, pareamento, QR, microfone e tela cheia.
- `app/src/main/assets/web/` — a interface (WebView): transmissões, chat, pessoas, voz e marcações.
- `app/src/main/assets/web/i18n/` — os textos em cada língua (a chave é o texto em português). O app segue a língua do
  celular; `i18n.js` é o mesmo de `desktop/shared/i18n.js` no `main`.
- `PROTOCOLO.md` — o que o app do PC precisa ter.

// Tecla (ou botão do mouse) apertada agora, lida direto do Windows (GetAsyncKeyState): vale com
// qualquer programa na frente, inclusive jogo em tela cheia, sem gancho de teclado (um gancho
// faria o teclado do PC inteiro esperar pelo app). Fora do Windows: null.
let read;
function keyState() {
  if (process.platform !== 'win32') return null;
  if (read === undefined) {
    try {
      read = require('koffi').load('user32.dll').func('__stdcall', 'GetAsyncKeyState', 'short', ['int']);
    } catch (err) {
      console.error('Leitura do teclado indisponível:', err.message);
      read = null;
    }
  }
  if (!read) return null;
  // Todas as teclas da lista apertadas agora.
  return { down: (vks) => vks.length > 0 && vks.every((vk) => read(vk) < 0) };
}
module.exports = { keyState };

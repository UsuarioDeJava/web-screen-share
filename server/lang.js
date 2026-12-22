// A língua de quem pediu. Cada mensagem do socket e cada requisição rodam no contexto da
// pessoa: um __('texto') ali sai na língua dela. Para falar com OUTRA pessoa (um aviso que
// vai para quem transmite, por exemplo), use say(socket, 'texto'), na língua de quem recebe.
// O log do servidor fica em português.
'use strict';
const { AsyncLocalStorage } = require('node:async_hooks');
const i18n = require('../desktop/shared/i18n');

const store = new AsyncLocalStorage();
i18n.context(() => store.getStore());

// A sala guarda a língua num cookie (shared/i18n.js); sem ele, a do navegador.
function fromHeaders(headers = {}) {
  const cookie = /(?:^|;\s*)wss-lang=([A-Za-z-]{2,10})/.exec(headers.cookie || '');
  const own = cookie && i18n.match(cookie[1]);
  if (own) return own;
  for (const part of String(headers['accept-language'] || '').split(',').slice(0, 10)) {
    const found = i18n.match(part.split(';')[0].trim());
    if (found) return found;
  }
  return i18n.SOURCE;
}
const ofSocket = (socket) => {
  if (!socket || !socket.data) return i18n.SOURCE;
  return socket.data.lang || (socket.data.lang = i18n.match(socket.handshake?.query?.lang) || fromHeaders(socket.handshake?.headers));
};
const run = (lang, fn) => store.run(lang, fn);
const middleware = (req, _res, next) => store.run(fromHeaders(req.headers), next);
const say = (socket, key, vars) => i18n.tr(ofSocket(socket), key, vars);

module.exports = { run, ofSocket, middleware, say, fromHeaders };

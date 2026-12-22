// Um erro numa mensagem do socket (um bug ou uma mensagem estranha) fica no log e só aquela
// mensagem falha: o Socket.IO não pega o erro de quem trata o evento, e sem isso ele
// derrubaria o servidor inteiro (e o container reiniciaria, derrubando todo mundo).
// Quem esperava resposta recebe { error }.
// Cada mensagem roda na língua de quem mandou (lang.js).
const lang = require('./lang');

function guardSocket(socket, log = console.error) {
  const on = socket.on.bind(socket);
  socket.on = (event, listener) => on(event, function guarded(...args) { return lang.run(lang.ofSocket(socket), () => {
    const failed = (err) => {
      log(`ERRO na mensagem ${String(event).slice(0, 60)} (o servidor continua rodando): ${err && err.stack ? err.stack : err}`);
      const ack = args[args.length - 1];
      if (typeof ack === 'function') { try { ack({ error: __('Não foi possível concluir. Tente de novo.') }); } catch { /* já respondeu */ } }
    };
    try {
      const result = listener.apply(this, args);
      if (result && typeof result.then === 'function') result.then(undefined, failed);
      return result;
    } catch (err) {
      failed(err);
      return undefined;
    }
  }); });
  return socket;
}
module.exports = { guardSocket };

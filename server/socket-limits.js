// Limite de conexões do Socket.IO: por endereço (IPv6: o /64) e no total. Sem isso, qualquer
// um na internet abre milhares de conexões (cada uma pode mandar mensagens de vários MB antes
// de entrar na sala) e esgota a memória do servidor.
//   createConnectionLimit({ perAddress, total, keyOf }) -> { accept(socket) -> boolean, size }
const { addressKey } = require('./address-key');

function createConnectionLimit({ perAddress = 32, total = 2048, keyOf = addressKey } = {}) {
  if (!Number.isInteger(perAddress) || perAddress < 1 || !Number.isInteger(total) || total < perAddress)
    throw Error('Limite de conexões inválido.');
  const counts = new Map();
  let all = 0;
  return {
    get size() { return all; },
    // Conta a conexão (e a descarta ao cair). false: passou do limite, a conexão deve ser fechada.
    accept(socket) {
      const key = keyOf(socket.handshake && socket.handshake.address);
      const used = counts.get(key) || 0;
      if (used >= perAddress || all >= total) return false;
      counts.set(key, used + 1);
      all += 1;
      socket.once('disconnect', () => {
        all -= 1;
        const left = (counts.get(key) || 1) - 1;
        if (left > 0) counts.set(key, left); else counts.delete(key);
      });
      return true;
    },
  };
}

module.exports = { createConnectionLimit };

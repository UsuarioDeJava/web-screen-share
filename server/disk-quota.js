// Quanto uma pasta de imagens enviadas pela sala ocupa, com um teto. Sem teto, quem está na
// sala (ou qualquer um, com as contas desligadas) mandava imagens sem parar e enchia o disco.
// O total é lido da pasta no máximo uma vez por minuto e somado a cada imagem nova.
//   createDiskQuota({ dir, maxBytes }) -> { fits(bytes) -> boolean, added(bytes), changed() }
const fs = require('node:fs');
const path = require('node:path');

function createDiskQuota({ dir, maxBytes, maxAgeMs = 60000, now = Date.now }) {
  let used = null;
  let readAt = 0;
  function measure() {
    let total = 0;
    try {
      for (const name of fs.readdirSync(dir)) {
        try { total += fs.statSync(path.join(dir, name)).size; } catch { /* saiu agora */ }
      }
    } catch { /* pasta ainda não existe */ }
    used = total;
    readAt = now();
  }
  return {
    fits(bytes) {
      if (used === null || now() - readAt > maxAgeMs) measure();
      return used + bytes <= maxBytes;
    },
    added(bytes) { if (used !== null) used += bytes; },
    changed() { used = null; },
  };
}

// O teto em MB de uma variável de ambiente (inteiro de 16 a 1048576), ou o padrão.
function quotaFromEnv(name, fallbackMb, env = process.env) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallbackMb * 1024 * 1024;
  if (!/^[1-9][0-9]*$/.test(raw) || Number(raw) < 16 || Number(raw) > 1048576) throw Error(`${name} deve ser um inteiro entre 16 e 1048576 (MB).`);
  return Number(raw) * 1024 * 1024;
}

module.exports = { createDiskQuota, quotaFromEnv };

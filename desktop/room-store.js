// O que a sala guarda no navegador (localStorage) e é seu, não do servidor: plano de fundo,
// atalhos, temas, layout, voz, câmera, sons, cor e estilo do perfil... A página guarda isso
// pela origem do endereço: trocou o link do servidor (outro domínio, IP, porta), perdia tudo.
// No app, uma cópia fica aqui (room-store.json, na pasta do app) e volta para a página a
// cada abertura, antes dos scripts dela (preload.js).
//
// Ficam de fora as chaves do servidor em que está: a sessão da conta (não vai para outro
// servidor), a sala, o id desta conexão, entrar sozinho com o nick e a chamada em que estava.
//
//   createRoomStore({ file, fs }) -> { all(), apply({ set, remove }), flush() }
require('./shared/i18n'); // __ e __n (textos traduzidos)
const MAX_VALUE = 1024 * 1024;
const MAX_TOTAL = 8 * 1024 * 1024;
const KEY = /^wss-[a-z0-9-]{1,60}$/;
const SKIP = new Set(['wss-session', 'wss-room', 'wss-client-id', 'wss-auto-join', 'wss-voice-in', 'wss-admin-out', 'wss-obs-publication']);
const keep = (key) => typeof key === 'string' && KEY.test(key) && !SKIP.has(key);

function createRoomStore({ file, fs = require('fs'), log = () => {} }) {
  let data = {};
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (keep(k) && typeof v === 'string') data[k] = v;
  } catch (err) {
    if (err.code !== 'ENOENT') log(__('Não foi possível ler as preferências da sala ({message}).', { message: err.message }));
  }
  let timer = null;
  const total = () => Object.entries(data).reduce((n, [k, v]) => n + k.length + v.length, 0);
  function flush() {
    clearTimeout(timer);
    timer = null;
    try {
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, file);
    } catch (err) {
      log(__('Não foi possível salvar as preferências da sala ({message}).', { message: err.message }));
    }
  }
  return {
    keep,
    all: () => ({ ...data }),
    // As mudanças da página: chaves novas ou trocadas e as apagadas. Valor grande demais (ou
    // passando do total) fica só na página.
    apply(changes) {
      if (!changes || typeof changes !== 'object') return false;
      let changed = false;
      const set = changes.set && typeof changes.set === 'object' ? changes.set : {};
      const remove = Array.isArray(changes.remove) ? changes.remove : [];
      for (const key of remove) {
        if (keep(key) && key in data) { delete data[key]; changed = true; }
      }
      for (const [key, value] of Object.entries(set)) {
        if (!keep(key) || typeof value !== 'string' || value.length > MAX_VALUE || data[key] === value) continue;
        const before = data[key];
        data[key] = value;
        if (total() > MAX_TOTAL) { if (before === undefined) delete data[key]; else data[key] = before; continue; }
        changed = true;
      }
      if (changed && !timer) timer = setTimeout(flush, 500);
      return changed;
    },
    flush: () => { if (timer) flush(); },
  };
}

module.exports = { createRoomStore, keep };

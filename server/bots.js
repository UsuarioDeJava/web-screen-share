// Bots da sala: criados na administração (nome + token). Com o token, um programa (o bot de
// música, por exemplo) entra na sala, fala no chat, entra na voz com áudio, transmite e
// mostra a música que está tocando. Fica num arquivo (bots.json, na pasta de dados), com
// só o hash do token: o token mesmo aparece uma vez, na hora de criar (ou gerar outro).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_NAME = 24;
const MAX_BOTS = 20;
const TOKEN_PREFIX = 'wssbot_';

const cleanName = (raw) => (typeof raw === 'string'
  ? raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) : '');
const nameKey = (name) => cleanName(name).normalize('NFKC').toLocaleLowerCase('pt-BR');
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
const newToken = () => TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url');

function createBots({ file, log = console.log, now = Date.now } = {}) {
  let bots = []; // { id (32 hex), name, tokenHash, createdAt, seenAt }
  let saveTimer = null;

  try {
    const data = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    if (data && Array.isArray(data.bots)) {
      bots = data.bots.filter((b) => b && /^[0-9a-f]{32}$/.test(b.id) && cleanName(b.name) && /^[0-9a-f]{64}$/.test(b.tokenHash));
    }
  } catch (err) {
    if (err.code !== 'ENOENT') log(`AVISO: não deu pra ler os bots (${err.message}).`);
  }

  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!file) return true;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ bots }, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, file);
      return true;
    } catch (err) {
      log(`AVISO: não deu pra salvar os bots (${err.message}).`);
      return false;
    }
  }
  const saveSoon = () => { if (!saveTimer) { saveTimer = setTimeout(saveNow, 2000); saveTimer.unref?.(); } };

  const byId = (id) => bots.find((b) => b.id === id) || null;
  const publicBot = (b) => ({ id: b.id, name: b.name, createdAt: b.createdAt, seenAt: b.seenAt || null });
  function nameProblem(name, except = null) {
    const clean = cleanName(name);
    if (!clean) return 'Dê um nome pro bot.';
    if (bots.some((b) => b.id !== except && nameKey(b.name) === nameKey(clean))) return 'Já existe um bot com esse nome.';
    return null;
  }

  return {
    list: () => bots.map(publicBot),
    get: (id) => { const b = byId(id); return b ? publicBot(b) : null; },
    create(name) {
      if (bots.length >= MAX_BOTS) return { error: `No máximo ${MAX_BOTS} bots.` };
      const problem = nameProblem(name);
      if (problem) return { error: problem };
      const token = newToken();
      const bot = { id: crypto.randomBytes(16).toString('hex'), name: cleanName(name), tokenHash: sha256(token), createdAt: now(), seenAt: null };
      bots.push(bot);
      if (!saveNow()) { bots.pop(); return { error: 'Não deu pra salvar.' }; }
      return { bot: publicBot(bot), token };
    },
    rename(id, name) {
      const bot = byId(id);
      if (!bot) return { error: 'Bot não encontrado.' };
      const problem = nameProblem(name, id);
      if (problem) return { error: problem };
      bot.name = cleanName(name);
      saveNow();
      return { bot: publicBot(bot) };
    },
    // Token novo: o antigo para de valer na hora.
    rotate(id) {
      const bot = byId(id);
      if (!bot) return { error: 'Bot não encontrado.' };
      const token = newToken();
      bot.tokenHash = sha256(token);
      saveNow();
      return { bot: publicBot(bot), token };
    },
    remove(id) {
      const before = bots.length;
      bots = bots.filter((b) => b.id !== id);
      if (bots.length === before) return false;
      saveNow();
      return true;
    },
    // O bot com esse token (ou null). Compara o hash, em tempo constante.
    verify(token) {
      if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX) || token.length > 100) return null;
      const hash = Buffer.from(sha256(token), 'hex');
      const bot = bots.find((b) => {
        const stored = Buffer.from(b.tokenHash, 'hex');
        return stored.length === hash.length && crypto.timingSafeEqual(stored, hash);
      });
      return bot ? publicBot(bot) : null;
    },
    seen(id) {
      const bot = byId(id);
      if (!bot) return;
      bot.seenAt = now();
      saveSoon();
    },
    flush: saveNow,
  };
}

module.exports = { createBots, cleanName: cleanName, TOKEN_PREFIX };

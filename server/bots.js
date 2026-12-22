// Bots da sala: criados na administração (nome + token). Com o token, um programa (o bot de
// música, por exemplo) entra na sala, fala no chat, entra na voz com áudio, transmite e
// mostra a música que está tocando. Fica num arquivo (bots.json, na pasta de dados), com
// só o hash do token: o token mesmo aparece uma vez, na hora de criar (ou gerar outro).
// O perfil (cor e foto) também vem da administração; a foto fica em bot-avatars/<id>.
require('./lang'); // __ na língua de quem pediu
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
const cleanColor = (raw) => (typeof raw === 'string' && /^#[0-9a-f]{6}$/i.test(raw) ? raw.toLowerCase() : null);
// A sala fixa onde o bot entra (sem: a primeira). Quem confere se ela existe é a administração.
const cleanRoom = (raw) => (typeof raw === 'string' && /^(sala|f_[a-f0-9]{12})$/.test(raw) ? raw : null);
const AVATAR_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

function createBots({ file, log = console.log, now = Date.now } = {}) {
  let bots = []; // { id (32 hex), name, tokenHash, createdAt, seenAt, color?, avatar?: { hash, type } }
  let saveTimer = null;
  const avatarDir = file ? path.join(path.dirname(file), 'bot-avatars') : null;
  const avatarFile = (id) => path.join(avatarDir, id);
  const memoryAvatars = new Map(); // sem arquivo (testes): id -> buf

  try {
    const data = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    if (data && Array.isArray(data.bots)) {
      bots = data.bots.filter((b) => b && /^[0-9a-f]{32}$/.test(b.id) && cleanName(b.name) && /^[0-9a-f]{64}$/.test(b.tokenHash));
      for (const b of bots) {
        if (!cleanColor(b.color)) delete b.color;
        if (!cleanRoom(b.room)) delete b.room;
        if (!b.avatar || !/^[0-9a-f]{32}$/.test(b.avatar.hash) || !AVATAR_TYPES.includes(b.avatar.type)) delete b.avatar;
      }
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
  const publicBot = (b) => ({ id: b.id, name: b.name, createdAt: b.createdAt, seenAt: b.seenAt || null,
    color: b.color || null, avatar: b.avatar ? b.avatar.hash : null, room: b.room || null });
  function nameProblem(name, except = null) {
    const clean = cleanName(name);
    if (!clean) return __('Dê um nome para o bot.');
    if (bots.some((b) => b.id !== except && nameKey(b.name) === nameKey(clean))) return __('Já existe um bot com esse nome.');
    return null;
  }

  return {
    list: () => bots.map(publicBot),
    get: (id) => { const b = byId(id); return b ? publicBot(b) : null; },
    create(name) {
      if (bots.length >= MAX_BOTS) return { error: __('No máximo {MAX_BOTS} bots.', { MAX_BOTS }) };
      const problem = nameProblem(name);
      if (problem) return { error: problem };
      const token = newToken();
      const bot = { id: crypto.randomBytes(16).toString('hex'), name: cleanName(name), tokenHash: sha256(token), createdAt: now(), seenAt: null };
      bots.push(bot);
      if (!saveNow()) { bots.pop(); return { error: __('Não foi possível salvar.') }; }
      return { bot: publicBot(bot), token };
    },
    rename(id, name) {
      const bot = byId(id);
      if (!bot) return { error: __('Bot não encontrado.') };
      const problem = nameProblem(name, id);
      if (problem) return { error: problem };
      bot.name = cleanName(name);
      saveNow();
      return { bot: publicBot(bot) };
    },
    // Token novo: o antigo para de valer na hora.
    rotate(id) {
      const bot = byId(id);
      if (!bot) return { error: __('Bot não encontrado.') };
      const token = newToken();
      bot.tokenHash = sha256(token);
      saveNow();
      return { bot: publicBot(bot), token };
    },
    // A cor do nome (#rrggbb, ou null pra cor automática).
    setColor(id, color) {
      const bot = byId(id);
      if (!bot) return { error: __('Bot não encontrado.') };
      if (color != null && !cleanColor(color)) return { error: __('Cor inválida.') };
      if (color == null) delete bot.color;
      else bot.color = cleanColor(color);
      saveNow();
      return { bot: publicBot(bot) };
    },
    setRoom(id, room) {
      const bot = byId(id);
      if (!bot) return { error: __('Bot não encontrado.') };
      if (room != null && !cleanRoom(room)) return { error: __('Sala inválida.') };
      if (room == null) delete bot.room;
      else bot.room = room;
      saveNow();
      return { bot: publicBot(bot) };
    },
    // A foto (os bytes e o tipo já conferido, ou null pra tirar).
    setAvatar(id, buf, type) {
      const bot = byId(id);
      if (!bot) return { error: __('Bot não encontrado.') };
      if (buf == null) {
        delete bot.avatar;
        memoryAvatars.delete(id);
        if (avatarDir) fs.rmSync(avatarFile(id), { force: true });
        saveNow();
        return { bot: publicBot(bot) };
      }
      if (!Buffer.isBuffer(buf) || !buf.length || !AVATAR_TYPES.includes(type)) return { error: __('Use uma foto PNG, JPG, WebP ou GIF.') };
      if (buf.length > AVATAR_MAX_BYTES) return { error: __('A foto passa de 5 MB.') };
      try {
        if (avatarDir) {
          fs.mkdirSync(avatarDir, { recursive: true });
          fs.writeFileSync(`${avatarFile(id)}.tmp`, buf, { mode: 0o600 });
          fs.renameSync(`${avatarFile(id)}.tmp`, avatarFile(id));
        } else memoryAvatars.set(id, buf);
      } catch (err) {
        log(`AVISO: não deu pra salvar a foto do bot (${err.message}).`);
        return { error: __('Não foi possível salvar a foto.') };
      }
      bot.avatar = { hash: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32), type };
      saveNow();
      return { bot: publicBot(bot) };
    },
    // A foto salva: { buf, type, hash } ou null.
    avatar(id) {
      const bot = byId(id);
      if (!bot || !bot.avatar) return null;
      try {
        const buf = avatarDir ? fs.readFileSync(avatarFile(id)) : memoryAvatars.get(id);
        return buf ? { buf, type: bot.avatar.type, hash: bot.avatar.hash } : null;
      } catch (err) {
        if (err.code !== 'ENOENT') log(`AVISO: não deu pra ler a foto do bot (${err.message}).`);
        return null;
      }
    },
    remove(id) {
      const before = bots.length;
      bots = bots.filter((b) => b.id !== id);
      if (bots.length === before) return false;
      memoryAvatars.delete(id);
      if (avatarDir) try { fs.rmSync(avatarFile(id), { force: true }); } catch {}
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

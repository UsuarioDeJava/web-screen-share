// As salas do servidor. As fixas são criadas pela administração e ficam num arquivo
// (rooms.json, na pasta de dados). As temporárias, qualquer pessoa cria. Ficam só na
// memória e somem quando a última pessoa sai. Cada sala tem a própria lista de pessoas,
// as próprias transmissões, a voz e o chat. Quem está em cada uma, quem chama sabe
// (members). Uma fixa pode ser um canal de texto (kind: 'text'): só o chat, sem ninguém
// dentro; todo mundo lê e escreve nele de onde estiver.
require('./lang'); // __ na língua de quem pediu
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_ID = 'sala'; // a primeira sala (a de antes das salas: o chat antigo vem pra ela)
const NAME_MAX = 32;
const cleanRoomName = (raw) => (typeof raw === 'string'
  ? raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '');
const validId = (id) => typeof id === 'string' && /^(sala|f_[a-f0-9]{12}|t_[a-f0-9]{16})$/.test(id);

function createRooms({ file = null, members = () => 0, onChange = () => {}, log = console.log,
  schedule = setTimeout, cancel = clearTimeout, graceMs = 20000, maxTemp = 30, maxFixed = 50 } = {}) {
  let fixed = [];
  const temp = new Map(); // id -> { id, name, temp, by, createdAt, timer }
  try {
    const saved = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
    if (saved && Array.isArray(saved.rooms)) {
      for (const r of saved.rooms) {
        const name = cleanRoomName(r && r.name);
        if (r && validId(r.id) && !r.id.startsWith('t_') && name && !fixed.some((f) => f.id === r.id)) fixed.push(r.kind === 'text' ? { id: r.id, name, kind: 'text' } : { id: r.id, name });
      }
    }
  } catch (err) {
    if (err.code !== 'ENOENT') log(`AVISO: não deu pra ler as salas (${err.message}).`);
  }
  // Precisa de uma sala de voz: é onde todo mundo entra.
  if (!fixed.some((r) => r.kind !== 'text')) fixed.unshift(fixed.some((r) => r.id === DEFAULT_ID) ? { id: `f_${crypto.randomBytes(6).toString('hex')}`, name: __k('Geral') } : { id: DEFAULT_ID, name: __k('Geral') });

  function save(next) {
    if (!file) return true;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ rooms: next }, null, 1));
      fs.renameSync(`${file}.tmp`, file);
      return true;
    } catch (err) {
      log(`AVISO: não deu pra salvar as salas (${err.message}).`);
      return false;
    }
  }
  function commit(next, info) {
    if (!save(next)) return { error: __('Não foi possível salvar as salas no servidor.') };
    fixed = next;
    onChange(info);
    return { ok: true };
  }
  const get = (id) => fixed.find((r) => r.id === id) || temp.get(id) || null;
  const pub = (r) => (r.temp ? { id: r.id, name: r.name, temp: true } : r.kind === 'text' ? { id: r.id, name: r.name, kind: 'text' } : { id: r.id, name: r.name });
  const isText = (id) => fixed.some((r) => r.id === id && r.kind === 'text');

  function dropTemp(id) {
    const room = temp.get(id);
    if (!room) return false;
    cancel(room.timer);
    temp.delete(id);
    onChange({ removed: id });
    return true;
  }

  return {
    DEFAULT_ID,
    get: (id) => { const r = get(id); return r ? pub(r) : null; },
    has: (id) => Boolean(get(id)),
    isText,
    // Dá para estar nela (as de voz): os canais de texto só têm o chat.
    canEnter: (id) => Boolean(get(id)) && !isText(id),
    defaultId: () => fixed.find((r) => r.kind !== 'text').id,
    list: () => [...fixed, ...[...temp.values()].sort((a, b) => a.createdAt - b.createdAt)].map(pub),
    fixed: () => fixed.map(pub),
    tempCount: () => temp.size,

    // Administração.
    create(rawName, kind = 'voice') {
      const name = cleanRoomName(rawName);
      if (!name) return { error: kind === 'text' ? __('Dê um nome para o canal.') : __('Dê um nome para a sala.') };
      if (fixed.length >= maxFixed) return { error: __('No máximo {maxFixed} salas fixas.', { maxFixed }) };
      const room = { id: `f_${crypto.randomBytes(6).toString('hex')}`, name };
      if (kind === 'text') room.kind = 'text';
      const done = commit([...fixed, room]);
      return done.error ? done : { ok: true, room: pub(room) };
    },
    rename(id, rawName) {
      const name = cleanRoomName(rawName);
      if (!name) return { error: __('Dê um nome para a sala.') };
      const t = temp.get(id);
      if (t) { t.name = name; onChange(); return { ok: true }; }
      if (!fixed.some((r) => r.id === id)) return { error: __('Essa sala não existe mais.') };
      return commit(fixed.map((r) => (r.id === id ? { ...r, name } : r)));
    },
    // dir: -1 (sobe) ou 1 (desce). A primeira de voz é a sala de entrada.
    move(id, dir) {
      const i = fixed.findIndex((r) => r.id === id), j = i + (dir < 0 ? -1 : 1);
      if (i < 0 || j < 0 || j >= fixed.length) return { error: __('Não é possível mover esta sala.') };
      const next = fixed.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return commit(next);
    },
    // Quem estava nela vai pra sala de entrada (quem chama faz a mudança).
    remove(id) {
      if (temp.has(id)) { dropTemp(id); return { ok: true }; }
      if (!fixed.some((r) => r.id === id)) return { error: __('Essa sala não existe mais.') };
      if (fixed.length === 1) return { error: __('Precisa ter pelo menos uma sala fixa.') };
      if (!isText(id) && fixed.filter((r) => r.kind !== 'text').length === 1) return { error: __('Precisa ter pelo menos uma sala de voz.') };
      return commit(fixed.filter((r) => r.id !== id), { removed: id });
    },

    // Qualquer pessoa: uma sala temporária, que some quando fica vazia. owner: a conta ou o
    // endereço de quem cria; cada um segura no máximo perOwner (sem isso, uma pessoa com várias
    // conexões ocupava todas as vagas).
    createTemp(rawName, by, owner = null, perOwner = 2) {
      const name = cleanRoomName(rawName);
      if (!name) return { error: __('Dê um nome para a sala.') };
      if (temp.size >= maxTemp) return { error: __('Já tem salas temporárias demais. Tente de novo daqui a pouco.') };
      if (owner && [...temp.values()].filter((r) => r.owner === owner).length >= perOwner) return { error: __('Limite de salas temporárias atingido. Tente de novo mais tarde.') };
      const room = { id: `t_${crypto.randomBytes(8).toString('hex')}`, name, temp: true, by: by || null, owner: owner || null, createdAt: Date.now(), timer: null };
      temp.set(room.id, room);
      onChange();
      return { ok: true, room: pub(room) };
    },
    // Alguém saiu: a temporária vazia some. grace: caiu a conexão (pode voltar em seguida).
    vacated(id, { grace = false } = {}) {
      const room = temp.get(id);
      if (!room || members(id) > 0) return;
      cancel(room.timer);
      room.timer = null;
      if (!grace) { dropTemp(id); return; }
      room.timer = schedule(() => { room.timer = null; if (temp.get(id) === room && members(id) === 0) dropTemp(id); }, graceMs);
      room.timer?.unref?.();
    },
    // Alguém entrou: a temporária que ia sumir fica.
    occupied(id) {
      const room = temp.get(id);
      if (room && room.timer) { cancel(room.timer); room.timer = null; }
    },
    close() { for (const r of temp.values()) cancel(r.timer); },
  };
}

module.exports = { createRooms, cleanRoomName, DEFAULT_ID };

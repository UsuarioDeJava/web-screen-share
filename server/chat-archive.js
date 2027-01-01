// O histórico antigo dos canais de texto e das conversas diretas (direct.js): tudo o que sai das últimas mensagens (que ficam na
// memória e no chat.json) vem para cá e fica para sempre, até a administração apagar.
// Uma pasta por canal, com blocos de até `chunkSize` mensagens em ordem (um arquivo JSON por
// bloco, com o nome pelo id da primeira). O bloco aberto (o último) fica na memória e vai
// para o disco logo depois de mudar; os outros são lidos quando alguém pede ("carregar
// mais") e guardados em poucos na memória. Editar ou reagir numa mensagem antiga reescreve
// só o bloco dela; apagar uma também tira o trecho dela das respostas. CHAT_ARCHIVE_DIR põe a pasta em outro disco.
const fs = require('fs');
const path = require('path');

const ROOM_ID = /^(sala|f_[a-f0-9]{12}|d_[a-f0-9]{24})$/;
const FILE = /^(\d{15})\.json$/;
const fileFor = (first) => `${String(first).padStart(15, '0')}.json`;
// As imagens e os arquivos que uma mensagem usa.
const imagesOf = (m) => [m.image?.url, ...(Array.isArray(m.images) ? m.images.map((i) => i?.url) : []), m.share?.thumb?.url,
  ...(Array.isArray(m.files) ? m.files.map((f) => f?.url) : [])].filter((u) => typeof u === 'string');

function createChatArchive({ dir, chunkSize = 500, cacheChunks = 6, writeDelayMs = 400, log = console.log } = {}) {
  const rooms = new Map(); // canal -> estado
  const cache = new Map(); // caminho do bloco fechado -> mensagens (LRU)

  function state(room) {
    let s = rooms.get(room);
    if (!s) rooms.set(room, s = { chunks: [], open: null, images: new Map(), queue: Promise.resolve(), timer: null, dirty: false });
    return s;
  }
  const roomDir = (room) => path.join(dir, room);
  const dropImages = (s, m) => { for (const url of imagesOf(m)) { const n = (s.images.get(url) || 0) - 1; if (n > 0) s.images.set(url, n); else s.images.delete(url); } };
  const addImages = (s, m) => { for (const url of imagesOf(m)) s.images.set(url, (s.images.get(url) || 0) + 1); };

  // Na partida: lê os blocos de cada canal (os ids, quantas e as imagens que eles usam).
  function scan() {
    let names = [];
    try { names = fs.readdirSync(dir); } catch (err) { if (err.code !== 'ENOENT') log(`AVISO: não foi possível ler o histórico dos canais (${err.message}).`); return; }
    for (const room of names) {
      if (!ROOM_ID.test(room)) continue;
      let files = [];
      try { files = fs.readdirSync(roomDir(room)).filter((f) => FILE.test(f)).sort(); } catch { continue; }
      const s = state(room);
      for (const [i, file] of files.entries()) {
        let messages;
        try { messages = JSON.parse(fs.readFileSync(path.join(roomDir(room), file), 'utf8')).messages; } catch (err) {
          log(`AVISO: bloco do histórico ilegível em ${room}/${file} (${err.message}).`);
          continue;
        }
        if (!Array.isArray(messages) || !messages.length) continue;
        for (const m of messages) addImages(s, m);
        const chunk = { first: messages[0].id, last: messages[messages.length - 1].id, count: messages.length, file };
        if (i === files.length - 1 && messages.length < chunkSize) s.open = { ...chunk, messages };
        else s.chunks.push(chunk);
      }
    }
  }
  scan();

  const remember = (file, messages) => {
    cache.delete(file);
    cache.set(file, messages);
    while (cache.size > cacheChunks) cache.delete(cache.keys().next().value);
  };
  async function load(room, chunk) {
    const file = path.join(roomDir(room), chunk.file);
    const hit = cache.get(file);
    if (hit) { remember(file, hit); return hit; }
    const messages = JSON.parse(await fs.promises.readFile(file, 'utf8')).messages;
    remember(file, messages);
    return messages;
  }
  async function write(room, file, messages) {
    await fs.promises.mkdir(roomDir(room), { recursive: true });
    const target = path.join(roomDir(room), file);
    await fs.promises.writeFile(`${target}.tmp`, JSON.stringify({ v: 1, messages }));
    await fs.promises.rename(`${target}.tmp`, target);
  }
  // As operações de um canal, uma por vez (a escrita de um bloco não cruza com a leitura).
  function serial(room, op) {
    const s = state(room);
    const run = s.queue.then(op, op);
    s.queue = run.catch((err) => log(`AVISO: não foi possível salvar o histórico do canal (${err.message}).`));
    return run;
  }
  function writeOpen(room) {
    const s = state(room);
    clearTimeout(s.timer);
    s.timer = null;
    if (!s.dirty || !s.open) return s.queue;
    s.dirty = false;
    const { file, messages } = s.open;
    const copy = messages.slice();
    return serial(room, () => write(room, file, copy));
  }
  function touchOpen(room) {
    const s = state(room);
    s.dirty = true;
    if (!s.timer) { s.timer = setTimeout(() => writeOpen(room), writeDelayMs); s.timer.unref?.(); }
  }

  // O bloco onde estaria a mensagem: o último com first <= id.
  function chunkFor(s, id) {
    if (s.open && id >= s.open.first) return s.open;
    let lo = 0, hi = s.chunks.length - 1, found = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (s.chunks[mid].first <= id) { found = s.chunks[mid]; lo = mid + 1; } else hi = mid - 1;
    }
    return found;
  }

  const blocksOf = (s) => [...s.chunks, ...(s.open ? [s.open] : [])];
  // Guarda um bloco depois de mudar; vazio, ele sai (do disco também).
  async function store(room, s, chunk, list) {
    if (list.length) {
      Object.assign(chunk, { first: list[0].id, last: list[list.length - 1].id, count: list.length });
      if (chunk === s.open) { chunk.messages = list; touchOpen(room); return; }
      remember(path.join(roomDir(room), chunk.file), list);
      await write(room, chunk.file, list);
      return;
    }
    if (chunk === s.open) { s.open = null; s.dirty = false; clearTimeout(s.timer); s.timer = null; } else s.chunks = s.chunks.filter((c) => c !== chunk);
    cache.delete(path.join(roomDir(room), chunk.file));
    await fs.promises.rm(path.join(roomDir(room), chunk.file), { force: true });
  }

  const count = (room) => { const s = rooms.get(room); return s ? s.chunks.reduce((n, c) => n + c.count, 0) + (s.open ? s.open.messages.length : 0) : 0; };
  const lastId = (room) => { const s = rooms.get(room); return s ? (s.open ? s.open.last : s.chunks.length ? s.chunks[s.chunks.length - 1].last : 0) : 0; };

  return {
    dir,
    count,
    lastId,
    // As imagens que o histórico ainda usa (não podem sair da pasta das imagens do chat).
    images: () => [...rooms.values()].flatMap((s) => [...s.images.keys()]),

    // Mensagens que saíram das últimas (em ordem, as mais antigas primeiro), com o autor.
    append(room, messages) {
      if (!ROOM_ID.test(room) || !messages.length) return;
      const s = state(room);
      for (const m of messages) {
        if (m.id <= lastId(room)) continue; // já está aqui (ex.: o chat.json ficou para trás)
        if (!s.open) s.open = { first: m.id, last: m.id, count: 0, file: fileFor(m.id), messages: [] };
        s.open.messages.push(m);
        s.open.last = m.id;
        s.open.count = s.open.messages.length;
        addImages(s, m);
        if (s.open.messages.length >= chunkSize) {
          const full = s.open;
          s.open = null;
          s.dirty = false;
          clearTimeout(s.timer);
          s.timer = null;
          s.chunks.push({ first: full.first, last: full.last, count: full.count, file: full.file });
          remember(path.join(roomDir(room), full.file), full.messages);
          serial(room, () => write(room, full.file, full.messages));
        } else touchOpen(room);
      }
    },

    // Até `limit` mensagens antes de `before` (as mais antigas primeiro) e se há mais.
    page(room, before = Infinity, limit = 50) {
      return serial(room, async () => {
        const s = rooms.get(room);
        if (!s) return { messages: [], more: false };
        const blocks = [...s.chunks, ...(s.open ? [s.open] : [])];
        const out = [];
        for (let i = blocks.length - 1; i >= 0 && out.length < limit; i -= 1) {
          if (blocks[i].first >= before) continue;
          const list = blocks[i].messages || await load(room, blocks[i]);
          const want = limit - out.length;
          out.unshift(...list.filter((m) => m.id < before).slice(-want));
        }
        const oldest = out.length ? out[0].id : before;
        return { messages: out, more: blocks.length > 0 && blocks[0].first < oldest };
      });
    },

    // Uma mensagem antiga pelo id (null se não estiver aqui).
    get(room, id) {
      return serial(room, async () => {
        const s = rooms.get(room);
        const chunk = s && Number.isFinite(id) ? chunkFor(s, id) : null;
        if (!chunk || id > chunk.last) return null;
        const list = chunk.messages || await load(room, chunk);
        return list.find((m) => m.id === id) || null;
      });
    },

    // Muda uma mensagem antiga (editar, reagir): mutate(m) devolve true se mudou. requote(resposta, m)
    // refaz o trecho dela nas respostas que também estão aqui.
    update(room, id, mutate, requote = null) {
      return serial(room, async () => {
        const s = rooms.get(room);
        const chunk = s && Number.isFinite(id) ? chunkFor(s, id) : null;
        if (!chunk || id > chunk.last) return null;
        const list = chunk.messages || await load(room, chunk);
        const m = list.find((x) => x.id === id);
        if (!m) return null;
        if (!mutate(m)) return m;
        if (chunk === s.open) touchOpen(room);
        else if (!requote) await write(room, chunk.file, list);
        if (!requote) return m;
        for (const block of blocksOf(s)) {
          if (block.last < id) continue;
          const later = block === chunk ? list : block.messages || await load(room, block);
          const replies = later.filter((x) => x.replyTo && x.replyTo.id === id);
          for (const x of replies) requote(x.replyTo, m);
          if (replies.length || block === chunk) await store(room, s, block, later);
        }
        return m;
      });
    },

    // Até `limit` mensagens depois de `after` (em ordem) e se há mais aqui.
    after(room, after, limit = 50) {
      return serial(room, async () => {
        const s = rooms.get(room);
        const out = [];
        for (const chunk of s ? blocksOf(s) : []) {
          if (chunk.last <= after) continue;
          if (out.length >= limit) return { messages: out, more: true };
          const newer = (chunk.messages || await load(room, chunk)).filter((m) => m.id > after);
          const fits = newer.slice(0, limit - out.length);
          out.push(...fits);
          if (fits.length < newer.length) return { messages: out, more: true };
        }
        return { messages: out, more: false };
      });
    },

    // Procura da mais nova para a mais antiga: as que passam em test(m), antes de `before`.
    search(room, test, { before = Infinity, limit = 50 } = {}) {
      return serial(room, async () => {
        const s = rooms.get(room);
        const out = [];
        const blocks = s ? blocksOf(s) : [];
        for (let i = blocks.length - 1; i >= 0; i -= 1) {
          if (blocks[i].first >= before) continue;
          const list = blocks[i].messages || await load(room, blocks[i]);
          for (let k = list.length - 1; k >= 0; k -= 1) {
            if (list[k].id >= before || !test(list[k])) continue;
            if (out.length >= limit) return { messages: out, more: true };
            out.push(list[k]);
          }
        }
        return { messages: out, more: false };
      });
    },

    // Apaga uma mensagem antiga e, nas respostas a ela que também estão aqui, o trecho
    // (scrub(resposta) limpa). Devolve a mensagem, ou null.
    remove(room, id, scrub = () => {}) {
      return serial(room, async () => {
        const s = rooms.get(room);
        const chunk = s && Number.isFinite(id) ? chunkFor(s, id) : null;
        if (!chunk || id > chunk.last) return null;
        const gone = (chunk.messages || await load(room, chunk)).find((m) => m.id === id);
        if (!gone) return null;
        for (const block of blocksOf(s)) {
          if (block.last < id) continue;
          const list = block.messages || await load(room, block);
          const replies = list.filter((m) => m.replyTo && m.replyTo.id === id);
          for (const m of replies) scrub(m.replyTo);
          if (block === chunk) await store(room, s, block, list.filter((m) => m.id !== id));
          else if (replies.length) await store(room, s, block, list);
        }
        dropImages(s, gone);
        return gone;
      });
    },

    // A administração apagou o histórico (ou o canal).
    // O estado fica (vazio) para o que vier depois esperar a pasta sumir.
    clear(room) {
      if (!ROOM_ID.test(room)) return Promise.resolve();
      const s = state(room);
      clearTimeout(s.timer);
      Object.assign(s, { chunks: [], open: null, timer: null, dirty: false });
      s.images.clear();
      for (const key of [...cache.keys()]) if (key.startsWith(roomDir(room) + path.sep)) cache.delete(key);
      return serial(room, () => fs.promises.rm(roomDir(room), { recursive: true, force: true }));
    },

    // Grava o que falta (ao parar o servidor).
    async flush() {
      await Promise.all([...rooms.keys()].map((room) => writeOpen(room)));
      await Promise.all([...rooms.values()].map((s) => s.queue));
    },
  };
}

module.exports = { createChatArchive };

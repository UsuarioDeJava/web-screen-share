// Buscar no chat: a lupa do topo troca as mensagens pelo campo e os resultados, do mais novo
// para o mais antigo, da conversa que está aberta. O servidor procura também no histórico em
// arquivo. Clicar num resultado volta para o chat naquela mensagem.
//   WssChatSearch.create({ button, panel, room: () => id, ask(texto, antesDe) -> Promise<{ results, more }>,
//     open(mensagem), summary(mensagem) -> texto, face(nome) -> elemento, paintName(nó, mensagem), time(ms) -> texto, onToggle(aberta) })
//   -> { open(), close(), get isOpen, reset() }
(() => {
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
  const fold = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  // O trecho em volta da primeira palavra achada, com as palavras marcadas (o acento não conta).
  function excerpt(text, words) {
    const plain = text.replace(/\s+/g, ' ').trim();
    const chars = [...plain];
    // Cada letra vira a versão sem acento: a posição continua a mesma.
    const folded = chars.map((c) => fold(c)[0] || ' ').join('');
    const hits = [];
    for (const w of words) for (let at = folded.indexOf(w); at >= 0; at = folded.indexOf(w, at + w.length)) hits.push([at, at + w.length]);
    hits.sort((a, b) => a[0] - b[0]);
    const from = hits.length && hits[0][0] > 60 ? hits[0][0] - 40 : 0;
    const to = Math.min(chars.length, from + 180);
    const node = el('span', 'chat-search-text');
    if (from) node.append('…');
    let at = from;
    for (const [a, b] of hits) {
      if (a < at || b > to) continue;
      if (a > at) node.append(chars.slice(at, a).join(''));
      node.append(el('mark', null, chars.slice(a, b).join('')));
      at = b;
    }
    node.append(chars.slice(at, to).join(''));
    if (to < chars.length) node.append('…');
    return node;
  }

  function create({ button, panel, ask, open: openMessage, summary, face, paintName, time, onToggle = () => {} }) {
    const input = el('input', 'chat-search-input');
    input.type = 'search';
    input.maxLength = 100;
    input.autocomplete = 'off';
    input.placeholder = __('Buscar nesta conversa');
    input.setAttribute('aria-label', __('Buscar nesta conversa'));
    const status = el('p', 'chat-search-status');
    status.setAttribute('role', 'status');
    const list = el('ol', 'chat-search-list');
    panel.append(input, status, list);
    let on = false, turn = 0, timer = null, more = false, loading = false, last = null;

    function row(message, words) {
      const li = el('li');
      const b = el('button', 'chat-search-item');
      b.type = 'button';
      const head = el('span', 'chat-search-head');
      const name = el('b', null, message.name);
      paintName(name, message);
      head.append(face(message.name), name, el('time', null, time(message.at)));
      b.append(head, excerpt(summary(message), words));
      b.addEventListener('click', () => openMessage(message));
      li.append(b);
      return li;
    }
    async function run(next = false) {
      const text = input.value.trim();
      const mine = next ? turn : ++turn;
      if (!text) { list.replaceChildren(); status.textContent = ''; more = false; return; }
      loading = true;
      const res = await ask(text, next ? last : null);
      if (mine !== turn || !on) return;
      loading = false;
      if (!res || res.error) { status.textContent = res?.error || __('Não foi possível buscar. Tente de novo.'); return; }
      const words = fold(text).split(/\s+/).filter(Boolean).map((w) => (w.startsWith('@') ? w.slice(1) : w)).filter(Boolean);
      const rows = res.results.map((m) => row(m, words));
      if (next) list.append(...rows); else { list.replaceChildren(...rows); panel.scrollTop = 0; }
      if (res.results.length) last = res.results[res.results.length - 1].id;
      more = res.more === true;
      status.textContent = list.childElementCount ? '' : __('Nenhuma mensagem encontrada.');
    }
    input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 250); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); run(); }
      if (e.key === 'ArrowDown') { const first = list.querySelector('button'); if (first) { e.preventDefault(); first.focus(); } }
    });
    list.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const all = [...list.querySelectorAll('button')];
      const at = all.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1);
      e.preventDefault();
      if (at < 0) input.focus(); else all[Math.min(at, all.length - 1)].focus();
    });
    panel.addEventListener('scroll', () => { if (more && !loading && panel.scrollHeight - panel.scrollTop - panel.clientHeight < 200) run(true); }, { passive: true });
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); button.focus(); } });
    function reset() { clearTimeout(timer); turn += 1; loading = false; more = false; last = null; input.value = ''; list.replaceChildren(); status.textContent = ''; }
    function open() {
      if (on) return;
      on = true;
      panel.hidden = false;
      button.setAttribute('aria-pressed', 'true');
      onToggle(true);
      input.focus();
    }
    function close() {
      if (!on) return;
      on = false;
      panel.hidden = true;
      button.setAttribute('aria-pressed', 'false');
      reset();
      onToggle(false);
    }
    button.addEventListener('click', () => (on ? close() : open()));
    return { open, close, reset, get isOpen() { return on; } };
  }
  window.WssChatSearch = Object.freeze({ create });
})();

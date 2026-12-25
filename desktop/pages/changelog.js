// Tela de novidades: as versões vêm do app (changelog.js, a partir do CHANGELOG.md), em
// blocos. Tudo é montado com textContent: nada do arquivo vira HTML.
const $ = (id) => document.getElementById(id);
const api = window.wssNews;
const feed = $('feed');
const rail = $('rail');
let data = null;
let showingAll = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function svg(paths) {
  const ns = 'http://www.w3.org/2000/svg';
  const node = document.createElementNS(ns, 'svg');
  node.setAttribute('viewBox', '0 0 24 24');
  node.setAttribute('fill', 'none');
  node.setAttribute('stroke', 'currentColor');
  node.setAttribute('stroke-width', '2');
  node.setAttribute('stroke-linecap', 'round');
  node.setAttribute('stroke-linejoin', 'round');
  node.setAttribute('aria-hidden', 'true');
  for (const d of paths) { const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); node.append(p); }
  return node;
}

// O ícone e a cor de cada novidade, pelo assunto (a primeira regra que bate).
const TOPICS = [
  [/^idiomas?\b|^línguas?\b/i, '107 200 255', ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M2 12h20', 'M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z']],
  [/^configurações\b/i, '170 180 220', ['M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3', 'M1 14h6M9 8h6M17 16h6']],
  [/corrigid|corrige|consertad|não .*mais|travava|travamento|falha|erro\b|bug/i, '52 217 135', ['M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z']],
  [/(^|[^a-zà-ÿ])salas?(?![a-zà-ÿ])/i, '90 214 190', ['M13 4h3a2 2 0 0 1 2 2v14', 'M2 20h3M13 20h9M10 12v.01', 'M13 4.56v16.16a1 1 0 0 1-1.24.97L5 20V5.56a2 2 0 0 1 1.52-1.94l4-1A2 2 0 0 1 13 4.56z']],
  [/câmera|camera/i, '255 120 170', ['M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z', 'M12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z']],
  [/celular|mobile|android|apk/i, '139 224 255', ['M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z', 'M12 18h.01']],
  [/ideia|sugir|sugest/i, '245 176 65', ['M9 18h6M10 22h4', 'M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z']],
  [/microfone|\bvoz\b|áudio|som\b/i, '47 194 255', ['M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z', 'M19 10v2a7 7 0 0 1-14 0v-2M12 19v3']],
  [/tocando agora|música|onda/i, '255 92 160', ['M9 18V5l12-2v13', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6z']],
  [/segurança|senha|\bcontas?\b|certificado|docker|contêiner|privilégio/i, '255 214 102', ['M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z']],
  [/galeria|clipes?\b|prints?\b/i, '255 170 120', ['M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z', 'M9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', 'M21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21']],
  [/(^|[^a-zà-ÿ])bots?(?![a-zà-ÿ])/i, '160 140 255', ['M12 8V4H8', 'M4 8h16v12H4z', 'M2 14h2M20 14h2M9 13v2M15 13v2']],
  [/chat|mensage/i, '120 200 255', ['M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z']],
  [/jogo|gamepad|controle/i, '255 176 65', ['M6 11h4M8 9v4M15 12h.01M18 10h.01', 'M17.3 5H6.7a4 4 0 0 0-4 3.6C2.6 9.4 2 14.5 2 16a3 3 0 0 0 3 3c1 0 1.5-.5 2-1l1.4-1.4A2 2 0 0 1 9.8 16h4.4a2 2 0 0 1 1.4.6L17 18c.5.5 1 1 2 1a3 3 0 0 0 3-3c0-1.5-.6-6.6-.7-7.4A4 4 0 0 0 17.3 5z']],
  [/instala|atualiza|versão|release|janela de início|driver/i, '107 160 255', ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'M7 10l5 5 5-5M12 15V3']],
  [/lista|pessoas|alfinete|painel|fixa/i, '150 170 255', ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8']],
  [/foto|avatar|tema|cor\b|visual|anima|fundo/i, '255 140 90', ['M12 22a10 10 0 1 1 10-10c0 2.8-2.2 4-4 4h-2a2 2 0 0 0-1.5 3.3A2 2 0 0 1 12 22z', 'M7.5 10.5h.01M12 7.5h.01M16.5 10.5h.01']],
  [/tela|transmiss|captura|seletor|prévia|obs\b|repasse|quadros?\b/i, '139 123 255', ['M3 4h18a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z', 'M8 21h8M12 17v4']],
  [/\bmouses?\b|ponteiro|cursor/i, '94 220 255', ['M5 3l14 8-6 1.6L9.6 19z']],
];
const SPARKLES = ['M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z', 'M19 3v4M17 5h4M5 17v4M3 19h4'];
// O assunto sai do título primeiro ("Tocando agora flutuando" é música, mesmo falando do
// celular no texto); sem título ou sem assunto nele, do texto todo.
function topicOf(title, text) {
  for (const source of [title, text]) {
    if (!source) continue;
    for (const [re, color, paths] of TOPICS) if (re.test(source)) return { color, paths };
  }
  return { color: '186 160 255', paths: SPARKLES };
}

// Texto com negrito, código e links (só abrem no navegador, pelo app).
function inline(node, parts) {
  for (const part of parts || []) {
    let piece;
    if (part.href) {
      piece = el('a', null, part.text);
      piece.href = '#';
      piece.title = part.href;
      piece.addEventListener('click', (event) => { event.preventDefault(); api.open(part.href); });
    } else if (part.bold) piece = el('b', null, part.text);
    else if (part.code) piece = el('code', null, part.text);
    else piece = document.createTextNode(part.text);
    node.append(piece);
  }
  return node;
}
const plain = (parts) => (parts || []).map((p) => p.text).join('');

// Um item: "**Título:** resto" vira título + texto; os subitens ficam embaixo.
function item(entry, index) {
  const li = el('li', 'item');
  li.style.setProperty('--i', String(index));
  const all = plain(entry.inline) + ' ' + (entry.items || []).map((x) => plain(x.inline)).join(' ');
  const lead = entry.inline[0] && entry.inline[0].bold ? entry.inline[0].text : '';
  // Traduzido: o assunto sai do texto em português (entry.source).
  const topic = entry.source ? topicOf(entry.source.split(':')[0], entry.source) : topicOf(lead, all);
  li.style.setProperty('--c', topic.color);
  if (/^\s*corrigid/i.test(entry.source || plain(entry.inline))) li.classList.add('is-fix');
  const icon = el('span', 'icon');
  icon.append(svg(topic.paths));
  const body = el('div', 'item-body');
  let parts = entry.inline.slice();
  if (parts[0] && parts[0].bold) {
    const title = parts.shift().text.replace(/[:：]\s*$/, '');
    body.append(el('span', 'item-title', title));
    // O resto começa com letra maiúscula ("**Câmera:** agora…" vira "Câmera" + "Agora…").
    if (parts[0] && !parts[0].bold && !parts[0].code && !parts[0].href) {
      const rest = parts[0].text.replace(/^\s*[:：]?\s*/, '');
      parts[0] = { text: rest.charAt(0).toLocaleUpperCase(WssI18n.locale()) + rest.slice(1) };
    }
  }
  if (parts.length) body.append(inline(el('p'), parts));
  if (entry.items && entry.items.length) {
    const sub = el('ul', 'sub');
    for (const child of entry.items) sub.append(inline(el('li'), child.inline));
    body.append(sub);
  }
  li.append(icon, body);
  return li;
}

const monthDate = (iso, year = true) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return '';
  const options = year ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' };
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(WssI18n.locale(), options).replace(/\.$/, '');
};
const anchor = (version) => `v-${version.replace(/\./g, '-')}`;

function release(v, index, current) {
  const section = el('section', 'release');
  section.id = anchor(v.version);
  section.dataset.version = v.version;
  const head = el('div', 'release-head');
  head.append(el('span', 'ver', v.version));
  if (v.date) head.append(el('span', 'date', monthDate(v.date)));
  if (v.version === current) head.append(el('span', 'badge badge-now', __('Esta versão')));
  section.append(head);
  let n = 0;
  for (const block of v.blocks) {
    if (block.type === 'p') section.append(inline(el('p', 'intro'), block.inline));
    else if (block.type === 'h') section.append(inline(el('h3', 'group-title'), block.inline));
    else if (block.type === 'ul') {
      const list = el('ul', 'items');
      for (const entry of block.items) list.append(item(entry, index === 0 ? n++ : 0));
      section.append(list);
    }
  }
  return section;
}

// Os textos que o CSS desenha (::after).
document.documentElement.style.setProperty('--txt-fix', JSON.stringify(__('correção')));

function render(value) {
  data = value;
  // O tema da sala (vem junto com as novidades).
  if (value.theme && window.WssThemeTokens) window.WssThemeTokens.apply(value.theme.css, value.theme.base);
  const versions = value.versions || [];
  const total = value.total || 0;
  // O topo: o que é esta tela (atualizou ou está vendo tudo).
  if (value.mode === 'update' && value.from) {
    $('eyebrow').textContent = __('Atualizado');
    $('title').textContent = __('Novidades da versão {current}', { current: value.current });
    $('subtitle').replaceChildren(...(versions.length > 1
      ? WssI18n.nodes('Você estava na {from}: estas são as {versions} versões que saíram desde então.', { from: el('b', null, value.from), versions: versions.length })
      : WssI18n.nodes('Você estava na {from}. Veja o que mudou:', { from: el('b', null, value.from) })));
  } else {
    $('eyebrow').textContent = __('Novidades');
    $('title').textContent = __('Tudo o que mudou no app');
    $('subtitle').replaceChildren(...WssI18n.nodes('Você está na {current}. Da mais nova para a mais antiga.', { current: el('b', null, value.current) }));
  }
  const stat = (n, label) => { const s = el('span', 'stat'); s.append(el('b', null, WssI18n.number(n)), label); return s; };
  $('stats').replaceChildren(stat(versions.length, __n(versions.length, 'versão', 'versões')), stat(total, __n(total, 'novidade', 'novidades')));

  feed.replaceChildren();
  rail.replaceChildren(el('p', 'rail-label', __('Versões')));
  if (!versions.length) {
    feed.append(el('p', 'empty', __('Não achei as notas desta versão.')));
    return;
  }
  versions.forEach((v, i) => {
    feed.append(release(v, i, value.current));
    const button = el('button');
    button.type = 'button';
    button.append(document.createTextNode(v.version), el('small', null, v.date ? monthDate(v.date, false) : ''));
    if (v.version === value.current) button.classList.add('is-new');
    button.addEventListener('click', () => { $(anchor(v.version))?.scrollIntoView({ block: 'start' }); });
    button.dataset.version = v.version;
    rail.append(button);
  });
  // Atualizou: no fim, o histórico inteiro.
  if (value.mode === 'update' && !showingAll && (value.allCount || 0) > versions.length) {
    const more = el('div', 'more');
    const button = el('button', 'btn', __('Ver todas as versões ({allCount})', { allCount: value.allCount }));
    button.type = 'button';
    button.addEventListener('click', async () => {
      showingAll = true;
      const all = await api.all();
      render({ ...all, from: value.from, mode: 'all' });
      feed.scrollTop = 0;
    });
    more.append(button);
    feed.append(more);
  }
  syncRail();
}

// A versão que está no topo do que se vê fica marcada na linha do tempo.
function syncRail() {
  const top = feed.getBoundingClientRect().top + 60;
  let current = null;
  for (const section of feed.querySelectorAll('.release')) {
    if (section.getBoundingClientRect().top <= top) current = section.dataset.version;
  }
  current = current || feed.querySelector('.release')?.dataset.version;
  for (const button of rail.querySelectorAll('button')) {
    const on = button.dataset.version === current;
    if (on && !button.classList.contains('active')) button.scrollIntoView({ block: 'nearest' });
    button.classList.toggle('active', on);
  }
}
feed.addEventListener('scroll', () => requestAnimationFrame(syncRail), { passive: true });

// ---------- fechar ----------
let closing = false;
function close() {
  if (closing) return;
  closing = true;
  document.body.classList.add('closing');
  setTimeout(() => api.close(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 150);
}
$('close').addEventListener('click', close);
$('done').addEventListener('click', close);
$('backdrop').addEventListener('click', close);
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (document.body.classList.contains('idea-mode')) showIdea(false);
  else close();
});

// ---------- sugerir uma ideia ----------
function showIdea(on) {
  document.body.classList.toggle('idea-mode', on);
  $('idea').hidden = !on;
  $('idea-status').textContent = '';
  $('idea-status').classList.remove('bad');
  if (on) $('idea-text').focus();
  else $('idea-open').focus();
}
$('idea-open').addEventListener('click', () => showIdea(true));
$('idea-back').addEventListener('click', () => showIdea(false));
$('idea-text').addEventListener('input', () => { $('idea-count').textContent = String($('idea-text').value.length); });
$('idea').addEventListener('submit', async (event) => {
  event.preventDefault();
  const status = $('idea-status');
  const send = $('idea-send');
  send.disabled = true;
  const result = await api.idea($('idea-text').value, $('idea-credit').value).catch(() => ({ ok: false, error: __('Não foi possível abrir o navegador.') }));
  send.disabled = false;
  status.classList.toggle('bad', !result.ok);
  status.textContent = result.ok ? __('Abrimos o GitHub no navegador: é só conferir e clicar em "Create". Valeu pela ideia!') : (result.error || __('Não deu certo.'));
});

api.onMode(async (mode) => {
  showingAll = mode === 'all';
  render(mode === 'all' ? await api.all() : await api.data());
});
api.data().then((value) => { showingAll = value.mode === 'all'; render(value); });

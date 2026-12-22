// Seletor de tela/janela do app: Telas, Janelas e Jogos numa lista só, com miniaturas
// atualizando sozinhas. O app decide como captura: jogo vai pela captura de jogo. Dois cliques
// numa opção já compartilham.
const list = document.getElementById('list');
const empty = document.getElementById('empty');
const shareBtn = document.getElementById('share');
const audioRow = document.getElementById('audio-row');
const audioBox = document.getElementById('audio');
const windowAudioRow = document.getElementById('window-audio-row');
const windowAudioBox = document.getElementById('window-audio');
const audioPcLabel = document.getElementById('audio-pc');
const audioGameLabel = document.getElementById('audio-game');
const hint = document.getElementById('hint');
const virtualRow = document.getElementById('virtual-row');
const virtualRes = document.getElementById('virtual-res');
const virtualRate = document.getElementById('virtual-rate');
const KINDS = ['screen', 'window', 'game'];
const groups = Object.fromEntries([...document.querySelectorAll('.group')].map((g) => [g.dataset.kind, { section: g, grid: g.querySelector('.grid') }]));

let info = { systemAudio: false, windowAudio: false, overlay: false, gameCapture: false };
let sources = [];
let selected = null;
let loaded = false;
const cards = new Map(); // id -> { wrap, card, img, mark }

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const current = () => sources.find((s) => s.id === selected) || null;
const special = () => current()?.special || null;
const pickedWindow = () => ['window', 'game'].includes(current()?.kind);
const gameOn = () => current()?.kind === 'game';
const audioOn = () => !info.systemAudio || audioBox.checked;

// Os cartões especiais desenham o próprio ícone (não têm miniatura).
const SPECIAL_ICONS = {
  follow: '<rect x="2" y="4" width="13" height="9" rx="1.5"/><rect x="9" y="11" width="13" height="9" rx="1.5"/><path d="M13.5 8.5l3.2 7.6 1.1-3.1 3.1-1.1z"/>',
  virtual: '<rect x="2" y="4" width="20" height="13" rx="2" stroke-dasharray="3 2.4"/><path d="M8 21h8M12 17v4M12 7.5v6M9 10.5h6"/>',
};
function renderVirtual() {
  virtualRow.hidden = special() !== 'virtual' || !info.virtual;
}
function fillVirtual() {
  if (!info.virtual || virtualRes.options.length) return;
  const { resolutions, rates, mode } = info.virtual;
  for (const [w, h] of resolutions) {
    const o = el('option', null, `${w} × ${h}`);
    o.value = `${w}x${h}`;
    o.selected = w === mode.width && h === mode.height;
    virtualRes.append(o);
  }
  for (const r of rates) {
    const o = el('option', null, __('{r} Hz', { r }));
    o.value = String(r);
    o.selected = r === mode.refresh;
    virtualRate.append(o);
  }
}

function renderHint() {
  const source = current();
  const screenPicked = source ? source.kind === 'screen' : true;
  if (source?.special === 'follow') {
    hint.classList.add('on');
    hint.textContent = __('A transmissão segue o mouse entre as telas.');
    return;
  }
  if (source?.special === 'virtual') {
    hint.classList.add('on');
    hint.textContent = __('Uma tela extra à direita das suas, ligada só durante a transmissão.');
    return;
  }
  hint.classList.toggle('on', info.overlay && screenPicked);
  if (!info.overlay) hint.textContent = __('As marcações de quem assiste aparecem na transmissão.');
  else if (screenPicked) hint.textContent = __('As marcações de quem assiste também aparecem na sua tela.');
  else hint.textContent = __('Com uma janela, as marcações aparecem só para quem assiste.');
}

// "Só o som deste programa": só pra janelas (e com o som ligado). Fica lembrado. Num jogo, o
// som que vai é o do jogo.
try { windowAudioBox.checked = localStorage.getItem('wss-window-audio') === '1'; } catch {}
windowAudioBox.addEventListener('change', () => {
  try { localStorage.setItem('wss-window-audio', windowAudioBox.checked ? '1' : '0'); } catch {}
});
audioBox.addEventListener('change', () => renderAudio());
function renderAudio() {
  const gameSound = gameOn() && info.windowAudio;
  audioPcLabel.hidden = gameSound;
  // Pela captura nativa o som vai sem a voz da sala: sem eco, sem o aviso do fone.
  const echo = audioPcLabel.querySelector('small');
  if (echo) echo.hidden = Boolean(info.nativeCapture);
  audioGameLabel.hidden = !gameSound;
  // Sem o som da janela (Windows antigo), a captura de jogo vai sem som.
  audioRow.hidden = !info.systemAudio || (gameOn() && !info.windowAudio);
  windowAudioRow.hidden = !info.windowAudio || current()?.kind !== 'window';
  windowAudioBox.disabled = !audioOn();
}

function select(id) {
  selected = id;
  for (const [key, { card }] of cards) {
    card.classList.toggle('selected', key === id);
    card.setAttribute('aria-pressed', String(key === id));
  }
  shareBtn.disabled = !id;
  renderHint();
  renderAudio();
  renderVirtual();
}

function share() {
  if (!selected) return;
  const game = gameOn();
  const [w, h] = virtualRes.value.split('x').map(Number);
  const mode = special() === 'virtual' ? { width: w, height: h, refresh: Number(virtualRate.value) } : null;
  window.picker.choose(selected, info.systemAudio && audioBox.checked && !game,
    info.windowAudio && pickedWindow() && audioOn() && (game || windowAudioBox.checked), mode);
}

// "É jogo" / "Não é jogo": muda de seção na hora; o app lembra pelo programa.
async function toggleGame(id) {
  const source = sources.find((s) => s.id === id);
  if (!source || !source.markable) return;
  const game = source.kind !== 'game';
  if (!(await window.picker.markGame(id, game))) return;
  source.kind = game ? 'game' : 'window';
  render();
  if (selected === id) { renderHint(); renderAudio(); }
}

function cardFor(source) {
  let entry = cards.get(source.id);
  if (!entry) {
    const wrap = el('div', 'item');
    const card = el('button', 'source');
    card.type = 'button';
    const thumb = el('div', 'thumb');
    const img = el('img');
    img.alt = '';
    if (source.special && SPECIAL_ICONS[source.special]) {
      card.classList.add('special', `special-${source.special}`);
      img.hidden = true;
      const art = el('span', 'special-art');
      art.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SPECIAL_ICONS[source.special]}</svg>`;
      thumb.append(art);
      if (source.note) thumb.append(el('span', 'special-note', source.note));
    }
    thumb.append(img);
    const label = el('div', 'label');
    if (source.icon) {
      const iconImg = el('img');
      iconImg.src = source.icon;
      iconImg.alt = '';
      label.append(iconImg);
    }
    label.append(el('span', null, source.name));
    card.title = source.name;
    card.append(thumb, label);
    card.addEventListener('click', () => select(source.id));
    card.addEventListener('dblclick', () => {
      select(source.id);
      share();
    });
    const mark = el('button', 'mark');
    mark.type = 'button';
    mark.addEventListener('click', (event) => { event.stopPropagation(); toggleGame(source.id); });
    wrap.append(card, mark);
    entry = { wrap, card, img, mark };
    cards.set(source.id, entry);
  }
  if (source.thumbnail && entry.img.getAttribute('src') !== source.thumbnail) entry.img.src = source.thumbnail;
  entry.mark.hidden = !source.markable;
  entry.mark.textContent = source.kind === 'game' ? __('Não é jogo') : __('É jogo');
  return entry;
}

function render() {
  const wanted = new Set(sources.map((s) => s.id));
  for (const [id, { wrap }] of cards) {
    if (!wanted.has(id)) {
      wrap.remove();
      cards.delete(id);
    }
  }
  for (const kind of KINDS) {
    const items = sources.filter((s) => (KINDS.includes(s.kind) ? s.kind : 'window') === kind);
    const { section, grid } = groups[kind];
    section.hidden = items.length === 0;
    // Só mexe na ordem se ela mudou (mexer nos cartões atrapalharia um clique duplo).
    const order = items.map((s) => cardFor(s).wrap);
    const same = order.length === grid.children.length && order.every((wrap, i) => grid.children[i] === wrap);
    if (!same) grid.replaceChildren(...order);
  }
  empty.hidden = sources.length > 0;
  empty.textContent = loaded ? __('Nada aberto para compartilhar.') : __('Procurando telas e janelas…');
  if (selected && !wanted.has(selected)) select(null);
  const screens = sources.filter((s) => s.kind === 'screen' && !s.special);
  if (!selected && screens.length === 1) select(screens[0].id);
}

// Miniaturas "ao vivo": busca de novo 3 s depois da última busca terminar (cada busca
// pode demorar uns segundos; buscas sobrepostas travam).
let refreshTimer = null, refreshing = false, closed = false;
async function refresh() {
  clearTimeout(refreshTimer); refreshTimer = null;
  if (closed || document.hidden || refreshing) return;
  refreshing = true;
  try {
    const found = await window.picker.sources();
    if (closed) return;
    if (found.length || loaded) sources = found;
    loaded = loaded || found.length > 0;
  } catch {
    // tenta de novo na próxima
  }
  finally { refreshing = false; }
  if (closed || document.hidden) return;
  render();
  if (selected) renderAudio();
  refreshTimer = setTimeout(refresh, loaded ? 3000 : 500);
}
document.addEventListener('visibilitychange', refresh);
window.addEventListener('pagehide', () => { closed = true; clearTimeout(refreshTimer); refreshTimer = null; }, { once: true });

shareBtn.addEventListener('click', share);
document.getElementById('cancel').addEventListener('click', () => window.picker.cancel());
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') window.picker.cancel();
  else if (event.key === 'Enter' && selected && !event.target.closest?.('.mark')) share();
});

(async () => {
  info = await window.picker.info();
  // O tema da sala (as variáveis dele).
  if (info && info.theme && window.WssThemeTokens) window.WssThemeTokens.apply(info.theme, info.themeBase);
  // Trocar a transmissão no ar: o mesmo seletor, com outro título e botão.
  if (info && info.switching) {
    document.getElementById('picker-title').textContent = __('Trocar transmissão');
    document.title = __('Trocar transmissão');
    shareBtn.textContent = __('Trocar');
  }
  fillVirtual();
  renderHint();
  renderAudio();
  render();
  refresh();
})();

// A engrenagem: o perfil e a qualidade da transmissão (o seletor volta quando fechar).
const settingsBtn = document.getElementById('settings');
settingsBtn.addEventListener('click', async () => {
  settingsBtn.disabled = true;
  try { await window.picker.settings(); } finally { settingsBtn.disabled = false; }
});

// Fechar: o × e um clique fora do cartão (como os diálogos da sala).
document.getElementById('close').addEventListener('click', () => window.picker.cancel());
document.getElementById('backdrop').addEventListener('click', () => window.picker.cancel());

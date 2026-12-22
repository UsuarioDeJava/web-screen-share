// Procura texto em português numa página que está noutra língua, e texto que não cabe.
//   const scan = createScan(lang); await scan.page(frame, 'nome da tela'); scan.report(check)
const path = require('path');
const { loadDicts } = require(path.resolve(__dirname, '..', '..', '..', 'scripts', 'i18n', 'keys.js'));
const dicts = loadDicts();

// Palavras que só o português tem (nas línguas do app). Nas latinas parecidas, menos palavras.
const ANY = /[ãõÃÕ]|ções\b|ção\b|\bnão\b|\bvocê\b|\buma\b|\btela\b|\bsenha\b|\bsalvar\b|\bfechar\b|\bnenhum|\bmensage(?:m|ns)\b|\btransmiss|\bescolha\b|\bconfigura[çr]|\bpelo\b|\bseu[s]?\b/i;
const FAR = /\b(?:sala|para|com|sem|dos|quem|mais|abrir|aqui|pessoas?|vídeo|som|ligad[oa]|desligad[oa]|tamanho|nome|cor|ainda|está|são|só)\b/i;

// Todo texto da página, visível ou não: o que está escondido aparece depois.
function read() {
  const out = [];
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const skip = (el) => !el || el.closest('[translate="no"], script, style, code, pre, noscript, [lang]:not(html), .chat-text, .user-name, #language option');
  const where = (el) => { const parts = []; for (let e = el; e && parts.length < 3 && e !== document.body; e = e.parentElement) parts.unshift(e.id ? `#${e.id}` : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? `.${e.className.trim().split(/\s+/)[0]}` : '')); return parts.join('>'); };
  const visible = (el) => el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true;
  const walk = document.createTreeWalker(document, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = norm(n.nodeValue || '');
    if (!/\p{L}{2}/u.test(text) || skip(n.parentElement)) continue;
    out.push({ text, at: where(n.parentElement) });
  }
  for (const el of document.querySelectorAll('[aria-label],[title],[placeholder],[data-tip],[alt]')) {
    if (skip(el)) continue;
    for (const a of ['aria-label', 'title', 'placeholder', 'data-tip', 'alt']) { const text = norm(el.getAttribute(a) || ''); if (/\p{L}{2}/u.test(text)) out.push({ text, at: `${where(el)}[${a}]` }); }
  }
  // Não cabe: o texto passa da caixa (cortado com ou sem reticências) ou da janela.
  const cut = [];
  for (const el of document.querySelectorAll('button, label, a, h1, h2, h3, th, legend, summary, [role="tab"], [role="menuitem"], .nav-label, .img-menu-label, .btn, select, .hint, dt')) {
    if (!visible(el) || !norm(el.textContent) || skip(el)) continue;
    const s = getComputedStyle(el);
    const wide = el.scrollWidth - el.clientWidth, tall = el.scrollHeight - el.clientHeight;
    if (el.clientWidth && el.tagName !== 'SELECT' && ((wide > 2 && s.display !== 'inline') || (tall > 6 && s.overflowY !== 'visible' && s.display !== 'inline'))) cut.push({ at: where(el), text: norm(el.textContent).slice(0, 60), by: Math.max(wide, tall) });
    else if (el.tagName !== 'SELECT' && el.getBoundingClientRect().right > innerWidth + 1 && !el.closest('[class*="scroll"]')) cut.push({ at: where(el), text: norm(el.textContent).slice(0, 60), by: 'janela' });
  }
  return { out, cut, lang: document.documentElement.lang };
}

function createScan(lang, { ignore = [] } = {}) {
  const dict = dicts[lang] || {};
  const left = new Map(), cuts = new Map();
  let texts = 0;
  const pt = (text) => {
    if (ignore.some((re) => re.test(text))) return null;
    const value = dict[text];
    if (value !== undefined) return typeof value === 'string' && value !== text ? 'no dicionário' : null;
    if (Object.values(dict).includes(text)) return null;
    if (ANY.test(text)) return 'português';
    if (!['es', 'it', 'fr'].includes(lang) && FAR.test(text)) return 'português?';
    return null;
  };
  const values = new Set(Object.values(dict).filter((v) => typeof v === 'string'));
  return {
    async page(frame, name) {
      const { out, cut, lang: seen } = await frame.evaluate(read);
      if (seen !== lang) left.set(`${name}: a página está em ${seen}`, '');
      for (const { text, at } of out) { texts += 1; if (values.has(text)) continue; const why = pt(text); if (why && !left.has(text)) left.set(text, `${why} · ${name} · ${at}`); }
      for (const c of cut) { const id = `${name} ${c.at}`; if (!cuts.has(id)) cuts.set(id, c); }
    },
    left, cuts, get texts() { return texts; },
  };
}
module.exports = { createScan };

// As páginas do app (Configurações, seletor de tela) seguem o tema da sala (THEMES.md): só as
// variáveis do :root (cores, cantos, letra), porque os seletores do tema são os da sala. A
// política de segurança dessas páginas não aceita <style>: o CSS entra como folha construída.
(() => {
  if (window.WssThemeTokens) return;
  let sheet = null;
  let last = null;
  function tokens(css) {
    const probe = new CSSStyleSheet();
    try { probe.replaceSync(String(css || '')); } catch { return ''; }
    const out = [];
    for (const rule of probe.cssRules) {
      if (!(rule instanceof CSSStyleRule) || !/^(:root|html)(\s*,\s*(:root|html))*$/i.test(rule.selectorText.trim())) continue;
      const decls = [];
      for (let i = 0; i < rule.style.length; i += 1) {
        const prop = rule.style[i];
        if (prop.startsWith('--') || prop === 'color-scheme') {
          decls.push(`${prop}: ${rule.style.getPropertyValue(prop)}${rule.style.getPropertyPriority(prop) ? ' !important' : ''}`);
        }
      }
      if (decls.length) out.push(`:root { ${decls.join('; ')} }`);
    }
    return out.join('\n');
  }
  function apply(css) {
    const text = String(css || '');
    if (text === last || !('adoptedStyleSheets' in document)) return;
    last = text;
    if (!sheet) {
      sheet = new CSSStyleSheet();
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }
    sheet.replaceSync(text ? tokens(text) : '');
  }
  window.WssThemeTokens = Object.freeze({ tokens, apply });
})();

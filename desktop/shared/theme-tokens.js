// O tema da sala nas páginas do app (Configurações, seletor de tela, novidades): o CSS inteiro,
// variáveis e seletores, numa folha própria (o CSP destas páginas não deixa pôr <style>).
// `base` é o endereço da sala: os url() do tema (papel de parede, fontes) apontam para lá,
// porque estas páginas abrem de outro lugar. O @import não funciona aqui.
(() => {
  if (window.WssThemeTokens) return;
  let sheet = null;
  let last = null;
  // url(...) relativo vira o endereço completo da sala. Resolver na folha não basta: o
  // url() dentro de uma variável é resolvido onde a variável é usada (as folhas da página).
  function absolute(text, base) {
    if (!base) return text;
    return text.replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi, (whole, quote, ref) => {
      const value = ref.trim();
      if (!value || /^(data:|blob:|#)/i.test(value)) return whole;
      try { return `url("${new URL(value, base).href.replace(/"/g, '%22')}")`; } catch { return whole; }
    });
  }
  function apply(css, base) {
    const text = absolute(String(css || ''), base);
    if (text === last || !('adoptedStyleSheets' in document)) return;
    last = text;
    let next;
    try {
      next = new CSSStyleSheet();
      next.replaceSync(text);
    } catch {
      next = new CSSStyleSheet();
    }
    document.adoptedStyleSheets = [...document.adoptedStyleSheets.filter((s) => s !== sheet), next];
    sheet = next;
  }
  window.WssThemeTokens = Object.freeze({ apply });
})();

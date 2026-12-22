// Os nomes dos clipes (Configurações › Clipes e prints). O nome é o do que aparece no clipe:
// o jogo, o programa ou a tela que a pessoa transmite ("Fortnite", "Google Chrome", "Tela-1").
//   file(name, nick, date) -> "Fortnite_Ana_08-12-26_17-03-48.mp4"; sem nome, "Ana_08-12-26_17-03-48.mp4"
//   folder(name, date) -> "Fortnite_08-12-26_17-03", a pasta do Salvar todos; sem nome, só a data
//   clean(text) -> sem o que o Windows não aceita num nome de arquivo (e sem ponto ou espaço no fim)
// No Node (servidor, testes, app), a tradução (__) vem de shared/i18n.js; no navegador ela já carregou.
if (typeof __ === 'undefined' && typeof require === 'function') require('../../desktop/shared/i18n.js');
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.wssClipNames = api;
})(globalThis, () => {
  const pad = (n) => String(n).padStart(2, '0');
  const day = (d) => `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${String(d.getFullYear()).slice(-2)}`;
  const clean = (text, max = 80) => String(text || '').replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim()
    .slice(0, max).replace(/[. ]+$/, '');
  function folder(name, date = new Date()) {
    const stamp = `${day(date)}_${pad(date.getHours())}-${pad(date.getMinutes())}`;
    const label = clean(name);
    return label ? `${label}_${stamp}` : stamp;
  }
  function file(name, nick, date = new Date()) {
    const stamp = `${day(date)}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
    const parts = [clean(name, 60), clean(nick, 40) || __('Clipe')].filter(Boolean);
    return `${parts.join('_')}_${stamp}.mp4`;
  }
  return { file, folder, clean };
});

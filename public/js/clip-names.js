// Os nomes dos clipes e dos prints (Configurações › Clipes e prints). O nome é o do que aparece: o
// jogo, o programa ou a tela que a pessoa transmite ("Fortnite", "Google Chrome", "Tela-1").
//   file(name, nick, date, { model, ext }) -> "Fortnite_Ana_08-12-26_17-03-48.mp4"; sem nome,
//     "Ana_08-12-26_17-03-48.mp4". model: um de MODELS; sem ele, o escolhido nas Configurações
//   MODELS: 'game-nick-date' (acima), 'date-game-nick' ("2026-12-08_17-03-48_Fortnite_Ana") e
//     'game-date' ("Fortnite_2026-12-08_17-03-48"). A Galeria lê os três de volta (desktop/gallery.js)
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
  const MODELS = ['game-nick-date', 'date-game-nick', 'game-date'];
  // O da sala, guardado com as outras opções (wss-prefs); no Node, o de sempre.
  function chosen() {
    try { const m = JSON.parse(globalThis.localStorage.getItem('wss-prefs') || '{}').fileName; return MODELS.includes(m) ? m : MODELS[0]; } catch { return MODELS[0]; }
  }
  function file(name, nick, date = new Date(), { model = chosen(), ext = 'mp4' } = {}) {
    const time = `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
    const what = clean(name, 60), who = clean(nick, 40) || __('Clipe');
    const sorted = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${time}`;
    const parts = model === 'date-game-nick' ? [sorted, what, who] : model === 'game-date' ? [what || who, sorted] : [what, who, `${day(date)}_${time}`];
    return `${parts.filter(Boolean).join('_')}.${ext}`;
  }
  return { file, folder, clean, MODELS };
});

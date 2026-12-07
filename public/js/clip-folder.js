// "Salvar todos" com a pasta ligada (Configurações › Clipes e prints): o nome da pasta que
// junta os clipes. Todos no mesmo jogo: Fortnite_07-12-26_10-42; senão, só 07-12-26_10-42.
(function (root, factory) {
  const fn = factory();
  if (typeof module === 'object' && module.exports) module.exports = fn;
  else root.wssClipFolder = fn;
})(globalThis, () => function clipFolder(games, date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${String(date.getFullYear()).slice(-2)}_${pad(date.getHours())}-${pad(date.getMinutes())}`;
  const list = (games || []).map((g) => String(g || '').trim());
  const game = list[0];
  if (!game || list.some((g) => g.toLowerCase() !== game.toLowerCase())) return stamp;
  // Sem o que o Windows não aceita num nome de pasta (e sem ponto ou espaço no fim).
  const name = game.replace(/[<>:"/\\|?*\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '').slice(0, 80);
  return name ? `${name}_${stamp}` : stamp;
});

// Estilo do nick e moldura da foto: as opções valem para o servidor, a sala e as
// Configurações. Valor desconhecido (de versão mais nova ou antiga) vira o padrão.
(function (root) {
  const NICK_STYLES = [
    { id: 'normal', label: 'Padrão' },
    { id: 'bold', label: 'Negrito' },
    { id: 'italic', label: 'Itálico' },
    { id: 'mono', label: 'Monoespaçado' },
    { id: 'serif', label: 'Serifada' },
    { id: 'hand', label: 'Manuscrita' },
    { id: 'script', label: 'Caligrafia' },
    { id: 'impact', label: 'Impacto' },
    { id: 'caps', label: 'Versalete' },
    { id: 'neon', label: 'Neon' },
    { id: 'gradient', label: 'Degradê' },
    { id: 'rainbow', label: 'Arco-íris' },
  ];
  // custom: a imagem da pessoa (frameImg no servidor), no mesmo molde das decorações.
  const FRAMES = [
    { id: 'none', label: 'Sem moldura' },
    { id: 'ring', label: 'Anel' },
    { id: 'double', label: 'Anel duplo' },
    { id: 'glow', label: 'Brilho' },
    { id: 'dashed', label: 'Tracejada' },
    { id: 'neon', label: 'Neon' },
    { id: 'rainbow', label: 'Arco-íris' },
    { id: 'gold', label: 'Dourada' },
    { id: 'silver', label: 'Prateada' },
    { id: 'cat', label: 'Orelhas de gato' },
    { id: 'horns', label: 'Chifres' },
    { id: 'halo', label: 'Auréola' },
    { id: 'crown', label: 'Coroa' },
    { id: 'laurel', label: 'Louros' },
    { id: 'stars', label: 'Estrelas' },
    { id: 'hearts', label: 'Corações' },
    // Datas festivas (festive.js): só aparecem na lista na data.
    { id: 'santa', label: 'Gorro de Natal', festive: true },
    { id: 'party', label: 'Ano Novo', festive: true },
    { id: 'carnival', label: 'Carnaval', festive: true },
    { id: 'bunny', label: 'Orelhas de coelho', festive: true },
    { id: 'cupid', label: 'Cupido', festive: true },
    { id: 'straw', label: 'Chapéu de palha', festive: true },
    { id: 'witch', label: 'Chapéu de bruxa', festive: true },
    { id: 'custom', label: 'Personalizada' },
  ];
  const nickIds = new Set(NICK_STYLES.map((item) => item.id));
  const frameIds = new Set(FRAMES.map((item) => item.id));
  function normalize(raw) {
    return {
      nick: nickIds.has(raw?.nick) ? raw.nick : 'normal',
      frame: frameIds.has(raw?.frame) ? raw.frame : 'none',
    };
  }
  const api = { normalize, NICK_STYLES, FRAMES };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssProfileLook = api;
})(globalThis);

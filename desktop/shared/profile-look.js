// Estilo do nick e moldura da foto: as opções valem para o servidor, a sala e as
// Configurações. Valor desconhecido (de versão mais nova ou antiga) vira o padrão.
// No Node (servidor, testes, app), a tradução (__) vem de shared/i18n.js; no navegador ela já carregou.
if (typeof __ === 'undefined' && typeof require === 'function') require('./i18n.js');
(function (root) {
  const NICK_STYLES = [
    { id: 'normal', label: __('Padrão') },
    { id: 'bold', label: __('Negrito') },
    { id: 'italic', label: __('Itálico') },
    { id: 'mono', label: __('Monoespaçado') },
    { id: 'serif', label: __('Serifada') },
    { id: 'hand', label: __('Manuscrita') },
    { id: 'script', label: __('Caligrafia') },
    { id: 'impact', label: __('Impacto') },
    { id: 'caps', label: __('Versalete') },
    { id: 'neon', label: __('Neon') },
    { id: 'gradient', label: __('Degradê') },
    { id: 'rainbow', label: __('Arco-íris') },
  ];
  // custom: a imagem da pessoa (frameImg no servidor), no mesmo molde das decorações.
  const FRAMES = [
    { id: 'none', label: __('Sem moldura') },
    { id: 'ring', label: __('Anel') },
    { id: 'double', label: __('Anel duplo') },
    { id: 'glow', label: __('Brilho') },
    { id: 'dashed', label: __('Tracejada') },
    { id: 'neon', label: __('Neon') },
    { id: 'rainbow', label: __('Arco-íris') },
    { id: 'gold', label: __('Dourada') },
    { id: 'silver', label: __('Prateada') },
    { id: 'cat', label: __('Orelhas de gato') },
    { id: 'horns', label: __('Chifres') },
    { id: 'halo', label: __('Auréola') },
    { id: 'crown', label: __('Coroa') },
    { id: 'laurel', label: __('Louros') },
    { id: 'stars', label: __('Estrelas') },
    { id: 'hearts', label: __('Corações') },
    // Datas festivas (festive.js): só aparecem na lista na data.
    { id: 'santa', label: __('Gorro de Natal'), festive: true },
    { id: 'party', label: __('Ano Novo'), festive: true },
    { id: 'carnival', label: __('Carnaval'), festive: true },
    { id: 'bunny', label: __('Orelhas de coelho'), festive: true },
    { id: 'cupid', label: __('Cupido'), festive: true },
    { id: 'straw', label: __('Chapéu de palha'), festive: true },
    { id: 'witch', label: __('Chapéu de bruxa'), festive: true },
    { id: 'custom', label: __('Personalizada') },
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

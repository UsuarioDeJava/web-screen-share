// Playwright: o do projeto, se tiver; senão o instalado no sistema (as sessões na nuvem já têm
// um em /opt/node22). Nunca rodar "playwright install": outra versão não acha o navegador.
try { module.exports = require('playwright'); }
catch { module.exports = require(process.env.WSS_PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright'); }

// Playwright: o do projeto, se tiver; senão o instalado no sistema (as sessões na nuvem já têm
// um em /opt/node22). Nunca rodar "playwright install": outra versão não acha o navegador.
let pw;
try { pw = require('playwright'); }
catch { pw = require(process.env.WSS_PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright'); }
// Os testes conferem os textos em português: os navegadores abrem em pt-BR, a não ser que o
// teste peça outra língua (locale no newContext/newPage).
// E as salas ficam num dia comum: numa data festiva, o efeito na tela (a neve do Natal ocupa meio
// núcleo sem placa de vídeo) atrasa o arrastar e muda a foto de quem entra. Os testes das datas põem
// a hora deles.
const DATED = /(?:festive|snow|options|fest-beach)-test\.js$/.test(process.argv[1] || '');
const calmDay = () => {
  const real = window.fetch;
  window.fetch = (url, init) => (String(url).startsWith('/api/time') ? Promise.resolve(new Response(JSON.stringify({ now: Date.UTC(2026, 7, 5, 15) }), { headers: { 'Content-Type': 'application/json' } })) : real.call(window, url, init));
};
const calm = async (target) => { if (!DATED) await target.addInitScript(calmDay); return target; };
const ptBrowser = (browser) => {
  const newContext = browser.newContext.bind(browser);
  const newPage = browser.newPage.bind(browser);
  browser.newContext = async (options = {}) => calm(await newContext({ locale: 'pt-BR', ...options }));
  browser.newPage = async (options = {}) => calm(await newPage({ locale: 'pt-BR', ...options }));
  return browser;
};
const chromium = new Proxy(pw.chromium, {
  get(target, prop) {
    if (prop === 'launch') return async (...args) => ptBrowser(await target.launch(...args));
    if (prop === 'launchPersistentContext') return (dir, options = {}) => target.launchPersistentContext(dir, { locale: 'pt-BR', ...options });
    const value = target[prop];
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
// O app novo, sem configuração, segue a língua do sistema: nos testes, português.
const _electron = new Proxy(pw._electron, {
  get(target, prop) {
    if (prop === 'launch') return (options = {}) => target.launch({ ...options, env: { ...(options.env || process.env), LANGUAGE: 'pt_BR', LANG: 'pt_BR.UTF-8' } });
    const value = target[prop];
    return typeof value === 'function' ? value.bind(target) : value;
  },
});
module.exports = { ...pw, chromium, _electron };

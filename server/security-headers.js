// Cabeçalhos de segurança de todas as respostas HTTP.
// - nosniff: o navegador não trata um arquivo enviado por alguém como outro tipo (HTML, script).
// - frame-ancestors/X-Frame-Options: outro site não põe a sala num iframe (clickjacking).
// - Referrer-Policy: os endereços com chave (galeria, replay) não vazam para outros sites.
// - HSTS só com certificado de verdade: com o autoassinado, o navegador não deixaria mais
//   continuar depois do aviso.
// - script-src: só os scripts da própria sala, sem script no meio do HTML nem eval. Um
//   texto que escape do chat ou de um nome não roda. O wallpaper web do app abre numa página
//   própria (wss-wallpaper://frame/...), fora desta política.
// - base-uri: só a própria sala.
// - js/code-worker.js: o leitor de códigos é WebAssembly, que a política da página não deixa
//   rodar. Só ele ganha essa permissão (um worker segue a política do próprio arquivo).
//   securityHeaders({ hsts() -> boolean }) -> middleware do Express
function securityHeaders({ hsts = () => false } = {}) {
  return function setSecurityHeaders(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    const wasm = req.path === '/js/code-worker.js' ? " 'wasm-unsafe-eval'" : '';
    res.setHeader('Content-Security-Policy', `script-src 'self'${wasm}; frame-ancestors 'self'; object-src 'none'; base-uri 'self'`);
    if (hsts()) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
  };
}

module.exports = { securityHeaders };

// Cabeçalhos de segurança de todas as respostas HTTP.
// - nosniff: o navegador não trata um arquivo enviado por alguém como outro tipo (HTML, script).
// - frame-ancestors/X-Frame-Options: outro site não põe a sala num iframe (clickjacking).
// - Referrer-Policy: os endereços com chave (galeria, replay) não vazam para outros sites.
// - HSTS só com certificado de verdade: com o autoassinado, o navegador não deixaria mais
//   continuar depois do aviso.
// - base-uri: só a própria sala e a pasta dos wallpapers do app (o wallpaper web roda num
//   iframe srcdoc, que herda esta política, com <base> na pasta dele).
//   securityHeaders({ hsts() -> boolean }) -> middleware do Express
function securityHeaders({ hsts = () => false } = {}) {
  return function setSecurityHeaders(_req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; object-src 'none'; base-uri 'self' wss-wallpaper:");
    if (hsts()) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
  };
}

module.exports = { securityHeaders };

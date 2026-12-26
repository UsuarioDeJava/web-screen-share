// Carregado antes do servidor (NODE_OPTIONS) no fest-beach-test.js: o relógio dele começa em FEST_CLOCK (ms).
if (/server[\\/]index\.js$/.test(process.argv[1] || '') && process.env.FEST_CLOCK) {
  const real = Date.now, shift = Number(process.env.FEST_CLOCK) - real();
  Date.now = () => real() + shift;
}

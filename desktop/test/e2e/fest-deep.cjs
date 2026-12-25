// Carregado antes do servidor (NODE_OPTIONS) no fest-elf-test.js: o mundo da neve começa quase na altura que
// chama o elfo, para não esperar minutos.
const path = require('node:path');
const file = path.resolve(__dirname, '../../../server/fest-snow.js');
if (/server[\\/]index\.js$/.test(process.argv[1] || '')) {
  const real = require(file);
  require.cache[require.resolve(file)].exports = { ...real, createSnowWorld(options) { const w = real.createSnowWorld(options); for (let i = 0; i < w.core.floor.h.length; i += 1) w.core.floor.h[i] = 38.5 + Math.sin(i * 0.05) * 4; return w; } };
}

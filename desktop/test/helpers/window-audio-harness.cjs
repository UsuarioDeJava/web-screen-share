// Roda o window-audio-worker.js fora do Electron (teste no Windows do GitHub): imita o
// parentPort do utilityProcess e imprime cada mensagem. Uso: node window-audio-harness.cjs <hwnd> [ms]
const { EventEmitter } = require('node:events');
const port = new EventEmitter();
port.postMessage = (m) => console.log(JSON.stringify(m && m.pcm ? { pcm: m.pcm.length } : m));
process.parentPort = port;
process.on('exit', (code) => console.log(JSON.stringify({ exit: code })));
require('../../window-audio-worker.js');
port.emit('message', { data: { start: { hwnd: process.argv[2] } } });
setTimeout(() => port.emit('message', { data: { stop: true } }), Number(process.argv[3] || 4000));

// Roda o window-audio-worker.js como o app roda (utilityProcess do Electron) contra uma janela,
// por 3 s, e imprime o que aconteceu. Uso: electron window-audio-electron.cjs <hwnd>
const { app, utilityProcess } = require('electron');
const path = require('node:path');
const hwnd = process.argv[process.argv.length - 1];
const out = (value) => process.stdout.write(JSON.stringify(value) + '\n');
app.on('child-process-gone', (_event, details) => out({ gone: details }));
app.on('window-all-closed', () => {});
app.whenReady().then(() => {
  let chunks = 0;
  const child = utilityProcess.fork(path.join(__dirname, '../../window-audio-worker.js'), [], { serviceName: 'teste do som', env: { ...process.env } });
  child.on('message', (msg) => { if (msg && msg.pcm) chunks += 1; else out(msg); });
  child.on('exit', (code) => { out({ exit: code, chunks }); app.quit(); });
  child.postMessage({ start: { hwnd } });
  setTimeout(() => { out({ chunks }); child.postMessage({ stop: true }); }, 3000);
  setTimeout(() => { out({ timeout: true, chunks }); app.exit(2); }, 15000);
});

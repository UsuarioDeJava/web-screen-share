// Testa o som só do programa como o app usa (window-audio.js, dentro do Electron) contra uma
// janela, por 3 s, e imprime o que aconteceu. Uso: electron window-audio-electron.cjs <hwnd>, ou
// "system" no lugar do hwnd: o som do PC menos o do app.
const { app } = require('electron');
const { createWindowAudio } = require('../../window-audio.js');
const hwnd = process.argv[process.argv.length - 1];
const out = (value) => process.stdout.write(JSON.stringify(value) + '\n');
app.on('child-process-gone', (_event, details) => out({ gone: details }));
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  let chunks = 0;
  const audio = createWindowAudio({ send: () => { chunks += 1; }, log: (message) => out({ log: message }) });
  out({ supported: audio.supported, started: hwnd === 'system' ? audio.startSystem() : audio.start(`window:${hwnd}:0`) });
  out({ status: await audio.status() });
  setTimeout(() => {
    out({ chunks });
    audio.stop();
    setTimeout(() => app.exit(chunks > 50 ? 0 : 1), 1500);
  }, 3000);
  setTimeout(() => { out({ timeout: true, chunks }); app.exit(2); }, 20000);
});

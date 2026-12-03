// Janela da instalação do Velopack com a cara da janela de início do app: abre a própria
// pages/splash.html fora da tela, em "Instalando a versão X…", e grava um ciclo da animação
// (o ícone respirando e a barra correndo) num GIF que o vpk pack embute no Setup.exe.
// Uso (no build do Windows, com as fontes do Windows): electron build/splash-gif.cjs <versão> <saída.gif>
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const { encodeGif } = require('./gif.cjs');

const [version, out] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const LOOP = 2200; // ms: duas passadas da barra (1,1 s); a respiração (2,4 s) estica para caber
const STEP = 50;

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.disableHardwareAcceleration();

async function main() {
  if (!version || !out) throw new Error('uso: splash-gif.cjs <versão> <saída.gif>');
  const win = new BrowserWindow({
    width: 300, height: 330, useContentSize: true, show: false, frame: false, backgroundColor: '#07080d',
    webPreferences: { offscreen: true, preload: path.join(__dirname, '..', 'splash-preload.js'), contextIsolation: true, sandbox: true },
  });
  await win.loadFile(path.join(__dirname, '..', 'pages', 'splash.html'), { query: { version } });
  win.webContents.send('splash:state', { step: 'install', version });
  await new Promise((r) => setTimeout(r, 500));
  const frames = [];
  for (let t = 0; t < LOOP; t += STEP) {
    await win.webContents.executeJavaScript(`(() => {
      for (const a of document.getAnimations()) {
        a.pause();
        a.currentTime = a.animationName === 'breathe' ? ${t} * 2400 / ${LOOP} : ${t} % 1100;
      }
      return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    const image = await win.webContents.capturePage();
    const { width, height } = image.getSize();
    const bgra = image.toBitmap();
    const data = new Uint8Array(width * height * 4);
    for (let i = 0; i < data.length; i += 4) { data[i] = bgra[i + 2]; data[i + 1] = bgra[i + 1]; data[i + 2] = bgra[i]; data[i + 3] = 255; }
    frames.push({ data, width, height });
  }
  const sizes = new Set(frames.map((f) => `${f.width}x${f.height}`));
  if (sizes.size !== 1 || !sizes.has('300x330')) throw new Error(`quadros com tamanho inesperado: ${[...sizes].join(', ')}`);
  fs.writeFileSync(out, encodeGif(frames, { delay: STEP }));
  console.log(`${out}: ${frames.length} quadros`);
}

app.whenReady().then(main).then(() => app.exit(0), (err) => { console.error(err); app.exit(1); });

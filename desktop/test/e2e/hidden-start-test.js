// "Abrir com o Windows" + "Começar minimizado na bandeja": o Windows abre o app com --hidden,
// às vezes antes de o servidor responder (o Tailscale ainda subindo). O app não pode aparecer
// na tela, tem que abrir a sala quando o servidor responder e, ao ser aberto, volta maximizado
// se estava assim. Com e sem bandeja (WSS_TRAY=1 liga a bandeja fora do Windows), com e sem
// a janela maximizada da última vez. Precisa do servidor (sh obs-env.sh) e de um gerenciador
// de janelas (sh with-wm.sh node hidden-start-test.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const { _electron: electron } = require('./playwright.cjs');
const ROOT = path.resolve(__dirname, '../..');
const PORT = Number(process.env.WSS_PORT || 3002);
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Uma porta que só passa a encaminhar para o servidor depois de um tempo.
function lateServer(port, after) {
  let server = null;
  const timer = setTimeout(() => {
    server = net.createServer((c) => {
      const u = net.connect(PORT, '127.0.0.1');
      c.pipe(u); u.pipe(c);
      c.on('error', () => u.destroy()); u.on('error', () => c.destroy());
    }).listen(port);
  }, after);
  return { close: () => { clearTimeout(timer); server?.close(); } };
}

async function run({ tray, maximized, port }) {
  const label = `${tray ? 'bandeja' : 'sem bandeja'}, ${maximized ? 'maximizada' : 'normal'}`;
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-hidden-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: `http://localhost:${port}`, desktop: {}, lastVersion: version,
    changelogSeen: version, startHidden: true, closeToTray: tray, maximized }));
  const late = lateServer(port, 3000);
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT, '--hidden'],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_TRAY: tray ? '1' : '0' } });
  const state = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => ({
    url: w.webContents.getURL(), visible: w.isVisible(), min: w.isMinimized(), max: w.isMaximized() }))[0]);
  try {
    const seen = [];
    for (let i = 0; i < 9; i += 1) { await sleep(1000); seen.push(await state()); }
    const shown = seen.filter((s) => s && s.visible);
    check(!shown.length, `${label}: não aparece na tela enquanto espera o servidor (${shown.length ? JSON.stringify(shown[0]) : 'escondido'})`);
    check(seen.slice(0, 2).every((s) => /setup\.html/.test(s?.url || '')), `${label}: sem servidor, espera na tela do servidor`);
    const last = seen.at(-1);
    check(last && last.url === `http://localhost:${port}/`, `${label}: abre a sala quando o servidor responde (${last?.url})`);
    check(tray ? !last.min : last.min, `${label}: ${tray ? 'na bandeja' : 'minimizado na barra de tarefas'}`);
    const opened = await app.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => !/gallery\.html/.test(x.webContents.getURL()));
      if (w.isMinimized()) w.restore(); else w.show();
      await new Promise((r) => setTimeout(r, 1500));
      return { visible: w.isVisible(), min: w.isMinimized(), max: w.isMaximized() };
    });
    check(opened.visible && !opened.min && opened.max === maximized, `${label}: ao abrir, aparece ${maximized ? 'maximizado' : 'do tamanho de antes'} (${JSON.stringify(opened)})`);
  } finally {
    late.close();
    await Promise.race([app.close(), sleep(5000)]);
  }
}

(async () => {
  let port = 3990;
  for (const tray of [true, false]) for (const maximized of [true, false]) { await run({ tray, maximized, port }); port += 1; }
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

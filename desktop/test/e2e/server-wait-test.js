// O app abrindo antes da rede (o Tailscale ainda conectando quando o Windows liga): com uma
// falha de rede que passa sozinha, a tela do servidor diz que está tentando de novo e o app
// abre a sala sozinho quando o servidor responde. Digitar outro endereço para as tentativas.
// O servidor "chega" com um repasse TCP para o de teste ligado depois. Precisa do servidor
// (sh obs-env.sh). SHOTS=pasta tira a captura da tela esperando.
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('./playwright.cjs');
const ROOT = path.resolve(__dirname, '../..');
const TARGET = Number(process.env.WSS_PORT || 3002);
const PORT = 3099;
const BASE = `http://localhost:${PORT}`;
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, timeout = 8000) => { const end = Date.now() + timeout; for (;;) { const v = await fn().catch(() => null); if (v || Date.now() > end) return v; await sleep(200); } };

// O "servidor" que chega atrasado: repassa a porta 3099 para o servidor de teste.
function bridge() {
  const sockets = new Set();
  const server = net.createServer((client) => {
    const up = net.connect(TARGET, '127.0.0.1');
    sockets.add(client); sockets.add(up);
    client.pipe(up).pipe(client);
    const end = () => { client.destroy(); up.destroy(); sockets.delete(client); sockets.delete(up); };
    client.on('error', end); up.on('error', end); client.on('close', end); up.on('close', end);
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ close: () => { for (const s of sockets) s.destroy(); return new Promise((r) => server.close(r)); } })));
}
async function launch() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-server-wait-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const win = await app.firstWindow();
  return { app, win };
}
const setupState = (win) => win.evaluate(() => {
  const e = document.getElementById('error');
  const w = document.getElementById('waiting');
  return e && w ? { error: e.hidden ? '' : e.textContent, waiting: !w.hidden && w.textContent } : null;
});

(async () => {
  let up = null;
  try {
    // Sem servidor: a tela diz que está tentando de novo; quando ele chega, a sala abre sozinha.
    let { app, win } = await launch();
    let st = await until(async () => { const v = await setupState(win); return v && v.error ? v : null; }, 15000);
    check(st && /^Não foi possível abrir http:\/\/localhost:3099: ERR_CONNECTION_REFUSED\.$/.test(st.error), `sem servidor: o erro, em uma frase (${st && st.error})`);
    check(st && st.waiting === 'Tentando de novo automaticamente…', `e que está tentando de novo (${st && st.waiting})`);
    if (SHOTS) await win.screenshot({ path: path.join(SHOTS, 'server-wait.png') });
    up = await bridge();
    const t0 = Date.now();
    const room = await until(() => win.evaluate(() => Boolean(document.getElementById('login-form'))), 25000);
    check(room, `o servidor chegou: a sala abre sozinha (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    await Promise.race([app.close(), sleep(5000)]);
    await up.close();
    up = null;

    // Digitando outro endereço: para de tentar o de antes.
    ({ app, win } = await launch());
    st = await until(async () => { const v = await setupState(win); return v && v.waiting ? v : null; }, 15000);
    await win.fill('#server', 'https://outro-servidor:3100');
    check(await win.evaluate(() => document.getElementById('waiting').hidden), 'digitando outro endereço: some o "tentando de novo"');
    up = await bridge();
    await sleep(9000);
    check(await win.evaluate(() => Boolean(document.getElementById('server'))), 'e não abre o servidor de antes sozinho');
    await win.click('#retry');
    check(await until(() => win.evaluate(() => Boolean(document.getElementById('login-form'))), 15000), '"Tentar de novo" ainda abre na hora');
    await Promise.race([app.close(), sleep(5000)]);
  } finally {
    if (up) await up.close();
  }
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

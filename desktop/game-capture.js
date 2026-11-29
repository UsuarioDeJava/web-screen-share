// Captura de jogo (Windows): o gancho do OBS pega a imagem na hora em que o jogo desenha, até
// em tela cheia exclusiva. Liga o processo game-capture-host.cjs, o som só do jogo (Opus,
// codificado numa janela escondida) e publica pelo repasse local do OBS (obs-local.js).
// Se o gancho não pegar, avisa a sala (fallback) pra usar a captura normal da janela.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fork, spawn } = require('node:child_process');
const { BrowserWindow, ipcMain } = require('electron');
const { createWindowAudio } = require('./window-audio');

const unpacked = (p) => p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
const FPS = 60, MAX_WIDTH = 1920, MAX_HEIGHT = 1080, BITRATE = 8_000_000;

function createGameCapture({ obs, notify, log = () => {},
  executable = unpacked(path.join(__dirname, 'native/bin/game-capture-worker.exe')),
  hookDir = unpacked(path.join(__dirname, 'native/obs-capture')) }) {
  let active = null;

  // Testes (Linux): WSS_FAKE_GAME_CAPTURE é o worker de mentira (test/helpers/fake-game-worker.cjs).
  const fake = process.env.WSS_FAKE_GAME_CAPTURE || '';
  if (fake) executable = fake;
  function available() {
    if (fake) return fs.existsSync(fake);
    return process.platform === 'win32' && process.arch === 'x64' && fs.existsSync(executable)
      && fs.existsSync(path.join(hookDir, 'graphics-hook64.dll')) && fs.existsSync(path.join(hookDir, 'inject-helper64.exe'));
  }

  // Som do jogo: o som da janela (processo do jogo) vira Opus na janela escondida.
  function startAudio(row, sourceId) {
    const win = new BrowserWindow({ show: false, width: 200, height: 100, webPreferences: {
      preload: path.join(__dirname, 'game-audio-preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    row.audioWin = win;
    row.audio = createWindowAudio({
      send: (pcm) => { if (row.audioReady && !win.isDestroyed()) win.webContents.send('game-audio:pcm', pcm); },
      log: (message) => log(message),
    });
    win.loadFile(path.join(__dirname, 'pages/game-audio.html')).then(async () => {
      if (active !== row || !row.audio.start(sourceId)) return;
      const status = await row.audio.status();
      if (active !== row || win.isDestroyed()) return;
      if (!status.ok) { log(`Captura de jogo sem o som do jogo: ${status.error || 'indisponível'}`); return; }
      win.webContents.send('game-audio:start', { rate: status.rate, channels: status.channels });
    }).catch((e) => log(`Captura de jogo sem o som do jogo: ${e.message}`));
  }

  ipcMain.on('game-audio:ready', (event) => {
    if (active?.audioWin?.webContents === event.sender) active.audioReady = true;
  });
  ipcMain.on('game-audio:packets', (event, list) => {
    const row = active;
    if (!row || row.audioWin?.webContents !== event.sender || !Array.isArray(list) || !row.child.connected) return;
    const packets = list.filter((p) => p instanceof Uint8Array && p.length > 0 && p.length <= 1500).slice(0, 16);
    if (packets.length) row.child.send({ type: 'audio', packets }, () => {});
  });
  ipcMain.on('game-audio:error', (event, error) => {
    if (active?.audioWin?.webContents === event.sender) log(`Captura de jogo: codificador de som falhou (${String(error).slice(0, 200)})`);
  });

  function cleanup(row) {
    if (row.cleaned) return;
    row.cleaned = true;
    clearTimeout(row.offerTimer);
    try { row.audio?.stop(); } catch {}
    try { if (row.audioWin && !row.audioWin.isDestroyed()) row.audioWin.destroy(); } catch {}
    if (row.session) obs.endSession(row.session);
    if (active === row) active = null;
  }

  // sourceId: "window:<hwnd>:0" do seletor. audio: levar o som só do jogo.
  function start({ sourceId, name, audio }) {
    const match = /^window:(\d+):/.exec(String(sourceId || ''));
    if (!match) throw Error('Escolha uma janela pra captura de jogo.');
    if (!available()) throw Error('Captura de jogo indisponível neste app.');
    if (!obs.ready()) throw Error('Entre na sala pra transmitir.');
    stop();
    const child = fork(path.join(__dirname, 'game-capture-host.cjs'), [], {
      execPath: process.execPath, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], serialization: 'advanced' });
    const row = { child, token: crypto.randomUUID(), name: String(name || ''), sourceId, session: null, cleaned: false };
    active = row;
    const tell = (value) => notify({ ...value, token: row.token });
    let stderr = '';
    child.stderr.on('data', (b) => { stderr = (stderr + b).slice(-4096); });
    child.on('error', (e) => { if (!row.cleaned) { tell({ type: 'error', error: e.message }); cleanup(row); } });
    child.on('exit', (code) => {
      if (!row.cleaned && !row.done) tell({ type: 'error', error: 'A captura de jogo parou.' + (stderr ? ' ' + stderr.trim().split('\n').at(-1).slice(0, 200) : '') });
      cleanup(row);
    });
    child.on('message', async (msg) => {
      if (!msg || typeof msg !== 'object' || row.cleaned) return;
      if (msg.type === 'offer') {
        try {
          const started = await obs.game(String(msg.sdp || ''));
          if (row.cleaned) { if (started) obs.endSession(started.row.id); return; }
          if (!started) throw Error('Já tem uma transmissão pelo OBS ou pela câmera.');
          row.session = started.row.id;
          child.send({ type: 'answer', sdp: started.answer });
        } catch (e) { row.done = true; tell({ type: 'error', error: e.message }); stop(); }
        return;
      }
      if (msg.report) log(`Captura de jogo (${msg.type}): ${JSON.stringify(msg.report).slice(0, 4000)}`);
      if (msg.type === 'live') tell({ type: 'live' });
      else if (msg.type === 'restarting') tell({ type: 'restarting' });
      else if (['fallback', 'ended', 'error', 'stopped'].includes(msg.type)) {
        row.done = true;
        tell({ type: msg.type, error: msg.error ? String(msg.error).slice(0, 300) : undefined, stage: msg.stage || undefined });
        cleanup(row);
      }
    });
    child.send({ type: 'initialize', executable, hookDir, hwnd: match[1], fps: FPS, maxWidth: MAX_WIDTH, maxHeight: MAX_HEIGHT, bitrate: BITRATE });
    if (audio) startAudio(row, sourceId);
    return { token: row.token, name: row.name };
  }

  function stop(token) {
    const row = active;
    if (!row || (token && token !== row.token)) return false;
    row.done = true;
    notify({ type: 'stopped', token: row.token });
    if (row.child.connected) row.child.send({ type: 'stop' }, () => {});
    setTimeout(() => { if (row.child.exitCode === null) row.child.kill(); }, 7000).unref();
    cleanup(row);
    return true;
  }

  // Quais janelas do seletor são jogos. list: [{ hwnd, name }]. Devolve Map hwnd -> { game,
  // reason, path, blocked }. Sem resposta (ou erro): Map vazio, e tudo fica como janela.
  function classify(list) {
    if (!list.length) return Promise.resolve(new Map());
    if (fake) {
      const games = new RegExp(process.env.WSS_FAKE_GAMES || '^$');
      return Promise.resolve(new Map(list.map((w) => [w.hwnd, { game: games.test(w.name), reason: games.test(w.name) ? 'fake' : null, path: `C:\\Jogos\\${w.name}.exe`, blocked: null }])));
    }
    if (!available()) return Promise.resolve(new Map());
    return new Promise((resolve) => {
      let out = '', done = false;
      const finish = (value) => { if (!done) { done = true; clearTimeout(timer); resolve(value); } };
      const child = spawn(executable, ['--classify', hookDir, list.map((w) => w.hwnd).join(',')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      const timer = setTimeout(() => { child.kill(); finish(new Map()); }, 5000);
      child.stdout.on('data', (b) => { out += b; if (out.length > 1048576) child.kill(); });
      child.on('error', () => finish(new Map()));
      child.on('exit', () => {
        try {
          const rows = JSON.parse(out);
          finish(new Map(rows.filter((r) => r && typeof r.hwnd === 'string').map((r) => [r.hwnd, {
            game: r.game === true, reason: typeof r.reason === 'string' ? r.reason : null,
            path: typeof r.path === 'string' ? r.path : null, blocked: typeof r.blocked === 'string' ? r.blocked : null }])));
        } catch { finish(new Map()); }
      });
    });
  }

  return { available, start, stop, classify, active: () => (active ? { token: active.token, name: active.name } : null) };
}

module.exports = { createGameCapture };

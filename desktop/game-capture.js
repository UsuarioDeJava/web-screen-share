// Captura nativa (Windows): jogo pelo gancho do OBS (pega a imagem na hora em que o jogo
// desenha, até em tela cheia exclusiva), janela e tela pela Windows Graphics Capture. Liga o
// processo game-capture-host.cjs, o som (do programa, ou do PC menos o app; Opus, codificado
// numa janela escondida) e publica pelo repasse local do OBS (obs-local.js).
// Se não ligar, avisa a sala (fallback) pra usar a captura do navegador.
require('./shared/i18n'); // __ e __n (textos traduzidos)
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fork, spawn } = require('node:child_process');
const { BrowserWindow, ipcMain } = require('electron');
const { createWindowAudio } = require('./window-audio');

// Erros que o worker (native/*.cs) manda em português; a sala mostra na língua do app.
void [__k('A janela do jogo fechou.'), __k('O jogo fechou.'), __k('O gancho saiu do jogo.'), __k('Quadro maior que o esperado.'), __k('Nenhuma imagem em 5 s.')];
const errorText = (error) => (error ? __(String(error)).slice(0, 300) : undefined);
const unpacked = (p) => p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
// Qualidade da transmissão (Configurações > Aplicativo), a mesma pra todo mundo que assiste.
const QUALITIES = {
  '1440p60': { fps: 60, maxWidth: 2560, maxHeight: 1440, bitrate: 14_000_000 },
  '1080p60': { fps: 60, maxWidth: 1920, maxHeight: 1080, bitrate: 8_000_000 },
  '1080p30': { fps: 30, maxWidth: 1920, maxHeight: 1080, bitrate: 5_000_000 },
  '720p60': { fps: 60, maxWidth: 1280, maxHeight: 720, bitrate: 5_000_000 },
  '720p30': { fps: 30, maxWidth: 1280, maxHeight: 720, bitrate: 2_500_000 },
};
const DEFAULT_QUALITY = '1080p60';

// O que cada codificador recusou ou aceitou em cada tentativa, numa linha curta (o relatório
// inteiro passa do limite de uma linha do log).
function encoderLine(report) {
  const brief = (e) => (e && typeof e === 'object' ? { name: e.name, out: e.setOutputTypeHR, in: e.setInputTypeHR, tries: e.outputTypeAttempts,
    profile: e.currentOutputType?.profile, gop: e.applicationGop, hrd: e.applicationHrd?.readBufferBytes ?? e.applicationHrd?.error,
    rate: e.rateStateAfterTypes?.rateControlMode?.value, error: e.error } : null);
  const last = Array.isArray(report.encoder?.encoders) ? report.encoder.encoders.map(brief) : [];
  return JSON.stringify({ output: report.output, compatible: Boolean(report.compatible), refusals: report.refusals || [], last });
}

function createGameCapture({ obs, notify, log = () => {}, quality = () => DEFAULT_QUALITY, onMonitor = () => {},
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

  // Som: o da janela (processo do programa) ou o do PC menos o app vira Opus na janela escondida.
  function startAudio(row, sound) {
    if (sound.system) log(__('Som da transmissão: o do PC, sem o do app.'));
    else log(__('Som da transmissão: só o de {name}.', { name: row.name }), __('Som da transmissão: só o de {name}.', { name: '…' }));
    const win = new BrowserWindow({ show: false, width: 200, height: 100, webPreferences: {
      preload: path.join(__dirname, 'game-audio-preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    row.audioWin = win;
    row.audioReady = false;
    const audio = row.audio = createWindowAudio({
      send: (pcm) => { if (row.audioReady && row.audioWin === win && !win.isDestroyed()) win.webContents.send('game-audio:pcm', pcm); },
      log: (message) => log(message),
    });
    const current = () => active === row && row.audioWin === win && !win.isDestroyed();
    win.loadFile(path.join(__dirname, 'pages/game-audio.html')).then(async () => {
      if (!current() || !(sound.system ? audio.startSystem() : audio.start(sound.window))) return;
      const status = await audio.status();
      if (!current()) return;
      if (!status.ok) { log(__('Captura nativa sem som: {error}', { error: status.error || __('indisponível') })); return; }
      win.webContents.send('game-audio:start', { rate: status.rate, channels: status.channels });
    }).catch((e) => log(__('Captura nativa sem som: {error}', { error: e.message })));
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
    if (active?.audioWin?.webContents === event.sender) log(__('Captura nativa: o codificador de som falhou ({error}).', { error: String(error).slice(0, 200) }));
  });

  function stopAudio(row) {
    try { row.audio?.stop(); } catch {}
    try { if (row.audioWin && !row.audioWin.isDestroyed()) row.audioWin.destroy(); } catch {}
    row.audio = null; row.audioWin = null; row.audioReady = false;
  }
  // sound: 'window' (o som do programa da janela), 'system' (o do PC menos o app) ou nada.
  function soundFor(sound, kind, sourceId) {
    if (sound === 'window' && kind !== 'screen' && kind !== 'follow') return { window: sourceId };
    if (sound === 'system') return { system: true };
    return null;
  }
  const sameSound = (a, b) => (a?.system === b?.system) && (a?.window === b?.window);

  function cleanup(row) {
    if (row.cleaned) return;
    row.cleaned = true;
    clearTimeout(row.offerTimer);
    stopAudio(row);
    if (row.session) obs.endSession(row.session);
    if (active === row) active = null;
  }

  function sourceOf({ sourceId, kind, point }) {
    if (kind === 'screen' || kind === 'follow') {
      if (!point || !Number.isSafeInteger(point.x) || !Number.isSafeInteger(point.y)) throw Error(__('A tela não foi encontrada.'));
      return `${kind}:${point.x},${point.y}`;
    }
    const match = /^window:(\d+):/.exec(String(sourceId || ''));
    if (!match || !['game', 'window'].includes(kind)) throw Error(__('Escolha uma janela.'));
    return `${kind}:${match[1]}`;
  }

  // kind: game | window (sourceId "window:<hwnd>:0" do seletor) | screen (point: o centro da
  // tela, em pixels de verdade) | follow (a "Ativa": a tela onde está o mouse; point: onde o
  // mouse está agora). sound: 'window' (o som do programa), 'system' (o do PC menos o app) ou nada.
  // title: o nome que vai escondido para a sala (o dos clipes de quem assiste).
  function start({ sourceId, kind = 'game', point = null, name, sound = null, title = '' }) {
    const source = sourceOf({ sourceId, kind, point });
    if (!available()) throw Error(__('Captura nativa indisponível neste app.'));
    if (!obs.ready()) throw Error(__('Entre na sala para transmitir.'));
    const settings = QUALITIES[quality()] || QUALITIES[DEFAULT_QUALITY];
    stop();
    const child = fork(path.join(__dirname, 'game-capture-host.cjs'), [], {
      execPath: process.execPath, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], serialization: 'advanced' });
    const row = { child, token: crypto.randomUUID(), name: String(name || ''), title: String(title || ''), kind, sourceId, session: null, cleaned: false };
    active = row;
    const tell = (value) => notify({ ...value, token: row.token });
    let stderr = '';
    child.stderr.on('data', (b) => { stderr = (stderr + b).slice(-4096); });
    child.on('error', (e) => { if (!row.cleaned) { tell({ type: 'error', error: e.message }); cleanup(row); } });
    child.on('exit', (code) => {
      if (!row.cleaned && !row.done) tell({ type: 'error', error: __('A captura parou.') + (stderr ? ' ' + stderr.trim().split('\n').at(-1).slice(0, 200) : '') });
      cleanup(row);
    });
    child.on('message', async (msg) => {
      if (!msg || typeof msg !== 'object') return;
      // O relatório do worker vai pro log mesmo depois de parar (é o que diz o que aconteceu).
      if (msg.report?.encoder) log(`${__('Captura nativa')} · ${row.kind}: ${encoderLine(msg.report)}`);
      if (msg.report) log(`${__('Captura nativa')} · ${row.kind} (${msg.type}): ${JSON.stringify({ stage: msg.report.stage, error: msg.report.error, slowestAckMs: msg.report.pipe?.slowestAckMs, slowAcks: msg.report.pipe?.slowAcks, ...msg.report }).slice(0, 4000)}`);
      if (row.cleaned) return;
      if (msg.type === 'offer') {
        try {
          const started = await obs.game(String(msg.sdp || ''), row.kind, row.title);
          if (row.cleaned) { if (started) obs.endSession(started.row.id); return; }
          if (!started) throw Error(__('Já tem uma transmissão pelo OBS ou pela câmera.'));
          row.session = started.row.id;
          child.send({ type: 'answer', sdp: started.answer });
        } catch (e) { row.done = true; tell({ type: 'error', error: e.message }); stop(); }
        return;
      }
      // O gancho não pegou neste jogo: o worker segue pela janela dele. Uma vez por fonte (ele liga
      // de novo a cada mudança de tamanho).
      if (msg.type === 'hook-failed') {
        if (row.hookTold === msg.source) return;
        row.hookTold = msg.source;
        log(__('A captura de jogo não pegou ({stage}): {error} Usando a janela.', { stage: msg.stage || '?', error: errorText(msg.error) || '' }));
        tell({ type: 'hook-failed' });
        return;
      }
      if (msg.type === 'monitor') { if (msg.rect) onMonitor(msg.rect, row.token); return; }
      // A fonte nova entrou no ar: o som e o nome vão junto.
      if (msg.type === 'switched') {
        const next = row.next;
        row.next = null;
        if (next) {
          Object.assign(row, { kind: next.kind, sourceId: next.sourceId, name: next.name, title: next.title });
          if (!sameSound(row.sound, next.sound)) { stopAudio(row); row.sound = next.sound; if (next.sound) startAudio(row, next.sound); else log(__('Transmissão sem som.')); }
        }
        tell({ type: 'switched', name: row.name, kind: row.kind, title: row.title });
        return;
      }
      if (msg.type === 'switch-failed') {
        row.next = null;
        tell({ type: 'switch-failed', error: errorText(msg.error), stage: msg.stage || undefined });
        return;
      }
      if (msg.type === 'live') tell({ type: 'live' });
      else if (msg.type === 'restarting') {
        if (msg.recover) log(__('A captura parou no meio e está religando, tentativa {n}: {error}', { n: msg.recover, error: errorText(msg.error) || '?' }));
        tell({ type: 'restarting' });
      }
      else if (['fallback', 'ended', 'error', 'stopped'].includes(msg.type)) {
        row.done = true;
        tell({ type: msg.type, error: errorText(msg.error), stage: msg.stage || undefined });
        cleanup(row);
      }
    });
    child.send({ type: 'initialize', executable, hookDir, source, ...settings });
    row.sound = soundFor(sound, kind, sourceId);
    if (row.sound) startAudio(row, row.sound);
    else log(__('Transmissão sem som.'));
    return { token: row.token, name: row.name, kind, title: row.title };
  }

  // Outra fonte na transmissão no ar, sem encerrar: a publicação continua a mesma e a fonte
  // antiga só sai quando a nova manda imagem (switched); se a nova não ligar, switch-failed.
  function switchTo({ sourceId, kind = 'game', point = null, name, sound = null, title = '' }) {
    const row = active;
    if (!row || row.cleaned || row.done || !row.child.connected) throw Error(__('Nenhuma transmissão no ar.'));
    const source = sourceOf({ sourceId, kind, point });
    row.next = { kind, sourceId, name: String(name || ''), title: String(title || ''), sound: soundFor(sound, kind, sourceId) };
    row.child.send({ type: 'switch', source });
    return { token: row.token };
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
      return Promise.resolve(new Map(list.map((w) => [w.hwnd, { game: games.test(w.name), reason: games.test(w.name) ? 'fake' : null, path: `C:\\Jogos\\${w.name}.exe` /* i18n-ok */, blocked: null }])));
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

  return { available, start, switchTo, stop, classify, active: () => (active ? { token: active.token, name: active.name, kind: active.kind, sourceId: active.sourceId } : null) };
}

module.exports = { createGameCapture, QUALITIES, DEFAULT_QUALITY };

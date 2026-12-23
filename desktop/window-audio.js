// "Só o som deste programa": na transmissão de uma janela, o som vem só do programa dela
// (veja window-audio-worker.js, que roda num processo separado). Aqui: liga e desliga esse
// processo e repassa o som pra página da sala (send), que troca o som do PC por ele.
require('./shared/i18n'); // __ e __n (textos traduzidos)
const os = require('os');
const path = require('path');
const { fork } = require('child_process');

// Windows 10 2004 (build 19041) ou mais novo; WSS_FAKE_WINDOW_AUDIO nos testes (1: um tom;
// error: finge que o Windows recusou).
const SUPPORTED = ['1', 'error'].includes(process.env.WSS_FAKE_WINDOW_AUDIO)
  || (process.platform === 'win32' && Number(os.release().split('.')[2] || 0) >= 19041);
const READY_TIMEOUT_MS = 6000;
const UNUSED_MS = 15000; // a sala não pediu o som (servidor antigo): para

function createWindowAudio({ send, log = () => {} }) {
  let current = null; // { child, ready: Promise<{ ok, rate, channels } | { error }> }

  function stop() {
    const was = current;
    current = null;
    if (!was) return;
    try { was.child.send({ stop: true }); } catch {}
    setTimeout(() => { try { was.child.kill(); } catch {} }, 1000).unref();
  }

  // sourceId: o id da janela no seletor ("window:<hwnd>:0").
  function start(sourceId) {
    const match = /^window:(\d+):/.exec(String(sourceId || ''));
    if (!match) { stop(); return false; }
    return launch({ hwnd: match[1] });
  }

  // O som do PC inteiro menos o deste processo e dos filhos (o app: a voz da sala não volta).
  function startSystem(excludePid = process.pid) {
    return launch({ excludePid: Number(excludePid) });
  }

  // Só o som deste processo e dos filhos: tudo o que sai do app (o wallpaper reage a ele).
  function startApp(includePid = process.pid) {
    return launch({ includePid: Number(includePid) });
  }

  function launch(target) {
    stop();
    if (!SUPPORTED) return false;
    // Processo Node comum (ELECTRON_RUN_AS_NODE): no utilityProcess do Electron, a ativação do
    // som do programa (COM com retorno de outra thread) derrubava o processo (código 134).
    const child = fork(path.join(__dirname, 'window-audio-worker.js'), [], {
      execPath: process.execPath,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      serialization: 'advanced',
      windowsHide: true,
    });
    child.on('error', () => {});
    const entry = { child, ready: null, asked: false };
    setTimeout(() => { if (current === entry && !entry.asked) stop(); }, UNUSED_MS).unref();
    entry.ready = new Promise((resolve) => {
      const timer = setTimeout(() => {
        resolve({ error: __('o som do programa não respondeu') });
        if (current === entry) stop();
      }, READY_TIMEOUT_MS);
      child.on('message', (msg) => {
        if (current !== entry || !msg) return;
        if (msg.pcm) send(msg.pcm);
        else if (msg.ready) {
          clearTimeout(timer);
          resolve({ ok: true, rate: Number(msg.ready.rate) || 48000, channels: Number(msg.ready.channels) || 2 });
        } else if (msg.reopened) {
          log(__('Som capturado com {holes} falhas em 10 s. Captura refeita {times}×.', { holes: Number(msg.reopened.holes) || 0, times: Number(msg.reopened.times) || 0 }));
        } else if (msg.retry) {
          log(__('A captura do som não foi refeita: {error}', { error: String(msg.retry).slice(0, 200) }));
        } else if (msg.error) {
          clearTimeout(timer);
          log(__('Som só do programa: {String}', { String: String(msg.error).slice(0, 200) }));
          resolve({ error: String(msg.error).slice(0, 200) });
          stop();
        }
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        resolve({ error: __('o processo do som parou ({code})', { code }) });
        if (current === entry) current = null;
      });
    });
    current = entry;
    child.send({ start: target }, () => {});
    return true;
  }

  return {
    supported: SUPPORTED,
    start,
    startSystem,
    startApp,
    stop,
    // Pra página: o som do programa está vindo? { wanted: false } quando não foi pedido.
    async status() {
      if (!current) return { wanted: false };
      current.asked = true;
      return { wanted: true, ...(await current.ready) };
    },
  };
}

module.exports = { createWindowAudio };

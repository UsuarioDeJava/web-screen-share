// "Jogando X" (Windows): de 15 em 15 s, o programa da janela da frente. Se for um jogo (isGame:
// o que o app já conhece ou reconhece pelo seletor), o nome é o título da janela; continua
// "jogando" enquanto aquele programa estiver aberto, mesmo com outra janela na frente.
// onChange({ name } | null, caminho do programa). Fora do Windows: null.
function createGamePresence({ isGame, onChange, interval = 15000 }) {
  if (process.platform !== 'win32') return null;
  let win;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    win = {
      koffi,
      GetForegroundWindow: user32.func('__stdcall', 'GetForegroundWindow', 'uintptr', []),
      GetWindowThreadProcessId: user32.func('__stdcall', 'GetWindowThreadProcessId', 'uint32', ['uintptr', koffi.out(koffi.pointer('uint32'))]),
      GetWindowTextW: user32.func('__stdcall', 'GetWindowTextW', 'int', ['uintptr', 'uint16_t *', 'int']),
      OpenProcess: kernel32.func('__stdcall', 'OpenProcess', 'void *', ['uint32', 'bool', 'uint32']),
      QueryFullProcessImageNameW: kernel32.func('__stdcall', 'QueryFullProcessImageNameW', 'bool', ['void *', 'uint32', 'uint16_t *', koffi.inout(koffi.pointer('uint32'))]),
      GetExitCodeProcess: kernel32.func('__stdcall', 'GetExitCodeProcess', 'bool', ['void *', koffi.out(koffi.pointer('uint32'))]),
      CloseHandle: kernel32.func('__stdcall', 'CloseHandle', 'bool', ['void *']),
    };
  } catch (err) {
    console.error('Jogo em primeiro plano indisponível:', err.message);
    return null;
  }
  const QUERY = 0x1000; // PROCESS_QUERY_LIMITED_INFORMATION
  const STILL_ACTIVE = 259;
  const text16 = (buf, length) => Buffer.from(buf.buffer, buf.byteOffset, length * 2).toString('utf16le');

  function processPath(pid) {
    const handle = win.OpenProcess(QUERY, false, pid);
    if (!handle) return null;
    try {
      const buf = new Uint16Array(1024);
      const size = [buf.length];
      return win.QueryFullProcessImageNameW(handle, 0, buf, size) ? text16(buf, size[0]) : null;
    } finally { win.CloseHandle(handle); }
  }
  function alive(pid) {
    const handle = win.OpenProcess(QUERY, false, pid);
    if (!handle) return false;
    try {
      const code = [0];
      return win.GetExitCodeProcess(handle, code) && code[0] === STILL_ACTIVE;
    } finally { win.CloseHandle(handle); }
  }
  function title(hwnd) {
    const buf = new Uint16Array(256);
    const n = win.GetWindowTextW(hwnd, buf, buf.length);
    return n > 0 ? text16(buf, n).trim() : '';
  }

  let current = null; // { pid, name }
  let busy = false;
  async function poll() {
    if (busy) return;
    busy = true;
    try {
      if (current && !alive(current.pid)) { current = null; onChange(null); }
      const hwnd = Number(win.GetForegroundWindow());
      if (!hwnd) return;
      const pid = [0];
      win.GetWindowThreadProcessId(hwnd, pid);
      if (!pid[0] || pid[0] === process.pid || (current && current.pid === pid[0])) return;
      const path = processPath(pid[0]);
      if (!path || !(await isGame(path, hwnd))) return;
      const name = (title(hwnd) || path.split('\\').pop().replace(/\.exe$/i, '')).slice(0, 40);
      current = { pid: pid[0], name, path };
      onChange({ name }, path);
    } catch (err) {
      console.error('Jogo em primeiro plano:', err.message);
    } finally { busy = false; }
  }
  const timer = setInterval(poll, interval);
  timer.unref?.();
  setTimeout(poll, 3000).unref?.();
  return {
    current: () => (current ? { name: current.name } : null),
    // Marcou "Não é jogo" (Configurações › Atividade): sai na hora, sem esperar fechar.
    recheck(notGame) {
      if (current && notGame(current.path)) { current = null; onChange(null); }
    },
    stop() { clearInterval(timer); },
  };
}
module.exports = { createGamePresence };

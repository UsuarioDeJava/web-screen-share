// Onde está uma janela do Windows (pelo hwnd do seletor, "window:<hwnd>:0"): o retângulo em
// pixels de verdade, ou null (fora do Windows, janela minimizada ou que já fechou). A camada
// das marcações da captura nativa de janela e de jogo abre no monitor dela.
let api = null;
function windowsApi() {
  if (api) return api;
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const RECT = koffi.struct('WssWindowRect', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  api = {
    IsWindow: user32.func('__stdcall', 'IsWindow', 'bool', ['uintptr']),
    IsIconic: user32.func('__stdcall', 'IsIconic', 'bool', ['uintptr']),
    GetWindowRect: user32.func('__stdcall', 'GetWindowRect', 'bool', ['uintptr', koffi.out(koffi.pointer(RECT))]),
  };
  return api;
}

function hwndOf(sourceId) {
  const match = /^window:(\d+):/.exec(String(sourceId || ''));
  return match ? match[1] : null;
}

function windowRect(hwnd, platform = process.platform) {
  if (platform !== 'win32' || !hwnd) return null;
  try {
    const w = windowsApi();
    const handle = Number(hwnd);
    if (!w.IsWindow(handle) || w.IsIconic(handle)) return null;
    const r = {};
    if (!w.GetWindowRect(handle, r)) return null;
    const width = r.right - r.left, height = r.bottom - r.top;
    return width > 0 && height > 0 ? { x: r.left, y: r.top, width, height } : null;
  } catch {
    return null;
  }
}

module.exports = { hwndOf, windowRect };

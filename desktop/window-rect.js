// A janela transmitida (pelo hwnd do seletor, "window:<hwnd>:0"), para a camada das
// marcações ficar só em cima dela, como o overlay do Discord: onde está, se está minimizada
// ou na frente, e a camada logo acima dela (por cima de tudo só quando ela está na frente;
// outra janela na frente dela cobre a camada também).
// - frame: a janela como a captura de janela pega (com a barra de título, sem a sombra);
//   client: só o conteúdo, como a captura de jogo pega.
// Fora do Windows, nada (null). Testes: WSS_FAKE_WINDOW_RECT_FILE, um JSON com
// { x, y, width, height, minimized, foreground, closed } lido a cada pergunta.
const fs = require('fs');

let api = null;
function windowsApi() {
  if (api) return api;
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  const RECT = koffi.struct('WssWindowRect', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  const POINT = koffi.struct('WssWindowPoint', { x: 'int32', y: 'int32' });
  api = {
    IsWindow: user32.func('__stdcall', 'IsWindow', 'bool', ['uintptr']),
    IsIconic: user32.func('__stdcall', 'IsIconic', 'bool', ['uintptr']),
    IsWindowVisible: user32.func('__stdcall', 'IsWindowVisible', 'bool', ['uintptr']),
    GetWindowRect: user32.func('__stdcall', 'GetWindowRect', 'bool', ['uintptr', koffi.out(koffi.pointer(RECT))]),
    GetClientRect: user32.func('__stdcall', 'GetClientRect', 'bool', ['uintptr', koffi.out(koffi.pointer(RECT))]),
    ClientToScreen: user32.func('__stdcall', 'ClientToScreen', 'bool', ['uintptr', koffi.inout(koffi.pointer(POINT))]),
    GetForegroundWindow: user32.func('__stdcall', 'GetForegroundWindow', 'uintptr', []),
    GetAncestor: user32.func('__stdcall', 'GetAncestor', 'uintptr', ['uintptr', 'uint32']),
    GetWindow: user32.func('__stdcall', 'GetWindow', 'uintptr', ['uintptr', 'uint32']),
    GetWindowLongW: user32.func('__stdcall', 'GetWindowLongW', 'int32', ['uintptr', 'int32']),
    SetWindowPos: user32.func('__stdcall', 'SetWindowPos', 'bool', ['uintptr', 'intptr', 'int', 'int', 'int', 'int', 'uint32']),
    DwmGetWindowAttribute: dwmapi.func('__stdcall', 'DwmGetWindowAttribute', 'int32', ['uintptr', 'uint32', koffi.out(koffi.pointer(RECT)), 'uint32']),
    rectSize: koffi.sizeof(RECT),
  };
  return api;
}

const GA_ROOTOWNER = 3;
const GW_HWNDPREV = 3;
const GWL_EXSTYLE = -20;
const WS_EX_TOPMOST = 0x8;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const HWND_TOP = 0, HWND_TOPMOST = -1, HWND_NOTOPMOST = -2;
const SWP_KEEP = 0x0001 | 0x0002 | 0x0010 | 0x0200; // NOSIZE | NOMOVE | NOACTIVATE | NOOWNERZORDER

function fake() {
  const file = process.env.WSS_FAKE_WINDOW_RECT_FILE;
  if (!file) return undefined;
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function hwndOf(sourceId) {
  const match = /^window:(\d+):/.exec(String(sourceId || ''));
  return match ? match[1] : null;
}

// Onde está, em pixels de verdade: { x, y, width, height } ou null.
function windowRect(hwnd, mode = 'frame', platform = process.platform) {
  const f = fake();
  if (f !== undefined) return f && !f.closed && !f.minimized && f.width > 0 && f.height > 0 ? { x: f.x, y: f.y, width: f.width, height: f.height } : null;
  if (platform !== 'win32' || !hwnd) return null;
  try {
    const w = windowsApi();
    const handle = Number(hwnd);
    if (!w.IsWindow(handle) || w.IsIconic(handle)) return null;
    const r = {};
    if (mode === 'client') {
      if (!w.GetClientRect(handle, r)) return null;
      const p = { x: 0, y: 0 };
      if (!w.ClientToScreen(handle, p)) return null;
      return r.right > 0 && r.bottom > 0 ? { x: p.x, y: p.y, width: r.right, height: r.bottom } : null;
    }
    if (w.DwmGetWindowAttribute(handle, DWMWA_EXTENDED_FRAME_BOUNDS, r, w.rectSize) !== 0 && !w.GetWindowRect(handle, r)) return null;
    const width = r.right - r.left, height = r.bottom - r.top;
    return width > 0 && height > 0 ? { x: r.left, y: r.top, width, height } : null;
  } catch {
    return null;
  }
}

// Como ela está: { exists, minimized, foreground } (a da frente conta pela janela dona, para
// um jogo com várias janelas).
function windowState(hwnd, platform = process.platform) {
  const f = fake();
  if (f !== undefined) return { exists: Boolean(f) && !f.closed, minimized: Boolean(f && f.minimized), foreground: f ? f.foreground !== false : false };
  if (platform !== 'win32' || !hwnd) return { exists: false, minimized: false, foreground: false };
  try {
    const w = windowsApi();
    const handle = Number(hwnd);
    if (!w.IsWindow(handle)) return { exists: false, minimized: false, foreground: false };
    const root = (h) => Number(w.GetAncestor(h, GA_ROOTOWNER)) || Number(h);
    const front = Number(w.GetForegroundWindow());
    return { exists: true, minimized: w.IsIconic(handle) || !w.IsWindowVisible(handle), foreground: Boolean(front) && root(front) === root(handle) };
  } catch {
    return { exists: false, minimized: false, foreground: false };
  }
}

// A camada logo acima da janela: por cima de tudo enquanto ela está na frente; senão, logo
// acima dela na ordem das janelas (o que estiver na frente da janela cobre a camada junto).
function keepAbove(overlayHwnd, hwnd, foreground, platform = process.platform) {
  if (fake() !== undefined || platform !== 'win32' || !overlayHwnd || !hwnd) return;
  try {
    const w = windowsApi();
    const overlay = Number(overlayHwnd), target = Number(hwnd);
    const topmost = (w.GetWindowLongW(overlay, GWL_EXSTYLE) & WS_EX_TOPMOST) !== 0;
    if (foreground) {
      if (!topmost) w.SetWindowPos(overlay, HWND_TOPMOST, 0, 0, 0, 0, SWP_KEEP);
      return;
    }
    const above = Number(w.GetWindow(target, GW_HWNDPREV));
    if (!topmost && above === overlay) return;
    if (topmost) w.SetWindowPos(overlay, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_KEEP);
    w.SetWindowPos(overlay, above && above !== overlay ? above : HWND_TOP, 0, 0, 0, 0, SWP_KEEP);
  } catch {}
}

// O HWND de uma janela do Electron (getNativeWindowHandle: os bytes do ponteiro).
function nativeHandle(buffer) {
  if (!buffer || !buffer.length) return 0;
  return buffer.length >= 8 ? Number(buffer.readBigUInt64LE(0)) : buffer.readUInt32LE(0);
}

module.exports = { hwndOf, windowRect, windowState, keepAbove, nativeHandle };

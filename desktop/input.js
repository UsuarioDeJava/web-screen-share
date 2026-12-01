// Mouse e teclado de verdade, pra quem você deixou controlar a sua tela.
// Windows: user32.dll (SetCursorPos, mouse_event, keybd_event) pela koffi, sem compilar
// nada. Linux: xdotool, se estiver instalado. Teclas pela posição física (KeyboardEvent
// .code), então com o mesmo layout dos dois lados (ex.: ABNT2) sai igualzinho.
const { createXdotoolInput } = require('./xdotool-input');

// KeyboardEvent.code -> [scan code (conjunto 1), tecla estendida (prefixo E0)]
const SCAN = {
  Escape: [0x01], Digit1: [0x02], Digit2: [0x03], Digit3: [0x04], Digit4: [0x05], Digit5: [0x06],
  Digit6: [0x07], Digit7: [0x08], Digit8: [0x09], Digit9: [0x0a], Digit0: [0x0b], Minus: [0x0c],
  Equal: [0x0d], Backspace: [0x0e], Tab: [0x0f], KeyQ: [0x10], KeyW: [0x11], KeyE: [0x12],
  KeyR: [0x13], KeyT: [0x14], KeyY: [0x15], KeyU: [0x16], KeyI: [0x17], KeyO: [0x18], KeyP: [0x19],
  BracketLeft: [0x1a], BracketRight: [0x1b], Enter: [0x1c], ControlLeft: [0x1d], KeyA: [0x1e],
  KeyS: [0x1f], KeyD: [0x20], KeyF: [0x21], KeyG: [0x22], KeyH: [0x23], KeyJ: [0x24], KeyK: [0x25],
  KeyL: [0x26], Semicolon: [0x27], Quote: [0x28], Backquote: [0x29], ShiftLeft: [0x2a],
  Backslash: [0x2b], KeyZ: [0x2c], KeyX: [0x2d], KeyC: [0x2e], KeyV: [0x2f], KeyB: [0x30],
  KeyN: [0x31], KeyM: [0x32], Comma: [0x33], Period: [0x34], Slash: [0x35], ShiftRight: [0x36],
  NumpadMultiply: [0x37], AltLeft: [0x38], Space: [0x39], CapsLock: [0x3a], F1: [0x3b], F2: [0x3c],
  F3: [0x3d], F4: [0x3e], F5: [0x3f], F6: [0x40], F7: [0x41], F8: [0x42], F9: [0x43], F10: [0x44],
  NumLock: [0x45], ScrollLock: [0x46], Numpad7: [0x47], Numpad8: [0x48], Numpad9: [0x49],
  NumpadSubtract: [0x4a], Numpad4: [0x4b], Numpad5: [0x4c], Numpad6: [0x4d], NumpadAdd: [0x4e],
  Numpad1: [0x4f], Numpad2: [0x50], Numpad3: [0x51], Numpad0: [0x52], NumpadDecimal: [0x53],
  IntlBackslash: [0x56], F11: [0x57], F12: [0x58], IntlRo: [0x73], NumpadComma: [0x7e],
  NumpadEnter: [0x1c, true], ControlRight: [0x1d, true], NumpadDivide: [0x35, true],
  PrintScreen: [0x37, true], AltRight: [0x38, true], Home: [0x47, true], ArrowUp: [0x48, true],
  PageUp: [0x49, true], ArrowLeft: [0x4b, true], ArrowRight: [0x4d, true], End: [0x4f, true],
  ArrowDown: [0x50, true], PageDown: [0x51, true], Insert: [0x52, true], Delete: [0x53, true],
  MetaLeft: [0x5b, true], MetaRight: [0x5c, true], ContextMenu: [0x5d, true],
  F13: [0x64], F14: [0x65], F15: [0x66], F16: [0x67], F17: [0x68], F18: [0x69], F19: [0x6a],
  F20: [0x6b], F21: [0x6c], F22: [0x6d], F23: [0x6e], F24: [0x76],
  AudioVolumeMute: [0x20, true], AudioVolumeDown: [0x2e, true], AudioVolumeUp: [0x30, true],
  MediaPlayPause: [0x22, true], MediaStop: [0x24, true], MediaTrackNext: [0x19, true],
  MediaTrackPrevious: [0x10, true],
};
SCAN.OSLeft = SCAN.MetaLeft; // nome antigo da tecla do Windows (Firefox)
SCAN.OSRight = SCAN.MetaRight;

// Ao contrário: o código da tecla pela posição (o gancho de teclado do Windows conta assim).
const BY_SCAN = new Map();
for (const [code, [scan, extended]] of Object.entries(SCAN)) {
  const key = `${scan}|${extended ? 1 : 0}`;
  if (!BY_SCAN.has(key)) BY_SCAN.set(key, code);
}
function codeForScan(scan, extended) {
  if (scan === 0x45) return extended ? 'NumLock' : null; // o Windows conta o NumLock como estendido (e o Pause não)
  return BY_SCAN.get(`${scan}|${extended ? 1 : 0}`) || null;
}

// KeyboardEvent.code -> nome da tecla no X11 (xdotool).
const XKEYS = {
  Escape: 'Escape', Minus: 'minus', Equal: 'equal', Backspace: 'BackSpace', Tab: 'Tab',
  BracketLeft: 'bracketleft', BracketRight: 'bracketright', Enter: 'Return', ControlLeft: 'Control_L',
  Semicolon: 'semicolon', Quote: 'apostrophe', Backquote: 'grave', ShiftLeft: 'Shift_L',
  Backslash: 'backslash', Comma: 'comma', Period: 'period', Slash: 'slash', ShiftRight: 'Shift_R',
  NumpadMultiply: 'KP_Multiply', AltLeft: 'Alt_L', Space: 'space', CapsLock: 'Caps_Lock',
  NumLock: 'Num_Lock', ScrollLock: 'Scroll_Lock', NumpadSubtract: 'KP_Subtract', NumpadAdd: 'KP_Add',
  NumpadDecimal: 'KP_Decimal', NumpadEnter: 'KP_Enter', ControlRight: 'Control_R', NumpadDivide: 'KP_Divide',
  PrintScreen: 'Print', AltRight: 'ISO_Level3_Shift', Home: 'Home', ArrowUp: 'Up', PageUp: 'Prior',
  ArrowLeft: 'Left', ArrowRight: 'Right', End: 'End', ArrowDown: 'Down', PageDown: 'Next',
  Insert: 'Insert', Delete: 'Delete', ContextMenu: 'Menu', MetaLeft: 'Super_L', MetaRight: 'Super_R',
  OSLeft: 'Super_L', OSRight: 'Super_R',
  AudioVolumeMute: 'XF86AudioMute', AudioVolumeDown: 'XF86AudioLowerVolume', AudioVolumeUp: 'XF86AudioRaiseVolume',
  MediaPlayPause: 'XF86AudioPlay', MediaStop: 'XF86AudioStop', MediaTrackNext: 'XF86AudioNext',
  MediaTrackPrevious: 'XF86AudioPrev',
};
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') XKEYS[`Key${c}`] = c.toLowerCase();
for (let d = 0; d <= 9; d += 1) {
  XKEYS[`Digit${d}`] = String(d);
  XKEYS[`Numpad${d}`] = `KP_${d}`;
}
for (let f = 1; f <= 24; f += 1) XKEYS[`F${f}`] = `F${f}`;

function windowsInput() {
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const SetCursorPos = user32.func('__stdcall', 'SetCursorPos', 'bool', ['int', 'int']);
  const mouseEvent = user32.func('__stdcall', 'mouse_event', 'void', ['uint32', 'uint32', 'uint32', 'int32', 'uintptr_t']);
  const keybdEvent = user32.func('__stdcall', 'keybd_event', 'void', ['uint8', 'uint8', 'uint32', 'uintptr_t']);
  const getAsyncKeyState = user32.func('__stdcall', 'GetAsyncKeyState', 'short', ['int']);
  // Movimento de mouse de verdade (com sinal), não só "teletransportar" o cursor: jogos e
  // programas que leem o mouse direto (raw input) também veem.
  const mouseMove = user32.func('__stdcall', 'mouse_event', 'void', ['uint32', 'int32', 'int32', 'int32', 'uintptr_t']);
  const getSystemMetrics = user32.func('__stdcall', 'GetSystemMetrics', 'int', ['int']);
  const BUTTONS = [[0x0002, 0x0004], [0x0020, 0x0040], [0x0008, 0x0010]]; // esquerdo, meio, direito
  const MOVE = 0x0001, ABSOLUTE = 0x8000, VIRTUALDESK = 0x4000;
  return {
    // Apontar: posição absoluta na área de trabalho inteira (todas as telas), em 0..65535.
    move: (x, y) => {
      const left = getSystemMetrics(76), top = getSystemMetrics(77), width = getSystemMetrics(78), height = getSystemMetrics(79);
      if (width < 2 || height < 2) return SetCursorPos(Math.round(x), Math.round(y));
      const nx = Math.round(((Math.round(x) - left) * 65535) / (width - 1));
      const ny = Math.round(((Math.round(y) - top) * 65535) / (height - 1));
      mouseMove(MOVE | ABSOLUTE | VIRTUALDESK, Math.max(0, Math.min(65535, nx)), Math.max(0, Math.min(65535, ny)), 0, 0);
    },
    // Jogo: só o quanto andou.
    moveRelative: (dx, dy) => { if (dx || dy) mouseMove(MOVE, dx, dy, 0, 0); },
    button: (button, down) => mouseEvent(BUTTONS[button][down ? 0 : 1], 0, 0, 0, 0),
    wheel: (notches) => mouseEvent(0x0800, 0, 0, Math.round(-notches * 120), 0),
    hwheel: (notches) => mouseEvent(0x1000, 0, 0, Math.round(notches * 120), 0), // MOUSEEVENTF_HWHEEL: + = direita
    key: (code, down) => {
      const [scan, extended] = SCAN[code];
      keybdEvent(0, scan, 0x0008 | (extended ? 0x0001 : 0) | (down ? 0 : 0x0002), 0);
    },
    supports: (code) => Boolean(SCAN[code]),
    // Ctrl+Shift+X apertado agora (lido direto do teclado: vale mesmo se outro programa
    // tiver ficado com o atalho).
    revokeKeysDown: () => [0x11, 0x10, 0x58].every((vk) => getAsyncKeyState(vk) < 0),
    close: () => {},
  };
}

// Guarda o que está apertado pra soltar tudo quando o controle acaba (sem tecla presa).
function createInput({ onFailure = () => {} } = {}) {
  let backend = null;
  try {
    if (process.platform === 'win32') backend = windowsInput();
    else if (process.platform === 'linux') backend = createXdotoolInput({ keyNames: XKEYS, onFailure });
  } catch (err) {
    console.error('Controle remoto indisponível:', err.message);
    backend = null;
  }
  if (!backend) return null;
  const keys = new Set();
  const buttons = new Set();
  return {
    available: () => backend.available ? backend.available() : true,
    settled: backend.settled || Promise.resolve(true),
    move: (x, y) => backend.move(x, y),
    moveRelative: (dx, dy) => backend.moveRelative?.(dx, dy),
    button(button, down) {
      if (![0, 1, 2].includes(button)) return;
      if (down) buttons.add(button);
      else if (!buttons.delete(button)) return;
      backend.button(button, down);
    },
    wheel: (notches) => backend.wheel(Math.max(-10, Math.min(10, notches))),
    hwheel: (notches) => backend.hwheel(Math.max(-10, Math.min(10, notches))),
    key(code, down) {
      if (!backend.supports(code)) return;
      if (down) keys.add(code);
      else if (!keys.delete(code)) return;
      backend.key(code, down);
    },
    releaseDevices(devices) {
      if (backend.releaseDevices) {
        backend.releaseDevices(devices);
        if (devices.keyboard) keys.clear();
        if (devices.mouse) buttons.clear();
        return;
      }
      if (devices.keyboard) for (const code of [...keys]) this.key(code, false);
      if (devices.mouse) for (const button of [...buttons]) this.button(button, false);
    },
    releaseAll() {
      this.releaseDevices({ keyboard: true, mouse: true });
    },
    revokeKeysDown: backend.revokeKeysDown || null,
    close() {
      this.releaseAll();
      backend.close();
    },
  };
}

module.exports = { createInput, codeForScan };

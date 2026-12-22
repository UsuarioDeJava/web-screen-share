// Atalhos: uma tecla (com Ctrl, Alt e Shift) ou um botão do mouse, guardada como texto:
// "Ctrl+Shift+KeyD", "KeyV", "Mouse4". Pela posição da tecla (KeyboardEvent.code), não pela
// letra: vale igual em qualquer layout. Daqui sai o nome para mostrar, o atalho do Electron
// (os globais) e as teclas do Windows (apertar para falar, lido direto do teclado).
// Na página: window.WssKeys; no app: require('./shared/keys').
// No Node (servidor, testes, app), a tradução (__) vem de shared/i18n.js; no navegador ela já carregou.
if (typeof __ === 'undefined' && typeof require === 'function') require('./i18n.js');
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WssKeys = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const MODS = ['Ctrl', 'Alt', 'Shift'];
  // código -> [nome na tela, atalho do Electron, tecla do Windows]
  const KEYS = {};
  for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') KEYS[`Key${c}`] = [c, c, c.charCodeAt(0)];
  for (let d = 0; d <= 9; d += 1) {
    KEYS[`Digit${d}`] = [String(d), String(d), 0x30 + d];
    KEYS[`Numpad${d}`] = [`Num ${d}`, `num${d}`, 0x60 + d];
  }
  for (let f = 1; f <= 24; f += 1) KEYS[`F${f}`] = [`F${f}`, `F${f}`, 0x6f + f];
  Object.assign(KEYS, {
    Space: ['Espaço', 'Space', 0x20], Enter: ['Enter', 'Enter', 0x0d], Tab: ['Tab', 'Tab', 0x09],
    Backquote: ["'", '`', 0xc0], Minus: ['-', '-', 0xbd], Equal: ['=', '=', 0xbb],
    BracketLeft: ['´', '[', 0xdb], BracketRight: ['[', ']', 0xdd], Backslash: [']', '\\', 0xdc],
    Semicolon: ['Ç', ';', 0xba], Quote: ['~', "'", 0xde], Comma: [',', ',', 0xbc], Period: ['.', '.', 0xbe],
    Slash: [';', '/', 0xbf], IntlBackslash: ['\\', null, 0xe2], IntlRo: ['/', null, 0xc1],
    Insert: ['Insert', 'Insert', 0x2d], Delete: ['Del', 'Delete', 0x2e], Home: ['Home', 'Home', 0x24], End: ['End', 'End', 0x23],
    PageUp: ['Page Up', 'PageUp', 0x21], PageDown: ['Page Down', 'PageDown', 0x22],
    ArrowUp: ['↑', 'Up', 0x26], ArrowDown: ['↓', 'Down', 0x28], ArrowLeft: ['←', 'Left', 0x25], ArrowRight: ['→', 'Right', 0x27],
    CapsLock: ['Caps Lock', 'Capslock', 0x14], Pause: ['Pause', null, 0x13], ScrollLock: ['Scroll Lock', 'Scrolllock', 0x91],
    NumpadAdd: ['Num +', 'numadd', 0x6b], NumpadSubtract: ['Num -', 'numsub', 0x6d], NumpadMultiply: ['Num *', 'nummult', 0x6a],
    NumpadDivide: ['Num /', 'numdiv', 0x6f], NumpadDecimal: ['Num ,', 'numdec', 0x6e], NumpadEnter: ['Num Enter', null, 0x0d],
    Mouse3: ['Botão do meio', null, 0x04], Mouse4: ['Mouse 4', null, 0x05], Mouse5: ['Mouse 5', null, 0x06],
  });
  // Os nomes que mudam com a língua (WssI18n.keys, na hora de mostrar).
  void [__k('Espaço'), __k('Botão do meio'), __k('Ctrl'), __k('Shift'), __k('Del'), __k('Esc')];
  const MOD_VK = { Ctrl: 0x11, Alt: 0x12, Shift: 0x10 };
  const MOUSE = { 1: 'Mouse3', 3: 'Mouse4', 4: 'Mouse5' };

  function parse(binding) {
    if (typeof binding !== 'string' || binding.length > 40) return null;
    const parts = binding.split('+');
    const code = parts.pop();
    if (!Object.hasOwn(KEYS, code)) return null;
    // Os modificadores na ordem certa e sem repetir.
    let last = -1;
    for (const mod of parts) {
      const at = MODS.indexOf(mod);
      if (at <= last) return null;
      last = at;
    }
    return { code, ctrl: parts.includes('Ctrl'), alt: parts.includes('Alt'), shift: parts.includes('Shift'), mouse: code.startsWith('Mouse') };
  }
  const valid = (binding) => parse(binding) !== null;
  const make = ({ ctrl, alt, shift, code }) => [ctrl && 'Ctrl', alt && 'Alt', shift && 'Shift', code].filter(Boolean).join('+');

  // Do teclado: null só com um modificador apertado (ainda falta a tecla).
  function fromEvent(e) {
    if (!e || !Object.hasOwn(KEYS, e.code)) return null;
    return make({ ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, shift: e.shiftKey, code: e.code });
  }
  // Do mouse: o botão do meio e os dois de lado (o esquerdo e o direito, não).
  function fromMouse(e) {
    const code = e && MOUSE[e.button];
    return code ? make({ ctrl: e.ctrlKey || e.metaKey, alt: e.altKey, shift: e.shiftKey, code }) : null;
  }
  // layout: o mapa do teclado da pessoa (navigator.keyboard.getLayoutMap()), quando der: a
  // tecla aparece com o que está escrito nela (Ç, ´, ~ num ABNT2).
  // text: o nome sem traduzir (o app guarda assim; a página traduz ao mostrar).
  const label = (binding, layout = null) => WssI18n.keys(text(binding, layout));
  function text(binding, layout = null) {
    const key = parse(binding);
    if (!key) return '';
    const printed = !key.mouse && /^(Key|Digit|Backquote|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash|Intl)/.test(key.code)
      ? layout?.get?.(key.code) : null;
    const name = printed && printed.trim() ? printed.toUpperCase() : KEYS[key.code][0];
    return [key.ctrl && 'Ctrl', key.alt && 'Alt', key.shift && 'Shift', name].filter(Boolean).join('+');
  }
  // Atalho do Electron (globalShortcut). null: essa tecla não serve para atalho global.
  function accelerator(binding) {
    const key = parse(binding);
    const name = key && KEYS[key.code][1];
    if (!name) return null;
    return [key.ctrl && 'CommandOrControl', key.alt && 'Alt', key.shift && 'Shift', name].filter(Boolean).join('+');
  }
  // Teclas do Windows (GetAsyncKeyState): os modificadores e a tecla.
  function virtualKeys(binding) {
    const key = parse(binding);
    if (!key) return [];
    return [...MODS.filter((m) => key[m.toLowerCase()]).map((m) => MOD_VK[m]), KEYS[key.code][2]];
  }
  // Um atalho global pega a tecla de todos os programas: precisa de Ctrl ou Alt (ou ser uma F).
  const globalSafe = (binding) => {
    const key = parse(binding);
    return Boolean(key && !key.mouse && accelerator(binding) && (key.ctrl || key.alt || /^F\d+$/.test(key.code)));
  };
  // A tecla do evento é essa (para o apertar para falar: a tecla sozinha, sem conferir os
  // modificadores, que podem estar apertados no jogo).
  const sameKey = (binding, code) => parse(binding)?.code === code;

  return { parse, valid, fromEvent, fromMouse, label, text, accelerator, virtualKeys, globalSafe, sameKey };
}));

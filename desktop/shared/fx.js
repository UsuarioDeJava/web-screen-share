// Estilos do mouse e das marcações: modelo da setinha, tamanho, efeito, rastro, animação
// do clique, estilo e som do ping (Alt + clique) e pincel (Alt + arrastar). Cada pessoa escolhe o seu no perfil e todo mundo vê igual: na sala (os
// quadros), na tela de verdade de quem transmite (a camada do app) e na prévia.
//
// Um arquivo só (desktop/shared/fx.js): o servidor entrega pra sala em /js/fx.js e o app
// usa direto (camada na tela e Configurações). Nada aqui depende da página: só desenha no
// elemento recebido.
// No Node (servidor, testes, app), a tradução (__) vem de shared/i18n.js; no navegador ela já carregou.
if (typeof __ === 'undefined' && typeof require === 'function') require('./i18n.js');
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';

  // ---------- catálogo ----------

  // Setinhas num quadrado 24×24. hot: a ponta (onde o clique cai). badge: onde fica a
  // bolinha com a foto (em relação à ponta, na mesma escala de 24).
  // Camadas: fill/stroke 'c' = a cor da pessoa, 'w' = branco, ou uma cor fixa.
  const SKINS = {
    classic: {
      label: __('Clássica'), hot: [4, 2.5], badge: [14.5, 16],
      layers: [{ d: 'M4 2.5 19.5 13l-7 1.2-3.6 6.3z', fill: 'c', stroke: 'w', width: 1.6 }],
    },
    os: {
      label: __('Do PC'), hot: [4, 2], badge: [11, 18],
      layers: [{ d: 'M4 2v16.5l4.3-4.1 3 6.6 2.8-1.3-3-6.4H17z', fill: 'c', stroke: 'w', width: 1.5 }],
    },
    pixel: {
      label: __('Pixel'), hot: [4, 2], badge: [12, 18],
      layers: [{ d: 'M4 2h2v2h2v2h2v2h2v2h2v2h2v2h2v2h-4v2h2v4h-2v2h-2v-4h-2v-2h-2v2H4z', fill: 'c', stroke: 'w', width: 1.4, crisp: true }],
    },
    hand: {
      label: __('Mãozinha'), hot: [9, 2], badge: [7, 18],
      layers: [{ d: 'M9 2a1.5 1.5 0 0 1 1.5 1.5V10a1.4 1.4 0 0 1 2.8.2v.3a1.4 1.4 0 0 1 2.8.3v.6a1.4 1.4 0 0 1 2.8.4V16c0 3-2 5.5-5 5.5h-2.4c-1.6 0-3-.8-3.9-2.1L4 14.6a1.4 1.4 0 0 1 2.1-1.8l1.4 1.4V3.5A1.5 1.5 0 0 1 9 2z', fill: 'c', stroke: 'w', width: 1.4 }],
    },
    cross: {
      label: __('Mira'), hot: [12, 12], badge: [7, 7],
      layers: [
        { d: 'M12 2.5v6M12 15.5v6M2.5 12h6M15.5 12h6M12 6a6 6 0 1 0 0 12 6 6 0 1 0 0-12z', fill: 'none', stroke: 'w', width: 4.4 },
        { d: 'M12 2.5v6M12 15.5v6M2.5 12h6M15.5 12h6M12 6a6 6 0 1 0 0 12 6 6 0 1 0 0-12z', fill: 'none', stroke: 'c', width: 2.2 },
        { d: 'M12 10.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 1 0 0-2.8z', fill: 'c', stroke: 'w', width: 1 },
      ],
    },
    pen: {
      label: __('Lápis'), hot: [3, 3], badge: [13, 13],
      layers: [
        { d: 'M3 3l5.2 1.6 12.3 12.3-3.6 3.6L4.6 8.2z', fill: 'c', stroke: 'w', width: 1.4 },
        { d: 'M3 3l5.2 1.6-3.6 3.6z', fill: '#f3d3a1', stroke: 'w', width: 1 },
        { d: 'M3 3l2.1.65-1.45 1.45z', fill: '#2b2b33' },
        { d: 'M18 14.4 14.4 18', fill: 'none', stroke: 'w', width: 1.4 },
      ],
    },
    sword: {
      label: __('Espadinha'), hot: [3, 3], badge: [13, 13],
      layers: [
        { d: 'M3 3l6.4 1.3 7 7-5.1 5.1-7-7z', fill: '#e3e9f5', stroke: 'w', width: 1.2 },
        { d: 'M3 3l6.4 1.3 4.6 4.6-5.1 5.1-4.6-4.6z', fill: '#c3ccdd' },
        { d: 'M18.4 9.6 9.6 18.4', fill: 'none', stroke: 'w', width: 4.4 },
        { d: 'M18.4 9.6 9.6 18.4', fill: 'none', stroke: 'c', width: 2.6 },
        { d: 'M14.6 14.6 19.4 19.4', fill: 'none', stroke: 'w', width: 4.2 },
        { d: 'M14.6 14.6 19.4 19.4', fill: 'none', stroke: '#6b4a2b', width: 2.4 },
        { d: 'M20.4 18.6a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 1 0 0-3.6z', fill: 'c', stroke: 'w', width: 1 },
      ],
    },
    wand: {
      label: __('Varinha'), hot: [6.5, 6.5], badge: [10, 10],
      layers: [
        { d: 'M9.2 9.2 21 21', fill: 'none', stroke: 'w', width: 4 },
        { d: 'M9.2 9.2 21 21', fill: 'none', stroke: 'c', width: 2.2 },
        { d: 'M6.5 1.3l1.29 3.42 3.66.17-2.86 2.29.97 3.53L6.5 8.7l-3.06 2.01.97-3.53-2.86-2.29 3.66-.17z', fill: '#ffd23f', stroke: 'w', width: 1.2 },
      ],
    },
  };

  // Mais setinhas. rot: girar o desenho (graus, em volta do centro); hot já é a ponta girada.
  Object.assign(SKINS, {
    rocket: {
      label: __('Foguete'), hot: [4.6, 4.6], badge: [13, 13], rot: -45,
      layers: [
        { d: 'M9.4 17.4 12 22.6l2.6-5.2z', fill: '#ffb02e', stroke: '#ff5b24', width: 1 },
        { d: 'M8 12.6 4.6 16.4V19L8 17.2zM16 12.6l3.4 3.8V19L16 17.2z', fill: 'c', stroke: 'w', width: 1.2 },
        { d: 'M12 1.5c3.4 2.4 4.4 6.4 4 11.4v4.4H8v-4.4C7.6 7.9 8.6 3.9 12 1.5z', fill: 'w', stroke: 'c', width: 1.4 },
        { d: 'M12 7a2 2 0 1 0 0 4 2 2 0 1 0 0-4z', fill: 'c', stroke: 'w', width: 1 },
      ],
    },
    plane: {
      label: __('Aviãozinho'), hot: [3, 3], badge: [14, 14],
      layers: [
        { d: 'M3 3 21 10l-8.5 2.5L10 21z', fill: 'c', stroke: 'w', width: 1.5 },
        { d: 'M3 3l9.5 9.5L10 21z', fill: 'rgba(255,255,255,0.38)' },
        { d: 'M3 3l9.5 9.5', fill: 'none', stroke: 'w', width: 1 },
      ],
    },
    paw: {
      label: __('Patinha'), hot: [12, 4.4], badge: [6, 13],
      layers: [{
        d: __('M12 11.2c3 0 5.4 2.2 5.4 4.8 0 2.2-1.9 3.4-3.6 3.4-.8 0-1.2-.4-1.8-.4s-1 .4-1.8.4c-1.7 0-3.6-1.2-3.6-3.4 0-2.6 2.4-4.8 5.4-4.8zM4.6 9.6a2 2.4 0 1 0 4 0 2 2.4 0 1 0-4 0zM8 6.4a2.1 2.5 0 1 0 4.2 0 2.1 2.5 0 1 0-4.2 0zM11.8 6.4a2.1 2.5 0 1 0 4.2 0 2.1 2.5 0 1 0-4.2 0zM15.4 9.6a2 2.4 0 1 0 4 0 2 2.4 0 1 0-4 0z'),
        fill: 'c', stroke: 'w', width: 1.3,
      }],
    },
    ghost: {
      label: __('Fantasminha'), hot: [12, 3], badge: [7, 15],
      layers: [
        { d: 'M12 3c-4.6 0-7 3.6-7 8v9l2.4-2 2.4 2 2.2-2 2.2 2 2.4-2 2.4 2v-9c0-4.4-2.4-8-7-8z', fill: 'w', stroke: 'c', width: 1.6 },
        { d: __('M9.6 9.2a1.3 1.7 0 1 0 0 3.4 1.3 1.7 0 1 0 0-3.4zM14.4 9.2a1.3 1.7 0 1 0 0 3.4 1.3 1.7 0 1 0 0-3.4z'), fill: '#1d1f2b' },
      ],
    },
    heart: {
      label: __('Coração'), hot: [6.7, 6.7], badge: [12, 12], rot: 135,
      layers: [{ d: 'M12 19.5s-7.5-5-7.5-9.9c0-2.4 1.9-4.1 4-4.1 1.6 0 2.8.9 3.5 2.1.7-1.2 1.9-2.1 3.5-2.1 2.1 0 4 1.7 4 4.1 0 4.9-7.5 9.9-7.5 9.9z', fill: 'c', stroke: 'w', width: 1.6 }],
    },
    star: {
      label: __('Estrela'), hot: [12, 2], badge: [8, 15],
      layers: [{ d: 'M12 2l2.47 6.6 7.04.31-5.52 4.39 1.89 6.79L12 16.2l-5.88 3.89 1.89-6.79-5.52-4.39 7.04-.31z', fill: 'c', stroke: 'w', width: 1.5 }],
    },
  });

  const SIZES = { s: { label: __('Pequena'), px: 20 }, m: { label: __('Média'), px: 26 }, l: { label: __('Grande'), px: 34 }, xl: { label: __('Enorme'), px: 44 } };

  // Na chamada de voz, o mouse de quem está falando reage ao volume (pros outros: o seu
  // próprio mouse é o do sistema e não anima).
  const VOICES = {
    grow: __('Crescer'), pulse: __('Pulsar'), jelly: __('Gelatina'), stretch: __('Esticar'), bounce: __('Pular'), tilt: __('Inclinar'),
    spin: __('Girar'), shake: __('Tremer'), glow: __('Brilhar'), light: __('Clarear'), waves: __('Ondas'), none: __('Nenhuma'),
  };
  const AURAS = { none: __('Nenhum'), glow: __('Brilho'), rainbow: __('Arco-íris'), pulse: __('Pulsando'), bounce: __('Pulinho'), wiggle: __('Balançando'), twinkle: __('Estrelinhas') };
  const TRAILS = { none: __('Nenhum'), sparkles: __('Brilhinhos'), rainbow: __('Arco-íris'), hearts: __('Corações'), bubbles: __('Bolhas'), fire: __('Fogo'), snow: __('Neve'), notes: __('Notas musicais'), smoke: __('Fumaça'), pixels: __('Pixels') };
  const CLICKS = { mouse: __('Mini mouse'), ripple: __('Ondinha'), stars: __('Estrelinhas'), hearts: __('Corações'), confetti: __('Confete'), rays: __('Raios'), boom: __('Explosão'), pop: __('Quadrinhos'), none: __('Nenhuma') };
  const PINGS = { classic: __('Clássico'), target: __('Alvo'), alert: __('Alerta'), arrow: __('Seta caindo'), pin: __('Alfinete'), flag: __('Bandeira'), emoji: __('Emoji'), image: __('Imagem própria') };
  const EMOJIS = {
    eyes: '👀', target: '🎯', fire: '🔥', star: '⭐', boom: '💥', heart: '❤️', laugh: '😂', point: '👉', party: '🎉', skull: '💀',
    question: '❓', check: '✅', cross: '❌', warning: '⚠️', money: '💰', ghost: '👻', cool: '😎', think: '🤔', rocket: '🚀', clap: '👏', gift: '🎁', tree: '🎄',
  };
  // A imagem do ping: onde fica em volta do ponto (px, o ponto é 0,0), o tamanho (o lado maior,
  // px), a rotação (graus), a animação e o anel no ponto.
  const PING_ANIMS = { hop: __('Pular'), pop: __('Surgir'), bounce: __('Quicar'), drop: __('Cair'), spin: __('Girar'), pulse: __('Pulsar'), swing: __('Balançar'), shake: __('Tremer'), float: __('Flutuar'), zoom: __('Zoom'), none: __('Nenhuma') };
  const PING_RINGS = { on: __('Com anel'), off: __('Sem anel') };
  const PING_PLACE = Object.freeze({ pingX: 0, pingY: -34, pingSize: 44, pingRot: 0, pingAnim: 'hop', pingRing: 'on' });
  const PING_LIMITS = Object.freeze({ pingX: [-150, 150], pingY: [-150, 150], pingSize: [16, 160], pingRot: [-180, 180] });
  const PING_SOUNDS = { classic: __('Clássico'), pop: __('Pop'), bell: __('Sininho'), boing: __('Boing'), whistle: __('Apito'), coin: __('Moedinha'), laser: __('Laser'), none: __('Sem som') };
  const BRUSHES = { normal: __('Normal'), neon: __('Neon'), outline: __('Contorno'), dashed: __('Tracejado'), chalk: __('Pontilhado'), marker: 'Marca-texto', rainbow: __('Arco-íris'), glitter: __('Purpurina'), fade: __('Rastro que some') };
  const WIDTHS = { s: { label: __('Fina'), k: 0.6 }, m: { label: __('Média'), k: 1 }, l: { label: __('Grossa'), k: 1.8 } };
  // Contorno da setinha e da bolinha: branco, preto ou uma cor (rrggbb, sem #).
  const OUTLINES = { w: { label: __('Branco'), hex: '#ffffff' }, k: { label: __('Preto'), hex: '#15161d' } };
  const OUTLINE_COLORS = ['ffd23f', 'ff8a3d', 'ff4d5e', 'ff5fa2', 'b15cff', '7c5cff', '2fc2ff', '3ee07f'];
  const outlineHex = (value) => (OUTLINES[value] ? OUTLINES[value].hex : /^[0-9a-f]{6}$/i.test(value || '') ? `#${value.toLowerCase()}` : '#ffffff');

  const DEFAULTS = Object.freeze({
    skin: 'classic', size: 'm', aura: 'none', trail: 'none',
    click: 'mouse', ping: 'classic', emoji: 'eyes', pingSound: 'classic', brush: 'normal', width: 'm',
    outline: 'w', hx: 0, hy: 0, voice: 'grow',
  });
  const CHOICES = {
    size: SIZES, aura: AURAS, voice: VOICES, trail: TRAILS, click: CLICKS,
    ping: PINGS, emoji: EMOJIS, pingSound: PING_SOUNDS, brush: BRUSHES, width: WIDTHS,
  };
  // Opções que saíram (eram repetidas): quem tinha escolhido fica com a parecida.
  const ALIASES = { skin: { round: 'classic' }, trail: { dots: 'pixels' }, ping: { pulse: 'classic' }, brush: { arrow: 'normal' } };

  // Pacotes prontos: tudo combinando, de uma vez.
  const PACKS = {
    classic: { label: __('Clássico'), style: {} },
    neon: { label: __('Neon'), style: { skin: 'os', aura: 'glow', trail: 'bubbles', click: 'rays', ping: 'target', pingSound: 'laser', brush: 'neon', outline: 'k' } },
    cute: { label: __('Fofura'), style: { skin: 'heart', trail: 'hearts', click: 'hearts', ping: 'emoji', emoji: 'heart', pingSound: 'bell', brush: 'marker' } },
    royal: { label: __('Realeza'), style: { aura: 'glow', trail: 'sparkles', click: 'confetti', ping: 'alert', pingSound: 'bell', brush: 'rainbow', outline: 'ffd23f' } },
    retro: { label: __('Retrô'), style: { skin: 'pixel', size: 'l', trail: 'pixels', click: 'pop', ping: 'arrow', pingSound: 'coin', brush: 'dashed', width: 'l' } },
    party: { label: __('Festa'), style: { skin: 'wand', aura: 'rainbow', trail: 'rainbow', click: 'confetti', ping: 'emoji', emoji: 'party', pingSound: 'whistle', brush: 'rainbow' } },
    wizard: { label: __('Mago'), style: { skin: 'wand', aura: 'twinkle', trail: 'sparkles', click: 'rays', ping: 'emoji', emoji: 'star', pingSound: 'bell', brush: 'glitter', outline: 'b15cff' } },
    adventure: { label: __('Aventura'), style: { skin: 'sword', trail: 'fire', click: 'boom', ping: 'flag', pingSound: 'boing', brush: 'chalk' } },
    pirate: { label: __('Pirata'), style: { skin: 'sword', trail: 'smoke', click: 'boom', ping: 'flag', pingSound: 'coin', brush: 'chalk', outline: 'k' } },
    space: { label: __('Espacial'), style: { skin: 'rocket', size: 'l', aura: 'glow', trail: 'fire', click: 'rays', ping: 'pin', pingSound: 'laser', brush: 'neon' } },
    xmas: { label: __('Natal'), style: { trail: 'snow', click: 'confetti', ping: 'emoji', emoji: 'gift', pingSound: 'bell', brush: 'rainbow', outline: 'ff4d5e' } },
    angel: { label: __('Anjinho'), style: { aura: 'glow', trail: 'bubbles', click: 'ripple', ping: 'pin', pingSound: 'bell', brush: 'fade' } },
    devil: { label: __('Diabinho'), style: { aura: 'pulse', trail: 'fire', click: 'stars', ping: 'emoji', emoji: 'skull', pingSound: 'pop', brush: 'neon', outline: 'k' } },
    spooky: { label: __('Assombrado'), style: { skin: 'ghost', aura: 'wiggle', trail: 'smoke', click: 'pop', ping: 'emoji', emoji: 'ghost', pingSound: 'whistle', brush: 'fade' } },
    kitty: { label: __('Gatinho'), style: { skin: 'paw', aura: 'bounce', trail: 'hearts', click: 'hearts', ping: 'emoji', emoji: 'heart', pingSound: 'pop', brush: 'marker', outline: 'ff5fa2' } },
    alien: { label: __('Alienígena'), style: { skin: 'hand', aura: 'glow', trail: 'bubbles', click: 'ripple', ping: 'target', pingSound: 'whistle', brush: 'fade' } },
  };

  // Imagens próprias (setinha e ping): só o endereço das fotos do servidor (/avatar/hash),
  // relativo ou completo (a camada do app recebe completo).
  const IMAGE_URL = /^(https?:\/\/[^\s"'()<>\\]+)?\/avatar\/[a-f0-9]{32}$/;
  const percent = (v) => {
    const n = typeof v === 'string' && /^\d{1,3}$/.test(v) ? Number(v) : v;
    return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
  };

  // Qualquer coisa que chegar (do servidor, do armazenamento) vira um estilo válido.
  function normalize(raw) {
    const style = { ...DEFAULTS };
    if (!raw || typeof raw !== 'object') return style;
    const pick = (key, options) => {
      let value = raw[key];
      if (ALIASES[key] && Object.prototype.hasOwnProperty.call(ALIASES[key], value)) value = ALIASES[key][value];
      if (typeof value === 'string' && Object.prototype.hasOwnProperty.call(options, value)) style[key] = value;
    };
    pick('skin', { ...SKINS, custom: true });
    for (const [key, options] of Object.entries(CHOICES)) pick(key, options);
    if (typeof raw.outline === 'string' && (OUTLINES[raw.outline] || /^[0-9a-f]{6}$/i.test(raw.outline))) style.outline = raw.outline.toLowerCase();
    for (const key of ['hx', 'hy']) {
      const n = percent(raw[key]);
      if (n !== null) style[key] = n;
    }
    for (const key of ['img', 'pingImg']) {
      if (typeof raw[key] === 'string' && IMAGE_URL.test(raw[key])) style[key] = raw[key];
    }
    Object.assign(style, pingPlace(raw));
    // Sem a imagem (ainda não chegou, ou foi tirada): a setinha/o ping normal.
    if (style.skin === 'custom' && !style.img && raw.keepCustom !== true) style.skin = 'classic';
    if (style.ping === 'image' && !style.pingImg && raw.keepCustom !== true) style.ping = 'emoji';
    return style;
  }

  // Só o lugar da imagem do ping (o que não vier certo fica no padrão).
  function pingPlace(raw) {
    const out = { ...PING_PLACE };
    if (!raw || typeof raw !== 'object') return out;
    for (const [key, [min, max]] of Object.entries(PING_LIMITS)) {
      const n = typeof raw[key] === 'string' && /^-?\d{1,4}$/.test(raw[key]) ? Number(raw[key]) : raw[key];
      if (Number.isInteger(n) && n >= min && n <= max) out[key] = n;
    }
    if (typeof raw.pingAnim === 'string' && Object.hasOwn(PING_ANIMS, raw.pingAnim)) out.pingAnim = raw.pingAnim;
    if (typeof raw.pingRing === 'string' && Object.hasOwn(PING_RINGS, raw.pingRing)) out.pingRing = raw.pingRing;
    return out;
  }

  const isDefault = (style) => Object.keys(DEFAULTS).every((key) => style[key] === DEFAULTS[key]);

  // ---------- reação à voz ----------

  // O volume (0 a 1) vai numa variável CSS do mouse; o efeito escolhido (wfx-voice-*) usa.
  function setVoice(node, value) {
    const v = Math.max(0, Math.min(1, Number(value) || 0));
    if (v < 0.005) node.style.removeProperty('--wfx-voice');
    else node.style.setProperty('--wfx-voice', v.toFixed(3));
  }
  // audioLevel do WebRTC (0 a 1, linear) -> 0 a 1 do efeito: fala normal fica no meio.
  const voiceLevel = (audioLevel) => Math.max(0, Math.min(1, Math.sqrt(Math.max(0, (Number(audioLevel) || 0) - 0.015) / 0.35)));
  // Os volumes chegam umas 15 vezes por segundo; aqui eles viram movimento suave (sobe
  // rápido, desce devagar), a cada quadro, só enquanto alguém está falando.
  function createVoiceSmoother(apply) {
    const targets = new Map();
    const current = new Map();
    let raf = 0;
    const frame = () => {
      raf = 0;
      let busy = false;
      for (const id of new Set([...targets.keys(), ...current.keys()])) {
        const target = targets.get(id) || 0;
        const now = current.get(id) || 0;
        const next = now + (target - now) * (target > now ? 0.55 : 0.18);
        if (next < 0.004 && target === 0) { current.delete(id); targets.delete(id); apply(id, 0); continue; }
        current.set(id, next);
        apply(id, next);
        busy = true;
      }
      if (busy) raf = requestAnimationFrame(frame);
    };
    return {
      set(levels) {
        for (const id of targets.keys()) if (!(id in levels)) targets.set(id, 0);
        for (const [id, v] of Object.entries(levels)) targets.set(id, Math.max(0, Math.min(1, Number(v) || 0)));
        if (!raf) raf = requestAnimationFrame(frame);
      },
      value: (id) => current.get(id) || 0,
    };
  }

  // ---------- setinha ----------

  const paint = (value, outline = '#ffffff') => (value === 'c' ? 'currentColor' : value === 'w' ? outline : value || 'none');
  const skinOf = (style) => SKINS[style.skin] || SKINS.classic;

  // Atributos de desenho (não "style" no HTML): as páginas do app têm CSP que bloqueia
  // style escrito no HTML. outline: a cor do contorno (as partes brancas do desenho).
  function skinMarkup(id, extraClass = '', outline = '#ffffff') {
    const skin = SKINS[id] || SKINS.classic;
    const paths = skin.layers.map((layer) => `<path d="${layer.d}" fill="${paint(layer.fill, outline)}" stroke="${layer.stroke ? paint(layer.stroke, outline) : 'none'}" stroke-width="${layer.width || 0}" stroke-linejoin="round" stroke-linecap="round"${layer.crisp ? ' shape-rendering="crispEdges"' : ''}/>`);
    const body = skin.rot ? `<g transform="rotate(${skin.rot} 12 12)">${paths.join('')}</g>` : paths.join('');
    return `<svg class="wfx-arrow${extraClass ? ` ${extraClass}` : ''}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
  }

  function fromMarkup(markup) {
    const holder = document.createElement('div');
    holder.innerHTML = markup;
    return holder.firstElementChild;
  }

  // Imagem própria: o tamanho (o lado maior) em cada tamanho escolhido. A ponta (hx, hy) é
  // em % da imagem; a bolinha se apoia no quadrado da imagem.
  const CUSTOM_PX = { s: 24, m: 32, l: 44, xl: 56 };
  const imageSizes = new Map(); // endereço -> [largura, altura] (quando já carregou)
  function customBox(style, scale = 1, size = null) {
    const side = CUSTOM_PX[style.size] * scale;
    const natural = size || imageSizes.get(style.img);
    const ratio = natural ? natural[0] / natural[1] : 1;
    const w = ratio >= 1 ? side : side * ratio;
    const h = ratio >= 1 ? side / ratio : side;
    return { w, h, hotX: (style.hx / 100) * w, hotY: (style.hy / 100) * h };
  }

  // Aplica o estilo num mouse já montado (um elemento sem tamanho, na ponta do mouse,
  // com a bolinha .cursor-badge dentro). arrow: false quando a setinha é o cursor do
  // sistema (o seu próprio mouse) e aqui só vão a bolinha e o efeito. scale: a camada do
  // app, na tela de verdade, desenha um pouco menor.
  function applyCursor(node, rawStyle, { arrow = true, scale = 1 } = {}) {
    const style = normalize(rawStyle);
    const custom = style.skin === 'custom';
    const skin = skinOf(style);
    const size = SIZES[style.size].px * scale;
    const k = size / 24;
    const outline = outlineHex(style.outline);
    node.classList.add('wfx-cursor');
    for (const cls of [...node.classList]) {
      if (/^wfx-(aura|skin|size|voice)-/.test(cls)) node.classList.remove(cls);
    }
    node.classList.add(`wfx-aura-${style.aura}`, `wfx-skin-${style.skin}`, `wfx-size-${style.size}`, `wfx-voice-${style.voice}`);
    node.style.setProperty('--o', outline);
    // Onde fica a bolinha, em relação à ponta.
    let badgeAt;
    let shape; // { left, top, width, height, origin } do desenho (setinha ou imagem)
    if (custom) {
      const box = customBox(style, scale);
      shape = { left: -box.hotX, top: -box.hotY, width: box.w, height: box.h };
      badgeAt = [box.w - box.hotX - 6 * scale, box.h - box.hotY - 6 * scale];
      // Ainda sem o tamanho da imagem: ajeita quando ela carregar.
      if (!imageSizes.has(style.img)) {
        const probe = new Image();
        probe.onload = () => {
          imageSizes.set(style.img, [probe.naturalWidth || 1, probe.naturalHeight || 1]);
          if (node.isConnected) applyCursor(node, style, { arrow, scale });
        };
        probe.src = style.img;
      }
    } else {
      shape = { left: -skin.hot[0] * k, top: -skin.hot[1] * k, width: size, height: size };
      badgeAt = [skin.badge[0] * k, skin.badge[1] * k];
    }
    // A setinha (troca a original, se tiver), ou a imagem própria.
    for (const old of node.querySelectorAll(':scope > svg:not(.wfx-arrow)')) old.remove();
    let drawn = node.querySelector(':scope > .wfx-arrow');
    const key = custom ? `img|${style.img}` : `${style.skin}|${outline}`;
    if (!arrow) {
      if (drawn) drawn.remove();
    } else {
      if (!drawn || drawn.dataset.key !== key) {
        if (drawn) drawn.remove();
        if (custom) {
          drawn = document.createElement('img');
          drawn.className = 'wfx-arrow wfx-arrow-img';
          drawn.alt = '';
          drawn.draggable = false;
          drawn.src = style.img;
        } else drawn = fromMarkup(skinMarkup(style.skin, '', outline));
        drawn.dataset.key = key;
        drawn.dataset.skin = style.skin;
        node.prepend(drawn);
      }
      drawn.style.width = `${shape.width}px`;
      drawn.style.height = `${shape.height}px`;
      drawn.style.left = `${shape.left}px`;
      drawn.style.top = `${shape.top}px`;
      drawn.style.transformOrigin = `${-shape.left}px ${-shape.top}px`;
    }
    // A bolinha com a foto: no lugar certo pra cada setinha, com a borda no contorno.
    const badge = node.querySelector(':scope > .cursor-badge');
    const [bx, by] = badgeAt;
    if (badge) {
      badge.style.left = `${bx}px`;
      badge.style.top = `${by}px`;
      badge.style.borderColor = outline;
    }
    // Estrelinhas piscando em volta (efeito "Estrelinhas").
    let twinkle = node.querySelector(':scope > .wfx-twinkle');
    if (style.aura !== 'twinkle') {
      if (twinkle) twinkle.remove();
    } else {
      if (!twinkle) {
        twinkle = document.createElement('span');
        twinkle.className = 'wfx-twinkle';
        for (let i = 0; i < 3; i += 1) twinkle.append(part(`wfx-tw wfx-tw-${i}`, '✦'));
        node.append(twinkle);
      }
      twinkle.style.left = `${shape.left}px`;
      twinkle.style.top = `${shape.top}px`;
      twinkle.style.width = `${shape.width}px`;
      twinkle.style.height = `${shape.height}px`;
    }
    return style;
  }

  // O efeito animado da setinha (o mesmo do fx.css) num instante do ciclo: pro seu próprio
  // mouse, a setinha vira uma sequência de cursores do sistema, trocados no tempo (o mouse
  // continua sem atraso; só o desenho muda). cursorAnim: quantos quadros e de quanto em quanto
  // tempo; null pros efeitos parados. As Estrelinhas ficam em volta, desenhadas pela página.
  const CURSOR_ANIMS = { rainbow: 2400, pulse: 1100, bounce: 900, wiggle: 1200 };
  function cursorAnim(rawStyle) {
    const period = CURSOR_ANIMS[normalize(rawStyle).aura];
    if (!period) return null;
    const frames = Math.round(period / 70);
    return { frames, period, step: period / frames };
  }
  // Pontos [instante, valor] de 0 a 1, com ease-in-out entre eles (como os keyframes).
  function keyed(points, t) {
    for (let i = 1; i < points.length; i += 1) {
      const [t0, v0] = points[i - 1];
      const [t1, v1] = points[i];
      if (t <= t1) return v0 + (v1 - v0) * ((1 - Math.cos(Math.PI * ((t - t0) / (t1 - t0 || 1)))) / 2);
    }
    return points[points.length - 1][1];
  }
  function auraAt(aura, phase) {
    const t = ((phase % 1) + 1) % 1;
    if (aura === 'rainbow') return { hue: t * 360 };
    if (aura === 'pulse') return { scale: keyed([[0, 1], [0.5, 1.2], [1, 1]], t) };
    if (aura === 'bounce') return { dy: keyed([[0, 0], [0.45, -4], [0.6, 0], [0.75, -1.5], [1, 0]], t) };
    if (aura === 'wiggle') return { rot: keyed([[0, 0], [0.25, -12], [0.75, 12], [1, 0]], t) };
    return {};
  }
  // A folga em volta pro desenho caber em todo o ciclo (crescer, pular, balançar).
  function auraMargin(aura, side) {
    if (aura === 'pulse') return Math.ceil(side * 0.2) + 1;
    if (aura === 'bounce') return 5;
    if (aura === 'wiggle') return Math.ceil(side * 0.3) + 1;
    return 0;
  }
  // A setinha como imagem (o cursor de verdade do sistema, pro seu próprio mouse). Devolve
  // a imagem (data URL), o tamanho e a ponta, em pixels CSS. frame: pra imagem própria, o
  // desenho já carregado (uma <img>, ImageBitmap ou canvas; um quadro, se for animada).
  // phase: com efeito animado, o instante do ciclo (de 0 a 1; veja cursorAnim).
  function cursorImage(rawStyle, color, scale = 1, frame = null, phase = null) {
    const style = normalize(rawStyle);
    const pad = 4;
    const canvas = document.createElement('canvas');
    let w; let h; let hotX; let hotY; let draw;
    if (style.skin === 'custom') {
      const natural = frame ? [frame.naturalWidth || frame.width || 1, frame.naturalHeight || frame.height || 1] : null;
      if (natural && style.img) imageSizes.set(style.img, natural);
      const box = customBox(style, 1, natural);
      w = Math.ceil(box.w + pad * 2);
      h = Math.ceil(box.h + pad * 2);
      hotX = pad + box.hotX;
      hotY = pad + box.hotY;
      draw = (ctx) => {
        if (!frame) return;
        if (style.aura === 'glow') {
          ctx.shadowColor = color;
          ctx.shadowBlur = 6 * scale;
        }
        ctx.drawImage(frame, pad, pad, box.w, box.h);
      };
    } else {
      const skin = skinOf(style);
      const outline = outlineHex(style.outline);
      const size = SIZES[style.size].px;
      const k = size / 24;
      w = h = Math.ceil(size + pad * 2);
      hotX = pad + skin.hot[0] * k;
      hotY = pad + skin.hot[1] * k;
      const colorOf = (value) => (value === 'c' ? color : value === 'w' ? outline : value);
      draw = (ctx) => {
        ctx.translate(pad, pad);
        ctx.scale(k, k);
        if (skin.rot) {
          ctx.translate(12, 12);
          ctx.rotate((skin.rot * Math.PI) / 180);
          ctx.translate(-12, -12);
        }
        skin.layers.forEach((layer, i) => {
          const path = new Path2D(layer.d);
          ctx.save();
          if (i === 0) {
            // Sombra (e o brilho na cor, se escolheu): não seguem a escala do desenho.
            ctx.shadowColor = style.aura === 'glow' ? color : 'rgba(0, 0, 0, 0.6)';
            ctx.shadowBlur = (style.aura === 'glow' ? 6 : 4) * scale;
            ctx.shadowOffsetY = style.aura === 'glow' ? 0 : 2 * scale;
          }
          const fill = colorOf(layer.fill);
          if (fill && fill !== 'none') {
            ctx.fillStyle = fill;
            ctx.fill(path);
          }
          if (layer.stroke) {
            ctx.shadowColor = 'transparent';
            ctx.lineWidth = layer.width || 1;
            ctx.lineJoin = 'round';
            ctx.lineCap = 'round';
            ctx.strokeStyle = colorOf(layer.stroke);
            ctx.stroke(path);
          }
          ctx.restore();
        });
      };
    }
    const animated = phase !== null && Boolean(CURSOR_ANIMS[style.aura]);
    const m = animated ? auraMargin(style.aura, Math.max(w, h)) : 0;
    const W = w + m * 2;
    const H = h + m * 2;
    canvas.width = Math.round(W * scale);
    canvas.height = Math.round(H * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.translate(m, m);
    if (animated) {
      // Em volta da ponta, como no fx.css (a origem do efeito é o ponto do mouse).
      const a = auraAt(style.aura, phase);
      if (a.hue) ctx.filter = `hue-rotate(${a.hue}deg)`;
      ctx.save();
      ctx.translate(hotX, hotY + (a.dy || 0));
      if (a.rot) ctx.rotate((a.rot * Math.PI) / 180);
      if (a.scale) ctx.scale(a.scale, a.scale);
      ctx.translate(-hotX, -hotY);
      draw(ctx);
      ctx.restore();
    } else {
      draw(ctx);
    }
    return { url: canvas.toDataURL('image/png'), box: Math.max(W, H), w: W, h: H, hotX: Math.round(m + hotX), hotY: Math.round(m + hotY) };
  }

  // ---------- rastro ----------

  const RAINBOW = (n) => `hsl(${(n * 37) % 360} 95% 62%)`;
  const alive = new WeakMap(); // camada -> quantas partículas vivas
  let reducedMotion = null;
  function particlesOff() {
    if (document.documentElement?.hasAttribute('data-wss-economy')) return true;
    if (typeof matchMedia !== 'function') return false;
    reducedMotion ||= matchMedia('(prefers-reduced-motion: reduce)');
    return reducedMotion.matches;
  }
  function expireParticle(particle, layer) {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true; clearTimeout(timer); particle.remove();
      alive.set(layer, Math.max(0, (alive.get(layer) || 1) - 1));
    };
    // CSS pode ser cancelado, oculto ou não carregar; o limite não pode ficar preso.
    const timer = setTimeout(finish, 1600);
    particle.addEventListener('animationend', finish, { once: true });
    particle.addEventListener('animationcancel', finish, { once: true });
  }

  // state: um objeto por mouse (guarda a posição anterior). x, y: números na unidade unit
  // ('px' ou '%'), em relação à camada.
  function trail(layer, state, x, y, rawStyle, color, unit = 'px') {
    if (particlesOff()) { state.trailPos = null; return; }
    const style = normalize(rawStyle);
    if (style.trail === 'none' || !layer) return;
    const now = performance.now();
    const last = state.trailAt || 0;
    const from = state.trailPos;
    state.trailPos = [x, y];
    if (now - last < 34) return;
    state.trailAt = now;
    state.trailN = (state.trailN || 0) + 1;
    // Mexeu muito desde a última: uma partícula no meio do caminho também.
    const points = from && Math.hypot(x - from[0], y - from[1]) > (unit === '%' ? 2 : 24) ? [[(x + from[0]) / 2, (y + from[1]) / 2], [x, y]] : [[x, y]];
    for (const [px, py] of points) {
      const count = alive.get(layer) || 0;
      if (count > 70) return;
      alive.set(layer, count + 1);
      const p = document.createElement('span');
      p.className = `wfx-p wfx-p-${style.trail}`;
      p.style.left = `${px}${unit}`;
      p.style.top = `${py}${unit}`;
      p.style.setProperty('--c', style.trail === 'rainbow' ? RAINBOW(state.trailN) : color);
      p.style.setProperty('--dx', `${(Math.random() - 0.5) * 18}px`);
      p.style.setProperty('--dy', `${(Math.random() - 0.5) * 18}px`);
      p.style.setProperty('--s', String(0.7 + Math.random() * 0.6));
      p.style.setProperty('--r', `${Math.round(Math.random() * 120 - 60)}deg`);
      if (style.trail === 'hearts') p.textContent = '♥';
      else if (style.trail === 'sparkles') p.textContent = '✦';
      else if (style.trail === 'snow') p.textContent = '❄';
      else if (style.trail === 'notes') p.textContent = state.trailN % 2 ? '♪' : '♫';
      expireParticle(p, layer);
      layer.append(p);
    }
  }

  // ---------- clique e rolagem ----------

  const POP_WORDS = { left: 'CLICK!', right: 'CLACK!', middle: 'TOC!', up: 'VUSH ▲', down: 'VUSH ▼', sleft: '◀ VUSH', sright: 'VUSH ▶' };
  // Rolagem: pra onde (graus; 0 = direita). sleft/sright: pros lados (Shift + rodinha, touchpad).
  const SCROLL_ANGLE = { up: -90, down: 90, sleft: 180, sright: 0 };
  const SCROLL_GLYPH = { up: '▲', down: '▼', sleft: '◀', sright: '▶' };

  // A animação do clique no mouse da pessoa (node: o elemento do mouse). kind: left,
  // middle, right, up, down. Devolve false pro estilo "mini mouse" (cada página desenha o
  // dela, que já existia).
  // "Mini mouse": qual botão foi apertado (ou pra onde a rodinha girou).
  const MINI_MOUSE = '<svg class="click-mouse" viewBox="0 -6 14 34" aria-hidden="true"><rect class="m-body" x="1" y="1" width="12" height="20" rx="6"/><path class="m-part m-left" d="M7 1.6V8H1.6V7A5.4 5.4 0 0 1 7 1.6z"/><path class="m-part m-right" d="M7 1.6V8h5.4V7A5.4 5.4 0 0 0 7 1.6z"/><path class="m-line" d="M7 1v7M1 8h12"/><rect class="m-part m-wheel" x="5.8" y="3" width="2.4" height="4" rx="1.2"/><path class="m-arrow m-up" d="M4 -1.5 7 -4.5 10 -1.5"/><path class="m-arrow m-down" d="M4 23.5 7 26.5 10 23.5"/><path class="m-arrow m-sl" d="M-1.5 7 -4.5 10 -1.5 13"/><path class="m-arrow m-sr" d="M15.5 7 18.5 10 15.5 13"/></svg>';
  // O tipo de rolagem de um evento da rodinha: pra cima/baixo ou pros lados (Shift + rodinha
  // vira rolagem lateral; alguns navegadores já mandam como deltaX, outros não).
  function scrollKind(e) {
    const sideways = Math.abs(e.deltaX || 0) > Math.abs(e.deltaY || 0);
    if (sideways) return e.deltaX < 0 ? 'sleft' : 'sright';
    if (!e.deltaY) return null;
    if (e.shiftKey) return e.deltaY < 0 ? 'sleft' : 'sright';
    return e.deltaY < 0 ? 'up' : 'down';
  }

  // Cada clique (ou giro da rodinha) vira uma marquinha própria, parada no lugar onde
  // aconteceu: não segue o mouse e não apaga as anteriores (os confetes de antes terminam
  // de cair). layer: o elemento posicionado onde ela entra; left/top: CSS com a unidade.
  // opts.scale: menor/maior (a camada na tela de quem transmite usa um pouco menor).
  const CLICK_KINDS = ['left', 'middle', 'right', 'up', 'down', 'sleft', 'sright'];
  const MAX_CLICKS = 24; // por camada, ao mesmo tempo
  function click(layer, left, top, kind, rawStyle, color, opts = {}) {
    if (!layer || !CLICK_KINDS.includes(kind)) return false;
    const style = normalize(rawStyle);
    if (style.click === 'none') return true;
    const alive = layer.querySelectorAll(':scope > .wfx-click');
    for (let i = 0; i <= alive.length - MAX_CLICKS; i += 1) alive[i].remove();
    const mark = document.createElement('span');
    mark.className = `wfx-click wfx-click-${style.click} wfx-k-${kind}`;
    mark.style.left = left;
    mark.style.top = top;
    mark.style.setProperty('--c', color);
    if (opts.scale && opts.scale !== 1) mark.style.scale = String(opts.scale);
    const scroll = Object.prototype.hasOwnProperty.call(SCROLL_ANGLE, kind);
    if (style.click === 'mouse') {
      mark.innerHTML = MINI_MOUSE;
      if (!scroll) mark.prepend(part('wfx-mm-ring'));
    } else if (style.click === 'ripple') {
      if (scroll) mark.append(part('wfx-chevron', SCROLL_GLYPH[kind]));
      else if (kind === 'middle') mark.append(part('wfx-dot'));
      else {
        mark.append(part('wfx-ring'));
        if (kind === 'right') mark.append(part('wfx-ring wfx-ring-2'));
      }
    } else if (style.click === 'stars' || style.click === 'confetti' || style.click === 'hearts') {
      const n = style.click === 'confetti' ? 10 : 6;
      const glyph = style.click === 'stars' ? '✦' : style.click === 'hearts' ? '♥' : '';
      for (let i = 0; i < n; i += 1) {
        const angle = scroll ? SCROLL_ANGLE[kind] + (i - (n - 1) / 2) * 14 : (360 / n) * i + Math.random() * 20;
        const piece = part(style.click === 'confetti' ? 'wfx-bit' : `wfx-star${style.click === 'hearts' ? ' wfx-heart' : ''}`, glyph);
        piece.style.setProperty('--a', `${angle}deg`);
        piece.style.setProperty('--d', `${(scroll ? 26 : 22) + Math.random() * 12}px`);
        if (style.click === 'confetti') piece.style.setProperty('--c', RAINBOW(i * 3 + Math.floor(Math.random() * 9)));
        else if (kind === 'right' && i % 2) piece.style.setProperty('--c', '#ffffff');
        mark.append(piece);
      }
    } else if (style.click === 'rays') {
      // Raios saindo (rodinha: só pra cima ou pra baixo).
      const n = scroll ? 3 : kind === 'right' ? 12 : 8;
      for (let i = 0; i < n; i += 1) {
        const ray = part('wfx-ray');
        const angle = scroll ? SCROLL_ANGLE[kind] + (i - 1) * 28 : (360 / n) * i;
        ray.style.setProperty('--a', `${angle}deg`);
        if (kind === 'middle' && i % 2) ray.style.setProperty('--c', '#ffffff');
        mark.append(ray);
      }
    } else if (style.click === 'boom') {
      mark.append(part('wfx-boom-ring'), part('wfx-boom', scroll ? (kind === 'down' ? '💫' : '💨') : kind === 'right' ? '💢' : '💥'));
    } else if (style.click === 'pop') {
      mark.append(part('wfx-bubble', POP_WORDS[kind] || 'CLICK!'));
    }
    mark.addEventListener('animationend', (e) => { if (e.target === mark) mark.remove(); });
    layer.append(mark);
    return true;
  }

  function part(className, text) {
    const span = document.createElement('span');
    span.className = className;
    if (text) span.textContent = text;
    return span;
  }

  // ---------- ping (Alt + clique) ----------

  // Desenha o ping no lugar (left/top: valores CSS já com a unidade). Devolve null pro
  // estilo clássico (cada página desenha o dela).
  function ping(layer, left, top, rawStyle, color, name, flip = false) {
    const style = normalize(rawStyle);
    if (style.ping === 'classic' || !layer) return null;
    const mark = document.createElement('div');
    mark.className = `wfx-ping wfx-ping-${style.ping}`;
    mark.classList.toggle('flip', Boolean(flip));
    mark.style.left = left;
    mark.style.top = top;
    mark.style.setProperty('--c', color);
    if (style.ping === 'target') {
      mark.append(part('wfx-tg wfx-tg-1'), part('wfx-tg wfx-tg-2'), part('wfx-tg-cross'), part('wfx-tg-dot'));
    } else if (style.ping === 'alert') {
      mark.append(part('wfx-ring-static'), part('wfx-alert', '!'));
    } else if (style.ping === 'arrow') {
      const arrow = part('wfx-drop');
      arrow.innerHTML = '<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M8 2h8v13h6L12 28 2 15h6z" fill="currentColor" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
      mark.append(part('wfx-ring-static'), arrow);
    } else if (style.ping === 'pulse') {
      mark.append(part('wfx-wave'), part('wfx-wave wfx-wave-2'), part('wfx-wave wfx-wave-3'), part('wfx-tg-dot'));
    } else if (style.ping === 'emoji') {
      mark.append(part('wfx-ring-static'), part('wfx-emoji', EMOJIS[style.emoji] || EMOJIS.eyes));
    } else if (style.ping === 'pin') {
      const pin = part('wfx-pin');
      pin.innerHTML = '<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M12 1.5a8 8 0 0 0-8 8c0 6 8 18 8 18s8-12 8-18a8 8 0 0 0-8-8z" fill="currentColor" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="9.6" r="3" fill="#fff"/></svg>';
      mark.append(part('wfx-pin-shadow'), pin);
    } else if (style.ping === 'flag') {
      const flag = part('wfx-flag');
      flag.innerHTML = '<svg viewBox="0 0 24 32" aria-hidden="true"><path d="M3.5 31V2" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/><path d="M3.5 31V2" stroke="#6b4a2b" stroke-width="1.6" stroke-linecap="round"/><path class="wfx-flag-cloth" d="M4.5 3c4-2 7 2 11 0s5 0 6 1v10c-1-1-2-3-6-1s-7-2-11 0z" fill="currentColor" stroke="#fff" stroke-width="1.3" stroke-linejoin="round"/></svg>';
      mark.append(part('wfx-ring-static'), flag);
    } else if (style.ping === 'image' && style.pingImg) {
      pingImageParts(mark, style.pingImg, style);
    }
    mark.addEventListener('animationend', (e) => { if (e.target === mark) mark.remove(); });
    layer.append(mark);
    return mark;
  }

  // A imagem do ping no lugar escolhido: o anel no ponto e a imagem em volta (a rotação no
  // suporte, a animação na imagem).
  function pingImageParts(mark, src, rawPlace) {
    const place = pingPlace(rawPlace);
    if (place.pingRing === 'on') mark.append(part('wfx-ring-static'));
    const holder = part(`wfx-pimg wfx-pa-${place.pingAnim}`);
    holder.style.setProperty('--x', `${place.pingX}px`);
    holder.style.setProperty('--y', `${place.pingY}px`);
    holder.style.setProperty('--s', `${place.pingSize}px`);
    holder.style.setProperty('--r', `${place.pingRot}deg`);
    const img = document.createElement('img');
    img.className = 'wfx-ping-img';
    img.alt = '';
    img.draggable = false;
    img.src = src;
    holder.append(img);
    mark.append(holder);
    return mark;
  }
  // A mesma imagem de ping com qualquer endereço (as prévias dos editores, antes de mandar).
  function pingImage(layer, left, top, src, place, color) {
    if (!layer || !src) return null;
    const mark = document.createElement('div');
    mark.className = 'wfx-ping wfx-ping-image';
    mark.style.left = left;
    mark.style.top = top;
    mark.style.setProperty('--c', color || '#4d8dff');
    pingImageParts(mark, src, place);
    mark.addEventListener('animationend', (e) => { if (e.target === mark) mark.remove(); });
    layer.append(mark);
    return mark;
  }

  // ---------- sons do ping (Web Audio, sem arquivos) ----------

  // [frequência, início (s), duração (s), opções]
  const TONES = {
    classic: [[1046.5, 0, 0.16, { slideTo: 1567.98, gain: 0.05 }]],
    pop: [[420, 0, 0.07, { slideTo: 1100, gain: 0.09, type: 'triangle' }], [1300, 0.05, 0.05, { gain: 0.04 }]],
    bell: [[1567.98, 0, 0.5, { gain: 0.05 }], [2349.32, 0, 0.35, { gain: 0.025 }], [1318.51, 0.09, 0.45, { gain: 0.035 }]],
    boing: [[180, 0, 0.32, { slideTo: 620, type: 'triangle', gain: 0.09 }], [620, 0.3, 0.12, { slideTo: 380, type: 'triangle', gain: 0.05 }]],
    whistle: [[1200, 0, 0.14, { slideTo: 2400, gain: 0.05 }], [2400, 0.15, 0.18, { slideTo: 1500, gain: 0.05 }]],
    coin: [[987.77, 0, 0.08, { type: 'square', gain: 0.035 }], [1318.51, 0.08, 0.28, { type: 'square', gain: 0.035 }]],
    laser: [[1800, 0, 0.22, { slideTo: 160, type: 'sawtooth', gain: 0.04 }]],
    none: [],
  };
  let audio = null;
  function playPing(id) {
    const tones = TONES[id] || TONES.classic;
    if (!tones.length) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      if (!audio) audio = new AudioCtx();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      const t0 = audio.currentTime + 0.01;
      for (const [freq, start, dur, opts = {}] of tones) {
        const osc = audio.createOscillator();
        const amp = audio.createGain();
        osc.type = opts.type || 'sine';
        osc.frequency.setValueAtTime(freq, t0 + start);
        if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(opts.slideTo, t0 + start + dur);
        amp.gain.setValueAtTime(0.0001, t0 + start);
        amp.gain.exponentialRampToValueAtTime(opts.gain || 0.06, t0 + start + 0.012);
        amp.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
        osc.connect(amp).connect(audio.destination);
        osc.start(t0 + start);
        osc.stop(t0 + start + dur + 0.02);
      }
    } catch {}
  }

  // ---------- pincel (Alt + arrastar) ----------

  let gradientCount = 0;
  const lighten = (hex) => {
    if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return '#ffffff';
    const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    return `#${v.map((c) => Math.round(c + (255 - c) * 0.55).toString(16).padStart(2, '0')).join('')}`;
  };

  // "Rastro que some": o traço vai apagando do mais velho pro mais novo. São só alguns
  // traços fixos (um por faixa de idade, cada um mais transparente) redesenhados no máximo
  // uma vez por quadro, sem animação por pedaço e sem o desfoque da sombra: com um
  // elemento animado novo a cada mexida, o navegador redesenhava a imagem inteira com
  // desfoque a cada quadro e criava/destruía camadas sem parar (o app piscava em preto).
  const FADE_LIFE = 900;
  const FADE_LEVELS = 5;
  function fadeTrail(svg, path, pathFor, onEmpty = null) {
    svg.style.filter = 'none';
    path.setAttribute('d', '');
    const make = () => {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.append(p);
      return p;
    };
    const unders = [];
    const tops = [];
    for (let i = 0; i < FADE_LEVELS; i += 1) {
      const p = make();
      p.setAttribute('class', 'wfx-fade-under');
      p.setAttribute('stroke-opacity', String(0.45 * (1 - i / FADE_LEVELS)));
      p.style.stroke = '#000';
      if (i) p.style.strokeLinecap = 'butt'; // emendas retas: pontas redondas sobrepostas viram bolinhas
      unders.push(p);
    }
    for (let i = 0; i < FADE_LEVELS; i += 1) {
      const p = make();
      p.setAttribute('class', 'wfx-fade-lvl');
      p.setAttribute('stroke-opacity', String(1 - i / FADE_LEVELS));
      if (i) p.style.strokeLinecap = 'butt';
      tops.push(p);
    }
    const pts = []; // só os pontos ainda vivos
    const times = [];
    let seen = 0;
    let lastAt = 0;
    let raf = 0;
    let painted = 0;
    let widthSet = false;
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    function render(t) {
      let cut = 0;
      while (cut < times.length && t - times[cut] > FADE_LIFE) cut += 1;
      if (cut) {
        times.splice(0, cut);
        pts.splice(0, cut * 2);
      }
      if (!widthSet && svg.isConnected) {
        // A sombra é um traço preto um pouco mais grosso por baixo (barato, sem desfoque).
        const w = parseFloat(getComputedStyle(tops[0]).strokeWidth) || 4;
        for (const p of unders) p.style.strokeWidth = `${w + 3}px`;
        widthSet = true;
      }
      let end = times.length;
      for (let i = 0; i < FADE_LEVELS; i += 1) {
        const oldest = t - ((i + 1) * FADE_LIFE) / FADE_LEVELS;
        let start = end;
        while (start > 0 && times[start - 1] >= oldest) start -= 1;
        if (i === FADE_LEVELS - 1) start = 0;
        // Cada faixa vai até o primeiro ponto da faixa mais nova: os pedaços se emendam.
        const stop = Math.min(times.length, end + 1);
        const d = stop - start >= 2 ? pathFor(pts.slice(start * 2, stop * 2)) : '';
        tops[i].setAttribute('d', d);
        unders[i].setAttribute('d', d);
        end = start;
      }
      return times.length > 0;
    }
    function tick() {
      raf = 0;
      if (!svg.isConnected && painted) return; // o traço já saiu da tela
      const t = now();
      if (t - painted >= 15) {
        painted = t;
        if (!render(t)) {
          if (onEmpty) onEmpty(); // o rastro sumiu todo
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    }
    return {
      update(points) {
        const n = Math.floor(points.length / 2);
        if (n <= seen) return;
        const t = now();
        // Pontos que chegam juntos (de outra pessoa, em lotes) ganham horários espalhados
        // desde o lote anterior: o rastro some liso, não aos degraus.
        const from = lastAt && t - lastAt < 250 ? lastAt : t;
        const k = n - seen;
        for (let j = 0; j < k; j += 1) times.push(from + ((t - from) * (j + 1)) / k);
        pts.push(...points.slice(seen * 2, n * 2));
        seen = n;
        lastAt = t;
        if (!raf) raf = requestAnimationFrame(tick);
      },
    };
  }

  // Prepara o traço (svg com viewBox 0..1 e o path dentro) no estilo do pincel de quem
  // desenha. Devolve { update(points) }: chame a cada pontos novos (pathFor monta o "d").
  // opts.arrow: com ponta de flecha no fim (Alt + Shift + arrastar; vale pra qualquer pincel).
  function brush(svg, path, rawStyle, color, pathFor, opts = {}) {
    const style = normalize(rawStyle);
    const kind = style.brush;
    svg.classList.add('wfx-brush', `wfx-brush-${kind}`);
    svg.style.setProperty('--bw', String(WIDTHS[style.width].k * (kind === 'marker' ? 3 : kind === 'chalk' ? 1.3 : 1)));
    if (kind === 'neon') {
      path.style.stroke = lighten(color);
      svg.style.filter = `drop-shadow(0 0 3px ${color}) drop-shadow(0 0 8px ${color})`;
    } else if (kind === 'dashed') {
      path.style.strokeDasharray = '10 9';
    } else if (kind === 'chalk') {
      path.style.strokeDasharray = '0.5 5';
      path.style.opacity = '0.9';
    } else if (kind === 'marker') {
      path.style.opacity = '0.45';
      path.style.strokeLinecap = 'butt';
      svg.style.filter = 'none';
    }
    let gradient = null;
    if (kind === 'rainbow') {
      gradientCount += 1;
      const id = `wfx-rainbow-${gradientCount}-${Math.random().toString(36).slice(2, 7)}`;
      const defs = document.createElementNS(SVG_NS, 'defs');
      gradient = document.createElementNS(SVG_NS, 'linearGradient');
      gradient.setAttribute('id', id);
      gradient.setAttribute('gradientUnits', 'userSpaceOnUse');
      for (let i = 0; i <= 6; i += 1) {
        const stop = document.createElementNS(SVG_NS, 'stop');
        stop.setAttribute('offset', String(i / 6));
        stop.setAttribute('stop-color', `hsl(${i * 60} 95% 62%)`);
        gradient.append(stop);
      }
      defs.append(gradient);
      svg.prepend(defs);
      path.style.stroke = `url(#${id})`;
    }
    const trail = kind === 'fade' ? fadeTrail(svg, path, pathFor, () => { if (head) head.setAttribute('d', ''); }) : null;
    // Contorno: o traço na cor com um miolo branco por cima.
    let inner = null;
    if (kind === 'outline') {
      svg.style.setProperty('--bw', String(WIDTHS[style.width].k * 1.7));
      inner = document.createElementNS(SVG_NS, 'path');
      inner.setAttribute('vector-effect', 'non-scaling-stroke');
      inner.setAttribute('class', 'wfx-inner');
      inner.style.stroke = '#ffffff';
      svg.append(inner);
    }
    // Flecha (Alt + Shift + arrastar, em qualquer pincel): a ponta acompanha o fim do traço,
    // na cor do pincel. Pode ligar no meio do traço (apertou o Shift depois de começar).
    let head = null;
    let last = null; // os pontos mais recentes
    function setArrow(on) {
      if (!on || head) return;
      head = document.createElementNS(SVG_NS, 'path');
      head.setAttribute('vector-effect', 'non-scaling-stroke');
      head.setAttribute('class', 'wfx-head');
      const fill = kind === 'neon' ? lighten(color) : kind === 'outline' ? '#ffffff' : color;
      head.style.fill = fill;
      head.style.stroke = kind === 'outline' ? color : fill;
      head.style.strokeLinejoin = 'round';
      if (kind === 'marker') head.style.opacity = '0.45';
      svg.append(head);
      if (last && measure()) drawHead(last);
    }
    const glitter = kind === 'glitter' ? {} : null;
    let box = null; // tamanho do traço e onde ele está na camada (lido uma vez)
    let width = 0; // grossura do traço em px (lida uma vez)
    const measure = () => {
      if (box || !svg.isConnected) return box;
      const r = svg.getBoundingClientRect();
      const parent = svg.parentNode && svg.parentNode.getBoundingClientRect ? svg.parentNode.getBoundingClientRect() : r;
      box = { w: r.width || 1, h: r.height || 1, x: r.left - parent.left, y: r.top - parent.top };
      width = parseFloat(getComputedStyle(path).strokeWidth) || 4;
      if (inner) inner.style.strokeWidth = `${Math.max(1.2, width * 0.42)}px`;
      return box;
    };
    function drawHead(points) {
      if (points.length < 4) return;
      // Direção do fim do traço (em px de verdade: o desenho estica em x e y).
      const n = points.length;
      const ex = points[n - 2] * box.w;
      const ey = points[n - 1] * box.h;
      let dx = 0;
      let dy = 0;
      for (let i = n - 4; i >= 0; i -= 2) {
        dx = ex - points[i] * box.w;
        dy = ey - points[i + 1] * box.h;
        if (Math.hypot(dx, dy) >= 10) break;
      }
      const len = Math.hypot(dx, dy);
      if (len > 0.5) {
        const ux = dx / len;
        const uy = dy / len;
        const size = Math.max(11, width * 3.2);
        const wing = (sign) => {
          const a = Math.PI - sign * 0.5; // ±~29° pra trás
          const wx = ex + size * (ux * Math.cos(a) - uy * Math.sin(a));
          const wy = ey + size * (ux * Math.sin(a) + uy * Math.cos(a));
          return `${(wx / box.w).toFixed(4)} ${(wy / box.h).toFixed(4)}`;
        };
        const tip = `${((ex + ux * width * 0.6) / box.w).toFixed(4)} ${((ey + uy * width * 0.6) / box.h).toFixed(4)}`;
        head.setAttribute('d', `M${tip}L${wing(1)}L${wing(-1)}Z`);
      }
    }
    if (opts.arrow) setArrow(true);
    return {
      setArrow,
      update(points) {
        last = points;
        if (trail) {
          trail.update(points);
          if (head && measure()) drawHead(points);
          return;
        }
        const d = pathFor(points);
        path.setAttribute('d', d);
        if (inner) {
          measure();
          inner.setAttribute('d', d);
        }
        if (head && measure()) drawHead(points);
        if (glitter && points.length >= 2 && measure()) {
          // Purpurina: brilhinhos coloridos caindo do traço.
          const n = points.length;
          sprinkle(svg.parentNode, glitter, box.x + points[n - 2] * box.w, box.y + points[n - 1] * box.h);
        }
        if (gradient) {
          let x1 = 1;
          let y1 = 1;
          let x2 = 0;
          let y2 = 0;
          for (let i = 0; i + 1 < points.length; i += 2) {
            x1 = Math.min(x1, points[i]);
            x2 = Math.max(x2, points[i]);
            y1 = Math.min(y1, points[i + 1]);
            y2 = Math.max(y2, points[i + 1]);
          }
          if (x2 - x1 < 0.02 && y2 - y1 < 0.02) x2 = x1 + 0.02;
          gradient.setAttribute('x1', String(x1));
          gradient.setAttribute('y1', String(y1));
          gradient.setAttribute('x2', String(x2));
          gradient.setAttribute('y2', String(y2));
        }
      },
    };
  }

  // Brilhinhos da purpurina (as mesmas partículas do rastro, coloridas, no máximo ~25/s).
  function sprinkle(layer, state, x, y) {
    if (particlesOff()) return;
    if (!layer) return;
    const now = performance.now();
    if (now - (state.at || 0) < 40) return;
    state.at = now;
    state.n = (state.n || 0) + 1;
    const count = alive.get(layer) || 0;
    if (count > 70) return;
    alive.set(layer, count + 1);
    const p = document.createElement('span');
    p.className = 'wfx-p wfx-p-glitter';
    p.textContent = state.n % 3 ? '✦' : '✧';
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.setProperty('--c', RAINBOW(state.n * 2));
    p.style.setProperty('--dx', `${(Math.random() - 0.5) * 16}px`);
    p.style.setProperty('--dy', `${8 + Math.random() * 14}px`);
    p.style.setProperty('--s', String(0.6 + Math.random() * 0.6));
    p.style.setProperty('--r', `${Math.round(Math.random() * 160 - 80)}deg`);
    expireParticle(p, layer);
    layer.append(p);
  }

  // ---------- editor (perfil da sala e Configurações do app) ----------

  // opts: get() -> estilo atual; look() -> { color, ink, letter, photo, name };
  // change(estilo) -> salvar. Devolve { refresh() } pra quando a cor/foto/estilo mudar fora.
  // ---------- ícones do editor (24×24, traço na cor da pessoa) ----------
  const ICONS = {
    none: '<circle cx="12" cy="12" r="8" opacity=".55"/><path d="M6.4 17.6 17.6 6.4" opacity=".55"/>',
    add: '<rect x="3.5" y="3.5" width="17" height="17" rx="4" stroke-dasharray="3 2.4"/><path d="M12 8v8M8 12h8"/>',
  };
  const ARROW = 'M8.5 4.5 17 10l-4 1.2L11 15.5z';
  const AURA_ICONS = {
    none: ICONS.none,
    glow: `<circle cx="12" cy="11" r="8.5" opacity=".28" fill="currentColor" stroke="none"/><path d="${ARROW}" fill="currentColor"/>`,
    rainbow: '<path d="M3 18a9 9 0 0 1 18 0" stroke="#ff5f6d"/><path d="M6 18a6 6 0 0 1 12 0" stroke="#ffd23f"/><path d="M9 18a3 3 0 0 1 6 0" stroke="#3ee07f"/>',
    pulse: '<circle cx="12" cy="12" r="2.6" fill="currentColor"/><circle cx="12" cy="12" r="6" opacity=".6"/><circle cx="12" cy="12" r="9.5" opacity=".3"/>',
    bounce: `<path d="M8.5 2.5 17 8l-4 1.2L11 13.5z" fill="currentColor"/><path d="M6 20.5h12"/><path d="M9 17h6" opacity=".45"/>`,
    wiggle: `<path d="${ARROW}" fill="currentColor" transform="rotate(-12 12 10)"/><path d="M4.5 8.5c-1.2 2-1.2 4.5 0 6.5M19.5 9c1.2 2 1.2 4.5 0 6.5" opacity=".7"/>`,
    twinkle: '<path d="M11 5.5 12.6 9.8 17 11.4l-4.4 1.6L11 17.4l-1.6-4.4L5 11.4l4.4-1.6z" fill="currentColor"/><path d="M18.5 3v3.5M16.8 4.8h3.5M5 17.5V21M3.3 19.3h3.5"/>',
  };
  const VOICE_ICONS = {
    grow: '<rect x="8.5" y="8.5" width="7" height="7" rx="1.5" fill="currentColor"/><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    pulse: '<circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M6.6 6.6a7.6 7.6 0 0 0 0 10.8M17.4 6.6a7.6 7.6 0 0 1 0 10.8"/>',
    jelly: '<path d="M4.5 15.5C4.5 9.5 7.8 6 12 6s7.5 3.5 7.5 9.5c0 2.6-3 3.5-7.5 3.5s-7.5-.9-7.5-3.5z" fill="currentColor" stroke="none" opacity=".85"/><path d="M8 11.5c1-1.4 2.4-2 4-2" stroke="#fff" opacity=".7"/>',
    stretch: '<path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4"/>',
    bounce: '<circle cx="12" cy="7" r="3.2" fill="currentColor"/><path d="M5 20.5h14M12 12.5v3" opacity=".7"/>',
    tilt: '<rect x="8" y="5" width="8" height="12" rx="2" fill="currentColor" transform="rotate(-16 12 11)"/><path d="M5 20.5h14"/>',
    spin: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4v5h-5"/>',
    shake: '<rect x="9" y="6" width="6" height="12" rx="1.6" fill="currentColor"/><path d="M5.5 8.5v7M3 10.5v3M18.5 8.5v7M21 10.5v3"/>',
    glow: '<circle cx="12" cy="12" r="3.8" fill="currentColor"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    light: '<path d="M9.5 18h5M10.5 21h3M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z"/>',
    waves: '<path d="M3.5 12h1M8 8.5v7M12 5v14M16 8.5v7M20 11v2"/>',
    none: ICONS.none,
  };
  const CLICK_ICONS = {
    mouse: '<rect x="7" y="3" width="10" height="17" rx="5"/><path d="M12 3v6"/>',
    ripple: '<circle cx="12" cy="12" r="2.2" fill="currentColor"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="9.6" opacity=".45"/>',
    stars: '<path d="m12 4 2.1 4.4 4.8.6-3.5 3.3.9 4.7L12 14.7 7.7 17l.9-4.7L5.1 9l4.8-.6z" fill="currentColor"/><path d="M4 19.5h.01M20 19.5h.01M20 3.5h.01" stroke-width="2.6"/>',
    hearts: '<path d="M12 20s-7-4.4-7-9.5A4 4 0 0 1 12 8a4 4 0 0 1 7 2.5C19 15.6 12 20 12 20z" fill="#ff5f8f" stroke="none"/>',
    confetti: '<path d="m4 20 4.5-11.5 7 7z" fill="currentColor"/><circle cx="15" cy="4.5" r="1.3" fill="#ffd23f" stroke="none"/><circle cx="19.5" cy="9" r="1.3" fill="#3ee07f" stroke="none"/><circle cx="18.5" cy="15" r="1.3" fill="#ff5f8f" stroke="none"/><path d="M12 5.5l.8 1.6M20 4l-1.8 1"/>',
    rays: '<path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5M5.3 5.3l3.4 3.4M15.3 15.3l3.4 3.4M5.3 18.7l3.4-3.4M15.3 8.7l3.4-3.4"/>',
    boom: '<path d="m12 2.5 2 5.2 5-2.4-2.2 5 5 2-5 1.9 2.2 5.1-5-2.3-2 5.2-2-5.2-5 2.3 2.2-5.1-5-1.9 5-2-2.2-5 5 2.4z" fill="currentColor"/>',
    pop: '<path d="M3.5 5.5h17v11h-9l-5 4v-4h-3z" fill="currentColor" stroke="none"/><path d="M8.5 9.2h7M8.5 12.6h4.5" stroke="var(--wfx-ic-ink, #fff)"/>',
    none: ICONS.none,
  };
  const WAVE = 'M3 15.5c3-6.5 6-6.5 9-2s6 4.5 9-2';
  const BRUSH_ICONS = {
    normal: `<path d="${WAVE}" stroke-width="2.6"/>`,
    neon: `<path d="${WAVE}" stroke-width="6.5" opacity=".3"/><path d="${WAVE}" stroke="#fff" stroke-width="1.6"/>`,
    outline: `<path d="${WAVE}" stroke-width="5.5"/><path d="${WAVE}" stroke="var(--wfx-ic-ink, #0b0d15)" stroke-width="2"/>`,
    dashed: `<path d="${WAVE}" stroke-width="2.6" stroke-dasharray="4 3.2" stroke-linecap="butt"/>`,
    chalk: `<path d="${WAVE}" stroke-width="3" stroke-dasharray="0.1 4.4"/>`,
    marker: `<path d="${WAVE}" stroke-width="7" opacity=".45" stroke-linecap="butt"/>`,
    rainbow: `<defs><linearGradient id="wfx-ed-rainbow" x1="0" x2="1"><stop offset="0" stop-color="#ff5f6d"/><stop offset=".35" stop-color="#ffd23f"/><stop offset=".65" stop-color="#3ee07f"/><stop offset="1" stop-color="#4d8dff"/></linearGradient></defs><path d="${WAVE}" stroke="url(#wfx-ed-rainbow)" stroke-width="3"/>`,
    glitter: `<path d="${WAVE}" stroke-width="2.2" stroke-dasharray="0.1 3.6"/><path d="M6 6.5v3M4.5 8h3M18 16v3M16.5 17.5h3" stroke-width="1.4"/>`,
    fade: `<defs><linearGradient id="wfx-ed-fade" x1="0" x2="1"><stop offset="0" stop-color="currentColor" stop-opacity="0"/><stop offset="1" stop-color="currentColor"/></linearGradient></defs><path d="${WAVE}" stroke="url(#wfx-ed-fade)" stroke-width="2.8"/>`,
  };
  const PING_GLYPHS = {
    classic: '<circle cx="12" cy="12" r="3" fill="currentColor"/><circle cx="12" cy="12" r="6.5" opacity=".55"/><circle cx="12" cy="12" r="10" opacity=".3"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5"/>',
    alert: '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="M12 6.5v7M12 17.2v.3" stroke="#fff" stroke-width="2.6"/>',
    arrow: '<path d="M9 3h6v9h4.5L12 21 4.5 12H9z" fill="currentColor"/>',
    pin: '<path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7z" fill="currentColor"/><circle cx="12" cy="9" r="2.6" fill="#fff" stroke="none"/>',
    flag: '<path d="M5 22V3"/><path d="M5.5 4c3.5-2 6 2 9.5 0s4.5 0 5.5 1v8c-1-1-2-3-5.5-1s-6-2-9.5 0z" fill="currentColor"/>',
  };
  // A cara de cada pacote.
  const PACK_ART = {
    classic: '🖱️', neon: '💡', cute: '💖', royal: '👑', retro: '👾', party: '🎉', wizard: '🧙', adventure: '🗡️',
    pirate: '🏴‍☠️', space: '🚀', xmas: '🎄', angel: '😇', devil: '😈', spooky: '👻', kitty: '🐱', alien: '👽',
  };
  const OUTLINE_NAMES = { ffd23f: __('Amarelo'), ff8a3d: __('Laranja'), ff4d5e: __('Vermelho'), ff5fa2: __('Rosa'), b15cff: __('Roxo'), '7c5cff': __('Violeta'), '2fc2ff': __('Azul'), '3ee07f': __('Verde') };
  const TAB_KEY = 'wss-fx-tab';
  let editorCount = 0;

  function editor(container, opts) {
    container.classList.add('wfx-ed');
    container.innerHTML = '';
    const el = (tag, cls, text) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text != null) node.textContent = text;
      return node;
    };

    // Prévia: um "pedaço de tela" pra testar tudo.
    const preview = el('div', 'wfx-ed-preview');
    preview.tabIndex = 0;
    // Igual a uma transmissão: clique e rodinha, e com o Alt o ping e o pincel.
    const hint = el('div', 'wfx-ed-hint', __('Clique, role, Alt + clique para ping, Alt + arrastar para desenhar'));
    const board = document.createElementNS(SVG_NS, 'svg');
    board.setAttribute('class', 'wfx-ed-board');
    board.setAttribute('viewBox', '0 0 1 1');
    board.setAttribute('preserveAspectRatio', 'none');
    const fake = el('div', 'mouse-cursor wfx-ed-cursor');
    const fakeBadge = el('span', 'cursor-badge');
    fake.append(fakeBadge);
    fake.hidden = true;
    preview.append(hint, board, fake);
    container.append(preview);

    const current = () => normalize(opts.get());
    const look = () => opts.look() || {};
    const set = (patch) => {
      const next = normalize({ ...current(), ...patch });
      opts.change(next);
      render();
      return next;
    };

    // ---------- os controles: um jeito só para cada tipo de escolha ----------
    // Quadradinhos (ícone e nome), o seletor de poucas posições e as bolinhas de cor. Cada
    // botão leva data-key e data-value; render() marca o escolhido.
    const controls = [];
    const svgIcon = (markup, cls = '') => {
      const span = el('span', `wfx-ed-ic${cls ? ` ${cls}` : ''}`);
      span.innerHTML = markup.startsWith('<svg') ? markup : `<svg viewBox="0 0 24 24" aria-hidden="true">${markup}</svg>`;
      return span;
    };
    function block(parent, label) {
      const sec = el('section', 'wfx-ed-block');
      if (label) sec.append(el('h4', 'wfx-ed-label', label));
      parent.append(sec);
      return sec;
    }
    function tiles(parent, key, entries, { icon, onPick, beforePick, text = false } = {}) {
      const list = el('div', `wfx-ed-tiles${text ? ' wfx-ed-tiles-text' : ''}`);
      const buttons = [];
      for (const [id, name] of entries) {
        const btn = el('button', 'wfx-ed-tile');
        btn.type = 'button';
        btn.dataset.key = key;
        btn.dataset.value = id;
        if (icon) {
          const i = icon(id);
          if (i) btn.append(i);
        }
        btn.append(el('span', 'wfx-ed-name', name));
        btn.addEventListener('click', () => {
          if (beforePick && beforePick(id) === false) return;
          set({ [key]: id });
          if (onPick) onPick(id);
        });
        list.append(btn);
        buttons.push(btn);
      }
      parent.append(list);
      controls.push({ key, buttons });
      return list;
    }
    function segmented(parent, key, entries, { onPick } = {}) {
      const list = el('div', 'wfx-ed-seg');
      const buttons = [];
      for (const [id, name] of entries) {
        const btn = el('button', 'wfx-ed-segbtn', name);
        btn.type = 'button';
        btn.dataset.key = key;
        btn.dataset.value = id;
        btn.addEventListener('click', () => { set({ [key]: id }); if (onPick) onPick(id); });
        list.append(btn);
        buttons.push(btn);
      }
      parent.append(list);
      controls.push({ key, buttons });
      return list;
    }
    function swatches(parent, key, entries, { onPick } = {}) {
      const list = el('div', 'wfx-ed-swatches');
      const buttons = [];
      for (const [id, name, hex] of entries) {
        const btn = el('button', 'wfx-ed-swatch');
        btn.type = 'button';
        btn.dataset.key = key;
        btn.dataset.value = id;
        btn.dataset.tip = name;
        btn.setAttribute('aria-label', name);
        btn.style.setProperty('--sw', hex);
        btn.addEventListener('click', () => { set({ [key]: id }); if (onPick) onPick(id); });
        list.append(btn);
        buttons.push(btn);
      }
      parent.append(list);
      controls.push({ key, buttons });
      return list;
    }
    const smallBtn = (text, main = false) => {
      const b = el('button', `wfx-ed-btn${main ? ' wfx-ed-btn-main' : ''}`, text);
      b.type = 'button';
      return b;
    };

    // ---------- pacotes: tudo combinando, de uma vez ----------
    const packsBlock = block(container, __('Pacotes'));
    const packWrap = el('div', 'wfx-ed-packwrap');
    const packList = el('div', 'wfx-ed-packs');
    for (const [id, pack] of Object.entries(PACKS)) {
      const btn = el('button', 'wfx-ed-pack');
      btn.type = 'button';
      btn.dataset.pack = id;
      btn.append(el('span', 'wfx-ed-pack-art', PACK_ART[id] || '✨'), el('span', 'wfx-ed-name', pack.label));
      btn.addEventListener('click', () => {
        set({ ...DEFAULTS, ...pack.style });
        demo('all');
      });
      packList.append(btn);
    }
    const scroller = (dir) => {
      const b = el('button', `wfx-ed-scroll wfx-ed-scroll-${dir < 0 ? 'prev' : 'next'}`);
      b.type = 'button';
      const label = dir < 0 ? __('Pacotes anteriores') : __('Mais pacotes');
      b.dataset.tip = label;
      b.setAttribute('aria-label', label);
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${dir < 0 ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'}"/></svg>`;
      b.addEventListener('click', () => packList.scrollBy({ left: dir * Math.max(160, packList.clientWidth * 0.8), behavior: 'smooth' }));
      return b;
    };
    const packPrev = scroller(-1);
    const packNext = scroller(1);
    const packEdges = () => {
      const max = packList.scrollWidth - packList.clientWidth;
      packPrev.hidden = packList.scrollLeft <= 2;
      packNext.hidden = packList.scrollLeft >= max - 2;
      packWrap.classList.toggle('wfx-ed-fade-l', !packPrev.hidden);
      packWrap.classList.toggle('wfx-ed-fade-r', !packNext.hidden);
    };
    packList.addEventListener('scroll', packEdges, { passive: true });
    if (typeof ResizeObserver === 'function') new ResizeObserver(packEdges).observe(packList);
    packWrap.append(packList, packPrev, packNext);
    packsBlock.append(packWrap);

    // ---------- as abas ----------
    const TABS = [['pointer', __('Setinha')], ['effects', __('Efeitos')], ['click', __('Clique')], ['ping', __('Ping')], ['brush', __('Pincel')]];
    const TAB_DEMO = { pointer: 'move', effects: 'trail', click: 'click', ping: 'ping', brush: 'draw' };
    const uid = `wfx${(editorCount += 1)}`;
    const tabBar = el('div', 'wfx-ed-tabs');
    tabBar.setAttribute('role', 'tablist');
    tabBar.setAttribute('aria-label', __('Partes do ponteiro'));
    const tabButtons = new Map();
    const panels = new Map();
    for (const [id, name] of TABS) {
      const tab = el('button', 'wfx-ed-tab', name);
      tab.type = 'button';
      tab.id = `${uid}-tab-${id}`;
      tab.dataset.tab = id;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', `${uid}-panel-${id}`);
      tab.addEventListener('click', () => showTab(id, true));
      tabButtons.set(id, tab);
      tabBar.append(tab);
      const panel = el('div', 'wfx-ed-panel');
      panel.id = `${uid}-panel-${id}`;
      panel.dataset.panel = id;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      panels.set(id, panel);
    }
    tabBar.addEventListener('keydown', (e) => {
      const ids = TABS.map(([id]) => id);
      const at = ids.indexOf(activeTab);
      const to = e.key === 'ArrowRight' ? at + 1 : e.key === 'ArrowLeft' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? ids.length - 1 : null;
      if (to === null) return;
      e.preventDefault();
      const id = ids[(to + ids.length) % ids.length];
      showTab(id, true);
      tabButtons.get(id).focus();
    });
    container.append(tabBar, ...panels.values());
    let activeTab = null;
    function showTab(id, byUser = false) {
      if (!panels.has(id)) id = 'pointer';
      activeTab = id;
      for (const [key, tab] of tabButtons) {
        const on = key === id;
        tab.setAttribute('aria-selected', String(on));
        tab.tabIndex = on ? 0 : -1;
        tab.classList.toggle('active', on);
        panels.get(key).hidden = !on;
      }
      try { localStorage.setItem(TAB_KEY, id); } catch { /* sem armazenamento: começa na primeira */ }
      if (byUser) demo(TAB_DEMO[id]);
    }

    // Imagens próprias (setinha e ping): só aparecem se a página souber mandar (opts.images).
    const images = opts.images || null;
    const canEdit = () => Boolean(images && images.get && window.WssImageEditor);
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.hidden = true;
    let fileKind = null;
    container.append(fileInput);
    const pickFile = (kind) => {
      if (!images) return;
      fileKind = kind;
      fileInput.accept = kind === 'cursor' ? '.png,.gif,.webp,.cur,.ani,image/png,image/gif,image/webp' : '.png,.gif,.webp,.jpg,.jpeg,image/png,image/gif,image/webp,image/jpeg';
      fileInput.value = '';
      fileInput.click();
    };
    // As imagens próprias passam pelo editor (nas Configurações): recortar, ajustar e, na
    // setinha, o ponto do clique. existing: a imagem de agora (só manda de novo se mudou).
    // Sem o editor (a sala antiga), vão direto.
    async function editAndUpload(kind, file, existing = false) {
      const editor = window.WssImageEditor;
      const style = current();
      let edited = null;
      if (editor) {
        edited = await editor.edit(file, { kind, size: CUSTOM_PX[style.size] || 32,
          ...(existing && kind === 'cursor' ? { hx: style.hx, hy: style.hy, tab: 'point' } : {}),
          ...(kind === 'ping' ? { place: pingPlace(style), color: look().color } : {}) });
        if (!edited) return null; // cancelou
      }
      let res = { ok: true };
      if (!edited || edited.blob || !existing) {
        const upload = edited && edited.blob ? new File([edited.blob], kind === 'cursor' ? 'setinha.png' : 'ping.png', { type: edited.blob.type }) : file;
        res = await images.upload(kind, upload);
        if (!res || res.error) return res || { error: __('Não foi possível usar esta imagem.') };
      }
      if (edited && kind === 'cursor') return { ...res, hx: edited.hx, hy: edited.hy };
      if (edited && kind === 'ping' && edited.place) return { ...res, place: pingPlace(edited.place) };
      return res;
    }
    const statusOf = (kind) => (kind === 'cursor' ? skinStatus : pingStatus);
    async function useImage(kind, file, existing = false) {
      const status = statusOf(kind);
      status.textContent = '';
      status.classList.remove('wfx-ed-error');
      let res;
      try {
        res = await editAndUpload(kind, file, existing);
      } catch (err) {
        res = { error: (err && err.message) || __('Não foi possível usar esta imagem.') };
      }
      if (res === null) return; // cancelou no editor
      if (!res || res.error) {
        status.textContent = (res && res.error) || __('Não foi possível usar esta imagem.');
        status.classList.add('wfx-ed-error');
        return;
      }
      if (kind === 'cursor') set({ skin: 'custom', hx: res.hx || 0, hy: res.hy || 0, keepCustom: true });
      else set({ ping: 'image', keepCustom: true, ...(res.place || {}) });
      demo(kind === 'cursor' ? 'click' : 'ping');
    }
    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (file && fileKind) useImage(fileKind, file);
    });
    // Editar a imagem de agora: abre no editor de imagem.
    async function editCurrent(kind) {
      if (!canEdit()) return false;
      const status = statusOf(kind);
      let file;
      try { file = await images.get(kind); } catch (err) {
        status.textContent = (err && err.message) || __('Não foi possível abrir a imagem.');
        status.classList.add('wfx-ed-error');
        return true;
      }
      await useImage(kind, file, true);
      return true;
    }
    const thumb = (url) => {
      const span = el('span', 'wfx-ed-ic wfx-ed-thumb');
      if (url) {
        const img = el('img');
        img.alt = '';
        img.src = url;
        span.append(img);
      } else span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.add}</svg>`;
      return span;
    };
    // O bloco da imagem própria (o mesmo na setinha e no ping): a miniatura, Editar, Trocar e
    // Tirar, e a linha de erro.
    function imageCard(parent, { note, edit, swap, drop }) {
      const card = el('div', 'wfx-ed-imgcard');
      const box = el('div', 'wfx-ed-imgbox');
      // A imagem num invólucro do tamanho dela: a marca do clique vai em % dela.
      const wrap = el('span', 'wfx-ed-imgwrap');
      const img = el('img');
      img.alt = '';
      img.draggable = false;
      wrap.append(img);
      box.append(wrap);
      const side = el('div', 'wfx-ed-imgside');
      const btns = el('div', 'wfx-ed-btns');
      const btnEdit = smallBtn(edit, true);
      btnEdit.hidden = !canEdit();
      const btnSwap = smallBtn(swap);
      const btnDrop = smallBtn(drop);
      btns.append(btnEdit, btnSwap, btnDrop);
      const status = el('p', 'wfx-ed-note wfx-ed-status');
      status.setAttribute('role', 'status');
      side.append(btns);
      if (note) side.append(el('p', 'wfx-ed-note', note));
      side.append(status);
      card.append(box, side);
      parent.append(card);
      return { card, box, wrap, img, btnEdit, btnSwap, btnDrop, status };
    }

    // ---------- Setinha: modelo, tamanho e contorno ----------
    const pointer = panels.get('pointer');
    const skinEntries = Object.entries(SKINS).map(([id, sk]) => [id, sk.label]);
    if (images) skinEntries.push(['custom', __('Imagem própria')]);
    const skinBlock = block(pointer, __('Modelo'));
    let skinOutline = null;
    const skinList = tiles(skinBlock, 'skin', skinEntries, {
      icon: (id) => (id === 'custom' ? thumb(null) : svgIcon(skinMarkup(id), 'wfx-ed-ic-skin')),
      beforePick: (id) => {
        if (id === 'custom' && !current().img) {
          pickFile('cursor');
          return false;
        }
        return true;
      },
      onPick: () => demo('move'),
    });
    // A sua imagem: clicar nela (ou em Editar) abre o editor, na aba do ponto do clique; sem o
    // editor, o clique na miniatura marca a ponta aqui mesmo.
    const skinCard = imageCard(skinBlock, { note: __('PNG, GIF, .cur ou .ani.'), edit: __('Editar'), swap: __('Trocar imagem'), drop: __('Tirar') });
    skinCard.card.classList.add('wfx-ed-imgcard-cursor');
    const hotBox = skinCard.box;
    const hotImg = skinCard.img;
    hotImg.alt = __('A sua setinha');
    const hotMark = el('span', 'wfx-ed-hotmark');
    skinCard.wrap.append(hotMark);
    hotBox.tabIndex = 0;
    hotBox.setAttribute('role', 'button');
    hotBox.setAttribute('aria-label', __('Editar a setinha e o ponto do clique'));
    hotBox.dataset.tip = __('Editar a setinha e o ponto do clique');
    hotBox.classList.add('wfx-ed-hot');
    if (canEdit()) hotBox.classList.add('wfx-ed-editable');
    hotBox.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      editCurrent('cursor');
    });
    hotBox.addEventListener('click', async (e) => {
      if (await editCurrent('cursor')) return;
      const r = hotImg.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const hx = Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
      const hy = Math.round(Math.min(100, Math.max(0, ((e.clientY - r.top) / r.height) * 100)));
      set({ hx, hy });
      demo('click');
    });
    skinCard.btnEdit.addEventListener('click', () => editCurrent('cursor'));
    skinCard.btnSwap.addEventListener('click', () => pickFile('cursor'));
    skinCard.btnDrop.addEventListener('click', async () => {
      if (images && images.remove) await images.remove('cursor');
      set({ skin: 'classic', hx: 0, hy: 0 });
    });
    const skinStatus = skinCard.status;
    const pair = el('div', 'wfx-ed-pair');
    pointer.append(pair);
    segmented(block(pair, __('Tamanho')), 'size', Object.entries(SIZES).map(([id, sz]) => [id, sz.label]), { onPick: () => demo('move') });
    swatches(block(pair, __('Contorno')), 'outline', [
      ...Object.entries(OUTLINES).map(([id, o]) => [id, o.label, o.hex]),
      ...OUTLINE_COLORS.map((hex) => [hex, OUTLINE_NAMES[hex] || `#${hex}`, `#${hex}`]),
    ], { onPick: () => demo('move') });

    // ---------- Efeitos: efeito, rastro e reação à voz ----------
    const effects = panels.get('effects');
    tiles(block(effects, __('Efeito')), 'aura', Object.entries(AURAS), { icon: (id) => svgIcon(AURA_ICONS[id] || ICONS.none), onPick: () => demo('move') });
    const trailGlyph = { hearts: '♥', sparkles: '✦', snow: '❄', notes: '♪' };
    tiles(block(effects, __('Rastro')), 'trail', Object.entries(TRAILS), {
      icon: (id) => (id === 'none' ? svgIcon(ICONS.none) : el('span', `wfx-ed-ic wfx-ed-trail wfx-ed-trail-${id}`, trailGlyph[id] || '')),
      onPick: () => demo('trail'),
    });
    tiles(block(effects, __('Reação à voz')), 'voice', Object.entries(VOICES), { icon: (id) => svgIcon(VOICE_ICONS[id] || ICONS.none), onPick: () => demo('voice') });

    // ---------- Clique ----------
    tiles(block(panels.get('click'), __('Clique e rodinha')), 'click', Object.entries(CLICKS), { icon: (id) => svgIcon(CLICK_ICONS[id] || ICONS.none), onPick: () => demo('click') });

    // ---------- Ping: estilo, emoji ou imagem, e o som ----------
    const pingPanel = panels.get('ping');
    const glyph = (id, style) => {
      const span = el('span', 'wfx-ed-ic wfx-pp-glyph');
      if (id === 'emoji') span.textContent = EMOJIS[style.emoji] || EMOJIS.eyes;
      else if (id === 'image') {
        if (style.pingImg) {
          const img = el('img');
          img.alt = '';
          img.src = style.pingImg;
          span.append(img);
        } else span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.add}</svg>`;
      } else span.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${PING_GLYPHS[id] || PING_GLYPHS.classic}</svg>`;
      return span;
    };
    const pingEntries = Object.entries(PINGS).filter(([id]) => id !== 'image' || images);
    const pingStyleBlock = block(pingPanel, __('Estilo'));
    const pingList = tiles(pingStyleBlock, 'ping', pingEntries, {
      icon: (id) => glyph(id, current()),
      beforePick: (id) => {
        if (id === 'image' && !current().pingImg) { pickFile('ping'); return false; }
        return true;
      },
      onPick: () => demo('ping'),
    });
    const emojiBlock = block(pingPanel, __('Emoji'));
    const emojiList = el('div', 'wfx-ed-emojis');
    const emojiButtons = [];
    for (const [id, e] of Object.entries(EMOJIS)) {
      const b = el('button', 'wfx-ed-emoji', e);
      b.type = 'button';
      b.dataset.key = 'emoji';
      b.dataset.value = id;
      b.setAttribute('aria-label', __('Emoji {e}', { e }));
      b.addEventListener('click', () => { set({ emoji: id }); demo('ping'); });
      emojiButtons.push(b);
      emojiList.append(b);
    }
    controls.push({ key: 'emoji', buttons: emojiButtons });
    emojiBlock.append(emojiList);
    const pingImageBlock = block(pingPanel, __('Imagem'));
    const pingCard = imageCard(pingImageBlock, { edit: __('Editar posição e imagem'), swap: __('Trocar imagem'), drop: __('Tirar') });
    pingCard.img.alt = __('A imagem do seu ping');
    pingCard.box.classList.add('wfx-ed-imgbox-ping');
    pingCard.btnEdit.addEventListener('click', () => editCurrent('ping'));
    pingCard.btnSwap.addEventListener('click', () => pickFile('ping'));
    pingCard.btnDrop.addEventListener('click', async () => {
      if (images && images.remove) await images.remove('ping');
      set({ ping: 'emoji' });
      demo('ping');
    });
    const pingStatus = pingCard.status;
    tiles(block(pingPanel, __('Som')), 'pingSound', Object.entries(PING_SOUNDS), { text: true, onPick: (id) => playPing(id) });

    // ---------- Pincel: estilo e espessura ----------
    const brushPanel = panels.get('brush');
    tiles(block(brushPanel, __('Estilo')), 'brush', Object.entries(BRUSHES), { icon: (id) => svgIcon(BRUSH_ICONS[id] || BRUSH_ICONS.normal, 'wfx-ed-ic-brush'), onPick: () => demo('draw') });
    segmented(block(brushPanel, __('Espessura')), 'width', Object.entries(WIDTHS).map(([id, w]) => [id, w.label]), { onPick: () => demo('draw') });

    let savedTab = null;
    try { savedTab = localStorage.getItem(TAB_KEY); } catch { /* sem armazenamento */ }
    showTab(savedTab || 'pointer');

    function render() {
      const style = current();
      const { color = '#4d8dff', ink = '#fff', letter = '?', photo = null } = look();
      container.style.setProperty('--c', color);
      for (const { key, buttons } of controls) {
        for (const btn of buttons) {
          const on = style[key] === btn.dataset.value;
          btn.classList.toggle('active', on);
          btn.setAttribute('aria-pressed', String(on));
        }
      }
      // Os modelos com o contorno escolhido.
      const outline = outlineHex(style.outline);
      if (skinOutline !== outline) {
        skinOutline = outline;
        for (const btn of skinList.children) {
          if (btn.dataset.value === 'custom') continue;
          btn.querySelector('.wfx-ed-ic').replaceWith(svgIcon(skinMarkup(btn.dataset.value, '', outline), 'wfx-ed-ic-skin'));
        }
      }
      // Setinha própria: a miniatura no quadradinho e o bloco com a imagem.
      const skinThumb = skinList.querySelector('[data-value="custom"] .wfx-ed-thumb');
      if (skinThumb) skinThumb.replaceWith(thumb(style.img || null));
      skinCard.card.hidden = style.skin !== 'custom';
      if (style.img && hotImg.getAttribute('src') !== style.img) hotImg.src = style.img;
      hotMark.style.left = `${style.hx}%`;
      hotMark.style.top = `${style.hy}%`;
      // Ping: os ícones do emoji e da imagem acompanham; o emoji e a imagem só com eles.
      for (const btn of pingList.children) {
        if (btn.dataset.value === 'emoji' || btn.dataset.value === 'image') btn.querySelector('.wfx-ed-ic').replaceWith(glyph(btn.dataset.value, style));
      }
      emojiBlock.hidden = style.ping !== 'emoji';
      pingImageBlock.hidden = style.ping !== 'image';
      if (style.pingImg && pingCard.img.getAttribute('src') !== style.pingImg) pingCard.img.src = style.pingImg;
      for (const btn of packList.children) {
        const pack = normalize({ ...DEFAULTS, ...PACKS[btn.dataset.pack].style });
        const on = Object.keys(DEFAULTS).every((key) => pack[key] === style[key]);
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
      }
      packEdges();
      fake.style.setProperty('--c', color);
      fake.style.setProperty('--ink', ink);
      fakeBadge.textContent = photo ? '' : letter;
      fakeBadge.style.backgroundImage = photo ? `url("${photo}")` : '';
      fakeBadge.classList.toggle('has-photo', Boolean(photo));
      // A moldura da foto, como os outros veem (a personalizada só com a imagem).
      const { frame = 'none', frameImg = null } = look();
      fakeBadge.dataset.photoFrame = frame === 'custom' && !frameImg ? 'none' : frame;
      fakeBadge.style.setProperty('--frame-color', color);
      if (frame === 'custom' && frameImg) fakeBadge.style.setProperty('--frame-img', `url("${frameImg}")`);
      else fakeBadge.style.removeProperty('--frame-img');
      applyCursor(fake, style);
    }

    // ---- a prévia funcionando de verdade, do mesmo jeito que numa transmissão: clique e
    // rodinha mostram a animação; Alt + clique dá o ping (ao soltar, sem arrastar); Alt +
    // arrastar desenha (com Shift junto, ou apertado no meio, termina em flecha), e o
    // traço fica enquanto o Alt continuar apertado; soltou o Alt, ele some.
    const state = {};
    let gesture = null; // { id, x, y, stroke, arrow }
    const held = []; // traços feitos com o Alt ainda apertado
    let altUsed = false;
    const local = (e) => {
      const r = preview.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top, r];
    };
    let fakeAt = [0, 0]; // onde a setinha de mentira está (o clique de teste sai ali)
    // Por left/top, como na sala e na camada: a reação à voz (escala, giro) fica em volta da
    // ponta. Com transform, ela escalava e girava a posição junto e o mouse saía do lugar.
    const place = (x, y) => {
      fakeAt = [x, y];
      fake.hidden = false;
      fake.style.left = `${x}px`;
      fake.style.top = `${y}px`;
      trail(preview, state, x, y, current(), look().color || '#4d8dff', 'px');
    };
    const pathFor = (pts) => {
      const f = (n) => Math.round(n * 10000) / 10000;
      if (pts.length < 4) return `M${f(pts[0])} ${f(pts[1])}`;
      let d = `M${f(pts[0])} ${f(pts[1])}`;
      for (let i = 2; i + 3 < pts.length; i += 2) d += `Q${f(pts[i])} ${f(pts[i + 1])} ${f((pts[i] + pts[i + 2]) / 2)} ${f((pts[i + 1] + pts[i + 3]) / 2)}`;
      return `${d}L${f(pts[pts.length - 2])} ${f(pts[pts.length - 1])}`;
    };
    function startStroke(arrow = false) {
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'wfx-ed-stroke');
      svg.setAttribute('viewBox', '0 0 1 1');
      svg.setAttribute('preserveAspectRatio', 'none');
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      svg.append(path);
      preview.insertBefore(svg, fake);
      const view = { svg, points: [], brush: brush(svg, path, current(), look().color || '#4d8dff', pathFor, { arrow }) };
      return view;
    }
    function endStroke(view) {
      if (!view) return;
      view.svg.classList.add('wfx-ed-fading');
      view.svg.addEventListener('animationend', () => view.svg.remove(), { once: true });
    }
    const releaseHeld = () => { for (const view of held.splice(0)) endStroke(view); };
    // Some a prévia (aba trocada, janela escondida): o traço em andamento e os seguros somem.
    const release = () => { if (gesture) finish(gesture, true); releaseHeld(); };
    const move = (e) => {
      const [x, y, r] = local(e);
      place(x, y);
      const g = gesture;
      if (!g || e.pointerId !== g.id) return;
      if (e.shiftKey && !g.arrow) {
        g.arrow = true; // Shift no meio do traço: vira flecha
        if (g.stroke) g.stroke.brush.setArrow(true);
      }
      if (!g.stroke) {
        if (Math.hypot(x - g.x, y - g.y) < 6) return;
        g.stroke = startStroke(g.arrow);
        g.stroke.points.push(g.x / r.width, g.y / r.height);
      }
      g.stroke.points.push(x / r.width, y / r.height);
      g.stroke.brush.update(g.stroke.points);
    };
    // Sem gesto, um movimento por quadro (o mouse manda bem mais que isso).
    let moveFrame = 0, latestMove = null;
    const cancelMove = () => { cancelAnimationFrame(moveFrame); moveFrame = 0; latestMove = null; };
    preview.addEventListener('pointermove', (e) => {
      if (gesture) { cancelMove(); move(e); return; }
      latestMove = { clientX: e.clientX, clientY: e.clientY };
      if (!moveFrame) moveFrame = requestAnimationFrame(() => {
        moveFrame = 0; const event = latestMove; latestMove = null;
        if (event && visible()) move(event);
      });
    });
    preview.addEventListener('pointerleave', () => { cancelMove(); fake.hidden = true; state.trailPos = null; });
    preview.addEventListener('contextmenu', (e) => e.preventDefault());
    preview.addEventListener('pointerdown', (e) => {
      cancelMove();
      e.preventDefault();
      preview.focus();
      const [x, y] = local(e);
      place(x, y);
      if (gesture) finish(gesture, true);
      if (e.altKey) {
        if (e.button !== 0) return;
        altUsed = true;
        gesture = { id: e.pointerId, x, y, stroke: null, arrow: e.shiftKey };
        try { preview.setPointerCapture(e.pointerId); } catch {}
        return;
      }
      showClick(e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left');
    });
    // keep: o Alt ainda está apertado (o traço fica até soltar).
    function finish(g, cancelled, keep = false) {
      if (gesture === g) gesture = null;
      if (g.stroke) {
        if (keep && !cancelled) held.push(g.stroke);
        else endStroke(g.stroke);
      } else if (!cancelled) showPing(g.x, g.y);
    }
    preview.addEventListener('pointerup', (e) => { if (gesture && e.pointerId === gesture.id) finish(gesture, false, e.altKey); });
    preview.addEventListener('pointercancel', (e) => { if (gesture && e.pointerId === gesture.id) finish(gesture, true); });
    const win = preview.ownerDocument.defaultView;
    const onKeyUp = (e) => {
      if (!preview.isConnected) { win.removeEventListener('keyup', onKeyUp); win.removeEventListener('blur', releaseHeld); return; }
      if (e.key !== 'Alt') return;
      releaseHeld();
      if (altUsed) e.preventDefault(); // soltar o Alt depois de desenhar não abre o menu do navegador
      altUsed = false;
    };
    win.addEventListener('keyup', onKeyUp);
    win.addEventListener('blur', releaseHeld);
    preview.addEventListener('wheel', (e) => {
      e.preventDefault();
      const kind = scrollKind(e);
      if (kind) showClick(kind);
    }, { passive: false });

    function showClick(kind) {
      const { color = '#4d8dff' } = look();
      click(preview, `${fakeAt[0]}px`, `${fakeAt[1]}px`, kind, current(), color);
    }
    function showPing(x, y) {
      const { color = '#4d8dff', name = '' } = look();
      const style = current();
      const r = preview.getBoundingClientRect();
      if (!ping(preview, `${x}px`, `${y}px`, style, color, name || __('Você'), x > r.width * 0.7)) classicPing(preview, x, y, color, name || __('Você'));
      playPing(style.pingSound);
    }

    // Demonstração automática ao escolher (pra ver na hora como fica).
    const demoTimers = new Set(), demoStrokes = new Set();
    let disposed = false;
    const visible = () => !disposed && container.isConnected && !document.hidden
      && !container.closest('[hidden],dialog:not([open]),details:not([open])');
    function stopDemo() {
      for (const timer of demoTimers) clearTimeout(timer);
      demoTimers.clear();
      for (const view of demoStrokes) view.svg.remove();
      demoStrokes.clear();
    }
    function scheduleDemo(step, delay) {
      const timer = setTimeout(() => {
        demoTimers.delete(timer);
        if (visible()) step(); else stopDemo();
      }, delay);
      demoTimers.add(timer);
    }
    function demo(what) {
      stopDemo(); cancelMove();
      if (!visible()) return;
      const r = preview.getBoundingClientRect();
      if (!r.width) return;
      const cx = r.width * 0.42;
      const cy = r.height * 0.5;
      if (what === 'ping' || what === 'all') showPing(r.width * 0.62, cy);
      // Fala de mentira: o volume sobe e desce por 2 s, parado no meio.
      if (what === 'voice') {
        place(cx, cy);
        let i = 0;
        const step = () => {
          const t = i * 0.06;
          const v = i >= 34 ? 0 : Math.max(0, Math.sin(t * 9) * 0.5 + Math.sin(t * 23) * 0.3 + 0.35) * (1 - i / 40);
          setVoice(fake, v);
          i += 1;
          if (i <= 34) scheduleDemo(step, 60);
        };
        step();
      }
      if (what === 'draw' || what === 'all') {
        const view = startStroke();
        demoStrokes.add(view);
        let i = 0;
        const step = () => {
          const t = i / 24;
          view.points.push(0.12 + t * 0.5, 0.62 + Math.sin(t * Math.PI * 2.2) * 0.18);
          view.brush.update(view.points);
          i += 1;
          if (i <= 24) scheduleDemo(step, 22);
          else { demoStrokes.delete(view); endStroke(view); }
        };
        step();
      }
      if (what === 'move' || what === 'trail' || what === 'click' || what === 'all') {
        let i = 0;
        const step = () => {
          const t = i / 18;
          place(cx - 60 + t * 120, cy + Math.sin(t * Math.PI * 2) * 22);
          i += 1;
          if (i <= 18) scheduleDemo(step, 28);
          else if (what === 'click' || what === 'all') showClick('left');
        };
        step();
      }
    }

    const syncVisibility = () => {
      if (!visible()) { stopDemo(); cancelMove(); release(); if (!fake.hidden) fake.hidden = true; state.trailPos = null; }
    };
    const observer = new MutationObserver(syncVisibility);
    // Só mudanças de visibilidade; transformações/partículas não acionam o observador.
    observer.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['hidden', 'open'] });
    document.addEventListener('visibilitychange', syncVisibility);
    function destroy() {
      if (disposed) return;
      disposed = true; syncVisibility(); observer.disconnect();
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('pagehide', destroy);
    }
    window.addEventListener('pagehide', destroy, { once: true });
    render();
    return { refresh: render, demo, destroy };
  }

  // O ping clássico, só pra prévia do editor (as páginas têm o delas).
  function classicPing(layer, x, y, color, name) {
    const mark = document.createElement('div');
    mark.className = 'wfx-ping wfx-ping-classic';
    mark.style.left = `${x}px`;
    mark.style.top = `${y}px`;
    mark.style.setProperty('--c', color);
    mark.append(part('wfx-wave'), part('wfx-wave wfx-wave-2'), part('wfx-tg-dot'));
    mark.addEventListener('animationend', (e) => { if (e.target === mark) mark.remove(); });
    layer.append(mark);
  }

  const api = {
    DEFAULTS, SKINS, SIZES, AURAS, TRAILS, CLICKS, PINGS, EMOJIS, PING_SOUNDS, BRUSHES, WIDTHS, PACKS, OUTLINES, OUTLINE_COLORS,
    PING_ANIMS, PING_RINGS, PING_PLACE, PING_LIMITS, pingPlace, pingImage,
    normalize, isDefault, outlineHex, scrollKind, skinMarkup, applyCursor, cursorImage, cursorAnim, customBox, trail, click, ping, playPing, brush, editor,
    setVoice, voiceLevel, createVoiceSmoother,
  };
  if (typeof window !== 'undefined') window.WssFx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

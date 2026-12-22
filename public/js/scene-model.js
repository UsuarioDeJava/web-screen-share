// Cenas das transmissões (estilo OBS): o formato e as mudanças, iguais no servidor e na sala.
// Cada pessoa que transmite tem cenas (uma no ar por vez) com camadas por cima do vídeo:
// texto, imagem, forma, relógio, cronômetro, o chat da sala e uma página da web. Os moderadores
// dela (gente ou bot) editam junto.
//
// Coordenadas: x, y é o centro da camada, de 0 a 1 no quadro do vídeo; w é a largura (fração
// da largura do quadro) e h a altura (fração da altura) nas formas; na imagem, a altura sai
// da proporção (ar). Tamanhos em px são px num quadro de 1080 de altura (escalam com o vídeo).
// No texto, w é a largura para quebrar linha (0: sem quebrar). Na imagem, cropL/T/R/B é o que
// sai de cada lado da imagem (fração dela) e ar é a proporção do que aparece. Na página da web,
// w e h como nas formas, e zoom é a escala da página dentro da caixa.
// No Node (servidor, testes, app), a tradução (__) vem de shared/i18n.js; no navegador ela já carregou.
if (typeof __ === 'undefined' && typeof require === 'function') require('../../desktop/shared/i18n.js');
(() => {
  const LIMITS = Object.freeze({ scenes: 12, layers: 60, mods: 30, text: 600, name: 40, done: 60 });
  const TYPES = ['text', 'image', 'shape', 'clock', 'timer', 'chat', 'web'];
  const FONTS = {
    sans: __('Sem serifa'), display: __('Pesada'), impact: 'Impact', serif: __('Serifada'), round: __('Arredondada'), mono: __('Monoespaçada'), hand: __('Manuscrita'),
  };
  const ENTER = { none: __('Nenhuma'), fade: __('Aparecer'), up: __('Subir'), down: __('Descer'), left: __('Da direita'), right: __('Da esquerda'), zoom: __('Zoom'), pop: __('Saltar') };
  const LOOP = { none: __('Nenhum'), pulse: __('Pulsar'), float: __('Flutuar'), spin: __('Girar'), blink: __('Piscar'), shake: __('Tremer'), glow: __('Brilhar'), marquee: __('Letreiro') };
  const CLOCK = { hm: '14:30', hms: '14:30:05', date: '04/12/2026', datetime: '04/12 14:30', weekday: 'Sexta, 14:30' };
  const TIMER = { live: __('Tempo ao vivo'), countdown: __('Contagem regressiva'), stopwatch: __('Cronômetro') };
  const SHAPES = { rect: __('Retângulo'), circle: __('Círculo') };
  const ALIGN = ['left', 'center', 'right'];

  const ID = /^[a-z0-9]{4,24}$/;
  const HEX = /^#[0-9a-f]{6}$/;
  const ASSET = /^\/scene-asset\/[a-f0-9]{32}\.(png|gif|webp|jpg)$/;
  // Página da web: só https, sem usuário e senha no endereço.
  function webUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 600) return '';
    try {
      const u = new URL(raw.trim());
      if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return '';
      return u.href;
    } catch { return ''; }
  }

  const num = (v, min, max, def) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def);
  const int = (v, min, max, def) => Math.round(num(v, min, max, def));
  const color = (v, def) => (typeof v === 'string' && HEX.test(v.toLowerCase()) ? v.toLowerCase() : def);
  const optColor = (v) => (v === '' || v === null ? '' : color(v, ''));
  const pick = (v, options, def) => (typeof v === 'string' && Object.hasOwn(options, v) ? v : def);
  const bool = (v, def) => (typeof v === 'boolean' ? v : def);
  const str = (v, max, def = '') => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').slice(0, max) : def);
  const line = (v, max, def = '') => str(v, max, def).replace(/\s+/g, ' ').trim() || def;
  let seq = 0;
  const newId = () => `${Date.now().toString(36)}${(seq++ % 1296).toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(0, 24);

  function validZone(tz) {
    if (typeof tz !== 'string' || !/^[A-Za-z0-9_+\-/]{1,40}$/.test(tz)) return null;
    try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return null; }
  }

  // Os padrões de cada tipo (o que falta numa camada que chegou).
  const TEXT_DEFAULTS = {
    font: 'sans', size: 64, color: '#ffffff', bold: true, italic: false, align: 'center', spacing: 0, lineH: 1.15,
    stroke: '#000000', strokeW: 0, shadow: 0.6, bg: '#000000', bgA: 0, pad: 16, radius: 12,
  };
  function cleanText(raw, out) {
    const d = TEXT_DEFAULTS;
    out.font = pick(raw.font, FONTS, d.font);
    out.size = int(raw.size, 8, 400, d.size);
    out.color = color(raw.color, d.color);
    out.bold = bool(raw.bold, d.bold);
    out.italic = bool(raw.italic, d.italic);
    out.align = ALIGN.includes(raw.align) ? raw.align : d.align;
    out.spacing = num(raw.spacing, -5, 40, d.spacing);
    out.lineH = num(raw.lineH, 0.8, 2.5, d.lineH);
    out.stroke = color(raw.stroke, d.stroke);
    out.strokeW = num(raw.strokeW, 0, 24, d.strokeW);
    out.shadow = num(raw.shadow, 0, 1, d.shadow);
    out.bg = color(raw.bg, d.bg);
    out.bgA = num(raw.bgA, 0, 1, d.bgA);
    out.pad = int(raw.pad, 0, 120, d.pad);
    out.radius = int(raw.radius, 0, 300, d.radius);
    out.w = num(raw.w, 0, 3, 0);
  }

  // Uma camada válida (ou null). Valores estranhos viram o padrão; o que não é do tipo sai.
  function cleanLayer(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !TYPES.includes(raw.type)) return null;
    const type = raw.type;
    const out = {
      id: typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : newId(),
      type,
      name: line(raw.name, LIMITS.name, ''),
      x: num(raw.x, -1, 2, 0.5),
      y: num(raw.y, -1, 2, 0.5),
      rot: num(raw.rot, -360, 360, 0),
      opacity: num(raw.opacity, 0, 1, 1),
      visible: bool(raw.visible, true),
      locked: bool(raw.locked, false),
      enter: pick(raw.enter, ENTER, 'fade'),
      loop: pick(raw.loop, LOOP, 'none'),
      speed: num(raw.speed, 0.25, 4, 1),
    };
    if (type === 'text') {
      out.text = str(raw.text, LIMITS.text, __('Texto'));
      cleanText(raw, out);
    } else if (type === 'clock') {
      out.format = pick(raw.format, CLOCK, 'hm');
      out.tz = validZone(raw.tz) || 'America/Sao_Paulo';
      cleanText(raw, out);
    } else if (type === 'timer') {
      out.mode = pick(raw.mode, TIMER, 'live');
      out.target = int(raw.target, 0, 8.64e15, 0);
      out.start = int(raw.start, 0, 8.64e15, 0);
      out.acc = int(raw.acc, 0, 8.64e12, 0);
      out.run = bool(raw.run, false);
      out.done = line(raw.done, LIMITS.done, '');
      cleanText(raw, out);
    } else if (type === 'chat') {
      // As últimas mensagens da sala: quantas linhas, se somem depois de um tempo (s) e os
      // nomes coloridos. w: a largura da caixa.
      out.lines = int(raw.lines, 1, 12, 6);
      out.fade = int(raw.fade, 0, 600, 0);
      out.names = bool(raw.names, true);
      cleanText(raw, out);
      out.w = num(raw.w, 0.06, 3, 0.3);
    } else if (type === 'image') {
      if (typeof raw.src !== 'string' || !ASSET.test(raw.src)) return null;
      out.src = raw.src;
      out.w = num(raw.w, 0.005, 3, 0.25);
      out.ar = num(raw.ar, 0.02, 50, 1);
      out.radius = int(raw.radius, 0, 50, 0); // % do lado menor
      out.shadow = num(raw.shadow, 0, 1, 0);
      out.flipX = bool(raw.flipX, false);
      // O corte (Alt + arrastar uma alça): sobra pelo menos 5% da imagem em cada eixo.
      out.cropL = num(raw.cropL, 0, 0.95, 0);
      out.cropR = num(raw.cropR, 0, 0.95 - out.cropL, 0);
      out.cropT = num(raw.cropT, 0, 0.95, 0);
      out.cropB = num(raw.cropB, 0, 0.95 - out.cropT, 0);
    } else if (type === 'web') {
      out.url = webUrl(raw.url);
      out.w = num(raw.w, 0.02, 3, 0.32);
      out.h = num(raw.h, 0.02, 3, 0.5);
      out.zoom = num(raw.zoom, 0.25, 3, 1);
      out.radius = int(raw.radius, 0, 540, 12);
    } else if (type === 'shape') {
      out.shape = pick(raw.shape, SHAPES, 'rect');
      out.w = num(raw.w, 0.002, 3, 0.3);
      out.h = num(raw.h, 0.002, 3, 0.12);
      out.fill = color(raw.fill, '#5b6cff');
      out.fill2 = optColor(raw.fill2);
      out.angle = int(raw.angle, 0, 360, 135);
      out.fillA = num(raw.fillA, 0, 1, 1);
      out.border = color(raw.border, '#ffffff');
      out.borderW = num(raw.borderW, 0, 40, 0);
      out.radius = int(raw.radius, 0, 540, 16);
      out.shadow = num(raw.shadow, 0, 1, 0);
    }
    if (!out.name) out.name = defaultName(out);
    return out;
  }

  function defaultName(layer) {
    if (layer.type === 'text') return line(layer.text, 28, __('Texto'));
    if (layer.type === 'clock') return __('Relógio');
    if (layer.type === 'chat') return __('Chat');
    if (layer.type === 'timer') return TIMER[layer.mode] || __('Cronômetro');
    if (layer.type === 'image') return __('Imagem');
    if (layer.type === 'web') { try { return new URL(layer.url).hostname.replace(/^www\./, '') || __('Página da web'); } catch { return __('Página da web'); } }
    return SHAPES[layer.shape] || __('Forma');
  }

  function cleanScene(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const layers = [];
    const seen = new Set();
    for (const item of Array.isArray(raw.layers) ? raw.layers.slice(0, LIMITS.layers) : []) {
      const layer = cleanLayer(item);
      if (!layer || seen.has(layer.id)) continue;
      seen.add(layer.id);
      layers.push(layer);
    }
    return {
      id: typeof raw.id === 'string' && ID.test(raw.id) ? raw.id : newId(),
      name: line(raw.name, LIMITS.name, __('Cena')),
      layers,
    };
  }

  // Moderador: uma conta (a:), um nick (n:) ou um bot (b:).
  const cleanMod = (raw) => (raw && typeof raw.key === 'string' && /^[anb]:.{1,80}$/.test(raw.key)
    ? { key: raw.key, name: line(raw.name, 80, raw.key.slice(2)) } : null);

  // O documento de uma pessoa: as cenas, a que está no ar e os moderadores.
  function cleanDoc(raw) {
    const doc = { scenes: [], active: null, mods: [] };
    if (raw && typeof raw === 'object') {
      const seen = new Set();
      for (const item of Array.isArray(raw.scenes) ? raw.scenes.slice(0, LIMITS.scenes) : []) {
        const scene = cleanScene(item);
        if (scene && !seen.has(scene.id)) { seen.add(scene.id); doc.scenes.push(scene); }
      }
      if (typeof raw.active === 'string' && seen.has(raw.active)) doc.active = raw.active;
      const keys = new Set();
      for (const item of Array.isArray(raw.mods) ? raw.mods.slice(0, LIMITS.mods) : []) {
        const mod = cleanMod(item);
        if (mod && !keys.has(mod.key)) { keys.add(mod.key); doc.mods.push(mod); }
      }
    }
    if (!doc.scenes.length) doc.scenes.push(cleanScene({ name: __('Cena 1'), layers: [] }));
    return doc;
  }

  const findScene = (doc, id) => doc.scenes.find((s) => s.id === id) || null;
  const liveScene = (doc) => (doc.active ? findScene(doc, doc.active) : null);

  // Aplica uma mudança (já conferida) no documento. Devolve a mudança como ficou (com a camada
  // limpa, para mandar igual a todo mundo) ou { error }. owner: quem mexe é a dona (moderadores
  // não mexem nos moderadores).
  function apply(doc, op, { owner = false } = {}) {
    if (!op || typeof op !== 'object' || typeof op.t !== 'string') return { error: __('Mudança inválida.') };
    const scene = typeof op.scene === 'string' ? findScene(doc, op.scene) : null;
    switch (op.t) {
      case 'layer:add': {
        if (!scene) return { error: __('Essa cena não existe mais.') };
        if (scene.layers.length >= LIMITS.layers) return { error: __('Uma cena pode ter até {layers} camadas.', { layers: LIMITS.layers }) };
        const layer = cleanLayer(op.layer);
        if (!layer) return { error: __('Camada inválida.') };
        if (scene.layers.some((l) => l.id === layer.id)) layer.id = newId();
        const index = Number.isInteger(op.index) ? Math.min(scene.layers.length, Math.max(0, op.index)) : scene.layers.length;
        scene.layers.splice(index, 0, layer);
        return { t: op.t, scene: scene.id, layer, index };
      }
      case 'layer:set': {
        if (!scene) return { error: __('Essa cena não existe mais.') };
        const i = scene.layers.findIndex((l) => l.id === op.id);
        if (i < 0 || !op.patch || typeof op.patch !== 'object') return { error: __('Essa camada não existe mais.') };
        const { id, type, ...patch } = op.patch;
        const layer = cleanLayer({ ...scene.layers[i], ...patch, id: scene.layers[i].id, type: scene.layers[i].type });
        if (!layer) return { error: __('Camada inválida.') };
        scene.layers[i] = layer;
        return { t: op.t, scene: scene.id, id: layer.id, layer };
      }
      case 'layer:del': {
        if (!scene) return { error: __('Essa cena não existe mais.') };
        const i = scene.layers.findIndex((l) => l.id === op.id);
        if (i < 0) return { t: op.t, scene: scene.id, id: op.id };
        scene.layers.splice(i, 1);
        return { t: op.t, scene: scene.id, id: op.id };
      }
      case 'layer:order': {
        if (!scene || !Array.isArray(op.ids)) return { error: __('Essa cena não existe mais.') };
        const byId = new Map(scene.layers.map((l) => [l.id, l]));
        const next = [];
        for (const id of op.ids) if (byId.has(id)) { next.push(byId.get(id)); byId.delete(id); }
        next.push(...byId.values());
        scene.layers = next;
        return { t: op.t, scene: scene.id, ids: next.map((l) => l.id) };
      }
      case 'layers:set': {
        if (!scene || !Array.isArray(op.layers)) return { error: __('Essa cena não existe mais.') };
        const clean = cleanScene({ id: scene.id, name: scene.name, layers: op.layers });
        scene.layers = clean.layers;
        return { t: op.t, scene: scene.id, layers: scene.layers };
      }
      case 'scene:add': {
        if (doc.scenes.length >= LIMITS.scenes) return { error: __('Dá para ter até {scenes} cenas.', { scenes: LIMITS.scenes }) };
        const made = cleanScene(op.data || {});
        if (findScene(doc, made.id)) made.id = newId();
        for (const layer of made.layers) layer.id = newId();
        const index = Number.isInteger(op.index) ? Math.min(doc.scenes.length, Math.max(0, op.index)) : doc.scenes.length;
        doc.scenes.splice(index, 0, made);
        return { t: op.t, data: made, index };
      }
      case 'scene:set': {
        if (!scene) return { error: __('Essa cena não existe mais.') };
        scene.name = line(op.name, LIMITS.name, scene.name);
        return { t: op.t, scene: scene.id, name: scene.name };
      }
      case 'scene:del': {
        if (!scene) return { t: op.t, scene: op.scene };
        if (doc.scenes.length <= 1) return { error: __('A última cena fica.') };
        doc.scenes = doc.scenes.filter((s) => s !== scene);
        if (doc.active === scene.id) doc.active = null;
        return { t: op.t, scene: scene.id };
      }
      case 'scene:order': {
        if (!Array.isArray(op.ids)) return { error: __('Mudança inválida.') };
        const byId = new Map(doc.scenes.map((s) => [s.id, s]));
        const next = [];
        for (const id of op.ids) if (byId.has(id)) { next.push(byId.get(id)); byId.delete(id); }
        next.push(...byId.values());
        doc.scenes = next;
        return { t: op.t, ids: next.map((s) => s.id) };
      }
      case 'scene:live': {
        if (op.scene !== null && !scene) return { error: __('Essa cena não existe mais.') };
        doc.active = scene ? scene.id : null;
        return { t: op.t, scene: doc.active };
      }
      case 'mods:add': {
        if (!owner) return { error: __('Só quem transmite escolhe os moderadores.') };
        const mod = cleanMod(op.mod);
        if (!mod) return { error: __('Moderador inválido.') };
        if (doc.mods.some((m) => m.key === mod.key)) return { t: op.t, mod };
        if (doc.mods.length >= LIMITS.mods) return { error: __('Dá para ter até {mods} moderadores.', { mods: LIMITS.mods }) };
        doc.mods.push(mod);
        return { t: op.t, mod };
      }
      case 'mods:del': {
        if (!owner) return { error: __('Só quem transmite escolhe os moderadores.') };
        doc.mods = doc.mods.filter((m) => m.key !== op.key);
        return { t: op.t, key: op.key };
      }
      default:
        return { error: __('Mudança inválida.') };
    }
  }

  // Uma mudança que já passou pelo servidor (a resposta ou a de outra pessoa) no documento
  // daqui: sem conferir de novo, só aplicar igual.
  function applyResult(doc, op) {
    const scene = op.scene ? findScene(doc, op.scene) : null;
    switch (op.t) {
      case 'layer:add':
        if (scene && op.layer && !scene.layers.some((l) => l.id === op.layer.id)) scene.layers.splice(Math.min(scene.layers.length, op.index ?? scene.layers.length), 0, op.layer);
        break;
      case 'layer:set':
        if (scene) { const i = scene.layers.findIndex((l) => l.id === op.id); if (i >= 0) scene.layers[i] = op.layer; }
        break;
      case 'layer:del':
        if (scene) scene.layers = scene.layers.filter((l) => l.id !== op.id);
        break;
      case 'layer:order':
        if (scene) { const byId = new Map(scene.layers.map((l) => [l.id, l])); scene.layers = op.ids.map((id) => byId.get(id)).filter(Boolean); }
        break;
      case 'layers:set':
        if (scene) scene.layers = op.layers;
        break;
      case 'scene:add':
        if (op.data && !findScene(doc, op.data.id)) doc.scenes.splice(Math.min(doc.scenes.length, op.index ?? doc.scenes.length), 0, op.data);
        break;
      case 'scene:set':
        if (scene) scene.name = op.name;
        break;
      case 'scene:del':
        doc.scenes = doc.scenes.filter((s) => s.id !== op.scene);
        if (doc.active === op.scene) doc.active = null;
        break;
      case 'scene:order': {
        const byId = new Map(doc.scenes.map((s) => [s.id, s]));
        doc.scenes = op.ids.map((id) => byId.get(id)).filter(Boolean);
        break;
      }
      case 'scene:live':
        doc.active = op.scene;
        break;
      case 'mods:add':
        if (op.mod && !doc.mods.some((m) => m.key === op.mod.key)) doc.mods.push(op.mod);
        break;
      case 'mods:del':
        doc.mods = doc.mods.filter((m) => m.key !== op.key);
        break;
      default:
    }
    return doc;
  }

  // Os textos que mudam sozinhos (relógio e cronômetro), na hora now (ms). since: quando a
  // transmissão começou (o tempo ao vivo).
  const two = (n) => String(n).padStart(2, '0');
  function duration(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600);
    return h ? `${h}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
  }
  const clockParts = new Map();
  function clockText(layer, now) {
    const key = `${layer.tz}|${layer.format}`;
    let fmt = clockParts.get(key);
    if (!fmt) {
      const opts = { timeZone: layer.tz, hour12: false };
      if (layer.format === 'hm') Object.assign(opts, { hour: '2-digit', minute: '2-digit' });
      else if (layer.format === 'hms') Object.assign(opts, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      else if (layer.format === 'date') Object.assign(opts, { day: '2-digit', month: '2-digit', year: 'numeric' });
      else if (layer.format === 'datetime') Object.assign(opts, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      else Object.assign(opts, { weekday: 'long', hour: '2-digit', minute: '2-digit' });
      try { fmt = new Intl.DateTimeFormat(WssI18n.locale(), opts); } catch { fmt = new Intl.DateTimeFormat(WssI18n.locale(), { hour: '2-digit', minute: '2-digit' }); }
      clockParts.set(key, fmt);
    }
    const text = fmt.format(new Date(now)).replace(/\s*,\s*/, ', ');
    return layer.format === 'weekday' ? text.charAt(0).toUpperCase() + text.slice(1).replace('-feira', '') : text;
  }
  function liveText(layer, now, since) {
    if (layer.type === 'clock') return clockText(layer, now);
    if (layer.type !== 'timer') return layer.text || '';
    if (layer.mode === 'live') return duration(since ? now - since : 0);
    if (layer.mode === 'countdown') {
      const left = layer.target - now;
      return left <= 0 && layer.done ? layer.done : duration(Math.max(0, Math.ceil(left / 1000) * 1000));
    }
    return duration(layer.acc + (layer.run && layer.start ? now - layer.start : 0));
  }
  const ticks = (layer) => layer.type === 'clock' || layer.type === 'timer';

  const api = {
    LIMITS, TYPES, FONTS, ENTER, LOOP, CLOCK, TIMER, SHAPES, TEXT_DEFAULTS, ASSET,
    newId, cleanLayer, cleanScene, cleanDoc, apply, applyResult, findScene, liveScene, liveText, ticks, duration, validZone,
  };
  if (typeof window !== 'undefined') window.WssSceneModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();

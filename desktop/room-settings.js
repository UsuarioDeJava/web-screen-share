// Adaptador para os controles da página já conectada. Usa os mesmos eventos e
// armazenamento do perfil da sala, sem criar outra conexão ou alterar o servidor.
require('./shared/i18n'); // __ e __n (textos traduzidos)
async function readRoomSettings(section) {
  if (section === 'obs-overlay') {
    const info = await window.wssDesktop?.displays?.();
    return { overlaySupported:Boolean(info?.overlay), displays:info?.displays || [], obsDisplay:info?.obsDisplay || 'off' };
  }
  if (window.wssRoomSettings?.version === 1) return window.wssRoomSettings.read(section);
  const $ = (id) => document.getElementById(id);
  if (!$('app') || $('app').hidden || !$('me-name')?.textContent.trim()) {
    return { available: false, reason: __('Entre na sala para configurar seu perfil e ponteiro.') };
  }
  if (section === 'diagnostics') return { available: true, diagnostics: $('diag-output')?.textContent || '' };
  if (section === 'obs') {
    const displays = await window.wssDesktop?.displays?.();
    const response = await fetch('/status', { cache: 'no-store' });
    if (!response.ok) throw new Error(__('Não foi possível consultar o suporte OBS do servidor.'));
    const status = await response.json();
    return {
      available: true, supported: Boolean(status.obs), name: $('me-name').textContent.trim(),
      url: `${location.origin}/obs/${encodeURIComponent($('me-name').textContent.trim())}`,
      certificateWarning: location.protocol === 'https:' && !status.certificate,
      overlaySupported: Boolean(displays?.overlay), displays: displays?.displays || [],
      obsDisplay: displays?.obsDisplay || 'off',
    };
  }
  const adapterRoot = document.documentElement;
  adapterRoot.setAttribute('data-wss-settings-adapter', String(Number(adapterRoot.getAttribute('data-wss-settings-adapter') || 0) + 1));
  try {
    const profile = $('profile-dialog');
    if (profile && !profile.open) {
      $('btn-profile')?.click();
      if (profile.open) profile.close();
    }
    const img = $('profile-avatar')?.querySelector('img');
    const photoSource = img?.src || $('profile-avatar')?.style.backgroundImage.match(/^url\((["']?)(.*?)\1\)$/)?.[2];
    let photo = null;
    if (photoSource) {
      const url = new URL(photoSource, location.href);
      if (url.origin === location.origin && url.pathname.startsWith('/avatar/')) photo = url.href;
    }
    // Os que dá para trocar (e os globais do app) vêm à parte; aqui, só os fixos da sala.
    const shortcuts = [...document.querySelectorAll('#keys-dialog dt')].filter((node) => !node.hidden && !node.nextElementSibling?.hidden && !node.dataset.keyId && !('keyGlobal' in node.dataset))
      .map((node) => ({ keys: node.textContent.trim(), action: node.nextElementSibling?.textContent.trim() || '' }));
    const controls = $('control-dialog');
    const controlWasOpen = Boolean(controls?.open);
    if (controls && !controlWasOpen) {
      $('btn-cursor')?.click();
      const end = Date.now() + 1000;
      while (!controls.open && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const controlPeople = [...document.querySelectorAll('#control-list .control-person')].map((node) => ({
      name: node.querySelector('.control-name')?.textContent || '',
      active: node.classList.contains('is-active'), disabled: Boolean(node.querySelector('button')?.disabled),
    }));
    const controlNote = $('control-note') && !$('control-note').hidden ? $('control-note').textContent : '';
    const nativeCaps = await window.wssDesktop?.caps?.();
    if (nativeCaps && !nativeCaps.control) for (const person of controlPeople) if (!person.active) person.disabled = true;
    if (controls?.open && !controlWasOpen) controls.close();
    // Cor: a escolhida (#rrggbb), a de antes da cor livre (só o tom), a automática do nick,
    // a que aparece agora no mouse/marcações, as recentes e as que mais aparecem na foto.
    const name = $('me-name').textContent.trim();
    const hslHex = (h, s, l) => {
      const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
      const f = (n) => { const k = (n + h / 30) % 12; return Math.round((l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255).toString(16).padStart(2, '0'); };
      return `#${f(0)}${f(8)}${f(4)}`;
    };
    let autoHue = 0;
    for (const ch of name) autoHue = (autoHue * 31 + ch.codePointAt(0)) >>> 0;
    autoHue %= 360;
    const savedColor = String(localStorage.getItem('wss-color') || '').toLowerCase();
    const color = /^#[0-9a-f]{6}$/.test(savedColor) ? savedColor : null;
    const savedHue = parseInt(localStorage.getItem('wss-hue'), 10);
    const legacyHue = !color && savedHue >= 0 && savedHue < 360 ? savedHue : null;
    let recent = [];
    try { recent = JSON.parse(localStorage.getItem('wss-color-recent') || '[]').filter((c) => /^#[0-9a-f]{6}$/.test(c)).slice(0, 8); } catch {}
    const cached = window.__wssLegacyPalette;
    let photoColors = cached?.url === photo ? cached.colors : [];
    if (photo && cached?.url !== photo) {
      try {
        const image = new Image();
        image.src = photo;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 48;
        canvas.height = 48;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(image, 0, 0, 48, 48);
        const { data } = ctx.getImageData(0, 0, 48, 48);
        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 128) continue;
          const key = ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
          const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
          b.n += 1; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
          buckets.set(key, b);
        }
        const ranked = [...buckets.values()].map((b) => {
          const rgb = [b.r / b.n, b.g / b.n, b.b / b.n];
          const max = Math.max(...rgb) / 255;
          const sat = max ? (max - Math.min(...rgb) / 255) / max : 0;
          return { rgb, score: b.n * (0.3 + sat) * (max < 0.15 ? 0.15 : 1) };
        }).sort((a, b) => b.score - a.score);
        const picked = [];
        for (const { rgb } of ranked) {
          if (picked.every((p) => Math.hypot(p[0] - rgb[0], p[1] - rgb[1], p[2] - rgb[2]) > 64)) picked.push(rgb);
          if (picked.length === 6) break;
        }
        photoColors = picked.map((rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`);
      } catch {}
      window.__wssLegacyPalette = { url: photo, colors: photoColors };
    }
    return {
      available: true, name, photo,
      color, legacyHue, recent, photoColors,
      autoFill: `hsl(${autoHue} 45% 42%)`,
      markColor: color || hslHex(legacyHue === null ? autoHue : legacyHue, 95, 64),
      shareCursor: localStorage.getItem('wss-cursor') !== '0',
      showCursors: localStorage.getItem('wss-show-cursors') !== '0',
      sounds: window.RoomSounds ? window.RoomSounds.enabled : localStorage.getItem('wss-sounds') !== '0',
      presets: [...document.querySelectorAll('#color-presets [data-color]')].map((node) => node.dataset.color),
      photoError: $('photo-error') && !$('photo-error').hidden ? $('photo-error').textContent : '',
      diagnostics: $('diag-output')?.textContent || '',
      serverVersion: $('sidebar-version')?.textContent || '', shortcuts,
      controlPeople, controlNote,
      controlsAvailable: Boolean($('share-cursor') && $('show-cursors')),
    };
  } finally {
    const remaining = Number(adapterRoot.getAttribute('data-wss-settings-adapter') || 1) - 1;
    if (remaining > 0) adapterRoot.setAttribute('data-wss-settings-adapter', String(remaining));
    else adapterRoot.removeAttribute('data-wss-settings-adapter');
  }
}

async function applyRoomAction(command) {
  if (window.wssRoomSettings?.version === 1) return window.wssRoomSettings.action(command);
  const $ = (id) => document.getElementById(id);
  if (!$('app') || $('app').hidden) throw new Error(__('Entre na sala para usar esta configuração.'));
  const adapterRoot = document.documentElement;
  adapterRoot.setAttribute('data-wss-settings-adapter', String(Number(adapterRoot.getAttribute('data-wss-settings-adapter') || 0) + 1));
  try {
    const click = (id) => { const node = $(id); if (!node) throw new Error(__('Esta função não está disponível na versão do servidor.')); node.click(); return node; };
    const wait = async (check, timeout = 20000) => {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
      if (await check()) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(__('A operação demorou demais. Verifique a conexão e tente novamente.'));
    };
    if (command.type === 'cursor' || command.type === 'sounds') {
      if (command.type === 'sounds') {
        if (Boolean(window.RoomSounds?.enabled) !== command.enabled) click('btn-sounds');
      } else {
        const field = $(command.field === 'share' ? 'share-cursor' : 'show-cursors');
        if (!field) throw new Error(__('Opção de ponteiro indisponível.'));
        field.checked = command.enabled;
        field.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (command.type === 'color') {
      if (command.color === null) click('color-auto');
      else {
        const field = $('cp-hex');
        if (!field) throw new Error(__('Cor personalizada indisponível nesta versão do servidor.'));
        field.value = command.color;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        // commit: confirmar (manda na hora e entra nas recentes). Sem, é a cor "ao vivo"
        // enquanto você arrasta no seletor (a sala manda depois de 300 ms parada).
        if (command.commit) field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }
    } else if (command.type === 'photo' || command.type === 'photo-remove') {
      const profile = $('profile-dialog');
      // Mantém o diálogo original aberto só durante o processamento, para que a
      // página atualize o avatar e os erros; a folha de estilo local o oculta.
      const wasOpen = Boolean(profile?.open);
      if (!wasOpen) click('btn-profile');
      try {
        if (command.type === 'photo') {
          const field = $('photo-input');
          if (!field) throw new Error(__('Envio de foto indisponível.'));
          const bytes = Uint8Array.from(atob(command.data), (c) => c.charCodeAt(0));
          const transfer = new DataTransfer();
          transfer.items.add(new File([bytes], command.name, { type: command.mime }));
          field.files = transfer.files;
          field.dispatchEvent(new Event('change', { bubbles: true }));
          await wait(() => !$('btn-photo').disabled, 65000);
        } else {
          const photoValue = () => $('profile-avatar')?.style.backgroundImage || $('profile-avatar')?.querySelector('img')?.src || '';
          const before = photoValue();
          click('btn-photo-remove');
          await wait(() => photoValue() !== before || !$('photo-error').hidden);
        }
        if ($('photo-error') && !$('photo-error').hidden) throw new Error($('photo-error').textContent);
      } finally { if (profile?.open && !wasOpen) profile.close(); }
    } else if (command.type === 'diagnostics') {
      const diag = $('diag-dialog');
      if (!diag) throw new Error(__('Diagnóstico indisponível nesta versão do servidor.'));
      if (!diag.open) { click('btn-diag'); if (diag.open) diag.close(); }
      else click('diag-again');
    } else if (command.type === 'obs-display') {
      const desktop = window.wssDesktop;
      const info = await desktop?.displays?.();
      if (!info?.overlay) throw new Error(__('Overlays não estão disponíveis neste sistema.'));
      if (command.value !== 'off' && !info.displays.some((display) => String(display.id) === command.value)) throw new Error(__('O monitor selecionado não está mais conectado.'));
      const select = $('obs-overlay-display');
      if (!select) throw new Error(__('Atualize a página do servidor para selecionar o monitor das marcações.'));
      select.replaceChildren(...[...info.displays, { id: 'off', label: __('Desligado') }].map((display) => {
        const option = document.createElement('option'); option.value = String(display.id); option.textContent = display.label; return option;
      }));
      select.value = command.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(async () => (await desktop.displays())?.obsDisplay === command.value);
    } else if (command.type === 'check-updates') {
      const button = click('btn-check-update');
      await wait(() => !button.disabled);
      return { ok: true, message: $('toast')?.textContent || __('Verificação concluída.') };
    } else if (command.type === 'control') {
      if (command.grant && !(await window.wssDesktop?.caps?.())?.control) throw new Error(__('O controle remoto está indisponível ou as marcações estão desligadas.'));
      const panel = $('control-dialog');
      const wasOpen = Boolean(panel?.open);
      if (!wasOpen) click('btn-cursor');
      try {
        await wait(() => panel?.open, 3000);
        const row = [...document.querySelectorAll('#control-list .control-person')].find((node) => node.querySelector('.control-name')?.textContent === command.name);
        if (!row) throw new Error(__('Essa pessoa não está mais disponível na sala.'));
        if (row.classList.contains('is-active') !== command.grant) {
          const button = row.querySelector('button');
          if (!button || button.disabled) throw new Error($('control-note')?.textContent || __('Controle indisponível.'));
          button.click();
          await wait(() => {
            const current = [...document.querySelectorAll('#control-list .control-person')].find((node) => node.querySelector('.control-name')?.textContent === command.name);
            return current && current.classList.contains('is-active') === command.grant;
          });
        }
      } finally { if (panel?.open && !wasOpen) panel.close(); }
    } else if (command.type === 'style') {
      throw new Error(__('Atualize o servidor da sala para escolher o estilo do mouse e das marcações.'));
    } else if (command.type === 'now-playing-place') {
      throw new Error(__('Atualize o servidor da sala para escolher onde fica o tocando agora.'));
    } else throw new Error(__('Configuração não reconhecida.'));
    return { ok: true };
  } finally {
    const remaining = Number(adapterRoot.getAttribute('data-wss-settings-adapter') || 1) - 1;
    if (remaining > 0) adapterRoot.setAttribute('data-wss-settings-adapter', String(remaining));
    else adapterRoot.removeAttribute('data-wss-settings-adapter');
  }
}

const emoji = require('./shared/emoji');
const FESTIVALS = require('./shared/festive').FESTIVALS.map((f) => f.id);
const CORNERS = ['top-right', 'top-left', 'bottom-right', 'bottom-left'];
// Opções da sala (wss-prefs na página): o que cada uma aceita. A sala repete a conta (app.js).
const ROOM_PREFS = {
  echo: (v) => typeof v === 'boolean', noise: (v) => typeof v === 'boolean', agc: (v) => typeof v === 'boolean',
  output: (v) => typeof v === 'string' && v.length <= 300,
  camera: (v) => ['480p', '720p', '1080p'].includes(v),
  autoWatch: (v) => typeof v === 'boolean', startMuted: (v) => typeof v === 'boolean',
  watchQuality: (v) => typeof v === 'string' && /^[a-z0-9]{1,20}$/i.test(v),
  systemKeys: (v) => typeof v === 'boolean',
  gamepadLimit: (v) => Number.isInteger(v) && v >= 1 && v <= 4,
  chatText: (v) => ['small', 'normal', 'large'].includes(v),
  chatImages: (v) => ['show', 'click'].includes(v),
  chatGifs: (v) => ['always', 'hover'].includes(v),
  controlsAt: (v) => ['top', 'bottom'].includes(v),
  printFormat: (v) => ['png', 'jpg'].includes(v),
  saveNotify: (v) => typeof v === 'boolean',
  clipGameFolder: (v) => typeof v === 'boolean',
  // Aparência
  festive: (v) => typeof v === 'boolean', festival: (v) => ['', 'auto', ...FESTIVALS].includes(v),
  clock: (v) => ['auto', '24', '12'].includes(v),
  fsHide: (v) => [1, 2.5, 5, 10, 0].includes(v),
  chatPeek: (v) => [3, 6, 10, 20, 0].includes(v), chatLeave: (v) => [0.3, 1.2, 3, 6].includes(v),
  spelling: (v) => typeof v === 'boolean',
  reactEmojis: (v) => Boolean(emoji.list(v, emoji.STREAM.length)), chatEmojis: (v) => Boolean(emoji.list(v, emoji.CHAT.length)),
  // Voz e vídeo
  micVolume: (v) => Number.isInteger(v) && v >= 10 && v <= 200, voiceVolume: (v) => Number.isInteger(v) && v >= 0 && v <= 200,
  outputStreams: (v) => typeof v === 'string' && v.length <= 300, outputSounds: (v) => typeof v === 'string' && v.length <= 300,
  cameraFps: (v) => [30, 60].includes(v),
  // Notificações
  dnd: (v) => ['off', 'on', 'game'].includes(v),
  noticeAt: (v) => CORNERS.includes(v), noticeTime: (v) => ['short', 'normal', 'long'].includes(v),
  // Assistir
  watchVolume: (v) => Number.isInteger(v) && v >= 5 && v <= 100, rememberVolume: (v) => typeof v === 'boolean', autoYoutube: (v) => typeof v === 'boolean',
  mouseShare: (v) => typeof v === 'boolean', mouseSee: (v) => typeof v === 'boolean',
  // Clipes e prints
  clipToast: (v) => v === 'off' || CORNERS.includes(v),
  fileName: (v) => ['game-nick-date', 'date-game-nick', 'game-date'].includes(v),
  clipSpace: (v) => [0, 5, 10, 20, 50, 100, 200, 500].includes(v),
  jpgQuality: (v) => [80, 92, 100].includes(v),
  clipVoice: (v) => typeof v === 'boolean', voiceInClips: (v) => typeof v === 'boolean', voiceOnSwitch: (v) => typeof v === 'boolean',
};
const ROOM_SOUNDS = ['join', 'leave', 'live', 'message', 'mention', 'ping', 'voiceJoin', 'voiceLeave', 'mute', 'unmute'];

function validateRoomAction(value) {
  if (!value || typeof value !== 'object') throw new Error(__('Configuração inválida.'));
  // Estilo do mouse e das marcações: só valores do catálogo (o resto vira o padrão).
  if (value.type === 'style' && value.style && typeof value.style === 'object' && !Array.isArray(value.style)) return { type: value.type, style: normalizeStyle(value.style) };
  if (value.type === 'cursor' && ['share', 'show'].includes(value.field) && typeof value.enabled === 'boolean') return { type: value.type, field: value.field, enabled: value.enabled };
  if (value.type === 'report-preview') return { type:value.type };
  if (value.type === 'profile-look') return { type:value.type, look:require('./shared/profile-look').normalize(value.look) };
  if (value.type === 'report-consent' && typeof value.enabled === 'boolean') return { type:value.type, enabled:value.enabled };
  if (value.type === 'report-send' && typeof value.id === 'string' && /^[0-9a-f-]{36}$/i.test(value.id)
    && typeof value.description === 'string' && value.description.trim() && value.description.length <= 600)
    return { type:value.type, id:value.id, description:value.description };
  if (value.type === 'sounds' && typeof value.enabled === 'boolean') return { type: value.type, enabled: value.enabled };
  // Microfone da voz: a lista (com os nomes) e a escolha ('' é o padrão do sistema).
  if (value.type === 'mic-list') return { type: value.type };
  // A foto, a setinha ou o ping de agora (para o editor de imagem).
  if (value.type === 'image-get' && ['photo', 'cursor', 'ping'].includes(value.which)) return { type: value.type, which: value.which };
  if (value.type === 'mic' && typeof value.deviceId === 'string' && value.deviceId.length <= 512) return { type: value.type, deviceId: value.deviceId };
  if (value.type === 'now-playing-place' && ['top', 'strip', 'bottom', 'float', 'side', 'off'].includes(value.place)) return { type: value.type, place: value.place };
  // Temas: o CSS vai inteiro para a sala, que guarda e aplica (até 512 KB).
  if (value.type === 'theme-add' && typeof value.css === 'string' && value.css.length > 0 && value.css.length <= 600000) {
    return { type: value.type, css: value.css, name: typeof value.name === 'string' ? value.name.slice(0, 120) : '' };
  }
  if (value.type === 'theme-add') throw new Error(__('O tema pode ter até 512 KB.'));
  if (value.type === 'theme-use' && (value.id === null || (typeof value.id === 'string' && /^[a-z0-9]{1,40}$/i.test(value.id)))) return { type: value.type, id: value.id };
  if (value.type === 'theme-remove' && typeof value.id === 'string' && /^[a-z0-9]{1,40}$/i.test(value.id)) return { type: value.type, id: value.id };
  // Wallpaper: a lista, escolher um (o nome da pasta ou do vídeo; null: nenhum), abrir a pasta e Personalizar.
  if (['wallpaper-list', 'wallpaper-folder', 'wallpaper-customize'].includes(value.type)) return { type: value.type };
  if (value.type === 'wallpaper-use' && (value.id === null || (typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 255 && !/[\\/\0]/.test(value.id) && !/^\.\.?$/.test(value.id)))) return { type: value.type, id: value.id };
  // Atalhos da sala: a tecla nova (KeyboardEvent.code com Ctrl, Alt e Shift) ou null (desligado).
  if (value.type === 'key-set' && ['voice', 'ptt', 'chat', 'mute', 'fullscreen', 'pin', 'capture', 'copyShot', 'clip'].includes(value.id)
    && (value.binding === null || require('./shared/keys').valid(value.binding))) return { type: value.type, id: value.id, binding: value.binding };
  if (value.type === 'keys-reset') return { type: value.type };
  if (value.type === 'notify-set' && ['mentions', 'live', 'preview', 'messages', 'flash'].includes(value.key) && typeof value.on === 'boolean') return { type: value.type, key: value.key, on: value.on };
  // Opções da sala (voz, assistir, controle, chat, prints): só chaves e valores conhecidos.
  if (value.type === 'prefs-set' && value.prefs && typeof value.prefs === 'object' && !Array.isArray(value.prefs)) {
    const out = {};
    for (const [key, v] of Object.entries(value.prefs)) {
      const rule = ROOM_PREFS[key];
      if (!rule || !rule(v)) throw new Error(__('Configuração inválida.'));
      out[key] = v;
    }
    if (!Object.keys(out).length) throw new Error(__('Configuração inválida.'));
    return { type: value.type, prefs: out };
  }
  // Sons da sala: ligados, o volume e cada som.
  if (value.type === 'sounds-set' && value.change && typeof value.change === 'object') {
    const c = value.change; const out = {};
    if (c.enabled !== undefined) { if (typeof c.enabled !== 'boolean') throw new Error(__('Configuração inválida.')); out.enabled = c.enabled; }
    if (c.volume !== undefined) { if (!Number.isFinite(c.volume) || c.volume < 0 || c.volume > 1) throw new Error(__('Volume inválido.')); out.volume = c.volume; }
    if (c.events !== undefined) {
      if (!c.events || typeof c.events !== 'object') throw new Error(__('Configuração inválida.'));
      out.events = {};
      for (const [name, on] of Object.entries(c.events)) {
        if (!ROOM_SOUNDS.includes(name) || typeof on !== 'boolean') throw new Error(__('Som inválido.'));
        out.events[name] = on;
      }
    }
    return { type: value.type, change: out };
  }
  if (value.type === 'presence-set' && typeof value.on === 'boolean') return { type: value.type, on: value.on };
  if (value.type === 'auto-join-set' && typeof value.on === 'boolean') return { type: value.type, on: value.on };
  if (value.type === 'mouse-default-set') {
    const out = { type: value.type };
    if (value.mode !== undefined) { if (!['auto', 'game'].includes(value.mode)) throw new Error(__('Modo inválido.')); out.mode = value.mode; }
    if (value.sens !== undefined) { if (!Number.isFinite(value.sens) || value.sens < 0.25 || value.sens > 4) throw new Error(__('Sensibilidade inválida.')); out.sens = value.sens; }
    return out;
  }
  if (value.type === 'capture-set' && value.options && typeof value.options === 'object') {
    const o = value.options; const out = {};
    for (const key of ['profile', 'priority', 'codec']) if (o[key] !== undefined) { if (typeof o[key] !== 'string' || o[key].length > 40) throw new Error(__('Opção inválida.')); out[key] = o[key]; }
    if (o.uploadMbps !== undefined) { if (!Number.isFinite(o.uploadMbps) || o.uploadMbps < 0 || o.uploadMbps > 1000) throw new Error(__('Limite inválido.')); out.uploadMbps = o.uploadMbps; }
    for (const key of ['adaptive', 'preview']) if (o[key] !== undefined) { if (typeof o[key] !== 'boolean') throw new Error(__('Opção inválida.')); out[key] = o[key]; }
    return { type: value.type, options: out };
  }
  if (value.type === 'camera-set' && typeof value.value === 'string' && value.value.length <= 400) return { type: value.type, value: value.value };
  if (value.type === 'clip-settings-set') {
    const out = { type: value.type };
    if (value.seconds !== undefined) {
      if (![15, 30, 60, 120, 300].includes(value.seconds)) throw new Error(__('Duração inválida.'));
      out.seconds = value.seconds;
    }
    if (value.quality !== undefined) {
      if (!['alta', 'media', 'baixa'].includes(value.quality)) throw new Error(__('Qualidade inválida.'));
      out.quality = value.quality;
    }
    return out;
  }
  if (value.type === 'experiment' && typeof value.key === 'string' && Object.hasOwn(require('./shared/experiments').DEFAULTS, value.key) && typeof value.enabled === 'boolean') return { type: value.type, key: value.key, enabled: value.enabled };
  if (value.type === 'obs-display' && typeof value.value === 'string' && (value.value === 'off' || /^-?\d{1,20}$/.test(value.value))) return { type: value.type, value: value.value };
  if (value.type === 'control' && typeof value.name === 'string' && value.name.length > 0 && value.name.length <= 80 && typeof value.grant === 'boolean') return { type: value.type, name: value.name, grant: value.grant, ...(value.devices ? { devices: require('./shared/gamepad').permissions(value.devices) } : {}) };
  if (value.type === 'color' && (value.color === null || /^#[0-9a-f]{6}$/i.test(value.color))) {
    return { type: value.type, color: value.color === null ? null : value.color.toLowerCase(), commit: value.commit !== false };
  }
  if (['photo-remove', 'diagnostics', 'check-updates', 'admin-open', 'obs-check', 'performance-report'].includes(value.type)) return { type: value.type };
  // Conta (com contas no servidor): trocar o nick e a senha.
  if (value.type === 'account-nick' && typeof value.nick === 'string' && value.nick.trim() && value.nick.length <= 80) return { type: value.type, nick: value.nick };
  if (value.type === 'account-password' && typeof value.current === 'string' && typeof value.next === 'string'
    && value.current.length <= 200 && value.next.length >= 6 && value.next.length <= 200) return { type: value.type, current: value.current, next: value.next };
  // Imagens próprias do estilo (setinha e ping): a sala lê o arquivo (.cur, .ani, PNG...) e
  // reduz; aqui só o tamanho e o formato do pedido.
  if (value.type === 'fx-image-remove' && ['cursor', 'ping'].includes(value.kind)) return { type: value.type, kind: value.kind };
  if (value.type === 'fx-image' && ['cursor', 'ping'].includes(value.kind) && typeof value.data === 'string'
    && value.data.length <= 16777216 && /^[A-Za-z0-9+/]*={0,2}$/.test(value.data) && Buffer.from(value.data, 'base64').length > 0) {
    return { type: value.type, kind: value.kind, data: value.data, name: String(value.name || 'imagem').slice(0, 120), mime: /^[a-z]+\/[a-z0-9.+-]{1,60}$/i.test(value.mime || '') ? value.mime : '' };
  }
  if (value.type === 'photo' && ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(value.mime)
    && typeof value.data === 'string' && value.data.length <= 6990510 && /^[A-Za-z0-9+/]*={0,2}$/.test(value.data)
    && Buffer.from(value.data, 'base64').length > 0 && Buffer.from(value.data, 'base64').length <= 5 * 1024 * 1024) {
    return { type: value.type, data: value.data, name: String(value.name || 'foto').slice(0, 120), mime: value.mime };
  }
  if (value.type === 'photo') throw new Error(__('Fotos devem ser PNG, JPG, WebP ou GIF com até 5 MB.'));
  // Moldura personalizada: a sala prepara a imagem (quadrada, 256 px); aqui só o pedido.
  if (value.type === 'frame-image-remove') return { type: value.type };
  if (value.type === 'frame-image' && ['image/png', 'image/webp', 'image/gif'].includes(value.mime)
    && typeof value.data === 'string' && value.data.length <= 13981016 && /^[A-Za-z0-9+/]*={0,2}$/.test(value.data)
    && Buffer.from(value.data, 'base64').length > 0) {
    return { type: value.type, data: value.data, name: String(value.name || 'moldura').slice(0, 120), mime: value.mime };
  }
  if (value.type === 'frame-image') throw new Error(__('Use PNG, WebP ou GIF com até 10 MB.'));
  throw new Error(__('Configuração inválida.'));
}

const { normalize: normalizeStyle } = require('./shared/fx');

function createRoomSettings({ getContents, isServer }) {
  const lanes = new Map();
  const waiting = new Set();
  const reads = new Map();
  let generation = 0;
  const execute = (fn, argument) => {
    const contents = getContents();
    if (!contents || contents.isDestroyed() || !isServer(contents.getURL())) throw new Error(__('Conecte-se ao servidor para acessar as configurações da sala.'));
    return contents.executeJavaScript(`(${fn.toString()})(${JSON.stringify(argument)})`, true);
  };
  const run = (fn, argument, lane) => {
    const current = generation;
    const previous = lanes.get(lane) || Promise.resolve();
    const task = previous.then(() => {
      if (current !== generation) throw new Error(__('Operação cancelada: a página da sala mudou.'));
      return execute(fn, argument);
    });
    let cancel, timer;
    const result = Promise.race([task, new Promise((_, reject) => {
      cancel = () => reject(new Error(__('Operação cancelada.')));
      waiting.add(cancel);
      timer = setTimeout(() => reject(new Error(__('A operação demorou demais. Tente novamente.'))), lane === 'photo' || lane === 'fx-image' ? 70000 : 25000);
    })]).finally(() => { clearTimeout(timer); waiting.delete(cancel); });
    if (lane) {
      const tail = result.catch(() => {});
      lanes.set(lane, tail);
      tail.then(() => { if (lanes.get(lane) === tail) lanes.delete(lane); });
    }
    return result;
  };
  return {
    read(section) {
      const key = ['diagnostics', 'obs', 'obs-overlay', 'media', 'extras'].includes(section) ? section : undefined;
      if (reads.has(key)) return reads.get(key);
      const pending = run(readRoomSettings, key).finally(() => {
        if (reads.get(key) === pending) reads.delete(key);
      });
      reads.set(key, pending);
      return pending;
    },
    action(value) {
      const command = validateRoomAction(value);
      // Uma leitura iniciada antes da alteração não atende consultas posteriores.
      reads.clear();
      const lane = command.type.startsWith('photo') ? 'photo' : command.type.startsWith('fx-image') || command.type.startsWith('frame-image') ? 'fx-image' : command.type === 'color' ? 'color' : command.type === 'control' ? undefined : command.type;
      return run(applyRoomAction, command, lane).finally(() => reads.clear());
    },
    cancel() { generation++; for (const cancel of waiting) cancel(); lanes.clear(); reads.clear(); },
  };
}

module.exports = { createRoomSettings, validateRoomAction };

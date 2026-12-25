// Configurações no navegador: esta mesma página, aberta pela sala num popup (iframe da
// mesma origem). Faz o papel do settings-preload.js do app: lê e muda a sala pelo
// window.wssRoomSettings dela, e esconde o que só existe no app (Aplicativo, log,
// servidor, overlays, driver do gamepad, controle remoto, atalhos do app).
// No app, o preload já criou window.desktopSettings e este arquivo não faz nada.
(() => {
  if (window.desktopSettings) return;
  document.documentElement.setAttribute('data-web', '');
  for (const node of document.querySelectorAll('[data-app-only]')) node.hidden = true;

  const room = window.parent !== window ? window.parent : null;
  const roomApi = () => {
    const api = room && room.wssRoomSettings;
    if (!api) throw new Error(__('Abra as configurações pela sala.'));
    return api;
  };
  // Como o IPC do app: só dados vão e voltam (cópias, sem objetos da outra página).
  const copy = (value) => (value === undefined ? value : structuredClone(value));
  const onlyInApp = () => Promise.reject(new Error(__('Isso só existe no aplicativo.')));

  let sectionHandler = null;
  let pendingSection = null;
  // A sala chama ao abrir o popup (com a aba pedida: perfil, OBS, atalhos...).
  window.wssSettingsSection = (name) => {
    if (sectionHandler) sectionHandler(name);
    else pendingSection = name;
  };

  window.desktopSettings = {
    web: true,
    read: async () => ({ web: true, version: (room && room.wssServerVersion) || '' }),
    readRoom: async (section) => copy(await roomApi().read(section)),
    roomAction: async (value) => copy(await roomApi().action(copy(value))),
    close: async () => { if (room && room.WssSettings) room.WssSettings.close(); },
    // O mouse dos outros (shared/here.js), pela sala; com o popup fechado, esta página só espera.
    here: (listen) => (room?.wssHere ? room.wssHere.port('config', listen).post : () => {}),
    hereOpen: () => Boolean(window.frameElement?.closest('dialog')?.open),
    // Idioma: neste navegador; a sala (e esta página) recarregam na língua nova.
    language: async () => ({ choice: window.WssI18n.choice(), lang: window.WssI18n.lang() }),
    setLanguage: async (value) => {
      if (!window.WssI18n.save(value)) return { ok: false, error: __('Não foi possível salvar.') };
      const next = value === 'auto' ? window.WssI18n.system() : value;
      if (next !== window.WssI18n.lang()) (room || window).location.reload();
      return { ok: true, choice: value, lang: next };
    },
    copyText: (text) => navigator.clipboard.writeText(String(text ?? '')),
    onSection: (callback) => {
      sectionHandler = callback;
      if (pendingSection) { const name = pendingSection; pendingSection = null; callback(name); }
    },
    onLog: () => {},
    subscribeLog: async () => null,
    // Atalhos globais (do sistema) só existem no app; os da sala a página já lista.
    onShortcuts: () => {},
    readShortcuts: async () => null,
    shortcutAction: onlyInApp,
    save: onlyInApp,
    restart: onlyInApp,
    clearLog: onlyInApp,
    exportLog: onlyInApp,
    // O molde baixa direto, pelo navegador.
    saveFrameTemplate: async () => {
      const link = document.createElement('a');
      link.href = '../shared/frames/molde.png';
      link.download = 'molde-moldura.png';
      document.body.append(link);
      link.click();
      link.remove();
      return { saved: false };
    },
    checkUpdate: onlyInApp,
    drivers: onlyInApp,
    driverAction: onlyInApp,
    // Sem readGamepadProfiles: o mapeamento do gamepad fica no localStorage, o mesmo da sala.
  };
})();

// Ponte do seletor de tela/janela.
const { contextBridge, ipcRenderer } = require('electron');
// A língua do app (Configurações › Aparência), para a tradução da página (shared/i18n.js).
try { contextBridge.exposeInMainWorld('wssLang', ipcRenderer.sendSync('i18n:lang')); } catch { /* sem a língua: a página escolhe */ }

contextBridge.exposeInMainWorld('picker', {
  info: () => ipcRenderer.invoke('picker:info'),
  sources: () => ipcRenderer.invoke('picker:sources'),
  // windowAudio: "só o som deste programa" (transmitindo uma janela) ou o som do jogo. Jogo ou
  // janela quem decide é o app (pela seção do cartão).
  choose: (id, audio, windowAudio, mode) => ipcRenderer.send('picker:choose', { id: String(id), audio: Boolean(audio), windowAudio: Boolean(windowAudio),
    ...(mode ? { mode: { width: Number(mode.width), height: Number(mode.height), refresh: Number(mode.refresh) } } : {}) }),
  // "É jogo" / "Não é jogo" num cartão de janela.
  markGame: (id, game) => ipcRenderer.invoke('picker:mark-game', { id: String(id), game: Boolean(game) }),
  cancel: () => ipcRenderer.send('picker:cancel'),
  // A engrenagem: o perfil e a qualidade da transmissão (o diálogo da sala). O seletor some
  // enquanto ele estiver aberto e volta quando fechar.
  settings: () => ipcRenderer.invoke('picker:settings'),
});

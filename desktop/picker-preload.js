// Ponte do seletor de tela/janela.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('picker', {
  info: () => ipcRenderer.invoke('picker:info'),
  sources: () => ipcRenderer.invoke('picker:sources'),
  // windowAudio: "só o som deste programa" (transmitindo uma janela).
  // gameCapture: captura de jogo (gancho do OBS) na janela escolhida.
  choose: (id, audio, windowAudio, gameCapture) => ipcRenderer.send('picker:choose', { id: String(id), audio: Boolean(audio), windowAudio: Boolean(windowAudio), gameCapture: Boolean(gameCapture) }),
  cancel: () => ipcRenderer.send('picker:cancel'),
});

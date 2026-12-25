// As opções da sala nas Configurações: em que aba cada campo fica e a volta por todos os valores.
// [campo, chave, aba, só no app?]
const FIELDS = [
  ['pref-mouse-share', 'mouseShare', 'watch'], ['pref-mouse-see', 'mouseSee', 'watch'],
  ['pref-clock', 'clock', 'appearance'], ['pref-fs-hide', 'fsHide', 'appearance'], ['pref-festive', 'festive', 'appearance'], ['pref-controls-at', 'controlsAt', 'appearance'],
  ['pref-chat-text', 'chatText', 'appearance'], ['pref-chat-images', 'chatImages', 'appearance'], ['pref-chat-gifs', 'chatGifs', 'appearance'],
  ['pref-chat-peek', 'chatPeek', 'appearance'], ['pref-chat-leave', 'chatLeave', 'appearance'], ['pref-spelling', 'spelling', 'appearance', true],
  ['pref-mic-volume', 'micVolume', 'voice'], ['pref-voice-volume', 'voiceVolume', 'voice'], ['pref-output-streams', 'outputStreams', 'voice'], ['pref-output-sounds', 'outputSounds', 'voice'],
  ['pref-echo', 'echo', 'voice'], ['pref-noise', 'noise', 'voice'], ['pref-agc', 'agc', 'voice'], ['pref-voice-on-switch', 'voiceOnSwitch', 'voice'], ['pref-voice-in-clips', 'voiceInClips', 'voice'],
  ['pref-camera', 'camera', 'voice', true], ['pref-camera-fps', 'cameraFps', 'voice', true],
  ['pref-dnd', 'dnd', 'notifications'], ['pref-notice-at', 'noticeAt', 'notifications'], ['pref-notice-time', 'noticeTime', 'notifications'],
  ['pref-auto-watch', 'autoWatch', 'watch'], ['pref-start-muted', 'startMuted', 'watch'], ['pref-watch-quality', 'watchQuality', 'watch'],
  ['pref-watch-volume', 'watchVolume', 'watch'], ['pref-remember-volume', 'rememberVolume', 'watch'], ['pref-auto-youtube', 'autoYoutube', 'watch'],
  ['pref-system-keys', 'systemKeys', 'control'], ['pref-gamepad-limit', 'gamepadLimit', 'control'],
  ['pref-print-format', 'printFormat', 'clips'], ['pref-jpg-quality', 'jpgQuality', 'clips'], ['pref-file-name', 'fileName', 'clips'], ['pref-clip-voice', 'clipVoice', 'clips'],
  ['pref-clip-toast', 'clipToast', 'clips', true], ['pref-clip-space', 'clipSpace', 'clips', true], ['pref-save-notify', 'saveNotify', 'clips', true], ['pref-clip-game-folder', 'clipGameFolder', 'clips', true],
];
// frame: as Configurações; read(): as opções salvas na sala. Muda pelos campos, como uma pessoa.
async function changeAll(frame, read, { web = false } = {}) {
  const out = { wrongTab: [], failed: [], tried: 0 };
  for (const [id, key, tab, appOnly] of FIELDS) {
    if (web && appOnly) { if (await frame.isVisible(`#${id}`)) out.wrongTab.push(`${id} no navegador`); continue; }
    if (await frame.evaluate((i) => document.getElementById(i)?.closest('section[role=tabpanel]')?.id, id) !== `panel-${tab}`) { out.wrongTab.push(id); continue; }
    await frame.click(`#tab-${tab}`);
    // O Replay some num servidor sem ele (sem o MediaMTX): aparece só para conferir as opções dele.
    await frame.evaluate((i) => { document.getElementById(i).closest('.card').hidden = false; }, id);
    // A qualidade do JPG só aparece com o JPG escolhido.
    const field = frame.locator(`#${id}`);
    const kind = await field.evaluate((n) => (n.tagName === 'SELECT' ? 'select' : n.type));
    const seen = await field.evaluate((n) => Boolean((n.type === 'checkbox' ? n.closest('label') : n).offsetParent));
    if (!seen && id !== 'pref-jpg-quality') { out.wrongTab.push(`${id} escondida`); continue; }
    const values = await field.evaluate((n) => (n.tagName === 'SELECT' ? [...n.options].filter((o) => !o.hidden).map((o) => o.value) : n.type === 'range' ? [n.min, n.max, '100'] : ['trocar', 'trocar']));
    const first = await field.evaluate((n) => (n.type === 'checkbox' ? n.checked : n.value));
    if (id === 'pref-print-format') values.push('jpg');
    for (const value of [...values, ...(kind === 'select' && id !== 'pref-print-format' ? [first] : [])]) {
      if (kind === 'checkbox') await field.evaluate((n) => n.click());
      else if (kind === 'range') await field.evaluate((n, v) => { n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true })); }, value);
      else await field.selectOption(value);
      out.tried += 1;
      const want = await field.evaluate((n) => (n.type === 'checkbox' ? n.checked : n.value));
      let got;
      for (let i = 0; i < 40; i += 1) { got = (await read())[key]; if (String(got) === String(want)) break; await new Promise((r) => setTimeout(r, 50)); }
      const status = await field.evaluate((n) => [...n.closest('.card').querySelectorAll('[role=status]')].map((s) => s.textContent).join('').trim());
      const shown = await field.evaluate((n) => (n.type === 'checkbox' ? n.checked : n.value));
      if (String(got) !== String(want) || String(shown) !== String(want) || /inválid|não foi/i.test(status)) out.failed.push(`${id}=${value} (${got}; ${status})`);
    }
  }
  return out;
}
module.exports = { FIELDS, changeAll };

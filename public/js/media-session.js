// O que está tocando no controle de mídia do Windows (o painel de volume, a tela de bloqueio, o
// Wallpaper Engine): título, artista, álbum, capa e o tempo. A sala chama update() com a música do
// bot (no app, com você na voz junto com ele, ouvindo), com o YouTube da sala ou com null.
// control(fn): quem recebe as teclas de tocar e pausar ('play' ou 'pause'); null: não fazem nada.
//
// O Chromium só abre a sessão de mídia com um áudio tocando na página, e o som da voz
// (WebRTC) não conta: um áudio de silêncio em loop faz esse papel. O do YouTube toca dentro do
// iframe dele, que ficaria com a tecla e pausaria só aqui (e a sala o faria tocar de novo): com o
// silêncio na página de cima, o Chromium entrega a tecla para ela.
(() => {
  const supported = 'mediaSession' in navigator && typeof MediaMetadata === 'function';
  let audio = null;
  let shown = '';
  let handler = null;

  // 10 s de silêncio (WAV de 8 bits, 8 kHz): menos de 5 s o Chromium trata como som curto e
  // não leva para o Windows.
  function silence() {
    const rate = 8000, samples = rate * 10;
    const buffer = new ArrayBuffer(44 + samples);
    const view = new DataView(buffer);
    const text = (at, value) => { for (let i = 0; i < value.length; i += 1) view.setUint8(at + i, value.charCodeAt(i)); };
    text(0, 'RIFF'); view.setUint32(4, 36 + samples, true); text(8, 'WAVE');
    text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
    text(36, 'data'); view.setUint32(40, samples, true);
    new Uint8Array(buffer, 44).fill(128);
    return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
  }

  function carrier(play) {
    if (!audio) {
      audio = new Audio(silence());
      audio.loop = true;
    }
    if (play && audio.paused) audio.play().catch(() => {});
    if (!play && !audio.paused) audio.pause();
  }

  if (supported) {
    // Tocar e pausar vão para quem controla; parar não faz nada; o resto nem aparece.
    for (const action of ['play', 'pause', 'stop']) {
      try { navigator.mediaSession.setActionHandler(action, () => { if (action !== 'stop') handler?.(action); }); } catch { /* sem suporte */ }
    }
    for (const action of ['previoustrack', 'nexttrack', 'seekbackward', 'seekforward', 'seekto']) {
      try { navigator.mediaSession.setActionHandler(action, null); } catch { /* sem suporte */ }
    }
  }

  // track: { title, artist, album, cover, duration, position (agora, em s), paused } ou null.
  function update(track) {
    if (!supported) return;
    const session = navigator.mediaSession;
    if (!track || !track.title) {
      if (!shown) return;
      shown = '';
      carrier(false);
      session.metadata = null;
      session.playbackState = 'none';
      try { session.setPositionState(); } catch { /* sem suporte */ }
      return;
    }
    const key = JSON.stringify([track.title, track.artist, track.album, track.cover]);
    if (key !== shown) {
      shown = key;
      session.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || '',
        album: track.album || '',
        artwork: track.cover ? [{ src: new URL(track.cover, location.href).href }] : [],
      });
    }
    carrier(!track.paused);
    session.playbackState = track.paused ? 'paused' : 'playing';
    // O tempo: o Windows anda sozinho a partir daqui (no ritmo 1), até a próxima atualização.
    try {
      if (track.duration > 0) {
        session.setPositionState({ duration: track.duration, playbackRate: 1, position: Math.min(track.duration, Math.max(0, track.position || 0)) });
      } else {
        session.setPositionState();
      }
    } catch { /* sem suporte */ }
  }

  window.WssMediaSession = Object.freeze({ update, control: (fn) => { handler = fn || null; }, supported });
})();

// Janela escondida da captura de jogo: transforma o som do jogo (PCM 16 bits, 48 kHz,
// estéreo, vindo do som da janela) em Opus de 20 ms, que vai pra sala junto com o vídeo.
// Página local (segura), por isso tem o codificador do navegador.
(() => {
  const api = window.gameAudio;
  let encoder = null;
  let rate = 48000;
  let channels = 2;
  let samples = 0;
  let batch = [];
  function flush() {
    if (batch.length) api.packets(batch);
    batch = [];
  }
  function open(info) {
    rate = info.rate || 48000;
    channels = info.channels || 2;
    samples = 0;
    try { encoder?.close(); } catch {}
    encoder = new AudioEncoder({
      output: (chunk) => {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        batch.push(bytes);
        if (batch.length >= 2) flush();
      },
      error: (e) => api.failed(String(e?.message || e)),
    });
    encoder.configure({ codec: 'opus', sampleRate: rate, numberOfChannels: channels, bitrate: 128000, opus: { frameDuration: 20000 } });
  }
  api.onStart((info) => { try { open(info); api.ready(); } catch (e) { api.failed(String(e?.message || e)); } });
  api.onPcm((pcm) => {
    if (!encoder || encoder.state !== 'configured') return;
    const bytes = new Uint8Array(pcm);
    const frames = Math.floor(bytes.byteLength / (2 * channels));
    if (!frames) return;
    const data = new AudioData({ format: 's16', sampleRate: rate, numberOfFrames: frames, numberOfChannels: channels, timestamp: Math.round(samples * 1e6 / rate), data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + frames * 2 * channels) });
    samples += frames;
    encoder.encode(data);
    data.close();
  });
  setInterval(flush, 40);
})();

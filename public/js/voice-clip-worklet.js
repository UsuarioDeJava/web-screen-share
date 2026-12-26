// Processador de áudio do gravador de voz dos clipes (voice-clip.js): junta a voz que chega
// (já em mono) em blocos de 4096 amostras de 16 bits e manda para a página com o número da
// primeira amostra no relógio do áudio. Um por pessoa. Sem voz no momento, manda silêncio: o tempo não
// pula. Uma mensagem qualquer da página encerra.
class WssVoiceTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = 4096;
    this.buf = new Int16Array(this.size);
    this.n = 0;
    this.first = 0;
    this.over = false;
    this.port.onmessage = () => { this.over = true; };
  }

  process(inputs) {
    const input = inputs[0];
    const channel = input && input[0];
    const frames = channel ? channel.length : 128;
    if (this.n === 0) this.first = currentFrame;
    for (let i = 0; i < frames; i += 1) {
      let v = 0;
      if (input && input.length) {
        for (let c = 0; c < input.length; c += 1) v += input[c][i];
        v /= input.length;
      }
      if (v > 1) v = 1; else if (v < -1) v = -1;
      this.buf[this.n] = v < 0 ? v * 32768 : v * 32767;
      this.n += 1;
      if (this.n === this.size) {
        this.port.postMessage({ frame: this.first, pcm: this.buf }, [this.buf.buffer]);
        this.buf = new Int16Array(this.size);
        this.n = 0;
        this.first = currentFrame + i + 1;
      }
    }
    return !this.over;
  }
}
registerProcessor('wss-voice-tap', WssVoiceTap);

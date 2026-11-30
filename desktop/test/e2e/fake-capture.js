// "Compartilhar tela" de mentira pro navegador dos testes: um canvas que muda de cor (com o
// título da página escrito) e um tom de áudio. Vai no addInitScript da página.
module.exports = () => {
  navigator.mediaDevices.getDisplayMedia = async () => {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const ctx = c.getContext('2d'); let t = 0; const seed = Math.floor(Math.random() * 360);
    setInterval(() => {
      const g = ctx.createLinearGradient(0, 0, 1280, 720);
      g.addColorStop(0, `hsl(${(seed + t) % 360} 45% 30%)`); g.addColorStop(1, `hsl(${(seed + t + 60) % 360} 45% 18%)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1280, 720); t += 1;
      ctx.fillStyle = '#fff'; ctx.font = 'bold 90px sans-serif'; ctx.fillText(document.title, 80, 160);
    }, 33);
    const stream = c.captureStream(30);
    const ac = new AudioContext(); const osc = ac.createOscillator(); const dest = ac.createMediaStreamDestination();
    osc.connect(dest); osc.start(); stream.addTrack(dest.stream.getAudioTracks()[0]);
    return stream;
  };
};

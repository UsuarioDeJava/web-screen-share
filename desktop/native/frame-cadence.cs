using System;

// Ritmo da captura: no máximo `fps` quadros por segundo, com 2% de folga, sem segurar quadro que
// chega no ritmo. Um balde de fichas: cada quadro gasta uma, elas voltam a fps × 1,02 por segundo
// e cabem no máximo 1,1. Uma tela de 60 Hz, mesmo um pouco acima de 60, sai na hora em que o
// quadro chega; uma de 144 Hz sai a uns 61 por segundo. Parado um tempo, não recupera quadros.
// 60 fps sem limite (cap60 falso): todo quadro sai.
internal sealed class FrameCadence {
  private const double Margin = 1.02, Early = 0.1;
  private readonly bool cap60;
  internal FrameCadence(bool cap60 = false) { this.cap60 = cap60; }
  private double tokens = 1, at = Double.NaN, lastObserved = -1;
  private void Observe(double now, int fps) {
    if (Double.IsNaN(now) || Double.IsInfinity(now) || now < 0 || now < lastObserved || (fps != 30 && fps != 60)) throw new ArgumentException("invalid frame cadence clock/rate");
    lastObserved = now;
    if (!Double.IsNaN(at)) tokens = Math.Min(1 + Early, tokens + (now - at) * fps * Margin / 1000.0);
    at = now;
  }
  private bool Free(int fps) { return fps == 60 && !cap60; }
  internal bool Ready(double now, int fps) { Observe(now, fps); return Free(fps) || tokens >= 1 - Early; }
  internal double UntilReady(double now, int fps) { Observe(now, fps); return Free(fps) ? 0 : Math.Max(0, (1 - Early - tokens) * 1000.0 / (fps * Margin)); }
  // Sempre gasta a ficha (mesmo sem limite): trocando de taxa, conta a partir da última seleção.
  internal void Selected(double now, int fps) { Observe(now, fps); tokens = Math.Max(-Early, tokens - 1); }
}

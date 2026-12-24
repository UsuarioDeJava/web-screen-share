// Ajuste fino nas barrinhas deslizantes (input type="range"): com o mouse em cima, cada
// passo da rodinha muda um passo da barrinha (o step dela, ou data-wheel-step); com Shift,
// dez. A barrinha avisa como se fosse arrastada: "input" a cada passo e "change" quando a
// rodinha para. Rolando a página e passando por cima de uma barrinha, a página continua
// rolando (a barrinha só pega a rodinha que começa nela). Sala, Configurações e editores.
// Um botão com data-wheel recebe a rodinha do mesmo jeito, no evento "wheelstep" ({ dir, big }).
(() => {
  if (window.WssRangeWheel) return;
  const SETTLE = 280; // ms sem rodinha: o "change"
  const PASS = 350; // ms: a rodinha que vinha rolando a página continua rolando
  const NOTCH = 40; // px de rodinha (touchpad) por passo
  let lastPageWheel = 0;
  let acc = 0;
  let accTarget = null;
  const timers = new WeakMap();

  const decimals = (n) => {
    const s = String(n);
    return s.includes('.') ? s.length - s.indexOf('.') - 1 : 0;
  };
  function nudge(input, dir, big) {
    const min = input.min === '' ? 0 : Number(input.min);
    const max = input.max === '' ? 100 : Number(input.max);
    const raw = input.dataset.wheelStep || (input.step && input.step !== 'any' ? input.step : '');
    const step = Number(raw) > 0 ? Number(raw) : input.step === 'any' ? (max - min) / 100 : 1;
    const delta = step * (big ? 10 : 1) * dir;
    const places = Math.max(decimals(step), decimals(min));
    const next = Math.min(max, Math.max(min, Number(input.value) + delta));
    const value = Number(next.toFixed(places));
    if (String(value) === input.value || Number(input.value) === value) return;
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    clearTimeout(timers.get(input));
    timers.set(input, setTimeout(() => input.dispatchEvent(new Event('change', { bubbles: true })), SETTLE));
  }

  const step = (target, dir, big) => (target.matches('input') ? nudge(target, dir, big) : target.dispatchEvent(new CustomEvent('wheelstep', { detail: { dir, big } })));

  document.addEventListener('wheel', (e) => {
    const input = e.target instanceof Element && e.target.closest('input[type="range"], [data-wheel]');
    const now = performance.now();
    if (!input || input.disabled || e.ctrlKey) {
      lastPageWheel = now;
      return;
    }
    if (now - lastPageWheel < PASS) {
      lastPageWheel = now;
      return;
    }
    e.preventDefault();
    e.stopPropagation(); // a rodinha é da barrinha (o palco embaixo não dá zoom junto)
    const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (!d) return;
    // Rodinha para cima aumenta (com Shift, o navegador manda a rodinha de lado: o mesmo sinal).
    const dir = d < 0 ? 1 : -1;
    if (e.deltaMode !== 0 || Math.abs(d) >= NOTCH) {
      acc = 0;
      step(input, dir, e.shiftKey);
      return;
    }
    // Touchpad: movimentos pequenos somam até virar um passo.
    if (accTarget !== input) { accTarget = input; acc = 0; }
    acc += d;
    while (Math.abs(acc) >= NOTCH) {
      step(input, acc < 0 ? 1 : -1, e.shiftKey);
      acc -= Math.sign(acc) * NOTCH;
    }
  }, { capture: true, passive: false });

  window.WssRangeWheel = Object.freeze({ nudge });
})();

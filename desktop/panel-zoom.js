// O tamanho dos popups do app (Configurações, novidades e escolha do que compartilhar). No
// automático eles crescem com a tela: numa 1080p ficam em 100%, numa 1440p em 133%, numa 4K em
// 200%, sem passar do que cabe na janela e nunca menores que a sala (o tamanho dela é outro
// ajuste). Ou o tamanho que a pessoa escolheu.
const STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
const MIN = 0.8, MAX = 2.5;
const round = (n) => Math.round(n * 100) / 100;
const validChoice = (value) => value === 'auto' || (typeof value === 'number' && Number.isFinite(value) && value >= MIN && value <= MAX);

// choice: 'auto' ou um fator. room: o tamanho da sala. window: [largura, altura] do conteúdo
// da janela; display: { width, height } da tela em que ela está (tudo em DIP).
function panelZoom({ choice = 'auto', room = 1, window: size, display }) {
  if (choice !== 'auto' && validChoice(choice)) return choice;
  const [width, height] = size || [0, 0];
  const screen = display ? Math.min(display.width / 1920, display.height / 1080) : 1;
  // O cartão das Configurações tem 1050 px de largura (mais a folga) e pode encolher na altura.
  const fits = width && height ? Math.min(width / 1100, height / 700) : 1;
  return round(Math.max(1, Math.min(Math.max(screen, room), fits, 2)));
}

// Ctrl + e Ctrl -: o próximo tamanho da lista.
function stepZoom(current, direction) {
  const next = direction > 0 ? STEPS.find((z) => z > current + 0.005) : [...STEPS].reverse().find((z) => z < current - 0.005);
  return next || current;
}

module.exports = { panelZoom, stepZoom, validChoice, STEPS };

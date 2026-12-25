// Espaço não aperta de novo um botão que foi clicado com o mouse: o navegador deixa o foco nele, e
// a tecla repetiria o clique. Quem chega no botão pelo teclado (Tab, setas) continua apertando com
// o Espaço. Sala, Galeria, editor de cenas, Configurações e administração.
//   WssSpace.fromMouse() -> o foco de agora veio do mouse (o Espaço está livre para um atalho)
(() => {
  if (window.WssSpace) return;
  const PRESSES = 'button, a, summary, label, [role=button], [role=menuitem], [role=menuitemcheckbox], [role=tab], [role=radio], [role=option], [role=switch], input[type=checkbox], input[type=radio], input[type=button], input[type=submit]'; // i18n-ok
  let mouse = true; // o último jeito usado para andar pela página
  let fromMouse = true; // o foco de agora veio assim
  let held = false; // o Espaço segurado foi engolido: o soltar também
  document.addEventListener('pointerdown', () => { mouse = true; fromMouse = true; }, true);
  document.addEventListener('keydown', (e) => { if (/^(Tab|Arrow|Home$|End$|Page|Enter$)/.test(e.key)) mouse = false; }, true);
  document.addEventListener('focusin', () => { fromMouse = mouse; }, true);
  const swallows = (e) => e.key === ' ' && fromMouse && Boolean(e.target.closest?.(PRESSES));
  // Depois de todos os atalhos da página (que olham defaultPrevented) e antes de o navegador apertar.
  window.addEventListener('keydown', (e) => { held = swallows(e); if (held) e.preventDefault(); });
  window.addEventListener('keyup', (e) => { if (e.key === ' ' && held) { held = false; e.preventDefault(); } });
  window.WssSpace = Object.freeze({ fromMouse: () => fromMouse });
})();

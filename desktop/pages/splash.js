// Janela de início: abrindo, ou acabou de atualizar. "Instalando" é o desenho da janela do
// Setup (build/splash-gif.cjs). Os estados vêm do main.js (splash.js).
const text = document.getElementById('text');
const bar = document.getElementById('bar');
const params = new URLSearchParams(window.location.search);
if (params.get('version')) document.getElementById('version').textContent = __('versão {get}', { get: params.get('version') });

function render(state) {
  if (!state || typeof state !== 'object') return;
  const version = typeof state.version === 'string' ? state.version : '';
  const texts = {
    install: __('Instalando a versão {version}…', { version }),
    updated: __('Atualizado para a versão {version}', { version }),
    open: __('Abrindo…'),
  };
  text.textContent = texts[state.step] || __('Abrindo…');
  bar.hidden = !['install', 'open'].includes(state.step);
  bar.classList.add('busy');
}

window.wssSplash.onState(render);
// O tema da sala (guardado pelo app da última vez que ela abriu); a janela aparece depois dele.
window.wssSplash.theme()
  .then((theme) => { if (theme) window.WssThemeTokens.apply(theme.css, theme.base); })
  .catch(() => {})
  .finally(() => requestAnimationFrame(() => window.wssSplash.ready()));

// Janela de início: mostra o que o app está fazendo antes de abrir (procurando, baixando e
// instalando a atualização, ou abrindo). Os estados vêm do main.js (splash.js).
const text = document.getElementById('text');
const bar = document.getElementById('bar');
const fill = document.getElementById('fill');
const skip = document.getElementById('skip');
const params = new URLSearchParams(window.location.search);
if (params.get('version')) document.getElementById('version').textContent = `versão ${params.get('version')}`;

function render(state) {
  if (!state || typeof state !== 'object') return;
  const version = typeof state.version === 'string' ? state.version : '';
  const percent = Number.isFinite(state.percent) ? Math.max(0, Math.min(100, Math.round(state.percent))) : null;
  const texts = {
    check: 'Procurando atualização…',
    download: `Baixando a versão ${version}${percent === null ? '' : ` · ${percent}%`}`,
    install: `Instalando a versão ${version}…`,
    updated: `Atualizado para a versão ${version}`,
    open: 'Abrindo…',
  };
  text.textContent = texts[state.step] || 'Abrindo…';
  bar.hidden = !['check', 'download', 'install', 'open'].includes(state.step);
  bar.classList.toggle('busy', state.step !== 'download' || percent === null);
  fill.style.width = state.step === 'download' && percent !== null ? `${percent}%` : '';
  skip.hidden = state.skip !== true;
}

window.wssSplash.onState(render);
skip.addEventListener('click', () => window.wssSplash.skip());

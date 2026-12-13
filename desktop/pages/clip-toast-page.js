// O aviso dos clipes por cima do jogo: o estado (salvando, salvo ou erro), a frase e, ao
// salvar, quanto já foi.
const toast = document.getElementById('toast');
const text = document.getElementById('toast-text');
const bar = document.getElementById('toast-bar');

window.clipToast.onState((value) => {
  if (!value) { toast.hidden = true; return; }
  toast.dataset.state = value.state;
  text.textContent = value.text;
  bar.hidden = typeof value.progress !== 'number';
  if (!bar.hidden) bar.firstElementChild.style.width = `${value.progress}%`;
  if (toast.hidden) {
    toast.hidden = false;
    toast.classList.remove('is-in');
    void toast.offsetWidth; // a entrada de novo a cada aviso que aparece
    toast.classList.add('is-in');
  }
});

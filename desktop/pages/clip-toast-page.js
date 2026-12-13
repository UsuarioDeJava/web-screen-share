// O aviso dos clipes por cima do jogo: o estado (salvando, salvo ou erro) e a frase.
const toast = document.getElementById('toast');
const text = document.getElementById('toast-text');

window.clipToast.onState((value) => {
  if (!value) { toast.hidden = true; return; }
  toast.dataset.state = value.state;
  text.textContent = value.text;
  if (toast.hidden) {
    toast.hidden = false;
    toast.classList.remove('is-in');
    void toast.offsetWidth; // a entrada de novo a cada aviso que aparece
    toast.classList.add('is-in');
  }
});

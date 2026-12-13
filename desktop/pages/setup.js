// O tema da sala (guardado pelo app da última vez que ela abriu).
window.setupBridge.theme?.().then((theme) => { if (theme) window.WssThemeTokens.apply(theme.css, theme.base); }).catch(() => {});

const params = new URLSearchParams(location.search);
const form = document.getElementById('form');
const input = document.getElementById('server');
const errorEl = document.getElementById('error');
const retry = document.getElementById('retry');
const waiting = document.getElementById('waiting');

input.value = params.get('server') || '';
if (params.get('error')) {
  errorEl.textContent = params.get('error');
  errorEl.hidden = false;
  retry.hidden = !input.value;
}
// Falha de rede que passa sozinha: o app fica tentando; digitar outro endereço para.
waiting.hidden = params.get('wait') !== '1';
const first = input.value;
input.addEventListener('input', () => {
  if (waiting.hidden || input.value.trim() === first) return;
  waiting.hidden = true;
  window.setupBridge.hold?.();
});
input.focus();
input.select();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  errorEl.hidden = true;
  const result = await window.setupBridge.connect(input.value);
  if (result && result.error) {
    errorEl.textContent = result.error;
    errorEl.hidden = false;
  }
});
retry.addEventListener('click', () => window.setupBridge.retry());

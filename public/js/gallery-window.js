// A janela própria da Galeria (gallery.html). A sala abre esta página e deixa em
// window.wssGalleryHost o que a Galeria precisa (a conexão, quem está na sala, a ponte do app,
// compartilhar, salvar o quadro...); a Galeria ocupa a janela toda. A sala fecha a janela
// quando sai.
(() => {
  const SIZE_KEY = 'wss-gallery-window';
  const host = (() => {
    try { return window.opener && window.opener.wssGalleryHost; } catch { return null; }
  })();
  if (!host || !window.WssGallery) {
    const note = document.createElement('p');
    note.className = 'gallery-alone';
    note.textContent = __('Abra a Galeria pela sala.');
    document.body.append(note);
    return;
  }
  // Pronta de antemão (no app): abre escondida e aparece quando pedirem.
  const background = new URLSearchParams(location.search).get('fundo') === '1';
  // A janela demorou para abrir (os arquivos vêm do servidor): fica no log do app.
  const opened = performance.now() / 1000;
  if (opened > 3 && !background) { try { host.log?.(__('Galeria: a janela levou {toFixed} s para abrir.', { toFixed: opened.toFixed(1).replace('.', ',') }), 'warn'); } catch { /* a sala saiu */ } }
  const view = window.WssGallery.createView({ host, windowed: true, onClose: () => window.close() });
  window.wssGallery = view;
  const first = host.pending() || {};
  view.open(first.ownerId ?? null, first.itemId ?? null, first.at || 0, first.to || null);

  // O tamanho e o lugar da janela ficam para a próxima vez.
  let saveTimer = 0;
  const saveSize = () => {
    clearTimeout(saveTimer);
    // Minimizada, o Windows diz que a janela está em -32000: guardar isso abriria fora da tela.
    if (window.screenX < -10000 || window.screenY < -10000) return;
    try {
      localStorage.setItem(SIZE_KEY, JSON.stringify({ w: window.outerWidth, h: window.outerHeight, x: window.screenX, y: window.screenY }));
    } catch { /* sem armazenamento: abre no tamanho padrão */ }
  };
  window.addEventListener('resize', () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveSize, 400); });
  window.addEventListener('pagehide', () => {
    saveSize();
    try { host.closed(); } catch { /* a sala já saiu */ }
  });
  // O app escondeu a janela (fechar só esconde): o que tocava para e o botão da sala volta.
  window.wssGalleryHidden = () => {
    saveSize();
    view.suspend();
    try { host.closed(); } catch { /* a sala já saiu */ }
  };
})();

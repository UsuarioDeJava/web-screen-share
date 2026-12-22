// A janela própria do editor de cenas (scene-editor.html). A sala abre esta página e deixa em
// window.wssSceneHost o que o editor precisa (a conexão, o vídeo, o chat...); o editor ocupa a
// janela toda. Fechar a janela fecha o editor; a sala fecha a janela quando sai.
(() => {
  const SIZE_KEY = 'wss-scene-window';
  const host = (() => {
    try { return window.opener && window.opener.wssSceneHost; } catch { return null; }
  })();
  if (!host || !window.WssSceneEditor) {
    const note = document.createElement('p');
    note.className = 'sce-alone';
    note.textContent = __('Abra o editor de cenas pela sala.');
    document.body.append(note);
    return;
  }

  let switching = false;
  async function start() {
    const opts = host.options();
    if (!opts) { window.close(); return; }
    const editor = await window.WssSceneEditor.open({
      ...opts,
      windowed: true,
      onClose: () => { if (!switching) window.close(); },
    });
    // Não abriu (sem permissão, a pessoa saiu...): o aviso aparece na sala.
    if (!editor) window.close();
  }
  // A sala pediu a cena de outra pessoa com a janela aberta.
  window.wssSceneReopen = () => {
    switching = true;
    window.WssSceneEditor.close();
    switching = false;
    start();
  };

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
    switching = true;
    window.WssSceneEditor.close();
  });
  start();
})();

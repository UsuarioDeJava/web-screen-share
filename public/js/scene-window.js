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
  let editor = null;
  async function start() {
    const opts = host.options();
    if (!opts) { window.close(); return; }
    editor = await window.WssSceneEditor.open({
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

  // O mouse dos outros: a cena de cada pessoa é um lugar. No quadro e nas camadas, só para quem está na
  // mesma cena; em cima do quadro, a posição é a do quadro, não a da janela.
  const central = (() => { try { return window.opener.wssHere; } catch { return null; } })();
  if (central && window.WssHere) {
    const base = () => { const p = editor?.place?.(); const name = p && (p.owner || host.me?.()); return name ? `cena/${encodeURIComponent(name)}` : null; };
    const inner = () => base() && `${base()}/${encodeURIComponent(editor.place().scene)}`;
    const byId = (list) => (id) => [...document.querySelectorAll(list)].find((n) => n.dataset.id === id);
    window.WssHere.side({
      connect: (listen) => central.port('cena', listen).post,
      views: () => [base(), inner()],
      place: (target) => (target.closest('.sce-stagewrap, .sce-layers, .sce-right') ? inner() : base()),
      rules: [
        { p: 'quadro', sel: '.sce-stagewrap', key: () => '1', at: (n) => n.querySelector('.sce-stage'), find: () => document.querySelector('.sce-stage') },
        { p: 'camada', sel: '.sce-layers [data-id]', key: (n) => n.dataset.id, find: byId('.sce-layers [data-id]') }, // i18n-ok
        { p: 'cena', sel: '.sce-scene[data-id]', key: (n) => n.dataset.id, find: byId('.sce-scene[data-id]') },
        { p: 'parte', sel: '.sce-toolbar, .sce-left, .sce-right, .sce-head', key: (n) => n.className.split(' ')[0], find: (c) => document.querySelector(`.${/^sce-[a-z]+$/.test(c) ? c : 'sce-none'}`) },
      ],
    });
  }
})();

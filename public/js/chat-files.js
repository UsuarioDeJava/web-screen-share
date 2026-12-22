// Arquivos no chat: subir (com o quanto já foi) e mostrar na mensagem. Vídeo e som tocam ali
// mesmo; PDF abre numa aba; o resto é um cartão para baixar. O servidor diz o limite e só
// deixa abrir os tipos seguros (server/chat-files.js).
//   const files = WssChatFiles.create({ socket, limitMb: () => número, lazy: () => boolean, resized(mudar) })
//   files.check(arquivo) -> texto do erro, ou ''
//   files.upload(arquivo, nome, { onProgress(0 a 1), control }) -> Promise<{ url, name, size, kind }>; control.abort() cancela
//   files.node(lista) -> elemento da mensagem; files.tile(nome) -> o quadradinho com a extensão
//   files.summary(lista) -> 'foto.zip' ou '3 arquivos'; WssChatFiles.size(bytes) -> '1,2 MB'
(() => {
  const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
  const SVG = { download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>' };
  const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[name]}</svg>`;
  const extOf = (name) => (/\.([a-z0-9]{1,8})$/i.exec(name || '')?.[1] || '').toLowerCase();
  // A cor do quadradinho: cada família de arquivo tem a sua.
  const FAMILY = { pdf: 'pdf', zip: 'zip', rar: 'zip', '7z': 'zip', gz: 'zip', tar: 'zip', doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc', txt: 'doc', md: 'doc',
    xls: 'sheet', xlsx: 'sheet', csv: 'sheet', ods: 'sheet', ppt: 'slide', pptx: 'slide', odp: 'slide',
    mp4: 'media', mov: 'media', webm: 'media', mkv: 'media', avi: 'media', mp3: 'media', wav: 'media', ogg: 'media', flac: 'media', m4a: 'media' };
  function size(bytes) {
    const n = Number(bytes) || 0;
    const show = (value, digits) => value.toLocaleString(WssI18n.locale(), { maximumFractionDigits: digits });
    if (n < 1024) return `${show(n, 0)} B`;
    if (n < 1048576) return `${show(n / 1024, 0)} KB`;
    if (n < 1073741824) return `${show(n / 1048576, 1)} MB`;
    return `${show(n / 1073741824, 2)} GB`;
  }
  function tile(name) {
    const ext = extOf(name);
    const node = el('span', `chat-file-tile is-${FAMILY[ext] || 'other'}`, ext ? ext.slice(0, 4).toUpperCase() : '•');
    node.setAttribute('aria-hidden', 'true');
    return node;
  }
  // O nome com o fim sempre à vista: "relatório muito com….pdf".
  function nameNode(name) {
    const node = el('span', 'chat-file-name');
    const cut = name.length > 18 ? Math.max(1, name.length - 9) : name.length;
    node.append(el('span', 'chat-file-name-start', name.slice(0, cut)));
    if (cut < name.length) node.append(el('span', null, name.slice(cut)));
    return node;
  }

  function create({ socket, limitMb = () => 0, lazy = () => false, resized = (change) => change() }) {
    function check(file) {
      const limit = limitMb();
      if (!file.size) return __('O arquivo {name} está vazio.', { name: file.name || '' });
      if (file.size > limit * 1048576) return __('O arquivo passa do limite de {mb} MB.', { mb: limit });
      return '';
    }
    async function upload(file, name, { onProgress = () => {}, control = {} } = {}) {
      const permit = await new Promise((resolve) => socket.timeout(10000).emit('chat:file-permit', { name, size: file.size }, (err, res) => resolve(err ? null : res)));
      if (!permit || permit.error) throw new Error(permit?.error || __('Não foi possível autorizar o upload.'));
      if (control.aborted) throw new DOMException('', 'AbortError');
      return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const failed = () => reject(new Error(__('Não foi possível enviar {name}. Tente de novo.', { name })));
        xhr.open('POST', permit.url);
        xhr.responseType = 'json';
        xhr.setRequestHeader('Content-Type', 'application/octet-stream');
        xhr.setRequestHeader('Authorization', `Bearer ${permit.token}`);
        xhr.upload.addEventListener('progress', (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); });
        xhr.addEventListener('load', () => (xhr.status === 200 && xhr.response?.file ? resolve(xhr.response.file) : xhr.response?.error ? reject(new Error(xhr.response.error)) : failed()));
        xhr.addEventListener('error', failed);
        xhr.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
        control.abort = () => { control.aborted = true; xhr.abort(); };
        xhr.send(file);
      });
    }
    function downloadLink(file) {
      const a = el('a', 'icon-btn chat-file-get');
      a.href = `${file.url}?download`;
      a.download = file.name;
      a.innerHTML = `<span class="icon">${svg('download')}</span>`;
      a.dataset.tip = __('Baixar');
      a.setAttribute('aria-label', __('Baixar {name}', { name: file.name }));
      return a;
    }
    function fileRow(file, { link = true } = {}) {
      const row = el('div', 'chat-file-row');
      const text = el('span', 'chat-file-text');
      text.append(nameNode(file.name), el('small', null, size(file.size)));
      // PDF abre numa aba; os outros o clique baixa.
      const main = el(link ? 'a' : 'span', 'chat-file-main');
      if (link) {
        main.href = file.kind === 'pdf' ? file.url : `${file.url}?download`;
        if (file.kind === 'pdf') { main.target = '_blank'; main.rel = 'noopener noreferrer'; } else main.download = file.name;
        main.setAttribute('aria-label', file.kind === 'pdf' ? __('Abrir {name}', { name: file.name }) : __('Baixar {name}', { name: file.name }));
      }
      main.append(tile(file.name), text);
      row.append(main, downloadLink(file));
      return row;
    }
    function mediaNode(file) {
      const video = file.kind === 'video';
      const box = el('div', `chat-file is-${file.kind}`);
      const media = el(file.kind);
      media.controls = true;
      media.preload = lazy() ? 'none' : 'metadata';
      if (video) media.playsInline = true;
      media.src = video && !lazy() ? `${file.url}#t=0.1` : file.url; // o primeiro quadro como capa
      media.setAttribute('aria-label', file.name);
      if (video) {
        // Até saber o tamanho, 16:9; depois, o do vídeo, sem a lista pular para quem está no fim.
        media.addEventListener('loadedmetadata', () => {
          if (media.videoWidth && media.videoHeight) resized(() => { media.style.aspectRatio = `${media.videoWidth} / ${media.videoHeight}`; });
        }, { once: true });
      }
      // O navegador não toca esse formato: fica só o cartão.
      media.addEventListener('error', () => resized(() => { media.remove(); box.className = 'chat-file'; }), { once: true });
      // Um de cada vez.
      media.addEventListener('play', () => { for (const other of document.querySelectorAll('.chat-file video, .chat-file audio')) if (other !== media) other.pause(); });
      box.append(media, fileRow(file, { link: false }));
      return box;
    }
    function node(list) {
      const wrap = el('div', 'chat-files');
      for (const file of list) {
        if (file.kind === 'video' || file.kind === 'audio') wrap.append(mediaNode(file));
        else { const box = el('div', 'chat-file'); box.append(fileRow(file)); wrap.append(box); }
      }
      return wrap;
    }
    return { check, upload, node, tile, summary };
  }
  const summary = (list) => (list.length === 1 ? list[0].name : __n(list.length, '{n} arquivo', '{n} arquivos'));
  window.WssChatFiles = Object.freeze({ create, size, summary });
})();

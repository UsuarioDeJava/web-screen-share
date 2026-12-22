// A API web do Wallpaper Engine para os wallpapers web do app (wallpapers.js põe este
// arquivo no começo da página do wallpaper, que roda num iframe isolado da sala). Só conversa
// com a sala por postMessage. Escrito sem nada de fora deste arquivo.
(() => {
  const audio = [];
  const post = (m) => { m.wsw = 1; try { parent.postMessage(m, '*'); } catch { /* fora da página */ } };

  // Pausado (a janela some, uma transmissão em tela cheia...): os quadros de animação
  // esperam, então ele para de desenhar mesmo sem setPaused (que é opcional no Wallpaper
  // Engine). Os pedidos do meio são guardados e rodam num quadro só quando volta. Os
  // vídeos e sons dele pausam, e só esses voltam. Com limite de FPS, um quadro só passa
  // depois do intervalo certo.
  let held = false;
  const rafs = new Map();
  let rafId = 0;
  const stopped = [];
  const played = new Set();
  let minGap = 0;
  let frameAt = -1;
  let lastRun = -1e9;
  const nativeRaf = window.requestAnimationFrame;
  const nativeCaf = window.cancelAnimationFrame;
  const fire = (id, time) => {
    const e = rafs.get(id);
    if (!e) return;
    e.native = 0;
    if (held) return;
    if (minGap && time !== frameAt) {
      if (time - lastRun < minGap - 1) { e.native = nativeRaf.call(window, (t) => fire(id, t)); return; }
      frameAt = time;
      lastRun = time;
    }
    rafs.delete(id);
    e.cb.call(window, time);
  };
  const raf = (cb) => {
    if (typeof cb !== 'function') return nativeRaf.call(window, cb);
    const id = ++rafId;
    const entry = { cb, native: 0 };
    rafs.set(id, entry);
    if (!held) entry.native = nativeRaf.call(window, (time) => fire(id, time));
    return id;
  };
  const caf = (id) => {
    const e = rafs.get(id);
    if (!e) return;
    rafs.delete(id);
    if (e.native) nativeCaf.call(window, e.native);
  };
  if (nativeRaf && nativeCaf) {
    window.requestAnimationFrame = window.webkitRequestAnimationFrame = raf;
    window.cancelAnimationFrame = window.webkitCancelAnimationFrame = caf;
  }
  const mediaPlay = window.HTMLMediaElement && HTMLMediaElement.prototype.play;
  if (mediaPlay) {
    HTMLMediaElement.prototype.play = function play(...args) {
      played.add(this);
      if (!held) return mediaPlay.apply(this, args);
      if (!stopped.includes(this)) stopped.push(this);
      return Promise.resolve();
    };
  }
  document.addEventListener('play', (e) => {
    const m = e.target;
    if (!held || !(m instanceof HTMLMediaElement)) return;
    m.pause();
    if (!stopped.includes(m)) stopped.push(m);
  }, true);
  function hold(on) {
    on = Boolean(on);
    if (on === held || !nativeRaf) return;
    held = on;
    if (on) {
      const all = [...document.querySelectorAll('video,audio')];
      for (const m of played) if (!all.includes(m)) all.push(m);
      for (const m of all) {
        if (m.paused) continue;
        m.pause();
        if (!stopped.includes(m)) stopped.push(m);
      }
      return;
    }
    const waiting = [];
    rafs.forEach((e, id) => { if (!e.native) waiting.push(id); });
    if (waiting.length) {
      nativeRaf.call(window, (time) => {
        if (held) return;
        for (const id of waiting) {
          const e = rafs.get(id);
          if (!e || e.native) continue;
          rafs.delete(id);
          try { e.cb.call(window, time); } catch (err) { console.error(err); }
        }
      });
    }
    for (const m of stopped.splice(0)) {
      const p = mediaPlay.call(m);
      if (p && p.catch) p.catch(() => {});
    }
  }
  window.wallpaperRegisterAudioListener = (cb) => {
    if (typeof cb !== 'function') return;
    audio.push(cb);
    post({ t: 'audio' });
  };
  // Só no Web Screen Share: o espaço da sala que fica à mostra (para o wallpaper desviar
  // das barras fixadas e das transmissões). { width, height, free: {x, y, width, height},
  // avoid: [{x, y, width, height, kind}] }, em px da janela; na hora e a cada mudança.
  const layouts = [];
  let lastLayout = null;
  window.wssHost = { version: 1 };
  window.wssRegisterLayoutListener = (cb) => {
    if (typeof cb !== 'function') return;
    layouts.push(cb);
    if (lastLayout) { try { cb(lastLayout); } catch (err) { console.error(err); } }
    post({ t: 'layout' });
  };
  // A música (o bot, com a pessoa na voz): título, capa, estado e tempo.
  const media = { status: [], properties: [], thumbnail: [], playback: [], timeline: [] };
  window.wallpaperMediaIntegration = { PLAYBACK_STOPPED: 0, PLAYBACK_PLAYING: 1, PLAYBACK_PAUSED: 2 };
  for (const [name, kind] of [[__('Status'), 'status'], [__('Properties'), 'properties'], [__('Thumbnail'), 'thumbnail'], [__('Playback'), 'playback'], [__('Timeline'), 'timeline']]) {
    window[`wallpaperRegisterMedia${name}Listener`] = (cb) => {
      if (typeof cb !== 'function') return;
      media[kind].push(cb);
      post({ t: 'media' });
    };
  }
  // Arquivos escolhidos (opções "file" e "directory"). Os wallpapers carregam como 'file:///'
  // + valor, que não carrega aqui: onde quer que o wallpaper ponha esse endereço (src, CSS,
  // fetch...), ele vira o do arquivo, que a sala manda (só o escolhido). Até chegar, nada é
  // posto, para não ter carregamento falhando no meio.
  const files = {};
  const waiting = {};
  let denied = {};
  const randoms = {};
  let randomId = 0;
  let filesOn = false;
  const known = {};
  const reqs = new WeakMap();
  let ticket = 0;
  const xhrs = new WeakMap();
  const setAttr = Element.prototype.setAttribute;
  // 'file:///C:/a.jpg', 'file:////home/a.jpg', 'C:/a.jpg', '/home/a.jpg' -> 'C:/a.jpg', 'home/a.jpg'
  function norm(s) {
    const k = String(s).replace(/^\s*(file:)?\/*/i, '');
    if (!k || files[k] || waiting[k] || known[k]) return k;
    try { return decodeURIComponent(k); } catch { return k; }
  }
  function keyOf(s) {
    if (typeof s !== 'string' && !(s instanceof URL)) return null;
    s = String(s);
    if (/^\s*file:/i.test(s)) return norm(s) || null;
    // o valor usado como está: só o caminho de um arquivo escolhido (nunca //host/...)
    if (/^\/[^/]/.test(s) || /^[a-z]:[\\/]/i.test(s)) {
      const k = norm(s.replace(/\\/g, '/'));
      return files[k] || known[k] ? k : null;
    }
    return null;
  }
  function keep(key, f) { files[key] = { url: f.url }; }
  function settle(key, ok) {
    const list = waiting[key] || [];
    delete waiting[key];
    for (const w of list) { try { if (ok) w.ok(files[key].url); else w.no(); } catch (e) { console.error(e); } }
  }
  function resolve(key, ok, no) {
    if (files[key]) { ok(files[key].url); return; }
    if (denied[key]) { no(); return; }
    if (!waiting[key]) { waiting[key] = []; post({ t: 'file', v: key }); }
    waiting[key].push({ ok, no });
  }
  function urlSink(el, name, value, set) {
    const key = keyOf(value);
    const mine = reqs.get(el) || {};
    mine[name] = key === null ? 0 : ++ticket;
    reqs.set(el, mine);
    if (key === null) return false;
    const t = mine[name];
    resolve(key, (url) => {
      if ((reqs.get(el) || {})[name] !== t) return;
      set(url);
      const v = el.parentNode;
      if (el.tagName === 'SOURCE' && v && v.load && !v.currentSrc) v.load();
    }, () => { if ((reqs.get(el) || {})[name] === t) set(String(value)); });
    return true;
  }
  for (const [Type, prop] of [[window.HTMLImageElement, 'src'], [window.HTMLMediaElement, 'src'], [window.HTMLSourceElement, 'src'], [window.HTMLVideoElement, 'poster']]) {
    const d = Type && Object.getOwnPropertyDescriptor(Type.prototype, prop);
    if (!d || !d.set) continue;
    Object.defineProperty(Type.prototype, prop, {
      configurable: true, enumerable: d.enumerable, get: d.get,
      set(v) { const el = this; if (!urlSink(el, prop, v, (u) => d.set.call(el, u))) d.set.call(el, v); },
    });
  }
  Element.prototype.setAttribute = function setAttribute(name, value) {
    const n = String(name).toLowerCase();
    const el = this;
    if ((n === 'src' || n === 'poster' || n === 'href') && urlSink(el, n, value, (u) => setAttr.call(el, name, u))) return undefined;
    return setAttr.call(el, name, value);
  };
  const CSS_URL = /url\(\s*(['"]?)\s*(file:[^'")]*?)\s*\1\s*\)/gi;
  function cssFix(text, again) {
    if (typeof text !== 'string' || !/file:/i.test(text)) return text;
    return text.replace(CSS_URL, (all, q, url) => {
      const key = keyOf(url);
      if (key === null) return all;
      if (files[key]) return `url("${files[key].url}")`;
      resolve(key, again, () => {});
      return all;
    });
  }
  function fixAttr(el, name) {
    const v = el.getAttribute(name);
    if (!v || !/file:/i.test(v)) return;
    if (name !== 'style') {
      const key = keyOf(v);
      if (key !== null && !denied[key]) urlSink(el, name, v, (u) => setAttr.call(el, name, u));
      return;
    }
    const fixed = cssFix(v, () => fixAttr(el, 'style'));
    if (fixed !== v) setAttr.call(el, 'style', fixed);
  }
  function fixStyleSheet(el) {
    const v = el.textContent;
    const fixed = cssFix(v, () => fixStyleSheet(el));
    if (fixed !== v) el.textContent = fixed;
  }
  function fixTree(root) {
    if (root.nodeType !== 1) return;
    if (root.tagName === 'STYLE') fixStyleSheet(root);
    for (const a of ['src', 'poster', 'style']) if (root.hasAttribute(a)) fixAttr(root, a);
    for (const el of root.querySelectorAll('[src*="file:" i], [poster*="file:" i], [style*="file:" i], style')) {
      if (el.tagName === 'STYLE') fixStyleSheet(el);
      else for (const a of ['src', 'poster', 'style']) if (el.hasAttribute(a)) fixAttr(el, a);
    }
  }
  function startFiles() {
    if (filesOn) return;
    filesOn = true;
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'attributes') fixAttr(m.target, m.attributeName);
        else {
          if (m.target.nodeName === 'STYLE') fixStyleSheet(m.target);
          for (const n of m.addedNodes) fixTree(n);
        }
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['src', 'poster', 'style'] });
    if (document.documentElement) fixTree(document.documentElement);
  }
  const nativeFetch = window.fetch;
  if (nativeFetch) {
    window.fetch = function wfetch(input, init) {
      const key = keyOf(input instanceof Request ? input.url : input);
      if (key === null) return nativeFetch.call(this, input, init);
      return new Promise((ok, fail) => resolve(key, (url) => nativeFetch.call(this, url, init).then(ok, fail), () => fail(new TypeError(__('Failed to fetch')))));
    };
  }
  const XHR = window.XMLHttpRequest && XMLHttpRequest.prototype;
  if (XHR) {
    const xOpen = XHR.open;
    const xSend = XHR.send;
    XHR.open = function open(...args) {
      const key = keyOf(args[1]);
      xhrs.delete(this);
      if (key !== null && files[key]) args[1] = files[key].url;
      else if (key !== null) xhrs.set(this, { key, args });
      return xOpen.apply(this, args);
    };
    XHR.send = function send(...rest) {
      const w = xhrs.get(this);
      const x = this;
      if (!w) return xSend.apply(x, rest);
      xhrs.delete(x);
      resolve(w.key, (url) => { w.args[1] = url; xOpen.apply(x, w.args); xSend.apply(x, rest); }, () => xSend.apply(x, rest));
      return undefined;
    };
  }
  window.wallpaperRequestRandomFileForProperty = (prop, cb) => {
    if (typeof cb !== 'function') return;
    randoms[++randomId] = cb;
    post({ t: 'random', v: { prop: String(prop), id: randomId } });
  };
  function mouse(type, x, y, buttons) {
    const target = document.elementFromPoint(x, y) || document.body || document.documentElement;
    const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y, button: 0, buttons };
    const ev = type.startsWith('pointer') && window.PointerEvent
      ? new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', isPrimary: true, ...init }) : new MouseEvent(type, init);
    target.dispatchEvent(ev);
  }
  window.addEventListener('message', (e) => {
    if (e.source !== parent) return;
    const d = e.data;
    if (!d || d.wsw !== 1) return;
    const l = window.wallpaperPropertyListener || {};
    try {
      if (d.t === 'audio') {
        for (const cb of audio) cb(d.v);
      } else if (d.t === 'props') {
        if (l.applyUserProperties) l.applyUserProperties(d.v);
      } else if (d.t === 'general') {
        if (l.applyGeneralProperties) l.applyGeneralProperties(d.v);
      } else if (d.t === 'fps') {
        minGap = d.v > 0 ? 1000 / d.v : 0;
      } else if (d.t === 'paused') {
        if (d.v) hold(true);
        if (l.setPaused) l.setPaused(d.v);
        if (!d.v) hold(false);
      } else if (d.t === 'mouse') {
        for (const type of d.v.types) mouse(type, d.v.x, d.v.y, d.v.buttons);
      } else if (d.t === 'media') {
        for (const cb of media[d.v.kind] || []) cb(d.v.data);
      } else if (d.t === 'layout') {
        lastLayout = d.v;
        for (const cb of layouts) { try { cb(d.v); } catch (err) { console.error(err); } }
      } else if (d.t === 'files') {
        startFiles();
        denied = {};
        for (const k of d.v || []) known[k] = true;
      } else if (d.t === 'file') {
        startFiles();
        if (d.v.denied) denied[d.v.key] = true;
        else keep(d.v.key, d.v);
        settle(d.v.key, !d.v.denied);
      } else if (d.t === 'dir') {
        for (const p of d.v.added || []) known[norm(p)] = true;
        if (d.v.removed && l.userDirectoryFilesRemoved) l.userDirectoryFilesRemoved(d.v.prop, d.v.removed);
        if (d.v.added && l.userDirectoryFilesAddedOrChanged) l.userDirectoryFilesAddedOrChanged(d.v.prop, d.v.added);
      } else if (d.t === 'random') {
        const cb = randoms[d.v.id];
        delete randoms[d.v.id];
        if (d.v.path) known[norm(d.v.path)] = true;
        if (d.v.file) { startFiles(); keep(norm(d.v.path), d.v.file); }
        if (cb) cb(d.v.prop, d.v.path || '');
      }
    } catch (err) {
      console.error(err);
    }
  });
  if (document.readyState === 'complete') post({ t: 'ready' });
  else window.addEventListener('load', () => post({ t: 'ready' }));
})();

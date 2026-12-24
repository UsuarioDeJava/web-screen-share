// Balões do mouse no tema do app, no lugar dos nativos do navegador (atributo title).
// O title vira data-tip assim que aparece, antes de o navegador mostrar o dele. O balão só
// aparece em controles sem texto, onde ele é o rótulo do ícone, ou nos marcados com
// data-tip-always. data-tip-sub: uma segunda linha, menor. Sala, administração e páginas do app.
(() => {
  if (window.WssTips) return;
  const DELAY = 350;
  let box = null;
  let current = null;
  let timer = 0;

  const hasText = (node) => /\S/.test(node.textContent || '');
  function adopt(node) {
    const text = node.getAttribute('title');
    node.removeAttribute('title');
    if (!text) return;
    node.dataset.tip = text;
    if (!hasText(node) && !node.hasAttribute('aria-label') && !node.hasAttribute('aria-labelledby')) node.setAttribute('aria-label', text);
  }
  function adoptTree(node) {
    if (node.nodeType !== 1) return;
    if (node.hasAttribute('title')) adopt(node);
    if (node.firstElementChild) for (const child of node.querySelectorAll('[title]')) adopt(child);
  }

  function element() {
    if (!box) {
      box = document.createElement('div');
      box.className = 'wss-tip';
      box.setAttribute('role', 'tooltip');
      box.hidden = true;
      document.body.append(box);
    }
    return box;
  }
  const wanted = (node) => Boolean(node.dataset.tip) && (node.hasAttribute('data-tip-always') || !hasText(node));

  function show(node) {
    const tip = element();
    // Dentro de uma janela modal (camada de cima), o balão vai junto, senão fica atrás dela.
    const host = (node.closest && node.closest('dialog[open]')) || document.body;
    if (tip.parentElement !== host) host.append(tip);
    const main = document.createElement('b');
    main.textContent = node.dataset.tip;
    tip.replaceChildren(main);
    if (node.dataset.tipSub) {
      const sub = document.createElement('span');
      sub.textContent = window.WssI18n?.keys ? window.WssI18n.keys(node.dataset.tipSub) : node.dataset.tipSub;
      tip.append(sub);
    }
    tip.hidden = false;
    const r = node.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const left = Math.min(window.innerWidth - t.width - 8, Math.max(8, r.left + r.width / 2 - t.width / 2));
    const above = r.top - t.height - 8;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(above >= 8 ? above : r.bottom + 8)}px`;
  }
  function hide() {
    clearTimeout(timer);
    timer = 0;
    current = null;
    if (box) box.hidden = true;
  }
  function arm(node, delay) {
    hide();
    if (!node || !wanted(node)) return;
    current = node;
    timer = setTimeout(() => { if (current === node && node.isConnected) show(node); }, delay);
  }

  function start() {
    adoptTree(document.body);
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') { if (record.target.hasAttribute?.('title')) adopt(record.target); }
        else for (const node of record.addedNodes) adoptTree(node);
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] });
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });

  document.addEventListener('pointerover', (event) => {
    for (let node = event.target; node && node.nodeType === 1; node = node.parentElement) if (node.hasAttribute('title')) adopt(node);
    const node = event.target.closest ? event.target.closest('[data-tip]') : null;
    if (node === current) return;
    if (event.pointerType === 'touch') { hide(); return; }
    arm(node, DELAY);
  }, true);
  document.addEventListener('pointerout', (event) => {
    if (current && !current.contains(event.relatedTarget)) hide();
  }, true);
  document.addEventListener('focusin', (event) => {
    const node = event.target.closest ? event.target.closest('[data-tip]') : null;
    if (node && node.matches(':focus-visible')) arm(node, 0);
  });
  document.addEventListener('focusout', hide);
  for (const type of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(type, hide, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);

  // Já, com o texto novo: quem muda o valor pela rodinha mostra ele no balão (a rodinha o esconde).
  function now(node) {
    hide();
    if (!wanted(node)) return;
    current = node;
    show(node);
  }
  window.WssTips = { hide, now };
})();

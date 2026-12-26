// Datas festivas na sala (desktop/shared/festive.js): a hora certa pelo servidor (acertada
// pela hora pública, no horário de Brasília), a moldura da data na primeira abertura da
// temporada, a cena atrás da sala (a neve do Natal em js/snow.js; as outras em
// js/festive-stage.js e js/festive/) e, no dia 31, a contagem para o Ano Novo.
(function () {
  const F = window.WssFestive;
  if (!F) return;
  const KEY = 'wss-festive', EARLY = 'wss-festive-early';
  const EARLY_LEFT = 10000; // Ano Novo antes da hora: a contagem começa daqui
  let offset = 0;
  let chosen = () => ''; // a data ligada antes da hora (o id), se houver

  async function sync() {
    try {
      const t0 = Date.now();
      const res = await fetch('/api/time', { cache: 'no-store' });
      const t1 = Date.now();
      if (!res.ok) return;
      const body = await res.json();
      if (Number.isFinite(body.now) && t1 - t0 < 5000) offset = body.now + (t1 - t0) / 2 - t1;
    } catch {}
  }
  const now = () => Date.now() + offset;
  const read = (key = KEY) => { try { return JSON.parse(localStorage.getItem(key)) || null; } catch { return null; } };
  const write = (value) => { try { if (value) localStorage.setItem(KEY, JSON.stringify(value)); } catch {} };
  const current = () => F.early(chosen()) || F.active(now());

  // A moldura agora: a da data (uma vez por temporada) ou a de antes, depois da data.
  function frameFor(frame) {
    let next = frame;
    const early = F.decideEarly(frame, read(EARLY), chosen());
    if (early) {
      try { if (early.saved) localStorage.setItem(EARLY, JSON.stringify(early.saved)); else localStorage.removeItem(EARLY); } catch {}
      next = early.frame;
    }
    const change = F.early(chosen()) ? null : F.decide(next, read(), now());
    if (change) { write(change.saved); next = change.frame; }
    return next === frame ? null : next;
  }
  const activeFrame = () => current()?.frame || null;

  // ---------- contagem para o Ano Novo ----------
  function clock(ms) {
    const s = Math.ceil(ms / 1000);
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    const two = (n) => String(n).padStart(2, '0');
    return hh > 0 ? `${hh}:${two(mm)}:${two(ss)}` : `${mm}:${two(ss)}`;
  }

  let started = false;
  let snowNow = null, stageNow = null;
  let recheck = () => {};
  // on: os efeitos estão ligados (Configurações › Aparência)? O modo econômico também os desliga.
  // link: a sala, para as datas que são de todos (js/snow.js e, pelo palco, o Ano Novo).
  function start({ check, on = () => true, link = null }) {
    if (started) return;
    started = true;
    const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    const app = document.getElementById('app'), grid = document.getElementById('grid');
    const list = document.getElementById('chat-list'), field = document.getElementById('chat-field');
    // Com o chat no meio da sala, o que tem nele também segura neve: as fotos, as imagens, os cartões
    // e o campo de digitar. A lista do que está perto da vista se refaz algumas vezes por segundo.
    const middle = () => app.classList.contains('chat-stage') && Boolean(list.offsetParent);
    let near = [], nearAt = 0;
    const THINGS = '.chat-meta .avatar, .chat-mosaic, .chat-msg > .chat-image, .chat-file, .chat-share';
    function chatThings() {
      const area = list.getBoundingClientRect(), t = performance.now();
      if (t - nearAt > 200) {
        nearAt = t;
        near = [...list.querySelectorAll(THINGS)].filter((node) => { const r = node.getBoundingClientRect(); return r.bottom > area.top - 500 && r.top < area.bottom + 500; });
      }
      const out = [];
      for (const node of near) {
        const r = node.getBoundingClientRect();
        if (!r.width || r.top < area.top + 2 || r.top > area.bottom - 4) continue;
        const round = node.classList.contains('avatar'), edge = round ? 1 : 5;
        out.push({ key: node, x0: r.left + edge, x1: r.right - edge, y: r.top + 1, aim: round ? 3 : 10, round });
      }
      const r = field.getBoundingClientRect();
      if (r.width && !snow?.shared()) out.push({ key: field, x0: r.left + 6, x1: r.right - 6, y: r.top + 1, aim: 20, solid: true });
      return out;
    }
    function surfaces() {
      if (app.hidden) return [];
      const area = grid.getBoundingClientRect();
      const tiles = [...grid.querySelectorAll('.tile:not([hidden])')].map((tile) => ({ tile, r: tile.getBoundingClientRect() }))
        .filter(({ r }) => r.width && r.top > area.top - 2 && r.top < window.innerHeight)
        .map(({ tile, r }) => ({ key: tile, x0: r.left + 5, x1: r.right - 5, y: r.top + 1 }));
      return middle() ? [...tiles, ...chatThings()] : tiles;
    }
    // O fundo que dá para ver, de lado a lado: sem a lista de salas e sem o chat do lado. Na entrada, tudo.
    function place() {
      if (app.hidden) return { left: 0, right: window.innerWidth, bottom: window.innerHeight };
      const main = document.querySelector('.main').getBoundingClientRect(), r = document.getElementById('chat').getBoundingClientRect();
      // Com o chat no meio, o chão de todos fica em cima do campo de digitar.
      const line = middle() ? field.getBoundingClientRect() : null;
      return { bottom: line?.height ? line.top + 5 : window.innerHeight, left: main.left, right: !middle() && r.width && r.height > window.innerHeight / 2 ? Math.min(main.right, r.left) : main.right };
    }
    const free = (node) => Boolean(node?.matches?.('html, body, .login, .app, .main, .content, .stage, .grid, .grid-inner, .empty, .chat-stage :is(.chat, .chat-list, .chat-empty, .chat-msg, .chat-meta, .chat-form, .chat-typing)'));
    // A neve tem o motor dela (js/snow.js): acumula nos quadros e no chão e reage ao mouse.
    const snow = snowNow = window.WssSnow && !still?.matches ? window.WssSnow.create({
      surfaces, free, place, link,
      floorAim: () => (middle() ? 20 : 38),
      floorMax: () => (middle() ? 17 : 32),
      corner: () => place().right, // a árvore fica antes do chat do lado
    }) : null;
    const stage = stageNow = window.WssFestiveStage && !still?.matches ? window.WssFestiveStage.create({ place, surfaces, middle, free, link, now, turned: () => tick() }) : null;
    const effectsOn = () => on() && !document.documentElement.hasAttribute('data-wss-economy');
    let timer = null;
    let pill = null;
    let sceneNow; // a cena na tela: a da data, ou nenhuma
    let festivalKey = null;
    let earlyAt = 0; // quando a data de antes da hora foi ligada
    function showPill(text, done) {
      if (!pill) {
        const host = document.querySelector('.topbar-title');
        if (!host) return;
        pill = document.createElement('span');
        pill.className = 'festive-count';
        pill.setAttribute('role', 'timer');
        (document.getElementById('live-count') || host.lastChild).after(pill);
      }
      pill.textContent = text;
      pill.classList.toggle('is-done', Boolean(done));
    }
    function hidePill() { if (pill) { pill.remove(); pill = null; } }
    function tick() {
      const t = now();
      const festival = current();
      if ((festival && festival.key) !== festivalKey) {
        festivalKey = festival && festival.key;
        earlyAt = t;
        check();
      }
      const wanted = effectsOn() ? festival?.id || null : null;
      if (wanted !== sceneNow) {
        sceneNow = wanted;
        const snowing = wanted === 'natal';
        if (snowing) snow?.start(); else snow?.stop();
        if (wanted && !snowing) stage?.start(wanted); else stage?.stop();
        document.documentElement.classList.toggle('is-snowing', Boolean(snowing && snow));
        document.documentElement.classList.toggle('is-festive', Boolean(wanted && (snowing ? snow : stage)));
      }
      const ny = !festival?.early ? F.newYear(t)
        : festival.id === 'ano-novo' ? F.newYear(t) || { year: F.parts(t).y + 1, at: stage?.turn() ?? earlyAt + EARLY_LEFT } : null;
      if (ny?.at) ny.left = Math.max(0, ny.at - t);
      else if (ny) { const p = F.parts(t); ny.at = ny.left > 0 ? t + ny.left : t - ((p.h * 60 + p.min) * 60 + p.s) * 1000 - (t % 1000); }
      if (ny && ny.left > 0) showPill(__('{year} em {time}', { year: ny.year, time: clock(ny.left) }), false);
      else if (ny) showPill(__('Feliz {year}!', { year: ny.year }), true);
      else hidePill();
      stage?.count(ny);
      clearTimeout(timer);
      timer = setTimeout(tick, ny && ny.left > 0 ? Math.min(ny.left, 1000 - (t % 1000)) + 5 : 30000);
    }
    tick();
    recheck = tick;
    new MutationObserver(tick).observe(document.documentElement, { attributes: true, attributeFilter: ['data-wss-economy'] });
    setInterval(check, 60000);
    setInterval(sync, 10 * 60000);
  }

  const ready = sync();
  // Algo aconteceu na sala: a cena da data comemora.
  const cheer = (kind, name, key) => { if (document.documentElement.classList.contains('is-snowing')) snowNow?.cheer?.(kind, name); else stageNow?.cheer(kind, name, key); };
  // O mundo de todos nesta janela, para o mouse dos outros ficar no mesmo ponto dele.
  const ground = (target, y) => snowNow?.ground?.(target, y) || stageNow?.ground(target, y) || null;
  window.WssFestiveRoom = { now, sync, ready, frameFor, activeFrame, start, cheer, ground, refresh: () => recheck(), choose: (fn) => { chosen = fn; }, snow: () => snowNow, stage: () => stageNow };
})();

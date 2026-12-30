// Aba Monitoramento da administração (server/monitor.js): escolher uma pessoa, ligar o monitoramento
// da transmissão dela, pedir os testes que ela exportaria e baixar o que ficou salvo. Com algo em
// andamento e a aba aberta, os números se atualizam a cada segundo.
//   WssAdminMonitor({ panel, el, button, holdButton, ask, when, message }) -> render(state)
window.WssAdminMonitor = function ({ panel, el, button, holdButton, ask, when, message }) {
  const number = (n, digits = 0) => WssI18n.number(n, { maximumFractionDigits: digits });
  const KINDS = { monitor: __('Monitoramento'), connection: __('Teste de conexão'), stream: __('Diagnóstico da transmissão'), log: __('Log do app') };
  const CAUSES = {
    origin: __('o vídeo já chegou incompleto ao app'), app: __('o app ou o PC parou por um instante'), lan: __('entre o PC e o roteador'), internet: __('entre o roteador e o servidor'),
    upload: __('envio de internet no limite'), server: __('no servidor'), peak: __('nos picos de envio do vídeo'), unknown: __('sem causa clara'),
  };
  const length = (ms) => {
    const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), pad = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
  };
  const size = (bytes) => (bytes >= 1048576 ? `${number(bytes / 1048576, 1)} MB` : `${number(Math.max(1, bytes / 1024))} KB`);
  const minutes = (n) => (!n ? __('Até eu parar') : n < 60 ? __n(n, '{n} minuto', '{n} minutos') : __n(n / 60, '{n} hora', '{n} horas'));

  // ---------- escolher e ligar ----------
  const card = el('div', 'admin-card');
  card.append(el('h2', null, __('Monitorar uma transmissão')),
    el('p', 'admin-hint', __('Registra a transmissão a cada segundo, do PC da pessoa até o servidor. A pessoa recebe um pedido de permissão.')));
  const person = el('select', 'admin-input'), time = el('select', 'admin-input');
  person.setAttribute('aria-label', __('Pessoa'));
  time.setAttribute('aria-label', __('Duração'));
  const msg = el('p', 'admin-msg');
  msg.setAttribute('role', 'status');
  const act = async (action, data) => {
    message(msg, '');
    const res = await ask(action, data);
    if (res.error) message(msg, res.error);
    await update();
    return res;
  };
  const start = button(__('Ligar monitoramento'), 'btn btn-primary', () => act('monitor-start', { id: person.value, minutes: Number(time.value) }));
  const row = el('div', 'monitor-start');
  row.append(person, time, start);
  const exports = el('div', 'monitor-exports'), requests = [];
  exports.append(el('span', 'admin-hint', __('Pedir a esta pessoa')));
  for (const kind of ['connection', 'stream', 'log']) {
    const b = button(KINDS[kind], 'btn', () => act('monitor-request', { id: person.value, kind }));
    requests.push(b);
    exports.append(b);
  }
  card.append(row, exports, msg);

  const running = el('div', 'monitor-runs');
  const saved = el('div', 'admin-card'), list = el('ul', 'admin-list'), none = el('p', 'admin-hint', __('Nenhum registro salvo.'));
  saved.append(el('h2', null, __('Registros')), none, list);
  panel.append(card, running, saved);

  let people = '', chosen = false, current = null, timer = null, busy = false, savedKey = '', spoken = 0;
  time.addEventListener('change', () => { chosen = true; });

  // ---------- em andamento ----------
  const cards = new Map();
  function runCard(run) {
    const box = el('div', 'admin-card monitor-run'), head = el('div', 'monitor-head'), title = el('h2'), state = el('span', 'admin-badge monitor-state');
    head.append(title, state);
    const facts = el('dl', 'monitor-facts'), chart = el('canvas', 'monitor-chart'), caption = el('p', 'admin-hint', __('Pacotes perdidos por segundo nos últimos 4 minutos')), note = el('p', 'admin-hint monitor-note');
    chart.height = 90;
    chart.setAttribute('role', 'img');
    chart.setAttribute('aria-label', caption.textContent);
    const actions = el('div', 'admin-actions'), marked = el('p', 'admin-msg');
    marked.setAttribute('role', 'status');
    const mark = button(__('Marcar este momento'), 'btn', async () => {
      const res = await act('monitor-mark', { id: run.id });
      if (!res.error) message(marked, __('Marcado às {time}.', { time: new Date().toLocaleTimeString(WssI18n.times()) }), true);
    });
    const stop = button(run.kind === 'monitor' ? __('Parar e salvar') : __('Cancelar'), 'btn btn-danger-soft', async () => { stop.disabled = true; await act('monitor-stop', { id: run.id }); });
    actions.append(mark, stop);
    box.append(head, facts, chart, caption, note, actions, marked);
    return { box, title, state, facts, chart, caption, note, mark, stop };
  }
  function draw(canvas, points) {
    const ratio = window.devicePixelRatio || 1, width = canvas.clientWidth || 600, height = 90;
    canvas.width = width * ratio; canvas.height = height * ratio;
    const ctx = canvas.getContext('2d'), style = getComputedStyle(canvas);
    ctx.scale(ratio, ratio);
    const top = Math.max(10, ...points.map((p) => p[1] + (p[3] || 0))), left = 34, floor = height - 6, step = (width - left) / 240;
    ctx.font = '11px sans-serif'; ctx.fillStyle = style.getPropertyValue('--muted') || '#889'; ctx.textAlign = 'right';
    ctx.fillText(number(top), left - 6, 12); ctx.fillText('0', left - 6, floor);
    ctx.fillStyle = style.getPropertyValue('--border-strong') || '#445';
    ctx.fillRect(left, floor, width - left, 1);
    const last = points.at(-1)?.[0] || 0, red = style.getPropertyValue('--live') || '#f55', green = style.getPropertyValue('--ok') || '#3c8';
    for (const [at, lost, , back] of points) {
      const x = width - ((last - at) / 1000 + 1) * step;
      if (x < left) continue;
      let y = floor;
      // Embaixo, o que voltou a tempo; em cima, o que se perdeu.
      for (const [n, color] of [[back, green], [lost, red]]) {
        if (!n) continue;
        const h = Math.max(3, ((floor - 8) * n) / top);
        ctx.fillStyle = color;
        ctx.fillRect(x, y -= h, Math.max(2, step - 1), h);
      }
    }
  }
  const STATES = { waiting: __('Aguardando a permissão'), running: __('Ligado'), away: __('Pessoa desconectada'), saving: __('Salvando') };
  function renderRuns(state) {
    for (const [id, c] of cards) if (!state.runs.some((r) => r.id === id)) { c.box.remove(); cards.delete(id); }
    for (const run of state.runs) {
      let c = cards.get(run.id);
      if (!c) { cards.set(run.id, c = runCard(run)); running.append(c.box); }
      c.title.textContent = `${KINDS[run.kind]} · ${run.name}`;
      c.state.textContent = run.kind !== 'monitor' && run.status === 'running' ? __('Em andamento') : STATES[run.status] || '';
      c.state.dataset.state = run.status;
      const live = run.live;
      for (const node of [c.facts, c.chart, c.caption, c.mark]) node.hidden = !live;
      c.stop.hidden = run.status === 'saving';
      c.note.textContent = run.kind === 'monitor' && live && !run.deep ? (run.app ? __('O app desta pessoa é o {version}. Os números do PC e da rede dela chegam a partir do 5.7.0.', { version: run.app }) : __('Esta pessoa está no navegador. Os números do PC e da rede dela só chegam pelo app.')) : '';
      c.note.hidden = !c.note.textContent;
      if (!live) continue;
      const total = live.packets + live.lost, last = live.points.at(-1), p = live.person;
      const ms = (v) => (Number.isFinite(v) ? `${number(v, 1)} ms` : __('sem resposta'));
      const facts = [
        [__('Tempo'), run.until ? `${length(state.now - run.startedAt)} / ${length(run.until - run.startedAt)}` : length(state.now - run.startedAt)],
        [__('Perdidos'), `${number(live.lost)} · ${number(total ? (live.lost * 100) / total : 0, 2)}%`, 'lost'],
        ...(run.deep ? [[__('Recuperados'), number(live.back), 'back']] : []),
        [__('Rajadas'), number(live.bursts)],
        [__('Chegando'), last ? `${number(last[2] / 1000, 1)} Mbps` : '—'], // i18n-ok
        ...('gateway' in p ? [[__('Roteador'), ms(p.gateway)]] : []),
        ...('server' in p ? [[__('Até o servidor'), ms(p.server)]] : []),
        ...('cpu' in p ? [[__('Processador'), `${number(p.cpu)}%`]] : []),
        [__('Espectadores medidos'), number(run.viewers)],
      ];
      c.facts.replaceChildren(...facts.map(([k, v, mark]) => { const d = el('div'); d.append(el('dt', mark ? `monitor-key is-${mark}` : null, k), el('dd', null, v)); return d; }));
      draw(c.chart, live.points);
    }
  }

  // ---------- o que ficou salvo ----------
  function verdict(s) {
    if (!s.stream) return __('Sem transmissão durante o registro.');
    if (!s.bursts) return __('Nenhuma perda até o servidor.');
    const causes = Object.entries(s.causes).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, n]) => __('{cause} em {n} de {total}', { cause: CAUSES[k] || k, n: number(n), total: number(s.bursts) })).join('; ');
    // Tudo o que se perdeu no caminho voltou a tempo: ninguém viu.
    const lost = s.back && !s.lost ? __('Nenhuma perda para quem assiste.') : __('{bursts}, {lost} pacotes, {percent}%.', { bursts: __n(s.bursts, '{n} rajada de perda', '{n} rajadas de perda'), lost: number(s.lost), percent: number(s.lossPct, 2) });
    return [lost, s.back ? __n(s.back, '{n} pacote recuperado.', '{n} pacotes recuperados.', { n: number(s.back) }) : '', __('Origem provável: {causes}.', { causes })].filter(Boolean).join(' ');
  }
  function renderRecords(records) {
    const key = records.map((r) => r.id).join();
    none.hidden = records.length > 0;
    if (key === savedKey) return;
    savedKey = key;
    list.replaceChildren(...records.map((r) => {
      const item = el('li', 'admin-row monitor-record'), name = el('div', 'admin-name'), actions = el('div', 'admin-actions');
      name.append(el('b', null, `${r.name} · ${KINDS[r.kind]}`), el('span', 'admin-hint', [when(r.at), r.kind === 'monitor' ? length(r.durationMs) : null, size(r.size)].filter(Boolean).join(' · ')));
      if (r.summary) name.append(el('span', 'monitor-verdict', verdict(r.summary)));
      const get = el('a', 'btn monitor-get', __('Baixar'));
      get.href = `/admin/api/monitor-file?id=${r.id}`;
      get.download = '';
      actions.append(get, holdButton(__('Apagar'), 'btn btn-danger-soft', __('Segure para apagar'), __('Apagar este registro?'), () => act('monitor-delete', { id: r.id })));
      item.append(name, actions);
      return item;
    }));
  }

  const OUTCOME = {
    refused: (l) => __('{name} não permitiu.', l), silent: (l) => __('{name} não respondeu.', l), left: (l) => __('{name} saiu antes de terminar.', l), person: (l) => __('{name} desligou o monitoramento. O registro foi salvo.', l),
    failed: () => __('Não foi possível concluir. Tente de novo.'), saved: (l) => __('{kind} de {name}: salvo nos registros.', { ...l, kind: KINDS[l.kind] }),
    nothing: (l) => (l.kind === 'log' ? __('Não há log para enviar. {name} precisa do app na versão 5.7.0 ou mais nova.', l) : __('{name} não está assistindo a nenhuma transmissão.', l)),
  };
  function show(state) {
    current = state;
    if (!chosen && time.childElementCount !== state.minutes.length) time.replaceChildren(...state.minutes.map((n) => { const o = el('option', null, minutes(n)); o.value = n; o.selected = n === 30; return o; }));
    renderRuns(state);
    renderRecords(state.records);
    // O fim de um pedido, uma vez só (e não o de antes de abrir a página).
    if (state.last && state.last.at > spoken) { if (spoken) message(msg, OUTCOME[state.last.status]?.(state.last) || '', ['saved', 'person'].includes(state.last.status)); }
    spoken = Math.max(spoken, state.last?.at || 1);
    const wanted = state.runs.length > 0;
    if (wanted && !timer) timer = setInterval(() => { if (!panel.isConnected) { clearInterval(timer); timer = null; } else if (!panel.hidden) void update(); }, 1000);
    if (!wanted && timer) { clearInterval(timer); timer = null; }
  }
  async function update() {
    if (busy) return;
    busy = true;
    try { const state = await ask('monitor-state'); if (!state.error) show(state); } finally { busy = false; }
  }
  return function render(state) {
    if (!state.monitor) return;
    // Quem está transmitindo vem primeiro.
    const online = state.online.filter((u) => !u.bot).sort((a, b) => Number(b.live) - Number(a.live) || a.name.localeCompare(b.name));
    const key = online.map((u) => `${u.id}${u.name}${u.live}`).join();
    if (key !== people) {
      people = key;
      const was = person.value;
      person.replaceChildren(...online.map((u) => { const o = el('option', null, u.live ? __('{name} · transmitindo', { name: u.name }) : u.name); o.value = u.id; return o; }));
      if (online.some((u) => u.id === was)) person.value = was;
      if (!online.length) person.append(el('option', null, __('Ninguém na sala')));
      for (const b of [start, ...requests]) b.disabled = !online.length;
    }
    show(state.monitor);
  };
};

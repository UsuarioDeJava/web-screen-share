// A sala no monitoramento que a administração liga (server/monitor.js): pergunta à pessoa, mostra que
// está ligado e, de segundo em segundo, guarda os números de cada conexão de vídeo, da página e, no
// app, do repasse, da rede e do PC (desktop/monitor.js). Vai ao servidor de 5 em 5 segundos; sem
// conexão, espera e manda ao voltar. Quem assiste manda só os números do vídeo monitorado.
// Também faz os testes pedidos de longe (os mesmos das Configurações) e manda o resultado.
//   WssMonitor({ socket, desktop, member, version, sources, settings, getIceServers, reports, toast, before }) -> { active, forget }
//     sources() -> [{ id, way: 'send'|'watch', pc, info }]; reports: { connection(), stream(), log() } -> texto ou null
(() => {
  const CONSENT = 'wss-monitor-consent-v1'; // 'always': não pergunta de novo neste servidor
  const EVERY = 1000, SEND = 5, KEEP = 240;
  const IN = ['kb', 'pk', 'lost', 'nack', 'pli', 'key', 'dec', 'drop', 'freeze', 'freezems', 'fps', 'jit', 'buf', 'decms', 'rtt', 'again', 'w', 'h', 'alost', 'ahidden'];
  const OUT = ['kb', 'pk', 'lost', 'nack', 'pli', 'key', 'enc', 'fps', 'encms', 'rtt', 'jit', 'again', 'queue', 'limit', 'target', 'avail', 'w', 'h'];
  const PAGE = ['rtt', 'lag', 'hidden'];
  const LIMITS = { none: 0, bandwidth: 1, cpu: 2, other: 3 };
  const round = (n, d = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
  const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const button = (text, className, run) => { const b = el('button', className, text); b.type = 'button'; b.addEventListener('click', run); return b; };

  // O que mudou nesta conexão desde a leitura anterior. was: a leitura anterior (ou null).
  function readPeer(report, way, was) {
    let video = null, audio = null, remote = null, pair = null;
    report.forEach((r) => {
      if (r.type === (way === 'send' ? 'outbound-rtp' : 'inbound-rtp') && r.kind === 'video' && (!video || (r.bytesReceived || r.bytesSent || 0) > (video.bytesReceived || video.bytesSent || 0))) video = r;
      if (r.type === 'inbound-rtp' && r.kind === 'audio') audio = r;
      if (r.type === 'remote-inbound-rtp' && r.kind === 'video') remote = r;
      if (r.type === 'transport' && r.selectedCandidatePairId) pair = report.get(r.selectedCandidatePairId);
    });
    if (!video) return null;
    const now = { video, audio, remote, id: video.id + video.ssrc };
    const before = was && was.id === now.id ? was : null;
    const d = (key, from = 'video') => { const a = now[from]?.[key], b = before?.[from]?.[key]; return Number.isFinite(a) && Number.isFinite(b) && a >= b ? a - b : null; };
    const per = (total, count, scale = 1000) => { const t = d(total), n = d(count); return t !== null && n > 0 ? round((t * scale) / n) : null; };
    const local = pair && report.get(pair.localCandidateId), far = pair && report.get(pair.remoteCandidateId);
    const rtt = pair && Number.isFinite(pair.currentRoundTripTime) ? round(pair.currentRoundTripTime * 1000) : null;
    const codec = report.get(video.codecId)?.mimeType?.replace('video/', '') || '?';
    const text = [codec, video.decoderImplementation || video.encoderImplementation || '?', pair ? `${local?.candidateType || '?'}/${far?.candidateType || '?'}/${local?.protocol || '?'}` : '?'].join(' · ');
    const kb = (key) => { const v = d(key); return v === null ? null : round(v / 1024); };
    const values = way === 'send'
      ? [kb('bytesSent'), d('packetsSent'), d('packetsLost', 'remote'), d('nackCount'), d('pliCount'), d('keyFramesEncoded'), d('framesEncoded'), video.framesPerSecond, per('totalEncodeTime', 'framesEncoded'),
        Number.isFinite(remote?.roundTripTime) ? round(remote.roundTripTime * 1000) : rtt, Number.isFinite(remote?.jitter) ? round(remote.jitter * 1000) : null, d('retransmittedPacketsSent'),
        per('totalPacketSendDelay', 'packetsSent'), LIMITS[video.qualityLimitationReason] ?? null, Number.isFinite(video.targetBitrate) ? Math.round(video.targetBitrate / 1000) : null,
        Number.isFinite(pair?.availableOutgoingBitrate) ? Math.round(pair.availableOutgoingBitrate / 1000) : null, video.frameWidth, video.frameHeight]
      : [kb('bytesReceived'), d('packetsReceived'), d('packetsLost'), d('nackCount'), d('pliCount'), d('keyFramesDecoded'), d('framesDecoded'), d('framesDropped'), d('freezeCount'),
        d('totalFreezesDuration') === null ? null : Math.round(d('totalFreezesDuration') * 1000), video.framesPerSecond, Number.isFinite(video.jitter) ? round(video.jitter * 1000) : null,
        per('jitterBufferDelay', 'jitterBufferEmittedCount'), per('totalDecodeTime', 'framesDecoded'), rtt, d('retransmittedPacketsReceived'), video.frameWidth, video.frameHeight,
        d('packetsLost', 'audio'), d('concealedSamples', 'audio')];
    return { now, before: Boolean(before), values, text };
  }

  // O TURN do servidor por UDP: a porta para onde o app manda as sondas.
  function turnPort(servers) {
    for (const s of servers || []) for (const url of [].concat(s?.urls || s || [])) {
      const m = /^turn:(?:\[[^\]]+\]|[^:?]+):(\d+)(?:\?transport=udp)?$/i.exec(String(url));
      if (m) return Number(m[1]);
    }
    return 0;
  }

  window.WssMonitor = function ({ socket, desktop, member, version, sources, settings = () => ({}), getIceServers = async () => [], reports, toast = () => {}, before = null }) {
    const page = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const runs = new Map(); // key -> { role, streams, seq, series, events, info, queue }
    const peers = new Map(); // id da fonte -> { name, was, pc, state, text }
    const numbers = { send: 0, watch: 0 };
    let timer = null, lagTimer = null, lag = 0, lagAt = 0, n = 0, busy = false, sending = false, pings = [], offset = 0, rtt = null, hidden = null, asked = null;
    const target = () => [...runs.values()].find((r) => r.role === 'target') || null;

    // ---------- na tela: o aviso de ligado e a pergunta ----------
    const strip = el('div', 'monitor-strip');
    strip.hidden = true;
    strip.setAttribute('role', 'status');
    strip.append(el('span', 'monitor-dot'), el('span', 'monitor-label', __('Monitorando')), button(__('Parar'), 'link-btn monitor-stop', () => {
      try { localStorage.removeItem(CONSENT); } catch { /* sem armazenamento */ }
      const run = target();
      if (run) { socket.emit('monitor:answer', { key: run.key, yes: false }); end(run.key); }
    }));
    before?.before(strip); // ao lado do Replay, no topo

    const always = () => { try { return localStorage.getItem(CONSENT) === 'always'; } catch { return false; } };
    const length = (seconds) => (!seconds ? null : seconds < 3600 ? __n(Math.round(seconds / 60), '{n} minuto', '{n} minutos') : __n(Math.round(seconds / 3600), '{n} hora', '{n} horas'));
    const TEXTS = {
      monitor: (by, seconds) => [__('Monitorar a sua conexão?'),
        seconds ? __('{name} quer registrar a sua conexão por {time} para encontrar a causa de uma falha.', { name: by, time: length(seconds) }) : __('{name} quer registrar a sua conexão para encontrar a causa de uma falha. Você pode parar quando quiser.', { name: by }),
        [__('Taxa, quadros, perdas e atraso do vídeo, a cada segundo'), __('Resposta do roteador, da operadora e do servidor'), __('Uso do processador, da placa de vídeo e da rede'), __('Registros do app sobre transmissão e conexão')]],
      connection: (by) => [__('Fazer o teste de conexão?'), __('{name} pediu o seu teste de conexão. Leva cerca de um minuto e usa a sua internet.', { name: by }),
        [__('Velocidade, atraso e rota até o servidor'), __('Tipo de rede e modelo do PC'), __('Conexões de vídeo abertas')]],
      stream: (by) => [__('Medir as transmissões que você assiste?'), __('{name} pediu o diagnóstico das transmissões abertas. Leva 30 segundos.', { name: by }),
        [__('Taxa, quadros, perdas e nitidez de cada transmissão')]],
      log: (by) => [__('Enviar o log do app?'), __('{name} pediu o log do app.', { name: by }), [__('Registros de transmissão, conexão, sistema e erros')]],
    };
    function question(msg) {
      asked?.close();
      const by = msg.by || __('A administração');
      const [title, lead, items] = TEXTS[msg.kind](by, msg.seconds);
      const dialog = el('dialog', 'dialog motion-dialog consent-dialog monitor-dialog');
      dialog.setAttribute('aria-label', title);
      const card = el('div', 'dialog-card consent-card'), cols = el('div', 'consent-cols');
      const column = (className, name, list) => { const c = el('section', `consent-col ${className}`), ul = el('ul'); ul.append(...list.map((t) => el('li', null, t))); c.append(el('h3', null, name), ul); return c; };
      cols.append(column('is-yes', __('O que é enviado'), items), column('is-no', __('O que não é enviado'), [__('Imagem e som da sua tela'), __('Chat e o que você digita'), __('Endereço IP, senhas e arquivos')]));
      const label = el('label', 'admin-check monitor-always'), box = el('input');
      box.type = 'checkbox';
      label.append(box, el('span', null, __('Permitir sempre neste servidor')));
      const actions = el('div', 'consent-actions');
      let done = false;
      const answer = (yes) => {
        if (done) return;
        done = true;
        if (yes && box.checked) try { localStorage.setItem(CONSENT, 'always'); } catch { /* sem armazenamento */ }
        dialog.close();
        if (yes) accept(msg); else socket.emit('monitor:answer', { key: msg.key, yes: false });
      };
      actions.append(button(__('Agora não'), 'btn', () => answer(false)), button(__('Permitir'), 'btn btn-primary', () => answer(true)));
      card.append(el('h2', 'consent-title', title), el('p', 'consent-lead', lead), cols, label, actions);
      dialog.append(card);
      dialog.addEventListener('cancel', (event) => { event.preventDefault(); answer(false); });
      dialog.addEventListener('close', () => { dialog.remove(); if (asked?.key === msg.key) asked = null; });
      asked = { key: msg.key, close: () => { done = true; dialog.close(); } };
      document.body.append(dialog);
      dialog.showModal();
      // Com a janela atrás de um jogo, a pergunta não aparece: pisca na barra de tarefas e avisa.
      if (document.hidden || !document.hasFocus()) { desktop?.attention?.(); desktop?.notify?.({ title, body: lead }); }
    }

    // ---------- começar e terminar ----------
    function accept(msg, quiet = false) {
      socket.emit('monitor:answer', { key: msg.key, yes: true, app: desktop?.version || null, deep: Boolean(desktop?.monitor) });
      if (msg.kind !== 'monitor') { void test(msg, quiet); return; }
      if (runs.has(msg.key)) { void send(); return; } // a conexão voltou: segue de onde estava
      const run = open(msg.key, 'target');
      run.info = { page: { version: version(), app: desktop?.version || null, platform: window.WssDiagnosticFields?.platform() || null, cores: navigator.hardwareConcurrency || null,
        network: navigator.connection ? { type: navigator.connection.type || null, effective: navigator.connection.effectiveType || null, downlink: navigator.connection.downlink || null } : null }, settings: settings() };
      strip.hidden = false;
      if (quiet) toast(__('A administração ligou o monitoramento da sua conexão.'));
      if (desktop?.monitor) void getIceServers().catch(() => []).then((servers) => desktop.monitor({ type: 'start', port: turnPort(servers) })).catch(() => note(run, 'app-failed', ''));
    }
    function open(key, role) {
      const run = { key, role, streams: null, seq: 0, series: {}, events: [], info: null, queue: [] };
      runs.set(key, run);
      if (!timer) {
        n = 0; hidden = null; peers.clear(); numbers.send = numbers.watch = 0; pings = [];
        timer = setInterval(tick, EVERY);
        lag = 0; lagAt = performance.now();
        // O maior atraso do relógio da página dentro de cada segundo: quando ela travou.
        lagTimer = setInterval(() => { const t = performance.now(); lag = Math.max(lag, t - lagAt - 100); lagAt = t; }, 100);
      }
      return run;
    }
    function end(key) {
      const run = runs.get(key);
      if (asked?.key === key) asked.close();
      if (!run) return;
      runs.delete(key);
      if (run.role === 'target') { strip.hidden = true; desktop?.monitor?.({ type: 'stop' })?.catch(() => {}); }
      if (!runs.size) { clearInterval(timer); clearInterval(lagTimer); timer = lagTimer = null; peers.clear(); }
    }

    // ---------- medir ----------
    const note = (run, type, text, at = Date.now()) => { run.events.push([at, type, String(text || '').slice(0, 300)]); if (run.events.length > 400) run.events.shift(); };
    const sees = (run, id) => run.role === 'target' || run.streams?.includes(id);
    const tell = (id, type, text) => { for (const run of runs.values()) if (sees(run, id)) note(run, type, text); };
    function add(run, name, fields, row) { (run.series[name] ||= { f: fields, r: [] }).r.push(row); }

    function ping() {
      if (!socket.connected) return;
      const began = performance.now();
      socket.timeout(3000).emit('monitor:ping', null, (err, r) => {
        rtt = err || !Number.isFinite(r?.now) ? null : round(performance.now() - began);
        if (rtt === null) return;
        pings.push({ rtt, offset: r.now - (Date.now() - rtt / 2) });
        if (pings.length > 60) pings.shift();
        offset = Math.round(pings.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset);
      });
    }
    async function tick() {
      if (busy) return;
      busy = true;
      try {
        n += 1;
        const at = Date.now(), list = sources().filter((s) => [...runs.values()].some((run) => sees(run, s.id)));
        await Promise.all(list.map(async (s) => {
          const key = `${s.way}:${s.id}`;
          let p = peers.get(key);
          if (!p) {
            peers.set(key, p = { name: `${s.way}.${numbers[s.way] += 1}`, was: null, pc: null, state: null, text: null });
            for (const run of runs.values()) if (sees(run, s.id)) run.info = { ...run.info, streams: { ...run.info?.streams, [p.name]: s.info } };
          }
          if (p.pc !== s.pc) { p.pc = s.pc; p.was = null; }
          const state = s.pc.connectionState;
          if (state !== p.state) { p.state = state; tell(s.id, 'peer', `${p.name} · ${state}`); }
          let report;
          try { report = await Promise.race([s.pc.getStats(), new Promise((_, no) => { setTimeout(() => no(Error('timeout')), 900); })]); } catch { return; }
          const read = readPeer(report, s.way, p.was);
          if (!read) return;
          p.was = read.now;
          if (read.text !== p.text) { p.text = read.text; tell(s.id, 'path', `${p.name} · ${read.text}`); }
          if (read.before) for (const run of runs.values()) if (sees(run, s.id)) add(run, p.name, s.way === 'send' ? OUT : IN, [at, ...read.values.map((v) => (Number.isFinite(v) ? v : null))]);
        }));
        for (const key of [...peers.keys()]) if (!list.some((s) => `${s.way}:${s.id}` === key)) { const p = peers.get(key); peers.delete(key); tell(key.slice(key.indexOf(':') + 1), 'peer', `${p.name} · off`); }
        ping();
        const run = target();
        if (run) {
          add(run, 'page', PAGE, [at, socket.connected ? rtt : null, Math.round(lag), document.hidden ? 1 : 0]);
          if (hidden !== document.hidden) { hidden = document.hidden; note(run, 'page', hidden ? 'hidden' : 'visible', at); }
        }
        lag = 0;
        if (n % SEND === 0) await pack();
      } finally { busy = false; }
    }
    // O que juntou desde o último envio vira um lote; no app, com os números do PC e da rede.
    async function pack() {
      const run = target();
      if (run && desktop?.monitor) {
        const app = await desktop.monitor({ type: 'read' }).catch(() => null);
        if (app) { Object.assign(run.series, app.series); run.events.push(...app.events); if (app.info) run.info = { ...run.info, app: app.info }; }
      }
      for (const r of runs.values()) {
        if (!Object.keys(r.series).length && !r.events.length && !r.info) continue;
        r.queue.push({ key: r.key, page, seq: r.seq, offset, series: r.series, events: r.events, info: r.info });
        r.seq += 1; r.series = {}; r.events = []; r.info = null;
        if (r.queue.length > KEEP) r.queue.shift();
      }
      void send();
    }
    async function send() {
      if (sending) return;
      sending = true;
      try {
        for (const run of [...runs.values()]) while (run.queue.length && socket.connected && member()) {
          const reply = await new Promise((resolve) => socket.timeout(8000).emit('monitor:data', run.queue[0], (err, r) => resolve(err ? null : r)));
          if (reply?.stop) { end(run.key); break; }
          if (!reply?.ok) break;
          run.queue.shift();
        }
      } finally { sending = false; }
    }

    // ---------- os testes pedidos ----------
    async function test(msg, quiet) {
      const names = { connection: __('Teste de conexão'), stream: __('Diagnóstico da transmissão'), log: __('Log do app') };
      if (quiet || msg.kind !== 'log') toast(__('A administração pediu: {what}.', { what: names[msg.kind] }));
      const fail = (error) => socket.emit('monitor:result', { key: msg.key, error });
      let text = null;
      try { text = await reports[msg.kind](); } catch { fail('failed'); return; }
      if (!text) { fail('nothing'); return; }
      const SIZE = 400000;
      for (let part = 0; part * SIZE < text.length; part += 1) {
        const reply = await new Promise((resolve) => socket.timeout(20000).emit('monitor:result', { key: msg.key, part, text: text.slice(part * SIZE, (part + 1) * SIZE), last: (part + 1) * SIZE >= text.length }, (err, r) => resolve(err ? null : r)));
        if (!reply?.ok) { toast(__('Não foi possível enviar à administração.')); return; }
      }
      toast(__('{what}: enviado à administração.', { what: names[msg.kind] }));
    }

    socket.on('monitor:ask', (msg) => {
      if (!msg || typeof msg.key !== 'string' || !Object.hasOwn(TEXTS, msg.kind)) return;
      if (msg.again || always()) accept(msg, !msg.again); else question(msg);
    });
    socket.on('monitor:watch', (msg) => {
      if (!msg || typeof msg.key !== 'string' || !Array.isArray(msg.streams)) return;
      const run = runs.get(msg.key) || open(msg.key, 'viewer');
      run.streams = msg.streams;
    });
    socket.on('monitor:stop', (msg) => { if (msg) end(msg.key); });
    // Desligou o compartilhamento de dados: volta a perguntar.
    return { active: () => Boolean(target()), forget() { try { localStorage.removeItem(CONSENT); } catch { /* sem armazenamento */ } } };
  };
  window.WssMonitor.readPeer = readPeer;
  window.WssMonitor.turnPort = turnPort;
})();

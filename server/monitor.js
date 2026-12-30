// Monitoramento de uma pessoa, ligado pela administração (aba Monitoramento), para achar a causa de
// falhas que vêm e vão. Enquanto está ligado, guarda de segundo em segundo tudo o que mede a
// transmissão dela: no servidor (o que chega, o que se perde, a carga e o que o sistema recusou), na
// página e no app da pessoa (repasse, rede, PC) e em quem assiste. No fim vira um arquivo só, com um
// resumo das rajadas de perda (monitor-summary.js), para baixar no painel.
// Também pede à pessoa, de longe, os mesmos testes que ela exporta nas Configurações: o teste de
// conexão, o diagnóstico da transmissão e o log do app.
// Tudo com a permissão da pessoa: a sala dela pergunta (ou ela já deixou "sempre"), mostra que está
// ligado e deixa parar. Quem assiste só entra se compartilha dados de diagnóstico, e só com os
// números do vídeo. Nada de endereço IP, imagem, som, chat ou nomes de arquivo.
//
//   createMonitor({ directory, io, users, allow, version, mtx, streams, summary, logEvent })
//     -> { attach(socket), joined(socket), left(socketId), state(), start, stop, mark, request, file, remove, close }
// Do servidor para a sala: monitor:ask { key, kind, seconds, by, again }, monitor:watch { key, streams },
// monitor:stop { key, reason }. Da sala: monitor:answer { key, yes, app }, monitor:data { key, page, seq,
// offset, series, events, info }, monitor:result { key, part, of, text }, monitor:ping.
require('./lang'); // __ na língua de quem pediu
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance, monitorEventLoopDelay } = require('node:perf_hooks');
const { createSnapshotStore } = require('./snapshot-store');
const { summarize } = require('./monitor-summary');

const MINUTES = [10, 30, 60, 120, 0]; // 0: até alguém parar
const OPEN_LIMIT = 6 * 60; // minutos do "até parar"
const WAIT_ANSWER = 2 * 60000;
const JOB_LIMIT = { connection: 5 * 60000, stream: 3 * 60000, log: 60000 };
const MAX_RUNS = 4;
const MAX_RECORDS = 30;
const MAX_TOTAL = 200 * 1024 * 1024;
const MAX_RUN = 60 * 1024 * 1024; // o que um monitoramento grava antes de parar sozinho
const MAX_RESULT = 12 * 1024 * 1024;
const FLUSH = 5000;
const LIVE = 240; // segundos no gráfico do painel
const SERIES = /^[a-z][a-z0-9.-]{0,39}$/;
const FIELD = /^[A-Za-z0-9]{1,16}$/;

const SERVER_IN = ['kb', 'pk', 'lost', 'jit', 'err', 'rtcp'];
const SERVER_OUT = ['readers', 'kb', 'pk', 'lost', 'worst', 'drop'];
const SERVER_OTHERS = ['streams', 'pk', 'lost', 'err'];
const SERVER_SYS = ['cpu', 'proc', 'loop', 'rx', 'tx', 'udpin', 'udpout', 'udperr', 'rcvbuf', 'sndbuf', 'drops', 'waiting', 'load'];

const round = (n, d = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
const fileName = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'pessoa';

// Um texto que veio da sala, sem endereços nem sequências longas (chaves), e curto.
function cleanText(value, max = 400) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\b[a-z]+:\/\/[^\s"'<>]+/gi, '[endereço]')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '[ip]')
    .replace(/(?<![\w:])(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{0,4}(?![\w:])/gi, '[ip]')
    .replace(/\b[a-f0-9]{32,}\b/gi, '…').trim().slice(0, max);
}
// As informações do PC e da página: até seis níveis, só números, textos limpos e listas curtas.
function cleanInfo(value, depth = 0) {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return cleanText(value, 300);
  if (depth >= 6 || typeof value !== 'object') return null;
  if (Array.isArray(value)) return value.slice(0, 32).map((v) => cleanInfo(v, depth + 1));
  return Object.fromEntries(Object.entries(value).slice(0, 48).map(([k, v]) => [cleanText(k, 40), cleanInfo(v, depth + 1)]));
}

// ---------- o servidor, medido de segundo em segundo ----------
const readFile = (file) => fs.promises.readFile(file, 'utf8').catch(() => '');
// Os contadores do contêiner: rede, UDP e a fila dos soquetes (o que o sistema jogou fora por falta de espaço).
async function readNetwork(read = readFile) {
  const [dev, snmp, udp] = await Promise.all([read('/proc/net/dev'), read('/proc/net/snmp'), read('/proc/net/udp')]);
  let rx = 0, tx = 0;
  for (const line of dev.split('\n')) {
    const [name, rest] = line.trim().split(/:\s*/);
    if (!rest || name === 'lo') continue;
    const v = rest.split(/\s+/).map(Number);
    rx += v[0] || 0; tx += v[8] || 0;
  }
  const rows = snmp.split('\n').filter((l) => l.startsWith('Udp:')).map((l) => l.split(/\s+/).slice(1));
  const counters = rows.length === 2 ? Object.fromEntries(rows[0].map((k, i) => [k, Number(rows[1][i])])) : {};
  let drops = 0, waiting = 0;
  for (const line of udp.split('\n').slice(1)) {
    const v = line.trim().split(/\s+/);
    if (v.length < 13) continue;
    drops += Number(v[12]) || 0;
    waiting = Math.max(waiting, parseInt(v[4].split(':')[1], 16) || 0);
  }
  return { rx, tx, udpin: counters.InDatagrams, udpout: counters.OutDatagrams, udperr: counters.InErrors, rcvbuf: counters.RcvbufErrors, sndbuf: counters.SndbufErrors, drops, waiting };
}
const diff = (now, before) => (Number.isFinite(now) && Number.isFinite(before) && now >= before ? now - before : null);

function createSampler({ mtx, read = readNetwork, now = Date.now }) {
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  let sessions = new Map(), errors = new Map(), net = null, cpu = null, proc = null, at = null;
  // De uma leitura a outra: o que cada caminho recebeu e mandou, e o sistema.
  return {
    async sample() {
      const started = now();
      const [list, paths, network] = await Promise.all([
        mtx ? mtx('/v3/webrtcsessions/list?itemsPerPage=1000').catch(() => null) : null,
        mtx ? mtx('/v3/paths/list?itemsPerPage=1000').catch(() => null) : null, read().catch(() => null)]);
      const time = now(), seconds = at === null ? null : (started - at) / 1000;
      at = started;
      const fresh = new Map(), freshErrors = new Map(), streams = new Map();
      const get = (name) => { let s = streams.get(name); if (!s) streams.set(name, s = { in: null, out: { readers: 0, kb: 0, pk: 0, lost: 0, worst: 0, drop: 0 } }); return s; };
      for (const p of paths?.items || []) if (p && typeof p.name === 'string') freshErrors.set(p.name, p.inboundFramesInError);
      for (const x of list?.items || []) {
        if (!x || typeof x.path !== 'string') continue;
        fresh.set(x.id, x);
        const before = sessions.get(x.id), s = get(x.path);
        if (x.state === 'publish') {
          s.in = before ? { kb: round(diff(x.inboundBytes, before.inboundBytes) / 1024), pk: diff(x.inboundRTPPackets, before.inboundRTPPackets), lost: diff(x.inboundRTPPacketsLost, before.inboundRTPPacketsLost),
            jit: round(x.inboundRTPPacketsJitter, 2), err: diff(freshErrors.get(x.path), errors.get(x.path)), rtcp: diff(x.outboundRTCPPackets, before.outboundRTCPPackets) } : {};
          s.session = x.id;
        } else if (x.state === 'read') {
          s.out.readers += 1;
          if (!before) continue;
          const lost = diff(x.outboundRTPPacketsReportedLost, before.outboundRTPPacketsReportedLost) || 0;
          s.out.kb += (diff(x.outboundBytes, before.outboundBytes) || 0) / 1024; s.out.pk += diff(x.outboundRTPPackets, before.outboundRTPPackets) || 0;
          s.out.lost += lost; s.out.worst = Math.max(s.out.worst, lost); s.out.drop += diff(x.outboundRTPPacketsDiscarded, before.outboundRTPPacketsDiscarded) || 0;
        }
      }
      sessions = fresh; errors = freshErrors;
      const cpus = os.cpus().reduce((v, c) => { const all = Object.values(c.times).reduce((a, b) => a + b, 0); return { idle: v.idle + c.times.idle, all: v.all + all }; }, { idle: 0, all: 0 });
      const mine = process.cpuUsage(), wall = performance.now();
      const rate = (key) => (net && network ? diff(network[key], net[key]) : null);
      const sys = {
        cpu: cpu && cpus.all > cpu.all ? round(100 * (1 - (cpus.idle - cpu.idle) / (cpus.all - cpu.all))) : null,
        proc: proc ? round((mine.user + mine.system - proc.cpu.user - proc.cpu.system) / 10 / (wall - proc.wall)) : null,
        loop: round(loop.max / 1e6), rx: seconds ? round(rate('rx') / 1024) : null, tx: seconds ? round(rate('tx') / 1024) : null,
        udpin: rate('udpin'), udpout: rate('udpout'), udperr: rate('udperr'), rcvbuf: rate('rcvbuf'), sndbuf: rate('sndbuf'),
        // Os soquetes somem e voltam: a soma que diminui não é perda.
        drops: rate('drops') ?? 0, waiting: network ? round(network.waiting / 1024) : null, load: round(os.loadavg()[0], 2),
      };
      loop.reset(); net = network; cpu = cpus; proc = { cpu: mine, wall };
      return { at: time, streams, sys };
    },
    close() { loop.disable(); },
  };
}

function createMonitor({ directory, io, users, allow, version = 'dev', mtx = null, streams = () => [], summary = async () => ({}), logEvent = () => {}, now = Date.now, every = 1000,
  sampler = () => createSampler({ mtx }), waitAnswer = WAIT_ANSWER }) {
  const dir = path.join(directory, 'monitor');
  const indexFile = path.join(dir, 'index.json');
  let records = [];
  const runs = new Map(); // id -> monitoramento ou teste pedido
  let last = null; // o que aconteceu com o último pedido (recusou, não respondeu...)
  let timer = null, meter = null, sampling = false, closed = false;

  try {
    fs.mkdirSync(dir, { recursive: true });
    const saved = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
    if (Array.isArray(saved.records)) records = saved.records.filter((r) => r && /^[a-f0-9]{16}$/.test(r.id) && typeof r.file === 'string' && fs.existsSync(path.join(dir, path.basename(r.file))));
  } catch { /* ainda não há registros */ }
  const store = createSnapshotStore({ file: indexFile, snapshot: () => ({ records }), delay: 200, onError: () => logEvent('AVISO: não foi possível salvar a lista de monitoramentos.') });

  const socketOf = (id) => io.sockets.sockets.get(id);
  const samePerson = (run, user) => (run.account || user.account ? run.account === (user.account || null) : run.clientId ? run.clientId === user.clientId : run.name === user.name);

  // ---------- guardar ----------
  function line(run, value) {
    if (!run.out) return;
    const text = `${JSON.stringify(value)}\n`;
    run.size += text.length;
    run.out.write(text);
    if (run.size > MAX_RUN && run.status !== 'saving') void finish(run, 'size');
  }
  function flush(run) {
    if (!run.rows.size && !run.events.length) return;
    line(run, { who: 'server', series: Object.fromEntries([...run.rows].map(([name, s]) => [name, s])), events: run.events });
    run.rows = new Map(); run.events = [];
  }
  function serverRow(run, name, fields, at, values) {
    let s = run.rows.get(name);
    if (!s) run.rows.set(name, s = { f: fields, r: [] });
    s.r.push([at, ...fields.map((k) => { const v = values[k]; return Number.isFinite(v) ? round(v, 2) : null; })]);
  }
  const event = (run, type, text = '', at = now()) => { if (run.kind === 'monitor') run.events.push([at, type, text]); };

  function keep(record) {
    records.push(record);
    let total = records.reduce((a, r) => a + (r.size || 0), 0);
    while (records.length > MAX_RECORDS || (total > MAX_TOTAL && records.length > 1)) {
      const old = records.shift();
      total -= old.size || 0;
      fs.promises.unlink(path.join(dir, old.file)).catch(() => {});
    }
    store.changed();
    void store.flush();
  }

  // As linhas gravadas viram o arquivo final: uma tabela por série, na ordem do tempo, e o resumo.
  async function build(run, reason) {
    const series = {}, events = [], info = {}, people = {};
    const text = await fs.promises.readFile(run.raw, 'utf8');
    for (const raw of text.split('\n')) {
      if (!raw) continue;
      let v;
      try { v = JSON.parse(raw); } catch { continue; } // a última linha, cortada numa queda
      if (v.start) { Object.assign(info, { server: v.server }); continue; }
      if (v.name) people[v.who] = v.name;
      const prefix = v.who === 'server' ? '' : `${v.who}.`;
      for (const [name, s] of Object.entries(v.series || {})) {
        // Os mesmos campos: a mesma tabela. Mudaram no meio (a pessoa atualizou): outra.
        let key = prefix + name;
        for (let i = 2; series[key] && series[key].f.join() !== s.f.join(); i += 1) key = `${prefix}${name}-${i}`;
        (series[key] ||= { f: s.f, r: [] }).r.push(...s.r);
      }
      for (const e of v.events || []) events.push([e[0], v.who, e[1], e[2]]);
      if (v.info) info[v.who] = { ...info[v.who], ...v.info };
    }
    const relative = (t) => Math.round(t - run.startedAt);
    for (const s of Object.values(series)) { for (const r of s.r) r[0] = relative(r[0]); s.r.sort((a, b) => a[0] - b[0]); }
    for (const e of events) e[0] = relative(e[0]);
    events.sort((a, b) => a[0] - b[0]);
    const record = { schema: 'wss-monitor/1', version, name: run.name, startedAt: new Date(run.startedAt).toISOString(), durationMs: run.endedAt - run.startedAt, ended: reason, people, summary: null, info, events, series };
    record.summary = summarize(record);
    return record;
  }

  function release(run) {
    clearTimeout(run.timer);
    runs.delete(run.id);
    for (const id of [run.socket, ...run.members.keys()]) if (id) socketOf(id)?.emit('monitor:stop', { key: run.key, reason: run.reason || 'done' });
    if (![...runs.values()].some((r) => r.kind === 'monitor')) { clearInterval(timer); timer = null; meter?.close(); meter = null; }
  }

  // reason: 'admin' (parou no painel), 'time', 'person' (a pessoa parou), 'size', 'restart'.
  function finish(run, reason) {
    if (run.finishing) return run.finishing;
    run.reason = reason;
    run.finishing = (async () => {
      if (run.kind !== 'monitor' || !run.startedAt) { last = { at: now(), name: run.name, kind: run.kind, status: reason }; release(run); return null; }
      run.endedAt = now();
      flush(run);
      run.status = 'saving';
      for (const id of [run.socket, ...run.members.keys()]) if (id) socketOf(id)?.emit('monitor:stop', { key: run.key, reason });
      await new Promise((resolve) => run.out.end(resolve));
      run.out = null;
      const record = await save(run, reason);
      last = { at: now(), name: run.name, kind: run.kind, status: !record ? 'failed' : reason === 'person' ? 'person' : 'saved' };
      release(run);
      return record;
    })();
    return run.finishing;
  }
  async function save(run, reason) {
    try {
      const doc = await build(run, reason);
      const text = JSON.stringify(doc).replace(/,"(events|series|info|summary)":/g, ',\n"$1":');
      const file = `${run.id}.json`;
      await fs.promises.writeFile(path.join(dir, `${file}.tmp`), text);
      await fs.promises.rename(path.join(dir, `${file}.tmp`), path.join(dir, file));
      await fs.promises.unlink(run.raw).catch(() => {});
      const s = doc.summary;
      const record = { id: run.id, kind: 'monitor', name: run.name, by: run.by, at: run.startedAt, durationMs: doc.durationMs, ended: reason, size: Buffer.byteLength(text), file,
        summary: { stream: s.stream, lost: s.lost, back: s.back, lossPct: s.lossPct, bursts: s.bursts.length, causes: s.causes, longestMs: Math.max(0, ...s.bursts.map((b) => b.ms)) } };
      keep(record);
      logEvent(`Monitoramento de ${run.name} salvo: ${Math.round(doc.durationMs / 60000)} min, ${s.bursts.length} rajada(s) de perda.`);
      return record;
    } catch (error) {
      logEvent(`AVISO: não foi possível salvar o monitoramento de ${run.name} (${error.message}).`);
      return null;
    }
  }

  // Ficou pela metade (o servidor caiu ou reiniciou): monta com o que foi gravado.
  async function recover() {
    const files = await fs.promises.readdir(dir).catch(() => []);
    for (const name of files.filter((f) => /^[a-f0-9]{16}\.ndjson$/.test(f))) {
      const raw = path.join(dir, name);
      const text = await fs.promises.readFile(raw, 'utf8').catch(() => '');
      let head = null;
      try { head = JSON.parse(text.slice(0, text.indexOf('\n'))); } catch { /* vazio */ }
      const at = (await fs.promises.stat(raw).catch(() => null))?.mtimeMs;
      if (!head?.start || !at) { await fs.promises.unlink(raw).catch(() => {}); continue; }
      await save({ id: name.slice(0, 16), kind: 'monitor', name: head.name, by: head.by, startedAt: head.start, endedAt: at, raw }, 'restart');
    }
  }
  const recovered = recover();

  // ---------- medir ----------
  async function tick() {
    if (sampling || !meter) return;
    sampling = true;
    try {
      const s = await meter.sample();
      for (const run of runs.values()) if (run.kind === 'monitor' && run.status !== 'saving' && run.startedAt) record(run, s);
    } catch { /* o MediaMTX está subindo */ } finally { sampling = false; }
  }
  function record(run, s) {
    if (s.at >= run.until) { void finish(run, 'time'); return; }
    for (const stream of streams()) if (run.socket && stream.ownerId === run.socket && !run.paths.has(stream.stream)) run.paths.set(stream.stream, { n: run.paths.size + 1, on: false, source: stream.source || 'obs' });
    let lost = 0, kb = 0, packets = 0;
    for (const [name, p] of run.paths) {
      const here = s.streams.get(name);
      const on = Boolean(here?.in);
      if (on !== p.on || (on && here.session !== p.session)) { p.on = on; p.session = here?.session; event(run, on ? 'stream-on' : 'stream-off', `in${p.n} · ${p.source}`, s.at); }
      if (!on) continue;
      if (here.in.pk != null) { serverRow(run, `server.in${p.n}`, SERVER_IN, s.at, here.in); lost += here.in.lost || 0; kb += here.in.kb || 0; packets += here.in.pk || 0; }
      serverRow(run, `server.out${p.n}`, SERVER_OUT, s.at, here.out);
    }
    const others = { streams: 0, pk: 0, lost: 0, err: 0 };
    for (const [name, x] of s.streams) if (x.in && !run.paths.has(name)) { others.streams += 1; others.pk += x.in.pk || 0; others.lost += x.in.lost || 0; others.err += x.in.err || 0; }
    if (others.streams) serverRow(run, 'server.others', SERVER_OTHERS, s.at, others);
    serverRow(run, 'server.sys', SERVER_SYS, s.at, s.sys);
    const live = run.live;
    live.points.push([s.at, lost, Math.round(kb * 8.192), 0]);
    if (live.points.length > LIVE) live.points.shift();
    live.lost += lost; live.packets += packets;
    if (lost) burstAt(live, s.at);
    run.n += 1;
    if (run.n % 5 === 0) { flush(run); invite(run); }
  }
  // Quem assiste, na mesma sala e com os dados de diagnóstico ligados, manda os números do vídeo.
  function invite(run) {
    const room = users.get(run.socket)?.room ?? run.room;
    const wanted = [run.socket, ...run.paths.keys()].filter(Boolean).map((p) => (p === run.socket ? p : `obs:${p}`));
    for (const user of users.values()) {
      if (user.bot || user.id === run.socket || user.room !== room || run.members.has(user.id)) continue;
      const socket = socketOf(user.id);
      if (!socket?.data.diagnosticsEnabled) continue;
      let label = run.labels.get(user.clientId || user.id);
      if (!label) run.labels.set(user.clientId || user.id, label = `viewer${run.labels.size + 1}`);
      run.members.set(user.id, { label, name: user.name });
    }
    const list = wanted.join();
    for (const [id, m] of run.members) {
      if (!users.has(id)) { run.members.delete(id); continue; }
      if (m.sent !== list) { m.sent = list; socketOf(id)?.emit('monitor:watch', { key: run.key, streams: wanted }); }
    }
  }

  // ---------- o painel ----------
  function ask(run, again = false) {
    const socket = socketOf(run.socket);
    socket?.emit('monitor:ask', { key: run.key, kind: run.kind, seconds: run.kind === 'monitor' ? run.minutes * 60 : 0, by: run.by || null, ...(again ? { again: true } : {}) });
  }
  function create(kind, id, by, extra = {}) {
    const user = users.get(id);
    if (!user || user.bot || user.kind) return { error: __('Essa pessoa já saiu.') };
    if (runs.size >= MAX_RUNS) return { error: __('Já há {n} monitoramentos em andamento.', { n: runs.size }) };
    if ([...runs.values()].some((r) => samePerson(r, user) && (r.kind === kind || r.status === 'waiting'))) return { error: __('Já há um pedido em andamento para essa pessoa.') };
    const run = { id: crypto.randomBytes(8).toString('hex'), key: crypto.randomUUID(), kind, status: 'waiting', name: user.name, account: user.account || null, clientId: user.clientId || null, room: user.room,
      socket: user.id, by: by || null, askedAt: now(), members: new Map(), labels: new Map(), paths: new Map(), pages: new Map(), rows: new Map(), events: [], n: 0, size: 0, app: null, ...extra };
    runs.set(run.id, run);
    run.timer = setTimeout(() => { if (run.status === 'waiting') void finish(run, 'silent'); }, waitAnswer);
    run.timer.unref?.();
    ask(run);
    return { ok: true, id: run.id };
  }
  function begin(run) {
    clearTimeout(run.timer);
    run.status = 'running';
    if (run.kind !== 'monitor') {
      run.parts = []; run.startedAt = now();
      run.timer = setTimeout(() => void finish(run, 'silent'), JOB_LIMIT[run.kind]);
      run.timer.unref?.();
      return;
    }
    run.startedAt = now();
    run.until = run.startedAt + (run.minutes || OPEN_LIMIT) * 60000;
    run.raw = path.join(dir, `${run.id}.ndjson`);
    run.out = fs.createWriteStream(run.raw, { flags: 'a' });
    run.out.on('error', (error) => { logEvent(`AVISO: o monitoramento parou de gravar (${error.message}).`); });
    run.live = { points: [], lost: 0, again: 0, packets: 0, bursts: 0, hits: new Set(), person: {} };
    line(run, { start: run.startedAt, name: run.name, by: run.by, server: null });
    void Promise.resolve().then(summary).then((s) => { if (run.out) line(run, { start: run.startedAt, server: s }); }, () => {});
    logEvent(`Monitoramento de ${run.name} ligado${run.by ? ` por ${run.by}` : ''}.`);
    if (!timer) { meter = sampler(); timer = setInterval(tick, every); timer.unref?.(); }
    invite(run);
  }

  function result(run, record) {
    const day = new Date(run.startedAt).toISOString();
    const ext = run.kind === 'connection' ? 'txt' : 'json';
    const file = `${run.id}.${ext}`;
    fs.promises.writeFile(path.join(dir, file), record).then(() => {
      keep({ id: run.id, kind: run.kind, name: run.name, by: run.by, at: run.startedAt, durationMs: now() - run.startedAt, size: Buffer.byteLength(record), file, day });
      logEvent(`${run.kind === 'connection' ? 'Teste de conexão' : run.kind === 'log' ? 'Log do app' : 'Diagnóstico da transmissão'} de ${run.name} salvo na administração.`);
      return finish(run, 'saved');
    }).catch(() => finish(run, 'failed'));
  }

  // Uma rajada no painel: segundos com perda separados por menos de 3 s. Os do servidor e os do app
  // chegam fora de ordem, então cada um só mexe na conta dos vizinhos.
  function burstAt(live, at) {
    const s = Math.round(at / 1000), hits = live.hits;
    if (hits.has(s)) return;
    const starts = () => [s, s + 1, s + 2].filter((k) => hits.has(k) && !hits.has(k - 1) && !hits.has(k - 2)).length;
    const before = starts();
    hits.add(s);
    live.bursts += starts() - before;
  }
  // O que o app reenviou a pedido do servidor: foi perdido no caminho.
  function takeAgain(live, s) {
    const i = s ? s.f.indexOf('resent') + 1 : 0;
    if (!i) return;
    for (const row of s.r) {
      if (!(row[i] > 0)) continue;
      live.again += row[i];
      burstAt(live, row[0]);
      const point = live.points.findLast((p) => p[0] <= row[0]) || live.points[0];
      if (point && row[0] - point[0] < 3000) point[3] += row[i];
    }
  }

  // ---------- o que chega da sala ----------
  function takeBatch(run, who, name, raw) {
    const offset = Number.isFinite(raw.offset) && Math.abs(raw.offset) < 1e13 ? raw.offset : 0;
    // Um lote mandado de novo (a resposta se perdeu na queda) não entra duas vezes.
    if (typeof raw.page === 'string' && Number.isSafeInteger(raw.seq)) {
      const key = `${who}:${raw.page.slice(0, 40)}`;
      if (raw.seq <= (run.pages.get(key) ?? -1)) return;
      run.pages.set(key, raw.seq);
      if (run.pages.size > 500) run.pages.delete(run.pages.keys().next().value);
    }
    const series = {}, events = [];
    for (const [key, s] of Object.entries(raw.series && typeof raw.series === 'object' ? raw.series : {}).slice(0, 40)) {
      if (!SERIES.test(key) || !Array.isArray(s?.f) || s.f.length > 40 || !s.f.every((f) => typeof f === 'string' && FIELD.test(f)) || !Array.isArray(s.r)) continue;
      const rows = [];
      for (const r of s.r.slice(0, 1200)) {
        if (!Array.isArray(r) || !Number.isFinite(r[0])) continue;
        const at = Math.round(r[0] + offset);
        if (at < run.startedAt - 5000 || at > now() + 60000) continue;
        rows.push([at, ...s.f.map((_, i) => (Number.isFinite(r[i + 1]) ? round(r[i + 1], 3) : null))]);
      }
      if (rows.length) series[key] = { f: s.f, r: rows };
    }
    for (const e of (Array.isArray(raw.events) ? raw.events : []).slice(0, 400)) {
      if (Array.isArray(e) && Number.isFinite(e[0]) && typeof e[1] === 'string' && /^[a-z-]{1,24}$/.test(e[1])) events.push([Math.round(e[0] + offset), e[1], cleanText(e[2])]);
    }
    let info = raw.info && typeof raw.info === 'object' ? cleanInfo(raw.info) : null;
    if (info && JSON.stringify(info).length > 60000) info = null;
    if (!Object.keys(series).length && !events.length && !info) return;
    line(run, { who, name, series, events, ...(info ? { info } : {}) });
    if (who === 'target') {
      const tail = (key, field) => { const s = series[key], i = s ? s.f.indexOf(field) + 1 : 0; return i ? s.r.at(-1)[i] : undefined; };
      for (const [k, v] of [['gateway', tail('ping.gateway', 'ms')], ['server', tail('ping.server', 'ms') ?? tail('page', 'rtt')], ['cpu', tail('pc', 'cpu')], ['up', tail('nic', 'up')]]) if (v !== undefined) run.live.person[k] = v;
      for (const key of ['relay.stream', 'relay.camera']) takeAgain(run.live, series[key]);
    }
  }

  function attach(socket) {
    const find = (key) => (typeof key === 'string' ? [...runs.values()].find((r) => r.key === key) : null);
    socket.on('monitor:ping', (_raw, ack) => { if (typeof ack === 'function' && users.has(socket.id) && allow(socket, 'monitor-ping', 150, 60000)) ack({ now: now() }); });
    socket.on('monitor:answer', (msg) => {
      const run = find(msg?.key);
      if (!run || run.socket !== socket.id || run.finishing) return;
      if (msg.yes !== true) { void finish(run, run.status === 'waiting' ? 'refused' : 'person'); return; }
      run.app = typeof msg.app === 'string' && /^[\d.]{1,16}$/.test(msg.app) ? msg.app : null;
      run.deep = msg.deep === true; // o app manda os números do PC e da rede (a partir da 5.7.0)
      if (run.status === 'waiting') begin(run);
      else event(run, 'back', '');
    });
    socket.on('monitor:data', (raw, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const run = find(raw?.key);
      // Acabou: a sala para de mandar.
      if (!run || run.kind !== 'monitor' || run.status !== 'running') return reply({ stop: true });
      const target = run.socket === socket.id, member = run.members.get(socket.id);
      if (!target && !member) return reply({ stop: true });
      if (!allow(socket, 'monitor-data', 60, 60000)) return reply({ wait: true });
      takeBatch(run, target ? 'target' : member.label, target ? run.name : member.name, raw);
      reply({ ok: true });
    });
    socket.on('monitor:result', (msg, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      const run = find(msg?.key);
      if (!run || run.socket !== socket.id || run.kind === 'monitor' || run.status !== 'running') return reply({ stop: true });
      if (msg.error) { void finish(run, msg.error === 'nothing' ? 'nothing' : 'failed'); return reply({ ok: true }); }
      if (typeof msg.text !== 'string' || msg.part !== run.parts.length || run.size + msg.text.length > MAX_RESULT) { void finish(run, 'failed'); return reply({ stop: true }); }
      run.parts.push(msg.text); run.size += msg.text.length;
      reply({ ok: true });
      if (msg.last === true) { run.status = 'saving'; result(run, run.parts.join('')); }
    });
  }
  // A pessoa caiu e voltou (outro socket): o monitoramento segue, sem perguntar de novo.
  function joined(socket) {
    const user = users.get(socket.id);
    if (!user) return;
    for (const run of runs.values()) {
      if (run.socket || run.finishing || !samePerson(run, user)) continue;
      run.socket = socket.id; run.room = user.room;
      ask(run, run.status !== 'waiting');
    }
  }
  function left(id) {
    for (const run of runs.values()) {
      run.members.delete(id);
      if (run.socket !== id) continue;
      run.socket = null;
      if (run.kind === 'monitor') event(run, 'left', '');
      else if (run.status === 'running') void finish(run, 'left');
    }
  }

  const listed = (r) => ({ id: r.id, kind: r.kind, name: r.name, by: r.by, at: r.at, durationMs: r.durationMs, ended: r.ended || null, size: r.size, summary: r.summary || null });
  function state() {
    return { minutes: MINUTES, last, records: records.slice().reverse().map(listed),
      runs: [...runs.values()].map((r) => ({ id: r.id, kind: r.kind, name: r.name, status: r.status === 'running' && !r.socket ? 'away' : r.status, askedAt: r.askedAt, startedAt: r.startedAt || null,
        until: r.kind === 'monitor' && r.minutes ? r.until || null : null, app: r.app, deep: Boolean(r.deep), viewers: r.members.size,
        ...(r.live ? { live: { points: r.live.points.map((p) => [p[0] - r.startedAt, p[1], p[2], Math.max(0, p[3] - p[1])]), lost: r.live.lost, back: Math.max(0, r.live.again - r.live.lost), packets: r.live.packets, bursts: r.live.bursts, person: r.live.person } } : {}) })), now: now() };
  }
  return {
    attach, joined, left, state, ready: () => recovered,
    start: (by, { id, minutes } = {}) => (MINUTES.includes(minutes) ? create('monitor', id, by, { minutes }) : { error: __('Escolha a duração.') }),
    request: (by, { id, kind } = {}) => (Object.hasOwn(JOB_LIMIT, kind) ? create(kind, id, by) : { error: __('Escolha o teste.') }),
    async stop(id) {
      const run = runs.get(id);
      if (!run) return { error: __('Esse monitoramento já terminou.') };
      const record = await finish(run, 'admin');
      return { ok: true, id: record?.id || null };
    },
    mark(id) {
      const run = runs.get(id);
      if (!run?.startedAt || run.kind !== 'monitor' || run.finishing) return { error: __('Esse monitoramento já terminou.') };
      event(run, 'mark', '');
      return { ok: true };
    },
    file(id) {
      const r = records.find((x) => x.id === id);
      if (!r) return null;
      const stamp = new Date(r.at).toISOString().slice(0, 16).replace(/[T:]/g, '-');
      const what = { monitor: 'monitoramento', connection: 'conexao', stream: 'transmissao', log: 'log' }[r.kind];
      return { path: path.join(dir, path.basename(r.file)), name: `wss-${what}-${fileName(r.name)}-${stamp}${path.extname(r.file)}`, type: r.file.endsWith('.txt') ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8' };
    },
    async remove(id) {
      const at = records.findIndex((x) => x.id === id);
      if (at < 0) return { error: __('Esse registro já foi apagado.') };
      const [r] = records.splice(at, 1);
      await fs.promises.unlink(path.join(dir, path.basename(r.file))).catch(() => {});
      store.changed();
      await store.flush();
      return { ok: true };
    },
    async close() {
      if (closed) return true;
      closed = true;
      await Promise.all([...runs.values()].map((run) => finish(run, 'restart')));
      return store.close();
    },
  };
}

module.exports = { createMonitor, createSampler, readNetwork, cleanText, cleanInfo, MINUTES };

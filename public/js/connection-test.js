// Teste de conexão (Configurações › Conexão): mede o que dá para medir daqui e monta um
// relatório. Cada etapa tem um resultado (ok, atenção, falha ou pulada), uma frase, o que
// fazer quando há problema, as medidas para mostrar e os dados brutos para análise.
//   WssConnectionTest.create(deps) -> { run(), state() }
//   deps: { socket, version, origin, getIceServers(), authHeaders(), desktop, connections(),
//           controls(), sessionReport(), relayStream(), testWhep(stream, servers) }
//   state() -> { running, startedAt, finishedAt, steps: [{ id, title, status }], report }
(() => {
  const STEPS = [
    ['device', __('Este aparelho')],
    ['server', __('Servidor')],
    ['speed', __('Velocidade')],
    ['turn', 'TURN'],
    ['relay', __('Caminho pelo TURN')],
    ['network', __('Rede e NAT')],
    ['media', __('Vídeo')],
    ['session', __('Conexões agora')],
  ];
  const RANK = { ok: 0, skip: 0, warn: 1, fail: 2 };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const round = (n, d = 0) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
  const ms = (n) => (Number.isFinite(n) ? `${Math.round(n)} ms` : '—');
  const dec = (n, digits = 1) => WssI18n.number(n, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const mbps = (n) => (Number.isFinite(n) ? __('{value} Mbps', { value: n >= 100 ? WssI18n.number(Math.round(n)) : dec(n) }) : '—');
  const pct = (n) => (Number.isFinite(n) ? `${dec(n, n < 10 ? 1 : 0)}%` : '—');
  function stats(values) {
    const v = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return null;
    const at = (p) => v[Math.min(v.length - 1, Math.max(0, Math.ceil(v.length * p) - 1))];
    const mean = v.reduce((s, x) => s + x, 0) / v.length;
    // A variação: a diferença média entre uma medida e a seguinte, na ordem em que vieram.
    const inOrder = values.filter(Number.isFinite);
    const jitter = inOrder.length > 1 ? inOrder.slice(1).reduce((s, x, i) => s + Math.abs(x - inOrder[i]), 0) / (inOrder.length - 1) : 0;
    return { n: v.length, min: round(v[0], 1), p50: round(at(0.5), 1), p95: round(at(0.95), 1), max: round(v[v.length - 1], 1), mean: round(mean, 1), jitter: round(jitter, 1) };
  }
  const worst = (list) => list.reduce((w, s) => (RANK[s] > RANK[w] ? s : w), 'ok');

  function create(deps) {
    const { socket } = deps;
    let current = { running: false, startedAt: null, finishedAt: null, steps: STEPS.map(([id, title]) => ({ id, title, status: 'pending' })), report: null };
    const setStep = (id, patch) => { const s = current.steps.find((x) => x.id === id); if (s) Object.assign(s, patch); };

    // ---------- medidas ----------
    function socketPing(timeout = 3000) {
      return new Promise((resolve) => {
        const began = performance.now();
        if (!socket.connected) { resolve(null); return; }
        socket.timeout(timeout).emit('diag:ping', {}, (err, r) => {
          const rtt = performance.now() - began;
          resolve(err || !r || !Number.isFinite(r.now) ? null : { rtt, offset: r.now - (Date.now() - rtt / 2) });
        });
      });
    }
    async function httpPing() {
      const began = performance.now();
      try {
        const res = await fetch('/diag/ping', { cache: 'no-store' });
        return res.status === 204 ? performance.now() - began : null;
      } catch { return null; }
    }
    // Pings pelo socket a cada 200 ms enquanto a rede está ocupada: a latência sob carga.
    function loadedPings() {
      const values = [];
      let on = true;
      (async () => { while (on) { const p = await socketPing(2500); if (p) values.push(p.rtt); await sleep(200); } })();
      return () => { on = false; return values; };
    }
    // Download e upload pedem uma autorização ao servidor (só quem está na sala).
    function permit() {
      return new Promise((resolve) => {
        if (!socket.connected) { resolve(null); return; }
        socket.timeout(3000).emit('diag:permit', {}, (err, r) => resolve(!err && r && typeof r.token === 'string' ? r.token : null));
      });
    }
    const authorized = async () => { const token = await permit(); return token ? { Authorization: `Bearer ${token}` } : {}; };
    async function download(seconds = 5) {
      const ctrl = new AbortController();
      const guard = setTimeout(() => ctrl.abort(), (seconds + 8) * 1000);
      let bytes = 0;
      let first = null;
      let last = null;
      try {
        const res = await fetch(`/diag/down?bytes=${48 * 1024 * 1024}`, { cache: 'no-store', signal: ctrl.signal, headers: await authorized() });
        if (!res.ok) return { error: res.status === 429 ? __('O servidor limitou o teste. Tente daqui a pouco.') : res.status === 401 ? __('Entre na sala para testar a conexão.') : __('O servidor respondeu {status}.', { status: res.status }) };
        const reader = res.body.getReader();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const now = performance.now();
          if (first === null) first = now;
          last = now;
          bytes += value.byteLength;
          if (now - first > seconds * 1000) { ctrl.abort(); break; }
        }
      } catch (err) { if (!bytes) return { error: __('O download parou.') }; }
      finally { clearTimeout(guard); }
      const time = (last ?? 0) - (first ?? 0);
      return { bytes, ms: round(time), mbps: time > 0 ? round((bytes * 8) / time / 1000, 1) : null };
    }
    let noise = null;
    function payload(bytes) {
      if (!noise) { noise = new Uint8Array(1024 * 1024); for (let i = 0; i < noise.length; i += 65536) crypto.getRandomValues(noise.subarray(i, i + 65536)); }
      const parts = [];
      for (let left = bytes; left > 0; left -= noise.length) parts.push(left >= noise.length ? noise : noise.subarray(0, left));
      return new Blob(parts, { type: 'application/octet-stream' });
    }
    async function uploadOnce(bytes) {
      const began = performance.now();
      try {
        const res = await fetch('/diag/up', { method: 'POST', body: payload(bytes), cache: 'no-store', headers: { 'Content-Type': 'application/octet-stream', ...(await authorized()) } });
        if (!res.ok) return { error: res.status === 429 ? __('O servidor limitou o teste. Tente daqui a pouco.') : res.status === 401 ? __('Entre na sala para testar a conexão.') : __('O servidor respondeu {status}.', { status: res.status }) };
        const r = await res.json();
        const client = performance.now() - began;
        // O tempo do servidor (do primeiro ao último byte) é o mais justo; se veio zerado
        // (tudo num pedaço só), vale o daqui.
        const time = r.ms > 50 ? r.ms : client;
        return { bytes: r.bytes, ms: round(time), mbps: round((r.bytes * 8) / time / 1000, 1) };
      } catch { return { error: __('O envio parou.') }; }
    }
    async function upload(seconds = 5) {
      const probe = await uploadOnce(1024 * 1024);
      if (probe.error) return probe;
      const size = Math.max(2, Math.min(40, Math.round(((probe.mbps || 8) * seconds) / 8))) * 1024 * 1024;
      if (probe.ms > 3000) return probe;
      return uploadOnce(size);
    }

    function turnUrls(servers) {
      const list = [];
      for (const server of servers) for (const url of [].concat(server.urls)) if (/^turns?:/.test(url)) list.push({ url, server, transport: /^turns:/.test(url) ? 'TLS' : /transport=tcp/.test(url) ? 'TCP' : 'UDP' });
      return list;
    }
    async function allocate(server, url, timeoutMs = 6000) {
      const began = performance.now();
      const pc = new RTCPeerConnection({ iceServers: [{ urls: url, username: server.username, credential: server.credential }], iceTransportPolicy: 'relay' });
      try {
        pc.createDataChannel('diag');
        const found = new Promise((resolve) => {
          setTimeout(() => resolve(null), timeoutMs);
          pc.onicecandidate = (e) => { if (!e.candidate) resolve(null); else if (/ typ relay/.test(e.candidate.candidate)) resolve(e.candidate.candidate); };
        });
        await pc.setLocalDescription(await pc.createOffer());
        const cand = await found;
        return { ok: Boolean(cand), ms: round(performance.now() - began) };
      } finally { pc.close(); }
    }
    // Duas conexões neste navegador, só pelo TURN deste endereço: o caminho de quem assiste
    // pelo servidor. Mede o tempo para conectar, o atraso (ida e volta pelo servidor) e quanto
    // passa por segundo (sobe e desce pelo servidor: mostra o limite de banda do TURN).
    async function relayLoop(server, url, timeoutMs = 10000) {
      const cfg = { iceServers: [{ urls: url, username: server.username, credential: server.credential }], iceTransportPolicy: 'relay' };
      const a = new RTCPeerConnection(cfg);
      const b = new RTCPeerConnection(cfg);
      const began = performance.now();
      try {
        const toA = []; const toB = [];
        const deliver = (pc, queue, c) => { if (pc.remoteDescription) pc.addIceCandidate(c).catch(() => {}); else queue.push(c); };
        a.onicecandidate = (e) => { if (e.candidate) deliver(b, toB, e.candidate); };
        b.onicecandidate = (e) => { if (e.candidate) deliver(a, toA, e.candidate); };
        const ch = a.createDataChannel('diag', { ordered: true });
        const remote = new Promise((resolve) => { b.ondatachannel = (e) => resolve(e.channel); });
        const opened = new Promise((resolve) => { setTimeout(() => resolve(false), timeoutMs); ch.onopen = () => resolve(true); });
        await a.setLocalDescription(await a.createOffer());
        await b.setRemoteDescription(a.localDescription);
        for (const c of toB.splice(0)) await b.addIceCandidate(c).catch(() => {});
        await b.setLocalDescription(await b.createAnswer());
        await a.setRemoteDescription(b.localDescription);
        for (const c of toA.splice(0)) await a.addIceCandidate(c).catch(() => {});
        if (!(await opened)) return { ok: false, connectMs: null, state: a.iceConnectionState };
        const connectMs = round(performance.now() - began);
        const rc = await Promise.race([remote, sleep(3000).then(() => null)]);
        if (!rc) return { ok: false, connectMs, state: __('sem canal') };
        rc.binaryType = 'arraybuffer';
        // Atraso: 20 idas e voltas.
        const rtts = [];
        let pending = null;
        let received = 0;
        rc.onmessage = (e) => { if (typeof e.data === 'string') rc.send(e.data); else received += e.data.byteLength; };
        ch.onmessage = (e) => { if (pending && e.data === pending.id) { rtts.push(performance.now() - pending.at); pending.done(); } };
        for (let i = 0; i < 20; i += 1) {
          await new Promise((resolve) => { pending = { id: `p${i}`, at: performance.now(), done: resolve }; ch.send(pending.id); setTimeout(resolve, 2000); });
        }
        // Banda: 3 s mandando pedaços de 16 KB, sem encher a fila.
        const chunk = new Uint8Array(16384);
        received = 0;
        const start = performance.now();
        ch.bufferedAmountLowThreshold = 256 * 1024;
        while (performance.now() - start < 3000) {
          if (ch.bufferedAmount > 1024 * 1024) { await new Promise((resolve) => { ch.onbufferedamountlow = resolve; setTimeout(resolve, 200); }); continue; }
          ch.send(chunk);
        }
        const sentFor = performance.now() - start;
        await sleep(400);
        const elapsed = sentFor + 400;
        return { ok: true, connectMs, rtt: stats(rtts), mbps: round((received * 8) / elapsed / 1000, 1), bytes: received, route: routeOf(await a.getStats()) };
      } catch (err) {
        return { ok: false, error: String(err && err.message || err) };
      } finally { a.close(); b.close(); }
    }
    function routeOf(report) {
      const health = window.WssNetworkHealth;
      if (!health) return null;
      const r = health.routeFromStats(report);
      return { kind: r.kind, protocol: r.protocol || null };
    }
    async function gather(servers, timeoutMs = 5000) {
      const pc = new RTCPeerConnection({ iceServers: servers });
      const found = [];
      try {
        pc.createDataChannel('diag');
        const done = new Promise((resolve) => {
          setTimeout(resolve, timeoutMs);
          pc.onicecandidate = (e) => { if (!e.candidate) resolve(); else found.push(e.candidate); };
        });
        await pc.setLocalDescription(await pc.createOffer());
        await done;
      } finally { pc.close(); }
      const of = (type) => found.filter((c) => c.type === type || new RegExp(` typ ${type}`).test(c.candidate));
      const host = of('host');
      const srflx = of('srflx');
      const relay = of('relay');
      // O endereço que o servidor vê. Quando é igual ao local (Tailscale, rede local, IP público
      // direto), o navegador descarta o candidato srflx repetido, mas o do TURN ainda traz o
      // endereço em relatedAddress. Os endereços em si não vão para o relatório.
      const hostAddrs = host.map((c) => c.address).filter((a) => a && !/\.local$/.test(a));
      const seen = new Set([...srflx.map((c) => c.address), ...relay.map((c) => c.relatedAddress)].filter((a) => a && a !== '0.0.0.0' && a !== '::'));
      // 127.0.0.1 só aparece com o servidor neste mesmo PC: não há NAT no caminho.
      const loopback = (a) => /^127\./.test(a) || a === '::1';
      const outside = [...seen].filter((a) => !loopback(a));
      const nat = !seen.size ? 'unknown' : !outside.length ? 'none' : !hostAddrs.length ? 'found' : outside.every((a) => hostAddrs.includes(a)) ? 'none' : 'nat';
      return {
        host: host.length, srflx: srflx.length, relay: relay.length, nat,
        mdns: host.filter((c) => /\.local$/.test(c.address || '')).length,
        ipv6: found.some((c) => /:/.test(c.address || '') && !/\.local$/.test(c.address || '')),
        tcp: found.some((c) => c.protocol === 'tcp'),
      };
    }
    async function codecs() {
      const names = (caps) => [...new Set((caps?.codecs || []).map((c) => c.mimeType.replace(/^video\//, '')).filter((c) => !/rtx|red|ulpfec|flexfec/i.test(c)))];
      const send = names(window.RTCRtpSender?.getCapabilities?.('video'));
      const receive = names(window.RTCRtpReceiver?.getCapabilities?.('video'));
      const hw = {};
      if (navigator.mediaCapabilities) {
        for (const [label, mime] of [['AV1', 'video/AV1'], ['H.264', 'video/H264'], ['H.265', 'video/H265'], ['VP9', 'video/VP9']]) {
          const video = { contentType: mime, width: 1920, height: 1080, bitrate: 8000000, framerate: 60 };
          const one = async (fn) => { try { const r = await navigator.mediaCapabilities[fn]({ type: 'webrtc', video }); return { supported: r.supported, smooth: r.smooth, powerEfficient: r.powerEfficient }; } catch { return null; } };
          hw[label] = { decode: await one('decodingInfo'), encode: await one('encodingInfo') };
        }
      }
      return { send, receive, hw };
    }
    // As conexões abertas agora: duas leituras com 1 s entre elas, para a taxa.
    async function sessionNow() {
      const list = (deps.connections?.() || []).filter((c) => c.pc && c.pc.connectionState !== 'closed').slice(0, 24);
      const first = await Promise.all(list.map((c) => c.pc.getStats().catch(() => null)));
      await sleep(1000);
      const second = await Promise.all(list.map((c) => c.pc.getStats().catch(() => null)));
      return list.map((c, i) => describePeer(c, first[i], second[i]));
    }
    function describePeer(c, before, now) {
      const out = { label: c.label, name: c.name || null, state: c.pc.connectionState };
      if (!now) return out;
      out.route = routeOf(now);
      const get = (id) => (id ? now.get(id) : null);
      let pair = null;
      now.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = get(r.selectedCandidatePairId); });
      if (pair) {
        out.rttMs = round((pair.currentRoundTripTime || 0) * 1000); out.availableOutMbps = round((pair.availableOutgoingBitrate || 0) / 1e6, 1) || null;
        // Os endereços do par em uso servem só para perguntar ao app por qual VPN a ligação passa;
        // ficam fora do relatório.
        const lc = get(pair.localCandidateId); const rc = get(pair.remoteCandidateId);
        peerAddrs.set(out, { local: lc?.address || lc?.ip || null, remote: rc?.address || rc?.ip || null, networkType: lc?.networkType || null });
      }
      const rate = (r, key) => { const old = before?.get(r.id); return old && r[key] >= old[key] ? round(((r[key] - old[key]) * 8) / ((r.timestamp - old.timestamp) / 1000) / 1e6, 2) : null; };
      now.forEach((r) => {
        if (r.type === 'inbound-rtp' && r.kind === 'video') {
          const lost = r.packetsLost || 0; const got = r.packetsReceived || 0;
          Object.assign(out, { direction: 'in', codec: get(r.codecId)?.mimeType?.replace(/^video\//, '') || null, mbps: rate(r, 'bytesReceived'),
            fps: round(r.framesPerSecond, 1), width: r.frameWidth || null, height: r.frameHeight || null,
            lossPct: got + lost > 0 ? round((lost / (got + lost)) * 100, 2) : null, jitterMs: round((r.jitter || 0) * 1000, 1),
            freezes: r.freezeCount ?? null, freezeSec: round(r.totalFreezesDuration, 1), framesDropped: r.framesDropped ?? null,
            decoder: r.decoderImplementation || null, nacks: r.nackCount ?? null, plis: r.pliCount ?? null,
            jitterBufferMs: r.jitterBufferEmittedCount ? round((r.jitterBufferDelay / r.jitterBufferEmittedCount) * 1000) : null });
        }
        if (r.type === 'outbound-rtp' && r.kind === 'video' && !out.direction) {
          Object.assign(out, { direction: 'out', codec: get(r.codecId)?.mimeType?.replace(/^video\//, '') || null, mbps: rate(r, 'bytesSent'),
            fps: round(r.framesPerSecond, 1), width: r.frameWidth || null, height: r.frameHeight || null,
            limitation: r.qualityLimitationReason || null, encoder: r.encoderImplementation || null, targetMbps: round((r.targetBitrate || 0) / 1e6, 2) || null,
            retransmitted: r.retransmittedPacketsSent ?? null, nacks: r.nackCount ?? null });
        }
        if (r.type === 'remote-inbound-rtp' && r.kind === 'video') {
          out.lossPct = out.lossPct ?? round((r.fractionLost || 0) * 100, 2);
          out.rttMs = out.rttMs || round((r.roundTripTime || 0) * 1000);
        }
      });
      return out;
    }

    // ---------- as etapas ----------
    // O que o app sabe deste PC (uma leitura só: no Windows ela chama o PowerShell).
    let pcInfo = null;
    // CGNAT, VPN e roteador: começa junto com o teste, porque leva alguns segundos.
    let netPathP = Promise.resolve(null);
    const peerAddrs = new WeakMap();
    const desktopInfo = () => (pcInfo ||= Promise.resolve(deps.desktop?.connectionInfo?.()).catch(() => null));
    async function device() {
      const s = { id: 'device', status: 'ok', notes: [], rows: [], data: {} };
      const nav = navigator.connection || {};
      s.data.browser = { userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency || null, memoryGiB: navigator.deviceMemory || null,
        effectiveType: nav.effectiveType || null, downlinkMbps: nav.downlink ?? null, rttMs: nav.rtt ?? null, saveData: nav.saveData ?? null };
      s.rows.push([__('Sala'), deps.version || '—']);
      const info = await desktopInfo();
      if (!info) {
        s.summary = __('No navegador: sem os detalhes da rede deste PC.');
        if (nav.effectiveType) s.rows.push([__('Rede informada pelo navegador'), `${nav.effectiveType}${nav.downlink ? `, ${mbps(nav.downlink)}` : ''}`]);
        return s;
      }
      s.data.app = info;
      if (info.app) s.rows.push([__('App'), [info.app.version, `Electron ${info.app.electron}`, info.app.hardwareAcceleration ? null : __('sem aceleração de vídeo')].filter(Boolean).join(' · ')]);
      s.rows.push([__('Sistema'), `${info.os?.platform === 'win32' ? 'Windows' : info.os?.platform} ${info.os?.release || ''}`.trim()]);
      if (info.cpu) s.rows.push([__('Processador'), __('{model} · {cores} núcleos', { model: info.cpu.model || '—', cores: info.cpu.cores })]);
      if (info.memory) s.rows.push([__('Memória livre'), __('{free} de {total} GB', { free: dec(info.memory.freeMiB / 1024), total: dec(info.memory.totalMiB / 1024) })]);
      const real = (info.adapters || []).filter((a) => !a.virtual);
      const wired = real.find((a) => /802\.3/.test(a.media || '') || /ethernet/i.test(`${a.name} ${a.description}`));
      const wireless = info.wifi;
      if (wired) s.rows.push([__('Cabo'), `${wired.description || wired.name}${wired.linkSpeed ? ` · ${wired.linkSpeed}` : ''}`]);
      if (wireless) {
        s.rows.push(['Wi-Fi', [wireless.radio, wireless.band, wireless.channel ? __('canal {n}', { n: wireless.channel }) : null, Number.isFinite(wireless.signal) ? __('sinal {value}%', { value: wireless.signal }) : null].filter(Boolean).join(' · ')]);
        if (wireless.receiveMbps) s.rows.push([__('Wi-Fi: taxa do link'), __('{mbps} recebendo · {mbps2} enviando', { mbps: mbps(wireless.receiveMbps), mbps2: mbps(wireless.transmitMbps) })]);
        if (!wired && Number.isFinite(wireless.signal) && wireless.signal < 60) { s.status = 'warn'; s.notes.push(__('Sinal do Wi-Fi fraco: chegue mais perto do roteador ou use cabo.')); }
        if (!wired && /2[.,]4/.test(wireless.band || '') ) { s.status = 'warn'; s.notes.push(__('Wi-Fi em 2,4 GHz: use a rede de 5 GHz ou cabo para menos atraso.')); }
      }
      if (!wired && !wireless && real.length) s.rows.push([__('Rede'), real.map((a) => `${a.name}${a.linkSpeed ? ` · ${a.linkSpeed}` : ''}`).join(', ')]);
      const vpn = (info.adapters || []).filter((a) => a.virtual).map((a) => a.name);
      if (vpn.length) s.rows.push([__('Placas virtuais'), vpn.join(', ')]);
      if (info.onBattery) { s.status = 'warn'; s.notes.push(__('Na bateria: ligue o notebook na tomada para o desempenho máximo.')); }
      if (info.proxy === 'proxy') { s.status = 'warn'; s.notes.push(__('Há um proxy no caminho até o servidor.')); }
      s.summary = wired ? (wired.linkSpeed ? __('Cabo de {speed}.', { speed: wired.linkSpeed }) : __('Cabo.'))
        : wireless ? (Number.isFinite(wireless.signal) ? __('Wi-Fi com sinal de {signal}%.', { signal: wireless.signal }) : __('Wi-Fi.')) : __('Rede do PC lida.');
      return s;
    }
    let idleRtt = null;
    async function server() {
      const s = { id: 'server', status: 'ok', notes: [], rows: [], data: {} };
      const sockets = [];
      let offset = null;
      for (let i = 0; i < 12; i += 1) { const p = await socketPing(); if (p) { sockets.push(p.rtt); offset = p.offset; } await sleep(60); }
      const http = [];
      let httpFail = 0;
      for (let i = 0; i < 10; i += 1) { const t = await httpPing(); if (t == null) httpFail += 1; else http.push(t); await sleep(40); }
      const sock = stats(sockets);
      const web = stats(http);
      idleRtt = sock?.p50 ?? web?.p50 ?? null;
      const transport = socket.io?.engine?.transport?.name || null;
      s.data = { socket: sock, http: web, httpFailures: httpFail, transport, clockOffsetMs: round(offset), socketPingsLost: 12 - sockets.length };
      if (!sock && !web) { s.status = 'fail'; s.summary = __('O servidor não respondeu.'); s.notes.push(__('Confira se o servidor está ligado e se a sua internet está funcionando.')); return s; }
      s.rows.push([__('Atraso pelo socket'), sock ? __('{ms} · pior {ms2} · variação {ms3}', { ms: ms(sock.p50), ms2: ms(sock.p95), ms3: ms(sock.jitter) }) : '—']);
      s.rows.push([__('Atraso pelo HTTP'), web ? __('{ms} · pior {worst}', { ms: ms(web.p50), worst: ms(web.p95) }) : '—']);
      if (transport) s.rows.push([__('Socket'), transport === 'websocket' ? 'WebSocket' : 'polling']);
      const info = await desktopInfo();
      if (info?.tcp?.p50 != null) { s.rows.push([__('Conexão TCP'), `${ms(info.tcp.p50)} · DNS ${ms(info.dns?.ms)}`]); s.data.tcp = info.tcp; s.data.dns = info.dns; }
      else if (info?.tcp?.error) { s.data.tcp = info.tcp; s.rows.push([__('Conexão TCP'), __('não conectou: {error}', { error: info.tcp.error })]); }
      const summary = await new Promise((resolve) => socket.timeout(5000).emit('diag:server', {}, (err, r) => resolve(err ? null : r)));
      s.data.server = summary;
      if (summary && !summary.error) {
        const load = (summary.load || []).map((v) => WssI18n.number(v)).join(' · ');
        s.rows.push([__('Servidor'), __('versão {version} · {cpus} núcleos · carga {load}', { version: summary.version || '—', cpus: summary.cpus, load })]);
        s.rows.push([__('Memória do servidor'), __('{free} de {total} GB livres', { free: dec(summary.memory.freeMiB / 1024), total: dec(summary.memory.totalMiB / 1024) })]);
        s.rows.push([__('Na sala agora'), `${__n(summary.people, '{n} pessoa', '{n} pessoas')} · ${__n(summary.streams, '{n} transmissão', '{n} transmissões')}`]);
        if (summary.turn) s.rows.push([__('Limite do TURN'), summary.turn.maxBps ? __('{mbps} por conexão', { mbps: mbps((summary.turn.maxBps * 8) / 1e6) }) : __('sem limite')]);
        if (summary.mediamtx) s.rows.push(['MediaMTX', summary.mediamtx.ok ? __('respondeu em {ms} · {paths} caminhos', { ms: ms(summary.mediamtx.ms), paths: summary.mediamtx.paths }) : __('não respondeu')]);
        if (summary.replay?.enabled) {
          const st = summary.storage || {};
          const shm = st.shm;
          const gb = shm ? `${dec(shm.totalMiB / 1024)} GB` : null;
          // O servidor diz onde grava; os de antes, só o tamanho da /dev/shm (o contêiner usa a
          // memória a partir de 1 GB).
          const where = st.replay || (summary.container && shm ? (shm.totalMiB >= 1024 ? 'memory' : 'disk') : null);
          s.rows.push([__('Replay'), [__('{n} gravando', { n: summary.replay.recording }), where === 'memory' ? (gb ? __('na memória, {gb}', { gb }) : __('na memória')) : where === 'disk' ? __('no disco do servidor') : gb ? __('{gb} de memória', { gb }) : null].filter(Boolean).join(' · ')]);
          if (where === 'disk') {
            s.status = 'warn';
            s.notes.push(st.shmEnv ? __('O shm_size em environment só funciona com o contêiner privilegiado: ligue privileged ou coloque shm_size: 2gb no serviço do compose, no mesmo nível de image.')
              : __('O replay está gravando no disco do servidor: coloque shm_size: 2gb no serviço do compose, no mesmo nível de image.'));
          }
        }
        if (summary.mediamtx && !summary.mediamtx.ok) { s.status = 'warn'; s.notes.push(__('O MediaMTX do servidor não respondeu: OBS, replay e transmissões pelo servidor podem falhar.')); }
        if (summary.cpus && summary.load?.[0] > summary.cpus * 0.9) { s.status = 'warn'; s.notes.push(__('O processador do servidor está no limite.')); }
        if (summary.turn?.maxBps && (summary.turn.maxBps * 8) / 1e6 < 20) { s.status = 'warn'; s.notes.push(__('O TURN limita cada conexão a {mbps}: transmissões pelo servidor ficam presas nisso.', { mbps: mbps((summary.turn.maxBps * 8) / 1e6) })); }
      }
      if (sock && sock.p50 > 120) { s.status = 'warn'; s.notes.push(__('Atraso alto até o servidor ({ms}).', { ms: ms(sock.p50) })); }
      if (sock && sock.jitter > 30) { s.status = 'warn'; s.notes.push(__('O atraso varia muito ({ms}): a rede está instável.', { ms: ms(sock.jitter) })); }
      if (httpFail || s.data.socketPingsLost) { s.status = 'warn'; s.notes.push(__('{socketPingsLost} pedidos sem resposta.', { socketPingsLost: httpFail + s.data.socketPingsLost })); }
      if (transport && transport !== 'websocket') { s.status = 'warn'; s.notes.push(__('O socket está em polling: um proxy ou firewall bloqueia WebSocket.')); }
      if (Math.abs(offset) > 2000) { const seconds = Math.round(Math.abs(offset) / 1000); s.notes.push(offset > 0 ? __('O relógio deste aparelho está {seconds} s atrasado em relação ao servidor.', { seconds }) : __('O relógio deste aparelho está {seconds} s adiantado em relação ao servidor.', { seconds })); }
      s.summary = __('{ms} até o servidor.', { ms: ms(sock?.p50 ?? web?.p50) });
      return s;
    }
    async function speed() {
      const s = { id: 'speed', status: 'ok', notes: [], rows: [], data: {} };
      let stop = loadedPings();
      const down = await download();
      const downLoaded = stats(stop());
      await sleep(400);
      stop = loadedPings();
      const up = await upload();
      const upLoaded = stats(stop());
      s.data = { download: down, upload: up, idleRttMs: idleRtt, downloadLoadedRtt: downLoaded, uploadLoadedRtt: upLoaded };
      if (down.error && up.error) { s.status = 'fail'; s.summary = down.error; return s; }
      s.rows.push([__('Download do servidor'), down.error || mbps(down.mbps)]);
      s.rows.push([__('Upload para o servidor'), up.error || mbps(up.mbps)]);
      const rise = (l) => (l && idleRtt != null ? l.p50 - idleRtt : null);
      const dRise = rise(downLoaded); const uRise = rise(upLoaded);
      s.rows.push([__('Atraso parado'), ms(idleRtt)]);
      s.rows.push([__('Atraso baixando'), downLoaded ? `${ms(downLoaded.p50)}${dRise > 0 ? ` · +${Math.round(dRise)} ms` : ''}` : '—']);
      s.rows.push([__('Atraso enviando'), upLoaded ? `${ms(upLoaded.p50)}${uRise > 0 ? ` · +${Math.round(uRise)} ms` : ''}` : '—']);
      if (Number.isFinite(down.mbps) && down.mbps < 15) { s.status = 'warn'; s.notes.push(__('Download baixo ({mbps}): assistir em qualidade alta pode travar.', { mbps: mbps(down.mbps) })); }
      if (Number.isFinite(up.mbps) && up.mbps < 8) { s.status = 'warn'; s.notes.push(__('Upload baixo ({mbps}): transmitir em qualidade alta pode travar.', { mbps: mbps(up.mbps) })); }
      const bloat = Math.max(dRise ?? 0, uRise ?? 0);
      if (bloat > 100) { s.status = 'warn'; s.notes.push(__('O atraso sobe {round} ms com a rede ocupada: ative o SQM ou o QoS do roteador, ou deixe uma folga no upload.', { round: Math.round(bloat) })); }
      s.summary = __('{down} de download e {up} de upload.', { down: down.error ? '—' : mbps(down.mbps), up: up.error ? '—' : mbps(up.mbps) });
      return s;
    }
    let servers = [];
    let turns = [];
    let allocated = [];
    async function turn() {
      const s = { id: 'turn', status: 'ok', notes: [], rows: [], data: {} };
      try { servers = await deps.getIceServers(); } catch { servers = []; }
      turns = turnUrls(servers);
      s.data.urls = servers.flatMap((x) => [].concat(x.urls)); // sem usuário nem senha
      if (!turns.length) { s.status = 'warn'; s.summary = __('O servidor não oferece TURN.'); s.notes.push(__('Sem TURN, só conecta quem tem caminho direto entre os PCs.')); return s; }
      const results = [];
      for (const t of turns) {
        const r = await allocate(t.server, t.url);
        results.push({ transport: t.transport, ...r });
        s.rows.push([__('TURN por {transport}', { transport: t.transport }), r.ok ? __('respondeu em {ms}', { ms: ms(r.ms) }) : r.ms >= 1000 ? __('não respondeu em {round} s', { round: Math.round(r.ms / 1000) }) : __('recusou na hora')]);
      }
      s.data.allocations = results;
      allocated = results.filter((r) => r.ok).map((r) => r.transport);
      const okUdp = results.some((r) => r.transport === 'UDP' && r.ok);
      const okAny = results.some((r) => r.ok);
      if (!okAny) { s.status = 'fail'; s.summary = __('Nenhum TURN respondeu.'); s.notes.push(__('Libere a porta do servidor em TCP e UDP no roteador e no firewall.')); return s; }
      if (!okUdp && results.some((r) => r.transport === 'UDP')) { s.status = 'warn'; s.notes.push(__('O TURN por UDP não responde e tudo pelo servidor vai por TCP: libere a porta UDP do servidor.')); }
      s.summary = __('{list} respondendo.', { list: results.filter((r) => r.ok).map((r) => r.transport).join(', ') });
      return s;
    }
    async function relay() {
      const s = { id: 'relay', status: 'ok', notes: [], rows: [], data: {} };
      if (!turns.length) { s.status = 'skip'; s.summary = __('Sem TURN para testar.'); return s; }
      if (!allocated.length) { s.status = 'skip'; s.summary = __('Nenhum TURN respondeu.'); return s; }
      // Só os que responderam (o que não respondeu já está na etapa anterior).
      const pick = ['UDP', 'TCP', 'TLS'].filter((tr) => allocated.includes(tr)).slice(0, 2).map((tr) => turns.find((t) => t.transport === tr)).filter(Boolean);
      const results = {};
      for (const t of pick) {
        const r = await relayLoop(t.server, t.url);
        results[t.transport] = r;
        s.rows.push([__('Pelo TURN {transport}', { transport: t.transport }), r.ok ? __('{latency} de atraso · {mbps} · conectou em {connect}', { latency: ms(r.rtt?.p50), mbps: mbps(r.mbps), connect: ms(r.connectMs) }) : r.state ? __('não conectou: {state}', { state: r.state }) : __('não conectou')]);
      }
      s.data = results;
      const best = results.UDP?.ok ? results.UDP : results.TCP?.ok ? results.TCP : results.TLS?.ok ? results.TLS : null;
      if (!best) { s.status = 'fail'; s.summary = __('Não conectou pelo TURN.'); s.notes.push(__('Quem assiste sem caminho direto não vai conseguir ver as transmissões.')); return s; }
      if (best.mbps < 10) { s.status = 'warn'; s.notes.push(__('Só {mbps} passam pelo servidor: transmissões pelo TURN ficam limitadas a isso.', { mbps: mbps(best.mbps) })); }
      if (best.rtt?.p50 > 150) { s.status = 'warn'; s.notes.push(__('Atraso alto pelo TURN ({ms}).', { ms: ms(best.rtt.p50) })); }
      s.summary = __('{ms} de atraso e {mbps} pelo servidor.', { ms: ms(best.rtt?.p50), mbps: mbps(best.mbps) });
      return s;
    }
    async function network() {
      const s = { id: 'network', status: 'ok', notes: [], rows: [], data: {} };
      const yes = (v) => (v === true ? 'sim' : v === false ? __('não') : '?');
      const warn = (text) => { s.status = 'warn'; s.notes.push(text); };
      const cand = servers.length ? await gather(servers).catch(() => null) : null;
      s.data.candidates = cand;
      const [vpn, path] = await Promise.all([deps.desktop?.networkDiagnostics?.().catch(() => null), netPathP]);
      s.data.tailscale = vpn;
      s.data.path = path;
      const ts = path?.tailscale || vpn?.localNat || null;
      const derp = vpn?.route === 'derp';
      const hardNat = ts?.MappingVariesByDestIP === true;
      const nat = path?.nat || null;
      // Até o servidor: o Tailscale mede a rota; as outras VPNs aparecem pelo nome da placa.
      if (vpn?.available && vpn.samples?.length) {
        const route = vpn.route === 'direct' ? __('direto') : vpn.route === 'derp' ? (vpn.relay ? __('pelo DERP {relay}', { relay: vpn.relay }) : __('pelo DERP')) : vpn.route === 'peer-relay' ? __('por peer relay') : __('rota não identificada');
        s.rows.push([__('Até o servidor'), __('Tailscale {route} · {ms}', { route, ms: ms(vpn.latency?.p50) })]);
      } else if (path?.server) {
        s.rows.push([__('Até o servidor'), path.server.via === 'vpn' ? __('pela VPN {vpn}', { vpn: path.server.vpn }) : { lan: __('pela rede local'), local: __('neste PC'), internet: __('pela internet') }[path.server.via] || '?']);
      }
      if (path?.vpns?.length) s.rows.push([__('VPNs ligadas'), path.vpns.join(', ')]);
      if (path?.internet?.via === 'vpn') s.rows.push([__('Internet deste PC'), __('sai pela VPN {vpn}', { vpn: path.internet.vpn })]);
      if (path) {
        const text = { cgnat: path.sure ? __('CGNAT da operadora') : __('CGNAT provável'), double: path.sure ? __('NAT duplo') : __('NAT duplo provável'),
          none: path.sure ? __('nenhum, o roteador tem IP público') : __('provavelmente nenhum'), vpn: __('não é possível ver com a internet pela VPN') }[nat] || __('não identificado');
        s.rows.push([__('CGNAT ou NAT duplo'), text]);
      }
      if (cand) {
        const one = cand.host === 1;
        s.rows.push([__('Endereços locais'), `${cand.mdns ? (one ? __('{host} oculto pelo navegador', { host: cand.host }) : __('{host} ocultos pelo navegador', { host: cand.host })) : one ? __('{host} encontrado', { host: cand.host }) : __('{host} encontrados', { host: cand.host })}${cand.ipv6 ? ' · IPv6' : ''}`]);
        s.rows.push([__('NAT até o servidor'), { none: __('não'), nat: 'sim', found: __('endereço público descoberto') }[cand.nat] || __('endereço público não descoberto')]);
      }
      if (ts) {
        s.rows.push(['UDP', yes(ts.UDP)]);
        if (typeof ts.IPv6 === 'boolean') s.rows.push([__('IPv6 na internet'), yes(ts.IPv6)]);
        s.rows.push([__('NAT que muda a porta por destino'), yes(ts.MappingVariesByDestIP)]);
      }
      if (path?.router || ts) {
        s.rows.push(['UPnP · NAT-PMP · PCP', `${yes(path?.router?.upnp ?? ts?.UPnP)} · ${yes(path?.router?.natpmp ?? ts?.PMP)} · ${yes(ts?.PCP)}`]);
      }
      if (vpn && !vpn.available && vpn.reason && (path ? path.vpns?.includes('Tailscale') : deps.desktop)) s.rows.push(['Tailscale', vpn.reason]);
      // Os avisos: só o que atrapalha agora, com a causa quando ela é conhecida.
      const cause = nat === 'cgnat' ? 'cgnat' : nat === 'double' ? 'double' : null;
      if (derp) {
        warn(cause === 'cgnat' ? __('O Tailscale vai pelo DERP até o servidor por causa do CGNAT da operadora: peça um IP público à operadora.')
          : cause === 'double' ? __('O Tailscale vai pelo DERP até o servidor por causa do NAT duplo: coloque o modem da operadora em modo bridge.')
            : __('O Tailscale vai pelo DERP até o servidor, com mais atraso: libere UDP no roteador ou ative o UPnP.'));
      } else if (hardNat) {
        warn(cause === 'cgnat' ? __('O CGNAT da operadora muda a porta a cada destino e a ligação direta entre PCs quase sempre falha: peça um IP público à operadora.')
          : cause === 'double' ? __('Com NAT duplo, a porta muda a cada destino e a ligação direta entre PCs quase sempre falha: coloque o modem da operadora em modo bridge.')
            : __('O roteador muda a porta a cada destino: a ligação direta entre PCs quase sempre falha.'));
      }
      if (ts?.UDP === false) warn(__('UDP bloqueado nesta rede: tudo vai por TCP, com mais atraso.'));
      if (cand?.nat === 'unknown' && !path?.server?.vpn && servers.some((x) => [].concat(x.urls).some((u) => /^(stun|turn):/.test(u)))) {
        warn(__('O endereço público não foi descoberto: a ligação direta entre PCs deve falhar e tudo vai pelo TURN.'));
      }
      s.summary = derp ? __('Tailscale pelo DERP.')
        : nat === 'cgnat' ? (path.sure ? __('A operadora usa CGNAT.') : __('Provável CGNAT da operadora.'))
          : nat === 'double' ? (path.sure ? __('NAT duplo.') : __('Provável NAT duplo.'))
            : !cand ? __('Rede local lida.') : { none: __('Sem NAT até o servidor.'), nat: __('Atrás de NAT, com endereço público.'), found: __('Endereço público descoberto.') }[cand.nat] || __('Sem endereço público.');
      return s;
    }
    async function media() {
      const s = { id: 'media', status: 'ok', notes: [], rows: [], data: {} };
      const c = await codecs();
      s.data.codecs = c;
      s.rows.push([__('Recebe'), c.receive.join(', ') || '—']);
      s.rows.push([__('Envia'), c.send.join(', ') || '—']);
      const hwList = Object.entries(c.hw).filter(([, v]) => v.decode?.powerEfficient).map(([k]) => k);
      const hwEnc = Object.entries(c.hw).filter(([, v]) => v.encode?.powerEfficient).map(([k]) => k);
      if (Object.keys(c.hw).length) {
        s.rows.push([__('Decodifica por hardware'), hwList.join(', ') || __('nenhum')]);
        s.rows.push([__('Codifica por hardware'), hwEnc.join(', ') || __('nenhum')]);
      }
      const gpu = await deps.desktop?.mediaCapabilities?.().catch(() => null);
      // O que o Chromium diz da GPU: "enabled", "disabled_software", "unavailable_off"...
      const feature = (v) => (!v ? '—' : /^enabled/.test(v) ? __('ativo') : /unavailable/.test(v) ? __('indisponível') : __('desligado'));
      if (gpu) { s.data.gpu = gpu; if (gpu.features?.video_decode) s.rows.push([__('Vídeo na GPU'), __('decodificar {decode} · codificar {encode}', { decode: feature(gpu.features.video_decode), encode: feature(gpu.features.video_encode) })]); }
      if (!c.receive.some((x) => /^(H264|AV1)$/i.test(x))) { s.status = 'fail'; s.notes.push(__('Este navegador não recebe H.264 nem AV1: transmissões do OBS e do app não vão aparecer.')); }
      if (Object.keys(c.hw).length && !hwList.length) { s.status = 'warn'; s.notes.push(__('Sem decodificação de vídeo por hardware, 1080p60 pode travar: atualize o driver da placa de vídeo.')); }
      const live = deps.relayStream?.();
      if (live && deps.testWhep) {
        const r = await deps.testWhep(live.stream, servers, 10000).catch((err) => ({ ok: false, detail: err.message }));
        s.data.relayWatch = { name: live.name, ...r };
        s.rows.push([__('Assistir pelo servidor: {name}', { name: live.name }), r.detail]);
        if (!r.ok) { s.status = 'warn'; s.notes.push(__('Não foi possível assistir à transmissão de {name} pelo servidor.', { name: live.name })); }
      }
      s.summary = hwList.length ? __('Hardware: {list}.', { list: hwList.join(', ') }) : __('Recebe {list}.', { list: c.receive.join(', ') });
      return s;
    }
    async function session() {
      const s = { id: 'session', status: 'ok', notes: [], rows: [], data: {} };
      const peers = await sessionNow();
      const controls = (await Promise.resolve(deps.controls?.()).catch(() => [])) || [];
      s.data.connections = peers;
      s.data.controls = controls;
      try { s.data.report = await deps.sessionReport?.(); } catch { /* sem relatório da sessão */ }
      if (!peers.length && !controls.length) { s.status = 'skip'; s.summary = __('Nenhuma transmissão aberta agora.'); return s; }
      // Por qual VPN cada ligação passa e, no Tailscale, se vai direto ou pelo DERP.
      const path = await netPathP;
      const uniq = (list) => [...new Set(list.filter(Boolean))];
      const locals = uniq(peers.map((p) => peerAddrs.get(p)?.local));
      const remotes = uniq(peers.map((p) => peerAddrs.get(p)?.remote));
      const via = deps.desktop?.netPeers && (locals.length || remotes.length) ? await Promise.resolve(deps.desktop.netPeers({ locals, remotes })).catch(() => null) : null;
      for (const p of peers) {
        const a = peerAddrs.get(p) || {};
        const remote = via?.remotes?.[a.remote];
        const localVpn = via?.locals?.[a.local]?.vpn || (a.networkType === 'vpn' ? 'VPN' : null);
        if (p.route?.kind === 'turn') { if (path?.server?.via === 'vpn') p.vpn = { name: path.server.vpn, route: null, toServer: true }; }
        else if (remote?.vpn) p.vpn = { name: remote.vpn, route: remote.route, relay: remote.relay || null, ms: remote.ms ?? null, lan: remote.lan || false };
        else if (localVpn) p.vpn = { name: localVpn, route: null };
      }
      for (const p of peers) {
        const base = p.route ? `${p.route.kind === 'turn' ? 'TURN' : p.route.kind === 'p2p' ? __('direto') : '?'}${p.route.protocol ? ` ${p.route.protocol.toUpperCase()}` : ''}` : '—';
        const v = p.vpn;
        const route = !v ? base : v.toServer ? __('{base} pela VPN {name}', { base, name: v.name })
          : v.route === 'direct' ? (v.lan ? __('{name} direto na rede local', { name: v.name }) : __('{name} direto', { name: v.name }))
            : v.route === 'derp' ? (v.relay ? __('{name} pelo DERP {relay}', { name: v.name, relay: v.relay }) : __('{name} pelo DERP', { name: v.name }))
              : v.route === 'peer-relay' ? __('{name} por peer relay', { name: v.name }) : __('pela VPN {name}', { name: v.name });
        const what = [route, Number.isFinite(p.rttMs) && p.rttMs ? ms(p.rttMs) : null, Number.isFinite(p.mbps) ? mbps(p.mbps) : null,
          p.width ? `${p.width}x${p.height}${p.fps ? ` ${Math.round(p.fps)} fps` : ''}` : null, p.codec,
          Number.isFinite(p.lossPct) && p.lossPct > 0 ? __('perda {value}', { value: pct(p.lossPct) }) : null, p.freezes ? __n(p.freezes, '{n} travada', '{n} travadas') : null,
          p.limitation && p.limitation !== 'none' ? __('limitado por {limitation}', { limitation: p.limitation === 'bandwidth' ? 'banda' : p.limitation === 'cpu' ? 'processador' : p.limitation }) : null].filter(Boolean).join(' · ');
        s.rows.push([`${p.label}${p.name ? ` ${p.name}` : ''}`, what || p.state]);
        if (p.lossPct > 2) { s.status = 'warn'; s.notes.push(__('{name}: {value} de perda de pacotes.', { name: p.name || p.label, value: pct(p.lossPct) })); }
        if (p.rttMs > 150) { s.status = 'warn'; s.notes.push(__('{name}: atraso de {ms}.', { name: p.name || p.label, ms: ms(p.rttMs) })); }
        if (p.route?.kind === 'turn' && /tcp|tls/.test(p.route.protocol || '')) { s.status = 'warn'; s.notes.push(__('{name}: indo pelo TURN em TCP, com mais atraso.', { name: p.name || p.label })); }
        if (p.limitation === 'cpu') { s.status = 'warn'; s.notes.push(__('{label}: a qualidade está limitada pelo processador.', { label: p.name || p.label })); }
        if (v?.route === 'derp') {
          s.status = 'warn';
          s.notes.push(__('{label}: a transmissão passa pelo DERP do Tailscale, com mais atraso e menos banda; {hint}.', { label: p.name || p.label, hint: path?.nat === 'cgnat' ? __('peça um IP público à operadora') : __('ative o UPnP no roteador de um dos dois PCs') }));
        }
      }
      for (const c of controls.slice(0, 8)) s.rows.push([__('Comandos'), c.transport === 'webrtc' ? `WebRTC ${c.route === 'turn' ? __('pelo TURN') : c.route === 'p2p' ? __('direto') : ''}`.trim() : __('pelo servidor')]);
      const turnCount = peers.filter((p) => p.route?.kind === 'turn').length;
      const derpCount = peers.filter((p) => p.vpn?.route === 'derp').length;
      s.summary = `${[__n(peers.length, '{n} conexão', '{n} conexões'), turnCount ? __n(turnCount, '{n} pelo TURN', '{n} pelo TURN') : null, derpCount ? __n(derpCount, '{n} pelo DERP do Tailscale', '{n} pelo DERP do Tailscale') : null].filter(Boolean).join(', ')}.`;
      return s;
    }

    const RUNNERS = { device, server, speed, turn, relay, network, media, session };
    async function run() {
      if (current.running) return current;
      current = { running: true, startedAt: Date.now(), finishedAt: null, steps: STEPS.map(([id, title]) => ({ id, title, status: 'pending' })), report: null };
      pcInfo = null;
      netPathP = Promise.resolve(deps.desktop?.netPath?.()).catch(() => null);
      allocated = [];
      const sections = [];
      for (const [id, title] of STEPS) {
        setStep(id, { status: 'running' });
        let result;
        try { result = await RUNNERS[id](); }
        catch (err) { result = { id, status: 'fail', summary: __('A etapa parou com erro.'), notes: [], rows: [], data: { error: String(err && err.message || err) } }; }
        result.title = title;
        sections.push(result);
        // O que a etapa achou já vai junto: dá para abrir e ler antes de o teste acabar.
        setStep(id, { status: result.status, summary: result.summary, notes: result.notes || [], rows: result.rows || [] });
      }
      const verdict = worst(sections.map((x) => x.status));
      current.report = {
        schema: 'wss-connection-report/1', version: deps.version || null, origin: deps.origin || null,
        generatedAt: new Date().toISOString(), durationMs: Date.now() - current.startedAt, verdict, sections,
      };
      current.running = false;
      current.finishedAt = Date.now();
      return current;
    }
    // Para a página de Configurações (outra janela): uma cópia simples, sem funções.
    const state = () => JSON.parse(JSON.stringify(current));
    return { run, state };
  }

  // O relatório em texto, para colar (o resumo e, no fim, os dados completos em JSON).
  function toText(report) {
    if (!report) return '';
    const mark = { ok: '✓', warn: '!', fail: '✗', skip: '–' };
    const lines = [__('Teste de conexão do Web Screen Share · {date}', { date: new Date(report.generatedAt).toLocaleString(WssI18n.locale()) }),
      __('Sala {version} · {origin} · {seconds} s', { version: report.version || '—', origin: report.origin || '', seconds: Math.round(report.durationMs / 1000) }), ''];
    for (const s of report.sections) {
      lines.push(`${mark[s.status] || '?'} ${s.title}: ${s.summary || ''}`);
      for (const [k, v] of s.rows || []) lines.push(`    ${k}: ${v}`);
      for (const n of s.notes || []) lines.push(`    → ${n}`);
      lines.push('');
    }
    lines.push(__('Dados completos:'), '```json', JSON.stringify(report, null, 1), '```');
    return lines.join('\n');
  }

  window.WssConnectionTest = Object.freeze({ create, toText, STEPS });
})();

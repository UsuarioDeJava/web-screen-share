// WSS Mobile, lado da sala (só no app do PC): o celular pareado vira uma tela a mais desta
// sessão. A sala manda pra ele o estado (pessoas, transmissões, voz), o chat e as marcações,
// e repassa por WebRTC, só na rede local, as transmissões e a voz que já recebe. O que ele
// manda (chat, reações, marcações, voz) sai pela conexão desta sala, como se fosse daqui.
// Protocolo: PROTOCOLO.md da branch wss-mobile-app. app.js chama attach() com o acesso
// ao que ele guarda e changed() quando algo muda.
(() => {
  const desktop = window.wssDesktop;
  const bridge = desktop && desktop.mobile;
  const FORWARD = new Set(['chat:message', 'chat:cleared', 'react', 'draw', 'draw:undo', 'draw:clear', 'draw:release', 'ping']);
  const EMITS = new Set(['chat:send', 'react', 'draw', 'draw:release', 'ping']);
  const clients = new Map(); // id -> { address, peers: Map(chave -> peer), watching: Set }
  let host = null;
  let stateTimer = null;
  let trackTimer = null;
  let phoneStarted = new Set(); // transmissões que o PC abriu só porque o celular pediu

  const send = (client, msg) => bridge.send(client, msg);
  const broadcast = (msg) => { for (const id of clients.keys()) send(id, msg); };

  // O Chromium esconde o IP da rede atrás de um nome .local que o celular não resolve: no
  // lugar, vai o endereço do PC que o próprio celular usou pra conectar.
  function fixCandidate(candidate, address) {
    const json = candidate && candidate.toJSON ? candidate.toJSON() : candidate;
    if (!json || !json.candidate || !address) return json;
    return { ...json, candidate: json.candidate.replace(/^((?:a=)?candidate:\S+ \d+ \S+ \d+ )[0-9a-z-]+\.local( )/i, `$1${address}$2`) };
  }

  function snapshot() {
    const s = host.snapshot();
    return { type: 'state', ...s };
  }

  function sendState() {
    clearTimeout(stateTimer);
    stateTimer = null;
    if (!host || !clients.size) return;
    broadcast(snapshot());
  }

  // ---------- transmissões ----------

  function closePeer(client, key, notify = false) {
    const c = clients.get(client);
    const peer = c && c.peers.get(key);
    if (!peer) return;
    c.peers.delete(key);
    try { peer.pc.close(); } catch {}
    if (peer.cleanup) peer.cleanup();
    if (notify) send(client, { type: 'rtc', id: key, close: true });
  }

  function newPeer(client, key) {
    const c = clients.get(client);
    closePeer(client, key);
    const pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: 'max-bundle' });
    const peer = { pc, key, pending: [] };
    c.peers.set(key, peer);
    pc.onicecandidate = (e) => {
      if (e.candidate && c.peers.get(key) === peer) send(client, { type: 'rtc', id: key, candidate: fixCandidate(e.candidate, c.address) });
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' && c.peers.get(key) === peer) {
        closePeer(client, key);
        send(client, { type: 'rtc', id: key, close: true, error: 'Sem conexão com o PC pela rede.' });
      }
    };
    return peer;
  }

  async function offer(client, peer) {
    const offerSdp = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(offerSdp);
    const c = clients.get(client);
    if (c && c.peers.get(peer.key) === peer) send(client, { type: 'rtc', id: peer.key, sdp: peer.pc.localDescription.toJSON() });
  }

  // Troca as faixas quando a transmissão reconecta no PC (a conexão com o celular continua).
  function syncTracks(peer) {
    const media = host.media(peer.stream);
    const video = media ? media.getVideoTracks()[0] || null : null;
    const audio = media ? media.getAudioTracks()[0] || null : null;
    if (peer.video.sender.track !== video) peer.video.sender.replaceTrack(video).catch(() => {});
    if (peer.audio.sender.track !== audio) peer.audio.sender.replaceTrack(audio).catch(() => {});
  }

  async function watch(client, stream, on) {
    const c = clients.get(client);
    if (!c || typeof stream !== 'string') return;
    const key = `stream:${stream}`;
    if (!on) {
      closePeer(client, key);
      c.watching.delete(stream);
      releaseWatch(stream);
      return;
    }
    if (!host.snapshot().streams.some((s) => s.id === stream)) {
      send(client, { type: 'rtc', id: key, close: true, error: 'A transmissão acabou.' });
      return;
    }
    c.watching.add(stream);
    if (host.watch(stream, true) === 'started') phoneStarted.add(stream);
    const peer = newPeer(client, key);
    peer.stream = stream;
    peer.video = peer.pc.addTransceiver('video', { direction: 'sendonly' });
    peer.audio = peer.pc.addTransceiver('audio', { direction: 'sendonly' });
    syncTracks(peer);
    try {
      const params = peer.video.sender.getParameters();
      if (params.encodings && params.encodings[0]) {
        params.encodings[0].maxBitrate = 8_000_000;
        params.degradationPreference = 'maintain-resolution';
        await peer.video.sender.setParameters(params);
      }
    } catch {}
    await offer(client, peer);
  }

  // Ninguém mais no celular assiste: se foi o celular que abriu no PC, fecha lá também.
  function releaseWatch(stream) {
    for (const c of clients.values()) if (c.watching.has(stream)) return;
    if (phoneStarted.delete(stream)) host.watch(stream, false);
  }

  // ---------- voz pelo celular ----------

  // A voz de todo mundo misturada numa faixa só (o celular ouve como o PC ouviria).
  function createMix() {
    const ctx = new AudioContext();
    const out = ctx.createMediaStreamDestination();
    const sources = new Map(); // id da faixa -> nó
    return {
      track: out.stream.getAudioTracks()[0],
      sync() {
        const want = new Map();
        for (const stream of host.voice.output()) for (const t of stream.getAudioTracks()) want.set(t.id, t);
        for (const [id, node] of sources) if (!want.has(id)) { node.disconnect(); sources.delete(id); }
        for (const [id, t] of want) {
          if (sources.has(id)) continue;
          const node = ctx.createMediaStreamSource(new MediaStream([t]));
          node.connect(out);
          sources.set(id, node);
        }
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      },
      close() { for (const node of sources.values()) node.disconnect(); ctx.close().catch(() => {}); },
    };
  }

  async function phoneVoice(client, on) {
    const c = clients.get(client);
    if (!c) return;
    if (!on) { closePeer(client, 'voice'); return; }
    const peer = newPeer(client, 'voice');
    const mix = createMix();
    mix.sync();
    peer.mix = mix;
    peer.pc.addTransceiver(mix.track, { direction: 'sendrecv' });
    peer.pc.ontrack = (e) => {
      if (c.peers.get('voice') === peer && e.track.kind === 'audio') host.voice.useInput(e.track);
    };
    host.voice.phone(true);
    peer.cleanup = () => {
      mix.close();
      host.voice.useInput(null);
      if (![...clients.values()].some((x) => x.peers.has('voice'))) host.voice.phone(false);
      sendState();
    };
    sendState();
    await offer(client, peer);
  }

  // ---------- mensagens do celular ----------

  async function onMessage(client, msg) {
    const c = clients.get(client);
    if (!c || !host || !msg) return;
    if (msg.type === 'hello') { send(client, snapshot()); send(client, { type: 'chat', history: host.chat() }); return; }
    if (msg.type === 'watch') return watch(client, msg.stream, msg.on !== false);
    if (msg.type === 'rtc') {
      const peer = c.peers.get(String(msg.id || ''));
      if (msg.close) { closePeer(client, String(msg.id || '')); if (String(msg.id).startsWith('stream:')) { c.watching.delete(String(msg.id).slice(7)); releaseWatch(String(msg.id).slice(7)); } return; }
      if (!peer) return;
      if (msg.sdp && msg.sdp.type === 'answer') {
        await peer.pc.setRemoteDescription(msg.sdp);
        for (const cand of peer.pending.splice(0)) await peer.pc.addIceCandidate(cand).catch(() => {});
      } else if (msg.candidate) {
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(msg.candidate).catch(() => {});
        else peer.pending.push(msg.candidate);
      }
      return;
    }
    if (msg.type === 'emit' && EMITS.has(msg.event)) {
      host.emit(msg.event, msg.data, (res) => { if (msg.ref) send(client, { type: 'reply', ref: msg.ref, ...(res && typeof res === 'object' ? res : {}) }); });
      return;
    }
    if (msg.type === 'voice') {
      if (msg.action === 'join') host.voice.join();
      else if (msg.action === 'leave') { closePeer(client, 'voice', true); host.voice.leave(); }
      else if (msg.action === 'mic') host.voice.toggleMic();
      else if (msg.action === 'deafen') host.voice.toggleDeafen();
      else if (msg.action === 'phone') await phoneVoice(client, msg.on === true);
    }
  }

  function onEvent(value) {
    if (!host || !value) return;
    const { client } = value;
    if (value.type === 'open') {
      clients.set(client, { address: value.address || '', peers: new Map(), watching: new Set() });
      startTrackTimer();
    } else if (value.type === 'close') {
      const c = clients.get(client);
      if (!c) return;
      for (const key of [...c.peers.keys()]) closePeer(client, key);
      clients.delete(client);
      for (const stream of c.watching) releaseWatch(stream);
    } else if (value.type === 'message') {
      onMessage(client, value.msg).catch((err) => console.warn('WSS Mobile:', err));
    }
  }

  function startTrackTimer() {
    if (trackTimer) return;
    trackTimer = setInterval(() => {
      if (!clients.size) { clearInterval(trackTimer); trackTimer = null; return; }
      for (const c of clients.values()) for (const peer of c.peers.values()) {
        if (peer.stream) syncTracks(peer);
        if (peer.mix) peer.mix.sync();
      }
    }, 1000);
  }

  window.WssMobileHost = {
    attach(api) {
      if (!bridge || host) return;
      host = api;
      bridge.onEvent(onEvent);
      api.onSocket((event, data) => { if (FORWARD.has(event) && clients.size) broadcast({ type: 'room', event, data }); });
    },
    // Entrou ou saiu da sala: a porta do celular abre ou fecha junto.
    room(on) {
      if (!bridge) return;
      bridge.room(Boolean(on));
      if (!on) { phoneStarted = new Set(); }
    },
    changed() {
      if (!host || !clients.size || stateTimer) return;
      stateTimer = setTimeout(sendState, 150);
    },
    // O celular está assistindo esta transmissão (a sala não congela ela na bandeja).
    watching(stream) {
      for (const c of clients.values()) if (c.watching.has(stream)) return true;
      return false;
    },
  };
})();

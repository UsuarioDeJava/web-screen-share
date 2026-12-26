// Replay e clipes, em MP4. Parte 1, no navegador: o gravador (clip-buffer.js) com um canvas
// animado e som; o clipe de 3 s começa num quadro-chave, abre do zero e toca. Parte 2: a Ana
// transmite pelo app (captura de jogo de mentira) e a Bia assiste no navegador. Tudo começa
// desligado; a Bia liga o Replay no topo e o da transmissão (o botão por cima do vídeo), vê o
// indicador na barra de baixo, salva pelo botão, pela tecla R e pelo "Salvar todos"; recarregou
// ou a transmissão caiu e voltou: volta a gravar sozinho. Parte 3, no app da Ana: Configurações
// › Clipes (duração, qualidade e as pastas), a própria tela gravando com a prévia fechada, os
// atalhos globais (salvar tudo, salvar a minha tela) e o print na pasta escolhida.
const { _electron: electron, chromium } = require('./playwright.cjs');
const { stopShare, shareMenu } = require('./share-helper.js');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://localhost:3002';
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
// A Galeria do app fica pronta (escondida) logo depois de entrar na sala: o clique só mostra.
// Devolve a página dela, já visível (pronta de antes ou aberta agora).
async function galleryPage(app, click) {
  await click();
  for (let i = 0; i < 150; i += 1) {
    const page = app.windows().find((w) => /\/gallery\.html/.test(w.url()));
    const shown = page && await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((b) => !b.isDestroyed() && /\/gallery\.html/.test(b.webContents.getURL()) && b.isVisible())).catch(() => false);
    if (shown) return page;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('a Galeria não abriu');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Os pedaços do MP4 (moof): o número de cada um, o tempo da trilha de vídeo e se o primeiro
// quadro de vídeo é um IDR (quadro-chave de verdade, senão o clipe começa borrado).
function fragments(buf) {
  const boxes = (from, to) => { const out = []; for (let at = from; at + 8 <= to;) { const size = buf.readUInt32BE(at); if (size < 8) break; out.push({ type: buf.toString('latin1', at + 4, at + 8), at, size }); at += size; } return out; };
  const top = boxes(0, buf.length);
  const moov = top.find((b) => b.type === 'moov');
  let videoId = null;
  for (const trak of boxes(moov.at + 8, moov.at + moov.size).filter((b) => b.type === 'trak')) {
    const tkhd = boxes(trak.at + 8, trak.at + trak.size).find((b) => b.type === 'tkhd');
    const mdia = boxes(trak.at + 8, trak.at + trak.size).find((b) => b.type === 'mdia');
    const hdlr = boxes(mdia.at + 8, mdia.at + mdia.size).find((b) => b.type === 'hdlr');
    if (buf.toString('latin1', hdlr.at + 16, hdlr.at + 20) === 'vide') videoId = buf.readUInt32BE(tkhd.at + (buf[tkhd.at + 8] === 1 ? 28 : 20));
  }
  return { first: top[0].type, list: top.filter((b) => b.type === 'moof').map((m) => {
    const kids = boxes(m.at + 8, m.at + m.size);
    const seq = buf.readUInt32BE(kids.find((k) => k.type === 'mfhd').at + 12);
    for (const traf of kids.filter((k) => k.type === 'traf')) {
      const t = boxes(traf.at + 8, traf.at + traf.size);
      const tfhd = t.find((k) => k.type === 'tfhd');
      if (buf.readUInt32BE(tfhd.at + 12) !== videoId) continue;
      const tfdt = t.find((k) => k.type === 'tfdt');
      const base = buf[tfdt.at + 8] === 1 ? Number(buf.readBigUInt64BE(tfdt.at + 12)) : buf.readUInt32BE(tfdt.at + 12);
      const trun = t.find((k) => k.type === 'trun');
      const flags = buf.readUInt32BE(trun.at + 8) & 0xffffff;
      let q = trun.at + 16;
      const sample = m.at + buf.readInt32BE(q); q += 4;
      if (flags & 4) q += 4;
      if (flags & 0x100) q += 4;
      const size = buf.readUInt32BE(q);
      let idr = false;
      for (let p = sample; p < sample + size;) { const len = buf.readUInt32BE(p); if ((buf[p + 4] & 0x1f) === 5) idr = true; p += 4 + len; }
      return { seq, base, idr };
    }
    return { seq, base: null, idr: false };
  }) };
}

// O arquivo abre num <video>, começa do zero e toca.
// O MP4 do replay pelo servidor: inteiro, com o índice (moov) antes do vídeo (mdat).
function wholeMp4(buf) {
  const top = []; for (let at = 0; at + 8 <= buf.length;) { const size = buf.readUInt32BE(at); if (size < 8) break; top.push(buf.toString('latin1', at + 4, at + 8)); at += size; }
  return top.includes('moov') && top.indexOf('moov') < top.indexOf('mdat') && !top.includes('moof');
}
async function playable(page, bytes) {
  return page.evaluate(async (b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const v = document.createElement('video');
    v.muted = true;
    v.src = URL.createObjectURL(new Blob([bin], { type: 'video/mp4' }));
    document.body.append(v);
    const ok = await new Promise((resolve) => { v.onloadeddata = () => resolve(true); v.onerror = () => resolve(false); setTimeout(() => resolve(false), 8000); });
    if (!ok) return { ok: false, error: v.error && v.error.message };
    await v.play().catch(() => {});
    await new Promise((r) => setTimeout(r, 1500));
    const start = v.buffered.length ? v.buffered.start(0) : -1;
    const info = { ok: true, start, width: v.videoWidth, time: v.currentTime, duration: v.duration };
    // Pular para perto do fim.
    if (Number.isFinite(v.duration) && v.duration > 2) {
      v.currentTime = v.duration - 1;
      info.seek = await new Promise((resolve) => { v.onseeked = () => resolve(true); setTimeout(() => resolve(false), 4000); });
    }
    v.remove();
    return info;
  }, bytes.toString('base64'));
}

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });

  // ---------- parte 1: o gravador ----------
  const lab = await (await browser.newContext()).newPage();
  lab.on('pageerror', (e) => errors.push(`lab: ${e.message}`));
  await lab.goto(`${BASE}/`);
  const ring = await lab.evaluate(async () => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
    const g = canvas.getContext('2d');
    let n = 0;
    const timer = setInterval(() => { n += 1; g.fillStyle = `hsl(${(n * 7) % 360} 70% 50%)`; g.fillRect(0, 0, 640, 360); g.fillStyle = '#fff'; g.font = '48px sans-serif'; g.fillText(String(n), 40, 120); }, 33);
    const ctx = new AudioContext();
    const osc = ctx.createOscillator(); const dest = ctx.createMediaStreamDestination();
    osc.connect(dest); osc.start();
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const rec = window.WssClip.start(stream, { seconds: 3 });
    const early = rec.clip();
    await new Promise((r) => setTimeout(r, 8000));
    const result = rec.clip();
    rec.stop(); clearInterval(timer); osc.stop();
    const bytes = new Uint8Array(await result.blob.arrayBuffer());
    let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { early: early ? early.seconds : null, seconds: result.seconds, size: bytes.length, b64: btoa(bin) };
  });
  const ringBytes = Buffer.from(ring.b64, 'base64');
  const frags = fragments(ringBytes);
  console.log(`clipe de teste: ${ring.seconds} s, ${Math.round(ring.size / 1024)} KB, ${frags.list.length} pedaços`);
  check(ring.early === null || ring.early <= 1, 'logo no começo, ainda sem clipe');
  check(ring.seconds >= 3 && ring.seconds <= 5, `o clipe tem os últimos ~3 s, não os 8 (${ring.seconds} s)`);
  check(frags.first === 'ftyp' && frags.list[0].base === 0 && frags.list.every((f, i) => f.seq === i + 1 && (i === 0 || f.base > frags.list[i - 1].base)), 'MP4: os pedaços recomeçam do zero e seguem em ordem');
  check(frags.list[0].idr, 'começa num quadro-chave');
  const ringPlay = await playable(lab, ringBytes);
  console.log('toca:', JSON.stringify(ringPlay));
  check(ringPlay.ok && ringPlay.start <= 0.1 && ringPlay.width === 640 && ringPlay.time > 0.5, 'o clipe abre do começo e toca');

  // ---------- parte 2: a Bia assiste e grava ----------
  const other = await chromium.launch({ headless: false, args: ['--no-proxy-server'] });
  const gamePage = await other.newPage();
  await gamePage.setContent('<title>Jogo de teste</title><body style="background:#36a">jogo</body>');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-clip-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE, WSS_FAKE_WINDOW_AUDIO: '1',
      WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste' } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  const ana = `Ana${Date.now() % 1000}`;
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', ana); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1200);
  await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
  async function shareGame() {
    const pickerP = app.waitForEvent('window');
    await win.click('#btn-share');
    const picker = await pickerP;
    await picker.waitForSelector('.group[data-kind="game"] .source', { timeout: 20000 });
    await picker.locator('.group[data-kind="game"] .source', { hasText: 'Jogo de teste' }).click();
    await picker.click('#share');
  }
  await shareGame();

  const biaNick = `Bia${Date.now() % 1000}`;
  const bia = await (await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 860 } })).newPage();
  bia.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
  const enter = async () => {
    await bia.waitForSelector('#login-form, #app:not([hidden])');
    if (await bia.isVisible('#login-form')) { await bia.fill('#nick', biaNick); await bia.click('#login-btn'); }
    await bia.waitForSelector('#app:not([hidden])');
    await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
  };
  await bia.goto(`${BASE}/`);
  await enter();
  const playingTile = () => bia.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'));
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.currentTime > 0.3;
  }, null, { timeout: 25000 }).then(() => true, () => false);
  check(await playingTile(), 'a Bia assiste a transmissão da Ana');
  const tile = bia.locator('.tile', { has: bia.locator('.tag-obs') });
  const state = () => bia.evaluate(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'));
    const vis = (n) => Boolean(n && !n.hidden && n.getClientRects().length);
    return { button: vis(document.getElementById('btn-replay')), on: document.getElementById('btn-replay').classList.contains('is-on'),
      recording: document.getElementById('btn-replay').classList.contains('is-recording'),
      tileBtn: Boolean(t && !t.querySelector('.replay-tile-btn').hidden), pressed: t?.querySelector('.replay-tile-btn')?.getAttribute('aria-pressed'),
      tag: vis(t?.querySelector('.tag-replay')), tagInBar: Boolean(t?.querySelector('.tile-bar .tag-replay')), clipBtn: Boolean(t && !t.querySelector('.clip-btn').hidden) };
  });
  const toast = () => bia.evaluate(() => (() => { const els = [...document.querySelectorAll('#notices .notice:not(.is-leaving)')].sort((a, b) => b._notice.seq - a._notice.seq); return els[0]?.querySelector('.notice-text')?.textContent || ''; })());
  let st = await state();
  check(st.button && !st.on && !st.tileBtn && !st.tag && !st.clipBtn, `tudo começa desligado: o Replay no topo, sem botão na transmissão, sem indicador (${JSON.stringify(st)})`);
  await tile.hover(); await bia.keyboard.press('r');
  check(await toast() === 'Ligue o Replay no topo das transmissões para gravar clipes.', `R sem o Replay: avisa (${await toast()})`);
  await bia.click('#btn-replay');
  check(await bia.isVisible('#replay-pop') && !(await bia.isChecked('#replay-on')) && await bia.isDisabled('#replay-own'), 'o popover do Replay: tudo desligado, "minha tela" depende do geral');
  await bia.click('label:has(#replay-on)');
  await bia.keyboard.press('Escape');
  st = await state();
  check(st.on && st.tileBtn && st.pressed === 'false' && !st.tag, `Replay ligado: o botão aparece em cada transmissão, ainda sem gravar (${JSON.stringify(st)})`);
  await tile.hover(); await bia.keyboard.press('r');
  check(await toast() === 'Ligue o replay desta transmissão no botão de gravação do quadro.', `R com a transmissão desligada: avisa (${await toast()})`);
  await tile.hover(); await tile.locator('.replay-tile-btn').click();
  await bia.waitForFunction(() => document.querySelector('.tile .tag-replay:not([hidden])'), null, { timeout: 5000 }).catch(() => {});
  st = await state();
  check(st.pressed === 'true' && st.tag && st.tagInBar && st.recording && st.clipBtn, `gravando: indicador na barra de baixo (fora do vídeo), botão de clipe (${JSON.stringify(st)})`);
  await sleep(7000);
  // Os avisos que passam pela sala enquanto salva (o tipo e a frase).
  await bia.evaluate(() => {
    window.__seen = [];
    new MutationObserver(() => {
      for (const n of document.querySelectorAll('#notices .notice:not(.is-leaving)')) {
        const v = `${[...n.classList].find((c) => c.startsWith('notice-'))}|${n.querySelector('.notice-text').textContent}`;
        if (!window.__seen.includes(v)) window.__seen.push(v);
      }
    }).observe(document.getElementById('notices'), { subtree: true, childList: true, characterData: true, attributes: true });
  });
  // Rede lenta, para a porcentagem do que já chegou aparecer.
  const biaNet = await bia.context().newCDPSession(bia);
  await biaNet.send('Network.enable');
  await biaNet.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: 120 * 1024, uploadThroughput: -1 });
  await tile.hover();
  const [download] = await Promise.all([bia.waitForEvent('download', { timeout: 30000 }), tile.locator('.clip-btn').click()]);
  await biaNet.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const name = download.suggestedFilename();
  const file = path.join(userData, 'clip.mp4');
  await download.saveAs(file);
  const bytes = fs.readFileSync(file);
  console.log(`clipe: ${name}, ${Math.round(bytes.length / 1024)} KB, ${await toast()}`);
  // O nome do que vai na transmissão (o app da Ana manda escondido): o jogo, quem e quando.
  check(new RegExp(`^Jogo de teste[^_]*_${ana}_\\d\\d-\\d\\d-\\d\\d_\\d\\d-\\d\\d-\\d\\d\\.mp4$`).test(name), `nome do arquivo: o jogo, quem e quando (${name})`);
  check(/^Clipe de \d+ s salvo\.$/.test(await toast() || ''), `avisa o tamanho (${await toast()})`);
  const seen = await bia.evaluate(() => window.__seen);
  const savingAt = seen.indexOf('notice-info|Salvando clipe…');
  const savedAt = seen.findIndex((v) => /^notice-ok\|Clipe de \d+ s salvo\.$/.test(v));
  check(savingAt >= 0 && savedAt > savingAt , `avisa que está salvando e depois que salvou (${JSON.stringify(seen.filter((v) => !/%$/.test(v)))})`);
  const pcts = seen.map((v) => /^notice-info\|Salvando clipe… (\d+)%$/.exec(v)).filter(Boolean).map((m) => Number(m[1]));
  check(pcts.length >= 3 && pcts.every((v, i) => !i || v > pcts[i - 1]) && pcts[pcts.length - 1] === 95 && seen.indexOf(`notice-info|Salvando clipe… ${pcts[0]}%`) > savingAt,
    `e quanto já chegou, subindo até 95% (${pcts.join(' ')})`);
  // O clipe que não chega (a conexão caiu no meio): avisa, não diz que salvou.
  await bia.route('**/replay/**', (route) => route.abort());
  await tile.hover();
  await tile.locator('.clip-btn').click();
  const failed = await bia.waitForFunction(() => [...document.querySelectorAll('#notices .notice-error .notice-text')].map((n) => n.textContent).join('|'), null, { timeout: 10000 }).then((h) => h.jsonValue()).catch(() => '');
  check(failed === 'Não foi possível pegar o replay agora.', `o clipe que não chega: avisa o erro (${failed})`);
  await bia.unroute('**/replay/**');
  await bia.evaluate(() => document.querySelectorAll('#notices .notice-close').forEach((b) => b.click()));
  // Replay pelo servidor: o vídeo original, recortado lá (MP4 inteiro, com índice).
  check(wholeMp4(bytes), 'o clipe é um MP4 inteiro, com índice');
  const roomPlay = await playable(bia, bytes);
  const liveWidth = await bia.evaluate(() => [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'))?.querySelector('video')?.videoWidth || 0);
  check(roomPlay.ok && roomPlay.start <= 0.1 && roomPlay.time > 0.5 && roomPlay.seek, `o clipe abre do começo, toca e pula para o fim (${JSON.stringify(roomPlay)})`);
  check(roomPlay.width > 0 && roomPlay.width === liveWidth, `na resolução da transmissão (${roomPlay.width} e ${liveWidth})`);
  await tile.hover();
  const viaKey = await Promise.all([bia.waitForEvent('download', { timeout: 5000 }), bia.keyboard.press('r')]).then(([d]) => d.suggestedFilename(), () => null);
  check(Boolean(viaKey && viaKey.endsWith('.mp4')), `a tecla R salva também (${viaKey})`);
  await bia.click('#btn-replay');
  const viaAll = await Promise.all([bia.waitForEvent('download', { timeout: 5000 }), bia.click('#replay-save-all')]).then(([d]) => d.suggestedFilename(), () => null);
  check(Boolean(viaAll && viaAll.endsWith('.mp4')), `"Salvar todos os clipes" (${viaAll})`);
  // Recarregou: continua ligado e volta a gravar sozinho.
  await bia.reload();
  await enter();
  check(await playingTile(), 'recarregou: assiste de novo');
  await bia.waitForFunction(() => document.querySelector('.tile .tag-replay:not([hidden])'), null, { timeout: 6000 }).catch(() => {});
  st = await state();
  check(st.on && st.pressed === 'true' && st.tag, `recarregou: o Replay e o da transmissão continuam ligados e gravando (${JSON.stringify(st)})`);
  const saved = await bia.evaluate(() => JSON.parse(localStorage.getItem('wss-replay')));
  check(saved.on === true && saved.own === false && saved.streams.length === 1 && saved.streams[0] === `obs:${saved.streams[0].slice(4)}`, `fica salvo (${JSON.stringify(saved)})`);
  // A transmissão cai e volta: grava de novo sozinho.
  await stopShare(win);
  await bia.waitForFunction(() => ![...document.querySelectorAll('.tile')].some((x) => x.querySelector('.tag-obs') && !x.hidden), null, { timeout: 10000 }).catch(() => {});
  check(!(await state()).recording, 'a transmissão acabou: para de gravar');
  // E o MediaMTX não guarda um caminho vazio da transmissão que acabou.
  let leftover = null;
  for (let i = 0; i < 15; i += 1) {
    const res = await fetch('http://127.0.0.1:9997/v3/paths/list', { headers: { Authorization: 'Basic ' + Buffer.from('web-screen-share:testpass').toString('base64') } });
    leftover = ((await res.json()).items || []).filter((p) => p.name.startsWith('pub_') && !p.ready).map((p) => p.name);
    if (!leftover.length) break;
    await sleep(200);
  }
  check(leftover.length === 0, `sem caminho vazio no MediaMTX (${leftover})`);
  await shareGame();
  check(await playingTile(), 'a transmissão voltou');
  await bia.waitForFunction(() => document.querySelector('.tile .tag-replay:not([hidden])'), null, { timeout: 6000 }).catch(() => {});
  st = await state();
  check(st.pressed === 'true' && st.tag && st.recording, `voltou a gravar sozinho (${JSON.stringify(st)})`);
  // Desligar o da transmissão: para.
  await tile.hover(); await tile.locator('.replay-tile-btn').click(); await sleep(300);
  st = await state();
  check(st.pressed === 'false' && !st.tag && !st.recording && !st.clipBtn, `desligou a da transmissão: parou (${JSON.stringify(st)})`);

  // ---------- parte 3: no app da Ana ----------
  const clipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-clipdir-'));
  const printDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-printdir-'));
  // As janelas de escolher pasta e do aviso, de mentira (o aviso guarda o texto).
  await app.evaluate(({ dialog }, dirs) => {
    globalThis.__nextFolder = dirs.clip;
    globalThis.__warnings = [];
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [globalThis.__nextFolder] });
    dialog.showMessageBox = async (_w, opts) => { globalThis.__warnings.push(opts.message); return { response: 0 }; };
    dialog.showSaveDialog = async () => { globalThis.__saveAsked = (globalThis.__saveAsked || 0) + 1; return { canceled: true }; };
  }, { clip: clipDir });
  // Sem pasta, o print não sai: avisa e abre as Configurações em Clipes e prints.
  await win.evaluate(() => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs') && !x.hidden); t?.querySelector('.shot-btn')?.click(); });
  await sleep(1500);
  check(await win.evaluate(() => (() => { const els = [...document.querySelectorAll('#notices .notice:not(.is-leaving)')].sort((a, b) => b._notice.seq - a._notice.seq); return els[0]?.querySelector('.notice-text')?.textContent || ''; })()) === 'Escolha a pasta dos prints em Configurações › Clipes e prints.', `sem pasta: não salva e avisa (${await win.evaluate(() => (() => { const els = [...document.querySelectorAll('#notices .notice:not(.is-leaving)')].sort((a, b) => b._notice.seq - a._notice.seq); return els[0]?.querySelector('.notice-text')?.textContent || ''; })())})`);
  let panel = await appSettings(app, win, 'clips');
  check(!(await app.evaluate(() => globalThis.__saveAsked)), 'e não pergunta onde salvar');
  // Replay pelo servidor: sai na qualidade original e a memória é a do servidor.
  check(await panel.inputValue('#clip-seconds') === '30' && !(await panel.isVisible('#clip-quality')) && !(await panel.isVisible('#clip-memory')), 'Configurações › Clipes: 30 s, sem qualidade nem memória (o replay é pelo servidor)');
  check(await panel.textContent('#clip-dir') === 'Escolha uma pasta para salvar os clipes.', `sem pasta: pede para escolher (${await panel.textContent('#clip-dir')})`);
  check(/^Quem está na sala vê na Galeria/.test(await panel.textContent('#folders-card .hint')), 'o cartão das pastas avisa que a sala vê');
  await panel.selectOption('#clip-seconds', '15'); await sleep(300);
  check((await win.evaluate(() => JSON.parse(localStorage.getItem('wss-replay')))).seconds === 15, 'duração trocada para 15 s');
  await panel.click('#clip-dir-choose'); await sleep(300);
  check(await panel.textContent('#clip-dir') === clipDir, `pasta dos clipes escolhida (${await panel.textContent('#clip-dir')})`);
  const warned = await app.evaluate(() => globalThis.__warnings.slice());
  check(warned.length === 1 && /poderá ser visto por quem estiver na sala, na Galeria/.test(warned[0]), `antes de escolher, o aviso de que a sala vê (${warned[0]})`);
  await app.evaluate(({}, dir) => { globalThis.__nextFolder = dir; }, printDir);
  await panel.click('#print-dir-choose'); await sleep(300);
  check(await panel.textContent('#print-dir') === printDir, 'pasta dos prints escolhida');
  const cfg = JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8'));
  check(cfg.captureDirs?.clip === clipDir && cfg.captureDirs?.print === printDir, 'as pastas ficam salvas no app');
  // Os atalhos globais novos, sem tecla por padrão.
  await panel.click('#tab-shortcuts'); await sleep(300);
  const globals = await panel.evaluate(() => [...document.querySelectorAll('#global-shortcuts .key-row')].map((r) => r.textContent));
  check(globals.some((t) => t.includes('Salvar todos os clipes')) && globals.some((t) => t.includes('Salvar o clipe da minha tela')), 'Atalhos globais: salvar todos e salvar a minha tela');
  const binds = await panel.evaluate(() => window.desktopSettings.readShortcuts().then((v) => v.entries.filter((e) => /^clip/.test(e.id)).map((e) => `${e.id}:${e.binding}:${e.status}`)));
  check(binds.join() === 'clipAll:null:off,clipOwn:null:off', `sem tecla por padrão (${binds})`);
  const reg = await panel.evaluate(() => window.desktopSettings.shortcutAction({ type: 'set', id: 'clipAll', binding: 'Ctrl+Alt+KeyK' }).then((v) => v.entries.find((e) => e.id === 'clipAll').status));
  check(reg === 'registered', `com tecla, registra no sistema na hora, sem estar na voz nem transmitindo (${reg})`);
  await panel.evaluate(() => window.desktopSettings.shortcutAction({ type: 'set', id: 'clipAll', binding: null }));
  await panel.keyboard.press('Escape'); await sleep(500);
  // Print na pasta escolhida (da prévia da própria transmissão).
  await win.evaluate(() => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs') && !x.hidden); t?.querySelector('.shot-btn')?.click(); });
  await sleep(1500);
  const prints = fs.readdirSync(printDir);
  check(prints.length === 1 && prints[0].endsWith('.png'), `print salvo na pasta, sem perguntar (${prints})`);
  // A própria tela: Replay + minha tela, com a prévia fechada.
  await win.click('#btn-replay');
  await win.click('label:has(#replay-on)');
  await win.click('label:has(#replay-own)');
  await win.keyboard.press('Escape');
  await win.evaluate(() => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs') && !x.hidden); t?.querySelector('.close-btn')?.click(); });
  await sleep(1000);
  check(await win.evaluate(() => ![...document.querySelectorAll('.tile')].some((x) => x.querySelector('.tag-obs') && !x.hidden)), 'prévia da Ana fechada');
  await win.waitForFunction(() => document.getElementById('btn-replay').classList.contains('is-recording'), null, { timeout: 8000 }).catch(() => {});
  check(await win.evaluate(() => document.getElementById('btn-replay').classList.contains('is-recording')), 'gravando a própria tela mesmo sem a prévia');
  await sleep(6000);
  // O atalho global apertado (a tecla de verdade não dá para apertar aqui): o mesmo aviso que ele manda à sala.
  const send = (type) => app.evaluate(({ BrowserWindow }, t) => {
    BrowserWindow.getAllWindows().find((w) => /^http[^?#]*\/$/.test(w.webContents.getURL())).webContents.send('desktop:clip-key', { type: t });
  }, type);
  // A Galeria aberta na sua pasta: o clipe aparece na hora, cinza, com quanto já chegou, e
  // vira o clipe de verdade quando termina (com a rede lenta, para dar tempo de ver).
  const gw = await galleryPage(app, () => win.click('#btn-gallery'));
  gw.on('pageerror', (e) => errors.push(`galeria da Ana: ${e.message}`));
  await gw.waitForSelector('.gallery-page .gallery-body', { timeout: 10000 }).catch(() => {});
  await sleep(800);
  // Quem baixa é o app, não a página: o clipe chega a ele em seis pedaços, um a cada 300 ms.
  await app.evaluate(({ BrowserWindow }) => {
    const { session } = BrowserWindow.getAllWindows().find((w) => /^http[^?#]*\/$/.test(w.webContents.getURL())).webContents, real = session.fetch.bind(session);
    session.fetch = async (url, options) => {
      const res = await real(url, options); if (!/\/replay\//.test(String(url))) return res;
      const all = new Uint8Array(await res.arrayBuffer()), size = Math.ceil(all.length / 6); let at = 0;
      return new Response(new ReadableStream({ async pull(c) { await new Promise((done) => setTimeout(done, 300)); if (at >= all.length) return c.close(); c.enqueue(all.slice(at, at + size)); at += size; } }), { status: res.status });
    };
    globalThis.fastAgain = () => { session.fetch = real; };
  });
  await gw.evaluate(() => {
    window.__incoming = [];
    new MutationObserver(() => {
      const c = document.querySelector('.gallery-item.is-incoming');
      if (!c) return;
      const img = c.querySelector('.gallery-thumb img');
      window.__incoming.push({ pct: Number(c.getAttribute('aria-valuenow')), badge: c.querySelector('.gallery-badge').textContent, bar: c.querySelector('.gallery-progress > span').style.width,
        gray: img ? getComputedStyle(img).filter.includes('grayscale') : null, button: c.tagName === 'BUTTON' });
    }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await send('own');
  await gw.waitForFunction(() => window.__incoming.length && !document.querySelector('.gallery-item.is-incoming'), null, { timeout: 30000 }).catch(() => {});
  await app.evaluate(() => globalThis.fastAgain());
  await sleep(800);
  const inc = await gw.evaluate(() => window.__incoming);
  const incPcts = [...new Set(inc.map((x) => x.pct))];
  check(inc.length && inc[0].pct === 0 && inc.every((x) => !x.button && x.badge === `${x.pct}%` && x.bar === `${x.pct}%`), `Galeria: o clipe aparece na hora, sem abrir, com a barrinha (${incPcts.join(' ')})`);
  check(incPcts.length >= 3 && incPcts.every((v, i) => !i || v > incPcts[i - 1]), 'a barrinha anda conforme chega');
  check(inc.every((x) => x.gray !== false), 'cinza: o quadro da hora que apertou ou, sem a prévia, o ícone');
  const after = await gw.evaluate(() => ({ incoming: document.querySelectorAll('.gallery-item.is-incoming').length, clips: document.querySelectorAll('.gallery-item.is-clip:not(.is-incoming)').length, first: document.querySelector('.gallery-item')?.tagName }));
  check(after.incoming === 0 && after.clips === 1 && after.first === 'BUTTON', `pronto: vira o clipe de verdade, que abre (${JSON.stringify(after)})`);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((b) => /\/gallery\.html/.test(b.webContents.getURL()))?.close()).catch(() => {});
  console.log('aviso da Ana:', await win.evaluate(() => (() => { const els = [...document.querySelectorAll('#notices .notice:not(.is-leaving)')].sort((a, b) => b._notice.seq - a._notice.seq); return els[0]?.querySelector('.notice-text')?.textContent || ''; })()));
  let clips = fs.readdirSync(clipDir);
  check(clips.length === 1 && /^Jogo de teste[^_]*_/.test(clips[0]) && clips[0].includes(`_${ana}_`) && clips[0].endsWith('.mp4'), `atalho "minha tela": salvo na pasta, sem perguntar (${clips})`);
  if (clips[0]) {
    const own = fs.readFileSync(path.join(clipDir, clips[0]));
    check(wholeMp4(own), 'o clipe da própria tela é um MP4 inteiro, com índice');
    const ownPlay = await playable(bia, own);
    check(ownPlay.ok && ownPlay.seek, `e toca (${JSON.stringify(ownPlay)})`);
  }
  await send('all');
  await sleep(2000);
  clips = fs.readdirSync(clipDir);
  check(clips.length === 2, `atalho "salvar todos": mais um na pasta (${clips})`);
  // Com a pasta ligada: o nome do que a Ana transmite, "Jogo de teste_07-12-26_10-42".
  panel = await appSettings(app, win, 'clips');
  check(await panel.isVisible('#pref-clip-game-folder') && !(await panel.isChecked('#pref-clip-game-folder')), 'Clipes e prints: pasta com o nome do jogo, desligada');
  await panel.locator('label:has(#pref-clip-game-folder)').click(); await sleep(300);
  await panel.keyboard.press('Escape'); await sleep(500);
  await send('all');
  await sleep(2000);
  console.log('aviso da Ana:', await win.evaluate(() => (() => { const els = [...document.querySelectorAll('#notices .notice:not(.is-leaving)')].sort((a, b) => b._notice.seq - a._notice.seq); return els[0]?.querySelector('.notice-text')?.textContent || ''; })()));
  const gameDir = fs.readdirSync(clipDir).find((c) => /^Jogo de teste.*_\d{2}-\d{2}-\d{2}_\d{2}-\d{2}$/.test(c));
  const inGame = gameDir ? fs.readdirSync(path.join(clipDir, gameDir)) : [];
  check(gameDir && inGame.length === 1 && inGame[0].endsWith('.mp4') && fs.readdirSync(clipDir).length === 3, `"salvar todos": numa pasta com o nome do que a Ana transmite (${gameDir}: ${inGame})`);
  check(!(await app.evaluate(() => globalThis.__saveAsked)), 'nunca perguntou onde salvar');

  // ---------- parte 4: a própria tela no navegador ----------
  const carlaCtx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  await carlaCtx.addInitScript(require('./fake-capture.js'));
  const carla = await carlaCtx.newPage();
  carla.on('pageerror', (e) => errors.push(`carla: ${e.message}`));
  await carla.goto(`${BASE}/`);
  await carla.fill('#nick', `Carla${Date.now() % 1000}`); await carla.click('#login-btn');
  await carla.waitForSelector('#app:not([hidden])');
  await carla.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
  await carla.click('#btn-share');
  await carla.waitForSelector('.tile-self', { timeout: 10000 });
  await carla.click('#btn-replay');
  await carla.click('label:has(#replay-on)');
  await carla.click('label:has(#replay-own)');
  await carla.keyboard.press('Escape');
  // Replay pelo servidor: a captura do navegador vai direto de PC para PC e não passa por ele.
  await sleep(3000);
  check(!(await carla.isVisible('.tile-self .tile-bar .tag-replay')) && !(await carla.evaluate(() => document.getElementById('btn-replay').classList.contains('is-recording'))),
    'no navegador: a própria tela pela captura do navegador não grava pelo servidor');
  await carla.click('#btn-replay');
  check(await carla.isDisabled('#replay-save-all'), '"Salvar todos" fica desligado sem nada gravando');
  await carla.keyboard.press('Escape');

  await other.close();
  await browser.close();
  await app.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

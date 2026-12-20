// A voz da chamada nos clipes. A Ana transmite pelo app (captura de jogo de mentira) e grava o
// replay da própria tela. Primeiro fora da chamada, com um microfone que apita: o clipe da tela
// dela sai com o microfone dela, na hora certa. Depois a Bia, no navegador, entra na chamada com um microfone de mentira que
// apita em horas conhecidas. A Ana salva o clipe da tela dela: uma pasta com o nome do clipe, o
// MP4 e o WAV da voz dentro, com a mesma duração; cada apito cai no WAV na hora certa em
// relação ao começo do vídeo. No "Salvar todos", a pasta do momento com a do clipe dentro. E a
// Bia desliga "voz nos clipes": o próximo clipe da Ana sai sem a voz dela.
// Precisa do servidor com o MediaMTX (sh obs-env.sh) e do ffprobe.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://localhost:3002';
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// O microfone da Bia: um tom de 1 kHz que apita 100 ms, em intervalos irregulares (para cada
// apito no WAV ter um par só), e guarda a hora (ms, como Date.now) de cada um.
const FAKE_MIC = () => {
  window.__beeps = [];
  const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  window.__originalMic = original;
  navigator.mediaDevices.getUserMedia = async (c) => {
    if (!c || !c.audio || c.video) return original(c);
    const ctx = new AudioContext({ sampleRate: 48000 });
    ctx.resume().catch(() => {});
    const dest = ctx.createMediaStreamDestination();
    const osc = ctx.createOscillator(); osc.frequency.value = 1000;
    const gain = ctx.createGain(); gain.gain.value = 0;
    osc.connect(gain).connect(dest); osc.start();
    const gaps = [0.65, 0.9, 0.75, 1.05, 0.8];
    let next = ctx.currentTime + 1; let i = 0;
    setInterval(() => {
      while (next < ctx.currentTime + 2) {
        gain.gain.setValueAtTime(0.8, next); gain.gain.setValueAtTime(0, next + 0.1);
        window.__beeps.push(performance.timeOrigin + performance.now() + (next - ctx.currentTime) * 1000);
        next += gaps[i++ % gaps.length];
      }
    }, 200);
    return dest.stream;
  };
};

// WAV: { rate, samples: Int16Array, comment }.
function readWav(file) {
  const b = fs.readFileSync(file);
  let rate = 0; let samples = null; let comment = '';
  for (let at = 12; at + 8 <= b.length;) {
    const id = b.toString('latin1', at, at + 4); const size = b.readUInt32LE(at + 4); const body = at + 8;
    if (id === 'fmt ') rate = b.readUInt32LE(body + 4);
    if (id === 'data') samples = new Int16Array(b.buffer.slice(b.byteOffset + body, b.byteOffset + body + size));
    if (id === 'LIST') comment = b.toString('utf8', body, body + size);
    at = body + size + (size % 2);
  }
  return { rate, samples, comment };
}
// Onde cada apito começa (s): a primeira amostra forte depois de pelo menos 150 ms quietos.
function onsets({ rate, samples }) {
  const out = []; let quiet = 0;
  for (let i = 0; i < samples.length; i += 1) {
    if (Math.abs(samples[i]) > 4000) { if (quiet >= rate * 0.15) out.push(i / rate); quiet = 0; } else quiet += 1;
  }
  return out;
}
const duration = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());
// As pastas com um MP4 de mesmo nome (a pasta de um clipe com voz), em até dois níveis.
function clipFolders(dir) {
  const out = [];
  for (const a of fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    const p = path.join(dir, a.name);
    if (fs.existsSync(path.join(p, `${a.name}.mp4`))) out.push({ moment: '', dir: p, name: a.name });
    else for (const b of fs.readdirSync(p, { withFileTypes: true }).filter((e) => e.isDirectory())) {
      if (fs.existsSync(path.join(p, b.name, `${b.name}.mp4`))) out.push({ moment: a.name, dir: path.join(p, b.name), name: b.name });
    }
  }
  return out;
}

(async () => {
  const errors = [];
  const cleanup = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream'] });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-voiceclip-'));
  const clipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-voiceclip-out-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version, captureDirs: { clip: clipDir } }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE, WSS_FAKE_WINDOW_AUDIO: '1',
      WSS_FAKE_GAME_CAPTURE: `${ROOT}/test/helpers/fake-game-worker.cjs`, WSS_FAKE_GAME_H264: H264, WSS_FAKE_GAMES: 'Jogo de teste' } });
  try {
    // O "jogo": uma janela de verdade com o título que o app procura.
    const other = await chromium.launch({ headless: false, args: ['--no-proxy-server'] });
    cleanup.push(() => other.close());
    const gamePage = await (await other.newContext()).newPage();
    await gamePage.setContent('<title>Jogo de teste</title><body style="background:#36a">jogo</body>');
    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', `Ana${Date.now() % 1000}`); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])'); await sleep(1200);
    await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    // O microfone da Ana apita (antes de transmitir: o gravador abre o microfone ao começar).
    await win.evaluate(FAKE_MIC);
    // A Ana transmite o jogo e grava o replay da própria tela.
    const pickerP = app.waitForEvent('window');
    await win.click('#btn-share');
    const picker = await pickerP;
    await picker.waitForSelector('.group[data-kind="game"] .source', { timeout: 20000 });
    await picker.locator('.group[data-kind="game"] .source', { hasText: 'Jogo de teste' }).click();
    await picker.click('#share');
    await sleep(2500);
    await win.click('#btn-replay');
    await win.click('label:has(#replay-on)');
    await win.click('label:has(#replay-own)');
    await win.keyboard.press('Escape');
    await win.waitForFunction(() => document.getElementById('btn-replay').classList.contains('is-recording'), null, { timeout: 10000 }).catch(() => {});
    check(await win.evaluate(() => document.getElementById('btn-replay').classList.contains('is-recording')), 'a Ana grava o replay da própria tela');
    // O atalho global "salvar o clipe da minha tela", como o app manda à sala.
    const send = (type) => app.evaluate(({ BrowserWindow }, t) => {
      BrowserWindow.getAllWindows().find((w) => /^http[^?#]*\/$/.test(w.webContents.getURL())).webContents.send('desktop:clip-key', { type: t });
    }, type);
    // Cada apito no WAV, na hora do relógio, contra a hora em que apitou: { found, median, spread }.
    const sync = (voz, beeps) => {
      const start = Date.parse((/Início do vídeo: (\S+Z)/.exec(voz.comment) || [])[1]);
      const found = onsets(voz).map((t) => start + t * 1000);
      const delays = found.map((at) => { const near = beeps.reduce((best, b) => (Math.abs(b - at) < Math.abs(best - at) ? b : best), Infinity); return at - near; });
      const sorted = [...delays].sort((a, b) => a - b);
      return { start, found: found.length, median: sorted[sorted.length >> 1], spread: sorted.length ? sorted.at(-1) - sorted[0] : Infinity, min: sorted[0], max: sorted.at(-1) };
    };

    // ---------- fora da chamada: o clipe da tela da Ana sai com o microfone dela ----------
    await sleep(9000);
    const solo = await win.evaluate(() => window.__beeps.length);
    check(solo > 5, `a Ana fora da chamada, com o microfone apitando (${solo} apitos)`);
    await send('own');
    for (let i = 0; i < 40 && !clipFolders(clipDir).length; i += 1) await sleep(500);
    await sleep(1000);
    const soloFolder = clipFolders(clipDir)[0];
    const soloFiles = soloFolder ? fs.readdirSync(soloFolder.dir).sort() : [];
    check(soloFolder && soloFiles.join() === `${soloFolder.name}.mp4,${soloFolder.name}_voz.wav`, `fora da chamada, o clipe da tela dela sai com a voz (${soloFiles})`);
    if (soloFolder) {
      const voz = readWav(path.join(soloFolder.dir, `${soloFolder.name}_voz.wav`));
      const r = sync(voz, await win.evaluate(() => window.__beeps.slice()));
      console.log(`  apitos da Ana no WAV: ${r.found}; atraso: mediana ${Math.round(r.median)} ms, de ${Math.round(r.min)} a ${Math.round(r.max)} ms`);
      check(r.found >= 5 && Math.abs(r.median) < 50 && r.spread < 60, 'o microfone dela na hora certa, contado do começo do vídeo');
      // Tira da pasta, para o resto do teste começar do zero.
      fs.renameSync(soloFolder.dir, path.join(os.tmpdir(), `${path.basename(soloFolder.dir)}-${Date.now()}`));
    }
    // Para a chamada, o microfone dela volta a ser o normal (sem apitos). Os apitos dela até
    // aqui ainda estão nos últimos segundos do replay: contam junto com os da Bia.
    await win.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__originalMic; });
    const joinedAt = Date.now();

    // As duas na chamada; a Bia com o microfone que apita.
    await win.click('#btn-voice');
    const bctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await bctx.addInitScript(FAKE_MIC);
    const bia = await bctx.newPage();
    bia.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
    await bia.goto(`${BASE}/`);
    await bia.fill('#nick', `Bia${Date.now() % 1000}`); await bia.click('#login-btn');
    await bia.waitForSelector('#app:not([hidden])');
    await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await bia.click('#btn-voice');
    await sleep(12000);
    const beeps1 = await bia.evaluate(() => window.__beeps.length);
    check(beeps1 > 5, `a Bia está apitando na chamada (${beeps1} apitos)`);
    await send('own');
    for (let i = 0; i < 40 && !clipFolders(clipDir).length; i += 1) await sleep(500);
    await sleep(1000);
    const first = clipFolders(clipDir);
    check(first.length === 1 && first[0].moment === '', `o clipe vai numa pasta com o nome dele, na raiz (${first.map((f) => f.name)})`);
    const folder = first[0];
    const files = folder ? fs.readdirSync(folder.dir).sort() : [];
    check(folder && files.join() === `${folder.name}.mp4,${folder.name}_voz.wav`, `dentro, o vídeo e a voz (${files})`);
    if (folder) {
      const mp4 = path.join(folder.dir, `${folder.name}.mp4`);
      const voz = readWav(path.join(folder.dir, `${folder.name}_voz.wav`));
      const vDur = duration(mp4); const aDur = voz.samples.length / voz.rate;
      check(voz.rate === 48000 && Math.abs(vDur - aDur) < 0.1, `mesma duração: vídeo ${vDur.toFixed(3)} s, voz ${aDur.toFixed(3)} s`);
      const start = Date.parse((/Início do vídeo: (\S+Z)/.exec(voz.comment) || [])[1]);
      check(Number.isFinite(start), `o início do vídeo no comentário do WAV (${new Date(start).toISOString()})`);
      // Cada apito no WAV, na hora do relógio, contra a hora em que a Bia apitou.
      const anaBeeps = await win.evaluate((until) => window.__beeps.filter((t) => t < until), joinedAt + 3000);
      const biaBeeps = await bia.evaluate(() => window.__beeps.slice());
      const nearest = (list, at) => list.reduce((best, b) => (Math.abs(b - at) < Math.abs(best - at) ? b : best), Infinity);
      // Os apitos da Bia; os da Ana (de antes de entrar) contam à parte.
      const found = onsets(voz).map((t) => start + t * 1000).filter((at) => Math.abs(nearest(biaBeeps, at) - at) <= Math.abs(nearest(anaBeeps, at) - at));
      const anaAt = onsets(voz).map((t) => start + t * 1000).filter((at) => !found.includes(at)).map((at) => Math.round(at - nearest(anaBeeps, at)));
      if (anaAt.length) {
        console.log(`  apitos da Ana, de antes da chamada, no mesmo clipe: ${anaAt.length}, atraso ${anaAt.join(', ')} ms`);
        check(anaAt.every((d) => Math.abs(d) < 60), 'o microfone dela de antes da chamada continua perto da hora certa');
      }
      const delays = found.map((at) => at - nearest(biaBeeps, at));
      const sorted = [...delays].sort((a, b) => a - b);
      const median = sorted[sorted.length >> 1];
      console.log(`  apitos no WAV: ${found.length}; atraso da voz em relação à hora do apito: mediana ${Math.round(median)} ms, de ${Math.round(sorted[0])} a ${Math.round(sorted.at(-1))} ms`);
      check(found.length >= 5, 'os apitos da Bia estão no WAV');
      check(Math.abs(median) < 50 && sorted.at(-1) - sorted[0] < 60, 'cada apito cai na hora em que a Bia apitou, contado do começo do vídeo, sem escorregar ao longo do clipe');
    }
    // "Salvar todos": a pasta do momento, com a do clipe dentro.
    await send('all');
    for (let i = 0; i < 40 && !clipFolders(clipDir).some((f) => f.moment); i += 1) await sleep(500);
    await sleep(1000);
    const group = clipFolders(clipDir).filter((f) => f.moment);
    check(group.length === 1 && fs.existsSync(path.join(group[0].dir, `${group[0].name}_voz.wav`)), `Salvar todos: pasta do momento com a do clipe e a voz dentro (${group.map((g) => `${g.moment}/${g.name}`)})`);
    // A Galeria vê os dois clipes com voz, cada um no lugar certo.
    const list = await win.evaluate(() => window.wssDesktop.galleryList().then((r) => (r.items || r).filter((i) => i.kind === 'clip').map((i) => ({ name: i.name, folder: i.folder, voice: i.voice }))));
    check(list.length === 2 && list.every((i) => i.voice) && list.filter((i) => i.folder).length === 1, `a Galeria acha os dois, com voz (${JSON.stringify(list)})`);
    // A Bia não quer a voz dela nos clipes dos outros: o próximo clipe da Ana sai sem.
    const off = await bia.evaluate(() => window.wssRoomSettings.action({ type: 'prefs-set', prefs: { voiceInClips: false } }));
    check(off?.ok && off.prefs.voiceInClips === false, 'a Bia desliga "voz nos clipes dos outros"');
    await sleep(7000);
    const before = new Set(clipFolders(clipDir).map((f) => f.dir));
    await send('own');
    for (let i = 0; i < 40 && !fs.readdirSync(clipDir).some((n) => n.endsWith('.mp4')) && clipFolders(clipDir).every((f) => before.has(f.dir)); i += 1) await sleep(500);
    await sleep(1000);
    const loose = fs.readdirSync(clipDir).filter((n) => n.endsWith('.mp4'));
    const newVoice = clipFolders(clipDir).filter((f) => !before.has(f.dir));
    if (newVoice.length) {
      const voz = readWav(path.join(newVoice[0].dir, `${newVoice[0].name}_voz.wav`));
      const tail = voz.samples.subarray(Math.max(0, voz.samples.length - 2 * voz.rate));
      check(onsets({ rate: voz.rate, samples: tail }).length === 0, 'sem a voz da Bia nos últimos segundos do clipe');
    } else check(loose.length === 1, `sem voz nenhuma, o clipe sai solto como antes (${loose})`);
  } finally {
    await Promise.race([app.close(), sleep(5000)]);
    await browser.close();
    for (const f of cleanup) await f().catch(() => {});
  }
  // O app baixa o clipe direto para a pasta (.part) e só depois move: nada pela metade fica lá.
  const parts = fs.readdirSync(clipDir, { recursive: true }).filter((n) => String(n).endsWith('.part'));
  check(!parts.length, `nenhum arquivo pela metade na pasta dos clipes (${parts.join(', ')})`);
  check(!errors.length, `sem erros nas páginas (${errors.join(' | ')})`);
  console.log(failures ? `\n${failures} falha(s)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

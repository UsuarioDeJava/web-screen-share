// A voz da chamada nos clipes. A Ana transmite pelo app (captura de jogo de mentira) e grava o
// replay da própria tela. Primeiro fora da chamada, com um microfone que apita: o clipe da tela
// dela sai com o microfone dela, na hora certa. Depois a Bia, no navegador, entra na chamada com um microfone de mentira que
// apita em horas conhecidas. A Ana salva o clipe da tela dela: uma pasta com o nome do clipe, o
// MP4 e um WAV por pessoa dentro, com a mesma duração; cada apito cai no WAV de quem apitou, na hora
// certa em relação ao começo do vídeo. Um bot toca música na chamada o tempo todo: não entra em
// nenhum. No "Salvar todos", a pasta do momento com a do clipe dentro. E a Bia desliga "voz nos
// clipes": o próximo clipe da Ana sai sem a voz dela.
// Precisa do servidor com o MediaMTX e a senha do painel (ADMIN_PASSWORD=admin sh obs-env.sh), do ffprobe e do ffmpeg.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { WssBot } = require('../../../bots/wss-bot.js');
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
// O bot de música: entra na chamada e toca um tom sem parar.
async function musicBot() {
  const login = await fetch(`${BASE}/admin/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1' }, body: JSON.stringify({ password: process.env.ADMIN_PASSWORD || 'admin' }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  const made = await (await fetch(`${BASE}/admin/api/bot-create`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1', Cookie: cookie }, body: JSON.stringify({ name: `DJ${Date.now() % 1000}` }) })).json();
  if (!made.token) throw Error(`bot: ${JSON.stringify(made)}`);
  const bot = new WssBot({ server: BASE, token: made.token }); bot.on('error', () => {}); await bot.connect();
  const { port, payloadType } = await bot.joinVoice();
  const player = spawn('ffmpeg', ['-v', 'error', '-re', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-af', 'volume=4', '-ac', '2', '-c:a', 'libopus', '-b:a', '96k', '-payload_type', String(payloadType), '-f', 'rtp', `rtp://127.0.0.1:${port}?pkt_size=1200`], { stdio: 'ignore' });
  return async () => { player.kill('SIGKILL'); await bot.close(); };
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
    const ana = `Ana${Date.now() % 1000}`, biaName = `Bia${Date.now() % 1000}`;
    await win.fill('#nick', ana); await win.click('#login-btn');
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
    // skip: sem o primeiro, quando a conexão pode ter aberto no meio dele.
    const sync = (voz, beeps, skip = 0) => {
      const start = Date.parse((/Início do vídeo: (\S+Z)/.exec(voz.comment) || [])[1]);
      const found = onsets(voz).map((t) => start + t * 1000).slice(skip);
      const delays = found.map((at) => { const near = beeps.reduce((best, b) => (Math.abs(b - at) < Math.abs(best - at) ? b : best), Infinity); return at - near; });
      const sorted = [...delays].sort((a, b) => a - b);
      if (process.env.TRACE) console.log('  ', delays.map((d, i) => `${((found[i] - start) / 1000).toFixed(1)}s:${Math.round(d)}`).join(' '));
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
    check(soloFolder && soloFiles.join() === `${soloFolder.name}.mp4,${soloFolder.name}_voz_${ana}.wav`, `fora da chamada, o clipe da tela dela sai com a voz (${soloFiles})`);
    if (soloFolder) {
      const voz = readWav(path.join(soloFolder.dir, `${soloFolder.name}_voz_${ana}.wav`));
      check(voz.comment.includes(ana), 'com o nome dela dentro do arquivo');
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
    await bia.fill('#nick', biaName); await bia.click('#login-btn');
    await bia.waitForSelector('#app:not([hidden])');
    await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await bia.click('#btn-voice');
    cleanup.push(await musicBot());
    await bia.click('#btn-replay'); await bia.click('label:has(#replay-on)'); await bia.keyboard.press('Escape');
    await bia.locator('.tile').first().hover(); await bia.locator('.tile .replay-tile-btn').first().click(); // a Bia grava também, no navegador
    const hears = await win.waitForFunction(() => [...document.querySelectorAll('audio')].filter((a) => a.srcObject?.getAudioTracks().length && !a.paused).length >= 2, null, { timeout: 15000 }).then(() => true, () => false);
    check(hears, 'na chamada, a Ana ouve a Bia e o bot de música');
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
    check(folder && files.join() === `${folder.name}.mp4,${folder.name}_voz_${ana}.wav,${folder.name}_voz_${biaName}.wav`, `dentro, o vídeo e um arquivo por pessoa, sem o bot (${files})`);
    if (folder) {
      const mp4 = path.join(folder.dir, `${folder.name}.mp4`);
      const [anaVoz, voz] = [ana, biaName].map((n) => readWav(path.join(folder.dir, `${folder.name}_voz_${n}.wav`)));
      const vDur = duration(mp4), durs = [anaVoz, voz].map((v) => v.samples.length / v.rate);
      check([anaVoz, voz].every((v) => v.rate === 48000) && durs.every((d) => Math.abs(vDur - d) < 0.1), `mesma duração: vídeo ${vDur.toFixed(3)} s, vozes ${durs.map((d) => d.toFixed(3))} s`);
      const start = Date.parse((/Início do vídeo: (\S+Z)/.exec(voz.comment) || [])[1]);
      check(Number.isFinite(start), `o início do vídeo no comentário do WAV (${new Date(start).toISOString()})`);
      // Cada apito no WAV de cada uma, na hora do relógio, contra a hora em que ela apitou.
      const anaBeeps = await win.evaluate((until) => window.__beeps.filter((t) => t < until), joinedAt + 3000), biaBeeps = await bia.evaluate(() => window.__beeps.slice());
      const line = (r) => `mediana ${Math.round(r.median)} ms, de ${Math.round(r.min)} a ${Math.round(r.max)} ms`;
      const before = sync(anaVoz, anaBeeps), r = sync(voz, biaBeeps, 1);
      if (before.found) check(before.spread < 120 && Math.abs(before.median) < 60, `no da Ana, os apitos de antes da chamada, na hora certa (${before.found}: ${line(before)})`);
      check(r.found >= 5, `no da Bia, os apitos dela (${r.found}: ${line(r)})`);
      check(Math.abs(r.median) < 50 && r.spread < 60, 'cada apito cai na hora em que a Bia apitou, contado do começo do vídeo, sem escorregar ao longo do clipe');
      // Entre um apito e outro, silêncio: nem o bot, nem a outra pessoa.
      const quiet = (v) => { let n = 0, loud = 0; for (let i = 0; i < v.samples.length; i += 480) { let peak = 0; for (let k = i; k < Math.min(v.samples.length, i + 480); k += 1) peak = Math.max(peak, Math.abs(v.samples[k])); n += 1; if (peak > 600) loud += 1; } return loud / n; };
      const busy = [anaVoz, voz].map(quiet); check(busy[1] < 0.35, `e nada da música do bot nem da outra pessoa (${busy.map((b) => `${Math.round(b * 100)}%`)} do tempo com som)`);
    }
    // "Salvar todos": a pasta do momento, com a do clipe dentro.
    await send('all');
    for (let i = 0; i < 40 && !clipFolders(clipDir).some((f) => f.moment); i += 1) await sleep(500);
    await sleep(1000);
    const group = clipFolders(clipDir).filter((f) => f.moment);
    check(group.length === 1 && fs.existsSync(path.join(group[0].dir, `${group[0].name}_voz_${biaName}.wav`)), `Salvar todos: pasta do momento com a do clipe e a voz dentro (${group.map((g) => `${g.moment}/${g.name}`)})`);
    // A Galeria vê os dois clipes com voz, cada um no lugar certo.
    const list = await win.evaluate(() => window.wssDesktop.galleryList().then((r) => (r.items || r).filter((i) => i.kind === 'clip').map((i) => ({ name: i.name, folder: i.folder, voice: i.voice, voices: i.voices }))));
    check(list.length === 2 && list.every((i) => i.voice && i.voices.includes(biaName) && !i.voices.some((n) => /^DJ/.test(n))) && list.filter((i) => i.folder).length === 1, `a Galeria acha os dois, com voz (${JSON.stringify(list)})`);
    // No navegador, os mesmos arquivos, baixados um a um: o vídeo e um WAV por pessoa, sem o bot.
    const got = []; bia.on('download', (d) => got.push(d)); await bia.locator('.tile').first().hover(); await bia.locator('.tile .clip-btn').first().click();
    for (let i = 0; i < 40 && got.length < 2; i += 1) await sleep(250); await sleep(800);
    const webNames = got.map((d) => d.suggestedFilename()), webVoice = got.find((d) => d.suggestedFilename().endsWith(`_voz_${biaName}.wav`));
    check(Boolean(webVoice) && webNames.filter((n) => n.endsWith('.mp4')).length === 1 && webNames.every((n) => n.endsWith('.mp4') || n.endsWith(`_voz_${ana}.wav`) || n.endsWith(`_voz_${biaName}.wav`)), `no navegador, o vídeo e um arquivo por pessoa, sem o bot (${webNames.map((n) => n.split('_').slice(-2).join('_'))})`);
    if (webVoice) { const file = path.join(clipDir, '..', `${path.basename(clipDir)}-web.wav`); await webVoice.saveAs(file); const v = readWav(file); fs.rmSync(file); let loud = 0, n = 0; for (let i = 0; i < v.samples.length; i += 480) { n += 1; if (v.samples.subarray(i, i + 480).some((q) => Math.abs(q) > 600)) loud += 1; } check(onsets(v).length >= 5 && loud / n < 0.35, `com os apitos, sem a música do bot (${onsets(v).length}; ${Math.round((loud / n) * 100)}% do tempo com som)`); }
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
    const hers = newVoice.length && path.join(newVoice[0].dir, `${newVoice[0].name}_voz_${biaName}.wav`);
    if (hers && !fs.existsSync(hers)) check(true, 'sem o arquivo da voz da Bia');
    else if (hers) {
      const voz = readWav(hers), tail = voz.samples.subarray(Math.max(0, voz.samples.length - 2 * voz.rate));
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

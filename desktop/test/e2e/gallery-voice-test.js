// A voz da chamada na Galeria. A Ana (app) tem um clipe solto com voz e um momento do Salvar
// todos com dois clipes com voz (o app guardou o início de cada vídeo: o da Bia começa 1,5 s
// depois). Na Galeria da Ana: o clipe toca com a voz junto (tocar, pular, pausar, velocidade,
// desligar a voz). "Assistir juntos" no momento: os dois lado a lado no mesmo relógio, a voz
// uma vez só, o som do jogo de um por vez. E a Bia (navegador) assiste o clipe da Ana pela sala
// com a voz vindo do PC da Ana. Precisa do servidor (sh obs-env.sh) e do ffmpeg.
const { chromium, _electron: electron } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://localhost:3002';
const SHOTS = process.env.SHOTS || null;
const { wav } = require(path.resolve(ROOT, '..', 'public', 'js', 'voice-clip.js'));
const { createGallery } = require(path.join(ROOT, 'gallery.js'));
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

// Um MP4 de verdade (H.264 + AAC) com d segundos.
function mp4(file, d, hue) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=30,hue=h=${hue}`, '-f', 'lavfi', '-i', 'sine=frequency=300:sample_rate=48000',
    '-t', String(d), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', file]);
}
// A voz: d segundos de um tom baixo (dá para ver que toca, não que esteja certo).
const voice = (d) => Buffer.from(wav(new Int16Array(Math.round(d * 48000)).map((_, i) => Math.round(Math.sin(i / 20) * 3000)), 48000, { comment: 'Início do vídeo: 2026-12-15T14:00:01.000Z' }));

(async () => {
  const errors = [];
  const clipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-galvoz-'));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-galvoz-data-'));
  const moment = 'Fortnite_15-12-26_14-00';
  // people: um WAV por pessoa; sem ele, um só com todos (os clipes de antes).
  const put = (rel, d, hue, people = null) => {
    const dir = path.join(clipDir, path.dirname(rel));
    fs.mkdirSync(dir, { recursive: true });
    const abs = path.join(clipDir, rel);
    mp4(abs, d, hue);
    if (people) for (const n of people) fs.writeFileSync(abs.replace(/\.mp4$/, `_voz_${n}.wav`), voice(d)); else fs.writeFileSync(abs.replace(/\.mp4$/, '_voz.wav'), voice(d));
    return abs;
  };
  const cid = put('Cid_15-12-26_13-00-00/Cid_15-12-26_13-00-00.mp4', 5, 0);
  const ana = put(`${moment}/Ana_15-12-26_14-00-01/Ana_15-12-26_14-00-01.mp4`, 6, 90, ['Ana', 'Bia', 'Z_']);
  const bia = put(`${moment}/Bia_15-12-26_14-00-01/Bia_15-12-26_14-00-01.mp4`, 4, 200, ['Ana', 'Bia']);
  // Uma chamada cheia: dez vozes, mais do que as conexões que o navegador abre de uma vez com o servidor.
  const crowd = Array.from({ length: 10 }, (_, i) => `P${i}`); const eva = put('Eva_15-12-26_12-00-00/Eva_15-12-26_12-00-00.mp4', 40, 120, crowd);
  // O que o app guarda ao salvar: o início de cada vídeo (relógio do servidor).
  const g = createGallery({ dirs: () => ({ clip: clipDir, print: null }), dataDir: userData });
  const T0 = Date.parse('2026-12-15T14:00:01.000Z');
  g.record('clip', cid, { people: ['Cid'], seconds: 5 }); g.record('clip', eva, { people: ['Eva'], seconds: 40 });
  g.record('clip', ana, { game: 'Fortnite', people: ['Ana'], seconds: 6, start: T0, voices: ['Bia', 'Ana', 'Z_'].map((n) => ({ file: `Ana_15-12-26_14-00-01_voz_${n}.wav`, name: n === 'Z_' ? 'Zé?' : n })) });
  g.record('clip', bia, { game: 'Fortnite', people: ['Bia'], seconds: 4, start: T0 + 1500 });
  await sleep(600);
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version, captureDirs: { clip: clipDir } }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  try {
    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
    const nick = `Ana${Date.now() % 1000}`;
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', nick); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])'); await sleep(800);
    await win.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    const gw = await galleryPage(app, () => win.click('#btn-gallery'));
    gw.on('pageerror', (e) => errors.push(`galeria: ${e.message}`));
    await gw.setViewportSize({ width: 1280, height: 820 }).catch(() => {});
    await gw.waitForSelector('.gallery-item', { timeout: 15000 });
    // O áudio da voz não fica na página: o teste guarda o que o player criou.
    const spy = () => { const P = window.WssClipPlayer; window.WssClipPlayer = { ...P,
      create: (o) => { const p = P.create(o); window.__last = p; window.__lastVoice = p.voices()[0]; return p; },
      createGroup: (o) => { const p = P.createGroup(o); window.__lastGroup = p; Object.defineProperty(window, '__lastGroupVoice', { configurable: true, get: () => p.voices()[0] }); return p; } }; };
    await gw.evaluate(spy);

    // ---------- um clipe com a voz ----------
    await gw.locator('.gallery-item', { hasText: 'Cid' }).click();
    await gw.waitForSelector('.vp video', { timeout: 8000 });
    check(await gw.locator('.vp-voice').isVisible(), 'o player do clipe com voz tem o botão de volumes');
    await gw.waitForFunction(() => window.__lastVoice && !document.querySelector('.vp video').paused && document.querySelector('.vp video').currentTime > 0.5, null, { timeout: 8000 }).catch(() => {});
    // A diferença entre a voz e o vídeo (ms), tocando.
    const probe = () => gw.evaluate(async () => {
      const v = document.querySelector('.vp video');
      const a = window.__lastVoice;
      if (!a) return null;
      const out = [];
      for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 120)); out.push((a.currentTime - v.currentTime) * 1000); }
      return { max: Math.round(Math.max(...out.map(Math.abs))), playing: !a.paused && !v.paused, muted: a.muted, ready: a.readyState, url: a.currentSrc.replace(/\?.*$/, '') };
    });
    let p = await probe();
    check(p && p.playing && !p.muted && /^wss-gallery:\/\/voice\//.test(p.url) && p.max < 80, `a voz toca junto com o vídeo (${JSON.stringify(p)})`);
    await gw.keyboard.press('ArrowLeft'); await sleep(600);
    p = await probe();
    check(p && p.max < 80, `pulou: a voz pula junto (${p && p.max} ms)`);
    await gw.keyboard.press('Shift+Period'); await gw.keyboard.press('Shift+Period'); await sleep(1500);
    p = await probe();
    const rate = await gw.evaluate(() => [document.querySelector('.vp video').playbackRate, window.__lastVoice.playbackRate]);
    check(p && p.max < 100 && rate[0] === 1.5 && Math.abs(rate[1] - 1.5) < 0.1, `em 1,5x, a voz também (${p && p.max} ms, ${rate})`);
    await gw.keyboard.press('Shift+Comma'); await gw.keyboard.press('Shift+Comma');
    await gw.keyboard.press('v'); await sleep(300);
    p = await probe();
    check(p && p.muted && await gw.locator('.vp-voice.is-off').count() === 1, 'V desliga a voz (o vídeo continua com som)');
    await gw.keyboard.press('v'); await sleep(200);
    // Clipe de antes, com todos num arquivo só: o vídeo e a chamada, sem as pessoas.
    await gw.click('.vp-voice'); const rows = (page) => page.evaluate(() => [...document.querySelectorAll('.vp-mix-row')].filter((n) => n.offsetParent).map((n) => `${n.querySelector('.vp-mix-name').textContent} ${n.querySelector('.vp-mix-value').textContent}${n.classList.contains('is-off') ? ' mudo' : ''}`));
    check((await rows(gw)).join() === 'Vídeo 100%,Chamada 100%', `clipe antigo: o volume do vídeo e o da chamada toda (${await rows(gw)})`);
    const slide = (page, name, value) => page.evaluate(([n, v]) => { const row = [...document.querySelectorAll('.vp-mix-row')].find((o) => o.querySelector('.vp-mix-name').textContent === n), i = row.querySelector('input'); i.value = String(v); i.dispatchEvent(new Event('input', { bubbles: true })); }, [name, value]);
    await slide(gw, 'Chamada', 30); const low = await gw.evaluate(() => [document.querySelector('.vp video').volume, window.__lastVoice.volume]);
    check(low[0] === 1 && Math.abs(low[1] - 0.3) < 0.01, `baixar a chamada não mexe no vídeo (${low})`);
    await slide(gw, 'Vídeo', 50); await gw.keyboard.press('Escape'); await sleep(150);
    check(!(await gw.locator('.vp-mix').isVisible()) && await gw.locator('.vp video').count() === 1, 'Esc fecha só o painel'); await gw.click('.vp-voice'); await slide(gw, 'Chamada', 100); await slide(gw, 'Vídeo', 100); await gw.click('.vp-voice');
    // No meio do clipe (o de 5 s já pode ter acabado), tocando, e pausa.
    await gw.evaluate(() => { const v = document.querySelector('.vp video'); v.currentTime = 1; return v.play(); }); await sleep(600);
    await gw.keyboard.press('k'); await sleep(400);
    const paused = await gw.evaluate(() => [document.querySelector('.vp video').paused, window.__lastVoice.paused]);
    check(paused[0] && paused[1], 'pausou: a voz para junto');
    if (SHOTS) await gw.screenshot({ path: path.join(SHOTS, 'galeria-voz.png') });
    await gw.keyboard.press('Escape'); await sleep(400);

    // ---------- uma voz por pessoa ----------
    // Na chamada, a Ana deixou a Bia em 40% e silenciou o Zé: o clipe começa assim.
    await gw.evaluate(() => { localStorage.setItem('wss-voice-volumes', JSON.stringify({ Bia: 0.4 })); localStorage.setItem('wss-voice-muted', JSON.stringify(['Zé?'])); });
    const openAna = async (page) => { await page.locator('.gallery-item', { hasText: 'Ana' }).first().click(); await page.waitForFunction(() => window.__last?.voices().length === 3 && window.__last.voices().every((a) => a.readyState >= 2), null, { timeout: 12000 }).catch(() => {}); await page.hover('.vp'); await page.click('.vp-voice'); };
    await openAna(gw); const sounds = (page) => page.evaluate(() => window.__last.voices().map((a) => (a.muted ? 'mudo' : a.volume.toFixed(2))));
    check((await rows(gw)).slice(2).join() === 'Bia 40%,Ana 100%,Zé? 100% mudo', `cada pessoa, com o volume que ela tem na chamada (${(await rows(gw)).slice(2)})`);
    check((await sounds(gw)).join() === '0.40,1.00,mudo', `e cada voz toca no volume dela (${await sounds(gw)})`);
    await gw.evaluate(() => { const v = document.querySelector('.vp video'); v.currentTime = 1; return v.play(); }); await sleep(900);
    const together3 = await gw.evaluate(() => { const v = document.querySelector('.vp video'); return window.__last.voices().map((a) => Math.round((a.currentTime - v.currentTime) * 1000)); });
    check(together3.every((d) => Math.abs(d) < 90), `as três juntas com o vídeo (${together3} ms)`); if (SHOTS) await gw.screenshot({ path: path.join(SHOTS, 'galeria-volumes.png') });
    await slide(gw, 'Ana', 25); await slide(gw, 'Bia', 160); await gw.locator('.vp-mix-row', { hasText: 'Zé?' }).locator('button').click();
    const mixed = await gw.evaluate(() => window.__last.voices().map((a) => [a.muted, Math.round(a.volume * 100)]));
    check(JSON.stringify(mixed) === '[[false,100],[false,25],[false,100]]' && (await rows(gw)).slice(2).join() === 'Bia 160%,Ana 25%,Zé? 100%', `mudar uma não mexe nas outras, e passa de 100% (${(await rows(gw)).slice(2)})`);
    const level = await gw.evaluate(async () => { const a = window.__last.voices()[0]; return !a.paused && a.readyState >= 3; }); check(level, 'acima de 100%, a voz continua tocando');
    await gw.keyboard.press('Escape'); await gw.keyboard.press('Escape'); await sleep(300); await openAna(gw);
    check((await rows(gw)).slice(2).join() === 'Bia 160%,Ana 25%,Zé? 100%', 'abrir de novo mantém os volumes'); check(await gw.evaluate(() => JSON.parse(localStorage.getItem('wss-voice-volumes')).Bia) === 0.4, 'e os da chamada continuam como estavam');
    await gw.click('.vp-mix-row:nth-child(2) button'); check((await sounds(gw)).every((v) => v === 'mudo') && await gw.locator('.vp-voice.is-off').count() === 1, 'silenciar a chamada cala todos'); await gw.click('.vp-mix-row:nth-child(2) button'); await gw.keyboard.press('Escape'); await gw.keyboard.press('Escape'); await sleep(300);

    // ---------- Assistir juntos ----------
    const together = gw.locator('.gallery-group', { hasText: 'Fortnite' }).locator('.gallery-together');
    check(await together.count() === 1 && (await together.textContent()).trim() === 'Assistir juntos', 'o momento com dois clipes tem "Assistir juntos"');
    check(await gw.locator('.gallery-together').count() === 1, 'só no momento (o clipe solto não tem)');
    await together.click();
    await gw.waitForSelector('.vp-group .vp-tile', { timeout: 8000 });
    await gw.waitForFunction(() => document.querySelector('.vp-group.is-ready'), null, { timeout: 10000 }).catch(() => {});
    const tiles = await gw.evaluate(() => [...document.querySelectorAll('.vp-tile-name')].map((n) => n.textContent));
    check(tiles.length === 2 && tiles.includes('Ana') && tiles.includes('Bia'), `os dois clipes lado a lado (${tiles})`);
    // No relógio comum: a Bia entra 1,5 s depois (pelo início salvo), e a voz toca uma vez.
    if (process.env.TRACE) { // o desvio de cada clipe no relógio comum, a cada 100 ms
      const trace = await gw.evaluate(async () => {
        const out = [];
        for (let i = 0; i < 40; i += 1) {
          await new Promise((r) => setTimeout(r, 100));
          const g = window.__lastGroup; const t = g.time();
          const vids = [...document.querySelectorAll('.vp-tile video')];
          out.push(`${t.toFixed(2)} ` + vids.map((v, k) => `${((v.currentTime - (t - g.offsets()[k])) * 1000).toFixed(0)}@${v.playbackRate.toFixed(2)}${v.paused ? 'P' : ''}`).join(' ') + ` voz ${((window.__lastGroupVoice.currentTime - t) * 1000).toFixed(0)}`);
        }
        return out;
      });
      console.log(trace.join('\n'));
    }
    await sleep(2600);
    const state = () => gw.evaluate(async () => {
      const vids = [...document.querySelectorAll('.vp-tile video')];
      const names = [...document.querySelectorAll('.vp-tile-name')].map((n) => n.textContent);
      const samples = [];
      for (let i = 0; i < 6; i += 1) {
        await new Promise((r) => setTimeout(r, 120));
        const t = window.__lastGroup.time();
        samples.push(vids.map((v, k) => (v.currentTime - (t - window.__lastGroup.offsets()[k])) * 1000));
      }
      const audios = window.__lastGroupVoice;
      return {
        names, offsets: window.__lastGroup.offsets(), total: window.__lastGroup.duration(),
        drift: Math.round(Math.max(...samples.flat().map(Math.abs))),
        playing: vids.map((v) => !v.paused), muted: vids.map((v) => v.muted),
        voice: audios ? { playing: !audios.paused, drift: Math.round(Math.abs(audios.currentTime - window.__lastGroup.time()) * 1000), url: audios.currentSrc.replace(/\?.*$/, '') } : null,
        out: [...document.querySelectorAll('.vp-tile')].map((t) => t.classList.contains('is-out')),
      };
    });
    let s = await state();
    const ia = s.names.indexOf('Ana'); const ib = s.names.indexOf('Bia');
    check(Math.abs(s.offsets[ia]) < 0.01 && Math.abs(s.offsets[ib] - 1.5) < 0.01 && Math.abs(s.total - 6) < 0.15, `a Bia entra 1,5 s depois, pelo início salvo (${s.offsets.map((o) => o.toFixed(2))}; ${s.total.toFixed(2)} s)`);
    check(s.playing.every(Boolean) && s.drift < 90, `tocando juntos, no mesmo relógio (${s.drift} ms)`);
    check(s.voice && s.voice.playing && s.voice.drift < 90, `a voz da chamada toca uma vez, junto (${JSON.stringify(s.voice)})`);
    check(s.muted.filter((m) => !m).length === 1, 'o som do jogo de um clipe só');
    // O som do jogo da Bia.
    await gw.locator('.vp-tile').nth(ib).locator('.vp-tile-sound').click(); await sleep(200);
    s = await state();
    check(!s.muted[ib] && s.muted[ia], 'o alto-falante da Bia: o jogo dela toca, o da Ana não');
    // Voltar para 1 s: a Bia ainda não começou (fica apagada e parada).
    // (O momento tem 6 s: se já acabou, toca de novo a partir dali.)
    await gw.evaluate(() => { const g = window.__lastGroup; g.seekTo(1); if (!g.playing()) g.el.querySelector('.vp-play').click(); }); await sleep(250);
    const early = await gw.evaluate(() => ({ out: [...document.querySelectorAll('.vp-tile')].map((t) => t.classList.contains('is-out')), paused: [...document.querySelectorAll('.vp-tile video')].map((v) => v.paused) }));
    check(early.out[ib] && !early.out[ia] && early.paused[ib] && !early.paused[ia], `em 1 s, a Bia ainda não entrou e a Ana toca (${JSON.stringify(early)})`);
    await sleep(1300);
    s = await state();
    check(!s.out[ib] && s.playing[ib] && s.drift < 90, `em 1,5 s ela entra no lugar certo (${s.drift} ms)`);
    if (SHOTS) { await gw.hover('.vp-tile >> nth=0'); await gw.screenshot({ path: path.join(SHOTS, 'galeria-juntos.png') }); }
    await gw.hover('.vp-group'); await gw.click('.vp-voice'); check((await rows(gw)).join() === 'Vídeo 100%,Chamada 100%,Bia 160%,Ana 25%,Zé? 100%', `os mesmos volumes nos clipes juntos (${await rows(gw)})`); if (SHOTS) await gw.screenshot({ path: path.join(SHOTS, 'galeria-juntos-volumes.png') }); await gw.click('.vp-voice');
    await gw.focus('.vp-group'); await gw.keyboard.press('k'); await sleep(300);
    const allPaused = await gw.evaluate(() => [...document.querySelectorAll('.vp-tile video')].every((v) => v.paused) && window.__lastGroup.voices().length === 3 && window.__lastGroup.voices().every((a) => a.paused));
    check(allPaused, 'pausar para todos e a voz');
    await gw.keyboard.press('Escape'); await sleep(300);
    check(await gw.isVisible('.gallery-body'), 'Esc volta para a galeria');

    // ---------- a Bia assiste pela sala, com a voz vindo do PC da Ana ----------
    const bp = await (await browser.newContext({ viewport: { width: 1360, height: 860 } })).newPage();
    bp.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
    await bp.goto(`${BASE}/`);
    await bp.fill('#nick', `Bia${Date.now() % 1000}`); await bp.click('#login-btn');
    await bp.waitForSelector('#app:not([hidden])');
    await bp.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await bp.waitForSelector('#btn-gallery:not([hidden])', { timeout: 8000 });
    const [bg] = await Promise.all([bp.waitForEvent('popup'), bp.click('#btn-gallery')]);
    bg.on('pageerror', (e) => errors.push(`bia galeria: ${e.message}`));
    await bg.waitForSelector('#gallery-owner', { state: 'attached', timeout: 8000 });
    await bg.evaluate(spy);
    // Com mais gente com galeria, escolhe a Ana; só ela, já abre a dela.
    const anaId = await bg.evaluate((n) => [...document.getElementById('gallery-owner').options].find((o) => o.textContent === n)?.value, nick);
    if (anaId && await bg.isVisible('#gallery-owner')) await bg.selectOption('#gallery-owner', anaId);
    await bg.waitForSelector('.gallery-item', { timeout: 15000 });
    await bg.locator('.gallery-item', { hasText: 'Cid' }).click();
    await bg.waitForFunction(() => window.__lastVoice && window.__lastVoice.readyState >= 2 && !window.__lastVoice.paused, null, { timeout: 15000 }).catch(() => {});
    const remote = await bg.evaluate(() => ({ url: window.__lastVoice?.currentSrc.replace(location.origin, '').replace(/\/gallery\/[^/]+\//, '/gallery/<chave>/'), playing: window.__lastVoice && !window.__lastVoice.paused, duration: window.__lastVoice?.duration }));
    check(remote.playing && /\/voice\?n=0$/.test(remote.url) && Math.abs(remote.duration - 5) < 0.1, `a Bia ouve a voz do clipe da Ana pelo servidor (${JSON.stringify(remote)})`);
    await bg.keyboard.press('Escape'); await sleep(300); await openAna(bg); await sleep(700);
    const far = await bg.evaluate(() => { const v = document.querySelector('.vp video'); return window.__last.voices().map((a) => ({ n: new URL(a.currentSrc).search, on: !a.paused, drift: Math.round((a.currentTime - v.currentTime) * 1000) })); });
    check((await rows(bg)).slice(2).map((t) => t.split(' ')[0]).join() === 'Bia,Ana,Zé?' && far.map((f) => f.n).join() === '?n=0,?n=1,?n=2' && far.every((f) => f.on && Math.abs(f.drift) < 120), `e a de cada pessoa, com os volumes dela (${JSON.stringify(far)})`); await bg.keyboard.press('Escape'); await bg.keyboard.press('Escape'); await sleep(200);
    await bg.locator('.gallery-item', { hasText: 'Eva' }).first().click(); await bg.waitForFunction(() => window.__last?.voices().length === 10 && window.__last.voices().every((a) => !a.paused && a.currentTime > 0.5), null, { timeout: 15000 }).catch(() => {});
    const full = async () => bg.evaluate(async () => { const v = document.querySelector('.vp video'), t0 = v.currentTime, at = performance.now(); await new Promise((r) => setTimeout(r, 4000)); const list = window.__last.voices(); return { ran: Math.round((v.currentTime - t0) / ((performance.now() - at) / 1000) * 100), on: list.filter((a) => !a.paused).length, drift: Math.round(Math.max(...list.map((a) => Math.abs(a.currentTime - v.currentTime))) * 1000) }; });
    const live = await full(); check(live.on === 10 && live.ran > 95 && live.drift < 150, `dez vozes de longe, sem travar o vídeo (${JSON.stringify(live)})`);
    await bg.evaluate(() => { document.querySelector('.vp video').currentTime = 28; }); await sleep(1500); const later = await full(); check(later.on === 10 && later.ran > 95 && later.drift < 150, `e depois de pular (${JSON.stringify(later)})`); await bg.keyboard.press('Escape'); await sleep(200);
    const together2 = await bg.locator('.gallery-together').count();
    check(together2 === 1, 'e também tem "Assistir juntos" na galeria da Ana');
  } finally {
    await Promise.race([app.close(), sleep(5000)]);
    await browser.close();
  }
  check(!errors.length, `sem erros nas páginas (${errors.join(' | ')})`);
  console.log(failures ? `\n${failures} falha(s)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

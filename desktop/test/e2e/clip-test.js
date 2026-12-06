// Clipe dos últimos segundos, em MP4. Parte 1, no navegador: o gravador (clip-buffer.js) com um
// canvas animado e som; o clipe de 3 s começa num quadro-chave, abre do zero e toca. Parte 2:
// a Ana transmite pelo app (captura de jogo de mentira), a Bia assiste no navegador e salva um
// clipe pelo botão e pela tecla R; cedo demais avisa. Na transmissão da própria Ana, sem botão.
// Configurações › Aplicativo › Clipes desliga.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { appSettings } = require('./settings-helper.js');
const ROOT = path.resolve(__dirname, '..', '..');
const BASE = 'http://localhost:3002';
const H264 = path.join(__dirname, 'game/test.h264');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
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
    const info = { ok: true, start, width: v.videoWidth, time: v.currentTime };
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

  // ---------- parte 2: na sala ----------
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
  const pickerP = app.waitForEvent('window');
  await win.click('#btn-share');
  const picker = await pickerP;
  await picker.waitForSelector('.group[data-kind="game"] .source', { timeout: 20000 });
  await picker.locator('.group[data-kind="game"] .source', { hasText: 'Jogo de teste' }).click();
  await picker.click('#share');

  const bia = await (await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 860 } })).newPage();
  bia.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
  await bia.goto(`${BASE}/`);
  await bia.fill('#nick', `Bia${Date.now() % 1000}`); await bia.click('#login-btn');
  await bia.waitForSelector('#app:not([hidden])');
  await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
  const playing = await bia.waitForFunction(() => {
    const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tag-obs'));
    const v = t && t.querySelector('video');
    return v && v.readyState >= 2 && v.currentTime > 0.3;
  }, null, { timeout: 25000 }).then(() => true, () => false);
  check(playing, 'a Bia assiste a transmissão da Ana');
  const tile = bia.locator('.tile', { has: bia.locator('.tag-obs') });
  await tile.hover();
  await bia.locator('.tile .clip-btn').first().click();
  const earlyToast = await bia.textContent('#toast');
  check(/Ainda não há o bastante para um clipe/.test(earlyToast || '') || /Clipe de/.test(earlyToast || ''), `cedo: avisa (${earlyToast})`);
  await sleep(9000);
  await tile.hover();
  const [download] = await Promise.all([bia.waitForEvent('download', { timeout: 8000 }), bia.locator('.tile .clip-btn').first().click()]);
  const name = download.suggestedFilename();
  const file = path.join(userData, 'clip.mp4');
  await download.saveAs(file);
  const toast = await bia.textContent('#toast');
  const bytes = fs.readFileSync(file);
  console.log(`clipe: ${name}, ${Math.round(bytes.length / 1024)} KB, ${toast}`);
  check(new RegExp(`^${ana} clipe \\d{4}-\\d\\d-\\d\\d \\d\\d\\.\\d\\d\\.\\d\\d\\.mp4$`).test(name), `nome do arquivo (${name})`);
  check(/^Clipe de \d+ s salvo\.$/.test(toast || ''), `avisa o tamanho (${toast})`);
  const roomPlay = await playable(bia, bytes);
  console.log('toca:', JSON.stringify(roomPlay));
  const roomFrags = fragments(bytes);
  check(roomFrags.first === 'ftyp' && roomFrags.list[0].base === 0 && roomFrags.list[0].idr, 'o clipe da transmissão começa do zero num quadro-chave');
  check(roomPlay.ok && roomPlay.start <= 0.1 && roomPlay.width > 0 && roomPlay.time > 0.5, 'o clipe da transmissão abre do começo e toca');
  // Pela tecla.
  await bia.locator('.tile video').first().click({ position: { x: 20, y: 60 } }).catch(() => {});
  await bia.evaluate(() => document.activeElement && document.activeElement.blur());
  const viaKey = await Promise.all([bia.waitForEvent('download', { timeout: 5000 }), bia.keyboard.press('r')]).then(([d]) => d.suggestedFilename(), () => null);
  check(Boolean(viaKey && viaKey.endsWith('.mp4')), `a tecla R salva também (${viaKey})`);
  // Na própria transmissão, sem botão.
  check(!(await win.evaluate(() => [...document.querySelectorAll('.tile .clip-btn')].some((b) => !b.hidden))), 'na transmissão da própria Ana, sem botão de clipe');
  // Desligar nas Configurações (da Ana; vale para a sala dela).
  const panel = await appSettings(app, win, 'settings');
  check(await panel.isVisible('#clips-card') && await panel.isChecked('#clips-on'), 'Configurações › Aplicativo › Clipes, ligado');
  await panel.locator('label:has(#clips-on)').click(); await sleep(500);
  check(await win.evaluate(() => localStorage.getItem('wss-clips')) === '0', 'desligou');
  await panel.locator('label:has(#clips-on)').click(); await sleep(500);
  check(await win.evaluate(() => localStorage.getItem('wss-clips')) === '1', 'ligou de novo');
  await panel.keyboard.press('Escape');
  // Na Bia, desligado: avisa e não baixa.
  await bia.evaluate(() => localStorage.setItem('wss-clips', '0'));
  await bia.reload();
  await bia.waitForSelector('#login-form, #app:not([hidden])');
  if (await bia.isVisible('#login-form')) { await bia.fill('#nick', `Bia${Date.now() % 1000}`); await bia.click('#login-btn'); }
  await bia.waitForSelector('#app:not([hidden])');
  await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
  await bia.waitForFunction(() => [...document.querySelectorAll('.tile video')].some((v) => v.readyState >= 2), null, { timeout: 20000 }).catch(() => {});
  await sleep(3000);
  await bia.locator('.tile', { has: bia.locator('.tag-obs') }).hover();
  await bia.locator('.tile .clip-btn').first().click();
  check(await bia.textContent('#toast') === 'Os clipes estão desligados em Configurações › Aplicativo.', `desligado: avisa (${await bia.textContent('#toast')})`);

  await other.close();
  await browser.close();
  await app.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

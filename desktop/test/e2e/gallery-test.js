// Galeria. A Ana (app) tem as pastas de clipes e prints com um momento do Salvar todos
// (Fortnite), um clipe solto antigo (sem informações nem miniatura) e um print. A Bia
// (navegador) vê o botão Galeria e o da Ana na lista, abre a galeria dela pela sala e assiste
// um clipe vindo do PC da Ana (pulando para o fim sem baixar tudo), filtra por jogo,
// compartilha no chat e baixa. A Ana vê a própria galeria (com as miniaturas que faltavam
// feitas na hora), abre o cartão do chat, apaga um print. Com a Ana fora, o cartão avisa.
const { chromium, _electron: electron } = require('./playwright.cjs');
const { appSettings } = require('./settings-helper.js');
const fs = require('fs'); const os = require('os'); const path = require('path');
const BASE = 'http://localhost:3002';
const ROOT = path.resolve(__dirname, '..', '..');
const ICON = fs.readFileSync(path.join(ROOT, 'pages', 'icon.png'));
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Um clipe de verdade, feito pelo mesmo gravador da sala (com o índice para pular).
async function makeClip(browser, seconds) {
  const page = await browser.newPage();
  await page.setContent('<canvas id="c" width="640" height="360"></canvas>');
  await page.addScriptTag({ content: fs.readFileSync(path.resolve(ROOT, '..', 'public', 'js', 'clip-buffer.js'), 'utf8') });
  const b64 = await page.evaluate(async (secs) => {
    const c = document.getElementById('c'); const ctx = c.getContext('2d'); let t = 0;
    setInterval(() => { ctx.fillStyle = `hsl(${t * 7 % 360} 60% 40%)`; ctx.fillRect(0, 0, 640, 360); for (let i = 0; i < 150; i++) { ctx.fillStyle = `rgb(${Math.random() * 255},${Math.random() * 255},90)`; ctx.fillRect(Math.random() * 640, Math.random() * 360, 18, 18); } ctx.fillStyle = '#fff'; ctx.font = '64px sans-serif'; ctx.fillText(String(t++), 30, 90); }, 33);
    const rec = WssClip.start(c.captureStream(30), { seconds: secs, videoBitsPerSecond: 4_000_000 });
    await new Promise((r) => setTimeout(r, (secs + 3) * 1000));
    const clip = rec.clip(); rec.stop();
    const buf = new Uint8Array(await clip.blob.arrayBuffer());
    let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, seconds);
  await page.close();
  return Buffer.from(b64, 'base64');
}

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const clip = await makeClip(browser, 16);
  check(clip.length > 1024 * 1024, `clipe de teste (${Math.round(clip.length / 1024)} KB)`);

  // As pastas da Ana.
  const clipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-clips-'));
  const printDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-prints-'));
  const moment = 'Fortnite_07-12-26_10-42';
  fs.mkdirSync(path.join(clipDir, moment));
  fs.writeFileSync(path.join(clipDir, moment, 'Ana clipe 2026-12-07 10.42.05.mp4'), clip);
  fs.writeFileSync(path.join(clipDir, moment, 'Bia clipe 2026-12-07 10.42.05.mp4'), clip);
  fs.writeFileSync(path.join(clipDir, 'Cid clipe 2026-11-20 21.10.00.mp4'), clip);
  fs.writeFileSync(path.join(printDir, 'Ana 2026-12-07 10.43.00.png'), ICON);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-gal-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version, captureDirs: { clip: clipDir, print: printDir } }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const ana = await app.firstWindow();
  ana.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  const anaNick = `Ana${Date.now() % 1000}`;
  await ana.waitForSelector('#login-form', { timeout: 20000 });
  await ana.fill('#nick', anaNick); await ana.click('#login-btn');
  await ana.waitForSelector('#app:not([hidden])'); await sleep(1000);
  await ana.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});

  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true });
  const bia = await ctx.newPage();
  bia.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
  await bia.goto(`${BASE}/`);
  await bia.fill('#nick', `Bia${Date.now() % 1000}`); await bia.click('#login-btn');
  await bia.waitForSelector('#app:not([hidden])');
  await bia.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
  await bia.evaluate(() => { if (!document.getElementById('app').classList.contains('show-sidebar')) document.getElementById('btn-people')?.click(); });
  await bia.waitForSelector('#btn-gallery:not([hidden])', { timeout: 8000 }).catch(() => {});
  check(await bia.isVisible('#btn-gallery'), 'Bia (navegador): o botão Galeria aparece com alguém com galeria na sala');
  const anaRowBtn = bia.locator('.user', { hasText: anaNick }).locator('.user-gallery-btn');
  check(await anaRowBtn.count() === 1, 'e a Ana tem o botão da galeria na lista');

  // ---------- a Bia abre a galeria da Ana ----------
  const media = []; // o que a Bia baixou da Ana
  bia.on('response', async (r) => {
    if (!/\/gallery\/[^/]+\/[a-f0-9]{24}\/media/.test(r.url())) return;
    const len = Number(r.headers()['content-length'] || 0);
    media.push({ status: r.status(), len, range: r.headers()['content-range'] || '' });
  });
  await anaRowBtn.click();
  await bia.waitForSelector('#gallery-dialog[open] .gallery-item', { timeout: 15000 }).catch(() => {});
  const listed = await bia.evaluate(() => ({
    tabs: [...document.querySelectorAll('.gallery-tabs [role=tab]')].map((t) => t.textContent.replace(/\s+/g, ' ').trim()),
    groups: [...document.querySelectorAll('.gallery-group-label')].map((s) => s.textContent),
    items: document.querySelectorAll('.gallery-item').length,
    owner: document.getElementById('gallery-owner').selectedOptions[0]?.textContent,
  }));
  check(listed.tabs.join('|') === 'Clipes 3|Prints 1' && listed.items === 3, `a galeria da Ana: 3 clipes e 1 print (${JSON.stringify(listed)})`);
  check(listed.groups[0] === 'Fortnite · 07/12/26 10:42' && listed.groups.length === 2, `o momento do Salvar todos junto, o resto por dia (${listed.groups})`);
  // As miniaturas que faltavam: o app da Ana faz na hora em que alguém abre.
  await sleep(6000);
  await bia.evaluate(() => document.getElementById('gallery-owner').dispatchEvent(new Event('change')));
  await bia.waitForFunction(() => [...document.querySelectorAll('.gallery-item img')].filter((i) => i.complete && i.naturalWidth > 0).length >= 3, null, { timeout: 15000 }).catch(() => {});
  const thumbs = await bia.evaluate(() => [...document.querySelectorAll('.gallery-item img')].filter((i) => i.complete && i.naturalWidth > 0).length);
  check(thumbs >= 3, `miniaturas feitas no app da Ana e vistas pela Bia (${thumbs})`);
  // Filtro por jogo.
  await bia.selectOption('#gallery-game', 'Fortnite');
  check(await bia.locator('.gallery-item').count() === 2, 'filtro Fortnite: só os do momento');
  await bia.selectOption('#gallery-game', '');
  await bia.selectOption('#gallery-person', 'Cid');
  check(await bia.locator('.gallery-item').count() === 1, 'filtro de quem aparece: o Cid');
  await bia.selectOption('#gallery-person', '');

  // Assistir, vindo do PC da Ana; pular para o fim.
  await bia.locator('.gallery-group').first().locator('.gallery-item').first().click();
  await bia.waitForFunction(() => { const v = document.querySelector('.gallery-media video'); return v && v.readyState >= 2 && v.currentTime > 0.5; }, null, { timeout: 20000 }).catch(() => {});
  let v = await bia.evaluate(() => { const x = document.querySelector('.gallery-media video'); return x ? { t: x.currentTime, d: x.duration, rs: x.readyState, err: x.error?.code || null } : null; });
  check(v && v.t > 0.5 && v.d > 10 && !v.err, `toca o clipe da Ana pela sala (${JSON.stringify(v)})`);
  const before = media.reduce((a, m) => a + m.len, 0);
  await bia.evaluate(() => { const x = document.querySelector('.gallery-media video'); x.currentTime = x.duration - 1.5; });
  await bia.waitForFunction(() => { const x = document.querySelector('.gallery-media video'); return x.currentTime > x.duration - 1.6 && x.readyState >= 2; }, null, { timeout: 15000 }).catch(() => {});
  v = await bia.evaluate(() => { const x = document.querySelector('.gallery-media video'); return { t: x.currentTime, d: x.duration }; });
  const total = media.reduce((a, m) => a + m.len, 0);
  check(v.t > v.d - 1.6, `pulou para o fim (${v.t.toFixed(1)} de ${v.d.toFixed(1)} s)`);
  check(media.every((m) => m.status === 206 && m.len <= 1024 * 1024), `só pedaços de até 1 MB (${media.length} pedidos)`);
  console.log(`baixado: ${Math.round(before / 1024)} KB antes de pular, ${Math.round(total / 1024)} KB no total, clipe de ${Math.round(clip.length / 1024)} KB`);
  // O viewer: título, ações.
  const viewer = await bia.evaluate(() => ({ title: document.querySelector('.gallery-viewer-title b').textContent, sub: document.querySelector('.gallery-viewer-title span').textContent,
    actions: [...document.querySelectorAll('.gallery-viewer-actions .gallery-action')].map((a) => a.textContent.trim()) }));
  check(viewer.title === 'Fortnite' && viewer.actions.join('|') === 'Compartilhar no chat|Baixar', `o clipe aberto: jogo e ações de quem vê (${JSON.stringify(viewer)})`);
  // Baixar: o arquivo inteiro.
  const href = await bia.getAttribute('.gallery-viewer-actions a', 'href');
  const got = await bia.evaluate(async (url) => { const r = await fetch(url); const b = await r.arrayBuffer(); return { status: r.status, size: b.byteLength, disp: r.headers.get('content-disposition') }; }, href);
  check(got.status === 200 && got.size === clip.length && /attachment/.test(got.disp || ''), `Baixar: o arquivo inteiro (${JSON.stringify(got)})`);
  // Compartilhar no chat.
  await bia.evaluate(() => { if (!document.getElementById('chat').classList.contains('open')) document.getElementById('btn-chat')?.click(); });
  await bia.click('.gallery-viewer-actions .gallery-action:has-text("Compartilhar no chat")');
  await bia.waitForFunction(() => /Compartilhado/.test(document.querySelector('.gallery-viewer-status').textContent), null, { timeout: 10000 }).catch(() => {});
  check(/Compartilhado no chat/.test(await bia.textContent('.gallery-viewer-status')), 'compartilhou no chat');
  await bia.keyboard.press('Escape'); await sleep(200);
  await bia.keyboard.press('Escape'); await sleep(300);
  check(!(await bia.evaluate(() => document.getElementById('gallery-dialog').open)), 'Esc fecha o clipe e depois a galeria');

  // ---------- no app da Ana ----------
  await ana.evaluate(() => { if (!document.getElementById('chat').classList.contains('open')) document.getElementById('btn-chat')?.click(); });
  await ana.waitForSelector('#chat-list .chat-share', { timeout: 8000 }).catch(() => {});
  await ana.waitForFunction(() => [...document.querySelectorAll('#chat-list .chat-share')].at(-1)?.querySelector('img')?.naturalWidth > 0, null, { timeout: 8000 }).catch(() => {});
  const cardInfo = await ana.evaluate(() => { const c = [...document.querySelectorAll('#chat-list .chat-share')].at(-1); return c ? { text: c.textContent, img: c.querySelector('img')?.naturalWidth || 0, src: c.querySelector('img')?.getAttribute('src') || null } : null; });
  check(cardInfo && /Fortnite/.test(cardInfo.text) && /Clipe de Ana/.test(cardInfo.text) && cardInfo.img > 0, `a Ana vê o cartão no chat, com a miniatura (${JSON.stringify(cardInfo)})`);
  await ana.locator('#chat-list .chat-share').last().click();
  await ana.waitForFunction(() => { const v = document.querySelector('#gallery-dialog[open] .gallery-media video'); return v && v.readyState >= 2; }, null, { timeout: 15000 }).catch(() => {});
  const own = await ana.evaluate(() => ({ owner: document.getElementById('gallery-owner').value, src: document.querySelector('.gallery-media video')?.getAttribute('src') || '',
    actions: [...document.querySelectorAll('.gallery-viewer-actions .gallery-action')].map((a) => a.textContent.trim()) }));
  check(own.owner === 'self' && own.src.startsWith('wss-gallery://media/') && own.actions.join('|') === 'Compartilhar no chat|Abrir na pasta|Apagar', `clicar no cartão abre a própria galeria naquele clipe, direto do disco (${JSON.stringify(own)})`);
  // Apagar um print (duas vezes: confirmar).
  await ana.click('.gallery-viewer-close');
  await ana.click('.gallery-tabs [data-kind=print]');
  await ana.locator('.gallery-item').first().click();
  await ana.click('.gallery-viewer-actions .gallery-action:has-text("Apagar")');
  await ana.click('.gallery-viewer-actions .gallery-action:has-text("Confirmar")');
  await sleep(1000);
  check(fs.readdirSync(printDir).length === 0, `apagou o print (${fs.readdirSync(printDir)})`);
  check(/Nenhum print ainda/.test(await ana.textContent('.gallery-body')), 'a aba fica vazia');
  await ana.keyboard.press('Escape'); await sleep(300);
  // A Ana sai: o cartão avisa.
  await app.close();
  await sleep(1500);
  await bia.locator('#chat-list .chat-share').last().click();
  await sleep(1200);
  check(/não está na sala agora/.test(await bia.textContent('#toast')), `com a Ana fora, o cartão avisa (${await bia.textContent('#toast')})`);
  check(!(await bia.isVisible('#btn-gallery')), 'sem ninguém com galeria, o botão some no navegador');
  await browser.close();

  check(errors.length === 0, `sem erros nas páginas (${JSON.stringify(errors)})`);
  console.log(failures ? `\n${failures} falha(s)` : '\nTudo certo.');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

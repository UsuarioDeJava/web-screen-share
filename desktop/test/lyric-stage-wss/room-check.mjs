// The Lyric Stage WSS wallpaper in a fake room of Web Screen Share (room.html):
// for each situation, screenshots and a check that no line (and no card or
// message) shows behind what covers the wallpaper or out of the free area.
//   node desktop/test/lyric-stage-wss/room-check.mjs            (all situations)
//   node desktop/test/lyric-stage-wss/room-check.mjs uma faixa  (some of them)
//   node desktop/test/lyric-stage-wss/room-check.mjs --serve    (only the page, on :8766)
// Screenshots go to desktop/test/lyric-stage-wss/shots/ (not committed).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..', '..');
const PORT = 8766;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp'
};
const server = http.createServer((req, res) => {
  let file = '';
  try { file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname)); } catch (e) { /* 404 */ }
  if (!file || !file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Access-Control-Allow-Origin': '*' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1');

const args = process.argv.slice(2);
if (args.includes('--serve')) {
  console.log(`http://127.0.0.1:${PORT}/desktop/test/lyric-stage-wss/room.html`);
} else {
  await main();
  server.close();
}

async function main() {
  const require = createRequire(import.meta.url);
  let playwright;
  try { playwright = require('playwright'); } catch (e) { playwright = require('/opt/node22/lib/node_modules/playwright'); }
  const SCENES = ['vazio', 'chat', 'pessoas', 'uma', 'duas', 'quatro', 'quatro-chat', 'faixa', 'musica', 'tres', 'tres-chat', 'ambas', 'ambas-uma', 'ambas-duas', 'fora'];
  const want = args.filter((a) => !a.startsWith('-'));
  const list = want.length ? SCENES.filter((s) => want.includes(s)).concat(want.includes('troca') ? ['troca'] : []) : SCENES.concat(['troca']);
  const shots = path.join(HERE, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  const browser = await playwright.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let failed = 0;
  for (const name of list) {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    const outside = name === 'fora';
    const sc = name === 'troca' ? 'uma' : outside ? 'vazio' : name;
    await page.goto(`http://127.0.0.1:${PORT}/desktop/test/lyric-stage-wss/room.html?clean=1&scene=${sc}${outside ? '&outside=1' : ''}`);
    const frame = await waitFrame(page);
    // the show comes in, the song card, then the lines
    await frame.waitForFunction(() => window.Lyric && Lyric.stage && Lyric.stage.state().visible, null, { timeout: 20000 });
    await page.waitForTimeout(800);
    const bad = [];
    let seen = 0, samples = 0;
    // a few lines, each sampled while it comes in and once it is on
    for (const at of [7.2, 16.7, 25.7, 33.2]) {
      await page.evaluate((s) => window.room.send({ t: 'seek', s }), at);
      if (name === 'troca' && at === 25.7) {
        // the chat opens in the middle of a line (two notices, 0.25 s apart)
        await page.waitForTimeout(900);
        await page.evaluate(() => window.room.applyAnimated('chat-uma'));
      }
      for (let k = 0; k < 6; k++) {
        await page.waitForTimeout(350);
        const r = await check(page, frame, outside);
        samples++;
        seen += r.units;
        bad.push(...r.bad.map((b) => `${at}s: ${b}`));
      }
      await page.screenshot({ path: path.join(shots, `${name}-${String(at).replace('.', '_')}.png`) });
    }
    const st = await frame.evaluate(() => ({ stage: Lyric.stage.state(), kin: Lyric.kinetic.state() }));
    const ok = !bad.length && !errors.length && (seen > 0 || st.stage.noSpace);
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${samples} samples, ${seen} words seen${st.stage.noSpace ? ' (no space: the lyrics stay hidden)' : ''}` +
      (st.stage.spot ? `, cards in ${JSON.stringify(st.stage.spot)}` : ''));
    for (const b of [...new Set(bad)].slice(0, 12)) console.log('   ' + b);
    for (const e of errors.slice(0, 5)) console.log('   error: ' + e);
    await page.close();
  }
  await browser.close();
  console.log(failed ? `${failed} FAILED` : 'all passed');
  process.exitCode = failed ? 1 : 0;
}

async function waitFrame(page) {
  for (let i = 0; i < 100; i++) {
    const f = page.frames().find((fr) => fr !== page.mainFrame());
    if (f) {
      try {
        await f.waitForFunction(() => !!(window.Lyric && Lyric.debug), null, { timeout: 500 });
        return f;
      } catch (e) { /* not loaded yet */ }
    }
    await page.waitForTimeout(100);
  }
  throw new Error('the wallpaper did not load');
}

// What shows now (visible words, cards, messages) against the room
async function check(page, frame, outside) {
  const layout = await page.evaluate(() => window.lastLayout);
  return frame.evaluate(({ layout, outside }) => {
    window.__dbg = true;
    const out = { units: 0, bad: [] };
    const op = (e) => {
      let o = 1;
      for (let n = e; n && n.nodeType === 1; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.visibility === 'hidden' || cs.display === 'none') return 0;
        o *= +cs.opacity;
      }
      return o;
    };
    const cut = (r, c) => {
      const x0 = Math.max(r.left, c.left), y0 = Math.max(r.top, c.top), x1 = Math.min(r.right, c.right), y1 = Math.min(r.bottom, c.bottom);
      return x1 > x0 && y1 > y0 ? { left: x0, top: y0, right: x1, bottom: y1 } : null;
    };
    const rects = [];
    const fit = document.querySelector('.ls-kin.ls-kin-fit');
    for (const u of document.querySelectorAll('.ls-kin .u')) {
      if (op(u) < 0.08) continue;
      // a line gliding out of the way (the room changed during it) is checked once it lands
      const g = u.closest('.grp');
      if (g && g.lsGlide && g.lsGlide.playState === 'running') { out.gliding = (out.gliding || 0) + 1; continue; }
      // the words themselves (spans), or the unit for a decoration
      const parts = u.querySelectorAll('.ws').length ? [...u.querySelectorAll('.ws')].filter((w) => op(w) >= 0.08) : [u];
      for (const p of parts) {
        let r = p.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const box = fit && u.closest('.box');
        if (box) r = cut(r, box.getBoundingClientRect());
        if (!r) continue;
        const path = [];
        for (let n = p; n && n.classList && !n.classList.contains('ls-kin'); n = n.parentElement) path.push(n.className.split(' ')[0]);
        rects.push({ what: 'word "' + (p.textContent || '').trim().slice(0, 24) + '"' + (window.__dbg ? ' ' + path.join('<') + ' ' + JSON.stringify([r.left, r.top, r.right, r.bottom].map(Math.round)) + (box ? ' box ' + JSON.stringify(box.getBoundingClientRect()) : ' nobox') : ''), r });
        out.units++;
      }
    }
    for (const sel of ['.ls-hero.ls-on .ls-hero-title', '.ls-hero.ls-on .ls-hero-cover', '.ls-corner.ls-on', '.ls-status.ls-on', '.ls-notes.ls-on .ls-notes-row']) {
      for (const e of document.querySelectorAll(sel)) {
        if (op(e) < 0.08) continue;
        const r = e.getBoundingClientRect();
        if (r.width && r.height) rects.push({ what: sel, r });
      }
    }
    if (outside || !layout) return out;
    const T = 3; // px of tolerance (rotated boxes, glyph edges)
    const f = layout.free;
    for (const { what, r } of rects) {
      if (r.left < f.x - T || r.top < f.y - T || r.right > f.x + f.width + T || r.bottom > f.y + f.height + T)
        out.bad.push(`${what} out of the free area`);
      for (const a of layout.avoid) {
        const w = Math.min(r.right, a.x + a.width) - Math.max(r.left, a.x), h = Math.min(r.bottom, a.y + a.height) - Math.max(r.top, a.y);
        if (w > T && h > T) out.bad.push(`${what} over the ${a.kind}`);
      }
    }
    return out;
  }, { layout, outside });
}

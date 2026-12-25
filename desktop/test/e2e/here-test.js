// O mouse de cada pessoa pelo app (shared/here.js), com duas janelas de tamanhos diferentes: só aparece
// para quem está no mesmo lugar (sala, chat, abas das Configurações, janelas), preso ao que está embaixo
// dele, com a setinha da pessoa; fora da vista, um pontinho com a foto na direção; em cima de um vídeo,
// nada; e as duas opções. SHOTS=pasta: fotos.
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { webSettings, closeWebSettings } = require('./settings-helper.js');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-desktop-capture-source=Entire screen'] });
  const errors = [];
  try {
    const open = async (name, width, height, style) => {
      const ctx = await browser.newContext({ viewport: { width, height } }); ctx.setDefaultTimeout(8000);
      await ctx.addInitScript((s) => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, { 'wss-chat': '1', 'wss-sidebar-docked': '1', ...(style ? { 'wss-cursor-style': JSON.stringify(style) } : {}) });
      const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await page.goto(room.base); await page.fill('#nick', name); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])');
      await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
      return page;
    };
    const ana = await open('Ana', 1500, 860), bia = await open('Bia', 1040, 640);
    const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/mouse-${n}.png` }); };
    // O que está desenhado numa página (ou quadro): o mouse e o pontinho de alguém.
    const seen = (where, name) => where.evaluate((n) => { const at = (sel) => { const el = [...document.querySelectorAll(sel)].find((o) => o.dataset.name === n && !o.hidden); if (!el) return null; const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(el.style.transform); return m && [Number(m[1]), Number(m[2])]; }; return { mouse: at('.here-mouse'), dot: at('.here-dot') }; }, name);
    const until = async (fn, ms = 3000) => { const end = Date.now() + ms; let v; do { v = await fn(); if (v) return v; await sleep(60); } while (Date.now() < end); return v; };
    const settled = async (where, name, what = 'mouse') => { let before = null; return until(async () => { const v = (await seen(where, name))[what]; const ok = v && before && Math.hypot(v[0] - before[0], v[1] - before[1]) < 0.6; before = v; return ok ? v : null; }); };
    const move = async (page, x, y) => { await page.mouse.move(x - 6, y - 3); await sleep(70); await page.mouse.move(x, y); };
    const box = (where, sel) => where.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);

    // ---------- na sala ----------
    let a = await box(ana, '#btn-voice'); await move(ana, a.x + a.w * 0.25, a.y + a.h * 0.5);
    let b = await box(bia, '#btn-voice'), m = await settled(bia, 'Ana');
    check(m && Math.hypot(m[0] - (b.x + b.w * 0.25), m[1] - (b.y + b.h * 0.5)) < 4, `em cima de um botão, aparece no mesmo botão da outra janela (${m?.map(Math.round)})`);
    check(await bia.evaluate(() => { const n = document.querySelector('.here-mouse'); return Boolean(n.querySelector('.wfx-arrow') && n.querySelector('.cursor-badge')?.textContent === 'A' && getComputedStyle(n.parentElement).pointerEvents === 'none'); }), 'é a setinha da pessoa, com a letra dela, e não pega cliques');
    check(!(await seen(ana, 'Ana')).mouse, 'o próprio mouse não aparece duplicado');
    await shot(bia, 'sala');

    // ---------- no chat: preso à mensagem, com a lista rolada diferente ----------
    for (let i = 1; i <= 9; i += 1) for (const p of [ana, bia]) { await p.fill('#chat-input', `${p === ana ? 'Ana' : 'Bia'} mensagem ${i}${i % 3 ? '' : ' com um texto um pouco mais comprido para quebrar a linha numa janela e não quebrar na outra'}`); await p.press('#chat-input', 'Enter'); await sleep(620); }
    await until(() => bia.evaluate(() => document.querySelectorAll('.chat-msg').length >= 18), 5000);
    await ana.evaluate(() => { const l = document.getElementById('chat-list'); l.scrollTop = l.scrollHeight; }); await bia.evaluate(() => { const l = document.getElementById('chat-list'); l.scrollTop = l.scrollHeight; });
    const msg = (where, i) => where.evaluate((n) => { const el = [...document.querySelectorAll('.chat-msg')].at(n), r = el.getBoundingClientRect(); return { id: el.dataset.id, x: r.left, y: r.top, w: r.width, h: r.height }; }, i);
    a = await msg(ana, -3); await move(ana, a.x + a.w * 0.3, a.y + a.h * 0.5); await sleep(200); b = await msg(bia, -3); m = await settled(bia, 'Ana');
    check(a.id === b.id && m && Math.hypot(m[0] - (b.x + b.w * 0.3), m[1] - (b.y + b.h * 0.5)) < 5, 'no chat, fica na mesma mensagem, mesmo com ela em outra altura');
    await shot(bia, 'chat');
    // A Bia rola para cima: a mensagem sai da vista e o pontinho aponta para baixo.
    await bia.evaluate(() => { document.getElementById('chat-list').scrollTop = 0; }); const list = await box(bia, '#chat-list'); let dot = await settled(bia, 'Ana', 'dot');
    check(dot && !(await seen(bia, 'Ana')).mouse && dot[1] > list.y + list.h * 0.7 && dot[1] < list.y + list.h, `rolou para longe: o pontinho fica na borda de baixo (${dot?.map(Math.round)})`);
    check(await bia.evaluate(() => { const d = document.querySelector('.here-dot'), a = Number(/rotate\(([-\d.]+)rad/.exec(d.querySelector('.here-point').style.transform)?.[1]); return a > 0.8 && a < 2.4; }), 'e aponta para baixo');
    await shot(bia, 'pontinho');
    await bia.evaluate(() => { const l = document.getElementById('chat-list'); l.scrollTop = l.scrollHeight; }); check(await until(async () => (await seen(bia, 'Ana')).mouse), 'rolou de volta: a setinha volta');

    // Uma imagem do chat aberta: cada imagem é um lugar, no mesmo ponto dela.
    const icon = require('fs').readFileSync(require('path').resolve(__dirname, '../../pages/icon.png'));
    for (const name of ['um.png', 'dois.png']) { await ana.setInputFiles('#chat-image-file', { name, mimeType: 'image/png', buffer: Buffer.concat([icon, Buffer.from(name)]) }); await sleep(300); await ana.press('#chat-input', 'Enter'); await sleep(700); }
    for (const p of [ana, bia]) await until(() => p.evaluate(() => document.querySelectorAll('.chat-image').length === 2 && [...document.querySelectorAll('.chat-image img')].every((i) => i.complete)));
    const openImage = async (page, i) => { await page.locator('.chat-image').nth(i).click(); await page.waitForSelector('#image-view[open] .iv-img[style*=width]'); await sleep(500); };
    await openImage(ana, 0); a = await box(ana, '#image-view .iv-img'); await move(ana, a.x + a.w * 0.8, a.y + a.h * 0.2); await openImage(bia, 1);
    check(await until(async () => !(await seen(bia, 'Ana')).mouse), 'cada uma com uma imagem do chat aberta: não se veem'); await bia.keyboard.press('ArrowLeft'); await sleep(500); m = await settled(bia, 'Ana'); b = await box(bia, '#image-view .iv-img');
    check(m && Math.hypot(m[0] - (b.x + b.w * 0.8), m[1] - (b.y + b.h * 0.2)) < 5, 'na mesma imagem, no mesmo ponto dela'); for (const p of [ana, bia]) { await p.keyboard.press('Escape'); await sleep(400); }

    // ---------- Configurações: cada aba é um lugar; as abas, de todas ----------
    const setA = await webSettings(ana, 'voice');
    check(await until(async () => !(await seen(bia, 'Ana')).mouse && !(await seen(bia, 'Ana')).dot), 'a Ana abriu as Configurações: some da sala');
    a = await box(setA, '#tab-watch'); await move(ana, a.x + a.w / 2, a.y + a.h / 2); await sleep(250); check(!(await seen(bia, 'Ana')).mouse, 'e quem ficou na sala não vê o mouse dela');
    const setB = await webSettings(bia, 'appearance'); m = await settled(setB, 'Ana'); b = await box(setB, '#tab-watch');
    check(m && Math.hypot(m[0] - (b.x + b.w / 2), m[1] - (b.y + b.h / 2)) < 4, 'com as duas nas Configurações, em cima das abas aparece de qualquer aba');
    a = await box(setA, '#pref-echo'); const card = await setA.evaluate(() => { const c = document.querySelector('#panel-voice .card:not([hidden])').getBoundingClientRect(); return { x: c.left + c.width / 2, y: Math.max(130, c.top + 20) }; }); await move(ana, card.x, card.y);
    check(await until(async () => !(await seen(setB, 'Ana')).mouse && !(await seen(setB, 'Ana')).dot), 'no conteúdo de outra aba, não aparece'); await setB.click('#tab-voice'); check(await until(async () => { const s = await seen(setB, 'Ana'); return s.mouse || s.dot; }), 'na mesma aba, aparece'); await sleep(300); await shot(bia, 'config');
    await closeWebSettings(bia); await closeWebSettings(ana); await move(ana, 700, 30); check(await until(async () => (await seen(bia, 'Ana')).mouse), 'fecharam: de volta à sala');

    // ---------- cenas: em cima do quadro, vale a posição do quadro ----------
    await ana.evaluate(() => document.getElementById('btn-share').click()); await bia.waitForSelector('.tile video', { timeout: 10000 }); await sleep(800);
    const tile = await box(ana, '.tile-media'); await move(ana, tile.x + tile.w / 2, tile.y + tile.h / 2); check(await until(async () => { const s = await seen(bia, 'Ana'); return !s.mouse && !s.dot; }), 'em cima de um vídeo, some, como antes');

    // ---------- trocar de sala, desligar ----------
    await move(ana, 700, 30); await until(async () => (await seen(bia, 'Ana')).mouse); const set = (page, prefs) => page.evaluate((c) => window.wssRoomSettings.action({ type: 'prefs-set', prefs: c }), prefs);
    await set(ana, { mouseShare: false }); check(await until(async () => !(await seen(bia, 'Ana')).mouse), 'sem mostrar o seu mouse, some para os outros'); await move(ana, 640, 34); await sleep(250); check(!(await seen(bia, 'Ana')).mouse, 'e continua sumido ao mexer');
    await move(bia, 500, 30); check(await until(async () => (await seen(ana, 'Bia')).mouse), 'mas ela ainda vê o dos outros'); await set(ana, { mouseShare: true, mouseSee: false }); check(await until(async () => !(await seen(ana, 'Bia')).mouse), 'sem ver o dos outros, some só para ela'); await move(ana, 700, 30); check(await until(async () => (await seen(bia, 'Ana')).mouse), 'e o dela volta para os outros');
    await set(ana, { mouseSee: true }); await ana.mouse.move(700, 2); await ana.evaluate(() => document.documentElement.dispatchEvent(new PointerEvent('pointerleave', { relatedTarget: null }))); check(await until(async () => !(await seen(bia, 'Ana')).mouse), 'saiu da janela: some');
    await move(ana, 700, 30); await until(async () => (await seen(bia, 'Ana')).mouse); await ana.close(); check(await until(async () => !(await seen(bia, 'Ana')).mouse, 8000), 'saiu da sala: some');
    check(!errors.length, `sem erros nas páginas ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

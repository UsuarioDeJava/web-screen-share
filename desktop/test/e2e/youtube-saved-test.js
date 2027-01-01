// Continuar de onde parou e as filas guardadas: o cartão "Continuar assistindo de …?" (só para quem
// pôs o vídeo), a lista no quadro vazio, a aba Salvas (nome, continuar, apagar segurando) e tudo de
// volta depois de o servidor reiniciar. O player é o falso (youtube-fake.html). Servidor próprio.
const fs = require('fs');
const path = require('path');
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const FAKE = fs.readFileSync(path.join(__dirname, 'youtube-fake.html'), 'utf8');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(80); } return v; };
const V = ['aaaaaaaaaa1', 'bbbbbbbbbb2', 'cccccccccc3', 'dddddddddd4'];
const url = (id) => `https://youtu.be/${id}`;
// O tema claro das fotos, igual ao do theme-test.js.
const LIGHT = `/* @name Claro */
:root {
  color-scheme: light;
  --ink-rgb: 20 24 40;
  --shade-rgb: 70 80 110;
  --surface-rgb: 250 251 254;
  --bg: #eef1f7;
  --main: #f6f7fb;
  --sidebar: rgb(255 255 255 / 0.92);
  --panel: #ffffff;
  --panel-hover: #f0f2f8;
  --tile-bg: linear-gradient(180deg, #ffffff, #f2f4f9);
  --video-bg: #1a1d29;
  --text: #141828;
  --text-soft: #2a3045;
  --muted: #4c5370;
  --faint: #5b627c;
  --accent-text: #3340c0;
  --accent-2-text: #0a6a94;
  --violet-text: #5b3cc4;
  --live-text: #b4122f;
  --ok-text: #0f7a45;
  --warn-text: #8a5a00;
}
`;
const T = '.tile-yt[data-owner="Ana"]';

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const open = async (nick) => {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
    await ctx.route('https://i.ytimg.com/**', (route) => (SHOTS ? route.fulfill({ status: 200, contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="hsl(${route.request().url().charCodeAt(23) * 47 % 360} 45% 45%)"/></svg>` }) : route.fulfill({ status: 404, body: '' })));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    const enter = async () => {
      await page.goto(room.base);
      if (await page.locator('#nick').isVisible()) { await page.fill('#nick', nick); await page.click('#login-btn'); }
      await page.waitForSelector('#app:not([hidden])');
      await page.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});
      await page.evaluate(() => { if (document.getElementById('app').classList.contains('chat-shown')) document.getElementById('btn-chat-close').click(); });
    };
    await enter();
    return Object.assign(page, { enter });
  };
  const shot = async (page, name, sel = T) => { if (!SHOTS) return; await page.mouse.move(600, 3); await sleep(450); await page.locator(sel).screenshot({ path: `${SHOTS}/${name}.png` }); };
  const fake = async (page) => {
    for (const f of page.frames().filter((x) => x.url().includes('/embed/'))) { const v = await f.evaluate(() => ({ id: window.__fake.videoId, time: window.__fake.time, state: window.__fake.state })).catch(() => null); if (v) return v; }
    return null;
  };
  const start = async (page) => {
    await page.click('#btn-share-more');
    await page.locator('.img-menu-item', { hasText: 'Assistir YouTube' }).click();
    await page.waitForSelector(`${T} .yt-empty input`);
  };
  const stop = async (page) => { await page.click('#btn-share-more'); await page.locator('.img-menu-item', { hasText: 'Encerrar o YouTube' }).click(); await page.waitForSelector(T, { state: 'detached' }); };
  const put = async (page, link) => { const at = (await page.isVisible(`${T} .yt-empty input`)) ? '.yt-empty' : '.yt-queue .yt-link:not(.yt-queue-naming)'; await page.fill(`${T} ${at} input`, link); await page.press(`${T} ${at} input`, 'Enter'); };
  const card = (page) => page.evaluate((t) => { const c = document.querySelector(`${t} .yt-resume`); return c && !c.hidden ? { text: c.querySelector('b').textContent, title: c.querySelector('small').textContent } : null; }, T);
  const toggleQueue = (page) => page.evaluate((t) => document.querySelector(`${t} .yt-queue-btn`).click(), T);
  const rows = (page, where = '.yt-queue') => page.evaluate(([t, w]) => [...document.querySelectorAll(`${t} ${w} .yt-queue-item`)].map((r) => [...r.querySelectorAll('.yt-queue-name, small')].map((n) => n.textContent).join(' | ')), [T, where]);
  const seek = (page, at) => page.evaluate(([t, p]) => { const r = document.querySelector(`${t} .yt-progress`).getBoundingClientRect(); return { x: r.left + r.width * p, y: r.top + r.height / 2 }; }, [T, at]).then((p) => page.mouse.click(p.x, p.y));
  const sec = (text) => { const m = /(\d+):(\d\d)/.exec(text || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : -1; };

  const ana = await open('Ana'), bia = await open('Bia');
  await start(ana);
  check(!(await ana.$(`${T} .yt-continue`)), 'sem nada guardado, o quadro vazio fica como era');
  await put(ana, url(V[0]));
  await until(async () => (await fake(ana))?.state === 1);
  check(!(await card(ana)), 'um vídeo novo não pergunta nada');
  await toggleQueue(ana);
  await put(ana, url(V[1]));
  await until(async () => (await rows(ana)).length === 2);
  await put(ana, url(V[2]));
  await until(async () => (await rows(ana)).length === 3);
  await toggleQueue(ana);
  await until(async () => (await ana.evaluate((t) => document.querySelector(`${t} .yt-progress`).classList.contains('is-seekable'), T)));
  await ana.mouse.move(700, 400);
  await seek(ana, 0.5);
  const jumped = await until(async () => { const f = await fake(ana); return f.time > 130 && f; });
  check(jumped && jumped.time < 170, `a Ana avança até o meio (${JSON.stringify(jumped)})`);
  await sleep(11500); // o aviso de que está vendo, a cada 10 s

  // Salvar com nome.
  await toggleQueue(ana);
  await shot(ana, '01-fila');
  await ana.click(`${T} .yt-queue-save`);
  check(await ana.evaluate((t) => document.activeElement === document.querySelector(`${t} .yt-queue-naming input`), T), 'o botão de salvar abre o campo do nome, com o foco');
  await ana.keyboard.type('Noite de filmes');
  await bia.click(`${T} .yt-play-btn`).catch(() => bia.evaluate((t) => document.querySelector(`${t} .yt-play-btn`).click(), T));
  await until(async () => (await fake(ana)).state === 2);
  check(await ana.inputValue(`${T} .yt-queue-naming input`) === 'Noite de filmes' && await ana.evaluate((t) => document.activeElement === document.querySelector(`${t} .yt-queue-naming input`), T), 'alguém pausa enquanto digita: o campo continua igual');
  await shot(ana, '02-nome');
  await ana.keyboard.press('Enter');
  check(await until(() => ana.evaluate((t) => Boolean(document.querySelector(`${t} .yt-queue-save.is-saved`)) && !document.querySelector(`${t} .yt-queue-naming`), T)), 'salva: o botão fica marcado e o campo fecha');
  await ana.locator(`${T} .yt-queue-tab`, { hasText: 'Salvas' }).click();
  const savedRows = await until(async () => { const r = await rows(ana); return r.length === 1 && r; });
  check(/^Noite de filmes \| Vídeo 1 de 3 · 2:\d\d$/.test(savedRows?.[0] || ''), `a aba Salvas mostra o nome e onde parou (${savedRows})`);
  await toggleQueue(bia);
  check(await bia.locator(`${T} .yt-queue-tab`).count() === 1 && !(await rows(bia)).some((r) => r.includes('Noite')), 'a Bia, que não controla, não vê as da Ana');
  await toggleQueue(bia);

  // Encerrou e reiniciou o servidor: o quadro vazio oferece a fila e o vídeo pergunta.
  await stop(ana);
  await room.restart();
  await ana.enter(); await bia.enter();
  await start(ana);
  const offers = await until(async () => { const r = await rows(ana, '.yt-continue'); return r.length && r; });
  check(offers?.length === 1 && offers[0].startsWith('Noite de filmes | Vídeo 1 de 3'), `depois do reinício, o quadro vazio oferece a fila (${offers})`);
  await shot(ana, '03-vazio');
  await put(ana, url(V[0]));
  const asked = await until(() => card(ana));
  check(/^Continuar assistindo de 2:\d\d\?$/.test(asked?.text || '') && asked.title === '', `o mesmo vídeo pergunta (${JSON.stringify(asked)})`);
  await until(async () => (await fake(bia))?.state === 1);
  check(!(await card(bia)), 'só para quem pôs');
  await shot(ana, '04-cartao');
  await toggleQueue(ana);
  await shot(ana, '05-cartao-fila');
  const apart = await ana.evaluate((t) => { const c = document.querySelector(`${t} .yt-resume`).getBoundingClientRect(), q = document.querySelector(`${t} .yt-queue`).getBoundingClientRect(), m = document.querySelector(`${t} .tile-media, ${t}`).getBoundingClientRect(); return c.right <= q.left && c.left >= m.left && c.height < 120; }, T);
  check(apart, 'com a fila aberta, o cartão fica do lado dela');
  await ana.locator(`${T} .yt-resume .btn-primary`).click();
  const went = await until(async () => { const [a, b] = [await fake(ana), await fake(bia)]; return a.time > 120 && b.time > 120 && { a, b }; });
  check(went && Math.abs(went.a.time - sec(asked.text)) < 6 && !(await card(ana)), `Continuar leva os dois ao ponto (${JSON.stringify(went)})`);

  // Na fila: pergunta com o título e marca de onde começa.
  await put(ana, url(V[3]));
  await until(async () => (await rows(ana)).length === 2);
  check(!(await card(ana)), 'um vídeo nunca visto entra na fila sem perguntar');
  await ana.locator(`${T} .yt-queue-item:not(.is-now)`).getByRole('button', { name: 'Tocar agora' }).click();
  await until(async () => (await fake(ana)).id === V[3]);
  await put(ana, url(V[0]));
  const queued = await until(() => card(ana));
  check(queued && /^Continuar assistindo de 2:/.test(queued.text), `na fila também pergunta (${JSON.stringify(queued)})`);
  await shot(ana, '06-cartao-na-fila');
  await ana.locator(`${T} .yt-resume .btn-primary`).click();
  check(await until(async () => (await rows(ana)).some((r) => /\| A partir de 2:\d\d$/.test(r))), `e a fila diz de onde começa (${await rows(ana)})`);

  // Continuar a fila salva pela aba.
  await ana.locator(`${T} .yt-queue-tab`, { hasText: 'Salvas' }).click();
  await until(async () => (await rows(ana)).length >= 1);
  await shot(ana, '07-salvas');
  await ana.locator(`${T} .yt-queue-item`, { hasText: 'Noite de filmes' }).getByRole('button', { name: 'Continuar' }).click();
  const resumed = await until(async () => { const f = await fake(ana); return f.id === V[0] && f.time > 120 && f; });
  check(resumed && (await until(async () => (await rows(ana)).length === 3)), `a fila salva volta no ponto, com os outros vídeos (${JSON.stringify(resumed)}, ${await rows(ana)})`);
  check(await until(() => ana.evaluate((t) => document.querySelector(`${t} .yt-queue-tab[aria-selected="true"]`).textContent === 'Fila', T)), 'e a tela volta para a fila');
  await ana.locator(`${T} .yt-queue-tab`, { hasText: 'Salvas' }).click();
  const kept = await until(async () => { const r = await rows(ana); return r.length >= 2 && r; });
  check(kept?.length >= 2, `a que estava tocando ficou nas recentes (${kept})`);
  await shot(ana, '08-salvas-recentes');

  // Apagar: segurando.
  const before = (await rows(ana)).length;
  const trash = ana.locator(`${T} .yt-queue-item`).last().getByRole('button', { name: 'Apagar' });
  await trash.click();
  await sleep(400);
  check((await rows(ana)).length === before, 'um clique só não apaga');
  const box = await trash.boundingBox();
  await ana.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await ana.mouse.down(); await sleep(1300); await ana.mouse.up();
  check(await until(async () => (await rows(ana)).length === before - 1), 'segurar apaga');

  // Quadro pequeno e tema claro: nada sai do quadro.
  await toggleQueue(ana);
  await stop(ana);
  await start(ana);
  await until(async () => (await rows(ana, '.yt-continue')).length);
  await ana.setViewportSize({ width: 390, height: 780 });
  await sleep(500);
  const fits = () => ana.evaluate((t) => { const m = document.querySelector(t).getBoundingClientRect(); return [...document.querySelectorAll(`${t} .yt-resume:not([hidden]), ${t} .yt-continue, ${t} .yt-empty input`)].filter((n) => n.offsetParent).every((n) => { const r = n.getBoundingClientRect(); return r.left >= m.left - 1 && r.right <= m.right + 1; }); }, T);
  check(await fits(), 'no celular, o quadro vazio cabe');
  await shot(ana, '09-celular-vazio');
  await put(ana, url(V[0]));
  await until(() => card(ana));
  check(await fits() && await ana.evaluate((t) => { const m = document.querySelector(`${t} .yt-shield`).getBoundingClientRect(), c = document.querySelector(`${t} .yt-resume`).getBoundingClientRect(); return c.top >= m.top; }, T), 'no celular, o cartão cabe no vídeo');
  await shot(ana, '10-celular-cartao');
  await toggleQueue(ana);
  check(await ana.evaluate((t) => { const b = document.querySelector(`${t} .yt-resume .btn-primary`).getBoundingClientRect(); return Boolean(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.closest('.yt-resume')); }, T), 'com a fila aberta no celular, a pergunta fica por cima dela');
  await shot(ana, '11-celular-cartao-fila');
  await toggleQueue(ana);
  await ana.locator(`${T} .yt-resume .btn:not(.btn-primary)`).click();
  await sleep(300);
  check(!(await card(ana)) && (await fake(ana)).time < 60, 'Do começo fecha o cartão e deixa tocando do início');

  // Só para as fotos: o tema claro.
  if (SHOTS) {
    await ana.setViewportSize({ width: 1500, height: 900 });
    await stop(ana);
    await ana.addStyleTag({ content: LIGHT });
    await start(ana);
    await until(async () => (await rows(ana, '.yt-continue')).length);
    await shot(ana, '12-claro-vazio');
    await put(ana, url(V[0]));
    await until(() => card(ana));
    await toggleQueue(ana);
    await shot(ana, '13-claro-cartao-fila');
    await ana.locator(`${T} .yt-queue-tab`, { hasText: 'Salvas' }).click();
    await shot(ana, '14-claro-salvas');
  }

  check(!errors.length, `sem erros nas páginas (${errors.slice(0, 3).join('; ')})`);
  await browser.close();
  await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

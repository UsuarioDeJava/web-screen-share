// O dono do YouTube juntos muda: passado pelo menu (Passar o controle), sozinho quando ele fecha o
// quadro e quando cai sem voltar. Quem assume recebe o aviso e controla; para os outros, o vídeo
// continua. O player é o falso (youtube-fake.html). Servidor próprio.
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

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const open = async (nick) => {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
    await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
    await ctx.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.goto(room.base);
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});
    await page.evaluate(() => { if (document.getElementById('app').classList.contains('chat-shown')) document.getElementById('btn-chat-close').click(); });
    return page;
  };
  const fake = async (page) => {
    for (const f of page.frames().filter((x) => x.url().includes('/embed/'))) { const v = await f.evaluate(() => ({ time: window.__fake.time, state: window.__fake.state })).catch(() => null); if (v) return v; }
    return null;
  };
  const tile = (page) => page.evaluate(() => { const t = document.querySelector('.tile-yt'); return t && { hidden: t.hidden, owner: t.dataset.owner, name: t.querySelector('.tile-name').textContent, letter: t.querySelector('.tile-who .avatar').textContent.trim(), control: t.classList.contains('yt-can-control'), notice: t.querySelector('.yt-notice').hidden ? '' : t.querySelector('.yt-notice').textContent }; });
  const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('#notices .notice-text')].map((n) => n.textContent));
  const menu = (page) => page.evaluate(() => document.querySelector('.tile-yt .more-btn').click());
  const labels = (page) => page.evaluate(() => [...document.querySelectorAll('.img-menu-item')].map((n) => n.textContent.trim()));
  const playing = async (page) => (await fake(page))?.state === 1;

  const ana = await open('Ana');
  await ana.click('#btn-share-more');
  await ana.locator('.img-menu-item', { hasText: 'Assistir YouTube' }).click();
  await ana.fill('.tile-yt .yt-empty input', 'https://youtu.be/aaaaaaaaaa1'); await ana.keyboard.press('Enter');
  await until(() => playing(ana));
  const bia = await open('Bia'); await until(() => playing(bia)); await sleep(1500);
  const caio = await open('Caio'); await until(() => playing(caio)); await sleep(1500);

  // Pelo menu.
  await menu(ana);
  const items = await labels(ana);
  check(['Passar o controle', 'Parar de assistir', 'Encerrar para todos'].every((x) => items.includes(x)), `o menu do dono (${items})`);
  await ana.locator('.img-menu-item', { hasText: 'Passar o controle' }).click();
  await ana.locator('.img-menu-item', { hasText: 'Caio' }).waitFor();
  if (SHOTS) { await sleep(400); await ana.screenshot({ path: `${SHOTS}/host-menu.png` }); }
  await ana.locator('.img-menu-item', { hasText: 'Caio' }).click();
  const got = await until(async () => { const t = await tile(caio); return t.control && t; });
  check(got && got.name === 'Você', `o Caio assume (${JSON.stringify(got)})`);
  check(await until(async () => (await toasts(caio)).includes('Ana passou o YouTube para você.'), 2000), `e é avisado (${await toasts(caio)})`);
  if (SHOTS) { await sleep(400); await caio.screenshot({ path: `${SHOTS}/host-aviso.png` }); }
  const seen = await tile(bia);
  check(seen.owner === 'Caio' && seen.name === 'Caio' && seen.letter === 'C' && seen.notice === 'Caio controla o YouTube agora', `a Bia vê quem controla (${JSON.stringify(seen)})`);
  check(!(await toasts(bia)).some((t) => /passou o YouTube/.test(t)), 'o aviso é só de quem assume');
  check(!(await tile(ana)).control && await playing(ana) && await playing(bia), 'a Ana continua assistindo, sem controlar');
  await menu(bia);
  check(!(await labels(bia)).some((x) => /Passar o controle|Encerrar para todos/.test(x)), 'quem não é dono não passa nem encerra');
  await bia.keyboard.press('Escape');

  // Fechando o quadro: vai para quem está há mais tempo, a Ana.
  await caio.locator('.tile-yt').hover();
  await caio.click('.tile-yt .close-btn');
  check(await until(async () => (await tile(ana)).control) && await until(async () => (await toasts(ana)).includes('Caio parou de assistir. Agora você controla o YouTube.'), 2000), `o Caio fechou: volta para a Ana, com o aviso (${await toasts(ana)})`);
  check(await until(async () => (await tile(caio)).hidden) && !(await fake(caio)), 'para o Caio, o quadro fechou');
  check(await playing(ana) && await playing(bia), 'e continua tocando para os outros');

  // A Ana cai (a página some sem avisar): em uns 30 s, a Bia assume.
  const before = (await fake(bia)).time;
  const cdp = await ana.context().newCDPSession(ana);
  cdp.send('Page.crash').catch(() => {}); // nunca responde
  const taken = await until(async () => (await tile(bia)).control, 60000);
  check(taken && (await toasts(bia)).includes('Ana parou de assistir. Agora você controla o YouTube.'), `a Ana caiu: a Bia assume (${await toasts(bia)})`);
  check(await playing(bia) && (await fake(bia)).time > before + 5, 'sem parar o vídeo');

  // Sem mais ninguém assistindo (o Caio está com o quadro fechado), fechar acaba.
  await bia.locator('.tile-yt').hover();
  await bia.click('.tile-yt .close-btn');
  check(await until(async () => !(await tile(bia)) && !(await tile(caio))), 'sem ninguém assistindo, fechar encerra');

  check(!errors.length, `sem erros nas páginas (${errors.slice(0, 3).join('; ')})`);
  await browser.close();
  await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

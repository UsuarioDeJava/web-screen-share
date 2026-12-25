// A tecla Espaço: não aperta de novo o botão clicado com o mouse (o que chegou pelo teclado, sim) e,
// vendo um YouTube, pausa e continua. Sala e Configurações; servidor próprio, player falso.
const fs = require('fs');
const path = require('path');
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { webSettings, closeWebSettings } = require('./settings-helper.js');
const FAKE = fs.readFileSync(path.join(__dirname, 'youtube-fake.html'), 'utf8');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(60); } return v; };

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 }, permissions: ['microphone'] });
    await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
    await ctx.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript(() => { if (!localStorage.getItem('wss-chat-docked')) { localStorage.setItem('wss-chat-docked', '1'); localStorage.setItem('wss-chat', '1'); } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    const enter = async () => {
      await page.goto(room.base);
      if (await page.isVisible('#login-btn')) { await page.fill('#nick', 'Ana'); await page.click('#login-btn'); }
      await page.waitForSelector('#app:not([hidden])');
      await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
    };
    await enter();
    const space = async () => { await page.keyboard.press('Space'); await sleep(250); };

    // Um botão qualquer, sem YouTube: o de abrir a busca do chat.
    const presses = () => page.evaluate(() => window.__presses);
    await page.evaluate(() => { window.__presses = 0; document.getElementById('btn-people').addEventListener('click', () => { window.__presses += 1; }); });
    await page.click('#btn-people');
    check(await page.evaluate(() => document.activeElement?.id) === 'btn-people', 'o foco fica no botão clicado');
    await space(); await space();
    check(await presses() === 1, `Espaço não clica de novo no botão clicado com o mouse (${await presses()})`);
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await space();
    check(await page.evaluate(() => document.activeElement?.id) === 'btn-people' && await presses() === 2, 'chegando nele com o Tab, o Espaço aperta');

    // Vendo um YouTube.
    const start = async () => { await page.fill('#chat-input', 'https://youtu.be/aaaaaaaaaa1'); await page.press('#chat-input', 'Enter'); await page.locator('a[data-yt]').last().hover(); await page.locator('.link-pop-item', { hasText: 'Assistir agora' }).click(); await page.waitForSelector('.tile-yt iframe'); };
    await start();
    const tile = page.locator('.tile-yt').first();
    const playing = () => tile.locator('.yt-play, [data-icon=pause], [data-icon=play]').first().getAttribute('data-icon').then((i) => i === 'pause');
    const muted = () => tile.locator('[data-icon^=volume]').first().getAttribute('data-icon').then((i) => i === 'volumeX');
    await until(playing);
    await page.mouse.move(700, 850);
    await space();
    check(await until(async () => !(await playing())), 'sem nada em foco, Espaço pausa');
    await space();
    check(await until(playing), 'e continua');
    await tile.locator('[data-icon^=volume]').first().click();
    const was = await muted();
    await space();
    check(await muted() === was && await until(async () => !(await playing())), 'depois de clicar no alto-falante, Espaço pausa e não mexe no som');
    await tile.locator('input.volume').focus();
    await space();
    check(await until(playing), 'com a barrinha de volume em foco também');
    await page.focus('#chat-input'); await page.keyboard.type('oi oi'); await sleep(250);
    check(await page.inputValue('#chat-input') === 'oi oi' && await playing(), 'no campo do chat, Espaço é espaço');
    await page.fill('#chat-input', '');

    // Com as Configurações abertas: nem o vídeo nem o interruptor clicado mudam.
    const panel = await webSettings(page, 'notifications').catch(() => null) || await webSettings(page, 'profile');
    const id = await panel.evaluate(() => { const n = [...document.querySelectorAll('.switch input:not(:disabled)')].find((x) => x.closest('.switch').offsetParent); return n?.id || null; });
    check(Boolean(id), `um interruptor na aba (${id})`);
    const on = () => panel.locator(`#${id}`).isChecked();
    const before = await on();
    await panel.locator('.switch', { has: panel.locator(`#${id}`) }).click();
    await until(async () => (await on()) !== before); await sleep(400);
    await space();
    check(await on() !== before && await playing(), 'nas Configurações, o interruptor clicado não volta e o vídeo não pausa');
    await panel.locator(`#${id}`).evaluate((n) => { n.focus(); }); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await space();
    check(await until(async () => (await on()) === before), 'pelo teclado, o Espaço muda o interruptor');
    await closeWebSettings(page); await sleep(400);

    // Espaço escolhido para apertar para falar: é dele.
    await page.evaluate(() => localStorage.setItem('wss-keys', JSON.stringify({ ptt: 'Space' })));
    await enter();
    if (!(await page.locator('.tile-yt').count())) await start();
    await until(playing); await page.mouse.move(700, 850); await page.evaluate(() => document.activeElement?.blur());
    await space();
    check(await playing(), 'com o Espaço em apertar para falar, ele não pausa');
    check(!errors.length, `sem erros (${errors.join('; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

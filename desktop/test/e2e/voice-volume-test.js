// O volume da voz de cada pessoa, na lista: o balão do microfone com a porcentagem, a rodinha nele,
// o botão do alto-falante que silencia sem mexer na porcentagem, e tudo guardado ao recarregar.
// Só navegador, com o microfone falso do Chromium; servidor próprio.
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(80); } return v; };

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const errors = [];
  // O elemento de som de quem está na voz não fica na página: guarda cada um que nasce.
  const spy = () => { window.__audios = []; const make = document.createElement.bind(document); document.createElement = (tag, ...rest) => { const n = make(tag, ...rest); if (String(tag).toLowerCase() === 'audio') window.__audios.push(n); return n; }; const A = window.Audio; window.Audio = function (...args) { const n = new A(...args); window.__audios.push(n); return n; }; localStorage.setItem('wss-sidebar-docked', '1'); };
  const open = async (nick) => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 }, permissions: ['microphone'], deviceScaleFactor: 2 });
    await ctx.addInitScript(spy);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.goto(room.base);
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});
    return page;
  };
  try {
    const ana = await open('Ana'), bia = await open('Bia');
    await ana.click('#btn-voice'); await bia.click('#btn-voice');
    const row = ana.locator('.user', { hasText: 'Bia' }), mic = row.locator('.user-voice-btn');
    await mic.waitFor({ timeout: 10000 });
    const sound = () => ana.evaluate(() => { const a = window.__audios.filter((n) => n.srcObject).at(-1); return a && { volume: Math.round(a.volume * 100), muted: a.muted }; });
    check(await until(async () => (await sound())?.volume === 100), 'a voz da Bia chega em 100%');
    const tip = () => ana.evaluate(() => { const t = document.querySelector('.wss-tip'); return t && !t.hidden ? [...t.children].map((n) => n.textContent) : null; });
    const tipIs = (text) => until(async () => (await tip())?.[0] === text, 2500);

    await mic.hover();
    check(await tipIs('Na voz · volume 100%'), `o balão diz o volume (${await tip()})`);
    // A rodinha, com o mouse no microfone.
    for (let i = 0; i < 3; i += 1) { await ana.mouse.wheel(0, 100); await sleep(60); }
    check(await tipIs('Na voz · volume 85%') && (await sound()).volume === 85, `a rodinha baixa de 5 em 5, com o balão junto (${await tip()}, ${JSON.stringify(await sound())})`);
    if (SHOTS) await ana.screenshot({ path: `${SHOTS}/voz-balao.png`, clip: { x: 0, y: 0, width: 420, height: 300 } });
    await ana.mouse.wheel(0, -100);
    check(await tipIs('Na voz · volume 90%') && !(await ana.isVisible('.user-volume')), 'e sobe, sem abrir a barrinha');

    // Aberta: o alto-falante silencia e devolve, com a porcentagem no lugar.
    await mic.click();
    const slider = row.locator('.user-volume input'), mute = row.locator('.user-volume-mute'), percent = row.locator('.user-volume-value');
    await slider.evaluate((n) => { n.value = '15'; n.dispatchEvent(new Event('input', { bubbles: true })); });
    check((await sound()).volume === 15 && await percent.textContent() === '15%', 'a barrinha em 15%');
    await mute.click();
    check((await sound()).muted && await slider.inputValue() === '15' && await percent.textContent() === '15%' && await mute.getAttribute('aria-label') === 'Ativar som', 'silenciar mantém os 15%');
    if (SHOTS) { await ana.mouse.move(700, 600); await sleep(400); await ana.screenshot({ path: `${SHOTS}/voz-mudo.png`, clip: { x: 0, y: 0, width: 420, height: 300 } }); }
    await mic.hover();
    check(await tipIs('Na voz · silenciado para você') && await mic.evaluate((n) => n.classList.contains('is-muted')), `o microfone da lista mostra que está silenciado (${await tip()})`);
    check(await bia.evaluate(() => [...document.querySelectorAll('.user')].every((n) => !/silenciad/i.test(n.textContent + (n.querySelector('.user-voice-btn')?.dataset.tip || '')))), 'a Bia não fica sabendo');
    await mute.click();
    check(!(await sound()).muted && (await sound()).volume === 15, 'ativar volta nos mesmos 15%');
    await mute.click();
    await mic.hover(); await ana.mouse.wheel(0, -100); await sleep(100);
    check(!(await sound()).muted && (await sound()).volume === 20 && await percent.textContent() === '20%', 'aumentar com a rodinha tira do mudo, e a barrinha aberta acompanha');
    // A barrinha com a rodinha continua de 1 em 1.
    await slider.hover(); await sleep(400); await ana.mouse.wheel(0, 100); await sleep(100);
    check((await sound()).volume === 19, 'na barrinha, a rodinha segue de 1 em 1');

    // Silenciada, recarregou e voltou para a voz: continua.
    await mute.click();
    await ana.reload();
    if (await ana.isVisible('#login-btn')) { await ana.fill('#nick', 'Ana').catch(() => {}); await ana.click('#login-btn').catch(() => {}); }
    await ana.waitForSelector('#app:not([hidden])');
    if (await ana.isVisible('#btn-voice')) await ana.click('#btn-voice').catch(() => {});
    check(await until(async () => { const s = await sound(); return s?.muted && s.volume === 19; }, 12000), `ao recarregar, segue silenciada em 19% (${JSON.stringify(await sound())})`);
    check(!errors.length, `sem erros nas páginas (${errors.join('; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

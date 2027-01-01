// As opções da sala nas Configurações, no navegador (servidor próprio): cada uma na sua aba, todos os
// valores mudam sem erro e ficam salvos, e o que elas fazem na sala. No app: options-app-test.js.
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { webSettings, closeWebSettings } = require('./settings-helper.js');
const { FIELDS, changeAll } = require('./options-helper.js');
const fs = require('fs'); const path = require('path');
const FAKE = fs.readFileSync(path.join(__dirname, 'youtube-fake.html'), 'utf8');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  try {
    const open = async (name, { seed = {}, christmas = false } = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, permissions: ['microphone'] });
      ctx.setDefaultTimeout(8000);
      await ctx.route('**/api/time', (route) => route.fulfill({ json: { now: christmas ? Date.UTC(2026, 11, 24, 15) : Date.UTC(2026, 7, 5, 15) } }));
      await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
      await ctx.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
      await ctx.addInitScript((s) => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); }, { 'wss-chat': '1', 'wss-sidebar-docked': '1', ...seed });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await page.goto(room.base);
      await page.fill('#nick', name); await page.click('#login-btn');
      await page.waitForSelector('#app:not([hidden])');
      await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
      return page;
    };
    const toggleChat = (page) => page.evaluate(() => document.getElementById('btn-chat').click());
    const prefs = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('wss-prefs') || '{}'));
    const set = (page, change) => page.evaluate((c) => window.wssRoomSettings.action({ type: 'prefs-set', prefs: c }), change);
    const ana = await open('Ana', { christmas: true });

    // ---------- cada opção na sua aba, todos os valores ----------
    const frame = await webSettings(ana, 'appearance');
    if (SHOTS) for (const tab of ['appearance', 'voice', 'notifications', 'watch', 'clips']) {
      await frame.click(`#tab-${tab}`); await sleep(250);
      await frame.evaluate(() => { document.querySelector('.settings-content, main')?.scrollTo?.(0, 0); });
      await ana.screenshot({ path: `${SHOTS}/opcoes-${tab}.png` });
    }
    const result = await changeAll(frame, () => prefs(ana), { web: true });
    check(!result.wrongTab.length, `cada opção na aba certa (${FIELDS.length}) ${result.wrongTab.join(', ')}`);
    check(!result.failed.length, `${result.tried} valores mudados sem erro ${result.failed.join(', ')}`);
    // Nenhum campo ou botão colado no de cima, com e sem as linhas da qualidade do Replay (o servidor
    // que grava o replay esconde elas).
    const glued = [];
    for (const tab of ['appearance', 'voice', 'notifications', 'stream', 'watch', 'control', 'clips', 'connection', 'log']) {
      await frame.click(`#tab-${tab}`); await sleep(150);
      for (const server of tab === 'clips' ? [false, true] : [false]) glued.push(...await frame.evaluate(([t, off]) => {
        if (t === 'clips') { document.getElementById('clip-settings-card').hidden = false; for (const n of document.querySelectorAll('#clip-quality, [for=clip-quality], #clip-memory')) n.hidden = off; }
        const nodes = [...document.querySelectorAll(`#panel-${t} :is(select, textarea, .switch, .btn, .card, input:not([type=checkbox]))`)].filter((n) => n.getClientRects().length);
        const out = [];
        for (const a of nodes) for (const b of nodes) {
          if (a === b || a.contains(b) || b.contains(a)) continue;
          const A = a.getBoundingClientRect(), B = b.getBoundingClientRect(), gap = B.top - A.bottom;
          if (Math.min(A.right, B.right) - Math.max(A.left, B.left) > 2 && gap > -2 && gap < 6) out.push(`${t}: ${a.id || a.textContent.trim().slice(0, 20)} e ${b.id || b.textContent.trim().slice(0, 20)} (${gap.toFixed(1)} px)`);
        }
        return out;
      }, [tab, server]));
    }
    check(!glued.length, `nada colado nas Configurações ${glued.join(' | ')}`);
    await closeWebSettings(ana);
    await ana.evaluate(() => { localStorage.removeItem('wss-prefs'); });
    await ana.reload(); await ana.fill('#nick', 'Ana').catch(() => {}); await ana.click('#login-btn').catch(() => {}); await ana.waitForSelector('#app:not([hidden])');

    // ---------- datas festivas ----------
    const snowing = () => ana.evaluate(() => Boolean(document.querySelector('canvas.festive-fx')));
    await ana.waitForSelector('canvas.festive-fx');
    await set(ana, { festive: false }); const off = !(await snowing());
    await set(ana, { festive: true }); const on = await snowing();
    await ana.evaluate(() => document.documentElement.setAttribute('data-wss-economy', '')); await sleep(100);
    const eco = !(await snowing());
    await ana.evaluate(() => document.documentElement.removeAttribute('data-wss-economy')); await set(ana, { festive: false });
    check(off && on && eco, `o efeito da data desliga, volta e obedece ao modo econômico (${off}, ${on}, ${eco})`);

    // ---------- chat: hora, recolher, emojis ----------
    const bia = await open('Bia');
    const say = async (page, text) => { if (!(await page.isVisible('#chat-input'))) await toggleChat(page); await page.fill('#chat-input', text); await page.press('#chat-input', 'Enter'); };
    await say(ana, 'oi'); await say(bia, 'olá'); await ana.waitForFunction(() => document.querySelectorAll('.chat-msg').length === 2);
    const times = () => ana.evaluate(() => [...document.querySelectorAll('#chat-list time')].map((t) => t.textContent));
    const t24 = await times(); await set(ana, { clock: '12' }); const t12 = await times(); await set(ana, { clock: 'auto' });
    check(t24.every((t) => /^\d\d:\d\d$/.test(t)) && t12.every((t) => /[AP]M$/.test(t)), `a hora muda na mesma hora (${t24[0]} → ${t12[0]})`);
    const custom = ['👍', '🚀', '😎', '🍕', '🎮', '💯'], chatSet = ['🐐', '❤️', '😂', '😮', '😢', '🔥', '👏', '🎉', '💀', '🤔', '👀', '✅'];
    await set(ana, { reactEmojis: custom, chatEmojis: chatSet });
    await ana.locator('.chat-msg').last().hover(); await ana.locator('.chat-actions button').first().click();
    check(await ana.locator('.chat-picker-emoji').first().textContent() === '🐐', 'os emojis do chat são os escolhidos');
    await ana.locator('.chat-picker-emoji').first().click();
    check(await bia.locator('.chat-msg', { hasText: 'olá' }).locator('text=🐐').first().waitFor({ timeout: 4000 }).then(() => true, () => false), 'e a reação chega para os outros');
    const bad = await ana.evaluate(() => window.wssRoomSettings.action({ type: 'prefs-set', prefs: { reactEmojis: ['a', 'b', 'c', 'd', 'e', 'f'] } }).then(() => false, () => true));
    check(bad, 'uma lista sem emojis é recusada');

    // Recolher o chat: com o mouse fora, no tempo escolhido; Nunca fica aberto.
    const shown = () => bia.evaluate(() => document.getElementById('app').classList.contains('chat-shown'));
    const openChat = async () => { await bia.mouse.move(400, 500); if (await bia.evaluate(() => document.getElementById('app').classList.contains('show-chat'))) await toggleChat(bia); await toggleChat(bia); await bia.mouse.move(400, 500); await sleep(300); };
    // Com transmissão nenhuma, o chat fica no meio; um YouTube na sala traz ele para o lado.
    await say(ana, 'https://youtu.be/aaaaaaaaaa1'); await sleep(500); await ana.locator('a[data-yt]').last().hover(); await ana.locator('.link-pop-item').first().click();
    await bia.waitForSelector('.tile-yt:not([hidden])');
    await set(bia, { chatPeek: 3 }); await openChat(); const early = await shown(); await sleep(3300); const late = await shown();
    await set(bia, { chatPeek: 0 }); await openChat(); await sleep(3600); const never = await shown();
    check(early && !late && never, `o chat recolhe no tempo escolhido, e em Nunca fica (${early}, ${late}, ${never})`);

    // ---------- não perturbe e avisos ----------
    await toggleChat(ana).catch(() => {}); await sleep(200);
    if (await ana.evaluate(() => document.getElementById('app').classList.contains('show-chat'))) await toggleChat(ana);
    const notices = () => ana.evaluate(() => [...document.querySelectorAll('.notice')].filter((n) => /Bia/.test(n.textContent)).length);
    await set(ana, { dnd: 'on' }); check(await ana.isVisible('#btn-dnd'), 'Não perturbe ligado aparece ao lado do nick');
    await say(bia, '@Ana psiu'); await sleep(700); const quiet = await notices();
    await ana.click('#btn-dnd'); const cleared = !(await ana.isVisible('#btn-dnd')) && (await prefs(ana)).dnd === 'off';
    await set(ana, { noticeAt: 'bottom-left', noticeTime: 'long' });
    await say(bia, '@Ana agora sim'); await sleep(700); const loud = await notices();
    const place = await ana.evaluate(() => { const n = document.querySelector('.notice').getBoundingClientRect(), s = document.querySelector('.stage').getBoundingClientRect(); return { left: Math.round(n.left - s.left), bottom: Math.round(s.bottom - n.bottom) }; });
    check(quiet === 0 && loud > 0 && cleared, `com ele, nenhum aviso; clicar desliga e os avisos voltam (${quiet}, ${loud})`);
    check(place.left >= 0 && place.left < 40 && place.bottom >= 0 && place.bottom < 60, `os avisos vão para o canto escolhido (${JSON.stringify(place)})`);
    if (SHOTS) await ana.screenshot({ path: `${SHOTS}/opcoes-aviso-canto.png` });

    // ---------- tela cheia ----------
    const bar = () => ana.evaluate(() => { const t = document.fullscreenElement; return Boolean(t) && t.classList.contains('show-bar'); });
    await set(ana, { fsHide: 1 }); await ana.locator('.tile-yt').hover(); await ana.locator('.tile-yt .full-btn').click(); await sleep(300);
    await ana.mouse.move(600, 400); await ana.mouse.move(620, 420); const shownBar = await bar(); await sleep(1500); const hiddenBar = await bar();
    await set(ana, { fsHide: 0 }); await ana.mouse.move(640, 400); await sleep(2800); const kept = await bar();
    check(shownBar && !hiddenBar && kept, `os controles em tela cheia somem no tempo escolhido, e em Nunca ficam (${shownBar}, ${hiddenBar}, ${kept})`);
    await ana.evaluate(() => document.exitFullscreen()); await sleep(200);

    // ---------- YouTube dos outros sem abrir sozinho ----------
    const caio = await open('Caio', { seed: { 'wss-prefs': { autoYoutube: false } } });
    await sleep(700);
    const closed = await caio.evaluate(() => { const t = document.querySelector('.tile-yt'); return Boolean(t) && t.hidden; });
    await caio.locator('.watch-btn').first().click();
    const opened = await caio.waitForSelector('.tile-yt:not([hidden])', { timeout: 4000 }).then(() => true, () => false);
    await ana.locator('.tile-yt').hover(); await ana.locator('.tile-yt .tile-actions .icon-btn').first().click(); await sleep(500); // pausou: a sala mandou o estado de novo
    check(closed && opened && await caio.isVisible('.tile-yt'), `o YouTube dos outros espera o clique, e aberto continua (${closed}, ${opened})`);
    await caio.close();

    // ---------- voz: geral, acima de 100%, microfone e saídas ----------
    await ana.click('#btn-voice, #btn-voice-join').catch(() => {}); await bia.click('#btn-voice, #btn-voice-join').catch(() => {});
    await ana.waitForFunction(() => document.querySelector('.user-voice-btn'), null, { timeout: 8000 });
    await sleep(1500);
    const sound = () => ana.evaluate(() => { const a = document.querySelector('body > div[hidden] audio'); return a && { volume: a.volume, muted: a.muted }; });
    await set(ana, { voiceVolume: 50 }); const half = await sound();
    await set(ana, { voiceVolume: 180 }); await sleep(200); const loudVoice = await sound();
    await set(ana, { voiceVolume: 100 }); const normal = await sound();
    check(half?.volume === 0.5 && !half.muted && loudVoice.muted && loudVoice.volume === 1 && !normal.muted && normal.volume === 1, `volume das vozes: metade, acima de 100% por fora e de volta (${JSON.stringify([half, loudVoice, normal])})`);
    await ana.locator('.user-voice-btn').first().click();
    await ana.locator('.user-volume input').evaluate((n) => { n.value = '103'; n.dispatchEvent(new Event('input', { bubbles: true })); }); const snap = await ana.textContent('.user-volume-value');
    await ana.locator('.user-volume input').evaluate((n) => { n.value = '200'; n.dispatchEvent(new Event('input', { bubbles: true })); }); const max = await ana.textContent('.user-volume-value');
    check(snap === '100%' && max === '200%' && (await sound()).muted, `uma pessoa vai até 200%, com parada em 100% (${snap}, ${max})`);
    // O nível do microfone que sai: a Bia ouve mais alto com 200% e mais baixo com 10%.
    const level = () => bia.evaluate(async () => {
      const a = document.querySelector('body > div[hidden] audio'), ctx = new AudioContext(), an = ctx.createAnalyser(); an.fftSize = 2048;
      ctx.createMediaStreamSource(a.srcObject).connect(an); const buf = new Float32Array(an.fftSize); let top = 0;
      for (let i = 0; i < 60; i += 1) { an.getFloatTimeDomainData(buf); for (const v of buf) top = Math.max(top, Math.abs(v)); await new Promise((r) => setTimeout(r, 30)); }
      await ctx.close(); return top;
    });
    await set(ana, { agc: false, noise: false, echo: false }); await sleep(600);
    const l100 = await level(); await set(ana, { micVolume: 10 }); await sleep(700); const l10 = await level(); await set(ana, { micVolume: 60 }); await sleep(400); const l60 = await level(); await set(ana, { micVolume: 100 });
    check(l100 > 0.02 && l10 < l100 * 0.3 && l60 > l10 * 2.5 && l60 < l100, `o volume do microfone muda para quem ouve (100%: ${l100.toFixed(3)}, 60%: ${l60.toFixed(3)}, 10%: ${l10.toFixed(3)})`);
    await ana.evaluate(() => { window.__sinks = []; const real = HTMLMediaElement.prototype.setSinkId; HTMLMediaElement.prototype.setSinkId = function (id) { window.__sinks.push([this.parentElement?.hidden === true ? 'voz' : 'resto', id]); return real.call(this, '').catch(() => {}); }; document.body.append(Object.assign(document.createElement('video'), { id: 'um-video' })); });
    await set(ana, { output: 'fone', outputStreams: 'caixa' }); await sleep(150);
    const sinks = await ana.evaluate(() => window.__sinks);
    check(sinks.some(([w, id]) => w === 'voz' && id === 'fone') && sinks.some(([w, id]) => w === 'resto' && id === 'caixa') && !sinks.some(([w, id]) => w === 'voz' && id === 'caixa'), `voz e transmissões em saídas diferentes (${JSON.stringify(sinks)})`);
    await set(ana, { output: '', outputStreams: 'same' });

    check(!errors.length, `sem erros na página (${errors.join('; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

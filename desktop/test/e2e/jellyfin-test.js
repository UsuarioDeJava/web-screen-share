// Jellyfin juntos (só navegador, servidor próprio, com um Jellyfin de mentira e vídeos de verdade em
// jellyfin-media): conectar pelo painel, abrir pela setinha, navegar e buscar na biblioteca, assistir
// um arquivo direto e um convertido (em trechos) no mesmo ponto, pular, legenda e áudio de cada um,
// quem controla, fila, fechar e voltar pela lista, a queda da conexão, marcações e encerrar.
const fs = require('fs');
const path = require('path');
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { createFakeJellyfin } = require('../helpers/fake-jellyfin.cjs');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const media = (name) => fs.readFileSync(path.join(__dirname, 'jellyfin-media', name));

(async () => {
  const jf = await createFakeJellyfin({ media: { file: media('file.mp4'), init: media('init.mp4'), segments: [0, 1, 2, 3, 4, 5, 6].map((n) => media(`${n}.m4s`)), durations: [6, 6, 6, 6, 6, 6, 4], codecs: 'vp09.00.10.08,opus' } });
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [], seen = [];
  const until = async (fn, ms = 8000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(100); } return v; };
  const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/jellyfin-${name}.png` }) : null);
  try {
    // ---------- o painel ----------
    const admin = await browser.newPage({ locale: 'pt-BR', viewport: { width: 1100, height: 1000 } });
    admin.setDefaultTimeout(8000);
    admin.on('pageerror', (e) => errors.push(`painel: ${e.message}`));
    await admin.goto(`${room.base}/admin`);
    await admin.fill('#password', 'senha-do-teste-0001');
    await admin.keyboard.press('Enter');
    const card = admin.locator('.admin-jellyfin');
    const said = (text) => until(async () => (await card.locator('.admin-msg').textContent()).includes(text));
    await card.locator('[name=url]').fill(jf.url);
    await card.locator('[name=key]').fill('chave-errada-00000000');
    await card.locator('[type=submit]').click();
    check(await said('O Jellyfin não aceitou a chave de API.'), 'uma chave errada é recusada, com o motivo');
    await card.locator('[name=key]').fill(jf.key);
    await card.locator('[type=submit]').click();
    check(await said('Escolha o usuário da biblioteca'), 'conectado, pede o usuário da biblioteca');
    await card.locator('select').first().selectOption({ label: 'sala' });
    check(await said('Salvo.') && !(await card.locator('[name=key]').inputValue()), 'o usuário fica salvo e a chave some do campo');
    await admin.close();

    // ---------- a sala ----------
    const open = async (name) => {
      const ctx = await browser.newContext({ locale: 'pt-BR', viewport: { width: 1500, height: 900 } });
      await ctx.addInitScript(() => { const Real = window.WebSocket; window.__sockets = []; window.WebSocket = class extends Real { constructor(...a) { super(...a); window.__sockets.push(this); } }; });
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      page.on('request', (r) => seen.push(r.url()));
      page.on('websocket', (w) => w.on('framereceived', (f) => seen.push(String(f.payload))));
      await page.goto(`${room.base}/`);
      await page.fill('#nick', name);
      await page.click('#login-btn');
      await page.waitForSelector('#app:not([hidden])');
      await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
      return page;
    };
    const ana = await open('Ana'), bia = await open('Bia');
    const T = '.tile-jf';
    const now = (page) => page.evaluate(() => { const v = document.querySelector('.jf-video'); return { t: v.currentTime, src: v.getAttribute('src'), ok: !v.paused && v.readyState > 2, w: v.videoWidth }; });
    const playing = (from = 0.2) => until(async () => { const s = await Promise.all([now(ana), now(bia)]); return s.every((x) => x.ok && x.t > from) ? s : null; });
    const together = async (near) => { await sleep(1800); const s = await Promise.all([now(ana), now(bia)]); return s.every((x) => x.ok && (near === undefined || Math.abs(x.t - near) < 5)) && Math.abs(s[0].t - s[1].t) < 0.5 ? s : null; };
    const title = (page) => page.textContent(`${T} .yt-title`);
    const menu = async (page, ...path) => { await page.click(`${T} .more-btn`); for (const text of path) { await page.locator('.img-menu-item', { hasText: text }).last().click(); await sleep(300); } };
    const closeChat = (page) => page.evaluate(() => { if (document.getElementById('app').classList.contains('chat-shown')) document.getElementById('btn-chat-close').click(); });

    await ana.click('#btn-share-more');
    const items = await ana.evaluate(() => [...document.querySelectorAll('.img-menu-item')].map((b) => b.textContent.trim()));
    check(items.indexOf('Assistir Jellyfin') === items.indexOf('Assistir YouTube') + 1, `o menu tem Assistir Jellyfin logo abaixo do YouTube (${items})`);
    await ana.locator('.img-menu-item', { hasText: 'Assistir Jellyfin' }).click();
    await ana.waitForSelector('.jf-card');
    await closeChat(ana);
    await closeChat(bia);
    check((await ana.locator('.jf-library-pick').allTextContents()).join() === 'Filmes,Séries', 'a biblioteca abre no quadro, só com filmes e séries');
    check(await bia.textContent(`${T} .yt-empty`) === 'Esperando Ana escolher um vídeo' && !(await bia.isVisible('.jf-library')), 'os outros esperam');
    await shot(ana, 'biblioteca');
    // Entrar e voltar.
    await ana.locator('.jf-library-pick', { hasText: 'Séries' }).click();
    const at = (text) => until(() => ana.evaluate((t) => document.querySelector('.jf-lib-title').textContent === t && !document.querySelector('.jf-lib-body.is-loading'), text));
    await at('Séries');
    await ana.locator('.jf-card', { hasText: 'Estação Norte' }).click();
    await at('Estação Norte');
    await ana.locator('.jf-card', { hasText: 'Temporada 1' }).click();
    await at('Temporada 1');
    check(/T1 E1/.test(await ana.textContent('.jf-card')), 'série, temporada e episódio');
    await ana.click('.jf-lib-head .icon-btn >> nth=0');
    check(await at('Estação Norte'), 'voltar sobe um nível');
    await ana.fill('.jf-lib-search', 'mar');
    check(await until(async () => (await ana.locator('.jf-card-name').allTextContents()).join() === 'Mar Aberto'), 'a busca acha o filme');

    // ---------- arquivo direto ----------
    await ana.locator('.jf-card').click();
    check(await playing(), 'um clique toca para todos');
    check(await together(), 'no mesmo ponto');
    check(!(await ana.isVisible('.jf-library')) && await title(bia) === 'Mar Aberto', 'a biblioteca fecha e o título aparece');
    await bia.click(`${T} .yt-play-btn`);
    check(await until(async () => !(await now(ana)).ok && !(await now(bia)).ok), 'qualquer pessoa pausa');
    await ana.click(`${T} .yt-play-btn`);
    check(await playing(), 'e retoma');
    const bar = await ana.locator(`${T} .yt-progress`).boundingBox();
    const jump = (f) => ana.mouse.click(bar.x + bar.width * f, bar.y + 2);
    await jump(0.6);
    check(await until(async () => (await now(bia)).t > 23) && await together(25), 'um pulo leva os dois');

    const media = await ana.evaluate(() => navigator.mediaSession.metadata && { title: navigator.mediaSession.metadata.title, state: navigator.mediaSession.playbackState });
    check(media?.title === 'Mar Aberto', `o controle de mídia do sistema mostra o filme (${JSON.stringify(media)})`);
    await ana.mouse.move(700, 400);
    await ana.keyboard.press('Space');
    check(await until(async () => await ana.evaluate(() => document.querySelector('.tile-jf').classList.contains('is-paused')) && !(await now(bia)).ok), 'Espaço pausa para todos');
    await ana.keyboard.press('Space');
    check(await playing(), 'Espaço retoma');

    // ---------- convertido, em trechos ----------
    await ana.click('.jf-library-btn');
    await ana.fill('.jf-lib-search', 'noite');
    await until(async () => (await ana.locator('.jf-card-name').allTextContents()).join() === 'Noite Clara');
    await ana.locator('.jf-card').click();
    await ana.locator('.img-menu-item', { hasText: 'Assistir agora' }).click();
    check(await until(async () => await title(bia) === 'Noite Clara') && await playing(), 'troca o vídeo com outro tocando');
    check((await now(ana)).src.startsWith('blob:') && await together(), 'o convertido entra em trechos, no mesmo ponto');
    for (const [f, t] of [[0.7, 28], [0.2, 8]]) { await jump(f); check(await until(async () => Math.abs((await now(bia)).t - t) < 2) && await together(t + 1), `pulo para ${t} s`); }

    // Legenda, áudio: de cada um.
    await menu(ana, 'Legendas', 'Português');
    const cue = (page) => page.evaluate(() => [...(document.querySelector('.jf-video track')?.track.activeCues || [])].map((c) => c.text).join());
    check(await until(async () => await cue(ana) === 'Olá da legenda') && await cue(bia) === '', 'a legenda é só de quem ligou');
    const before = (await now(ana)).src;
    await menu(ana, 'Áudio', 'Inglês');
    check(await until(async () => { const s = await now(ana); return s.src !== before && s.ok; }) && await together(), 'outro áudio, e segue no mesmo ponto');

    // ---------- quem controla, a fila ----------
    check(!(await bia.isVisible('.jf-library-btn')), 'quem não controla não escolhe');
    await menu(ana, 'Quem controla', 'Todos podem adicionar');
    await ana.keyboard.press('Escape');
    await ana.keyboard.press('Escape');
    check(await until(() => bia.isVisible('.jf-library-btn')), 'com a fila aberta, a Bia abre a biblioteca');
    await bia.click('.jf-library-btn');
    await bia.locator('.jf-card', { hasText: 'Mar Aberto' }).click();
    check(await until(async () => await ana.textContent(`${T} .yt-queue-count`) === '1'), 'e põe na fila');
    await shot(bia, 'fila');
    await jump(0.96);
    check(await until(async () => await title(ana) === 'Mar Aberto', 9000) && await playing(), 'no fim, o próximo da fila');

    // ---------- marcações, fechar e voltar, queda ----------
    await ana.locator(`${T} .react-btn`).click();
    await ana.locator(`${T} .react-pop button`).first().click();
    check(await until(() => bia.evaluate(() => document.querySelector('.tile-jf .tile-fx').childElementCount > 0), 2500), 'a reação aparece por cima para os outros');
    await bia.click(`${T} .close-btn`);
    check(await until(async () => !(await now(bia)).src), 'fechar o quadro para o vídeo');
    await bia.evaluate(() => document.querySelector('.watch-btn[aria-label="Assistir o Jellyfin de Ana"]').click());
    check(await playing() && await together(), 'volta pela lista de pessoas, no ponto certo');
    await bia.evaluate(() => window.__sockets.forEach((s) => s.close()));
    await sleep(2500);
    check(await playing() && await together(), 'depois de a conexão cair, continua');
    await ana.evaluate(() => window.__sockets.forEach((s) => s.close()));
    await sleep(2500);
    check(await playing() && await ana.evaluate(() => document.querySelector('.tile-jf').classList.contains('yt-can-control')), 'quem abriu cai e volta controlando');

    await ana.click('#btn-share-more');
    await ana.locator('.img-menu-item', { hasText: 'Encerrar o Jellyfin' }).click();
    check(await until(async () => !(await ana.$(T)) && !(await bia.$(T))), 'encerrar tira o quadro de todos');
    check(!seen.some((s) => s.includes(jf.key) || s.includes(jf.url.slice(7)) || s.includes('segredo.mkv')), 'nem a chave, nem o endereço, nem o arquivo chegam ao navegador');
  } catch (err) { check(false, `parou: ${err.message}`); } finally {
    check(!errors.length, `sem erros na página (${errors})`);
    await browser.close();
    await room.close();
    await jf.close();
  }
  process.exit(failures ? 1 : 0);
})();

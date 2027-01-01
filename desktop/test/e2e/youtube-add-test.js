// Pôr um vídeo do YouTube na sala sem passar pelo campo do quadro: Ctrl+V em qualquer lugar, um
// link largado na sala (arrastado do site), o popup do link no chat e o caso de dois YouTubes
// abertos (a pessoa escolhe). O player é o falso (youtube-fake.html). Servidor próprio.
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
const V = ['aaaaaaaaaa1', 'bbbbbbbbbb2', 'cccccccccc3', 'dddddddddd4', 'eeeeeeeeee5', 'ffffffffff6', 'gggggggggg7', 'hhhhhhhhhh8'];
const watchUrl = (id) => `https://www.youtube.com/watch?v=${id}&pp=ygUEdGVzdA%3D%3D`;

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const open = async (nick, options = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'], ...options });
    await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
    await ctx.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript(() => { localStorage.setItem('wss-chat-docked', '1'); localStorage.setItem('wss-chat', '1'); }); // o chat fixado do lado
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    await page.goto(room.base);
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});
    return page;
  };
  const ana = await open('Ana'), bia = await open('Bia');
  // Cada YouTube na tela: de quem é, o vídeo tocando e quantos na fila.
  const state = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.tile-yt:not([hidden])')].map((t) => [t.dataset.owner,
    { video: /embed\/([\w-]{11})/.exec(t.querySelector('iframe')?.src || '')?.[1] || null, queue: Number(t.querySelector('.yt-queue-count').textContent) || 0 }])));
  const queued = (page, owner) => page.evaluate(async (o) => {
    const t = document.querySelector(`.tile-yt[data-owner="${o}"]`), panel = t.querySelector('.yt-queue'), was = panel.hidden;
    if (was) t.querySelector('.yt-queue-btn').click();
    const ids = [...panel.querySelectorAll('.yt-queue-item:not(.is-now) img')].map((i) => /vi\/([\w-]{11})/.exec(i.src)?.[1]);
    if (was) t.querySelector('.yt-queue-btn').click();
    return ids;
  }, owner);
  const toasts = (page) => page.evaluate(() => [...document.querySelectorAll('#notices .notice-text')].map((n) => n.textContent));
  const paste = async (page, text) => { await page.evaluate((t) => navigator.clipboard.writeText(t), text); await page.keyboard.press('Control+V'); };
  const blur = (page) => page.evaluate(() => document.activeElement?.blur());
  // O arraste de fora: os eventos que o navegador manda, com o endereço só legível ao largar.
  const drag = (page, sel, { url, files = false }, phase) => page.evaluate(({ sel, url, files, phase }) => {
    const data = new DataTransfer();
    data.setData('text/uri-list', url); data.setData('text/plain', url);
    if (files) data.items.add(new File([new Uint8Array(20)], 'capa.jpg', { type: 'image/jpeg' }));
    const node = document.querySelector(sel);
    const fire = (type) => { const e = new DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer: data, clientX: 400, clientY: 300 }); node.dispatchEvent(e); return e.defaultPrevented; };
    if (phase === 'over') return { accepted: fire('dragover'), text: document.querySelector('.yt-drop.is-on')?.textContent || null };
    fire('dragover');
    return { accepted: fire('drop'), text: document.querySelector('.yt-drop.is-on')?.textContent || null };
  }, { sel, url, files, phase });

  // Sem YouTube aberto: colar não faz nada; o chat oferece só Assistir agora.
  await blur(ana);
  await paste(ana, watchUrl(V[0]));
  await sleep(500);
  check(!Object.keys(await state(ana)).length, 'sem YouTube na tela, colar não abre nada');
  const say = async (page, text) => { await page.evaluate(() => { if (!document.getElementById('app').classList.contains('show-chat')) document.getElementById('btn-chat').click(); }); await page.fill('#chat-input', text); await page.press('#chat-input', 'Enter'); };
  await say(bia, `olha esse ${watchUrl(V[0])} e o site https://exemplo.com/a`);
  await ana.waitForSelector('a[data-yt]', { timeout: 5000 });
  const gone = (page) => until(() => page.evaluate(() => getComputedStyle(document.querySelector('.link-pop')).display === 'none'), 1500);
  // O popup do link: passa o mouse no último (ou no n-ésimo) e lê os botões.
  const away = async (page) => { await page.mouse.move(420, 300); await gone(page); };
  const pop = async (page, n = -1) => { await page.locator('.chat-msg:last-of-type a[data-yt]').nth(n).hover(); await page.waitForSelector('.link-pop:not([hidden])', { timeout: 3000 }).catch(() => {}); };
  const press = async (page, text, n = -1) => { await pop(page, n); await page.locator('.link-pop-item', { hasText: text }).click(); };
  const buttons = async (page) => { await away(page); await pop(page); const list = await page.evaluate(() => [...document.querySelectorAll('.link-pop:not([hidden]) button')].map((b) => b.textContent)); await away(page); return list; };
  check(await ana.evaluate(() => !document.querySelector('.link-pop:not([hidden])') && !document.querySelector('.chat-msg button')), 'a mensagem fica só com o link');
  check((await buttons(ana)).join() === 'Assistir agora', `um link no chat, sem YouTube aberto: ${await buttons(ana)}`);
  await press(ana, 'Assistir agora');
  const first = await until(async () => (await state(ana)).Ana?.video && state(ana));
  check(first?.Ana?.video === V[0], `Assistir agora abre um YouTube com o vídeo (${JSON.stringify(first)})`);
  check(await until(async () => (await buttons(ana)).join() === 'Assistir agora,Adicionar à fila', 3000), `vendo um, aparece também a fila: ${await buttons(ana)}`);
  check((await buttons(bia)).join() === 'Assistir agora', 'quem não controla não vê a fila');
  await pop(ana);
  const spot = await ana.evaluate(() => { const a = document.querySelector('.chat-msg:last-of-type a[data-yt]').getBoundingClientRect(), p = document.querySelector('.link-pop').getBoundingClientRect(); return { apart: p.top >= a.bottom || p.bottom <= a.top, inside: p.left >= 0 && p.right <= innerWidth && p.bottom <= innerHeight }; });
  check(spot.apart && spot.inside, `o popup não cobre o link nem sai da tela (${JSON.stringify(spot)})`);
  if (SHOTS) { await sleep(300); await ana.screenshot({ path: `${SHOTS}/yt-popup.png` }); }
  await ana.locator('.link-pop').hover(); await sleep(500);
  check(await ana.isVisible('.link-pop'), 'o mouse chega nele sem ele sumir');
  await pop(ana);
  await ana.evaluate(() => document.getElementById('chat-list').dispatchEvent(new Event('scroll')));
  const shut = await gone(ana), linkBox = await ana.locator('.chat-msg:last-of-type a[data-yt]').last().boundingBox();
  await ana.mouse.move(linkBox.x + 12, linkBox.y + linkBox.height / 2);
  await ana.waitForSelector('.link-pop:not([hidden])', { timeout: 1500 }).catch(() => {});
  check(shut && await ana.isVisible('.link-pop'), 'a conversa rolou com o mouse no link: fecha, e mexer nele abre de novo');
  await away(ana);
  check(!(await ana.isVisible('.link-pop')), 'some ao tirar o mouse');
  await ana.locator('.chat-msg:last-of-type a[data-yt]').focus(); await ana.keyboard.press('Shift+Tab'); await ana.keyboard.press('Tab');
  await ana.keyboard.press('ArrowDown');
  check(await ana.evaluate(() => document.activeElement?.className === 'link-pop-item'), 'pelo teclado também: a seta entra no popup');
  await ana.keyboard.press('Escape');
  check(await gone(ana) && await ana.evaluate(() => Boolean(document.activeElement?.dataset.yt)), 'Esc fecha e volta para o link');
  const other = await ana.evaluate(() => [...document.querySelectorAll('.chat-msg:last-of-type a')].map((a) => Boolean(a.dataset.yt)));
  check(other.join() === 'true,false', 'link de outro site fica sem popup');

  // Ctrl+V em qualquer lugar da sala.
  await blur(ana);
  await paste(ana, watchUrl(V[1]));
  check(await until(async () => (await state(ana)).Ana.queue === 1), 'Ctrl+V fora de um campo: vai para a fila');
  // O estado novo chega antes da resposta, e o aviso é da resposta.
  check(await until(async () => (await toasts(ana)).includes('Vídeo adicionado à fila.'), 2000), `com o aviso (${await toasts(ana)})`);
  await ana.locator('.tile-yt .volume').focus();
  await paste(ana, `https://youtu.be/${V[2]}?t=30`);
  check(await until(async () => (await state(ana)).Ana.queue === 2), 'com o volume em foco também');
  await blur(ana);
  for (const text of ['um texto qualquer', 'https://exemplo.com/watch?v=aaaaaaaaaa1', 'aaaaaaaaaa1', `veja ${watchUrl(V[3])}`]) await paste(ana, text);
  await sleep(500);
  check((await state(ana)).Ana.queue === 2, 'outro texto colado não entra');
  await ana.focus('#chat-input');
  await paste(ana, watchUrl(V[3]));
  await sleep(300);
  check((await state(ana)).Ana.queue === 2 && (await ana.inputValue('#chat-input')).includes(V[3]), 'no campo do chat, o link vai para o texto');
  await ana.fill('#chat-input', '');

  // Largado na sala.
  await blur(ana);
  const over = await drag(ana, '.tile-yt .yt-shield', { url: watchUrl(V[3]), files: true }, 'over');
  check(over.accepted && over.text === 'Solte para adicionar à fila', `arrastando por cima do vídeo (${JSON.stringify(over)})`);
  if (SHOTS) { await sleep(300); await ana.screenshot({ path: `${SHOTS}/yt-largar.png` }); }
  const dropped = await drag(ana, '.topbar', { url: watchUrl(V[3]), files: true }, 'drop');
  check(dropped.accepted && dropped.text === null && await until(async () => (await state(ana)).Ana.queue === 3), 'largado na barra de cima: vai para a fila');
  await drag(ana, '#chat-list', { url: watchUrl(V[4]), files: true }, 'drop');
  check(await until(async () => (await state(ana)).Ana.queue === 4) && !(await ana.isVisible('#chat-tray')), 'largado em cima do chat também, sem anexar a capa');
  const picture = await drag(ana, '#chat-list', { url: 'https://exemplo.com/foto.jpg', files: true }, 'over');
  check(picture.text === null, 'uma imagem em cima do chat continua sendo do chat');
  await drag(ana, '.topbar', { url: 'https://exemplo.com/' }, 'drop');
  check(await until(async () => (await toasts(ana)).includes('Esse não é um link de vídeo do YouTube.')), 'outro link: avisa');
  check((await queued(ana, 'Ana')).join() === V.slice(1, 5).join(), `a fila na ordem (${await queued(ana, 'Ana')})`);

  // Quem só assiste: colar avisa; largar abre o próprio.
  await blur(bia);
  await paste(bia, watchUrl(V[5]));
  check(await until(async () => (await toasts(bia)).some((t) => /quem ele escolheu controlam/.test(t))), 'sem controlar, colar diz por quê');

  // Quem controla › Todos podem adicionar à fila: a Bia adiciona, e só isso.
  const openWho = async () => { await ana.evaluate(() => document.querySelector('.tile-yt[data-owner="Ana"] .more-btn').click()); await sleep(350); await ana.locator('.img-menu-item', { hasText: 'Quem controla' }).click(); await sleep(350); }; // a animação do menu acaba
  const everyone = ana.locator('.img-menu-item.is-switch', { hasText: 'Todos podem adicionar à fila' });
  await openWho();
  check(await everyone.getAttribute('aria-checked') === 'false', 'Todos podem adicionar à fila começa desligado');
  if (SHOTS) { await sleep(400); await ana.screenshot({ path: `${SHOTS}/yt-todos-off.png` }); }
  await everyone.click();
  await sleep(400);
  check(await everyone.isVisible() && await everyone.getAttribute('aria-checked') === 'true', 'liga sem fechar o menu');
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/yt-todos-on.png` });
  await ana.keyboard.press('Escape'); await ana.keyboard.press('Escape');
  check(await until(async () => (await buttons(bia)).join() === 'Assistir agora,Adicionar à fila'), 'a Bia passa a ver Adicionar à fila no chat');
  await press(bia, 'Adicionar à fila');
  check(await until(async () => (await state(bia)).Ana.queue === 5), 'e adiciona pelo chat');
  await blur(bia);
  await paste(bia, watchUrl(V[6]));
  check(await until(async () => (await state(bia)).Ana.queue === 6), 'e com Ctrl+V');
  check((await drag(bia, '.topbar', { url: watchUrl(V[6]) }, 'over')).text === 'Solte para adicionar à fila', 'e largando na sala');
  const may = await bia.evaluate(() => { const t = document.querySelector('.tile-yt'), p = t.querySelector('.yt-queue'); if (p.hidden) t.querySelector('.yt-queue-btn').click(); return { field: Boolean(p.querySelector('form')), edit: p.querySelectorAll('.yt-queue-item button').length, seek: t.querySelector('.yt-progress').classList.contains('is-seekable') }; });
  check(may.field && may.edit === 0 && !may.seek, `na fila, a Bia tem o campo, mas não tira nem pula (${JSON.stringify(may)})`);
  if (SHOTS) { await sleep(300); await bia.screenshot({ path: `${SHOTS}/yt-todos-bia.png` }); }
  await bia.evaluate(() => document.querySelector('.tile-yt .yt-queue-btn').click());
  await openWho(); await everyone.click(); await ana.keyboard.press('Escape'); await ana.keyboard.press('Escape');
  check(await until(async () => (await buttons(bia)).join() === 'Assistir agora'), 'desligou: o botão some para a Bia');
  await ana.evaluate(() => { const t = document.querySelector('.tile-yt[data-owner="Ana"]'); if (t.querySelector('.yt-queue').hidden) t.querySelector('.yt-queue-btn').click(); });
  for (const left of [5, 4]) { await ana.locator('.tile-yt[data-owner="Ana"] .yt-queue-item button').last().click(); await until(async () => (await state(ana)).Ana.queue === left); }
  await ana.evaluate(() => document.querySelector('.tile-yt[data-owner="Ana"] .yt-queue-btn').click());

  const asViewer = await drag(bia, '.topbar', { url: watchUrl(V[5]) }, 'over');
  check(asViewer.text === 'Solte para assistir', `sem controlar, largar assiste (${asViewer.text})`);
  await drag(bia, '.topbar', { url: watchUrl(V[5]) }, 'drop');
  const both = await until(async () => { const s = await state(bia); return s.Bia?.video === V[5] && s; });
  check(both && both.Ana.queue === 4, `abre o da Bia, e o da Ana fica como estava (${JSON.stringify(both)})`);

  // Dois que a Bia controla: ela escolhe.
  await ana.evaluate(() => document.querySelector('.tile-yt[data-owner="Ana"] .more-btn').click());
  await sleep(350);
  await ana.locator('.img-menu-item', { hasText: 'Quem controla' }).click();
  await sleep(350);
  await ana.locator('.img-menu-item', { hasText: 'Bia' }).click();
  await sleep(400);
  await blur(bia);
  await bia.mouse.move(700, 400);
  await paste(bia, watchUrl(V[6]));
  await bia.waitForSelector('.img-menu', { timeout: 3000 }).catch(() => {});
  const menu = await bia.evaluate(() => [...document.querySelectorAll('.img-menu-label')].map((n) => n.textContent));
  check(menu.join() === 'Adicionar em qual fila?,YouTube de Ana,O seu YouTube' || menu.join() === 'Adicionar em qual fila?,O seu YouTube,YouTube de Ana', `com dois, pergunta em qual (${menu})`);
  if (SHOTS) await bia.screenshot({ path: `${SHOTS}/yt-qual.png` });
  await bia.locator('.img-menu-item', { hasText: 'YouTube de Ana' }).click();
  check(await until(async () => (await state(bia)).Ana.queue === 5) && (await state(bia)).Bia.queue === 0, 'e vai para o escolhido');
  await say(ana, `https://youtu.be/${V[7]} e https://youtu.be/${V[0]}`);
  await bia.waitForFunction(() => document.querySelectorAll('.chat-msg:last-of-type a[data-yt]').length === 2, null, { timeout: 5000 }).catch(() => {});
  await press(bia, 'Assistir agora', 0);
  await bia.locator('.img-menu-item', { hasText: 'O seu YouTube' }).click();
  const playing = () => Promise.all(bia.frames().filter((f) => /embed/.test(f.url())).map((f) => f.evaluate(() => window.__fake.videoId).catch(() => null)));
  check(await until(async () => (await playing()).includes(V[7])), `com dois links, o popup é o do link apontado: Assistir agora troca o vídeo do escolhido (${await playing()})`);

  // A escolha fica para o próximo YouTube da mesma pessoa.
  await openWho(); await everyone.click(); await sleep(300); await ana.keyboard.press('Escape'); await ana.keyboard.press('Escape');
  await ana.click('#btn-share-more'); await ana.locator('.img-menu-item', { hasText: 'Encerrar o YouTube' }).click();
  await until(async () => !(await state(ana)).Ana);
  await press(ana, 'Assistir agora');
  await until(async () => (await state(ana)).Ana?.video);
  await openWho();
  check(await everyone.getAttribute('aria-checked') === 'true', 'aberto de novo, continua ligado');

  // No celular, tocar no link abre o popup em vez do site.
  const caio = await open('Caio', { viewport: { width: 400, height: 800 }, isMobile: true, hasTouch: true });
  if (!(await caio.locator('a[data-yt]').first().isVisible())) await caio.locator('#btn-chat').tap();
  await caio.keyboard.press('Tab'); // depois de usar o teclado, o toque também dá o foco ao link
  await caio.locator('a[data-yt]').last().tap();
  await caio.waitForSelector('.link-pop:not([hidden])', { timeout: 3000 }).catch(() => {});
  const phone = await caio.evaluate(() => { const r = document.querySelector('.link-pop').getBoundingClientRect(); return { items: [...document.querySelectorAll('.link-pop button')].map((b) => b.textContent).join(), inside: r.left >= 0 && r.right <= innerWidth }; });
  check(phone.items === 'Assistir agora,Adicionar à fila,Abrir no YouTube' && phone.inside && caio.context().pages().length === 1, `no toque, o popup com o link do site também (${JSON.stringify(phone)})`);
  if (SHOTS) { await sleep(300); await caio.screenshot({ path: `${SHOTS}/yt-popup-celular.png` }); }

  check(!errors.length, `sem erros nas páginas (${errors.slice(0, 3).join('; ')})`);
  await browser.close();
  await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// Imagens no chat: escolher pelo botão, colar e arrastar; as imagens ficam na bandeja dentro
// do campo (X para tirar, + para adicionar, clicar para editar) e vão com a próxima mensagem
// (várias: uma mensagem só, em mosaico). A Bia vê a miniatura no tamanho certo e
// abre ela inteira; imagem grande demais diminui antes de enviar; não imagem dá erro.
const { chromium } = require('./playwright.cjs');
const fs = require('fs'); const path = require('path');
const BASE = 'http://localhost:3002';
const { io } = require(path.resolve(__dirname, '..', '..', '..', 'bots', 'node_modules', 'socket.io-client'));
const ICON = fs.readFileSync(path.resolve(__dirname, '..', '..', 'pages', 'icon.png'));
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SHOTS = process.env.SHOTS || null;
const tray = (page) => page.evaluate(() => {
  const t = document.getElementById('chat-tray');
  return { shown: !t.hidden && t.getBoundingClientRect().height > 0, inField: t.parentElement?.id === 'chat-field',
    names: [...t.querySelectorAll('.chat-tray-item img')].map((i) => i.alt), add: !document.getElementById('chat-tray-add').hidden };
});
const trayGone = (page) => page.waitForFunction(() => document.getElementById('chat-tray').hidden, null, { timeout: 5000 }).then(() => true, () => false);
const lastImage = (page) => page.evaluate(() => {
  const li = [...document.querySelectorAll('#chat-list .chat-msg')].at(-1);
  const img = li?.querySelector('.chat-image img');
  return li ? { text: li.querySelector('.chat-text')?.textContent || '', src: img?.getAttribute('src') || null, loaded: Boolean(img?.complete && img.naturalWidth), width: li.querySelector('.chat-image')?.getBoundingClientRect().width || 0 } : null;
});

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const open = async (name, init = null) => {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
    if (init) await ctx.addInitScript(init);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', `${name}${Date.now() % 1000}`); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await page.evaluate(() => { const btn = document.getElementById('btn-chat'); if (document.getElementById('app').classList.contains('show-chat')) btn.click(); btn.click(); });
    await sleep(500);
    return page;
  };
  const ana = await open('Ana');
  const bia = await open('Bia');

  // Pelo botão: a imagem aparece na bandeja dentro do campo e vai com o texto.
  await ana.setInputFiles('#chat-image-file', { name: 'icone.png', mimeType: 'image/png', buffer: ICON });
  await sleep(300);
  let t = await tray(ana);
  check(t.shown && t.inField && t.names.join() === 'icone.png' && t.add, `escolheu: a imagem na bandeja dentro do campo, com o + (${JSON.stringify(t)})`);
  await ana.fill('#chat-input', 'olha isso');
  await ana.press('#chat-input', 'Enter');
  await bia.waitForFunction(() => { const li = [...document.querySelectorAll('#chat-list .chat-msg')].at(-1); return li?.querySelector('.chat-text')?.textContent === 'olha isso' && li.querySelector('.chat-image img')?.naturalWidth > 0; }, null, { timeout: 10000 }).catch(() => {});
  let got = await lastImage(bia);
  check(got && got.text === 'olha isso' && /^\/chat-image\/[a-f0-9]{32}\.png$/.test(got.src || '') && got.loaded, `a Bia recebe o texto e a imagem (${JSON.stringify(got)})`);
  check(got && got.width > 40 && got.width <= 262, `miniatura no tamanho certo (${got && got.width}px)`);
  check(await trayGone(ana) && (await ana.inputValue('#chat-input')) === '', 'depois de mandar, o campo fica vazio');
  const served = await bia.evaluate(async (src) => { const r = await fetch(src); return { ok: r.ok, type: r.headers.get('content-type'), cache: r.headers.get('cache-control') }; }, got.src);
  check(served.ok && served.type === 'image/png' && /immutable/.test(served.cache), `o servidor entrega a imagem (${JSON.stringify(served)})`);
  // Abrir inteira.
  await bia.locator('#chat-list .chat-msg:last-child .chat-image').click();
  check(await bia.evaluate(() => document.getElementById('image-view').open && document.getElementById('image-view-img').getAttribute('src').startsWith('/chat-image/')), 'clicar abre a imagem inteira');
  await bia.keyboard.press('Escape');
  await bia.waitForFunction(() => !document.getElementById('image-view').open, null, { timeout: 2000 }).catch(() => {});
  check(!(await bia.evaluate(() => document.getElementById('image-view').open)), 'Esc fecha');

  // Colar (sem texto: só a imagem).
  await ana.evaluate(async () => {
    const blob = await (await fetch('/themes/vidro.jpg')).blob();
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'colada.jpg', { type: 'image/jpeg' }));
    document.getElementById('chat-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  check((await tray(ana)).names.join() === 'colada.jpg', 'colar uma imagem: ela fica pronta para mandar');
  await ana.press('#chat-input', 'Enter');
  await bia.waitForFunction(() => /\.jpg$/.test([...document.querySelectorAll('#chat-list .chat-msg')].at(-1)?.querySelector('.chat-image img')?.getAttribute('src') || ''), null, { timeout: 10000 }).catch(() => {});
  got = await lastImage(bia);
  check(got && got.text === '' && /\.jpg$/.test(got.src || ''), `só a imagem, sem texto (${JSON.stringify(got)})`);

  // Arrastar uma imagem grande: diminui antes de mandar (o maior lado até 2560 px).
  await ana.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 5000; canvas.height = 2800;
    const ctx = canvas.getContext('2d');
    const data = ctx.createImageData(5000, 2800);
    for (let i = 0; i < data.data.length; i += 4) { data.data[i] = (i * 7) % 255; data.data[i + 1] = (i * 13) % 255; data.data[i + 2] = (i * 3) % 255; data.data[i + 3] = 255; }
    ctx.putImageData(data, 0, 0);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    window.__bigSize = blob.size;
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'grande.png', { type: 'image/png' }));
    const chat = document.getElementById('chat');
    chat.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
    chat.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  });
  await trayGone(ana);
  check((await tray(ana)).names.join() === 'grande.png', `arrastar uma imagem (${await ana.evaluate(() => Math.round(window.__bigSize / 1048576))} MB)`);
  await ana.fill('#chat-input', 'grandona');
  await ana.press('#chat-input', 'Enter');
  await bia.waitForFunction(() => [...document.querySelectorAll('#chat-list .chat-msg')].at(-1)?.querySelector('.chat-text')?.textContent === 'grandona', null, { timeout: 20000 }).catch(() => {});
  const big = await bia.evaluate(() => { const img = [...document.querySelectorAll('#chat-list .chat-msg')].at(-1)?.querySelector('.chat-image img'); return img ? new Promise((r) => { const done = () => r({ w: img.naturalWidth, h: img.naturalHeight, src: img.getAttribute('src') }); if (img.complete) done(); else img.onload = done; }) : null; });
  check(big && big.w === 2560 && /\.webp$/.test(big.src), `imagem grande: diminuída para 2560 px em WebP (${JSON.stringify(big)})`);
  // A imagem cabe no chat, sem rolagem para o lado, mesmo com o chat estreito; carregada, sem fundo
  // (uma imagem sem fundo aparece sem fundo).
  const fit = async () => bia.evaluate(() => {
    const list = document.getElementById('chat-list');
    const box = [...list.querySelectorAll('.chat-image')].at(-1);
    return { over: list.scrollWidth - list.clientWidth, bg: getComputedStyle(box).backgroundColor, right: Math.round(box.getBoundingClientRect().right - list.getBoundingClientRect().right) };
  });
  let room = await fit();
  check(room.over === 0 && room.bg === 'rgba(0, 0, 0, 0)', `cabe no chat e sem fundo depois de carregar (${JSON.stringify(room)})`);
  await bia.evaluate(() => { document.getElementById('chat').style.width = '280px'; });
  await sleep(200);
  room = await fit();
  check(room.over === 0 && room.right <= 0, `com o chat estreito, ainda sem rolagem para o lado (${JSON.stringify(room)})`);
  await bia.evaluate(() => { document.getElementById('chat').style.width = ''; });

  // Não é imagem: vai como arquivo (o envio de arquivos fica no chat-tools-test.js). Vazio dá erro.
  await trayGone(ana);
  await ana.setInputFiles('#chat-image-file', { name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) });
  check(!(await tray(ana)).shown && (await ana.textContent('#chat-error')) === 'O arquivo nota.txt está vazio.', 'arquivo vazio dá erro');
  // Tirar a imagem antes de mandar: o X no canto.
  await ana.setInputFiles('#chat-image-file', { name: 'icone.png', mimeType: 'image/png', buffer: ICON });
  await ana.click('#chat-tray .chat-tray-remove');
  check(await trayGone(ana), 'o X tira a imagem e a bandeja fecha');

  // Várias de uma vez: três na bandeja, o + adiciona mais, o X tira a do meio.
  const file = (name) => ({ name, mimeType: 'image/png', buffer: ICON });
  await ana.setInputFiles('#chat-image-file', [file('a.png'), file('b.png'), file('c.png')]);
  t = await tray(ana);
  check(t.names.join() === 'a.png,b.png,c.png' && t.add, `escolher três: as três na bandeja, na ordem (${t.names})`);
  const [chooser] = await Promise.all([ana.waitForEvent('filechooser'), ana.click('#chat-tray-add')]);
  await chooser.setFiles([file('d.png')]);
  t = await tray(ana);
  check(t.names.join() === 'a.png,b.png,c.png,d.png', `o + abre a escolha e adiciona no fim (${t.names})`);
  await ana.click('#chat-tray .chat-tray-item:nth-child(2) .chat-tray-remove');
  await ana.waitForFunction(() => document.querySelectorAll('#chat-tray .chat-tray-item').length === 3, null, { timeout: 3000 }).catch(() => {});
  t = await tray(ana);
  check(t.names.join() === 'a.png,c.png,d.png', `o X tira só aquela (${t.names})`);
  // Passar o mouse mostra o lápis; clicar na imagem abre o editor; Cancelar volta como estava.
  await ana.hover('#chat-tray .chat-tray-item:first-child .chat-tray-open');
  await sleep(250);
  const pencil = await ana.evaluate(() => Number(getComputedStyle(document.querySelector('#chat-tray .chat-tray-item .chat-tray-pencil')).opacity));
  check(pencil > 0.9, `o lápis aparece por cima ao passar o mouse (${pencil})`);
  if (SHOTS) await ana.locator('#chat-form').screenshot({ path: `${SHOTS}/anexos-bandeja.png` });
  const before = await ana.getAttribute('#chat-tray .chat-tray-item:first-child img', 'src');
  await ana.click('#chat-tray .chat-tray-item:first-child .chat-tray-open');
  const editor = await ana.waitForSelector('dialog.mk[open]', { timeout: 3000 }).then(() => true, () => false);
  check(editor, 'clicar na imagem abre o editor');
  if (editor) {
    await ana.keyboard.press('Escape');
    await ana.waitForFunction(() => !document.querySelector('dialog.mk[open]'), null, { timeout: 3000 }).catch(() => {});
  }
  check(await ana.getAttribute('#chat-tray .chat-tray-item:first-child img', 'src') === before, 'cancelar deixa a imagem como estava');
  // Enviar: uma mensagem só, com o texto e as três em mosaico (uma grande e duas menores).
  const count = await bia.evaluate(() => document.querySelectorAll('#chat-list .chat-msg').length);
  await ana.fill('#chat-input', 'as três');
  await ana.press('#chat-input', 'Enter');
  await bia.waitForFunction(() => [...document.querySelectorAll('#chat-list .chat-msg')].at(-1)?.querySelectorAll('.chat-mosaic .chat-image img').length === 3, null, { timeout: 15000 }).catch(() => {});
  if (SHOTS) await bia.locator('#chat-list .chat-msg:last-child').screenshot({ path: `${SHOTS}/anexos-mosaico-3.png` });
  const three = await bia.evaluate((n) => {
    const all = [...document.querySelectorAll('#chat-list .chat-msg')];
    const li = all.at(-1);
    const tiles = [...li.querySelectorAll('.chat-mosaic .chat-image')].map((b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
    return { added: all.length - n, text: li.querySelector('.chat-text')?.textContent || '', layout: li.querySelector('.chat-mosaic')?.className, tiles };
  }, count);
  check(three.added === 1 && three.text === 'as três' && /\bn3\b/.test(three.layout || '') && three.tiles.length === 3, `a Bia recebe uma mensagem só, com o texto e o mosaico (${JSON.stringify(three)})`);
  check(three.tiles.length === 3 && three.tiles[0].h > three.tiles[1].h * 1.8 && three.tiles[1].w === three.tiles[2].w, `três: uma grande e duas menores (${JSON.stringify(three.tiles)})`);
  check(await trayGone(ana) && (await ana.inputValue('#chat-input')) === '', 'depois de mandar as três, o campo fica vazio');
  // Até 10 de uma vez: o resto fica de fora, com o aviso, e o + some.
  await ana.setInputFiles('#chat-image-file', Array.from({ length: 12 }, (_, i) => file(`n${i}.png`)));
  t = await tray(ana);
  check(t.names.length === 10 && !t.add && /Até 10 anexos por mensagem/.test(await ana.textContent('#chat-error')), `até 10 de uma vez (${t.names.length}, + ${t.add ? 'visível' : 'escondido'})`);
  const scroll = await ana.evaluate(async () => {
    const form = document.getElementById('chat-form'), el = document.getElementById('chat-tray');
    form.style.width = '340px';
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const out = { over: el.scrollWidth > el.clientWidth, page: form.scrollWidth <= form.clientWidth + 1 };
    form.style.width = '';
    return out;
  });
  check(scroll.over && scroll.page, `muitas: a bandeja anda para os lados sem alargar o campo (${JSON.stringify(scroll)})`);
  while (await ana.locator('#chat-tray .chat-tray-item').count()) { await ana.locator('#chat-tray .chat-tray-item .chat-tray-remove').first().click(); await sleep(220); }
  check(await trayGone(ana), 'tirando todas, a bandeja fecha');
  // O servidor: no máximo 10 por envio e só imagens guardadas nele; válidas, uma mensagem por imagem.
  const kept = await bia.evaluate(() => [...document.querySelectorAll('#chat-list .chat-image img')].slice(-2).map((img) => ({ url: img.getAttribute('src'), width: img.naturalWidth, height: img.naturalHeight })));
  const raw = io(BASE, { transports: ['websocket'] });
  const ask = (event, msg) => new Promise((resolve) => raw.timeout(8000).emit(event, msg, (err, v) => resolve(err ? { error: 'sem resposta' } : v)));
  await new Promise((r) => raw.on('connect', r));
  await ask('join', { name: `Robo${Date.now() % 1000}`, clientId: 'anexos-direto', look: {}, color: null });
  const bad = [
    await ask('chat:send', { text: 'x', images: Array.from({ length: 11 }, () => kept[0]) }),
    await ask('chat:send', { text: 'x', images: [{ url: '/chat-image/' + 'a'.repeat(32) + '.png', width: 10, height: 10 }] }),
    await ask('chat:send', { text: 'x', images: [] }),
  ];
  const good = await ask('chat:send', { text: 'cinco', images: [kept[0], kept[1], kept[0], kept[1], kept[0]] });
  const media = await ask('chat:images', {});
  const listedFive = (media.images || []).filter((i) => i.id === good.id).length;
  raw.close();
  check(bad.every((r) => r && r.error), `o servidor recusa envio inválido de várias imagens (${JSON.stringify(bad)})`);
  check(good && good.ok && Number.isFinite(good.id), `várias válidas: uma mensagem (${JSON.stringify(good)})`);
  check(listedFive === 5, `"Imagens da conversa" lista as cinco separadas (${listedFive})`);
  // Cinco: 2×2 com "+1" na quarta; o visualizador passa também pela quinta, escondida na grade.
  await bia.waitForFunction(() => [...document.querySelectorAll('#chat-list .chat-msg')].at(-1)?.querySelector('.chat-text')?.textContent === 'cinco', null, { timeout: 8000 }).catch(() => {});
  if (SHOTS) await bia.locator('#chat-list .chat-msg:last-child').screenshot({ path: `${SHOTS}/anexos-mosaico-5.png` });
  const five = await bia.evaluate(() => {
    const li = [...document.querySelectorAll('#chat-list .chat-msg')].at(-1);
    const tiles = [...li.querySelectorAll('.chat-mosaic .chat-image')];
    return { layout: li.querySelector('.chat-mosaic')?.className, n: tiles.length, shown: tiles.filter((t) => t.getBoundingClientRect().width > 0).length, more: li.querySelector('.chat-mosaic-more')?.textContent };
  });
  check(/\bn4\b/.test(five.layout || '') && five.n === 5 && five.shown === 4 && five.more === '+1', `cinco: quatro na grade e "+1" (${JSON.stringify(five)})`);
  await bia.locator('#chat-list .chat-msg:last-child .chat-mosaic .chat-image').nth(3).click();
  await bia.waitForFunction(() => document.getElementById('image-view').open, null, { timeout: 3000 }).catch(() => {});
  const fourth = await bia.evaluate(() => document.querySelector('#image-view .iv-meta')?.textContent || '');
  await bia.keyboard.press('ArrowRight');
  await sleep(400);
  const fifth = await bia.evaluate(() => document.querySelector('#image-view .iv-meta')?.textContent || '');
  const pos = (t) => Number((/(\d+) de (\d+)/.exec(t) || [])[1]);
  check(pos(fifth) === pos(fourth) + 1 && pos(fourth) > 0, `clicar no "+1" abre a quarta e a seta vai para a quinta (${fourth} → ${fifth})`);
  await bia.keyboard.press('Escape');
  await bia.waitForFunction(() => !document.getElementById('image-view').open, null, { timeout: 3000 }).catch(() => {});
  // O "respondendo a" de uma mensagem só com imagens diz quantas.

  // O histórico guarda a imagem: quem entra depois vê.
  const carla = await open('Carla');
  await sleep(800);
  const history = await carla.evaluate(() => [...document.querySelectorAll('#chat-list .chat-image img')].length);
  check(history >= 3, `quem entra depois vê as imagens do histórico (${history})`);
  const mosaics = await carla.evaluate(() => [...document.querySelectorAll('#chat-list .chat-mosaic')].map((m) => m.querySelectorAll('.chat-image').length));
  check(mosaics.includes(3) && mosaics.includes(5), `e os mosaicos também (${mosaics})`);
  // Com "mostrar imagens ao clicar": o mosaico chega escondido e um clique mostra todas.
  const duda = await open('Duda', () => localStorage.setItem('wss-prefs', JSON.stringify({ chatImages: 'click' })));
  await sleep(800);
  const veiled = () => duda.evaluate(() => {
    const m = [...document.querySelectorAll('#chat-list .chat-mosaic')].at(-1);
    return m ? [...m.querySelectorAll('.chat-image')].map((b) => b.classList.contains('is-hidden')) : [];
  });
  const before5 = await veiled();
  await duda.locator('#chat-list .chat-mosaic').last().locator('.chat-image').first().click();
  await sleep(300);
  const after5 = await veiled();
  const viewerOpen = await duda.evaluate(() => document.getElementById('image-view').open);
  check(before5.length === 5 && before5.every(Boolean) && after5.every((h) => !h) && !viewerOpen, `escondidas: um clique mostra as cinco, sem abrir o visualizador (${before5} → ${after5})`);

  await browser.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

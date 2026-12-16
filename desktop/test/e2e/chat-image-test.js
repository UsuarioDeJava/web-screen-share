// Imagens no chat: escolher pelo botão, colar e arrastar; a imagem vai junto da próxima
// mensagem (com ou sem texto), a Bia vê a miniatura no tamanho certo e abre ela inteira;
// imagem grande demais diminui antes de enviar; arquivo que não é imagem dá erro.
const { chromium } = require('./playwright.cjs');
const fs = require('fs'); const path = require('path');
const BASE = 'http://localhost:3002';
const ICON = fs.readFileSync(path.resolve(__dirname, '..', '..', 'pages', 'icon.png'));
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lastImage = (page) => page.evaluate(() => {
  const li = [...document.querySelectorAll('#chat-list .chat-msg')].at(-1);
  const img = li?.querySelector('.chat-image img');
  return li ? { text: li.querySelector('.chat-text')?.textContent || '', src: img?.getAttribute('src') || null, loaded: Boolean(img?.complete && img.naturalWidth), width: li.querySelector('.chat-image')?.getBoundingClientRect().width || 0 } : null;
});

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const open = async (name) => {
    const page = await (await browser.newContext({ viewport: { width: 1360, height: 900 } })).newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', `${name}${Date.now() % 1000}`); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await page.evaluate(() => { if (document.getElementById('chat').hidden || !document.getElementById('chat').classList.contains('open')) document.getElementById('btn-chat')?.click(); });
    await sleep(500);
    return page;
  };
  const ana = await open('Ana');
  const bia = await open('Bia');

  // Pelo botão: a imagem aparece em cima do campo e vai com o texto.
  await ana.setInputFiles('#chat-image-file', { name: 'icone.png', mimeType: 'image/png', buffer: ICON });
  check(await ana.isVisible('#chat-attach') && (await ana.textContent('#chat-attach-name')) === 'icone.png', 'escolheu: a imagem em cima do campo, com o nome');
  await ana.fill('#chat-input', 'olha isso');
  await ana.press('#chat-input', 'Enter');
  await bia.waitForFunction(() => [...document.querySelectorAll('#chat-list .chat-msg')].at(-1)?.querySelector('.chat-image img')?.naturalWidth > 0, null, { timeout: 10000 }).catch(() => {});
  let got = await lastImage(bia);
  check(got && got.text === 'olha isso' && /^\/chat-image\/[a-f0-9]{32}\.png$/.test(got.src || '') && got.loaded, `a Bia recebe o texto e a imagem (${JSON.stringify(got)})`);
  check(got && got.width > 40 && got.width <= 262, `miniatura no tamanho certo (${got && got.width}px)`);
  check(!(await ana.isVisible('#chat-attach')) && (await ana.inputValue('#chat-input')) === '', 'depois de mandar, o campo fica vazio');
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
  check(await ana.isVisible('#chat-attach'), 'colar uma imagem: ela fica pronta para mandar');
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
  check(await ana.isVisible('#chat-attach') && (await ana.textContent('#chat-attach-name')) === 'grande.png', `arrastar uma imagem (${await ana.evaluate(() => Math.round(window.__bigSize / 1048576))} MB)`);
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

  // Não é imagem.
  await ana.setInputFiles('#chat-image-file', { name: 'nota.txt', mimeType: 'text/plain', buffer: Buffer.from('oi') });
  check(!(await ana.isVisible('#chat-attach')) && (await ana.textContent('#chat-error')) === 'Use PNG, JPG, WebP ou GIF.', 'arquivo que não é imagem dá erro');
  // Tirar a imagem antes de mandar.
  await ana.setInputFiles('#chat-image-file', { name: 'icone.png', mimeType: 'image/png', buffer: ICON });
  await ana.click('#chat-attach-remove');
  check(!(await ana.isVisible('#chat-attach')), 'dá para tirar a imagem antes de mandar');

  // O histórico guarda a imagem: quem entra depois vê.
  const carla = await open('Carla');
  await sleep(800);
  const history = await carla.evaluate(() => [...document.querySelectorAll('#chat-list .chat-image img')].length);
  check(history >= 3, `quem entra depois vê as imagens do histórico (${history})`);

  await browser.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

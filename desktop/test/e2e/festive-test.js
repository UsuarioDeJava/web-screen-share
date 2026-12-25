// Datas festivas na sala: a hora vem do servidor (/api/time, aqui de mentira). No Natal, a
// primeira entrada põe o gorro (e a neve cai); trocar depois não volta; passada a data, a
// moldura de antes. As do Natal só aparecem nas Configurações na data. Dia 31: a contagem
// para o Ano Novo e, à meia-noite de Brasília, "Feliz 2027!" com fogos. Fotos em WSS_E2E_OUT.
const { chromium } = require('./playwright.cjs');
const { webSettings, closeWebSettings } = require('./settings-helper');
const fs = require('fs'); const path = require('path');
const OUT = process.env.WSS_E2E_OUT || '/tmp/wss-e2e';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sp = (y, m, d, h = 12, min = 0, s = 0) => Date.UTC(y, m - 1, d, h + 3, min, s);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  let serverNow = () => sp(2026, 12, 24, 10);
  await context.route('**/api/time', (route) => route.fulfill({ json: { now: serverNow() } }));
  const errors = [];
  async function enter(label, look) {
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
    await page.goto('http://localhost:3002/');
    if (look) {
      await page.evaluate((l) => localStorage.setItem('wss-profile-look', JSON.stringify(l)), look);
      await page.reload(); // a sala lê o perfil guardado ao abrir
    }
    await page.evaluate(() => window.WssFestiveRoom.sync());
    await page.fill('#nick', 'Ana');
    await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await sleep(600);
    return page;
  }
  const myFrame = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('wss-profile-look') || '{}').frame || 'none');
  const listFrame = (page) => page.evaluate(() => document.querySelector('.user-list .avatar[data-photo-frame], #user-list .avatar[data-photo-frame], .avatar[data-name="Ana"]')?.dataset.photoFrame);

  // Natal: a primeira entrada põe o gorro, com neve.
  let page = await enter('natal', { nick: 'normal', frame: 'crown' });
  check(await myFrame(page) === 'santa', `Natal: a moldura vira o gorro (${await myFrame(page)})`);
  check(await listFrame(page) === 'santa', `Natal: o gorro na lista da sala (${await listFrame(page)})`);
  check(await page.$('canvas.festive-fx') !== null, 'Natal: a neve cai na sala');
  check(await page.$('.festive-count') === null, 'Natal: sem contagem');
  await page.screenshot({ path: path.join(OUT, 'festa-natal.png') });
  const panel = await webSettings(page, 'profile');
  // A lista só fica certa quando a sala manda o estado dela às Configurações.
  const framesReady = (f) => f.waitForFunction(() => document.querySelector('#photo-frames [role="radio"][hidden]'), null, { timeout: 8000 });
  await framesReady(panel);
  const visible = await panel.evaluate(() => [...document.querySelectorAll('#photo-frames [role="radio"]')].filter((b) => !b.hidden).map((b) => b.dataset.value));
  check(visible.includes('santa') && !visible.includes('party') && !visible.includes('witch'), `Configurações no Natal: só o gorro das festivas (${visible.join(', ')})`);
  await panel.click('#photo-frames [data-value="gold"]');
  await sleep(300);
  await closeWebSettings(page);
  check(await myFrame(page) === 'gold', 'trocou para Dourada');
  await page.close();
  page = await enter('natal de novo');
  check(await myFrame(page) === 'gold', `Natal, de novo: não força o gorro outra vez (${await myFrame(page)})`);
  await page.close();

  // Passou o Natal: o gorro (se ainda estiver) volta para a de antes.
  serverNow = () => sp(2026, 12, 27, 10);
  page = await enter('depois do natal', { nick: 'normal', frame: 'santa' });
  check(await myFrame(page) === 'crown', `depois do Natal: a moldura de antes (${await myFrame(page)})`);
  check(await page.$('canvas.festive-fx') === null, 'depois do Natal: sem neve');
  const later = await webSettings(page, 'profile');
  await framesReady(later);
  const hidden = await later.evaluate(() => [...document.querySelectorAll('#photo-frames [role="radio"]')].filter((b) => !b.hidden).map((b) => b.dataset.value));
  check(!hidden.some((id) => ['santa', 'party', 'carnival', 'bunny', 'cupid', 'straw', 'witch'].includes(id)), `fora das datas, nenhuma festiva nas Configurações (${hidden.length} molduras)`);
  await closeWebSettings(page);
  await page.close();

  // Dia 31: contagem e, à meia-noite, Feliz 2027 com fogos.
  const start = Date.now();
  serverNow = () => sp(2026, 12, 31, 23, 59, 52) + (Date.now() - start);
  page = await enter('ano novo');
  check(await myFrame(page) === 'party', `dia 31: o chapéu de festa (${await myFrame(page)})`);
  const pill = await page.textContent('.festive-count');
  check(/^2027 em 0:0\d$/.test(pill), `contagem: "${pill}"`);
  await page.screenshot({ path: path.join(OUT, 'festa-contagem.png') });
  await page.waitForFunction(() => document.querySelector('.festive-count')?.textContent === 'Feliz 2027!', null, { timeout: 15000 }).catch(() => {});
  check(await page.textContent('.festive-count') === 'Feliz 2027!', 'meia-noite de Brasília: "Feliz 2027!"');
  await sleep(1500);
  await page.screenshot({ path: path.join(OUT, 'festa-fogos.png') });
  check(await page.$('canvas.festive-fx') !== null, 'fogos na tela');
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

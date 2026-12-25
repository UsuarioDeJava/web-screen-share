// Estilo do nick e moldura da foto: escolher nas Configurações do app, a moldura
// personalizada (imagem no formato do molde), o molde para baixar (app e navegador) e quem
// está no navegador vendo tudo isso na sala.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { appSettings, webSettings } = require('./settings-helper');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = process.env.WSS_E2E_OUT || '/tmp/wss-e2e';
const FRAME = process.env.WSS_FRAME_PNG;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 8000) {
  for (let t = 0; t < ms; t += 100) { if (await fn()) return true; await sleep(100); }
  return false;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-look-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const win = await app.firstWindow();
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');

  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true })).newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  win.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', 'Bruno'); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await win.waitForTimeout(800);

  // O que o Bruno vê da Ana na lista da sala.
  const anaInList = () => page.evaluate(() => {
    const row = [...document.querySelectorAll('#user-list .user')].find((li) => li.querySelector('.user-name')?.textContent === 'Ana');
    if (!row) return null;
    const avatar = row.querySelector('.avatar');
    const name = row.querySelector('.user-name');
    return { nick: name.dataset.nickStyle, nickColor: name.style.getPropertyValue('--nick-color'), frame: avatar.dataset.photoFrame, frameImg: avatar.style.getPropertyValue('--frame-img') };
  });

  const panel = await appSettings(app, win, 'profile');
  const panelErrors = [];
  panel.on('pageerror', (e) => panelErrors.push(e.message));
  const options = await panel.evaluate(() => ({
    nicks: [...document.querySelectorAll('#nick-styles [role="radio"]')].map((b) => b.dataset.value),
    frames: [...document.querySelectorAll('#photo-frames [role="radio"]')].filter((b) => !b.hidden).map((b) => b.dataset.value),
    checked: [document.querySelector('#nick-styles [aria-checked="true"]')?.dataset.value, document.querySelector('#photo-frames [aria-checked="true"]')?.dataset.value],
    selects: document.querySelectorAll('#nick-style, #photo-frame').length,
  }));
  check(options.nicks.length >= 10 && options.frames.length >= 15 && options.frames.at(-1) === 'custom', `opções de nick (${options.nicks.length}) e de moldura (${options.frames.length}), a personalizada por último`);
  // Numa data festiva, a moldura dela vem marcada no lugar de Sem moldura (festive-test.js).
  check(/^normal,(none|santa|party|carnival|bunny|cupid|straw|witch)$/.test(options.checked.join()) && options.selects === 0, `começa em Padrão e Sem moldura (${options.checked})`);
  const tipped = await panel.evaluate(() => [...document.querySelectorAll('#photo-frames [role="radio"]')].every((b) => b.getAttribute('aria-label') && b.dataset.tip && !b.hasAttribute('title')));
  check(tipped, 'as molduras têm nome para leitor de tela e balão do tema, sem title');

  // Nick em Neon: a sala da Ana e a do Bruno.
  await panel.click('#nick-styles [data-value="neon"]');
  check(await until(async () => (await win.evaluate(() => document.getElementById('me-name').dataset.nickStyle)) === 'neon'), 'Neon: o nick no topo da sala da Ana muda');
  check(await until(async () => (await anaInList())?.nick === 'neon'), 'e o Bruno vê o nick da Ana em Neon na lista');
  check(/^#|rgb|hsl/.test((await anaInList())?.nickColor || ''), `com a cor do perfil da Ana (${(await anaInList())?.nickColor})`);

  // Teclado: seta para a direita escolhe o próximo estilo.
  await panel.focus('#nick-styles [data-value="neon"]');
  await panel.keyboard.press('ArrowRight');
  check(await until(async () => (await anaInList())?.nick === 'gradient'), 'seta para a direita: Degradê');
  check(await panel.evaluate(() => document.activeElement?.dataset.value === 'gradient' && document.activeElement.tabIndex === 0), 'e o foco vai junto');

  // Moldura pronta: Coroa.
  await panel.click('#photo-frames [data-value="crown"]');
  check(await until(async () => (await anaInList())?.frame === 'crown'), 'Coroa: o Bruno vê a moldura da Ana');
  check(await win.evaluate(() => [...document.querySelectorAll('.avatar[data-name="Ana"]')].every((a) => a.dataset.photoFrame === 'crown')), 'e na sala da Ana também');

  // Personalizada sem imagem: abre a escolha, a moldura continua a Coroa.
  await panel.click('#photo-frames [data-value="custom"]');
  check(await panel.isVisible('#frame-custom'), 'Personalizada: aparecem Escolher imagem, Remover e Baixar molde');
  check(await panel.evaluate(() => document.querySelector('#photo-frames [data-value="custom"] .frame-sample').classList.contains('is-add')), 'a opção mostra o + enquanto não tem imagem');
  await sleep(400);
  check((await anaInList())?.frame === 'crown', 'sem imagem, a moldura não muda');
  await panel.locator('#frame-custom').screenshot({ path: path.join(OUT, 'look-custom-empty.png') });

  // Molde no app: o diálogo de salvar (trocado aqui) recebe o PNG do molde.
  const saveTo = path.join(userData, 'molde-salvo.png');
  await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, saveTo);
  await panel.click('#frame-template');
  const molde = fs.readFileSync(path.join(ROOT, 'shared', 'frames', 'molde.png'));
  // Espera o arquivo inteiro (aparecer não quer dizer que terminou de gravar).
  check(await until(() => fs.existsSync(saveTo) && fs.statSync(saveTo).size === molde.length), 'Baixar molde: o app salva o arquivo');
  check(fs.existsSync(saveTo) && Buffer.compare(fs.readFileSync(saveTo), molde) === 0 && molde.readUInt32BE(16) === 500 && molde.readUInt32BE(20) === 500, 'igual ao molde, 500 × 500');

  // Imagem própria.
  if (FRAME) {
    await panel.setInputFiles('#frame-file', FRAME);
    check(await until(async () => (await anaInList())?.frame === 'custom' && /\/avatar\/[0-9a-f]{32}/.test((await anaInList())?.frameImg || '')), 'a moldura personalizada chega ao Bruno');
    const mine = await win.evaluate(() => { const a = document.querySelector('.avatar[data-name="Ana"]'); return { frame: a.dataset.photoFrame, img: a.style.getPropertyValue('--frame-img') }; });
    check(mine.frame === 'custom' && /\/avatar\//.test(mine.img), `e aparece na sala da Ana (${mine.frame})`);
    const status = await panel.evaluate(() => document.getElementById('status')?.textContent || '');
    check(/Moldura aplicada/.test(status), `aviso: "${status}"`);
    const checked = await panel.evaluate(() => document.querySelector('#photo-frames [aria-checked="true"]')?.dataset.value);
    check(checked === 'custom', 'Personalizada marcada');
    const size = await page.evaluate(async () => {
      const a = [...document.querySelectorAll('#user-list .avatar')].find((n) => n.dataset.name === 'Ana');
      const url = getComputedStyle(a, '::after').backgroundImage.match(/url\("?([^")]+)/)?.[1];
      if (!url) return null;
      const img = new Image(); img.src = url; await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    });
    check(size && size[0] === 256 && size[1] === 256, `a imagem foi para 256 × 256 (${size})`);
    await panel.evaluate(() => document.querySelector('.profile-top').scrollIntoView({ block: 'start' }));
    await panel.screenshot({ path: path.join(OUT, 'look-settings.png') });
    await page.locator('#user-list').screenshot({ path: path.join(OUT, 'look-room-list.png') });

    // Remover: volta para Sem moldura.
    await panel.click('#remove-frame');
    check(await until(async () => (await anaInList())?.frame === 'none'), 'Remover imagem: volta para Sem moldura');
    check(await until(async () => (await panel.evaluate(() => document.querySelector('#photo-frames [aria-checked="true"]')?.dataset.value)) === 'none'), 'e as Configurações marcam Sem moldura');
  } else console.log('(sem WSS_FRAME_PNG: pulei a imagem própria)');

  // Navegador: as mesmas opções, e o molde baixa direto.
  const web = await webSettings(page, 'profile');
  // A da data festiva só aparece no app: ele usa o dia de verdade, e o navegador dos testes, um comum.
  const plain = (list) => list.filter((v) => !/^(santa|party|carnival|bunny|cupid|straw|witch)$/.test(v)).join();
  const webFrames = await web.evaluate(() => [...document.querySelectorAll('#photo-frames [role="radio"]')].filter((b) => !b.hidden).map((b) => b.dataset.value));
  check(plain(webFrames) === plain(options.frames), `no navegador, as mesmas molduras (${webFrames.length})`);
  await web.click('#photo-frames [data-value="custom"]');
  const download = page.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await web.click('#frame-template');
  const file = await download;
  check(file && file.suggestedFilename() === 'molde-moldura.png', `Baixar molde no navegador (${file && file.suggestedFilename()})`);
  await web.locator('.profile-main').screenshot({ path: path.join(OUT, 'look-web-settings.png') });

  check(pageErrors.length === 0 && panelErrors.length === 0, `sem erros nas páginas ${JSON.stringify([...pageErrors, ...panelErrors])}`);
  await browser.close();
  await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

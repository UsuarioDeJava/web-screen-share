// Menu do quadro e menu rápido (5.0). O Bruno assiste a Ana, que libera mouse e teclado.
// O "⋯" abre o menu do quadro (marcado, Qualidade com submenu e a atual à direita);
// Ctrl+Shift+M controlando: o controle fica em pausa (nada da tecla chega na Ana), o menu abre
// no meio do quadro com "Voltar a controlar" e, fechando, o controle volta sozinho; escolhendo
// "Parar de controlar", não volta. Sem controlar, o atalho abre o menu do quadro com o mouse.
const E2E = __dirname;
const { chromium } = require(`${E2E}/playwright.cjs`);
const fakeCapture = require(`${E2E}/fake-capture.js`);
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const grabSockets = () => {
  window.__sockets = [];
  let real;
  Object.defineProperty(window, 'io', { configurable: true,
    get: () => real && ((...a) => { const s = real(...a); window.__sockets.push(s); return s; }),
    set: (v) => { real = v; } });
};
async function join(ctx, nick) {
  const page = await ctx.newPage();
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', nick);
  await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
  return page;
}

(async () => {
  const errors = [];
  const browser = await chromium.launch({ headless: false, args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const tag = Date.now() % 1000;
  const anaCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await anaCtx.addInitScript(fakeCapture); await anaCtx.addInitScript(grabSockets);
  const ana = await join(anaCtx, `Ana${tag}`);
  ana.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  const brunoCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await brunoCtx.addInitScript(grabSockets);
  const bruno = await join(brunoCtx, `Bruno${tag}`);
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  try {
    await ana.click('#btn-share');
    await ana.waitForSelector('.tile-self', { timeout: 10000 });
    await bruno.waitForFunction(() => [...document.querySelectorAll('.tile:not(.tile-self)')].some((t) => t.querySelector('video')?.videoWidth > 0), null, { timeout: 20000 });
    const tile = bruno.locator('.tile:not(.tile-self)').first();
    const menuLabels = () => bruno.evaluate(() => [...(document.querySelector('.img-menu')?.querySelectorAll('.img-menu-label') || [])].map((n) => n.textContent));
    const menuOpen = () => bruno.evaluate(() => document.querySelectorAll('.img-menu').length);

    // O "⋯": menu do quadro, com o botão marcado como aberto.
    await tile.locator('.tile-media').hover();
    await tile.locator('.more-btn').click();
    await bruno.waitForSelector('.img-menu');
    let labels = await menuLabels();
    check(labels.includes('Qualidade') && labels.includes('Parar de assistir') && labels.includes('Tela cheia'), `o "⋯" abre o menu do quadro (${labels.join(', ')})`);
    check(await tile.locator('.more-btn').getAttribute('aria-expanded') === 'true', 'o "⋯" fica marcado enquanto o menu está aberto');
    const q = await bruno.evaluate(() => {
      const item = [...document.querySelectorAll('.img-menu-item')].find((b) => b.textContent.includes('Qualidade'));
      return item && item.querySelector('.img-menu-hint')?.textContent;
    });
    check(Boolean(q), `Qualidade mostra a atual à direita (${q})`);
    await bruno.locator('.img-menu-item', { hasText: 'Qualidade' }).hover();
    await bruno.waitForFunction(() => document.querySelectorAll('.img-menu').length === 2, null, { timeout: 3000 }).catch(() => {});
    const sub = await bruno.evaluate(() => {
      const box = document.querySelectorAll('.img-menu')[1];
      return box && [...box.querySelectorAll('[role=menuitemcheckbox]')].map((b) => `${b.textContent.trim()}${b.getAttribute('aria-checked') === 'true' ? '✓' : ''}`);
    });
    check(sub && sub.filter((s) => s.endsWith('✓')).length === 1 && sub.some((s) => s.startsWith(q) && s.endsWith('✓')), `submenu da qualidade com a atual marcada (${JSON.stringify(sub)})`);
    await bruno.keyboard.press('Escape');
    await bruno.keyboard.press('Escape');
    await sleep(400);
    check(await menuOpen() === 0 && await tile.locator('.more-btn').getAttribute('aria-expanded') !== 'true', 'Esc fecha o menu e o "⋯" desmarca');
    await sleep(500);
    await tile.locator('.more-btn').click();
    await sleep(300);
    await tile.locator('.more-btn').click();
    await sleep(400);
    check(await menuOpen() === 0, 'clicar no "⋯" com o menu aberto fecha o menu');

    // Sem controlar: Ctrl+Shift+M abre o menu do quadro com o mouse em cima.
    await tile.locator('.tile-media').hover();
    await bruno.keyboard.press('Control+Shift+KeyM');
    await sleep(400);
    labels = await menuLabels();
    check(labels.includes('Parar de assistir') && !labels.includes('Voltar a controlar'), `Ctrl+Shift+M sem controlar: o menu do quadro (${labels.length} itens)`);
    await bruno.keyboard.press('Escape');
    await sleep(300);

    // A Ana libera mouse e teclado; o Bruno passa a controlar.
    const brunoId = await bruno.evaluate(() => window.__sockets[0].id);
    await ana.evaluate(() => { window.__inputs = []; window.__sockets[0].on('control:input', (m) => window.__inputs.push(m)); });
    const res = await ana.evaluate((to) => new Promise((r) => window.__sockets[0].emit('control:grant',
      { stream: window.__sockets[0].id, to, devices: { mouse: true, keyboard: true }, features: ['mrel'] }, r)), brunoId);
    check(res && res.ok, 'a Ana libera mouse e teclado');
    await tile.locator('.tile-media').hover();
    await tile.locator('.control-btn:not([hidden])').waitFor({ timeout: 5000 });
    await tile.locator('.control-btn').click();
    await tile.locator('.tile-media').hover();
    await sleep(300);
    const controlling = () => tile.evaluate((t) => t.classList.contains('is-controlling'));
    check(await controlling(), 'controlando a transmissão da Ana');

    // Ctrl+Shift+M controlando: pausa, menu no meio do quadro, e nada da tecla vai para a Ana.
    await ana.evaluate(() => { window.__inputs = []; });
    await bruno.keyboard.press('Control+Shift+KeyM');
    await sleep(500);
    labels = await menuLabels();
    const geo = await bruno.evaluate(() => {
      const m = document.querySelector('.img-menu').getBoundingClientRect();
      const v = document.querySelector('.tile:not(.tile-self) .tile-media').getBoundingClientRect();
      return { dx: Math.abs((m.left + m.width / 2) - (v.left + v.width / 2)), dy: Math.abs((m.top + m.height / 2) - (v.top + v.height / 2)), focus: document.activeElement?.classList.contains('img-menu-item') };
    });
    check(labels[0] === 'Voltar a controlar' && labels.includes('Parar de controlar'), `o menu abre com "Voltar a controlar" (${labels.slice(0, 3).join(', ')})`);
    check(geo.dx < 40 && geo.dy < 40 && geo.focus, `no meio do quadro, com o foco no primeiro item (${JSON.stringify(geo)})`);
    check(!(await controlling()), 'o controle fica em pausa com o menu aberto');
    const sentM = await ana.evaluate(() => window.__inputs.filter((m) => m.kind === 'key' && /KeyM|Shift|Control/.test(m.code || '')).map((m) => `${m.code}${m.down ? '↓' : '↑'}`));
    check(!sentM.some((k) => k.startsWith('KeyM')), `a tecla M não chega na Ana (${sentM.join(' ')})`);

    // Fechou o menu: o controle volta sozinho.
    await bruno.keyboard.press('Escape');
    await sleep(500);
    check(await menuOpen() === 0 && await controlling(), 'Esc fecha e o controle volta');

    // Escolhendo um item (Estatísticas): faz e o controle volta.
    await bruno.keyboard.press('Control+Shift+KeyM');
    await sleep(400);
    await bruno.locator('.img-menu-item', { hasText: 'Estatísticas da conexão' }).click();
    await sleep(500);
    check(await controlling() && await tile.locator('.tile-stats').isVisible(), 'escolheu as estatísticas: elas abrem e o controle volta');

    // Ler códigos pelo menu: o controle espera a leitura fechar, e volta.
    await bruno.keyboard.press('Control+Shift+KeyM');
    await sleep(400);
    await bruno.locator('.img-menu-item', { hasText: 'Ler códigos' }).click();
    await sleep(600);
    check(!(await controlling()) && await bruno.locator('.code-lens').isVisible(), 'lendo códigos, o controle continua em pausa');
    await bruno.keyboard.press('Escape');
    await sleep(400);
    check(await controlling() && await bruno.locator('.code-lens').count() === 0, 'fechou a leitura: o controle volta');

    // "Parar de controlar": não volta.
    await bruno.keyboard.press('Control+Shift+KeyM');
    await sleep(400);
    await bruno.locator('.img-menu-item', { hasText: 'Parar de controlar' }).click();
    await sleep(500);
    check(!(await controlling()) && await menuOpen() === 0, '"Parar de controlar": o controle não volta');
    check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  } finally {
    await browser.close();
  }
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

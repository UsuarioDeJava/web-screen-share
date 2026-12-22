// A barra de controles (modelo A, e a opção Embaixo): Chat, Galeria e Câmera num grupo só de
// ícones; Cena, Controle, Qualidade, YouTube e OBS no menu da setinha; transmitindo, o botão
// vira "Ao vivo" com o tempo e abre o mesmo menu, com o Parar. Em Configurações > Aparência,
// "Embaixo" leva a voz, a câmera e o Compartilhar tela para uma barra no pé da sala, o menu
// abre para cima, nada fica por cima das transmissões e a escolha fica salva.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { stopShare, shareMenuLabels } = require('./share-helper.js');
const { webSettings, escWebSettings, appSettings } = require('./settings-helper.js');
const fakeCapture = require('./fake-capture.js');
const SHOTS = process.env.SHOTS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

async function join(ctx, nick) {
  const page = await ctx.newPage();
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', nick);
  await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
  return page;
}
const layout = (page) => page.evaluate(() => {
  const ids = (box) => [...box.children].filter((x) => !x.hidden && x.offsetWidth).map((x) => x.id || x.className);
  const r = (id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
  const content = document.querySelector('.content').getBoundingClientRect();
  return {
    top: ids(document.querySelector('.topbar-actions')),
    dock: document.getElementById('dock').hidden ? null : ids(document.getElementById('dock-actions')),
    group: [...document.getElementById('tool-group').children].map((x) => x.id),
    order: [...document.querySelector('.topbar-actions').children].map((x) => x.id),
    old: ['btn-scene', 'btn-sharing-details', 'btn-capture-settings', 'btn-obs'].filter((id) => document.getElementById(id)),
    split: r('share-split'), dockBox: r('dock'), contentBottom: content.bottom,
    overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
  };
});
const menuBox = (page) => page.evaluate(() => { const m = document.querySelector('.img-menu:not(.is-leaving)'); if (!m) return null; const b = m.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; });

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 760 } });
  await ctx.addInitScript(fakeCapture);
  const tag = String(Date.now() % 10000);
  const ana = await join(ctx, `Ana${tag}`);
  ana.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  // Fecha o chat flutuante, que fica por cima das transmissões.
  await ana.evaluate(() => { if (document.getElementById('chat')?.classList.contains('open')) document.getElementById('btn-chat-close')?.click(); });

  // ---------- no topo (padrão) ----------
  let l = await layout(ana);
  check(l.old.length === 0, `os botões Cena, Detalhes, Transmissão e OBS saíram do topo ${JSON.stringify(l.old)}`);
  check(JSON.stringify(l.group) === '["btn-chat","btn-gallery","btn-camera"]', `Chat, Galeria e Câmera no mesmo grupo ${JSON.stringify(l.group)}`);
  check(l.top.at(-1) === 'share-split' && l.top.includes('voice-bar') && l.dock === null, `no topo: voz, grupo e Compartilhar tela ${JSON.stringify(l)}`);
  let labels = await shareMenuLabels(ana);
  check(['Controle', 'Qualidade', 'Assistir YouTube', 'Transmitir pelo OBS'].every((x) => labels.includes(x)) && !labels.includes('Parar transmissão') && !labels.includes('Trocar transmissão'),
    `sem transmitir, a setinha tem Controle, Qualidade, YouTube e OBS ${JSON.stringify(labels)}`);
  await ana.click('#btn-share-more');
  const down = await menuBox(ana);
  check(down && down.top >= l.split.bottom, `no topo, o menu abre para baixo ${JSON.stringify({ down, split: l.split })}`);
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/topbar-menu.png` });
  await ana.keyboard.press('Escape');
  await sleep(300);
  // Qualidade abre o diálogo de perfil e qualidade.
  await ana.click('#btn-share-more');
  await ana.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: 'Qualidade' }).click();
  check(await ana.evaluate(() => document.getElementById('capture-dialog').open), 'Qualidade abre o perfil e a qualidade da transmissão');
  await ana.evaluate(() => document.getElementById('capture-dialog').close());
  // Controle abre os detalhes do controle.
  await ana.click('#btn-share-more');
  await ana.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: 'Controle' }).click();
  check(await ana.evaluate(() => document.getElementById('sharing-dialog').open), 'Controle abre quem controla e o limite de gamepads');
  await ana.evaluate(() => document.getElementById('sharing-dialog').close());

  // ---------- transmitindo ----------
  await ana.click('#btn-share');
  await ana.waitForSelector('.tile-self', { timeout: 10000 });
  await sleep(2300);
  const live = await ana.evaluate(() => ({ text: document.getElementById('btn-share').textContent, state: document.getElementById('btn-share').dataset.state, popup: document.getElementById('btn-share').getAttribute('aria-haspopup') }));
  check(live.state === 'on' && /^Ao vivo · 0:0[2-4]$/.test(live.text) && live.popup === 'menu', `transmitindo, o botão vira "Ao vivo" com o tempo ${JSON.stringify(live)}`);
  await ana.click('#btn-share');
  await ana.waitForSelector('.img-menu:not(.is-leaving)', { timeout: 3000 });
  labels = await ana.evaluate(() => [...document.querySelectorAll('.img-menu:not(.is-leaving) .img-menu-label')].map((x) => x.textContent));
  const danger = await ana.evaluate(() => document.querySelector('.img-menu:not(.is-leaving) .img-menu-item.is-danger')?.textContent);
  check(labels[0] === 'Trocar transmissão' && labels.at(-1) === 'Parar transmissão' && danger === 'Parar transmissão', `o Ao vivo abre o menu, com Trocar no começo e Parar no fim ${JSON.stringify(labels)}`);
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/topbar-live-menu.png` });
  await ana.click('#btn-share');
  await sleep(300);
  check(!(await ana.evaluate(() => Boolean(document.querySelector('.img-menu:not(.is-leaving)')))) && await ana.evaluate(() => document.getElementById('btn-share').dataset.state === 'on'),
    'clicar de novo no Ao vivo só fecha o menu, sem parar');
  await stopShare(ana);
  await ana.waitForFunction(() => document.getElementById('btn-share').dataset.state === 'off', null, { timeout: 8000 }).catch(() => {});
  check(await ana.evaluate(() => document.getElementById('btn-share').textContent === 'Compartilhar tela' && !document.querySelector('.tile-self')), 'Parar transmissão, no menu, encerra');

  // ---------- Configurações > Aparência > Barra de controles: Embaixo ----------
  let frame = await webSettings(ana, 'appearance');
  check(await frame.isVisible('#controls-card') && await frame.inputValue('#pref-controls-at') === 'top', 'Aparência: Barra de controles, No topo');
  await frame.selectOption('#pref-controls-at', 'bottom');
  await sleep(400);
  await escWebSettings(ana);
  await sleep(300);
  l = await layout(ana);
  check(l.dock && JSON.stringify(l.dock) === '["voice-bar","share-split"]' && !l.top.includes('share-split') && !l.top.includes('voice-bar'),
    `Embaixo: a voz e o Compartilhar tela vão para a barra de baixo ${JSON.stringify({ top: l.top, dock: l.dock })}`);
  check(l.dockBox && l.contentBottom <= l.dockBox.top + 1, `a barra de baixo não fica por cima das transmissões ${JSON.stringify({ content: l.contentBottom, dock: l.dockBox })}`);
  await ana.click('#btn-share');
  await ana.waitForSelector('.tile-self', { timeout: 10000 });
  await sleep(800);
  const tile = await ana.evaluate(() => document.querySelector('.tile-self').getBoundingClientRect().bottom);
  l = await layout(ana);
  check(tile <= l.dockBox.top, `o quadro termina antes da barra de baixo (${tile} ≤ ${l.dockBox.top})`);
  await ana.click('#btn-share');
  await ana.waitForSelector('.img-menu:not(.is-leaving)', { timeout: 3000 });
  const up = await menuBox(ana);
  check(up && up.bottom <= l.split.top + 1, `embaixo, o menu abre para cima ${JSON.stringify({ up, split: l.split })}`);
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/topbar-bottom-menu.png` });
  await ana.keyboard.press('Escape');
  await sleep(300);
  // Fica salvo: recarregou, continua embaixo.
  await stopShare(ana);
  await sleep(500);
  await ana.reload();
  await ana.fill('#nick', `Ana${tag}`); await ana.click('#login-btn');
  await ana.waitForSelector('#app:not([hidden])');
  await sleep(500);
  l = await layout(ana);
  check(l.dock && l.dock.includes('share-split'), `recarregou: continua embaixo ${JSON.stringify(l.dock)}`);

  // No celular, embaixo: a barra cabe na largura.
  const phone = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  await phone.addInitScript(() => { try { localStorage.setItem('wss-prefs', JSON.stringify({ controlsAt: 'bottom' })); } catch {} });
  await phone.addInitScript(fakeCapture);
  const bia = await join(phone, `Bia${tag}`);
  bia.on('pageerror', (e) => errors.push(`bia: ${e.message}`));
  await sleep(600);
  const pl = await layout(bia);
  check(pl.dock && pl.dock.includes('share-split') && !pl.overflow && pl.dockBox.right <= 390 && pl.dockBox.left >= 0, `celular, embaixo: a barra cabe na tela ${JSON.stringify({ dock: pl.dock, box: pl.dockBox, overflow: pl.overflow })}`);
  if (SHOTS) await bia.screenshot({ path: `${SHOTS}/topbar-phone-bottom.png` });

  // Navegador que não compartilha a tela (celular): sobra o botão do menu, com o YouTube.
  const noShare = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, hasTouch: true });
  await noShare.addInitScript(() => { if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = undefined; });
  const caio = await join(noShare, `Caio${tag}`);
  caio.on('pageerror', (e) => errors.push(`caio: ${e.message}`));
  await sleep(500);
  const alone = await caio.evaluate(() => ({ share: document.getElementById('btn-share').hidden, more: !document.getElementById('btn-share-more').hidden && document.getElementById('btn-share-more').classList.contains('alone') }));
  const aloneMenu = alone.more ? await shareMenuLabels(caio) : [];
  check(alone.share && alone.more && aloneMenu.includes('Assistir YouTube') && !aloneMenu.includes('Controle') && !aloneMenu.includes('Qualidade'),
    `sem compartilhar a tela, o botão do menu abre o YouTube ${JSON.stringify({ alone, aloneMenu })}`);
  if (SHOTS) await caio.screenshot({ path: `${SHOTS}/topbar-phone-noshare.png` });

  // De volta ao topo: tudo no lugar de antes.
  frame = await webSettings(ana, 'appearance');
  await frame.selectOption('#pref-controls-at', 'top');
  await sleep(400);
  await escWebSettings(ana);
  l = await layout(ana);
  check(l.dock === null && JSON.stringify(l.order) === '["share-hint","voice-bar","tool-group","share-split"]' && JSON.stringify(l.group) === '["btn-chat","btn-gallery","btn-camera"]',
    `No topo de novo: voz, grupo e Compartilhar tela no lugar ${JSON.stringify({ order: l.order, group: l.group })}`);
  if (SHOTS) await ana.screenshot({ path: `${SHOTS}/topbar-top.png` });

  // No app: as Configurações do app mudam a barra da sala (passa no filtro do app).
  const ROOT = path.resolve(__dirname, '..', '..');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-bar-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002' } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', `Dani${tag}`); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])'); await sleep(1000);
  const panel = await appSettings(app, win, 'appearance');
  await panel.selectOption('#pref-controls-at', 'bottom');
  await sleep(600);
  const appBar = await win.evaluate(() => ({ dock: !document.getElementById('dock').hidden, split: Boolean(document.querySelector('#dock-actions #share-split')) }));
  const status = await panel.textContent('#controls-prefs-status');
  check(appBar.dock && appBar.split && status !== 'Configuração inválida.', `app: Configurações > Aparência leva a barra para baixo ${JSON.stringify({ appBar, status })}`);
  await app.close();

  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

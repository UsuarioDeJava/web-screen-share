// Configurações › Perfil: a foto é o botão (sem foto, o lápis já abre a escolha do arquivo; com
// foto, o menu Trocar, Editar e Remover) e o nome é o editor do nick (com contas). Navegador;
// servidores próprios, um com contas e um sem. O editor de imagem fica em image-editor-test.js.
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { webSettings } = require('./settings-helper.js');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(80); } return v; };

(async () => {
  const errors = [];
  const room = await createRoomServer({ accounts: true }), plain = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const open = async (server, nick, password, options = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, ...options });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${nick}: ${m.text()}`); });
    await page.goto(server.base);
    await page.fill('#nick', nick);
    if (password) await page.fill('#password', password);
    await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});
    return page;
  };
  try {
    await room.account('Ana'); await room.account('Bia');
    const art = await (await browser.newContext({ viewport: { width: 400, height: 300 } })).newPage();
    await art.setContent('<body style="margin:0;height:300px;background:linear-gradient(120deg,#0f2027,#2c5364 45%,#f7b733)">');
    const photo = { name: 'foto.png', mimeType: 'image/png', buffer: await art.screenshot() };

    const ana = await open(room, 'Ana', 'senha-Ana');
    const panel = await webSettings(ana, 'profile');
    const card = panel.locator('.profile-main'), avatar = panel.locator('#profile-avatar'), pen = panel.locator('.avatar-pen'), menu = panel.locator('#photo-menu');
    const opacity = (loc) => loc.evaluate((n) => Number(getComputedStyle(n).opacity));
    await panel.waitForFunction(() => document.getElementById('profile-name').textContent === 'Ana');
    check(!(await panel.locator('text=/até 5 MB/').count()) && await card.locator('.actions .btn:visible').count() === 0, 'sem botões nem texto embaixo da foto');

    // Sem foto: só o lápis, e o clique já abre a escolha do arquivo.
    // O lápis entra com uma transição.
    await panel.waitForFunction(() => getComputedStyle(document.querySelector('.avatar-pen')).opacity === '1', null, { timeout: 3000 }).catch(() => {});
    check(await opacity(pen) === 1 && await panel.locator('#profile-initial').textContent() === '', 'sem foto, fica só o lápis');
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/sem-foto.png` });
    const [chooser] = await Promise.all([ana.waitForEvent('filechooser', { timeout: 5000 }), avatar.click()]);
    check(!(await menu.isVisible()), 'clicar abre a escolha do arquivo, sem menu');
    await chooser.setFiles(photo);
    await panel.locator('.wie-primary').click();
    await panel.locator('.wie').waitFor({ state: 'detached', timeout: 8000 });
    check(await until(() => panel.evaluate(() => !document.getElementById('profile-photo').hidden && !document.getElementById('profile-avatar').disabled)), 'a foto entra no lugar');

    // Com foto: o lápis com o mouse e o menu no clique.
    await ana.mouse.move(700, 800); await sleep(300);
    check(await opacity(pen) === 0, 'com foto, o lápis some');
    await avatar.hover(); await sleep(300);
    check(await opacity(pen) === 1, 'e aparece com o mouse em cima');
    await avatar.click();
    await menu.waitFor();
    check((await menu.locator('button:visible').allTextContents()).map((t) => t.trim()).join() === 'Trocar foto,Editar foto,Remover foto', `clicar abre o menu da foto (${await menu.locator('button:visible').allTextContents()})`);
    if (SHOTS) { await sleep(300); await panel.locator('.profile-top').screenshot({ path: `${SHOTS}/menu.png` }); }
    await ana.keyboard.press('Escape'); await sleep(300);
    check(!(await menu.isVisible()) && await ana.isVisible('.settings-layer[open]'), 'Esc fecha só o menu');
    await avatar.press('Enter'); await ana.keyboard.press('ArrowDown'); await ana.keyboard.press('Enter');
    await panel.locator('.wie-stage').waitFor({ timeout: 6000 });
    check(true, 'pelo teclado: seta e Enter abrem Editar foto');
    await panel.locator('.wie-foot .wie-btn', { hasText: 'Cancelar' }).click();
    await panel.locator('.wie').waitFor({ state: 'detached' });

    // O nick, no próprio nome.
    const name = panel.locator('#edit-nick'), nickPen = panel.locator('.nick-pen'), field = panel.locator('#account-nick'), msg = panel.locator('#account-nick-msg');
    await ana.mouse.move(700, 800); await sleep(300);
    check(await opacity(nickPen) === 0, 'o lápis do nome fica escondido');
    await name.hover(); await sleep(300);
    check(await opacity(nickPen) === 1, 'e aparece com o mouse no nome');
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/nome-hover.png` });
    await name.click();
    check(await field.inputValue() === 'Ana' && await field.evaluate((n) => document.activeElement === n) && !(await name.isVisible()), 'clicar troca o nome pelo campo');
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/nome-editando.png` });
    await field.fill('Outra'); await ana.keyboard.press('Escape'); await sleep(250);
    check(await name.isVisible() && (await name.textContent()).trim() === 'Ana' && await ana.isVisible('.settings-layer[open]'), 'Esc desiste, com as Configurações abertas');
    await name.click(); await field.fill('Bia'); await ana.keyboard.press('Enter');
    check(await until(async () => (await msg.textContent()).length > 5) && await field.isVisible(), `nick de outra conta: o aviso embaixo (${await msg.textContent()})`);
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/nome-repetido.png` });
    await field.fill('Ana Clara'); await panel.locator('#nick-save').click();
    check(await until(async () => (await name.isVisible()) && (await name.textContent()).trim() === 'Ana Clara'), 'salvo: o nome novo no lugar');
    check(await until(() => ana.evaluate(() => /Ana Clara/.test(document.getElementById('me-name')?.textContent || ''))), 'e na sala');
    await sleep(1800);
    check((await name.textContent()).trim() === 'Ana Clara' && await panel.locator('#profile-photo').isVisible(), 'a sala volta com o nick novo e a mesma foto');

    // Conta: sem o nick; a senha continua.
    const account = panel.locator('#account-card');
    check(!(await account.locator('text=Nick').count()) && await account.locator('#account-pass-save').isVisible(), 'Conta fica só com a senha');
    if (SHOTS) { await account.scrollIntoViewIfNeeded(); await account.screenshot({ path: `${SHOTS}/conta.png` }); await avatar.scrollIntoViewIfNeeded(); }
    await avatar.click(); await menu.locator('#remove-photo').click();
    check(await until(async () => (await panel.locator('#profile-photo').isHidden()) && await opacity(pen) === 1), 'Remover foto: volta o lápis');

    // Sem contas no servidor, o nome é só o nome.
    const caio = await open(plain, 'Caio');
    const other = await webSettings(caio, 'profile');
    await other.waitForFunction(() => document.getElementById('profile-name').textContent === 'Caio');
    check(await other.locator('#edit-nick').isDisabled() && !(await other.locator('.nick-pen').isVisible()), 'sem contas, o nome não é editável');
    // No toque, os lápis ficam à vista.
    const phone = await open(room, 'Bia', 'senha-Bia', { viewport: { width: 400, height: 800 }, isMobile: true, hasTouch: true });
    const small = await webSettings(phone, 'profile');
    await small.waitForFunction(() => document.getElementById('profile-name').textContent === 'Bia');
    check(await opacity(small.locator('.nick-pen')) === 1, 'no celular, o lápis do nome fica à vista');
    await small.locator('#profile-file').setInputFiles(photo);
    await small.locator('.wie-primary').tap(); await small.locator('.wie').waitFor({ state: 'detached', timeout: 8000 });
    await until(() => small.locator('#profile-photo').isVisible());
    await small.locator('#profile-avatar').tap(); await sleep(400);
    check(await small.locator('#photo-menu').isVisible(), 'e tocar na foto abre o menu');
    if (SHOTS) await phone.screenshot({ path: `${SHOTS}/celular.png` });
    const bad = errors.filter((e) => !/status of 40\d|429/.test(e));
    check(!bad.length, `sem erros nas páginas (${bad.join('; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await browser.close(); await room.close(); await plain.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

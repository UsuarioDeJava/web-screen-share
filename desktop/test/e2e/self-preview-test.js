// Prévia da própria transmissão que dá pra esconder: a Ana transmite (captura do navegador),
// esconde a prévia pelo ×, o Bruno continua vendo, o "Assistir" na linha dela traz de volta,
// e na próxima transmissão a prévia já começa escondida.
const { chromium } = require('./playwright.cjs');
const fs = require('fs');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const fakeCapture = require('./fake-capture.js');

async function join(ctx, nick) {
  const page = await ctx.newPage();
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', nick);
  await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  return page;
}
const brunoSees = (bruno) => bruno.waitForFunction(() => {
  const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes('Ana') && !x.hidden);
  const v = t && t.querySelector('video');
  return v && v.readyState >= 2 && v.videoWidth > 0;
}, null, { timeout: 20000 }).then(() => true, () => false);
const advancing = (bruno) => bruno.evaluate(async () => {
  const v = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes('Ana'))?.querySelector('video');
  if (!v) return 0; const t0 = v.currentTime; await new Promise((r) => setTimeout(r, 1200)); return v.currentTime - t0;
});
const selfState = (ana) => ana.evaluate(() => {
  const tile = document.querySelector('.tile-self');
  const mine = [...document.querySelectorAll('#user-list li')].find((li) => li.querySelector('.user-you'));
  return { tile: Boolean(tile), hidden: tile ? tile.hidden : null, playing: tile ? Boolean(tile.querySelector('video').srcObject) : null,
    watchBtn: Boolean(mine && mine.querySelector('.watch-btn')), empty: !document.getElementById('empty').hidden,
    emptyTitle: document.getElementById('empty').hidden ? '' : document.getElementById('empty-title')?.textContent };
});

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const anaCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await anaCtx.addInitScript(fakeCapture);
  const ana = await join(anaCtx, 'Ana');
  ana.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  const bruno = await join(await browser.newContext({ viewport: { width: 1280, height: 720 } }), 'Bruno');
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));

  await ana.click('#btn-share');
  await ana.waitForSelector('.tile-self', { timeout: 10000 });
  check(await brunoSees(bruno), 'o Bruno vê a Ana');
  let st = await selfState(ana);
  check(!st.hidden && st.playing && !st.watchBtn, `a prévia aparece no começo ${JSON.stringify(st)}`);
  await ana.hover('.tile-self');
  await ana.click('.tile-self .tile-tools .icon-btn[aria-label="Parar de assistir"]');
  st = await selfState(ana);
  check(st.hidden && !st.playing && st.watchBtn, `o × esconde a prévia (sem desenhar) e aparece "Assistir" na linha da Ana ${JSON.stringify(st)}`);
  check(st.empty && /A sua transmissão está no ar/.test(st.emptyTitle || ''), `a tela vazia diz que a transmissão está no ar (${st.emptyTitle})`);
  const moving = await advancing(bruno);
  check(moving > 0.8, `o Bruno continua vendo, a imagem andando (${moving.toFixed(2)} s)`);
  await ana.evaluate(() => [...document.querySelectorAll('#user-list li')].find((li) => li.querySelector('.user-you')).querySelector('.watch-btn').click());
  st = await selfState(ana);
  check(!st.hidden && st.playing && !st.watchBtn, `"Assistir" traz a prévia de volta ${JSON.stringify(st)}`);
  // Esconde de novo, para e transmite de novo: começa escondida (lembrado).
  await ana.hover('.tile-self');
  await ana.click('.tile-self .tile-tools .icon-btn[aria-label="Parar de assistir"]');
  await ana.click('#btn-share');
  await ana.waitForFunction(() => !document.querySelector('.tile-self'), null, { timeout: 8000 });
  await ana.waitForTimeout(500);
  await ana.click('#btn-share');
  await ana.waitForSelector('.tile-self', { state: 'attached', timeout: 10000 });
  st = await selfState(ana);
  check(st.hidden && !st.playing && st.watchBtn, `transmitindo de novo, a prévia já começa escondida ${JSON.stringify(st)}`);
  check(await brunoSees(bruno), 'e o Bruno vê a Ana de novo');
  await ana.click('#btn-share');

  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

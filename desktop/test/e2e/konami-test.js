// O código Konami na aba Aparência mostra a escolha do evento festivo, para ligar um fora da data: o
// efeito na tela, a moldura (que volta a de antes ao desligar) e, no Ano Novo, uma contagem curta com
// fogos. De novo, esconde a escolha. O dia dos testes é comum (playwright.cjs). SHOTS=pasta: fotos.
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { webSettings, closeWebSettings } = require('./settings-helper.js');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CODE = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
const EVENTS = { natal: 'santa', 'ano-novo': 'party', carnaval: 'carnival', pascoa: 'bunny', namorados: 'cupid', 'sao-joao': 'straw', halloween: 'witch' };

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
    ctx.setDefaultTimeout(8000);
    await ctx.addInitScript(() => { if (!localStorage.getItem('wss-profile-look')) localStorage.setItem('wss-profile-look', JSON.stringify({ nick: 'normal', frame: 'crown' })); localStorage.setItem('wss-chat', '0'); });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    const enter = async () => { await page.waitForLoadState(); if (await page.isVisible('#nick')) { await page.fill('#nick', 'Ana'); await page.click('#login-btn'); } await page.waitForSelector('#app:not([hidden])'); };
    await page.goto(room.base); await enter();
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    const type = async (keys = CODE) => { for (const key of keys) await page.keyboard.press(key); await sleep(250); };
    const pref = () => page.evaluate(() => JSON.parse(localStorage.getItem('wss-prefs') || '{}').festival || '');
    const look = () => page.evaluate(() => JSON.parse(localStorage.getItem('wss-profile-look')).frame);
    const effect = () => page.evaluate(() => Boolean(document.querySelector('canvas.festive-fx')));

    let frame = await webSettings(page, 'appearance');
    const seen = () => frame.isVisible('#pref-festival');
    check(!(await seen()), 'a escolha começa escondida');
    await frame.click('#tab-voice'); await type();
    check(!(await seen()) && (await pref()) === '', 'em outra aba, o código não faz nada');
    await frame.click('#tab-appearance'); await type([...CODE.slice(0, 9), 'x']);
    check(!(await seen()), 'o código errado também não');
    // Com o foco no botão da aba, as setas trocam de aba e voltam.
    await frame.click('#tab-appearance'); await type();
    check(await seen() && (await pref()) === 'auto' && await frame.isVisible('#panel-appearance'), 'com o código, ela aparece em Automático');
    check(await frame.evaluate(() => document.activeElement?.id) === 'pref-festival', 'e o foco vai para ela');
    if (SHOTS) { await sleep(1700); await page.screenshot({ path: `${SHOTS}/konami-opcao.png` }); }
    check(!(await effect()) && await look() === 'crown', 'em Automático, fora das datas, nada muda');

    await frame.locator('#pref-festive').evaluate((n) => { if (n.checked) n.click(); }); await sleep(100);
    for (const [id, want] of Object.entries(EVENTS)) {
      await frame.selectOption('#pref-festival', id); await sleep(150);
      const got = [await effect(), await look(), await frame.isChecked('#pref-festive')];
      check(got[0] && got[1] === want && got[2], `${id}: o efeito e a moldura entram na hora, com os efeitos ligados (${got.join(', ')})`);
      const count = await page.evaluate(() => document.querySelector('.festive-count')?.textContent || '');
      check(id === 'ano-novo' ? /0:(10|09)$/.test(count) : !count, id === 'ano-novo' ? `ano-novo: a contagem começa em 10 segundos ("${count}")` : `${id}: sem contagem`);
      if (SHOTS) { await closeWebSettings(page); if (id === 'natal') await page.evaluate(() => { const s = window.WssFestiveRoom.snow(); for (let i = 0; i < 2400; i += 1) s.step(1 / 40); }); await sleep(id === 'ano-novo' ? 11800 : 900); await page.screenshot({ path: `${SHOTS}/evento-${id}.png` }); frame = await webSettings(page, 'appearance'); }
    }

    // Ano Novo: os fogos na virada; desligar no meio tira tudo.
    await closeWebSettings(page); frame = await webSettings(page, 'appearance');
    await frame.selectOption('#pref-festival', 'ano-novo');
    const done = await page.waitForFunction(() => document.querySelector('.festive-count.is-done')?.textContent, null, { timeout: 13000 }).then((h) => h.jsonValue(), () => '');
    check(/^Feliz 20\d\d!$/.test(done), `ano-novo: depois da contagem, "${done}"`);
    await sleep(700);
    await frame.selectOption('#pref-festival', 'auto');
    const gone = await page.waitForFunction(() => !document.querySelector('canvas.festive-fx') && !document.querySelector('.festive-count'), null, { timeout: 4000 }).then(() => true, () => false);
    check(gone && await look() === 'crown', `voltar para Automático tira o efeito, os fogos e a contagem, e devolve a moldura (${await look()})`);

    // Uma moldura escolhida no meio fica; recarregar não força a do evento de novo.
    await frame.selectOption('#pref-festival', 'halloween'); await sleep(150);
    await page.evaluate(() => window.wssRoomSettings.action({ type: 'profile-look', look: { nick: 'normal', frame: 'gold' } }));
    await page.reload(); await enter(); await page.waitForSelector('canvas.festive-fx');
    check(await look() === 'gold', `recarregar mantém o evento, sem forçar a moldura (${await look()})`);
    frame = await webSettings(page, 'appearance');
    check(await seen() && await frame.inputValue('#pref-festival') === 'halloween', 'e a escolha continua à mostra');
    // De novo, com o foco fora dos campos: esconde e desliga.
    await frame.evaluate(() => document.activeElement?.blur()); await frame.click('#interface-card h2'); await type();
    check(!(await seen()) && (await pref()) === '' && !(await effect()) && await look() === 'gold', 'o código de novo esconde a escolha e desliga o evento');
    check(!errors.length, `sem erros na página ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

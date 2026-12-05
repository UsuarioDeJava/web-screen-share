// Reação à voz na prévia das Configurações: escolher cada uma roda a fala de mentira, e a
// ponta do mouse tem que ficar parada (Crescer, Tremer, Girar... são em volta dela). Antes,
// a prévia posicionava o mouse com transform e a escala/giro levava a posição junto: o
// mouse saía da prévia e voltava. Só Pular sobe (até 18 px). Fotos de cada uma em WSS_E2E_OUT.
const { chromium } = require('./playwright.cjs');
const { webSettings } = require('./settings-helper');
const fs = require('fs'); const path = require('path');
const OUT = process.env.WSS_E2E_OUT || '/tmp/wss-e2e';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://localhost:3002/');
  await page.fill('#nick', 'Ana'); await page.click('#login-btn');
  await page.waitForSelector('#app:not([hidden])');
  const panel = await webSettings(page, 'profile');
  panel.on('pageerror', (e) => errors.push(e.message));
  await panel.evaluate(() => document.getElementById('fx-editor').scrollIntoView({ block: 'start' }));
  await panel.click('#fx-editor .wfx-ed-tab[data-tab="effects"]'); // a reação à voz fica na aba Efeitos
  const voices = await panel.evaluate(() => [...document.querySelectorAll('#fx-editor [data-key="voice"]')].map((b) => [b.dataset.value, b.textContent.trim()]));
  check(voices.length >= 12 && voices.at(-1)[0] === 'none', `reações à voz: ${voices.length} (${voices.map((v) => v[1]).join(', ')})`);
  for (const [id, label] of voices) {
    await panel.click(`#fx-editor [data-key="voice"][data-value="${id}"]`);
    // A ponta do mouse (o elemento tem 0 × 0: o retângulo dele é a ponta, já com o efeito).
    const samples = [];
    for (let i = 0; i < 24; i++) {
      samples.push(await panel.evaluate(() => {
        const node = document.querySelector('.wfx-ed-cursor'), r = node.getBoundingClientRect();
        return { x: r.left, y: r.top, voice: Number(node.style.getPropertyValue('--wfx-voice')) || 0 };
      }));
      if (i === 8) await panel.locator('.wfx-ed-preview, .wfx-ed-cursor').first().screenshot({ path: path.join(OUT, `voz-${id}.png`) }).catch(() => {});
      await sleep(50);
    }
    const spoke = samples.some((s) => s.voice > 0.2);
    const xs = samples.map((s) => s.x), ys = samples.map((s) => s.y);
    const dx = Math.max(...xs) - Math.min(...xs), dy = Math.max(...ys) - Math.min(...ys);
    const limit = id === 'bounce' ? 20 : 1;
    check(spoke || id === 'none', `${label}: a fala de mentira roda`);
    check(dx <= 1 && dy <= limit, `${label}: a ponta fica no lugar (${dx.toFixed(1)} × ${dy.toFixed(1)} px)`);
  }
  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  await browser.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

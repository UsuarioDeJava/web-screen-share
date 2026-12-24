// Ler códigos numa transmissão: a Ana transmite uma tela de mentira com códigos QR desenhados e o
// Caio lê. A luz pinta cada código aos poucos; com ele lido inteiro, o quadradinho vai até ele e
// aparece o cartão com os botões (abrir o link, copiar o texto, a senha do Wi-Fi, o Pix, enviar
// e-mail, o YouTube na sala); os cartões não passam um por
// cima do outro; código pequeno também é lido; sem código, o aviso; Q abre e Esc fecha; num
// quadro estreito o botão vai para o menu ⋯. Precisa do servidor (sh obs-env.sh).
const fs = require('fs');
const path = require('path');
const qrcode = require(path.join(__dirname, '../../node_modules/qrcode-generator'));
const { chromium } = require('./playwright.cjs');
const BASE = process.env.WSS_BASE || 'http://localhost:3002';
const FAKE = fs.readFileSync(path.join(__dirname, 'youtube-fake.html'), 'utf8');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(100); } return v; };
const tag = String(Date.now() % 100000);
const ANA = `Ana${tag}`; const CAIO = `Caio${tag}`;

// O QR como linhas de 0 e 1, para a página da Ana desenhar.
const qr = (text, x, y, size) => {
  const code = qrcode(0, 'M'); code.addData(text, 'Byte'); code.make();
  const n = code.getModuleCount();
  return { x, y, size, rows: Array.from({ length: n }, (_, r) => Array.from({ length: n }, (__, c) => (code.isDark(r, c) ? 1 : 0))) };
};
const field = (id, value) => id + String(value.length).padStart(2, '0') + value;
const PIX = `${field('00', '01') + field('26', field('00', 'br.gov.bcb.pix') + field('01', 'chave-de-exemplo')) + field('52', '0000') + field('53', '986') + field('54', '25.00') + field('58', 'BR') + field('59', 'LOJA EXEMPLO') + field('60', 'CIDADE') + field('62', field('05', '***'))}6304ABCD`;

const fakeScreen = () => {
  window.__codes = [];
  navigator.mediaDevices.getDisplayMedia = async () => {
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
    const ctx = c.getContext('2d'); let t = 0;
    setInterval(() => {
      ctx.fillStyle = '#22314a'; ctx.fillRect(0, 0, 1280, 720);
      ctx.fillStyle = '#2f466b'; ctx.fillRect(60, 60, 1160, 600);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 30px sans-serif'; ctx.fillText('Tela da transmissão', 90, 110);
      ctx.fillStyle = `hsl(${t % 360} 60% 50%)`; ctx.fillRect(1180, 620, 20, 20); t += 3;
      for (const { x, y, size, rows, style } of window.__codes) {
        const m = size / (rows.length + 8);
        const n = rows.length, eye = (r, k) => (r < 7 && (k < 7 || k >= n - 7)) || (r >= n - 7 && k < 7);
        ctx.fillStyle = style === 'dark' ? '#14151c' : '#fff'; ctx.fillRect(x, y, size, size);
        ctx.fillStyle = style === 'dark' ? '#f4f4f4' : '#000';
        rows.forEach((row, r) => row.forEach((on, k) => {
          if (!on) return;
          if (style !== 'dots' || eye(r, k)) { ctx.fillRect(x + (k + 4) * m, y + (r + 4) * m, m + 0.2, m + 0.2); return; }
          ctx.beginPath(); ctx.arc(x + (k + 4.5) * m, y + (r + 4.5) * m, m * 0.46, 0, 7); ctx.fill();
        }));
      }
    }, 50);
    return c.captureStream(20);
  };
};

(async () => {
  const errors = [], blocked = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const join = async (nick, options, init) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
    if (init) await ctx.addInitScript(init);
    await ctx.route('https://*.exemplo.com/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
    await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
    await ctx.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
    page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) blocked.push(m.text()); });
    await page.goto(`${BASE}/`);
    await page.fill('#nick', nick); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    return page;
  };
  try {
    const ana = await join(ANA, {}, fakeScreen);
    const caio = await join(CAIO, { permissions: ['clipboard-read', 'clipboard-write'] });
    await ana.click('#btn-share');
    await ana.waitForSelector('.tile-self', { timeout: 10000 });
    await caio.waitForFunction((nick) => { const t = [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)); return t?.querySelector('video')?.videoWidth > 0; }, ANA, { timeout: 20000 });
    const tile = caio.locator('.tile', { has: caio.locator('.tile-name', { hasText: ANA }) }).first();
    const button = tile.locator('.codes-btn');
    // Com o vídeo já no tamanho cheio, põe os códigos e espera chegarem do outro lado.
    await caio.waitForFunction(() => [...document.querySelectorAll('.tile video')].some((v) => v.videoWidth >= 1280), null, { timeout: 20000 }).catch(() => {});
    const put = async (...codes) => { await ana.evaluate((list) => { window.__codes = list; }, codes); await sleep(900); };
    const cards = () => caio.evaluate(() => [...document.querySelectorAll('.code-lens:not(.is-closing) .cl-card.is-in')].map((c) => ({ title: c.querySelector('.cl-title').textContent, detail: c.querySelector('.cl-detail')?.textContent || '', action: c.querySelector('.cl-do').textContent, extra: [...c.querySelectorAll('.cl-extra')].map((b) => b.getAttribute('aria-label')) })));
    const ready = () => until(() => caio.evaluate(() => Boolean(document.querySelector('.code-lens.is-ready'))), 8000);
    // A cada quadro: a altura da luz (de 0 a 1), quanto de cada código já está pintado e se o cartão
    // dele apareceu. Os códigos ficam na ordem dos cartões na página.
    const watchLocks = () => caio.evaluate(() => {
      window.__frames = [];
      const run = window.__framesRun = {};
      const start = performance.now();
      const look = () => {
        if (window.__framesRun !== run) return;
        requestAnimationFrame(look);
        const lens = document.querySelector('.code-lens:not(.is-closing)'), beam = lens?.querySelector('.cl-beam');
        if (!lens?.classList.contains('is-scanning') || !beam) return;
        const stage = lens.querySelector('.cl-stage').getBoundingClientRect(), inks = [...lens.querySelectorAll('.cl-ink')];
        window.__frames.push({
          at: Math.round(performance.now() - start), up: beam.classList.contains('is-up'),
          beam: Number((/translateY\(([\d.]+)px/.exec(beam.style.transform) || [])[1]) / stage.height,
          codes: [...lens.querySelectorAll('.cl-card')].map((n, i) => {
            const ink = inks[i], box = ink.getBoundingClientRect();
            let painted = 0;
            if (ink.width && ink.height) { const d = ink.getContext('2d').getImageData(ink.width >> 1, 0, 1, ink.height).data; for (let k = 3; k < d.length; k += 4) painted += d[k] > 60 ? 1 : 0; painted /= ink.height; }
            return { title: n.querySelector('.cl-title').textContent, painted, bottom: (box.bottom - 24 - stage.top) / stage.height, frame: Boolean(document.querySelectorAll('.cl-mark')[i]?.getAttribute('d')), card: n.classList.contains('is-in') };
          }),
        });
      };
      look();
    });
    // Por código: a luz pintou aos poucos, sem quadradinho nem cartão, e os dois só vieram com ele inteiro.
    const story = () => caio.evaluate(() => {
      window.__framesRun = null;
      const last = window.__frames.at(-1), out = {};
      last?.codes.forEach(({ title }, i) => {
        const mine = window.__frames.map((f) => ({ ...f, ...f.codes[i] })).filter((f) => f.title);
        const full = Math.max(...mine.map((f) => f.painted)), half = mine.filter((f) => f.painted > full * 0.15 && f.painted < full * 0.85);
        const framed = mine.find((f) => f.frame), shown = mine.find((f) => f.card);
        out[title] = { half: half.length, early: half.some((f) => f.frame || f.card), framed: framed && { painted: framed.painted / full, passed: framed.up || framed.beam >= framed.bottom - 0.01 }, shown: shown && { at: shown.at, after: shown.at - framed.at } };
      });
      return out;
    });
    const closed = () => until(() => caio.evaluate(() => !document.querySelector('.code-lens')), 2000);
    const toastSays = (text, ms = 6000) => until(() => caio.evaluate((t) => document.body.innerText.includes(t), text), ms);
    const clip = () => caio.evaluate(() => navigator.clipboard.readText());
    const hover = async () => { await tile.hover({ position: { x: 200, y: 120 } }); };

    // Um link: contorno em cima do código e o cartão com Abrir link.
    await put(qr('https://www.exemplo.com/sala?convite=abc', 480, 200, 300));
    await hover();
    check(await button.isVisible(), 'o botão Ler códigos fica na barra da transmissão');
    const order = await tile.evaluate((t) => [...t.querySelectorAll('.tile-bar button')].map((b) => b.className).filter((c) => /shot-btn|codes-btn|clip/.test(c)).length);
    check(order >= 2, 'junto do print');
    await button.click();
    if (SHOTS) { await sleep(700); await tile.screenshot({ path: `${SHOTS}/lens-lendo.png` }); }
    const one = await until(async () => { const c = await cards(); return c.length ? c : null; }, 15000) || [];
    check(one.length === 1 && one[0].title === 'exemplo.com' && one[0].detail === '/sala?convite=abc' && one[0].action === 'Abrir link' && one[0].extra.join() === 'Copiar link', `link com os botões dele (${JSON.stringify(one)})`);
    await ready();
    const spot = await tile.evaluate((t) => {
      const m = t.querySelector('.cl-mark').getBoundingClientRect(), f = t.querySelector('.cl-frame').getBoundingClientRect(), v = t.querySelector('video').getBoundingClientRect();
      const k = Math.min(v.width / 1280, v.height / 720), x0 = v.left + (v.width - 1280 * k) / 2, y0 = v.top + (v.height - 720 * k) / 2;
      return { dx: (m.left + m.width / 2 - x0) / k - 630, dy: (m.top + m.height / 2 - y0) / k - 350, w: m.width / k, frame: Math.abs(f.width - 1280 * k) + Math.abs(f.left - x0) };
    });
    check(Math.abs(spot.dx) < 6 && Math.abs(spot.dy) < 6 && spot.w > 200 && spot.w < 330 && spot.frame < 3, `o contorno fica em cima do código (${JSON.stringify(spot)})`);
    await sleep(500);
    if (SHOTS) await tile.screenshot({ path: `${SHOTS}/lens-link.png` });
    const [opened] = await Promise.all([caio.context().waitForEvent('page', { timeout: 5000 }).catch(() => null), caio.click('.cl-main')]);
    await opened?.waitForLoadState().catch(() => {});
    check(opened?.url() === 'https://www.exemplo.com/sala?convite=abc', `o clique abre o link em outra aba (${opened?.url()})`);
    check(await opened?.evaluate(() => window.opener === null).catch(() => false), 'a página aberta não alcança a sala');
    await opened?.close();
    await caio.bringToFront();
    await caio.click('.cl-extra');
    await sleep(200);
    check(await clip() === 'https://www.exemplo.com/sala?convite=abc', 'Copiar link copia o endereço');
    await caio.click('.cl-close');
    check(await closed(), 'o X fecha');

    // Vários de uma vez, cada um com o seu botão.
    await put(qr('Texto simples, sem link', 90, 160, 230), qr('WIFI:T:WPA;S:Casa;P:senha123;;', 410, 160, 230), qr(PIX, 730, 140, 290), qr('mailto:ana@exemplo.com', 250, 430, 210));
    await hover(); await watchLocks(); await button.click();
    const many = await until(async () => { const c = await cards(); return c.length >= 4 ? c : null; }, 12000) || await cards();
    const by = (title) => many.find((c) => c.title === title) || {};
    await ready();
    const seen = await story(), each = Object.values(seen);
    check(each.length === 4 && each.every((c) => c.half > 1 && !c.early), `a luz pinta cada código aos poucos, ainda sem quadradinho nem cartão (${JSON.stringify(seen)})`);
    check(each.every((c) => c.framed?.passed && c.framed.painted > 0.98), 'o quadradinho só vai até o código lido inteiro');
    check(each.every((c) => c.shown?.after > 100), 'e o cartão só aparece com o quadradinho em cima');
    check(Math.max(...each.map((c) => c.shown?.at || 0)) === seen['ana@exemplo.com']?.shown?.at, 'o de baixo por último');
    check(await caio.evaluate(() => !document.querySelector('.is-scanning')), 'lidos todos, a luz some');
    check(many.length === 4, `quatro códigos, quatro cartões (${many.map((c) => c.title).join(' | ')})`);
    check(by('Texto simples, sem link').action === 'Copiar texto', 'texto simples: copiar');
    check(by('Casa').action === 'Copiar senha do Wi-Fi' && by('Casa').extra?.join() === 'Copiar nome da rede', 'Wi-Fi: copiar a senha e o nome');
    check(by('Pix · LOJA EXEMPLO').action === 'Copiar código Pix' && /25,00 · CIDADE$/.test(by('Pix · LOJA EXEMPLO').detail), `Pix: copiar o código, com valor (${by('Pix · LOJA EXEMPLO').detail})`);
    check(by('ana@exemplo.com').action === 'Enviar e-mail', 'e-mail: enviar');
    await sleep(500);
    const over = await tile.evaluate((t) => {
      const box = t.querySelector('.code-lens').getBoundingClientRect();
      const rects = [...t.querySelectorAll('.cl-card')].map((c) => c.getBoundingClientRect());
      const hit = rects.some((a, i) => rects.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
      return { hit, out: rects.some((r) => r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1) };
    });
    check(!over.hit && !over.out, `os cartões não se cobrem nem saem do quadro (${JSON.stringify(over)})`);
    if (SHOTS) await tile.screenshot({ path: `${SHOTS}/lens-varios.png` });
    await caio.locator('.cl-card', { hasText: 'LOJA EXEMPLO' }).locator('.cl-main').click();
    await sleep(200);
    check(await clip() === PIX, 'o Pix copiado é o código inteiro');
    await caio.locator('.cl-card', { hasText: 'Casa' }).locator('.cl-main').click();
    await sleep(200);
    check(await clip() === 'senha123' && await toastSays('Copiado.'), 'a senha do Wi-Fi copiada, com o aviso');
    // Clique fora dos códigos fecha.
    await tile.locator('.code-lens').click({ position: { x: 14, y: 14 } });
    check(await closed(), 'um clique fora fecha');

    // Código pequeno: lido no quadro ampliado.
    await put(qr('https://exemplo.com/p', 900, 420, 74));
    await caio.keyboard.press('q');
    const small = await until(async () => { const c = await cards(); return c.length ? c : null; }, 12000) || [];
    check(small[0]?.title === 'exemplo.com', `Q lê um código pequeno (${JSON.stringify(small)})`);
    check(await caio.evaluate(() => document.activeElement?.classList.contains('cl-main')), 'pelo teclado, o foco vai para o primeiro código');
    await sleep(400);
    if (SHOTS) await tile.screenshot({ path: `${SHOTS}/lens-pequeno.png` });
    await caio.keyboard.press('Escape');
    check(await closed(), 'Esc fecha');

    // Outros jeitos de desenhar: bolinhas e claro no escuro, os dois de uma vez.
    await put({ ...qr('https://exemplo.com/bolinhas', 160, 180, 300), style: 'dots' }, { ...qr('https://exemplo.com/escuro', 760, 180, 300), style: 'dark' });
    await hover(); await watchLocks(); await button.click();
    const styles = await until(async () => { const c = await cards(); return c.length >= 2 ? c : null; }, 12000) || await cards();
    check(styles.map((c) => c.detail).sort().join() === '/bolinhas,/escuro', `lê bolinhas e código invertido (${JSON.stringify(styles.map((c) => c.detail))})`);
    await ready();
    const drawn = await caio.evaluate(() => { window.__framesRun = null; const f = window.__frames.find((x) => x.codes.some((c) => c.painted > 0.3)); return f?.codes.length || 0; });
    check(drawn === 2, 'e a luz pinta os dois');
    if (SHOTS) await tile.screenshot({ path: `${SHOTS}/lens-estilos.png` });
    await caio.keyboard.press('Escape'); await closed();

    // Link do YouTube: Assistir agora. Sem um YouTube que a pessoa controla, sem o botão da fila.
    await put(qr('https://www.youtube.com/watch?v=aaaaaaaaaa1', 480, 200, 300));
    await hover(); await button.click();
    const tube = await until(async () => { const c = await cards(); return c.length ? c : null; }, 12000) || [];
    check(tube[0]?.title === 'YouTube' && tube[0].action === 'Assistir agora' && !(await caio.locator('.cl-second').count()), `YouTube num código: Assistir agora (${JSON.stringify(tube)})`);
    await caio.click('.cl-main');
    check(await closed() && await until(() => caio.evaluate(() => /embed\/aaaaaaaaaa1/.test(document.querySelector('.tile-yt iframe')?.src || '')), 5000), 'o clique fecha a leitura e abre o YouTube na sala');
    await put(qr('https://youtu.be/bbbbbbbbbb2', 480, 200, 300));
    await sleep(600);
    await hover(); await button.click();
    await caio.locator('.cl-card.is-in .cl-second').waitFor({ timeout: 12000 }).catch(() => {});
    check(await caio.locator('.cl-second').textContent().catch(() => '') === 'Adicionar à fila', 'com o YouTube aberto, também Adicionar à fila');
    if (SHOTS) await tile.screenshot({ path: `${SHOTS}/lens-youtube.png` });
    await caio.click('.cl-second');
    check(await until(() => caio.evaluate(() => document.querySelector('.tile-yt .yt-queue-count')?.textContent.trim() === '1'), 4000) && await toastSays('Vídeo adicionado à fila.'), 'e ele entra na fila');
    await caio.keyboard.press('Escape'); await closed();
    await caio.locator('.tile-yt .close-btn').first().click().catch(() => {});
    await caio.waitForFunction(() => !document.querySelector('.tile-yt'), null, { timeout: 4000 }).catch(() => {});

    // Nenhum código: tenta por um tempo e avisa.
    await put();
    await hover(); await button.click();
    check(await toastSays('Nenhum código encontrado nesta transmissão.', 9000), 'sem código, o aviso');
    check(await closed(), 'e o quadro volta ao normal');
    // Em tela cheia.
    await put(qr('https://exemplo.com/cheia', 480, 200, 300));
    await hover();
    await caio.evaluate((nick) => [...document.querySelectorAll('.tile')].find((x) => x.querySelector('.tile-name')?.textContent.includes(nick)).requestFullscreen(), ANA).catch(() => {});
    await sleep(500);
    await caio.keyboard.press('q');
    const full = await until(async () => { const c = await cards(); return c.length ? c : null; }, 12000) || [];
    check(full.length === 1 && await caio.locator('.cl-card').isVisible(), 'funciona em tela cheia');
    if (SHOTS) { await sleep(400); await caio.screenshot({ path: `${SHOTS}/lens-cheia.png` }); }
    await caio.keyboard.press('Escape');
    await caio.evaluate(() => document.fullscreenElement && document.exitFullscreen()).catch(() => {});
    await closed();

    // Com menos movimento no sistema: sem luz, os cartões direto.
    await caio.emulateMedia({ reducedMotion: 'reduce' });
    await caio.keyboard.press('q');
    const calm = await until(async () => { const c = await cards(); return c.length ? c : null; }, 8000) || [];
    check(calm.length === 1 && await caio.evaluate(() => !document.querySelector('.is-scanning, .cl-hit, .cl-ring')), 'com menos movimento no sistema, sem a animação');
    await caio.emulateMedia({ reducedMotion: 'no-preference' });
    await caio.keyboard.press('Escape'); await closed();

    // Quadro estreito: o botão sai da barra e entra no menu ⋯.
    await caio.setViewportSize({ width: 760, height: 700 });
    await sleep(600);
    await tile.evaluate((t) => { t.style.maxWidth = '380px'; });
    await sleep(300);
    check(!(await button.isVisible()), 'num quadro estreito o botão sai da barra');
    await tile.hover({ position: { x: 100, y: 60 } });
    await tile.locator('.tile-end button').first().evaluate((b) => b.closest('.tile').querySelector('.more-btn, [aria-haspopup=menu]')?.click());
    const item = caio.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: 'Ler códigos' });
    await item.waitFor({ timeout: 3000 }).catch(() => {});
    check(await item.isVisible(), 'e fica no menu ⋯');
    await item.click();
    const tiny = await until(async () => { const c = await cards(); return c.length ? c : null; }, 12000) || [];
    check(tiny.length === 1, 'o menu abre a leitura');
    await sleep(400);
    if (SHOTS) await tile.screenshot({ path: `${SHOTS}/lens-estreito.png` });
    await caio.hover('.cl-main');
    await sleep(250);
    const grown = await tile.evaluate((t) => { const b = t.querySelector('.code-lens').getBoundingClientRect(), c = t.querySelector('.cl-card').getBoundingClientRect(); return { label: t.querySelector('.cl-do span').getClientRects().length > 0, inside: c.left >= b.left && c.right <= b.right }; });
    check(grown.label && grown.inside, `com o mouse em cima, o cartão abre inteiro (${JSON.stringify(grown)})`);
    if (SHOTS) await tile.screenshot({ path: `${SHOTS}/lens-estreito-aberto.png` });
    // A transmissão acaba: a leitura fecha junto.
    await ana.evaluate(() => { document.querySelector('#btn-share').click(); });
    await ana.locator('.img-menu:not(.is-leaving) .img-menu-item.is-danger', { hasText: 'Parar transmissão' }).click();
    check(await until(() => caio.evaluate(() => !document.querySelector('.code-lens')), 4000), 'a transmissão acabou, a leitura fecha');
    check(!blocked.length, `nada bloqueado pela política da página (${blocked.join(' ; ')})`);
    check(!errors.length, `sem erros na página (${errors.join(' ; ')})`);
  } catch (error) {
    check(false, `erro: ${error.stack}`);
  } finally { await browser.close(); }
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

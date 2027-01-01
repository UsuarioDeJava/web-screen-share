// YouTube juntos: a setinha do Transmitir abre o YouTube (um quadro como o de uma transmissão),
// o dono escolhe o vídeo e todo mundo vê na mesma posição; qualquer um pausa e retoma; só o dono
// e quem ele escolhe avançam e mexem na fila; fila, fim do vídeo, fechar o quadro e voltar pela
// lista de pessoas, quem entra depois, encerrar. O player é um falso (youtube-fake.html) no
// lugar do iframe do YouTube, com o mesmo protocolo de mensagens.
const { chromium } = require('./playwright.cjs');
const fs = require('fs');
const path = require('path');
const BASE = 'http://localhost:3002';
const FAKE = fs.readFileSync(path.join(__dirname, 'youtube-fake.html'), 'utf8');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required'] });
  const open = async (name) => {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    await ctx.route('https://www.youtube-nocookie.com/embed/**', (route) => route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FAKE }));
    await ctx.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404, body: '' }));
    await ctx.addInitScript((t) => { window.T = t; }, T); // o quadro da Ana, também dentro da página
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', name);
    await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await sleep(400);
    return page;
  };
  const tag = Date.now() % 100000;
  const T = `.tile-yt[data-owner="Ana${tag}"]`;
  const ana = await open(`Ana${tag}`);
  const bia = await open(`Bia${tag}`);
  const carla = await open(`Carla${tag}`);
  const fake = async (page) => {
    const frame = page.frames().find((f) => f.url().startsWith('https://www.youtube-nocookie.com/embed/'));
    return frame ? frame.evaluate(() => ({ id: window.__fake.videoId, time: window.__fake.time, state: window.__fake.state, volume: window.__fake.volume, muted: window.__fake.muted, caption: window.__fake.caption })) : null;
  };
  const until = async (fn, ms = 6000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(150); } return v; };

  // A setinha do Compartilhar tela: sempre ali, com "Assistir YouTube".
  check(await ana.isVisible('#btn-share-more'), 'a setinha aparece sem transmitir');
  await ana.click('#btn-share-more');
  const menu = await ana.evaluate(() => [...document.querySelectorAll('.img-menu-item')].map((b) => b.textContent.trim()));
  check(menu.includes('Assistir YouTube') && !menu.includes('Encerrar o YouTube'), `o menu tem "Assistir YouTube" (${menu})`);
  await ana.locator('.img-menu-item', { hasText: 'Assistir YouTube' }).click();
  await ana.waitForSelector(`${T} .yt-empty input`, { timeout: 5000 }).catch(() => {});
  await until(() => ana.evaluate(() => document.activeElement?.matches(`${T} .yt-empty input`)), 2000);
  const emptyOwner = await ana.evaluate(() => ({ name: document.querySelector(`${T} .tile-name`)?.textContent, focused: document.activeElement?.matches(`${T} .yt-empty input`), tag: document.querySelector(`${T} .tag-yt`)?.textContent }));
  check(emptyOwner.name === 'Você' && emptyOwner.focused && emptyOwner.tag === 'YouTube', `o dono vê o quadro com o campo do link (${JSON.stringify(emptyOwner)})`);
  if (SHOTS) await ana.locator(`${T}`).screenshot({ path: `${SHOTS}/youtube-vazio.png` });
  await bia.waitForSelector(`${T}`, { timeout: 5000 }).catch(() => {});
  const waitText = await bia.evaluate(() => document.querySelector(`${T} .yt-empty`)?.textContent || '');
  check(waitText === `Esperando Ana${tag} escolher um vídeo` && !(await bia.$(`${T} .yt-empty input`)), `os outros esperam o dono escolher (${waitText})`);
  const menu2 = await ana.evaluate(() => { document.getElementById('btn-share-more').click(); return [...document.querySelectorAll('.img-menu-item')].map((b) => b.textContent.trim()); });
  check(menu2.includes('Encerrar o YouTube') && !menu2.includes('Assistir YouTube'), `com o YouTube aberto, a setinha encerra (${menu2})`);
  await ana.keyboard.press('Escape');

  // O dono cola um link: todo mundo toca o mesmo vídeo, do mesmo ponto.
  await ana.fill(`${T} .yt-empty input`, 'https://youtu.be/abcdefghijk?t=5');
  await ana.press(`${T} .yt-empty input`, 'Enter');
  const playing = await until(async () => { const a = await fake(ana), b = await fake(bia), c = await fake(carla); return a && b && c && [a, b, c].every((f) => f.id === 'abcdefghijk' && f.state === 1) ? [a, b, c] : null; }, 8000);
  check(Boolean(playing), `os três tocam o vídeo (${JSON.stringify(playing)})`);
  // O chat solto fica por cima da grade: fecha para usar a barra do quadro.
  for (const page of [ana, bia, carla]) await page.evaluate(() => { if (document.getElementById('app').classList.contains('chat-shown')) document.getElementById('btn-chat-close').click(); });
  await sleep(400);
  await sleep(2500);
  const times = await Promise.all([ana, bia, carla].map(fake));
  const spread = Math.max(...times.map((t) => t.time)) - Math.min(...times.map((t) => t.time));
  check(times.every((t) => t.time > 6) && spread < 1.5, `na mesma posição (${times.map((t) => t.time.toFixed(2))})`);
  const title = await until(() => bia.evaluate(() => document.querySelector(`${T} .yt-title`)?.textContent || ''));
  check(title === 'Vídeo abcdefghijk', `o título vem do player (${title})`);
  const people = await until(() => carla.evaluate((n) => [...document.querySelectorAll('#user-list li')].find((li) => li.textContent.includes(n))?.querySelector('.user-yt')?.textContent || '', `Ana${tag}`));
  check(people === 'YouTube: Vídeo abcdefghijk', `a lista de pessoas mostra o que a Ana está vendo (${people})`);

  // Legendas: começam desligadas, ligam na língua do app (antes das automáticas), desligam, voltam e
  // são só de quem ligou. O player de mentira faz como o do YouTube: desligada, só uma faixa liga.
  // O menu anterior some numa animação: só abre de novo quando ele saiu da página.
  const captions = async () => { await ana.locator('.img-menu').first().waitFor({ state: 'detached' }); await ana.locator(T).hover(); await ana.locator(`${T} .more-btn`).click(); await ana.locator('.img-menu button', { hasText: 'Legendas' }).click(); };
  const capOff = (await fake(ana)).caption;
  await captions(); const capOn = await until(async () => (await fake(ana)).caption);
  await captions(); const capGone = await until(async () => (await fake(ana)).caption === null);
  await captions(); const capBack = await until(async () => (await fake(ana)).caption);
  check(capOff === null && capOn === 'pt-BR' && capGone && capBack === 'pt-BR' && (await fake(bia)).caption === null, `as legendas ligam, desligam e voltam (${capOff}, ${capOn}, ${capGone}, ${capBack})`);
  await captions();

  // Qualquer um pausa e retoma: a Bia clica no vídeo.
  await bia.click(`${T} .yt-shield`);
  const paused = await until(async () => { const a = await fake(ana), c = await fake(carla); return a?.state === 2 && c?.state === 2 ? [a, c] : null; });
  check(Boolean(paused), 'a Bia pausou para todos');
  const notice = await until(() => ana.evaluate(() => { const n = document.querySelector(`${T} .yt-notice`); return n && !n.hidden ? n.textContent : ''; }));
  check(notice === `Bia${tag} pausou`, `a Ana vê quem pausou (${notice})`);
  if (SHOTS) await ana.locator(`${T}`).screenshot({ path: `${SHOTS}/youtube-pausado.png` });
  const p1 = await Promise.all([ana, carla].map(fake));
  check(Math.abs(p1[0].time - p1[1].time) < 0.6, `pausados no mesmo ponto (${p1.map((t) => t.time.toFixed(2))})`);
  await carla.keyboard.press('Tab').catch(() => {});
  await carla.click(`${T} .yt-play-btn`);
  check(Boolean(await until(async () => (await fake(ana))?.state === 1 && (await fake(bia))?.state === 1)), 'a Carla retomou pelo botão da barra');

  // Avançar: só o dono e quem ele escolhe.
  check(!(await bia.evaluate(() => document.querySelector(`${T} .yt-progress`).classList.contains('is-seekable'))), 'a Bia ainda não avança');
  await ana.click(`${T} .more-btn`);
  await sleep(350);
  const place = await ana.evaluate(() => { const b = document.querySelector(`${window.T} .more-btn`).getBoundingClientRect(), m = document.querySelector('.img-menu').getBoundingClientRect();
    return { apart: m.bottom <= b.top || m.top >= b.bottom, inside: m.left >= 0 && m.top >= 0 && m.right <= innerWidth && m.bottom <= innerHeight, right: Math.abs(m.right - b.right) < 2 || m.right >= innerWidth - 10 }; });
  check(place.apart && place.inside && place.right, `o menu ⋯ abre encostado no botão, sem cobrir (${JSON.stringify(place)})`);
  if (SHOTS) await ana.screenshot({ path: path.join(SHOTS, 'youtube-menu.png') });
  await ana.locator('.img-menu-item', { hasText: 'Quem controla' }).click();
  await ana.locator('.img-menu-item', { hasText: `Bia${tag}` }).click();
  check(Boolean(await until(() => bia.evaluate(() => document.querySelector(`${T} .yt-progress`).classList.contains('is-seekable')))), 'a Ana escolheu a Bia para controlar');
  const bar = await bia.locator(`${T} .yt-progress`).boundingBox();
  await bia.mouse.click(bar.x + bar.width * 0.5, bar.y + bar.height / 2);
  const seeked = await until(async () => { const a = await fake(ana), c = await fake(carla); return a && c && a.time > 140 && c.time > 140 ? [a, c] : null; });
  check(Boolean(seeked), `a Bia levou todos para a metade (${JSON.stringify(seeked && seeked.map((t) => t.time.toFixed(1)))})`);

  // Fila: a Bia põe um vídeo curto; a Ana pula para ele; acabou e não tem mais nada: para no fim.
  await bia.click(`${T} .yt-queue-btn`);
  await bia.fill(`${T} .yt-queue .yt-link input`, 'https://www.youtube.com/watch?v=shortvideo1');
  await bia.press(`${T} .yt-queue .yt-link input`, 'Enter');
  const count = await until(() => ana.evaluate(() => document.querySelector(`${T} .yt-queue-count`)?.textContent || ''));
  check(count === '1', `a Ana vê 1 na fila (${count})`);
  if (SHOTS) await bia.locator(`${T}`).screenshot({ path: `${SHOTS}/youtube-fila.png` });
  await ana.click(`${T} .tile-actions .icon-btn:not(.yt-play-btn):not(.yt-queue-btn)`);
  const next = await until(async () => { const b = await fake(bia), c = await fake(carla); return b?.id === 'shortvideo1' && c?.id === 'shortvideo1' && b.state === 1 ? [b, c] : null; });
  check(Boolean(next), 'o próximo da fila tocou para todos');
  const ended = await until(() => carla.evaluate(() => document.querySelector(`${T}`)?.classList.contains('is-paused')), 12000);
  check(ended, 'acabou o vídeo e a fila: fica parado no fim');

  // Fechar o quadro: a Carla para de assistir e volta pela lista de pessoas.
  await carla.click(`${T} .close-btn`);
  check(await carla.evaluate(() => document.querySelector(`${T}`).hidden), 'a Carla fechou o quadro');
  await carla.evaluate(() => { if (!document.getElementById('app').classList.contains('show-sidebar')) document.getElementById('btn-people').click(); });
  await sleep(400);
  const watch = carla.locator('#user-list li', { hasText: `Ana${tag}` }).locator('.watch-btn');
  check(await watch.isVisible(), 'na lista, Assistir ao lado da Ana');
  await watch.click();
  check(await carla.evaluate(() => !document.querySelector(`${T}`).hidden), 'voltou a assistir');

  // Play no fim: começa de novo.
  await bia.click(`${T} .yt-shield`);
  const again = await until(async () => { const c = await fake(carla); return c && c.state === 1 && c.time < 4 ? c : null; });
  check(Boolean(again), `play depois do fim recomeça o vídeo (${again && again.time.toFixed(2)})`);
  // Tocar agora pela fila: a Ana põe um vídeo longo e toca na hora.
  await ana.click(`${T} .yt-queue-btn`);
  await ana.fill(`${T} .yt-queue .yt-link input`, 'https://youtu.be/longvideo01');
  await ana.press(`${T} .yt-queue .yt-link input`, 'Enter');
  await ana.waitForSelector(`${T} .yt-queue-item:not(.is-now) .icon-btn`, { timeout: 4000 }).catch(() => {});
  await ana.click(`${T} .yt-queue-item:not(.is-now) .icon-btn`);
  const now = await until(async () => { const b = await fake(bia); return b?.id === 'longvideo01' && b.state === 1 ? b : null; });
  check(Boolean(now), 'Tocar agora na fila troca o vídeo de todos');
  await ana.click(`${T} .yt-queue-head .icon-btn`);
  await sleep(2000);
  // Quem entra depois cai no mesmo ponto.
  const duda = await open(`Duda${tag}`);
  const late = await until(async () => { const d = await fake(duda), b = await fake(bia); return d && b && d.state === 1 ? [d, b] : null; }, 8000);
  check(late && late[0].id === 'longvideo01' && Math.abs(late[0].time - late[1].time) < 1.5, `quem entra depois vê do mesmo ponto (${late && late.map((t) => `${t.id} ${t.time.toFixed(2)}`)})`);
  await duda.evaluate(() => { if (document.getElementById('app').classList.contains('chat-shown')) document.getElementById('btn-chat-close').click(); });
  await sleep(300);
  // Volume é de cada um.
  await duda.click(`${T} .tile-audio .icon-btn`);
  const muted = await until(async () => (await fake(duda))?.muted);
  check(muted && !(await fake(bia)).muted, 'silenciar vale só para quem silenciou');

  // O dono encerra: o quadro some para todos.
  await ana.click('#btn-share-more'); await ana.locator('.img-menu-item', { hasText: 'Encerrar o YouTube' }).click();
  check(Boolean(await until(async () => !(await bia.$(`${T}`)) && !(await duda.$(`${T}`)))), 'a Ana encerrou e o quadro sumiu para todos');

  await browser.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

// As partes novas do chat na sala, com contas: "está digitando", arquivos (bandeja, envio,
// vídeo, baixar, cancelar, limite), apagar (a sua e, com administração, a dos outros), buscar e
// abrir a mensagem no histórico, conversas diretas (só as duas pessoas, não lidas, quem está
// fora) e a moderação pelo menu da pessoa (silenciar, parar a transmissão, expulsar). Sobe o
// próprio servidor (helpers/room-server.cjs): não precisa do obs-env.sh.
//   SHOTS=/pasta guarda as fotos.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await fn(); if (v) return v; await sleep(60); } return v; };

const fakes = () => {
  localStorage.setItem('wss-sidebar-docked', '1');
  navigator.mediaDevices.getDisplayMedia = async () => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const x = c.getContext('2d'); setInterval(() => { x.fillStyle = `hsl(${Date.now() / 20 % 360} 50% 40%)`; x.fillRect(0, 0, 640, 360); }, 100); return c.captureStream(10); };
};

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-files-'));
  const room = await createRoomServer({ accounts: true });
  const errors = [];
  let browser;
  try {
    for (const [nick, admin] of [['Ana'], ['Bia'], ['Caio'], ['Chefe', true]]) await room.account(nick, { admin });
    const text = (await room.admin('room-create', { name: 'novidades', kind: 'text' })).room.id;
    browser = await chromium.launch({ args: ['--no-proxy-server', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
    const open = async (nick) => {
      const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 }, permissions: ['microphone'] });
      await ctx.addInitScript(fakes);
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      page.on('pageerror', (e) => errors.push(`${nick}: ${e.message}`));
      await login(page, nick);
      return page;
    };
    const login = async (page, nick) => {
      await page.goto(room.base);
      await page.fill('#nick', nick); await page.fill('#password', `senha-${nick}`); await page.click('#login-btn');
      await page.waitForSelector('#app:not([hidden])');
      await page.locator('#consent-no').click({ timeout: 1200 }).catch(() => {});
    };
    const [ana, bia, chefe] = await Promise.all([open('Ana'), open('Bia'), open('Chefe')]);
    const say = async (page, value) => { await page.fill('#chat-input', value); await page.press('#chat-input', 'Enter'); };
    const lines = (page) => page.evaluate(() => [...document.querySelectorAll('#chat-list .chat-msg:not(.is-leaving) .chat-text')].map((n) => n.textContent));
    const has = (page, value) => until(async () => (await lines(page)).some((t) => t.includes(value)));
    const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/chat-${name}.png` }); };

    // ---------- digitando ----------
    await bia.locator('#chat-input').pressSequentially('quase', { delay: 20 });
    check(await until(() => ana.evaluate(() => document.querySelector('#chat-typing.is-on')?.textContent === 'Bia está digitando')), 'a Ana vê que a Bia está digitando');
    await bia.fill('#chat-input', '');
    check(await until(() => ana.evaluate(() => !document.querySelector('#chat-typing.is-on')), 2000), 'apagou o texto: o aviso some');
    await bia.locator('#chat-input').pressSequentially('oi', { delay: 20 });
    await until(() => ana.evaluate(() => document.querySelector('#chat-typing.is-on')));
    await bia.press('#chat-input', 'Enter');
    check(await until(() => ana.evaluate(() => !document.querySelector('#chat-typing.is-on')), 1500), 'a mensagem chegou: o aviso some');

    // ---------- arquivos ----------
    const zip = path.join(dir, 'fotos da viagem com um nome bem comprido.zip'), pdf = path.join(dir, 'manual.pdf');
    fs.writeFileSync(zip, Buffer.alloc(300000, 3)); fs.writeFileSync(pdf, '%PDF-1.4\n%fim');
    await ana.setInputFiles('#chat-image-file', [zip, pdf]);
    check(await ana.locator('.chat-tray-item.is-file').count() === 2, 'os arquivos ficam na bandeja');
    await say(ana, 'Os arquivos');
    const card = bia.locator('.chat-file', { hasText: 'prido.zip' });
    await card.waitFor();
    check((await card.innerText()).includes('293 KB'), `o cartão mostra o nome e o tamanho (${(await card.innerText()).replace(/\n/g, ' ')})`);
    const [download] = await Promise.all([bia.waitForEvent('download'), card.locator('.chat-file-get').click()]);
    check(download.suggestedFilename() === path.basename(zip) && fs.statSync(await download.path()).size === 300000, `baixa inteiro, com o nome (${download.suggestedFilename()})`);
    check(await until(() => ana.evaluate(() => document.getElementById('chat-tray').hidden)), 'enviou: a bandeja fecha');
    // Cancelar no meio do envio: a rede devagar, e o X.
    const slow = await ana.context().newCDPSession(ana);
    await slow.send('Network.enable');
    await slow.send('Network.emulateNetworkConditions', { offline: false, latency: 5, downloadThroughput: -1, uploadThroughput: 40000 });
    await ana.setInputFiles('#chat-image-file', [zip]);
    await ana.press('#chat-input', 'Enter');
    check(await until(() => ana.evaluate(() => Number(getComputedStyle(document.querySelector('.is-uploading .chat-tray-bar') || document.body).getPropertyValue('--done')) > 0)), 'a barra enche durante o envio');
    await ana.locator('.chat-tray-item.is-file .chat-tray-remove').click();
    check(await until(() => ana.evaluate(() => document.getElementById('chat-tray').hidden && !document.querySelector('.chat-form.sending') && document.getElementById('chat-error').hidden)), 'o X cancela o envio, sem erro');
    await slow.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    check((await lines(bia)).filter((t) => t === '').length === 0, 'nada chegou do cancelado');
    // O limite do painel vale na hora; com 0, só imagens.
    await room.admin('settings', { settings: { fileLimitMb: 0 } });
    await until(() => ana.evaluate(() => document.getElementById('chat-image-btn').getAttribute('aria-label') === 'Mandar imagem'));
    await ana.setInputFiles('#chat-image-file', [pdf]); // outro arquivo: repetido, o campo não avisa
    check(await until(() => ana.evaluate(() => /Use PNG/.test(document.getElementById('chat-error').textContent))), 'com o limite em 0, só imagens');
    await room.admin('settings', { settings: { fileLimitMb: 100 } });

    // ---------- apagar ----------
    await say(bia, 'mensagem da Bia'); await has(ana, 'mensagem da Bia');
    await say(ana, 'primeira da Ana'); await say(ana, 'segunda da Ana'); await has(bia, 'segunda da Ana');
    const act = async (page, value) => { await page.locator('.chat-msg', { has: page.locator('.chat-text', { hasText: value }) }).last().hover(); await page.locator('.chat-actions').waitFor(); };
    await act(ana, 'mensagem da Bia');
    check(!(await ana.locator('.chat-actions .is-danger').isVisible()), 'na mensagem dos outros, sem Apagar');
    await act(bia, 'primeira da Ana'); await bia.locator('.chat-actions .icon-btn').nth(1).click(); await say(bia, 'respondendo');
    await has(ana, 'respondendo');
    await act(ana, 'primeira da Ana'); await ana.locator('.chat-actions .is-danger').click();
    await ana.locator('.img-menu-item', { hasText: 'Apagar mensagem' }).click();
    check(await until(async () => !(await lines(bia)).includes('primeira da Ana')), 'a Ana apaga a dela: some para a Bia');
    check(await bia.evaluate(() => document.querySelector('.chat-reply.is-deleted')?.textContent.includes('Mensagem apagada')), 'a resposta a ela mostra "Mensagem apagada"');
    check(await until(() => bia.evaluate(() => [...document.querySelectorAll('.chat-msg')].find((n) => n.textContent.includes('segunda da Ana'))?.querySelector('.chat-name')?.textContent === 'Ana')), 'a de baixo do grupo ganha o nome');
    await act(chefe, 'segunda da Ana'); await chefe.locator('.chat-actions .is-danger').click();
    await chefe.locator('.img-menu-item', { hasText: 'Apagar mensagem de Ana' }).click();
    check(await until(async () => !(await lines(ana)).includes('segunda da Ana')), 'com administração, apaga a dos outros');

    // ---------- buscar ----------
    await room.stop();
    const file = path.join(room.dataDir, 'chat.json'), saved = JSON.parse(fs.readFileSync(file, 'utf8')), first = Date.now() - 5e6;
    saved.rooms[text] = Array.from({ length: 240 }, (_, i) => ({ id: first + i * 1000, name: 'Ana', author: 'n:ana', at: first + i * 1000, text: i === 30 ? 'O endereço da montanha é este' : `linha ${i}` }));
    fs.writeFileSync(file, JSON.stringify(saved));
    await room.start();
    await Promise.all([ana, bia, chefe].map((p) => until(() => p.evaluate(() => document.getElementById('topbar-conn')?.hidden !== false && !document.getElementById('app').hidden), 15000)));
    await sleep(800);
    await bia.locator('.text-channel', { hasText: 'novidades' }).click();
    await has(bia, 'linha 239');
    await bia.click('#btn-chat-search');
    await bia.keyboard.type('ENDERECO montanha');
    const found = bia.locator('.chat-search-item');
    await found.first().waitFor();
    check(await found.count() === 1 && (await found.locator('mark').allTextContents()).join() === 'endereço,montanha', `acha sem acento e marca as palavras (${await found.locator('mark').allTextContents()})`);
    await shot(bia, 'busca');
    await found.click();
    check(await until(() => bia.evaluate(() => { const n = [...document.querySelectorAll('.chat-msg')].find((x) => x.textContent.includes('montanha')); if (!n) return false; const r = n.getBoundingClientRect(), l = document.getElementById('chat-list').getBoundingClientRect(); return r.top >= l.top && r.bottom <= l.bottom && n.classList.contains('flash'); })), 'abre o chat naquela mensagem, do histórico');
    check(await bia.locator('#chat-to-end').isVisible(), 'com o botão para voltar às mais novas');
    await ana.locator('.text-channel', { hasText: 'novidades' }).click(); await has(ana, 'linha 239'); await say(ana, 'chegou agora');
    await sleep(400);
    check(!(await lines(bia)).includes('chegou agora'), 'a mensagem nova não entra no meio do histórico');
    await bia.click('#chat-to-end');
    check(await has(bia, 'chegou agora') && !(await bia.locator('#chat-to-end').isVisible()), 'o botão volta para o fim');
    await bia.click('#btn-chat-search'); await bia.keyboard.type('nada disso existe');
    check(await until(() => bia.evaluate(() => document.querySelector('.chat-search-status').textContent === 'Nenhuma mensagem encontrada.')), 'sem resultado, diz');
    await bia.keyboard.press('Escape');
    check(await bia.evaluate(() => document.getElementById('chat-search').hidden && document.getElementById('chat-list').getClientRects().length > 0), 'Esc volta para as mensagens');
    for (const p of [ana, bia]) await p.click('#btn-chat-close');

    // ---------- conversas diretas ----------
    await ana.click('.direct-new'); await ana.keyboard.type('bi');
    await ana.locator('.direct-person', { hasText: 'Bia' }).click();
    await until(() => ana.evaluate(() => document.querySelector('.chat-title').textContent === 'Bia'));
    await say(ana, 'só entre nós');
    const badge = () => bia.evaluate(() => document.querySelector('.direct-talk .room-unread:not([hidden])')?.textContent || '');
    check(await until(async () => await badge() === '1'), `a conversa aparece para a Bia, com uma não lida (${await badge()})`);
    check(await chefe.evaluate(() => !document.querySelector('.direct-talk')), 'mais ninguém vê');
    await bia.locator('.direct-talk', { hasText: 'Ana' }).click();
    check(await has(bia, 'só entre nós') && await until(async () => await badge() === ''), 'abrindo, lê e a não lida some');
    await bia.locator('#chat-input').pressSequentially('hum', { delay: 20 });
    check(await until(() => ana.evaluate(() => document.querySelector('#chat-typing.is-on')?.textContent === 'Bia está digitando')), 'digitando na conversa');
    await say(bia, 'combinado'); await has(ana, 'combinado');
    await shot(ana, 'direta');
    // Quem está fora recebe quando volta.
    await ana.click('.direct-new'); await ana.locator('.direct-person', { hasText: 'Caio' }).click();
    await until(() => ana.evaluate(() => document.querySelector('.chat-title').textContent === 'Caio')); await say(ana, 'Caio, vê isso'); await has(ana, 'Caio, vê isso');
    const caio = await open('Caio');
    check(await until(() => caio.evaluate(() => document.querySelector('.direct-talk .room-unread:not([hidden])')?.textContent === '1')), 'o Caio entra e vê a mensagem que esperava');
    await caio.context().close();

    // ---------- moderação ----------
    await bia.click('#btn-chat-close');
    await bia.evaluate(() => document.getElementById('btn-voice').click());
    await until(() => chefe.evaluate(() => [...document.querySelectorAll('.user')].find((n) => n.textContent.includes('Bia'))?.querySelector('.user-voice')));
    const person = async (name, item) => { const li = chefe.locator('.user', { hasText: name }); await li.hover(); await li.locator('.person-menu-btn').click(); if (item) await chefe.locator('.img-menu-item', { hasText: item }).click(); };
    // O ⋯ aparece com o mouse na linha, sem empurrar nem cobrir o que já estava nela.
    const voiceAt = () => chefe.evaluate(() => { const v = [...document.querySelectorAll('.user')].find((n) => n.textContent.includes('Bia')).querySelector('.user-voice'), r = v.getBoundingClientRect(); return { x: Math.round(r.x), top: v.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }; });
    await chefe.mouse.move(700, 400); await sleep(200);
    const still = await voiceAt(); await chefe.locator('.user', { hasText: 'Bia' }).hover(); await sleep(250);
    const over = await voiceAt(), dots = await chefe.locator('.user', { hasText: 'Bia' }).locator('.person-menu-btn').boundingBox();
    check(over.x === still.x && over.top && dots.width === 26 && dots.x + dots.width <= over.x + 1, `o ⋯ da linha não empurra nem cobre a voz (${JSON.stringify([still, over, dots])})`);
    await shot(chefe, 'linha');
    await person('Bia', 'Silenciar o microfone');
    check(await until(() => ana.evaluate(() => Boolean([...document.querySelectorAll('.user')].find((n) => n.textContent.includes('Bia'))?.querySelector('.user-voice.is-silenced')))), 'silenciada: a sala vê na lista');
    check(await until(() => bia.evaluate(() => document.body.innerText.includes('A administração silenciou o seu microfone.'))), 'a Bia fica sabendo');
    await bia.keyboard.press('v'); await sleep(300);
    check(await ana.evaluate(() => Boolean([...document.querySelectorAll('.user')].find((n) => n.textContent.includes('Bia'))?.querySelector('.user-voice.is-off'))), 'e não consegue ligar o microfone');
    await person('Bia', 'Liberar o microfone');
    check(await until(() => ana.evaluate(() => { const v = [...document.querySelectorAll('.user')].find((n) => n.textContent.includes('Bia'))?.querySelector('.user-voice'); return v && !v.classList.contains('is-off'); })), 'liberada, o microfone volta como estava');
    await bia.click('#btn-share'); await until(() => chefe.evaluate(() => document.querySelector('.tile:not(.tile-self)')));
    await person('Bia', 'Parar a transmissão');
    check(await until(() => chefe.evaluate(() => !document.querySelector('.tile:not(.tile-self)'))) && await until(() => bia.evaluate(() => document.getElementById('btn-share').dataset.state === 'off' && document.body.innerText.includes('Chefe parou a sua transmissão.'))), 'parar a transmissão: some para todos, e quem transmitia recebe o aviso');
    check(await ana.evaluate(() => { const li = [...document.querySelectorAll('.user')].find((n) => n.textContent.includes('Bia')); li.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 90, clientY: 200 })); return [...document.querySelectorAll('.img-menu-label')].map((n) => n.textContent).join(); }) === 'Conversar', 'sem administração, o menu só tem Conversar');
    await ana.keyboard.press('Escape');
    await person('Bia', null); await chefe.locator('.img-menu-item', { hasText: 'Expulsar' }).click(); await sleep(250); await shot(chefe, 'expulsar');
    await chefe.locator('.img-menu-item', { hasText: 'Por 1 hora' }).click();
    check(await until(() => bia.evaluate(() => /^Chefe expulsou você da sala até .*\d\d:\d\d\.$/.test(document.getElementById('login-error').textContent))), `expulsa, com a hora de voltar (${await bia.locator('#login-error').textContent()})`);
    await login(bia, 'Bia').catch(() => {});
    check(await until(() => bia.evaluate(() => /expulsou você da sala até/.test(document.getElementById('login-error').textContent) && document.getElementById('app').hidden)), 'tentando entrar de novo, a sala diz até quando');
    check(!errors.length, `sem erros nas páginas (${errors.join(' ; ')})`);
  } catch (error) {
    check(false, `erro: ${error.stack}`);
  } finally {
    await browser?.close();
    await room.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

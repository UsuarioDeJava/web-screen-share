// Contas: o perfil no servidor, uma conexão por conta e o mudo guardado (5.0.3). Sobe o
// servidor com contas (pasta de dados nova) e o Admin cria a conta da Ana pelo painel.
// - A Ana entra por uma conexão direta (como um app antigo) e troca a cor, a foto e a setinha:
//   o servidor guarda no perfil dela.
// - Ela abre a sala num navegador "novo" (outro endereço, nada guardado): a cor, a foto e a
//   setinha vêm do servidor, e a conexão antiga sai (sem "Ana (2)").
// - F5: volta como "Ana", sem duplicar.
// - Outro navegador com a mesma conta: o primeiro sai com o aviso e "Entrar aqui" volta sem
//   digitar a senha (e o outro sai).
// - Voz: mudo fica guardado e vale na próxima vez.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('./playwright.cjs');
const { io } = require(path.resolve(__dirname, '..', '..', '..', 'bots', 'node_modules', 'socket.io-client'));
const BASE = 'http://localhost:3002';
const OUT = process.env.WSS_E2E_OUT || '/tmp/wss-e2e';
const DATA = path.join(OUT, 'acc-data');
const ADMIN = 'senha-do-admin-de-teste';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const restart = (env = {}) => execFileSync('sh', [path.join(__dirname, 'obs-env.sh')], { stdio: 'ignore', env: { ...process.env, ...env } });

(async () => {
  fs.rmSync(DATA, { recursive: true, force: true });
  restart({ WSS_ACCOUNTS: 'on', WSS_DATA_DIR: DATA, ADMIN_PASSWORD: ADMIN });
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const errors = [];
  let raw = null;
  try {
    // O Admin cria a conta da Ana.
    const login = await fetch(`${BASE}/admin/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1' }, body: JSON.stringify({ nick: 'Admin', password: ADMIN }) });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    const made = await (await fetch(`${BASE}/admin/api/account-create`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1', cookie }, body: JSON.stringify({ nick: 'Ana', password: 'provisoria1' }) })).json();
    check(made.ok, `o Admin entra com o ADMIN_PASSWORD e cria a conta da Ana (${JSON.stringify(made).slice(0, 80)})`);

    // Imagens de teste (a página desenha).
    const scratch = await (await browser.newContext()).newPage();
    const png = async (w, h, color) => Buffer.from(await scratch.evaluate(([w, h, color]) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, w, h);
      return c.toDataURL('image/png').split(',')[1];
    }, [w, h, color]), 'base64');
    const photo = await png(96, 96, '#3a7');
    const arrow = await png(32, 32, '#e53');

    // A Ana pela conexão direta: senha nova, entra, troca cor, foto e setinha.
    raw = io(BASE, { transports: ['websocket'] });
    const ask = (event, msg) => new Promise((resolve) => raw.timeout(8000).emit(event, msg, (err, v) => resolve(err ? { error: 'sem resposta' } : v)));
    await new Promise((r) => raw.on('connect', r));
    let res = await ask('auth:login', { nick: 'Ana', password: 'provisoria1' });
    res = await ask('auth:password', { next: 'senha-da-ana' });
    const joined = await ask('join', { name: 'Ana', clientId: 'conexao-direta-1', look: {}, color: null });
    check(joined.me && joined.me.name === 'Ana' && joined.profile === 0, `primeira entrada: sem perfil salvo ainda (${joined.error || joined.profile})`);
    raw.emit('profile', { hue: 20, color: '#ff8800' });
    const av = await ask('avatar', photo);
    const fx = await ask('fx:image', { kind: 'cursor', data: arrow });
    await sleep(300);
    const accountId = made.account.id;
    const saved = JSON.parse(fs.readFileSync(path.join(DATA, 'profiles', `${accountId}.json`), 'utf8'));
    check(av.ok && fx.ok && saved.color === '#ff8800' && saved.images.avatar === 'image/png' && saved.images.cursor === 'image/png'
      && fs.readFileSync(path.join(DATA, 'profiles', `${accountId}.avatar`)).equals(photo), `o servidor guarda cor, foto e setinha no perfil da conta (${JSON.stringify(saved)})`);
    let replaced = false;
    let rawGone = false;
    raw.on('session:replaced', () => { replaced = true; });
    raw.on('disconnect', () => { rawGone = true; });

    // Navegador novo (nada guardado): entra com a conta.
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'] });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    const enter = async (p) => {
      await p.goto(`${BASE}/`);
      await p.waitForSelector('#password:not([hidden])');
      await p.fill('#nick', 'Ana'); await p.fill('#password', 'senha-da-ana'); await p.click('#login-btn');
      await p.waitForSelector('#app:not([hidden])', { timeout: 10000 });
      await p.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    };
    await enter(page);
    await page.waitForFunction(() => /\/avatar\//.test(document.getElementById('me-avatar').style.backgroundImage), null, { timeout: 8000 }).catch(() => {});
    const local = await page.evaluate(() => ({ name: document.getElementById('me-name').textContent, color: localStorage.getItem('wss-color'),
      avatar: document.getElementById('me-avatar').style.backgroundImage }));
    check(local.name === 'Ana' && local.color === '#ff8800' && /\/avatar\/[0-9a-f]{32}/.test(local.avatar), `navegador novo: a cor e a foto vêm do servidor (${JSON.stringify(local)})`);
    const stored = await page.waitForFunction(() => new Promise((resolve) => {
      const req = indexedDB.open('wss-profile', 1);
      req.onsuccess = () => { const g = req.result.transaction('files').objectStore('files').get('fx-cursor'); g.onsuccess = () => resolve(g.result instanceof Blob && g.result.size > 0); g.onerror = () => resolve(false); };
      req.onerror = () => resolve(false);
    }), null, { timeout: 6000 }).then(() => true, () => false);
    check(stored, 'a setinha do servidor fica guardada no aparelho (o editor abre com ela)');
    await sleep(500);
    check(replaced && rawGone, `a conexão antiga da Ana recebe o aviso e sai (aviso: ${replaced}, saiu: ${rawGone})`);

    // F5: volta como "Ana" (sem "Ana (2)").
    await page.reload();
    await page.waitForSelector('#app:not([hidden])', { timeout: 10000 });
    await sleep(800);
    check(await page.textContent('#me-name') === 'Ana', `F5: volta como "Ana" (${await page.textContent('#me-name')})`);

    // Voz: entra, fica mudo; da próxima vez entra mudo.
    await page.click('#btn-voice');
    await page.waitForFunction(() => !document.getElementById('voice-controls').hidden, null, { timeout: 8000 }).catch(() => {});
    await page.click('#btn-mic');
    await sleep(300);
    const voiceSaved = await page.evaluate(() => ({ voice: localStorage.getItem('wss-voice'), inCall: localStorage.getItem('wss-voice-in') }));
    check(JSON.parse(voiceSaved.voice || '{}').muted === true && voiceSaved.inCall === '1', `mudo e a chamada ficam guardados (${JSON.stringify(voiceSaved)})`);

    // Outro navegador com a mesma conta: o primeiro sai com o aviso.
    const other = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    other.on('pageerror', (e) => errors.push(e.message));
    await enter(other);
    await page.waitForSelector('#login:not([hidden])', { timeout: 8000 }).catch(() => {});
    const out = await page.evaluate(() => ({ error: document.getElementById('login-error').textContent, btn: document.getElementById('login-btn').textContent,
      pass: !document.getElementById('password').hidden, voice: localStorage.getItem('wss-voice-in') }));
    check(out.error === 'A sua conta entrou na sala em outro lugar.' && out.btn === 'Entrar aqui' && !out.pass, `o primeiro sai com o aviso e "Entrar aqui", sem pedir a senha (${JSON.stringify(out)})`);
    check(out.voice === null, 'saiu da voz: não volta sozinho para a chamada');
    await sleep(2500);
    check(await page.isVisible('#login'), 'e não reconecta sozinho (não derruba o outro)');
    await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])', { timeout: 10000 }).catch(() => {});
    await other.waitForSelector('#login:not([hidden])', { timeout: 8000 }).catch(() => {});
    check(await page.isVisible('#app') && await page.textContent('#me-name') === 'Ana' && await other.isVisible('#login'), '"Entrar aqui": volta como "Ana", e o outro sai');
    // Entrar na voz de novo: entra mudo.
    await page.click('#btn-voice');
    await page.waitForFunction(() => !document.getElementById('voice-controls').hidden, null, { timeout: 8000 }).catch(() => {});
    await sleep(300);
    const micOff = await page.evaluate(() => document.getElementById('btn-mic').classList.contains('is-off'));
    check(micOff, 'entrando na voz de novo: entra mudo, como estava');
    check(!errors.length, `sem erros na página (${errors.join(' | ')})`);
  } catch (e) {
    console.error(e);
    failures += 1;
  } finally {
    raw?.close();
    await browser.close();
    restart();
  }
  console.log(failures ? `\n${failures} falha(s)` : '\nTudo certo');
  process.exit(failures ? 1 : 0);
})();

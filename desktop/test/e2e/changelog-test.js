// Novidades de ponta a ponta: o app "acabou de atualizar" da 3.5.0 (WSS_CHANGELOG_FROM); ao
// entrar na sala, a tela abre com as versões que a pessoa pulou; "Ver todas as versões";
// a ideia abre o GitHub preenchido (o navegador é de mentira aqui); fechou, não abre mais;
// e "Ver novidades" nas Configurações mostra o histórico inteiro.
const { _electron: electron } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = process.env.SHOTS || '/tmp';
const NOW = require('../../package.json').version;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(userData, from) {
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: 'http://localhost:3002', ...(from ? { WSS_CHANGELOG_FROM: from } : {}) } });
  const win = await app.firstWindow();
  await win.waitForSelector('#login-form, #app:not([hidden])', { timeout: 20000 });
  return { app, win };
}
async function join(win, nick) {
  await win.waitForFunction(() => document.getElementById('app') && (!document.getElementById('app').hidden || document.getElementById('nick')?.offsetParent), null, { timeout: 20000 });
  // Abriu de novo com o nick guardado: ele entra sozinho (o botão fica desligado e some).
  if (await win.evaluate(() => document.getElementById('app').hidden && !document.getElementById('login-btn').disabled)) {
    await win.fill('#nick', nick);
    await win.click('#login-btn', { timeout: 3000 }).catch(() => {});
  }
  await win.waitForSelector('#app:not([hidden])');
}
const news = async (app) => { for (let i = 0; i < 40; i++) { const w = app.windows().find((x) => /changelog\.html/.test(x.url())); if (w) return w; await sleep(250); } return null; };

(async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-news-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {}, lastVersion: '3.5.0' }));
  let { app, win } = await launch(userData, null);
  await sleep(2500);
  check(!(await app.windows().some((x) => /changelog/.test(x.url()))), 'antes de entrar na sala, nada');
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  // O WebContentsView não é uma "janela" do Playwright: lê pelo processo principal.
  const read = (expr) => app.evaluate(async ({ webContents }, expr) => {
    const wc = webContents.getAllWebContents().find((w) => /changelog\.html/.test(w.getURL()));
    return wc ? wc.executeJavaScript(expr) : null;
  }, expr);
  let shown = null;
  // O título começa como "Novidades" e vira o da versão quando os dados chegam.
  for (let i = 0; i < 30 && !/^Novidades da versão/.test(shown || ''); i++) { shown = await read('document.getElementById("title")?.textContent'); await sleep(300); }
  check(shown === `Novidades da versão ${NOW}`, `entrou na sala: a tela abriu (${shown})`);
  await sleep(900);
  const info = await read(`({ sub: document.getElementById('subtitle').textContent, stats: document.getElementById('stats').textContent,
    versions: [...document.querySelectorAll('.release')].map((s) => s.dataset.version), items: document.querySelectorAll('.item').length,
    rail: document.querySelectorAll('.rail button').length, more: document.querySelector('.more button')?.textContent })`);
  check(info.versions[0] === NOW && info.versions.at(-1) === '3.5.1' && !info.versions.includes('3.5.0'), `as versões que pulou, da ${NOW} até a 3.5.1 (${info.versions})`);
  check(/3\.5\.0/.test(info.sub), `diz de onde veio (${info.sub})`);
  check(info.items > 20 && info.rail === info.versions.length, `itens e linha do tempo (${info.items} itens, ${info.stats})`);
  check(/Ver todas as versões/.test(info.more || ''), `botão do histórico inteiro (${info.more})`);
  // Print (a página é transparente: o fundo é a sala).
  const shot = await win.screenshot();
  fs.writeFileSync(path.join(SHOTS, 'news-room.png'), shot);
  // O print da própria tela, pelo processo principal.
  const png = await app.evaluate(async ({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => /changelog\.html/.test(w.getURL()));
    return (await wc.capturePage()).toPNG().toString('base64');
  });
  fs.writeFileSync(path.join(SHOTS, 'news.png'), Buffer.from(png, 'base64'));
  await read(`document.querySelector('.rail button:nth-child(5)').click()`); await sleep(700);
  const png2 = await app.evaluate(async ({ webContents }) => (await webContents.getAllWebContents().find((w) => /changelog\.html/.test(w.getURL())).capturePage()).toPNG().toString('base64'));
  fs.writeFileSync(path.join(SHOTS, 'news-scrolled.png'), Buffer.from(png2, 'base64'));
  await read(`document.querySelector('.more button').click()`); await sleep(900);
  const all = await read(`[...document.querySelectorAll('.release')].map((s) => s.dataset.version)`);
  check(all.length > 50 && all[0] === NOW && all.at(-1) === '1.0.0', `"Ver todas": da ${NOW} até a 1.0.0, em ordem (${all.length})`);
  // Ideia: o navegador de mentira guarda o endereço.
  await app.evaluate(({ shell }) => { global.__opened = []; shell.openExternal = async (url) => { global.__opened.push(url); }; });
  await read(`document.getElementById('idea-open').click()`); await sleep(400);
  const png3 = await app.evaluate(async ({ webContents }) => (await webContents.getAllWebContents().find((w) => /changelog\.html/.test(w.getURL())).capturePage()).toPNG().toString('base64'));
  fs.writeFileSync(path.join(SHOTS, 'news-idea.png'), Buffer.from(png3, 'base64'));
  await read(`(() => { const t = document.getElementById('idea-text'); t.value = 'Gravar um trecho da transmissão\\ncom o atalho'; t.dispatchEvent(new Event('input')); document.getElementById('idea-credit').value = '@ana_dc'; document.getElementById('idea-send').click(); })()`);
  await sleep(600);
  const opened = await app.evaluate(() => global.__opened);
  const url = opened && opened[0] ? new URL(opened[0]) : null;
  check(url && url.origin + url.pathname === 'https://github.com/UsuarioDeJava/web-screen-share/issues/new' && url.searchParams.get('template') === 'ideia.yml', `abre a issue no GitHub (${opened})`);
  check(url && url.searchParams.get('ideia').startsWith('Gravar um trecho') && url.searchParams.get('credito') === '@ana_dc' && url.searchParams.get('versao') === NOW, 'com a ideia, o crédito e a versão');
  check(/GitHub/.test(await read(`document.getElementById('idea-status').textContent`) || ''), 'avisa que abriu o GitHub');
  // Fecha: não abre mais.
  await read(`document.getElementById('idea-back').click()`); await sleep(200);
  await read(`document.getElementById('done').click()`); await sleep(800);
  check(!(await read('1')), 'fechou');
  const saved = JSON.parse(fs.readFileSync(path.join(userData, 'config.json'), 'utf8'));
  check(saved.changelogSeen === NOW, `marcou como visto (${saved.changelogSeen})`);
  await app.close();
  ({ app, win } = await launch(userData, null));
  await join(win, 'Ana');
  await sleep(4000);
  check(!(await app.evaluate(({ webContents }) => webContents.getAllWebContents().some((w) => /changelog\.html/.test(w.getURL())))), 'abriu de novo: não mostra outra vez');
  // Configurações > Ver novidades: tudo.
  await win.keyboard.press('Control+Comma'); await sleep(1500);
  await app.evaluate(async ({ webContents }) => { const wc = webContents.getAllWebContents().find((w) => /settings\.html/.test(w.getURL())); return wc.executeJavaScript("document.getElementById('open-changelog').click()"); });
  await sleep(1500);
  const allMode = await app.evaluate(async ({ webContents }) => {
    const wc = webContents.getAllWebContents().find((w) => /changelog\.html/.test(w.getURL()));
    const settings = webContents.getAllWebContents().some((w) => /settings\.html/.test(w.getURL()));
    return wc ? { title: await wc.executeJavaScript("document.getElementById('title').textContent"), n: await wc.executeJavaScript("document.querySelectorAll('.release').length"), settings } : null;
  });
  check(allMode && allMode.title === 'Tudo o que mudou no app' && allMode.n > 50 && !allMode.settings, `"Ver novidades": o histórico inteiro, e as Configurações fecham (${JSON.stringify(allMode)})`);
  // Instalação nova: nada.
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-news-'));
  fs.writeFileSync(path.join(fresh, 'config.json'), JSON.stringify({ server: 'http://localhost:3002', desktop: {} }));
  await app.close();
  ({ app, win } = await launch(fresh, null));
  await join(win, 'Bia');
  await sleep(4000);
  check(!(await app.evaluate(({ webContents }) => webContents.getAllWebContents().some((w) => /changelog\.html/.test(w.getURL())))), 'instalação nova: não mostra');
  await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

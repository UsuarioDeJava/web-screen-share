// O que o bot está tocando vai para o controle de mídia do Windows (a sessão de mídia do
// Chromium): título, artista, álbum, capa e o tempo, só no app e só com a pessoa na voz junto
// com o bot, ouvindo. Sem botões de pular nem de buscar. Fora da voz, com a voz silenciada,
// com o bot fora da voz, ou no navegador, não aparece. Pausado no bot, pausado no Windows.
// Precisa do servidor com a administração: ADMIN_PASSWORD=teste sh obs-env.sh.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const { WssBot } = require(path.resolve(ROOT, '..', 'bots', 'wss-bot.js'));
const BASE = 'http://localhost:3002';
const ADMIN = process.env.ADMIN_PASSWORD || 'teste';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function createBot(name) {
  const login = await fetch(`${BASE}/admin/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1' }, body: JSON.stringify({ password: ADMIN }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  const res = await fetch(`${BASE}/admin/api/bot-create`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WSS-Admin': '1', Cookie: cookie }, body: JSON.stringify({ name }) });
  const json = await res.json();
  if (!json.token) throw Error(`bot: ${JSON.stringify(json)}`);
  return json.token;
}
const session = (page) => page.evaluate(() => {
  const s = navigator.mediaSession;
  const m = s.metadata;
  return { title: m?.title || null, artist: m?.artist || null, album: m?.album || null, art: m?.artwork?.[0]?.src || null, state: s.playbackState };
});
const waitSession = (page, fn, arg, timeout = 8000) => page.waitForFunction(fn, arg, { timeout, polling: 200 }).then(() => true, () => false);

(async () => {
  const errors = [];
  // O bot: na sala, na voz (silêncio em Opus) e tocando uma música.
  const bot = new WssBot({ server: BASE, token: await createBot(`DJ${Date.now() % 1000}`) });
  bot.on('error', (e) => errors.push(`bot: ${e.message}`));
  await bot.connect();
  await bot.joinVoice();
  const song = { title: 'Música de teste', artist: 'Banda', album: 'Disco', duration: 200, position: 42, cover: 'https://exemplo.com/capa.jpg' };
  check(!(await bot.nowPlaying(song)).error, 'o bot mostra o que está tocando');

  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-media-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  const win = await app.firstWindow();
  win.on('pageerror', (e) => errors.push(e.message));
  await win.waitForSelector('#login-form', { timeout: 20000 });
  await win.fill('#nick', 'Ana'); await win.click('#login-btn');
  await win.waitForSelector('#app:not([hidden])');
  // Com a administração ligada, a sala pergunta do envio de dados: agora não.
  const noThanks = async (page) => { await page.locator('#consent-no').click({ timeout: 4000 }).catch(() => {}); };
  await noThanks(win);
  // O bot na voz chega na sala.
  await win.waitForFunction(() => document.querySelector('#now-playing') && !document.querySelector('#now-playing').hidden, null, { timeout: 15000 });
  await sleep(1500);
  check((await session(win)).title === null, 'fora da voz: nada no Windows');

  // O tempo que vai para o Windows (não dá para ler de volta pela página).
  await win.evaluate(() => {
    const ms = navigator.mediaSession, orig = ms.setPositionState.bind(ms);
    ms.setPositionState = (state) => { window.__pos = state ? { ...state } : null; return orig(state); };
  });
  await win.click('#btn-voice');
  await win.waitForFunction(() => document.getElementById('voice-bar')?.classList.contains('is-joined'), null, { timeout: 15000 });
  const on = await waitSession(win, () => navigator.mediaSession.metadata?.title === 'Música de teste' && navigator.mediaSession.playbackState === 'playing');
  const shown = await session(win);
  check(on && shown.artist === 'Banda' && shown.album === 'Disco', `na voz com o bot: a música no Windows (${JSON.stringify(shown)})`);
  check(shown.art === 'https://exemplo.com/capa.jpg', 'com a capa');
  const pos = await win.evaluate(() => window.__pos);
  check(pos && pos.duration === 200 && pos.playbackRate === 1 && pos.position >= 42 && pos.position < 60, `com o tempo da música (${JSON.stringify(pos)})`);
  // Sem botões de pular nem de buscar: o Chromium não aceita trocar esses por nada.
  const actions = await win.evaluate(() => ['nexttrack', 'previoustrack', 'seekto', 'seekforward', 'seekbackward'].map((a) => { try { navigator.mediaSession.setActionHandler(a, null); return 'ok'; } catch { return 'x'; } }));
  check(actions.every((a) => a === 'ok'), 'sem botões de pular e de buscar');

  // Pausado no bot: pausado no Windows; voltou: tocando.
  await bot.nowPlaying({ ...song, position: 50, paused: true });
  check(await waitSession(win, () => navigator.mediaSession.playbackState === 'paused'), 'o bot pausou: pausado no Windows');
  await bot.nowPlaying({ ...song, position: 50 });
  check(await waitSession(win, () => navigator.mediaSession.playbackState === 'playing'), 'voltou a tocar');
  // Música nova.
  await bot.nowPlaying({ title: 'Outra música', artist: 'Outra banda', duration: 180, position: 0 });
  check(await waitSession(win, () => navigator.mediaSession.metadata?.title === 'Outra música' && navigator.mediaSession.metadata?.artist === 'Outra banda'), 'a música troca no Windows');

  // Voz silenciada: não tem som, some de lá; ouvindo de novo, volta.
  await win.click('#btn-deafen');
  check(await waitSession(win, () => navigator.mediaSession.metadata === null), 'com a voz silenciada: some do Windows');
  await win.click('#btn-deafen');
  check(await waitSession(win, () => navigator.mediaSession.metadata?.title === 'Outra música'), 'ouvindo de novo: volta');
  // O bot sai da voz: some.
  await bot.leaveVoice();
  check(await waitSession(win, () => navigator.mediaSession.metadata === null, null, 12000), 'o bot saiu da voz: some do Windows');
  await bot.joinVoice();
  check(await waitSession(win, () => navigator.mediaSession.metadata?.title === 'Outra música', null, 15000), 'o bot voltou para a voz: aparece de novo');
  // Você sai da voz: some.
  await win.click('#btn-voice-leave');
  check(await waitSession(win, () => navigator.mediaSession.metadata === null && navigator.mediaSession.playbackState === 'none'), 'saiu da voz: some do Windows');

  // No navegador, não: é coisa do app.
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ permissions: ['microphone'] });
  const bia = await ctx.newPage();
  await bia.goto(BASE + '/');
  await bia.fill('#nick', 'Bia'); await bia.click('#login-btn');
  await bia.waitForSelector('#app:not([hidden])');
  await noThanks(bia);
  await bia.click('#btn-voice');
  await bia.waitForFunction(() => document.getElementById('voice-bar')?.classList.contains('is-joined'), null, { timeout: 15000 });
  await sleep(2000);
  check((await session(bia)).title === null, 'no navegador, nada');
  await browser.close();

  await bot.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  await app.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

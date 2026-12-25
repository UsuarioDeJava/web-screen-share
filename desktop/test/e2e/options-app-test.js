// As opções da sala nas Configurações do app (com-wm.sh, servidor próprio): cada uma na sua aba e
// todos os valores mudam sem erro, passando pela conferência do app; o aviso dos clipes no canto
// escolhido e desligado; o corretor ortográfico liga e o menu da palavra errada troca o texto; o
// limite de espaço manda os clipes mais antigos para a Lixeira e avisa; o nome dos arquivos.
const fs = require('fs'); const os = require('os'); const path = require('path');
const { _electron: electron } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { appSettings } = require('./settings-helper.js');
const { FIELDS, changeAll } = require('./options-helper.js');
const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(80); } };

(async () => {
  const room = await createRoomServer();
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-opcoes-')), clips = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-clipes-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: room.base, desktop: {}, lastVersion: version, changelogSeen: version, captureDirs: { clip: clips, print: clips } }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ROOT], env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: room.base } });
  const errors = [];
  try {
    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(e.message));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', 'Ana'); await win.click('#login-btn'); await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 2500 }).catch(() => {});
    const prefs = () => win.evaluate(() => JSON.parse(localStorage.getItem('wss-prefs') || '{}'));
    const set = (change) => win.evaluate((c) => window.wssRoomSettings.action({ type: 'prefs-set', prefs: c }), change);
    const panel = await appSettings(app, win, 'appearance');
    panel.on('pageerror', (e) => errors.push(`configurações: ${e.message}`));
    if (SHOTS) for (const tab of ['appearance', 'voice', 'notifications', 'watch', 'clips']) { await panel.click(`#tab-${tab}`); await sleep(250); await panel.screenshot({ path: `${SHOTS}/app-${tab}.png` }); }
    if (SHOTS) { await panel.click('#tab-appearance'); await panel.locator('#emoji-card').scrollIntoViewIfNeeded(); await panel.locator('#emoji-stream button').first().click(); await sleep(200); await panel.locator('#emoji-card').screenshot({ path: `${SHOTS}/app-emojis.png` }); await panel.locator('#emoji-stream button').first().click(); }
    const result = await changeAll(panel, prefs);
    check(!result.wrongTab.length, `cada opção na aba certa (${FIELDS.length}) ${result.wrongTab.join(', ')}`);
    check(!result.failed.length, `${result.tried} valores mudados sem erro ${result.failed.join(' | ')}`);
    // O código Konami (konami-test.js, no app): passa pela conferência do app e liga o evento na sala.
    const code = async () => { await panel.click('#tab-appearance'); for (const key of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']) await panel.keyboard.press(key); await sleep(300); };
    await code(); const found = await panel.isVisible('#pref-festival');
    const events = [];
    for (const value of await panel.evaluate(() => [...document.getElementById('pref-festival').options].map((o) => o.value))) { await panel.selectOption('#pref-festival', value); events.push(await until(async () => (await prefs()).festival === value && !(await panel.textContent('#interface-prefs-status')), 2000)); }
    const fx = await until(() => win.evaluate(() => Boolean(document.querySelector('canvas.festive-fx'))), 2000);
    await code();
    check(found && events.length === 8 && events.every(Boolean) && fx && !(await panel.isVisible('#pref-festival')) && (await prefs()).festival === '', `o código mostra os eventos, todos ligam, e de novo esconde (${found}, ${events.filter(Boolean).length}, ${fx})`);
    // Trocar um emoji, um repetido (troca de lugar), um digitado e voltar ao padrão.
    await panel.click('#tab-appearance');
    const row = () => panel.evaluate(() => [...document.querySelectorAll('#emoji-stream > button')].map((b) => b.textContent).join(''));
    await panel.locator('#emoji-stream > button').first().click(); await panel.locator('#emoji-all button', { hasText: '🚀' }).click(); await until(async () => (await row()).startsWith('🚀'));
    const one = await row();
    await panel.locator('#emoji-stream > button').nth(1).click(); await panel.locator('#emoji-all button', { hasText: '🚀' }).click(); await until(async () => (await row()).startsWith('😂'));
    const two = await row();
    await panel.locator('#emoji-stream > button').nth(2).click(); await panel.fill('#emoji-other', '🦖'); await until(async () => (await row()).includes('🦖'));
    const three = await row();
    await panel.click('#emoji-reset'); await until(async () => (await row()).startsWith('🔥'));
    check(one.startsWith('🚀') && two.startsWith('😂🚀') && three.includes('🦖') && (await row()) === '🔥😂😮👏❤️💀' && !(await panel.isVisible('#emoji-reset')), `trocar os emojis e voltar (${one}, ${two}, ${three}, ${await row()})`);

    // ---------- aviso dos clipes por cima do jogo ----------
    await app.evaluate(({ BrowserWindow }) => { const w = new BrowserWindow({ width: 300, height: 200 }); w.loadURL('data:text/html,jogo'); w.focus(); });
    await until(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => /^data:/.test(w.webContents.getURL()) && w.isFocused())));
    const toast = () => app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows().find((x) => /clip-toast/.test(x.webContents.getURL())); const a = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; if (!w || !w.isVisible()) return null; const b = w.getBounds(); return `${b.y - a.y < a.height / 2 ? 'top' : 'bottom'}-${b.x - a.x < a.width / 2 ? 'left' : 'right'}`; });
    const seen = [];
    for (const at of ['top-right', 'top-left', 'bottom-right', 'bottom-left']) {
      await win.evaluate((v) => window.wssDesktop.clipStatus({ state: 'saved', text: 'Clipe salvo', at: v }), at);
      seen.push(await until(async () => { const t = await toast(); return t === at ? t : null; }, 3000) || await toast());
      await win.evaluate(() => window.wssDesktop.clipStatus({ state: 'done', text: '' })); await until(async () => !(await toast()));
    }
    await win.evaluate(() => window.wssDesktop.clipStatus({ state: 'saved', text: 'Clipe salvo', at: 'off' })); await sleep(500);
    check(seen.join() === 'top-right,top-left,bottom-right,bottom-left' && !(await toast()), `o aviso dos clipes vai para o canto escolhido, ou não aparece (${seen}, desligado: ${await toast()})`);

    // ---------- corretor ortográfico ----------
    await app.evaluate(({ BrowserWindow }, base) => { for (const w of BrowserWindow.getAllWindows()) if (/^data:/.test(w.webContents.getURL())) w.destroy(); BrowserWindow.getAllWindows().find((x) => new URL(x.webContents.getURL()).pathname === '/' && x.webContents.getURL().startsWith(base)).focus(); }, room.base);
    await win.evaluate(() => window.wssDesktop.closeSettings?.()); await panel.keyboard.press('Escape').catch(() => {}); await sleep(500);
    const spell = () => app.evaluate(({ session }) => session.defaultSession.isSpellCheckerEnabled());
    await set({ spelling: false }); const off = await until(async () => !(await spell()));
    await set({ spelling: true }); const on = await until(spell);
    check(off && on && await win.evaluate(() => document.getElementById('chat-input').spellcheck), 'o corretor liga e desliga');
    if (!(await win.isVisible('#chat-input'))) await win.evaluate(() => document.getElementById('btn-chat').click());
    await win.fill('#chat-input', 'uma palvra errada'); await win.focus('#chat-input');
    await app.evaluate(({ BrowserWindow }, base) => { const w = BrowserWindow.getAllWindows().find((x) => new URL(x.webContents.getURL()).pathname === '/' && x.webContents.getURL().startsWith(base)); w.webContents.emit('context-menu', {}, { isEditable: true, misspelledWord: 'palvra', dictionarySuggestions: ['palavra', 'palra'], x: 500, y: 400 }); }, room.base);
    await win.locator('.img-menu button', { hasText: 'palavra' }).click({ timeout: 5000 });
    check(await win.inputValue('#chat-input') === 'uma palavra errada', `a sugestão entra no lugar da palavra (${await win.inputValue('#chat-input')})`);
    await win.fill('#chat-input', '');

    // ---------- espaço para os clipes e nome dos arquivos ----------
    await app.evaluate(({ shell }) => { globalThis.__lixo = []; shell.trashItem = async (f) => { globalThis.__lixo.push(f); process.getBuiltinModule('node:fs').unlinkSync(f); }; });
    fs.writeFileSync(path.join(clips, 'meu video.mp4'), Buffer.alloc(3 * 1024 * 1024)); // da pessoa: não conta nem sai
    const save = (name, limitGb) => win.evaluate(({ n, l }) => window.wssDesktop.saveCaptures({ kind: 'clip', files: [{ name: n, data: new Uint8Array(2 * 1024 * 1024).buffer, info: { game: 'Jogo', people: ['Ana'], seconds: 5 } }], notify: false, ...(l ? { limitGb: l } : {}) }), { n: name, l: limitGb });
    for (const n of ['a.mp4', 'b.mp4', 'c.mp4']) { await save(n); await sleep(30); }
    // O limite da tela é em GB; aqui, os clipes "pesam" como se cada um tivesse 2 GB.
    for (const n of ['a.mp4', 'b.mp4', 'c.mp4', 'meu video.mp4']) fs.truncateSync(path.join(clips, n), 2 * 1024 ** 3); // arquivo esparso: não ocupa o disco
    await win.evaluate(() => window.wssDesktop.galleryList?.()).catch(() => {}); await sleep(700);
    const res = await save('d.mp4', 5);
    const left = fs.readdirSync(clips).filter((n) => /\.mp4$/.test(n)).sort();
    check(res.removed === 1 && left.join() === 'b.mp4,c.mp4,d.mp4,meu video.mp4', `passou do limite: sai só o clipe mais antigo do app (${res.removed}, ${left})`);
    const names = await win.evaluate(async () => { const at = new Date(2026, 11, 25, 17, 3, 48), out = []; for (const m of ['game-nick-date', 'date-game-nick', 'game-date']) { window.wssRoomSettings.action({ type: 'prefs-set', prefs: { fileName: m } }); out.push(window.wssClipNames.file('Fortnite', 'Ana', at)); } return out; });
    check(names.join() === 'Fortnite_Ana_25-12-26_17-03-48.mp4,2026-12-25_17-03-48_Fortnite_Ana.mp4,Fortnite_2026-12-25_17-03-48.mp4', `os nomes seguem o modelo escolhido (${names.join(', ')})`);
    check(!errors.length, `sem erros (${errors.join('; ')})`);
  } catch (e) { check(false, `erro: ${e.stack}`); }
  await app.close().catch(() => {}); await room.close();
  fs.rmSync(clips, { recursive: true, force: true });
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

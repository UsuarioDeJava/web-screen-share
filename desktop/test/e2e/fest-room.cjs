// Os testes das datas de todos (fest-street, fest-garden...): três janelas de tamanhos diferentes na mesma sala,
// a terceira com o chat no meio. run(data, async (t) => ...) cuida do servidor, dos erros e do fim. SHOTS=pasta: fotos.
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const SHOTS = process.env.SHOTS || null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(40); } };
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

async function run(festival, play) {
  const room = await createRoomServer(), browser = await chromium.launch({ args: ['--no-proxy-server'] }), errors = [];
  const open = async (name, width, height, { chat = '0', of = festival } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height } }); ctx.setDefaultTimeout(8000);
    await ctx.addInitScript(([c, f]) => { localStorage.setItem('wss-chat', c); localStorage.setItem('wss-sidebar-docked', '1'); if (!localStorage.getItem('wss-prefs')) localStorage.setItem('wss-prefs', JSON.stringify({ festival: f })); }, [chat, of]);
    const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${name}: ${e.stack}`));
    await page.goto(room.base); await page.fill('#nick', name); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    const p = {
      page, name,
      st: () => page.evaluate(() => window.WssFestiveRoom.stage().state()),
      // Do mundo de todos (1600 x 900, do alto até o chão) para a janela.
      at: async (x, y) => { const b = await page.evaluate(() => window.WssFestiveRoom.stage().ground()); return [b.left + (x / 1600) * b.width, b.top + (y / 900) * b.height]; },
      go: async (x, y, steps = 1) => { const [a, b] = await p.at(x, y); await page.mouse.move(a, b, { steps }); },
      click: async (x, y) => { await p.go(x, y); await page.mouse.down(); await page.mouse.up(); },
      person: async (who) => (await p.st()).people.find((o) => o.name === who),
      prefs: (change) => page.evaluate((c) => window.wssRoomSettings.action({ type: 'prefs-set', prefs: c }), change),
      say: async (text) => { await page.fill('#chat-input', text); await page.press('#chat-input', 'Enter'); },
      shot: async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${festival}-${n}.png` }); },
    };
    return p;
  };
  try {
    const all = await Promise.all([open('Ana', 1500, 850), open('Bia', 1040, 620), open('Caio', 1300, 800, { chat: '1' })]), [ana, bia, caio] = all;
    const states = () => Promise.all(all.map((p) => p.st()));
    const same = (list, pick) => { const v = list.map((s) => JSON.stringify(pick(s) ?? null)); return v[0] !== 'null' && v.every((o) => o === v[0]); };
    check(await until(async () => (await states()).every((s) => s.id === festival && s.shared && s.people.filter((p) => p.name).length === 3)), 'os três entram no mesmo mundo, cada um com o seu personagem');
    await play({ ana, bia, caio, all, states, same, open, room });
    // Quem desliga os efeitos sai; o servidor reinicia e todos voltam.
    const cost = await ana.page.evaluate(() => { // a melhor de várias: a máquina do teste pode estar ocupada
      const w = window.WssFestiveRoom.stage(), best = [99, 99];
      for (let k = 0; k < 8; k += 1) { const t = performance.now(); for (let i = 0; i < 20; i += 1) w.step(1 / 400); const u = performance.now(); for (let i = 0; i < 5; i += 1) w.draw(); best[0] = Math.min(best[0], (u - t) / 20); best[1] = Math.min(best[1], (performance.now() - u) / 5); }
      return best;
    }); check(cost[0] < 2 && cost[1] < 9, `leve (${cost.map((v) => v.toFixed(2)).join(' e ')} ms por quadro)`);
    await bia.prefs({ festive: false }); check(await until(async () => (await ana.st()).people.length === 2), 'sem os efeitos, a Bia sai');
    await bia.prefs({ festive: true }); check(await until(async () => (await bia.st()).shared && (await ana.st()).people.length === 3), 'e volta para o mesmo mundo');
    await room.restart(); check(await until(async () => (await states()).every((s) => s.shared && s.people.filter((p) => p.name).length === 3), 15000), 'o servidor reiniciou: todos voltam');
    check(!errors.length, `sem erros nas páginas ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
}
module.exports = { run, check, until, sleep };

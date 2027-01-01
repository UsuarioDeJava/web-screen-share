// As cenas das datas festivas (js/festive-stage.js e js/festive/): cada uma carrega só no dia dela, já na
// tela de entrada, reage ao mouse no fundo da sala, comemora o que acontece na sala, é leve e sai inteira
// ao desligar. Nunca cobre transmissão nem texto, e o mouse em cima da sala continua da sala. SHOTS: fotos.
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const SHOTS = process.env.SHOTS || null, ONLY = process.env.ONLY || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--auto-select-desktop-capture-source=Entire screen'] });
  const errors = [];
  const open = async (festival, seed = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 820 } }); ctx.setDefaultTimeout(8000);
    await ctx.addInitScript((s) => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, { 'wss-chat': '0', 'wss-prefs': JSON.stringify({ festival }), ...seed });
    const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${festival}: ${e.message}`));
    const asked = []; page.on('request', (r) => { const m = /js\/festive\/([\w-]+)\.js/.exec(r.url()); if (m) asked.push(m[1]); });
    await page.goto(room.base);
    const h = {
      page, asked,
      state: () => page.evaluate(() => window.WssFestiveRoom.stage().state()),
      ahead: (s) => page.evaluate((n) => { const w = window.WssFestiveRoom.stage(); for (let i = 0; i < n * 40; i += 1) w.step(1 / 40); }, s),
      click: async (x, y) => { await page.mouse.move(x - 3, y); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.up(); },
      enter: async (name = 'Ana') => { await page.fill('#nick', name); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])'); await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {}); },
      shot: async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/cena-${festival}-${n}.png` }); },
      set: (prefs) => page.evaluate((c) => window.wssRoomSettings.action({ type: 'prefs-set', prefs: c }), prefs),
    };
    await page.waitForFunction(() => window.WssFestiveRoom.stage()?.state().ready, null, { timeout: 8000 });
    return h;
  };

  const PLAY = {
    async 'ano-novo'(t) {
      const a = await t.state(); await t.click(300, 260); await t.page.mouse.move(900, 240); await t.page.mouse.down(); await t.ahead(1.2); await t.page.mouse.up(); await t.ahead(1.3); const b = await t.state();
      check(b.launched >= a.launched + 2 && b.sparks > 40, `clicar e segurar lançam fogos (${b.launched - a.launched}, ${b.sparks} faíscas)`); check(b.joy > 1, `e a turma na areia pula (${b.joy.toFixed(1)})`);
      const digits = await t.page.waitForFunction(() => { const s = window.WssFestiveRoom.stage().state(); return s.written > 20 && /0:0\d$/.test(document.querySelector('.festive-count')?.textContent || ''); }, null, { timeout: 12000 }).then(() => true, () => false); check(digits, 'a contagem se desenha no céu');
      await t.page.waitForSelector('.festive-count.is-done', { timeout: 13000 }); await t.page.waitForTimeout(700); const c = await t.state(); check(c.finale && c.written > 120, `e na virada, o ano e os fogos (${c.written} pontos)`);
    },
    async carnaval(t) {
      const a = await t.state(); await t.click(300, 240); await t.ahead(0.2); const b = await t.state(); check(b.papers > a.papers + 25 && b.joy > a.joy, `clicar estoura confete, e o bloco anima (${a.papers} → ${b.papers})`);
      await t.page.mouse.move(400, 420); await t.page.mouse.down(); for (let i = 0; i <= 30; i += 1) { await t.page.mouse.move(400 + i * 13, 420 - Math.sin(i / 5) * 70); await t.page.waitForTimeout(6); } await t.page.mouse.up(); const c = await t.state(); check(c.ribbons >= 1 && c.nodes > 20, `arrastar joga uma serpentina (${c.nodes} pontos)`);
      const x = c.front; await t.ahead(4); let d = await t.state(); const walked = d.front; for (let i = 0; i < 8 && d.resting <= 10; i += 1) { await t.ahead(0.5); d = await t.state(); } /* quanto confete já caiu é sorteio */ check(walked > x + 90 && d.resting > 10, `o bloco anda e o confete para no chão (${Math.round(walked - x)} px, ${d.resting})`); await t.ahead(60); check((await t.state()).passes >= 1, 'o bloco sai de um lado e volta do outro');
    },
    async pascoa(t) {
      const a = await t.state(); await t.page.mouse.move(600, 790); await t.page.mouse.move(620, 796); await t.ahead(0.6); const open = (await t.state()).lean; check(open > 0.5, `o capim se abre no mouse (${open.toFixed(2)})`);
      for (const e of a.eggs) { await t.click(e.x, e.y); await t.ahead(0.15); } await t.ahead(2.4); const b = await t.state(); check(b.basket === a.eggs.length && b.bunny.mode === 'dance', `os ${a.eggs.length} ovos vão para a cesta e o coelho dança (${b.basket}, ${b.bunny.mode})`);
      await t.ahead(40); const c = await t.state(); check(c.rounds === 1 && c.basket === 0 && c.eggs.length === a.eggs.length, `e ele esconde tudo de novo (${c.eggs.length})`);
      await t.page.mouse.move(250, 300); await t.ahead(14); const m = (await t.state()).flies.some((f) => Math.hypot(f.x - 250, f.y - 300) < 34); check(m, 'com o mouse parado, uma borboleta pousa nele');
    },
    async namorados(t) {
      await t.ahead(6); const a = await t.state(); const aim = async () => { const b = (await t.state()).balloons.filter((q) => q.y < 640 && q.y > 90 && q.x > 20 && Math.abs(q.x - 680) > 240)[0]; if (b) await t.click(b.x, b.y - 8); await t.ahead(b ? 1.5 : 2); }; for (let i = 0; i < 5; i += 1) await aim(); const b = await t.state(); check(b.popped > 0 && b.gap < a.gap, `o Cupido estoura balões e os gatos se aproximam (${b.popped}, ${Math.round(a.gap)} → ${Math.round(b.gap)} px)`);
      await t.page.mouse.move(420, 560); await t.page.mouse.down(); await t.ahead(0.6); await t.page.mouse.move(330, 300, { steps: 4 }); await t.page.mouse.up(); await t.ahead(0.12); check((await t.state()).arrows >= 1, 'segurar e soltar atira uma flecha');
      for (let i = 0; i < 26 && !(await t.state()).kisses; i += 1) { await aim(); await t.ahead(1.5); } const c = await t.state(); check(c.kisses >= 1, `com carinho bastante, eles ficam juntos (${c.popped} balões)`); await t.ahead(4); await t.shot('juntos');
    },
    async 'sao-joao'(t) {
      const a = await t.state(); await t.page.mouse.move(300, 100); for (let i = 0; i < 24; i += 1) { await t.page.mouse.move(300 + i * 16, 104 + (i % 2) * 6); await t.page.waitForTimeout(6); } check((await t.state()).swing > a.swing + 0.15, 'o mouse balança as bandeirinhas');
      const up = (await t.state()).balloons, [cx, cy] = [[150, 420], [300, 520], [380, 330], [980, 420], [1090, 560]].find(([x, y]) => up.every((o) => Math.hypot(o.x - x, o.y - y) > 70)); await t.click(cx, cy); await t.ahead(0.2); const b = await t.state(); check(b.popped > a.popped + 6, 'clicar estoura pipoca'); await t.click(b.fire.x, b.fire.y); await t.ahead(0.65); const c = await t.state(); check(c.flare > 0.7 && c.sparks > 20, `clicar na fogueira aviva a chama (${c.sparks} fagulhas)`);
      const q = c.balloons.find((o) => o.y > 60 && o.y < 700 && Math.abs(o.x - 680) > 240); if (q) { await t.page.mouse.move(q.x, q.y); await t.page.mouse.down(); for (let i = 1; i <= 12; i += 1) { await t.page.mouse.move(q.x + i * 16, q.y - i * 6); await t.page.waitForTimeout(14); } await t.page.waitForTimeout(150); const moved = (await t.state()).balloons.some((o) => Math.abs(o.x - q.x) > 90); await t.page.mouse.up(); check(moved, 'o balão vem na mão'); } else check(false, 'sem balão na tela');
      let jumped = 0; for (let i = 0; i < 50 && !jumped; i += 1) { await t.ahead(1); const s = await t.state(); if (s.snake !== null) jumped = Math.max(jumped, s.jump); } check(jumped > 0.5, 'a cobra passa e a quadrilha pula'); await t.shot('cobra');
    },
    async halloween(t) {
      const a = await t.state(); const dark = a.ghosts.filter((q) => q.a < 0.3), g = dark.find((q) => q.x > 60 && q.x < 1150 && Math.abs(q.x - 680) > 240) || dark[0]; await t.page.mouse.move(g.x - 4, g.y); await t.page.mouse.move(g.x, g.y); await t.ahead(0.5); const near = (await t.state()).ghosts.reduce((m, q) => Math.max(m, q.a), 0); check(dark.length > 1 && near > 0.6, `o fantasma só aparece na luz (${near.toFixed(2)})`);
      await t.page.mouse.move(a.grave.x + 8, a.grave.y - 24); await t.ahead(1.4); check((await t.state()).hand > 0.8, 'a mão sai do túmulo'); const s = (await t.state()).sleeping[0]; if (s) { await t.page.mouse.move(s.x, s.y + 12); await t.ahead(0.4); check((await t.state()).bats > 0, 'os morcegos fogem da luz'); }
      for (let i = 0; i < 16 && !(await t.state()).party; i += 1) { const q = (await t.state()).ghosts.find((o) => o.x > 30 && o.x < 1200 && Math.abs(o.x - 680) > 240); if (!q) { await t.ahead(2); continue; } await t.page.mouse.move(q.x, q.y); await t.ahead(0.3); const n = (await t.state()).ghosts.reduce((m, o) => (Math.hypot(o.x - q.x, o.y - q.y) < Math.hypot(m.x - q.x, m.y - q.y) ? o : m)); await t.click(n.x, n.y); await t.ahead(2.6); } const p = await t.state(); check(p.party && p.total >= 14, `os doces vão para a abóbora, e começa o baile (${p.total} doces)`); await t.shot('baile');
      // Com a tela lenta (22 quadros por segundo), os doces também entram: já ficaram indo e voltando por cima dela.
      for (let i = 0; i < 12 && !(await t.state()).candies; i += 1) { const q = (await t.state()).ghosts.sort((x, y) => x.x - y.x).find((o) => o.x > 30 && Math.abs(o.x - 680) > 240); if (!q) { await t.ahead(2); continue; } await t.page.mouse.move(q.x, q.y); await t.ahead(0.1); const n = (await t.state()).ghosts.reduce((m, o) => (Math.hypot(o.x - q.x, o.y - q.y) < Math.hypot(m.x - q.x, m.y - q.y) ? o : m)); await t.click(n.x, n.y); }
      const slow = await t.page.evaluate(() => { const w = window.WssFestiveRoom.stage(), first = w.state().candies; let jump = 0; for (let i = 0; i < 6 / 0.045; i += 1) { const a = w.state().sweets; w.step(0.045); const b = w.state().sweets; if (a.length === b.length) b.forEach((q, k) => { jump = Math.max(jump, Math.hypot(q.x - a[k].x, q.y - a[k].y)); }); } return { first, left: w.state().candies, jump }; });
      check(slow.first > 0 && slow.left === 0 && slow.jump < 90, `com a tela lenta, todos entram, sem saltos (${slow.first} doces, sobraram ${slow.left}, maior passo ${Math.round(slow.jump)} px)`);
    },
  };

  async function scene(id) {
    const t = await open(id);
    check(t.asked.join() === id, `${id}: já na tela de entrada, e só o arquivo dela (${t.asked.join(', ')})`); await t.ahead(3); await t.shot('entrada');
    // Estas têm as regras em js/fest/: na entrada, o mundo é só da página, e dá para adiantar o relógio.
    const alone = id !== 'ano-novo'; if (alone) await PLAY[id](t);
    await t.enter(); await t.ahead(2);
    const cost = await t.page.evaluate(() => { const w = window.WssFestiveRoom.stage(), a = performance.now(); for (let i = 0; i < 400; i += 1) w.step(1 / 40); const b = performance.now(); for (let i = 0; i < 20; i += 1) w.draw(); return [(b - a) / 400, (performance.now() - b) / 20]; });
    check(cost[0] < 1.5 && cost[1] < 9, `${id}: leve (${cost.map((v) => v.toFixed(2)).join(' e ')} ms por quadro)`);
    if (!alone) await PLAY[id](t);
    if (alone) check(await t.page.waitForFunction(() => window.WssFestiveRoom.stage().state().shared, null, { timeout: 5000 }).then(() => true, () => false), `${id}: na sala, o mundo é o de todos`); await t.shot('sala');
    const before = JSON.stringify(await t.state()); await t.page.evaluate(() => window.WssFestiveRoom.cheer('join')); check(JSON.stringify(await t.state()) !== before, `${id}: alguém entrou, a cena comemora`);
    // O mouse em cima dos botões é da sala.
    await t.page.hover('#btn-share'); check(await t.page.evaluate(() => !document.documentElement.dataset.fx), `${id}: em cima de um botão, o mouse é o normal`);
    await t.set({ festive: false }); check(await t.page.evaluate(() => !document.querySelector('canvas.festive-fx') && !document.documentElement.classList.contains('is-festive') && !document.documentElement.dataset.fx), `${id}: desligar tira tudo`);
    await t.set({ festive: true }); await t.page.waitForSelector('canvas.festive-fx'); check((await t.state()).id === id, `${id}: ligar traz de volta`);
    await t.page.context().close();
  }
  try {
    const ids = Object.keys(PLAY).filter((id) => !ONLY || ONLY.split(',').includes(id));
    for (const id of ids) await scene(id).catch((e) => check(false, `${id}: ${e.stack}`));
    if (!ONLY || ONLY.includes('sala')) {
      // Com uma transmissão e o chat: a cena fica atrás, troca de data sem sobrar nada, e o chat no meio diminui o cenário.
      const t = await open('sao-joao', { 'wss-chat': '1', 'wss-sidebar-docked': '1' }); await t.enter('Bia'); await t.page.waitForSelector('#app.chat-stage'); await t.ahead(1); const mid = await t.state(); check(mid.calm && mid.L > 200, `com o chat no meio, o cenário diminui e começa depois da lista (${Math.round(mid.L)})`); await t.shot('chat');
      await t.page.evaluate(() => document.getElementById('btn-share').click()); await t.page.waitForSelector('.tile video', { timeout: 8000 }); await t.page.waitForTimeout(900); await t.ahead(0.5); const z = await t.page.evaluate(() => { const c = document.querySelector('canvas.festive-fx'), v = document.querySelector('.tile'), r = v.getBoundingClientRect(), s = getComputedStyle(c); return { z: Number(s.zIndex), click: s.pointerEvents, over: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.tile') === v }; }); check(z.z < 0 && z.click === 'none' && z.over, 'com uma transmissão, a cena fica atrás dela'); await t.shot('transmissao');
      await t.set({ festival: 'halloween' }); await t.page.waitForFunction(() => window.WssFestiveRoom.stage().state().ready); check(await t.page.evaluate(() => document.querySelectorAll('canvas.festive-fx').length) === 1 && (await t.state()).id === 'halloween', 'trocar de data troca a cena, sem sobrar a outra');
      await t.set({ festival: 'natal' }); check(await t.page.evaluate(() => document.querySelectorAll('canvas.festive-fx').length === 1 && document.documentElement.classList.contains('is-snowing') && window.WssFestiveRoom.stage().state().id === null), 'e para o Natal, a neve'); await t.set({ festival: 'auto' }); check(await t.page.evaluate(() => !document.querySelector('canvas.festive-fx')), 'num dia comum, nada');
    }
    check(!errors.length, `sem erros nas páginas ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

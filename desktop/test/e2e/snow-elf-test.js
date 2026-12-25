// O elfo da neve do Natal: fica ao lado da árvore, no canto; com neve demais no chão, passa duas ou três
// vezes com a pá e volta. Espera quem está brincando com a neve e não desmancha os bonecos. Conferido na
// sala vazia, com o chat no meio e com o chat do lado. SHOTS=pasta: fotos.
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };

(async () => {
  const room = await createRoomServer();
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  try {
    const open = async (name, { chat = '0', docked = '0', width = 1400 } = {}) => {
      const ctx = await browser.newContext({ viewport: { width, height: 860 } });
      // Sem os personagens, a neve é só desta tela (a de todos tem o teste dela: fest-shared-test.js).
      await ctx.addInitScript(() => Object.defineProperty(window, 'WssFestPeople', { get: () => undefined, set() {} }));
      await ctx.addInitScript(([c, d]) => { localStorage.setItem('wss-chat', c); localStorage.setItem('wss-sidebar-docked', d); localStorage.setItem('wss-prefs', JSON.stringify({ festival: 'natal' })); }, [chat, docked]);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
      await page.goto(room.base); await page.fill('#nick', name); await page.click('#login-btn');
      await page.waitForSelector('canvas.festive-fx');
      await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
      await page.mouse.move(width / 2, 120);
      return page;
    };
    // Adianta o tempo até a condição (s: o elfo; t: segundos; avg: a neve do chão), no máximo `max` segundos.
    const until = (page, code, max = 900) => page.evaluate(([c, m]) => {
      const snow = window.WssFestiveRoom.snow(), done = new Function('s', 't', 'avg', `return ${c}`), modes = new Set(), at = performance.now();
      let n = 0, high = 0, state, avg;
      for (;; n += 1) {
        state = snow.state(); avg = state.floor.reduce((a, v) => a + v, 0) / state.floor.length; high = Math.max(high, avg); modes.add(state.elf.mode + state.elf.pass);
        if (done(state.elf, n / 40, avg) || n > m * 40) break;
        snow.step(1 / 40);
      }
      return { ok: n <= m * 40, t: n / 40, avg, high, elf: state.elf, balls: state.balls, modes: [...modes], step: (performance.now() - at) / Math.max(1, n) };
    }, [code, max]);
    const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(60); await page.screenshot({ path: `${SHOTS}/elfo-${name}.png` }); } };

    // ---------- a sala vazia ----------
    const page = await open('Ana');
    let now = await until(page, 't > 3');
    check(now.elf.mode === 'home' && now.elf.tree > 1290 && now.elf.tree < 1400 && now.elf.x < now.elf.tree - 60 && now.elf.x > now.elf.tree - 130, `a árvore no canto e o elfo ao lado dela (${Math.round(now.elf.x)}, ${Math.round(now.elf.tree)})`);
    await shot(page, 'casa');
    now = await until(page, "s.mode === 'push'");
    check(now.ok && now.t > 40 && now.avg > 30 && now.avg < 34, `com neve demais, ele sai com a pá (${Math.round(now.t)} s, ${now.avg.toFixed(1)} px)`);
    const strip = () => page.evaluate(() => { const s = window.WssFestiveRoom.snow(); let sum = 0; for (let x = 800; x < 1150; x += 5) sum += s.depthAt(x); return sum / 70; });
    const full = await strip(); now = await until(page, 's.x < 700'); const passed = await strip();
    check(passed < full * 0.8, `por onde ele passou tem menos neve (${full.toFixed(1)} → ${passed.toFixed(1)} px)`);
    await shot(page, 'limpando');
    now = await until(page, "s.mode === 'home'", 90);
    check(now.ok && now.elf.visits === 1 && now.elf.passes >= 2 && now.elf.passes <= 3 && now.t < 45, `passa ${now.elf.passes} vezes e volta em ${Math.round(now.t)} s`);
    check(now.avg < 9 && Math.abs(now.elf.x - (now.elf.tree - 88)) < 12, `sobra só um pouco de neve, e ele para ao lado da árvore (${now.avg.toFixed(1)} px, ${Math.round(now.elf.tree - now.elf.x)})`);
    check(now.step < 0.6, `leve: ${now.step.toFixed(2)} ms por passo`);
    const again = await until(page, "s.mode === 'push'");
    check(again.ok && again.t > 180 && again.t < 900 && again.high < 34, `descansa ${Math.round(again.t / 60)} min até a próxima, e a neve não passa de ${again.high.toFixed(0)} px`);
    await until(page, "s.mode === 'home'", 90);

    // ---------- brincando: ele espera, e o boneco fica ----------
    await until(page, 'avg > 28');
    const at = async (x) => 860 - await page.evaluate((v) => window.WssFestiveRoom.snow().depthAt(v), x);
    const roll = async (x0, x1) => { await page.mouse.move(x0, await at(x0) + 6); await page.mouse.down(); for (const [a, b] of [[x0, x1], [x1, x0]]) for (let i = 0; i <= 24; i += 1) { await page.mouse.move(a + ((b - a) * i) / 24, 838); await page.waitForTimeout(8); } };
    const letGo = async (x, y) => { const b = (await until(page, 'true')).balls.at(-1); for (let i = 1; i <= 14; i += 1) { await page.mouse.move(b.x + ((x - b.x) * i) / 14, b.y + ((y - b.y) * i) / 14); await page.waitForTimeout(12); } await page.waitForTimeout(250); await page.mouse.up(); await page.waitForTimeout(600); };
    await roll(400, 620); await letGo(760, 790);
    const first = (await until(page, 'true')).balls[0];
    await roll(980, 1040); await letGo(first.x + 2, first.y - first.r - 34);
    const built = await until(page, 'true');
    check(built.balls.length === 2 && built.balls[1].up, `o boneco ficou em pé (${built.balls.map((b) => Math.round(b.r)).join(', ')} px)`);
    await page.mouse.move(700, 120);
    // Alguém mexendo na neve a cada 10 segundos, mesmo com ela acima do limite: só sai depois.
    await until(page, 'avg > 31');
    for (let i = 0; i < 12; i += 1) { await page.mouse.move(1000, 700); await page.mouse.move(1000 + i * 4, 846); await page.mouse.move(1012 + i * 4, 846); await page.waitForTimeout(30); now = await until(page, 't > 10'); if (now.elf.mode !== 'home') break; }
    check(now.elf.mode === 'home' && now.avg > 32, `com alguém na neve, ele espera, mesmo com ${now.avg.toFixed(1)} px`);
    await page.mouse.move(700, 120);
    // Desta vez, três passadas: a última termina do outro lado, e ele volta andando com a pá no ombro.
    await page.evaluate(() => { const real = Math.random; window.realRandom = real; Math.random = () => real() * 0.39; });
    const wait = await until(page, "s.mode === 'push'", 60);
    await page.evaluate(() => { Math.random = window.realRandom; });
    check(wait.ok && wait.t < 20 && wait.elf.passes === 3, `parou de mexer, ele sai (${Math.round(wait.t)} s, ${wait.elf.passes} passadas)`);
    now = await until(page, "s.mode === 'back' && s.x > 500", 90); await shot(page, 'volta');
    check(now.ok && now.elf.dir === 1, 'na terceira, volta da outra ponta da tela');
    now = await until(page, "s.mode === 'home'", 90);
    check(now.avg < 9 && now.balls.length === 2 && now.balls[1].up && now.balls[1].dressed, 'ele limpa em volta e o boneco continua de pé');
    await shot(page, 'boneco');

    await until(page, 't > 4'); await page.evaluate(() => window.WssFestiveRoom.cheer('join')); check((await until(page, 't > 0.5')).elf.cheering, 'alguém entrou: ele acena');

    // ---------- desliga e volta ----------
    const set = (prefs) => page.evaluate((c) => window.wssRoomSettings.action({ type: 'prefs-set', prefs: c }), prefs);
    await set({ festive: false }); const off = await page.evaluate(() => [Boolean(document.querySelector('canvas.festive-fx')), window.WssFestiveRoom.snow().state().elf]);
    await set({ festive: true }); const on = await until(page, 't > 1');
    check(!off[0] && off[1] === null && on.elf.mode === 'home' && on.elf.visits === 0, 'desligar o efeito tira o elfo e a árvore; ligar traz de volta');

    // ---------- com o chat no meio ----------
    const mid = await open('Bia', { chat: '1', docked: '1', width: 1500 });
    await mid.waitForSelector('#app.chat-stage'); now = await until(mid, 't > 3');
    const form = await mid.locator('#chat-form').boundingBox();
    check(now.elf.tree > form.x + form.width && now.elf.x > form.x + form.width - 6, `com o chat no meio, os dois ficam ao lado do campo (${Math.round(form.x + form.width)}, ${Math.round(now.elf.x)})`);
    await shot(mid, 'chat');
    now = await until(mid, "s.mode === 'push'"); check(now.ok && now.avg < 19, `e ele também vem limpar ali (${Math.round(now.t)} s, ${now.avg.toFixed(1)} px)`);
    now = await until(mid, "s.mode === 'home'", 90); const rest = await until(mid, "s.mode === 'push'");
    check(now.avg < 9 && rest.ok && rest.t > 150, `limpa e descansa ${Math.round(rest.t)} s`);
    // O chat do lado: a árvore fica antes dele.
    await mid.evaluate(() => { const c = document.createElement('div'); c.className = 'tile'; document.getElementById('grid-inner').append(c); });
    await mid.evaluate(() => { document.getElementById('app').classList.remove('chat-stage'); });
    now = await until(mid, 't > 3'); const side = await mid.locator('#chat').boundingBox();
    check(side && side.x > 700 ? now.elf.tree < side.x : now.elf.tree < 1500, `com o chat do lado, a árvore fica antes dele (${Math.round(now.elf.tree)}, chat em ${Math.round(side?.x || 0)})`);
    await until(mid, "s.mode === 'home'", 90);
    await mid.setViewportSize({ width: 1100, height: 640 }); now = await until(mid, 't > 6');
    check(now.elf.tree < 1100 && Math.abs(now.elf.tree - now.elf.x) < 110 && now.elf.mode !== 'back', `a janela diminuiu, e eles vão para o canto novo (${Math.round(now.elf.x)}, ${Math.round(now.elf.tree)})`);
    check(!errors.length, `sem erros nas páginas ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await browser.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

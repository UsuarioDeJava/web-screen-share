// O Ano Novo de todos (server/fest-beach.js, js/festive-stage.js, js/festive/ano-novo.js): três janelas de
// tamanhos diferentes, uma com o chat no meio, mostram a mesma praia. Cada pessoa tem um personagem; o foguete
// que uma segura aparece na mão dela e estoura igual para todos, no mesmo ponto do céu; uma mensagem solta um
// da mão de quem escreveu; a contagem e a virada são na mesma hora. Quem chega depois entra na mesma festa;
// outra sala é outra praia; sem os efeitos, a pessoa sai; o servidor reinicia e todos voltam. O relógio do
// servidor é de mentira (fest-clock.cjs). Servidor próprio. SHOTS=pasta: fotos.
const path = require('path');
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
const SHOTS = process.env.SHOTS || null;
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(40); } };
const server = (at) => createRoomServer({ env: { NODE_OPTIONS: `--require ${path.join(__dirname, 'fest-clock.cjs')}`, FEST_CLOCK: String(at) } });

(async () => {
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  const errors = [];
  const st = (page) => page.evaluate(() => window.WssFestiveRoom.stage().state());
  const shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/praia-${n}.png` }); };
  const open = async (room, name, width, height, { chat = '0', festival = 'ano-novo' } = {}) => {
    const ctx = await browser.newContext({ viewport: { width, height } }); ctx.setDefaultTimeout(8000);
    await ctx.addInitScript(([c, f]) => { localStorage.setItem('wss-chat', c); localStorage.setItem('wss-sidebar-docked', '1'); if (!localStorage.getItem('wss-prefs')) localStorage.setItem('wss-prefs', JSON.stringify({ festival: f })); }, [chat, festival]);
    const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${name}: ${e.stack}`));
    await page.goto(room.base); await page.fill('#nick', name); await page.click('#login-btn'); await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    return page;
  };
  // Do mundo para a janela: 1600 de largura no fundo visível, e o céu até o mar.
  const at = async (page, x, y) => { const b = await page.evaluate(() => window.WssFestiveRoom.stage().ground()); return [b.left + (x / 1600) * b.width, b.top + (y / 900) * b.height]; };
  const go = async (page, x, y, steps = 1) => { const [a, b] = await at(page, x, y); await page.mouse.move(a, b, { steps }); };
  const same = (list, pick) => { const all = list.map((s) => JSON.stringify(pick(s) ?? null)); return all[0] !== 'null' && all.every((v) => v === all[0]); };

  const room = await server(Date.UTC(2026, 7, 5, 15));
  try {
    const ana = await open(room, 'Ana', 1500, 850), bia = await open(room, 'Bia', 1040, 620), caio = await open(room, 'Caio', 1300, 800, { chat: '1' }), all = [ana, bia, caio];
    const states = () => Promise.all(all.map(st));

    // ---------- a mesma praia ----------
    check(await until(async () => (await states()).every((s) => s.shared && s.people.filter((p) => p.name).length === 3)), 'os três entram na mesma praia, cada um com o seu personagem');
    const cd = (await states()).map((s) => s.since); check(Math.max(...cd) - Math.min(...cd) < 0.25 && cd[0] < 0 && cd[0] > -10, `a contagem é a mesma para todos (${cd.map((v) => v.toFixed(2))})`);
    await go(ana, 420, 500); await go(bia, 1150, 500); await go(caio, 800, 780);
    check(await until(async () => (await states()).every((s) => [['Ana', 420], ['Bia', 1150], ['Caio', 800]].every(([n, x]) => Math.abs(s.people.find((p) => p.name === n).x - x) < 8)), 6000), `cada personagem anda até debaixo do mouse da pessoa, em todas as telas (${(await states()).map((s) => s.people.map((p) => `${p.name} ${Math.round(p.x)}→${Math.round(p.to)}`)).join(' | ')})`);
    check(await caio.evaluate(() => { const s = window.WssFestiveRoom.stage().state(), f = document.getElementById('chat-field').getBoundingClientRect(); return s.calm && Math.abs(s.B - f.top) < 8; }), 'com o chat no meio, a areia fica em cima do campo de digitar');

    // ---------- um foguete ----------
    await go(ana, 700, 240); await until(async () => (await Promise.all([ana, bia].map(st))).every((s) => Math.abs(s.people.find((p) => p.name === 'Ana').x - 700) < 8), 8000);
    await ana.mouse.down(); await go(ana, 960, 200, 6);
    const held = await until(async () => { const s = await st(bia); return s.holds[0]?.lit > 0.9 && s.people.find((p) => p.name === 'Ana').holding; }); check(Boolean(held), 'a Bia vê a Ana segurando o foguete, que brilha mais e mais');
    const stay = (await st(bia)).people.find((p) => p.name === 'Ana').x; check(Math.abs(stay - 700) < 12, `e ela mira parada (${Math.round(stay)})`);
    const arrow = await until(async () => { const m = await bia.evaluate(() => { const n = [...document.querySelectorAll('.here-mouse')].find((o) => o.dataset.name === 'Ana' && !o.hidden); const t = n && /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(n.style.transform); return t && [Number(t[1]), Number(t[2])]; }); const w = await at(bia, 960, 200); return m && Math.hypot(m[0] - w[0], m[1] - w[1]) < 5; }); check(Boolean(arrow), 'a setinha dela fica no mesmo ponto do céu');
    await shot(bia, 'segurando'); await ana.mouse.up();
    const mine = (s) => s.bursts.find((b) => ['heart', 'star', 'willow', 'palm'].includes(b.kind) && Math.abs(b.x - 960) < 3);
    check(await until(async () => same(await states(), mine)), `o foguete estoura igual para todos, faísca por faísca (${JSON.stringify(mine(await st(bia)))})`); await sleep(150); await shot(ana, 'estouro'); await shot(caio, 'estouro-chat');
    check(await until(async () => (await st(bia)).people.every((p) => !p.holding)), 'e os braços descem');

    // ---------- uma mensagem ----------
    const before = (await st(ana)).launched; await caio.fill('#chat-input', 'feliz ano novo'); await caio.press('#chat-input', 'Enter');
    const said = await until(async () => { const list = await states(); const keys = list.map((s) => s.bursts.map((b) => b.mark)); const common = keys[0].filter((k) => keys[1].includes(k) && keys[2].includes(k)); return list[0].launched > before && list.every((s) => s.people.find((p) => p.name === 'Caio').holding || s.holds.length) && common.length; }); check(Boolean(said), 'uma mensagem solta um foguete da mão de quem escreveu, em todas as telas');

    // ---------- a virada ----------
    check(await until(async () => (await states()).every((s) => s.finale && s.written > 60), 12000), 'a virada chega para todos ao mesmo tempo, com o ano no céu');
    await sleep(3500); await shot(ana, 'virada'); await shot(bia, 'virada-menor');
    // As três telas são lidas em instantes um pouco diferentes: junta o que cada uma mostrou por um
    // tempo antes e depois, e cobra todos os do meio.
    const seen = all.map(() => new Set()), sample = async () => (await states()).forEach((s, i) => s.bursts.forEach((q) => seen[i].add(q.mark)));
    for (let i = 0; i < 4; i += 1) { await sample(); await sleep(150); }
    const wanted = (await st(ana)).bursts.slice(-12, -2).map((q) => q.mark);
    for (let i = 0; i < 8; i += 1) { await sample(); await sleep(150); }
    const shared = wanted.filter((m) => seen[1].has(m) && seen[2].has(m)).length; check(wanted.length === 10 && shared === 10, `os fogos são os mesmos (${shared} de ${wanted.length})`); check(await until(async () => (await states()).every((s) => s.people.some((p) => p.joy))), 'e os personagens pulam');
    const cost = await ana.evaluate(() => { const w = window.WssFestiveRoom.stage(), t = performance.now(); for (let i = 0; i < 200; i += 1) w.step(1 / 400); const u = performance.now(); for (let i = 0; i < 20; i += 1) w.draw(); return [(u - t) / 200, (performance.now() - u) / 20]; }); check(cost[0] < 1.5 && cost[1] < 9, `leve no meio da festa (${cost.map((v) => v.toFixed(2)).join(' e ')} ms por quadro)`);

    // ---------- quem chega, quem troca de sala, quem desliga ----------
    const duda = await open(room, 'Duda', 1200, 760); check(await until(async () => { const s = await st(duda); return s.shared && s.finale && s.people.length === 4; }), 'quem chega depois entra na mesma festa');
    await duda.click('#btn-room-new'); await duda.fill('#room-new-name', 'Jogatina'); await duda.press('#room-new-name', 'Enter');
    check(await until(async () => { const s = await st(duda); return s.shared && s.people.length === 1 && !s.finale && (await st(ana)).people.length === 3; }), 'outra sala é outra praia, com outra contagem'); await duda.close();
    const prefs = (page, change) => page.evaluate((p) => window.wssRoomSettings.action({ type: 'prefs-set', prefs: p }), change);
    await prefs(bia, { festive: false }); check(await until(async () => (await st(ana)).people.length === 2 && !(await bia.evaluate(() => document.querySelector('canvas.festive-fx')))), 'sem os efeitos, a Bia sai da praia');
    await prefs(bia, { festive: true }); check(await until(async () => (await st(bia)).shared && (await st(ana)).people.length === 3), 'e volta para a mesma');
    await prefs(bia, { festival: 'natal' }); check(await until(async () => (await st(ana)).people.length === 2 && await bia.evaluate(() => window.WssFestiveRoom.snow().state().shared)), 'no Natal, ela está em outro mundo'); await prefs(bia, { festival: 'ano-novo' }); await until(async () => (await st(bia)).shared);
    // A lista de salas recolhida: o cenário acompanha a largura, e o Cristo continua no lugar dele.
    await room.restart(); check(await until(async () => (await states()).every((s) => s.shared && s.people.filter((p) => p.name).length === 3), 15000), 'o servidor reiniciou: todos voltam para a praia');
    check(!errors.length, `sem erros nas páginas ${errors.join('; ')}`);
    for (const page of all) await page.context().close();
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await room.close();

  // ---------- a meia-noite de verdade ----------
  const night = await server(Date.UTC(2027, 0, 1, 3) - 14000);
  try {
    errors.length = 0;
    const ana = await open(night, 'Ana', 1300, 800, { festival: '' }), bia = await open(night, 'Bia', 1100, 700, { festival: '' });
    check(await until(async () => (await Promise.all([ana, bia].map(st))).every((s) => s.id === 'ano-novo' && s.shared && s.people.length === 2)), 'dia 31, a praia vem sozinha');
    check(/^2027 em 0:/.test(await ana.textContent('.festive-count')), 'com a contagem de verdade');
    check(await until(async () => (await Promise.all([ana, bia].map(st))).every((s) => s.finale && s.written > 60 && s.since < 3), 16000), 'e à meia-noite de Brasília, o ano e os fogos para todos');
    await sleep(5000); const [a, b] = (await Promise.all([ana, bia].map(st))).map((s) => s.bursts.map((q) => q.mark)); check(a.length > 8 && a.slice(-8, -2).filter((m) => b.includes(m)).length >= 5, `os mesmos nas duas telas (${a.length})`); await shot(ana, 'meia-noite');
    check(!errors.length, `sem erros nas páginas ${errors.join('; ')}`);
  } catch (error) { check(false, `o teste terminou: ${error.stack}`); }
  await browser.close(); await night.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

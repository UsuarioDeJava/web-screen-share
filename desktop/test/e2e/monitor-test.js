// Monitoramento pela administração: a Ana transmite pelo app (OBS no repasse) e o Bruno assiste no
// navegador. Pelo painel: ligar o monitoramento, a Ana permite, perdas de propósito, marcar o
// momento, a sala reinicia a conexão, parar e baixar. O arquivo tem o servidor, o repasse, o PC, a
// rede e quem assiste, e o resumo aponta a origem. Depois, os testes pedidos de longe.
const { _electron: electron, chromium } = require('./playwright.cjs');
const fs = require('fs'); const os = require('os'); const path = require('path'); const net = require('net'); const dgram = require('dgram');
const { createRoomServer } = require('../helpers/room-server.cjs');
const { publisher } = require('./whip-publisher.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const PASSWORD = 'senha-do-teste-0001';
const OUT = process.env.WSS_E2E_OUT || '/tmp/wss-e2e';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sum = (s, f) => { const i = s ? s.f.indexOf(f) + 1 : 0; return i ? s.r.reduce((a, r) => a + (r[i] || 0), 0) : 0; };

(async () => {
  const room = await createRoomServer({ env: { MEDIAMTX_WEBRTC_URL: 'http://127.0.0.1:8889', MEDIAMTX_API_URL: 'http://127.0.0.1:9997', MEDIAMTX_API_AUTH: 'web-screen-share:testpass', LOCAL_TURN_SECRET: 'test' } });
  const errors = [];
  // A Ana chega ao servidor pelo endereço da rede, por uma ponte que dá para derrubar; na mesma porta,
  // por UDP, quem responde às sondas. O ping e a rota são de mentira (este PC não tem).
  const ip = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal).address;
  const links = new Set();
  const bridge = net.createServer((c) => { const s = net.connect(Number(new URL(room.base).port), '127.0.0.1'); links.add(c); for (const x of [c, s]) x.on('error', () => {}); c.on('close', () => { links.delete(c); s.destroy(); }); s.on('close', () => c.destroy()); c.pipe(s); s.pipe(c); });
  await new Promise((r) => bridge.listen(0, '0.0.0.0', r));
  const { port } = bridge.address(), base = `http://${ip}:${port}`;
  const stun = dgram.createSocket('udp4');
  stun.on('message', (m, from) => { const b = Buffer.from(m); b.writeUInt16BE(0x0101, 0); stun.send(b, from.port, from.address); });
  stun.bind(port);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-bin-'));
  const script = (name, text) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  script('ping', 'echo "PING"; while true; do echo "64 bytes from x: icmp_seq=1 ttl=64 time=2.5 ms"; sleep 1; done');
  script('ip', `echo '[{"dst":"default","gateway":"10.99.0.1","dev":"eth0"}]'`);
  script('traceroute', 'echo "traceroute"; echo " 1  10.99.0.1  0.4 ms"; echo " 2  100.70.0.1  6 ms"; echo " 3  *"');
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-monitor-'));
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: base, desktop: {} }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT], env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, WSS_USER_DATA: userData, WSS_SERVER: base } });
  const ana = await app.firstWindow();
  ana.on('pageerror', (e) => errors.push(`ana: ${e.message}`));
  await ana.waitForSelector('#login-form', { timeout: 20000 });
  await ana.fill('#nick', 'Ana'); await ana.click('#login-btn');
  await ana.waitForSelector('#app:not([hidden])');
  await ana.waitForTimeout(1500);
  if (await ana.locator('#consent-dialog[open]').count()) await ana.click('#consent-no');
  const target = await ana.evaluate(() => window.wssRoomSettings.read('obs'));
  const obs = await publisher(target);

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const bruno = await context.newPage();
  bruno.on('pageerror', (e) => errors.push(`bruno: ${e.message}`));
  await bruno.goto(room.base);
  await bruno.fill('#nick', 'Bruno'); await bruno.click('#login-btn');
  await bruno.waitForSelector('#app:not([hidden])');
  await bruno.waitForTimeout(800);
  if (await bruno.locator('#consent-dialog[open]').count()) await bruno.click('#consent-yes');
  await bruno.waitForFunction(() => [...document.querySelectorAll('.tile video')].some((v) => v.videoWidth > 0 && v.currentTime > 0.5), null, { timeout: 25000 });

  const admin = await context.newPage();
  admin.on('pageerror', (e) => errors.push(`admin: ${e.message}`));
  await admin.goto(`${room.base}/admin`);
  await admin.fill('#password', PASSWORD); await admin.click('#admin-login button[type=submit]');
  await admin.click('[data-tab=monitor]');
  const panel = admin.locator('.admin-panel-monitor');
  const options = await panel.locator('select').first().locator('option').allTextContents();
  check(options[0] === 'Ana · transmitindo' && options.includes('Bruno'), `quem transmite vem primeiro na lista ${JSON.stringify(options)}`);
  await admin.click('text=Ligar monitoramento');

  const dialog = ana.locator('.monitor-dialog');
  await dialog.waitFor({ timeout: 5000 });
  check(/por 30 minutos/.test(await dialog.textContent()), 'a Ana recebe o pedido, com a duração');
  check(await panel.locator('.monitor-state').textContent() === 'Aguardando a permissão', 'o painel aguarda a permissão');
  await ana.screenshot({ path: `${OUT}/monitor-ask.png` });
  await dialog.locator('input[type=checkbox]').check();
  await dialog.locator('text=Permitir').last().click();
  await ana.locator('.monitor-strip').waitFor({ timeout: 5000 });
  check(true, 'a sala da Ana mostra que está ligado');
  await admin.waitForFunction(() => document.querySelector('.monitor-state')?.textContent === 'Ligado', null, { timeout: 8000 });

  await sleep(9000);
  obs.drop(40); await sleep(3000);
  await admin.click('text=Marcar este momento');
  await sleep(4000);
  // A conexão da Ana com a sala cai e volta: o monitoramento segue sem perguntar de novo.
  for (const link of links) link.destroy();
  await sleep(9000);
  await admin.screenshot({ path: `${OUT}/monitor-admin.png`, fullPage: true });
  await ana.screenshot({ path: `${OUT}/monitor-room.png` });
  const facts = await panel.locator('.monitor-facts').textContent();
  check(/Rajadas[1-9]/.test(facts) && /Chegando[1-9]/.test(facts), `o painel mostra as perdas ao vivo: ${facts}`);
  await admin.click('text=Parar e salvar');
  await panel.locator('.monitor-record').first().waitFor({ timeout: 10000 });
  check(await ana.locator('.monitor-strip').isHidden(), 'ao parar, o aviso some da sala da Ana');
  check(/1 rajada de perda|rajadas de perda/.test(await panel.locator('.monitor-verdict').first().textContent()), `o registro resume: ${await panel.locator('.monitor-verdict').first().textContent()}`);

  const [file] = await Promise.all([admin.waitForEvent('download'), panel.locator('.monitor-record a').first().click()]);
  check(/^wss-monitoramento-Ana-\d{4}-\d\d-\d\d-\d\d-\d\d\.json$/.test(file.suggestedFilename()), `o arquivo baixa: ${file.suggestedFilename()}`);
  const saved = `${OUT}/monitor.json`;
  await file.saveAs(saved);
  const doc = JSON.parse(fs.readFileSync(saved, 'utf8')), s = doc.series;
  console.log('     séries:', Object.entries(s).map(([k, v]) => `${k}(${v.r.length})`).join(' '));
  check(sum(s['server.in1'], 'lost') >= 20 && sum(s['server.in1'], 'pk') > 500, `o servidor contou ${sum(s['server.in1'], 'lost')} perdidos de ${sum(s['server.in1'], 'pk')}`);
  check(sum(s['target.relay.stream'], 'ilost') >= 20 && sum(s['target.relay.stream'], 'keys') >= 1, `o repasse viu ${sum(s['target.relay.stream'], 'ilost')} faltando na origem e ${sum(s['target.relay.stream'], 'keys')} quadros-chave`);
  check(['gateway', 'isp', 'server'].every((k) => s[`target.ping.${k}`]?.r.length > 15), 'o ping do roteador, da operadora e do servidor');
  check(sum(s['target.udp'], 'sent') > 150 && sum(s['target.udp'], 'lost') < 5, `as sondas UDP: ${sum(s['target.udp'], 'sent')} mandadas, ${sum(s['target.udp'], 'lost')} perdidas`);
  check(s['target.nic']?.r.length > 15 && sum(s['target.nic'], 'up') > 0, 'os contadores da placa de rede');
  check(doc.events.some((e) => e[2] === 'left') && doc.events.some((e) => e[2] === 'back'), 'a queda e a volta da sala ficam registradas');
  check(sum(s['target.relay.stream'], 'opk') > 500, 'e o que saiu até o servidor');
  check(s['target.pc']?.r.length > 15 && s['target.page']?.r.length > 15 && s['server.sys']?.r.length > 15, 'o PC, a página e o servidor, a cada segundo');
  const viewer = Object.keys(s).find((k) => /^viewer1\.watch/.test(k));
  check(Boolean(viewer) && sum(s[viewer], 'dec') > 200, `quem assiste entrou com ${viewer ? sum(s[viewer], 'dec') : 0} quadros`);
  check(doc.people.viewer1 === 'Bruno' && doc.info.target?.app?.app?.version && doc.info.server?.version, 'com quem é quem, o app e o servidor');
  check(doc.summary.bursts.length >= 1 && doc.summary.causes.origin >= 1, `o resumo aponta a origem: ${JSON.stringify(doc.summary.causes)}`);
  check(doc.events.some((e) => e[2] === 'mark') && doc.events.some((e) => e[2] === 'relay'), 'o momento marcado e o estado do repasse');
  const text = JSON.stringify(doc);
  check(!/\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(text), 'nenhum endereço IP no arquivo');
  const holes = s['target.page'].r.slice(1).map((r, i) => r[0] - s['target.page'].r[i][0]).filter((d) => d > 3000);
  check(!holes.length, `sem buracos na página ${JSON.stringify(holes)}`);

  // Os testes pedidos de longe: a Ana deixou "sempre", então só aparece o aviso.
  await admin.click('.monitor-exports >> text=Log do app');
  await panel.locator('.monitor-record', { hasText: 'Log do app' }).waitFor({ timeout: 15000 });
  check(true, 'o log do app da Ana chega sem perguntar de novo');
  await admin.click('.monitor-exports >> text=Teste de conexão');
  await panel.locator('.monitor-record', { hasText: 'Teste de conexão' }).waitFor({ timeout: 150000 });
  const [report] = await Promise.all([admin.waitForEvent('download'), panel.locator('.monitor-record', { hasText: 'Teste de conexão' }).locator('a').click()]);
  await report.saveAs(`${OUT}/monitor-connection.txt`);
  check(/Teste de conexão do Web Screen Share[\s\S]*wss-connection-report\/1/.test(fs.readFileSync(`${OUT}/monitor-connection.txt`, 'utf8')), `o teste de conexão chega igual ao exportado: ${report.suggestedFilename()}`);
  // O Bruno, sem o "sempre": pergunta e ele recusa.
  await panel.locator('select').first().selectOption({ label: 'Bruno' });
  await admin.click('.monitor-exports >> text=Diagnóstico da transmissão');
  await bruno.bringToFront();
  await bruno.locator('.monitor-dialog').waitFor({ timeout: 5000 });
  await bruno.locator('.monitor-dialog >> text=Agora não').click();
  await admin.bringToFront();
  await panel.locator('.admin-msg', { hasText: 'Bruno não permitiu.' }).waitFor({ timeout: 6000 });
  check(true, 'quem recusa: o painel diz');
  await admin.screenshot({ path: `${OUT}/monitor-records.png`, fullPage: true });

  check(errors.length === 0, `sem erros nas páginas ${JSON.stringify(errors)}`);
  obs.close(); await browser.close(); await app.close(); bridge.close(); stun.close(); await room.close();
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

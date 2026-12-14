// O teste de conexão (Configurações › Conexão): as 8 etapas com o resultado de cada uma, o
// veredito, as medidas (atraso, download, upload, TURN, codecs, conexões abertas) e o relatório
// para copiar, no app e no navegador. Precisa do servidor (sh obs-env.sh). Aqui não há TURN de
// verdade: a etapa do TURN falha, e é isso que o teste espera. SHOTS=pasta tira as capturas.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron, chromium } = require('./playwright.cjs');
const { appSettings, webSettings } = require('./settings-helper');
const ROOT = path.resolve(__dirname, '../..');
const BASE = `http://localhost:${process.env.WSS_PORT || '3002'}`;
const SHOTS = process.env.SHOTS || '';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runTest(panel, label) {
  const before = await panel.evaluate(() => [...document.querySelectorAll('#conn-steps .conn-step')].map((d) => `${d.dataset.status}|${d.querySelector('.conn-title').textContent}|${d.querySelector('.conn-summary').textContent}`));
  check(before.length === 8 && before.every((x) => x.startsWith('pending|')) && before.some((x) => /Download, upload/.test(x)), `${label}: antes de testar, as 8 etapas e o que cada uma mede`);
  await panel.click('#run-diagnostics');
  const running = await panel.waitForFunction(() => document.querySelector('#conn-steps .conn-step[data-status="running"]'), null, { timeout: 10000 }).then(() => true).catch(() => false);
  check(running && await panel.textContent('#run-diagnostics') === 'Testando…', `${label}: mostra a etapa em andamento`);
  // Com o teste ainda rodando, a etapa que terminou já abre com o que achou.
  await panel.waitForFunction(() => ['ok', 'warn', 'fail'].includes(document.querySelector('#conn-steps li[data-id="server"] details').dataset.status), null, { timeout: 60000 });
  const early = await panel.evaluate(() => {
    const d = document.querySelector('#conn-steps li[data-id="server"] details');
    d.open = true;
    return { running: document.getElementById('conn-verdict').hidden, rows: d.querySelectorAll('.conn-rows dt').length };
  });
  check(early.running && early.rows >= 3, `${label}: com o teste rodando, a etapa pronta já mostra as medidas (${early.rows} linhas)`);
  await panel.waitForFunction(() => !document.getElementById('conn-verdict').hidden, null, { timeout: 150000 });
  return panel.evaluate(() => ({
    verdict: document.getElementById('conn-verdict').textContent,
    status: document.getElementById('conn-verdict').dataset.status,
    steps: Object.fromEntries([...document.querySelectorAll('#conn-steps > li')].map((li) => {
      const d = li.firstElementChild;
      return [li.dataset.id, { status: d.dataset.status, summary: d.querySelector('.conn-summary').textContent, open: d.open,
        rows: Object.fromEntries([...d.querySelectorAll('.conn-rows dt')].map((dt) => [dt.textContent, dt.nextElementSibling.textContent])),
        notes: [...d.querySelectorAll('.conn-notes li')].map((n) => n.textContent) }];
    })),
    actions: !document.getElementById('conn-actions').hidden,
    when: document.getElementById('conn-when').textContent,
  }));
}

(async () => {
  const errors = [];
  // ---------- no app ----------
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-conn-'));
  const version = require(path.join(ROOT, 'package.json')).version;
  fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ server: BASE, desktop: {}, lastVersion: version, changelogSeen: version }));
  const app = await electron.launch({ executablePath: `${ROOT}/node_modules/electron/dist/electron`, args: ['--no-sandbox', ROOT],
    env: { ...process.env, WSS_USER_DATA: userData, WSS_SERVER: BASE } });
  try {
    const win = await app.firstWindow();
    win.on('pageerror', (e) => errors.push(`app: ${e.message}`));
    await win.waitForSelector('#login-form', { timeout: 20000 });
    await win.fill('#nick', `Ana${Date.now() % 1000}`); await win.click('#login-btn');
    await win.waitForSelector('#app:not([hidden])');
    await win.locator('#consent-no').click({ timeout: 3000 }).catch(() => {});
    const panel = await appSettings(app, win, 'connection');
    panel.on('pageerror', (e) => errors.push(`configurações: ${e.message}`));
    if (SHOTS) await panel.locator('#conn-test').screenshot({ path: path.join(SHOTS, 'conn-antes.png') });
    const t0 = Date.now();
    const r = await runTest(panel, 'app');
    console.log(`  levou ${Math.round((Date.now() - t0) / 1000)} s · ${r.verdict}`);
    const s = r.steps;
    check(Object.values(s).every((x) => ['ok', 'warn', 'fail', 'skip'].includes(x.status)), `todas as etapas terminaram (${Object.entries(s).map(([k, v]) => `${k}:${v.status}`).join(' ')})`);
    check(r.status === 'fail' && /Problema em/.test(r.verdict) && /TURN/.test(r.verdict), `o veredito aponta o TURN, que não existe aqui (${r.verdict})`);
    check(s.device.status !== 'fail' && s.device.rows['Sistema'] && s.device.rows['Processador'] && s.device.rows['App'], `este aparelho: sistema, processador e app (${JSON.stringify(s.device.rows)})`);
    check(/^\d+ ms até o servidor\.$/.test(s.server.summary) && /^\d+ ms · pior \d+ ms/.test(s.server.rows['Atraso pelo socket'] || '') && s.server.rows['Conexão TCP'] && /pessoa/.test(s.server.rows['Na sala agora'] || ''),
      `servidor: atraso pelo socket e HTTP, TCP do app e o resumo do servidor (${JSON.stringify(s.server.rows)})`);
    check(/Mbps de download e .* Mbps de upload/.test(s.speed.summary) && /ms/.test(s.speed.rows['Atraso baixando'] || ''), `velocidade: download, upload e atraso com a rede ocupada (${s.speed.summary} · ${s.speed.rows['Atraso baixando']})`);
    check(s.turn.status === 'fail' && s.turn.open && s.turn.notes.length && /não respondeu/.test(Object.values(s.turn.rows).join(' ')), `TURN: falhou, abriu sozinho e diz o que fazer (${s.turn.notes[0]})`);
    check(s.relay.status === 'skip', 'caminho pelo TURN: pulado sem TURN');
    check(s.media.rows['Recebe'] && /H264|VP8/.test(s.media.rows['Recebe']), `vídeo: os codecs (${s.media.rows['Recebe']})`);
    check(s.session.status === 'skip', 'conexões agora: nenhuma transmissão aberta');
    check(r.actions && /^Teste de .* às .* · \d+ s$/.test(r.when) && await panel.textContent('#run-diagnostics') === 'Testar de novo', `copiar e baixar o relatório, e quando foi (${r.when})`);
    if (SHOTS) {
      await panel.evaluate(() => document.querySelectorAll('#conn-steps details').forEach((d) => { if (['server', 'speed', 'turn'].includes(d.parentElement.dataset.id)) d.open = true; }));
      await panel.locator('#conn-test').screenshot({ path: path.join(SHOTS, 'conn-depois.png') });
      await panel.evaluate(() => document.querySelector('#conn-steps li[data-id="turn"]').scrollIntoView({ block: 'start' }));
      await panel.screenshot({ path: path.join(SHOTS, 'conn-turn.png') });
    }
    // O relatório: o texto com o resumo e os dados completos (sem senha do TURN).
    const data = await win.evaluate(() => window.wssRoomSettings.read('diagnostics'));
    check(data.text.startsWith('Teste de conexão do Web Screen Share') && data.text.includes('```json') && data.report.sections.length === 8, 'o relatório: texto, JSON e as 8 seções');
    check(data.report.sections.find((x) => x.id === 'server').data.server.turn && data.report.sections.find((x) => x.id === 'device').data.app?.tcp, 'com os dados brutos do servidor e do PC');
    check(!/credential|"username"/.test(JSON.stringify(data.report)), 'sem usuário nem senha do TURN');
    check(/Fim do teste\.$/.test(data.diagnostics), 'e o texto do formato antigo, para Configurações de versões anteriores');
  } finally {
    await Promise.race([app.close(), sleep(5000)]);
  }

  // ---------- no navegador ----------
  const browser = await chromium.launch({ args: ['--no-proxy-server'] });
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    page.on('pageerror', (e) => errors.push(`navegador: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', `Bia${Date.now() % 1000}`); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 2000 }).catch(() => {});
    const frame = await webSettings(page, 'connection');
    const r = await runTest(frame, 'navegador');
    check(r.steps.device.summary === 'No navegador: sem os detalhes da rede deste PC.' && r.steps.server.status !== 'fail' && /Mbps/.test(r.steps.speed.summary),
      `navegador: o mesmo teste, sem os detalhes do PC (${r.steps.device.summary} · ${r.steps.speed.summary})`);
  } finally { await browser.close(); }
  check(!errors.length, `sem erros (${errors.join(' | ')})`);
  console.log(failures ? `\n${failures} FALHA(S)` : '\nTUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

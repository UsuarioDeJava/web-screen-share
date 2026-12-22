// O backup pelo painel (só navegador, com contas, servidor próprio): baixar, mudar as coisas,
// restaurar pelo arquivo (escolher, conferir, segurar o botão), o servidor reinicia e a página
// volta com o que estava no backup. Um arquivo qualquer é recusado.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('./playwright.cjs');
const { createRoomServer } = require('../helpers/room-server.cjs');
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wss-bkp-'));
  const room = await createRoomServer({ accounts: true, env: { IN_CONTAINER: '1' } });
  let browser;
  try {
    await room.account('Ana');
    await room.admin('room-create', { name: 'jogos', kind: 'text' });
    browser = await chromium.launch({ args: ['--no-proxy-server'] });
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${room.base}/admin`);
    await page.locator('input:not([type=password]):not([type=file])').first().fill('Admin');
    await page.locator('input[type=password]').first().fill('senha-do-teste-0001');
    await page.keyboard.press('Enter');
    const tab = (name) => page.getByRole('tab', { name }).click();
    await tab('Servidor e contêiner');
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Baixar backup' }).click()]);
    const file = path.join(dir, d.suggestedFilename());
    await d.saveAs(file);
    check(/^wss-backup-.*\.tar\.gz$/.test(d.suggestedFilename()) && fs.statSync(file).size > 300, `baixa o arquivo (${d.suggestedFilename()}, ${fs.statSync(file).size} bytes)`);

    // Depois do backup: uma conta e uma sala a mais.
    await room.account('Intrusa');
    await room.admin('room-create', { name: 'depois', kind: 'text' });

    const other = path.join(dir, 'foto.tar.gz');
    fs.writeFileSync(other, 'isto não é um backup');
    await page.setInputFiles('input[type=file][accept*=gz]', other);
    await page.getByText('Esse arquivo não é um backup do Web Screen Share, ou está incompleto.').waitFor();
    check(true, 'um arquivo qualquer é recusado, com o motivo');

    await page.setInputFiles('input[type=file][accept*=gz]', file);
    await page.waitForSelector('.admin-confirm:not([hidden])');
    const about = await page.locator('.admin-confirm').innerText();
    check(/Backup de \d.*, da versão .+, com as imagens e os arquivos\./.test(about), `mostra a data, a versão e o que tem antes de trocar (${about.split('\n')[0]})`);
    const back = room.restartOnExit();
    const hold = page.locator('.admin-confirm button.btn-danger-soft, .admin-confirm button').filter({ hasText: 'Restaurar' }).first();
    await hold.click({ delay: 1500 });
    await page.getByText('Reiniciando o servidor…').waitFor();
    await back;
    await page.waitForLoadState('load');
    await sleep(2500);
    // Voltou: a sessão da conta Admin segue ou a entrada pede a senha de novo.
    if (await page.locator('input[type=password]').first().isVisible().catch(() => false)) {
      await page.locator('input:not([type=password]):not([type=file])').first().fill('Admin').catch(() => {});
      await page.locator('input[type=password]').first().fill('senha-do-teste-0001');
      await page.keyboard.press('Enter');
    }
    await tab('Contas');
    await sleep(500);
    const accounts = await page.locator('#admin-panel-accounts, [role=tabpanel]:not([hidden])').first().innerText();
    check(accounts.includes('Ana') && !accounts.includes('Intrusa'), 'as contas voltaram a ser as do backup');
    await tab('Salas');
    await sleep(300);
    const names = await page.evaluate(() => [...document.querySelectorAll('input')].map((i) => i.value).concat(document.body.innerText).join('\n'));
    check(names.includes('jogos') && !names.includes('depois'), 'as salas também');
    check(fs.existsSync(path.join(room.dataDir, 'before-restore')), 'o que estava antes fica em before-restore');
    check(!errors.length, `sem erros na página (${errors.join(' ; ')})`);
  } catch (error) {
    check(false, `erro: ${error.stack}`);
  } finally {
    await browser?.close();
    await room.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(failures ? `${failures} FALHA(S)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})();

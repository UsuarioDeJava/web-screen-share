// Mesa de sons: a Ana (microfone desligado) toca um som pronto e a Bia ouve pela voz (o
// indicador de fala da Ana acende só por causa do som). Adicionar um som próprio (WAV),
// tocar e remover; som longo demais e arquivo que não é som dão erro.
const { chromium } = require('./playwright.cjs');
const BASE = 'http://localhost:3002';
let failures = 0;
const check = (ok, label) => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${label}`); if (!ok) failures += 1; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function wav(seconds, freq = 440) {
  const rate = 44100, n = Math.round(rate * seconds), buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 20000), 44 + i * 2);
  return buf;
}

(async () => {
  const errors = [];
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const open = async (name) => {
    const page = await (await browser.newContext({ permissions: ['microphone'], viewport: { width: 1360, height: 860 } })).newPage();
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    await page.goto(`${BASE}/`);
    await page.fill('#nick', name); await page.click('#login-btn');
    await page.waitForSelector('#app:not([hidden])');
    await page.locator('#consent-no').click({ timeout: 1500 }).catch(() => {});
    await page.click('#btn-voice');
    await page.waitForFunction(() => document.getElementById('voice-bar').classList.contains('is-joined'), null, { timeout: 15000 });
    return page;
  };
  const tag = Date.now() % 1000;
  const ana = await open(`Ana${tag}`);
  const bia = await open(`Bia${tag}`);
  const anaId = await ana.evaluate(() => document.querySelector('.user .user-you')?.closest('.user')?.querySelector('[data-voice-id]')?.dataset.voiceId
    || [...document.querySelectorAll('[data-voice-id]')].map((n) => n.dataset.voiceId)[0]);
  // A voz conecta; a Ana desliga o microfone (o bipe de teste não acende mais nada).
  await sleep(4000);
  await ana.click('#btn-mic');
  await sleep(2500);
  const anaSpeaking = () => bia.evaluate((id) => [...document.querySelectorAll(`[data-voice-id="${id}"]`)].some((n) => n.classList.contains('speaking')), anaId);
  check(!(await anaSpeaking()), 'microfone da Ana desligado: a Bia não ouve nada');

  await ana.click('#btn-soundboard');
  const tiles = await ana.evaluate(() => [...document.querySelectorAll('.soundboard .sound-tile')].map((t) => t.textContent));
  check(tiles.join(',') === 'Ta-da,Buzina,Tambor,Moeda,Errou,Aplausos', `a mesa abre com os prontos (${tiles})`);
  await ana.locator('.soundboard .sound-tile', { hasText: 'Buzina' }).click();
  const heard = await bia.waitForFunction((id) => [...document.querySelectorAll(`[data-voice-id="${id}"]`)].some((n) => n.classList.contains('speaking')), anaId, { timeout: 4000, polling: 100 }).then(() => true, () => false);
  check(heard, 'tocou a Buzina: a Bia ouve pela voz, mesmo com o microfone da Ana desligado');
  check(await ana.evaluate(() => Boolean(document.querySelector('.soundboard .sound-tile.is-playing'))), 'o som tocando fica marcado');
  await sleep(2500);
  check(!(await anaSpeaking()) && !(await ana.evaluate(() => Boolean(document.querySelector('.soundboard .sound-tile.is-playing')))), 'acabou: silêncio de novo');

  // Um som próprio.
  await ana.setInputFiles('.soundboard input[type=file]', { name: 'meu-som.wav', mimeType: 'audio/wav', buffer: wav(1) });
  await ana.waitForFunction(() => [...document.querySelectorAll('.soundboard .sound-tile')].some((t) => t.textContent === 'meu-som'), null, { timeout: 5000 }).catch(() => {});
  check(await ana.evaluate(() => [...document.querySelectorAll('.soundboard .sound-tile')].some((t) => t.textContent === 'meu-som')), 'adicionar um som próprio');
  await sleep(1600);
  await ana.locator('.soundboard .sound-tile', { hasText: 'meu-som' }).click();
  const heardOwn = await bia.waitForFunction((id) => [...document.querySelectorAll(`[data-voice-id="${id}"]`)].some((n) => n.classList.contains('speaking')), anaId, { timeout: 4000, polling: 100 }).then(() => true, () => false);
  check(heardOwn, 'o som próprio também chega na Bia');
  // Erros.
  await ana.setInputFiles('.soundboard input[type=file]', { name: 'longo.wav', mimeType: 'audio/wav', buffer: wav(11) });
  await sleep(800);
  check(await ana.textContent('.soundboard .soundboard-error') === 'O som pode ter até 1 MB.' || await ana.textContent('.soundboard .soundboard-error') === 'O som pode ter até 10 segundos.', `som grande ou longo demais dá erro (${await ana.textContent('.soundboard .soundboard-error')})`);
  await ana.setInputFiles('.soundboard input[type=file]', { name: 'nota.wav', mimeType: 'audio/wav', buffer: Buffer.from('não é som') });
  await sleep(800);
  check(await ana.textContent('.soundboard .soundboard-error') === 'Esse arquivo não é um som que dá para tocar.', 'arquivo que não é som dá erro');
  // Remover.
  await ana.locator('.soundboard .sound-tile-wrap', { hasText: 'meu-som' }).hover();
  await ana.locator('.soundboard .sound-tile-wrap', { hasText: 'meu-som' }).locator('.sound-remove').click();
  await sleep(500);
  check(!(await ana.evaluate(() => [...document.querySelectorAll('.soundboard .sound-tile')].some((t) => t.textContent === 'meu-som'))), 'remover o som próprio');
  // Fora da voz: sem a mesa.
  await ana.keyboard.press('Escape');
  await ana.click('#btn-voice-leave');
  await sleep(500);
  check(!(await ana.isVisible('#btn-soundboard')), 'fora da voz, sem o botão');

  await browser.close();
  check(errors.length === 0, `sem erros ${JSON.stringify(errors)}`);
  console.log(failures ? `${failures} falha(s)` : 'TUDO OK');
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

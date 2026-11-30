// As Configurações são a página do app nos dois lados: no navegador, um iframe por cima
// da sala (window.WssSettings); no app, a janela de Configurações (wssDesktop.openSettings).
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function webSettings(page, section = 'profile') {
  await page.evaluate((s) => window.WssSettings.open(s), section);
  const frameEl = await page.waitForSelector('.settings-layer[open] iframe');
  const frame = await frameEl.contentFrame();
  await frame.waitForFunction((s) => document.getElementById(`panel-${s}`) && !document.getElementById(`panel-${s}`).hidden, section, { timeout: 10000 });
  // O cartão abre com uma animação (cresce de 97% pra 100%): medir no meio dela erra a posição.
  await frame.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {});
  return frame;
}

// Quando a sala já abriu (clique no avatar, no Perfil, no OBS...): o frame, na aba pedida.
async function openedWebSettings(page, section = 'profile') {
  const frameEl = await page.waitForSelector('.settings-layer[open] iframe');
  const frame = await frameEl.contentFrame();
  await frame.waitForFunction((s) => document.getElementById(`panel-${s}`) && !document.getElementById(`panel-${s}`).hidden, section, { timeout: 10000 });
  await frame.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {});
  return frame;
}

// Esc (com o foco nas Configurações) e espera a animação de fechar.
async function escWebSettings(page) {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.settings-layer') || !document.querySelector('.settings-layer').open, null, { timeout: 3000 });
}

async function closeWebSettings(page) {
  await page.evaluate(() => window.WssSettings.close());
}

async function appSettings(app, win, section = 'profile') {
  await win.evaluate((s) => window.wssDesktop.openSettings(s), section);
  for (let i = 0; i < 80; i += 1) {
    const panel = app.windows().find((w) => /settings\.html$/.test(w.url()));
    if (panel) {
      await panel.waitForFunction((s) => document.getElementById(`panel-${s}`) && !document.getElementById(`panel-${s}`).hidden, section, { timeout: 10000 });
      await panel.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), null, { timeout: 3000 }).catch(() => {});
      return panel;
    }
    await sleep(150);
  }
  throw new Error('as Configurações do app não abriram');
}

module.exports = { webSettings, openedWebSettings, escWebSettings, closeWebSettings, appSettings };

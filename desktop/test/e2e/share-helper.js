// A barra de controles: no ar, o botão vira "Ao vivo" e abre o menu da transmissão (Parar,
// Trocar, Cena, Controle...), o mesmo da setinha ao lado dele.

// Parar a transmissão pelo menu do "Ao vivo".
async function stopShare(page) {
  await page.click('#btn-share');
  const stop = page.locator('.img-menu:not(.is-leaving) .img-menu-item.is-danger', { hasText: 'Parar transmissão' });
  await stop.waitFor({ timeout: 3000 });
  await stop.click();
}

// Um item do menu da setinha, pelo texto.
async function shareMenu(page, label) {
  await page.click('#btn-share-more');
  const item = page.locator('.img-menu:not(.is-leaving) .img-menu-item', { hasText: label }).first();
  await item.waitFor({ timeout: 3000 });
  await item.click();
}

// Os textos do menu da setinha (abre, lê e fecha).
async function shareMenuLabels(page) {
  await page.click('#btn-share-more');
  await page.waitForSelector('.img-menu:not(.is-leaving)', { timeout: 3000 });
  const labels = await page.evaluate(() => [...document.querySelectorAll('.img-menu:not(.is-leaving) .img-menu-label')].map((x) => x.textContent));
  await page.keyboard.press('Escape');
  return labels;
}

const isLive = (page) => page.evaluate(() => document.getElementById('btn-share')?.dataset.state === 'on');

module.exports = { stopShare, shareMenu, shareMenuLabels, isLive };

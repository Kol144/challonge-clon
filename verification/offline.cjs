'use strict';
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const XLSX = require('../assets/vendor/xlsx-0.20.3.min.js');
const { createSiteServer } = require('../server');
(async () => {
  const server = createSiteServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium', args: ['--no-sandbox'] });
  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width:390, height:844 } });
    const page = await context.newPage();
    page.on('pageerror', err => errors.push(err.message));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await context.setOffline(true);
    await page.reload();
    assert.ok(await page.locator('#offline-status').isVisible());
    await page.getByRole('link',{ name:/Nuevo torneo/ }).click();
    await page.locator('#tournament-name').fill('Copa sin conexión');
    await page.getByRole('button',{name:/Continuar/}).click();
    assert.equal(await page.locator('#active-name').innerText(),'Copa sin conexión');
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Equipo','Jugador'],['Rojo','Mar']]), 'Equipos');
    for (const type of ['xlsx','xls','ods','csv']) {
      const bytes = Array.from(XLSX.write(book, { type:'buffer', bookType:type }));
      const rows = await page.evaluate(async ({ bytes, type }) => TeamImport.readRows(new File([new Uint8Array(bytes)], 'equipos.' + type)), { bytes, type });
      assert.deepEqual(rows[1], ['Rojo','Mar']);
    }
    await page.reload();
    assert.ok(await page.getByRole('heading',{ name:'Copa sin conexión' }).isVisible());
    assert.deepEqual(errors, []);
    console.log('Chromium sin red: recarga controlada, torneo persistido, CSV/XLS/XLSX/ODS locales y cero excepciones.');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(err => { console.error(err); process.exitCode = 1; });

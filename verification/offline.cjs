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
    async function menu(name) {
      await page.locator('#open-menu').click();
      await page.locator('#menu').getByRole('button', { name: new RegExp(name, 'i') }).click();
    }
    await page.getByRole('button', { name:/Abrir Copa sin conexión/ }).click();
    await menu('Equipos');
    for (const name of ['Rojo', 'Azul', 'Verde']) {
      await page.locator('#add-team').click();
      await page.locator('#team-name').fill(name);
      await page.locator('#team-form [type=submit]').click();
      await page.locator('#team-modal').waitFor({state:'hidden'});
    }
    await menu('Opciones del torneo');
    await page.locator('#tournament-format').selectOption('ffa');
    await page.getByRole('button', { name:'Guardar reglas', exact:true }).click();
    await page.locator('[data-view=bracket]').click();
    const standings = page.locator('#bracket-area [data-heat] input');
    for (let i=0;i<3;i++) await standings.nth(i).fill(String(i+1));
    await page.getByRole('button', { name:'Guardar posiciones' }).click();
    await menu('Opciones del torneo');
    await page.getByRole('button', { name:'Duplicar torneo', exact:true }).click();
    await page.getByRole('button', { name:'Crear copia', exact:true }).click();
    await page.locator('#toast').filter({ hasText:'Duplicado en Mis torneos' }).waitFor();
    await page.reload();
    await page.getByRole('heading', { name:/Copa sin conexión · copia/ }).waitFor();
    await page.getByRole('button', { name:'Eliminar Copa sin conexión · copia', exact:true }).click();
    await page.locator('#confirm-delete').click();
    await page.getByRole('heading', { name:/Copa sin conexión · copia/ }).waitFor({state:'detached'});
    await page.locator('#open-library').click();
    await page.locator('#library-dialog').getByRole('button',{name:'Restaurar',exact:true}).click();
    await page.locator('#library-dialog').getByRole('button',{name:'Cerrar',exact:true}).click();
    await page.getByRole('heading',{ name:/Copa sin conexión · copia/ }).waitFor();
    assert.deepEqual(errors, []);
    console.log('Chromium sin red: Free For All, duplicación y restauración probados.');
    console.log('Chromium sin red: recarga controlada, torneo persistido, CSV/XLS/XLSX/ODS locales y cero excepciones.');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(err => { console.error(err); process.exitCode = 1; });

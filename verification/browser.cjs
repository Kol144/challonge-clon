'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

const site = process.env.BRACKET_SITE || 'http://127.0.0.1:3000';
const timeout = 12000;

async function visible(locator, limit = timeout) {
  await locator.waitFor({ state: 'visible', timeout: limit });
}
async function matchText(locator, pattern) {
  await visible(locator.filter({ hasText: pattern }));
}
async function newTournament(page, name) {
  await page.getByRole('link', { name: /Nuevo torneo/ }).click();
  await page.locator('#tournament-name').fill(name);
  await page.getByRole('button', { name: /Continuar/ }).click();
}
async function addTeam(page, name) {
  await page.locator('#add-team').click();
  await page.locator('#team-name').fill(name);
  await page.locator('#team-form [type=submit]').click();
  await page.locator('#team-modal').waitFor({ state: 'hidden' });
}
async function menu(page, action) {
  await page.locator('#open-menu').click();
  await page.locator('#menu').getByRole('button', { name: action }).click();
}
async function join(page, code, name = 'Dani') {
  await page.getByRole('button', { name: /Unirse a una sesión/i }).click();
  assert.equal(await page.locator('#session-join-form input').count(), 2);
  await page.getByLabel('Nombre', { exact: true }).fill(name);
  await page.locator('#session-invite').fill(code);
  assert.equal(await page.locator('#session-invite').inputValue(), code);
  await page.getByRole('button', { name: 'Unirse al torneo' }).click();
}
function errorsOn(page) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error' && !message.text().includes('Failed to load resource')) errors.push(message.text());
  });
  return errors;
}

async function localFeatures(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  let brawlCalls = 0;
  await ctx.route('**/functions/v1/brawl-api', route => {
    brawlCalls += 1;
    return route.abort();
  });
  // Cloud blocks the existing SheetJS CDN. A reader fixture exercises the UI import
  // and production row processing without making a claim about the CDN.
  await ctx.route('**/team-import.js', async route => {
    const response = await route.fetch();
    const fixture = "\nTeamImport.readRows = async () => [['Equipo', 'Jugador'], ['Gamma', 'Ada']];";
    await route.fulfill({ response, body: await response.text() + fixture });
  });
  const page = await ctx.newPage();
  const errors = errorsOn(page);
  await page.goto(site);
  await newTournament(page, 'Copa local');
  await menu(page, 'Equipos');
  await addTeam(page, 'Alfa');
  await addTeam(page, 'Beta');
  await page.locator('#open-team-import').click();
  await page.locator('#team-import-panel input[type=file]').setInputFiles({
    name: 'equipos.csv', mimeType: 'text/csv', buffer: Buffer.from('Equipo,Jugador\nGamma,Ada\n')
  });
  await page.locator('#team-import-panel [type=submit]').click();
  await visible(page.getByText('Gamma', { exact: true }));
  await menu(page, 'Opciones del torneo');
  await page.locator('#scoring-bestof').selectOption('3');
  await page.getByRole('button', { name: 'Guardar reglas' }).click();
  await page.locator('[data-view=bracket]').click();
  await page.locator('[data-round-bestof]').first().selectOption('5');
  await page.locator('[data-match-index]').first().click();
  await page.locator('[data-match-bestof]').selectOption('1');
  await page.locator('[data-match-bestof]').selectOption('');
  assert.equal(await page.locator('[data-score-index="0"]').getAttribute('max'), '3');
  await page.locator('[data-match-bestof]').selectOption('7');
  await page.locator('[data-score-index="0"]').fill('4');
  await page.locator('[data-score-index="1"]').fill('1');
  await page.locator('[data-save-score]').click();
  assert.ok(await page.locator('[data-match-bestof]').isDisabled());
  await page.locator('#close-match-modal').click();
  await matchText(page.locator('.match-scored .match-hint'), /4 – 1/);
  assert.equal(await page.locator('.match-scored .match-hint').evaluate(el => getComputedStyle(el).animationName), 'none');
  await menu(page, /Volver a mis torneos/);
  await page.reload();
  await page.getByRole('button', { name: 'Abrir Copa local' }).click();
  await matchText(page.locator('.match-hint').first(), /4 – 1/);
  await menu(page, /Volver a mis torneos/);
  await page.getByRole('button', { name: 'Modo simulación' }).click();
  await page.locator('#simulation-count').fill('5');
  await page.locator('#simulation-format').selectOption('double');
  await page.locator('#simulation-bo').selectOption('5');
  await page.getByRole('button', { name: 'Generar equipos' }).click();
  await page.getByRole('button', { name: 'Simular enfrentamiento' }).click();
  await page.getByRole('button', { name: 'Simular ronda' }).click();
  await page.getByRole('button', { name: 'Simular torneo completo' }).click();
  await visible(page.locator('#simulation-bracket .champion'));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.reload();
  await page.getByRole('button', { name: 'Modo simulación' }).click();
  await visible(page.locator('#simulation-bracket .champion'));
  await page.getByRole('button', { name: 'Reiniciar simulación' }).click();
  assert.equal(await page.locator('#simulation-bracket .champion').count(), 0);
  assert.equal(brawlCalls, 0);
  assert.deepEqual(errors, []);
  await ctx.close();
  console.log('Chromium móvil: importación con lector simulado, BO, persistencia, simulación aislada y movimiento reducido.');
}

async function pagesPaths(browser) {
  const page = await browser.newPage();
  const errors = errorsOn(page);
  await page.route(site + '/challonge-clon/**', async route => {
    const url = new URL(route.request().url());
    url.pathname = url.pathname.replace(/^\/challonge-clon/, '');
    await route.fulfill({ response: await route.fetch({ url: url.href }) });
  });
  await page.goto(site + '/challonge-clon/#sesion=aB23Cd');
  await visible(page.getByRole('dialog', { name: 'Entrar como árbitro' }));
  assert.equal(await page.locator('#session-invite').inputValue(), 'aB23Cd');
  assert.equal(new URL(page.url()).hash, '');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('Ruta de GitHub Pages simulada: recursos relativos y enlace de invitación.');
}

async function sharedFeatures(browser) {
  const adminContext = await browser.newContext();
  const refContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const secondRefContext = await browser.newContext();
  const [admin, ref, secondRef] = await Promise.all([adminContext.newPage(), refContext.newPage(), secondRefContext.newPage()]);
  const errors = [admin, ref, secondRef].map(errorsOn);
  await Promise.all([admin, ref, secondRef].map(page => page.goto(site)));
  const [reserved] = await Promise.all([
    admin.waitForResponse(response => response.url().endsWith('/api/sessions/create') && response.request().method() === 'POST'),
    newTournament(admin, 'Copa compartida')
  ]);
  assert.equal(reserved.status(), 200);
  const { code } = await reserved.json();
  assert.match(code, /^(?=.*[A-Z])(?=.*[0-9])[A-Z0-9]{6}$/);
  await menu(admin, 'Equipos');
  await addTeam(admin, 'Alfa');
  await addTeam(admin, 'Beta');
  await menu(admin, 'Códigos de árbitro');
  await matchText(admin.locator('.session-code'), new RegExp('^' + code + '$'));
  await admin.getByRole('button', { name: 'Ocultar código' }).click();
  await admin.getByRole('button', { name: 'Mostrar código' }).click();
  assert.equal(await admin.locator('.session-code').innerText(), code);
  await admin.getByRole('button', { name: 'Ver código QR' }).click();
  await visible(admin.getByRole('img', { name: /Código QR/ }));
  await join(ref, 'A'.repeat(6));
  await matchText(ref.locator('#sessions-status'), /no está disponible/);
  await ref.locator('#session-invite').fill(code.toLowerCase());
  await ref.getByRole('button', { name: 'Unirse al torneo' }).click();
  await visible(ref.locator('#bracket-area .match[role=button]'), 10000);
  await join(secondRef, code);
  await visible(secondRef.locator('#bracket-area .match[role=button]'), 10000);

  await ref.locator('#bracket-area .match[role=button]').click();
  assert.equal(await ref.locator('[data-save-score]').count(), 0);
  assert.equal(await ref.locator('[data-match-bestof]').count(), 0);
  await ref.locator('#close-match-modal').click();
  const referee = admin.locator('.session-member').filter({ hasText: 'Dani · #1' });
  await visible(admin.locator('.session-member').filter({ hasText: 'Dani · #2' }));
  const id = await referee.locator('option').first().getAttribute('value');
  await referee.locator('select').selectOption(id);
  await referee.getByRole('button', { name: 'Guardar asignaciones' }).click();
  await visible(ref.getByText('Asignado a ti', { exact: true }), 10000);
  await admin.locator('#sessions-dialog [data-close-session]').click();

  await refContext.setOffline(true);
  await admin.locator('#bracket-area .match[role=button]').click();
  await admin.locator('[data-match-bestof]').selectOption('3');
  await admin.locator('#close-match-modal').click();
  await refContext.setOffline(false);
  await visible(ref.locator('.match-kicker').filter({ hasText: /BO3/ }), 10000);
  await ref.locator('#bracket-area .match[role=button]').click();
  await ref.locator('[data-score-index="0"]').fill('2');
  await ref.locator('[data-score-index="1"]').fill('1');
  await ref.locator('[data-save-score]').click();
  await visible(admin.locator('.match-hint').filter({ hasText: /2 – 1/ }), 10000);
  await ref.reload();
  await visible(ref.locator('.match-hint').filter({ hasText: /2 – 1/ }), 10000);
  await ref.locator('#bracket-area .match[role=button]').click();
  assert.equal(await ref.locator('[data-save-score]').count(), 0);
  await admin.reload();
  await visible(admin.locator('.match-hint').filter({ hasText: /2 – 1/ }), 10000);
  await menu(admin, 'Códigos de árbitro');
  admin.once('dialog', dialog => dialog.accept());
  await referee.getByRole('button', { name: 'Expulsar' }).click();
  await visible(ref.getByRole('button', { name: /Unirse a una sesión/i }), 10000);
  assert.equal(await admin.locator('.session-code').innerText(), code);
  await visible(secondRef.locator('.match-hint').filter({ hasText: /2 – 1/ }), 10000);
  await join(ref, code);
  await matchText(ref.locator('#sessions-status'), /ha cerrado tu acceso/);
  admin.once('dialog', dialog => dialog.accept());
  await admin.getByRole('button', { name: 'Finalizar torneo' }).click();
  await visible(admin.getByText('La sesión ha finalizado.', { exact: true }));
  assert.deepEqual(errors.flat(), []);
  await Promise.all([adminContext.close(), refContext.close(), secondRefContext.close()]);
  console.log('Chromium: código automático y fijo, QR, contraseña en minúsculas, nombres repetidos, marcador y expulsión.');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    if (!process.argv.includes('--sessions-only')) {
      await localFeatures(browser);
      await pagesPaths(browser);
    }
    if (!process.argv.includes('--local-only')) await sharedFeatures(browser);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

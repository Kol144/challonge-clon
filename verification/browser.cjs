'use strict';

const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { chromium } = require('playwright-core');
const bracket = require('../tournament-bracket');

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
  if (name) await page.locator('#session-referee-name').fill(name);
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
  await page.getByLabel('Emparejamiento de las próximas rondas').selectOption('points');
  await page.getByRole('button', { name: 'Guardar reglas' }).click();
  await page.locator('[data-view=bracket]').click();
  await visible(page.locator('.match-preview').getByText('Por sortear'));
  await visible(page.locator('.bye-match').getByText('PASA DIRECTAMENTE'));
  assert.equal(await page.locator('#bracket-area .winner-crown').count(), 0);
  assert.equal(await page.locator('#bracket-area .team-score').count(), 0);
  await page.locator('[data-view=standings]').click();
  assert.deepEqual(await page.locator('.ranking tbody td:nth-child(3)').allTextContents(), ['0', '0', '0']);
  await page.locator('[data-view=bracket]').click();
  await page.locator('[data-match-index]').first().click();
  await page.locator('[data-match-bestof]').selectOption('1');
  await page.locator('[data-match-bestof]').selectOption('');
  assert.equal(await page.locator('[data-score-index="0"]').getAttribute('max'), '2');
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
  await menu(page, 'Opciones del torneo');
  assert.equal(await page.getByLabel('Emparejamiento de las próximas rondas').inputValue(), 'points');
  await page.getByLabel('Emparejamiento de las próximas rondas').selectOption('random');
  await page.getByRole('button', { name: 'Guardar reglas' }).click();
  assert.equal(await page.getByLabel('Emparejamiento de las próximas rondas').inputValue(), 'random');
  await page.locator('[data-view=bracket]').click();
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

async function bracketFeatures(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = errorsOn(page);
  const t = {
    id: 'cuadro-prueba', name: 'Copa de verificación', format: 'knockout', scoring: { bestOf: 3 },
    teams: ['Alfa', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta'].map((name, i) => ({
      id: 't' + i, name, players: ['Integrante ' + name], playerTags: []
    }))
  };
  bracket.prepareRounds(t);
  for (const [index] of t.rounds[0].matches.entries()) bracket.setScore(t, 0, index, 2, 1);
  bracket.advanceRound(t, 0);
  for (const [index] of t.rounds[1].matches.entries()) bracket.setScore(t, 1, index, 2, 0);
  bracket.advanceRound(t, 1);
  bracket.setScore(t, 2, 0, 0, 2);
  await page.addInitScript(seed => {
    if (localStorage.getItem('bracket-brawl-index')) return;
    localStorage.setItem('bracket-brawl-index', JSON.stringify([seed.id]));
    localStorage.setItem('bracket-brawl-tournament:' + seed.id, JSON.stringify(seed));
  }, t);
  await page.goto(site);
  await page.getByRole('button', { name: 'Abrir ' + t.name }).click();
  await visible(page.locator('.match').first());
  await visible(page.locator('.bronze-card .match-hint').filter({ hasText: /Pendiente/ }));
  assert.equal(await page.locator('.bracket-grid').getByText(/Integrante/).count(), 0);
  assert.equal(await page.getByText('Serie de la ronda').count(), 0);
  await page.waitForFunction(count => document.querySelectorAll('.bracket-lines path').length === count,
    bracket.connections(t).length);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => {
      const area = document.querySelector('#bracket-area');
      return area.scrollWidth <= area.clientWidth + 2 && area.scrollHeight <= area.clientHeight + 2 &&
        document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight + 2;
    });
    const [first, second] = await page.locator('#bracket-area .round h3').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().left));
    assert.ok(second > first);
    if (width === 390) {
      await page.getByRole('button', { name: 'Ampliar bracket' }).click();
      await page.waitForFunction(() => {
        const area = document.querySelector('#bracket-area');
        return area.scrollWidth > area.clientWidth;
      });
      await page.getByRole('button', { name: 'Ajustar', exact: true }).click();
    }
  }
  const exports = [
    ['Bracket SVG', 'bracket.svg', data => assert.match(data.toString(), /connection.*GRAN FINAL|GRAN FINAL.*connection/s)],
    ['Bracket PNG', 'bracket.png', data => {
      assert.equal(data.subarray(1, 4).toString(), 'PNG');
      assert.ok(data.readUInt32BE(16) > 1600);
    }],
    ['Clasificación PNG', 'clasificacion.png', data => assert.equal(data.subarray(1, 4).toString(), 'PNG')],
    ['Clasificación CSV', 'clasificacion.csv', data => assert.match(data.toString(), /Estado.*Campeón/s)],
    ['Resultados CSV', 'resultados.csv', data => assert.match(data.toString(), /GRAN FINAL.*"0","2"/s)],
    ['Copia de seguridad JSON', 'torneo.json', data => assert.equal(JSON.parse(data).rounds.length, t.rounds.length)]
  ];
  for (const [label, name, check] of exports) {
    const details = page.locator('.export-actions details');
    await details.locator('summary').click();
    const [download] = await Promise.all([page.waitForEvent('download'), details.getByRole('button', { name: label }).click()]);
    assert.equal(download.suggestedFilename(), name);
    check(await readFile(await download.path()));
  }
  await page.getByRole('button', { name: 'Simular este torneo' }).click();
  await visible(page.locator('#simulation-screen'));
  await page.getByRole('button', { name: 'Simular torneo completo' }).click();
  await visible(page.locator('#simulation-bracket .match-hint').filter({ hasText: /Finalizado/ }).first());
  await page.getByRole('button', { name: 'Reiniciar simulación' }).click();
  await visible(page.locator('#simulation-bracket .match').first());
  await visible(page.locator('#simulation-bracket .bronze-card .match-hint').filter({ hasText: /Pendiente/ }));
  await page.locator('#close-simulation').click();
  await visible(page.locator('#bracket-area .match').first());
  await visible(page.locator('#bracket-area .bronze-card .match-hint').filter({ hasText: /Pendiente/ }));
  await page.locator('#bracket-area [data-round-index="1"]').first().click();
  await page.locator('[data-score-index="1"]').fill('1');
  await page.locator('[data-save-score]').click();
  await visible(page.getByText('RESULTADOS ANTERIORES', { exact: true }));
  const other = page.locator('[data-winner-id]').nth(1);
  const [dialog] = await Promise.all([
    new Promise(resolve => page.once('dialog', async confirmation => {
      const message = confirmation.message();
      await confirmation.accept();
      resolve(message);
    })),
    other.click()
  ]);
  assert.match(dialog, /GRAN FINAL.*\(0–2\)/s);
  await page.locator('#close-match-modal').click();
  assert.equal(await page.locator('#bracket-area .champion').count(), 0);
  await visible(page.locator('#bracket-area .match').first());
  assert.equal(await page.locator('#bracket-area .match-hint').filter({ hasText: /Pendiente/ }).count(), 2);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('Chromium: cuadro a 390, 768 y 1440 px, corrección con historial, simulación y seis descargas válidas.');
}

async function sharedFeatures(browser) {
  const adminContext = await browser.newContext();
  const refContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const secondRefContext = await browser.newContext();
  const worker = process.env.BRACKET_TEST_WORKER;
  if (worker) for (const context of [adminContext, refContext, secondRefContext]) {
    await context.route(new URL('/api/sessions/**', site).href, async route => {
      const request = new URL(route.request().url());
      await route.fulfill({ response: await route.fetch({ url: new URL(request.pathname, worker).href }) });
    });
  }
  const [admin, ref, secondRef] = await Promise.all([adminContext.newPage(), refContext.newPage(), secondRefContext.newPage()]);
  const errors = [admin, ref, secondRef].map(errorsOn);
  await Promise.all([admin, ref, secondRef].map(page => page.goto(site)));
  const [reserved] = await Promise.all([
    admin.waitForResponse(response => response.url().endsWith('/api/sessions/create') && response.request().method() === 'POST'),
    newTournament(admin, 'Copa compartida')
  ]);
  assert.equal(reserved.status(), 200);
  const { code } = await reserved.json();
  const legacy = process.argv.includes('--allow-legacy-worker') && !/^\d{6}$/.test(code);
  assert.match(code, legacy ? /^[A-Z0-9]{6}$/ : /^\d{6}$/);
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
  await join(secondRef, code, '');
  await visible(secondRef.locator('#bracket-area .match[role=button]'), 10000);

  await ref.locator('#bracket-area .match[role=button]').click();
  assert.equal(await ref.locator('[data-save-score]').count(), 0);
  assert.equal(await ref.locator('[data-match-bestof]').count(), 0);
  await ref.locator('#close-match-modal').click();
  const referee = admin.locator('.session-member').filter({ hasText: 'Dani' });
  await visible(admin.locator('.session-member strong').getByText(legacy ? 'Árbitro' : 'Árbitro 2', { exact: true }));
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
  await ref.locator('.score-step-controls').nth(1).getByRole('button', { name: /Aumentar/ }).click();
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
  console.log('Chromium: código ' + (legacy ? 'alfanumérico del Worker anterior' : 'numérico') +
    ', QR, acceso sin nombre, permisos, marcador y expulsión.');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    if (!process.argv.includes('--sessions-only')) {
      await localFeatures(browser);
      await pagesPaths(browser);
      await bracketFeatures(browser);
    }
    if (!process.argv.includes('--local-only')) await sharedFeatures(browser);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

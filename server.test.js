'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createSiteServer } = require('./server');

const server = createSiteServer();

before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
});

function request(pathname, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: pathname, method: options.method || 'GET', headers: options.headers || {} }, res => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('el chequeo de salud responde y añade cabeceras de seguridad', async () => {
  const response = await request('/healthz');
  assert.equal(response.status, 200);
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['referrer-policy'], 'no-referrer');
});

test('retira la antigua ruta del proxy', async () => {
  const response = await request('/api/brawl-stars/players/2R20PL0UR');
  assert.equal(response.status, 404);
});

test('solo concede CORS al origen permitido', async () => {
  const allowed = await request('/healthz', { headers: { Origin: 'http://localhost:3000' } });
  assert.equal(allowed.headers['access-control-allow-origin'], 'http://localhost:3000');
  const denied = await request('/healthz', { headers: { Origin: 'https://evil.example' } });
  assert.equal(denied.headers['access-control-allow-origin'], undefined);
});

test('bloquea rutas fuera de assets', async () => {
  assert.equal((await request('/assets/../server.js')).status, 404);
  assert.equal((await request('/assets/%2e%2e/server.js')).status, 404);
});

test('rechaza métodos distintos de GET', async () => {
  assert.equal((await request('/api/brawl-stars/players/2R20PL0UR', { method: 'POST' })).status, 404);
});

test('sirve los módulos, el cliente de sesiones y los estilos con sus MIME correctos', async () => {
  for (const path of ['/bracket-app.js', '/tournament-sessions.js', '/tournament-simulation.js',
    '/sessions-config.js', '/assets/vendor/qrcode-2.0.4.js', '/assets/vendor/supabase-2.120.0.js']) {
    const response = await request(path);
    assert.equal(response.status, 200);
    assert.match(response.headers['content-type'], /^text\/javascript/);
  }
  assert.match((await request('/tournament-extras.css')).headers['content-type'], /^text\/css/);
});

test('la lista de rutas públicas excluye las migraciones y herramientas de verificación', async () => {
  for (const path of ['/supabase/migrations/202612020003_private_tournaments.sql',
    '/verification/sessions-api.cjs', '/assets/vendor/../server.js']) {
    assert.equal((await request(path)).status, 404);
  }
});

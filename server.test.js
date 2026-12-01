'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createProxyServer } = require('./server');

const server = createProxyServer();
let base;

before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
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

test('exige el token en cada petición', async () => {
  const response = await request('/api/brawl-stars/players/2R20PL0UR');
  assert.equal(response.status, 401);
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

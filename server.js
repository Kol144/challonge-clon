'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
const siteFiles = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/team-import.js', 'team-import.js'],
  ['/brawl-connection.js', 'brawl-connection.js'], ['/brawl-stars.js', 'brawl-stars.js'],
  ['/tournament-bracket.js', 'tournament-bracket.js'], ['/tournament-sessions.js', 'tournament-sessions.js'],
  ['/tournament-simulation.js', 'tournament-simulation.js'], ['/sessions-config.js', 'sessions-config.js'],
  ['/bracket-app.js', 'bracket-app.js'], ['/tournament-extras.css', 'tournament-extras.css']
]);
const textTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8'
};
const localBrowserKey = process.env.BRACKET_LOCAL_PUBLIC_KEY;
const localConfig = /^[a-zA-Z0-9._-]+$/.test(localBrowserKey || '') &&
  (localBrowserKey.startsWith('sb_publishable_') || isAnonymousKey(localBrowserKey))
  ? JSON.stringify({ url: 'http://127.0.0.1:54321', key: localBrowserKey })
  : null;

function isAnonymousKey(key) {
  try {
    return JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'anon';
  } catch {
    return false;
  }
}

function allowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || process.env.ALLOWED_ORIGIN || 'http://localhost:3000,http://localhost:8000,http://127.0.0.1:8000')
    .split(',').map(origin => origin.trim()).filter(Boolean);
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  const headers = {
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin'
  };
  if (origin && allowedOrigins().includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'SAMEORIGIN'
  };
}

function send(req, res, status, body) {
  res.writeHead(status, { ...securityHeaders(), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders(req) });
  res.end(JSON.stringify(body));
}

function serveFile(req, res, file, contentType, cacheControl) {
  res.writeHead(200, { ...securityHeaders(), 'Content-Type': contentType, 'Cache-Control': cacheControl });
  const stream = fs.createReadStream(path.join(__dirname, file));
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

async function handleRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...securityHeaders(), ...corsHeaders(req) });
    return res.end();
  }
  if (req.method === 'GET' && req.url === '/healthz') return send(req, res, 200, { ok: true });
  if (req.method === 'GET' && req.url === '/sessions-config.js' && localConfig) {
    res.writeHead(200, {
      ...securityHeaders(), 'Content-Type': textTypes['.js'], 'Cache-Control': 'no-store'
    });
    return res.end('globalThis.BracketSessionsConfig = Object.freeze(' + localConfig + ');');
  }
  const file = siteFiles.get(req.url);
  if (req.method === 'GET' && file) {
    return serveFile(req, res, file, textTypes[path.extname(file)], 'no-cache');
  }
  if (req.method === 'GET' && req.url?.startsWith('/assets/')) {
    let assetPath;
    try { assetPath = path.resolve(__dirname, `.${decodeURIComponent(new URL(req.url, 'http://localhost').pathname)}`); }
    catch { return send(req, res, 400, { code: 'INVALID_ASSET_PATH', message: 'La ruta del recurso no es válida.' }); }
    const assetRoot = path.resolve(__dirname, 'assets') + path.sep;
    if (!assetPath.startsWith(assetRoot)) return send(req, res, 404, { code: 'NOT_FOUND', message: 'Recurso no encontrado.' });
    const contentTypes = { '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.json': 'application/json; charset=utf-8', '.otf': 'font/otf', '.png': 'image/png' };
    const isVendorScript = ['supabase-2.120.0.js', 'qrcode-2.0.4.js']
      .some(name => assetPath === path.join(assetRoot, 'vendor', name));
    const contentType = isVendorScript ? textTypes['.js'] : contentTypes[path.extname(assetPath).toLowerCase()];
    if (!contentType) return send(req, res, 404, { code: 'NOT_FOUND', message: 'Recurso no encontrado.' });
    try {
      const file = await fs.promises.realpath(assetPath);
      const realRoot = await fs.promises.realpath(assetRoot);
      if (!file.startsWith(realRoot + path.sep) || !(await fs.promises.stat(file)).isFile()) throw new Error('Invalid asset');
      const stream = fs.createReadStream(file);
      stream.on('error', () => res.destroy());
      res.writeHead(200, { ...securityHeaders(), 'Content-Type': contentType, 'Cache-Control': 'public, max-age=3600' });
      stream.pipe(res);
    } catch {
      return send(req, res, 404, { code: 'NOT_FOUND', message: 'Recurso no encontrado.' });
    }
    return;
  }
  return send(req, res, 404, { code: 'NOT_FOUND', message: 'Ruta no encontrada.' });
}

function createSiteServer() {
  return http.createServer(handleRequest);
}

if (require.main === module) {
  createSiteServer().listen(PORT, '0.0.0.0', () => console.log(`Bracket Brawl escuchando en el puerto ${PORT}`));
}

module.exports = { createSiteServer };

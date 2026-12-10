'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createSessionApi } = require('./session-server');

const PORT = Number(process.env.PORT || 3000);
const siteFiles = new Map([
  ...['bracket.css','manifest.webmanifest','sw.js','pwa.js','offline-assets.js','tournament-data.js','tournament-library.js','competition-rules.js','tournament-options.js','free-for-all.js'].map(file => ['/' + file, file]),
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/team-import.js', 'team-import.js'],
  ['/brawl-connection.js', 'brawl-connection.js'], ['/brawl-stars.js', 'brawl-stars.js'],
  ['/tournament-bracket.js', 'tournament-bracket.js'], ['/tournament-sessions.js', 'tournament-sessions.js'],
  ['/tournament-simulation.js', 'tournament-simulation.js'], ['/tournament-export.js', 'tournament-export.js'], ['/sessions-config.js', 'sessions-config.js'],
  ['/bracket-app.js', 'bracket-app.js'], ['/tournament-extras.css', 'tournament-extras.css']
]);
const textTypes = {
  '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8'
};
function allowedOrigins() {
  return (process.env.ALLOWED_ORIGINS || process.env.ALLOWED_ORIGIN || 'http://localhost:3000,http://localhost:8000,http://127.0.0.1:8000')
    .split(',').map(origin => origin.trim()).filter(Boolean);
}

function corsHeaders(req) {
  const session = req.url?.startsWith('/api/sessions/');
  const origin = req.headers.origin;
  const headers = {
    'Access-Control-Allow-Methods': session ? 'POST, OPTIONS' : 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin'
  };
  if (origin && (allowedOrigins().includes(origin) || (session && sameOrigin(req, origin)))) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function sameOrigin(req, origin) {
  return origin === 'http://' + req.headers.host || origin === 'https://' + req.headers.host;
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

async function handleRequest(req, res, sessionApi) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...securityHeaders(), ...corsHeaders(req) });
    return res.end();
  }
  if (req.method === 'GET' && req.url === '/healthz') return send(req, res, 200, { ok: true });
  const sessionAction = /^\/api\/sessions\/(capabilities|create|join|recover|read|manage|save|result)$/.exec(req.url);
  if (sessionAction) {
    const origin = req.headers.origin;
    if (origin && !corsHeaders(req)['Access-Control-Allow-Origin']) {
      return send(req, res, 403, { message: 'El servidor no acepta solicitudes desde este sitio.' });
    }
    const { status, body } = await sessionApi(sessionAction[1], req);
    return send(req, res, status, body);
  }
  const publicPath = req.url.split('?')[0].replace(/^\/challonge-clon\//, '/');
  const file = siteFiles.get(publicPath);
  if (req.method === 'GET' && file) {
    return serveFile(req, res, file, textTypes[path.extname(file)], 'no-cache');
  }
  if (req.method === 'GET' && publicPath.startsWith('/assets/')) {
    let assetPath;
    try { assetPath = path.resolve(__dirname, `.${decodeURIComponent(new URL(publicPath, 'http://localhost').pathname)}`); }
    catch { return send(req, res, 400, { code: 'INVALID_ASSET_PATH', message: 'La ruta del recurso no es válida.' }); }
    const assetRoot = path.resolve(__dirname, 'assets') + path.sep;
    if (!assetPath.startsWith(assetRoot)) return send(req, res, 404, { code: 'NOT_FOUND', message: 'Recurso no encontrado.' });
    const contentTypes = { '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.json': 'application/json; charset=utf-8', '.ttf': 'font/ttf', '.otf': 'font/otf', '.png': 'image/png' };
    const isVendorScript = ['qrcode-2.0.4.js', 'xlsx-0.20.3.min.js'].some(name => assetPath === path.join(assetRoot, 'vendor', name));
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

function createSiteServer({ sessionDirectory, now } = {}) {
  const sessionApi = createSessionApi({ directory: sessionDirectory, now });
  return http.createServer({ requestTimeout: 30000 }, (req, res) => handleRequest(req, res, sessionApi));
}

if (require.main === module) {
  const sessionDirectory = process.env.BRACKET_SESSION_DIR || path.join(__dirname, '.bracket-sessions');
  createSiteServer({ sessionDirectory }).listen(PORT, '0.0.0.0', () => console.log(`Bracket Brawl escuchando en el puerto ${PORT}`));
}

module.exports = { createSiteServer };

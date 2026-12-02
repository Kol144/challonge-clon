'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 3000);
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
  fs.createReadStream(path.join(__dirname, file)).pipe(res);
}

async function handleRequest(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { ...securityHeaders(), ...corsHeaders(req) });
    return res.end();
  }
  if (req.method === 'GET' && req.url === '/healthz') return send(req, res, 200, { ok: true });
  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html' || req.url === '/team-import.js' || req.url === '/brawl-connection.js' || req.url === '/brawl-stars.js' || req.url === '/tournament-bracket.js')) {
    const file = req.url === '/team-import.js' ? 'team-import.js' : req.url === '/brawl-connection.js' ? 'brawl-connection.js' : req.url === '/brawl-stars.js' ? 'brawl-stars.js' : req.url === '/tournament-bracket.js' ? 'tournament-bracket.js' : 'index.html';
    const contentType = file.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8';
    return serveFile(req, res, file, contentType, 'no-cache');
  }
  if (req.method === 'GET' && req.url?.startsWith('/assets/')) {
    let assetPath;
    try { assetPath = path.resolve(__dirname, `.${decodeURIComponent(new URL(req.url, 'http://localhost').pathname)}`); }
    catch { return send(req, res, 400, { code: 'INVALID_ASSET_PATH', message: 'La ruta del recurso no es válida.' }); }
    const assetRoot = path.resolve(__dirname, 'assets') + path.sep;
    if (!assetPath.toLowerCase().startsWith(assetRoot.toLowerCase())) return send(req, res, 404, { code: 'NOT_FOUND', message: 'Recurso no encontrado.' });
    const contentTypes = { '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.json': 'application/json; charset=utf-8', '.otf': 'font/otf', '.png': 'image/png' };
    const contentType = contentTypes[path.extname(assetPath).toLowerCase()];
    if (!contentType) return send(req, res, 404, { code: 'NOT_FOUND', message: 'Recurso no encontrado.' });
    return fs.stat(assetPath, (error, stat) => {
      if (error || !stat.isFile()) return send(req, res, 404, { code: 'NOT_FOUND', message: 'Recurso no encontrado.' });
      res.writeHead(200, { ...securityHeaders(), 'Content-Type': contentType, 'Cache-Control': 'public, max-age=3600' });
      fs.createReadStream(assetPath).pipe(res);
    });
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

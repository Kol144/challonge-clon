'use strict';
importScripts('./offline-assets.js');
const { assets, version } = self.BRACKET_OFFLINE;
const scope = self.registration.scope;
const prefix = 'bracket-brawl:' + new URL(scope).pathname + ':';
const cacheName = prefix + version;
const paths = new Set(Object.keys(assets).map(path => new URL(path, scope).href));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await Promise.all(Object.entries(assets).map(async ([path, expected]) => {
        const url = new URL(path, scope);
        const response = await fetch(url, { cache: 'reload', credentials: 'omit', redirect: 'error' });
        if (!response.ok) throw new Error('Recurso no disponible');
        const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
        const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        if (actual !== expected) throw new Error('Actualización incompleta');
        await cache.put(url, response);
      }));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization')) return;
  const url = new URL(request.url);
  if (url.search) return;
  url.hash = '';
  const key = request.mode === 'navigate' && url.href === scope ? new URL('index.html', scope).href : url.href;
  if (!paths.has(key)) return;
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(key)) || fetch(request)));
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('el manifiesto offline corresponde a los recursos actuales y excluye las rutas privadas', () => {
  assert.equal(fs.readFileSync('offline-assets.js', 'utf8'), require('./scripts/offline-assets.cjs'));
  const listeners = {};
  const scope = 'https://example.test/challonge-clon/';
  const self = { registration: { scope }, addEventListener: (key, fn) => { listeners[key] = fn; } };
  const ctx = vm.createContext({ self, URL, importScripts() {}, caches: { open: async () => ({ match: async key => key }) } });
  for (const script of ['offline-assets.js','sw.js']) vm.runInContext(fs.readFileSync(script, 'utf8'), ctx);
  const run = async (path, method, headers = {}, mode = 'cors') => {
    let result;
    listeners.fetch({ request: { url: new URL(path, scope).href, method, headers: new Headers(headers), mode },
      respondWith: response => { result = response; } });
    return result;
  };
  return (async () => {
    assert.equal(await run('./','GET',{},'navigate'), scope + 'index.html');
    for (const path of ['api/sessions/read','index.html?token=x','../other/index.html']) assert.equal(await run(path,'GET'), undefined);
    assert.equal(await run('index.html','GET',{ Authorization:'Bearer x' }), undefined);
    assert.equal(await run('./','POST'), undefined);
  })();
});

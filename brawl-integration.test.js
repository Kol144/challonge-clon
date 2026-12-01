'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const api = require('./brawl-stars');
const bracket = require('./tournament-bracket');

const tag = '#8PJRRG2C';
const second = '#PCPRPJV';
const origin = 'https://kol144.github.io';
const project = 'https://supabase.example';
const publicKey = 'sb_publishable_simulated';
const jwt = 'simulated.session.signature';
const headers = { origin, 'content-type': 'application/json', apikey: publicKey, authorization: 'Bearer ' + jwt };
const makeRequest = (body, options = {}) => new Request(project + '/functions/v1/brawl-api', {
  method: 'POST', headers, body: JSON.stringify(body), ...options
});

test('GitHub Pages: inline script parses and public adapter is present', () => {
  const html = fs.readFileSync('index.html', 'utf8');
  for (const [, body] of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) new vm.Script(body);
  for (const [, src] of html.matchAll(/<script src="\.\/([^"]+)"/g)) assert.ok(fs.existsSync(src), src);
  assert.match(html, /brawl-connection\.js/);
  assert.doesNotMatch(html, /api-token|localhost|service_role|sb_secret_/);
});

test('simulated Edge authentication, CORS, validation, profile, history and failures', async () => {
  const { createHandler } = await import('./supabase/functions/brawl-api/handler.mjs');
  let auth = 'ok';
  let upstreamStatus = 200;
  let quotaStatus = 200;
  let upstreamCalls = 0;
  let drop = false;
  const handler = createHandler({
    origin, token: 'server-only', projectUrl: project,
    fetcher: async (url, opts) => {
      if (url.startsWith(project)) {
        assert.equal(opts.headers.Authorization, 'Bearer ' + jwt);
        return Response.json(auth, { status: quotaStatus });
      }
      upstreamCalls++;
      assert.ok(url.startsWith('https://bsproxy.royaleapi.dev/v1/players/%23'));
      assert.equal(opts.headers.Authorization, 'Bearer server-only');
      if (drop) throw new TypeError('network down');
      return Response.json(url.endsWith('/battlelog') ? { items: [] } : { name: 'Jugador simulado', trophies: 123 },
        { status: upstreamStatus });
    }
  });
  const request = (value = tag, type = 'profile', options) => handler(makeRequest({ tag: value, type }, options));
  assert.equal((await handler(new Request(project, { method: 'OPTIONS', headers: { origin } }))).headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal((await request(tag, 'profile', { headers: { ...headers, origin: 'https://other.invalid' } })).status, 403);
  assert.equal((await request(tag, 'profile', { headers: { ...headers, authorization: '' } })).status, 401);
  assert.equal((await request('#BAD')).status, 400);
  assert.equal((await request(tag, 'clubs')).status, 400);
  auth = 'forbidden';
  assert.equal((await request()).status, 403);
  assert.equal(upstreamCalls, 0);
  auth = 'ok';
  const profiles = await Promise.all([request(), request()]);
  assert.equal(profiles[0].status, 200);
  assert.equal((await profiles[1].json()).name, 'Jugador simulado');
  assert.equal(upstreamCalls, 1);
  assert.deepEqual(await (await request(tag, 'battlelog')).json(), { items: [] });
  auth = 'minute';
  assert.equal((await request()).status, 429);
  auth = 'ok';
  quotaStatus = 500;
  assert.equal((await request()).status, 500);
  quotaStatus = 401;
  assert.equal((await request()).status, 401);
  quotaStatus = 200;
  upstreamStatus = 404;
  assert.equal((await request(second)).status, 404);
  upstreamStatus = 200;
  drop = true;
  assert.equal((await request(second)).status, 502);
  drop = false;
  assert.equal((await request(second)).status, 200);
});

function sample(time, extra = {}) {
  const groups = [[{ tag, brawler: 'COLT' }], [{ tag: second, brawler: 'SHELLY' }]];
  return { battleTime: time, type: 'friendly', mode: 'brawlBall', map: 'Field', teams: groups, ...extra };
}

test('simulated reports deduplicate across teams, retain perspective and only count eligible games once', () => {
  const one = { id: 'one', playerTags: [tag] };
  const two = { id: 'two', playerTags: [second] };
  const match = { teamIds: [one.id, two.id], apiStartedAt: '2026-12-02T10:01:00Z', apiMap: 'Field', apiMode: 'brawlBall', scores: [null, null] };
  const time = '20261202T100200.000Z';
  const first = sample(time, { playerTag: tag, result: 'victory' });
  const view2 = { ...first, teams: [...first.teams].reverse(), playerTag: second, result: 'defeat' };
  const prior = sample('20261202T100000.000Z');
  const external = sample('20261202T100300.000Z', { type: 'soloRanked' });
  const mismatchedMap = sample('20261202T100400.000Z', { map: 'Another' });
  const wrongRoster = sample('20261202T100500.000Z', { teams: [[{ tag }], [{ tag: '#PPY' }]] });
  const battles = api.mergeBattles([prior, first, view2, external, mismatchedMap, wrongRoster]);
  assert.equal(battles.length, 5);
  assert.equal(api.battleReports(battles.find(item => item.battleTime === time)).length, 2);
  const event = { startedAt: '2026-12-02T09:59:00Z', teams: [one, two], rounds: [{ matches: [match] }], apiBattles: battles };
  const candidates = bracket.battleCandidates(event, match, api);
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].winnerId, one.id);
  assert.equal(bracket.recordApiBattle(event, 0, 0, candidates[0].key, api), true);
  assert.equal(bracket.recordApiBattle(event, 0, 0, candidates[0].key, api), false);
  assert.deepEqual(match.scores, [null, null]);
  assert.equal(bracket.setWinner(event, 0, 0, two.id), true);
});

test('simulated client session posts only the publishable key and JWT, coalesces requests and recovers after offline', async () => {
  let profileCalls = 0;
  let offline = false;
  const stored = new Map();
  const context = {
    Response, AbortSignal, Date, Number, Map, Promise,
    localStorage: { getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value) },
    fetch: async (url, options) => {
      assert.ok(url.startsWith('https://idypfbtaplzykcnftosz.supabase.co/'));
      assert.equal(options.headers.apikey, publicKey);
      if (url.includes('/auth/v1/token')) return Response.json({ access_token: jwt, refresh_token: 'refresh-only', expires_in: 3600 });
      assert.equal(options.headers.Authorization, 'Bearer ' + jwt);
      assert.equal(options.method, 'POST');
      if (url.includes('/auth/v1/logout')) return Response.json({});
      assert.deepEqual(JSON.parse(options.body), { tag, type: 'profile' });
      profileCalls++;
      if (offline) throw new TypeError('offline');
      return Response.json({ name: 'Jugador simulado' });
    }
  };
  vm.runInNewContext(fs.readFileSync('brawl-connection.js', 'utf8'), context);
  const conn = context.BrawlConnection;
  await assert.rejects(conn.signIn('sb_secret_simulated', 'login@example.invalid', 'test'), /clave pública/);
  await assert.rejects(conn.request(tag.slice(1), 'profile'), /inicia sesión/);
  await conn.signIn(publicKey, 'login@example.invalid', 'test');
  offline = true;
  await assert.rejects(conn.request(tag.slice(1), 'profile'), /Sin conexión/);
  offline = false;
  const values = await Promise.all([conn.request(tag.slice(1), 'profile'), conn.request(tag.slice(1), 'profile')]);
  assert.equal(values[0].name, 'Jugador simulado');
  assert.equal(profileCalls, 2);
  assert.deepEqual([...stored.values()], [publicKey]);
  await conn.signOut();
  await assert.rejects(conn.request(tag.slice(1), 'profile'), /inicia sesión/);
});

test('simulated valid history returns normalized data without error', async () => {
  const result = await api.loadPlayerBattleLog(tag, { request: async (normalized, type) => {
    assert.equal(normalized, tag.slice(1));
    assert.equal(type, 'battlelog');
    return { items: [{ battleTime: '20261202T100200.000Z', battle: { teams: [[{ tag }], [{ tag: second }]] } }] };
  } });
  assert.equal(result.length, 1);
  assert.equal(result[0].participants.length, 2);
});

test('simulated tournament and team forms save validated tags and reject duplicates', async () => {
  const html = fs.readFileSync('index.html', 'utf8');
  const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(match => match[1]).find(body => body.trim());
  const elements = new Map(), storage = new Map();
  function element(selector) {
    if (!elements.has(selector)) {
      const classes = new Set();
      elements.set(selector, {
        id: selector.slice(1), value: '', dataset: {}, addEventListener() {},
        querySelector: element, querySelectorAll: () => [], prepend() {},
        classList: {
          add: name => classes.add(name), remove: name => classes.delete(name),
          contains: name => classes.has(name),
          toggle: (name, yes) => yes ? classes.add(name) : classes.delete(name)
        }
      });
    }
    return elements.get(selector);
  }
  const fields = ['#player-one-tag', '#player-two-tag', '#player-three-tag'].map(element);
  const document = {
    querySelector: element, getElementById: id => element('#' + id),
    querySelectorAll: selector => selector === '.player-tag-input' ? fields : [],
    addEventListener() {}, createElement: () => ({})
  };
  vm.runInNewContext(script, {
    document, window: { addEventListener() {} }, setTimeout() {}, clearInterval() {},
    requestAnimationFrame() {},
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    BrawlConnection: { signedIn: () => false },
    BrawlStarsData: { ...api, loadPlayer: async tag => ({ name: 'Jugador ' + tag, trophies: 123, icon: { id: 1 } }) },
    TournamentBracket: { ...bracket, render() {} }
  });
  const submit = selector => element(selector).onsubmit({ preventDefault() {}, currentTarget: element(selector) });
  element('#tournament-name').value = 'Copa';
  await submit('#new-form');
  const current = () => JSON.parse([...storage].find(([key]) => key.startsWith('bracket-brawl-tournament:'))[1]);
  assert.equal(current().name, 'Copa');
  element('#team-name').value = 'Equipo A';
  fields.forEach((input, index) => { input.value = [tag, second, '#PPY'][index]; });
  await submit('#team-form');
  assert.deepEqual(current().teams[0].playerTags, [tag, second, '#PPY']);
  assert.match(element('#player-one-status').textContent, /123 trofeos/);
  element('#team-modal').classList.remove('hidden');
  element('#team-name').value = 'Equipo B';
  fields.forEach((input, index) => { input.value = [tag, '#LLQ', '#RRJ'][index]; });
  await submit('#team-form');
  assert.equal(current().teams.length, 1);
  assert.match(element('#toast').textContent, /ya está inscrito/);
});

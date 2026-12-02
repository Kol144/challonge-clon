'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { mkdtemp, readdir, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createSiteServer } = require('./server');

async function serve(t, options) {
  const server = createSiteServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  const base = 'http://127.0.0.1:' + server.address().port;
  return async (action, token, body, origin) => {
    const response = await fetch(base + '/api/sessions/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, ...(origin && { Origin: origin }) },
      body: JSON.stringify(body)
    });
    return { status: response.status, data: await response.json() };
  };
}

const key = (bytes = 32) => randomBytes(bytes).toString('hex');
const snapshot = {
  id: 'torneo-1', name: 'Copa privada', scoring: { bestOf: 3 },
  teams: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }, { id: 'd', name: 'D' }],
  rounds: [{ name: 'Semifinal', matches: [
    { id: 'match-1', teamIds: ['a', 'b'], scores: [null, null] },
    { id: 'match-2', teamIds: ['c', 'd'], scores: [null, null] }
  ] }]
};

async function generate(api, owner, room) {
  const created = await api('create', owner, { room, snapshot });
  assert.equal(created.status, 200);
  assert.match(created.data.code, /^\d{6}$/);
  return created.data;
}

test('el PIN da acceso de árbitro y el servidor protege los permisos y las revisiones', async t => {
  const api = await serve(t);
  const owner = key(), referee = key(), outsider = key(), room = key(16);
  const { code } = await generate(api, owner, room);
  const otherRoom = key(16);
  const other = await generate(api, owner, otherRoom);
  assert.notEqual(other.code, code);
  const retry = await api('create', owner, { room, snapshot: { ...snapshot, name: 'No sobreescribir' } });
  assert.equal(retry.data.state.name, snapshot.name);
  assert.equal(retry.data.code, code);
  assert.equal((await api('create', outsider, { room, snapshot })).status, 403);
  assert.equal((await api('join', referee, { code: 'ABC123' })).status, 400);
  const wrong = ['000000', '000001', '000002'].find(pin => pin !== code && pin !== other.code);
  assert.equal((await api('join', referee, { code: wrong })).status, 404);
  const joined = await api('join', referee, { code });
  assert.equal(joined.data.id, room);
  assert.equal(joined.data.role, 'referee');
  assert.equal(joined.data.code, undefined);
  assert.equal(joined.data.owner, undefined);
  assert.equal((await api('read', referee, { room: otherRoom })).status, 403);
  assert.equal((await api('manage', referee, { room, action: 'rotate' })).status, 403);
  assert.equal((await api('save', referee, { room, expected: 0, snapshot })).status, 403);

  const read = await api('read', owner, { room, knownRevision: 0 });
  assert.equal(read.data.state, undefined);
  assert.equal(read.data.referees[0].online, true);
  assert.equal(read.data.referees[0].name, 'Árbitro 1');
  assert.equal(read.data.referees[0].credential, undefined);
  const member = read.data.referees[0].id;
  const result = values => api('result', referee, { room, matchId: 'match-1', expected: 0, ...values });
  assert.equal((await result({ first: 2, second: 0 })).status, 403);
  assert.equal((await api('manage', owner, { room, action: 'assign', referee: member, matches: ['inexistente'] })).status, 400);
  assert.equal((await api('manage', owner, { room, action: 'assign', referee: member, matches: ['match-1'] })).status, 200);
  assert.equal((await result({ first: 3, second: 0 })).status, 400);
  const results = await Promise.all([result({ first: 2, second: 1 }), result({ first: 0, second: 2 })]);
  assert.deepEqual(results.map(item => item.status).sort(), [200, 409]);
  const saved = await api('read', owner, { room, knownRevision: 0 });
  assert.equal(saved.data.revision, 1);
  assert.ok(saved.data.state.rounds[0].matches[0].winnerId);
  assert.equal((await api('result', referee, { room, matchId: 'match-1', expected: 1, first: 2, second: 0 })).status, 409);
});

test('la rotación, expulsión, caducidad y cierre invalidan el código anterior', async t => {
  let now = 10000000;
  const api = await serve(t, { now: () => now });
  const owner = key(), referee = key(), room = key(16);
  const { code } = await generate(api, owner, room);
  const joinWith = (pin, token = referee) => api('join', token, { code: pin });
  const manage = (action, fields) => api('manage', owner, { room, action, ...fields });
  await manage('lock');
  assert.equal((await joinWith(code)).status, 404);
  await manage('unlock');
  assert.equal((await joinWith(code)).status, 200);
  const rotated = (await manage('rotate')).data;
  assert.notEqual(rotated.code, code);
  assert.equal((await joinWith(code, key())).status, 404);
  assert.equal((await api('read', referee, { room })).status, 200);

  const expelled = (await manage('revoke', { referee: rotated.referees[0].id })).data;
  assert.notEqual(expelled.code, rotated.code);
  assert.equal((await api('read', referee, { room })).status, 403);
  assert.equal((await joinWith(rotated.code, key())).status, 404);
  now = expelled.codeExpiresAt + 1;
  assert.equal((await joinWith(expelled.code, key())).status, 404);
  const renewed = (await manage('rotate')).data;
  assert.notEqual(renewed.code, expelled.code);
  const accepted = key();
  assert.equal((await joinWith(renewed.code, accepted)).status, 200);
  assert.equal((await api('read', owner, { room })).data.referees[0].name, 'Árbitro 2');
  assert.equal((await manage('finish')).data.code, null);
  assert.equal((await joinWith(renewed.code, key())).status, 404);
  assert.equal((await api('read', accepted, { room })).data.finished, true);
});

test('el servidor limita los intentos y rechaza solicitudes de otros orígenes', async t => {
  const api = await serve(t);
  const owner = key(), room = key(16);
  const { code } = await generate(api, owner, room);
  assert.equal((await api('create', owner, { room, snapshot }, 'https://otro.example')).status, 403);
  const wrong = code === '000000' ? '000001' : '000000';
  for (let attempt = 0; attempt < 20; attempt++) {
    assert.equal((await api('join', key(), { code: wrong })).status, 404);
  }
  assert.equal((await api('join', key(), { code })).status, 429);
});

test('el organizador conserva el torneo y su acceso tras reiniciar el servidor', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'bracket-pin-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const api = await serve(t, { sessionDirectory: directory });
  const owner = key(), room = key(16);
  const { code } = await generate(api, owner, room);
  const files = await readdir(directory);
  assert.deepEqual(files, [room + '.json']);
  assert.ok(!(await readFile(join(directory, files[0]), 'utf8')).includes(owner));
  const restarted = await serve(t, { sessionDirectory: directory });
  const restored = await restarted('read', owner, { room });
  assert.equal(restored.data.state.name, snapshot.name);
  assert.equal(restored.data.code, code);
});

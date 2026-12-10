'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomBytes } = require('node:crypto');
const { mkdtemp, readdir, readFile, rm, writeFile } = require('node:fs/promises');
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

test('el PIN da acceso de árbitro y se protegen los permisos y las revisiones', async t => {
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
  assert.equal((await api('join', referee, { code })).status, 200);
  assert.equal((await api('read', owner, { room })).data.referees[0].name, 'Árbitro 1');
  assert.equal((await api('join', referee, { code, name: '   ' })).status, 200);
  assert.equal((await api('join', referee, { code: 'A-BC123', name: 'Dani' })).status, 400);
  const wrong = ['A2AAAA', 'A3AAAA', 'A4AAAA'].find(password => password !== code && password !== other.code);
  assert.equal((await api('join', referee, { code: wrong, name: 'Dani' })).status, 404);
  const joined = await api('join', referee, { code: code.toLowerCase(), name: '  Dani  ' });
  assert.equal(joined.data.id, room);
  assert.equal(joined.data.role, 'referee');
  assert.equal(joined.data.code, undefined);
  assert.equal(joined.data.owner, undefined);
  assert.equal((await api('read', referee, { room: otherRoom })).status, 403);
  assert.equal((await api('manage', referee, { room, action: 'lock' })).status, 403);
  assert.equal((await api('save', referee, { room, expected: 0, snapshot })).status, 403);

  const read = await api('read', owner, { room, knownRevision: 0 });
  assert.equal(read.data.state, undefined);
  assert.equal(read.data.referees[0].online, true);
  assert.equal(read.data.referees[0].name, 'Dani');
  assert.equal(read.data.referees[0].credential, undefined);
  const member = read.data.referees[0].id;
  const result = values => api('result', referee, { room, matchId: 'match-1', expected: 0, ...values });
  assert.equal((await result({ first: 2, second: 0 })).status, 403);
  assert.equal((await api('manage', owner, { room, action: 'assign', referee: member, matches: ['inexistente'] })).status, 400);
  assert.equal((await api('manage', owner, { room, action: 'assign', referee: member, matches: ['match-1'] })).status, 200);
  assert.equal((await result({ first: 3, second: 0 })).status, 400);
  assert.equal((await result({ first: 1, second: 0 })).status, 400);
  const results = await Promise.all([result({ first: 2, second: 1 }), result({ first: 0, second: 2 })]);
  assert.deepEqual(results.map(item => item.status).sort(), [200, 409]);
  const saved = await api('read', owner, { room, knownRevision: 0 });
  assert.equal(saved.data.revision, 1);
  assert.ok(saved.data.state.rounds[0].matches[0].winnerId);
  assert.equal((await api('result', referee, { room, matchId: 'match-1', expected: 1, first: 2, second: 0 })).status, 409);
});

test('el código es fijo y la expulsión revoca solo al árbitro seleccionado aunque tenga el mismo nombre', async t => {
  let now = 10000000;
  const api = await serve(t, { now: () => now });
  const owner = key(), referee = key(), secondReferee = key(), room = key(16);
  const { code } = await generate(api, owner, room);
  const joinWith = (token = referee) => api('join', token, { code, name: 'Dani' });
  const manage = (action, fields) => api('manage', owner, { room, action, ...fields });
  now += 3 * 60 * 60 * 1000;
  assert.equal((await api('read', owner, { room })).data.code, code);
  await manage('lock');
  assert.equal((await joinWith()).status, 404);
  await manage('unlock');
  assert.equal((await joinWith()).status, 200);
  assert.equal((await joinWith(secondReferee)).status, 200);
  const { referees } = (await api('read', owner, { room })).data;
  assert.deepEqual(referees.map(({ name, number }) => [name, number]), [['Dani', 1], ['Dani', 2]]);
  assert.notEqual(referees[0].id, referees[1].id);
  await manage('assign', { referee: referees[0].id, matches: ['match-1'] });
  const expelled = (await manage('revoke', { referee: referees[0].id })).data;
  assert.equal(expelled.code, code);
  assert.deepEqual(expelled.referees.map(({ id }) => id), [referees[1].id]);
  assert.equal((await api('read', referee, { room })).status, 403);
  assert.equal((await joinWith()).status, 403);
  assert.equal((await joinWith(key())).status, 200);
  assert.equal((await api('read', secondReferee, { room })).status, 200);
  assert.equal((await manage('finish')).data.code, null);
  assert.equal((await joinWith(key())).status, 404);
  assert.equal((await api('read', secondReferee, { room })).data.finished, true);
});

test('el servidor limita los intentos y rechaza solicitudes de otros orígenes', async t => {
  const api = await serve(t);
  const owner = key(), room = key(16);
  const { code } = await generate(api, owner, room);
  assert.equal((await api('create', owner, { room, snapshot }, 'https://otro.example')).status, 403);
  const wrong = code === 'A2AAAA' ? 'A3AAAA' : 'A2AAAA';
  for (let attempt = 0; attempt < 20; attempt++) {
    assert.equal((await api('join', key(), { code: wrong, name: 'Dani' })).status, 404);
  }
  assert.equal((await api('join', key(), { code, name: 'Dani' })).status, 429);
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

test('los torneos guardados conservan su código, incluso con letras, y sus asignaciones', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'bracket-legacy-room-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const owner = key(), referee = key(), room = key(16);
  const hash = value => createHash('sha256').update(value).digest('hex');
  const legacyCode = 'AB234C';
  await writeFile(join(directory, room + '.json'), JSON.stringify({
    id: room, owner: hash(owner), state: snapshot, revision: 3, code: legacyCode,
    codeExpiresAt: Date.now() - 1, locked: false, finished: false, nextRefereeNumber: 2,
    referees: [{ id: 'old-referee', credential: hash(referee), name: 'Árbitro 1', assignments: ['match-1'] }]
  }));
  const api = await serve(t, { sessionDirectory: directory });
  const upgraded = (await api('read', owner, { room })).data;
  assert.equal(upgraded.code, legacyCode);
  assert.equal(upgraded.revision, 3);
  assert.deepEqual(upgraded.state, snapshot);
  assert.equal((await api('read', referee, { room })).data.assignments[0], 'match-1');
  assert.equal((await api('join', key(), { code: legacyCode.toLowerCase() })).status, 200);
  const restarted = await serve(t, { sessionDirectory: directory });
  assert.equal((await restarted('read', owner, { room })).data.code, upgraded.code);
});

test('rotación, caducidad, aprobación y permisos se aplican en el servidor', async t => {
  let now = Date.now();
  const api = await serve(t, { now: () => now });
  const owner = key(), ref = key(), room = key(16);
  const old = await generate(api, owner, room);
  const manage = (action, options) => api('manage', owner, { room, action, ...options });
  await manage('approval', { enabled: true });
  const { data: pin } = await manage('rotate', { hours: 1 });
  assert.equal((await api('join', ref, { code: old.code })).status, 404);
  const pending = await api('join', ref, { code: pin.code });
  assert.equal(pending.data.pending, true);
  assert.equal(pending.data.state, undefined);
  const id = (await api('read', owner, { room })).data.referees[0].id;
  await manage('assign', { referee: id, matches: ['match-1'] });
  const score = () => api('result', ref, { room, expected: 0, matchId: 'match-1', first: 2, second: 0 });
  assert.equal((await score()).status, 403);
  await manage('approve', { referee: id });
  await manage('permission', { referee: id, enabled: false });
  assert.equal((await score()).status, 403);
  now += 3600001;
  await api('read', owner, { room });
  assert.equal((await api('join', key(), { code: pin.code })).status, 404);
  await manage('permission', { referee: id, enabled: true });
  assert.equal((await score()).status, 200);
  assert.deepEqual((await api('read', owner, { room })).data.audit.at(-1).after, [2, 0]);
  await manage('rotate', { hours: 0, revoke: true });
  assert.equal((await api('read', ref, { room })).status, 403);
});

test('la recuperación rota los dos secretos y caduca el acceso anterior', async t => {
  let now = Date.now();
  const api = await serve(t, { now: () => now });
  const owner = key(), replacement = key(), room = key(16), secret = key(), nextSecret = key();
  await generate(api, owner, room);
  const res = await api('manage', owner, { room, action: 'recovery', secret });
  assert.equal(JSON.stringify(res.data).includes(secret), false);
  now += 91 * 86400000;
  assert.equal((await api('create', owner, { room, snapshot })).status, 403);
  assert.equal((await api('read', owner, { room })).status, 403);
  assert.equal((await api('recover', replacement, { room, secret, nextSecret })).status, 200);
  assert.equal((await api('recover', key(), { room, secret, nextSecret: key() })).status, 403);
  assert.equal((await api('read', replacement, { room })).data.role, 'owner');
});

test('una propuesta reenviada se confirma una vez y se vuelven a comprobar los permisos', async t => {
  const api = await serve(t), owner = key(), ref = key(), room = key(16);
  const {code} = await generate(api,owner,room);
  await api('join',ref,{code});
  const referee = (await api('read',owner,{room})).data.referees[0].id;
  await api('manage',owner,{room,action:'assign',referee,matches:['match-1']});
  const proposal = {room,expected:0,matchId:'match-1',first:2,second:1,operation:require('node:crypto').randomUUID()};
  assert.equal((await api('result',ref,proposal)).data.revision,1);
  assert.equal((await api('result',ref,proposal)).data.revision,1);
  await api('manage',owner,{room,action:'permission',referee,enabled:false});
  assert.equal((await api('result',ref,proposal)).status,403);
});

test('el árbitro de Free For All entrega posiciones únicamente en un encuentro asignado', async t => {
  const api=await serve(t), owner=key(), ref=key(), room=key(16);
  const state={...structuredClone(snapshot),format:'ffa'}; require('./tournament-bracket').prepareRounds(state);
  const created=await api('create',owner,{room,snapshot:state}); assert.equal(created.status,200);
  const joined=await api('join',ref,{code:created.data.code});
  const matchId=state.rounds[0].matches[0].id;
  const body={room,expected:0,matchId,places:[1,2,3,4]};
  assert.equal((await api('result',ref,body)).status,403);
  await api('manage',owner,{room,action:'assign',referee:joined.data.queueSubject,matches:[matchId]});
  assert.equal((await api('result',ref,{...body,places:[4,4,4,4]})).status,400);
  const saved=await api('result',ref,body);
  assert.deepEqual(saved.data.state.rounds[0].matches[0].places,body.places);
});

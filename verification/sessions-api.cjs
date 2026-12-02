'use strict';
// Run only against the local Supabase stack. Credentials come from its local configuration.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const base = 'http://127.0.0.1:54321';
const publicKey = process.env.BRACKET_LOCAL_PUBLIC_KEY;
const serviceKey = process.env.BRACKET_LOCAL_SERVICE_KEY;

async function request(path, { token = publicKey, payload, method = payload ? 'POST' : 'GET' } = {}) {
  const response = await fetch(base + path, {
    method,
    signal: AbortSignal.timeout(20000),
    headers: { apikey: publicKey, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined
  });
  const result = await response.text();
  let value;
  try { value = JSON.parse(result); } catch { value = result; }
  return { status: response.status, ok: response.ok, value };
}

function success(result) {
  assert.ok(result.ok, JSON.stringify(result.value));
  return result.value;
}

async function createOwner() {
  const credentials = { email: 'admin-' + randomUUID() + '@example.com', password: randomUUID() + 'aA1!' };
  success(await request('/auth/v1/admin/users', {
    token: serviceKey, payload: { ...credentials, email_confirm: true }
  }));
  const session = success(await request('/auth/v1/token?grant_type=password', { payload: credentials }));
  return { ...credentials, ...session };
}

async function createReferee() {
  return success(await request('/auth/v1/signup', { payload: { data: {} } }));
}

function call(token, action, payload = {}) {
  return request('/rest/v1/rpc/bb_room_' + action, { token, payload });
}

function rpc(actor, action, payload) {
  return call(actor.access_token, action, payload);
}

async function checks() {
  const owner = await createOwner();
  const ref = await createReferee();
  const other = await createReferee();
  const denied = await createReferee();
  const snapshot = {
    name: 'Verificación privada', format: 'knockout', scoring: { bestOf: 3 },
    teams: [{ id: 'a', name: 'Alfa' }, { id: 'b', name: 'Beta' }, { id: 'c', name: 'Gamma' }, { id: 'd', name: 'Delta' }],
    rounds: [{ name: 'SEMIFINALES', bestOf: 5, matches: [
      { id: 'm1', teamIds: ['a', 'b'], bestOf: 3, reviewCandidates: [{ key: 'valid-game', winnerId: 'a', mode: 'brawlBall' }] },
      { id: 'm2', teamIds: ['c', 'd'], bestOf: 1 }
    ] }]
  };
  assert.equal((await rpc(ref, 'create', { snapshot })).status, 403);
  const room = success(await rpc(owner, 'create', { snapshot }));
  const secondRoom = success(await rpc(owner, 'create', { snapshot }));
  let view = success(await rpc(owner, 'get', { room }));
  assert.match(view.code, /^(?=.*[A-Z])(?=.*[2-9])[A-HJ-NP-Z2-9]{6}$/);
  assert.notEqual(view.code, success(await rpc(owner, 'get', { room: secondRoom })).code);

  const old = view.code;
  success(await rpc(owner, 'manage', { room, action: 'rotate' }));
  view = success(await rpc(owner, 'get', { room }));
  assert.notEqual(old, view.code);
  assert.deepEqual(success(await rpc(ref, 'join', { invite: old, referee_name: 'Árbitro' })), { status: 'unavailable' });
  assert.deepEqual(success(await rpc(ref, 'join', { invite: 'AAAAAA', referee_name: 'Árbitro' })), { status: 'unavailable' });
  success(await rpc(owner, 'manage', { room, action: 'lock' }));
  assert.deepEqual(success(await rpc(ref, 'join', { invite: view.code, referee_name: 'Árbitro' })), { status: 'unavailable' });
  success(await rpc(owner, 'manage', { room, action: 'unlock' }));

  assert.equal(success(await rpc(ref, 'join', { invite: view.code, referee_name: 'Árbitro' })).status, 'pending');
  assert.equal((await rpc(ref, 'get', { room })).status, 403);
  assert.equal((await rpc(ref, 'manage', { room, action: 'approve', referee: ref.user.id })).status, 403);
  assert.equal(success(await rpc(denied, 'join', { invite: view.code, referee_name: 'Rechazado' })).status, 'pending');
  success(await rpc(owner, 'manage', { room, action: 'reject', referee: denied.user.id }));
  assert.equal(success(await rpc(denied, 'list'))[0].status, 'rejected');
  assert.equal((await rpc(denied, 'get', { room })).status, 403);
  success(await rpc(owner, 'manage', { room, action: 'approve', referee: ref.user.id }));

  const refereeView = success(await rpc(ref, 'get', { room }));
  assert.equal(refereeView.role, 'referee');
  assert.equal(refereeView.code, undefined);
  assert.equal(refereeView.referees, undefined);
  assert.equal((await rpc(ref, 'get', { room: secondRoom })).status, 403);
  assert.equal((await rpc(other, 'get', { room })).status, 403);
  assert.deepEqual(success(await rpc(other, 'list')), []);
  assert.equal((await rpc(ref, 'save', { room, expected: 0, snapshot })).status, 403);
  assert.equal((await rpc(ref, 'result', { room, expected: 0, match_id: 'm1', first_score: 2, second_score: 1 })).status, 403);
  assert.equal((await rpc(owner, 'manage', { room, action: 'assign', referee: ref.user.id, match_ids: ['missing'] })).status, 400);
  success(await rpc(owner, 'manage', { room, action: 'assign', referee: ref.user.id, match_ids: ['m1'] }));
  assert.equal((await rpc(ref, 'result', { room, expected: 0, match_id: 'm2', first_score: 1, second_score: 0 })).status, 403);
  assert.equal((await rpc(ref, 'result', { room, expected: 0, match_id: 'm1', battle_key: 'invented-game' })).status, 400);
  assert.equal(success(await rpc(ref, 'result', { room, expected: 0, match_id: 'm1', battle_key: 'valid-game' })), 1);
  assert.equal((await rpc(ref, 'result', { room, expected: 1, match_id: 'm1', battle_key: 'valid-game' })).status, 400);
  assert.equal((await rpc(ref, 'result', { room, expected: 1, match_id: 'm1', first_score: 3, second_score: 0 })).status, 400);

  const simultaneous = await Promise.all([[2, 1], [1, 2]].map(([first, second]) =>
    rpc(ref, 'result', { room, expected: 1, match_id: 'm1', first_score: first, second_score: second })));
  assert.equal(simultaneous.filter(result => result.ok).length, 1);
  assert.equal(simultaneous.find(result => !result.ok).value.code, 'PT409');
  assert.equal(success(await rpc(owner, 'get', { room })).state.rounds[0].matches[0].apiGames.length, 1);
  assert.equal((await rpc(ref, 'result', { room, expected: 2, match_id: 'm1', first_score: 2, second_score: 0 })).status, 400);

  const notices = success(await request('/rest/v1/bb_session_notices', { token: ref.access_token }));
  assert.equal(notices.length, 1);
  assert.equal(notices[0].user_id, ref.user.id);
  assert.deepEqual(success(await request('/rest/v1/bb_session_notices?user_id=eq.' + owner.user.id, { token: ref.access_token })), []);
  assert.equal((await request('/rest/v1/bb_session_notices', { token: ref.access_token, payload: { user_id: ref.user.id } })).status, 403);

  success(await rpc(owner, 'manage', { room, action: 'revoke', referee: ref.user.id }));
  assert.equal((await rpc(ref, 'get', { room })).status, 403);
  assert.equal((await rpc(ref, 'result', { room, expected: 2, match_id: 'm1', first_score: 2, second_score: 0 })).status, 403);
  success(await rpc(owner, 'manage', { room, action: 'finish' }));
  const finished = success(await rpc(owner, 'get', { room }));
  assert.equal(finished.finished, true);
  assert.equal(finished.code, null);
  assert.equal((await rpc(owner, 'save', { room, expected: 2, snapshot })).status, 403);
  assert.deepEqual(success(await rpc(other, 'join', { invite: view.code, referee_name: 'Otro' })), { status: 'unavailable' });

  const stillOpen = success(await rpc(owner, 'get', { room: secondRoom }));
  for (let attempt = 0; attempt < 8; attempt++) {
    await rpc(other, 'join', { invite: 'A2AAAA', referee_name: 'Otro' });
  }
  assert.deepEqual(success(await rpc(other, 'join', { invite: stillOpen.code, referee_name: 'Otro' })), { status: 'unavailable' });
  console.log('Supabase local: identidad, códigos, límites, roles, RLS, asignaciones, partidas, concurrencia, revocación y cierre.');
}

if (require.main === module) {
  if (!publicKey || !serviceKey) throw new Error('Configura BRACKET_LOCAL_PUBLIC_KEY y BRACKET_LOCAL_SERVICE_KEY de Supabase Local.');
  checks().catch(error => { console.error(error); process.exitCode = 1; });
}

module.exports = { createOwner, createReferee, rpc, success };

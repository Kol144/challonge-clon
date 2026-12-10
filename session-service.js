'use strict';

const { createHash, randomInt, randomUUID } = require('node:crypto');
const ffa = require('./free-for-all');
const bracket = require('./tournament-bracket');
const brawl = require('./brawl-stars');

const REQUEST_LIMIT = 1536 * 1024;
const MAX_ROOMS = 128;
const DAY = 86400000;
const MAX_REFEREES = 32;
const ROOM_ID = /^[a-f0-9]{32}$/;
const TOKEN = /^[a-f0-9]{64}$/;
const CODE = /^[A-Za-z0-9]{6}$/;

class SessionError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireCondition(condition, status, message) {
  if (!condition) throw new SessionError(status, message);
}

function isSecret(value) { return typeof value === 'string' && TOKEN.test(value); }

function hash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function validId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 64;
}

function readToken(req) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(req.authorization || '');
  requireCondition(match && TOKEN.test(match[1]), 401, 'No tienes acceso a esta sesión.');
  return hash(match[1]);
}

async function readBody(req, limit) {
  requireCondition(req.contentType?.split(';')[0].trim() === 'application/json',
    415, 'La solicitud debe enviarse como JSON.');
  requireCondition(!(Number(req.contentLength) > limit), 413, 'El torneo supera el tamaño admitido.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req.chunks()) {
    size += chunk.length;
    requireCondition(size <= limit, 413, 'El torneo supera el tamaño admitido.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* Report malformed input without echoing the request. */ }
  throw new SessionError(400, 'La solicitud no es válida.');
}

function validateSnapshot(state) {
  const teams = new Set();
  const matches = new Set();
  const validTeam = team => {
    if (!validId(team?.id) || typeof team.name !== 'string' || teams.has(team.id)) return false;
    teams.add(team.id);
    return true;
  };
  const validMatch = match => {
    if (state.format === 'ffa') {
      if (!validId(match?.id) || matches.has(match.id) || !Array.isArray(match.teamIds) || match.teamIds.length < 2 || match.teamIds.length>16 ||
        new Set(match.teamIds).size !== match.teamIds.length || !match.teamIds.every(id=>teams.has(id)) ||
        (match.places !== null && !ffa.validPlaces(match.places,match.teamIds.length))) return false;
      matches.add(match.id); return true;
    }
    if (!validId(match?.id) || matches.has(match.id) || !Array.isArray(match.teamIds) ||
        match.teamIds.length !== 2 || !teams.has(match.teamIds[0]) ||
        (match.teamIds[1] !== null && (!teams.has(match.teamIds[1]) || match.teamIds[1] === match.teamIds[0]))) return false;
    matches.add(match.id);
    return true;
  };
  requireCondition(validId(state?.id) && typeof state.name === 'string' &&
    state.name.trim().length > 0 && state.name.length <= 48 &&
    Array.isArray(state.teams) && state.teams.length <= 512 && state.teams.every(validTeam) &&
    Array.isArray(state.rounds) && state.rounds.length <= 512 && state.rounds.every(round =>
      !!round && Array.isArray(round.matches) && round.matches.length <= 256 && round.matches.every(validMatch)),
  400, 'El torneo no tiene un formato válido.');
}

function checkRateLimit(total, used, maxTotal, maxAddress) {
  requireCondition(total < maxTotal && used < maxAddress, 429, 'Demasiados intentos. Espera unos minutos.');
}

function createRateLimit() {
  let windowId = -1;
  let total = 0;
  const counts = new Map();
  return (address, now, period, maxAddress, maxTotal) => {
    const current = Math.floor(now / period);
    if (current !== windowId) {
      windowId = current;
      counts.clear();
      total = 0;
    }
    const used = counts.get(address) || 0;
    checkRateLimit(total, used, maxTotal, maxAddress);
    counts.set(address, used + 1);
    total += 1;
  };
}

function createSessionApi({ rooms, createLimiter = createRateLimit, now = Date.now, snapshotLimit = REQUEST_LIMIT }) {
  const seen = new Map();
  const limitJoin = createLimiter('join');
  const limitCreate = createLimiter('create');
  const limitRecovery = createLimiter('recovery');

  function store(room) {
    rooms.set(room.id, room);
    return room;
  }

  function issueCode() {
    let code;
    do {
      code = String(randomInt(1000000)).padStart(6, '0');
    } while (rooms.hasCode(code));
    return code;
  }

  function keepCode(room) {
    if (room.pinPolicy || room.finished || !room.codeExpiresAt) return room;
    return store({ ...room, codeExpiresAt: 0 });
  }

  function view(room, actor, knownRevision) {
    const result = {
      id: room.id, role: actor ? 'referee' : 'owner', revision: room.revision,
      finished: room.finished, queueSubject: actor ? actor.id : hash('queue:' + room.owner).slice(0,32)
    };
    if (actor?.pending) return { id: room.id, role: 'referee', pending: true, finished: room.finished };
    if (knownRevision !== room.revision) result.state = room.state;
    if (actor) {
      seen.set(actor.id, now());
      result.canScore = actor.canScore !== false;
      result.assignments = actor.assignments;
    } else {
      Object.assign(result, {
        code: room.code, locked: room.locked, controlsVersion: 1,
        codeExpiresAt: room.codeExpiresAt || 0, approval: !!room.approval, audit: room.audit || [],
        referees: room.referees.map(({ id, name, number, assignments, pending = false, canScore = true }) => ({
          id, name, number, assignments, pending, canScore, lastSeen: seen.get(id) || null, online: seen.has(id) && now() - seen.get(id) < 75000
        }))
      });
    }
    return result;
  }

  function create(body, credential, address) {
    requireCondition(typeof body.room === 'string' && ROOM_ID.test(body.room), 400, 'No se pudo identificar la sesión.');
    const existing = rooms.get(body.room);
    if (existing) {
      requireCondition(existing.owner === credential && (!existing.ownerExpiresAt || existing.ownerExpiresAt > now()), 403, 'No tienes acceso a esta sesión.');
      return view(keepCode(existing));
    }
    limitCreate(address, now(), 60 * 60 * 1000, 12, 100);
    requireCondition(rooms.count() < MAX_ROOMS, 503, 'El servidor alcanzó el límite de sesiones.');
    validateSnapshot(body.snapshot);
    bracket.restoreResults(body.snapshot);
    const room = store({
      id: body.room, owner: credential, state: body.snapshot, revision: 0,
      referees: [], locked: false, finished: false, code: issueCode()
    });
    return view(room);
  }

  function join(body, credential, address) {
    limitJoin(address, now(), 10 * 60 * 1000, 20, 120);
    const entered = typeof body.code === 'string' ? body.code.trim() : '';
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    requireCondition(name.length <= 48, 400, 'El nombre admite hasta 48 caracteres.');
    requireCondition(CODE.test(entered), 400, 'Introduce el PIN del torneo.');
    const code = entered.toUpperCase();
    const room = rooms.findByCode(code, now());
    requireCondition(room, 404, 'La contraseña no está disponible. Pide una válida al organizador.');
    requireCondition(!room.revokedCredentials?.includes(credential),
      403, 'El organizador ha cerrado tu acceso a la sesión.');
    requireCondition(room.owner !== credential, 403, 'Este acceso corresponde al organizador.');
    const existing = room.referees.find(referee => referee.credential === credential);
    if (existing) {
      if (existing.expiresAt && existing.expiresAt <= now()) {
        const renewed = { ...existing, expiresAt: now() + 7 * DAY, pending: !!room.approval };
        return view(store({ ...room, referees: room.referees.map(member => member === existing ? renewed : member) }), renewed);
      }
      if (!name || existing.name === name) return view(room, existing);
      const referee = { ...existing, name };
      return view(store({ ...room, referees: room.referees.map(member => member === existing ? referee : member) }), referee);
    }
    requireCondition(room.referees.length < MAX_REFEREES, 409, 'El código no está disponible. Contacta con el organizador.');
    const number = room.nextRefereeNumber ?? 1;
    const referee = { id: randomUUID(), credential, expiresAt: now() + 7 * DAY, pending: !!room.approval, name: name || 'Árbitro ' + number, number, assignments: [] };
    const updated = store({ ...room, nextRefereeNumber: number + 1, referees: [...room.referees, referee] });
    return view(updated, referee);
  }

  function log(room, actor, action, details = {}) {
    room.audit = [...(room.audit || []).slice(-99), { actor, action, at: now(), ...details }];
    while(room.audit.length>1 && JSON.stringify(room.audit).length>64000)room.audit.shift();
  }

  function manage(room, body) {
    const next = structuredClone(room);
    switch (body.action) {
      case 'recovery':
        requireCondition(isSecret(body.secret), 400, 'Código de recuperación inválido.');
        next.recoveryHash = hash(body.secret);
        next.ownerExpiresAt = now() + 90 * DAY;
        break;
      case 'approval':
        next.approval = body.enabled === true;
        break;
      case 'rotate':
        requireCondition([0, 1, 24, 168].includes(body.hours), 400, 'Duración de PIN inválida.');
        next.code = issueCode();
        next.pinPolicy = true;
        next.codeExpiresAt = body.hours ? now() + body.hours * 3600000 : 0;
        if (body.revoke === true) {
          for (const referee of next.referees) seen.delete(referee.id);
          next.referees = [];
        }
        break;
      case 'lock':
        next.locked = true;
        break;
      case 'unlock':
        next.locked = false;
        break;
      case 'finish':
        next.finished = true;
        next.locked = true;
        next.code = null;
        next.codeExpiresAt = 0;
        break;
      case 'approve':
      case 'permission':
      case 'assign':
      case 'revoke': {
        const referee = next.referees.find(member => member.id === body.referee);
        requireCondition(referee, 404, 'No se encontró a este árbitro.');
        if (body.action === 'approve') referee.pending = false;
        else if (body.action === 'permission') referee.canScore = body.enabled === true;
        else if (body.action === 'assign') {
          const assignable = new Set(room.state.rounds.flatMap(round => round.matches
            .filter(match => match.teamIds[1]).map(match => match.id)));
          requireCondition(Array.isArray(body.matches) && body.matches.length <= 256 &&
            body.matches.every(id => assignable.has(id)), 400, 'La asignación no es válida.');
          referee.assignments = [...new Set(body.matches)];
        } else {
          next.referees = next.referees.filter(member => member.id !== referee.id);
          next.revokedCredentials = [...(next.revokedCredentials ?? []), referee.credential];
        }
        break;
      }
      default: throw new SessionError(400, 'Acción desconocida.');
    }
    log(next, 'owner', body.action, {
      ...(body.referee && { referee: body.referee }),
      ...(body.action === 'assign' && { matches: [...new Set(body.matches)] }),
      ...(body.action === 'permission' && { enabled: body.enabled === true })
    });
    const saved = store(next);
    if (body.action === 'revoke') seen.delete(body.referee);
    return view(saved, null, room.revision);
  }

  function remember(room, credential, operation) {
    if (operation) room.applied = [...(room.applied || []).slice(-63), { operation, credential }];
    return store(room);
  }

  function result(room, actor, body) {
    requireCondition(actor && !actor.pending && actor.canScore !== false && actor.assignments.includes(body.matchId), 403, 'No tienes permiso para este enfrentamiento.');
    const state = structuredClone(room.state);
    bracket.restoreResults(state);
    const roundIndex = state.rounds.findIndex(round => round.matches.some(match => match.id === body.matchId));
    const matchIndex = state.rounds[roundIndex]?.matches.findIndex(match => match.id === body.matchId);
    const match = state.rounds[roundIndex]?.matches[matchIndex];
    if (state.format === 'ffa') {
      requireCondition(match && !match.places,409,'Este enfrentamiento ya está cerrado.');
      requireCondition(ffa.setPlaces(state,roundIndex,matchIndex,body.places),400,'Posiciones no válidas.');
      const next = { ...room,state,revision:room.revision+1 };
      log(next,actor.id,'result',{matchId:match.id,before:[],after:match.places});
      return view(remember(next,actor.credential,body.operation),actor);
    }
    requireCondition(match && !match.winnerId && !match.draw && !bracket.roundLocked(state, roundIndex),
      409, 'Este enfrentamiento ya está cerrado.');
    const before = [...(match.scores || [])];
    let ok;
    if (typeof body.battleKey === 'string' && body.battleKey.length <= 320) {
      ok = bracket.recordApiBattle(state, roundIndex, matchIndex, body.battleKey, brawl);
    } else if (Number.isInteger(body.first) && Number.isInteger(body.second)) {
      ok = bracket.setScore(state, roundIndex, matchIndex, body.first, body.second);
      ok = ok && bracket.matchDecided(match, bracket.allowsDraw(state, state.rounds[roundIndex]));
    }
    requireCondition(ok, 400, 'La partida o el marcador no son válidos.');
    const next = { ...room, state, revision: room.revision + 1 };
    log(next, actor.id, 'result', { matchId: match.id, before, after: match.scores });
    return view(remember(next, actor.credential, body.operation), actor);
  }

  async function handle(action, req) {
    requireCondition(req.method === 'POST', 405, 'La operación requiere POST.');
    const credential = readToken(req);
    const bodyLimit = action === 'create' || action === 'save' ? snapshotLimit : action === 'manage' ? 32 * 1024 : 2048;
    const body = await readBody(req, bodyLimit);
    const address = req.address;
    if (action === 'capabilities') return { ffa:true };
    if (action === 'create') return create(body, credential, address);
    if (action === 'join') return join(body, credential, address);

    const room = rooms.get(body.room);
    if (action === 'recover') {
      limitRecovery(address, now(), 10 * 60000, 10, 80);
      requireCondition(isSecret(body.secret) && room?.recoveryHash === hash(body.secret), 403, 'Recuperación no disponible.');
      requireCondition(room.owner !== credential && !room.referees.some(member => member.credential === credential), 400, 'Se necesita una credencial nueva.');
      requireCondition(isSecret(body.nextSecret) && body.secret !== body.nextSecret, 400, 'Se necesita otro código de recuperación.');
      const next = { ...room, owner: credential, recoveryHash: hash(body.nextSecret), ownerExpiresAt: now() + 90 * DAY };
      log(next, 'owner', 'recover');
      return view(store(next));
    }
    const owner = room?.owner === credential && (!room.ownerExpiresAt || room.ownerExpiresAt > now());
    const actor = room?.referees.find(referee => referee.credential === credential && (!referee.expiresAt || referee.expiresAt > now()));
    requireCondition(owner || actor, 403, 'Ya no tienes acceso a esta sesión.');
    if (action === 'read') return view(owner ? keepCode(room) : room, owner ? null : actor, body.knownRevision);
    requireCondition(!room.finished, 409, 'La sesión ya ha finalizado.');
    if (action === 'manage') {
      requireCondition(owner, 403, 'Esta acción está reservada al organizador.');
      return manage(room, body);
    }
    requireCondition(action === 'save' || action === 'result', 404, 'Operación desconocida.');
    if (body.operation !== undefined) {
      requireCondition(typeof body.operation === 'string' && /^[a-f0-9-]{36}$/.test(body.operation), 400, 'Identificador de operación inválido.');
      requireCondition(action === 'save' ? owner : actor && !actor.pending && actor.canScore !== false && actor.assignments.includes(body.matchId),
        403, 'Ya no tienes permiso para esta operación.');
      if (room.applied?.some(entry => entry.operation === body.operation && entry.credential === credential)) return view(room, actor);
    }
    requireCondition(body.expected === room.revision, 409, 'El torneo cambió. Prueba de nuevo con el marcador actualizado.');
    if (action === 'result') return result(room, owner ? null : actor, body);
    requireCondition(owner, 403, 'Esta acción está reservada al organizador.');
    validateSnapshot(body.snapshot);
    requireCondition(body.snapshot.id === room.state.id, 400, 'No se puede cambiar el torneo de esta sesión.');
    const state = body.snapshot;
    bracket.restoreResults(state);
    const matches = new Set(state.rounds.flatMap(round => round.matches.map(match => match.id)));
    const referees = room.referees.map(referee => ({
      ...referee, assignments: referee.assignments.filter(id => matches.has(id))
    }));
    const next = { ...room, state, referees, revision: room.revision + 1 };
    const previousScores = new Map(room.state.rounds.flatMap(round => round.matches.map(match => [match.id, match.scores])));
    for (const round of state.rounds) for (const match of round.matches) {
      const before = previousScores.get(match.id) || [null, null];
      if (before[0] !== match.scores?.[0] || before[1] !== match.scores?.[1]) {
        log(next, 'owner', 'result', { matchId: match.id, before, after: match.scores });
      }
    }
    const saved = remember(next,credential,body.operation);
    return view(saved);
  }

  return async (action, req) => {
    try {
      return { status: 200, body: await handle(action, req) };
    } catch (error) {
      if (error instanceof SessionError) return { status: error.status, body: { message: error.message } };
      console.error('Error de sesiones:', error.code || error.name);
      return { status: 500, body: { message: 'No se pudo guardar o consultar la sesión.' } };
    }
  };
}

module.exports = { createSessionApi, checkRateLimit };

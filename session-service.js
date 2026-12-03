'use strict';

const { createHash, randomInt, randomUUID } = require('node:crypto');
const bracket = require('./tournament-bracket');
const brawl = require('./brawl-stars');

const REQUEST_LIMIT = 1536 * 1024;
const MAX_ROOMS = 128;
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
    if (room.finished || !room.codeExpiresAt) return room;
    return store({ ...room, codeExpiresAt: 0 });
  }

  function view(room, actor, knownRevision) {
    const result = {
      id: room.id, role: actor ? 'referee' : 'owner', revision: room.revision,
      finished: room.finished
    };
    if (knownRevision !== room.revision) result.state = room.state;
    if (actor) {
      seen.set(actor.id, now());
      result.assignments = actor.assignments;
    } else {
      Object.assign(result, {
        code: room.code, locked: room.locked,
        referees: room.referees.map(({ id, name, number, assignments }) => ({
          id, name, number, assignments, online: seen.has(id) && now() - seen.get(id) < 12000
        }))
      });
    }
    return result;
  }

  function create(body, credential, address) {
    requireCondition(typeof body.room === 'string' && ROOM_ID.test(body.room), 400, 'No se pudo identificar la sesión.');
    const existing = rooms.get(body.room);
    if (existing) {
      requireCondition(existing.owner === credential, 403, 'No tienes acceso a esta sesión.');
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
      if (!name || existing.name === name) return view(room, existing);
      const referee = { ...existing, name };
      return view(store({ ...room, referees: room.referees.map(member => member === existing ? referee : member) }), referee);
    }
    requireCondition(room.referees.length < MAX_REFEREES, 409, 'El código no está disponible. Contacta con el organizador.');
    const number = room.nextRefereeNumber ?? 1;
    const referee = { id: randomUUID(), credential, name: name || 'Árbitro ' + number, number, assignments: [] };
    const updated = store({ ...room, nextRefereeNumber: number + 1, referees: [...room.referees, referee] });
    return view(updated, referee);
  }

  function manage(room, body) {
    const next = structuredClone(room);
    switch (body.action) {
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
      case 'assign':
      case 'revoke': {
        const referee = next.referees.find(member => member.id === body.referee);
        requireCondition(referee, 404, 'No se encontró a este árbitro.');
        if (body.action === 'assign') {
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
    const saved = store(next);
    if (body.action === 'revoke') seen.delete(body.referee);
    return view(saved, null, room.revision);
  }

  function result(room, actor, body) {
    requireCondition(actor?.assignments.includes(body.matchId), 403, 'No tienes permiso para este enfrentamiento.');
    const state = structuredClone(room.state);
    bracket.restoreResults(state);
    const roundIndex = state.rounds.findIndex(round => round.matches.some(match => match.id === body.matchId));
    const matchIndex = state.rounds[roundIndex]?.matches.findIndex(match => match.id === body.matchId);
    const match = state.rounds[roundIndex]?.matches[matchIndex];
    requireCondition(match && !match.winnerId && !match.draw && !bracket.roundLocked(state, roundIndex),
      409, 'Este enfrentamiento ya está cerrado.');
    let ok;
    if (typeof body.battleKey === 'string' && body.battleKey.length <= 320) {
      ok = bracket.recordApiBattle(state, roundIndex, matchIndex, body.battleKey, brawl);
    } else if (Number.isInteger(body.first) && Number.isInteger(body.second)) {
      ok = bracket.setScore(state, roundIndex, matchIndex, body.first, body.second);
      ok = ok && bracket.matchDecided(match, bracket.allowsDraw(state, state.rounds[roundIndex]));
    }
    requireCondition(ok, 400, 'La partida o el marcador no son válidos.');
    return view(store({ ...room, state, revision: room.revision + 1 }), actor);
  }

  async function handle(action, req) {
    requireCondition(req.method === 'POST', 405, 'La operación requiere POST.');
    const credential = readToken(req);
    const bodyLimit = action === 'create' || action === 'save' ? snapshotLimit : action === 'manage' ? 32 * 1024 : 2048;
    const body = await readBody(req, bodyLimit);
    const address = req.address;
    if (action === 'create') return create(body, credential, address);
    if (action === 'join') return join(body, credential, address);

    const room = rooms.get(body.room);
    const owner = room?.owner === credential;
    const actor = room?.referees.find(referee => referee.credential === credential);
    requireCondition(owner || actor, 403, 'Ya no tienes acceso a esta sesión.');
    if (action === 'read') return view(owner ? keepCode(room) : room, owner ? null : actor, body.knownRevision);
    requireCondition(!room.finished, 409, 'La sesión ya ha finalizado.');
    if (action === 'manage') {
      requireCondition(owner, 403, 'Esta acción está reservada al organizador.');
      return manage(room, body);
    }
    requireCondition(action === 'save' || action === 'result', 404, 'Operación desconocida.');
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
    const saved = store({ ...room, state, referees, revision: room.revision + 1 });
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

'use strict';

const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const service = require('./session-service');

function createRooms(directory) {
  const rooms = new Map();
  if (directory) {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    for (const entry of fs.readdirSync(directory)) {
      if (!/^[a-f0-9]{32}\.json$/.test(entry)) continue;
      const room = JSON.parse(fs.readFileSync(path.join(directory, entry), 'utf8'));
      if (entry !== room.id + '.json' || !/^[a-f0-9]{64}$/.test(room.owner) || !Array.isArray(room.referees)) {
        throw new Error('No se pudo leer el almacenamiento de sesiones.');
      }
      rooms.set(room.id, room);
    }
  }

  return {
    get: id => rooms.get(id),
    count: () => [...rooms.values()].filter(room => !room.finished).length,
    hasCode: code => [...rooms.values()].some(room => room.code === code && !room.finished),
    findByCode: (code, now) => [...rooms.values()].find(room =>
      room.code === code && (!room.codeExpiresAt || room.codeExpiresAt > now) && !room.locked && !room.finished),
    set(id, room) {
      if (directory) {
        const file = path.join(directory, id + '.json');
        const temporary = file + '.' + randomUUID() + '.tmp';
        try {
          fs.writeFileSync(temporary, JSON.stringify(room), { mode: 0o600, flag: 'wx' });
          fs.renameSync(temporary, file);
        } catch (error) {
          fs.rmSync(temporary, { force: true });
          throw error;
        }
      }
      rooms.set(id, room);
    }
  };
}

function createSessionApi({ directory, now } = {}) {
  const handle = service.createSessionApi({ rooms: createRooms(directory), now });
  return async (action, req) => {
    const response = await handle(action, {
      method: req.method,
      address: req.socket.remoteAddress,
      authorization: req.headers.authorization,
      contentType: req.headers['content-type'],
      contentLength: req.headers['content-length'],
      chunks: () => req.iterator({ destroyOnReturn: false })
    });
    if (response.status >= 400) req.resume();
    return response;
  };
}

module.exports = { createSessionApi };

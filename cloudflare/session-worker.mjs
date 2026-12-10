import { DurableObject } from 'cloudflare:workers';
import { createHash } from 'node:crypto';
import service from '../session-service.js';

const route = /^\/api\/sessions\/(capabilities|create|join|recover|read|manage|save|result)$/;
const privateHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

function createRooms(sql) {
  sql.exec(`CREATE TABLE IF NOT EXISTS rooms (
    id TEXT PRIMARY KEY, code TEXT, expires INTEGER NOT NULL,
    locked INTEGER NOT NULL, finished INTEGER NOT NULL, data TEXT NOT NULL
  )`);
  sql.exec('CREATE INDEX IF NOT EXISTS rooms_code ON rooms(code)');
  const read = cursor => {
    const row = cursor.toArray()[0];
    return row && JSON.parse(row.data);
  };
  return {
    get: id => typeof id === 'string' ? read(sql.exec('SELECT data FROM rooms WHERE id = ?', id)) : undefined,
    count: () => sql.exec('SELECT count(*) AS total FROM rooms WHERE finished = 0').one().total,
    hasCode: code => sql.exec('SELECT 1 FROM rooms WHERE code = ? AND finished = 0 LIMIT 1', code).toArray().length > 0,
    findByCode: (code, now) => read(sql.exec(
      'SELECT data FROM rooms WHERE code = ? AND (expires = 0 OR expires > ?) AND locked = 0 AND finished = 0 LIMIT 1',
      code, now)),
    set(id, room) {
      sql.exec(`INSERT INTO rooms (id, code, expires, locked, finished, data) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET code=excluded.code, expires=excluded.expires,
        locked=excluded.locked, finished=excluded.finished, data=excluded.data`,
      id, room.code, room.codeExpiresAt ?? 0, Number(room.locked), Number(room.finished), JSON.stringify(room));
    }
  };
}

function createLimiters(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS limits (scope TEXT PRIMARY KEY, bucket INTEGER NOT NULL, total INTEGER NOT NULL, counts TEXT NOT NULL)');
  return scope => (address, now, period, maxAddress, maxTotal) => {
    const bucket = Math.floor(now / period);
    const previous = sql.exec('SELECT bucket, total, counts FROM limits WHERE scope = ?', scope).toArray()[0];
    const current = previous?.bucket === bucket ? previous : null;
    const total = current?.total ?? 0;
    const counts = current ? JSON.parse(current.counts) : {};
    const key = createHash('sha256').update(bucket + ':' + address).digest('hex');
    const used = counts[key] ?? 0;
    service.checkRateLimit(total, used, maxTotal, maxAddress);
    counts[key] = used + 1;
    sql.exec(`INSERT INTO limits (scope, bucket, total, counts) VALUES (?, ?, ?, ?)
      ON CONFLICT(scope) DO UPDATE SET bucket=excluded.bucket, total=excluded.total, counts=excluded.counts`,
    scope, bucket, total + 1, JSON.stringify(counts));
  };
}

export class TournamentSessions extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // One coordinator keeps PIN allocation and revision checks atomic.
    const sql = ctx.storage.sql;
    this.handle = service.createSessionApi({
      rooms: createRooms(sql),
      createLimiter: createLimiters(sql),
      // Leave space for referee assignments within SQLite's row limit.
      snapshotLimit: 1024 * 1024
    });
  }

  async fetch(request) {
    const action = route.exec(new URL(request.url).pathname)[1];
    const { status, body } = await this.handle(action, {
      method: request.method,
      address: request.headers.get('CF-Connecting-IP') || 'unknown',
      authorization: request.headers.get('Authorization'),
      contentType: request.headers.get('Content-Type'),
      contentLength: request.headers.get('Content-Length'),
      chunks: () => request.body || []
    });
    return Response.json(body, { status, headers: privateHeaders });
  }
}

export default {
  async fetch(request, env) {
    const pathname = new URL(request.url).pathname;
    if (pathname === '/healthz' && request.method === 'GET') return Response.json({ ok: true });
    if (!route.test(pathname)) return Response.json({ message: 'Ruta no encontrada.' }, { status: 404 });

    const origin = request.headers.get('Origin');
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(value => value.trim());
    const headers = new Headers({ ...privateHeaders, Vary: 'Origin' });
    if (origin && !allowed.includes(origin)) {
      return Response.json({ message: 'El servidor no acepta solicitudes desde este sitio.' }, { status: 403, headers });
    }
    if (origin) headers.set('Access-Control-Allow-Origin', origin);
    if (request.method === 'OPTIONS') {
      headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== 'POST') return Response.json({ message: 'La operación requiere POST.' }, { status: 405, headers });
    const object = env.SESSIONS.get(env.SESSIONS.idFromName('bracket-brawl'));
    const result = await object.fetch(request);
    headers.set('Content-Type', result.headers.get('Content-Type') || 'application/json');
    return new Response(result.body, { status: result.status, headers });
  }
};

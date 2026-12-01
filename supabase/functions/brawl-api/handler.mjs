const upstream = "https://bsproxy.royaleapi.dev/v1/players/";

async function readQuery(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 512) {
        await reader.cancel();
        throw new Error("Body too large");
      }
      body += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(body + decoder.decode());
}

export function createHandler({ projectUrl, token, origin, fetcher = fetch }) {
  const cache = new Map();
  const inFlight = new Map();

  async function load(tag, type) {
    const key = type + ":" + tag;
    const cached = cache.get(key);
    if (cached?.expires > Date.now()) return cached.data;
    if (inFlight.has(key)) return inFlight.get(key);
    const task = (async () => {
      const response = await fetcher(upstream + encodeURIComponent("#" + tag) + (type === "battlelog" ? "/battlelog" : ""), {
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return { upstreamStatus: response.status };
      const data = await response.json();
      if (type === "profile" ? typeof data?.name !== "string" : !Array.isArray(data?.items)) {
        return { upstreamStatus: 502 };
      }
      if (cache.size >= 300) cache.delete(cache.keys().next().value);
      const value = { data };
      cache.set(key, { data: value, expires: Date.now() + (type === "profile" ? 300000 : 45000) });
      return value;
    })();
    inFlight.set(key, task);
    try { return await task; } finally { inFlight.delete(key); }
  }

  return async request => {
    const requestOrigin = request.headers.get("origin");
    const headers = {
      "Cache-Control": "no-store",
      "Vary": "Origin",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
      "Access-Control-Expose-Headers": "Retry-After",
    };
    if (requestOrigin === origin) headers["Access-Control-Allow-Origin"] = origin;
    const reply = (status, data, extra = {}) => Response.json(data, { status, headers: { ...headers, ...extra } });
    const error = (status, code, message, extra) => reply(status, { code, message }, extra);
    if (requestOrigin && requestOrigin !== origin) return error(403, "ORIGIN_DENIED", "Origen no autorizado.");
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return error(405, "METHOD", "Usa POST.", { Allow: "POST, OPTIONS" });
    const authorization = request.headers.get("authorization") || "";
    const apikey = request.headers.get("apikey") || "";
    if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(authorization) || !/^sb_publishable_[\w-]+$/.test(apikey)) {
      return error(401, "LOGIN_REQUIRED", "Inicia sesión con una cuenta autorizada.");
    }
    const contentType = request.headers.get("content-type")?.split(";")[0].trim();
    if (contentType !== "application/json") return error(415, "CONTENT_TYPE", "Envía JSON.");
    let input;
    try { input = await readQuery(request); } catch { return error(400, "INVALID_BODY", "Cuerpo JSON inválido."); }
    const tag = typeof input?.tag === "string" ? input.tag.trim().replace(/^#/, "").toUpperCase() : "";
    if (!/^[0289PYLQGRJCUV]{1,20}$/.test(tag)) return error(400, "INVALID_TAG", "Tag de jugador inválido.");
    if (input.type !== "profile" && input.type !== "battlelog") return error(400, "INVALID_TYPE", "Tipo de consulta inválido.");
    try {
      // PostgREST verifies the user JWT, and the RPC checks auth.uid() against the private allowlist.
      const quota = await fetcher(projectUrl + "/rest/v1/rpc/consume_brawl_api_quota", {
        method: "POST",
        headers: { Authorization: authorization, apikey, "Content-Type": "application/json" },
        body: "{}",
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (quota.status === 401) return error(401, "LOGIN_REQUIRED", "La sesión ha caducado.");
      if (quota.status === 403) return error(403, "FORBIDDEN", "La cuenta no tiene acceso.");
      if (!quota.ok) return error(500, "QUOTA_UNAVAILABLE", "No se pudo comprobar el acceso.");
      const permission = await quota.json();
      if (permission === "forbidden") return error(403, "FORBIDDEN", "La cuenta no tiene acceso.");
      if (permission === "minute" || permission === "day") {
        const window = permission === "day" ? 86400 : 60;
        const seconds = window - Math.floor(Date.now() / 1000) % window;
        return error(429, "RATE_LIMITED", "Se ha alcanzado el límite de consultas.", { "Retry-After": String(seconds) });
      }
      if (permission !== "ok" || !token) return error(500, "NOT_CONFIGURED", "La API no está configurada.");
      const result = await load(tag, input.type);
      if (result.upstreamStatus === 404) return error(404, "PLAYER_NOT_FOUND", "Jugador no encontrado.");
      if (result.upstreamStatus === 429) return error(429, "UPSTREAM_LIMIT", "Brawl Stars ha limitado las consultas.", { "Retry-After": "60" });
      if (result.upstreamStatus) return error(502, "UPSTREAM_ERROR", "Brawl Stars no pudo completar la consulta.");
      return reply(200, result.data);
    } catch (failure) {
      if (failure?.name === "TimeoutError" || failure?.name === "AbortError") {
        return error(504, "TIMEOUT", "La consulta tardó demasiado.");
      }
      return error(502, "CONNECTION_ERROR", "No se pudo conectar con el servicio.");
    }
  };
}

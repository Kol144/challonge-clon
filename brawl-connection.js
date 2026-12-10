/* Public tag queries. The Edge Function holds the upstream credentials. */
(function (root) {
  'use strict';
  const endpoint = 'https://idypfbtaplzykcnftosz.supabase.co/functions/v1/brawl-api';
  const cache = new Map();
  const inFlight = new Map();
  let pausedUntil = 0;
  const rateMessage = 'Se alcanzó el límite de consultas. Espera antes de volver a intentarlo.';

  const storageKey = 'bracket-public-profiles-v1';
  function savedProfiles() {
    try { return JSON.parse(localStorage.getItem(storageKey)) || []; } catch { return []; }
  }
  function retain(key,data) {
    try {
      const entries = savedProfiles().filter(item=>item.key!==key);
      entries.unshift({key,data,at:Date.now()});
      localStorage.setItem(storageKey,JSON.stringify(entries.slice(0,20)));
    } catch { /* Live data is available even if the device has no space for a cache. */ }
  }
  async function load(tag, type) {
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tag: '#' + tag, type }),
        signal: AbortSignal.timeout(18000),
        redirect: 'error'
      });
    } catch (error) {
      throw new Error(error.name === 'TimeoutError' ? 'La consulta tardó demasiado.' :
        'No se pudo conectar con Brawl Stars. Si se repite, comprueba el despliegue de Supabase.');
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body !== null) return body;
    if (response.status === 429) pausedUntil = Date.now() + Math.max(1000, (Number(response.headers.get('Retry-After')) || 60) * 1000);
    const message = {
      401: 'La función de Supabase todavía requiere autenticación.',
      403: 'El dominio de esta web no está permitido en Supabase.',
      404: 'Jugador no encontrado o función todavía sin publicar.',
      429: rateMessage,
      500: 'No se pudo completar la consulta. Revisa la configuración de Supabase.'
    }[response.status];
    throw Object.assign(new Error(body?.code === 'PLAYER_NOT_FOUND' ? 'Jugador no encontrado.' :
      message || 'No se pudo completar la consulta a Brawl Stars.'), { status: response.status, code: body?.code });
  }

  async function request(tag, type) {
    const key = type + ':' + tag;
    if (root.navigator?.onLine === false) {
      const copy = savedProfiles().find(item=>item.key===key);
      if (copy) return { ...copy.data, cachedAt:copy.at };
      throw new Error('No hay una copia local de esta consulta.');
    }
    const cached = cache.get(key);
    if (cached?.expires > Date.now()) return cached.data;
    if (inFlight.has(key)) return inFlight.get(key);
    if (Date.now() < pausedUntil) throw Object.assign(new Error(rateMessage), { status: 429 });
    const task = load(tag, type).then(data => {
      retain(key,data);
      cache.set(key, { data, expires: Date.now() + (type === 'profile' ? 120000 : 30000) });
      if (cache.size > 200) cache.delete(cache.keys().next().value);
      return data;
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, task);
    return task;
  }

  root.BrawlConnection = { request };
})(globalThis);

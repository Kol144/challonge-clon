/* Supabase sessions stay in this tab. The only persisted setting is a public key. */
(function (root) {
  'use strict';
  const projectUrl = 'https://idypfbtaplzykcnftosz.supabase.co';
  const storageKey = 'bracket-brawl-supabase-public-key';
  const publicKeyPattern = /^sb_publishable_[A-Za-z0-9_-]+$/;
  // Set this once to the project’s Publishable key (sb_publishable_…).
  const configuredPublicKey = 'sb_publishable_SCE9ITkOx8dFUpX2LBFKSA_DJ4ImsAN';
  let publicKey = publicKeyPattern.test(configuredPublicKey) ? configuredPublicKey : '';
  try {
    const saved = root.localStorage.getItem(storageKey);
    if (!publicKey && publicKeyPattern.test(saved)) publicKey = saved;
  } catch {}
  let session = null;
  let refresh = null;
  let generation = 0;
  let pausedUntil = 0;
  const cache = new Map();
  const inFlight = new Map();
  const statusMessages = {
    401: 'Inicia sesión con tu cuenta de Supabase.',
    403: 'Tu cuenta no tiene acceso a la API de este torneo.',
    404: 'Jugador no encontrado o función todavía sin publicar.',
    429: 'Se alcanzó el límite de consultas. Espera antes de volver a intentarlo.',
    500: 'No se pudo completar la consulta. Revisa la configuración de Supabase.'
  };

  function reset() {
    generation++;
    session = null;
    refresh = null;
    pausedUntil = 0;
    cache.clear();
    inFlight.clear();
  }

  async function json(url, options) {
    let response;
    try {
      response = await fetch(url, { ...options, signal: AbortSignal.timeout(18000), redirect: 'error' });
    } catch (error) {
      throw new Error(error.name === 'TimeoutError' ? 'La consulta tardó demasiado.' : 'Sin conexión con Supabase. Vuelve a intentarlo al recuperar la red.');
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body !== null) return body;
    const error = new Error(body?.code === 'PLAYER_NOT_FOUND' ? 'Jugador no encontrado.' :
      statusMessages[response.status] || 'No se pudo completar la consulta a Supabase.');
    error.status = response.status;
    error.code = body?.code;
    if (response.status === 429) pausedUntil = Date.now() + Math.max(1000, (Number(response.headers.get('Retry-After')) || 60) * 1000);
    throw error;
  }

  function post(path, body, accessToken) {
    const headers = { apikey: publicKey, 'Content-Type': 'application/json' };
    if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
    return json(projectUrl + path, { method: 'POST', headers, body: JSON.stringify(body) });
  }

  function saveSession(data, expected) {
    if (generation !== expected) throw new Error('Cambió la sesión. Inténtalo otra vez.');
    if (!data?.access_token || !data?.refresh_token) throw new Error('Supabase no devolvió una sesión válida.');
    session = { access: data.access_token, refresh: data.refresh_token, expires: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
    return session.access;
  }

  async function signIn(key, email, password) {
    if (!publicKeyPattern.test(key)) throw new Error('Falta la clave pública de Supabase (sb_publishable_) en la configuración del proyecto.');
    reset();
    publicKey = key;
    try { root.localStorage.setItem(storageKey, key); } catch {}
    const expected = generation;
    try {
      const data = await post('/auth/v1/token?grant_type=password', { email, password });
      saveSession(data, expected);
    } catch (error) {
      if (error.status === 400 || error.status === 401) throw new Error('Supabase no aceptó el correo o la contraseña.');
      throw error;
    }
  }

  function getAccess() {
    if (!session) throw new Error('Abre Equipos → Probar tag e inicia sesión primero.');
    if (session.expires > Date.now() + 30000) return Promise.resolve(session.access);
    if (!refresh) {
      const expected = generation;
      const task = post('/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh })
        .then(data => saveSession(data, expected))
        .catch(error => {
          if (generation === expected && [400, 401, 403].includes(error.status)) reset();
          throw error;
        }).finally(() => { if (refresh === task) refresh = null; });
      refresh = task;
    }
    return refresh;
  }

  async function signOut() {
    const access = session?.access;
    const request = access ? post('/auth/v1/logout?scope=local', {}, access).catch(() => {}) : Promise.resolve();
    reset();
    await request;
  }

  async function request(tag, type) {
    const expected = generation;
    const access = await getAccess();
    const key = type + ':' + tag;
    const cached = cache.get(key);
    if (cached?.expires > Date.now()) return cached.data;
    if (inFlight.has(key)) return inFlight.get(key);
    if (Date.now() < pausedUntil) throw Object.assign(new Error(statusMessages[429]), { status: 429 });
    const task = post('/functions/v1/brawl-api', { tag: '#' + tag, type }, access).then(data => {
      if (generation !== expected) throw new Error('Cambió la sesión. Inténtalo otra vez.');
      cache.set(key, { data, expires: Date.now() + (type === 'profile' ? 120000 : 30000) });
      if (cache.size > 200) cache.delete(cache.keys().next().value);
      return data;
    }).catch(error => {
      if (generation === expected && error.status === 401) reset();
      throw error;
    }).finally(() => { if (inFlight.get(key) === task) inFlight.delete(key); });
    inFlight.set(key, task);
    return task;
  }

  root.BrawlConnection = { request, signIn, signOut, publicKey: () => publicKey, signedIn: () => !!session };
})(globalThis);

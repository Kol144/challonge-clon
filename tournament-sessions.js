/* Supabase-backed private sessions. The local tournament collection stays separate. */
(function (root) {
  'use strict';
  const VALID_CODE = /^(?=.*[A-Z])(?=.*[2-9])[A-HJ-NP-Z2-9]{6}$/;
  const scripts = new Map();
  const activeKey = 'bracket-brawl-active-session';
  const pendingKey = 'bracket-brawl-pending-session';

  function tabValue(key, value) {
    try {
      if (value === undefined) return sessionStorage.getItem(key);
      if (value === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, value);
    } catch { /* The session remains usable when the browser blocks storage. */ }
  }

  function loadScript(path) {
    if (scripts.has(path)) return scripts.get(path);
    const task = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = path;
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        scripts.delete(path);
        reject(new Error('No se pudo cargar el servicio de sesiones.'));
      };
      document.head.append(script);
    });
    scripts.set(path, task);
    return task;
  }

  function mount({ escapeHtml: escape, onRoom, onLeave, onBusy, toast }) {
    const dialog = document.querySelector('#sessions-dialog');
    const content = dialog.querySelector('#sessions-content');
    const status = dialog.querySelector('#sessions-status');
    let client;
    let channel;
    let channelCleanup;
    let identity;
    let roomId;
    let room;
    let pendingId;
    let view;
    let source;
    let revealed = false;
    let working = false;
    let syncing = false;
    let refreshRequested = false;
    let connected = false;
    let refreshTimer;
    let inviteAttempt = 0;
    let listVersion = '';

    function message(text) {
      status.textContent = text;
    }

    async function run(task) {
      if (working) return;
      working = true;
      dialog.setAttribute('aria-busy', 'true');
      onBusy(true);
      try {
        await task();
      } catch (error) {
        const text = error.code === 'PT409' ? 'El torneo cambió en otro dispositivo. Revisa el último estado y vuelve a intentarlo.' :
          error.code === '42501' ? 'Ya no tienes permiso para esta acción.' :
          error.code === 'PGRST202' ? 'Las sesiones privadas todavía no están activadas en Supabase.' :
          error.status === 400 && error.code === 'invalid_credentials' ? 'Correo o contraseña incorrectos.' :
          error.message || 'No se pudo conectar con Supabase.';
        if (dialog.open) message(text);
        else toast(text);
        if (roomId && room) {
          onRoom(room, false);
          queueRefresh();
        }
      } finally {
        working = false;
        dialog.removeAttribute('aria-busy');
        onBusy(false);
        if (refreshRequested) queueRefresh();
      }
    }

    async function getClient() {
      if (client) return client;
      const config = root.BracketSessionsConfig;
      if (!config?.url || !config?.key) throw new Error('Las sesiones privadas todavía no están configuradas.');
      await loadScript('./assets/vendor/supabase-2.120.0.js');
      client = root.supabase.createClient(config.url, config.key, {
        auth: { storageKey: 'bracket-brawl-sessions-v1' },
        global: {
          fetch: (url, options = {}) => fetch(url, {
            ...options,
            signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
            redirect: 'error'
          })
        }
      });
      return client;
    }

    async function rpc(action, parameters) {
      const { data, error } = await (await getClient()).rpc('bb_room_' + action, parameters);
      if (error) throw error;
      return data;
    }

    async function subscribe(user) {
      if (user?.id === identity?.id && (channel || !user)) return;
      const api = await getClient();
      if (channelCleanup) await channelCleanup;
      if (channel) {
        await api.removeChannel(channel);
        channel = null;
      }
      connected = false;
      identity = user;
      if (!user) return;
      const filter = { schema: 'public', table: 'bb_session_notices', filter: 'user_id=eq.' + user.id };
      channel = api.channel('bb-sessions-' + user.id)
        .on('postgres_changes', { ...filter, event: 'INSERT' }, queueRefresh)
        .on('postgres_changes', { ...filter, event: 'UPDATE' }, queueRefresh)
        .subscribe(state => {
          connected = state === 'SUBSCRIBED';
          updateConnection();
          if (connected) queueRefresh();
        });
    }

    function unsubscribeIfIdle() {
      if (roomId || pendingId || dialog.open || !channel) return;
      const previousChannel = channel;
      channel = null;
      connected = false;
      channelCleanup = client.removeChannel(previousChannel).catch(() => {});
    }

    async function identify() {
      const { data, error } = await (await getClient()).auth.getSession();
      if (error) throw error;
      await subscribe(data.session?.user);
      return identity;
    }

    function updateConnection() {
      const indicator = dialog.querySelector('[data-session-connection]');
      if (indicator) indicator.textContent = !navigator.onLine ? 'Sin conexión' :
        connected ? 'Conectado en tiempo real' : 'Comprobando conexión';
    }

    function queueRefresh() {
      refreshRequested = true;
      clearTimeout(refreshTimer);
      if (!working && !syncing) refreshTimer = setTimeout(() => {
        void refresh().catch(error => {
          if (dialog.open) message(error.code === 'PGRST202' ? 'Las sesiones privadas todavía no están activadas en Supabase.' :
            'No se pudo actualizar la sesión. Se reintentará al recuperar la conexión.');
        });
      }, 120);
    }

    async function refreshRoom() {
      const id = roomId;
      if (!id) return;
      try {
        const next = await rpc('get', { room: id });
        if (id !== roomId) return;
        const previous = room;
        const changed = !previous || next.revision !== previous.revision ||
          next.finished !== previous.finished ||
          JSON.stringify(next.assignments) !== JSON.stringify(previous.assignments);
        room = next;
        if (changed) onRoom(next, !previous);
        if (dialog.open && view === 'manage' &&
          (changed || JSON.stringify(next.referees) !== JSON.stringify(previous?.referees) ||
            next.code !== previous?.code || next.locked !== previous?.locked)) {
          if (changed || !content.contains(document.activeElement) ||
              !document.activeElement.matches('select,input')) renderManagement();
        }
      } catch (error) {
        if (id !== roomId) return;
        if (error.code === '42501') {
          leave();
          toast('El acceso a esta sesión ya no está disponible.');
          return;
        }
        throw error;
      }
    }

    async function refresh() {
      if (syncing || working || !navigator.onLine) return;
      syncing = true;
      refreshRequested = false;
      try {
        if (identity && (roomId || pendingId || dialog.open)) await identify();
        if (roomId) await refreshRoom();
        if (pendingId || (dialog.open && view === 'library')) {
          const rooms = identity ? await rpc('list') : [];
          if (pendingId) {
            const entry = rooms.find(item => item.id === pendingId);
            if (entry?.status === 'approved') {
              setPending(null);
              await enter(entry.id);
            } else if (['revoked', 'rejected'].includes(entry?.status)) {
              setPending(null);
              if (content.querySelector('#session-join-form [type=submit]')) content.querySelector('#session-join-form [type=submit]').disabled = false;
              message('El administrador rechazó la solicitud. Puedes volver al inicio.');
            }
          }
          if (dialog.open && view === 'library') {
            const version = JSON.stringify(rooms);
            if (version !== listVersion) renderLibrary(rooms);
          }
        }
      } finally {
        syncing = false;
        if (refreshRequested) queueRefresh();
      }
    }

    function setPending(id) {
      pendingId = id;
      tabValue(pendingKey, id);
    }

    async function enter(id) {
      const next = await rpc('get', { room: id });
      roomId = id;
      room = next;
      setPending(null);
      tabValue(activeKey, id);
      dialog.close();
      onRoom(next, true);
      if (next.role === 'referee') void rpc('heartbeat', { room: id }).catch(() => {});
    }

    function leave() {
      roomId = null;
      room = null;
      setPending(null);
      tabValue(activeKey, null);
      if (dialog.open) dialog.close();
      unsubscribeIfIdle();
      onLeave();
    }

    function open(kind, title) {
      view = kind;
      setPending(null);
      message('');
      dialog.querySelector('#sessions-title').textContent = title;
      if (!dialog.open) dialog.showModal();
    }

    function showJoin(prefill = '') {
      open('join', 'Unirse a una sesión');
      content.innerHTML = `
        <form id="session-join-form">
          <label class="field-label" for="session-referee-name">Nombre del árbitro</label>
          <input class="name-input" id="session-referee-name" required minlength="2" maxlength="32" autocomplete="nickname">
          <label class="field-label" for="session-invite">Código de seis caracteres</label>
          <input class="name-input" id="session-invite" required minlength="6" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false">
          <p data-session-connection></p>
          <div class="session-actions"><button type="submit" class="primary">Unirse al torneo</button>
          <button type="button" class="menu-item" data-close-session>Cancelar</button></div>
        </form>`;
      const code = content.querySelector('#session-invite');
      code.value = prefill;
      code.oninput = () => { code.value = code.value.toUpperCase(); };
      content.querySelector('#session-referee-name').focus();
      updateConnection();
    }

    function renderLibrary(rooms) {
      listVersion = JSON.stringify(rooms);
      const visible = rooms.filter(item => item.status === 'approved' || item.status === 'pending');
      content.innerHTML = identity ? `
        <p data-session-connection></p>
        <div class="session-list">${visible.length ? visible.map(item => `
          <button class="menu-item" type="button" data-open-room="${escape(item.id)}" ${item.status === 'pending' ? 'disabled' : ''}>
            ${escape(item.name || 'Esperando autorización del administrador')}
            ${item.finished ? ' · Finalizado' : ''}${item.role === 'owner' ? ' · Administrador' : ' · Árbitro'}
          </button>`).join('') : '<p>Aún no hay sesiones disponibles para esta cuenta.</p>'}</div>
        <div class="session-actions">${source && !identity.is_anonymous ? '<button class="primary" type="button" data-share-room>Crear copia compartida del torneo</button>' : ''}
          <button class="menu-item" type="button" data-session-signout>Cerrar sesión${identity.is_anonymous ? ' de árbitro' : ''}</button></div>
        ${identity.is_anonymous ? '<small>Al cerrar la sesión de árbitro tendrás que solicitar acceso de nuevo.</small>' : ''}
      ` : `
        <form id="session-owner-form">
          <label class="field-label" for="session-email">Correo del administrador</label>
          <input class="name-input" id="session-email" required type="email" autocomplete="username">
          <label class="field-label" for="session-password">Contraseña</label>
          <input class="name-input" id="session-password" required type="password" autocomplete="current-password">
          <button type="submit" class="primary">Entrar como administrador</button>
        </form>`;
      updateConnection();
    }

    function library(getSource) {
      source = getSource;
      open('library', 'Sesiones privadas');
      content.textContent = 'Cargando sesiones…';
      listVersion = '';
      return run(async () => {
        await identify();
        renderLibrary(identity ? await rpc('list') : []);
      });
    }

    function listMatches(state) {
      const names = new Map(state.teams.map(team => [team.id, team.name]));
      return state.rounds.flatMap(round => round.matches.filter(match => match.teamIds[1])
        .map(match => [match.id, round.name + ' · ' + match.teamIds.map(id => names.get(id)).join(' — ')]));
    }

    function invitation() {
      const url = new URL(location.pathname, location.origin);
      url.hash = 'sesion=' + room.code;
      return url.href;
    }

    function renderManagement() {
      if (!room || room.role !== 'owner') return;
      const referees = room.referees || [];
      const matches = listMatches(room.state);
      const button = (action, label, id = '') => '<button class="menu-item" type="button" data-manage="' + action +
        '" data-referee="' + escape(id) + '">' + label + '</button>';
      content.innerHTML = `
        <p data-session-connection></p>
        ${room.finished ? '<p>La sesión ha finalizado.</p>' : `
          <div class="session-code" aria-label="Código de invitación">${revealed ? escape(room.code) : '••••••'}</div>
          <div class="session-actions">
            <button type="button" class="menu-item" data-reveal-code>${revealed ? 'Ocultar código' : 'Mostrar código'}</button>
            <button type="button" class="menu-item" data-copy-code>Copiar código</button>
            <button type="button" class="menu-item" data-qr-code>Ver código QR</button>
            ${button('rotate', 'Regenerar código')}
            ${room.locked ? button('unlock', 'Permitir conexiones') : button('lock', 'Bloquear conexiones')}
            ${button('finish', 'Finalizar torneo')}
          </div><div id="session-qr"></div>`}
        <h3>Solicitudes pendientes</h3>
        ${referees.filter(item => item.status === 'pending').map(item =>
          `<div class="session-member"><strong>${escape(item.name)}</strong><div class="session-actions">
            ${button('approve', 'Aceptar', item.id)}${button('reject', 'Rechazar', item.id)}</div></div>`).join('') || '<p>Sin solicitudes pendientes.</p>'}
        <h3>Árbitros</h3>
        ${referees.filter(item => item.status === 'approved').map(item => {
          const online = Date.now() - Date.parse(item.lastSeen) < 95000;
          return `<div class="session-member"><strong>${escape(item.name)}</strong>
            <small>${online ? 'Conectado' : 'Sin conexión reciente'}</small>
            ${room.finished ? '' : `<label class="field-label" for="assign-${escape(item.id)}">Enfrentamientos asignados</label>
              <select id="assign-${escape(item.id)}" class="name-input" multiple>
                ${matches.map(([id, label]) => `<option value="${escape(id)}"${item.assignments.includes(id) ? ' selected' : ''}>${escape(label)}</option>`).join('')}
              </select><div class="session-actions">${button('assign', 'Guardar asignaciones', item.id)}
              ${button('revoke', 'Expulsar', item.id)}</div>`}
          </div>`;
        }).join('') || '<p>Aún no hay árbitros autorizados.</p>'}
        <button type="button" class="menu-item" data-leave-room>Volver a mis torneos</button>`;
      updateConnection();
    }

    function manage() {
      open('manage', 'Gestionar sesión');
      revealed = false;
      renderManagement();
    }

    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      inviteAttempt += 1;
      setPending(null);
      source = null;
      content.replaceChildren();
      unsubscribeIfIdle();
    });
    dialog.addEventListener('submit', event => {
      event.preventDefault();
      if (working) return;
      if (event.target.id === 'session-join-form') {
        const name = content.querySelector('#session-referee-name').value.trim();
        const code = content.querySelector('#session-invite').value.trim();
        if (name.length < 2 || name.length > 32 || /[\u0000-\u001f\u007f]/.test(name) || !VALID_CODE.test(code)) {
          message('Introduce un nombre y un código de seis caracteres con letras y números.');
          return;
        }
        const attempt = ++inviteAttempt;
        message('Comprobando el código…');
        void run(async () => {
          const user = await identify();
          if (user && !user.is_anonymous) throw new Error('Cierra primero la cuenta de administrador desde Sesiones privadas.');
          if (!user) {
            const { data, error } = await client.auth.signInAnonymously();
            if (error) throw error;
            await subscribe(data.user);
          }
          if (!dialog.open || attempt !== inviteAttempt) return;
          const answer = await rpc('join', { invite: code, referee_name: name });
          if (!dialog.open || attempt !== inviteAttempt) return;
          if (!answer.id) throw new Error('El código no está disponible. Compruébalo con el administrador o inténtalo más tarde.');
          if (answer.status === 'approved') await enter(answer.id);
          else {
            setPending(answer.id);
            content.querySelector('#session-join-form [type=submit]').disabled = true;
            message('Esperando autorización del administrador');
            queueRefresh();
          }
        });
      } else if (event.target.id === 'session-owner-form') {
        const email = content.querySelector('#session-email').value;
        const password = content.querySelector('#session-password').value;
        message('');
        void run(async () => {
          const api = await getClient();
          const { data, error } = await api.auth.signInWithPassword({ email, password });
          if (error) throw error;
          await subscribe(data.user);
          if (dialog.open) renderLibrary(await rpc('list'));
        });
      }
    });

    dialog.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button.type === 'submit') return;
      if (button.matches('[data-close-session]')) {
        dialog.close();
        return;
      }
      if (button.matches('[data-leave-room]')) {
        leave();
        return;
      }
      message('');
      void run(async () => {
        if (button.matches('[data-open-room]')) await enter(button.dataset.openRoom);
        else if (button.matches('[data-share-room]')) {
          const snapshot = source();
          if (!snapshot) throw new Error('El torneo local ya no está disponible.');
          const id = await rpc('create', { snapshot });
          await enter(id);
          manage();
        } else if (button.matches('[data-session-signout]')) {
          const { error } = await client.auth.signOut({ scope: 'local' });
          if (error) throw error;
          await subscribe(null);
          tabValue(activeKey, null);
          setPending(null);
          renderLibrary([]);
        } else if (button.matches('[data-reveal-code]')) {
          revealed = !revealed;
          renderManagement();
        } else if (button.matches('[data-copy-code]')) {
          await navigator.clipboard.writeText(room.code);
          message('Código copiado.');
        } else if (button.matches('[data-qr-code]')) {
          const url = invitation();
          await loadScript('./assets/vendor/qrcode-2.0.4.js');
          const qr = root.qrcode(0, 'M');
          qr.addData(url);
          qr.make();
          const output = document.querySelector('#session-qr');
          if (!output) return;
          const image = document.createElement('img');
          image.alt = 'Código QR para solicitar acceso a la sesión';
          image.src = qr.createDataURL(5, 20);
          output.replaceChildren(image);
        } else if (button.matches('[data-manage]')) {
          const action = button.dataset.manage;
          if (action === 'finish' && !confirm('¿Finalizar el torneo? Se cerrarán los marcadores y caducará el código.')) return;
          if (action === 'rotate' && !confirm('¿Regenerar el código? El código anterior y sus solicitudes pendientes dejarán de servir.')) return;
          const referee = button.dataset.referee || null;
          const selected = action === 'assign' ? document.getElementById('assign-' + referee).selectedOptions : [];
          await rpc('manage', { room: roomId, action, referee, match_ids: [...selected].map(option => option.value) });
          await refreshRoom();
          renderManagement();
        }
      });
    });

    addEventListener('online', queueRefresh);
    addEventListener('offline', updateConnection);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) queueRefresh();
    });
    // Periodic recovery covers missed notifications and browsers that suspend WebSockets.
    setInterval(() => {
      if (!navigator.onLine || document.hidden) return;
      if (room?.role === 'referee' && !room.finished) void rpc('heartbeat', { room: roomId }).catch(() => {});
      if (roomId || pendingId || (dialog.open && identity)) queueRefresh();
    }, 35000);

    return {
      showJoin, library, manage, leave,
      resume() {
        const previousRoom = tabValue(activeKey);
        const pending = tabValue(pendingKey);
        if (!previousRoom && !pending) return;
        return run(async () => {
          if (!await identify()) {
            tabValue(activeKey, null);
            setPending(null);
            return;
          }
          if (previousRoom) {
            roomId = previousRoom;
            await refreshRoom();
          } else {
            showJoin();
            setPending(pending);
            content.querySelector('#session-join-form [type=submit]').disabled = true;
            message('Esperando autorización del administrador');
            queueRefresh();
          }
        });
      },
      get room() { return room; },
      get working() { return working; },
      save(snapshot) {
        if (working || room?.role !== 'owner' || room.finished) return false;
        const expected = room.revision;
        const id = roomId;
        void run(async () => {
          await rpc('save', { room: id, expected, snapshot });
          if (id === roomId) await refreshRoom();
        });
        return true;
      },
      result(matchId, first, second, key) {
        if (working || room?.role !== 'referee' || room.finished || !room.assignments.includes(matchId)) return;
        const id = roomId;
        const expected = room.revision;
        void run(async () => {
          await rpc('result', { room: id, expected, match_id: matchId,
            first_score: first, second_score: second, battle_key: key });
          if (id === roomId) await refreshRoom();
        });
      }
    };
  }

  root.TournamentSessions = { mount, VALID_CODE };
})(globalThis);

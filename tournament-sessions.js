/* Referee access with a name and a tournament password. */
(function (root) {
  'use strict';
  const VALID_CODE = /^[A-Za-z0-9]{6}$/;
  const OWNER_KEY = 'bracket-brawl-pin-owners-v1';
  const ACTIVE_KEY = 'bracket-brawl-pin-active-v1';
  const REFEREE_KEY = 'bracket-brawl-referee-v1';
  const NETWORK_MESSAGE = 'No se pudo conectar con el servidor de árbitros.';

  function randomKey(size) {
    return Array.from(crypto.getRandomValues(new Uint8Array(size)),
      value => value.toString(16).padStart(2, '0')).join('');
  }

  function storedRooms() {
    try { return JSON.parse(localStorage.getItem(OWNER_KEY)) || {}; }
    catch { return {}; }
  }

  function writeOwnerAccess(tournamentId, update) {
    const write = () => {
      const rooms = storedRooms();
      const previous = Object.hasOwn(rooms, tournamentId) ? rooms[tournamentId] : undefined;
      const access = update(previous);
      Object.defineProperty(rooms, tournamentId, { value: access, enumerable: true });
      localStorage.setItem(OWNER_KEY, JSON.stringify(rooms));
      return access;
    };
    return navigator.locks ? navigator.locks.request(OWNER_KEY, write) : write();
  }

  let browserRefereeToken;
  function refereeToken(preferred) {
    try {
      const stored = localStorage.getItem(REFEREE_KEY);
      if (/^[a-f0-9]{64}$/.test(stored)) return stored;
      browserRefereeToken ??= preferred || randomKey(32);
      localStorage.setItem(REFEREE_KEY, browserRefereeToken);
    } catch { browserRefereeToken ??= preferred || randomKey(32); }
    return browserRefereeToken;
  }

  function storeActive(credential) {
    try {
      if (credential) sessionStorage.setItem(ACTIVE_KEY, JSON.stringify(credential));
      else sessionStorage.removeItem(ACTIVE_KEY);
    } catch { /* The current tab can still use the session. */ }
  }

  function baseUrl() {
    const configured = root.BracketSessionsConfig?.url;
    if (!configured && /(?:^|\.)github\.io$/.test(location.hostname)) {
      throw new Error('Las salas aún no están conectadas al servidor de Bracket Brawl.');
    }
    const url = new URL(configured || '/api/sessions/', location.origin);
    if (!url.pathname.endsWith('/')) url.pathname += '/';
    return url;
  }

  async function request(action, token, body) {
    const endpoint = new URL(action, baseUrl());
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(body), signal: AbortSignal.timeout(8000), redirect: 'error'
      });
    } catch { throw new Error(NETWORK_MESSAGE); }
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) throw Object.assign(new Error(payload?.message || NETWORK_MESSAGE), { status: response.status });
    return payload;
  }

  let qrScript;
  function loadQr() {
    if (qrScript) return qrScript;
    qrScript = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = './assets/vendor/qrcode-2.0.4.js';
      script.onload = resolve;
      script.onerror = () => {
        script.remove();
        qrScript = null;
        reject(new Error('No se pudo generar el código QR.'));
      };
      document.head.append(script);
    });
    return qrScript;
  }

  function mount({ escapeHtml: escape, onRoom, onLeave, onBusy, toast }) {
    const dialog = document.querySelector('#sessions-dialog');
    const content = dialog.querySelector('#sessions-content');
    const status = dialog.querySelector('#sessions-status');
    let credential;
    let room;
    let view;
    let source;
    let shown = true;
    let busy = false;
    let polling = false;
    let disconnected = false;
    let dialogCycle = 0;

    function message(text) {
      status.textContent = text;
    }

    async function run(task, restore = false) {
      if (busy) return;
      busy = true;
      onBusy(true);
      try {
        await task();
      } catch (error) {
        if (restore && room) onRoom(room, false);
        if (dialog.open) message(error.message);
        else toast(error.message);
      } finally {
        busy = false;
        onBusy(false);
      }
    }

    function open(kind, title) {
      view = kind;
      message('');
      dialog.querySelector('#sessions-title').textContent = title;
      if (!dialog.open) dialog.showModal();
    }

    function enter(access, next) {
      credential = access;
      room = next;
      if (next.role === 'referee') refereeToken(access.token);
      storeActive(access);
      if (dialog.open) dialog.close();
      onRoom(next, true);
    }

    function leave() {
      credential = null;
      room = null;
      storeActive(null);
      if (dialog.open) dialog.close();
      onLeave();
    }

    function accept(next) {
      const previous = room;
      room = { ...previous, ...next };
      if (next.state || previous.finished !== room.finished ||
          JSON.stringify(previous.assignments) !== JSON.stringify(room.assignments)) {
        onRoom(room, false);
      }
      if (dialog.open && view === 'manage' &&
          (next.state || previous.code !== room.code || previous.finished !== room.finished ||
           previous.locked !== room.locked || JSON.stringify(previous.referees) !== JSON.stringify(room.referees)) &&
          !content.contains(document.activeElement?.closest('select'))) renderManagement();
    }

    async function refresh() {
      if (busy || polling || !room || !credential || document.hidden) return;
      const access = credential;
      const previous = room;
      polling = true;
      try {
        const next = await request('read', access.token, { room: access.id, knownRevision: room.revision });
        if (credential !== access || room !== previous || busy) return;
        disconnected = false;
        accept(next);
        updateConnection();
      } catch (error) {
        if (credential !== access || room !== previous || busy) return;
        if (error.status === 403) {
          leave();
          toast('El organizador ha cerrado tu acceso a la sesión.');
        } else {
          disconnected = true;
          updateConnection();
        }
      } finally {
        polling = false;
      }
    }

    function updateConnection() {
      const indicator = dialog.querySelector('[data-session-connection]');
      if (indicator) indicator.textContent = disconnected || !navigator.onLine ? 'Reconectando…' : 'Conectado';
    }

    function showJoin(prefill = '') {
      open('join', 'Entrar como árbitro');
      content.innerHTML = `
        <form id="session-join-form">
          <label class="field-label" for="session-invite">PIN del torneo</label>
          <input class="name-input" id="session-invite" type="password" required pattern="[A-Za-z0-9]{6}"
            maxlength="6" autocomplete="off" aria-describedby="session-invite-hint">
          <small id="session-invite-hint">Introduce el PIN de seis dígitos o un código anterior.</small>
          <label class="field-label" for="session-referee-name">Nombre (opcional)</label>
          <input class="name-input" id="session-referee-name" maxlength="48" autocomplete="off">
          <div class="session-actions"><button type="submit" class="primary">Unirse al torneo</button>
          <button type="button" class="menu-item" data-close-session>Cancelar</button></div>
        </form>`;
      const code = content.querySelector('#session-invite');
      code.value = prefill;
      code.focus();
    }

    function library() {
      open('library', 'Sesiones privadas');
      const rooms = Object.values(storedRooms()).filter(item => item.ready);
      content.innerHTML = rooms.length ? '<div class="session-list">' + rooms.map(item =>
        '<button class="menu-item" type="button" data-open-room="' + escape(item.id) + '">' +
        escape(item.name) + '</button>').join('') + '</div>' : '<p>Aún no hay sesiones abiertas en este navegador.</p>';
    }

    function prepare(getTournament) {
      source = getTournament;
      open('prepare', 'Códigos de árbitro');
      content.innerHTML = '<button class="primary" type="button" data-connect-room>Reintentar conexión</button>';
      return connect(getTournament(), true);
    }

    function connect(tournament, showManagement = false) {
      if (!tournament || busy) return;
      if (!showManagement && storedRooms()[tournament.id]?.reserved) return;
      const cycle = dialogCycle;
      if (showManagement) message('Conectando con el torneo…');
      return run(async () => {
        let access;
        try {
          access = await writeOwnerAccess(tournament.id, previous =>
            previous || { id: randomKey(16), token: randomKey(32), name: tournament.name });
        } catch { throw new Error('El navegador no pudo guardar el acceso de organizador.'); }
        let next = await request('create', access.token, { room: access.id, snapshot: tournament });
        // A local tournament can be edited between reserving its code and sharing it.
        if (showManagement && !next.finished && next.revision === 0 && tournament.rev > next.state.rev) {
          next = await request('save', access.token, { room: access.id, expected: next.revision, snapshot: tournament });
        }
        try {
          access = await writeOwnerAccess(tournament.id, previous => ({
            ...access, ...previous, reserved: true, ready: showManagement || previous?.ready, name: next.state.name
          }));
        } catch { /* The saved access can still recover the room on the next visit. */ }
        if (!showManagement) return;
        const showCode = showManagement && dialog.open && dialogCycle === cycle;
        enter(access, next);
        if (showCode) manage();
      });
    }

    function listMatches(state) {
      const names = new Map(state.teams.map(team => [team.id, team.name]));
      return state.rounds.flatMap(round => round.matches.filter(match => match.teamIds[1])
        .map(match => [match.id, round.name + ' · ' + match.teamIds.map(id => names.get(id)).join(' — ')]));
    }

    function renderManagement() {
      if (room?.role !== 'owner') return;
      const matches = listMatches(room.state);
      const nameCounts = new Map();
      for (const { name } of room.referees) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
      const button = (action, label, id = '') => '<button class="menu-item" type="button" data-manage="' + action +
        '" data-referee="' + escape(id) + '">' + label + '</button>';
      content.innerHTML = `
        <p data-session-connection></p>
        ${room.finished ? '<p>La sesión ha finalizado.</p>' : `
          <div class="session-code" aria-label="Código de invitación">${shown ? escape(room.code) : '••••••'}</div>
          <div class="session-actions">
            <button type="button" class="menu-item" data-reveal-code>${shown ? 'Ocultar código' : 'Mostrar código'}</button>
            <button type="button" class="menu-item" data-copy-code>Copiar código</button>
            <button type="button" class="menu-item" data-qr-code>Ver código QR</button>
            ${room.locked ? button('unlock', 'Permitir conexiones') : button('lock', 'Bloquear conexiones')}
            ${button('finish', 'Finalizar torneo')}
          </div><div id="session-qr"></div>`}
        <h3>Árbitros</h3>
        ${room.referees.map((item, index) => `<div class="session-member"><strong>${escape(item.name)}${nameCounts.get(item.name) > 1 ? ' · #' + (item.number ?? index + 1) : ''}</strong>
          <small>${item.online ? 'Conectado' : 'Sin conexión reciente'}</small>
          ${room.finished ? '' : `<label class="field-label" for="assign-${escape(item.id)}">Enfrentamientos asignados</label>
            <select id="assign-${escape(item.id)}" class="name-input" multiple>
              ${matches.map(([id, label]) => `<option value="${escape(id)}"${item.assignments.includes(id) ? ' selected' : ''}>${escape(label)}</option>`).join('')}
            </select><div class="session-actions">${button('assign', 'Guardar asignaciones', item.id)}
            ${button('revoke', 'Expulsar', item.id)}</div>`}
          </div>`).join('') || '<p>Aún no se ha unido ningún árbitro.</p>'}`;
      updateConnection();
    }

    function manage() {
      open('manage', 'Códigos de árbitro');
      shown = true;
      renderManagement();
    }

    function openSaved(access) {
      return run(async () => {
        try {
          const next = await request('read', access.token, { room: access.id });
          enter(access, next);
        } catch (error) {
          if (error.status === 403) storeActive(null);
          throw error;
        }
      });
    }

    dialog.addEventListener('close', () => {
      if (dialog.open) return;
      dialogCycle += 1;
      source = null;
      content.replaceChildren();
    });

    dialog.addEventListener('submit', event => {
      event.preventDefault();
      if (busy || event.target.id !== 'session-join-form') return;
      const code = content.querySelector('#session-invite').value.trim();
      const name = content.querySelector('#session-referee-name').value.trim();
      if (name.length > 48) {
        message('El nombre admite hasta 48 caracteres.');
        return;
      }
      if (!VALID_CODE.test(code)) {
        message('Introduce el PIN del torneo.');
        return;
      }
      const cycle = dialogCycle;
      const token = refereeToken();
      void run(async () => {
        message('Comprobando código…');
        let next;
        try {
          next = await request('join', token, { code, name });
        } catch (error) {
          if (name || error.status !== 400 || error.message !== 'Introduce un nombre de hasta 48 caracteres.') throw error;
          // Workers previously deployed required a name, even for an anonymous referee.
          next = await request('join', token, { code, name: 'Árbitro' });
        }
        if (dialog.open && dialogCycle === cycle) enter({ id: next.id, token }, next);
      });
    });

    dialog.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || button.type === 'submit') return;
      if (button.matches('[data-close-session]')) {
        dialog.close();
        return;
      }
      if (busy) return;
      if (button.matches('[data-open-room]')) {
        const access = Object.values(storedRooms()).find(item => item.id === button.dataset.openRoom);
        if (access) void openSaved(access);
        return;
      }
      if (button.matches('[data-connect-room]')) {
        void connect(source?.(), true);
        return;
      }
      message('');
      void run(async () => {
        if (button.matches('[data-reveal-code]')) {
          shown = !shown;
          renderManagement();
        } else if (button.matches('[data-copy-code]')) {
          shown = true;
          renderManagement();
          if (!navigator.clipboard) throw new Error('Selecciona el código para copiarlo.');
          await navigator.clipboard.writeText(room.code);
          message('Código copiado.');
        } else if (button.matches('[data-qr-code]')) {
          await loadQr();
          const url = new URL(location.pathname, location.origin);
          url.hash = 'sesion=' + room.code;
          const qr = root.qrcode(0, 'M');
          qr.addData(url.href);
          qr.make();
          const image = document.createElement('img');
          image.alt = 'Código QR para entrar como árbitro';
          image.src = qr.createDataURL(5, 20);
          document.querySelector('#session-qr')?.replaceChildren(image);
        } else if (button.matches('[data-manage]')) {
          const { manage: action, referee } = button.dataset;
          if (action === 'finish' && !confirm('¿Finalizar el torneo? Se cerrarán los marcadores y se desactivará el código.')) return;
          if (action === 'revoke' && !confirm('¿Expulsar a este árbitro del torneo?')) return;
          const selected = action === 'assign' ? document.getElementById('assign-' + referee).selectedOptions : [];
          const next = await request('manage', credential.token, { room: room.id, action, referee,
            matches: [...selected].map(option => option.value) });
          accept(next);
          renderManagement();
        }
      });
    });

    setInterval(() => { void refresh(); }, 2500);
    addEventListener('online', refresh);
    addEventListener('offline', updateConnection);
    document.addEventListener('visibilitychange', refresh);

    return {
      showJoin, library, connect, prepare, manage, leave,
      get room() { return room; },
      get working() { return busy; },
      openTournament(id) {
        const rooms = storedRooms();
        const access = Object.hasOwn(rooms, id) ? rooms[id] : null;
        if (!access?.ready) return false;
        void openSaved(access);
        return true;
      },
      resume() {
        let access;
        try { access = JSON.parse(sessionStorage.getItem(ACTIVE_KEY)); }
        catch { return; }
        if (access?.id && access.token) void openSaved(access);
      },
      save(snapshot) {
        if (busy || room?.role !== 'owner' || room.finished) return false;
        void run(async () => {
          accept(await request('save', credential.token, { room: room.id, expected: room.revision, snapshot }));
        }, true).then(refresh);
        return true;
      },
      result(matchId, first, second, battleKey) {
        if (busy || room?.role !== 'referee' || room.finished || !room.assignments.includes(matchId)) return;
        void run(async () => {
          accept(await request('result', credential.token, {
            room: room.id, expected: room.revision, matchId, first, second, battleKey
          }));
        }).then(refresh);
      }
    };
  }

  root.TournamentSessions = { mount };
})(globalThis);

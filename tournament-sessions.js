/* Account-free referee access. Owner credentials stay in the creating browser. */
(function (root) {
  'use strict';
  const VALID_CODE = /^\d{6}$/;
  const OWNER_KEY = 'bracket-brawl-pin-owners-v1';
  const ACTIVE_KEY = 'bracket-brawl-pin-active-v1';
  const NETWORK_MESSAGE = 'No se pudo conectar con el servidor de árbitros.';

  function randomKey(size) {
    return Array.from(crypto.getRandomValues(new Uint8Array(size)),
      value => value.toString(16).padStart(2, '0')).join('');
  }

  function storedRooms() {
    try { return JSON.parse(localStorage.getItem(OWNER_KEY)) || {}; }
    catch { return {}; }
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
          <label class="field-label" for="session-referee-name">Nombre del árbitro</label>
          <input class="name-input" id="session-referee-name" required minlength="2" maxlength="32" autocomplete="nickname">
          <label class="field-label" for="session-invite">Código de seis dígitos</label>
          <input class="name-input" id="session-invite" required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off">
          <div class="session-actions"><button type="submit" class="primary">Unirse al torneo</button>
          <button type="button" class="menu-item" data-close-session>Cancelar</button></div>
        </form>`;
      const code = content.querySelector('#session-invite');
      code.value = prefill;
      code.oninput = () => { code.value = code.value.replace(/\D/g, ''); };
      content.querySelector('#session-referee-name').focus();
    }

    function library() {
      open('library', 'Sesiones privadas');
      const rooms = Object.values(storedRooms()).filter(item => item.ready);
      content.innerHTML = rooms.length ? '<div class="session-list">' + rooms.map(item =>
        '<button class="menu-item" type="button" data-open-room="' + escape(item.id) + '">' +
        escape(item.name) + '</button>').join('') + '</div>' : '<p>Aún no has generado códigos en este navegador.</p>';
    }

    function prepare(getTournament) {
      source = getTournament;
      open('prepare', 'Códigos de árbitro');
      content.innerHTML = '<p>Comparte el código con los árbitros que quieras invitar a este torneo.</p>' +
        '<button class="primary" type="button" data-create-code>Generar código</button>';
    }

    function listMatches(state) {
      const names = new Map(state.teams.map(team => [team.id, team.name]));
      return state.rounds.flatMap(round => round.matches.filter(match => match.teamIds[1])
        .map(match => [match.id, round.name + ' · ' + match.teamIds.map(id => names.get(id)).join(' — ')]));
    }

    function renderManagement() {
      if (room?.role !== 'owner') return;
      const matches = listMatches(room.state);
      const hasCode = !!room.code;
      const button = (action, label, id = '') => '<button class="menu-item" type="button" data-manage="' + action +
        '" data-referee="' + escape(id) + '">' + label + '</button>';
      content.innerHTML = `
        <p data-session-connection></p>
        ${room.finished ? '<p>La sesión ha finalizado.</p>' : `
          <div class="session-code" aria-label="Código de invitación">${hasCode ? shown ? escape(room.code) : '••••••' : 'Código caducado'}</div>
          <div class="session-actions">
            ${hasCode ? `<button type="button" class="menu-item" data-reveal-code>${shown ? 'Ocultar código' : 'Mostrar código'}</button>
              <button type="button" class="menu-item" data-copy-code>Copiar código</button>
              <button type="button" class="menu-item" data-qr-code>Ver código QR</button>` : ''}
            ${button('rotate', 'Regenerar código')}
            ${room.locked ? button('unlock', 'Permitir conexiones') : button('lock', 'Bloquear conexiones')}
            ${button('finish', 'Finalizar torneo')}
          </div><div id="session-qr"></div>`}
        <h3>Árbitros</h3>
        ${room.referees.map(item => `<div class="session-member"><strong>${escape(item.name)}</strong>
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
      const name = content.querySelector('#session-referee-name').value.trim();
      const code = content.querySelector('#session-invite').value.trim();
      if (name.length < 2 || !VALID_CODE.test(code)) {
        message('Introduce tu nombre y un código de seis dígitos.');
        return;
      }
      const cycle = dialogCycle;
      const token = randomKey(32);
      void run(async () => {
        message('Comprobando código…');
        const next = await request('join', token, { name, code });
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
      message('');
      void run(async () => {
        if (button.matches('[data-create-code]')) {
          const tournament = source?.();
          if (!tournament) return;
          const rooms = storedRooms();
          const access = Object.hasOwn(rooms, tournament.id) ? rooms[tournament.id] :
            { id: randomKey(16), token: randomKey(32), name: tournament.name };
          // Record the capability before creating a room so a retry can recover a lost response.
          Object.defineProperty(rooms, tournament.id, { value: access, enumerable: true, configurable: true, writable: true });
          try { localStorage.setItem(OWNER_KEY, JSON.stringify(rooms)); }
          catch { throw new Error('El navegador no pudo guardar el acceso de organizador.'); }
          const next = await request('create', access.token, { room: access.id, snapshot: tournament });
          access.ready = true;
          localStorage.setItem(OWNER_KEY, JSON.stringify(rooms));
          enter(access, next);
          manage();
        } else if (button.matches('[data-reveal-code]')) {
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
          if (action === 'finish' && !confirm('¿Finalizar el torneo? Se cerrarán los marcadores y caducará el código.')) return;
          if (action === 'revoke' && !confirm('¿Expulsar a este árbitro? También se regenerará el código.')) return;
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
      showJoin, library, prepare, manage, leave,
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

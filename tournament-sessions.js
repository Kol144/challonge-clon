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

  const OWNER_TAB = OWNER_KEY + ':tab';
  function readRooms(storage,key) {
    try { return JSON.parse(storage.getItem(key)) || {}; } catch { return {}; }
  }
  function storedRooms() {
    const rooms = readRooms(localStorage,OWNER_KEY), tokens=readRooms(sessionStorage,OWNER_TAB);
    for(const entry of Object.values(rooms)) if (!entry.token && tokens[entry.id]) entry.token=tokens[entry.id];
    return rooms;
  }
  function writeOwnerAccess(tournamentId, update) {
    const write = () => {
      const rooms = readRooms(localStorage,OWNER_KEY);
      const previous = Object.hasOwn(rooms,tournamentId) ? storedRooms()[tournamentId] : undefined;
      const access = update(previous), persistent={...access};
      if(access.tabOnly && access.token) {
        const tokens=readRooms(sessionStorage,OWNER_TAB);
        tokens[access.id]=access.token;
        sessionStorage.setItem(OWNER_TAB,JSON.stringify(tokens));
        if(readRooms(sessionStorage,OWNER_TAB)[access.id]!==access.token)throw new Error('No se pudo guardar el acceso en la pestaña.');
        delete persistent.token;
      }
      Object.defineProperty(rooms,tournamentId,{value:persistent,enumerable:true});
      localStorage.setItem(OWNER_KEY, JSON.stringify(rooms));
      return access;
    };
    return navigator.locks ? navigator.locks.request(OWNER_KEY, write) : write();
  }

  let browserRefereeToken;
  function refereeToken(preferred) {
    try {
      const stored = sessionStorage.getItem(REFEREE_KEY) || localStorage.getItem(REFEREE_KEY);
      if (/^[a-f0-9]{64}$/.test(stored)) return stored;
      browserRefereeToken ??= preferred || randomKey(32);
      sessionStorage.setItem(REFEREE_KEY, browserRefereeToken);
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
        body: JSON.stringify(body), credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000), redirect: 'error'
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
    let timer, idleDelay = 5000;
    function schedule(delay = idleDelay) {
      clearTimeout(timer);
      if (room && !room.finished && !document.hidden && navigator.onLine) timer = setTimeout(refresh, !disconnected && (dialog.open && view === 'manage' || room.role === 'referee' || room.referees?.some(ref => ref.online)) ? Math.min(delay, 6000) : delay);
    }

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
      disconnected = false;
      idleDelay = 5000;
      schedule();
      if (next.pending) {
        open('pending', 'Pendiente de aprobación');
        content.innerHTML = '<p>El organizador debe aprobar tu acceso al torneo.</p><button class="menu-item" data-close-session>Salir</button>';
      } else {
        if (dialog.open) dialog.close();
        onRoom(next, true);
      }
    }

    function leave() {
      clearTimeout(timer);
      credential = null;
      room = null;
      storeActive(null);
      if (dialog.open) dialog.close();
      onLeave();
    }

    function accept(next) {
      const previous = room;
      room = { ...previous, ...next };
      if (previous.pending && !next.pending && next.state) return enter(credential, next);
      if (next.pending) return;
      if (next.state || previous.canScore !== room.canScore || previous.finished !== room.finished ||
          JSON.stringify(previous.assignments) !== JSON.stringify(room.assignments)) {
        onRoom(room, false);
      }
      if (dialog.open && view === 'manage' &&
          (next.state || previous.code !== room.code || previous.finished !== room.finished ||
           previous.locked !== room.locked || JSON.stringify(previous.referees) !== JSON.stringify(room.referees)) &&
          !content.contains(document.activeElement?.closest('select, input'))) renderManagement();
    }

    function subject() { return room.id + ':' + room.queueSubject; }
    async function transmit(entry, access) {
      try {
        const next = await request(entry.action, access.token, entry.body);
        await TournamentLibrary.pending.remove(entry.key);
        if (credential === access) accept(next);
        return true;
      } catch (error) {
        if ([400,401,403,404,409,413].includes(error.status)) {
          entry.conflict = error.message;
          await TournamentLibrary.pending.put(entry);
          toast('Cambio pendiente de revisión: ' + error.message);
        } else toast('Guardado en este dispositivo. Pendiente de confirmación del servidor.');
        return false;
      }
    }

    async function sendChange(action, payload) {
      const access = credential, body = { room:room.id, expected:room.revision, ...payload };
      if (!room.queueSubject) { accept(await request(action,access.token,body)); return; }
      body.operation = crypto.randomUUID();
      const entry = { key:body.operation, at:Date.now(), subject:subject(), action, body };
      try { await TournamentLibrary.pending.put(entry); }
      catch { throw new Error('No hay espacio para conservar este cambio antes de enviarlo.'); }
      const confirmed = navigator.onLine && await transmit(entry,access);
      if (!confirmed && credential === access) {
        onRoom(room,false);
        if (!navigator.onLine) toast('Cambio pendiente en este dispositivo.');
      }
    }

    async function flush(access) {
      if (!room?.queueSubject || room.finished) return;
      const entries = (await TournamentLibrary.pending.list(subject())).sort((a,b)=>a.at-b.at);
      for (const entry of entries) {
        if (credential !== access || busy || entry.conflict || !navigator.onLine) break;
        if (!await transmit(entry,access)) break;
      }
    }

    async function reviewChanges() {
      if (!room?.queueSubject) return;
      const entries = await TournamentLibrary.pending.list(subject());
      if (!entries.length) return toast('Todos los cambios se han confirmado.');
      for (const entry of entries) {
        const detail = entry.action === 'result' ? entry.body.matchId + ' · ' + [entry.body.first,entry.body.second].join('–') : entry.body.snapshot.name;
        if (entry.action === 'save' && confirm('¿Descargar la propuesta local de «'+detail+'»?')) {
          TournamentExport.download('torneo-pendiente.json',TournamentLibrary.encode(entry.body.snapshot),'application/json');
        }
        if (confirm(detail + '\n' + (entry.conflict || 'Pendiente de confirmación') +
            '\n¿Descartar esta propuesta? Puedes volver a introducir el resultado con la revisión actual.')) await TournamentLibrary.pending.remove(entry.key);
      }
    }

    async function refresh() {
      if (busy || polling || !room || !credential || document.hidden || !navigator.onLine) return schedule();
      const access = credential;
      const previous = room;
      polling = true;
      try {
        const next = await request('read', access.token, { room: access.id, knownRevision: room.revision });
        if (credential !== access || room !== previous || busy) return;
        disconnected = false;
        idleDelay = next.state ? 5000 : Math.min(30000, idleDelay * 1.5);
        accept(next);
        await flush(access);
        updateConnection();
      } catch (error) {
        if (credential !== access || room !== previous || busy) return;
        if (error.status === 403) {
          leave();
          toast('El organizador ha cerrado tu acceso a la sesión.');
        } else {
          disconnected = true;
          idleDelay = Math.min(60000, idleDelay * 2);
          updateConnection();
        }
      } finally {
        polling = false;
        schedule();
      }
    }

    function updateConnection() {
      const indicator = dialog.querySelector('[data-session-connection]');
      if (indicator) indicator.textContent = !navigator.onLine ? 'Sin conexión' : disconnected ? 'Reconectando…' : 'Última consulta correcta';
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
      content.insertAdjacentHTML('beforeend', '<button class="menu-item" data-recover>Recuperar acceso de organizador</button>');
    }

    function recoveryCode(id) {
      const secret = randomKey(32);
      const full = id + '.' + secret;
      if (prompt('Guarda este código fuera del navegador. Confirma la copia escribiendo GUARDADO.\n\n' + full) !== 'GUARDADO') return null;
      return secret;
    }

    async function recover() {
      const value = prompt('Introduce tu código de recuperación.')?.trim();
      if (!value) return;
      if (!/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(value)) throw new Error('El código de recuperación no tiene el formato esperado.');
      const [id, secret] = value.split('.');
      const nextSecret = recoveryCode(id);
      if (!nextSecret) return;
      const token = randomKey(32);
      const next = await request('recover', token, { room: id, secret, nextSecret });
      const access = { id, token, ready:true, tabOnly:true, name:next.state.name };
      enter(access, next);
      await writeOwnerAccess(next.state.id, () => access);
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
        if (!access.token) throw new Error('Recupera el acceso con tu código desde Sesiones privadas.');
        if (tournament.format === 'ffa' || tournament.rules && JSON.stringify(CompetitionRules.rules(tournament.rules))!==JSON.stringify(CompetitionRules.rules())) {
          const features = await request('capabilities',access.token,{}).catch(()=>null);
          if (!features?.ffa) throw new Error('Este servidor todavía no admite las reglas avanzadas de este torneo.');
        }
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

    function controlPanel(button) {
      if (!room.controlsVersion) return '';
      return `<label class="field-label">Duración del nuevo PIN<select class="name-input" id="pin-hours">
        <option value="24">24 horas</option><option value="1">1 hora</option><option value="168">7 días</option><option value="0">Sin caducidad</option></select></label>
        <label><input id="pin-revoke" type="checkbox"> Cerrar también las sesiones de los árbitros</label>
        ${button('rotate','Regenerar PIN')}
        ${room.codeExpiresAt ? '<p>Caducidad: ' + escape(new Date(room.codeExpiresAt).toLocaleString()) + '</p>' : ''}
        ${button('approval',room.approval ? 'Permitir acceso directo' : 'Exigir aprobación para entrar')}
        ${button('recovery','Generar código de recuperación')}`;
    }

    function renderManagement() {
      if (room?.role !== 'owner') return;
      const matches = listMatches(room.state);
      const nameCounts = new Map();
      for (const { name } of room.referees) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
      const button = (action, label, id = '') => '<button class="menu-item" type="button" data-manage="' + action +
        '" data-referee="' + escape(id) + '">' + label + '</button>';
      const filters = '<option value="pending">Todos los pendientes</option><option value="none">Retirar todos</option>'+
        room.state.rounds.map((r,i)=>'<option value="r'+i+'">'+escape(r.name)+'</option>').join('')+
        (room.state.groups || []).map((g,i)=>'<option value="g'+i+'">'+escape(g.name)+'</option>').join('');
      content.innerHTML = `
        <p data-session-connection></p>
        ${room.finished ? '<p>La sesión ha finalizado.</p>' : `
          <div class="session-code" aria-label="Código de invitación">${shown ? escape(room.code) : '••••••'}</div>
          <div class="session-actions">
            <button type="button" class="menu-item" data-reveal-code>${shown ? 'Ocultar código' : 'Mostrar código'}</button>
            <button type="button" class="menu-item" data-copy-code>Copiar código</button>
            <button type="button" class="menu-item" data-qr-code>Ver código QR</button>
            ${room.locked ? button('unlock', 'Permitir conexiones') : button('lock', 'Bloquear conexiones')}
            ${controlPanel(button)}
            ${button('finish', 'Finalizar torneo')}
          </div><div id="session-qr"></div>`}
        <h3>Árbitros</h3>
        ${room.referees.map((item, index) => `<div class="session-member"><strong>${escape(item.name)}${nameCounts.get(item.name) > 1 ? ' · #' + (item.number ?? index + 1) : ''}</strong>
          <small>${item.pending ? 'Pendiente de aprobación' : item.lastSeen ? 'Última actividad: ' + escape(new Date(item.lastSeen).toLocaleTimeString()) : item.online ? 'Actividad reciente' : 'Sin actividad reciente'}</small>
          ${room.finished ? '' : `<label class="field-label" for="assign-${escape(item.id)}">Enfrentamientos asignados</label>
            <select id="assign-${escape(item.id)}" class="name-input" multiple>
              ${matches.map(([id, label]) => `<option value="${escape(id)}"${item.assignments.includes(id) ? ' selected' : ''}>${escape(label)}</option>`).join('')}
            </select><div class="session-actions">${button('assign', 'Guardar asignaciones', item.id)}
            ${room.controlsVersion ? button('permission',item.canScore ? 'Solo lectura' : 'Permitir marcadores',item.id) : ''}
            ${item.pending ? button('approve','Aprobar acceso',item.id) : ''}${button('revoke', 'Expulsar', item.id)}</div>
            <label>Selección masiva<select class="name-input" data-batch="${escape(item.id)}"><option value="">Elegir</option>${filters}</select></label>`}
          </div>`).join('') || '<p>Aún no se ha unido ningún árbitro.</p>'}`;
      if (room.audit?.length) {
        const list = document.createElement('details');
        const title = document.createElement('summary');
        title.textContent = 'Historial de acciones';
        list.append(title);
        for (const entry of [...room.audit].reverse()) {
          const line = document.createElement('p');
          const actor = room.referees.find(member => member.id === entry.actor)?.name || (entry.actor === 'owner' ? 'Organizador' : entry.actor);
          line.textContent = [new Date(entry.at).toLocaleString(), actor, entry.action, entry.matchId, entry.before?.join('–'), entry.after?.join('–')].filter(Boolean).join(' · ');
          list.append(line);
        }
        content.append(list);
      }
      updateConnection();
    }

    function manage() {
      open('manage', 'Códigos de árbitro');
      shown = true;
      renderManagement();
    }

    function openSaved(access) {
      return run(async () => {
        if(!access.token) throw new Error('Usa Recuperar acceso de organizador para abrir esta sesión.');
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
      if (view === 'pending' && room?.pending) leave();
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

    dialog.addEventListener('change',event=>{
      const select=event.target.closest('select[data-batch]');
      if(!select || !select.value || room?.role!=='owner')return;
      const chosen=select.value;
      const ids=new Set(room.state.rounds.flatMap((r,i)=>r.matches.filter(m=>{
        if(!m.teamIds[1])return false;
        if(chosen==='pending')return !m.winnerId && !m.draw && !m.places;
        return chosen==='r'+i || chosen==='g'+r.groupIndex;
      }).map(m=>m.id)));
      const list=document.getElementById('assign-'+select.dataset.batch);
      for(const option of list.options)option.selected=chosen!=='none' && (ids.has(option.value) || option.selected);
      list.focus();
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
        if (button.matches('[data-recover]')) return recover();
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
          const options = {};
          if (action === 'rotate') {
            options.hours = Number(content.querySelector('#pin-hours').value);
            options.revoke = content.querySelector('#pin-revoke').checked;
          } else if (action === 'recovery') {
            options.secret = recoveryCode(room.id);
            if (!options.secret) return;
          } else if (action === 'approval') options.enabled = !room.approval;
          else if (action === 'permission') options.enabled = !room.referees.find(member => member.id === referee)?.canScore;
          const selected = action === 'assign' ? document.getElementById('assign-' + referee).selectedOptions : [];
          const next = await request('manage', credential.token, { room: room.id, action, referee, ...options,
            matches: [...selected].map(option => option.value) });
          accept(next);
          if(action === 'recovery') {
            credential=await writeOwnerAccess(room.state.id,previous=>({...previous,...credential,tabOnly:true}));
            storeActive(credential);
          }
          renderManagement();
        }
      });
    });

    
    addEventListener('online', refresh);
    addEventListener('offline', () => { schedule(); updateConnection(); });
    document.addEventListener('visibilitychange', refresh);

    return {
      showJoin, library, connect, prepare, manage, leave, reviewChanges,
      get room() { return room; },
      get working() { return busy; },
      async ensureClosed(id) {
        const access = storedRooms()[id];
        if (!access?.id) return;
        const remote = await request('read',access.token,{ room:access.id });
        if (!remote.finished) throw new Error('Finaliza primero la sesión compartida desde Códigos de árbitro.');
      },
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
          await sendChange('save',{ snapshot });
        }, true).then(refresh);
        return true;
      },
      placements(matchId,places) {
        if (busy || room?.role !== 'referee' || room.finished || room.canScore === false || !room.assignments.includes(matchId)) return;
        void run(()=>sendChange('result',{matchId,places})).then(refresh);
      },
      result(matchId, first, second, battleKey) {
        if (busy || room?.role !== 'referee' || room.finished || room.canScore === false || !room.assignments.includes(matchId)) return;
        void run(async () => {
          await sendChange('result',{ matchId, first, second, battleKey });
        }).then(refresh);
      }
    };
  }

  root.TournamentSessions = { mount };
})(globalThis);

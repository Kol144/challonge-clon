(() => {
  'use strict';
  function applyTheme(t, node) {
    const config=TournamentData.theme(t.theme);
    for(const [property,value] of [['--lime',config.primary],['--pink',config.secondary],['--tournament-background',config.background && 'url("'+config.background+'")']]) {
      if(value)node.style.setProperty(property,value);else node.style.removeProperty(property);
    }
    node.dataset.cardStyle=config.cards;
    let logo=node.querySelector('.tournament-logo');
    if(config.logo) {
      if(!logo){logo=document.createElement('img');logo.className='tournament-logo';logo.alt='Logotipo del torneo';node.querySelector('#active-name').before(logo);}
      if(logo.getAttribute('src')!==config.logo)logo.src=config.logo;
    } else logo?.remove();
  }
  async function raster(file,limit) {
    if(!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>2*1024*1024)throw new Error('Elige un PNG, JPEG o WebP de hasta 2 MB.');
    const image=await createImageBitmap(file);
    try {
      if(image.width>8192 || image.height>8192)throw new Error('Imagen demasiado grande.');
      const ratio=Math.min(1,limit/Math.max(image.width,image.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      const data=canvas.toDataURL('image/webp',0.78);
      if(data.length>=240000)throw new Error('La imagen supera el espacio reservado.');
      return data;
    } finally {image.close();}
  }

  function personalization(t,root,save,redraw,toast,editable) {
    const config=TournamentData.theme(t.theme), panel=document.createElement('details');
    panel.className='options-form';
    panel.innerHTML=`<summary>Personalización del torneo</summary><form>
      <label>Color principal<input type="color" name="primary" value="${config.primary || '#d7ff3f'}"></label>
      <label>Color secundario<input type="color" name="secondary" value="${config.secondary || '#ff4f75'}"></label>
      <label>Estilo de tarjetas<select name="cards"><option value="standard">Original</option><option value="rounded">Redondeadas</option><option value="outline">Con borde</option></select></label>
      <label>Logo del torneo<input type="file" name="logo" accept="image/png,image/jpeg,image/webp"></label>
      <label>Fondo del cuadro<input type="file" name="background" accept="image/png,image/jpeg,image/webp"></label>
      <button class="primary">Guardar personalización</button><button type="button" class="menu-item" data-default>Restablecer diseño original</button></form>`;
    const form=panel.querySelector('form'),fields=form.elements;fields.cards.value=config.cards;root.append(panel);
    panel.querySelector('[data-default]').onclick=()=>{if(editable()){delete t.theme;if(save(t))redraw();}};
    form.onsubmit=async event=>{
      event.preventDefault();
      try{
        const next={...config,primary:fields.primary.value,secondary:fields.secondary.value,cards:fields.cards.value};
        for(const [key,limit] of [['logo',256],['background',1000]])if(fields[key].files[0])next[key]=await raster(fields[key].files[0],limit);
        if(!editable())return;
        t.theme=next;if(save(t)){redraw();toast('Personalización guardada');}
      }catch(error){toast(error.message);}
    };
  }
  function mount(t, root, { save, escape, redraw, toast, editable }) {
    personalization(t,root,save,redraw,toast,editable);
    const rules = CompetitionRules.rules(t.rules);
    const panel = document.createElement('details');
    panel.className = 'options-form';
    const ids = new Set(t.teams.map(team => team.id));
    const seeds = rules.seeds.filter(id => ids.has(id));
    const seeded = new Set(seeds);
    const teams = new Map(t.teams.map(team => [team.id,team.name]));
    const original = [...teams.keys()];
    let order = [...seeds,...original.filter(id => !seeded.has(id))];
    const locked = TournamentBracket.hasMatchActivity(t);
    const info = 'El primer criterio es puntos. Ordena el resto escribiendo sus claves separadas por comas.';
    panel.innerHTML = `<summary>Reglas avanzadas y cabezas de serie</summary><form>
      <label class="field-label">Grupos<select class="name-input" name="groups" ${locked?'disabled':''}>
        ${[2,4,8].map(n=>`<option ${n===rules.groupCount?'selected':''}>${n}</option>`).join('')}</select></label>
      <label class="field-label">Clasificados por grupo<select class="name-input" name="qualifiers" ${locked?'disabled':''}>
        ${[1,2].map(n=>`<option ${n===rules.qualifiers?'selected':''}>${n}</option>`).join('')}</select></label>
      <label><input name="reset" type="checkbox" ${rules.resetFinal?'checked':''} ${locked?'disabled':''}> Reset de gran final en doble eliminación</label>
      <p>${info}</p><label>Desempates<input class="name-input" name="ties" value="${rules.tie.join(', ')}"></label>
      <small>${Object.entries(CompetitionRules.criteria).map(([key,label])=>key+' = '+label).join(' · ')}</small>
      <label class="field-label">Orden de cabezas de serie<select class="name-input" name="seeds" size="5"></select></label>
      <button type="button" class="menu-item" data-order="up">Subir</button><button type="button" class="menu-item" data-order="down">Bajar</button>
      <button type="button" class="menu-item" data-order="random">Sortear</button><button type="button" class="menu-item" data-order="original">Restaurar orden inicial</button>
      <label><input type="checkbox" name="seeded" ${seeds.length?'checked':''}> Aplicar este orden a la siembra inicial y al desempate manual</label>
      <p data-preview></p><label><input type="checkbox" name="elo" ${rules.elo?'checked':''}> Calcular clasificación Elo</label>
      <label>Elo inicial<input class="name-input" type="number" min="100" max="4000" name="initial" value="${rules.initial}" required></label>
      <label>Factor K<input class="name-input" type="number" min="1" max="128" name="k" value="${rules.k}" required></label>
      <button class="primary" type="submit">Guardar reglas avanzadas</button></form>`;
    root.append(panel);
    const form = panel.querySelector('form'), field = form.elements;
    function preview(index = 0) {
      field.seeds.replaceChildren(...order.map(id => new Option(teams.get(id),id)));
      field.seeds.selectedIndex = index;
      const sample = { teams:t.teams.map(({id,name})=>({id,name})), format:'knockout', rules:{ seeds:order }, rounds:[] };
      TournamentBracket.prepareRounds(sample);
      panel.querySelector('[data-preview]').textContent = 'Vista previa de eliminación: ' + (sample.rounds[0]?.matches || [])
        .map(match=>match.teamIds.map(id=>teams.get(id)||'BYE').join(' – ')).join(' · ');
    }
    preview();
    form.onclick = event => {
      const action = event.target.dataset.order;
      if (!action) return;
      let index = field.seeds.selectedIndex;
      if (action === 'random') order = TournamentBracket.shuffled(order);
      if (action === 'original') order = [...original];
      if (action === 'up' || action === 'down') {
        const to = index + (action === 'up' ? -1 : 1);
        if (to < 0 || to >= order.length) return;
        [order[to],order[index]]=[order[index],order[to]]; index=to;
      }
      field.seeded.checked = true; preview(index);
    };
    form.onsubmit = async event => {
      event.preventDefault();
      if (!editable()) return;
      const tie = field.ties.value.split(',').map(key=>key.trim()).filter(Boolean);
      if (tie.some(key=>!Object.hasOwn(CompetitionRules.criteria,key))) return toast('Hay una clave de desempate desconocida.');
      const next = CompetitionRules.rules({ groupCount:Number(field.groups.value),qualifiers:Number(field.qualifiers.value),
        resetFinal:field.reset.checked,tie,seeds:field.seeded.checked?order:[],elo:field.elo.checked,initial:Number(field.initial.value),k:Number(field.k.value) });
      const rebuild = !locked && ((t.format === 'groups' && (rules.groupCount !== next.groupCount || rules.qualifiers !== next.qualifiers)) ||
        (['double','knockout'].includes(t.format) && JSON.stringify(next.seeds) !== JSON.stringify(rules.seeds)));
      try {
        if (rebuild) await TournamentLibrary.checkpoint(t);
        if (!editable()) return;
        t.rules = next;
        if (rebuild) TournamentBracket.prepareRounds(t);
        if (save(t)) { redraw(); toast('Reglas avanzadas guardadas'); }
      } catch(error) { toast(error.message); }
    };

    if (t.format === 'ffa') {
      const current = FreeForAll.config(t.ffa);
      const f = document.createElement('form');
      f.className = 'options-form';
      f.innerHTML = `<h3>Free For All</h3><fieldset ${locked?'disabled':''}>
        <label>Participantes por encuentro<input type="number" name="size" min="3" max="16" required value="${current.size}"></label>
        <label>Clasifican por encuentro<input type="number" name="qualify" min="1" max="16" required value="${current.qualify}"></label>
        <label>Rondas<input type="number" name="rounds" min="1" max="16" required value="${current.rounds}"></label>
        <label>Puntos por posición, separados por comas<input name="points" required value="${current.points.join(',')}"></label>
        <button class="primary">Guardar Free For All</button></fieldset>`;
      f.onsubmit = async event => {
        event.preventDefault(); if(locked || !editable())return;
        const el=f.elements, size=Number(el.size.value), qualify=Number(el.qualify.value);
        const points=el.points.value.split(',').map(p=>Number(p.trim()));
        if(qualify>size || points.length!==size || points.some(n=>!Number.isInteger(n)|| n<0 || n>999))return toast('Indica una puntuación válida por posición y revisa los clasificados.');
        try { await TournamentLibrary.checkpoint(t); } catch { return toast('No se pudo conservar la copia previa.'); }
        if(!editable())return;
        t.ffa={size,qualify,points,rounds:Number(el.rounds.value)};TournamentBracket.prepareRounds(t);
        if(save(t))redraw();
      };
      root.append(f);
    }
    if (rules.elo && t.format !== 'ffa') {
      const stats = CompetitionRules.analyze(t, match => TournamentBracket.matchDecided(match,true));
      const table = document.createElement('details');
      table.className = 'options-form';
      table.innerHTML = '<summary>Clasificación Elo</summary>' + [...stats.values()].sort((a,b)=>b.elo-a.elo).map(team =>
        '<details><summary>' + escape(teams.get(team.id)) + ' · ' + team.elo + '</summary>' +
        team.history.map(step => '<p>' + escape(step.match) + ' · ' + (step.delta > 0 ? '+' : '') + step.delta + ' → ' + step.rating + '</p>').join('') + '</details>').join('');
      root.append(table);
    }
    const upcoming = t.rounds.flatMap(round=>round.matches.filter(m=>m.schedule && !m.winnerId && !m.draw))
      .sort((a,b)=>Date.parse(a.schedule.start)-Date.parse(b.schedule.start));
    if (upcoming.length) {
      const list = document.createElement('details'); list.className='options-form';
      list.innerHTML = '<summary>Próximos enfrentamientos</summary>' + upcoming.map(m=>'<p>' + escape(m.teamIds.map(id=>teams.get(id)).join(' – ')) +
        ' · ' + escape(new Date(m.schedule.start).toLocaleString())+' · '+m.schedule.minutes+' min</p>').join('');
      root.append(list);
    }
  }

  function schedule(t, round, match, root, owner, save, toast) {
    const panel = document.createElement('details');
    const label = match.schedule ? new Date(match.schedule.start).toLocaleString() + ' · ' + match.schedule.minutes + ' min' : 'Configurar horario';
    if (!owner && !match.schedule) return;
    panel.innerHTML = '<summary></summary>';
    panel.firstChild.textContent = label;
    if (owner) {
      panel.insertAdjacentHTML('beforeend','<form><label>Inicio (hora local)<input name="start" type="datetime-local" required></label> <label>Duración en minutos<input name="minutes" type="number" min="1" max="1440" required></label><p></p><label><input name="round" type="checkbox"> Aplicar a toda la ronda</label> <button class="menu-item">Guardar horario</button></form>');
      const form = panel.querySelector('form'), fields = form.elements;
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      form.querySelector('p').textContent = zone;
      fields.minutes.value = match.schedule?.minutes || 30;
      if (match.schedule) {
        const date = new Date(match.schedule.start);
        fields.start.value = new Date(+date - date.getTimezoneOffset()*60000).toISOString().slice(0,16);
      }
      form.onsubmit = event => {
        event.preventDefault();
        const start = new Date(fields.start.value), minutes = Number(fields.minutes.value);
        if (!Number.isFinite(+start) || minutes < 1 || minutes > 1440) return;
        const batch = fields.round.checked ? round.matches.filter(m=>!m.bye) : [match];
        const interval = { start:start.toISOString(), minutes, zone };
        const ids = new Set(batch.flatMap(m=>m.teamIds));
        const conflicts = t.rounds.flatMap(r=>r.matches).some(m=>!batch.includes(m) && m.schedule &&
          m.teamIds.some(id=>ids.has(id)) && Date.parse(m.schedule.start)<+start+60000*minutes &&
          Date.parse(m.schedule.start)+60000*m.schedule.minutes>+start);
        if (conflicts) return toast('Un equipo ya tiene otro encuentro en ese horario.');
        for(const m of batch) m.schedule = {...interval};
        if(save(t)) { toast('Horario guardado'); panel.firstChild.textContent=start.toLocaleString()+' · '+minutes+' min'; }
      };
    }
    root.append(panel);
  }
  globalThis.TournamentOptions = { mount, schedule, applyTheme };
})();
